import { randomInt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { checkRateLimit, getClientIp, requireRole } from '@/lib/auth';
import { appendAdminWaiterSyncEvent } from '@/lib/admin-sync-store';
import { normalizeGuestNameKey, normalizeGuestPhoneKey } from '@/lib/order-merge';
import {
  createOwnershipToken,
  createGuestSessionToken,
  getRequiredSignedQrMode,
  hashGuestSessionToken,
  verifyOwnershipToken,
  verifyGuestSessionToken,
  verifyQrTableToken,
} from '@/lib/qr-token';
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
  placeOrderSchema,
} from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ORDER_RATE_LIMIT_MAX = 20;
const ORDER_RATE_LIMIT_WINDOW_SECONDS = 300;

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = placeOrderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid order details.', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const input = parsed.data;

  if (input.source === 'waiter') {
    const auth = await requireRole(request, ['admin', 'waiter']);
    if (auth.ok === false) return auth.response;
  }

  const ip = getClientIp(request);
  const rateKey = `order:${ip}:${input.table_number}`;
  const rateCheck = await checkRateLimit(
    rateKey,
    ORDER_RATE_LIMIT_MAX,
    ORDER_RATE_LIMIT_WINDOW_SECONDS,
  );
  if (!rateCheck.allowed) {
    return NextResponse.json(
      {
        error: `Too many order requests. Try again in ${rateCheck.retryAfterSeconds} seconds.`,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rateCheck.retryAfterSeconds) },
      },
    );
  }

  const supabaseAdmin = getSupabaseAdmin();

  const { data: tableRow, error: tableErr } = await supabaseAdmin
    .from('restaurant_tables')
    .select('table_number, table_name')
    .eq('table_number', input.table_number)
    .maybeSingle();

  if (tableErr) {
    console.error('[orders] Failed to verify table:', tableErr);
    return NextResponse.json({ error: 'Unable to verify table.' }, { status: 500 });
  }
  if (!tableRow) {
    return NextResponse.json({ error: 'Table does not exist.' }, { status: 404 });
  }

  if (input.source === 'qr') {
    const tableRef = String(tableRow.table_number);
    const altRef = tableRow.table_name ? String(tableRow.table_name) : '';
    const hasValidToken =
      verifyQrTableToken('simha', tableRef, input.qr_token) ||
      (altRef ? verifyQrTableToken('simha', altRef, input.qr_token) : false);
    if ((input.qr_token || getRequiredSignedQrMode()) && !hasValidToken) {
      return NextResponse.json(
        { error: 'Invalid or tampered table QR signature.' },
        { status: 403 },
      );
    }
  }

  const sanitizedItems = input.items.map((item) => ({
    menu_item_id: item.menu_item_id,
    quantity: item.quantity,
    cooking_notes: item.cooking_notes ?? null,
    selected_weight_variant: item.selected_weight_variant
      ? { size: item.selected_weight_variant.size }
      : null,
    selected_addons: (item.selected_addons ?? []).map((a) => ({ name: a.name })),
  }));

  let orderPayload: Record<string, unknown> | null = null;
  let resolvedSessionId: string | null = input.session_id ?? null;
  const providedSessionToken =
    request.headers.get('x-session-token') ||
    input.session_token ||
    undefined;

  let existingSessPhone: string | null = null;
  let existingSessName: string | null = null;
  let existingSessStatus: string | null = null;
  let existingSessionTokenHash: string | null = null;
  let existingSessionTokenExpiresAt: string | null = null;

  if (resolvedSessionId) {
    const { data: existingSess, error: existingSessErr } = await supabaseAdmin
      .from('table_sessions')
      .select('id, table_number, status, payment_status, customer_phone, customer_name, guest_session_token_hash, guest_session_token_expires_at')
      .eq('id', resolvedSessionId)
      .maybeSingle();

    if (existingSessErr) {
      console.error('[orders] Failed to verify existing session:', existingSessErr);
      return NextResponse.json({ error: 'Unable to verify active session.' }, { status: 500 });
    }
    if (!existingSess || Number(existingSess.table_number) !== input.table_number) {
      return NextResponse.json(
        { error: 'Session does not match this table.' },
        { status: 403 },
      );
    }
    if (
      existingSess.payment_status === 'paid' ||
      (existingSess.status !== 'active' &&
        existingSess.status !== 'billing_pending')
    ) {
      return NextResponse.json(
        { error: 'Cannot add items to a closed or paid session.' },
        { status: 409 },
      );
    }
    existingSessPhone = existingSess.customer_phone
      ? String(existingSess.customer_phone)
      : null;
    existingSessName = existingSess.customer_name
      ? String(existingSess.customer_name)
      : null;
    existingSessStatus = String(existingSess.status);
    existingSessionTokenHash = existingSess.guest_session_token_hash ? String(existingSess.guest_session_token_hash) : null;
    existingSessionTokenExpiresAt = existingSess.guest_session_token_expires_at ? String(existingSess.guest_session_token_expires_at) : null;
  }

  let effectiveCustomerName = input.customer_name?.trim() || null;
  let effectiveCustomerPhone = input.customer_phone?.trim() || null;
  let preCreatedSessionId: string | null = null;
  const cleanupPreCreatedSession = async () => {
    if (!preCreatedSessionId) return;
    await supabaseAdmin
      .from('table_sessions')
      .delete()
      .eq('id', preCreatedSessionId);
    preCreatedSessionId = null;
  };

  if (input.source === 'qr') {
    const existingHasValidPhone = isValidStrictIndianMobile(existingSessPhone);
    const suppliedNameRaw = input.customer_name?.trim() ?? '';
    const suppliedPhoneRaw = input.customer_phone?.trim() ?? '';
    const cleanName = normalizeStrictGuestName(suppliedNameRaw);
    const cleanPhone = normalizeIndianPhone(suppliedPhoneRaw);

    if (suppliedNameRaw && !isValidStrictGuestName(cleanName)) {
      return NextResponse.json(
        {
          error:
            'Please enter a valid Guest Name (2–45 letters, no numbers or placeholders).',
        },
        { status: 400 },
      );
    }
    if (suppliedPhoneRaw && !isValidStrictIndianMobile(cleanPhone)) {
      return NextResponse.json(
        {
          error:
            'Only valid 10-digit Indian mobile numbers (+91, starting with 6–9) are accepted.',
        },
        { status: 400 },
      );
    }

    if (!existingHasValidPhone) {
      if (!isValidStrictGuestName(cleanName) || !isValidStrictIndianMobile(cleanPhone)) {
        return NextResponse.json(
          {
            error:
              'Valid Guest Name and 10-digit Indian mobile number (+91) are required. Orders without a valid Indian phone number are not accepted.',
          },
          { status: 400 },
        );
      }
      if (resolvedSessionId) {
        const verifiedLegacyOrSessionToken = Boolean(providedSessionToken && (
          verifyGuestSessionToken(providedSessionToken, existingSessionTokenHash, existingSessionTokenExpiresAt) ||
          (!existingSessionTokenHash && verifyOwnershipToken(providedSessionToken, 'simha', resolvedSessionId, String(input.table_number)))
        ));
        if (!verifiedLegacyOrSessionToken) {
          return NextResponse.json({ error: 'Session verification is required before updating guest details.' }, { status: 403 });
        }
      }
      effectiveCustomerName = cleanName;
      effectiveCustomerPhone = cleanPhone;

      if (resolvedSessionId) {
        await supabaseAdmin
          .from('table_sessions')
          .update({
            customer_name: cleanName,
            customer_phone: cleanPhone,
          })
          .eq('id', resolvedSessionId);
      }
    } else {
      const existingPhoneKey = normalizeGuestPhoneKey(existingSessPhone);
      const existingNameKey = normalizeGuestNameKey(existingSessName);
      const inputPhoneKey = normalizeGuestPhoneKey(cleanPhone);
      const inputNameKey = normalizeGuestNameKey(cleanName);
      const hasTokenProof = Boolean(resolvedSessionId && providedSessionToken && (
        verifyGuestSessionToken(providedSessionToken, existingSessionTokenHash, existingSessionTokenExpiresAt) ||
        (!existingSessionTokenHash && verifyOwnershipToken(providedSessionToken, 'simha', resolvedSessionId, String(input.table_number)))
      ));
      if (!hasTokenProof) {
        return NextResponse.json(
          { error: 'Session belongs to a different customer or lacks valid session_token.' },
          { status: 403 },
        );
      }
      if (
        (inputPhoneKey && existingPhoneKey && inputPhoneKey !== existingPhoneKey) ||
        (inputNameKey && existingNameKey && inputNameKey !== existingNameKey)
      ) {
        return NextResponse.json(
          { error: 'Session belongs to a different customer.' },
          { status: 403 },
        );
      }
      effectiveCustomerName =
        isValidStrictGuestName(cleanName)
          ? cleanName
          : existingSessName || effectiveCustomerName;
      effectiveCustomerPhone =
        isValidStrictIndianMobile(cleanPhone)
          ? cleanPhone
          : normalizeIndianPhone(existingSessPhone);
    }

    if (resolvedSessionId && existingSessStatus === 'billing_pending') {
      await supabaseAdmin
        .from('table_sessions')
        .update({ status: 'active' })
        .eq('id', resolvedSessionId)
        .eq('status', 'billing_pending');
    }

    // If no session_id was supplied (e.g. customer re-scanned QR), recover an open session
    // matching this exact customer (name + phone) OR auto-detach any other active guest on
    // the table and isolate a fresh session so parallel guests never merge.
    if (!resolvedSessionId) {
      const { data: activeCandidates, error: candidatesErr } = await supabaseAdmin
        .from('table_sessions')
        .select('id, table_number, status, customer_name, customer_phone, guest_session_token_hash, guest_session_token_expires_at')
        .in('status', ['active', 'billing_pending'])
        .eq('table_number', input.table_number)
        .neq('payment_status', 'paid')
        .order('created_at', { ascending: false })
        .limit(50);
      if (candidatesErr) {
        return NextResponse.json({ error: 'Unable to verify open table sessions.' }, { status: 500 });
      }

      const targetPhoneKey = normalizeGuestPhoneKey(effectiveCustomerPhone);
      const targetNameKey = normalizeGuestNameKey(effectiveCustomerName);
      const tokenMatched = (activeCandidates ?? []).find((s) =>
        providedSessionToken &&
        normalizeGuestPhoneKey(s.customer_phone) === targetPhoneKey &&
        normalizeGuestNameKey(s.customer_name) === targetNameKey &&
        verifyGuestSessionToken(providedSessionToken, s.guest_session_token_hash, s.guest_session_token_expires_at),
      );

      if (tokenMatched) {
        const selectedSession = tokenMatched;
        resolvedSessionId = String(selectedSession.id);
        if (selectedSession.status === 'billing_pending') {
          await supabaseAdmin
            .from('table_sessions')
            .update({ status: 'active' })
            .eq('id', resolvedSessionId)
            .eq('status', 'billing_pending');
        }
      } else {
        try {
          await detachConflictingTableSessions(input.table_number);
        } catch (error) {
          console.error('[orders] Could not detach prior table session:', error);
          return NextResponse.json({ error: 'Unable to open a fresh session for this table.' }, { status: 500 });
        }
        const generatedPin = randomInt(1000, 10000);
        const { data: createdSess, error: preCreateErr } = await supabaseAdmin
          .from('table_sessions')
          .insert({
            table_number: input.table_number,
            customer_name: effectiveCustomerName || 'Guest',
            customer_phone: effectiveCustomerPhone || null,
            subtotal: 0,
            total_amount: 0,
            final_payable: 0,
            order_pin: String(generatedPin),
            status: 'active',
            payment_status: 'unpaid',
          })
          .select('id')
          .single();
        if (preCreateErr || !createdSess) {
          return NextResponse.json(
            { error: 'Failed to create isolated table session.' },
            { status: 500 },
          );
        }
        resolvedSessionId = String(createdSess.id);
        preCreatedSessionId = resolvedSessionId;
      }
    }

    if (sanitizedItems.length > 0) {
      const { data, error } = await supabaseAdmin.rpc('place_order_atomic', {
        p_table_number: input.table_number,
        p_session_id: resolvedSessionId,
        p_source: input.source,
        p_customer_name: effectiveCustomerName,
        p_customer_phone: effectiveCustomerPhone,
        p_items: sanitizedItems,
        p_claim_reward: false,
      });

      if (error) {
        await cleanupPreCreatedSession();
        console.error('[orders] place_order_atomic failed:', error);
        return NextResponse.json({ error: 'Failed to place order.' }, { status: 400 });
      }
      orderPayload = (data as Record<string, unknown>) ?? null;
      if (orderPayload?.session_id) {
        resolvedSessionId = String(orderPayload.session_id);
      }
    }
  } else if (sanitizedItems.length > 0) {
    const { data, error } = await supabaseAdmin.rpc('place_order_atomic', {
      p_table_number: input.table_number,
      p_session_id: resolvedSessionId,
      p_source: input.source,
      p_customer_name: effectiveCustomerName,
      p_customer_phone: effectiveCustomerPhone,
      p_items: sanitizedItems,
      p_claim_reward: false,
    });

    if (error) {
      console.error('[orders] place_order_atomic failed:', error);
      return NextResponse.json({ error: 'Failed to place order.' }, { status: 400 });
    }
    orderPayload = (data as Record<string, unknown>) ?? null;
    if (orderPayload?.session_id) {
      resolvedSessionId = String(orderPayload.session_id);
    }
  }

  if (input.df_items.length > 0) {
    const dfIds = Array.from(new Set(input.df_items.map((d) => d.menu_item_id)));
    const { data: dfMenuRows, error: dfMenuErr } = await supabaseAdmin
      .from('df_menu_items')
      .select('id, name, selling_price, price, is_available')
      .in('id', dfIds);

    if (dfMenuErr) {
      await cleanupPreCreatedSession();
      console.error('[orders] df_menu_items lookup failed:', dfMenuErr);
      return NextResponse.json({ error: 'Failed to verify dry-fruit items.' }, { status: 500 });
    }

    const dfMap = new Map(
      (dfMenuRows ?? []).map((row) => [Number(row.id), row]),
    );

    const validatedDfLines = [];
    let dfSubtotal = 0;
    for (const dfInput of input.df_items) {
      const dbRow = dfMap.get(dfInput.menu_item_id);
      if (!dbRow || dbRow.is_available === false) {
        await cleanupPreCreatedSession();
        return NextResponse.json(
          { error: 'One or more counter items are unavailable.' },
          { status: 400 },
        );
      }
      const isComplimentary = false;
      const authPrice = Math.max(
        0,
        Number(dbRow.selling_price ?? dbRow.price ?? 0),
      );
      dfSubtotal += authPrice * dfInput.quantity;
      validatedDfLines.push({
        id: dbRow.id,
        name: String(dbRow.name || 'Counter Item'),
        quantity: dfInput.quantity,
        unitPrice: authPrice,
        isComplimentary,
      });
    }

    if (!resolvedSessionId) {
      const generatedPin = randomInt(1000, 10000);
      const { data: createdSess, error: sessErr } = await supabaseAdmin
        .from('table_sessions')
        .insert({
          table_number: input.table_number,
          customer_name: effectiveCustomerName || 'Guest',
          customer_phone: effectiveCustomerPhone || null,
          subtotal: Number(dfSubtotal.toFixed(2)),
          total_amount: Number(dfSubtotal.toFixed(2)),
          final_payable: Number(dfSubtotal.toFixed(2)),
          order_pin: String(generatedPin),
          status: 'active',
          payment_status: 'unpaid',
        })
        .select()
        .single();
      if (sessErr || !createdSess) {
        return NextResponse.json({ error: 'Failed to create table session.' }, { status: 500 });
      }
      resolvedSessionId = String(createdSess.id);
      orderPayload = orderPayload ?? {
        session_id: resolvedSessionId,
        order_pin: createdSess.order_pin,
      };
    } else if (dfSubtotal > 0) {
      const { data: currSess, error: currSessErr } = await supabaseAdmin
        .from('table_sessions')
        .select('total_amount, subtotal, final_payable, status, payment_status, order_pin')
        .eq('id', resolvedSessionId)
        .maybeSingle();
      if (currSessErr || !currSess) {
        await cleanupPreCreatedSession();
        return NextResponse.json({ error: 'Failed to load table session.' }, { status: 500 });
      }
      if (
        currSess.payment_status === 'paid' ||
        (currSess.status !== 'active' && currSess.status !== 'billing_pending')
      ) {
        await cleanupPreCreatedSession();
        return NextResponse.json(
          { error: 'Cannot add items to a closed or paid session.' },
          { status: 409 },
        );
      }
      const nextAmt = Number(
        (Number(currSess.total_amount ?? 0) + dfSubtotal).toFixed(2),
      );
      const { error: updSessErr } = await supabaseAdmin
        .from('table_sessions')
        .update({
          status: 'active',
          subtotal: nextAmt,
          total_amount: nextAmt,
          final_payable: nextAmt,
        })
        .eq('id', resolvedSessionId);
      if (updSessErr) {
        await cleanupPreCreatedSession();
        return NextResponse.json({ error: 'Failed to update session total.' }, { status: 500 });
      }
      orderPayload = orderPayload ?? {
        session_id: resolvedSessionId,
        order_pin: currSess.order_pin,
      };
    }

    const { error: dfInsErr } = await supabaseAdmin.from('order_items').insert(
      validatedDfLines.map((line) => ({
        session_id: resolvedSessionId,
        menu_item_id: null,
        item_name: line.name,
        quantity: line.quantity,
        unit_price: line.unitPrice,
        is_complimentary: line.isComplimentary,
        cooking_notes: `VaMC Counter Item: [DF] ${line.name}`,
      })),
    );
    if (dfInsErr) {
      await cleanupPreCreatedSession();
      return NextResponse.json({ error: 'Failed to save counter items.' }, { status: 500 });
    }

    await Promise.all(
      validatedDfLines.map((line) =>
        supabaseAdmin.rpc('adjust_inventory_stock', {
          p_table_name: 'df_menu_items',
          p_item_id: Number(line.id),
          p_delta: -line.quantity,
        }),
      ),
    );
  }

  const syncWarnings: string[] = [];
  try {
    await syncTableOccupiedStatus(input.table_number);
  } catch (error) {
    console.error('[orders] Table occupancy refresh failed after order write:', error);
    syncWarnings.push('Table occupancy refresh is pending.');
  }

  const issuedGuestToken = resolvedSessionId && input.source === 'qr' ? createGuestSessionToken() : null;
  const sessionToken = resolvedSessionId
    ? (issuedGuestToken?.token ?? createOwnershipToken('simha', resolvedSessionId, String(input.table_number)))
    : null;
  if (resolvedSessionId && sessionToken && input.source === 'qr') {
    await supabaseAdmin.from('table_sessions').update({
      guest_session_token_hash: hashGuestSessionToken(sessionToken),
      guest_session_token_expires_at: issuedGuestToken?.expiresAt,
    }).eq('id', resolvedSessionId).eq('table_number', input.table_number);
  }

  const safeOrderPayload =
    orderPayload && input.source === 'qr' && typeof orderPayload === 'object'
      ? {
          ...orderPayload,
          ...(typeof orderPayload.customer_phone === 'string'
            ? { customer_phone: maskCustomerPhone(orderPayload.customer_phone) }
            : {}),
        }
      : orderPayload;

  let syncVersion: number | undefined;
  try {
    const syncState = await appendAdminWaiterSyncEvent({
    kind: input.source === 'waiter' ? 'waiter_order_pushed' : 'qr_order_placed',
    tableNumber: input.table_number,
    sessionId: resolvedSessionId ?? undefined,
    orderPin:
      orderPayload?.order_pin !== undefined
        ? String(orderPayload.order_pin)
        : undefined,
    actor: input.source === 'waiter' ? 'Waiter' : 'QR Guest',
    });
    syncVersion = syncState.version;
  } catch (error) {
    console.error('[orders] Portal sync event failed after order write:', error);
    syncWarnings.push('Portal refresh event is pending.');
  }

  const res = NextResponse.json(
    {
      success: true,
      order: safeOrderPayload,
      sessionToken,
      syncVersion,
      ...(syncWarnings.length ? { syncWarnings } : {}),
    },
    { status: 201 },
  );
  res.headers.set('Cache-Control', 'no-store, private');
  return res;
}
