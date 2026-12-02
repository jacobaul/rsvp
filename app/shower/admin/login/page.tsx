import { redirect } from "next/navigation";

import { isShowerAdmin } from "@/lib/auth/dal";

import { LoginForm } from "./LoginForm";

export const metadata = {
  title: "Shower admin sign in",
  robots: { index: false, follow: false },
};

export default async function ShowerAdminLoginPage({
  searchParams,
}: PageProps<"/shower/admin/login">) {
  if (await isShowerAdmin()) {
    redirect("/shower/admin");
  }

  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : "/shower/admin";

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm border border-accent/25 bg-card px-8 py-10">
        <p className="text-sm uppercase tracking-[0.45em] text-accent">Admin</p>
        <h1 className="mt-4 font-[family-name:var(--font-display)] text-4xl text-foreground">
          Shower Invitations
        </h1>

        <div className="mt-8">
          <LoginForm next={next} />
        </div>
      </div>
    </main>
  );
}
