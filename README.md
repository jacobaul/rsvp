# Wedding site and RSVP system

Next.js 16 app for the wedding site, with a code-based RSVP flow for guests and
a password-protected admin area for managing the invite list, QR codes,
responses, and an activity log.

The design notes behind this live in [docs/rsvp-admin-plan.md](docs/rsvp-admin-plan.md).

The same deployment also carries a separate emailed invitation for the bridal
shower, with its own guest list and its own admin area. See
[Bridal shower e-vite](#bridal-shower-e-vite) below and
[docs/shower-evite-plan.md](docs/shower-evite-plan.md).

## How the RSVP flow works

Each invited party gets one card carrying a QR code and an eight-character
access code, printed as `ABCD-EFGH`. The QR code links to `/rsvp/ABCD-EFGH`.
Guests who cannot scan can type the code at `/rsvp` instead. The code is the
only credential, so guests never create an account or a password.

On that page a party sees everyone on their invitation, answers for each guest
(ceremony, reception, both, or unable to attend), notes any allergies or
dietary restrictions, names any additional guests their invitation allows, and
leaves an email address. They can come back to the same link and change any of it until
the deadline.

Every visit to a party's link is recorded, including visits that end without a
submission, so the admin can tell the difference between "has not looked" and
"looked and did not reply".

## Getting started

Requires Node 22+ and pnpm 10.

```bash
pnpm install
docker compose -f docker-compose.dev.yaml up -d db   # local Postgres
cp .env.example .env                                  # then fill it in
pnpm admin:password 'a-long-admin-password'           # paste the output into .env
pnpm db:migrate
pnpm db:seed                                          # optional sample parties
pnpm dev
```

Open http://localhost:3000 for the site and http://localhost:3000/admin for the
admin area. The seed script prints the access codes it generated so you can try
the guest flow immediately.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. |
| `DATABASE_SSL` | `require` (default), `verify-full`, `prefer`, or `disable`. Use `disable` only for the local container. |
| `SESSION_SECRET` | Signs the admin session cookie. Generate with `openssl rand -base64 32`. |
| `ADMIN_PASSWORD_HASH` | Output of `pnpm admin:password`, pasted unquoted. The plaintext password is never stored. |
| `NEXT_PUBLIC_SITE_URL` | Fallback base URL for QR codes when the admin Settings page has none. |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Travel page map. |
| `TUNNEL_TOKEN` | Cloudflare tunnel, production only. |
| `SHOWER_ADMIN_PASSWORD_HASH` | Shower admin password. Output of `pnpm admin:password`, pasted unquoted. Separate from `ADMIN_PASSWORD_HASH`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Outgoing mail for the shower. Port 465 uses implicit TLS; other ports use STARTTLS when offered. |
| `SHOWER_MAIL_FROM` | The sending mailbox. Sending is disabled until this and `SMTP_HOST` are set. |

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Development server. |
| `pnpm build` | Production build. Succeeds with no database reachable. |
| `pnpm test` | Unit and integration tests. |
| `pnpm typecheck` | TypeScript, no emit. |
| `pnpm lint` | ESLint. |
| `pnpm db:generate` | Generate a migration after changing the schema. |
| `pnpm db:migrate` | Apply migrations manually. The server also does this at startup. |
| `pnpm db:studio` | Drizzle Studio, a browser UI over the data. |
| `pnpm db:seed` | Reset to sample parties. Development only, it deletes existing parties. |
| `pnpm admin:password` | Hash an admin password for `.env`. |

## Admin area

Sign in at `/admin/login` with the password whose hash is in
`ADMIN_PASSWORD_HASH`. There is one shared password, not per-person accounts.
If the sign-in page reports that the hash is not valid, regenerate it with
`pnpm admin:password` and paste the new value in unquoted.

- **Dashboard** shows party and guest counts, every allergy and dietary
  restriction reported by an attending guest, a response curve, and a "needs
  attention" list covering parties that opened their invite repeatedly without
  replying.
- **Parties** lists everyone with search, status and tag filters, and sorting.
  Select rows to generate QR codes or regenerate codes in bulk.
- **Party detail** edits the party and its guests, shows the QR code and link,
  lets you fill in an RSVP on a guest's behalf, and shows that party's full
  history with a before-and-after view of every change.
- **Import** brings in a guest list from CSV in two steps, showing exactly what
  will be created, updated, or skipped before anything is written.
- **QR codes** previews every code, downloads a ZIP of SVG and PNG files with a
  manifest, exports a mail-merge CSV, and offers a printable sheet.
- **Responses** is a guest-level table with filters, including one for guests
  who reported a restriction, and a CSV export shaped for a caterer or seating
  chart.
- **Activity** is the full log, filterable by event type, date range, and IP.
- **Settings** controls whether RSVPs are open, the deadline, the site URL used
  in QR codes, and the event names.

### Importing a guest list

One row per guest. Rows sharing a `party` value become a single invitation with
a single code.

```csv
party,first_name,last_name,plus_ones_allowed,email,phone,tags,notes,code
The Aulenback Family,Robert,Aulenback,0,robert@example.com,,groom-family,,
The Aulenback Family,Susan,Aulenback,0,,,groom-family,,
Sam Rivera,Sam,Rivera,2,,,work,Met at the conference,
```

Only `party` and `first_name` are required. `plus_ones_allowed` is how many
extra guests the party may bring, 0 to 3; the older `plus_one_allowed` header
with yes/no still works and counts as 1. Leave `code` blank to generate one;
fill it in to preserve a code that is already on a printed card. When a party
name already exists you choose whether to skip it, update its details and add
missing guests, or replace its guest list entirely.

### Printing cards

1. Set the site URL in Settings first. QR codes encode a full URL, and changing
   it later breaks every card already printed.
2. Import or add the parties.
3. Download the ZIP from the QR codes page. Files are named
   `party-slug__CODE.svg` so a designer can match art to party, and the included
   `manifest.csv` maps party to code to URL for a mail merge.

## Deployment

Production runs the standalone build as a container behind a Cloudflare tunnel,
against an existing Postgres server. See [docker-compose.yaml](docker-compose.yaml).

The database and role must already exist, and the role needs `CREATE` on its
schema. The app applies its own migrations at startup from
[instrumentation.ts](instrumentation.ts), retrying briefly if the database is
not yet accepting connections, so no separate migration step is needed in the
deploy.

`stop_grace_period` is set to 20 seconds so in-flight requests and deferred
activity-log writes finish before the container exits.

### Build arguments

`NEXT_PUBLIC_*` values are compiled into the JavaScript sent to the browser
rather than read at runtime, so they must be present when the image is built.
Supplying them only to the running container leaves `undefined` baked into the
bundle, which is what makes the map fall back to its "coming soon" panel.

`docker-compose.yaml` passes them as build args, so a build from the compose
file picks them up from your environment:

```bash
docker compose build
```

Building the image directly needs them spelled out:

```bash
docker build \
  --build-arg NEXT_PUBLIC_GOOGLE_MAPS_API_KEY="$NEXT_PUBLIC_GOOGLE_MAPS_API_KEY" \
  --build-arg NEXT_PUBLIC_SITE_URL="$NEXT_PUBLIC_SITE_URL" \
  -t docker.abck.ca/rsvp:latest .
```

Changing either value means rebuilding the image; restarting the container is
not enough. Both are public by design, since they reach every visitor's
browser, so restrict the Maps key by HTTP referrer rather than treating it as
a secret.

### Backups

The wider server's backup regime covers the data. To take a snapshot before a
risky import or a bulk code regeneration:

```bash
pg_dump "$DATABASE_URL" -Fc -f rsvp-$(date +%F).dump
pg_restore -d "$DATABASE_URL" --clean rsvp-2027-01-09.dump
```

## Notes for future work

- **There is no meal choice.** Guests give a single free-text allergies and
  dietary restrictions note instead, which the dashboard and the responses
  export collect for the caterer. Notes are cleared for anyone who declines,
  since there is nothing to cater for.
- **Additional guests are capped per party.** The allowance lives on the party
  row as a count, bounded by a database check constraint and by `MAX_PLUS_ONES`
  in the schema. Raising the cap means changing both. Guests name their own
  extras, so the server clamps every submission to the party's allowance rather
  than trusting the form.
- **Access codes are credentials.** Anyone with a code can see and change that
  party's response. Codes are eight characters from a 32-symbol alphabet with no
  ambiguous glyphs, giving 40 bits of entropy, and lookups are rate limited per
  IP. Failed lookups are logged so code guessing is visible in the activity log.
- **Cache Components is not enabled**, so any page reading the database must
  stay dynamic or Next will try to render it at build time, when the Docker
  builder has no database. Admin pages get this from reading cookies, plus a
  `force-dynamic` export on the admin layout. The database client connects
  lazily for the same reason.
- **A `"use server"` file may only export async functions.** Form state types
  and their initial values live in separate `*-state.ts` modules.
- **Never put a `$` in a value in `.env`.** Next.js loads env files through
  dotenv-expand, which replaces `$name` with an empty string. That silently
  corrupted the admin password hash, which is why it uses `.` as its field
  separator. If you add a secret containing `$`, escape it as `\$`.
- Integration tests create a throwaway database per test file from the real
  migrations, and skip themselves when no Postgres is reachable.

## Bridal shower e-vite

A second, independent feature in the same deployment: an emailed invitation
with a personal RSVP page per guest. It shares nothing with the wedding's
parties and guests, and it has its own admin at `/shower/admin` with its own
password. Neither admin session opens the other area.

### How it works

Each invitee gets a private link, `/shower/<token>`. The email shows the card
artwork, the event details and an RSVP button that opens that link. On the page
a guest answers Yes or No, gives a headcount if their invitation allows more
than one, and can leave a note. They can change the answer until the deadline.

### Setting it up

1. Set `SHOWER_ADMIN_PASSWORD_HASH`, the `SMTP_*` variables and
   `SHOWER_MAIL_FROM`, then restart. The site URL in the wedding admin's
   Settings is used for every link in the emails, so it must be the public
   address.
2. Sign in at `/shower/admin/login`.
3. **Event**: title, hosts, date and time, venue, RSVP deadline, registry
   links, the email subject and message, the reply-to address, and who is
   notified when a guest responds.
4. **Card**: upload the artwork as a PNG or JPEG. Recommended 1200 px wide,
   5:7 portrait, under 1 MB. This screen previews the email and the guest page.
5. **Guests**: add invitees one at a time or import a CSV with the columns
   `name`, `email`, `phone`, `max_guests`. Only `name` is required. An invitee
   with no email is "link only": copy their link and send it yourself.
6. **Send**: pick the message type, check the preview and the recipient list,
   send a test to yourself, then send.

Before the first real send, the sending domain needs SPF, DKIM and DMARC
records, and the sending mailbox should forward to the host, because bounces
return to it. The checklist is in section 9 of the plan.

### Sending

- Four message types: Invitation, Reminder, Details changed, Cancellation.
  Each has fixed recipient rules, shown on the send screen along with who is
  excluded and why.
- Messages go out one every 5 seconds from a queue held in the database. The
  progress page updates by itself, and sending continues if it is closed.
- Running Invitation again only reaches guests who have not had one, so it is
  safe after adding people.
- If the server restarts mid-send, the queue resumes at boot. The one message
  that was in flight is marked Unknown and is not retried automatically; the
  batch page offers Resend or Mark failed for it.
- After three mail-server errors in a row the rest of the batch is failed, and
  can be retried from the batch page once the server is reachable.

### What the statuses mean

| Status | Source | Reliability |
| --- | --- | --- |
| Sent | The mail server accepted the message. | Not proof it reached the inbox. |
| Opened (approx.) | A 1x1 image in the email was fetched. | A hint. Apple Mail fetches it unread; many apps block it. |
| Viewed | A script on the guest page reported in. | Reliable. Link scanners and the host's own visits are not counted. |
| Responded | The guest submitted the form, or the host recorded an answer. | Exact. |
| Bounced | Set by the host, or automatically when the server rejects the address. | Excluded from all email until the address is corrected. |
| No activity | Sent over 3 days ago, not opened, not viewed. | Likely in a spam folder. Follow up another way. |

A reply to the invitation email is not an RSVP. Record it on that guest's page
under Response.
