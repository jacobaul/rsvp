import { beforeAll, describe, expect, it } from "vitest";

import { decryptSession, encryptSession, sessionCookieName } from "../session";

describe("admin sessions", () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = "test-secret-that-is-long-enough-000";
  });

  it("uses a separate cookie for each area", () => {
    expect(sessionCookieName("admin")).toBe("rsvp_admin_session");
    expect(sessionCookieName("shower_admin")).toBe("shower_admin_session");
  });

  it("accepts a token only for the role it was issued for", async () => {
    const wedding = await encryptSession({ role: "admin", issuedAt: 1 });
    const shower = await encryptSession({ role: "shower_admin", issuedAt: 1 });

    expect(await decryptSession(wedding, "admin")).toMatchObject({ role: "admin" });
    expect(await decryptSession(shower, "shower_admin")).toMatchObject({
      role: "shower_admin",
    });

    // The wedding admin's token does not open the shower admin, and the reverse.
    expect(await decryptSession(wedding, "shower_admin")).toBeNull();
    expect(await decryptSession(shower, "admin")).toBeNull();
  });

  it("defaults to the wedding admin role, as existing callers expect", async () => {
    const shower = await encryptSession({ role: "shower_admin", issuedAt: 1 });

    expect(await decryptSession(shower)).toBeNull();
  });

  it("rejects a missing, malformed or differently signed token", async () => {
    expect(await decryptSession(undefined, "shower_admin")).toBeNull();
    expect(await decryptSession("not-a-jwt", "shower_admin")).toBeNull();

    const token = await encryptSession({ role: "shower_admin", issuedAt: 1 });
    process.env.SESSION_SECRET = "a-different-secret-entirely-00000";
    expect(await decryptSession(token, "shower_admin")).toBeNull();
    process.env.SESSION_SECRET = "test-secret-that-is-long-enough-000";
  });
});
