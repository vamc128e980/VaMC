import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  checkRateLimit,
  getClientIp,
  getSessionSecret,
  hashPasswordScrypt,
  isHttpsRequest,
} from '@/lib/auth';
import { escapeIlikePattern } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 8192;
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MEGAMIND_ROLES = ['megamind', 'admin'];

interface MegamindSessionData {
  id: string | number;
  identifier: string;
  name: string;
  role: string;
  v: number;
  exp: number;
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private',
  );
  return res;
}

function readMmSession(
  request: NextRequest,
  secret: string,
): MegamindSessionData | null {
  const raw = request.cookies.get('mm_session')?.value;
  if (!raw || raw.length > 4096 || !raw.includes('.')) return null;
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [encoded, sig] = parts;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as MegamindSessionData;
    const now = Math.floor(Date.now() / 1000);
    if (
      !parsed?.id ||
      typeof parsed.identifier !== 'string' ||
      !parsed.identifier ||
      !Number.isSafeInteger(parsed.v) ||
      !Number.isSafeInteger(parsed.exp) ||
      parsed.exp <= now
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function verifyPasswordHash(plainPassword: string, storedHash: string): boolean {
  if (!storedHash) return false;
  const trimmed = storedHash.trim();
  const sep = trimmed.includes(':') ? ':' : '$';
  const parts = trimmed.split(sep);
  if (parts.length === 3 && parts[0] === 'scrypt') {
    const [, salt, keyHex] = parts;
    if (!salt || !keyHex || keyHex.length % 2 !== 0) return false;
    try {
      const keyBuf = Buffer.from(keyHex, 'hex');
      if (keyBuf.length === 0) return false;
      const derived = crypto.scryptSync(plainPassword, salt, keyBuf.length);
      return (
        derived.length === keyBuf.length &&
        crypto.timingSafeEqual(derived, keyBuf)
      );
    } catch {
      return false;
    }
  }
  return false;
}

function signMmSession(
  data: Omit<MegamindSessionData, 'exp'>,
  secret: string,
): string {
  const payload: MegamindSessionData = {
    ...data,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export async function POST(request: NextRequest) {
  const secure = isHttpsRequest(request);

  try {
    const contentLength = Number(request.headers.get('content-length') || 0);
    const contentType = request.headers.get('content-type') || '';
    if (
      contentLength > MAX_BODY_BYTES ||
      !contentType.toLowerCase().includes('application/json')
    ) {
      return jsonResponse({ error: 'Invalid request.' }, 400);
    }

    const secret = getSessionSecret();
    const session = readMmSession(request, secret);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized session.' }, 401);
    }

    const ip = getClientIp(request);
    const rateCheck = await checkRateLimit(
      `megamind-creds:${ip}:${session.identifier.toLowerCase()}`,
      10,
      300,
    );
    if (!rateCheck.allowed) {
      return jsonResponse(
        {
          error: `Too many attempts. Try again in ${rateCheck.retryAfterSeconds}s.`,
        },
        429,
      );
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request.' }, 400);
    }

    const currentPassword = String(body.currentPassword ?? '').trim();
    const newIdentifier = String(body.newIdentifier ?? '')
      .trim()
      .toLowerCase();
    const newPassword = String(body.newPassword ?? '').trim();

    if (!currentPassword) {
      return jsonResponse({ error: 'Current password is required.' }, 400);
    }

    if (!newIdentifier && !newPassword) {
      return jsonResponse(
        { error: 'Enter a new ID or password to update.' },
        400,
      );
    }

    if (newIdentifier && (newIdentifier.length < 2 || newIdentifier.length > 256)) {
      return jsonResponse({ error: 'ID must be 2–256 characters.' }, 400);
    }

    if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) {
      return jsonResponse(
        { error: 'New password must be 6–128 characters.' },
        400,
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: account, error: fetchErr } = await supabaseAdmin
      .from('staff_accounts')
      .select(
        'id, identifier, name, role, password_hash, is_active, session_version, locked_until',
      )
      .eq('id', session.id)
      .in('role', MEGAMIND_ROLES)
      .maybeSingle();

    if (
      fetchErr ||
      !account ||
      account.is_active === false ||
      (account.locked_until &&
        new Date(account.locked_until).getTime() > Date.now())
    ) {
      return jsonResponse({ error: 'Account not found.' }, 404);
    }

    if (Math.max(1, Number(account.session_version ?? 1)) !== Number(session.v)) {
      return jsonResponse({ error: 'Session revoked. Sign in again.' }, 401);
    }

    if (
      typeof account.password_hash !== 'string' ||
      !verifyPasswordHash(currentPassword, account.password_hash)
    ) {
      return jsonResponse(
        { error: 'Current password verification failed.' },
        401,
      );
    }

    const nextId = newIdentifier || String(account.identifier);

    if (nextId !== account.identifier) {
      const escapedNextId = escapeIlikePattern(nextId);
      const { data: conflict } = await supabaseAdmin
        .from('staff_accounts')
        .select('id')
        .ilike('identifier', escapedNextId)
        .neq('id', account.id)
        .limit(1)
        .maybeSingle();

      if (conflict) {
        return jsonResponse({ error: 'That ID is already in use.' }, 409);
      }
    }

    const nextSv = Number(account.session_version ?? 1) + 1;
    const updates: Record<string, unknown> = {
      identifier: nextId,
      session_version: nextSv,
      failed_attempts: 0,
      locked_until: null,
      updated_at: new Date().toISOString(),
    };

    if (newPassword) {
      updates.password_hash = hashPasswordScrypt(newPassword);
    }

    const { error: updateErr } = await supabaseAdmin
      .from('staff_accounts')
      .update(updates)
      .eq('id', account.id);

    if (updateErr) {
      return jsonResponse({ error: 'Failed to update credentials.' }, 500);
    }

    const freshToken = signMmSession(
      {
        id: account.id,
        identifier: nextId,
        name: account.name || session.name || nextId,
        role: account.role || session.role || 'megamind',
        v: nextSv,
      },
      secret,
    );

    const res = jsonResponse({
      success: true,
      identifier: nextId,
      passwordUpdated: Boolean(newPassword),
    });

    res.cookies.set('mm_session', freshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });

    return res;
  } catch (err) {
    console.error('Megamind credentials error:', err);
    return jsonResponse(
      { error: 'Failed to update credentials on server.' },
      500,
    );
  }
}
