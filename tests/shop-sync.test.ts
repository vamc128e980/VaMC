import test from 'node:test';
import assert from 'node:assert/strict';
import { readShopStatus, writeShopStatus } from '../src/lib/shop-status-store';
import {
  readDeepthisServerState,
  upsertDeepthisBill,
  readJoyBoyServerState,
  upsertJoyBoyCustomerBillAndOrder,
} from '../src/lib/shop-sync-store';
import {
  doesServeCodeMatch,
  isSameGuestIdentity,
  isSameMaskedOrFullGuestIdentity,
  maskCustomerPhone,
  mergeSummaryItems,
  normalizeGuestNameKey,
  normalizeGuestPhoneKey,
} from '../src/lib/order-merge';
import { createOwnershipToken, verifyOwnershipToken } from '../src/lib/qr-token';
import { placeOrderSchema } from '../src/lib/validation';

test('Option A session ownership tokens & PII phone masking isolate parallel table guests', () => {
  const secret = 'test-secret-for-option-a-parallel-sessions-32-chars';
  const sessA = '11111111-1111-4111-8111-111111111111';
  const sessB = '22222222-2222-4222-8222-222222222222';

  const tokenA = createOwnershipToken('simha', sessA, '1', secret);
  assert.equal(verifyOwnershipToken(tokenA, 'simha', sessA, '1', secret), true);
  // Token for Session A must NEVER unlock Session B or another table
  assert.equal(verifyOwnershipToken(tokenA, 'simha', sessB, '1', secret), false);
  assert.equal(verifyOwnershipToken(tokenA, 'simha', sessA, '2', secret), false);
  assert.equal(verifyOwnershipToken(undefined, 'simha', sessA, '1', secret), false);

  assert.equal(maskCustomerPhone('9876543210'), '******3210');
  assert.equal(maskCustomerPhone('+91 98765-43210'), '******3210');
  assert.equal(maskCustomerPhone(null), null);

  const parsedWithTok = placeOrderSchema.safeParse({
    table_number: 1,
    session_id: sessA,
    session_token: tokenA,
    source: 'qr',
    items: [{ menu_item_id: 1, quantity: 1 }],
  });
  assert.equal(parsedWithTok.success, true);
});

test('order-merge isolates customer identities and rejects cross-guest matching', () => {
  assert.equal(normalizeGuestNameKey('  Surya   (+91 9876543210) '), 'surya');
  assert.equal(normalizeGuestNameKey('Surya (+91 ******3210)'), 'surya');
  assert.equal(normalizeGuestPhoneKey('+91 98765-43210'), '9876543210');

  assert.equal(
    isSameGuestIdentity(
      { guestName: 'Surya', guestPhone: '9876543210' },
      'surya',
      '+91 9876543210',
    ),
    true,
  );
  // Strict server matcher MUST reject masked phones
  assert.equal(
    isSameGuestIdentity(
      { guestName: 'Surya', guestPhone: '******3210' },
      'Surya',
      '9876543210',
    ),
    false,
  );
  // Different customer at same table must never match
  assert.equal(
    isSameGuestIdentity(
      { guestName: 'Priya', guestPhone: '9876543210' },
      'Surya',
      '9876543210',
    ),
    false,
  );
  assert.equal(
    isSameGuestIdentity(
      { guestName: 'Surya', guestPhone: '9876500000' },
      'Surya',
      '9876543210',
    ),
    false,
  );
});

test('client masked identity matcher reconciles masked guest_sync payloads securely', () => {
  assert.equal(
    isSameMaskedOrFullGuestIdentity(
      { guestName: 'Surya', guestPhone: '******3210' },
      'Surya',
      '9876543210',
    ),
    true,
  );
  assert.equal(
    isSameMaskedOrFullGuestIdentity(
      { guestName: 'Surya (+91 ******3210)' },
      'surya',
      '9876543210',
    ),
    true,
  );
  assert.equal(
    isSameMaskedOrFullGuestIdentity(
      { guestName: 'Surya (+91 ******9999)' },
      'Surya',
      '9876543210',
    ),
    false,
  );
  assert.equal(
    isSameMaskedOrFullGuestIdentity(
      { guestName: 'Other Guest', guestPhone: '******3210' },
      'Surya',
      '9876543210',
    ),
    false,
  );
});

test('mergeSummaryItems accumulates multiple orders and combines repeated items accurately', () => {
  const first = '[Code JB-412] 1x Chicken Burger (No Mayo)';
  const second = '1x French Fries, 1x Chicken Burger (No Mayo)';
  const combined = mergeSummaryItems(first, second);
  assert.equal(
    combined,
    '2x Chicken Burger (No Mayo), 1x French Fries',
  );
  assert.equal(mergeSummaryItems('[PAID] 1x Pulao', ''), '1x Pulao');
});

test('doesServeCodeMatch verifies full codes and 3-4 digit numeric pins case-insensitively', () => {
  assert.equal(doesServeCodeMatch('SRV-4812', 'srv-4812'), true);
  assert.equal(doesServeCodeMatch('SRV-4812', '4812'), true);
  assert.equal(doesServeCodeMatch('JB-309', '309'), true);
  assert.equal(doesServeCodeMatch('SRV-4812', '9999'), false);
  assert.equal(doesServeCodeMatch('SRV-4812', ''), false);
});

test('shop-status store toggles deepthis and joyboy independently', async () => {
  const initial = await readShopStatus();

  try {
    const afterDeepthis = await writeShopStatus('deepthis', false);
    assert.equal(afterDeepthis.deepthis, false);
    assert.equal(afterDeepthis.joyboy, initial.joyboy);

    const afterJoyboy = await writeShopStatus('joyboy', false);
    assert.equal(afterJoyboy.deepthis, false);
    assert.equal(afterJoyboy.joyboy, false);

    const reEnabled = await writeShopStatus('deepthis', true);
    assert.equal(reEnabled.deepthis, true);
    assert.equal(reEnabled.joyboy, false);
  } finally {
    await writeShopStatus('deepthis', initial.deepthis);
    await writeShopStatus('joyboy', initial.joyboy);
  }
});

test('deepthis and joyboy sync stores upsert and update customer bills atomically', async () => {
  const baseDp = await readDeepthisServerState();
  assert.ok(baseDp.categories.length > 0);
  assert.ok(baseDp.menuItems.length > 0);

  const dpAdded = await upsertDeepthisBill({
    billId: 'DP-9991',
    serveCode: 'SRV-9991',
    guestName: 'Test Guest',
    guestPhone: '9876543210',
    tableName: 'Parasurama',
    itemsSummary: '1x Chicken Fry Piece Pulao',
    total: 240,
    time: '02:30 PM',
    status: 'running',
    served: false,
  });
  assert.ok(
    dpAdded.runningBills.some((b) => b.billId === 'DP-9991' && b.total === 240),
  );

  const dpUpdated = await upsertDeepthisBill({
    billId: 'DP-9991',
    serveCode: 'SRV-9991',
    guestName: 'Test Guest',
    guestPhone: '9876543210',
    tableName: 'Parasurama',
    itemsSummary: '2x Chicken Fry Piece Pulao',
    total: 480,
    time: '02:31 PM',
    status: 'running',
    served: false,
  });
  assert.equal(
    dpUpdated.runningBills.filter((b) => b.billId === 'DP-9991').length,
    1,
  );
  assert.equal(
    dpUpdated.runningBills.find((b) => b.billId === 'DP-9991')?.total,
    480,
  );

  const baseJb = await readJoyBoyServerState();
  assert.ok(baseJb.store.menu.length > 0);

  const jbAdded = await upsertJoyBoyCustomerBillAndOrder(
    {
      billId: 'JB-9992',
      serveCode: 'JB-111',
      guestName: 'Test Diner',
      guestPhone: '9876543210',
      tableName: 'Garden Lounge',
      itemsSummary: '1x Hot Crispy Chicken Burger',
      total: 219,
      time: '07:00 PM',
      status: 'running',
      served: false,
    },
    {
      orderId: 'JB-9992',
      guestName: 'Test Diner (+91 9876543210)',
      tableOrMode: 'Garden Lounge',
      itemsSummary: '[Code JB-111] 1x Hot Crispy Chicken Burger',
      total: 219,
      time: '07:00 PM',
      status: 'preparing',
    },
  );
  assert.ok(jbAdded.runningBills.some((b) => b.billId === 'JB-9992'));
  assert.ok(jbAdded.store.orders.some((o) => o.orderId === 'JB-9992'));
});
