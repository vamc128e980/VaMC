import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp, requireRole } from '@/lib/auth';
import { appendAdminWaiterSyncEvent } from '@/lib/admin-sync-store';
import {
  computeAuthoritativeJoyBoyTotal,
  type JoyBoyOrderRecord,
  type JoyBoyStoreState,
} from '@/lib/joyboy-store';
import {
  doesServeCodeMatch,
  isSameGuestIdentity,
  mergeSummaryItems,
} from '@/lib/order-merge';
import { hasPortalAdminAccess } from '@/lib/portal-request-auth';
import {
  createOwnershipToken,
  getRequiredSignedQrMode,
  verifyOwnershipToken,
  verifyQrTableToken,
} from '@/lib/qr-token';
import { readShopStatus } from '@/lib/shop-status-store';
import {
  readJoyBoyServerState,
  writeJoyBoyServerState,
  type JoyBoyRunningBill,
  type JoyBoyServerState,
} from '@/lib/shop-sync-store';
import {
  isValidStrictGuestName,
  isValidStrictIndianMobile,
  normalizeIndianPhone,
  normalizeStrictGuestName,
} from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function jsonNoStore(
  payload: Record<string, unknown>,
  status = 200,
): NextResponse {
  const res = NextResponse.json(payload, { status });
  res.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private',
  );
  return res;
}

function maskPhone(phone?: string): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return undefined;
  return `******${digits.slice(-4)}`;
}

function redactOrderGuestPhone(guestName: string): string {
  return guestName.replace(/\(\+91\s*\d{6}(\d{4})\)/g, '(******$1)');
}

function isValidBill(raw: unknown): raw is JoyBoyRunningBill {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Partial<JoyBoyRunningBill>;
  return (
    typeof b.billId === 'string' &&
    b.billId.trim().length > 0 &&
    b.billId.trim().length <= 64 &&
    typeof b.tableName === 'string' &&
    b.tableName.trim().length > 0 &&
    b.tableName.trim().length <= 64 &&
    typeof b.itemsSummary === 'string' &&
    typeof b.total === 'number' &&
    Number.isFinite(b.total) &&
    b.total >= 0
  );
}

function isValidOrder(raw: unknown): raw is JoyBoyOrderRecord {
  if (!raw || typeof raw !== 'object') return false;
  const o = raw as Partial<JoyBoyOrderRecord>;
  return (
    typeof o.orderId === 'string' &&
    o.orderId.trim().length > 0 &&
    o.orderId.trim().length <= 64 &&
    typeof o.guestName === 'string' &&
    typeof o.tableOrMode === 'string' &&
    typeof o.itemsSummary === 'string' &&
    typeof o.total === 'number' &&
    Number.isFinite(o.total) &&
    o.total >= 0
  );
}

/**
 * Returns Supabase-backed JoyBoy storefront content, orders, running bills, and ordering availability.
 * Unauthenticated callers receive masked phone metadata and no analytics timestamps.
 */
export async function GET(req: NextRequest) {
  const [state, status, isStaff] = await Promise.all([
    readJoyBoyServerState(),
    readShopStatus(),
    hasPortalAdminAccess(req, 'megamind', true),
  ]);

  if (isStaff) {
    return jsonNoStore({
      ...state,
      orderingEnabled: status.joyboy,
      deepthisOrderingEnabled: status.deepthis,
    });
  }

  return jsonNoStore({
    store: {
      ...state.store,
      orders: [],
    },
    runningBills: [],
    extraHeroItems: state.extraHeroItems,
    aboutExtraBlocks: state.aboutExtraBlocks,
    updatedAt: state.updatedAt,
    orderingEnabled: status.joyboy,
    deepthisOrderingEnabled: status.deepthis,
  });
}

/**
 * Synchronizes customer orders (enforcing JoyBoy toggle ON/OFF, strict guest isolation, multi-order accumulation & server prices)
 * and authenticated Megamind/Waiter updates in Supabase.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string;
      bill?: unknown;
      order?: unknown;
      addedItemsSummary?: string;
      cancelBillId?: string;
      guestName?: string;
      guestPhone?: string;
      billTokens?: string[] | Record<string, string>;
      knownBillIds?: string[];
      billId?: string;
      serveCode?: string;
      verifiedBy?: string;
      store?: Partial<JoyBoyStoreState>;
      runningBills?: JoyBoyRunningBill[];
      extraHeroItems?: JoyBoyServerState['extraHeroItems'];
      aboutExtraBlocks?: JoyBoyServerState['aboutExtraBlocks'];
      orderDateMap?: JoyBoyServerState['orderDateMap'];
      orderTimestamps?: JoyBoyServerState['orderTimestamps'];
    };

    const action = body?.action;

    if (action === 'guest_sync') {
      const ip = getClientIp(req);
      const rate = await checkRateLimit(`joyboy-guest-sync:${ip}`, 90, 300);
      if (!rate.allowed) {
        return jsonNoStore(
          { error: 'Too many requests. Please wait a moment.' },
          429,
        );
      }

      const [state, status] = await Promise.all([
        readJoyBoyServerState(),
        readShopStatus(),
      ]);

      const tokenList = Array.isArray(body.billTokens)
        ? body.billTokens.filter((t): t is string => typeof t === 'string')
        : body.billTokens && typeof body.billTokens === 'object'
          ? Object.values(body.billTokens).filter(
              (t): t is string => typeof t === 'string',
            )
          : [];
      const matchedBills: JoyBoyRunningBill[] = [];
      const billTokensById: Record<string, string> = {};
      const settledBillIds: string[] = [];

      for (const rb of state.runningBills) {
        const ownsByToken = tokenList.some((tok) =>
          verifyOwnershipToken(tok, 'joyboy', rb.billId, rb.tableName),
        );
        if (rb.status === 'paid') {
          if (ownsByToken) {
            settledBillIds.push(rb.billId);
          }
          continue;
        }

        if (ownsByToken) {
          matchedBills.push({
            ...rb,
            guestPhone: maskPhone(rb.guestPhone),
          });
          billTokensById[rb.billId] = createOwnershipToken(
            'joyboy',
            rb.billId,
            rb.tableName,
          );
        }
      }

      for (const ord of state.store.orders) {
        const isPaid =
          String(ord.status || '').toLowerCase() === 'paid' ||
          ord.itemsSummary.includes('[PAID]');
        if (
          isPaid &&
          tokenList.some((tok) => verifyOwnershipToken(tok, 'joyboy', ord.orderId, ord.tableOrMode)) &&
          !settledBillIds.includes(ord.orderId)
        ) {
          settledBillIds.push(ord.orderId);
        }
      }

      const matchedIdsSet = new Set(matchedBills.map((mb) => mb.billId));
      const matchedRedactedOrders = state.store.orders
        .filter((o) => matchedIdsSet.has(o.orderId))
        .map((o) => ({
          ...o,
          guestName: redactOrderGuestPhone(o.guestName),
        }));

      return jsonNoStore({
        store: {
          ...state.store,
          orders: matchedRedactedOrders,
        },
        runningBills: matchedBills,
        billTokensById,
        settledBillIds,
        extraHeroItems: state.extraHeroItems,
        aboutExtraBlocks: state.aboutExtraBlocks,
        updatedAt: state.updatedAt,
        orderingEnabled: status.joyboy,
        deepthisOrderingEnabled: status.deepthis,
      });
    }

    if (action === 'verify_waiter_order') {
      const isStaff = await hasPortalAdminAccess(req, 'megamind', true);
      const roleCheck = isStaff ? null : await requireRole(req, ['admin', 'waiter']);
      if (!isStaff && roleCheck && roleCheck.ok === false) {
        return jsonNoStore({ error: 'Unauthorized' }, 401);
      }

      const targetId = String(body.billId || '').trim();
      if (!targetId) {
        return jsonNoStore({ error: 'billId is required.' }, 400);
      }

      let notFound = false;
      let alreadyPaid = false;
      let codeMismatch = false;
      let verifiedBill: JoyBoyRunningBill | null = null;
      const verifiedAt = new Date().toISOString();
      const actorName =
        String(body.verifiedBy || '').trim().slice(0, 64) ||
        (roleCheck && roleCheck.ok ? roleCheck.session.name : 'Waiter');

      const nextState = await writeJoyBoyServerState((prev) => {
        const existingBill = prev.runningBills.find((b) => b.billId === targetId);
        const existingOrder = prev.store.orders.find((o) => o.orderId === targetId);
        if (!existingBill && !existingOrder) {
          notFound = true;
          return prev;
        }
        if (
          existingBill?.status === 'paid' ||
          String(existingOrder?.status || '').toLowerCase() === 'paid' ||
          existingOrder?.itemsSummary.includes('[PAID]')
        ) {
          alreadyPaid = true;
          return prev;
        }

        const expectedCode =
          existingBill?.serveCode ||
          (existingOrder?.itemsSummary.match(/\[Code\s+([^\]]+)\]/i)?.[1] ?? '');

        if (
          typeof body.serveCode === 'string' &&
          body.serveCode.trim() &&
          !doesServeCodeMatch(expectedCode, body.serveCode)
        ) {
          codeMismatch = true;
          return prev;
        }

        const rawItems =
          existingBill?.itemsSummary ||
          String(existingOrder?.itemsSummary || '')
            .replace(/\[PAID\]\s*/gi, '')
            .replace(/\[Code\s+[^\]]+\]\s*/gi, '')
            .trim();

        const authTotal = computeAuthoritativeJoyBoyTotal(rawItems, prev.store.menu);
        const resolvedTotal =
          authTotal !== null && authTotal > 0
            ? authTotal
            : Number(existingBill?.total ?? existingOrder?.total ?? 0);

        const nextBillRecord: JoyBoyRunningBill = existingBill
          ? {
              ...existingBill,
              total: resolvedTotal,
              served: true,
              routedTo: 'Megamind',
              verifiedByWaiter: actorName,
              verifiedAt,
              verifiedSummary: rawItems,
              verifiedTotal: resolvedTotal,
            }
          : {
              billId: targetId,
              serveCode: expectedCode || 'SRV-0000',
              guestName: existingOrder?.guestName || 'Guest',
              tableName: existingOrder?.tableOrMode || 'Counter',
              itemsSummary: rawItems,
              total: resolvedTotal,
              time: existingOrder?.time || '',
              status: 'running',
              served: true,
              routedTo: 'Megamind',
              verifiedByWaiter: actorName,
              verifiedAt,
              verifiedSummary: rawItems,
              verifiedTotal: resolvedTotal,
            };

        verifiedBill = nextBillRecord;

        const nextRunningBills = existingBill
          ? prev.runningBills.map((b) => (b.billId === targetId ? nextBillRecord : b))
          : [nextBillRecord, ...prev.runningBills];

        const nextOrders = prev.store.orders.map((o) =>
          o.orderId === targetId
            ? {
                ...o,
                total: resolvedTotal,
                status: 'served' as const,
              }
            : o,
        );

        return {
          ...prev,
          runningBills: nextRunningBills,
          store: {
            ...prev.store,
            orders: nextOrders,
            updatedAt: verifiedAt,
          },
        };
      });

      if (notFound) {
        return jsonNoStore({ error: 'Running order not found.' }, 404);
      }
      if (alreadyPaid) {
        return jsonNoStore({ error: 'Paid order cannot be verified.' }, 409);
      }
      if (codeMismatch) {
        return jsonNoStore({ error: 'Waiter verification code does not match.' }, 400);
      }

      const confirmedBill = verifiedBill as JoyBoyRunningBill | null;
      await appendAdminWaiterSyncEvent({
        kind: 'joyboy_order_verified',
        tableNumber: 0,
        orderPin: confirmedBill?.serveCode,
        actor: actorName,
        summary: `Verified JoyBoy ${targetId} (${confirmedBill?.tableName || 'Table'})`,
      }).catch(() => null);

      return jsonNoStore({
        success: true,
        bill: verifiedBill,
        store: nextState.store,
        runningBills: nextState.runningBills,
        updatedAt: nextState.updatedAt,
      });
    }

    if (
      action === 'place_order' ||
      action === 'adjust_bill' ||
      action === 'cancel_bill'
    ) {
      const ip = getClientIp(req);
      const rate = await checkRateLimit(`joyboy-order:${ip}`, 45, 300);
      if (!rate.allowed) {
        return jsonNoStore(
          { error: 'Too many requests. Please wait a moment.' },
          429,
        );
      }

      const [status, currentState] = await Promise.all([
        readShopStatus(),
        readJoyBoyServerState(),
      ]);
      if (!status.joyboy) {
        return jsonNoStore(
          { error: 'JoyBoy ordering is currently Not Available.' },
          403,
        );
      }

      const isStaffCaller = await hasPortalAdminAccess(req, 'megamind', true);
      const billToken =
        typeof (body as { billToken?: unknown }).billToken === 'string'
          ? String((body as { billToken?: unknown }).billToken)
          : undefined;

      if (action === 'cancel_bill') {
        const billId = String(body.cancelBillId || '').trim();
        if (!billId) {
          return jsonNoStore({ error: 'cancelBillId is required' }, 400);
        }
        const existingBill = currentState.runningBills.find(
          (b) => b.billId === billId,
        );
        const existingOrder = currentState.store.orders.find(
          (o) => o.orderId === billId,
        );
        if (!isStaffCaller && !existingBill && !existingOrder) {
          return jsonNoStore({ error: 'Order not found.' }, 404);
        }
        if (
          !isStaffCaller &&
          !verifyOwnershipToken(billToken, 'joyboy', billId, existingBill?.tableName)
        ) {
          return jsonNoStore({ error: 'Unauthorized bill cancellation.' }, 403);
        }
        let cancelConflict = false;
        const next = await writeJoyBoyServerState((prev) => {
          const latestBill = prev.runningBills.find((b) => b.billId === billId);
          const latestOrder = prev.store.orders.find(
            (o) => o.orderId === billId,
          );
          if (
            latestBill?.served ||
            latestBill?.status === 'paid' ||
            latestOrder?.status === 'served' ||
            String(latestOrder?.status || '').toLowerCase() === 'paid'
          ) {
            cancelConflict = true;
            return prev;
          }
          return {
            ...prev,
            runningBills: prev.runningBills.filter((b) => b.billId !== billId),
            store: {
              ...prev.store,
              orders: prev.store.orders.filter((o) => o.orderId !== billId),
              updatedAt: new Date().toISOString(),
            },
          };
        });
        if (cancelConflict) {
          return jsonNoStore(
            { error: 'Served or settled orders cannot be cancelled.' },
            409,
          );
        }
        return jsonNoStore({
          store: isStaffCaller
            ? next.store
            : {
                ...next.store,
                orders: [],
              },
          runningBills: isStaffCaller ? next.runningBills : [],
          updatedAt: next.updatedAt,
          orderingEnabled: status.joyboy,
        });
      }

      if (!isValidBill(body.bill) || !isValidOrder(body.order)) {
        return jsonNoStore({ error: 'Invalid order payload' }, 400);
      }
      const bill = body.bill;
      const order = body.order;

      const qrToken =
        typeof (body as { qrToken?: unknown }).qrToken === 'string'
          ? String((body as { qrToken?: unknown }).qrToken)
          : undefined;
      if (
        !isStaffCaller &&
        (qrToken || getRequiredSignedQrMode()) &&
        !verifyQrTableToken('joyboy', bill.tableName, qrToken)
      ) {
        return jsonNoStore({ error: 'Invalid QR table signature.' }, 403);
      }

      const cleanGuestNameInput = normalizeStrictGuestName(bill.guestName);
      const cleanGuestPhoneInput = normalizeIndianPhone(bill.guestPhone);
      if (
        !isStaffCaller &&
        (!isValidStrictGuestName(cleanGuestNameInput) ||
          !isValidStrictIndianMobile(cleanGuestPhoneInput))
      ) {
        return jsonNoStore(
          {
            error:
              'Valid Guest Name and 10-digit Indian mobile number (+91) are required.',
          },
          400,
        );
      }

      const byBillId = currentState.runningBills.find(
        (b) => b.billId === bill.billId,
      );
      const bySameIdentity =
        action === 'place_order'
          ? currentState.runningBills.find(
              (b) =>
                b.status === 'running' &&
                isSameGuestIdentity(b, cleanGuestNameInput, cleanGuestPhoneInput),
            )
          : undefined;
      const existingBill = byBillId || bySameIdentity;

      if (action === 'adjust_bill' && !existingBill) {
        return jsonNoStore({ error: 'Bill not found.' }, 404);
      }

      if (existingBill && !isStaffCaller) {
        const ownsByToken = verifyOwnershipToken(
          billToken,
          'joyboy',
          existingBill.billId,
          existingBill.tableName,
        );
        if (!ownsByToken) {
          return jsonNoStore({ error: 'Unauthorized bill modification.' }, 403);
        }
      }

      if (existingBill && existingBill.status === 'paid') {
        return jsonNoStore(
          { error: 'Settled orders cannot be modified.' },
          409,
        );
      }

      if (
        action === 'adjust_bill' &&
        existingBill &&
        (existingBill.served || existingBill.verifiedSummary)
      ) {
        return jsonNoStore(
          { error: 'Verified orders cannot be modified.' },
          409,
        );
      }

      const incomingAdded =
        typeof body.addedItemsSummary === 'string'
          ? body.addedItemsSummary.trim()
          : '';
      const resolvedItemsSummary =
        action === 'place_order' && existingBill
          ? incomingAdded
            ? mergeSummaryItems(existingBill.itemsSummary, incomingAdded)
            : byBillId && !existingBill.served
            ? bill.itemsSummary.trim()
            : mergeSummaryItems(existingBill.itemsSummary, bill.itemsSummary)
          : bill.itemsSummary.trim();

      const verifiedTotal = computeAuthoritativeJoyBoyTotal(
        resolvedItemsSummary,
        currentState.store.menu,
      );
      if (verifiedTotal === null || verifiedTotal <= 0) {
        return jsonNoStore(
          { error: 'One or more menu items are unavailable or invalid.' },
          400,
        );
      }

      const generatedServeCode = `SRV-${crypto.randomInt(1000, 10000)}`;
      const resolvedBillId = existingBill ? existingBill.billId : bill.billId.trim();
      const cleanServeCode =
        existingBill && !existingBill.served && existingBill.serveCode
          ? existingBill.serveCode
          : isStaffCaller && String(bill.serveCode || '').trim()
          ? String(bill.serveCode).trim()
          : generatedServeCode;

      const resolvedName =
        cleanGuestNameInput ||
        existingBill?.guestName ||
        String(bill.guestName || 'Guest').trim().slice(0, 80);
      const resolvedPhone =
        cleanGuestPhoneInput || existingBill?.guestPhone || undefined;
      const resolvedTable = existingBill?.tableName || bill.tableName.trim();

      const cleanBill: JoyBoyRunningBill = {
        billId: resolvedBillId,
        serveCode: cleanServeCode,
        guestName: resolvedName,
        guestPhone: resolvedPhone,
        tableName: resolvedTable,
        itemsSummary: resolvedItemsSummary,
        total: verifiedTotal,
        time: String(bill.time || '').trim(),
        verifiedSummary: existingBill?.served
          ? existingBill.verifiedSummary || existingBill.itemsSummary
          : existingBill?.verifiedSummary,
        verifiedTotal: existingBill?.served
          ? existingBill.verifiedTotal ?? existingBill.total
          : existingBill?.verifiedTotal,
        status: 'running',
        served: isStaffCaller && bill.served === true ? true : false,
      };
      const cleanOrder: JoyBoyOrderRecord = {
        orderId: cleanBill.billId,
        guestName: resolvedPhone
          ? `${resolvedName} (+91 ${resolvedPhone})`
          : String(order.guestName || resolvedName).trim().slice(0, 120),
        tableOrMode: cleanBill.tableName,
        itemsSummary: cleanServeCode
          ? `[Code ${cleanServeCode}] ${cleanBill.itemsSummary}`
          : cleanBill.itemsSummary,
        total: verifiedTotal,
        time: cleanBill.time,
        status: cleanBill.served ? 'served' : 'preparing',
      };

      let modifyConflict = false;
      const next = await writeJoyBoyServerState((prev) => {
        const latestBill = prev.runningBills.find(
          (b) => b.billId === cleanBill.billId,
        );
        const latestOrder = prev.store.orders.find(
          (o) => o.orderId === cleanOrder.orderId,
        );
        if (
          latestBill?.status === 'paid' ||
          String(latestOrder?.status || '').toLowerCase() === 'paid' ||
          (action === 'adjust_bill' &&
            (latestBill?.served || latestBill?.verifiedSummary || latestOrder?.status === 'served'))
        ) {
          modifyConflict = true;
          return prev;
        }
        const nextBills = latestBill
          ? prev.runningBills.map((b) =>
              b.billId === cleanBill.billId ? cleanBill : b,
            )
          : [cleanBill, ...prev.runningBills];
        const nextOrders = latestOrder
          ? prev.store.orders.map((o) =>
              o.orderId === cleanOrder.orderId ? cleanOrder : o,
            )
          : [cleanOrder, ...prev.store.orders];
        return {
          ...prev,
          runningBills: nextBills,
          store: {
            ...prev.store,
            orders: nextOrders,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      if (modifyConflict) {
        return jsonNoStore(
          { error: 'Verified or settled orders cannot be modified.' },
          409,
        );
      }
      const issuedBillToken = createOwnershipToken(
        'joyboy',
        cleanBill.billId,
        cleanBill.tableName,
      );

      if (action === 'place_order') {
        await appendAdminWaiterSyncEvent({
          kind: isStaffCaller ? 'waiter_order_pushed' : 'qr_order_placed',
          tableNumber: 0,
          orderPin: cleanBill.serveCode,
          actor: cleanBill.guestName || 'Guest',
          summary: `JoyBoy ${cleanBill.billId} (${cleanBill.tableName}) • ₹${cleanBill.total}`,
        }).catch(() => null);
      }

      const maskedOwnBill: JoyBoyRunningBill = {
        ...cleanBill,
        guestPhone: maskPhone(cleanBill.guestPhone),
      };

      return jsonNoStore({
        store: isStaffCaller
          ? next.store
          : {
              ...next.store,
              orders: [],
            },
        runningBills: isStaffCaller ? next.runningBills : [maskedOwnBill],
        bill: maskedOwnBill,
        billId: cleanBill.billId,
        updatedAt: next.updatedAt,
        orderingEnabled: status.joyboy,
        billToken: issuedBillToken,
        serveCode: cleanBill.serveCode,
      });
    }

    if (action === 'catalog_update' || action === 'orders_update') {
      const isCatalogManager = await hasPortalAdminAccess(
        req,
        'megamind',
        false,
      );
      const isStaff =
        isCatalogManager ||
        (action === 'orders_update' &&
          (await hasPortalAdminAccess(req, 'megamind', true)));

      if (!isStaff) {
        return jsonNoStore({ error: 'Unauthorized' }, 401);
      }

      const [next, status] = await Promise.all([
        writeJoyBoyServerState((prev) => ({
          ...prev,
          store: body.store
            ? {
                ...prev.store,
                hero:
                  isCatalogManager && body.store.hero
                    ? { ...prev.store.hero, ...body.store.hero }
                    : prev.store.hero,
                about:
                  isCatalogManager && body.store.about
                    ? { ...prev.store.about, ...body.store.about }
                    : prev.store.about,
                promos:
                  isCatalogManager && Array.isArray(body.store.promos)
                    ? body.store.promos
                    : prev.store.promos,
                categories:
                  isCatalogManager && Array.isArray(body.store.categories)
                    ? body.store.categories
                        .filter(
                          (c): c is { id: string; label: string } =>
                            Boolean(c) &&
                            typeof c.id === 'string' &&
                            c.id.trim().length > 0 &&
                            typeof c.label === 'string' &&
                            c.label.trim().length > 0,
                        )
                        .map((c) => ({
                          id: c.id.trim().toLowerCase().slice(0, 48),
                          label: c.label.trim().slice(0, 64),
                        }))
                    : prev.store.categories,
                menu:
                  isCatalogManager && Array.isArray(body.store.menu)
                    ? body.store.menu
                    : prev.store.menu,
                orders: Array.isArray(body.store.orders)
                  ? body.store.orders.filter(isValidOrder).map((o) =>
                      String(o.status).toLowerCase() === 'paid' ||
                      o.itemsSummary.includes('[PAID]')
                        ? {
                            ...o,
                            guestName:
                              o.guestName
                                .replace(/\(\+?91\s*\d+\)/g, '')
                                .replace(/\+?91[\s-]*\d{10}/g, '')
                                .replace(/\b[6-9]\d{9}\b/g, '')
                                .trim() || 'Guest',
                          }
                        : o,
                    )
                  : prev.store.orders,
                updatedAt: new Date().toISOString(),
              }
            : prev.store,
          runningBills: Array.isArray(body.runningBills)
            ? (() => {
                const incoming = body.runningBills.filter(isValidBill);
                const mergedMap = new Map<string, JoyBoyRunningBill>();
                for (const b of prev.runningBills) {
                  mergedMap.set(b.billId, b);
                }
                for (const rawBill of incoming) {
                  const existing = mergedMap.get(rawBill.billId);
                  if (existing?.status === 'paid' && rawBill.status === 'running' && !isCatalogManager) {
                    continue;
                  }
                  const sanitized: JoyBoyRunningBill =
                    rawBill.status === 'paid'
                      ? (() => {
                          const { guestPhone: _omitPhone, ...restBill } = rawBill;
                          void _omitPhone;
                          return {
                            ...restBill,
                            guestName:
                              String(rawBill.guestName || existing?.guestName || 'Guest')
                                .replace(/\(\+?91\s*\d+\)/g, '')
                                .replace(/\+?91[\s-]*\d{10}/g, '')
                                .replace(/\b[6-9]\d{9}\b/g, '')
                                .trim() || 'Guest',
                          };
                        })()
                      : rawBill;
                  mergedMap.set(rawBill.billId, sanitized);
                }
                return Array.from(mergedMap.values());
              })()
            : prev.runningBills,
          extraHeroItems:
            isCatalogManager && Array.isArray(body.extraHeroItems)
              ? body.extraHeroItems
              : prev.extraHeroItems,
          aboutExtraBlocks:
            isCatalogManager && Array.isArray(body.aboutExtraBlocks)
              ? body.aboutExtraBlocks
              : prev.aboutExtraBlocks,
          orderDateMap:
            isCatalogManager &&
            body.orderDateMap &&
            typeof body.orderDateMap === 'object'
              ? body.orderDateMap
              : prev.orderDateMap,
          orderTimestamps:
            isCatalogManager &&
            body.orderTimestamps &&
            typeof body.orderTimestamps === 'object'
              ? body.orderTimestamps
              : prev.orderTimestamps,
        })),
        readShopStatus(),
      ]);

      return jsonNoStore({
        ...next,
        orderingEnabled: status.joyboy,
      });
    }

    return jsonNoStore({ error: 'Unsupported sync action' }, 400);
  } catch {
    return jsonNoStore({ error: 'Invalid request body' }, 400);
  }
}
