import crypto from 'node:crypto';

export type QrShopKind = 'simha' | 'deepthis' | 'joyboy' | 'hub';

const QR_CONTEXT = 'vamc-qr-v1';
const OWNER_CONTEXT = 'vamc-owner-v1';
const OWNER_TTL_SECONDS = 24 * 60 * 60;
export const GUEST_SESSION_TOKEN_TTL_SECONDS = 24 * 60 * 60;

function assertServerSide(): void {
  if (typeof window !== 'undefined') {
    throw new Error('qr-token helpers must only be called on the server.');
  }
}

export function resolveTokenSecret(): string {
  assertServerSide();
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error(
      'SESSION_SECRET environment variable must be set and at least 32 characters long.',
    );
  }
  return secret;
}

function normalizeTableKey(table: string): string {
  return table.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

/**
 * Computes a compact HMAC-SHA256 signature binding a QR code to a shop & table.
 */
export function signQrTableToken(
  shop: QrShopKind,
  table: string,
  secret = resolveTokenSecret(),
): string {
  const norm = normalizeTableKey(table);
  if (!norm) {
    throw new Error('Cannot sign empty table identifier.');
  }
  return crypto
    .createHmac('sha256', secret)
    .update(`${QR_CONTEXT}:${shop}:${norm}`)
    .digest('base64url')
    .slice(0, 22);
}

export function verifyQrTableToken(
  shop: QrShopKind,
  table: string,
  token: string | null | undefined,
  secret = resolveTokenSecret(),
): boolean {
  if (!token || typeof token !== 'string' || token.length > 64) return false;
  const norm = normalizeTableKey(table);
  if (!norm) return false;

  const expectedForShop = signQrTableToken(shop, norm, secret);
  const expectedForHub = signQrTableToken('hub', norm, secret);

  const providedBuf = Buffer.from(token.trim());
  for (const candidate of [expectedForShop, expectedForHub]) {
    const candidateBuf = Buffer.from(candidate);
    if (
      providedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(providedBuf, candidateBuf)
    ) {
      return true;
    }
  }
  return false;
}

interface OwnershipPayload {
  s: QrShopKind;
  b: string;
  t: string;
  exp: number;
}

/**
 * Issues an expiring HMAC ownership token for a guest's active bill or table session
 * so only the originator (or authenticated staff) can adjust or cancel it.
 */
export function createOwnershipToken(
  shop: QrShopKind,
  billOrSessionId: string,
  table: string,
  secret = resolveTokenSecret(),
  ttlSeconds = OWNER_TTL_SECONDS,
): string {
  const payload: OwnershipPayload = {
    s: shop,
    b: billOrSessionId.trim().slice(0, 128),
    t: normalizeTableKey(table),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${OWNER_CONTEXT}.${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOwnershipToken(
  token: string | null | undefined,
  expectedShop: QrShopKind,
  expectedBillOrSessionId: string,
  expectedTable?: string,
  secret = resolveTokenSecret(),
): boolean {
  if (!token || typeof token !== 'string' || token.length > 1024) return false;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;

  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${OWNER_CONTEXT}.${encoded}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as OwnershipPayload;
    if (parsed.s !== expectedShop) return false;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return false;
    if (parsed.b !== expectedBillOrSessionId.trim()) return false;
    if (expectedTable && parsed.t !== normalizeTableKey(expectedTable)) return false;
    return true;
  } catch {
    return false;
  }
}

/** Creates a high-entropy opaque guest session token. Only its SHA-256 hash is stored. */
export function createGuestSessionToken(): {
  token: string;
  tokenHash: string;
  expiresAt: string;
} {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: hashGuestSessionToken(token),
    expiresAt: new Date(
      Date.now() + GUEST_SESSION_TOKEN_TTL_SECONDS * 1000,
    ).toISOString(),
  };
}

export function hashGuestSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function verifyGuestSessionToken(
  token: string | null | undefined,
  storedHash: string | null | undefined,
  expiresAt: string | null | undefined,
): boolean {
  if (!token || token.length > 128 || !storedHash || !expiresAt) return false;
  if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()) {
    return false;
  }
  try {
    const expected = Buffer.from(storedHash, 'hex');
    const actual = Buffer.from(hashGuestSessionToken(token), 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function getRequiredSignedQrMode(): boolean {
  return process.env.REQUIRE_SIGNED_QR === 'true';
}
