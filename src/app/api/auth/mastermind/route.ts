import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  checkRateLimit,
  getClientIp,
  getSessionSecret,
  isHttpsRequest,
  isScryptHash,
  resetRateLimit,
  verifyPasswordScrypt,
} from '@/lib/auth';

const MASTERMIND_COOKIE = 'vamc_mastermind_session';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BODY_SIZE = 8192;
const SESSION_TTL_SECONDS = 12 * 60 * 60;

interface MastermindSessionPayload {
  portal: 'mastermind';
  sub: string;
  name: string;
  sv: number;
  iat: number;
  exp: number;
}

interface StaffAccountRow {
  id: string | number;
  role?: string | null;
  identifier?: string | null;
  email?: string | null;
  password_hash?: string | null;
  name?: string | null;
  is_active?: boolean | null;
  session_version?: number | null;
  failed_attempts?: number | null;
  locked_until?: string | null;
}

function jsonRes(
  data: Record<string, unknown>,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private',
  );
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.headers.set(k, v);
    }
  }
  return res;
}

function signToken(payload: MastermindSessionPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(
  token: string | undefined,
  secret: string,
): MastermindSessionPayload | null {
  if (!token || typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as MastermindSessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.portal !== 'mastermind' ||
      !parsed.sub ||
      parsed.exp <= now ||
      !Number.isSafeInteger(parsed.sv)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function setMastermindCookie(
  res: NextResponse,
  token: string,
  secure: boolean,
) {
  res.cookies.set(MASTERMIND_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    expires: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
  });
}

function clearMastermindCookie(res: NextResponse, secure: boolean) {
  res.cookies.set(MASTERMIND_COOKIE, '', {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

async function lookupMastermindAccount(
  identifier: string,
): Promise<StaffAccountRow | null> {
  const supabaseAdmin = getSupabaseAdmin();
  const normalized = identifier.trim().toLowerCase();
  if (!normalized || normalized.length > 256) return null;

  const escaped = normalized.replace(/[%_\\]/g, '\\$&');
  const { data: byId, error: idErr } = await supabaseAdmin
    .from('staff_accounts')
    .select('*')
    .ilike('identifier', escaped)
    .in('role', ['mastermind', 'admin'])
    .limit(1)
    .maybeSingle();

  if (idErr) {
    throw new Error(idErr.message);
  }
  if (byId) {
    return byId as StaffAccountRow;
  }

  const { data: byEmail, error: emailErr } = await supabaseAdmin
    .from('staff_accounts')
    .select('*')
    .ilike('email', escaped)
    .in('role', ['mastermind', 'admin'])
    .limit(1)
    .maybeSingle();

  if (emailErr) {
    if (emailErr.code !== '42703') {
      console.error('Mastermind email lookup error:', emailErr.message);
    }
    return null;
  }
  return (byEmail as StaffAccountRow | null) ?? null;
}

async function performLogout(request: NextRequest): Promise<NextResponse> {
  const secure = isHttpsRequest(request);
  const secret = getSessionSecret();
  const token = request.cookies.get(MASTERMIND_COOKIE)?.value;
  const session = verifyToken(token, secret);

  if (session?.sub) {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const account = await lookupMastermindAccount(session.sub);
      if (account) {
        const { error: revokeErr } = await supabaseAdmin
          .from('staff_accounts')
          .update({
            session_version: Number(account.session_version ?? 1) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', account.id);
        if (revokeErr) {
          return jsonRes(
            { error: 'Unable to revoke Mastermind session right now.' },
            503,
          );
        }
      }
    } catch {
      return jsonRes(
        { error: 'Unable to revoke Mastermind session right now.' },
        503,
      );
    }
  }

  const res = jsonRes({ success: true, authenticated: false });
  clearMastermindCookie(res, secure);
  return res;
}

export async function GET(request: NextRequest) {
  const secure = isHttpsRequest(request);

  try {
    const secret = getSessionSecret();
    const token = request.cookies.get(MASTERMIND_COOKIE)?.value;
    const session = verifyToken(token, secret);

    if (!session) {
      return jsonRes({ authenticated: false }, 200);
    }

    const account = await lookupMastermindAccount(session.sub);
    if (
      !account ||
      account.is_active === false ||
      Number(account.session_version ?? 1) !== session.sv
    ) {
      const res = jsonRes({ authenticated: false }, 200);
      clearMastermindCookie(res, secure);
      return res;
    }

    return jsonRes({
      authenticated: true,
      name: session.name,
      identifier: session.sub,
      expiresAt: session.exp * 1000,
    });
  } catch {
    return jsonRes({ authenticated: false }, 200);
  }
}

export async function POST(request: NextRequest) {
  const secure = isHttpsRequest(request);

  try {
    const contentLength = Number(request.headers.get('content-length') || 0);
    const contentType = request.headers.get('content-type') || '';

    if (
      contentLength > MAX_BODY_SIZE ||
      !contentType.toLowerCase().includes('application/json')
    ) {
      return jsonRes({ error: 'Invalid request.' }, 400);
    }

    const body = (await request.json()) as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      return jsonRes({ error: 'Invalid request payload.' }, 400);
    }

    if (body.action === 'logout') {
      return performLogout(request);
    }

    const rawIdentifier = String(body.identifier ?? '').trim();
    const rawPassword = String(body.password ?? '').trim();

    if (
      !rawIdentifier ||
      !rawPassword ||
      rawIdentifier.length > 256 ||
      rawPassword.length > 1024
    ) {
      return jsonRes({ error: 'All fields are required.' }, 400);
    }

    const identifier = rawIdentifier.toLowerCase();
    const ip = getClientIp(request);
    const rateKey = `mastermind-login:${ip}:${identifier}`;
    const rateCheck = await checkRateLimit(rateKey, 10, 300);
    if (!rateCheck.allowed) {
      return jsonRes(
        {
          error: `Too many login attempts. Try again in ${rateCheck.retryAfterSeconds}s.`,
        },
        429,
        { 'Retry-After': String(rateCheck.retryAfterSeconds) },
      );
    }

    const secret = getSessionSecret();
    const supabaseAdmin = getSupabaseAdmin();
    const account = await lookupMastermindAccount(identifier);

    if (!account || account.is_active === false) {
      return jsonRes({ error: 'Invalid Mastermind credentials.' }, 401);
    }

    if (account.locked_until) {
      const lockExpiry = new Date(account.locked_until).getTime();
      if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
        const retrySecs = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 1000));
        return jsonRes(
          {
            error: `Account temporarily locked due to failed attempts. Try again in ${Math.ceil(retrySecs / 60)} min.`,
          },
          423,
          { 'Retry-After': String(retrySecs) },
        );
      }
    }

    const storedHash =
      typeof account.password_hash === 'string' ? account.password_hash : '';
    const validPassword =
      Boolean(storedHash) &&
      isScryptHash(storedHash) &&
      verifyPasswordScrypt(rawPassword, storedHash);

    if (!validPassword) {
      const { data: lockRows } = await supabaseAdmin.rpc(
        'record_staff_login_failure',
        {
          p_staff_id: account.id,
          p_max_attempts: 5,
          p_lockout_seconds: 15 * 60,
        },
      );
      const lockInfo = Array.isArray(lockRows) ? lockRows[0] : lockRows;
      if (lockInfo?.locked_until) {
        const retrySecs = Math.max(1, Number(lockInfo.retry_after_seconds ?? 900));
        return jsonRes(
          {
            error: `Too many failed attempts. Account locked for ${Math.ceil(retrySecs / 60)} min.`,
          },
          423,
          { 'Retry-After': String(retrySecs) },
        );
      }
      return jsonRes({ error: 'Invalid Mastermind credentials.' }, 401);
    }

    await resetRateLimit(rateKey);

    if (Number(account.failed_attempts ?? 0) > 0 || Boolean(account.locked_until)) {
      const { error: resetErr } = await supabaseAdmin
        .from('staff_accounts')
        .update({
          failed_attempts: 0,
          locked_until: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', account.id);
      if (resetErr) {
        console.error('Mastermind lockout reset error:', resetErr.message);
      }
    }

    const now = Math.floor(Date.now() / 1000);
    const sub = String(account.identifier || account.email || identifier)
      .trim()
      .toLowerCase();
    const displayName = account.name || 'Mastermind Operator';
    const sv = Number(account.session_version ?? 1);

    const token = signToken(
      {
        portal: 'mastermind',
        sub,
        name: displayName,
        sv,
        iat: now,
        exp: now + SESSION_TTL_SECONDS,
      },
      secret,
    );

    const res = jsonRes({
      success: true,
      authenticated: true,
      name: displayName,
    });
    setMastermindCookie(res, token, secure);
    return res;
  } catch (err) {
    console.error('Mastermind auth error:', err);
    return jsonRes({ error: 'Authentication service unavailable.' }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  return performLogout(request);
}
