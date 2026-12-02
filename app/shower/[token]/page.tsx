import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isShowerAdmin } from "@/lib/auth/dal";
import { RATE_LIMITS, rateLimit } from "@/lib/auth/rate-limit";
import { getRequestContext, rateLimitKey } from "@/lib/rsvp/request-context";
import { normalizeAccent, readableTextOn } from "@/lib/shower/email-template";
import { getCardMeta, getShowerEvent, rsvpState } from "@/lib/shower/event";
import {
  formatDateOnly,
  formatLongDate,
  formatTimeRange,
} from "@/lib/shower/format";
import { getInviteeByToken } from "@/lib/shower/invitees";
import {
  cardImageUrl,
  googleCalendarUrl,
  isHttpsUrl,
  locationLine,
  resolveMapUrl,
} from "@/lib/shower/links";

import { ShowerRsvpForm } from "./ShowerRsvpForm";
import { ViewBeacon } from "./ViewBeacon";

export async function generateMetadata(): Promise<Metadata> {
  const event = await getShowerEvent();

  return {
    title: event.title.trim() || "Invitation",
    description: null,
    robots: { index: false, follow: false },
  };
}

const sectionLabel = "text-xs uppercase tracking-[0.25em] text-muted";

const actionLink =
  "inline-block border border-accent/40 px-4 py-2 text-sm font-semibold uppercase tracking-[0.15em] text-foreground transition hover:border-accent";

function responseLine(invitee: {
  status: "pending" | "attending" | "declined";
  attendingCount: number | null;
}): string {
  if (invitee.status === "attending") {
    const count = invitee.attendingCount ?? 1;

    return count > 1 ? `Attending (${count})` : "Attending";
  }

  if (invitee.status === "declined") {
    return "Not attending";
  }

  return "No response";
}

export default async function ShowerInvitationPage({
  params,
  searchParams,
}: PageProps<"/shower/[token]">) {
  const { token } = await params;
  const invitee = await getInviteeByToken(token);

  if (!invitee) {
    // Slows down anyone walking the token space. The response is the same
    // 404 either way.
    const { ip } = await getRequestContext();

    rateLimit(
      rateLimitKey("shower-token", ip),
      RATE_LIMITS.codeLookup.limit,
      RATE_LIMITS.codeLookup.windowMs,
    );

    notFound();
  }

  const query = await searchParams;
  const [event, admin] = await Promise.all([getShowerEvent(), isShowerAdmin()]);
  const card = await getCardMeta(event);
  const preview = admin && query.preview === "1";

  const state = rsvpState(event);
  const accent = normalizeAccent(event.accentColor);
  const buttonText = readableTextOn(accent);
  const mapUrl = resolveMapUrl(event);
  const addressLines = event.address
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const registry = event.registryLinks.filter((link) => isHttpsUrl(link.url));
  const hasResponded = invitee.status !== "pending";

  // A neutral surface with the host's accent, so the page suits any card
  // artwork instead of inheriting the wedding site's palette.
  const theme = {
    "--background": "#f4f2ee",
    "--card": "#ffffff",
    "--foreground": "#262626",
    "--muted": "#6b6b6b",
    "--accent": accent,
    "--accent-strong": accent,
  } as CSSProperties;

  return (
    <main
      style={theme}
      className="flex flex-1 flex-col bg-background px-4 py-8 text-foreground sm:px-6 sm:py-12"
    >
      {preview ? null : <ViewBeacon token={invitee.token} />}

      <div className="mx-auto w-full max-w-[600px] bg-card shadow-sm">
        {event.status === "cancelled" ? (
          <p
            role="status"
            style={{ color: buttonText }}
            className="bg-accent px-6 py-3 text-center text-xs font-semibold uppercase tracking-[0.25em]"
          >
            Event cancelled
          </p>
        ) : null}

        {card ? (
          // eslint-disable-next-line @next/next/no-img-element -- served from the database with its own immutable cache headers
          <img
            src={cardImageUrl("", card.sha256)}
            width={card.width}
            height={card.height}
            alt={[
              event.title.trim(),
              event.startsAt ? formatLongDate(event.startsAt, event.timezone) : "",
              event.venueName.trim(),
            ]
              .filter(Boolean)
              .join(". ")}
            className="block h-auto w-full"
          />
        ) : null}

        <div className="px-6 py-10 sm:px-10">
          <p className={`${sectionLabel} text-center`}>
            Invitation for {invitee.name}
          </p>

          {event.title.trim() ? (
            <h1 className="mt-4 text-center font-[family-name:var(--font-display)] text-4xl leading-tight text-foreground sm:text-5xl">
              {event.title}
            </h1>
          ) : null}

          {event.hostNames.trim() ? (
            <p className={`${sectionLabel} mt-3 text-center`}>
              Hosted by {event.hostNames}
            </p>
          ) : null}

          <dl className="mt-10 border-b border-foreground/10">
            {event.startsAt ? (
              <>
                <div className="flex gap-4 border-t border-foreground/10 py-3">
                  <dt className={`${sectionLabel} w-24 shrink-0 pt-1`}>Date</dt>
                  <dd>{formatLongDate(event.startsAt, event.timezone)}</dd>
                </div>
                <div className="flex gap-4 border-t border-foreground/10 py-3">
                  <dt className={`${sectionLabel} w-24 shrink-0 pt-1`}>Time</dt>
                  <dd>
                    {formatTimeRange(event.startsAt, event.endsAt, event.timezone)}
                  </dd>
                </div>
              </>
            ) : null}

            {event.venueName.trim() || addressLines.length > 0 ? (
              <div className="flex gap-4 border-t border-foreground/10 py-3">
                <dt className={`${sectionLabel} w-24 shrink-0 pt-1`}>Location</dt>
                <dd>
                  {event.venueName.trim() ? (
                    <span className="block font-semibold">{event.venueName}</span>
                  ) : null}
                  {addressLines.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </dd>
              </div>
            ) : null}

            {event.rsvpDeadline ? (
              <div className="flex gap-4 border-t border-foreground/10 py-3">
                <dt className={`${sectionLabel} w-24 shrink-0 pt-1`}>RSVP by</dt>
                <dd>{formatDateOnly(event.rsvpDeadline, event.timezone)}</dd>
              </div>
            ) : null}
          </dl>

          {event.detailsNote?.trim() ? (
            <p className="mt-6 whitespace-pre-wrap leading-7">
              {event.detailsNote}
            </p>
          ) : null}

          {event.startsAt || mapUrl ? (
            <div id="calendar" className="mt-8 flex scroll-mt-6 flex-wrap gap-3">
              {event.startsAt && event.status !== "cancelled" ? (
                <>
                  <a
                    href={`/shower/${invitee.token}/calendar.ics`}
                    className={actionLink}
                  >
                    Add to calendar
                  </a>
                  <a
                    href={googleCalendarUrl({
                      title: event.title.trim() || "Event",
                      startsAt: event.startsAt,
                      endsAt: event.endsAt,
                      location: locationLine(event.venueName, event.address),
                      details: event.detailsNote?.trim() ?? "",
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={actionLink}
                  >
                    Google Calendar
                  </a>
                </>
              ) : null}
              {mapUrl ? (
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={actionLink}
                >
                  Open map
                </a>
              ) : null}
            </div>
          ) : null}

          <section className="mt-12 border-t border-foreground/10 pt-8">
            <h2 className="font-[family-name:var(--font-display)] text-3xl text-foreground">
              RSVP
            </h2>

            {hasResponded ? (
              <p className="mt-2 text-sm text-muted">
                Current response: {responseLine(invitee)}
              </p>
            ) : null}

            <div className="mt-6">
              {state === "open" ? (
                <ShowerRsvpForm
                  token={invitee.token}
                  maxGuests={invitee.maxGuests}
                  status={invitee.status}
                  attendingCount={invitee.attendingCount}
                  guestNames={invitee.guestNames ?? ""}
                  noteToHost={invitee.noteToHost ?? ""}
                  buttonTextColor={buttonText}
                  disabled={preview}
                />
              ) : (
                <div className="border border-foreground/15 px-5 py-5">
                  <p className={sectionLabel}>
                    {state === "cancelled"
                      ? "Event cancelled"
                      : state === "closed"
                        ? "RSVP closed"
                        : "RSVP not open"}
                  </p>
                  {state === "closed" ? (
                    <p className="mt-3 text-sm leading-6 text-muted">
                      Response: {responseLine(invitee)}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </section>

          {registry.length > 0 ? (
            <section className="mt-12 border-t border-foreground/10 pt-8">
              <h2 className={sectionLabel}>Registry</h2>
              <ul className="mt-4 flex flex-wrap gap-3">
                {registry.map((link) => (
                  <li key={`${link.label}-${link.url}`}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={actionLink}
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </main>
  );
}
