import {
  DEFAULT_DEEPTHI_CATEGORIES,
  DEFAULT_DEEPTHI_MENU,
  type DeepthiCategory,
  type DeepthiCompletedBill,
  type DeepthiMenuItem,
} from '@/lib/deepthis-catalog';
import {
  DEFAULT_JOYBOY_STATE,
  type JoyBoyOrderRecord,
  type JoyBoyStoreState,
} from '@/lib/joyboy-store';
import {
  readSupabaseKv,
  serializeKvWrite,
  writeSupabaseKv,
} from '@/lib/supabase-kv';

export interface DeepthisRunningBill {
  billId: string;
  serveCode: string;
  guestName: string;
  guestPhone?: string;
  tableName: string;
  itemsSummary: string;
  lineItems?: Array<{ name: string; qty: number; price: number }>;
  total: number;
  time: string;
  dateKey?: string;
  createdAt?: string;
  routedTo?: string;
  verifiedByWaiter?: string;
  verifiedAt?: string;
  verifiedSummary?: string;
  verifiedTotal?: number;
  status: 'running' | 'paid';
  served: boolean;
}

export interface DeepthisHeroConfig {
  brandTitle?: string;
  eyebrow?: string;
  headline: string;
  subtext: string;
  ctaLabel: string;
  secondaryLabel: string;
  traditionTag?: string;
  watermarkText?: string;
  topListTitle?: string;
  topListSubtitle?: string;
  menuTitle?: string;
  menuSubtitle?: string;
  heroImage: string;
}

export interface DeepthisServerState {
  categories: DeepthiCategory[];
  menuItems: DeepthiMenuItem[];
  promos: Array<{ id: string; title: string; code: string; discountText: string; active: boolean }>;
  heroBanners: Array<{ id: string; headline: string; subtext: string; image?: string; active?: boolean }>;
  heroConfig: DeepthisHeroConfig;
  runningBills: DeepthisRunningBill[];
  salesHistory: Array<DeepthiCompletedBill & { dateKey: string }>;
  updatedAt: number;
}

export interface JoyBoyRunningBill {
  billId: string;
  serveCode: string;
  guestName?: string;
  guestPhone?: string;
  tableName: string;
  itemsSummary: string;
  total: number;
  time: string;
  dateStr?: string;
  createdAt?: string;
  routedTo?: string;
  verifiedByWaiter?: string;
  verifiedAt?: string;
  verifiedSummary?: string;
  verifiedTotal?: number;
  status: 'running' | 'paid';
  served: boolean;
}

export interface JoyBoyOrderTimestamp {
  createdTime: string;
  paidTime?: string;
  dateKey: string;
  paymentMode?: 'UPI' | 'Cash';
  amountPaid?: number;
  changeGiven?: number;
}

export interface JoyBoyServerState {
  store: JoyBoyStoreState;
  runningBills: JoyBoyRunningBill[];
  extraHeroItems: Array<{ id: string; name: string; price: number; tag: string; image: string }>;
  aboutExtraBlocks: Array<{ id: string; title: string; paragraph: string; image: string }>;
  orderDateMap: Record<string, string>;
  orderTimestamps: Record<string, JoyBoyOrderTimestamp>;
  updatedAt: number;
}

const DEEPTHIS_KV_KEY = 'deepthis_sync_state';
const JOYBOY_KV_KEY = 'joyboy_sync_state';

const DEFAULT_DEEPTHIS_HERO: DeepthisHeroConfig = {
  brandTitle: "Deepthi's Pulao",
  eyebrow: 'AUTHENTIC VILLAGE KITCHEN',
  headline: 'Delicious Pulao Is Waiting For You',
  subtext:
    'Freshly dum-cooked village pulaos, aromatic spices, and homestyle meals crafted hot for your table.',
  ctaLabel: 'Food Menu',
  secondaryLabel: 'My Orders',
  traditionTag: 'TRADITION SERVED FRESH',
  watermarkText: 'Desi Good Food',
  topListTitle: 'Top List',
  topListSubtitle: 'Our mainstay menu',
  menuTitle: "Deepthi's Menu",
  menuSubtitle: 'Freshly prepared menu items',
  heroImage:
    'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=80',
};

function createDefaultDeepthisState(): DeepthisServerState {
  return {
    categories: DEFAULT_DEEPTHI_CATEGORIES,
    menuItems: DEFAULT_DEEPTHI_MENU,
    promos: [],
    heroBanners: [],
    heroConfig: DEFAULT_DEEPTHIS_HERO,
    runningBills: [],
    salesHistory: [],
    updatedAt: Date.now(),
  };
}

function createDefaultJoyBoyState(): JoyBoyServerState {
  return {
    store: DEFAULT_JOYBOY_STATE,
    runningBills: [],
    extraHeroItems: [],
    aboutExtraBlocks: [],
    orderDateMap: {},
    orderTimestamps: {},
    updatedAt: Date.now(),
  };
}

export async function readDeepthisServerState(): Promise<DeepthisServerState> {
  const { data } = await readSupabaseKv<Partial<DeepthisServerState>>(DEEPTHIS_KV_KEY);
  if (!data) {
    return createDefaultDeepthisState();
  }

  return {
    categories:
      Array.isArray(data.categories) && data.categories.length > 0
        ? data.categories
        : DEFAULT_DEEPTHI_CATEGORIES,
    menuItems:
      Array.isArray(data.menuItems) && data.menuItems.length > 0
        ? data.menuItems
        : DEFAULT_DEEPTHI_MENU,
    promos: Array.isArray(data.promos) ? data.promos : [],
    heroBanners: Array.isArray(data.heroBanners) ? data.heroBanners : [],
    heroConfig: data.heroConfig
      ? { ...DEFAULT_DEEPTHIS_HERO, ...data.heroConfig }
      : DEFAULT_DEEPTHIS_HERO,
    runningBills: Array.isArray(data.runningBills) ? data.runningBills : [],
    salesHistory: Array.isArray(data.salesHistory) ? data.salesHistory : [],
    updatedAt: Number(data.updatedAt) || Date.now(),
  };
}

export async function writeDeepthisServerState(
  updater: (prev: DeepthisServerState) => DeepthisServerState,
): Promise<DeepthisServerState> {
  return serializeKvWrite(DEEPTHIS_KV_KEY, async () => {
    const prev = await readDeepthisServerState();
    const next: DeepthisServerState = {
      ...updater(prev),
      updatedAt: Date.now(),
    };
    await writeSupabaseKv(DEEPTHIS_KV_KEY, next);
    return next;
  });
}

export async function upsertDeepthisBill(
  bill: DeepthisRunningBill,
): Promise<DeepthisServerState> {
  return writeDeepthisServerState((prev) => {
    const exists = prev.runningBills.some((b) => b.billId === bill.billId);
    const nextBills = exists
      ? prev.runningBills.map((b) => (b.billId === bill.billId ? bill : b))
      : [bill, ...prev.runningBills];
    return { ...prev, runningBills: nextBills };
  });
}

export async function readJoyBoyServerState(): Promise<JoyBoyServerState> {
  const { data } = await readSupabaseKv<Partial<JoyBoyServerState>>(JOYBOY_KV_KEY);
  if (!data) {
    return createDefaultJoyBoyState();
  }

  return {
    store: data.store
      ? {
          ...DEFAULT_JOYBOY_STATE,
          ...data.store,
          hero: { ...DEFAULT_JOYBOY_STATE.hero, ...(data.store.hero || {}) },
          about: { ...DEFAULT_JOYBOY_STATE.about, ...(data.store.about || {}) },
          promos: Array.isArray(data.store.promos)
            ? data.store.promos
            : DEFAULT_JOYBOY_STATE.promos,
          categories: Array.isArray(data.store.categories)
            ? data.store.categories
            : DEFAULT_JOYBOY_STATE.categories,
          menu: Array.isArray(data.store.menu)
            ? data.store.menu
            : DEFAULT_JOYBOY_STATE.menu,
          orders: Array.isArray(data.store.orders) ? data.store.orders : [],
        }
      : DEFAULT_JOYBOY_STATE,
    runningBills: Array.isArray(data.runningBills) ? data.runningBills : [],
    extraHeroItems: Array.isArray(data.extraHeroItems) ? data.extraHeroItems : [],
    aboutExtraBlocks: Array.isArray(data.aboutExtraBlocks)
      ? data.aboutExtraBlocks
      : [],
    orderDateMap:
      data.orderDateMap && typeof data.orderDateMap === 'object'
        ? data.orderDateMap
        : {},
    orderTimestamps:
      data.orderTimestamps && typeof data.orderTimestamps === 'object'
        ? data.orderTimestamps
        : {},
    updatedAt: Number(data.updatedAt) || Date.now(),
  };
}

export async function writeJoyBoyServerState(
  updater: (prev: JoyBoyServerState) => JoyBoyServerState,
): Promise<JoyBoyServerState> {
  return serializeKvWrite(JOYBOY_KV_KEY, async () => {
    const prev = await readJoyBoyServerState();
    const next: JoyBoyServerState = {
      ...updater(prev),
      updatedAt: Date.now(),
    };
    await writeSupabaseKv(JOYBOY_KV_KEY, next);
    return next;
  });
}

export async function upsertJoyBoyCustomerBillAndOrder(
  bill: JoyBoyRunningBill,
  order: JoyBoyOrderRecord,
): Promise<JoyBoyServerState> {
  return writeJoyBoyServerState((prev) => {
    const billExists = prev.runningBills.some((b) => b.billId === bill.billId);
    const nextBills = billExists
      ? prev.runningBills.map((b) => (b.billId === bill.billId ? bill : b))
      : [bill, ...prev.runningBills];

    const orderExists = prev.store.orders.some((o) => o.orderId === order.orderId);
    const nextOrders = orderExists
      ? prev.store.orders.map((o) => (o.orderId === order.orderId ? order : o))
      : [order, ...prev.store.orders];

    return {
      ...prev,
      runningBills: nextBills,
      store: {
        ...prev.store,
        orders: nextOrders,
        updatedAt: new Date().toISOString(),
      },
    };
  });
}
