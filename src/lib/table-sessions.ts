import { appendAdminWaiterSyncEvent } from '@/lib/admin-sync-store';
import {
  maskCustomerPhone,
  normalizeGuestNameKey,
  normalizeGuestPhoneKey,
} from '@/lib/order-merge';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export { maskCustomerPhone };

/**
 * Detaches any active unpaid sessions on `tableNumber` that belong to a DIFFERENT guest
 * into `billing_pending` ("Awaiting Counter Payment") so parallel guests never collide
 * and prior unpaid bills stay open on Admin/Waiter counters.
 */
export async function detachConflictingTableSessions(
  tableNumber: number,
  keepGuestName?: string | null,
  keepGuestPhone?: string | null,
): Promise<string[]> {
  if (!Number.isInteger(tableNumber) || tableNumber <= 0) return [];
  const supabaseAdmin = getSupabaseAdmin();
  const { data: activeRows, error } = await supabaseAdmin
    .from('table_sessions')
    .select('id, customer_name, customer_phone')
    .eq('table_number', tableNumber)
    .eq('status', 'active')
    .neq('payment_status', 'paid');

  if (error) {
    console.error('[table-sessions] Active session lookup failed:', error);
    throw new Error('Unable to inspect active table sessions.');
  }
  if (!activeRows || activeRows.length === 0) {
    return [];
  }

  const keepPhone = normalizeGuestPhoneKey(keepGuestPhone);
  const keepName = normalizeGuestNameKey(keepGuestName);

  const conflictIds = activeRows
    .filter((row) => {
      if (!keepPhone || keepPhone.length !== 10 || !keepName) {
        return true;
      }
      const rowPhone = normalizeGuestPhoneKey(row.customer_phone);
      const rowName = normalizeGuestNameKey(row.customer_name);
      return !(rowPhone === keepPhone && rowName === keepName);
    })
    .map((row) => String(row.id));

  if (conflictIds.length === 0) return [];

  const { error: detachErr } = await supabaseAdmin
    .from('table_sessions')
    .update({ status: 'billing_pending' })
    .in('id', conflictIds)
    .eq('status', 'active');

  if (detachErr) {
    console.error('[table-sessions] Auto-detach failed:', detachErr);
    throw new Error('Unable to detach the previous table session.');
  }

  await Promise.all(
    conflictIds.map((sid) =>
      appendAdminWaiterSyncEvent({
        kind: 'session_auto_detached',
        tableNumber,
        sessionId: sid,
        actor: 'System',
        summary: `Session moved to Awaiting Counter Payment on new QR check-in`,
      }).catch(() => null),
    ),
  );

  return conflictIds;
}

/**
 * Keeps `restaurant_tables.status` accurate when parallel sessions share a table:
 * marks `'available'` only when zero `'active'` unpaid sessions remain on that table.
 */
export async function syncTableOccupiedStatus(tableNumber: number): Promise<void> {
  if (!Number.isInteger(tableNumber) || tableNumber <= 0) return;
  const supabaseAdmin = getSupabaseAdmin();
  const { count, error } = await supabaseAdmin
    .from('table_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('table_number', tableNumber)
    .eq('status', 'active')
    .neq('payment_status', 'paid');

  if (error) throw new Error(`Unable to count active table sessions: ${error.message}`);

  const hasActiveDining = Number(count ?? 0) > 0;
  const { error: updateErr } = await supabaseAdmin
    .from('restaurant_tables')
    .update({
      status: hasActiveDining ? 'occupied' : 'available',
      ...(hasActiveDining ? {} : { waiter_called: false }),
    })
    .eq('table_number', tableNumber);
  if (updateErr) throw new Error(`Unable to refresh table occupancy: ${updateErr.message}`);
}
