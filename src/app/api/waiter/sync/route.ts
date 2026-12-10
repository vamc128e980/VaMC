import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import {
  appendAdminWaiterSyncEvent,
  readAdminWaiterSyncState,
} from '@/lib/admin-sync-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const pushEventSchema = z.object({
  kind: z.enum([
    'qr_order_placed',
    'waiter_order_pushed',
    'simha_batch_confirmed',
    'deepthis_order_verified',
    'joyboy_order_verified',
    'quantity_updated',
    'item_cancelled',
    'item_served',
    'waiter_call_dismissed',
    'billing_requested',
    'session_auto_detached',
    'session_settled',
  ]),
  tableNumber: z.number().int().min(0).max(500),
  sessionId: z.string().trim().max(80).optional(),
  batchId: z.string().trim().max(80).optional(),
  orderPin: z.string().trim().max(32).optional(),
  summary: z.string().trim().max(240).optional(),
});

function jsonNoStore(data: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  return res;
}

/**
 * Returns the latest Waiter-to-Admin sync state stored in Supabase `shop_sync_state`.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  const state = await readAdminWaiterSyncState();
  return jsonNoStore({ state });
}

/**
 * Records a Waiter-to-Admin push event in Supabase `shop_sync_state` using atomic merge serialization.
 */
export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: 'Invalid JSON payload.' }, 400);
  }

  const parsed = pushEventSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore({ error: 'Invalid sync event payload.' }, 400);
  }

  const state = await appendAdminWaiterSyncEvent({
    ...parsed.data,
    actor: auth.session.name,
  });

  return jsonNoStore({ success: true, state });
}
