import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'

// Routes that must work for someone with no account at all.
//
// '/verify/' is the document verification page reached from the QR printed on HR letters — a bank
// clerk or landlord has to be able to open it, or every issued document is unverifiable by the
// people it was issued for.
//
// '/fr/' and '/il/' are the founder-facing fundraise status page and investor approval list. Both
// are built as account-free experiences and the app generates share links for them, but they were
// missing here — so every link we sent a founder bounced them to a login they do not have. The
// bug was invisible internally because staff open those links already signed in.
//
// '/apply/' is the readable alias for the founder form's /f/ links (20261011000000) — same page, so
// it must be just as reachable by a founder with no account.
//
// '/api/mcp' and '/.well-known/' are the Claude connector (MCP). They authenticate with a bearer
// token, not a cookie, so redirecting them to /login would break the protocol: an unauthenticated
// call must get the route's own 401, which is what tells Claude to start signing the person in.
const PUBLIC_ROUTES = ['/login', '/privacy', '/terms', '/auth', '/f/', '/apply/', '/fr/', '/pr/', '/il/', '/verify/', '/api/mcp', '/.well-known/']

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    }
  )

  // getSession() reads the cookie without a network round-trip (~1ms).
  // Page-level code calls getUser() for authoritative validation.
  const { data: { session } } = await supabase.auth.getSession()
  const pathname = request.nextUrl.pathname
  // '/apply' exactly is the general founder link (20261013000000); matched exactly so no other route
  // starting with those letters goes public by accident.
  const isPublicRoute = pathname === '/apply' || PUBLIC_ROUTES.some((r) => pathname.startsWith(r))

  if (!session && !isPublicRoute) {
    const login = new URL('/login', request.url)
    // Keep where they were going, so a deep link (or Claude's consent screen, whose pending
    // authorization would otherwise be lost) works after signing in. Not for '/', which login
    // already routes by role.
    if (pathname !== '/') login.searchParams.set('next', pathname + request.nextUrl.search)
    return NextResponse.redirect(login)
  }

  // For root and login redirects, do a lightweight role lookup only when necessary.
  if (session && (pathname === '/login' || pathname === '/')) {
    const { data: userRow } = await supabase
      .from('users')
      .select('role')
      .eq('id', session.user.id)
      .single()

    if (!userRow) {
      return NextResponse.redirect(new URL('/auth/denied', request.url))
    }

    const destination =
      userRow.role === 'super_admin'         ? '/super-admin/orgs'
      : userRow.role === 'franchise_partner' ? '/my-companies'
      : userRow.role === 'associate'         ? '/pipelines'
      : '/dashboard'
    return NextResponse.redirect(new URL(destination, request.url))
  }

  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
