import type { ReactNode } from "react";
import Link from "next/link";

import { requireShowerAdmin } from "@/lib/auth/dal";
import { getActiveBatchId } from "@/lib/shower/sends";

import { showerLogout } from "../actions/auth";
import { ShowerAdminNav } from "./ShowerAdminNav";

/**
 * requireShowerAdmin() reads cookies, which already makes these pages
 * request-rendered. This guard makes sure none is ever captured at build
 * time, when no database is reachable.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Shower Admin",
  robots: { index: false, follow: false },
};

export default async function ShowerAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireShowerAdmin();

  const activeBatchId = await getActiveBatchId();

  return (
    <div className="flex min-h-full flex-1 flex-col bg-background">
      <header className="border-b border-accent/20 bg-card/60 px-6 py-4 sm:px-10">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="font-[family-name:var(--font-display)] text-2xl text-foreground">
            Shower Admin
          </span>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <ShowerAdminNav />
            <form action={showerLogout}>
              <button
                type="submit"
                className="text-sm uppercase tracking-[0.15em] text-muted transition hover:text-foreground"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      {activeBatchId ? (
        <div className="border-b border-amber-300 bg-amber-50 px-6 py-2 text-sm text-amber-900 sm:px-10">
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold">Sending in progress</span>
            <Link
              href={`/shower/admin/send/${activeBatchId}`}
              className="underline underline-offset-4"
            >
              View progress
            </Link>
          </div>
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8 sm:px-10">
        {children}
      </main>
    </div>
  );
}
