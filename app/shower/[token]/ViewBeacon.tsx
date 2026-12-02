"use client";

import { useEffect } from "react";

import { reportShowerView } from "./actions";

/**
 * Reports that the invitation was opened in a real browser. Running this from
 * script, not from the server render, is what keeps mail security scanners
 * (which fetch links but do not run JavaScript) out of the "Viewed" count.
 */
export function ViewBeacon({ token }: { token: string }) {
  useEffect(() => {
    void reportShowerView(token).catch(() => {});
  }, [token]);

  return null;
}
