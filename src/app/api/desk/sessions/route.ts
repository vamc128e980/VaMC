import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SESSION_CHUNK_SIZE = 100;
const ISO_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function jsonNoStore(data: Record<string, unknown>, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set('Cache-Control', 'no-store, private');
  return response;
}

function sanitizeSessionRow(row: Record<string, unknown>): Record<string, unknown> {
  const sanitized = { ...row };
  delete sanitized.guest_session_token_hash;
  delete sanitized.guest_session_token_expires_at;
  return sanitized;
}

function chunkIds(ids: string[], size = SESSION_CHUNK_SIZE): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const history =
      searchParams.get('history') === '1' && auth.session.role === 'admin';
    const startRaw = searchParams.get('start')?.trim() || '';
    const endRaw = searchParams.get('end')?.trim() || '';

    let startIso = '';
    let endIso = '';

    if (history) {
      if (!startRaw && !endRaw) {
        const now = new Date();
        const yyyy = now.getUTCFullYear();
        const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(now.getUTCDate()).padStart(2, '0');
        startIso = `${yyyy}-${mm}-${dd}T00:00:00.000Z`;
        endIso = `${yyyy}-${mm}-${dd}T23:59:59.999Z`;
      } else {
        const startMs =
          startRaw && ISO_DATE_PATTERN.test(startRaw)
            ? Date.parse(startRaw)
            : NaN;
        const endMs =
          endRaw && ISO_DATE_PATTERN.test(endRaw) ? Date.parse(endRaw) : NaN;
        if (
          !Number.isFinite(startMs) ||
          !Number.isFinite(endMs) ||
          startMs > endMs
        ) {
          return jsonNoStore(
            { error: 'Valid history date range is required.' },
            400,
          );
        }
        startIso = new Date(startMs).toISOString();
        endIso = new Date(endMs).toISOString();
      }
    }

    const admin = getSupabaseAdmin();

    const runSessionQuery = async (withOrder: boolean, withHistoryOr: boolean) => {
      let q = admin.from('table_sessions').select('*');
      if (withOrder) {
        q = q.order('created_at', { ascending: false });
      }
      if (history && withHistoryOr) {
        q = q.or(
          `status.eq.active,status.eq.billing_pending,and(created_at.gte.${startIso},created_at.lte.${endIso})`,
        );
      } else if (history) {
        q = q.in('status', ['active', 'billing_pending']);
      } else {
        q = q
          .in('status', ['active', 'billing_pending'])
          .or('payment_status.is.null,payment_status.neq.paid');
      }
      return q;
    };

    let { data: sessions, error: sessionError } = await runSessionQuery(
      true,
      true,
    );

    if (sessionError) {
      console.error(
        '[desk/sessions] Primary table_sessions query failed, attempting fallback:',
        sessionError,
      );
      const fallback = await runSessionQuery(false, false);
      sessions = fallback.data;
      sessionError = fallback.error;
    }

    if (sessionError) {
      console.error(
        '[desk/sessions] Fallback table_sessions query failed:',
        sessionError,
      );
      return jsonNoStore(
        {
          success: true,
          sessions: [],
          batches: [],
          items: [],
          warning: 'Desk sessions temporarily unavailable.',
        },
        200,
      );
    }

    const safeSessions = (sessions ?? []).map((s) =>
      sanitizeSessionRow(s as Record<string, unknown>),
    );
    const ids = safeSessions
      .map((session) => String(session.id ?? '').trim())
      .filter(Boolean);

    if (!ids.length) {
      return jsonNoStore({
        success: true,
        sessions: [],
        batches: [],
        items: [],
      });
    }

    const idChunks = chunkIds(ids);
    const batchAsc = auth.session.role === 'waiter';

    const batches: Array<Record<string, unknown>> = [];
    const items: Array<Record<string, unknown>> = [];
    let needsMenuHydration = false;

    for (const chunk of idChunks) {
      const [batchRes, itemRes] = await Promise.all([
        admin
          .from('order_batches')
          .select('*')
          .in('session_id', chunk)
          .order('created_at', { ascending: batchAsc }),
        admin
          .from('order_items')
          .select('*, menu_items(*)')
          .in('session_id', chunk),
      ]);

      if (batchRes.error) {
        console.error(
          '[desk/sessions] order_batches query failed, retrying without order:',
          batchRes.error,
        );
        const batchFallback = await admin
          .from('order_batches')
          .select('*')
          .in('session_id', chunk);
        if (batchFallback.error) {
          console.error(
            '[desk/sessions] order_batches fallback failed:',
            batchFallback.error,
          );
        } else if (batchFallback.data) {
          batches.push(...(batchFallback.data as Array<Record<string, unknown>>));
        }
      } else if (batchRes.data) {
        batches.push(...(batchRes.data as Array<Record<string, unknown>>));
      }

      if (itemRes.error) {
        console.error(
          '[desk/sessions] order_items join query failed, falling back to plain select:',
          itemRes.error,
        );
        const itemFallback = await admin
          .from('order_items')
          .select('*')
          .in('session_id', chunk);
        if (itemFallback.error) {
          console.error(
            '[desk/sessions] order_items fallback failed:',
            itemFallback.error,
          );
        } else if (itemFallback.data) {
          needsMenuHydration = true;
          items.push(...(itemFallback.data as Array<Record<string, unknown>>));
        }
      } else if (itemRes.data) {
        items.push(...(itemRes.data as Array<Record<string, unknown>>));
      }
    }

    if (needsMenuHydration && items.length > 0) {
      const menuIds = Array.from(
        new Set(
          items
            .map((it) => Number(it.menu_item_id))
            .filter((id) => Number.isInteger(id) && id > 0),
        ),
      );
      if (menuIds.length > 0) {
        const { data: menuRows, error: menuErr } = await admin
          .from('menu_items')
          .select('*')
          .in('id', menuIds);
        if (menuErr) {
          console.error('[desk/sessions] menu_items hydration error:', menuErr);
        } else if (menuRows) {
          const menuMap = new Map(
            (menuRows as Array<Record<string, unknown>>).map((m) => [
              Number(m.id),
              m,
            ]),
          );
          for (const item of items) {
            if (!item.menu_items && item.menu_item_id != null) {
              const matched = menuMap.get(Number(item.menu_item_id));
              if (matched) {
                item.menu_items = matched;
              }
            }
          }
        }
      }
    }

    return jsonNoStore({
      success: true,
      sessions: safeSessions,
      batches,
      items,
    });
  } catch (err) {
    console.error('[desk/sessions] Unexpected error:', err);
    return jsonNoStore({ error: 'Failed to load desk sessions.' }, 500);
  }
}
