import { emitShopRealtimePing } from '@/lib/realtime';

export type ClientShopId = 'deepthis' | 'joyboy';

export interface ClientShopStatus {
  deepthis: boolean;
  joyboy: boolean;
  updatedAt: number;
}

export const DEEPTHIS_ORDERING_KEY = 'vamc_deepthis_ordering_enabled_v1';
export const JOYBOY_ORDERING_KEY = 'vamc_joyboy_ordering_enabled_v1';

/**
 * Fetches live cross-device shop ordering status from `/api/shop-status` (Supabase-backed).
 */
export async function fetchServerShopStatus(): Promise<ClientShopStatus | null> {
  try {
    const res = await fetch('/api/shop-status', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ClientShopStatus>;
    if (
      typeof data.deepthis !== 'boolean' ||
      typeof data.joyboy !== 'boolean'
    ) {
      return null;
    }
    return {
      deepthis: data.deepthis,
      joyboy: data.joyboy,
      updatedAt: Number(data.updatedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

/**
 * Saves a shop ordering toggle to Supabase via `/api/shop-status` and pushes a real-time ping.
 */
export async function saveServerShopStatus(
  shop: ClientShopId,
  enabled: boolean,
): Promise<{ ok: boolean; status?: ClientShopStatus }> {
  try {
    const res = await fetch('/api/shop-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ shop, enabled }),
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as ClientShopStatus;
    emitShopRealtimePing('shop-status');
    return { ok: true, status: data };
  } catch {
    return { ok: false };
  }
}
