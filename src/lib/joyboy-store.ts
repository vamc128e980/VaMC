export interface JoyBoyPromoSlide {
  id: string;
  badge: string;
  text: string;
  active: boolean;
}

export interface JoyBoyCategory {
  id: string;
  label: string;
}

export const DEFAULT_JOYBOY_CATEGORIES: JoyBoyCategory[] = [
  { id: 'burgers', label: 'Burgers' },
  { id: 'thickshakes', label: 'Thickshakes' },
  { id: 'sides', label: 'Sides' },
];

export interface JoyBoyMenuItem {
  id: string;
  name: string;
  category: string;
  price: number;
  rating: number;
  uniqueness: string;
  description: string;
  image: string;
  isAvailable: boolean;
}

export interface JoyBoyHeroContent {
  brandName: string;
  badgeText: string;
  headlineTop: string;
  headlineAccent: string;
  subtitle: string;
  ctaText: string;
  heroImage: string;
  heroRating: number;
  heroItemName: string;
  heroUniqueness: string;
  heroPrice: number;
}

export interface JoyBoyAboutContent {
  badgeText: string;
  ownerName: string;
  ownerRole: string;
  ownerPhoto: string;
  storyTitle: string;
  storyBody: string;
  burgerCraftPhoto: string;
  burgerCraftCaption: string;
  shakeCraftPhoto: string;
  shakeCraftCaption: string;
}

export interface JoyBoyOrderRecord {
  orderId: string;
  guestName: string;
  tableOrMode: string;
  itemsSummary: string;
  total: number;
  time: string;
  status: 'preparing' | 'served' | 'paid';
}

export interface JoyBoyStoreState {
  hero: JoyBoyHeroContent;
  promos: JoyBoyPromoSlide[];
  categories?: JoyBoyCategory[];
  menu: JoyBoyMenuItem[];
  about: JoyBoyAboutContent;
  orders: JoyBoyOrderRecord[];
  updatedAt: string;
}

export const JOYBOY_STORAGE_KEY = 'vamc_joyboy_qsr_v2';
export const JOYBOY_CHANNEL = 'vamc_joyboy_qsr_channel_v2';

export function getResolvedJoyBoyCategories(
  store: Pick<JoyBoyStoreState, 'categories' | 'menu'>,
): JoyBoyCategory[] {
  const base =
    Array.isArray(store.categories) && store.categories.length > 0
      ? store.categories
      : DEFAULT_JOYBOY_CATEGORIES;
  const seen = new Set<string>();
  const result: JoyBoyCategory[] = [];

  for (const cat of base) {
    const id = String(cat?.id || '').trim().toLowerCase();
    const label = String(cat?.label || '').trim();
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, label });
  }

  for (const item of store.menu ?? []) {
    const catId = String(item?.category || '').trim().toLowerCase();
    if (!catId || seen.has(catId)) continue;
    seen.add(catId);
    const label = catId
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    result.push({ id: catId, label: label || catId });
  }

  return result.length > 0 ? result : DEFAULT_JOYBOY_CATEGORIES;
}

export const DEFAULT_JOYBOY_STATE: JoyBoyStoreState = {
  hero: {
    brandName: 'JoyBoy.',
    badgeText: 'The Original Craft Burger & Shake',
    headlineTop: 'Savory &',
    headlineAccent: 'Delicious',
    subtitle:
      'Hand-pressed crispy chicken burgers, smoked cheddar melts, and ultra-dense gelato thickshakes—crafted fresh on order.',
    ctaText: 'Order Signature',
    heroImage:
      'https://pngimg.com/uploads/burger_sandwich/burger_sandwich_PNG4135.png',
    heroRating: 4.9,
    heroItemName: 'Hot Crispy Chicken Burger',
    heroUniqueness: '24-Hr Buttermilk Brine • Brioche Bun',
    heroPrice: 219,
  },
  categories: DEFAULT_JOYBOY_CATEGORIES,
  promos: [
    {
      id: 'pr-1',
      badge: 'COMBO',
      text: 'Double Crispy Chicken Burger + Belgian Chocolate Thickshake @ ₹349',
      active: true,
    },
    {
      id: 'pr-2',
      badge: 'FRESH',
      text: '100% Farm-Fresh Hand-Pressed Patties • Zero Frozen Fillers',
      active: true,
    },
    {
      id: 'pr-3',
      badge: 'PRIVACY',
      text: 'QR Table Ordering • Guest number auto-wiped right after payment',
      active: true,
    },
  ],
  menu: [
    {
      id: 'jb-b1',
      name: 'Hot Crispy Chicken Burger',
      category: 'burgers',
      price: 219,
      rating: 4.9,
      uniqueness: '24-Hr Buttermilk Brine • Brioche Bun',
      description:
        'Double-crunch spicy thigh fillet, smoked cheddar melt, house garlic aioli, and crisp iceberg in toasted butter brioche.',
      image:
        'https://pngimg.com/uploads/burger_sandwich/burger_sandwich_PNG4135.png',
      isAvailable: true,
    },
    {
      id: 'jb-b2',
      name: 'Fiery Peri-Peri Smash',
      category: 'burgers',
      price: 249,
      rating: 4.8,
      uniqueness: 'Char-Grilled Glaze • Jalapeño Relish',
      description:
        'Twin seared chicken smash patties lacquered in roasted peri-peri reduction, Monterey Jack, and pickled jalapeños.',
      image:
        'https://pngimg.com/uploads/burger_sandwich/burger_sandwich_PNG4114.png',
      isAvailable: true,
    },
    {
      id: 'jb-b3',
      name: 'Double Cheddar Melt',
      category: 'burgers',
      price: 239,
      rating: 4.7,
      uniqueness: 'Aged Smoked Cheddar • Garlic Aioli',
      description:
        'Crispy herb-crusted fillet layered with caramelized onions, molten cheddar slices, and house smoky sauce.',
      image:
        'https://pngimg.com/uploads/burger_sandwich/burger_sandwich_PNG4152.png',
      isAvailable: true,
    },
    {
      id: 'jb-s1',
      name: 'Belgian Dark Choco Shake',
      category: 'thickshakes',
      price: 179,
      rating: 4.9,
      uniqueness: '70% Couverture Ganache • Gelato',
      description:
        'Ultra-dense hand-spun dark chocolate gelato blended with roasted cocoa nibs and fudge drizzle.',
      image:
        'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=700&q=85',
      isAvailable: true,
    },
    {
      id: 'jb-s2',
      name: 'Salted Caramel Biscoff',
      category: 'thickshakes',
      price: 189,
      rating: 4.8,
      uniqueness: 'Caramelized Biscuit • Sea Salt',
      description:
        'Velvety vanilla bean gelato spun with lotus biscuit butter and topped with toasted biscuit shards.',
      image:
        'https://images.unsplash.com/photo-1579954115545-a95591f28bfc?auto=format&fit=crop&w=700&q=85',
      isAvailable: true,
    },
    {
      id: 'jb-f1',
      name: 'Loaded Peri-Peri Fries',
      category: 'sides',
      price: 139,
      rating: 4.6,
      uniqueness: 'Double-Blanched Skin-On Fries',
      description:
        'Crisp golden skin-on fries dusted in smoked paprika and drizzled with warm cheese fondue.',
      image:
        'https://pngimg.com/uploads/fries/fries_PNG48.png',
      isAvailable: true,
    },
  ],
  about: {
    badgeText: 'JoyBoy Craft Kitchen',
    ownerName: 'Founder & Pitmaster',
    ownerRole: 'Head of Craft & Flavors',
    ownerPhoto:
      'https://images.unsplash.com/photo-1577219491135-ce391730fb2c?auto=format&fit=crop&w=800&q=85',
    storyTitle: 'Crafted From Scratch, Never Frozen',
    storyBody:
      'Every JoyBoy burger begins with fresh-baked butter brioche, 24-hour marinated chicken cuts, and house-whisked sauces—paired with slow-churned gelato thickshakes.',
    burgerCraftPhoto:
      'https://images.unsplash.com/photo-1551782450-a2132b4ba21d?auto=format&fit=crop&w=900&q=85',
    burgerCraftCaption: 'High-heat sear & toasted butter brioche assembly',
    shakeCraftPhoto:
      'https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=900&q=85',
    shakeCraftCaption: 'Dense gelato thickshakes spun to order',
  },
  orders: [],
  updatedAt: new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  }),
};

export interface JoyBoyAddonOption {
  label: string;
  price: number;
}

export const JOYBOY_CATEGORY_ADDONS: Record<'burgers' | 'thickshakes' | 'sides', JoyBoyAddonOption[]> = {
  burgers: [
    { label: 'Classic (No Extra)', price: 0 },
    { label: 'Extra Cheddar +₹30', price: 30 },
    { label: 'Spicy Peri-Peri Glaze +₹20', price: 20 },
    { label: 'Crispy Jalapeños +₹20', price: 20 },
  ],
  thickshakes: [
    { label: 'Classic (No Extra)', price: 0 },
    { label: 'Extra Scoop Ice Cream +₹40', price: 40 },
    { label: 'Whipped Cream Swirl +₹20', price: 20 },
    { label: 'Warm Choco Fudge +₹30', price: 30 },
  ],
  sides: [
    { label: 'Classic (No Extra)', price: 0 },
    { label: 'Warm Cheese Dip +₹30', price: 30 },
    { label: 'Peri-Peri Dust +₹10', price: 10 },
    { label: 'Garlic Herb Aioli +₹20', price: 20 },
  ],
};

const CANONICAL_ADDON_PRICES = new Map<string, number>();
for (const opts of Object.values(JOYBOY_CATEGORY_ADDONS)) {
  for (const opt of opts) {
    const clean = opt.label.toLowerCase();
    CANONICAL_ADDON_PRICES.set(clean, opt.price);
    const bare = clean.replace(/\s*\+₹\d+\s*$/, '').trim();
    if (!CANONICAL_ADDON_PRICES.has(bare)) {
      CANONICAL_ADDON_PRICES.set(bare, opt.price);
    }
  }
}

export function getJoyBoyAddonsForItem(
  item: Pick<JoyBoyMenuItem, 'name' | 'category'>,
): JoyBoyAddonOption[] {
  const cat = (item.category || '').toLowerCase();
  const title = (item.name || '').toLowerCase();
  if (cat.includes('shake') || title.includes('shake') || title.includes('biscoff')) {
    return JOYBOY_CATEGORY_ADDONS.thickshakes;
  }
  if (cat.includes('side') || title.includes('fries') || title.includes('nugget')) {
    return JOYBOY_CATEGORY_ADDONS.sides;
  }
  return JOYBOY_CATEGORY_ADDONS.burgers;
}

export function toRoundFigure(amount: number): number {
  const safe = Math.max(0, Number(amount) || 0);
  if (safe === 0) return 0;
  return Math.round(safe / 10) * 10;
}

export function getJoyBoySingleAddonPrice(addon?: string | null): number {
  const raw = String(addon || '').trim();
  if (!raw || raw === 'Standard' || raw === 'Classic (No Extra)') return 0;
  const lower = raw.toLowerCase();
  const exact = CANONICAL_ADDON_PRICES.get(lower);
  if (exact !== undefined) return exact;
  const bare = lower.replace(/\s*\+₹\d+\s*$/, '').trim();
  const matchedBare = CANONICAL_ADDON_PRICES.get(bare);
  if (matchedBare !== undefined) return matchedBare;
  if (lower.includes('extra cheddar')) return 30;
  if (lower.includes('peri-peri glaze')) return 20;
  if (lower.includes('jalape')) return 20;
  if (lower.includes('extra scoop')) return 40;
  if (lower.includes('whipped cream')) return 20;
  if (lower.includes('choco fudge')) return 30;
  if (lower.includes('cheese dip')) return 30;
  if (lower.includes('peri-peri dust')) return 10;
  if (lower.includes('garlic herb aioli')) return 20;
  return 0;
}

/**
 * Splits a multi-addon label string (e.g. "2x Extra Cheddar +₹30 • Crispy Jalapeños +₹20")
 * into normalized { label, qty } counts keyed by canonical option label when available.
 */
export function parseJoyBoyAddonCounts(
  addon?: string | null,
  options?: JoyBoyAddonOption[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  const raw = String(addon || '').trim();
  if (!raw || raw === 'Standard' || raw === 'Classic (No Extra)') {
    return counts;
  }

  const segments = raw
    .split(/[•;,]/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    const qtyMatch = seg.match(/^(\d+)[x×]\s+(.*)$/i);
    const qty = qtyMatch ? Math.max(1, Math.min(20, Number(qtyMatch[1]) || 1)) : 1;
    const labelPart = (qtyMatch ? qtyMatch[2] : seg).trim();
    if (!labelPart || labelPart === 'Classic (No Extra)' || labelPart === 'Standard') {
      continue;
    }

    let resolvedLabel = labelPart;
    if (options && options.length > 0) {
      const targetBare = labelPart.toLowerCase().replace(/\s*\+₹\d+\s*$/, '').trim();
      const matched = options.find((opt) => {
        const optLower = opt.label.toLowerCase();
        const optBare = optLower.replace(/\s*\+₹\d+\s*$/, '').trim();
        return optLower === labelPart.toLowerCase() || optBare === targetBare;
      });
      if (matched) {
        if (matched.price <= 0) continue;
        resolvedLabel = matched.label;
      }
    }

    counts[resolvedLabel] = Math.min(20, (counts[resolvedLabel] || 0) + qty);
  }

  return counts;
}

/**
 * Formats an add-on quantity map back into a single deterministic summary string.
 */
export function formatJoyBoyAddonCounts(
  counts: Record<string, number>,
  options?: JoyBoyAddonOption[],
): string {
  const entries: Array<[string, number]> = [];
  const seen = new Set<string>();

  if (options && options.length > 0) {
    for (const opt of options) {
      if (opt.price <= 0) continue;
      const qty = Math.max(0, Math.min(20, Math.floor(Number(counts[opt.label] || 0))));
      if (qty > 0) {
        entries.push([opt.label, qty]);
        seen.add(opt.label);
      }
    }
  }

  for (const [label, rawQty] of Object.entries(counts)) {
    if (seen.has(label) || !label || label === 'Classic (No Extra)' || label === 'Standard') {
      continue;
    }
    const qty = Math.max(0, Math.min(20, Math.floor(Number(rawQty || 0))));
    if (qty > 0) entries.push([label, qty]);
  }

  if (entries.length === 0) return 'Classic (No Extra)';
  return entries
    .map(([label, qty]) => (qty > 1 ? `${qty}x ${label}` : label))
    .join(' • ');
}

export function getJoyBoyAddonPrice(addon?: string | null): number {
  const raw = String(addon || '').trim();
  if (!raw || raw === 'Standard' || raw === 'Classic (No Extra)') return 0;

  const segments = raw
    .split(/[•;,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return 0;

  let total = 0;
  for (const seg of segments) {
    const qtyMatch = seg.match(/^(\d+)[x×]\s+(.*)$/i);
    const qty = qtyMatch ? Math.max(1, Math.min(20, Number(qtyMatch[1]) || 1)) : 1;
    const labelPart = (qtyMatch ? qtyMatch[2] : seg).trim();
    total += getJoyBoySingleAddonPrice(labelPart) * qty;
  }
  return total;
}

/**
 * Splits a comma-separated items summary into top-level item strings while ignoring commas inside parentheses.
 */
export function splitJoyBoySummaryParts(summary: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < summary.length; i += 1) {
    const ch = summary[i];
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')' && depth > 0) {
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      const rest = summary.slice(i + 1);
      if (/^\s*\d+[x×]\s/i.test(rest)) {
        const segment = summary.slice(start, i).trim();
        if (segment) parts.push(segment);
        start = i + 1;
      }
    }
  }

  const tail = summary.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

export function computeAuthoritativeJoyBoyTotal(
  itemsSummary: string,
  menu: JoyBoyStoreState['menu'],
): number | null {
  const cleanSummary = itemsSummary.replace(/\[(?:Code\s+[^\]]+|PAID)\]\s*/gi, '').trim();
  const parts = splitJoyBoySummaryParts(cleanSummary);
  if (parts.length === 0) return null;

  let total = 0;
  for (const part of parts) {
    const match = part.match(/^(\d+)[x×]\s+(.*)$/i);
    if (!match) return null;
    const qty = Math.max(1, Number(match[1]) || 1);
    const rest = match[2].trim();
    const noteMatch = rest.match(/^(.*?)\s*\(([^)]+)\)$/);
    const dishName = (noteMatch ? noteMatch[1] : rest).trim().toLowerCase();
    const addon = noteMatch ? noteMatch[2].trim() : null;
    const dish = menu.find(
      (m) => m.name.trim().toLowerCase() === dishName && m.isAvailable !== false,
    );
    if (!dish) return null;
    total += (toRoundFigure(Number(dish.price || 0)) + getJoyBoyAddonPrice(addon)) * qty;
  }
  return toRoundFigure(total);
}

let cachedJoyBoyState: JoyBoyStoreState = DEFAULT_JOYBOY_STATE;

export function readJoyBoyStore(): JoyBoyStoreState {
  return cachedJoyBoyState;
}

export function writeJoyBoyStore(
  next: JoyBoyStoreState,
  source = 'joyboy',
): JoyBoyStoreState {
  const stamped: JoyBoyStoreState = {
    ...next,
    updatedAt: new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };

  cachedJoyBoyState = stamped;

  if (typeof window !== 'undefined') {
    try {
      const bc = new BroadcastChannel(JOYBOY_CHANNEL);
      bc.postMessage({ source, state: stamped, ts: Date.now() });
      bc.close();
    } catch {
      // Ignore if unsupported
    }
  }

  return stamped;
}