import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp, requireRole } from '@/lib/auth';
import { appendAdminWaiterSyncEvent } from '@/lib/admin-sync-store';
import {
  doesServeCodeMatch,
  isSameGuestIdentity,
  mergeSummaryItems,
  normalizeGuestNameKey,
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
  readDeepthisServerState,
  writeDeepthisServerState,
  type DeepthisHeroConfig,
  type DeepthisRunningBill,
  type DeepthisServerState,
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

function computeAuthoritativeDeepthisTotal(
  itemsSummary: string,
  menuItems: DeepthisServerState['menuItems'],
): number | null {
  const parts = itemsSummary
    .split(/,\s*(?=\d+[x×]\s)/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  let total = 0;
  for (const part of parts) {
    const match = part.match(/^(\d+)[x×]\s+(.*)$/i);
    if (!match) return null;
    const qty = Math.max(1, Number(match[1]) || 1);
    const rest = match[2].replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
    const dish = menuItems.find(
      (m) => m.name.trim().toLowerCase() === rest && m.isAvailable !== false,
    );
    if (!dish) return null;
    total += Number(dish.price || 0) * qty;
  }
  return Math.round(total);
}

function isValidBillRecord(raw: unknown): raw is DeepthisRunningBill {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Partial<DeepthisRunningBill>;
  return (
    typeof b.billId === 'string' &&
    b.billId.trim().length > 0 &&
    b.billId.trim().length <= 64 &&
    typeof b.tableName === 'string' &&
    b.tableName.trim().length > 0 &&
    b.tableName.trim().length <= 64 &&
    typeof b.itemsSummary === 'string' &&
    b.itemsSummary.trim().length > 0 &&
    typeof b.total === 'number' &&
    Number.isFinite(b.total) &&
    b.total >= 0
  );
}

/**
 * Returns the latest Supabase-backed Deepthi's catalog, hero config, running bills, and ordering status.
 * Unauthenticated callers receive masked phone numbers and no sales history.
 */
export async function GET(req: NextRequest) {
  const [state, status, isStaff] = await Promise.all([
    readDeepthisServerState(),
    readShopStatus(),
    hasPortalAdminAccess(req, 'mastermind', true),
  ]);

  if (isStaff) {
    return jsonNoStore({
      ...state,
      orderingEnabled: status.deepthis,
      joyboyOrderingEnabled: status.joyboy,
    });
  }

  return jsonNoStore({
    categories: state.categories,
    menuItems: state.menuItems,
    promos: state.promos,
    heroBanners: state.heroBanners,
    heroConfig: state.heroConfig,
    runningBills: [],
    updatedAt: state.updatedAt,
    orderingEnabled: status.deepthis,
    joyboyOrderingEnabled: status.joyboy,
  });
}

/**
 * Synchronizes customer bills (enforcing ordering ON/OFF, customer isolation, multi-order accumulation & server pricing)
 * and authenticated Mastermind/Waiter updates in Supabase.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string;
      bill?: unknown;
      addedItemsSummary?: string;
      removeBillId?: string;
      guestName?: string;
      guestPhone?: string;
      billTokens?: string[] | Record<string, string>;
      knownBillIds?: string[];
      billId?: string;
      serveCode?: string;
      verifiedBy?: string;
      categories?: DeepthisServerState['categories'];
      menuItems?: DeepthisServerState['menuItems'];
      promos?: DeepthisServerState['promos'];
      heroBanners?: DeepthisServerState['heroBanners'];
      heroConfig?: Partial<DeepthisHeroConfig>;
      runningBills?: DeepthisRunningBill[];
      salesHistory?: DeepthisServerState['salesHistory'];
    };

    const action = body?.action;

    if (action === 'guest_sync') {
      const ip = getClientIp(req);
      const rate = await checkRateLimit(`deepthis-guest-sync:${ip}`, 90, 300);
      if (!rate.allowed) {
        return jsonNoStore(
          { error: 'Too many requests. Please wait a moment.' },
          429,
        );
      }

      const [state, status] = await Promise.all([
        readDeepthisServerState(),
        readShopStatus(),
      ]);

      const tokenList = Array.isArray(body.billTokens)
        ? body.billTokens.filter((t): t is string => typeof t === 'string')
        : body.billTokens && typeof body.billTokens === 'object'
          ? Object.values(body.billTokens).filter(
              (t): t is string => typeof t === 'string',
            )
          : [];
      const matchedBills: DeepthisRunningBill[] = [];
      const billTokensById: Record<string, string> = {};
      const settledBillIds: string[] = [];

      for (const b of state.runningBills) {
        const ownsByToken = tokenList.some((tok) =>
          verifyOwnershipToken(tok, 'deepthis', b.billId, b.tableName),
        );
        if (b.status === 'paid') {
          if (ownsByToken) {
            settledBillIds.push(b.billId);
          }
          continue;
        }

        if (ownsByToken) {
          matchedBills.push({
            ...b,
            guestPhone: maskPhone(b.guestPhone),
          });
          billTokensById[b.billId] = createOwnershipToken(
            'deepthis',
            b.billId,
            b.tableName,
          );
        }
      }

      return jsonNoStore({
        categories: state.categories,
        menuItems: state.menuItems,
        promos: state.promos,
        heroBanners: state.heroBanners,
        heroConfig: state.heroConfig,
        runningBills: matchedBills,
        billTokensById,
        settledBillIds,
        updatedAt: state.updatedAt,
        orderingEnabled: status.deepthis,
        joyboyOrderingEnabled: status.joyboy,
      });
    }

    if (action === 'verify_waiter_order') {
      const isStaff = await hasPortalAdminAccess(req, 'mastermind', true);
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
      let verifiedBill: DeepthisRunningBill | null = null;
      const verifiedAt = new Date().toISOString();
      const actorName =
        String(body.verifiedBy || '').trim().slice(0, 64) ||
        (roleCheck && roleCheck.ok ? roleCheck.session.name : 'Waiter');

      const nextState = await writeDeepthisServerState((prev) => {
        const existing = prev.runningBills.find((b) => b.billId === targetId);
        if (!existing) {
          notFound = true;
          return prev;
        }
        if (existing.status === 'paid') {
          alreadyPaid = true;
          return prev;
        }
        if (
          typeof body.serveCode === 'string' &&
          body.serveCode.trim() &&
          !doesServeCodeMatch(existing.serveCode, body.serveCode)
        ) {
          codeMismatch = true;
          return prev;
        }

        const authTotal = computeAuthoritativeDeepthisTotal(
          existing.itemsSummary,
          prev.menuItems,
        );
        const resolvedTotal =
          authTotal !== null && authTotal > 0 ? authTotal : Number(existing.total || 0);

        verifiedBill = {
          ...existing,
          total: resolvedTotal,
          served: true,
          routedTo: 'Mastermind',
          verifiedByWaiter: actorName,
          verifiedAt,
          verifiedSummary: existing.itemsSummary,
          verifiedTotal: resolvedTotal,
        };

        return {
          ...prev,
          runningBills: prev.runningBills.map((b) =>
            b.billId === targetId ? verifiedBill! : b,
          ),
        };
      });

      if (notFound) {
        return jsonNoStore({ error: 'Running bill not found.' }, 404);
      }
      if (alreadyPaid) {
        return jsonNoStore({ error: 'Paid bill cannot be verified.' }, 409);
      }
      if (codeMismatch) {
        return jsonNoStore({ error: 'Verification code does not match.' }, 400);
      }

      const confirmedBill = verifiedBill as DeepthisRunningBill | null;
      await appendAdminWaiterSyncEvent({
        kind: 'deepthis_order_verified',
        tableNumber: 0,
        orderPin: confirmedBill?.serveCode,
        actor: actorName,
        summary: `Verified Deepthi's ${targetId} (${confirmedBill?.tableName || 'Table'})`,
      }).catch(() => null);

      return jsonNoStore({
        success: true,
        bill: verifiedBill,
        runningBills: nextState.runningBills,
        updatedAt: nextState.updatedAt,
      });
    }

    if (action === 'place_order' || action === 'adjust_bill') {
      const ip = getClientIp(req);
      const rate = await checkRateLimit(`deepthis-order:${ip}`, 45, 300);
      if (!rate.allowed) {
        return jsonNoStore(
          { error: 'Too many requests. Please wait a moment.' },
          429,
        );
      }

      const [status, currentState] = await Promise.all([
        readShopStatus(),
        readDeepthisServerState(),
      ]);
      if (!status.deepthis) {
        return jsonNoStore(
          { error: "Deepthi's ordering is currently Not Available." },
          403,
        );
      }

      const isStaffCaller = await hasPortalAdminAccess(req, 'mastermind', true);

      if (typeof body.removeBillId === 'string' && body.removeBillId.trim()) {
        const targetId = body.removeBillId.trim();
        const existing = currentState.runningBills.find(
          (b) => b.billId === targetId,
        );
        if (!isStaffCaller && !existing) {
          return jsonNoStore({ error: 'Bill not found.' }, 404);
        }
        const ownerToken =
          typeof (body as { billToken?: unknown }).billToken === 'string'
            ? String((body as { billToken?: unknown }).billToken)
            : undefined;
        if (
          !isStaffCaller &&
          !verifyOwnershipToken(ownerToken, 'deepthis', targetId, existing?.tableName)
        ) {
          return jsonNoStore(
            { error: 'Unauthorized bill cancellation.' },
            403,
          );
        }
        let cancelConflict = false;
        const next = await writeDeepthisServerState((prev) => {
          const latest = prev.runningBills.find((b) => b.billId === targetId);
          if (latest && (latest.served || latest.status === 'paid')) {
            cancelConflict = true;
            return prev;
          }
          return {
            ...prev,
            runningBills: prev.runningBills.filter((b) => b.billId !== targetId),
          };
        });
        if (cancelConflict) {
          return jsonNoStore(
            { error: 'Served or settled bills cannot be cancelled.' },
            409,
          );
        }
        return jsonNoStore({
          categories: next.categories,
          menuItems: next.menuItems,
          promos: next.promos,
          heroBanners: next.heroBanners,
          heroConfig: next.heroConfig,
          runningBills: isStaffCaller ? next.runningBills : [],
          updatedAt: next.updatedAt,
          orderingEnabled: status.deepthis,
        });
      }

      if (!isValidBillRecord(body.bill)) {
        return jsonNoStore({ error: 'Invalid bill payload' }, 400);
      }
      const bill = body.bill;

      const qrToken =
        typeof (body as { qrToken?: unknown }).qrToken === 'string'
          ? String((body as { qrToken?: unknown }).qrToken)
          : undefined;
      if (
        !isStaffCaller &&
        (qrToken || getRequiredSignedQrMode()) &&
        !verifyQrTableToken('deepthis', bill.tableName, qrToken)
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

      const ownerToken =
        typeof (body as { billToken?: unknown }).billToken === 'string'
          ? String((body as { billToken?: unknown }).billToken)
          : undefined;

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
      const existing = byBillId || bySameIdentity;

      if (action === 'adjust_bill' && !existing) {
        return jsonNoStore({ error: 'Bill not found.' }, 404);
      }

      if (existing && !isStaffCaller) {
        const ownsByToken = verifyOwnershipToken(
          ownerToken,
          'deepthis',
          existing.billId,
          existing.tableName,
        );
        if (!ownsByToken) {
          return jsonNoStore(
            { error: 'Unauthorized bill modification.' },
            403,
          );
        }
      }

      if (existing && existing.status === 'paid') {
        return jsonNoStore(
          { error: 'Settled bills cannot be modified.' },
          409,
        );
      }

      if (action === 'adjust_bill' && existing && (existing.served || existing.verifiedSummary)) {
        return jsonNoStore(
          { error: 'Verified items cannot be modified.' },
          409,
        );
      }

      const incomingAdded =
        typeof body.addedItemsSummary === 'string'
          ? body.addedItemsSummary.trim()
          : '';
      const resolvedItemsSummary =
        action === 'place_order' && existing
          ? incomingAdded
            ? mergeSummaryItems(existing.itemsSummary, incomingAdded)
            : byBillId && !existing.served
            ? bill.itemsSummary.trim()
            : mergeSummaryItems(existing.itemsSummary, bill.itemsSummary)
          : bill.itemsSummary.trim();

      const verifiedTotal = computeAuthoritativeDeepthisTotal(
        resolvedItemsSummary,
        currentState.menuItems,
      );
      if (verifiedTotal === null || verifiedTotal <= 0) {
        return jsonNoStore(
          { error: 'One or more menu items are unavailable or invalid.' },
          400,
        );
      }

      const generatedCode = `SRV-${crypto.randomInt(1000, 10000)}`;
      const resolvedBillId = existing ? existing.billId : bill.billId.trim();
      const resolvedServeCode =
        existing && !existing.served && existing.serveCode
          ? existing.serveCode
          : isStaffCaller && String(bill.serveCode || '').trim()
          ? String(bill.serveCode).trim()
          : generatedCode;

      const cleanBill: DeepthisRunningBill = {
        billId: resolvedBillId,
        serveCode: resolvedServeCode,
        guestName:
          cleanGuestNameInput ||
          existing?.guestName ||
          String(bill.guestName || 'Guest').trim().slice(0, 80),
        guestPhone:
          cleanGuestPhoneInput || existing?.guestPhone || undefined,
        tableName: existing?.tableName || bill.tableName.trim(),
        itemsSummary: resolvedItemsSummary,
        total: verifiedTotal,
        time: String(bill.time || '').trim(),
        dateKey: bill.dateKey || existing?.dateKey,
        verifiedSummary: existing?.served
          ? existing.verifiedSummary || existing.itemsSummary
          : existing?.verifiedSummary,
        verifiedTotal: existing?.served
          ? existing.verifiedTotal ?? existing.total
          : existing?.verifiedTotal,
        status: 'running',
        served: false,
      };

      let modifyConflict = false;
      const next = await writeDeepthisServerState((prev) => {
        const latest = prev.runningBills.find(
          (b) => b.billId === cleanBill.billId,
        );
        if (
          latest &&
          (latest.status === 'paid' ||
            (action === 'adjust_bill' && (latest.served || latest.verifiedSummary)))
        ) {
          modifyConflict = true;
          return prev;
        }
        const nextBills = latest
          ? prev.runningBills.map((b) =>
              b.billId === cleanBill.billId ? cleanBill : b,
            )
          : [cleanBill, ...prev.runningBills];
        return { ...prev, runningBills: nextBills };
      });
      if (modifyConflict) {
        return jsonNoStore(
          { error: 'Verified or settled bills cannot be modified.' },
          409,
        );
      }
      const issuedBillToken = createOwnershipToken(
        'deepthis',
        cleanBill.billId,
        cleanBill.tableName,
      );

      if (action === 'place_order') {
        await appendAdminWaiterSyncEvent({
          kind: isStaffCaller ? 'waiter_order_pushed' : 'qr_order_placed',
          tableNumber: 0,
          orderPin: cleanBill.serveCode,
          actor:
            cleanBill.guestName ||
            normalizeGuestNameKey(bill.guestName) ||
            'Guest',
          summary: `Deepthi's ${cleanBill.billId} (${cleanBill.tableName}) • ₹${cleanBill.total}`,
        }).catch(() => null);
      }

      const maskedOwnBill: DeepthisRunningBill = {
        ...cleanBill,
        guestPhone: maskPhone(cleanBill.guestPhone),
      };

      return jsonNoStore({
        categories: next.categories,
        menuItems: next.menuItems,
        promos: next.promos,
        heroBanners: next.heroBanners,
        heroConfig: next.heroConfig,
        runningBills: isStaffCaller ? next.runningBills : [maskedOwnBill],
        bill: maskedOwnBill,
        billId: cleanBill.billId,
        updatedAt: next.updatedAt,
        orderingEnabled: status.deepthis,
        billToken: issuedBillToken,
        serveCode: cleanBill.serveCode,
      });
    }

    if (action === 'catalog_update' || action === 'bills_update') {
      const isCatalogManager = await hasPortalAdminAccess(
        req,
        'mastermind',
        false,
      );
      const isStaff =
        isCatalogManager ||
        (action === 'bills_update' &&
          (await hasPortalAdminAccess(req, 'mastermind', true)));

      if (!isStaff) {
        return jsonNoStore({ error: 'Unauthorized' }, 401);
      }

      const [next, status] = await Promise.all([
        writeDeepthisServerState((prev) => ({
          ...prev,
          categories:
            isCatalogManager && Array.isArray(body.categories)
              ? body.categories
              : prev.categories,
          menuItems:
            isCatalogManager && Array.isArray(body.menuItems)
              ? body.menuItems
              : prev.menuItems,
          promos:
            isCatalogManager && Array.isArray(body.promos)
              ? body.promos
              : prev.promos,
          heroBanners:
            isCatalogManager && Array.isArray(body.heroBanners)
              ? body.heroBanners
              : prev.heroBanners,
          heroConfig:
            isCatalogManager && body.heroConfig
              ? { ...prev.heroConfig, ...body.heroConfig }
              : prev.heroConfig,
          runningBills: Array.isArray(body.runningBills)
            ? (() => {
                const incoming = body.runningBills.filter(isValidBillRecord);
                const mergedMap = new Map<string, DeepthisRunningBill>();
                for (const b of prev.runningBills) {
                  mergedMap.set(b.billId, b);
                }
                for (const rawBill of incoming) {
                  const existing = mergedMap.get(rawBill.billId);
                  if (existing?.status === 'paid' && rawBill.status === 'running' && !isCatalogManager) {
                    continue;
                  }
                  const normalized: DeepthisRunningBill =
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
                  mergedMap.set(rawBill.billId, normalized);
                }
                const allMerged = Array.from(mergedMap.values());
                const runningOnly = allMerged.filter((b) => b.status === 'running');
                const recentPaid = allMerged.filter((b) => b.status === 'paid').slice(0, 25);
                return [...runningOnly, ...recentPaid];
              })()
            : prev.runningBills,
          salesHistory:
            isCatalogManager && Array.isArray(body.salesHistory)
              ? body.salesHistory.map((entry) => {
                  const rec = entry as unknown as Record<string, unknown>;
                  const cleanEntry = { ...rec };
                  delete cleanEntry.guestPhone;
                  delete cleanEntry.customerPhone;
                  return {
                    ...(cleanEntry as unknown as DeepthisServerState['salesHistory'][number]),
                    customerName:
                      String(entry.customerName || 'Guest')
                        .replace(/\(\+?91\s*\d+\)/g, '')
                        .replace(/\+?91[\s-]*\d{10}/g, '')
                        .replace(/\b[6-9]\d{9}\b/g, '')
                        .trim() || 'Guest',
                  };
                })
              : prev.salesHistory,
        })),
        readShopStatus(),
      ]);

      return jsonNoStore({
        ...next,
        orderingEnabled: status.deepthis,
      });
    }

    return jsonNoStore({ error: 'Unsupported sync action' }, 400);
  } catch {
    return jsonNoStore({ error: 'Invalid request body' }, 400);
  }
}
