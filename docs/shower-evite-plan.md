# Bridal Shower E-vite Plan

Status: implemented. This document is the design record; see the README for how to run and
operate the result. Where the build departed from the plan, the section says so.
Scope: adds an emailed invitation for a bridal shower to this deployment, with its own guest
list, its own guest page, and its own password-protected admin area at `/shower/admin`. Nothing
is shared with the wedding's `parties` / `guests` data.

Related: [rsvp-admin-plan.md](rsvp-admin-plan.md) is the design record for the wedding RSVP. This
plan reuses its conventions (server actions with `useActionState`, zod validation, Drizzle
migrations applied at start, `proxy.ts` as an optimistic gate only, `after()` for logging).

---

## 1. Goals and constraints

**Guest side**
- Each invitee receives a designed email: the card artwork, the date, time and address as live
  text, and a button to RSVP.
- The button opens a personal page (`/shower/[token]`) showing the same card and details, with an
  RSVP form, add-to-calendar links, a map link and registry links.
- Guests can respond, come back and change their answer until the RSVP deadline.

**Host side**
- Enter the event details, upload the card image, and manage the invitee list.
- Send the invitation, then reminders, a "details changed" notice, or a cancellation.
- See per guest whether the email was sent, opened, the page viewed, and the RSVP given.
- Get an email when someone responds.

**Constraints**
- The card is an uploaded image. There is no design editor.
- Mail goes out over SMTP through MXroute. There are no delivery webhooks, so "delivered" is not
  a status this system can know.
- Single container, no persistent volume, Postgres reached over the network. Anything that must
  survive a restart lives in Postgres.
- Next.js 16.2.7 as described in the wedding plan. Read the relevant guide in
  `node_modules/next/dist/docs/` before writing each piece.

**Non-goals**
Template gallery or editor, SMS sending, guest-visible guest list or comments, polls and sign-up
lists, co-host accounts, scheduled sends, waitlists, a "Maybe" response, automatic bounce
parsing, more than one event.

---

## 2. Architecture decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Separation from the wedding | New `shower_*` tables, new `/shower` route tree, new `lib/shower/` | The shower has a different guest list, a different admin, and a simpler guest model. Sharing tables would couple two things that only share a deployment. |
| Admin auth | Second password hash (`SHOWER_ADMIN_PASSWORD_HASH`), second cookie (`shower_admin_session`), JWT claim `role: "shower_admin"` | The host is not the couple. Neither session grants the other area. Same `SESSION_SECRET` is fine because the role claim is checked. |
| Guest credential | Unguessable token in the URL: 16 random bytes, base64url (22 characters) | Nobody types it, so it can be long. The wedding's 8-character typeable code format is not needed. |
| Guest model | One row per invitee with a headcount, not party + guests | A shower invite goes to a person. "Bringing a daughter" is covered by an allowed headcount. |
| Mail transport | `nodemailer` over MXroute SMTP, port 465 | Already paid for, and the volume is tens of messages. |
| Email markup | One hand-written table template in `lib/shower/email-template.ts`, returning HTML and plain text | **Changed during the build.** React Email was the first choice, with this as the stated fallback. The fallback was taken without trialling React Email: the preview has to render the same message from a server action, where Next restricts rendering React to a string, and a pure function has no dependency and is directly testable. |
| Sending | Rows queued in Postgres, drained one at a time by an in-process worker with a delay between messages | A blast takes minutes, longer than a request should run. Queue rows make it resumable and prevent double sends. |
| Card storage | `bytea` in Postgres, served from a content-hashed public URL | No volume to mount, the file is a few hundred KB, and it must be reachable by mail clients without a login. |
| Card upload | Route handler, not a server action | Server actions are capped at 2 MB in [next.config.ts](../next.config.ts). A route handler takes the file without raising that limit for every action. |
| Open tracking | 1x1 image served by this app, keyed per sent message | No provider to do it. Documented as approximate. |
| View tracking | Client-side beacon on the guest page, not the server render | Mail security scanners fetch links but rarely run JavaScript. Counting server renders would mark scanned emails as "viewed". |
| RSVP from email | Buttons link to the page. A GET never records a response. | The same scanners would otherwise accept on the guest's behalf. |

---

## 3. Data model

Drizzle, same conventions as the existing schema.

### `shower_event` (single row, id = 1)
| column | type | notes |
| --- | --- | --- |
| title | text | "Bridal Shower for Anna" |
| host_names | text | Shown as "Hosted by". |
| starts_at, ends_at | timestamptz | `ends_at` nullable; calendar entries default to 3 hours. |
| timezone | text | IANA name, used to format times in the email and page. |
| venue_name | text | |
| address | text | Multi-line. |
| map_url | text nullable | Overrides the generated map link. |
| details_note | text nullable | Free text: parking, theme, what to bring. |
| rsvp_open | boolean | |
| rsvp_deadline | timestamptz nullable | |
| registry_links | jsonb | `[{ label, url }]`, up to 5, https only. |
| registry_in_email | boolean | Default true. |
| email_subject, email_message | text | The host's wording for the invitation. |
| from_name | text | Display name on the From header. |
| reply_to | text nullable | Where guest replies go. One or more addresses, set on the event form. Blank falls back to the sending mailbox. |
| notify_emails | text[] | Hosts who get RSVP notifications. Empty disables them. |
| accent_color | text | Added during the build. `#RRGGBB`, used for buttons and links in the email and on the guest page, so they can match the card artwork. |
| card_asset_id | integer nullable | FK to `shower_assets`. |
| status | enum `active` / `cancelled` | |
| ics_sequence | integer | Incremented when date, time or place changes. |
| updated_at | timestamptz | |

### `shower_invitees`
| column | type | notes |
| --- | --- | --- |
| token | text unique | URL credential. |
| name | text | |
| email | text nullable | Null means link-only, invited by text. |
| phone | text nullable | For the host's reference. Nothing is sent to it. |
| max_guests | integer, default 1 | Total people this invite covers, including the invitee. |
| status | enum `pending` / `attending` / `declined` | |
| attending_count | integer nullable | 1 to `max_guests` when attending. |
| guest_names | text nullable | Names of anyone they are bringing. |
| note_to_host | text nullable | Up to 500 characters. |
| responded_at, last_response_at | timestamptz nullable | |
| first_viewed_at, last_viewed_at, view_count | | From the page beacon. |
| first_opened_at, open_count | | From the email pixel. |
| shared_manually_at | timestamptz nullable | Host marked "I texted this link". |
| bounced_at | timestamptz nullable | Set by the host, or by an SMTP rejection. |
| bounce_note | text nullable | |
| email_opt_out | boolean | Set by the unsubscribe link. |
| admin_notes | text nullable | |
| created_at, updated_at | timestamptz | |

Unique index on `lower(email)` where email is not null.

### `shower_email_sends`
One row per message.

| column | type | notes |
| --- | --- | --- |
| invitee_id | integer nullable | Null for test sends and host notifications. |
| batch_id | uuid | One per blast. Unique with `invitee_id`, which is what prevents a double send. |
| kind | text | `invite`, `reminder`, `update`, `cancellation`, `test`, `host_notice` |
| to_address, subject | text | As sent. |
| open_token | text unique | Identifies this message in the pixel URL. |
| status | text | `queued`, `sending`, `sent`, `failed`, `unknown` |
| smtp_message_id, smtp_response, error | text nullable | |
| queued_at, sent_at | timestamptz | |

### `shower_email_batches`
Added during the build. One row per blast: `id` (uuid), `kind`, `subject`, `note`,
`include_declined`, `created_at`. `shower_email_sends.batch_id` references it. This is what lets
a past batch show the subject and note it was sent with.

### `shower_assets`
`id`, `content_type`, `bytes` (bytea), `sha256`, `width`, `height`, `byte_size`, `created_at`.

### `shower_activity`
Same shape as `activity_events` with `invitee_id` in place of `party_id`. Types: `view`, `open`,
`submit`, `update`, `opt_out`, `email_sent`, `email_failed`, `admin_edit`, `link_copied`.

---

## 4. Guest side

### Routes
| path | purpose |
| --- | --- |
| `/shower/[token]` | Invitation page and RSVP form. Dynamic, `no-store`, noindex. |
| `/shower/[token]/calendar.ics` | Calendar file. Behind the token because it contains the address. |
| `/shower/[token]/unsubscribe` | Confirmation page; the opt-out itself is a POST. |
| `/shower/[token]/unsubscribe/one-click` | POST target of the `List-Unsubscribe` header. A page and a POST handler cannot share one path. |
| `/shower-assets/card/[sha256]` | Card image. Public, `Cache-Control: public, max-age=31536000, immutable`. |
| `/shower-assets/o/[openToken].gif` | Tracking pixel. `no-store`. |

The image and pixel sit outside `/shower/` so the `no-store` header rule for guest pages does not
apply to them. An unknown or malformed token returns the same 404 as any missing page. `robots.ts`
gains `/shower/` and `/shower-assets/`.

### Invitation page
Top to bottom: card image, title and hosts, date and time in the event timezone, venue and
address, details note, action row (Add to calendar, Open map), RSVP form, registry links.

States: RSVP not open, open, past deadline (read-only, "RSVP closed"), and cancelled (banner
"Event cancelled", no form).

### RSVP form and headcount
- "Attending": Yes / No.
- When `max_guests > 1` and the answer is yes: "Number attending", 1 to `max_guests`, and an
  optional "Additional guest names" text field.
- "Note to host", optional.
- Submitting again replaces the previous answer. The server action validates with zod, checks
  open/deadline/cancelled state, applies the existing `rsvpSubmit` rate limit keyed by IP, and
  writes a `submit` or `update` activity row.

### Add to calendar and map
- **`.ics`:** one `VEVENT` with a stable `UID`, `DTSTART`/`DTEND` in UTC, `SUMMARY`, `LOCATION`,
  `DESCRIPTION` (details note plus the guest's page URL), and `SEQUENCE` from `ics_sequence`. A
  cancelled event emits `STATUS:CANCELLED`, so re-downloading or re-importing removes it in most
  clients. Text values are escaped and lines folded at 75 octets per RFC 5545.
- **Google Calendar link:** `calendar.google.com/calendar/render?action=TEMPLATE` with `text`,
  `dates`, `location` and `details`.
- **Map link:** `https://www.google.com/maps/search/?api=1&query=<address>`, unless `map_url` is
  set. No embedded map, so no API key and no cost.
- The email links to these on the page. It does not attach the `.ics`; attachments on a batch of
  identical messages hurt spam scoring.

### Registry links
Rendered as a short list of labelled buttons on the page, and in the email when
`registry_in_email` is on. Links open in a new tab with `rel="noopener noreferrer"`.

### Host notification
After a response is saved, `after()` sends one plain email to each address in `notify_emails`:
who, yes or no, headcount, guest names, note, and running totals. It is sent only when the answer
actually changed. A failure is logged and never shown to the guest.

---

## 5. Admin area (`/shower/admin`)

### Auth
- `/shower/admin/login`, same form and rate limiting as the wedding login, checking
  `SHOWER_ADMIN_PASSWORD_HASH`.
- [lib/auth/session.ts](../lib/auth/session.ts) is generalized to take the cookie name and
  expected role. `requireShowerAdmin()` and `guardShowerAdminRoute()` join the existing helpers
  and are called in every page, action and route handler.
- [proxy.ts](../proxy.ts) matches `/shower/admin/:path*` and `/api/shower/admin/:path*` as well,
  picking the cookie and login URL by path prefix.
- `pnpm admin:password` already produces a hash that works for either variable.

### Screens
| path | contents |
| --- | --- |
| `/shower/admin` | Dashboard: invited, attending (people, not invites), declined, pending, action required. Recent activity. |
| `/shower/admin/event` | Event details form, registry links, notification addresses. |
| `/shower/admin/card` | Upload the card, preview the email and the guest page side by side. |
| `/shower/admin/guests` | Invitee table with the status funnel, filters, add/edit, CSV import. |
| `/shower/admin/guests/[id]` | One invitee: details, response (editable by the host), message history, activity. |
| `/shower/admin/send` | Select a kind, preview the message, review recipients, send. Past batches. |
| `/shower/admin/send/[batchId]` | Live progress for one blast. |
| `/shower/admin/responses` | Responses with notes and guest names, CSV export. |

### Card upload
- `POST /api/shower/admin/card`. PNG or JPEG only, checked by magic bytes, 5 MB maximum.
- Width and height are read from the file header. No server-side resizing, which keeps native
  image libraries out of the Alpine image.
- Guidance shown on the page: export at 1200 px wide, 5:7 portrait, under 1 MB. A warning appears
  above 1 MB, because mail clients load large images slowly.
- **Added after the build:** "Remove card" detaches the card from the event. The stored image is
  kept so emails already sent still show it. With no card, the email and guest page start at the
  title, and a send is allowed: the send screen shows "No card image" as a notice, not a blocker.
- A new upload gets a new hash, so its URL is new and nothing stale is cached. Emails already
  sent keep showing the old card because the old asset row is kept.

### Guest list
- Columns: name, email, headcount allowed, funnel status, response.
- **Funnel status**, the furthest stage reached: Not sent, Sent, Opened (approx.), Viewed,
  Responded. Bounced, Opted out and Sent by text show as badges.
- CSV import reuses `csv-parse` and the wizard pattern from the wedding import: columns `name`,
  `email`, `phone`, `max_guests`. Duplicate emails are reported, not merged.

### Copyable per-guest link
- Each row has **Copy link** and **Copy message**. The second copies the event title, date and
  link as plain text ("Bridal Shower for Anna, Sat Mar 14, 2:00 PM. Details and RSVP: <link>").
- Invitees with no email are valid. They are excluded from blasts and shown as "Link only".
- **Mark as sent** sets `shared_manually_at`, so they stop appearing as "Not sent".
- Viewed and Responded work the same for these guests, since both come from the page.

### Bounce flagging
- **Manual:** when a bounce message arrives in the sending mailbox, the host opens that invitee
  and clicks **Mark bounced**, with an optional note.
- **Automatic:** if MXroute rejects the recipient during the SMTP conversation, the send row is
  `failed` and the invitee is flagged.
- A flagged invitee shows a red "Bounced" badge, is excluded from every blast, and counts toward
  "Action required" on the dashboard.
- Correcting the email address clears the flag and makes the invitee eligible for the invitation
  again.
- The dashboard also lists **No activity**: sent more than 3 days ago, never opened, never
  viewed. These are the likely spam-folder cases to follow up by text.

---

## 6. Email

### Transport and configuration
New environment variables, added to `.env.example` and `docker-compose.yaml`:

```
SHOWER_ADMIN_PASSWORD_HASH=
SMTP_HOST=
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=
SHOWER_MAIL_FROM=shower@example.com
```

`SMTP_USER` and `SMTP_PASS` are optional, and `SMTP_SECURE=true|false` overrides the
port-based TLS choice. `nodemailer` is added to `serverExternalPackages`. Links in the email are built from the existing
`resolveSiteUrl()`. The send screen is disabled with an explanation if SMTP is not configured.

### Template
One React Email template with a `kind` prop.

- 600 px wide, single column, table layout, inline styles, web-safe font stack.
- Hidden preheader line ("You're invited: Saturday, March 14 at 2:00 PM").
- Card image at full width, linked to the guest page, with descriptive alt text and explicit
  `width`/`height`. Referenced by URL: Gmail strips base64 images.
- Host's message, then a details block: date, time, venue, address (linked to the map), RSVP-by
  date.
- Primary button "RSVP" and a secondary "Add to calendar", both to the guest page.
- Registry links when enabled.
- No footer. **Changed after the build:** the "Sent on behalf of" line, the reply instruction and
  the opt-out link were removed at the host's request, since the list is about 30 close friends
  and family. The `List-Unsubscribe` headers were removed with them. The opt-out page and its
  routes still exist but nothing links to them.
- Background and text colours set explicitly so dark mode does not invert the card's surround.
- A plain-text alternative part is always generated.
- Rendered HTML stays under 100 KB, the point at which Gmail clips a message.

Variants by `kind`:
- `invite`: as above.
- `reminder`: same layout, banner "Please RSVP by <date>", subject prefixed "Reminder:".
- `update`: banner "Updated details" with the host's what-changed note above the details block.
- `cancellation`: no card image or buttons; a short message from the host.

Headers: `From` with `from_name`, `Reply-To`, a generated `Message-ID` on the sending domain, and
`List-Unsubscribe` (https and mailto) with `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.

### Replies
The app sends mail and does not read any. Replies are handled in ordinary mailboxes.

- **Reply-to is a setting.** The event form has a "Reply-to address" field, stored in
  `reply_to`. It accepts one or more comma-separated addresses, each validated as an email
  address, so co-hosts can all receive replies. It can be changed at any time and applies to
  messages sent after the change.
- **Guest replies** go to `reply_to` when set, otherwise to the sending mailbox. The field's
  helper line states the fallback: "Blank: replies go to <SHOWER_MAIL_FROM>". The header applies
  to every kind of guest email, and the send preview shows the From and Reply-to that will be
  used.
- **A reply is not an RSVP.** A guest who replies "Attending" has not responded as far as the
  app knows. The host records it on the invitee's page, which sets the response and logs an
  `admin_edit`. The email footer states "To respond, use the RSVP button".
- **Bounces** return to the sending mailbox (the SMTP envelope sender), regardless of
  `reply_to`. Out-of-office replies may arrive at either address.
- **The sending mailbox must be read or forwarded.** Setup step: add a forwarder in MXroute from
  the sending mailbox to the host, so bounces and stray replies are seen. A no-reply address is
  not used.
- **Host notifications** set `Reply-To` to the guest's email when one is on file, so replying to
  a notification writes to that guest.

### Send screen and recipient rules
The send flow is three steps on one screen: select the kind, review the preview and recipient
list, confirm. The confirm button is below the preview and states the count ("Send to 42
recipients"). Cancellation requires typing the word CANCEL.

### Message preview
Selecting a kind (Invitation, Reminder, Details changed, Cancellation) shows the message for
that kind before anything is sent. Switching kind switches the preview, so all four templates
can be inspected from this screen without starting a send.

- **Same renderer as the send.** The preview calls the function the worker calls, with the
  current event details, card and host wording. What is shown is what is sent.
- **Header block** above the body: From, Reply-to, Subject, and the preheader line.
- **Body** in a sandboxed `<iframe srcDoc>`, so the email's styles and the admin's styles cannot
  affect each other and nothing in it can run script.
- **Width toggle:** Desktop (600 px) and Mobile (375 px).
- **Format toggle:** HTML and Plain text, since both parts are sent.
- **Preview as:** a selector listing the recipients for the chosen kind, defaulting to the
  first. The preview uses that invitee's name and personal links.
- **Live fields:** the what-changed note (Details changed) and the cancellation message are
  entered on this screen, and the preview updates as they are edited.
- **Differences from the sent message:** the tracking pixel is omitted, so previews never record
  an open. Links work and open the guest page in a new tab; views by a logged-in admin are
  already not counted.
- **Send test** sends the previewed message to an address the host enters, with "[Test]"
  prefixed to the subject. It is recorded as kind `test` and has no effect on any invitee.
- **Missing inputs** are listed in place of the confirm button: "Subject is required", "No
  recipients". (A missing card was a blocker in the first build and is now a notice.)

The card screen (`/shower/admin/card`) uses the same preview component, fixed to the Invitation
kind, next to the guest-page preview.

Each batch stores the subject and any host-entered note it was sent with, so a past batch's page
can show what that message said.

Every kind excludes invitees with no email, flagged as bounced, or opted out. Beyond that
(as built, the Invitation also skips guests marked "sent manually" and guests whose earlier
invitation is still unresolved after a restart; the send screen lists everyone excluded with
the reason):

| kind | recipients |
| --- | --- |
| Invitation | Never successfully sent an invitation. Safe to run again after adding guests. |
| Reminder | Invitation sent, status still pending. Warns if any were reminded in the last 3 days. |
| Details changed | Invitation sent, status attending or pending. Checkbox to include declined. Requires a what-changed note. |
| Cancellation | Invitation sent, status attending or pending. Checkbox to include declined. |

Saving a change to the date, time, venue or address after invitations have gone out increments
`ics_sequence` and shows a prompt linking to the "Details changed" send. Setting the event to
cancelled does the same for the cancellation send. Neither sends anything by itself.

### Sending mechanics
1. Confirming inserts one `queued` row per recipient under a new `batch_id`, in one transaction.
2. A worker drains the queue: claim a row (`queued` to `sending`), send, record `sent` with the
   SMTP response or `failed` with the error, wait 5 seconds, repeat. One message every 5 seconds
   is the fixed rate (`SEND_INTERVAL_MS` in `lib/shower/`), so 60 guests take about 5 minutes.
   Only one worker runs at a time, guarded by a Postgres advisory lock.
3. The worker is started from the action with `after()` and again from
   [instrumentation.ts](../instrumentation.ts) at boot, so a batch interrupted by a deploy
   resumes.
4. A row found in `sending` at boot is set to `unknown` and is not retried automatically. The
   host sees it and chooses to resend, since a duplicate invitation is worse than a short delay.
5. Added during the build: after three mail-server errors in a row (not recipient rejections),
   everything still queued is marked failed, so an unreachable server ends the batch in seconds
   instead of failing every message 5 seconds apart. **Retry failed** re-queues them.
6. Added during the build: each message re-checks its invitee when its turn comes, and is
   skipped if the address was removed, flagged as bounced, or opted out since queueing.

The delay keeps a full guest list far below MXroute's hourly outbound cap and avoids a burst of
identical messages.

### Send progress
Confirming a send goes straight to a progress view for that batch, at
`/shower/admin/send/[batchId]`.

- A progress bar with "18 of 42 sent", the estimated time remaining (queued count times 5
  seconds), and a count of failures.
- Below it, the recipient list with a per-row state: Queued, Sending, Sent (with the time), or
  Failed (with the SMTP error).
- A small client component refreshes the server-rendered view every 2 seconds while anything is
  queued or sending, and stops when the batch is finished.
- Sending happens on the server, so closing the tab or navigating away does not interrupt it.
  The send screen and dashboard show a "Sending in progress" banner linking back to the batch.
- **Cancel remaining** removes the remaining `queued` rows. Messages already sent stay sent.
- When finished: a summary, with **Retry failed** if any failed. Rows left `unknown` by a
  restart are listed separately with a per-row resend.
- A second blast cannot be started while one is in progress.
- Past batches stay listed on the send screen with their kind, date and counts.

### Read receipts
- **Opened:** the pixel request records `first_opened_at` and increments `open_count` on the
  invitee, via the message's `open_token`. Labelled "approx." everywhere it appears, with a
  tooltip: Apple Mail fetches images without the guest reading, and many clients block images.
- **Viewed:** a small client component on the guest page posts once on mount. Skipped when the
  visitor holds a shower admin session, so the host's own previews do not count.
- Viewed and Responded are the signals to act on. Opened is a hint.

### Opt-out
The footer link opens a confirmation page; confirming (or a mail client's one-click POST) sets
`email_opt_out`. The guest's page and RSVP keep working. The host sees the badge and can follow
up another way.

---

## 7. Interface copy

All text the app itself produces, in the admin, on the guest page and in the fixed parts of the
emails, is written as neutral product copy. This applies to labels, buttons, headings, empty
states, confirmations, errors, tooltips and email boilerplate.

Rules:
- Labels are nouns or short noun phrases: "Attending", "Number attending", "Note to host". Not
  questions addressed to the reader.
- Buttons are a verb, or verb and object: "Save", "Send test", "Send to 42 recipients", "Copy
  link", "Mark bounced".
- Status values are one or two words: "Not sent", "Sent", "Opened (approx.)", "Viewed",
  "Responded", "Bounced", "Opted out", "Failed".
- Confirmations state the result: "Response saved." "42 messages queued." "Card updated."
- Errors state what is wrong and, where there is one, the fix: "Enter a valid email address."
  "File exceeds 5 MB." "SMTP is not configured."
- Empty states state the fact and offer the action: "No invitees." with an "Add invitee" button.
- No first person, no greetings, no exclamation marks, no emoji, no filler ("Oops", "Great",
  "All set", "Just", "Let's", "Don't worry"), and no explanations of what the software is doing
  beyond a short helper line under a field.
- Helper lines under a field are fragments stating a constraint or default: "Optional",
  "Required to send", "Maximum 3, including invitee", "Comma-separated. Default: <address>".
  They do not describe what the software does or reassure the reader.
- Sentence case throughout. No trailing period on labels, buttons, statuses or one-fragment
  helper lines.

Examples:

| avoid | use |
| --- | --- |
| Will you be there? | Attending |
| Who's coming with you? | Additional guest names |
| Thanks! We've got your RSVP. | Response saved. |
| Oops, something went wrong sending that. | Message failed: <SMTP error> |
| You haven't added any guests yet. | No invitees. |
| Ready to send? This will email 42 people. | Send to 42 recipients |
| No sign of life | No activity |
| Optional. For reference; nothing is sent to it. | Optional |
| Sending continues on the server if this page is closed. | Sending continues if this page is closed |
| Separate several with commas. Blank: replies go to the sending mailbox. | Comma-separated. Default: <address> |

The warmth in an invitation comes from the host's own words and the card. Three fields are
written by the host and shown verbatim: `email_subject`, `email_message` and `details_note`.
These ship empty, with no pre-filled sample wording, and the invitation cannot be sent until the
subject is set. Everything around them (the details block, button labels, footer, reminder and
update banners) follows the rules above: "RSVP", "Add to calendar", "RSVP by March 1", "Updated
details", "Event cancelled".

The existing wedding admin's copy is the reference for tone where a comparable screen exists.

---

## 8. Hardening checklist

- Every `/shower/admin` page, action and route handler calls the shower auth helper. The proxy
  is not the boundary.
- A wedding admin cookie is rejected by shower admin routes, and the reverse. Covered by a test.
- Tokens come from `crypto.randomBytes`. Token lookups are rate limited by IP.
- No state change on any GET: RSVP, opt-out and view tracking are all POSTs.
- Header rules for `/shower/:path*` and `/shower/admin/:path*` match the existing `/rsvp` and
  `/admin` rules (`no-store`, noindex, and `X-Frame-Options: DENY` for admin).
- Guest-supplied text is escaped in the notification email and the CSV export (formula
  injection: prefix cells starting with `=`, `+`, `-`, `@`).
- Registry and map URLs are validated as https before being stored or rendered.
- Upload: type by magic bytes, size cap, never served with a guessed content type.
- SMTP credentials are read server-side only and never logged.
- Pixel and image routes return quickly and identically for unknown tokens.

---

## 9. Before the first send

Not code, but required for the email to land:

1. Choose the sending domain. Prefer the one the site is served on, so the From address and the
   links match.
2. Create the sending mailbox in MXroute, and forward it to the host so bounces and replies are
   seen.
3. DNS: SPF including MXroute, DKIM enabled in the MXroute panel with the key published, and a
   DMARC record (`p=none` is enough).
4. If the domain is new, send ordinary mail from it for a couple of weeks first.
5. Export the card artwork to the size in section 5.
6. Send the test to Gmail, Outlook and iCloud addresses. Check inbox placement, that DKIM
   passes, and how the card looks with images blocked and in dark mode.

---

## 10. Implementation phases

1. **Foundation.** Schema and migration, generalized session helpers, proxy matcher, login,
   admin shell, event details form.
2. **Guest page.** Card upload and serving, `/shower/[token]`, RSVP form with headcount and
   note, calendar file, Google Calendar and map links, registry links.
3. **Guest list.** Table, add/edit, CSV import, copy link and copy message, mark sent by text.
4. **Invitation email.** Template, SMTP transport, preview, test send, queue and worker,
   invitation blast, pixel and view beacon, funnel status.
5. **Follow-ups.** Reminder, details-changed and cancellation sends, host notifications, bounce
   flagging and "no sign of life", opt-out, responses page and export.
6. **Hardening.** Checklist in section 8, the inbox tests in section 9, a copy pass against section 7, README section.

Tests (vitest, alongside the existing ones): `.ics` output including escaping, folding and the
cancelled form; recipient selection for each send kind; token generation; template render for
each kind staying under the size limit; integration tests with the existing DB harness for RSVP
submission, queue claiming and the double-send guard.

---

## 11. Decisions and open assumptions

Confirmed:
- **Separate shower admin password.** The wedding admin password does not open the shower admin.
- **Yes / No only.** No "Maybe".
- **MXroute over SMTP.** The volume is small enough that their limits are not a concern.
- **One message every 5 seconds**, with a live progress view.

Still assumed:
- **Sending domain not yet chosen.** Section 9 applies either way.
- **One event.** `shower_event` is a single row. A second event would mean adding an event id to
  the three tables that reference it.
- **English, one timezone.** Times are shown in the event's timezone with no per-guest
  conversion.
