import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { signQrTableToken } from '@/lib/qr-token';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const signSchema = z.object({
  tables: z
    .array(
      z.object({
        tableNumber: z.number().int().min(1).max(500),
        tableName: z.string().trim().max(80).optional().nullable(),
      }),
    )
    .min(1)
    .max(200),
});

export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin', 'waiter']);
  if (auth.ok === false) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = signSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid table list.' }, { status: 400 });
  }

  const signed = parsed.data.tables.map((t) => {
    const label = (t.tableName || '').trim() || `Table ${t.tableNumber}`;
    return {
      tableNumber: t.tableNumber,
      tableName: label,
      hubToken: signQrTableToken('hub', label),
      simhaToken: signQrTableToken('simha', String(t.tableNumber)),
      deepthisToken: signQrTableToken('deepthis', label),
      joyboyToken: signQrTableToken('joyboy', label),
    };
  });

  const res = NextResponse.json({ tokens: signed });
  res.headers.set('Cache-Control', 'no-store, private');
  return res;
}
