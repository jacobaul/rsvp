import { randomBytes } from "node:crypto";

/**
 * 16 random bytes as base64url: 22 characters, 128 bits. Nobody types these,
 * so they are long, unlike the wedding's 8-character card codes.
 */
export function generateToken(): string {
  return randomBytes(16).toString("base64url");
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{22}$/;

/** Cheap pre-check so a malformed URL segment never reaches the database. */
export function isTokenShape(value: string): boolean {
  return TOKEN_SHAPE.test(value);
}
