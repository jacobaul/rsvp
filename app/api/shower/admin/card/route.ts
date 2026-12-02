import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";

import { logShowerEvent } from "@/lib/shower/activity";
import { guardShowerAdminRoute } from "@/lib/shower/api-auth";
import { MAX_CARD_BYTES, storeCard } from "@/lib/shower/assets";

function failure(message: string, status = 400): Response {
  return Response.json({ ok: false, message }, { status });
}

/**
 * Card upload. A route handler, not a server action, so the file is not
 * subject to the 2 MB server-action body limit.
 */
export async function POST(request: NextRequest) {
  const denied = await guardShowerAdminRoute();

  if (denied) {
    return denied;
  }

  // Refuse an oversized body before reading it. The multipart envelope adds a
  // little to the file itself.
  const declared = Number(request.headers.get("content-length") ?? 0);

  if (declared > MAX_CARD_BYTES + 64 * 1024) {
    return failure("File exceeds 5 MB.", 413);
  }

  let file: FormDataEntryValue | null;

  try {
    file = (await request.formData()).get("file");
  } catch {
    return failure("Upload could not be read.");
  }

  if (!(file instanceof File) || file.size === 0) {
    return failure("No file selected.");
  }

  if (file.size > MAX_CARD_BYTES) {
    return failure("File exceeds 5 MB.", 413);
  }

  const result = await storeCard(Buffer.from(await file.arrayBuffer()));

  if (!result.ok) {
    return failure(result.message);
  }

  await logShowerEvent({
    type: "admin_edit",
    metadata: {
      target: "card",
      width: result.width,
      height: result.height,
      byteSize: result.byteSize,
    },
  });

  revalidatePath("/shower/admin", "layout");

  return Response.json({ ok: true, message: "Card updated." });
}
