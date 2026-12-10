import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { getSessionSecret, requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase-server';

const MASTERMIND_COOKIE = 'vamc_mastermind_session';
const MEGAMIND_COOKIE = 'mm_session';

interface PortalPayload {
  portal?: string;
  sub?: string;
  id?: string | number;
  sv?: number;
  v?: number;
  exp?: number;
}

function verifyHmacToken(
  token: string | undefined,
  secret: string,
): PortalPayload | null {
  if (!token || typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as PortalPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed.exp || parsed.exp <= now) return null;
    return parsed;
  } catch {
    return null;
  }
}

function escapeIlikePattern(val: string): string {
  return val.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function hasMastermindAccess(req: NextRequest): Promise<boolean> {
  try {
    const secret = getSessionSecret();
    const payload = verifyHmacToken(
      req.cookies.get(MASTERMIND_COOKIE)?.value,
      secret,
    );
    if (
      !payload ||
      payload.portal !== 'mastermind' ||
      !payload.sub ||
      !Number.isSafeInteger(payload.sv)
    ) {
      return false;
    }

    const supabaseAdmin = getSupabaseAdmin();
    const normalized = payload.sub.trim().toLowerCase();
    const escaped = escapeIlikePattern(normalized);
    let { data: account } = await supabaseAdmin
      .from('staff_accounts')
      .select('id, is_active, session_version, locked_until')
      .ilike('identifier', escaped)
      .in('role', ['mastermind', 'admin'])
      .limit(1)
      .maybeSingle();

    if (!account) {
      const byEmail = await supabaseAdmin
        .from('staff_accounts')
        .select('id, is_active, session_version, locked_until')
        .ilike('email', escaped)
        .in('role', ['mastermind', 'admin'])
        .limit(1)
        .maybeSingle();
      account = byEmail.data;
    }

    if (
      !account ||
      account.is_active === false ||
      (account.locked_until &&
        new Date(account.locked_until).getTime() > Date.now()) ||
      Number(account.session_version ?? 1) !== payload.sv
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function hasMegamindAccess(req: NextRequest): Promise<boolean> {
  try {
    const secret = getSessionSecret();
    const payload = verifyHmacToken(
      req.cookies.get(MEGAMIND_COOKIE)?.value,
      secret,
    );
    if (!payload || !payload.id || !Number.isSafeInteger(payload.v)) {
      return false;
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: account } = await supabaseAdmin
      .from('staff_accounts')
      .select('id, is_active, session_version, locked_until')
      .eq('id', payload.id)
      .in('role', ['megamind', 'admin'])
      .maybeSingle();

    if (
      !account ||
      account.is_active === false ||
      (account.locked_until &&
        new Date(account.locked_until).getTime() > Date.now()) ||
      Number(account.session_version ?? 1) !== Number(payload.v)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function hasPortalAdminAccess(
  req: NextRequest,
  portal: 'mastermind' | 'megamind',
  allowWaiter = false,
): Promise<boolean> {
  const adminAuth = await requireRole(
    req,
    allowWaiter ? ['admin', 'waiter'] : ['admin'],
  );
  if (adminAuth.ok) return true;
  return portal === 'mastermind'
    ? hasMastermindAccess(req)
    : hasMegamindAccess(req);
}
