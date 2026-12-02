import type { CSSProperties } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { normalizeAccent, readableTextOn } from "@/lib/shower/email-template";
import { getShowerEvent } from "@/lib/shower/event";
import { getInviteeByToken } from "@/lib/shower/invitees";

import { setEmailPreference } from "../actions";

export const metadata = {
  title: "Email preferences",
  robots: { index: false, follow: false },
};

/**
 * Opening this page changes nothing. The preference is only written by the
 * form's POST, so a link scanner cannot opt a guest out.
 */
export default async function UnsubscribePage({
  params,
}: PageProps<"/shower/[token]/unsubscribe">) {
  const { token } = await params;
  const invitee = await getInviteeByToken(token);

  if (!invitee) {
    notFound();
  }

  const event = await getShowerEvent();
  const accent = normalizeAccent(event.accentColor);

  const theme = {
    "--background": "#f4f2ee",
    "--card": "#ffffff",
    "--foreground": "#262626",
    "--muted": "#6b6b6b",
    "--accent": accent,
    "--accent-strong": accent,
  } as CSSProperties;

  return (
    <main
      style={theme}
      className="flex flex-1 flex-col items-center bg-background px-4 py-12 text-foreground"
    >
      <div className="w-full max-w-md bg-card px-8 py-10 shadow-sm">
        <p className="text-xs uppercase tracking-[0.25em] text-muted">
          Email preferences
        </p>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-3xl">
          {event.title.trim() || "Event"}
        </h1>

        <p className="mt-6 text-sm leading-6 text-muted">
          {`Event emails${invitee.email ? ` to ${invitee.email}` : ""}: ${
            invitee.emailOptOut ? "stopped" : "active"
          }`}
        </p>

        <form action={setEmailPreference} className="mt-6">
          <input type="hidden" name="token" value={invitee.token} />
          <input
            type="hidden"
            name="optOut"
            value={invitee.emailOptOut ? "0" : "1"}
          />
          <button
            type="submit"
            style={{ color: readableTextOn(accent) }}
            className="border border-accent bg-accent px-6 py-3 text-sm font-semibold uppercase tracking-[0.2em] transition hover:opacity-90"
          >
            {invitee.emailOptOut ? "Resume emails" : "Stop emails"}
          </button>
        </form>

        <p className="mt-8 text-sm">
          <Link
            href={`/shower/${invitee.token}`}
            className="text-muted underline underline-offset-4"
          >
            View invitation
          </Link>
        </p>
      </div>
    </main>
  );
}
