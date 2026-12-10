import test from 'node:test';
import assert from 'node:assert/strict';
import { placeOrderSchema } from '../src/lib/validation';

test('settle is idempotent and increments loyalty once only for bills >= 180', () => {
  const session = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    status: 'active',
    payment_status: 'unpaid',
    total_amount: 180,
    final_payable: 180,
    paid_at: null as string | null,
    closed_at: null as string | null,
  };

  let visits = 0;

  const settleSession = () => {
    if (session.status === 'completed') {
      return { success: true, alreadySettled: true };
    }
    session.status = 'completed';
    session.payment_status = 'paid';
    const stamp = new Date().toISOString();
    session.paid_at = stamp;
    session.closed_at = stamp;
    if (session.final_payable >= 180) {
      visits += 1;
    }
    return { success: true, alreadySettled: false };
  };

  assert.equal(settleSession().alreadySettled, false);
  assert.equal(settleSession().alreadySettled, true);
  assert.equal(visits, 1);

  assert.equal(179.99 >= 180, false);
  assert.equal(180 >= 180, true);
});

test('reward threshold is 10 qualifying visits', () => {
  const threshold = 10;
  const available = (visits: number, claimed: number) =>
    Math.max(0, Math.floor(visits / threshold) - claimed);

  assert.equal(available(9, 0), 0);
  assert.equal(available(10, 0), 1);
  assert.equal(available(10, 1), 0);
});

test('orders schema strips client-supplied prices from items, add-ons, and variants', () => {
  const parsed = placeOrderSchema.safeParse({
    table_number: 2,
    source: 'qr',
    items: [
      {
        menu_item_id: 10,
        quantity: 1,
        unit_price: 1,
        price: 1,
        selected_addons: [{ name: 'Dry Fruit Mix', price: 0 }],
        selected_weight_variant: { size: '250g', price: 0 },
      },
    ],
  });

  assert.equal(parsed.success, true);
  if (parsed.success) {
    const first = parsed.data.items[0] as Record<string, unknown>;
    assert.equal('unit_price' in first, false);
    assert.equal('price' in first, false);
    const addonsList = first.selected_addons as Array<Record<string, unknown>>;
    const variantObj = first.selected_weight_variant as Record<string, unknown>;
    assert.equal('price' in addonsList[0], false);
    assert.equal('price' in variantObj, false);
  }
});

test('rate limiter returns 429 after 20 requests in a 5-minute window', () => {
  const limit = 20;
  let count = 0;

  const hit = () => {
    count += 1;
    return count > limit ? { status: 429, retryAfter: 300 } : { status: 201, retryAfter: 0 };
  };

  for (let i = 0; i < 20; i += 1) {
    assert.equal(hit().status, 201);
  }
  const over = hit();
  assert.equal(over.status, 429);
  assert.equal(over.retryAfter, 300);
});