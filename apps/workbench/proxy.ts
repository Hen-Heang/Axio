import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, accessFromRequest, configuredToken, isLoopbackHost, RETURN_COOKIE, safeReturnPath, sameSecret } from './lib/server/access';

/**
 * Shown instead of a page when this tab's sign-in has ended, usually because Axio was
 * restarted (each start has a new secret). No script and nothing from the request is
 * written into it.
 */
const SIGNED_OUT_PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Axio again · Axio</title>
<style>
:root{color-scheme:light dark;font-family:"Segoe UI",system-ui,sans-serif}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:Canvas;color:CanvasText}
main{max-width:30rem;padding:2rem;line-height:1.55}
h1{font-size:1.05rem;margin:0 0 .5rem}
p{margin:.5rem 0;font-size:.9rem;opacity:.85}
code{font-size:.85rem}
</style></head>
<body><main data-testid="signed-out">
<h1>Open Axio again to continue</h1>
<p>This tab's sign-in has ended, usually because Axio was restarted. Your tasks, conversations and evidence are kept on this computer.</p>
<p>Open Axio with the link its launcher printed. If Axio is not running, start it with <code>npm run workbench</code>. You come back to this page.</p>
</main></body></html>`;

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
    // Back to where the tab was when its sign-in ended, else Home.
    const back = safeReturnPath(request.cookies.get(RETURN_COOKIE)?.value);
    const response = NextResponse.redirect(new URL(back ?? '/', request.url), 303);
    response.headers.set('referrer-policy', 'no-referrer');
    response.cookies.set(ACCESS_COOKIE, token, { httpOnly: true, sameSite: 'strict', path: '/' });
    if (back) response.cookies.delete(RETURN_COOKIE);
    return response;
  }

  const decision = accessFromRequest(request);
  if (decision.ok) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: decision.reason }, { status: decision.status });
  }
  // A page (or its in-app navigation) from a tab whose sign-in ended: explain, and remember where it was.
  if (decision.signedOut && request.method === 'GET') {
    const response = new NextResponse(SIGNED_OUT_PAGE, { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    // Only a page the person loaded: link prefetches and in-app requests do not move the return point.
    const document = request.headers.get('sec-fetch-dest') === 'document' && !request.headers.get('rsc');
    const back = document ? safeReturnPath(request.nextUrl.pathname + request.nextUrl.search) : null;
    if (back) response.cookies.set(RETURN_COOKIE, back, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 60 * 60 * 24 });
    return response;
  }
  return new NextResponse(decision.reason, { status: decision.status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
