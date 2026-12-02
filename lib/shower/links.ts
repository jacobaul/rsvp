/** URL builders for the shower. Pure, so the email template can be tested. */

export function trimBase(base: string): string {
  return base.replace(/\/+$/, "");
}

export function guestPageUrl(base: string, token: string): string {
  return `${trimBase(base)}/shower/${token}`;
}

export function calendarFileUrl(base: string, token: string): string {
  return `${guestPageUrl(base, token)}/calendar.ics`;
}

export function unsubscribeUrl(base: string, token: string): string {
  return `${guestPageUrl(base, token)}/unsubscribe`;
}

/** Target of the List-Unsubscribe header; accepts a mail client's POST. */
export function oneClickUnsubscribeUrl(base: string, token: string): string {
  return `${guestPageUrl(base, token)}/unsubscribe/one-click`;
}

export function cardImageUrl(base: string, sha256: string): string {
  return `${trimBase(base)}/shower-assets/card/${sha256}`;
}

export function openPixelUrl(base: string, openToken: string): string {
  return `${trimBase(base)}/shower-assets/o/${openToken}.gif`;
}

/** Only https links are ever stored or rendered. */
export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** A search link, so no map API key is involved. */
export function mapSearchUrl(venueName: string, address: string): string {
  const query = [venueName, address.replace(/\s*\n\s*/g, ", ")]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function resolveMapUrl(event: {
  mapUrl: string | null;
  venueName: string;
  address: string;
}): string | null {
  if (event.mapUrl && isHttpsUrl(event.mapUrl)) {
    return event.mapUrl;
  }

  if (!event.venueName.trim() && !event.address.trim()) {
    return null;
  }

  return mapSearchUrl(event.venueName, event.address);
}

function compactUtc(value: Date): string {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export const DEFAULT_EVENT_HOURS = 3;

export function effectiveEnd(startsAt: Date, endsAt: Date | null): Date {
  if (endsAt && endsAt.getTime() > startsAt.getTime()) {
    return endsAt;
  }

  return new Date(startsAt.getTime() + DEFAULT_EVENT_HOURS * 60 * 60 * 1000);
}

export function googleCalendarUrl(input: {
  title: string;
  startsAt: Date;
  endsAt: Date | null;
  location: string;
  details: string;
}): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: input.title,
    dates: `${compactUtc(input.startsAt)}/${compactUtc(
      effectiveEnd(input.startsAt, input.endsAt),
    )}`,
    location: input.location,
    details: input.details,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** One line: "Venue, 123 Street, City". */
export function locationLine(venueName: string, address: string): string {
  return [venueName, ...address.split(/\r?\n/)]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}
