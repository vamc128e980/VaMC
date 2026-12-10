import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  checkRateLimit,
  getClientIp,
  isScryptHash,
  resetRateLimit,
  verifyPasswordScrypt,
} from '@/lib/auth';
import { appendAdminWaiterSyncEvent, readAdminWaiterSyncState } from '@/lib/admin-sync-store';
import { doesServeCodeMatch } from '@/lib/order-merge';
import { hasPortalAdminAccess } from '@/lib/portal-request-auth';
import { writeDeepthisServerState } from '@/lib/shop-sync-store';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const verifyPinSchema = z.object({
  billId: z.string().trim().min(1).max(64),
  waiterPin: z.string().trim().min(4).max(128),
  waiterIdentifier: z.string().trim().max(128).optional(),
  serveCode: z.string().trim().min(1).max(32),
});

function jsonNoStore(
  data: Record<string, unknown>,
  status = 200,
  headers?: Record<string, string>,
): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  if (headers) {
    for (const [k, v] of Object.entries(headers)) {
      res.headers.set(k, v);
    }
  }
  return res;
}

/**
 * Returns active Waiter staff members from Supabase `staff_accounts` and recent Waiter-Mastermind link state.
 */
export async function GET(req: NextRequest) {
  const allowed = await hasPortalAdminAccess(req, 'mastermind', false);
  if (!allowed) {
    return jsonNoStore({ error: 'Unauthorized' }, 401);
  }

  const supabaseAdmin = getSupabaseAdmin();
  const [{ data: waiters, error }, syncState] = await Promise.all([
    supabaseAdmin
      .from('staff_accounts')
      .select('id, identifier, name, role, is_active')
      .eq('role', 'waiter')
      .eq('is_active', true)
      .order('id', { ascending: true }),
    readAdminWaiterSyncState(),
  ]);

  if (error) {
    return jsonNoStore({ error: 'Failed to load waiter directory.' }, 500);
  }

  return jsonNoStore({
    waiters: waiters ?? [],
    waiterSync: syncState,
  });
}

/**
 * Verifies a Waiter's `staff_accounts` PIN via Supabase scrypt verification and locks/marks the Deepthi's bill as Waiter-verified.
 */
export async function POST(req: NextRequest) {
  const allowed = await hasPortalAdminAccess(req, 'mastermind', false);
  if (!allowed) {
    return jsonNoStore({ error: 'Unauthorized' }, 401);
  }

  const ip = getClientIp(req);
  const rateKey = `mastermind-pin-verify:${ip}`;
  const rate = await checkRateLimit(rateKey, 15, 300);
  if (!rate.allowed) {
    return jsonNoStore(
      { error: 'Too many PIN attempts. Try again later.' },
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonNoStore({ error: 'Invalid JSON payload.' }, 400);
  }

  const parsed = verifyPinSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: 'Bill ID and valid Waiter PIN (min 4 characters) are required.' },
      400,
    );
  }

  const supabaseAdmin = getSupabaseAdmin();
  let query = supabaseAdmin
    .from('staff_accounts')
    .select('id, identifier, name, password_hash, is_active, locked_until')
    .eq('role', 'waiter')
    .eq('is_active', true);

  if (parsed.data.waiterIdentifier) {
    query = query.eq('identifier', parsed.data.waiterIdentifier.toLowerCase());
  }

  const { data: candidates, error: staffErr } = await query;
  if (staffErr) {
    return jsonNoStore({ error: 'Staff verification failed.' }, 500);
  }

  const matchedWaiter = (candidates ?? []).find(
    (row) =>
      !(row.locked_until && new Date(row.locked_until).getTime() > Date.now()) &&
      typeof row.password_hash === 'string' &&
      isScryptHash(row.password_hash) &&
      verifyPasswordScrypt(parsed.data.waiterPin, row.password_hash),
  );

  if (!matchedWaiter) {
    return jsonNoStore(
      { error: 'Invalid Waiter PIN. Verify against an active waiter account.' },
      401,
    );
  }

  await resetRateLimit(rateKey);

  const verifiedAt = new Date().toISOString();
  const waiterName = String(matchedWaiter.name || matchedWaiter.identifier || 'Waiter').trim();

  let targetFound = false;
  let alreadyPaid = false;
  let codeMismatch = false;
  let tableNameForEvent = 'Table';
  let serveCodeForEvent = '';

  const nextState = await writeDeepthisServerState((prev) => {
    const idx = prev.runningBills.findIndex((b) => b.billId === parsed.data.billId);
    if (idx === -1) return prev;
    targetFound = true;
    const currentBill = prev.runningBills[idx];
    if (currentBill.status === 'paid') {
      alreadyPaid = true;
      return prev;
    }
    tableNameForEvent = currentBill.tableName;
    serveCodeForEvent = currentBill.serveCode;

    if (!doesServeCodeMatch(parsed.data.serveCode, currentBill.serveCode)) {
      codeMismatch = true;
      return prev;
    }

    const updatedBills = prev.runningBills.map((b, i) =>
      i === idx
        ? {
            ...b,
            served: true,
            routedTo: 'Mastermind',
            verifiedByWaiter: waiterName,
            verifiedAt,
            verifiedSummary: currentBill.itemsSummary,
            verifiedTotal: currentBill.total,
          }
        : b,
    );
    return {
      ...prev,
      runningBills: updatedBills,
    };
  });

  if (!targetFound) {
    return jsonNoStore({ error: 'Running bill not found.' }, 404);
  }
  if (alreadyPaid) {
    return jsonNoStore({ error: 'Cannot verify a bill that is already paid.' }, 409);
  }
  if (codeMismatch) {
    return jsonNoStore({ error: 'Order serve code does not match.' }, 400);
  }

  await appendAdminWaiterSyncEvent({
    kind: 'mastermind_pin_verified',
    tableNumber: 0,
    orderPin: serveCodeForEvent,
    actor: waiterName,
    summary: `Mastermind PIN verified ${parsed.data.billId} (${tableNameForEvent})`,
  });

  return jsonNoStore({
    success: true,
    verifiedBy: waiterName,
    verifiedAt,
    runningBills: nextState.runningBills,
  });
}
