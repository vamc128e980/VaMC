import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  checkRateLimit,
  getClientIp,
  getSessionSecret,
  hashPasswordScrypt,
  isHttpsRequest,
  isScryptHash,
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
  locked_until?: string | null;
  session_version?: number | null;
}

function jsonRes(data: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private',
  );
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

    const secret = getSessionSecret();
    const token = request.cookies.get(MASTERMIND_COOKIE)?.value;
    const session = verifyToken(token, secret);
    if (!session) {
      return jsonRes({ error: 'Session expired. Sign in again.' }, 401);
    }

    const ip = getClientIp(request);
    const rateCheck = await checkRateLimit(
      `mastermind-creds:${ip}:${session.sub.toLowerCase()}`,
      10,
      300,
    );
    if (!rateCheck.allowed) {
      return jsonRes(
        {
          error: `Too many attempts. Try again in ${rateCheck.retryAfterSeconds}s.`,
        },
        429,
      );
    }

    const body = (await request.json()) as Record<string, unknown>;
    const currentPassword = String(body.currentPassword ?? '').trim();
    const nextIdentifier = String(body.newIdentifier ?? '')
      .trim()
      .toLowerCase();
    const nextPassword = String(body.newPassword ?? '').trim();

    if (!currentPassword || !nextIdentifier) {
      return jsonRes({ error: 'Current password and ID are required.' }, 400);
    }

    if (nextIdentifier.length < 2 || nextIdentifier.length > 256) {
      return jsonRes({ error: 'ID must be 2-256 characters.' }, 400);
    }

    if (nextPassword && (nextPassword.length < 6 || nextPassword.length > 128)) {
      return jsonRes(
        { error: 'New password must be 6-128 characters.' },
        400,
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const normalizedSub = session.sub.trim().toLowerCase();

    const escapedSub = normalizedSub.replace(/[%_\\]/g, '\\$&');
    const { data: byId, error: idLookupErr } = await supabaseAdmin
      .from('staff_accounts')
      .select('*')
      .ilike('identifier', escapedSub)
      .in('role', ['mastermind', 'admin'])
      .limit(1)
      .maybeSingle();

    if (idLookupErr) {
      throw new Error(idLookupErr.message);
    }

    let accountData = byId;
    if (!accountData) {
      const { data: byEmail, error: emailLookupErr } = await supabaseAdmin
        .from('staff_accounts')
        .select('*')
        .ilike('email', escapedSub)
        .in('role', ['mastermind', 'admin'])
        .limit(1)
        .maybeSingle();

      if (!emailLookupErr && byEmail) {
        accountData = byEmail;
      }
    }

    const account = accountData as StaffAccountRow | null;
    if (
      !account ||
      account.is_active === false ||
      (account.locked_until &&
        new Date(account.locked_until).getTime() > Date.now())
    ) {
      return jsonRes({ error: 'Account not found.' }, 404);
    }

    if (Math.max(1, Number(account.session_version ?? 1)) !== session.sv) {
      return jsonRes({ error: 'Session revoked. Sign in again.' }, 401);
    }

    const storedHash =
      typeof account.password_hash === 'string' ? account.password_hash : '';
    const validCurrent =
      Boolean(storedHash) &&
      isScryptHash(storedHash) &&
      verifyPasswordScrypt(currentPassword, storedHash);

    if (!validCurrent) {
      return jsonRes({ error: 'Current password is incorrect.' }, 401);
    }

    const escapedNextId = nextIdentifier.replace(/[%_\\]/g, '\\$&');
    const { data: conflictRow } = await supabaseAdmin
      .from('staff_accounts')
      .select('id')
      .ilike('identifier', escapedNextId)
      .neq('id', account.id)
      .limit(1)
      .maybeSingle();

    if (conflictRow) {
      return jsonRes({ error: 'That ID is already in use.' }, 409);
    }

    const nextSv = Number(account.session_version ?? 1) + 1;
    const updatePayload: Record<string, unknown> = {
      identifier: nextIdentifier,
      session_version: nextSv,
      failed_attempts: 0,
      locked_until: null,
      updated_at: new Date().toISOString(),
    };

    if (nextPassword) {
      updatePayload.password_hash = hashPasswordScrypt(nextPassword);
    }

    const { error: updateError } = await supabaseAdmin
      .from('staff_accounts')
      .update(updatePayload)
      .eq('id', account.id);

    if (updateError) {
      throw new Error(updateError.message);
    }

    const now = Math.floor(Date.now() / 1000);
    const displayName = account.name || session.name || 'Mastermind';
    const freshToken = signToken(
      {
        portal: 'mastermind',
        sub: nextIdentifier,
        name: displayName,
        sv: nextSv,
        iat: now,
        exp: now + SESSION_TTL_SECONDS,
      },
      secret,
    );

    const res = jsonRes({
      success: true,
      identifier: nextIdentifier,
      passwordUpdated: Boolean(nextPassword),
    });

    res.cookies.set(MASTERMIND_COOKIE, freshToken, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
      expires: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
    });

    return res;
  } catch (err) {
    console.error('Mastermind credentials update error:', err);
    return jsonRes({ error: 'Failed to update credentials on server.' }, 500);
  }
}