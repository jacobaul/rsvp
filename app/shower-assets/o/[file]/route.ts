import { after, type NextRequest } from "next/server";

import { readIp } from "@/lib/rsvp/request-context";
import { recordShowerOpen } from "@/lib/shower/activity";
import { isTokenShape } from "@/lib/shower/tokens";

// A 1x1 transparent GIF.
const PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64",
);

/**
 * The open-tracking pixel. Always answers the same image immediately, whether
 * or not the token is known; the bookkeeping happens after the response.
 */
export async function GET(
  request: NextRequest,
  context: RouteContext<"/shower-assets/o/[file]">,
) {
  const { file } = await context.params;
  const openToken = file.replace(/\.gif$/i, "");

  if (isTokenShape(openToken)) {
    const ip = readIp(request.headers);
    const userAgent = request.headers.get("user-agent");

    after(() => recordShowerOpen({ openToken, ip, userAgent }));
  }

  return new Response(new Uint8Array(PIXEL), {
    headers: {
      "Content-Type": "image/gif",
      "Content-Length": String(PIXEL.length),
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
