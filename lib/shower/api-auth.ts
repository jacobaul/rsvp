import "server-only";

import { requireShowerAdminApi } from "@/lib/auth/dal";

/**
 * Route handlers are public endpoints. Returns a 401 response when the caller
 * has no valid shower admin session, or null when the request may proceed.
 */
export async function guardShowerAdminRoute(): Promise<Response | null> {
  const session = await requireShowerAdminApi();

  if (!session) {
    return new Response("Unauthorized", {
      status: 401,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  return null;
}
