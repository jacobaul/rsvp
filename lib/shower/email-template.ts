import type {
  RegistryLink,
  ShowerBlastKind,
  ShowerInviteeStatus,
} from "@/lib/db/schema";

import { formatDateOnly, formatLongDate, formatTimeRange } from "./format";
import {
  cardImageUrl,
  guestPageUrl,
  isHttpsUrl,
  openPixelUrl,
  resolveMapUrl,
} from "./links";

/**
 * The one email template. Hand-written table markup with inline styles, which
 * is what mail clients (Outlook's Word renderer in particular) need. This
 * module is pure: the preview and the send worker call the same function, so
 * what the host previews is what is sent.
 */

export type TemplateEvent = {
  title: string;
  hostNames: string;
  startsAt: Date | null;
  endsAt: Date | null;
  timezone: string;
  venueName: string;
  address: string;
  mapUrl: string | null;
  detailsNote: string | null;
  rsvpDeadline: Date | null;
  registryLinks: RegistryLink[];
  registryInEmail: boolean;
  emailSubject: string;
  emailMessage: string;
  accentColor: string;
};

export type TemplateCard = {
  sha256: string;
  width: number;
  height: number;
};

export type TemplateInput = {
  kind: ShowerBlastKind;
  event: TemplateEvent;
  invitee: { name: string; token: string; status: ShowerInviteeStatus };
  /** Site origin, no trailing slash needed. */
  baseUrl: string;
  card: TemplateCard | null;
  /** The what-changed note, or the cancellation message. */
  note: string | null;
  /** Null omits the tracking pixel, as the preview and test sends do. */
  openToken: string | null;
  /** Prefixes the subject with "[Test]". */
  test?: boolean;
};

export type RenderedEmail = {
  subject: string;
  preheader: string;
  html: string;
  text: string;
};

/** Gmail clips a message whose HTML exceeds roughly this size. */
export const MAX_EMAIL_HTML_BYTES = 100_000;

const CONTENT_WIDTH = 600;
const PAGE_BG = "#f4f2ee";
const PANEL_BG = "#ffffff";
const TEXT = "#262626";
const MUTED = "#6b6b6b";
const RULE = "#e3dfd8";
const SERIF = "Georgia, 'Times New Roman', Times, serif";
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const DEFAULT_ACCENT = "#3f4a44";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escaped, with the writer's line breaks kept. */
function multiline(value: string): string {
  return escapeHtml(value.trim()).replace(/\r\n|\r|\n/g, "<br>");
}

export function normalizeAccent(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();

  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : DEFAULT_ACCENT;
}

/** White on dark accents, near-black on light ones, so the button stays legible. */
export function readableTextOn(hex: string): string {
  const colour = normalizeAccent(hex);
  const channel = (start: number) => {
    const value = parseInt(colour.slice(start, start + 2), 16) / 255;

    return value <= 0.03928
      ? value / 12.92
      : Math.pow((value + 0.055) / 1.055, 2.4);
  };

  const luminance =
    0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);

  return luminance > 0.45 ? "#1f1f1f" : "#ffffff";
}

export function buildSubject(
  kind: ShowerBlastKind,
  event: Pick<TemplateEvent, "emailSubject" | "title">,
  test = false,
): string {
  const base = event.emailSubject.trim() || event.title.trim();
  let subject: string;

  switch (kind) {
    case "reminder":
      subject = `Reminder: ${base}`;
      break;
    case "update":
      subject = `Updated: ${base}`;
      break;
    case "cancellation":
      subject = `Cancelled: ${event.title.trim() || base}`;
      break;
    default:
      subject = base;
  }

  return test ? `[Test] ${subject}` : subject;
}

type Derived = {
  dateLine: string | null;
  timeLine: string | null;
  deadlineLine: string | null;
  mapUrl: string | null;
  addressLines: string[];
  pageUrl: string;
  registry: RegistryLink[];
  buttonLabel: string;
  banner: string | null;
};

function derive(input: TemplateInput): Derived {
  const { event, invitee, baseUrl, kind } = input;
  const dateLine = event.startsAt
    ? formatLongDate(event.startsAt, event.timezone)
    : null;
  const timeLine = event.startsAt
    ? formatTimeRange(event.startsAt, event.endsAt, event.timezone)
    : null;
  const deadlineLine = event.rsvpDeadline
    ? formatDateOnly(event.rsvpDeadline, event.timezone)
    : null;

  let banner: string | null = null;

  if (kind === "reminder") {
    banner = deadlineLine ? `Please RSVP by ${deadlineLine}` : "RSVP requested";
  } else if (kind === "update") {
    banner = "Updated details";
  } else if (kind === "cancellation") {
    banner = "Event cancelled";
  }

  return {
    dateLine,
    timeLine,
    deadlineLine,
    mapUrl: resolveMapUrl(event),
    addressLines: event.address
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
    pageUrl: guestPageUrl(baseUrl, invitee.token),
    registry: event.registryInEmail
      ? event.registryLinks.filter((link) => isHttpsUrl(link.url))
      : [],
    buttonLabel: invitee.status === "pending" ? "RSVP" : "View invitation",
    banner,
  };
}

function buildPreheader(input: TemplateInput, derived: Derived): string {
  const { event, kind } = input;
  const when = [derived.dateLine, derived.timeLine].filter(Boolean).join(" at ");

  if (kind === "cancellation") {
    return [`Event cancelled`, event.title.trim()].filter(Boolean).join(": ");
  }

  if (kind === "reminder" && derived.banner) {
    return [derived.banner, when].filter(Boolean).join(". ");
  }

  if (kind === "update") {
    return ["Updated details", when].filter(Boolean).join(". ");
  }

  return [when, event.venueName.trim()].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

function row(inner: string, padding = "0 40px"): string {
  return `<tr><td class="pad" style="padding:${padding};">${inner}</td></tr>`;
}

function detailRow(label: string, valueHtml: string): string {
  return `<tr>
<td valign="top" width="96" style="padding:10px 0;border-top:1px solid ${RULE};font-family:${SANS};font-size:11px;line-height:20px;letter-spacing:1.5px;text-transform:uppercase;color:${MUTED};">${escapeHtml(label)}</td>
<td valign="top" style="padding:10px 0;border-top:1px solid ${RULE};font-family:${SANS};font-size:15px;line-height:22px;color:${TEXT};">${valueHtml}</td>
</tr>`;
}

function button(label: string, href: string, accent: string): string {
  const textColour = readableTextOn(accent);

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" class="btn" style="margin:0 auto;">
<tr><td align="center" bgcolor="${accent}" style="background-color:${accent};border-radius:2px;">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 40px;font-family:${SANS};font-size:14px;font-weight:bold;line-height:20px;letter-spacing:2px;text-transform:uppercase;color:${textColour};text-decoration:none;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

function renderHtml(
  input: TemplateInput,
  derived: Derived,
  subject: string,
  preheader: string,
): string {
  const { event, kind, card, baseUrl } = input;
  const accent = normalizeAccent(event.accentColor);
  const title = event.title.trim();
  const note = input.note?.trim() ?? "";
  const cancelled = kind === "cancellation";
  const rows: string[] = [];

  if (derived.banner) {
    rows.push(
      `<tr><td align="center" bgcolor="${accent}" style="background-color:${accent};padding:12px 24px;font-family:${SANS};font-size:12px;font-weight:bold;line-height:18px;letter-spacing:2px;text-transform:uppercase;color:${readableTextOn(accent)};">${escapeHtml(derived.banner)}</td></tr>`,
    );
  }

  if (card && !cancelled) {
    const height = Math.round((CONTENT_WIDTH * card.height) / card.width);
    const alt = [title, derived.dateLine, derived.timeLine, event.venueName.trim()]
      .filter(Boolean)
      .join(". ");

    rows.push(
      `<tr><td style="padding:0;font-size:0;line-height:0;"><a href="${escapeHtml(derived.pageUrl)}" style="text-decoration:none;"><img src="${escapeHtml(cardImageUrl(baseUrl, card.sha256))}" width="${CONTENT_WIDTH}" height="${height}" alt="${escapeHtml(alt)}" style="display:block;width:100%;max-width:${CONTENT_WIDTH}px;height:auto;border:0;font-family:${SANS};font-size:15px;line-height:22px;color:${TEXT};"></a></td></tr>`,
    );
  }

  if (title) {
    rows.push(
      row(
        `<h1 style="margin:0;font-family:${SERIF};font-size:30px;line-height:38px;font-weight:normal;color:${TEXT};text-align:center;">${escapeHtml(title)}</h1>`,
        "36px 40px 0",
      ),
    );
  }

  if (event.hostNames.trim() && !cancelled) {
    rows.push(
      row(
        `<p style="margin:0;font-family:${SANS};font-size:12px;line-height:20px;letter-spacing:1.5px;text-transform:uppercase;color:${MUTED};text-align:center;">Hosted by ${escapeHtml(event.hostNames.trim())}</p>`,
        "10px 40px 0",
      ),
    );
  }

  if (cancelled) {
    const when = [derived.dateLine, derived.timeLine].filter(Boolean).join(", ");

    if (when) {
      rows.push(
        row(
          `<p style="margin:0;font-family:${SANS};font-size:15px;line-height:24px;color:${MUTED};text-align:center;">Scheduled for ${escapeHtml(when)}</p>`,
          "12px 40px 0",
        ),
      );
    }

    if (note) {
      rows.push(
        row(
          `<p style="margin:0;font-family:${SANS};font-size:16px;line-height:26px;color:${TEXT};">${multiline(note)}</p>`,
          "28px 40px 0",
        ),
      );
    }
  } else {
    if (kind === "update" && note) {
      rows.push(
        row(
          `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td style="padding:16px 20px;border-left:3px solid ${accent};background-color:${PAGE_BG};font-family:${SANS};font-size:15px;line-height:24px;color:${TEXT};">${multiline(note)}</td></tr></table>`,
          "28px 40px 0",
        ),
      );
    }

    if (event.emailMessage.trim()) {
      rows.push(
        row(
          `<p style="margin:0;font-family:${SANS};font-size:16px;line-height:26px;color:${TEXT};">${multiline(event.emailMessage)}</p>`,
          "28px 40px 0",
        ),
      );
    }

    const details: string[] = [];

    if (derived.dateLine) {
      details.push(detailRow("Date", escapeHtml(derived.dateLine)));
    }

    if (derived.timeLine) {
      details.push(detailRow("Time", escapeHtml(derived.timeLine)));
    }

    if (event.venueName.trim() || derived.addressLines.length > 0) {
      const lines = [
        event.venueName.trim()
          ? `<strong>${escapeHtml(event.venueName.trim())}</strong>`
          : "",
        ...derived.addressLines.map(escapeHtml),
      ].filter(Boolean);

      if (derived.mapUrl) {
        lines.push(
          `<a href="${escapeHtml(derived.mapUrl)}" style="color:${accent};text-decoration:underline;">Open map</a>`,
        );
      }

      details.push(detailRow("Location", lines.join("<br>")));
    }

    if (derived.deadlineLine) {
      details.push(detailRow("RSVP by", escapeHtml(derived.deadlineLine)));
    }

    if (details.length > 0) {
      rows.push(
        row(
          `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-bottom:1px solid ${RULE};">${details.join("")}</table>`,
          "28px 40px 0",
        ),
      );
    }

    if (event.detailsNote?.trim()) {
      rows.push(
        row(
          `<p style="margin:0;font-family:${SANS};font-size:15px;line-height:24px;color:${TEXT};">${multiline(event.detailsNote)}</p>`,
          "24px 40px 0",
        ),
      );
    }

    rows.push(row(button(derived.buttonLabel, derived.pageUrl, accent), "32px 40px 0"));

    rows.push(
      row(
        `<p style="margin:0;font-family:${SANS};font-size:14px;line-height:22px;text-align:center;"><a href="${escapeHtml(`${derived.pageUrl}#calendar`)}" style="color:${accent};text-decoration:underline;">Add to calendar</a></p>`,
        "16px 40px 0",
      ),
    );

    if (derived.registry.length > 0) {
      const links = derived.registry
        .map(
          (link) =>
            `<a href="${escapeHtml(link.url)}" style="color:${accent};text-decoration:underline;">${escapeHtml(link.label)}</a>`,
        )
        .join(" &nbsp;&middot;&nbsp; ");

      rows.push(
        row(
          `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td align="center" style="padding-top:24px;border-top:1px solid ${RULE};font-family:${SANS};font-size:11px;line-height:20px;letter-spacing:1.5px;text-transform:uppercase;color:${MUTED};">Registry</td></tr><tr><td align="center" style="padding-top:6px;font-family:${SANS};font-size:15px;line-height:24px;color:${TEXT};">${links}</td></tr></table>`,
          "32px 40px 0",
        ),
      );
    }
  }

  rows.push(`<tr><td style="padding:0;height:40px;font-size:0;line-height:0;">&nbsp;</td></tr>`);

  const pixel = input.openToken
    ? `<img src="${escapeHtml(openPixelUrl(baseUrl, input.openToken))}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;">`
    : "";

  // Zero-width padding stops clients from pulling body text into the preview.
  const preheaderPad = "&#847;&zwnj;&nbsp;".repeat(60);

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${escapeHtml(subject)}</title>
<style>
:root { color-scheme: light only; }
body { margin: 0; padding: 0; }
table { border-collapse: collapse; }
img { border: 0; outline: none; text-decoration: none; }
@media only screen and (max-width: 620px) {
  .container { width: 100% !important; }
  .pad { padding-left: 24px !important; padding-right: 24px !important; }
  .outer { padding: 0 !important; }
  .btn { width: 100% !important; }
  .btn a { display: block !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background-color:${PAGE_BG};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}${preheaderPad}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${PAGE_BG}" style="background-color:${PAGE_BG};">
<tr><td align="center" class="outer" style="padding:32px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${CONTENT_WIDTH}" class="container" bgcolor="${PANEL_BG}" style="width:${CONTENT_WIDTH}px;max-width:${CONTENT_WIDTH}px;background-color:${PANEL_BG};">
${rows.join("\n")}
</table>
</td></tr>
</table>
${pixel}
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------

function renderText(input: TemplateInput, derived: Derived): string {
  const { event, kind } = input;
  const note = input.note?.trim() ?? "";
  const cancelled = kind === "cancellation";
  const blocks: string[] = [];

  if (derived.banner) {
    blocks.push(derived.banner.toUpperCase());
  }

  const heading = [event.title.trim()];

  if (event.hostNames.trim() && !cancelled) {
    heading.push(`Hosted by ${event.hostNames.trim()}`);
  }

  blocks.push(heading.filter(Boolean).join("\n"));

  if (cancelled) {
    const when = [derived.dateLine, derived.timeLine].filter(Boolean).join(", ");

    if (when) {
      blocks.push(`Scheduled for ${when}`);
    }

    if (note) {
      blocks.push(note);
    }
  } else {
    if (kind === "update" && note) {
      blocks.push(note);
    }

    if (event.emailMessage.trim()) {
      blocks.push(event.emailMessage.trim());
    }

    const details: string[] = [];

    if (derived.dateLine) {
      details.push(`Date: ${derived.dateLine}`);
    }

    if (derived.timeLine) {
      details.push(`Time: ${derived.timeLine}`);
    }

    const location = [event.venueName.trim(), ...derived.addressLines].filter(
      Boolean,
    );

    if (location.length > 0) {
      details.push(`Location: ${location.join(", ")}`);
    }

    if (derived.mapUrl) {
      details.push(`Map: ${derived.mapUrl}`);
    }

    if (derived.deadlineLine) {
      details.push(`RSVP by: ${derived.deadlineLine}`);
    }

    if (details.length > 0) {
      blocks.push(details.join("\n"));
    }

    if (event.detailsNote?.trim()) {
      blocks.push(event.detailsNote.trim());
    }

    blocks.push(
      `${derived.buttonLabel} and add to calendar:\n${derived.pageUrl}`,
    );

    if (derived.registry.length > 0) {
      blocks.push(
        `Registry:\n${derived.registry
          .map((link) => `${link.label}: ${link.url}`)
          .join("\n")}`,
      );
    }
  }

  return `${blocks.filter(Boolean).join("\n\n")}\n`;
}

export function renderShowerEmail(input: TemplateInput): RenderedEmail {
  const derived = derive(input);
  const subject = buildSubject(input.kind, input.event, input.test);
  const preheader = buildPreheader(input, derived);

  return {
    subject,
    preheader,
    html: renderHtml(input, derived, subject, preheader),
    text: renderText(input, derived),
  };
}

/** Plain notification to the host when a guest responds. */
export function renderHostNotice(input: {
  eventTitle: string;
  inviteeName: string;
  inviteeEmail: string | null;
  status: ShowerInviteeStatus;
  attendingCount: number | null;
  guestNames: string | null;
  noteToHost: string | null;
  isFirstResponse: boolean;
  totals: { attendingPeople: number; declined: number; pending: number };
  adminUrl: string;
}): { subject: string; text: string } {
  const answer =
    input.status === "attending"
      ? `Attending (${input.attendingCount ?? 1})`
      : input.status === "declined"
        ? "Not attending"
        : "Pending";

  const lines = [
    `${input.isFirstResponse ? "Response" : "Changed response"}: ${input.inviteeName}`,
    `Answer: ${answer}`,
  ];

  if (input.guestNames?.trim()) {
    lines.push(`Additional guests: ${input.guestNames.trim()}`);
  }

  if (input.noteToHost?.trim()) {
    lines.push(`Note: ${input.noteToHost.trim()}`);
  }

  if (input.inviteeEmail) {
    lines.push(`Email: ${input.inviteeEmail}`);
  }

  lines.push(
    "",
    `Attending: ${input.totals.attendingPeople}`,
    `Not attending: ${input.totals.declined}`,
    `Pending: ${input.totals.pending}`,
    "",
    input.adminUrl,
  );

  return {
    subject: `RSVP: ${input.inviteeName}, ${answer.toLowerCase()} | ${input.eventTitle}`,
    text: `${lines.join("\n")}\n`,
  };
}
