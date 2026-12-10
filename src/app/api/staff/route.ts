import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  checkRateLimit,
  createSessionToken,
  getClientIp,
  hashPasswordScrypt,
  isHttpsRequest,
  requireRole,
  resetRateLimit,
  setSessionCookies,
  verifyPasswordScrypt,
  getSessionSecret,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function jsonNoStore(
  data: Record<string, unknown>,
  status = 200,
  headers?: Record<string, string>,
): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set('Cache-Control', 'no-store, private');
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      res.headers.set(key, value);
    }
  }
  return res;
}

export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['admin']);
  if (auth.ok === false) {
    return auth.response;
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data, error } = await supabaseAdmin
    .from('staff_accounts')
    .select('id, identifier, name, phone, role, is_active, created_at, updated_at')
    .eq('role', 'waiter')
    .order('id', { ascending: true });

  if (error) {
    return jsonNoStore({ error: 'Failed to load staff directory.' }, 500);
  }

  return jsonNoStore({ success: true, waiters: data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin']);
  if (auth.ok === false) {
    return auth.response;
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: 'Invalid JSON payload.' }, 400);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const identifier =
    typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const password = typeof body.password === 'string' ? body.password.trim() : '';

  if (!name || name.length > 100) {
    return jsonNoStore({ error: 'Valid staff name is required.' }, 400);
  }
  if (!identifier || identifier.length > 128) {
    return jsonNoStore({ error: 'Valid login ID is required.' }, 400);
  }
  if (phone.length > 32) {
    return jsonNoStore({ error: 'Phone number must be at most 32 characters.' }, 400);
  }
  if (!password || password.length < 6 || password.length > 128) {
    return jsonNoStore({ error: 'Password must be at least 6 characters.' }, 400);
  }

  const supabaseAdmin = getSupabaseAdmin();
  const passwordHash = hashPasswordScrypt(password);

  const { data, error } = await supabaseAdmin
    .from('staff_accounts')
    .insert({
      name,
      phone: phone || null,
      role: 'waiter',
      identifier,
      password_hash: passwordHash,
      is_active: true,
      session_version: 1,
      failed_attempts: 0,
      locked_until: null,
    })
    .select('id, identifier, name, phone, role, is_active, created_at, updated_at')
    .single();

  if (error) {
    if (error.code === '23505' || error.message.toLowerCase().includes('unique')) {
      return jsonNoStore(
        { error: `"${identifier}" is already assigned to another account.` },
        409,
      );
    }
    return jsonNoStore({ error: 'Unable to create waiter account.' }, 500);
  }

  return jsonNoStore({ success: true, waiter: data }, 201);
}

export async function PATCH(request: NextRequest) {
  const auth = await requireRole(request, ['admin']);
  if (auth.ok === false) {
    return auth.response;
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: 'Invalid JSON payload.' }, 400);
  }

  const scope = body.scope === 'admin_self' ? 'admin_self' : 'waiter';
  const supabaseAdmin = getSupabaseAdmin();

  if (scope === 'admin_self') {
    const currentPassword =
      typeof body.currentPassword === 'string' ? body.currentPassword.trim() : '';
    const currentIdentifier =
      typeof body.currentIdentifier === 'string'
        ? body.currentIdentifier.trim().toLowerCase()
        : '';
    const newIdentifier =
      typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
    const newPassword =
      typeof body.newPassword === 'string' ? body.newPassword.trim() : '';

    if (!currentPassword) {
      return jsonNoStore({ error: 'Current password is required.' }, 400);
    }
    if (!newIdentifier && !newPassword) {
      return jsonNoStore({ error: 'Provide a new email/ID or new password.' }, 400);
    }
    if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) {
      return jsonNoStore({ error: 'New admin password must be 6–128 characters.' }, 400);
    }

    const { data: adminRow, error: fetchErr } = await supabaseAdmin
      .from('staff_accounts')
      .select('id, identifier, name, password_hash, session_version, is_active, locked_until')
      .eq('id', auth.session.id)
      .eq('role', 'admin')
      .maybeSingle();

    if (fetchErr || !adminRow || typeof adminRow.password_hash !== 'string') {
      return jsonNoStore({ error: 'Admin account not found.' }, 404);
    }
    if (adminRow.is_active === false) {
      return jsonNoStore({ error: 'Account is disabled.' }, 403);
    }
    if (adminRow.locked_until && new Date(adminRow.locked_until).getTime() > Date.now()) {
      return jsonNoStore({ error: 'Account is temporarily locked.' }, 423);
    }
    if (
      currentIdentifier &&
      currentIdentifier !== String(adminRow.identifier || '').trim().toLowerCase()
    ) {
      return jsonNoStore({ error: 'Current login ID does not match.' }, 401);
    }

    const ip = getClientIp(request);
    const selfRateKey = `admin-self:${ip}:${auth.session.id}`;
    const selfRate = await checkRateLimit(selfRateKey, 10, 300);
    if (!selfRate.allowed) {
      return jsonNoStore(
        { error: 'Too many verification attempts. Please try again later.' },
        429,
        { 'Retry-After': String(selfRate.retryAfterSeconds) },
      );
    }

    if (!verifyPasswordScrypt(currentPassword, adminRow.password_hash)) {
      const { data: lockRows } = await supabaseAdmin.rpc(
        'record_staff_login_failure',
        {
          p_staff_id: adminRow.id,
          p_max_attempts: 5,
          p_lockout_seconds: 15 * 60,
        },
      );
      const lockInfo = Array.isArray(lockRows) ? lockRows[0] : lockRows;
      if (lockInfo?.locked_until) {
        const retrySecs = Math.max(1, Number(lockInfo.retry_after_seconds ?? 900));
        return jsonNoStore(
          { error: `Too many failed attempts. Account locked for ${Math.ceil(retrySecs / 60)} min.` },
          423,
          { 'Retry-After': String(retrySecs) },
        );
      }
      return jsonNoStore({ error: 'Incorrect current password.' }, 401);
    }
    await resetRateLimit(selfRateKey);

    const nextVersion = Number(adminRow.session_version ?? 1) + 1;
    const nextIdentifier = newIdentifier || adminRow.identifier;
    const updates: Record<string, unknown> = {
      session_version: nextVersion,
      failed_attempts: 0,
      locked_until: null,
      updated_at: new Date().toISOString(),
    };

    if (newIdentifier) updates.identifier = newIdentifier;
    if (newPassword) updates.password_hash = hashPasswordScrypt(newPassword);

    const { error: updateErr } = await supabaseAdmin
      .from('staff_accounts')
      .update(updates)
      .eq('id', adminRow.id);

    if (updateErr) {
      if (updateErr.code === '23505') {
        return jsonNoStore({ error: 'That email/login ID is already in use.' }, 409);
      }
      return jsonNoStore({ error: 'Failed to update admin credentials.' }, 500);
    }

    const secret = getSessionSecret();
    const refreshedToken = createSessionToken(
      nextIdentifier,
      'admin',
      nextVersion,
      secret,
      Number(adminRow.id),
    );
    const res = jsonNoStore({
      success: true,
      message: 'Admin credentials updated.',
    });
    setSessionCookies(res, refreshedToken, 'admin', isHttpsRequest(request));
    return res;
  }

  const waiterId = Number(body.id);
  if (!Number.isInteger(waiterId) || waiterId <= 0) {
    return jsonNoStore({ error: 'Valid waiter ID is required.' }, 400);
  }

  const { data: existingWaiter, error: findErr } = await supabaseAdmin
    .from('staff_accounts')
    .select('id, role, session_version')
    .eq('id', waiterId)
    .eq('role', 'waiter')
    .maybeSingle();

  if (findErr || !existingWaiter) {
    return jsonNoStore({ error: 'Waiter account not found.' }, 404);
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  let revokeSessions = false;

  if (typeof body.name === 'string') {
    const cleanName = body.name.trim();
    if (!cleanName || cleanName.length > 100) {
      return jsonNoStore({ error: 'Valid name is required.' }, 400);
    }
    updates.name = cleanName;
  }

  if (typeof body.identifier === 'string') {
    const cleanId = body.identifier.trim().toLowerCase();
    if (!cleanId || cleanId.length > 128) {
      return jsonNoStore({ error: 'Valid login ID is required.' }, 400);
    }
    updates.identifier = cleanId;
    revokeSessions = true;
  }

  if (typeof body.password === 'string') {
    const cleanPass = body.password.trim();
    if (!cleanPass || cleanPass.length < 6 || cleanPass.length > 128) {
      return jsonNoStore({ error: 'Password must be at least 6 characters.' }, 400);
    }
    updates.password_hash = hashPasswordScrypt(cleanPass);
    updates.failed_attempts = 0;
    updates.locked_until = null;
    revokeSessions = true;
  }

  if (typeof body.phone === 'string') {
    const cleanPhone = body.phone.trim();
    if (cleanPhone.length > 32) {
      return jsonNoStore({ error: 'Phone number must be at most 32 characters.' }, 400);
    }
    updates.phone = cleanPhone || null;
  } else if (body.phone === null) {
    updates.phone = null;
  }

  if (typeof body.is_active === 'boolean') {
    updates.is_active = body.is_active;
    if (!body.is_active) revokeSessions = true;
  }

  if (revokeSessions) {
    updates.session_version = Number(existingWaiter.session_version ?? 1) + 1;
  }

  const { data: updatedWaiter, error: updateError } = await supabaseAdmin
    .from('staff_accounts')
    .update(updates)
    .eq('id', waiterId)
    .select('id, identifier, name, phone, role, is_active, created_at, updated_at')
    .single();

  if (updateError) {
    if (updateError.code === '23505') {
      return jsonNoStore({ error: 'Login ID already in use.' }, 409);
    }
    return jsonNoStore({ error: 'Failed to update waiter account.' }, 500);
  }

  return jsonNoStore({ success: true, waiter: updatedWaiter });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireRole(request, ['admin']);
  if (auth.ok === false) {
    return auth.response;
  }

  const { searchParams } = new URL(request.url);
  const idParam = searchParams.get('id');
  const waiterId = Number(idParam);

  if (!Number.isInteger(waiterId) || waiterId <= 0) {
    return jsonNoStore({ error: 'Valid waiter ID is required.' }, 400);
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data: deletedRow, error } = await supabaseAdmin
    .from('staff_accounts')
    .delete()
    .eq('id', waiterId)
    .eq('role', 'waiter')
    .select('id')
    .maybeSingle();

  if (error) {
    return jsonNoStore({ error: 'Failed to delete waiter account.' }, 500);
  }
  if (!deletedRow) {
    return jsonNoStore({ error: 'Waiter account not found.' }, 404);
  }

  return jsonNoStore({ success: true });
}
