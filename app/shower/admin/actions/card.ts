"use server";

import { revalidatePath } from "next/cache";

import { requireShowerAdmin } from "@/lib/auth/dal";
import { logShowerEvent } from "@/lib/shower/activity";
import { removeCard } from "@/lib/shower/assets";

export async function removeCardAction(): Promise<void> {
  await requireShowerAdmin();

  await removeCard();
  await logShowerEvent({
    type: "admin_edit",
    metadata: { target: "card", removed: true },
  });

  revalidatePath("/shower/admin", "layout");
}
