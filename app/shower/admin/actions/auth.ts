"use server";

import { redirect } from "next/navigation";

import { RATE_LIMITS, rateLimit, resetRateLimit } from "@/lib/auth/rate-limit";
import { isValidHashFormat, verifyPassword } from "@/lib/auth/password";
import { createSession, deleteSession } from "@/lib/auth/session";
import { getRequestContext, rateLimitKey } from "@/lib/rsvp/request-context";

export type ShowerLoginState = {
  error?: string;
};

/** Only same-origin shower admin paths, so `?next=` cannot become an open redirect. */
function safeNextPath(value: FormDataEntryValue | null): string {
  const raw = typeof value === "string" ? value : "";

  if (
    !(raw === "/shower/admin" || raw.startsWith("/shower/admin/")) ||
    raw.includes("//") ||
    raw.includes("\\")
  ) {
    return "/shower/admin";
  }

  return raw;
}

export async function showerLogin(
  _previous: ShowerLoginState,
  formData: FormData,
): Promise<ShowerLoginState> {
  const password = String(formData.get("password") ?? "");
  const destination = safeNextPath(formData.get("next"));
  const { ip } = await getRequestContext();
  // A separate bucket from the wedding admin login.
  const key = rateLimitKey("shower-admin-login", ip);

  const limit = rateLimit(
    key,
    RATE_LIMITS.adminLogin.limit,
    RATE_LIMITS.adminLogin.windowMs,
  );

  if (!limit.allowed) {
    return {
      error: `Too many attempts. Try again in ${Math.ceil(
        limit.retryAfterSeconds / 60,
      )} minutes.`,
    };
  }

  const stored = process.env.SHOWER_ADMIN_PASSWORD_HASH;

  if (!stored) {
    return {
      error:
        "SHOWER_ADMIN_PASSWORD_HASH is not set on the server. Run: pnpm admin:password 'your-password'",
    };
  }

  if (!isValidHashFormat(stored)) {
    return {
      error:
        "SHOWER_ADMIN_PASSWORD_HASH on the server is not a valid hash. Regenerate it with: pnpm admin:password 'your-password'",
    };
  }

  const valid = await verifyPassword(password, stored);

  if (!valid) {
    return { error: "Incorrect password." };
  }

  resetRateLimit(key);
  await createSession("shower_admin");
  redirect(destination);
}

export async function showerLogout() {
  await deleteSession("shower_admin");
  redirect("/shower/admin/login");
}
