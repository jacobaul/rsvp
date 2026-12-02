"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/shower/admin", label: "Dashboard", exact: true },
  { href: "/shower/admin/event", label: "Event" },
  { href: "/shower/admin/card", label: "Card" },
  { href: "/shower/admin/guests", label: "Guests" },
  { href: "/shower/admin/send", label: "Send" },
  { href: "/shower/admin/responses", label: "Responses" },
];

export function ShowerAdminNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Shower admin sections"
      className="flex flex-wrap gap-x-5 gap-y-2 text-sm uppercase tracking-[0.15em]"
    >
      {links.map((link) => {
        const active = link.exact
          ? pathname === link.href
          : pathname.startsWith(link.href);

        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "border-b-2 border-accent pb-1 font-semibold text-foreground"
                : "border-b-2 border-transparent pb-1 text-muted transition hover:text-foreground"
            }
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
