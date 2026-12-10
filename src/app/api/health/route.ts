import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['admin']);
  if (auth.ok === false) return auth.response;

  const envStatus = {
    supabaseUrl: Boolean((process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim()),
    supabaseAnonKey: Boolean((process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim()),
    supabaseServiceRoleKey: Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
    sessionSecret: Boolean((process.env.SESSION_SECRET || '').trim()),
    adminPasscodeSalt: Boolean((process.env.ADMIN_PASSCODE_SALT || '').trim()),
    useServerCounterSale: process.env.USE_SERVER_COUNTER_SALE === 'true',
  };

  let dbConnected = false;
  if (envStatus.supabaseUrl && envStatus.supabaseServiceRoleKey) {
    try {
      const { error } = await getSupabaseAdmin()
        .from('restaurant_tables')
        .select('id')
        .limit(1);
      dbConnected = !error;
    } catch {
      dbConnected = false;
    }
  }

  const allCriticalReady =
    envStatus.supabaseUrl &&
    envStatus.supabaseAnonKey &&
    envStatus.supabaseServiceRoleKey &&
    envStatus.sessionSecret &&
    dbConnected;

  const res = NextResponse.json(
    {
      ok: allCriticalReady,
      dbConnected,
      timestamp: new Date().toISOString(),
      environment: envStatus,
    },
    { status: allCriticalReady ? 200 : 503 },
  );
  res.headers.set('Cache-Control', 'no-store, private');
  return res;
}
