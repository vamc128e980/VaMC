/**
 * Shared pure helpers for customer identity matching, multi-order summary merging,
 * and server-side serve/verification code matching across Simha, Deepthi's, and JoyBoy.
 */

export function normalizeGuestNameKey(raw?: string | null): string {
  return String(raw || '')
    .replace(/\(\+?91[\s\d*]+\)/g, '')
    .replace(/\(\*{4,}\d{4}\)/g, '')
    .replace(/\+?91[\s-]*\d{10}/g, '')
    .replace(/\s*•\s*Settled\s*\([^)]*\)/gi, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeGuestPhoneKey(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

export function isSameGuestIdentity(
  record: { guestName?: string | null; guestPhone?: string | null },
  guestName?: string | null,
  guestPhone?: string | null,
): boolean {
  const recPhone = normalizeGuestPhoneKey(record.guestPhone);
  const inputPhone = normalizeGuestPhoneKey(guestPhone);
  if (!recPhone || recPhone.length !== 10 || recPhone !== inputPhone) {
    return false;
  }

  const recName = normalizeGuestNameKey(record.guestName);
  const inputName = normalizeGuestNameKey(guestName);
  if (!recName || !inputName) {
    return false;
  }
  return recName === inputName;
}

/**
 * Client-side identity matcher for records returned by `guest_sync`, which mask
 * `guestPhone` as `******XXXX` while preserving strict normalized name equality.
 */
export function isSameMaskedOrFullGuestIdentity(
  record: { guestName?: string | null; guestPhone?: string | null },
  guestName?: string | null,
  guestPhone?: string | null,
): boolean {
  const inputPhone = normalizeGuestPhoneKey(guestPhone);
  const inputName = normalizeGuestNameKey(guestName);
  if (!inputName || inputPhone.length !== 10) {
    return false;
  }

  const recName = normalizeGuestNameKey(record.guestName);
  if (!recName || recName !== inputName) {
    return false;
  }

  if (isSameGuestIdentity(record, guestName, guestPhone)) {
    return true;
  }

  const rawPhoneOrEmbedded =
    String(record.guestPhone || '').trim() || String(record.guestName || '');
  const maskedMatch = rawPhoneOrEmbedded.match(/\*{4,}(\d{4})(?:\D|$)/);
  if (maskedMatch) {
    return maskedMatch[1] === inputPhone.slice(-4);
  }
  const digits = rawPhoneOrEmbedded.replace(/\D/g, '');
  if (digits.length === 4 && digits === inputPhone.slice(-4)) {
    return true;
  }
  if (digits.length >= 10 && digits.slice(-10) === inputPhone) {
    return true;
  }
  return false;
}

/**
 * Merges two comma-delimited order summaries (`1x Item (note)`), preserving all previous
 * items and combining quantities for identical line+note entries without losing order data.
 */
export function mergeSummaryItems(
  existingSummary?: string | null,
  addedSummary?: string | null,
): string {
  const existing = String(existingSummary || '')
    .replace(/\[PAID\]\s*/gi, '')
    .replace(/\[Code\s+[^\]]+\]\s*/gi, '')
    .trim();
  const added = String(addedSummary || '')
    .replace(/\[PAID\]\s*/gi, '')
    .replace(/\[Code\s+[^\]]+\]\s*/gi, '')
    .trim();

  if (!existing) return added;
  if (!added) return existing;

  const map = new Map<string, number>();
  for (const part of `${existing}, ${added}`.split(/,\s*(?=\d+[x×]\s)/i)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\d+)\s*[x×]\s+(.*)$/i);
    if (match) {
      const q = Math.max(1, Number(match[1]) || 1);
      const label = match[2].trim();
      map.set(label, (map.get(label) || 0) + q);
    } else {
      map.set(trimmed, (map.get(trimmed) || 0) + 1);
    }
  }

  return Array.from(map.entries())
    .map(([label, q]) => `${q}x ${label}`)
    .join(', ');
}

export function maskCustomerPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `******${digits.slice(-4)}`;
}

export function doesServeCodeMatch(
  expectedCode?: string | null,
  providedCode?: string | null,
): boolean {
  const expected = String(expectedCode || '').trim().toUpperCase();
  const provided = String(providedCode || '').trim().toUpperCase();
  if (!expected) return true;
  if (!provided) return false;
  if (expected === provided) return true;
  const expectedDigits = expected.replace(/\D/g, '');
  const providedDigits = provided.replace(/\D/g, '');
  return Boolean(expectedDigits && providedDigits && expectedDigits === providedDigits);
}
