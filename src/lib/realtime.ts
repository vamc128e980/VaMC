'use client';

import { supabase } from '@/lib/supabase';

export interface RealtimeTableWatch {
  table: string;
  event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
  schema?: string;
  filter?: string;
  onEvent: () => void;
}

type ManagedChannel = ReturnType<typeof supabase.channel>;

function attachManagedChannel(
  channel: ManagedChannel,
  onDispose: () => void,
): () => void {
  let disposed = false;
  let subscribed = false;
  let deferredCleanupTimer: ReturnType<typeof setTimeout> | null = null;

  const finalizeRemove = () => {
    if (deferredCleanupTimer) {
      clearTimeout(deferredCleanupTimer);
      deferredCleanupTimer = null;
    }
    void supabase.removeChannel(channel);
  };

  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      subscribed = true;
      if (disposed) finalizeRemove();
    } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && disposed) {
      finalizeRemove();
    }
  });

  return () => {
    disposed = true;
    onDispose();
    if (subscribed) {
      finalizeRemove();
    } else if (!deferredCleanupTimer) {
      // Defer teardown briefly so StrictMode remounts keep the shared WebSocket open across handshake.
      deferredCleanupTimer = setTimeout(finalizeRemove, 1500);
    }
  };
}

/**
 * Subscribes to one or more Postgres change watches on a single named channel,
 * coalescing rapid bursts within `debounceMs` into a single callback execution.
 */
export function subscribeCoalescedChannel(
  channelName: string,
  watches: RealtimeTableWatch[],
  debounceMs = 120,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const pendingCallbacks = new Set<() => void>();
  let active = true;

  const flush = () => {
    timer = null;
    const callbacks = Array.from(pendingCallbacks);
    pendingCallbacks.clear();
    for (const cb of callbacks) {
      try {
        cb();
      } catch (err) {
        console.error(`Realtime callback error on ${channelName}:`, err);
      }
    }
  };

  const schedule = (cb: () => void) => {
    pendingCallbacks.add(cb);
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(flush, debounceMs);
  };

  const instanceName = `${channelName}-${Math.random().toString(36).slice(2, 7)}`;
  const channel = supabase.channel(instanceName);

  for (const watch of watches) {
    const config: {
      event: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
      schema: string;
      table: string;
      filter?: string;
    } = {
      event: watch.event ?? '*',
      schema: watch.schema ?? 'public',
      table: watch.table,
    };

    if (watch.filter) {
      config.filter = watch.filter;
    }

    channel.on('postgres_changes', config, () => {
      if (active) {
        schedule(watch.onEvent);
      }
    });
  }

  return attachManagedChannel(channel, () => {
    active = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pendingCallbacks.clear();
  });
}

export type ShopRealtimeTarget = 'shop-status' | 'deepthis' | 'joyboy' | 'admin';

const SHOP_RT_CHANNEL = 'vamc-shop-realtime-hub';
const SHOP_RT_EVENT = 'shop_sync_ping';

/**
 * Broadcasts a lightweight WebSocket ping across all connected devices via Supabase Realtime
 * so customer phones and kitchen/counter tablets refresh immediately without polling lag.
 */
export function emitShopRealtimePing(target: ShopRealtimeTarget): void {
  if (typeof window === 'undefined') return;
  try {
    const channel = supabase.channel(
      `${SHOP_RT_CHANNEL}-emit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    );
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      void supabase.removeChannel(channel);
    };
    const failsafeTimer = window.setTimeout(cleanup, 5000);

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void channel
          .send({
            type: 'broadcast',
            event: SHOP_RT_EVENT,
            payload: { target, at: Date.now() },
          })
          .finally(() => {
            window.clearTimeout(failsafeTimer);
            window.setTimeout(cleanup, 250);
          });
      } else if (status === 'CLOSED') {
        window.clearTimeout(failsafeTimer);
        cleaned = true;
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        window.clearTimeout(failsafeTimer);
        cleanup();
      }
    });
  } catch {
    // Ignore transient realtime broadcast errors; server polling still keeps state fresh
  }
}

/**
 * Subscribes to cross-device WebSocket broadcast pings on `vamc-shop-realtime-hub`.
 */
export function subscribeShopRealtimePing(
  targets: ShopRealtimeTarget[],
  onPing: (target: ShopRealtimeTarget) => void,
): () => void {
  const targetSet = new Set<ShopRealtimeTarget>(targets);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const pendingTargets = new Set<ShopRealtimeTarget>();

  const scheduleTarget = (target: ShopRealtimeTarget) => {
    if (!targetSet.has(target)) return;
    pendingTargets.add(target);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const toDispatch = Array.from(pendingTargets);
      pendingTargets.clear();
      for (const item of toDispatch) {
        onPing(item);
      }
    }, 60);
  };

  let active = true;

  const channel = supabase
    .channel(`${SHOP_RT_CHANNEL}-${targets.join('-')}-${Math.random().toString(36).slice(2, 7)}`)
    .on('broadcast', { event: SHOP_RT_EVENT }, (msg) => {
      if (!active) return;
      const target = msg?.payload?.target as ShopRealtimeTarget | undefined;
      if (target) scheduleTarget(target);
    })
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'shop_sync_state' },
      (payload) => {
        if (!active) return;
        const key = String(
          (payload.new as { key?: string } | null)?.key || '',
        );
        if (key === 'shop_ordering_status') {
          scheduleTarget('shop-status');
        } else if (key === 'deepthis_sync_state') {
          scheduleTarget('deepthis');
        } else if (key === 'joyboy_sync_state') {
          scheduleTarget('joyboy');
        } else if (key === 'admin_waiter_sync') {
          scheduleTarget('admin');
        }
      },
    );

  return attachManagedChannel(channel, () => {
    active = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pendingTargets.clear();
  });
}
