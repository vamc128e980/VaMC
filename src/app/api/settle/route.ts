import { NextRequest, NextResponse } from 'next/server';
import { appendAdminWaiterSyncEvent } from '@/lib/admin-sync-store';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { requireRole } from '@/lib/auth';
import { settleSessionSchema } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = settleSessionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid settlement payload.' }, { status: 400 });
  }

  const { session_id, payment_mode, customer_phone, customer_name } = parsed.data;
  const supabaseAdmin = getSupabaseAdmin();

  const { data, error } = await supabaseAdmin.rpc('settle_table_session_atomic', {
    p_session_id: session_id,
    p_payment_mode: payment_mode,
    p_customer_name: (customer_name || '').trim() || null,
  });
  if (error) {
    console.error('[settle] Transactional settlement RPC failed:', error);
    const migrationMissing = error.code === 'PGRST202' || error.code === '42883';
    return NextResponse.json({
      error: migrationMissing ? 'Transactional settlement is not installed. Apply the required Supabase migration.' : 'Failed to settle session transactionally.',
      code: migrationMissing ? 'SETTLEMENT_MIGRATION_REQUIRED' : 'SETTLEMENT_RPC_FAILED',
    }, { status: migrationMissing ? 503 : 500 });
  }
  const result = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (result.success !== true) {
    const code = String(result.code || 'settlement_failed');
    const status = code === 'not_found' ? 404 : code === 'session_not_open' ? 409 : code === 'invalid_payment_mode' ? 400 : 500;
    return NextResponse.json({ error: code === 'not_found' ? 'Session not found.' : code === 'session_not_open' ? 'Only open unpaid sessions can be settled.' : 'Settlement could not be completed.', code }, { status });
  }
  const updatedSession = result.session;
  if (result.alreadySettled === true) {
    return NextResponse.json({ success: true, alreadySettled: true, session: updatedSession });
  }

  const syncWarnings: string[] = [];

  try {
    await appendAdminWaiterSyncEvent({
      kind: 'session_settled',
      tableNumber: Number((updatedSession as { table_number?: number } | null)?.table_number ?? 0),
      sessionId: session_id,
      actor: auth.session.name,
      summary: `Session settled via ${payment_mode.toUpperCase()}`,
    });
  } catch (error) {
    console.error('[settle] Portal sync event failed after payment:', error);
    syncWarnings.push('Portal refresh event is pending.');
  }

  return NextResponse.json({
    success: true,
    alreadySettled: false,
    session: updatedSession,
    ...(syncWarnings.length ? { syncWarnings } : {}),
  });
}
