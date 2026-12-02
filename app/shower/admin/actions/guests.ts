"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireShowerAdmin } from "@/lib/auth/dal";
import { parseShowerCsv } from "@/lib/shower/csv-import";
import { commitShowerImport, planShowerImport } from "@/lib/shower/import";
import {
  clearBounce,
  createInvitee,
  deleteInvitee,
  getInviteeById,
  markBounced,
  setOptOut,
  setSharedManually,
  updateInvitee,
} from "@/lib/shower/invitees";
import {
  clearShowerResponse,
  saveShowerResponse,
} from "@/lib/shower/responses";
import {
  showerInviteeSchema,
  showerRsvpSchema,
} from "@/lib/validation/shower";

import type { InviteeFormState, ShowerImportState } from "./guests-state";

function collectErrors(
  issues: { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};

  for (const issue of issues) {
    const key = issue.path.map(String).join(".");

    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  return fieldErrors;
}

function parseInvitee(formData: FormData) {
  return showerInviteeSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    maxGuests: formData.get("maxGuests") || undefined,
    adminNotes: String(formData.get("adminNotes") ?? ""),
  });
}

function inviteeId(formData: FormData): number | null {
  const id = Number(formData.get("id"));

  return Number.isInteger(id) && id > 0 ? id : null;
}

function refresh(id?: number) {
  revalidatePath("/shower/admin", "layout");

  if (id) {
    revalidatePath(`/shower/admin/guests/${id}`);
  }
}

export async function createInviteeAction(
  _previous: InviteeFormState,
  formData: FormData,
): Promise<InviteeFormState> {
  await requireShowerAdmin();

  const parsed = parseInvitee(formData);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: collectErrors(parsed.error.issues),
    };
  }

  const result = await createInvitee(parsed.data);

  if (!result.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: { [result.field]: result.message },
    };
  }

  refresh();
  redirect(`/shower/admin/guests/${result.invitee.id}`);
}

export async function updateInviteeAction(
  _previous: InviteeFormState,
  formData: FormData,
): Promise<InviteeFormState> {
  await requireShowerAdmin();

  const id = inviteeId(formData);

  if (!id) {
    return { status: "error", message: "Invitee not found." };
  }

  const parsed = parseInvitee(formData);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: collectErrors(parsed.error.issues),
    };
  }

  const result = await updateInvitee(id, parsed.data);

  if (!result.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: { [result.field]: result.message },
    };
  }

  refresh(id);

  return { status: "saved", message: "Invitee saved." };
}

export async function deleteInviteeAction(formData: FormData): Promise<void> {
  await requireShowerAdmin();

  const id = inviteeId(formData);

  if (id) {
    await deleteInvitee(id);
  }

  refresh();
  redirect("/shower/admin/guests");
}

export async function markBouncedAction(formData: FormData): Promise<void> {
  await requireShowerAdmin();

  const id = inviteeId(formData);

  if (id) {
    await markBounced(id, String(formData.get("note") ?? ""));
    refresh(id);
  }
}

export async function clearBounceAction(formData: FormData): Promise<void> {
  await requireShowerAdmin();

  const id = inviteeId(formData);

  if (id) {
    await clearBounce(id);
    refresh(id);
  }
}

export async function setSharedManuallyAction(
  formData: FormData,
): Promise<void> {
  await requireShowerAdmin();

  const id = inviteeId(formData);

  if (id) {
    await setSharedManually(id, formData.get("shared") === "1");
    refresh(id);
  }
}

export async function resumeEmailsAction(formData: FormData): Promise<void> {
  await requireShowerAdmin();

  const id = inviteeId(formData);

  if (id) {
    await setOptOut(id, false);
    refresh(id);
  }
}

/** The host recording an answer on a guest's behalf, e.g. from an email reply. */
export async function saveAdminResponseAction(
  _previous: InviteeFormState,
  formData: FormData,
): Promise<InviteeFormState> {
  await requireShowerAdmin();

  const id = inviteeId(formData);
  const invitee = id ? await getInviteeById(id) : null;

  if (!id || !invitee) {
    return { status: "error", message: "Invitee not found." };
  }

  if (formData.get("attending") === "pending") {
    await clearShowerResponse(id);
    refresh(id);

    return { status: "saved", message: "Response cleared." };
  }

  const parsed = showerRsvpSchema.safeParse({
    attending: formData.get("attending") ?? undefined,
    attendingCount: formData.get("attendingCount") || undefined,
    guestNames: String(formData.get("guestNames") ?? ""),
    noteToHost: String(formData.get("noteToHost") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: collectErrors(parsed.error.issues),
    };
  }

  // Deadline and open/closed state do not apply to the host.
  await saveShowerResponse(id, parsed.data, { actor: "admin" });
  refresh(id);

  return { status: "saved", message: "Response saved." };
}

const MAX_CSV_BYTES = 1_000_000;

async function readCsv(formData: FormData): Promise<string | null> {
  const file = formData.get("file");

  if (file instanceof File && file.size > 0) {
    return file.size > MAX_CSV_BYTES ? null : file.text();
  }

  const pasted = String(formData.get("csv") ?? "");

  return pasted.length > MAX_CSV_BYTES ? null : pasted;
}

export async function previewShowerImport(
  _previous: ShowerImportState,
  formData: FormData,
): Promise<ShowerImportState> {
  await requireShowerAdmin();

  const csv = await readCsv(formData);

  if (csv === null) {
    return { step: "input", message: "File exceeds 1 MB." };
  }

  if (!csv.trim()) {
    return { step: "input", message: "Paste CSV or select a file." };
  }

  const parsed = parseShowerCsv(csv);

  if (parsed.invitees.length === 0) {
    return {
      step: "input",
      csv,
      errors: parsed.errors,
      rowCount: parsed.rowCount,
      message: "No rows can be imported.",
    };
  }

  const plan = await planShowerImport(parsed.invitees);

  return {
    step: "preview",
    csv,
    errors: parsed.errors,
    rowCount: parsed.rowCount,
    toCreate: plan.toCreate.map((row) => ({
      name: row.name,
      email: row.email,
      maxGuests: row.maxGuests,
    })),
    duplicates: plan.duplicates.map((row) => ({
      name: row.name,
      email: row.email,
      existingName: row.existingName,
    })),
  };
}

export async function runShowerImport(
  _previous: ShowerImportState,
  formData: FormData,
): Promise<ShowerImportState> {
  await requireShowerAdmin();

  const csv = String(formData.get("csv") ?? "");

  if (!csv.trim()) {
    return { step: "input", message: "Import data missing. Start again." };
  }

  const parsed = parseShowerCsv(csv);

  if (parsed.invitees.length === 0) {
    return {
      step: "input",
      errors: parsed.errors,
      message: "No rows can be imported.",
    };
  }

  // Re-planned at commit time: the list may have changed since the preview.
  const plan = await planShowerImport(parsed.invitees);
  const summary = await commitShowerImport(plan);

  refresh();

  return { step: "done", summary };
}
