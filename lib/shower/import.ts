import "server-only";

import { sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { showerInvitees } from "@/lib/db/schema";

import { logShowerEvent } from "./activity";
import type { ParsedInvitee } from "./csv-import";
import { generateToken } from "./tokens";

export type ShowerImportPlan = {
  toCreate: ParsedInvitee[];
  /** Rows whose email already belongs to an invitee. Reported, not merged. */
  duplicates: (ParsedInvitee & { existingName: string })[];
};

export async function planShowerImport(
  parsed: ParsedInvitee[],
): Promise<ShowerImportPlan> {
  const existing = await db
    .select({ name: showerInvitees.name, email: showerInvitees.email })
    .from(showerInvitees)
    .where(sql`${showerInvitees.email} is not null`);

  const byEmail = new Map(
    existing.map((row) => [(row.email ?? "").toLowerCase(), row.name]),
  );

  const plan: ShowerImportPlan = { toCreate: [], duplicates: [] };

  for (const row of parsed) {
    const owner = row.email ? byEmail.get(row.email.toLowerCase()) : undefined;

    if (owner !== undefined) {
      plan.duplicates.push({ ...row, existingName: owner });
    } else {
      plan.toCreate.push(row);
    }
  }

  return plan;
}

export async function commitShowerImport(
  plan: ShowerImportPlan,
): Promise<{ created: number; skipped: number }> {
  if (plan.toCreate.length > 0) {
    await db.insert(showerInvitees).values(
      plan.toCreate.map((row) => ({
        token: generateToken(),
        name: row.name,
        email: row.email || null,
        phone: row.phone || null,
        maxGuests: row.maxGuests,
      })),
    );
  }

  await logShowerEvent({
    type: "import",
    metadata: {
      created: plan.toCreate.length,
      skipped: plan.duplicates.length,
    },
  });

  return { created: plan.toCreate.length, skipped: plan.duplicates.length };
}
