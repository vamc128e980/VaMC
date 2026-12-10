const DANGEROUS_CELL_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection in CSV/TSV exports.
 */
export function sanitizeSheetCell(value: unknown): string {
  const raw = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!raw) return '';
  return DANGEROUS_CELL_PREFIX.test(raw) ? `'${raw}` : raw;
}

const SAFE_RASTER_DATA_IMAGE =
  /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Accepts safe HTTP(S), relative `/`, or base64 raster data images; blocks `svg+xml` or `javascript:`.
 */
export function safeImageUrl(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    SAFE_RASTER_DATA_IMAGE.test(trimmed)
  ) {
    return trimmed;
  }
  return fallback;
}

/**
 * Formats a weight/size variant whether stored as a plain string or `{ size | weight | label }` object.
 */
export function formatVariantLabel(variant: unknown): string {
  if (!variant) return '';
  if (typeof variant === 'string') return variant.trim();
  if (typeof variant === 'object') {
    const obj = variant as Record<string, unknown>;
    const pick = obj.size ?? obj.label ?? obj.weight ?? obj.name;
    return typeof pick === 'string' || typeof pick === 'number'
      ? String(pick).trim()
      : '';
  }
  return '';
}

export function getIstDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function formatDateDDMMYYYY(dateKey: string): string {
  const match = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return dateKey;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function formatTimeIST(date: Date = new Date()): string {
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}
