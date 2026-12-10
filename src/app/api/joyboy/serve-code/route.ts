import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp, requireRole } from '@/lib/auth';
import { hasPortalAdminAccess } from '@/lib/portal-request-auth';
import { verifyOwnershipToken } from '@/lib/qr-token';
import { readJoyBoyServerState } from '@/lib/shop-sync-store';
import {
  readSupabaseKv,
  serializeKvWrite,
  writeSupabaseKv,
} from '@/lib/supabase-kv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ServeStatus = 'pending' | 'verified';

interface TableServeRecord {
  tableId: string;
  code: string;
  status: ServeStatus;
  total: number;
  createdAt: string;
  verifiedAt?: string;
}

const SERVE_CODES_KV_KEY = 'joyboy_serve_codes';

function jsonNoStore(
  data: Record<string, unknown>,
  status = 200,
): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set('Cache-Control', 'no-store, private');
  return res;
}

function normalizeTableId(raw: unknown): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 64) return null;
  const digits = trimmed.match(/\d+/)?.[0];
  if (digits) {
    return `table[${digits.padStart(2, '0')}]`;
  }
  return trimmed.toLowerCase();
}

async function readServeCodeMap(): Promise<Map<string, TableServeRecord>> {
  const { data } = await readSupabaseKv<Record<string, TableServeRecord>>(
    SERVE_CODES_KV_KEY,
  );
  const map = new Map<string, TableServeRecord>();
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      if (k && v?.code) map.set(k, v);
    }
  }
  return map;
}

async function persistServeCodeMap(
  map: Map<string, TableServeRecord>,
): Promise<void> {
  await writeSupabaseKv(SERVE_CODES_KV_KEY, Object.fromEntries(map.entries()));
}

function makeUniqueCode(
  tableId: string,
  serveCodeStore: Map<string, TableServeRecord>,
): string {
  const digits = tableId.match(/\d+/)?.[0] || '01';
  for (let i = 0; i < 25; i += 1) {
    const rand = crypto.randomInt(1000, 10000);
    const candidate = `T${digits}-${rand}`;
    const alreadyUsed = Array.from(serveCodeStore.values()).some(
      (r) => r.code === candidate && r.status === 'pending',
    );
    if (!alreadyUsed) return candidate;
  }
  return `T${digits}-${crypto.randomInt(10000, 100000)}`;
}

// GET /api/joyboy/serve-code -> staff-only listing or table lookup
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  const serveCodeStore = await readServeCodeMap();
  const { searchParams } = new URL(req.url);
  const rawTable = searchParams.get('tableId');
  if (rawTable) {
    const tableId = normalizeTableId(rawTable);
    if (!tableId) {
      return jsonNoStore({ error: 'Invalid tableId.' }, 400);
    }
    return jsonNoStore({ record: serveCodeStore.get(tableId) || null });
  }

  return jsonNoStore({ records: Array.from(serveCodeStore.values()) });
}

// POST /api/joyboy/serve-code -> creates a fresh code for a table (staff or verified bill owner)
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rateCheck = await checkRateLimit(`joyboy-serve-post:${ip}`, 30, 300);
  if (!rateCheck.allowed) {
    return jsonNoStore(
      { error: 'Too many requests. Please try again later.' },
      429,
    );
  }

  try {
    const body = await req.json();
    const tableId = normalizeTableId(body?.tableId);
    if (!tableId) {
      return jsonNoStore({ error: 'Valid tableId is required.' }, 400);
    }

    const rawTableId = typeof body?.tableId === 'string' ? body.tableId.trim() : '';
    const isStaff =
      (await hasPortalAdminAccess(req, 'megamind', true)) ||
      (await requireRole(req, ['admin', 'waiter'])).ok;
    const billId = typeof body?.billId === 'string' ? body.billId.trim() : '';
    const billToken = typeof body?.billToken === 'string' ? body.billToken.trim() : '';
    const joyboyState = billId ? await readJoyBoyServerState() : null;
    const existingBill = billId
      ? (joyboyState?.runningBills ?? []).find((b) => b.billId === billId) ?? null
      : null;

    const billMatchesTable = existingBill
      ? normalizeTableId(existingBill.tableName) === tableId
      : true;
    const hasOwner =
      Boolean(billId) &&
      billMatchesTable &&
      (existingBill
        ? verifyOwnershipToken(billToken, 'joyboy', billId, existingBill.tableName)
        : verifyOwnershipToken(billToken, 'joyboy', billId, rawTableId) ||
          verifyOwnershipToken(billToken, 'joyboy', billId, tableId));
    if (!isStaff && !hasOwner) {
      return jsonNoStore({ error: 'Unauthorized.' }, 401);
    }
    const total = existingBill
      ? Math.max(0, Number(existingBill.total) || 0)
      : isStaff
        ? Math.max(0, Number(body?.total) || 0)
        : 0;
    const record = await serializeKvWrite(SERVE_CODES_KV_KEY, async () => {
      const serveCodeStore = await readServeCodeMap();
      const code = makeUniqueCode(tableId, serveCodeStore);

      const nextRecord: TableServeRecord = {
        tableId,
        code,
        status: 'pending',
        total,
        createdAt: new Date().toISOString(),
      };

      serveCodeStore.set(tableId, nextRecord);
      await persistServeCodeMap(serveCodeStore);
      return nextRecord;
    });
    return jsonNoStore({ record }, 201);
  } catch {
    return jsonNoStore({ error: 'Invalid request body' }, 400);
  }
}

// PATCH /api/joyboy/serve-code -> waiter enters code to switch pending -> verified
export async function PATCH(req: NextRequest) {
  const auth = await requireRole(req, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  try {
    const body = await req.json();
    const enteredCode = String(body?.code || '').trim().toUpperCase();
    if (!enteredCode || enteredCode.length > 32) {
      return jsonNoStore({ error: 'Code is required' }, 400);
    }

    const updated = await serializeKvWrite(SERVE_CODES_KV_KEY, async () => {
      const serveCodeStore = await readServeCodeMap();
      for (const [key, rec] of serveCodeStore.entries()) {
        if (rec.code.toUpperCase() === enteredCode) {
          const nextUpdated: TableServeRecord = {
            ...rec,
            status: 'verified',
            verifiedAt: new Date().toISOString(),
          };
          serveCodeStore.set(key, nextUpdated);
          await persistServeCodeMap(serveCodeStore);
          return nextUpdated;
        }
      }
      return null;
    });

    if (updated) {
      return jsonNoStore({ record: updated });
    }

    return jsonNoStore({ error: 'Invalid code' }, 404);
  } catch {
    return jsonNoStore({ error: 'Invalid request body' }, 400);
  }
}
