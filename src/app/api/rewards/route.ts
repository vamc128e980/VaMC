import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function jsonGone(data: Record<string, unknown>, status = 410): NextResponse {
  const res = NextResponse.json(data, { status });
  res.headers.set('Cache-Control', 'no-store, private');
  return res;
}

/**
 * 10th-visit reward code logic has been removed from Simhaa.
 */
export async function GET() {
  return jsonGone(
    {
      disabled: true,
      successful_visits: 0,
      rewards_claimed: 0,
      available_rewards: 0,
      message: '10th visit reward program has been removed.',
    },
    200,
  );
}

/**
 * Rejects 10th-visit reward claim requests cleanly.
 */
export async function POST() {
  return jsonGone(
    {
      success: false,
      error: '10th visit reward program has been removed.',
    },
    410,
  );
}
