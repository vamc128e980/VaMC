import { NextRequest, NextResponse } from 'next/server';
import { hasPortalAdminAccess } from '@/lib/portal-request-auth';
import {
  readShopStatus,
  writeShopStatus,
  type ToggleableShop,
} from '@/lib/shop-status-store';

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

/**
 * Returns global ordering availability for Deepthi's and JoyBoy from Supabase.
 */
export async function GET() {
  const status = await readShopStatus();
  return jsonNoStore({
    deepthis: status.deepthis,
    joyboy: status.joyboy,
    updatedAt: status.updatedAt,
  });
}

/**
 * Updates ordering availability for Deepthi's (Mastermind/Admin) or JoyBoy (Megamind/Admin).
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { shop?: unknown; enabled?: unknown };
    const shop = body?.shop;
    const enabled = body?.enabled;

    if (
      (shop !== 'deepthis' && shop !== 'joyboy') ||
      typeof enabled !== 'boolean'
    ) {
      return jsonNoStore(
        { error: 'Expected shop ("deepthis" | "joyboy") and boolean enabled' },
        400,
      );
    }

    const portal = shop === 'deepthis' ? 'mastermind' : 'megamind';
    const authorized = await hasPortalAdminAccess(req, portal);
    if (!authorized) {
      return jsonNoStore({ error: 'Unauthorized' }, 401);
    }

    const updated = await writeShopStatus(shop as ToggleableShop, enabled);
    return jsonNoStore({
      deepthis: updated.deepthis,
      joyboy: updated.joyboy,
      updatedAt: updated.updatedAt,
    });
  } catch {
    return jsonNoStore({ error: 'Invalid request body' }, 400);
  }
}
