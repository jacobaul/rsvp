import { NextResponse, type NextRequest } from "next/server";

import {
  decryptSession,
  sessionCookieName,
  type SessionRole,
} from "@/lib/auth/session";

type Area = {
  role: SessionRole;
  home: string;
  login: string;
};

const WEDDING_ADMIN: Area = {
  role: "admin",
  home: "/admin",
  login: "/admin/login",
};

const SHOWER_ADMIN: Area = {
  role: "shower_admin",
  home: "/shower/admin",
  login: "/shower/admin/login",
};

/** The two admin areas have separate sessions; the path decides which applies. */
function areaFor(pathname: string): Area {
  if (
    pathname.startsWith("/shower/admin") ||
    pathname.startsWith("/api/shower/admin")
  ) {
    return SHOWER_ADMIN;
  }

  return WEDDING_ADMIN;
}

/**
 * Optimistic gate only. It reads the cookie and never touches the database,
 * because proxy runs on every matched request including prefetches. The real
 * check is requireAdmin() or requireShowerAdmin() inside each page, action,
 * and route handler.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const area = areaFor(pathname);

  if (pathname === area.login) {
    return NextResponse.next();
  }

  const token = request.cookies.get(sessionCookieName(area.role))?.value;
  const session = await decryptSession(token, area.role);

  if (!session) {
    // API routes get a status, not a login page, so a stale tab downloading an
    // export sees a real error instead of HTML.
    if (pathname.startsWith("/api/")) {
      return new NextResponse("Unauthorized", {
        status: 401,
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    const url = new URL(area.login, request.nextUrl);

    if (pathname !== area.home) {
      url.searchParams.set("next", pathname);
    }

    return NextResponse.redirect(url);
  }

  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex, nofollow");

  return response;
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/api/admin/:path*",
    "/shower/admin/:path*",
    "/api/shower/admin/:path*",
  ],
};
