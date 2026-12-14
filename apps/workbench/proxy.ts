import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, accessFromRequest, configuredToken, isLoopbackHost, sameSecret } from './lib/server/access';

/**
 * First gate for every request. `/unlock?token=…` is the one way in: it trades the
 * launcher's secret for a cookie and redirects away, so the secret does not stay in
 * the address bar. Everything else must already carry that cookie. Pages and route
 * handlers repeat the check themselves; this is not the only line of defence.
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === '/unlock') {
    const token = configuredToken();
    if (!token || !isLoopbackHost(request.headers.get('host')) || !sameSecret(request.nextUrl.searchParams.get('token'), token)) {
      return new NextResponse('This link is not valid for the running Axio. Use the link printed when it started.', {
        status: 403,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'referrer-policy': 'no-referrer' },
      });
    }
    const response = NextResponse.redirect(new URL('/', request.url), 303);
    response.headers.set('referrer-policy', 'no-referrer');
    response.cookies.set(ACCESS_COOKIE, token, { httpOnly: true, sameSite: 'strict', path: '/' });
    return response;
  }

  const decision = accessFromRequest(request);
  if (decision.ok) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: decision.reason }, { status: decision.status });
  }
  return new NextResponse(decision.reason, { status: decision.status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
