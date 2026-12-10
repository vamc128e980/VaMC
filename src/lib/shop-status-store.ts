import {
  readSupabaseKv,
  serializeKvWrite,
  writeSupabaseKv,
} from '@/lib/supabase-kv';

export type ToggleableShop = 'deepthis' | 'joyboy';

export interface ShopOrderingStatus {
  deepthis: boolean;
  joyboy: boolean;
  updatedAt: number;
}

const SHOP_STATUS_KV_KEY = 'shop_ordering_status';

const DEFAULT_STATUS: ShopOrderingStatus = {
  deepthis: true,
  joyboy: true,
  updatedAt: 0,
};

/**
 * Reads the persisted per-shop ordering status from Supabase (`shop_sync_state`).
 */
export async function readShopStatus(): Promise<ShopOrderingStatus> {
  const { data } = await readSupabaseKv<Partial<ShopOrderingStatus>>(SHOP_STATUS_KV_KEY);
  if (data) {
    return {
      deepthis: data.deepthis !== false,
      joyboy: data.joyboy !== false,
      updatedAt: Number(data.updatedAt) || Date.now(),
    };
  }

  return {
    ...DEFAULT_STATUS,
    updatedAt: Date.now(),
  };
}

/**
 * Persists an ordering availability update for Deepthi's or JoyBoy to Supabase (`shop_sync_state`).
 */
export async function writeShopStatus(
  shop: ToggleableShop,
  enabled: boolean,
): Promise<ShopOrderingStatus> {
  return serializeKvWrite(SHOP_STATUS_KV_KEY, async () => {
    const current = await readShopStatus();
    const next: ShopOrderingStatus = {
      ...current,
      [shop]: enabled,
      updatedAt: Date.now(),
    };

    await writeSupabaseKv(SHOP_STATUS_KV_KEY, next);
    return next;
  });
}
