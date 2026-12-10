import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkRateLimit, getClientIp, getVerifiedSession } from '@/lib/auth';
import {
  getRequiredSignedQrMode,
  verifyGuestSessionToken,
  verifyOwnershipToken,
  verifyQrTableToken,
} from '@/lib/qr-token';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const callWaiterSchema = z.object({
  table_number: z.number().int().min(1).max(500),
  call_type: z.enum(['water', 'waiter']).default('waiter'),
  qr_token: z.string().trim().max(128).optional().nullable(),
  session_id: z.string().uuid().optional().nullable(),
  session_token: z.string().trim().max(1024).optional().nullable(),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = callWaiterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid waiter call request.' }, { status: 400 });
  }

  const { table_number, call_type, qr_token, session_id, session_token } =
    parsed.data;

  if (session_id) {
    const headerToken =
      request.headers.get('x-session-token') || session_token || undefined;
    const staff = await getVerifiedSession(request);
    const supabaseAdmin = getSupabaseAdmin();
    const { data: ownerRow, error: ownerErr } = await supabaseAdmin.from('table_sessions')
      .select('id, table_number, status, payment_status, guest_session_token_hash, guest_session_token_expires_at')
      .eq('id', session_id).maybeSingle();
    if (ownerErr) return NextResponse.json({ error: 'Unable to verify session.' }, { status: 500 });
    if (!ownerRow || Number(ownerRow.table_number) !== table_number || ownerRow.payment_status === 'paid' || !['active', 'billing_pending'].includes(ownerRow.status)) {
      return NextResponse.json({ error: 'Session does not match this open table.' }, { status: 403 });
    }
    const tokenValid = Boolean(headerToken && (
      verifyGuestSessionToken(headerToken, ownerRow.guest_session_token_hash, ownerRow.guest_session_token_expires_at) ||
      (!ownerRow.guest_session_token_hash && verifyOwnershipToken(headerToken, 'simha', session_id, String(table_number)))
    ));
    if (!staff && !tokenValid) {
      return NextResponse.json(
        { error: 'Forbidden: invalid session token.' },
        { status: 403 },
      );
    }
  }
  const rate = await checkRateLimit(`call-waiter:${ip}:${table_number}`, 12, 300);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Please wait before calling the steward again.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
    );
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data: tableRow, error: tableErr } = await supabaseAdmin
    .from('restaurant_tables')
    .select('table_number, table_name')
    .eq('table_number', table_number)
    .maybeSingle();

  if (tableErr) {
    return NextResponse.json({ error: 'Unable to verify table.' }, { status: 500 });
  }
  if (!tableRow) {
    return NextResponse.json({ error: 'Table not found.' }, { status: 404 });
  }

  if (
    (qr_token || getRequiredSignedQrMode()) &&
    !verifyQrTableToken('simha', String(tableRow.table_number), qr_token) &&
    !(
      tableRow.table_name &&
      verifyQrTableToken('simha', String(tableRow.table_name), qr_token)
    )
  ) {
    return NextResponse.json({ error: 'Invalid table QR token.' }, { status: 403 });
  }

  const { error: insertErr } = await supabaseAdmin.from('waiter_calls').insert({
    table_number,
    call_type,
    status: 'pending',
  });

  if (insertErr) {
    return NextResponse.json({ error: 'Unable to notify steward.' }, { status: 500 });
  }

  const res = NextResponse.json({ success: true }, { status: 201 });
  res.headers.set('Cache-Control', 'no-store, private');
  return res;
}
