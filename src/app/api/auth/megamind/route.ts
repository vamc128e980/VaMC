import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  checkRateLimit,
  getClientIp,
  getSessionSecret,
  isHttpsRequest,
  resetRateLimit,
} from '@/lib/auth';
import { readSupabaseKv, writeSupabaseKv } from '@/lib/supabase-kv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_SIZE = 8192;
const MAX_2FA_ATTEMPTS = 5;
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MEGAMIND_ROLES = ['megamind', 'admin'];

interface PendingChallenge {
  accountId: string | number;
  identifier: string;
  name: string;
  role: string;
  sessionVersion: number;
  otpHash?: string;
  failed2faAttempts: number;
  expiresAt: number;
}

export interface MegamindSessionData {
  id: string | number;
  identifier: string;
  name: string;
  role: string;
  v: number;
  exp: number;
}

function challengeKvKey(challengeId: string): string {
  const hash = crypto.createHash('sha256').update(challengeId).digest('hex');
  return `mm_2fa_${hash}`;
}

async function loadChallenge(challengeId: string | undefined): Promise<PendingChallenge | null> {
  if (!challengeId || challengeId.length > 128) return null;
  const { data } = await readSupabaseKv<PendingChallenge>(challengeKvKey(challengeId));
  if (!data || Date.now() > data.expiresAt) return null;
  return data;
}

async function saveChallenge(challengeId: string, challenge: PendingChallenge): Promise<void> {
  await writeSupabaseKv(challengeKvKey(challengeId), challenge);
}

async function clearChallenge(challengeId: string): Promise<void> {
  await writeSupabaseKv<PendingChallenge | null>(challengeKvKey(challengeId), {
    accountId: 0,
    identifier: '',
    name: '',
    role: '',
    sessionVersion: 0,
    failed2faAttempts: MAX_2FA_ATTEMPTS,
    expiresAt: 0,
  });
}

function jsonNoStore(
  payload: Record<string, unknown>,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const res = NextResponse.json(payload, { status });
  res.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private',
  );
  if (extraHeaders) {
    for (const [key, val] of Object.entries(extraHeaders)) {
      res.headers.set(key, val);
    }
  }
  return res;
}

function generateBase32Secret(byteLength = 20): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = crypto.randomBytes(byteLength);
  let bits = '';
  for (const b of bytes) {
    bits += b.toString(2).padStart(8, '0');
  }
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    out += alphabet[parseInt(bits.slice(i, i + 5), 2)];
  }
  return out;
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

function verifyTotp(secret: string, token: string): boolean {
  if (!/^\d{6}$/.test(token)) return false;
  const cleanSecret = secret.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z2-7]{16,64}$/.test(cleanSecret)) return false;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of cleanSecret) {
    const idx = alphabet.indexOf(ch);
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  const key = Buffer.from(bytes);
  if (!key.length) return false;

  const epochSec = Math.floor(Date.now() / 1000);
  const counter = Math.floor(epochSec / 30);
  const tokenBuf = Buffer.from(token, 'utf8');

  for (let drift = -1; drift <= 1; drift += 1) {
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(counter + drift));
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code =
      (((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff)) %
      1_000_000;
    const expectedBuf = Buffer.from(code.toString().padStart(6, '0'), 'utf8');
    if (
      tokenBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(tokenBuf, expectedBuf)
    ) {
      return true;
    }
  }
  return false;
}

function signSession(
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

function readSession(
  req: NextRequest,
  secret: string,
): MegamindSessionData | null {
  try {
    const raw = req.cookies.get('mm_session')?.value;
    if (!raw || raw.length > 4096 || !raw.includes('.')) return null;
    const parts = raw.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(encoded)
      .digest('base64url');

    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as MegamindSessionData;
    const now = Math.floor(Date.now() / 1000);
    if (
      !parsed?.id ||
      typeof parsed?.identifier !== 'string' ||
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

function setSessionCookie(
  res: NextResponse,
  token: string,
  secure: boolean,
): void {
  res.cookies.set('mm_session', token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

function clearAuthCookies(res: NextResponse, secure: boolean): void {
  res.cookies.set('mm_2fa_challenge', '', {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
  res.cookies.set('mm_session', '', {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

export async function GET(req: NextRequest) {
  const secure = isHttpsRequest(req);
  try {
    const secret = getSessionSecret();
    const session = readSession(req, secret);
    if (!session) {
      return jsonNoStore({ authenticated: false }, 200);
    }

    const supabase = getSupabaseAdmin();
    const { data: account } = await supabase
      .from('staff_accounts')
      .select('*')
      .eq('id', session.id)
      .in('role', MEGAMIND_ROLES)
      .maybeSingle();

    if (
      !account ||
      account.is_active === false ||
      Math.max(1, Number(account.session_version ?? 1)) !== Number(session.v)
    ) {
      const res = jsonNoStore({ authenticated: false }, 200);
      clearAuthCookies(res, secure);
      return res;
    }

    const row = account as Record<string, unknown>;
    return jsonNoStore({
      authenticated: true,
      identifier: account.identifier || session.identifier,
      name: account.name || session.name,
      role: account.role || session.role,
      hasTotp: Boolean(row.totp_secret || row.mfa_secret),
    });
  } catch {
    return jsonNoStore({ authenticated: false }, 200);
  }
}

export async function POST(req: NextRequest) {
  const secure = isHttpsRequest(req);

  try {
    const contentLength = Number(req.headers.get('content-length') || 0);
    const contentType = req.headers.get('content-type') || '';
    if (
      contentLength > MAX_BODY_SIZE ||
      !contentType.toLowerCase().includes('application/json')
    ) {
      return jsonNoStore({ error: 'Invalid request.' }, 400);
    }

    const body = (await req.json()) as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      return jsonNoStore({ error: 'Invalid request payload.' }, 400);
    }

    const secret = getSessionSecret();
    const action = String(body.action || '');

    if (action === 'logout') {
      const challengeId = req.cookies.get('mm_2fa_challenge')?.value;
      if (challengeId) await clearChallenge(challengeId);

      const session = readSession(req, secret);
      if (session?.id) {
        try {
          const supabase = getSupabaseAdmin();
          const { data: acc, error: fetchErr } = await supabase
            .from('staff_accounts')
            .select('session_version')
            .eq('id', session.id)
            .maybeSingle();
          if (fetchErr) {
            return jsonNoStore(
              { error: 'Unable to revoke Megamind session right now.' },
              503,
            );
          }
          if (acc) {
            const { error: revokeErr } = await supabase
              .from('staff_accounts')
              .update({
                session_version: Number(acc.session_version ?? 1) + 1,
                updated_at: new Date().toISOString(),
              })
              .eq('id', session.id);
            if (revokeErr) {
              return jsonNoStore(
                { error: 'Unable to revoke Megamind session right now.' },
                503,
              );
            }
          }
        } catch {
          return jsonNoStore(
            { error: 'Unable to revoke Megamind session right now.' },
            503,
          );
        }
      }

      const res = jsonNoStore({ authenticated: false });
      clearAuthCookies(res, secure);
      return res;
    }

    const ip = getClientIp(req);

    if (action === 'step1') {
      const rawIdentifier = String(body.identifier || '').trim();
      const identifier = rawIdentifier.toLowerCase();
      const password = String(body.password || '').trim();
      if (
        !identifier ||
        !password ||
        identifier.length > 256 ||
        password.length > 1024
      ) {
        return jsonNoStore(
          { error: 'Operator ID and password are required.' },
          400,
        );
      }

      const loginRateKey = `megamind-login:${ip}:${identifier}`;
      const loginRate = await checkRateLimit(loginRateKey, 10, 300);
      if (!loginRate.allowed) {
        return jsonNoStore(
          {
            error: `Too many login attempts. Try again in ${loginRate.retryAfterSeconds}s.`,
          },
          429,
          { 'Retry-After': String(loginRate.retryAfterSeconds) },
        );
      }

      const supabase = getSupabaseAdmin();
      let { data: account, error } = await supabase
        .from('staff_accounts')
        .select('*')
        .eq('identifier', identifier)
        .in('role', MEGAMIND_ROLES)
        .limit(1)
        .maybeSingle();

      if (!error && !account) {
        const escapedId = rawIdentifier.replace(/[%_\\]/g, '\\$&');
        const caseInsensitive = await supabase
          .from('staff_accounts')
          .select('*')
          .ilike('identifier', escapedId)
          .in('role', MEGAMIND_ROLES)
          .limit(1)
          .maybeSingle();
        if (!caseInsensitive.error && caseInsensitive.data) {
          account = caseInsensitive.data;
        }
      }

      if (!error && !account) {
        const byEmail = await supabase
          .from('staff_accounts')
          .select('*')
          .eq('email', identifier)
          .in('role', MEGAMIND_ROLES)
          .limit(1)
          .maybeSingle();
        if (!byEmail.error && byEmail.data) {
          account = byEmail.data;
        }
      }

      if (error || !account || account.is_active === false) {
        return jsonNoStore({ error: 'Invalid credentials.' }, 401);
      }

      if (account.locked_until) {
        const lockExpiry = new Date(account.locked_until).getTime();
        if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
          const retrySecs = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 1000));
          return jsonNoStore(
            {
              error: `Account temporarily locked due to failed attempts. Try again in ${Math.ceil(retrySecs / 60)} min.`,
            },
            423,
            { 'Retry-After': String(retrySecs) },
          );
        }
      }

      const validPass = verifyPasswordHash(
        password,
        String(account.password_hash || ''),
      );
      if (!validPass) {
        const { data: lockRows } = await supabase.rpc(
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
          return jsonNoStore(
            {
              error: `Too many failed attempts. Account locked for ${Math.ceil(retrySecs / 60)} min.`,
            },
            423,
            { 'Retry-After': String(retrySecs) },
          );
        }
        return jsonNoStore({ error: 'Invalid credentials.' }, 401);
      }

      await resetRateLimit(loginRateKey);

      if (Number(account.failed_attempts ?? 0) > 0 || Boolean(account.locked_until)) {
        const { error: resetErr } = await supabase
          .from('staff_accounts')
          .update({
            failed_attempts: 0,
            locked_until: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', account.id);
        if (resetErr) {
          console.error('Megamind lockout reset error:', resetErr.message);
        }
      }

      const sessionVersion = Math.max(1, Number(account.session_version ?? 1));
      const displayName = account.name || account.identifier;
      const role = account.role || 'megamind';
      const signedToken = signSession(
        {
          id: account.id,
          identifier: account.identifier,
          name: displayName,
          role,
          v: sessionVersion,
        },
        secret,
      );
      const res = jsonNoStore({
        success: true,
        authenticated: true,
        requires2fa: false,
        hasTotp: false,
        name: displayName,
        role,
      });
      setSessionCookie(res, signedToken, secure);
      return res;
    }

    if (action === 'send_otp') {
      const challengeId = req.cookies.get('mm_2fa_challenge')?.value;
      const challenge = await loadChallenge(challengeId);
      if (!challenge) {
        return jsonNoStore(
          { error: 'Sign-in step 1 expired. Please sign in again.' },
          401,
        );
      }

      const otpRate = await checkRateLimit(`megamind-otp:${ip}`, 5, 300);
      if (!otpRate.allowed) {
        return jsonNoStore(
          {
            error: `Too many OTP requests. Try again in ${otpRate.retryAfterSeconds}s.`,
          },
          429,
          { 'Retry-After': String(otpRate.retryAfterSeconds) },
        );
      }

      return jsonNoStore(
        {
          error: 'Email/SMS OTP delivery is not configured on this server. Please use your authenticator app TOTP code.',
        },
        501,
      );
    }

    if (action === 'verify_2fa') {
      const method = body.method === 'otp' ? 'otp' : 'totp';
      const code = String(body.code || '').trim();
      const challengeId = req.cookies.get('mm_2fa_challenge')?.value;
      const challenge = await loadChallenge(challengeId);

      if (!challenge) {
        if (challengeId) await clearChallenge(challengeId);
        return jsonNoStore(
          { error: '2FA session expired. Please sign in again.' },
          401,
        );
      }

      const tfaRate = await checkRateLimit(`megamind-2fa:${ip}`, 10, 300);
      if (!tfaRate.allowed) {
        return jsonNoStore(
          {
            error: `Too many verification attempts. Try again in ${tfaRate.retryAfterSeconds}s.`,
          },
          429,
          { 'Retry-After': String(tfaRate.retryAfterSeconds) },
        );
      }

      const supabase = getSupabaseAdmin();
      const { data: account } = await supabase
        .from('staff_accounts')
        .select('*')
        .eq('id', challenge.accountId)
        .in('role', MEGAMIND_ROLES)
        .maybeSingle();

      if (
        !account ||
        account.is_active === false ||
        (account.locked_until &&
          new Date(account.locked_until).getTime() > Date.now())
      ) {
        await clearChallenge(challengeId!);
        return jsonNoStore({ error: 'Account unavailable.' }, 401);
      }

      let verified = false;
      if (method === 'otp') {
        if (challenge.otpHash && code) {
          const codeHash = crypto
            .createHmac('sha256', secret)
            .update(`${challengeId}:${code}`)
            .digest('hex');
          const bufA = Buffer.from(codeHash, 'hex');
          const bufB = Buffer.from(challenge.otpHash, 'hex');
          verified =
            bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
        }
      } else {
        const totpSecret = String(
          account.totp_secret || account.mfa_secret || '',
        );
        verified = totpSecret ? verifyTotp(totpSecret, code) : false;
      }

      if (!verified) {
        challenge.failed2faAttempts += 1;
        if (challenge.failed2faAttempts >= MAX_2FA_ATTEMPTS) {
          await clearChallenge(challengeId!);
          const res = jsonNoStore(
            { error: 'Too many invalid 2FA attempts. Sign in again.' },
            401,
          );
          clearAuthCookies(res, secure);
          return res;
        }
        await saveChallenge(challengeId!, challenge);
        return jsonNoStore({ error: 'Invalid 2FA code.' }, 401);
      }

      await clearChallenge(challengeId!);

      const signedToken = signSession(
        {
          id: challenge.accountId,
          identifier: challenge.identifier,
          name: challenge.name,
          role: challenge.role,
          v: challenge.sessionVersion,
        },
        secret,
      );

      const res = jsonNoStore({
        success: true,
        authenticated: true,
        name: challenge.name,
        role: challenge.role,
        hasTotp: Boolean(account.totp_secret || account.mfa_secret),
      });
      res.cookies.set('mm_2fa_challenge', '', {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
        expires: new Date(0),
      });
      setSessionCookie(res, signedToken, secure);
      return res;
    }

    const session = readSession(req, secret);
    if (!session) {
      return jsonNoStore({ error: 'Unauthorized.' }, 401);
    }

    const supabase = getSupabaseAdmin();
    const { data: verifiedAcc } = await supabase
      .from('staff_accounts')
      .select('id, session_version, is_active')
      .eq('id', session.id)
      .in('role', MEGAMIND_ROLES)
      .maybeSingle();

    if (
      !verifiedAcc ||
      verifiedAcc.is_active === false ||
      Math.max(1, Number(verifiedAcc.session_version ?? 1)) !== Number(session.v)
    ) {
      const res = jsonNoStore({ error: 'Session revoked.' }, 401);
      clearAuthCookies(res, secure);
      return res;
    }

    if (action === 'get_2fa_status') {
      const { data: account } = await supabase
        .from('staff_accounts')
        .select('*')
        .eq('id', session.id)
        .maybeSingle();

      const row = (account || {}) as Record<string, unknown>;
      return jsonNoStore({
        identifier: account?.identifier || session.identifier,
        hasTotp: Boolean(row.totp_secret || row.mfa_secret),
        email: typeof row.email === 'string' ? row.email : '',
        phone: typeof row.phone === 'string' ? row.phone : '',
      });
    }

    if (action === 'setup_totp') {
      const totpSecret = generateBase32Secret(20);
      const label = encodeURIComponent(`Megamind:${session.identifier}`);
      const issuer = encodeURIComponent('JoyBoy Megamind');
      const otpauthUrl = `otpauth://totp/${label}?secret=${totpSecret}&issuer=${issuer}`;
      return jsonNoStore({ secret: totpSecret, otpauthUrl });
    }

    if (action === 'confirm_totp') {
      const totpSecret = String(body.secret || '')
        .replace(/\s+/g, '')
        .toUpperCase();
      const code = String(body.code || '').trim();
      if (
        !/^[A-Z2-7]{16,64}$/.test(totpSecret) ||
        code.length !== 6 ||
        !verifyTotp(totpSecret, code)
      ) {
        return jsonNoStore(
          {
            error:
              'Code did not match Authenticator secret. Check device clock.',
          },
          400,
        );
      }

      const { error } = await supabase
        .from('staff_accounts')
        .update({ totp_secret: totpSecret })
        .eq('id', session.id);

      if (error) {
        return jsonNoStore({ error: 'Failed to enable 2FA.' }, 500);
      }
      return jsonNoStore({ success: true, hasTotp: true });
    }

    if (action === 'disable_totp') {
      const { error } = await supabase
        .from('staff_accounts')
        .update({ totp_secret: null, mfa_secret: null })
        .eq('id', session.id);

      if (error) {
        return jsonNoStore({ error: 'Failed to disable 2FA.' }, 500);
      }
      return jsonNoStore({ success: true, hasTotp: false });
    }

    if (action === 'save_otp_contact') {
      const email = String(body.email || '').trim().slice(0, 256);
      const phone = String(body.phone || '').trim().slice(0, 32);
      const { error } = await supabase
        .from('staff_accounts')
        .update({ email: email || null, phone: phone || null })
        .eq('id', session.id);

      if (error) {
        return jsonNoStore({ error: 'Failed to save contact info.' }, 500);
      }
      return jsonNoStore({ success: true });
    }

    return jsonNoStore({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    console.error('Megamind auth error:', err);
    return jsonNoStore({ error: 'Authentication service unavailable.' }, 500);
  }
}
