import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { appendAdminWaiterSyncEvent } from '@/lib/admin-sync-store';
import { checkRateLimit, getClientIp, getVerifiedSession } from '@/lib/auth';
import { normalizeGuestNameKey, normalizeGuestPhoneKey } from '@/lib/order-merge';
import {
  createGuestSessionToken,
  hashGuestSessionToken,
  verifyGuestSessionToken,
  verifyOwnershipToken,
} from '@/lib/qr-token';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  detachConflictingTableSessions,
  maskCustomerPhone,
  syncTableOccupiedStatus,
} from '@/lib/table-sessions';
import {
  isValidStrictGuestName,
  isValidStrictIndianMobile,
  normalizeIndianPhone,
  normalizeStrictGuestName,
} from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

function jsonNoStore(
  data: Record<string, unknown>,
  status = 200,
): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set('Cache-Control', 'no-store, private');
  return res;
}

export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  const rate = await checkRateLimit(`session-get:${ip}`, 60, 300);
  if (!rate.allowed) {
    return jsonNoStore({ error: 'Too many requests. Please wait.' }, 429);
  }

  const { searchParams } = new URL(request.url);
  const sessionId = (searchParams.get('sessionId') || '').trim();
  const tableParam = searchParams.get('table');
  const tableNumber = tableParam ? Number(tableParam) : NaN;
  const sessionToken =
    request.headers.get('x-session-token') ||
    searchParams.get('token') ||
    undefined;

  const supabaseAdmin = getSupabaseAdmin();

  if (sessionId) {
    if (!uuidSchema.safeParse(sessionId).success) {
      return jsonNoStore({ error: 'Invalid sessionId.' }, 400);
    }

    const staff = await getVerifiedSession(request);
    const { data: session, error } = await supabaseAdmin
      .from('table_sessions')
      .select(
        'id, table_number, status, payment_status, order_pin, total_amount, created_at, customer_name, customer_phone, guest_session_token_hash, guest_session_token_expires_at',
      )
      .eq('id', sessionId)
      .maybeSingle();

    if (error) {
      return jsonNoStore({ error: 'Failed to load session.' }, 500);
    }
    if (!session) {
      return jsonNoStore({ error: 'Session not found.' }, 404);
    }
    const hasOwnerToken = Boolean(sessionToken && (
      verifyGuestSessionToken(sessionToken, session.guest_session_token_hash, session.guest_session_token_expires_at) ||
      (!session.guest_session_token_hash && verifyOwnershipToken(sessionToken, 'simha', sessionId, String(session.table_number)))
    ));
    if (!staff && !hasOwnerToken) {
      return jsonNoStore({ error: 'Session verification required.', requiresVerification: true, session: null, batches: [], items: [] }, 403);
    }
    if (!staff && (session.payment_status === 'paid' || !['active', 'billing_pending'].includes(String(session.status)))) {
      return jsonNoStore({ error: 'Session is no longer open.', session: null, batches: [], items: [] }, 410);
    }

    const [{ data: batches, error: batchErr }, { data: items, error: itemErr }] =
      await Promise.all([
        supabaseAdmin
          .from('order_batches')
          .select('id, session_id, table_number, status, created_at')
          .eq('session_id', session.id)
          .order('created_at', { ascending: true }),
        supabaseAdmin
          .from('order_items')
          .select(
            'id, session_id, batch_id, menu_item_id, item_name, item_status, quantity, unit_price, is_complimentary, cooking_notes, selected_addons, selected_weight_variant, created_at, menu_items(name_en)',
          )
          .eq('session_id', session.id)
          .order('created_at', { ascending: true }),
      ]);

    if (batchErr || itemErr) {
      return jsonNoStore({ error: 'Failed to load session items.' }, 500);
    }

    const hasCustomerPhone = isValidStrictIndianMobile(session.customer_phone);
    const safeSession = {
      ...session,
      guest_session_token_hash: undefined,
      guest_session_token_expires_at: undefined,
      customer_phone: staff
        ? session.customer_phone
        : maskCustomerPhone(session.customer_phone),
      has_customer_phone: hasCustomerPhone,
    };

    return jsonNoStore({
      session: safeSession,
      batches: batches ?? [],
      items: items ?? [],
    });
  }

  if (Number.isInteger(tableNumber) && tableNumber > 0 && tableNumber <= 500) {
    if (!sessionToken) {
      return jsonNoStore({
        active: false,
        ownerVerified: false,
        session: null,
      });
    }

    const { data: openSessions, error: tableErr } = await supabaseAdmin
      .from('table_sessions')
      .select('id, table_number, status, payment_status, guest_session_token_hash, guest_session_token_expires_at')
      .eq('table_number', tableNumber)
      .in('status', ['active', 'billing_pending'])
      .neq('payment_status', 'paid')
      .order('created_at', { ascending: false })
      .limit(20);

    if (tableErr) {
      return jsonNoStore({ error: 'Failed to verify table session.' }, 500);
    }

    const verifiedSession = (openSessions ?? []).find((s) =>
      verifyGuestSessionToken(sessionToken, s.guest_session_token_hash, s.guest_session_token_expires_at) ||
      (!s.guest_session_token_hash && verifyOwnershipToken(sessionToken, 'simha', String(s.id), String(tableNumber)))
    ) ?? null;

    if (!verifiedSession) {
      return jsonNoStore({
        active: false,
        ownerVerified: false,
        session: null,
      });
    }

    return jsonNoStore({
      active: true,
      ownerVerified: true,
      session: { ...verifiedSession, guest_session_token_hash: undefined, guest_session_token_expires_at: undefined },
    });
  }

  return jsonNoStore({ error: 'Provide sessionId or table.' }, 400);
}

const recoverSchema = z.object({
  action: z.literal('recover').optional(),
  table_number: z.number().int().min(1).max(500),
  customer_name: z.string().trim().min(2).max(80),
  customer_phone: z.string().trim().min(10).max(20),
  session_token: z.string().trim().max(1024).optional().nullable(),
});

const requestBillSchema = z.object({
  action: z.enum(['request_bill', 'detach']),
  session_id: z.string().uuid(),
  session_token: z.string().trim().max(1024).optional(),
});

/**
 * - `recover` (default): recovers an open unpaid Simhaa session strictly for matching (name, phone)
 *   or auto-detaches conflicting active sessions on `table_number` into `billing_pending`.
 * - `request_bill` / `detach`: moves a verified guest's active session to `billing_pending`
 *   ("Awaiting Counter Payment") and releases the table QR lock for the next guest.
 */
export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rate = await checkRateLimit(`session-post:${ip}`, 40, 300);
  if (!rate.allowed) {
    return jsonNoStore({ error: 'Too many requests. Please wait.' }, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: 'Invalid JSON payload.' }, 400);
  }

  const supabaseAdmin = getSupabaseAdmin();
  const maybeAction =
    body && typeof body === 'object'
      ? (body as { action?: string }).action
      : undefined;

  if (maybeAction === 'request_bill' || maybeAction === 'detach') {
    const parsedBill = requestBillSchema.safeParse(body);
    if (!parsedBill.success) {
      return jsonNoStore({ error: 'Valid session_id is required.' }, 400);
    }

    const token =
      request.headers.get('x-session-token') ||
      parsedBill.data.session_token ||
      undefined;
    const staff = await getVerifiedSession(request);
    const { data: targetSess, error: lookupErr } = await supabaseAdmin
      .from('table_sessions')
      .select('id, table_number, status, payment_status, total_amount, order_pin, customer_name, customer_phone, guest_session_token_hash, guest_session_token_expires_at')
      .eq('id', parsedBill.data.session_id)
      .maybeSingle();

    if (lookupErr) {
      return jsonNoStore({ error: 'Failed to load session.' }, 500);
    }
    if (!targetSess) {
      return jsonNoStore({ error: 'Session not found.' }, 404);
    }
    const hasOwnerToken = Boolean(token && (
      verifyGuestSessionToken(token, targetSess.guest_session_token_hash, targetSess.guest_session_token_expires_at) ||
      (!targetSess.guest_session_token_hash && verifyOwnershipToken(token, 'simha', parsedBill.data.session_id, String(targetSess.table_number)))
    ));
    if (!staff && !hasOwnerToken) return jsonNoStore({ error: 'Forbidden: valid session_token is required.' }, 403);
    if (
      targetSess.payment_status === 'paid' ||
      targetSess.status === 'completed' ||
      targetSess.status === 'closed'
    ) {
      return jsonNoStore(
        { error: 'Session is already closed or settled.' },
        409,
      );
    }

    const { data: detachedRow, error: detachErr } = await supabaseAdmin
      .from('table_sessions')
      .update({ status: 'billing_pending', billing_requested_at: new Date().toISOString(), detached_reason: 'customer_requested_bill' })
      .eq('id', parsedBill.data.session_id)
      .in('status', ['active', 'billing_pending'])
      .select('id, table_number, status, payment_status, total_amount, order_pin, customer_name')
      .maybeSingle();

    if (detachErr || !detachedRow) {
      return jsonNoStore({ error: 'Unable to move session to billing.' }, 500);
    }

    const syncWarnings: string[] = [];
    try {
      await syncTableOccupiedStatus(Number(detachedRow.table_number));
    } catch (error) {
      console.error('[session] Table occupancy refresh failed after bill request:', error);
      syncWarnings.push('Table occupancy refresh is pending.');
    }
    let syncVersion: number | undefined;
    try {
      const syncState = await appendAdminWaiterSyncEvent({
      kind: 'billing_requested',
      tableNumber: Number(detachedRow.table_number),
      sessionId: String(detachedRow.id),
      orderPin: detachedRow.order_pin ? String(detachedRow.order_pin) : undefined,
      actor: staff ? staff.name : String(detachedRow.customer_name || 'Guest'),
      summary: `Session moved to Awaiting Counter Payment`,
      });
      syncVersion = syncState.version;
    } catch (error) {
      console.error('[session] Portal sync event failed after bill request:', error);
      syncWarnings.push('Portal refresh event is pending.');
    }

    return jsonNoStore({
      success: true,
      session: detachedRow,
      syncVersion,
      ...(syncWarnings.length ? { syncWarnings } : {}),
    });
  }

  const parsed = recoverSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore({ error: 'Valid name and Indian mobile number are required.' }, 400);
  }

  const cleanName = normalizeStrictGuestName(parsed.data.customer_name);
  const cleanPhone = normalizeIndianPhone(parsed.data.customer_phone);
  if (!isValidStrictGuestName(cleanName) || !isValidStrictIndianMobile(cleanPhone)) {
    return jsonNoStore({ error: 'Valid name and 10-digit Indian mobile are required.' }, 400);
  }

  const targetNameKey = normalizeGuestNameKey(cleanName);
  const targetPhoneKey = normalizeGuestPhoneKey(cleanPhone);

  const { data: tableExists, error: tableCheckErr } = await supabaseAdmin
    .from('restaurant_tables').select('table_number').eq('table_number', parsed.data.table_number).maybeSingle();
  if (tableCheckErr) return jsonNoStore({ error: 'Unable to verify the table.' }, 500);
  if (!tableExists) return jsonNoStore({ error: 'Table does not exist.' }, 404);

  const { data: candidateSessions, error: lookupErr } = await supabaseAdmin
    .from('table_sessions')
    .select(
      'id, table_number, status, payment_status, order_pin, total_amount, created_at, customer_name, customer_phone, guest_session_token_hash, guest_session_token_expires_at',
    )
    .in('status', ['active', 'billing_pending'])
    .eq('table_number', parsed.data.table_number)
    .neq('payment_status', 'paid')
    .order('created_at', { ascending: false })
    .limit(50);

  if (lookupErr) {
    return jsonNoStore({ error: 'Failed to look up active session.' }, 500);
  }

  const matchingIdentity = (candidateSessions ?? []).filter(
    (s) =>
      normalizeGuestPhoneKey(s.customer_phone) === targetPhoneKey &&
      normalizeGuestNameKey(s.customer_name) === targetNameKey,
  );

  const recoveryToken = request.headers.get('x-session-token') || parsed.data.session_token || '';
  const matching = matchingIdentity.filter((s) => Boolean(recoveryToken) && (
    verifyGuestSessionToken(recoveryToken, s.guest_session_token_hash, s.guest_session_token_expires_at) ||
    (!s.guest_session_token_hash && verifyOwnershipToken(recoveryToken, 'simha', String(s.id), String(s.table_number)))
  ));

  const preferred = matching[0];

  if (!preferred && matchingIdentity.length > 0) {
    return jsonNoStore({ error: 'Existing session requires its session token.', requiresVerification: true }, 403);
  }

  if (!preferred) {
    // New customer checking in on this table: auto-detach any prior unpaid active guest
    // on that table into `billing_pending` ("Awaiting Counter Payment") and return empty slate.
    try {
      await detachConflictingTableSessions(parsed.data.table_number);
    } catch (error) {
      console.error('[session] Could not detach prior table session:', error);
      return jsonNoStore({ error: 'Unable to open a fresh session for this table.' }, 500);
    }

    const generatedPin = Math.floor(1000 + Math.random() * 9000);
    const { data: created, error: createErr } = await supabaseAdmin
      .from('table_sessions')
      .insert({ table_number: parsed.data.table_number, customer_name: cleanName,
        customer_phone: cleanPhone, subtotal: 0, total_amount: 0, final_payable: 0,
        order_pin: String(generatedPin), status: 'active', payment_status: 'unpaid' })
    .select('id, table_number, status, payment_status, order_pin, total_amount, created_at, customer_name, customer_phone')
      .single();
    if (createErr || !created) return jsonNoStore({ error: 'Unable to create guest session.' }, 500);
    const issuedToken = createGuestSessionToken();
    const sessionToken = issuedToken.token;
    const { error: tokenSaveErr } = await supabaseAdmin.from('table_sessions').update({ guest_session_token_hash: hashGuestSessionToken(sessionToken),
      guest_session_token_expires_at: issuedToken.expiresAt }).eq('id', created.id);
    if (tokenSaveErr) {
      await supabaseAdmin.from('table_sessions').delete().eq('id', created.id);
      return jsonNoStore({ error: 'Unable to secure the new guest session.' }, 500);
    }
    const syncWarnings: string[] = [];
    try {
      await syncTableOccupiedStatus(parsed.data.table_number);
    } catch (error) {
      console.error('[session] Table occupancy refresh failed after session creation:', error);
      syncWarnings.push('Table occupancy refresh is pending.');
    }
    return jsonNoStore({ matched: false, sessionToken,
      session: { ...created, customer_phone: maskCustomerPhone(created.customer_phone), has_customer_phone: true },
      batches: [], items: [], ...(syncWarnings.length ? { syncWarnings } : {}) }, 201);
  }

  const [{ data: batches, error: batchErr }, { data: items, error: itemErr }] =
    await Promise.all([
      supabaseAdmin
        .from('order_batches')
        .select('id, session_id, table_number, status, created_at')
        .eq('session_id', preferred.id)
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('order_items')
        .select(
          'id, session_id, batch_id, menu_item_id, item_name, item_status, quantity, unit_price, is_complimentary, cooking_notes, selected_addons, selected_weight_variant, created_at, menu_items(name_en)',
        )
        .eq('session_id', preferred.id)
        .order('created_at', { ascending: true }),
    ]);

  if (batchErr || itemErr) {
    return jsonNoStore({ error: 'Failed to load recovered session details.' }, 500);
  }

  const issuedToken = createGuestSessionToken();
  const sessionToken = issuedToken.token;
  let tokenUpdate = supabaseAdmin.from('table_sessions').update({
    guest_session_token_hash: hashGuestSessionToken(sessionToken),
    guest_session_token_expires_at: issuedToken.expiresAt,
  }).eq('id', preferred.id);
  tokenUpdate = preferred.guest_session_token_hash
    ? tokenUpdate.eq('guest_session_token_hash', preferred.guest_session_token_hash)
    : tokenUpdate.is('guest_session_token_hash', null);
  const { data: tokenRow, error: tokenSaveErr } = await tokenUpdate.select('id').maybeSingle();
  if (tokenSaveErr || !tokenRow) return jsonNoStore({ error: 'Unable to secure the recovered guest session.' }, 500);

  return jsonNoStore({
    matched: true,
    sessionToken,
    session: {
      ...preferred,
      guest_session_token_hash: undefined,
      guest_session_token_expires_at: undefined,
      customer_phone: maskCustomerPhone(preferred.customer_phone),
      has_customer_phone: true,
    },
    batches: batches ?? [],
    items: items ?? [],
  });
}
