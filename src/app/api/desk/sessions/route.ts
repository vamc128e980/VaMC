import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function jsonNoStore(data: Record<string, unknown>, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set('Cache-Control', 'no-store, private');
  return response;
}

export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  const { searchParams } = new URL(request.url);
  const history = searchParams.get('history') === '1' && auth.session.role === 'admin';
  const startRaw = searchParams.get('start');
  const endRaw = searchParams.get('end');
  const isoDatePattern = /^\d{4}-\d{2}-\d{2}(?:T[\d:.+-Z]+)?$/;
  const startMs = startRaw && isoDatePattern.test(startRaw) ? Date.parse(startRaw) : NaN;
  const endMs = endRaw && isoDatePattern.test(endRaw) ? Date.parse(endRaw) : NaN;
  if (history && (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs)) {
    return jsonNoStore({ error: 'Valid history date range is required.' }, 400);
  }
  const startIso = history ? new Date(startMs).toISOString() : '';
  const endIso = history ? new Date(endMs).toISOString() : '';

  const admin = getSupabaseAdmin();
  const sessionFields = 'id, table_number, status, payment_status, payment_mode, total_amount, subtotal, final_payable, order_pin, customer_name, customer_phone, created_at, updated_at, settled_at, closed_at, billing_requested_at, detached_reason';
  let query = admin.from('table_sessions').select(sessionFields).order('created_at', { ascending: false });
  if (history) {
    query = query.or(`status.eq.active,status.eq.billing_pending,and(created_at.gte.${startIso},created_at.lte.${endIso})`);
  } else {
    query = query.in('status', ['active', 'billing_pending']).neq('payment_status', 'paid');
  }
  const { data: sessions, error: sessionError } = await query;
  if (sessionError) return jsonNoStore({ error: 'Failed to load desk sessions.' }, 500);

  const ids = (sessions ?? []).map((session) => String(session.id));
  if (!ids.length) return jsonNoStore({ success: true, sessions: [], batches: [], items: [] });

  const [{ data: batches, error: batchError }, { data: items, error: itemError }] = await Promise.all([
    admin.from('order_batches').select('*').in('session_id', ids).order('created_at', { ascending: auth.session.role === 'waiter' }),
    admin.from('order_items').select('*, menu_items(name_en, name, price, category_id, image_url)').in('session_id', ids),
  ]);
  if (batchError || itemError) return jsonNoStore({ error: 'Failed to load desk order details.' }, 500);

  return jsonNoStore({ success: true, sessions: sessions ?? [], batches: batches ?? [], items: items ?? [] });
}
