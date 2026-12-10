import { z } from 'zod';

export function escapeIlikePattern(raw: string): string {
  return raw.replace(/[%_\\]/g, '\\$&');
}

const FAKE_GUEST_NAME_WORDS = new Set([
  'guest',
  'walkin',
  'walk-in',
  'customer',
  'user',
  'test',
  'testing',
  'demo',
  'na',
  'none',
  'null',
  'undefined',
  'asdf',
  'qwerty',
  'abc',
  'xyz',
  'unknown',
]);

/**
 * Collapses whitespace and trims guest names.
 */
export function normalizeStrictGuestName(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Enforces real guest names (2-45 chars, alphabetic start, letters/spaces/.'- only,
 * at least 2 letters, no 4+ repeated characters, no generic placeholder words).
 */
export function isValidStrictGuestName(raw: unknown): boolean {
  const name = normalizeStrictGuestName(raw);
  if (name.length < 2 || name.length > 45) return false;
  if (!/^[A-Za-z][A-Za-z .'-]{1,44}$/.test(name)) return false;
  const lettersOnly = name.replace(/[^A-Za-z]/g, '');
  if (lettersOnly.length < 2) return false;
  if (/(.)\1{3,}/i.test(lettersOnly)) return false;
  if (FAKE_GUEST_NAME_WORDS.has(lettersOnly.toLowerCase())) return false;
  if (FAKE_GUEST_NAME_WORDS.has(name.toLowerCase())) return false;
  return true;
}

/**
 * Extracts digits and strips optional Indian +91 / 91 / leading 0 prefixes.
 */
export function normalizeIndianPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * Enforces valid 10-digit Indian mobile numbers starting with 6-9, rejecting
 * identical digits, repeating pairs, and sequential keyboard/number runs.
 */
export function isValidStrictIndianMobile(raw: unknown): boolean {
  const digits = normalizeIndianPhone(raw);
  if (!/^[6-9]\d{9}$/.test(digits)) return false;
  if (/^(\d)\1{9}$/.test(digits)) return false;
  if (/^(\d{2})\1{4}$/.test(digits)) return false;
  const asc = '01234567890123456789';
  const desc = '98765432109876543210';
  for (let i = 0; i <= digits.length - 7; i += 1) {
    const seg = digits.slice(i, i + 7);
    if (asc.includes(seg) || desc.includes(seg)) return false;
  }
  return true;
}

export const orderItemInputSchema = z.object({
  menu_item_id: z.coerce.number().int().positive(),
  quantity: z.number().int().min(1).max(50),
  cooking_notes: z.string().max(240).optional().nullable(),
  selected_weight_variant: z
    .object({
      size: z.string().trim().min(1).max(40),
    })
    .optional()
    .nullable(),
  selected_addons: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
      }),
    )
    .max(20)
    .optional()
    .nullable(),
});

export const dfOrderItemInputSchema = z.object({
  menu_item_id: z.coerce.number().int().positive(),
  quantity: z.number().int().min(1).max(50),
  is_complimentary: z.boolean().optional().default(false),
});

export const placeOrderSchema = z
  .object({
    table_number: z.number().int().min(1).max(500),
    session_id: z.string().uuid().optional().nullable(),
    source: z.enum(['qr', 'waiter']).optional().default('qr'),
    customer_name: z.string().trim().max(120).optional().nullable(),
    customer_phone: z.string().trim().max(32).optional().nullable(),
    claim_reward: z.boolean().optional().default(false),
    qr_token: z.string().trim().max(128).optional().nullable(),
    session_token: z.string().trim().max(1024).optional().nullable(),
    items: z.array(orderItemInputSchema).max(60).optional().default([]),
    df_items: z.array(dfOrderItemInputSchema).max(30).optional().default([]),
  })
  .refine((data) => data.items.length > 0 || data.df_items.length > 0, {
    message: 'At least one item is required to place an order.',
  });

export const settleSessionSchema = z.object({
  session_id: z.string().uuid(),
  payment_mode: z.enum(['cash', 'upi', 'card']),
  customer_phone: z.string().trim().max(32).optional().nullable(),
  customer_name: z.string().trim().max(120).optional().nullable(),
});

export const claimRewardSchema = z.object({
  phone: z.string().trim().min(6).max(32),
  session_id: z.string().uuid().optional().nullable(),
});

export const inventoryAdjustmentSchema = z.object({
  kind: z.enum(['vamc', 'ice_cream', 'df']),
  item_id: z.union([z.string().min(1), z.number().int().positive()]),
  delta: z.number().int().min(-100000).max(100000).optional(),
  unit_cost: z.number().finite().min(0).max(1000000).optional(),
  purchase_qty: z.number().finite().positive().max(100000).optional(),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const floorResetSchema = z.object({
  table_number: z.number().int().min(1).max(500).optional(),
  session_id: z.string().uuid().optional(),
});

export const counterSaleSchema = z.object({
  payment_mode: z.enum(['cash', 'upi', 'card']),
  customer_name: z.string().trim().max(120).optional().nullable(),
  customer_phone: z.string().trim().max(32).optional().nullable(),
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(160),
        quantity: z.number().int().min(1).max(100),
        unit_price: z.number().finite().min(0).max(1000000),
        cooking_notes: z.string().max(240).optional().nullable(),
        source_table: z
          .enum(['vamc_menu_items', 'ice_cream_menu_items', 'df_menu_items'])
          .optional(),
        source_item_id: z.union([z.string(), z.number()]).optional(),
      }),
    )
    .min(1)
    .max(60),
});