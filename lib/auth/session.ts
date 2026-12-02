import "server-only";

import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";

/**
 * Two separate admin areas share this module and the signing secret. Each has
 * its own cookie and its own role claim, and a token is only accepted where
 * its role matches, so neither session opens the other area.
 */
export type SessionRole = "admin" | "shower_admin";

export const SESSION_COOKIE = "rsvp_admin_session";
export const SHOWER_SESSION_COOKIE = "shower_admin_session";
export const SESSION_PATH = "/";
const SESSION_DAYS = 7;

const COOKIE_BY_ROLE: Record<SessionRole, string> = {
  admin: SESSION_COOKIE,
  shower_admin: SHOWER_SESSION_COOKIE,
};

export function sessionCookieName(role: SessionRole): string {
  return COOKIE_BY_ROLE[role];
}

export type SessionPayload = {
  role: SessionRole;
  issuedAt: number;
};

function secretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;

  if (!secret || secret.length < 16) {
    throw new Error(
      "SESSION_SECRET is missing or too short. Generate one with: openssl rand -base64 32",
    );
  }

  return new TextEncoder().encode(secret);
}

export async function encryptSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secretKey());
}

/**
 * Verifies the token and that it was issued for `role`. A valid token for the
 * other area returns null, the same as no token at all.
 */
export async function decryptSession(
  token: string | undefined,
  role: SessionRole = "admin",
): Promise<SessionPayload | null> {
  if (!token) {
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ["HS256"],
    });

    if (payload.role !== role) {
      return null;
    }

    return {
      role,
      issuedAt: Number(payload.issuedAt ?? 0),
    };
  } catch {
    return null;
  }
}

export async function createSession(role: SessionRole = "admin"): Promise<void> {
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const token = await encryptSession({ role, issuedAt: Date.now() });
  const store = await cookies();

  store.set(sessionCookieName(role), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    expires: expiresAt,
    path: SESSION_PATH,
  });
}

export async function deleteSession(role: SessionRole = "admin"): Promise<void> {
  const store = await cookies();
  store.delete({ name: sessionCookieName(role), path: SESSION_PATH });
}

export async function readSession(
  role: SessionRole = "admin",
): Promise<SessionPayload | null> {
  const store = await cookies();

  return decryptSession(store.get(sessionCookieName(role))?.value, role);
}
