import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signQrTableToken,
  verifyQrTableToken,
  createOwnershipToken,
  verifyOwnershipToken,
} from '../src/lib/qr-token';
import {
  DEFAULT_JOYBOY_STATE,
  JOYBOY_CATEGORY_ADDONS,
  computeAuthoritativeJoyBoyTotal,
  formatJoyBoyAddonCounts,
  getJoyBoyAddonPrice,
  parseJoyBoyAddonCounts,
  toRoundFigure,
} from '../src/lib/joyboy-store';
import {
  formatVariantLabel,
  safeImageUrl,
  sanitizeSheetCell,
} from '../src/lib/format';
import { placeOrderSchema } from '../src/lib/validation';

const TEST_SECRET = '0123456789abcdef0123456789abcdef-test-secret';

test('QR table signatures verify valid shop/table pairs and reject tampering', () => {
  const sig = signQrTableToken('deepthis', 'Parasurama', TEST_SECRET);
  assert.equal(verifyQrTableToken('deepthis', 'parasurama', sig, TEST_SECRET), true);
  assert.equal(verifyQrTableToken('deepthis', 'Hanuma', sig, TEST_SECRET), false);
  assert.equal(verifyQrTableToken('joyboy', 'Parasurama', sig, TEST_SECRET), false);
  assert.equal(verifyQrTableToken('deepthis', 'Parasurama', `${sig}x`, TEST_SECRET), false);

  const hubSig = signQrTableToken('hub', 'Parasurama', TEST_SECRET);
  assert.equal(verifyQrTableToken('joyboy', 'Parasurama', hubSig, TEST_SECRET), true);
});

test('bill ownership tokens bind strictly to shop, billId, and table', () => {
  const token = createOwnershipToken('joyboy', 'JB-1024', 'Garden Lounge', TEST_SECRET);
  assert.equal(verifyOwnershipToken(token, 'joyboy', 'JB-1024', 'Garden Lounge', TEST_SECRET), true);
  assert.equal(verifyOwnershipToken(token, 'joyboy', 'JB-9999', 'Garden Lounge', TEST_SECRET), false);
  assert.equal(verifyOwnershipToken(token, 'deepthis', 'JB-1024', 'Garden Lounge', TEST_SECRET), false);
  assert.equal(verifyOwnershipToken(token, 'joyboy', 'JB-1024', 'Other Table', TEST_SECRET), false);
});

test('JoyBoy authoritative server total matches UI add-on pricing and rounding', () => {
  const burger = DEFAULT_JOYBOY_STATE.menu[0];
  const shake = DEFAULT_JOYBOY_STATE.menu.find((m) => m.category === 'thickshakes')!;
  const periAddon = JOYBOY_CATEGORY_ADDONS.burgers.find((a) =>
    a.label.includes('Peri-Peri Glaze'),
  )!;
  const fudgeAddon = JOYBOY_CATEGORY_ADDONS.thickshakes.find((a) =>
    a.label.includes('Choco Fudge'),
  )!;

  assert.equal(getJoyBoyAddonPrice(periAddon.label), 20);
  assert.equal(getJoyBoyAddonPrice(fudgeAddon.label), 30);
  assert.equal(getJoyBoyAddonPrice('Unknown +₹1'), 0);

  const quantifiedAddon = formatJoyBoyAddonCounts(
    {
      'Extra Cheddar +₹30': 2,
      'Spicy Peri-Peri Glaze +₹20': 1,
    },
    JOYBOY_CATEGORY_ADDONS.burgers,
  );
  assert.equal(
    quantifiedAddon,
    '2x Extra Cheddar +₹30 • Spicy Peri-Peri Glaze +₹20',
  );
  assert.deepEqual(
    parseJoyBoyAddonCounts(quantifiedAddon, JOYBOY_CATEGORY_ADDONS.burgers),
    {
      'Extra Cheddar +₹30': 2,
      'Spicy Peri-Peri Glaze +₹20': 1,
    },
  );
  assert.equal(getJoyBoyAddonPrice(quantifiedAddon), 80);

  const multiAddonSummary = `1x ${burger.name} (${quantifiedAddon}), 1x ${shake.name} (${fudgeAddon.label})`;
  assert.equal(
    computeAuthoritativeJoyBoyTotal(multiAddonSummary, DEFAULT_JOYBOY_STATE.menu),
    toRoundFigure(toRoundFigure(burger.price) + 80 + toRoundFigure(shake.price) + 30),
  );

  const summary = `2x ${burger.name} (${periAddon.label}), 1x ${shake.name} (${fudgeAddon.label})`;
  const expected = toRoundFigure(
    (toRoundFigure(burger.price) + 20) * 2 + (toRoundFigure(shake.price) + 30),
  );
  assert.equal(
    computeAuthoritativeJoyBoyTotal(summary, DEFAULT_JOYBOY_STATE.menu),
    expected,
  );
});

test('format utilities prevent formula injection, SVG data URLs, and object interpolation', () => {
  assert.equal(sanitizeSheetCell('=CMD("calc")'), "'=CMD(\"calc\")");
  assert.equal(sanitizeSheetCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(sanitizeSheetCell('Fresh Mango Juice'), 'Fresh Mango Juice');

  assert.equal(safeImageUrl('data:image/svg+xml;base64,PHN2Zy8+'), '');
  assert.equal(safeImageUrl('javascript:alert(1)'), '');
  assert.equal(safeImageUrl('https://example.com/a.png'), 'https://example.com/a.png');

  assert.equal(formatVariantLabel({ size: '250g', price: 220 }), '250g');
  assert.equal(formatVariantLabel('500g'), '500g');
  assert.equal(formatVariantLabel(null), '');
});

test('placeOrderSchema supports df_items alongside or without main items while rejecting empty orders', () => {
  const dfOnly = placeOrderSchema.safeParse({
    table_number: 2,
    source: 'qr',
    items: [],
    df_items: [{ menu_item_id: 7, quantity: 2 }],
  });
  assert.equal(dfOnly.success, true);

  const emptyOrder = placeOrderSchema.safeParse({
    table_number: 2,
    source: 'qr',
    items: [],
    df_items: [],
  });
  assert.equal(emptyOrder.success, false);
});
