import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { requireRole } from '@/lib/auth';
import { inventoryAdjustmentSchema } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin']);
  if (auth.ok === false) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = inventoryAdjustmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid inventory payload.' }, { status: 400 });
  }

  const supabaseAdmin = getSupabaseAdmin();
  const payload = parsed.data;

  if (payload.kind === 'vamc') {
    return NextResponse.json(
      { error: 'Inventory stock RPC is not supported for vamc items.' },
      { status: 400 },
    );
  }

  const numericItemId = Number(payload.item_id);
  if (!Number.isInteger(numericItemId) || numericItemId <= 0) {
    return NextResponse.json({ error: 'Invalid item_id.' }, { status: 400 });
  }

  if (payload.purchase_qty && payload.purchase_qty > 0) {
    const unitCost = Number(payload.unit_cost ?? 0);
    const totalInvestment = Number((payload.purchase_qty * unitCost).toFixed(2));
    const purchaseDate = new Date().toISOString().slice(0, 10);

    const purchaseTable =
      payload.kind === 'ice_cream' ? 'ice_cream_purchases' : 'df_purchases';

    const { error: pErr } = await supabaseAdmin.from(purchaseTable).insert({
      item_id: numericItemId,
      quantity_added: payload.purchase_qty,
      total_investment: totalInvestment,
      purchase_date: purchaseDate,
    });

    if (pErr) {
      console.error('[inventory] Failed to log purchase:', pErr);
      return NextResponse.json(
        { error: 'Failed to log inventory purchase.' },
        { status: 500 },
      );
    }
  }

  const delta = payload.delta ?? payload.purchase_qty ?? 0;
  if (!Number.isInteger(delta)) {
    return NextResponse.json({ error: 'Delta must be an integer.' }, { status: 400 });
  }

  if (delta !== 0) {
    const targetTable =
      payload.kind === 'ice_cream' ? 'ice_cream_menu_items' : 'df_menu_items';

    const { error: rpcErr } = await supabaseAdmin.rpc('adjust_inventory_stock', {
      p_table_name: targetTable,
      p_item_id: numericItemId,
      p_delta: delta,
    });

    if (rpcErr) {
      console.error('[inventory] Stock RPC failed:', rpcErr);
      return NextResponse.json(
        { error: 'Stock adjustment failed.' },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({ success: true });
}