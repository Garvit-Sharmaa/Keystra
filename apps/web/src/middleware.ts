import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Next.js Edge Middleware — runs on every request before rendering.
 *
 * Strategy: Token presence check only (we cannot verify JWT in edge runtime
 * without importing a library). Real auth verification happens in each
 * server component / API route via requireAuth middleware.
 *
 * Protected routes: /profile, /settings, /achievements, /leaderboard
 * Public / Guest-enabled routes: /, /practice, /learn, /dashboard, /login, /register
 */

const PROTECTED_PATHS = ['/profile', '/achievements'];
const AUTH_PATHS = ['/login', '/register'];

function isJwtUnexpired(token: string | undefined): boolean {
  if (!token) return false;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return false;
    const base64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const tmUserCookie = request.cookies.get('accessToken')?.value;
  const isLoggedIn = isJwtUnexpired(tmUserCookie);

  const isProtected = PROTECTED_PATHS.some((p) => pathname.startsWith(p));
  const isAuthPage = AUTH_PATHS.some((p) => pathname.startsWith(p));

  // Redirect unauthenticated users away from protected routes
  if (isProtected && !isLoggedIn) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    const res = NextResponse.redirect(loginUrl);
    if (tmUserCookie) res.cookies.delete('accessToken');
    return res;
  }

  // Redirect authenticated users away from login/register
  if (isAuthPage && isLoggedIn) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  // Clean up expired accessToken cookie if present on auth pages so user isn't trapped
  if (isAuthPage && tmUserCookie && !isLoggedIn) {
    const res = NextResponse.next();
    res.cookies.delete('accessToken');
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico).*)',
  ],
};
