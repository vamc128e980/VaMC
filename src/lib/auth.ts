import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const SESSION_COOKIE = 'session_token';
export const ROLE_COOKIE = 'staff_role';

export const SESSION_ISSUER = 'vamc';
export const SESSION_AUDIENCE = 'vamc-web';
export const SESSION_SCHEMA_VERSION = 1;

export const SESSION_DURATION = 24 * 60 * 60;
export const CLOCK_TOLERANCE = 60;
export const MAX_TOKEN_LENGTH = 4096;

export type UserRole = 'admin' | 'waiter';

export interface SessionPayload {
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

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error(
      'SESSION_SECRET environment variable must be set and at least 32 characters long.',
    );
  }
  return secret;
}

export function isHttpsRequest(request: NextRequest): boolean {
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

export function getClientIp(request: NextRequest): string {
  // Prefer platform-set edge IP headers that cannot be freely forged by clients
  const requestWithIp = request as NextRequest & { ip?: string };
  if (requestWithIp.ip && /^[0-9a-fA-F:.]+$/.test(requestWithIp.ip)) {
    return requestWithIp.ip.slice(0, 128);
  }
  const vercelIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelIp && /^[0-9a-fA-F:.]+$/.test(vercelIp)) {
    return vercelIp.slice(0, 128);
  }
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp && /^[0-9a-fA-F:.]+$/.test(cfIp)) {
    return cfIp.slice(0, 128);
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp && /^[0-9a-fA-F:.]+$/.test(realIp)) {
    return realIp.slice(0, 128);
  }
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    // Use the rightmost entry added by the immediate upstream reverse proxy
    const entries = forwardedFor
      .split(',')
      .map((part) => part.trim())
      .filter((part) => /^[0-9a-fA-F:.]+$/.test(part));
    const proxyIp = entries[entries.length - 1];
    if (proxyIp) {
      return proxyIp.slice(0, 128);
    }
  }
  return 'unknown';
}

export function hashPasswordScrypt(plainPassword: string): string {
  const clean = plainPassword.trim();
  if (!clean) {
    throw new Error('Password cannot be empty.');
  }
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(clean, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function isScryptHash(storedHash: string): boolean {
  const parts = storedHash.trim().split(':');
  return (
    parts.length === 3 &&
    parts[0] === 'scrypt' &&
    Boolean(parts[1]) &&
    Boolean(parts[2]) &&
    parts[2].length % 2 === 0
  );
}

export function verifyPasswordScrypt(
  plainPassword: string,
  storedHash: string,
): boolean {
  const cleanPass = plainPassword.trim();
  const trimmedStored = storedHash.trim();
  if (!cleanPass || !trimmedStored) {
    return false;
  }

  if (!isScryptHash(trimmedStored)) {
    return false;
  }

  try {
    const [, salt, expectedHex] = trimmedStored.split(':');
    const expectedKey = Buffer.from(expectedHex, 'hex');
    if (expectedKey.length === 0) {
      return false;
    }

    const derivedKey = scryptSync(cleanPass, salt, expectedKey.length);
    return (
      derivedKey.length === expectedKey.length &&
      timingSafeEqual(derivedKey, expectedKey)
    );
  } catch {
    return false;
  }
}

export function createSessionToken(
  identifier: string,
  role: UserRole,
  sessionVersion: number,
  secret: string,
  staffId?: number,
): string {
  const now = Math.floor(Date.now() / 1000);

  const payload: SessionPayload = {
    sub: identifier,
    role,
    ...(Number.isSafeInteger(staffId) && Number(staffId) > 0
      ? { uid: Number(staffId) }
      : {}),
    sv:
      Number.isInteger(sessionVersion) && sessionVersion > 0
        ? sessionVersion
        : 1,
    iat: now,
    exp: now + SESSION_DURATION,
    iss: SESSION_ISSUER,
    aud: SESSION_AUDIENCE,
    v: SESSION_SCHEMA_VERSION,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString(
    'base64url',
  );
  const signature = createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  return `${encodedPayload}.${signature}`;
}

export function verifySessionTokenStructure(
  token: string | undefined,
  secret: string,
): SessionPayload | null {
  try {
    if (!token || token.length > MAX_TOKEN_LENGTH) {
      return null;
    }

    const parts = token.split('.');
    if (parts.length !== 2) {
      return null;
    }

    const [encodedPayload, providedSignature] = parts;
    if (!encodedPayload || !providedSignature) {
      return null;
    }

    const expectedSignature = createHmac('sha256', secret)
      .update(encodedPayload)
      .digest();
    const actualSignature = Buffer.from(providedSignature, 'base64url');

    if (
      actualSignature.length !== expectedSignature.length ||
      !timingSafeEqual(actualSignature, expectedSignature)
    ) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as SessionPayload;

    const now = Math.floor(Date.now() / 1000);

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
      payload.v !== SESSION_SCHEMA_VERSION ||
      payload.iat > now + CLOCK_TOLERANCE ||
      payload.exp <= now ||
      payload.exp <= payload.iat ||
      payload.exp - payload.iat > SESSION_DURATION
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export interface VerifiedStaffSession {
  id: number;
  identifier: string;
  name: string;
  role: UserRole;
  sessionVersion: number;
  expiresAt: number;
}

export async function getVerifiedSession(
  request: NextRequest,
): Promise<VerifiedStaffSession | null> {
  const secret = getSessionSecret();
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const payload = verifySessionTokenStructure(token, secret);
  if (!payload) {
    return null;
  }

  const supabaseAdmin = getSupabaseAdmin();
  const escapedSub = payload.sub.trim().replace(/[%_\\]/g, '\\$&');
  let accountQuery = supabaseAdmin
    .from('staff_accounts')
    .select(
      'id, identifier, name, role, is_active, session_version, locked_until',
    );
  accountQuery = payload.uid
    ? accountQuery.eq('id', payload.uid)
    : accountQuery.ilike('identifier', escapedSub);
  const { data: account, error } = await accountQuery
    .eq('role', payload.role)
    .limit(1)
    .maybeSingle();

  if (error || !account || account.is_active === false) {
    return null;
  }

  const dbVersion = Math.max(1, Number(account.session_version ?? 1));
  if (dbVersion !== payload.sv) {
    return null;
  }

  if (
    account.locked_until &&
    new Date(account.locked_until).getTime() > Date.now()
  ) {
    return null;
  }

  return {
    id: account.id,
    identifier: account.identifier,
    name:
      account.name ||
      (payload.role === 'admin' ? 'Master Admin' : 'Floor Steward'),
    role: payload.role,
    sessionVersion: dbVersion,
    expiresAt: payload.exp,
  };
}

export async function requireRole(
  request: NextRequest,
  allowedRoles: UserRole[],
): Promise<
  | { ok: true; session: VerifiedStaffSession }
  | { ok: false; response: NextResponse }
> {
  try {
    const session = await getVerifiedSession(request);
    if (!session) {
      const res = NextResponse.json(
        { error: 'Unauthorized. Please log in again.' },
        { status: 401 },
      );
      res.headers.set('Cache-Control', 'no-store, private');
      clearSessionCookies(res, isHttpsRequest(request));
      return { ok: false, response: res };
    }

    if (!allowedRoles.includes(session.role)) {
      const res = NextResponse.json(
        { error: 'Forbidden. Insufficient permissions.' },
        { status: 403 },
      );
      res.headers.set('Cache-Control', 'no-store, private');
      return { ok: false, response: res };
    }

    return { ok: true, session };
  } catch (err) {
    console.error('Auth verification failure:', err);
    const res = NextResponse.json(
      { error: 'Authentication service misconfigured.' },
      { status: 500 },
    );
    res.headers.set('Cache-Control', 'no-store, private');
    return { ok: false, response: res };
  }
}

export function setSessionCookies(
  response: NextResponse,
  token: string,
  role: UserRole,
  secure: boolean,
): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DURATION,
  });

  response.cookies.set(ROLE_COOKIE, role, {
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DURATION,
  });
}

export function clearSessionCookies(
  response: NextResponse,
  secure: boolean,
): void {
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

export async function checkRateLimit(
  rateKey: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (!rateKey || rateKey.length > 512 || !Number.isInteger(maxAttempts) || maxAttempts < 1 ||
      !Number.isInteger(windowSeconds) || windowSeconds < 1) {
    return { allowed: false, retryAfterSeconds: Math.max(1, windowSeconds || 1) };
  }
  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin.rpc('check_rate_limit_atomic', {
      p_rate_key: rateKey,
      p_max_attempts: maxAttempts,
      p_window_seconds: windowSeconds,
    });
    if (error || !Array.isArray(data) || !data[0] || typeof data[0].allowed !== 'boolean') {
      console.error('Atomic rate limit check failed:', error?.message || 'Invalid RPC response');
      return { allowed: false, retryAfterSeconds: windowSeconds };
    }
    return {
      allowed: data[0].allowed,
      retryAfterSeconds: Math.max(0, Number(data[0].retry_after_seconds) || 0),
    };
  } catch (error) {
    console.error('Atomic rate limit check failed:', error);
    return { allowed: false, retryAfterSeconds: windowSeconds };
  }
}

export async function resetRateLimit(rateKey: string): Promise<void> {
  const supabaseAdmin = getSupabaseAdmin();
  const { error } = await supabaseAdmin
    .from('rate_limit_buckets')
    .delete()
    .eq('rate_key', rateKey);
  if (error) throw new Error(`Rate limit reset failed: ${error.message}`);
}
