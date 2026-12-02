import { z } from "zod";

import { SHOWER_MAX_GUESTS } from "@/lib/db/schema";

function isHttps(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isEmail(value: string): boolean {
  return z.email().safeParse(value).success;
}

/** Comma, semicolon or newline separated addresses, each one validated. */
export function parseEmailList(value: string): {
  addresses: string[];
  invalid: string[];
} {
  const parts = value
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);

  const addresses: string[] = [];
  const invalid: string[] = [];

  for (const part of parts) {
    if (isEmail(part)) {
      if (!addresses.some((entry) => entry.toLowerCase() === part.toLowerCase())) {
        addresses.push(part);
      }
    } else {
      invalid.push(part);
    }
  }

  return { addresses, invalid };
}

const emailListField = (max: number) =>
  z
    .string()
    .trim()
    .max(600)
    .optional()
    .default("")
    .superRefine((value, context) => {
      const { addresses, invalid } = parseEmailList(value);

      if (invalid.length > 0) {
        context.addIssue({
          code: "custom",
          message: `Enter valid email addresses. Not valid: ${invalid.join(", ")}`,
        });
      }

      if (addresses.length > max) {
        context.addIssue({
          code: "custom",
          message: `At most ${max} addresses.`,
        });
      }
    })
    .transform((value) => parseEmailList(value).addresses);

export const registryLinkSchema = z.object({
  label: z.string().trim().min(1, "Enter a label.").max(60),
  url: z
    .string()
    .trim()
    .max(500)
    .refine(isHttps, "Enter a full URL starting with https://"),
});

export const MAX_REGISTRY_LINKS = 5;

export const showerEventSchema = z.object({
  title: z.string().trim().max(160),
  hostNames: z.string().trim().max(200),
  startsAt: z.string().trim().max(40),
  endsAt: z.string().trim().max(40),
  timezone: z.string().trim().min(1, "Select a timezone.").max(80),
  venueName: z.string().trim().max(160),
  address: z.string().trim().max(500),
  mapUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (value) => value === "" || isHttps(value),
      "Enter a full URL starting with https://",
    ),
  detailsNote: z.string().trim().max(2000),
  rsvpOpen: z.boolean(),
  rsvpDeadline: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value),
      "Enter a valid date.",
    ),
  registryLinks: z
    .array(registryLinkSchema)
    .max(MAX_REGISTRY_LINKS, `At most ${MAX_REGISTRY_LINKS} registry links.`),
  registryInEmail: z.boolean(),
  emailSubject: z.string().trim().max(200),
  emailMessage: z.string().trim().max(4000),
  fromName: z.string().trim().max(100),
  replyTo: emailListField(5),
  notifyEmails: emailListField(5),
  accentColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Enter a colour as #RRGGBB."),
  status: z.enum(["active", "cancelled"]),
});

export type ShowerEventInput = z.infer<typeof showerEventSchema>;

export const showerInviteeSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(160),
  email: z
    .string()
    .trim()
    .max(200)
    .optional()
    .default("")
    .refine(
      (value) => value === "" || isEmail(value),
      "Enter a valid email address.",
    ),
  phone: z.string().trim().max(40).optional().default(""),
  maxGuests: z.coerce
    .number()
    .int("Enter a whole number.")
    .min(1, "At least 1.")
    .max(SHOWER_MAX_GUESTS, `At most ${SHOWER_MAX_GUESTS}.`)
    .optional()
    .default(1),
  adminNotes: z.string().trim().max(2000).optional().default(""),
});

export type ShowerInviteeInput = z.infer<typeof showerInviteeSchema>;

export const showerRsvpSchema = z.object({
  attending: z.enum(["yes", "no"], { error: "Select Yes or No." }),
  attendingCount: z.coerce
    .number()
    .int()
    .min(1)
    .max(SHOWER_MAX_GUESTS)
    .optional()
    .default(1),
  guestNames: z.string().trim().max(300).optional().default(""),
  noteToHost: z.string().trim().max(500, "At most 500 characters.").optional().default(""),
});

export type ShowerRsvpInput = z.infer<typeof showerRsvpSchema>;

export const SHOWER_IMPORT_COLUMNS = [
  "name",
  "email",
  "phone",
  "max_guests",
] as const;

export const showerImportRowSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(160),
  email: z
    .string()
    .trim()
    .max(200)
    .optional()
    .default("")
    .refine((value) => value === "" || isEmail(value), "email is not valid"),
  phone: z.string().trim().max(40).optional().default(""),
  max_guests: z
    .string()
    .trim()
    .optional()
    .default("")
    .transform((value) => (value === "" ? 1 : Number(value)))
    .refine(
      (value) =>
        Number.isInteger(value) && value >= 1 && value <= SHOWER_MAX_GUESTS,
      `max_guests must be a whole number from 1 to ${SHOWER_MAX_GUESTS}`,
    ),
});

export type ShowerImportRow = z.infer<typeof showerImportRowSchema>;
