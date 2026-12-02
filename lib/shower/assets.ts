import "server-only";

import { createHash } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { showerAssets, showerEvent, type ShowerAsset } from "@/lib/db/schema";

import { readImageInfo } from "./image-info";

export const MAX_CARD_BYTES = 5 * 1024 * 1024;
export const CARD_WARNING_BYTES = 1024 * 1024;

export type StoreCardResult =
  | { ok: true; sha256: string; width: number; height: number; byteSize: number }
  | { ok: false; message: string };

/**
 * Validates and stores a card image, then points the event at it. Earlier
 * assets are kept, so emails already sent keep showing the card they had.
 */
export async function storeCard(bytes: Buffer): Promise<StoreCardResult> {
  if (bytes.length === 0) {
    return { ok: false, message: "No file selected." };
  }

  if (bytes.length > MAX_CARD_BYTES) {
    return { ok: false, message: "File exceeds 5 MB." };
  }

  const info = readImageInfo(bytes);

  if (!info) {
    return { ok: false, message: "File must be a PNG or JPEG image." };
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");

  const [asset] = await db
    .insert(showerAssets)
    .values({
      contentType: info.contentType,
      bytes,
      sha256,
      width: info.width,
      height: info.height,
      byteSize: bytes.length,
    })
    // Re-uploading the same file reuses its row.
    .onConflictDoUpdate({
      target: showerAssets.sha256,
      set: { byteSize: bytes.length },
    })
    .returning({ id: showerAssets.id });

  await db
    .insert(showerEvent)
    .values({ id: 1, cardAssetId: asset.id })
    .onConflictDoUpdate({
      target: showerEvent.id,
      set: { cardAssetId: asset.id, updatedAt: sql`now()` },
    });

  return {
    ok: true,
    sha256,
    width: info.width,
    height: info.height,
    byteSize: bytes.length,
  };
}

const SHA256_SHAPE = /^[0-9a-f]{64}$/;

export async function getAssetBySha(sha256: string): Promise<ShowerAsset | null> {
  if (!SHA256_SHAPE.test(sha256)) {
    return null;
  }

  const [asset] = await db
    .select()
    .from(showerAssets)
    .where(eq(showerAssets.sha256, sha256))
    .limit(1);

  return asset ?? null;
}

/**
 * Detaches the card from the event. The stored image is kept, because emails
 * already sent link to it by its hash and must keep showing it.
 */
export async function removeCard(): Promise<void> {
  await db
    .update(showerEvent)
    .set({ cardAssetId: null, updatedAt: sql`now()` })
    .where(eq(showerEvent.id, 1));
}
