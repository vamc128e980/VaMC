import { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE = 'session_token';
const ROLE_COOKIE = 'staff_role';
const MASTERMIND_COOKIE = 'vamc_mastermind_session';
const MEGAMIND_COOKIE = 'mm_session';

const SESSION_ISSUER = 'vamc';
const SESSION_AUDIENCE = 'vamc-web';
const SESSION_SCHEMA_VERSION = 1;

const MAX_TOKEN_LENGTH = 4096;
const MAX_SESSION_AGE = 24 * 60 * 60;
const CLOCK_TOLERANCE = 60;

type UserRole = 'admin' | 'waiter';

interface SessionPayload {
  sub: string;
  role: UserRole;
  uid?: number;
  sv: number;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
  v: number;
}

interface PortalSessionPayload {
  id?: string | number;
  sub: string;
  sv: number;
  exp: number;
  portal: 'mastermind' | 'megamind';
  role?: string;
}

let cachedCspHttp: string | null = null;
let cachedCspHttps: string | null = null;

function getSessionSecret(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return null;
  }
  return secret;
}

function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  return (
    process.env.NODE_ENV === 'production' ||
    request.nextUrl.protocol === 'https:' ||
    forwardedProto === 'https'
  );
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Invalid base64url');
  }

  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);

  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeUtf8(value: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(value);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const copy = new Uint8Array(buffer);
  copy.set(encoded);
  return copy;
}

async function verifySessionCrypto(
  token?: string,
): Promise<SessionPayload | null> {
  try {
    const secret = getSessionSecret();
    if (!secret || !token || token.length > MAX_TOKEN_LENGTH) {
      return null;
    }

    const parts = token.split('.');
    if (parts.length !== 2) {
      return null;
    }

    const [encodedPayload, encodedSignature] = parts;
    if (!encodedPayload || !encodedSignature) {
      return null;
    }

    const payloadBytes = decodeBase64Url(encodedPayload);
    const signatureBytes = decodeBase64Url(encodedSignature);

    const payload = JSON.parse(
      new TextDecoder().decode(payloadBytes),
    ) as SessionPayload;

    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      payload.sub.length > 256 ||
      (payload.uid !== undefined &&
        (!Number.isSafeInteger(payload.uid) || payload.uid <= 0)) ||
      !['admin', 'waiter'].includes(payload.role) ||
      !Number.isSafeInteger(payload.sv) ||
      payload.sv < 1 ||
      !Number.isSafeInteger(payload.iat) ||
      !Number.isSafeInteger(payload.exp) ||
      payload.iss !== SESSION_ISSUER ||
      payload.aud !== SESSION_AUDIENCE ||
      payload.v !== SESSION_SCHEMA_VERSION
    ) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);

    if (
      payload.iat > now + CLOCK_TOLERANCE ||
      payload.exp <= now ||
      payload.exp <= payload.iat ||
      payload.exp - payload.iat > MAX_SESSION_AGE
    ) {
      return null;
    }

    const key = await crypto.subtle.importKey(
      'raw',
      encodeUtf8(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );

    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      signatureBytes,
      encodeUtf8(encodedPayload),
    );

    return valid ? payload : null;
  } catch {
    return null;
  }
}

async function verifySessionVersion(
  payload: SessionPayload,
): Promise<boolean> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceKey) {
    return false;
  }

  try {
    const queryUrl = new URL('/rest/v1/staff_accounts', supabaseUrl);
    queryUrl.searchParams.set(
      'select',
      'session_version,is_active,locked_until',
    );
    if (payload.uid) {
      queryUrl.searchParams.set('id', `eq.${payload.uid}`);
    } else {
      const escapedSub = payload.sub.trim().replace(/[%_\\]/g, '\\$&');
      queryUrl.searchParams.set('identifier', `ilike.${escapedSub}`);
    }
    queryUrl.searchParams.set('role', `eq.${payload.role}`);
    queryUrl.searchParams.set('limit', '1');

    const res = await fetch(queryUrl.toString(), {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return false;
    }

    const rows = (await res.json()) as Array<{
      session_version?: number;
      is_active?: boolean;
      locked_until?: string | null;
    }>;

    const account = rows?.[0];
    if (!account || account.is_active === false) {
      return false;
    }

    if (
      account.locked_until &&
      new Date(account.locked_until).getTime() > Date.now()
    ) {
      return false;
    }

    const dbVersion = Number(account.session_version ?? 1);
    return dbVersion === payload.sv;
  } catch {
    return false;
  }
}

async function verifyPortalSessionCrypto(
  token: string | undefined,
  expectedPortal: 'mastermind' | 'megamind',
): Promise<PortalSessionPayload | null> {
  try {
    const secret = getSessionSecret();
    if (!secret || !token || token.length > MAX_TOKEN_LENGTH) {
      return null;
    }

    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return null;
    }

    const [encodedPayload, encodedSignature] = parts;
    const payloadBytes = decodeBase64Url(encodedPayload);
    const signatureBytes = decodeBase64Url(encodedSignature);

    const key = await crypto.subtle.importKey(
      'raw',
      encodeUtf8(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );

    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      signatureBytes,
      encodeUtf8(encodedPayload),
    );
    if (!valid) {
      return null;
    }

    const raw = JSON.parse(
      new TextDecoder().decode(payloadBytes),
    ) as Record<string, unknown>;

    const now = Math.floor(Date.now() / 1000);
    const exp = Number(raw?.exp ?? 0);
    if (!Number.isFinite(exp) || exp <= now) {
      return null;
    }

    if (expectedPortal === 'mastermind') {
      if (
        raw.portal !== 'mastermind' ||
        typeof raw.sub !== 'string' ||
        !raw.sub ||
        !Number.isSafeInteger(raw.sv)
      ) {
        return null;
      }
      return {
        portal: 'mastermind',
        sub: raw.sub,
        sv: Number(raw.sv),
        exp,
      };
    }

    if (
      typeof raw.identifier !== 'string' ||
      !raw.identifier ||
      !Number.isSafeInteger(raw.v)
    ) {
      return null;
    }
    return {
      portal: 'megamind',
      id:
        typeof raw.id === 'string' || typeof raw.id === 'number'
          ? raw.id
          : undefined,
      sub: raw.identifier,
      sv: Number(raw.v),
      exp,
      role: typeof raw.role === 'string' ? raw.role : undefined,
    };
  } catch {
    return null;
  }
}

async function verifyPortalSessionVersion(
  payload: PortalSessionPayload,
): Promise<boolean> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) {
    return false;
  }

  try {
    const allowedRoles =
      payload.portal === 'mastermind'
        ? ['mastermind', 'admin']
        : ['megamind', 'admin'];
    const rolesFilter = `in.(${allowedRoles.join(',')})`;

    const queryUrl = new URL('/rest/v1/staff_accounts', supabaseUrl);
    queryUrl.searchParams.set(
      'select',
      'session_version,is_active,role,locked_until',
    );
    if (payload.portal === 'megamind' && payload.id !== undefined) {
      queryUrl.searchParams.set('id', `eq.${String(payload.id)}`);
    } else {
      const escapedSub = payload.sub.trim().replace(/[%_\\]/g, '\\$&');
      queryUrl.searchParams.set('identifier', `ilike.${escapedSub}`);
    }
    queryUrl.searchParams.set('role', rolesFilter);
    queryUrl.searchParams.set('limit', '1');

    const res = await fetch(queryUrl.toString(), {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return false;
    }

    let rows = (await res.json()) as Array<{
      session_version?: number;
      is_active?: boolean;
      role?: string | null;
      locked_until?: string | null;
    }>;

    if ((!rows || rows.length === 0) && payload.portal === 'mastermind') {
      const emailUrl = new URL('/rest/v1/staff_accounts', supabaseUrl);
      emailUrl.searchParams.set(
        'select',
        'session_version,is_active,role,locked_until',
      );
      const escapedEmail = payload.sub.trim().toLowerCase().replace(/[%_\\]/g, '\\$&');
      emailUrl.searchParams.set(
        'email',
        `ilike.${escapedEmail}`,
      );
      emailUrl.searchParams.set('role', rolesFilter);
      emailUrl.searchParams.set('limit', '1');
      const emailRes = await fetch(emailUrl.toString(), {
        method: 'GET',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      });
      if (emailRes.ok) {
        rows = (await emailRes.json()) as typeof rows;
      }
    }

    const account = rows?.[0];
    if (!account || account.is_active === false) {
      return false;
    }
    if (account.locked_until && new Date(account.locked_until).getTime() > Date.now()) {
      return false;
    }
    if (account.role && !allowedRoles.includes(account.role)) {
      return false;
    }
    return Math.max(1, Number(account.session_version ?? 1)) === payload.sv;
  } catch {
    return false;
  }
}

function getCspHeader(secure: boolean): string {
  const cached = secure ? cachedCspHttps : cachedCspHttp;
  if (cached) {
    return cached;
  }

  const isDev = process.env.NODE_ENV === 'development';
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
  let supabaseOrigin = '';
  let supabaseWsOrigin = '';

  try {
    if (supabaseUrl) {
      const parsed = new URL(supabaseUrl);
      supabaseOrigin = parsed.origin;
      supabaseWsOrigin = parsed.origin.replace(/^http/, 'ws');
    }
  } catch {
    supabaseOrigin = '';
    supabaseWsOrigin = '';
  }

  const googleTranslateOrigins =
    'https://translate.google.com https://translate.googleapis.com https://translate-pa.googleapis.com https://translate.gstatic.com https://www.gstatic.com';

  const scriptSrc = isDev
    ? `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${googleTranslateOrigins}`
    : `script-src 'self' 'unsafe-inline' ${googleTranslateOrigins}`;

  const connectSources = [
    "'self'",
    supabaseOrigin,
    supabaseWsOrigin,
    'https://translate.google.com',
    'https://translate.googleapis.com',
    'https://translate-pa.googleapis.com',
    'https://translate.gstatic.com',
  ]
    .filter(Boolean)
    .join(' ');

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "frame-src 'self' https://translate.google.com https://translate.googleapis.com",
    "object-src 'none'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://www.gstatic.com https://translate.googleapis.com https://translate.gstatic.com https://fonts.googleapis.com",
    `img-src 'self' data: blob: https: ${supabaseOrigin}`.trim(),
    "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src ${connectSources}`,
    "worker-src 'self' blob:",
  ];

  if (secure && !isDev) {
    directives.push('upgrade-insecure-requests');
  }

  const headerValue = directives.join('; ');
  if (supabaseOrigin) {
    if (secure) {
      cachedCspHttps = headerValue;
    } else {
      cachedCspHttp = headerValue;
    }
  }
  return headerValue;
}

function applySecurityHeaders(
  response: NextResponse,
  secure: boolean,
  isProtectedRoute: boolean,
): NextResponse {
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()',
  );
  response.headers.set('Content-Security-Policy', getCspHeader(secure));

  if (isProtectedRoute) {
    response.headers.set(
      'Cache-Control',
      'private, no-store, no-cache, must-revalidate',
    );
  }

  if (secure) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    );
  }

  return response;
}

function clearAuthCookies(response: NextResponse, secure: boolean): void {
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });

  response.cookies.set(ROLE_COOKIE, '', {
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

function redirectToLogin(
  request: NextRequest,
  role: UserRole,
  secure: boolean,
): NextResponse {
  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = '/login';
  loginUrl.search = `?role=${role}`;

  const response = NextResponse.redirect(loginUrl);
  clearAuthCookies(response, secure);
  return applySecurityHeaders(response, secure, true);
}

export async function proxy(request: NextRequest) {
  const secure = isHttpsRequest(request);
  const { pathname, searchParams } = request.nextUrl;

  const isAdminRoute =
    pathname === '/admin' || pathname.startsWith('/admin/');
  const isWaiterRoute =
    pathname === '/waiter' || pathname.startsWith('/waiter/');
  const isMastermindProtected =
    pathname === '/mastermind' ||
    (pathname.startsWith('/mastermind/') && pathname !== '/mastermind/login');
  const isMegamindProtected =
    pathname === '/megamind' ||
    (pathname.startsWith('/megamind/') && pathname !== '/megamind/login');
  const isStandaloneModuleRoute =
    pathname === '/mastermind/login' ||
    pathname === '/megamind/login' ||
    pathname === '/joyboy' ||
    pathname.startsWith('/joyboy/');
  const isLoginRoute = pathname === '/login';

  const token = request.cookies.get(SESSION_COOKIE)?.value;

  if (isMastermindProtected) {
    const mmToken = request.cookies.get(MASTERMIND_COOKIE)?.value;
    const cryptoMm = mmToken
      ? await verifyPortalSessionCrypto(mmToken, 'mastermind')
      : null;
    const validMm = cryptoMm
      ? await verifyPortalSessionVersion(cryptoMm)
      : false;
    if (!validMm) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/mastermind/login';
      loginUrl.search = '';
      const res = NextResponse.redirect(loginUrl);
      res.cookies.set(MASTERMIND_COOKIE, '', {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
        expires: new Date(0),
      });
      return applySecurityHeaders(res, secure, true);
    }
    return applySecurityHeaders(NextResponse.next(), secure, true);
  }

  if (isMegamindProtected) {
    const megaToken = request.cookies.get(MEGAMIND_COOKIE)?.value;
    const cryptoMega = megaToken
      ? await verifyPortalSessionCrypto(megaToken, 'megamind')
      : null;
    const validMega = cryptoMega
      ? await verifyPortalSessionVersion(cryptoMega)
      : false;
    if (!validMega) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/megamind/login';
      loginUrl.search = '';
      const res = NextResponse.redirect(loginUrl);
      res.cookies.set(MEGAMIND_COOKIE, '', {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
        expires: new Date(0),
      });
      return applySecurityHeaders(res, secure, true);
    }
    return applySecurityHeaders(NextResponse.next(), secure, true);
  }

  if (isAdminRoute || isWaiterRoute) {
    let session: SessionPayload | null = null;
    if (token) {
      const cryptoSession = await verifySessionCrypto(token);
      if (cryptoSession && (await verifySessionVersion(cryptoSession))) {
        session = cryptoSession;
      }
    }

    const isAdmin = session?.role === 'admin';
    const isWaiter = session?.role === 'waiter';

    if (isAdminRoute && !isAdmin) {
      return redirectToLogin(request, 'admin', secure);
    }

    if (isWaiterRoute && !isWaiter && !isAdmin) {
      return redirectToLogin(request, 'waiter', secure);
    }

    const response = NextResponse.next();
    return applySecurityHeaders(response, secure, true);
  }

  if (isStandaloneModuleRoute) {
    const response = NextResponse.next();
    return applySecurityHeaders(response, secure, true);
  }

  if (isLoginRoute && token && !searchParams.get('role')) {
    const cryptoSession = await verifySessionCrypto(token);
    if (cryptoSession && (await verifySessionVersion(cryptoSession))) {
      const targetUrl = request.nextUrl.clone();
      targetUrl.pathname = cryptoSession.role === 'admin' ? '/admin' : '/waiter';
      targetUrl.search = '';
      return applySecurityHeaders(
        NextResponse.redirect(targetUrl),
        secure,
        true,
      );
    }
  }

  const response = NextResponse.next();
  if (token && isLoginRoute) {
    const valid = await verifySessionCrypto(token);
    if (!valid) {
      clearAuthCookies(response, secure);
    }
  }

  return applySecurityHeaders(response, secure, isLoginRoute);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff|woff2)$).*)',
  ],
};
