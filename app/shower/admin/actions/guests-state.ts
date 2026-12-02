import type { ShowerRowError } from "@/lib/shower/csv-import";

/** Kept out of the `"use server"` files, which may only export async functions. */
export type InviteeFormState = {
  status: "idle" | "saved" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
};

export const initialInviteeFormState: InviteeFormState = { status: "idle" };

export type ShowerImportState = {
  step: "input" | "preview" | "done";
  csv?: string;
  errors?: ShowerRowError[];
  rowCount?: number;
  toCreate?: { name: string; email: string; maxGuests: number }[];
  duplicates?: { name: string; email: string; existingName: string }[];
  summary?: { created: number; skipped: number };
  message?: string;
};

export const initialShowerImportState: ShowerImportState = { step: "input" };
