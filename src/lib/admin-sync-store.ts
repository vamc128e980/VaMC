import {
  readSupabaseKv,
  serializeKvWrite,
  writeSupabaseKv,
} from '@/lib/supabase-kv';

export const ADMIN_WAITER_SYNC_KEY = 'admin_waiter_sync';

export type WaiterAdminEventKind =
  | 'qr_order_placed'
  | 'waiter_order_pushed'
  | 'simha_batch_confirmed'
  | 'quantity_updated'
  | 'item_cancelled'
  | 'item_served'
  | 'waiter_call_dismissed'
  | 'mastermind_pin_verified'
  | 'deepthis_order_verified'
  | 'joyboy_order_verified'
  | 'billing_requested'
  | 'session_auto_detached'
  | 'session_settled';

export interface AdminWaiterSyncEvent {
  id: string;
  kind: WaiterAdminEventKind;
  tableNumber: number;
  sessionId?: string;
  batchId?: string;
  orderPin?: string;
  actor?: string;
  summary?: string;
  createdAt: string;
}

export interface AdminWaiterSyncState {
  version: number;
  updatedAt: number;
  lastAction?: string;
  lastActor?: string;
  events: AdminWaiterSyncEvent[];
  tableUpdatedAt: Record<string, number>;
}

const DEFAULT_ADMIN_WAITER_SYNC_STATE: AdminWaiterSyncState = {
  version: 0,
  updatedAt: 0,
  events: [],
  tableUpdatedAt: {},
};

/**
 * Reads the persisted Waiter-to-Admin synchronization document from Supabase (`shop_sync_state`).
 */
export async function readAdminWaiterSyncState(): Promise<AdminWaiterSyncState> {
  const { data } = await readSupabaseKv<Partial<AdminWaiterSyncState>>(
    ADMIN_WAITER_SYNC_KEY,
  );
  if (data) {
    return {
      version: Number(data.version) || 0,
      updatedAt: Number(data.updatedAt) || 0,
      lastAction: typeof data.lastAction === 'string' ? data.lastAction : undefined,
      lastActor: typeof data.lastActor === 'string' ? data.lastActor : undefined,
      events: Array.isArray(data.events) ? data.events.slice(0, 40) : [],
      tableUpdatedAt:
        data.tableUpdatedAt && typeof data.tableUpdatedAt === 'object'
          ? data.tableUpdatedAt
          : {},
    };
  }
  return { ...DEFAULT_ADMIN_WAITER_SYNC_STATE };
}

/**
 * Atomically merges a new Waiter/Admin sync event into `shop_sync_state` without overwriting concurrent table updates.
 */
export async function appendAdminWaiterSyncEvent(
  eventInput: Omit<AdminWaiterSyncEvent, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: string;
  },
): Promise<AdminWaiterSyncState> {
  return serializeKvWrite(ADMIN_WAITER_SYNC_KEY, async () => {
    const prev = await readAdminWaiterSyncState();
    const now = Date.now();
    const event: AdminWaiterSyncEvent = {
      id:
        eventInput.id ||
        `evt-${now}-${Math.random().toString(36).slice(2, 8)}`,
      kind: eventInput.kind,
      tableNumber: Number(eventInput.tableNumber) || 0,
      sessionId: eventInput.sessionId,
      batchId: eventInput.batchId,
      orderPin: eventInput.orderPin,
      actor: eventInput.actor,
      summary: eventInput.summary,
      createdAt: eventInput.createdAt || new Date(now).toISOString(),
    };

    const existingIds = new Set(prev.events.map((e) => e.id));
    const mergedEvents = existingIds.has(event.id)
      ? prev.events.map((e) => (e.id === event.id ? event : e))
      : [event, ...prev.events].slice(0, 40);

    const next: AdminWaiterSyncState = {
      version: prev.version + 1,
      updatedAt: now,
      lastAction: event.kind,
      lastActor: event.actor || prev.lastActor,
      events: mergedEvents,
      tableUpdatedAt: {
        ...prev.tableUpdatedAt,
        ...(event.tableNumber > 0
          ? { [String(event.tableNumber)]: now }
          : {}),
      },
    };

    await writeSupabaseKv(ADMIN_WAITER_SYNC_KEY, next);
    return next;
  });
}
