import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const TABLE_NAME = 'shop_sync_state';

let cachedAdmin: SupabaseClient | null = null;

function getServerAdminClient(): SupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error('supabase-kv must only be called from server handlers.');
  }

  if (cachedAdmin) return cachedAdmin;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  cachedAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return cachedAdmin;
}

const globalMem = globalThis as typeof globalThis & {
  __vamcKvFallback?: Map<string, unknown>;
  __vamcKvQueues?: Map<string, Promise<unknown>>;
};

const memFallback = globalMem.__vamcKvFallback ?? new Map<string, unknown>();
globalMem.__vamcKvFallback = memFallback;

const kvQueues = globalMem.__vamcKvQueues ?? new Map<string, Promise<unknown>>();
globalMem.__vamcKvQueues = kvQueues;

/**
 * Serializes read-modify-write operations per KV key within this worker to
 * prevent lost updates from concurrent requests.
 */
export async function serializeKvWrite<T>(
  key: string,
  task: () => Promise<T>,
): Promise<T> {
  const prev = kvQueues.get(key) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  kvQueues.set(key, tail);
  try {
    return await run;
  } finally {
    if (kvQueues.get(key) === tail) {
      kvQueues.delete(key);
    }
  }
}

/**
 * Reads a JSON state document by key from Supabase `shop_sync_state`,
 * falling back cleanly to server memory if Supabase env/table is unavailable.
 */
export async function readSupabaseKv<T>(key: string): Promise<{
  data: T | null;
  backend: 'supabase' | 'memory-fallback';
}> {
  const supabaseAdmin = getServerAdminClient();
  if (!supabaseAdmin) {
    return {
      data: (memFallback.get(key) as T | undefined) ?? null,
      backend: 'memory-fallback',
    };
  }

  try {
    const { data, error } = await supabaseAdmin
      .from(TABLE_NAME)
      .select('data')
      .eq('key', key)
      .maybeSingle();

    if (error) {
      if (error.code !== '42P01' && error.code !== 'PGRST205') {
        console.error(`[supabase-kv] Failed reading key "${key}":`, error.message);
      }
      return {
        data: (memFallback.get(key) as T | undefined) ?? null,
        backend: 'memory-fallback',
      };
    }

    if (data && data.data !== undefined && data.data !== null) {
      memFallback.set(key, data.data);
      return { data: data.data as T, backend: 'supabase' };
    }

    return { data: null, backend: 'supabase' };
  } catch {
    return {
      data: (memFallback.get(key) as T | undefined) ?? null,
      backend: 'memory-fallback',
    };
  }
}

/**
 * Upserts a JSON state document by key into Supabase `shop_sync_state`.
 */
export async function writeSupabaseKv<T>(
  key: string,
  value: T,
): Promise<'supabase' | 'memory-fallback'> {
  memFallback.set(key, value);

  const supabaseAdmin = getServerAdminClient();
  if (!supabaseAdmin) {
    return 'memory-fallback';
  }

  try {
    const { error } = await supabaseAdmin.from(TABLE_NAME).upsert(
      {
        key,
        data: value as unknown,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' },
    );

    if (error) {
      if (error.code !== '42P01' && error.code !== 'PGRST205') {
        console.error(`[supabase-kv] Failed writing key "${key}":`, error.message);
      }
      return 'memory-fallback';
    }
    return 'supabase';
  } catch {
    return 'memory-fallback';
  }
}
