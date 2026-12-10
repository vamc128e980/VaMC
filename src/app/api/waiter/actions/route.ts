import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { appendAdminWaiterSyncEvent } from '@/lib/admin-sync-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('confirm_simha_batch'),
    batch_id: z.union([z.string().min(1), z.number().int().positive()]),
    table_number: z.number().int().min(1).max(500),
  }),
  z.object({
    action: z.literal('modify_quantity'),
    order_item_id: z.union([z.string().min(1), z.number().int().positive()]),
    session_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(100),
  }),
  z.object({
    action: z.literal('cancel_item'),
    order_item_id: z.union([z.string().min(1), z.number().int().positive()]),
    session_id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('mark_item_served'),
    order_item_id: z.union([z.string().min(1), z.number().int().positive()]),
  }),
  z.object({
    action: z.literal('dismiss_waiter_call'),
    call_id: z.union([z.string().min(1), z.number().int().positive()]),
  }),
]);

function rpcFailure(error: { code?: string; message?: string }) {
  const missing = error.code === 'PGRST202' || error.code === '42883';
  return NextResponse.json({
    error: missing ? 'Transactional session migration is not installed.' : 'Transactional order update failed.',
    code: missing ? 'SESSION_TRANSACTION_MIGRATION_REQUIRED' : 'SESSION_TRANSACTION_FAILED',
  }, { status: missing ? 503 : 500 });
}

function rpcResultResponse(data: unknown) {
  const result = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (result.success === true) return result;
  const code = String(result.code || 'mutation_failed');
  const status = code === 'not_found' || code === 'item_not_found' ? 404 : code === 'session_not_open' || code === 'batch_not_pending' || code === 'item_not_editable' ? 409 : 400;
  return NextResponse.json({ error: code, code }, { status });
}

export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = actionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid waiter action payload.' }, { status: 400 });
  }

  const supabaseAdmin = getSupabaseAdmin();
  const input = parsed.data;

  try {
    if (input.action === 'confirm_simha_batch') {
      const { data: batchRow, error: batchLookupErr } = await supabaseAdmin
        .from('order_batches')
        .select('id, session_id, table_number, status, pin_verified')
        .eq('id', input.batch_id)
        .maybeSingle();
      if (batchLookupErr || !batchRow) {
        return NextResponse.json({ error: 'Order batch not found.' }, { status: 404 });
      }
      if (Number(batchRow.table_number) !== input.table_number) {
        return NextResponse.json({ error: 'Table mismatch blocked for security.' }, { status: 403 });
      }

      if (batchRow.status === 'sent_to_kitchen' && batchRow.pin_verified) {
        return NextResponse.json({ success: true, alreadyVerified: true });
      }

      if (!batchRow.session_id) return NextResponse.json({ error: 'Order batch is not linked to a session.' }, { status: 409 });
      const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('confirm_session_batch_atomic', {
        p_session_id: String(batchRow.session_id),
        p_batch_id: String(input.batch_id),
      });
      if (rpcErr) return rpcFailure(rpcErr);
      const rpcResult = rpcResultResponse(rpcData);
      if (rpcResult instanceof NextResponse) return rpcResult;
      const nowIso = String(rpcResult.verifiedAt || new Date().toISOString());

      const syncState = await appendAdminWaiterSyncEvent({
        kind: 'simha_batch_confirmed',
        tableNumber: input.table_number,
        sessionId: String(batchRow.session_id),
        batchId: String(input.batch_id),
        actor: auth.session.name,
      }).catch(() => null);

      return NextResponse.json({
        success: true,
        total: rpcResult.total,
        verifiedAt: nowIso,
        syncVersion: syncState?.version,
      });
    }

    if (input.action === 'modify_quantity') {
      const { data, error } = await supabaseAdmin.rpc('mutate_session_order_item_atomic', {
        p_session_id: input.session_id, p_order_item_id: String(input.order_item_id), p_action: 'modify_quantity', p_quantity: input.quantity,
      });
      if (error) return rpcFailure(error);
      const result = rpcResultResponse(data);
      if (result instanceof NextResponse) return result;
      const syncState = await appendAdminWaiterSyncEvent({
        kind: 'quantity_updated',
        tableNumber: 0,
        sessionId: input.session_id,
        actor: auth.session.name,
      }).catch(() => null);
      return NextResponse.json({ success: true, total: result.total, syncVersion: syncState?.version });
    }

    if (input.action === 'cancel_item') {
      const { data, error } = await supabaseAdmin.rpc('mutate_session_order_item_atomic', {
        p_session_id: input.session_id, p_order_item_id: String(input.order_item_id), p_action: 'cancel_item', p_quantity: null,
      });
      if (error) return rpcFailure(error);
      const result = rpcResultResponse(data);
      if (result instanceof NextResponse) return result;
      const syncState = await appendAdminWaiterSyncEvent({
        kind: 'item_cancelled',
        tableNumber: 0,
        sessionId: input.session_id,
        actor: auth.session.name,
      }).catch(() => null);
      return NextResponse.json({ success: true, total: result.total, syncVersion: syncState?.version });
    }

    if (input.action === 'mark_item_served') {
      const { data: itemRow, error: itemLookupErr } = await supabaseAdmin
        .from('order_items')
        .select('id, session_id')
        .eq('id', input.order_item_id)
        .maybeSingle();
      if (itemLookupErr) throw itemLookupErr;
      if (!itemRow) return NextResponse.json({ error: 'Order item not found.' }, { status: 404 });
      const { data, error } = await supabaseAdmin.rpc('mutate_session_order_item_atomic', {
        p_session_id: String(itemRow.session_id), p_order_item_id: String(input.order_item_id), p_action: 'mark_item_served', p_quantity: null,
      });
      if (error) return rpcFailure(error);
      const result = rpcResultResponse(data);
      if (result instanceof NextResponse) return result;
      const syncState = await appendAdminWaiterSyncEvent({
        kind: 'item_served',
        tableNumber: 0,
        actor: auth.session.name,
      }).catch(() => null);
      return NextResponse.json({ success: true, syncVersion: syncState?.version });
    }

    if (input.action === 'dismiss_waiter_call') {
      const { error } = await supabaseAdmin
        .from('waiter_calls')
        .update({ status: 'attended' })
        .eq('id', input.call_id);
      if (error) throw error;
      const syncState = await appendAdminWaiterSyncEvent({
        kind: 'waiter_call_dismissed',
        tableNumber: 0,
        actor: auth.session.name,
      }).catch(() => null);
      return NextResponse.json({ success: true, syncVersion: syncState?.version });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    console.error('[waiter/actions] error:', err);
    return NextResponse.json({ error: 'Action failed.' }, { status: 500 });
  }
}
