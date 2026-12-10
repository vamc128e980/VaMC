import test from 'node:test';
import assert from 'node:assert/strict';
import {
  placeOrderSchema,
  settleSessionSchema,
  claimRewardSchema,
  inventoryAdjustmentSchema,
  counterSaleSchema,
  isValidStrictGuestName,
  isValidStrictIndianMobile,
  normalizeIndianPhone,
} from '../src/lib/validation';

test('placeOrderSchema validates integer menu_item_id, variants, add-ons, and reward flag', () => {
  const invalidPayload = placeOrderSchema.safeParse({
    table_number: 2,
    items: [{ menu_item_id: 'not-an-int', quantity: -1 }],
  });
  assert.equal(invalidPayload.success, false);

  const validPayload = placeOrderSchema.safeParse({
    table_number: 2,
    session_id: '550e8400-e29b-41d4-a716-446655440000',
    source: 'qr',
    customer_name: 'Surya',
    customer_phone: '9392149329',
    claim_reward: true,
    items: [
      {
        menu_item_id: '37',
        quantity: 1,
        cooking_notes: 'Less ice',
        selected_weight_variant: { size: '500g' },
        selected_addons: [{ name: 'Vanilla Scoop' }],
      },
    ],
  });
  assert.equal(validPayload.success, true);
});

test('settleSessionSchema and claimRewardSchema validate session UUIDs and phone numbers', () => {
  const validSettle = settleSessionSchema.safeParse({
    session_id: '550e8400-e29b-41d4-a716-446655440000',
    payment_mode: 'upi',
    customer_phone: '9392149329',
    customer_name: 'Surya',
  });
  assert.equal(validSettle.success, true);

  const validClaim = claimRewardSchema.safeParse({
    phone: '9392149329',
    session_id: '550e8400-e29b-41d4-a716-446655440000',
  });
  assert.equal(validClaim.success, true);

  const invalidSessionId = settleSessionSchema.safeParse({
    session_id: 'not-a-uuid',
    payment_mode: 'cash',
  });
  assert.equal(invalidSessionId.success, false);
});

test('inventoryAdjustmentSchema and counterSaleSchema enforce expected fields', () => {
  const validInv = inventoryAdjustmentSchema.safeParse({
    kind: 'df',
    item_id: 12,
    delta: -2,
    purchase_qty: 10,
    unit_cost: 250,
  });
  assert.equal(validInv.success, true);

  const nonIntegerDelta = inventoryAdjustmentSchema.safeParse({
    kind: 'ice_cream',
    item_id: 5,
    delta: 1.5,
  });
  assert.equal(nonIntegerDelta.success, false);

  const validCounterSale = counterSaleSchema.safeParse({
    payment_mode: 'cash',
    items: [{ name: 'Masala Chai', quantity: 2, unit_price: 20 }],
  });
  assert.equal(validCounterSale.success, true);
});

test('strict Indian mobile and guest name helpers reject invalid or placeholder values', () => {
  assert.equal(isValidStrictIndianMobile('9392149329'), true);
  assert.equal(isValidStrictIndianMobile('+91 98480 12345'), true);
  assert.equal(normalizeIndianPhone('+91 98480-12345'), '9848012345');

  assert.equal(isValidStrictIndianMobile('5848012345'), false);
  assert.equal(isValidStrictIndianMobile('9999999999'), false);
  assert.equal(isValidStrictIndianMobile('9876543210'), false);
  assert.equal(isValidStrictIndianMobile('6789012345'), false);
  assert.equal(isValidStrictIndianMobile('9898989898'), false);
  assert.equal(isValidStrictIndianMobile('98480123'), false);

  assert.equal(isValidStrictGuestName('Surya Reddy'), true);
  assert.equal(isValidStrictGuestName('A. Kumar'), true);
  assert.equal(isValidStrictGuestName('Guest'), false);
  assert.equal(isValidStrictGuestName('test'), false);
  assert.equal(isValidStrictGuestName('Aaaa'), false);
  assert.equal(isValidStrictGuestName('12345'), false);
  assert.equal(isValidStrictGuestName('R'), false);
});