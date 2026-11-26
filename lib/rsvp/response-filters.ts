import type { RsvpStatusInput } from "@/lib/validation/rsvp";

export const RESPONSE_FILTERS = [
  { value: "all", label: "All guests" },
  { value: "attending", label: "Attending" },
  { value: "dietary", label: "Has restrictions" },
  { value: "ceremony", label: "Ceremony" },
  { value: "reception", label: "Reception" },
  { value: "declined", label: "Declined" },
  { value: "pending", label: "No answer" },
] as const;

export type ResponseFilter = (typeof RESPONSE_FILTERS)[number]["value"];

/** Falls back to "all" for missing or unknown values. */
export function parseResponseFilter(
  value: string | string[] | null | undefined,
): ResponseFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  const match = RESPONSE_FILTERS.find((entry) => entry.value === raw);
  return match ? match.value : "all";
}

export function matchesResponseFilter(
  guest: { rsvpStatus: RsvpStatusInput; dietaryNotes: string | null },
  filter: ResponseFilter,
): boolean {
  const status = guest.rsvpStatus;

  switch (filter) {
    case "dietary":
      return Boolean(guest.dietaryNotes?.trim());
    case "attending":
      return status === "both" || status === "ceremony" || status === "reception";
    case "ceremony":
      return status === "both" || status === "ceremony";
    case "reception":
      return status === "both" || status === "reception";
    case "declined":
      return status === "declined";
    case "pending":
      return status === "pending";
    default:
      return true;
  }
}
