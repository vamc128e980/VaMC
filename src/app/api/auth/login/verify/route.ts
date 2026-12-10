import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import {
  SESSION_COOKIE,
  UserRole,
  clearSessionCookies,
  createSessionToken,
  getSessionSecret,
  getVerifiedSession,
  hashPasswordScrypt,
  isHttpsRequest,
  isScryptHash,
  setSessionCookies,
  verifySessionTokenStructure,
  verifyPasswordScrypt,
} from '@/lib/auth';

const MAX_BODY_SIZE = 8192;
const ACCOUNT_COLUMNS =
  'id, role, identifier, password_hash, name, is_active, session_version, failed_attempts, locked_until';

function jsonResponse(
  data: Record<string, unknown>,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const response = NextResponse.json(data, { status });
  response.headers.set('Cache-Control', 'no-store, private');
  if (extraHeaders) {
    for (const [key, val] of Object.entries(extraHeaders)) {
      response.headers.set(key, val);
    }
  }
  return response;
}

async function buildLogoutResponse(
  request: NextRequest,
  secure: boolean,
): Promise<NextResponse> {
  const rawToken = request.cookies.get(SESSION_COOKIE)?.value;
  if (rawToken) {
    let payload;
    try {
      payload = verifySessionTokenStructure(rawToken, getSessionSecret());
    } catch (error) {
      console.error('Unable to validate session during logout:', error);
      return jsonResponse(
        { success: false, error: 'Unable to securely end this session. Please retry.' },
        503,
        { 'Retry-After': '2' },
      );
    }

    if (payload) {
      try {
        const supabaseAdmin = getSupabaseAdmin();
        const escapedSub = payload.sub.trim().replace(/[%_\\]/g, '\\$&');
        let accountQuery = supabaseAdmin
          .from('staff_accounts')
          .select('id, session_version')
          .eq('role', payload.role);
        accountQuery = payload.uid
          ? accountQuery.eq('id', payload.uid)
          : accountQuery.ilike('identifier', escapedSub);
        const { data: account, error: lookupErr } = await accountQuery
          .limit(1)
          .maybeSingle();

        if (lookupErr) throw lookupErr;
        if (account) {
          const currentVersion = Math.max(1, Number(account.session_version ?? 1));
          if (currentVersion === payload.sv) {
            const { error: revokeErr } = await supabaseAdmin
              .from('staff_accounts')
              .update({
                session_version: currentVersion + 1,
                updated_at: new Date().toISOString(),
              })
              .eq('id', account.id);
            if (revokeErr) throw revokeErr;
          }
        }
      } catch (error) {
        console.error('Session revocation failed during logout:', error);
        return jsonResponse(
          { success: false, error: 'Unable to securely end this session. Please retry.' },
          503,
          { 'Retry-After': '2' },
        );
      }
    }
  }

  const response = jsonResponse({
    success: true,
    authenticated: false,
    message: 'Logged out successfully.',
  });
  clearSessionCookies(response, secure);
  return response;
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
      return jsonResponse({ error: 'Invalid request.' }, 400);
    }

    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid request data.' }, 400);
    }

    if ((body as { action?: unknown }).action === 'logout') {
      return buildLogoutResponse(request, secure);
    }

    const secret = getSessionSecret();
    const supabaseAdmin = getSupabaseAdmin();

    const rawBody = body as Record<string, unknown>;
    const rawIdentifier =
      rawBody.identifier ??
      rawBody.username ??
      rawBody.name ??
      rawBody.waiterName ??
      rawBody.loginId ??
      '';
    const rawPassword = rawBody.password ?? rawBody.pin ?? '';
    const requestedRole = rawBody.role;

    if (
      typeof rawIdentifier !== 'string' ||
      typeof rawPassword !== 'string' ||
      typeof requestedRole !== 'string'
    ) {
      return jsonResponse({ error: 'Invalid login details.' }, 400);
    }

    const trimmedIdentifier = rawIdentifier.trim();
    const identifier = trimmedIdentifier.toLowerCase();
    const password = rawPassword.trim();

    if (
      !identifier ||
      !password ||
      identifier.length > 256 ||
      password.length > 1024 ||
      !['admin', 'waiter'].includes(requestedRole)
    ) {
      return jsonResponse({ error: 'Invalid login details.' }, 400);
    }

    const targetRole = requestedRole as UserRole;

    const primaryLookup = await supabaseAdmin
      .from('staff_accounts')
      .select(ACCOUNT_COLUMNS)
      .eq('role', targetRole)
      .eq('identifier', identifier)
      .limit(1)
      .maybeSingle();

    let account = primaryLookup.data;
    let queryError = primaryLookup.error;

    if (!queryError && !account && targetRole === 'waiter') {
      const escapedName = trimmedIdentifier.replace(/[%_\\]/g, '\\$&');
      const byName = await supabaseAdmin
        .from('staff_accounts')
        .select(ACCOUNT_COLUMNS)
        .eq('role', targetRole)
        .ilike('name', escapedName)
        .limit(2);
      queryError = byName.error;
      if (byName.data && byName.data.length === 1) {
        account = byName.data[0];
      }
    }

    if (queryError) {
      console.error('Auth lookup error:', queryError.message);
      return jsonResponse(
        { error: 'Authentication service unavailable.' },
        503,
      );
    }

    if (!account || account.is_active === false) {
      return jsonResponse(
        { error: 'Invalid credentials. Please verify your details.' },
        401,
      );
    }

    const storedHash =
      typeof account.password_hash === 'string' ? account.password_hash : '';
    let validPassword = false;

    if (storedHash && isScryptHash(storedHash)) {
      validPassword = verifyPasswordScrypt(password, storedHash);
    } else if (storedHash && storedHash.trim() === password) {
      validPassword = true;
      const upgradedHash = hashPasswordScrypt(password);
      const { error: upgradeErr } = await supabaseAdmin
        .from('staff_accounts')
        .update({
          password_hash: upgradedHash,
          updated_at: new Date().toISOString(),
        })
        .eq('id', account.id);
      if (upgradeErr) {
        console.error('Legacy password upgrade failed:', upgradeErr.message);
        return jsonResponse(
          { error: 'Authentication service unavailable.' },
          500,
        );
      }
    }

    if (!validPassword) {
      return jsonResponse(
        { error: 'Invalid credentials. Please verify your details.' },
        401,
      );
    }

    const hadFailures =
      Number(account.failed_attempts ?? 0) > 0 || Boolean(account.locked_until);

    if (hadFailures) {
      const { error: failureResetErr } = await supabaseAdmin
        .from('staff_accounts')
        .update({
          failed_attempts: 0,
          locked_until: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', account.id);
      if (failureResetErr) {
        console.error('Login failure-counter reset failed:', failureResetErr.message);
        return jsonResponse({ error: 'Authentication service unavailable.' }, 503);
      }
    }

    const sessionIdentifier = String(account.identifier || identifier)
      .trim()
      .toLowerCase();
    const sessionVersion = Math.max(1, Number(account.session_version ?? 1));
    const token = createSessionToken(
      sessionIdentifier,
      targetRole,
      sessionVersion,
      secret,
      Number(account.id),
    );

    const staffName =
      account.name ||
      (targetRole === 'admin' ? 'Master Admin' : 'Floor Steward');

    const response = jsonResponse({
      success: true,
      authenticated: true,
      role: targetRole,
      name: staffName,
    });

    setSessionCookies(response, token, targetRole, secure);
    return response;
  } catch (err) {
    console.error('Auth POST error:', err);
    return jsonResponse(
      { error: 'Authentication service unavailable.' },
      500,
    );
  }
}

export async function GET(request: NextRequest) {
  const secure = isHttpsRequest(request);

  try {
    getSessionSecret();
    const session = await getVerifiedSession(request);

    if (!session) {
      const response = jsonResponse({ authenticated: false }, 200);
      if (request.cookies.get(SESSION_COOKIE)?.value) {
        clearSessionCookies(response, secure);
      }
      return response;
    }

    return jsonResponse({
      authenticated: true,
      role: session.role,
      identifier: session.identifier,
      name: session.name,
      expiresAt: session.expiresAt,
    });
  } catch (err) {
    console.error('Auth GET error:', err);
    return jsonResponse({ authenticated: false }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  return buildLogoutResponse(request, isHttpsRequest(request));
}
