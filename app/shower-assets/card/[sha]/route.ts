import type { NextRequest } from "next/server";

import { getAssetBySha } from "@/lib/shower/assets";

/**
 * The card image. Public, because mail clients fetch it with no session. The
 * URL is the content hash, so a response can be cached forever: a new upload
 * has a new URL.
 */
export async function GET(
  _request: NextRequest,
  context: RouteContext<"/shower-assets/card/[sha]">,
) {
  const { sha } = await context.params;
  const asset = await getAssetBySha(sha.replace(/\.(png|jpe?g)$/i, ""));

  if (!asset) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return new Response(new Uint8Array(asset.bytes), {
    headers: {
      // From the stored, sniffed type; never guessed from the request.
      "Content-Type": asset.contentType,
      "Content-Length": String(asset.byteSize),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
