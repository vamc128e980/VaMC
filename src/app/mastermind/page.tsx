'use client';

import { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Radio,
  UtensilsCrossed,
  LayoutGrid,
  History,
  KeyRound,
  LogOut,
  Plus,
  Minus,
  Edit3,
  Trash2,
  Search,
  FolderPlus,
  CheckCircle2,
  X,
  Calendar as CalendarIcon,
  RefreshCw,
  Upload,
  Banknote,
  Smartphone,
  Wallet,
  Copy,
  Sparkles,
  Image as ImageIcon,
  Power,
  Star,
  MoreHorizontal,
  ShieldCheck,
  UserCheck,
  ExternalLink,
  Lock,
} from 'lucide-react';
import {
  DeepthiCategory,
  DeepthiMenuItem,
  DeepthiCompletedBill,
  DEFAULT_DEEPTHI_CATEGORIES,
  DEFAULT_DEEPTHI_MENU,
  STORAGE_KEYS,
  broadcastDeepthiSync,
} from '@/lib/deepthis-catalog';
import {
  DEEPTHIS_ORDERING_KEY,
  fetchServerShopStatus,
  saveServerShopStatus,
} from '@/lib/shop-status-client';
import {
  emitShopRealtimePing,
  subscribeShopRealtimePing,
} from '@/lib/realtime';
import { playNewOrderChime } from '@/lib/live-sound';

type MastermindSectionTab = 'live-orders' | 'menu' | 'overview' | 'history';
type MenuSubSection = 'menu-edits' | 'categories' | 'promos' | 'hero-banner';

type EditableMenuItem = DeepthiMenuItem & { image?: string };

interface OrderLineDetail {
  name: string;
  qty: number;
  price: number;
}

interface RunningBillRecord {
  billId: string;
  serveCode: string;
  guestName: string;
  guestPhone: string;
  tableName: string;
  itemsSummary: string;
  lineItems?: OrderLineDetail[];
  total: number;
  time: string;
  dateKey?: string;
  routedTo?: string;
  verifiedByWaiter?: string;
  verifiedAt?: string;
  status: 'running' | 'paid';
  served: boolean;
}

interface LinkedWaiterAccount {
  id: number;
  identifier: string;
  name: string;
}

interface PromoBannerEntry {
  id: string;
  title: string;
  code: string;
  discountText: string;
  active: boolean;
}

interface HeroBannerEntry {
  id: string;
  headline: string;
  subtext: string;
  image?: string;
}

interface HeroConfigFields {
  brandTitle: string;
  eyebrow: string;
  headline: string;
  subtext: string;
  ctaLabel: string;
  secondaryLabel: string;
  traditionTag: string;
  watermarkText: string;
  topListTitle: string;
  topListSubtitle: string;
  menuTitle: string;
  menuSubtitle: string;
  heroImage: string;
}

const DEFAULT_HERO_CONFIG: HeroConfigFields = {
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

interface ExtendedCompletedBill extends DeepthiCompletedBill {
  dateKey?: string;
}

type PendingDeleteTarget =
  | { kind: 'category'; category: DeepthiCategory; linkedCount: number }
  | { kind: 'item'; item: DeepthiMenuItem }
  | { kind: 'promo'; promo: PromoBannerEntry }
  | { kind: 'hero'; hero: HeroBannerEntry }
  | null;

const RUNNING_BILLS_KEY = 'vamc_deepthis_qr_running_bills_v1';
const PROMOS_STORAGE_KEY = 'vamc_deepthis_promos_v1';
const HERO_STORAGE_KEY = 'vamc_deepthis_hero_banners_v1';
const getTodayIstDay = (): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '12';
  const d = parts.find((p) => p.type === 'day')?.value ?? '09';
  return `${y}-${m}-${d}`;
};

const sanitizeTsvCell = (value: unknown): string => {
  const raw = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!raw) return '';
  return /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
};

const DEFAULT_CALENDAR_DAY = getTodayIstDay();
const FALLBACK_MEAL_IMAGE =
  'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=600&q=80';

const orielSpring = {
  type: 'spring' as const,
  stiffness: 560,
  damping: 38,
  mass: 0.55,
};

const orielQuickSpring = {
  type: 'spring' as const,
  stiffness: 620,
  damping: 40,
  mass: 0.5,
};

const tabSectionTransition = {
  duration: 0.14,
  ease: [0.22, 1, 0.36, 1] as const,
};

/**
 * Isolated 1-second IST clock so ticking never re-renders the Mastermind workspace.
 */
const MastermindLiveClock = memo(function MastermindLiveClock() {
  const [nowClock, setNowClock] = useState<Date>(() => new Date());

  useEffect(() => {
    setNowClock(new Date());
    const interval = window.setInterval(() => {
      setNowClock(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const seconds = nowClock.getSeconds();
  const minutes = nowClock.getMinutes() + seconds / 60;
  const hours = (nowClock.getHours() % 12) + minutes / 60;
  const secDeg = (seconds * 6).toFixed(2);
  const minDeg = (minutes * 6).toFixed(2);
  const hourDeg = (hours * 30).toFixed(2);
  const digitalTimeString = nowClock.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  return (
    <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <div
          aria-label="Analog clock"
          className="glass w-6 h-6 rounded-full relative flex items-center justify-center shrink-0"
        >
          <span
            style={{
              transform: `translate(-50%, -100%) rotate(${hourDeg}deg)`,
            }}
            className="w-[1.5px] h-1.5 bg-[#FFFFFF] rounded-full origin-bottom absolute left-1/2 top-1/2"
          />
          <span
            style={{
              transform: `translate(-50%, -100%) rotate(${minDeg}deg)`,
            }}
            className="w-[1.5px] h-2 bg-[#BABABA] rounded-full origin-bottom absolute left-1/2 top-1/2"
          />
          <span
            style={{
              transform: `translate(-50%, -100%) rotate(${secDeg}deg)`,
            }}
            className="w-[1px] h-2.5 bg-[#FF6D29] rounded-full origin-bottom absolute left-1/2 top-1/2"
          />
          <span className="w-1 h-1 rounded-full bg-[#FFFFFF] z-10" />
        </div>
        <span className="text-[11px] font-medium text-[#BABABA]">
          Live IST
        </span>
      </div>
      <span
        suppressHydrationWarning
        className="font-semibold text-[#FFFFFF] tabular-nums"
      >
        {digitalTimeString}
      </span>
    </div>
  );
});

const HEADER_TABS: ReadonlyArray<{
  id: MastermindSectionTab;
  label: string;
  icon: typeof Radio;
}> = [
  { id: 'live-orders', label: 'Live Orders', icon: Radio },
  { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'history', label: 'Order History', icon: History },
];

const MENU_SUB_TABS: ReadonlyArray<{
  id: MenuSubSection;
  label: string;
}> = [
  { id: 'menu-edits', label: 'Menu Edits' },
  { id: 'categories', label: 'Categories' },
  { id: 'promos', label: 'Promo Edits' },
  { id: 'hero-banner', label: 'Hero Banner' },
];

function buildLast7DaysWindow(endDateStr: string): Array<{
  dateKey: string;
  day: string;
}> {
  const baseDate = new Date(`${endDateStr}T00:00:00Z`);
  const anchor = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;
  const out: Array<{ dateKey: string; day: string }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(anchor.getTime() - offset * 86400000);
    const dateKey = dt.toISOString().slice(0, 10);
    const day = dt.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      timeZone: 'UTC',
    });
    out.push({ dateKey, day });
  }
  return out;
}

function getItemImageSrc(item: { image?: string }): string {
  const raw = typeof item.image === 'string' ? item.image.trim() : '';
  if (
    raw.startsWith('https://') ||
    raw.startsWith('http://') ||
    raw.startsWith('/') ||
    /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,/i.test(raw)
  ) {
    return raw;
  }
  return FALLBACK_MEAL_IMAGE;
}

function getOrderLines(
  bill: {
    itemsSummary: string;
    total: number;
    lineItems?: Array<{
      name: string;
      quantity?: number;
      qty?: number;
      price: number;
    }>;
  },
  catalogMenu?: Array<{ name: string; price: number }>,
): OrderLineDetail[] {
  if (Array.isArray(bill.lineItems) && bill.lineItems.length > 0) {
    return bill.lineItems.map((l) => ({
      name: l.name,
      qty: Math.max(1, Number(l.quantity ?? l.qty ?? 1) || 1),
      price: Number(l.price) || 0,
    }));
  }
  const cleaned = bill.itemsSummary.replace(/^\[Code [^\]]+\]\s*/i, '').trim();
  if (!cleaned) {
    return [{ name: 'Item', qty: 1, price: bill.total }];
  }
  const parts = cleaned
    .split(/,\s*(?=\d+[x×]\s)|,|•|\+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = parts.map((part) => {
    const qtyMatch = part.match(/^(\d+)\s*[x×]\s*(.+)$/i);
    const qty = qtyMatch ? Math.max(1, parseInt(qtyMatch[1], 10) || 1) : 1;
    const rawName = (qtyMatch ? qtyMatch[2] : part).trim();
    const matchedDish = catalogMenu?.find(
      (m) => m.name.trim().toLowerCase() === rawName.toLowerCase(),
    );
    return {
      qty,
      name: rawName,
      matchedPrice: matchedDish ? Number(matchedDish.price || 0) : null,
    };
  });
  const totalQty = parsed.reduce((sum, p) => sum + p.qty, 0);
  const fallbackUnit = Math.round(bill.total / Math.max(1, totalQty));
  return parsed.map((p) => ({
    qty: p.qty,
    name: p.name,
    price: p.matchedPrice !== null ? p.matchedPrice : fallbackUnit,
  }));
}

function buildCalendarMonthGrid(yearMonth: string): Array<{
  dayNum: number;
  dateStr: string;
}> {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10) || 2026;
  const monthIdx = (parseInt(mStr, 10) || 12) - 1;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const list: Array<{ dayNum: number; dateStr: string }> = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const mm = String(monthIdx + 1).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    list.push({ dayNum: d, dateStr: `${year}-${mm}-${dd}` });
  }
  return list;
}

export default function MastermindPage() {
  const router = useRouter();

  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState<MastermindSectionTab>('live-orders');
  const [menuSubTab, setMenuSubTab] = useState<MenuSubSection>('menu-edits');
  const lastServerSyncKeyRef = useRef<string | null>(null);
  const [calendarDate, setCalendarDate] = useState<string>(DEFAULT_CALENDAR_DAY);
  const [calendarMonth, setCalendarMonth] = useState<string>('2026-12');
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [categories, setCategories] = useState<DeepthiCategory[]>(
    DEFAULT_DEEPTHI_CATEGORIES,
  );
  const [menuItems, setMenuItems] = useState<DeepthiMenuItem[]>(
    DEFAULT_DEEPTHI_MENU,
  );
  const [promos, setPromos] = useState<PromoBannerEntry[]>([]);
  const [heroBanners, setHeroBanners] = useState<HeroBannerEntry[]>([]);
  const [heroConfig, setHeroConfig] = useState<HeroConfigFields>(DEFAULT_HERO_CONFIG);
  const heroConfigFileRef = useRef<HTMLInputElement | null>(null);
  const [orderingEnabled, setOrderingEnabled] = useState<boolean>(true);
  const [isTogglingOrdering, setIsTogglingOrdering] = useState<boolean>(false);
  const isTogglingOrderingRef = useRef<boolean>(false);
  const [salesHistory, setSalesHistory] = useState<ExtendedCompletedBill[]>(
    [],
  );
  const [runningBills, setRunningBills] = useState<RunningBillRecord[]>([]);

  const [selectedLiveOrderId, setSelectedLiveOrderId] = useState<string | null>(
    null,
  );
  const [selectedPayMethod, setSelectedPayMethod] = useState<'cash' | 'upi'>(
    'upi',
  );
  const [showCashBox, setShowCashBox] = useState(false);
  const [cashGivenInput, setCashGivenInput] = useState<string>('');
  const [linkedWaiters, setLinkedWaiters] = useState<LinkedWaiterAccount[]>([]);
  const [waiterPinInput, setWaiterPinInput] = useState('');
  const [selectedWaiterIdentifier, setSelectedWaiterIdentifier] = useState('');
  const [pinVerifyError, setPinVerifyError] = useState('');
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);

  const [selectedHistoryBill, setSelectedHistoryBill] =
    useState<ExtendedCompletedBill | null>(null);

  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const knownBillIdsRef = useRef<Set<string>>(new Set());
  const initialBillsSyncedRef = useRef<boolean>(false);

  const [showCatModal, setShowCatModal] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showHeaderMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        headerMenuRef.current &&
        !headerMenuRef.current.contains(e.target as Node)
      ) {
        setShowHeaderMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [showHeaderMenu]);
  const [editingCat, setEditingCat] = useState<DeepthiCategory | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<EditableMenuItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemImage, setItemImage] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemCat, setItemCat] = useState<string>('signature_pulaos');
  const [itemTeluguTag, setItemTeluguTag] = useState('');
  const [itemFoodType, setItemFoodType] = useState<'veg' | 'non_veg'>('non_veg');
  const [itemIsStar, setItemIsStar] = useState(false);
  const [itemAvailable, setItemAvailable] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [showPromoModal, setShowPromoModal] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromoBannerEntry | null>(
    null,
  );
  const [promoTitle, setPromoTitle] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoDiscount, setPromoDiscount] = useState('');

  const [showHeroModal, setShowHeroModal] = useState(false);
  const [editingHero, setEditingHero] = useState<HeroBannerEntry | null>(null);
  const [heroHeadline, setHeroHeadline] = useState('');
  const [heroSubtext, setHeroSubtext] = useState('');
  const [heroImage, setHeroImage] = useState('');
  const heroFileRef = useRef<HTMLInputElement | null>(null);

  const [pendingDelete, setPendingDelete] = useState<PendingDeleteTarget>(null);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [loginIdInput, setLoginIdInput] = useState('');
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/mastermind', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data?.authenticated) {
          router.replace('/mastermind/login');
          return;
        }
        if (data.identifier) {
          setLoginIdInput(String(data.identifier));
        }
        setAuthenticated(true);
      } catch {
        if (active) router.replace('/mastermind/login');
      } finally {
        if (active) setAuthChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const loadData = useCallback(() => {
    // Operational catalog, bills, and sales history are hydrated from Supabase via /api/deepthis/sync.
    try {
      localStorage.removeItem('vamc_mastermind_local_creds_v1');
    } catch {
      // Ignore
    }
  }, []);

  const pushDeepthisToServer = useCallback(
    async (
      action: 'catalog_update' | 'bills_update',
      payload: Record<string, unknown>,
    ) => {
      try {
        const res = await fetch('/api/deepthis/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action, ...payload }),
        });
        if (res.ok) {
          emitShopRealtimePing('deepthis');
        }
      } catch {
        // Offline / transient network error; local state remains intact
      }
    },
    [],
  );

  const fetchLinkedWaiters = useCallback(async () => {
    try {
      const res = await fetch('/api/mastermind/verify-pin', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { waiters?: LinkedWaiterAccount[] };
      if (Array.isArray(data.waiters)) {
        setLinkedWaiters(data.waiters);
      }
    } catch {
      // Ignore transient directory error
    }
  }, []);

  const syncFromServer = useCallback(
    async (showSyncToast = false) => {
      try {
        const res = await fetch('/api/deepthis/sync', {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          categories?: DeepthiCategory[];
          menuItems?: DeepthiMenuItem[];
          promos?: PromoBannerEntry[];
          heroBanners?: HeroBannerEntry[];
          heroConfig?: Partial<HeroConfigFields>;
          runningBills?: RunningBillRecord[];
          salesHistory?: ExtendedCompletedBill[];
          orderingEnabled?: boolean;
          updatedAt?: number;
        };

        const syncKey =
          typeof data.updatedAt === 'number' && data.updatedAt > 0
            ? `${data.updatedAt}:${String(data.orderingEnabled ?? '')}`
            : null;
        if (
          !showSyncToast &&
          syncKey !== null &&
          lastServerSyncKeyRef.current === syncKey
        ) {
          return;
        }
        if (syncKey !== null) {
          lastServerSyncKeyRef.current = syncKey;
        }

        if (typeof data.orderingEnabled === 'boolean') {
          const nextOrdering = data.orderingEnabled;
          setOrderingEnabled((prev) =>
            prev === nextOrdering ? prev : nextOrdering,
          );
        }
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setCategories(data.categories);
        }
        if (Array.isArray(data.menuItems) && data.menuItems.length > 0) {
          setMenuItems(data.menuItems);
        }
        if (Array.isArray(data.promos)) {
          setPromos(data.promos);
        }
        if (Array.isArray(data.heroBanners)) {
          setHeroBanners(data.heroBanners);
        }
        if (data.heroConfig && typeof data.heroConfig === 'object') {
          setHeroConfig((prev) => ({
            ...prev,
            ...data.heroConfig,
          }));
        }
        if (Array.isArray(data.runningBills)) {
          const normalized = data.runningBills.map((r) => ({
            ...r,
            dateKey: r.dateKey || DEFAULT_CALENDAR_DAY,
          }));
          const activeIds = normalized
            .filter((b) => b.status === 'running')
            .map((b) => b.billId);
          if (initialBillsSyncedRef.current) {
            const hasNew = activeIds.some(
              (id) => !knownBillIdsRef.current.has(id),
            );
            if (hasNew) {
              playNewOrderChime();
              notify("New Deepthi's table order received!");
            }
          }
          knownBillIdsRef.current = new Set(activeIds);
          initialBillsSyncedRef.current = true;
          setRunningBills(normalized);
        }
        if (Array.isArray(data.salesHistory)) {
          setSalesHistory(data.salesHistory);
        }
        if (showSyncToast) {
          notify('Synced live with server');
        }
      } catch {
        // Ignore transient fetch errors
      }
    },
    [notify],
  );

  const handleToggleOrdering = useCallback(async () => {
    if (isTogglingOrderingRef.current) return;
    isTogglingOrderingRef.current = true;
    setIsTogglingOrdering(true);
    const next = !orderingEnabled;
    setOrderingEnabled(next);
    try {
      for (const chName of [STORAGE_KEYS.CHANNEL_NAME, 'vamc_mastermind_sync']) {
        try {
          const ch = new BroadcastChannel(chName);
          ch.postMessage({
            type: 'deepthis_ordering_toggle',
            orderingEnabled: next,
            at: Date.now(),
          });
          ch.close();
        } catch {
          // Ignore channel error
        }
      }
      notify(
        next
          ? "Deepthi's ordering ON — customers can place orders"
          : "Deepthi's ordering OFF — Explore Menu & Not Available mode",
      );

      const saved = await saveServerShopStatus('deepthis', next);
      if (!saved.ok) {
        setOrderingEnabled(!next);
        notify('Failed to sync Deepthi ordering toggle to server');
      }
    } finally {
      isTogglingOrderingRef.current = false;
      setIsTogglingOrdering(false);
    }
  }, [notify, orderingEnabled]);

  const handleRealtimeRefresh = useCallback(() => {
    setIsRefreshing(true);
    lastServerSyncKeyRef.current = null;
    loadData();
    void syncFromServer(true);
    try {
      const bc = new BroadcastChannel(STORAGE_KEYS.CHANNEL_NAME);
      bc.postMessage({ type: 'deepthi_realtime_ping', at: Date.now() });
      bc.close();
    } catch {
      // Ignore
    }
    window.setTimeout(() => setIsRefreshing(false), 450);
  }, [loadData, syncFromServer]);

  useEffect(() => {
    if (!authenticated) return;
    loadData();
    void syncFromServer();
    void fetchLinkedWaiters();
    void fetchServerShopStatus().then((status) => {
      if (status) setOrderingEnabled(status.deepthis);
    });

    const unsubRealtime = subscribeShopRealtimePing(
      ['deepthis', 'shop-status', 'admin'],
      () => {
        void syncFromServer();
      },
    );

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncFromServer();
      }
    }, 6000);

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(STORAGE_KEYS.CHANNEL_NAME);
      bc.onmessage = (ev) => {
        if (
          ev.data?.type === 'deepthis_ordering_toggle' &&
          typeof ev.data.orderingEnabled === 'boolean'
        ) {
          setOrderingEnabled(ev.data.orderingEnabled);
        }
        if (Array.isArray(ev.data?.runningBills)) {
          setRunningBills(
            (ev.data.runningBills as RunningBillRecord[]).map((r) => ({
              ...r,
              dateKey: r.dateKey || DEFAULT_CALENDAR_DAY,
            })),
          );
        }
      };
    } catch {
      // Ignore
    }

    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncFromServer();
      }
    };

    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);
    return () => {
      unsubRealtime();
      window.clearInterval(pollTimer);
      if (bc) bc.close();
      window.removeEventListener('focus', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
    };
  }, [loadData, syncFromServer]);

  const broadcastAllToDeepthis = useCallback(
    (payload: {
      type?: string;
      routedTo?: string;
      settledBillId?: string;
      settledTable?: string;
      tableName?: string;
      guestName?: string;
      categories?: DeepthiCategory[];
      menuItems?: DeepthiMenuItem[];
      promos?: PromoBannerEntry[];
      heroBanners?: HeroBannerEntry[];
      heroConfig?: Partial<HeroConfigFields>;
      runningBills?: RunningBillRecord[];
    }) => {
      try {
        const bc = new BroadcastChannel(STORAGE_KEYS.CHANNEL_NAME);
        bc.postMessage({
          type: payload.type || 'deepthi_mastermind_realtime_sync',
          at: Date.now(),
          ...payload,
        });
        bc.close();
      } catch {
        // Ignore
      }
      broadcastDeepthiSync('catalog');
    },
    [],
  );

  const handleLogout = async () => {
    try {
      const res = await fetch('/api/auth/mastermind', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ action: 'logout' }),
      });
      if (!res.ok) return;
      router.push('/mastermind/login');
    } catch {
      // Preserve session page if revocation request failed
    }
  };

  const handleOpenPasswordModal = () => {
    setPasswordStatus(null);
    setCurrentPasswordInput('');
    setNewPasswordInput('');
    setShowPasswordModal(true);
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;

    const cleanId = loginIdInput.trim().toLowerCase();
    const currentPass = currentPasswordInput.trim();
    const nextPass = newPasswordInput.trim();

    if (!cleanId || cleanId.length < 2) {
      setPasswordStatus({
        type: 'err',
        text: 'Enter your Mastermind Login ID.',
      });
      return;
    }

    if (!currentPass) {
      setPasswordStatus({
        type: 'err',
        text: 'Enter your current password.',
      });
      return;
    }

    if (nextPass.length < 6) {
      setPasswordStatus({
        type: 'err',
        text: 'New password must be at least 6 characters.',
      });
      return;
    }

    setSavingPassword(true);
    setPasswordStatus(null);

    try {
      const res = await fetch('/api/auth/mastermind/credentials', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          currentPassword: currentPass,
          newIdentifier: cleanId,
          newPassword: nextPass,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update password.');
      }

      setLoginIdInput(cleanId);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setPasswordStatus({
        type: 'ok',
        text: `Password updated for ID "${cleanId}".`,
      });
      notify('Password updated');
    } catch (err) {
      setPasswordStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Update failed.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const saveCatalog = useCallback(
    (nextCats: DeepthiCategory[], nextItems: DeepthiMenuItem[]) => {
      setCategories(nextCats);
      setMenuItems(nextItems);
      broadcastAllToDeepthis({ categories: nextCats, menuItems: nextItems });
      void pushDeepthisToServer('catalog_update', {
        categories: nextCats,
        menuItems: nextItems,
      });
    },
    [broadcastAllToDeepthis, pushDeepthisToServer],
  );

  const savePromos = useCallback(
    (nextPromos: PromoBannerEntry[]) => {
      setPromos(nextPromos);
      broadcastAllToDeepthis({ promos: nextPromos });
      void pushDeepthisToServer('catalog_update', { promos: nextPromos });
    },
    [broadcastAllToDeepthis, pushDeepthisToServer],
  );

  const saveHeroBanners = useCallback(
    (nextHero: HeroBannerEntry[]) => {
      setHeroBanners(nextHero);
      const activeHero = nextHero[0];
      const heroConfigPatch = activeHero
        ? {
            headline: activeHero.headline,
            subtext: activeHero.subtext,
            heroImage: activeHero.image,
          }
        : undefined;
      broadcastAllToDeepthis({
        heroBanners: nextHero,
        ...(heroConfigPatch ? { heroConfig: heroConfigPatch } : {}),
      } as {
        heroBanners: HeroBannerEntry[];
      });
      void pushDeepthisToServer('catalog_update', {
        heroBanners: nextHero,
        ...(heroConfigPatch ? { heroConfig: heroConfigPatch } : {}),
      });
    },
    [broadcastAllToDeepthis, pushDeepthisToServer],
  );

  const saveHeroConfig = useCallback(
    (nextConfig: HeroConfigFields) => {
      setHeroConfig(nextConfig);
      broadcastAllToDeepthis({ heroConfig: nextConfig });
      void pushDeepthisToServer('catalog_update', { heroConfig: nextConfig });
    },
    [broadcastAllToDeepthis, pushDeepthisToServer],
  );

  const openAddCat = () => {
    setEditingCat(null);
    setCatName('');
    setCatDesc('');
    setShowCatModal(true);
  };

  const openEditCat = (cat: DeepthiCategory) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatDesc(cat.description || '');
    setShowCatModal(true);
  };

  const handleSaveCat = (e: React.FormEvent) => {
    e.preventDefault();
    const name = catName.trim();
    if (!name) return;

    let nextCats: DeepthiCategory[];
    if (editingCat) {
      nextCats = categories.map((c) =>
        c.id === editingCat.id
          ? { ...c, name, description: catDesc.trim() || undefined }
          : c,
      );
      notify('Category updated');
    } else {
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '') || `cat_${Date.now()}`;
      const id = categories.some((c) => c.id === slug)
        ? `${slug}_${Date.now().toString().slice(-4)}`
        : slug;
      nextCats = [
        ...categories,
        { id, name, description: catDesc.trim() || undefined },
      ];
      notify('Category added');
    }

    saveCatalog(nextCats, menuItems);
    setShowCatModal(false);
    setEditingCat(null);
  };

  const openAddItem = () => {
    setEditingItem(null);
    setItemName('');
    setItemImage('');
    setItemPrice('');
    setItemCat(
      selectedCat !== 'all'
        ? selectedCat
        : categories[0]?.id || 'signature_pulaos',
    );
    setItemTeluguTag('');
    setItemFoodType('non_veg');
    setItemIsStar(false);
    setItemAvailable(true);
    setShowItemModal(true);
  };

  const openEditItem = (item: DeepthiMenuItem) => {
    const editable = item as EditableMenuItem;
    setEditingItem(editable);
    setItemName(editable.name);
    setItemImage(editable.image || '');
    setItemPrice(String(editable.price));
    setItemCat(editable.categoryId);
    setItemTeluguTag(editable.teluguTag || '');
    setItemFoodType(editable.foodType === 'veg' ? 'veg' : 'non_veg');
    setItemIsStar(Boolean(editable.isStar));
    setItemAvailable(Boolean(editable.isAvailable));
    setShowItemModal(true);
  };

  const handleComputerImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'item' | 'hero' | 'heroConfig',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'item') setItemImage(reader.result);
        else if (target === 'heroConfig')
          setHeroConfig((prev) => ({ ...prev, heroImage: reader.result as string }));
        else setHeroImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    const name = itemName.trim();
    const price = parseFloat(itemPrice);
    if (!name || isNaN(price) || price <= 0) return;

    const cleanImage = itemImage.trim() || undefined;
    const cleanTeluguTag = itemTeluguTag.trim() || undefined;
    const payload: EditableMenuItem = {
      id: editingItem ? editingItem.id : `mm-${Date.now()}`,
      name,
      price,
      categoryId: itemCat,
      foodType: itemFoodType,
      isStar: itemIsStar,
      ...(cleanTeluguTag ? { teluguTag: cleanTeluguTag } : {}),
      isAvailable: itemAvailable,
      ...(cleanImage ? { image: cleanImage } : {}),
    };

    const nextItems = editingItem
      ? menuItems.map((m) =>
          m.id === editingItem.id ? (payload as DeepthiMenuItem) : m,
        )
      : [payload as DeepthiMenuItem, ...menuItems];

    saveCatalog(categories, nextItems);
    notify(editingItem ? 'Item updated' : 'Item added');
    setShowItemModal(false);
    setEditingItem(null);
  };

  const handleToggleAvailable = (id: string) => {
    const target = menuItems.find((m) => m.id === id);
    const nextAvail = target ? !target.isAvailable : true;
    saveCatalog(
      categories,
      menuItems.map((m) =>
        m.id === id ? { ...m, isAvailable: nextAvail } : m,
      ),
    );
    notify(nextAvail ? 'Available' : 'Out of Stock');
  };

  const handleTogglePromoActive = (id: string) => {
    const nextPromos = promos.map((p) =>
      p.id === id ? { ...p, active: !p.active } : p,
    );
    savePromos(nextPromos);
    const updated = nextPromos.find((p) => p.id === id);
    notify(updated?.active ? 'Promo live on Deepthi\'s' : 'Promo hidden');
  };

  const openAddPromo = () => {
    setEditingPromo(null);
    setPromoTitle('');
    setPromoCode('');
    setPromoDiscount('');
    setShowPromoModal(true);
  };

  const openEditPromo = (promo: PromoBannerEntry) => {
    setEditingPromo(promo);
    setPromoTitle(promo.title);
    setPromoCode(promo.code);
    setPromoDiscount(promo.discountText);
    setShowPromoModal(true);
  };

  const handleSavePromo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoTitle.trim()) return;
    const entry: PromoBannerEntry = {
      id: editingPromo ? editingPromo.id : `promo-${Date.now()}`,
      title: promoTitle.trim(),
      code: promoCode.trim().toUpperCase() || 'DEEPTI',
      discountText: promoDiscount.trim() || 'Special Offer',
      active: editingPromo ? editingPromo.active : true,
    };
    const nextPromos = editingPromo
      ? promos.map((p) => (p.id === editingPromo.id ? entry : p))
      : [entry, ...promos];
    savePromos(nextPromos);
    notify(editingPromo ? 'Promo updated' : 'Promo added');
    setShowPromoModal(false);
    setEditingPromo(null);
  };

  const openAddHero = () => {
    setEditingHero(null);
    setHeroHeadline('');
    setHeroSubtext('');
    setHeroImage('');
    setShowHeroModal(true);
  };

  const openEditHero = (hero: HeroBannerEntry) => {
    setEditingHero(hero);
    setHeroHeadline(hero.headline);
    setHeroSubtext(hero.subtext);
    setHeroImage(hero.image || '');
    setShowHeroModal(true);
  };

  const handleSaveHero = (e: React.FormEvent) => {
    e.preventDefault();
    if (!heroHeadline.trim()) return;
    const entry: HeroBannerEntry = {
      id: editingHero ? editingHero.id : `hero-${Date.now()}`,
      headline: heroHeadline.trim(),
      subtext: heroSubtext.trim(),
      ...(heroImage.trim() ? { image: heroImage.trim() } : {}),
    };
    const nextHero = editingHero
      ? heroBanners.map((h) => (h.id === editingHero.id ? entry : h))
      : [entry, ...heroBanners];
    saveHeroBanners(nextHero);
    notify(editingHero ? 'Hero banner updated' : 'Hero banner added');
    setShowHeroModal(false);
    setEditingHero(null);
  };

  const confirmPendingDelete = () => {
    if (!pendingDelete) return;
    if (pendingDelete.kind === 'category') {
      const { category, linkedCount } = pendingDelete;
      const nextCats = categories.filter((c) => c.id !== category.id);
      const nextItems =
        linkedCount > 0
          ? menuItems.filter((m) => m.categoryId !== category.id)
          : menuItems;
      if (selectedCat === category.id) setSelectedCat('all');
      saveCatalog(nextCats, nextItems);
      notify('Category deleted');
    } else if (pendingDelete.kind === 'item') {
      saveCatalog(
        categories,
        menuItems.filter((m) => m.id !== pendingDelete.item.id),
      );
      notify('Item deleted');
    } else if (pendingDelete.kind === 'promo') {
      savePromos(promos.filter((p) => p.id !== pendingDelete.promo.id));
      notify('Promo deleted');
    } else if (pendingDelete.kind === 'hero') {
      saveHeroBanners(
        heroBanners.filter((h) => h.id !== pendingDelete.hero.id),
      );
      notify('Hero banner deleted');
    }
    setPendingDelete(null);
  };

  const openLiveOrderDrawer = (bill: RunningBillRecord) => {
    const normalizedLines = getOrderLines(bill, menuItems);
    const computedTotal = normalizedLines.reduce(
      (sum, l) => sum + l.qty * l.price,
      0,
    );
    setRunningBills((prev) =>
      prev.map((b) =>
        b.billId === bill.billId
          ? {
              ...b,
              lineItems: normalizedLines,
              total: computedTotal > 0 ? computedTotal : b.total,
            }
          : b,
      ),
    );
    setSelectedLiveOrderId(bill.billId);
    setSelectedPayMethod('upi');
    setShowCashBox(false);
    setWaiterPinInput('');
    setPinVerifyError('');
    setCashGivenInput(
      String(Math.round(computedTotal > 0 ? computedTotal : bill.total)),
    );
  };

  const handleVerifyWaiterPin = async (bill: RunningBillRecord) => {
    const cleanPin = waiterPinInput.trim();
    if (cleanPin.length < 4) {
      setPinVerifyError('Enter the Waiter PIN (minimum 4 characters).');
      return;
    }
    setPinVerifyError('');
    setIsVerifyingPin(true);
    try {
      const res = await fetch('/api/mastermind/verify-pin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billId: bill.billId,
          waiterPin: cleanPin,
          waiterIdentifier: selectedWaiterIdentifier || undefined,
          serveCode: bill.serveCode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        verifiedBy?: string;
        verifiedAt?: string;
        runningBills?: RunningBillRecord[];
        error?: string;
      };
      if (!res.ok || !data?.success) {
        setPinVerifyError(data?.error || 'PIN verification failed.');
        return;
      }

      if (Array.isArray(data.runningBills)) {
        setRunningBills(data.runningBills);
        broadcastAllToDeepthis({
          type: 'deepthi_running_bills_sync',
          routedTo: 'Mastermind',
          runningBills: data.runningBills,
        });
      }
      emitShopRealtimePing('deepthis');
      emitShopRealtimePing('admin');
      setWaiterPinInput('');
      setPinVerifyError('');
      notify(`Waiter PIN verified by ${data.verifiedBy || 'Waiter'}`);
    } catch {
      setPinVerifyError('Unable to verify Waiter PIN right now.');
    } finally {
      setIsVerifyingPin(false);
    }
  };

  const selectedLiveOrder = useMemo(
    () => runningBills.find((b) => b.billId === selectedLiveOrderId) || null,
    [runningBills, selectedLiveOrderId],
  );

  const mutateLiveOrderLines = (
    billId: string,
    updater: (lines: OrderLineDetail[]) => OrderLineDetail[],
  ) => {
    setRunningBills((prev) => {
      const next = prev.map((b) => {
        if (b.billId !== billId) return b;
        const currentLines = getOrderLines(b, menuItems);
        const updatedLines = updater(currentLines);
        const nextTotal = updatedLines.reduce(
          (sum, l) => sum + l.qty * l.price,
          0,
        );
        const nextSummary =
          updatedLines.length > 0
            ? updatedLines.map((l) => `${l.qty}x ${l.name}`).join(', ')
            : 'No items';
        return {
          ...b,
          lineItems: updatedLines,
          itemsSummary: nextSummary,
          total: nextTotal,
        };
      });
      broadcastAllToDeepthis({ runningBills: next });
      void pushDeepthisToServer('bills_update', { runningBills: next });
      return next;
    });
  };

  const handleAdjustLineQty = (
    billId: string,
    lineIndex: number,
    delta: number,
  ) => {
    mutateLiveOrderLines(billId, (lines) =>
      lines
        .map((l, idx) =>
          idx === lineIndex ? { ...l, qty: Math.max(0, l.qty + delta) } : l,
        )
        .filter((l) => l.qty > 0),
    );
  };

  const handleCancelLineItem = (billId: string, lineIndex: number) => {
    mutateLiveOrderLines(billId, (lines) =>
      lines.filter((_, idx) => idx !== lineIndex),
    );
    notify('Item cancelled');
  };

  const handleSelectCash = () => {
    setSelectedPayMethod('cash');
    setShowCashBox(true);
    if (selectedLiveOrder && !cashGivenInput) {
      setCashGivenInput(String(Math.round(selectedLiveOrder.total)));
    }
  };

  const handleSelectUpi = () => {
    setSelectedPayMethod('upi');
    setShowCashBox(false);
  };

  const handleConfirmPaid = () => {
    if (!selectedLiveOrder) return;
    const mode = selectedPayMethod;
    const given = parseFloat(cashGivenInput) || 0;
    const changeToGive =
      mode === 'cash' ? Math.max(0, given - selectedLiveOrder.total) : 0;

    const cleanCustomerName =
      String(selectedLiveOrder.guestName || 'Guest')
        .replace(/\(\+91\s*\d+\)/g, '')
        .replace(/\+91\s*\d+/g, '')
        .trim() || 'Guest';

    const lines = getOrderLines(selectedLiveOrder);
    const settledRecord: ExtendedCompletedBill = {
      billNo: selectedLiveOrder.billId,
      time: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      dateKey: selectedLiveOrder.dateKey || calendarDate,
      customerName: cleanCustomerName,
      serviceMode: 'dine_in',
      tableOrToken: selectedLiveOrder.tableName || 'COUNTER',
      itemsCount: lines.reduce((sum, l) => sum + l.qty, 0),
      total: selectedLiveOrder.total,
      paymentMode: mode,
      itemsSummary:
        lines.length > 0
          ? lines.map((l) => `${l.qty}× ${l.name}`).join(', ')
          : selectedLiveOrder.itemsSummary,
      lineItems: lines.map((l, idx) => ({
        itemId: `${selectedLiveOrder.billId}-${idx}`,
        name: l.name,
        quantity: l.qty,
        price: l.price,
      })),
    };

    const nextSales = [settledRecord, ...salesHistory];
    setSalesHistory(nextSales);

    const paidBillRecord: RunningBillRecord = {
      ...selectedLiveOrder,
      guestName: cleanCustomerName,
      guestPhone: '',
      status: 'paid',
      served: true,
    };
    const stillRunning = runningBills.filter(
      (b) => b.billId !== selectedLiveOrder.billId && b.status === 'running',
    );
    const recentPaid = runningBills
      .filter((b) => b.billId !== selectedLiveOrder.billId && b.status === 'paid')
      .slice(0, 24);
    const nextBillsSynced: RunningBillRecord[] = [
      ...stillRunning,
      paidBillRecord,
      ...recentPaid,
    ];
    setRunningBills(nextBillsSynced);

    broadcastAllToDeepthis({
      type: 'deepthi_bill_paid',
      settledBillId: selectedLiveOrder.billId,
      settledTable: selectedLiveOrder.tableName,
      tableName: selectedLiveOrder.tableName,
      guestName: cleanCustomerName,
      runningBills: nextBillsSynced,
    });
    void pushDeepthisToServer('bills_update', {
      runningBills: nextBillsSynced,
      salesHistory: nextSales,
    });
    setSelectedLiveOrderId(null);
    setShowCashBox(false);
    notify(
      mode === 'cash'
        ? `Added to Cash • Change ₹${changeToGive.toFixed(0)}`
        : 'Added to UPI',
    );
  };

  const activeRunningOrders = useMemo(
    () => runningBills.filter((b) => b.status === 'running'),
    [runningBills],
  );

  const stats = useMemo(() => {
    const totalEarnings = salesHistory.reduce((s, b) => s + b.total, 0);
    const upiTotal = salesHistory
      .filter((b) => b.paymentMode === 'upi')
      .reduce((s, b) => s + b.total, 0);
    const cashTotal = salesHistory
      .filter((b) => b.paymentMode === 'cash')
      .reduce((s, b) => s + b.total, 0);

    return {
      totalEarnings,
      upiTotal,
      cashTotal,
    };
  }, [salesHistory]);

  const dotGraphPoints = useMemo(() => {
    const windowDays = buildLast7DaysWindow(calendarDate);
    const base = windowDays.map((pt) => {
      const dayTotal = salesHistory
        .filter((s) => (s.dateKey || DEFAULT_CALENDAR_DAY) === pt.dateKey)
        .reduce((sum, s) => sum + s.total, 0);
      return { day: pt.day, dateKey: pt.dateKey, sales: dayTotal };
    });

    const maxSales = Math.max(0, ...base.map((b) => b.sales));
    const minNonZero = Math.min(
      ...base.filter((b) => b.sales > 0).map((b) => b.sales),
      maxSales,
    );

    return base.map((b) => {
      const yPct =
        maxSales > 0
          ? Math.min(92, Math.max(14, (b.sales / maxSales) * 82 + 10))
          : 18;
      const isHigh = maxSales > 0 && b.sales === maxSales;
      const isLow =
        maxSales > 0 && b.sales > 0 && b.sales <= minNonZero && !isHigh;
      return { ...b, yPct, isHigh, isLow };
    });
  }, [salesHistory, calendarDate]);

  const handleExportDateToSheets = async () => {
    const dayRows = salesHistory.filter(
      (s) => (s.dateKey || DEFAULT_CALENDAR_DAY) === calendarDate,
    );
    const header = [
      'Date',
      'Bill No',
      'Time',
      'Customer',
      'Items',
      'Mode',
      'Amount',
    ].join('\t');
    const lines =
      dayRows.length > 0
        ? dayRows.map((r) =>
            [
              sanitizeTsvCell(calendarDate),
              sanitizeTsvCell(r.billNo),
              sanitizeTsvCell(r.time),
              sanitizeTsvCell(r.customerName),
              sanitizeTsvCell(r.itemsSummary),
              sanitizeTsvCell(r.paymentMode.toUpperCase()),
              sanitizeTsvCell(r.total),
            ].join('\t'),
          )
        : [
            [calendarDate, '0', '--:--', 'No Sales', '0', 'NONE', '0'].join(
              '\t',
            ),
          ];

    const tsv = [header, ...lines].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      notify(`Copied ${calendarDate} sheet data`);
    } catch {
      notify('Prepared sheet data');
    }
  };

  const handleSelectCalendarDateToHistory = (dateStr: string) => {
    setCalendarDate(dateStr);
    setShowCalendarModal(false);
    setActiveTab('history');
  };

  const historyBillsToShow = useMemo(() => {
    return salesHistory.filter(
      (b) => (b.dateKey || DEFAULT_CALENDAR_DAY) === calendarDate,
    );
  }, [salesHistory, calendarDate]);

  const visibleItems = useMemo(() => {
    return menuItems.filter((item) => {
      if (selectedCat !== 'all' && item.categoryId !== selectedCat) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return item.name.toLowerCase().includes(q);
      }
      return true;
    });
  }, [menuItems, selectedCat, search]);

  const catLookup = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of categories) map[c.id] = c.name;
    return map;
  }, [categories]);

  const menuCountByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of menuItems) {
      counts[item.categoryId] = (counts[item.categoryId] || 0) + 1;
    }
    return counts;
  }, [menuItems]);

  const liveOrderLinesMap = useMemo(() => {
    const map: Record<string, OrderLineDetail[]> = {};
    for (const rb of activeRunningOrders) {
      map[rb.billId] = getOrderLines(rb);
    }
    return map;
  }, [activeRunningOrders]);

  const historyOrderLinesMap = useMemo(() => {
    const map: Record<string, OrderLineDetail[]> = {};
    for (const b of historyBillsToShow) {
      map[b.billNo] = getOrderLines(b);
    }
    return map;
  }, [historyBillsToShow]);

  const cashNumeric = parseFloat(cashGivenInput) || 0;
  const cashMinusPayable = selectedLiveOrder
    ? Math.max(0, cashNumeric - selectedLiveOrder.total)
    : 0;

  const calendarDays = useMemo(
    () => buildCalendarMonthGrid(calendarMonth),
    [calendarMonth],
  );

  if (authChecking || !authenticated) {
    return (
      <div
        data-portal="mastermind"
        className="min-h-[100dvh] w-full text-[#FFFFFF] flex flex-col items-center justify-center gap-3 relative"
      >
        <div className="glass-bg" aria-hidden="true" />
        <div className="glass relative z-10 px-6 py-5 rounded-3xl flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[#FFFFFF]/25 border-t-[#FF6D29] rounded-full animate-spin" />
          <span className="text-xs font-medium tracking-wider uppercase text-[#BABABA]">
            Verifying Mastermind Session...
          </span>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-portal="mastermind"
        className="min-h-screen w-full text-[#FFFFFF] font-sans antialiased selection:bg-[#FF6D29] selection:text-[#FFFFFF] relative overflow-x-clip"
      >
        <div className="glass-bg" aria-hidden />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 52% at 14% 48%, rgba(255, 109, 41, 0.16) 0%, rgba(69, 48, 39, 0.18) 45%, rgba(22, 19, 22, 0) 78%)',
          }}
        />

        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.96 }}
              transition={orielSpring}
              className="glass fixed top-20 inset-x-4 mx-auto max-w-md z-[95] px-4 py-2.5 rounded-full text-[#FFFFFF] text-xs font-medium flex items-center justify-center gap-2 text-center"
            >
              <CheckCircle2 className="w-4 h-4 glass-accent-text shrink-0" />
              <span>{toast}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* TOP HEADER — CLEAN MINIMALIST EDITORIAL BAR */}
        <header className="sticky top-0 z-30 px-4 sm:px-7 py-3 bg-[#161316]/85 backdrop-blur-md border-b border-white/[0.08]">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
            {/* Left: Crisp Circular Icon Badge + Brand */}
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => router.push('/')}
                aria-label="Mastermind Home"
                className="w-8 h-8 rounded-full bg-[#FFFFFF] text-[#161316] flex items-center justify-center shadow-sm hover:scale-105 transition-transform cursor-pointer shrink-0"
              >
                <UtensilsCrossed className="w-4 h-4 stroke-[2.2]" />
              </button>
              <span className="text-sm sm:text-base font-semibold tracking-tight text-[#FFFFFF]">
                Mastermind
              </span>
            </div>

            {/* Center: Clean Editorial Underline Nav Links */}
            <nav
              role="tablist"
              aria-label="Mastermind sections"
              className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-between sm:justify-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar border-t border-white/[0.08] lg:border-t-0 pt-2.5 lg:pt-0"
            >
              {HEADER_TABS.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative py-2 text-xs sm:text-[13px] whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                      active
                        ? 'text-[#FFFFFF] font-semibold'
                        : 'text-[#BABABA] hover:text-[#FFFFFF] font-normal'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {active && (
                      <motion.span
                        layoutId="mastermind-header-underline"
                        transition={orielSpring}
                        className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#FF6D29]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right: Minimalist Actions */}
            <div className="order-2 lg:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={orderingEnabled}
                aria-busy={isTogglingOrdering}
                disabled={isTogglingOrdering}
                onClick={handleToggleOrdering}
                title={
                  orderingEnabled
                    ? "Deepthi's Ordering is ON — Click to disable customer orders"
                    : "Deepthi's Ordering is OFF — Click to enable customer orders"
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-[#FFFFFF] hover:bg-white/[0.08] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    orderingEnabled
                      ? 'bg-[#FF6D29] shadow-[0_0_8px_#FF6D29]'
                      : 'bg-[#BABABA]/50'
                  }`}
                />
                <span className="hidden sm:inline text-[#BABABA]">Orders:</span>
                <span>{orderingEnabled ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => router.push('/waiter?brand=deepthis')}
                title="Open linked Waiter Portal for Deepthi's"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold text-[#FFFFFF] bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#FF6D29]" />
                <span className="hidden sm:inline">Waiter Link</span>
                {linkedWaiters.length > 0 && (
                  <span className="text-[10px] text-[#FF6D29] font-bold">
                    ({linkedWaiters.length})
                  </span>
                )}
                <ExternalLink className="w-3 h-3 text-[#BABABA]" />
              </button>

              <button
                type="button"
                onClick={() => setShowCalendarModal(true)}
                aria-label="Calendar"
                title="Select Date"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#BABABA] hover:text-[#FFFFFF] hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <CalendarIcon className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleRealtimeRefresh}
                aria-label="Refresh"
                title="Refresh"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#BABABA] hover:text-[#FFFFFF] hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    isRefreshing ? 'animate-spin text-[#FF6D29]' : ''
                  }`}
                />
              </button>

              <div ref={headerMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowHeaderMenu((prev) => !prev)}
                  aria-label="More options"
                  aria-expanded={showHeaderMenu}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#BABABA] hover:text-[#FFFFFF] hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                <AnimatePresence>
                  {showHeaderMenu && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={orielQuickSpring}
                      className="glass-modal absolute right-0 top-full mt-2 w-56 rounded-2xl p-2 z-50 space-y-1 text-xs"
                    >
                      <MastermindLiveClock />

                      <button
                        type="button"
                        onClick={() => {
                          setShowHeaderMenu(false);
                          router.push('/waiter?brand=deepthis');
                        }}
                        className="w-full px-3 py-2 rounded-xl text-left text-[#BABABA] hover:text-[#FFFFFF] hover:bg-white/[0.06] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <UserCheck className="w-3.5 h-3.5 text-[#FF6D29]" />
                          <span>Open Waiter Portal</span>
                        </span>
                        <ExternalLink className="w-3 h-3 opacity-70" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowHeaderMenu(false);
                          router.push('/');
                        }}
                        className="w-full px-3 py-2 rounded-xl text-left text-[#BABABA] hover:text-[#FFFFFF] hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 text-[#FF6D29]" />
                        <span>Back to Hub</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowHeaderMenu(false);
                          handleOpenPasswordModal();
                        }}
                        className="w-full px-3 py-2 rounded-xl text-left text-[#BABABA] hover:text-[#FFFFFF] hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[#FF6D29]" />
                        <span>Change Password</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowHeaderMenu(false);
                          void handleLogout();
                        }}
                        className="w-full px-3 py-2 rounded-xl text-left text-[#FFFFFF] hover:bg-[#FF6D29]/20 flex items-center gap-2 font-semibold cursor-pointer transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5 text-[#FF6D29]" />
                        <span>Logout</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </header>

        {/* FULL-SCREEN MAIN STAGE */}
        <main className="relative z-10 w-full max-w-7xl mx-auto p-4 sm:p-7">
            {/* 1. LIVE ORDERS */}
            {activeTab === 'live-orders' && (
              <motion.div
                key="sec-live-orders"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={tabSectionTransition}
                className="space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] uppercase tracking-[0.2em] glass-muted block">
                      Active Order Blocks
                    </span>
                    <h1 className="text-2xl sm:text-3xl font-serif text-[#FFFFFF] mt-0.5">
                      Live Orders
                    </h1>
                  </div>
                  <span className="glass-chip px-3.5 py-1.5 rounded-full text-[#BABABA] text-xs font-medium tabular-nums">
                    {activeRunningOrders.length} Orders
                  </span>
                </div>

                {activeRunningOrders.length === 0 ? (
                  <div className="glass-card p-8 rounded-[24px] text-center space-y-1">
                    <p className="text-sm font-semibold text-[#FFFFFF]">
                      0 Live Orders
                    </p>
                    <p className="text-xs glass-muted">
                      Incoming orders appear here as blocks in a grid.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                    {activeRunningOrders.map((rb) => {
                      const lines = liveOrderLinesMap[rb.billId] || [];
                      return (
                        <button
                          key={rb.billId}
                          type="button"
                          onClick={() => openLiveOrderDrawer(rb)}
                          className="glass-card text-left p-5 rounded-[24px] cursor-pointer flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#FFFFFF]">
                                {rb.billId} • {rb.serveCode}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {rb.served ? (
                                  <span className="glass-chip is-ok px-2 py-0.5 rounded-full text-[10px] font-bold text-emerald-200 inline-flex items-center gap-1">
                                    <ShieldCheck className="w-2.5 h-2.5" />
                                    <span>
                                      {rb.verifiedByWaiter
                                        ? `PIN: ${rb.verifiedByWaiter}`
                                        : 'Verified'}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="glass-chip px-2 py-0.5 rounded-full text-[10px] font-semibold text-amber-200">
                                    PIN Pending
                                  </span>
                                )}
                                <span className="glass-chip is-warn px-2.5 py-0.5 rounded-full text-[#FFFFFF] text-[10px] font-medium">
                                  {rb.tableName}
                                </span>
                              </div>
                            </div>
                            <div className="text-sm font-bold text-[#FFFFFF]">
                              {rb.guestName || 'Guest'}
                            </div>
                            <div className="space-y-1 pt-1">
                              {lines.map((line, idx) => (
                                <div
                                  key={`${rb.billId}-l-${idx}`}
                                  className="glass-row text-xs text-[#BABABA] flex items-center justify-between gap-2 pb-1"
                                >
                                  <span className="truncate">
                                    {line.qty}× {line.name}
                                  </span>
                                  <span className="glass-muted tabular-nums shrink-0">
                                    ₹{(line.qty * line.price).toFixed(0)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="glass-row pt-3 flex items-center justify-between">
                            <span className="text-[11px] glass-muted">
                              {rb.time}
                            </span>
                            <span className="text-base font-bold text-[#FFFFFF] tabular-nums">
                              ₹{rb.total.toFixed(0)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {/* 2. MENU: NO WHITE BORDERS */}
            {activeTab === 'menu' && (
              <motion.div
                key="sec-menu"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={tabSectionTransition}
                className="space-y-5"
              >
                <div className="sticky top-[104px] lg:top-[64px] z-20 flex justify-center">
                  <div
                    role="tablist"
                    aria-label="Menu management sections"
                    className="glass glass-nav-pill inline-flex items-center gap-1 p-1.5 overflow-x-auto no-scrollbar max-w-full"
                  >
                    {MENU_SUB_TABS.map((sub) => {
                      const active = menuSubTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setMenuSubTab(sub.id)}
                          className={`relative z-10 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer min-h-[40px] ${
                            active
                              ? 'text-[#FFFFFF]'
                              : 'text-[#BABABA] hover:text-[#FFFFFF]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="mastermind-menu-floating-bar-pill"
                              transition={orielSpring}
                              className="absolute inset-0 rounded-full bg-[#FF6D29] shadow-[0_6px_16px_rgba(255,109,41,0.35)] -z-10"
                            />
                          )}
                          <span>{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {menuSubTab === 'menu-edits' && (
                  <section className="glass-card p-5 sm:p-6 rounded-[24px] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <h2 className="text-base font-bold text-[#FFFFFF]">
                        Menu Items ({visibleItems.length})
                      </h2>
                      <button
                        type="button"
                        onClick={openAddItem}
                        className="glass-btn-primary px-4 py-2 rounded-full font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Item</span>
                      </button>
                    </div>

                    <div className="relative">
                      <Search className="w-4 h-4 glass-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search item..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="glass-input rounded-full pl-10 pr-4 py-2.5 text-xs text-[#FFFFFF]"
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {visibleItems.map((item) => {
                        const editable = item as EditableMenuItem;
                        return (
                          <div
                            key={item.id}
                            className="glass-card rounded-2xl overflow-hidden flex flex-col justify-between"
                          >
                            <div>
                              <div className="relative h-32 w-full bg-[#453027]/40">
                                <img
                                  src={getItemImageSrc(editable)}
                                  alt={item.name}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                                <span className="glass-chip absolute top-2 right-2 px-2.5 py-0.5 rounded-full text-[#FFFFFF] text-xs font-bold tabular-nums">
                                  ₹{item.price}
                                </span>
                                {item.isStar && (
                                  <span className="glass-chip absolute top-2 left-2 px-2 py-0.5 rounded-full text-[#FFFFFF] text-[10px] font-semibold inline-flex items-center gap-1">
                                    <Star className="w-2.5 h-2.5 fill-[#FFFFFF]" />
                                    <span>Top List</span>
                                  </span>
                                )}
                              </div>
                              <div className="p-3.5 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="text-sm font-bold text-[#FFFFFF] truncate">
                                    {item.name}
                                  </div>
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 border ${
                                      item.foodType === 'veg'
                                        ? 'border-[#BABABA]/40 text-[#BABABA] bg-[#453027]/40'
                                        : 'border-[#FFFFFF]/30 text-[#FFFFFF] bg-[#453027]/60'
                                    }`}
                                  >
                                    {item.foodType === 'veg' ? 'Veg' : 'Non-Veg'}
                                  </span>
                                </div>
                                <div className="text-[11px] glass-muted">
                                  {catLookup[item.categoryId] || 'Menu'}
                                </div>
                                {item.teluguTag && (
                                  <p className="text-[11px] text-[#BABABA]/90 line-clamp-1">
                                    {item.teluguTag}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="glass-row px-3.5 py-2.5 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleAvailable(item.id)}
                                className={`glass-chip px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                                  item.isAvailable
                                    ? 'is-ok text-[#FFFFFF]'
                                    : 'is-danger text-rose-200'
                                }`}
                              >
                                {item.isAvailable
                                  ? 'Available'
                                  : 'Out of Stock'}
                              </button>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditItem(item)}
                                  className="glass-btn px-2.5 py-1 rounded-lg text-[#FFFFFF] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3 glass-muted" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDelete({ kind: 'item', item })
                                  }
                                  className="glass-chip is-danger p-1.5 rounded-lg text-[#FFFFFF] cursor-pointer"
                                  aria-label="Delete item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {menuSubTab === 'categories' && (
                  <section className="glass-card p-5 sm:p-6 rounded-[24px] space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-base font-bold text-[#FFFFFF]">
                        Categories ({categories.length})
                      </h2>
                      <button
                        type="button"
                        onClick={openAddCat}
                        className="glass-btn-primary px-4 py-2 rounded-full font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>Add Category</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {categories.map((cat) => {
                        const count = menuCountByCategory[cat.id] || 0;
                        const active = selectedCat === cat.id;
                        return (
                          <div
                            key={cat.id}
                            onClick={() =>
                              setSelectedCat(active ? 'all' : cat.id)
                            }
                            className={`glass-card p-3.5 rounded-2xl cursor-pointer flex flex-col justify-between gap-2.5 ${
                              active ? 'border-[#BABABA]' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <span className="text-xs font-bold text-[#FFFFFF]">
                                {cat.name}
                              </span>
                              <span className="text-[11px] font-semibold glass-muted tabular-nums">
                                {count}
                              </span>
                            </div>
                            <div
                              className="glass-row flex items-center gap-1.5 pt-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => openEditCat(cat)}
                                aria-label={`Edit ${cat.name}`}
                                title="Edit category"
                                className="glass-btn w-10 h-10 min-h-10 min-w-10 p-0 rounded-xl text-[#FFFFFF] flex items-center justify-center cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4 glass-muted" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDelete({
                                    kind: 'category',
                                    category: cat,
                                    linkedCount: count,
                                  })
                                }
                                className="glass-chip is-danger w-10 h-10 min-h-10 min-w-10 p-0 rounded-xl text-[#FFFFFF] flex items-center justify-center cursor-pointer"
                                aria-label="Delete category"
                                title="Delete category"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {menuSubTab === 'promos' && (
                  <section className="glass-card p-5 sm:p-6 rounded-[24px] space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-base font-bold text-[#FFFFFF]">
                        Promo Edits ({promos.length})
                      </h2>
                      <button
                        type="button"
                        onClick={openAddPromo}
                        className="glass-btn-primary px-4 py-2 rounded-full font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Promo</span>
                      </button>
                    </div>

                    {promos.length === 0 ? (
                      <p className="py-8 text-center text-xs glass-muted">
                        0 Promos added.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {promos.map((p) => (
                          <div
                            key={p.id}
                            className="glass-card p-4 rounded-2xl flex flex-col justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-[#FFFFFF]">
                                  {p.title}
                                </span>
                                <span className="glass-chip px-2 py-0.5 rounded-full text-[#BABABA] text-[10px] font-bold">
                                  {p.code}
                                </span>
                              </div>
                              <p className="text-xs glass-muted">
                                {p.discountText}
                              </p>
                            </div>
                            <div className="glass-row flex items-center gap-2 pt-2">
                              <button
                                type="button"
                                onClick={() => handleTogglePromoActive(p.id)}
                                className={`glass-chip px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                                  p.active
                                    ? 'is-ok text-[#FFFFFF]'
                                    : 'is-danger text-rose-200'
                                }`}
                              >
                                {p.active ? 'Live' : 'Hidden'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditPromo(p)}
                                className="glass-btn flex-1 py-1.5 rounded-lg text-[#FFFFFF] text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3 glass-muted" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDelete({ kind: 'promo', promo: p })
                                }
                                className="glass-chip is-danger p-1.5 rounded-lg text-[#FFFFFF] cursor-pointer"
                                aria-label="Delete promo"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {menuSubTab === 'hero-banner' && (
                  <div className="space-y-5">
                    {/* FULL STOREFRONT & HERO COPY EDITOR */}
                    <section className="glass-card p-5 sm:p-6 rounded-[24px] space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold text-[#FFFFFF]">
                            Deepthi&apos;s Storefront &amp; Hero Copy
                          </h2>
                          <p className="text-xs glass-muted mt-0.5">
                            Edit every headline, badge, section title, button label, and hero photo on /deepthis live.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              saveHeroConfig(DEFAULT_HERO_CONFIG);
                              notify('Storefront copy reset to defaults');
                            }}
                            className="glass-btn px-3.5 py-2 rounded-full text-xs font-medium text-[#FFFFFF] cursor-pointer"
                          >
                            Reset Defaults
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              saveHeroConfig(heroConfig);
                              notify("Synced storefront copy to Deepthi's");
                            }}
                            className="glass-btn-primary px-4 py-2 rounded-full font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Save &amp; Sync Live</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        <div className="glass p-3.5 rounded-2xl space-y-2.5">
                          <input
                            ref={heroConfigFileRef}
                            type="file"
                            accept="image/*"
                            onChange={(e) =>
                              handleComputerImageUpload(e, 'heroConfig')
                            }
                            className="hidden"
                          />
                          <div className="h-36 w-full rounded-xl overflow-hidden bg-[#161316]/60 border border-[#BABABA]/20">
                            <img
                              src={heroConfig.heroImage || DEFAULT_HERO_CONFIG.heroImage}
                              alt="Deepthi's Hero"
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => heroConfigFileRef.current?.click()}
                            className="glass-btn w-full py-2 px-3 rounded-xl text-xs font-semibold text-[#FFFFFF] flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5 text-[#BABABA]" />
                            <span>Upload Hero Image</span>
                          </button>
                          <input
                            type="url"
                            placeholder="Or paste Hero Image URL"
                            value={heroConfig.heroImage}
                            onChange={(e) =>
                              setHeroConfig((p) => ({
                                ...p,
                                heroImage: e.target.value,
                              }))
                            }
                            className="glass-input rounded-xl px-3 py-2 text-xs text-[#FFFFFF]"
                          />
                        </div>

                        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Brand Title (Navbar)
                            </span>
                            <input
                              type="text"
                              value={heroConfig.brandTitle}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  brandTitle: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Hero Eyebrow Tag
                            </span>
                            <input
                              type="text"
                              value={heroConfig.eyebrow}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  eyebrow: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1 sm:col-span-2">
                            <span className="text-[11px] font-medium glass-muted">
                              Main Hero Headline
                            </span>
                            <input
                              type="text"
                              value={heroConfig.headline}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  headline: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1 sm:col-span-2">
                            <span className="text-[11px] font-medium glass-muted">
                              Hero Subtext
                            </span>
                            <textarea
                              rows={2}
                              value={heroConfig.subtext}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  subtext: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2 text-[#FFFFFF] resize-none"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Primary Button Label
                            </span>
                            <input
                              type="text"
                              value={heroConfig.ctaLabel}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  ctaLabel: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Secondary Button Label
                            </span>
                            <input
                              type="text"
                              value={heroConfig.secondaryLabel}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  secondaryLabel: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Bottom Tradition Tag
                            </span>
                            <input
                              type="text"
                              value={heroConfig.traditionTag}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  traditionTag: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Watermark Text
                            </span>
                            <input
                              type="text"
                              value={heroConfig.watermarkText}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  watermarkText: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Top List Section Title
                            </span>
                            <input
                              type="text"
                              value={heroConfig.topListTitle}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  topListTitle: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Top List Subtitle
                            </span>
                            <input
                              type="text"
                              value={heroConfig.topListSubtitle}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  topListSubtitle: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Menu Section Title
                            </span>
                            <input
                              type="text"
                              value={heroConfig.menuTitle}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  menuTitle: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium glass-muted">
                              Menu Section Subtitle
                            </span>
                            <input
                              type="text"
                              value={heroConfig.menuSubtitle}
                              onChange={(e) =>
                                setHeroConfig((p) => ({
                                  ...p,
                                  menuSubtitle: e.target.value,
                                }))
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                            />
                          </label>
                        </div>
                      </div>
                    </section>

                    <section className="glass-card p-5 sm:p-6 rounded-[24px] space-y-4">
                      <div className="flex items-center justify-between gap-3">
                        <h2 className="text-base font-bold text-[#FFFFFF]">
                          Hero Carousel Slides ({heroBanners.length})
                        </h2>
                        <button
                          type="button"
                          onClick={openAddHero}
                          className="glass-btn-primary px-4 py-2 rounded-full font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Banner</span>
                        </button>
                      </div>

                    {heroBanners.length === 0 ? (
                      <p className="py-8 text-center text-xs glass-muted">
                        0 Hero Banners added.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {heroBanners.map((h) => (
                          <div
                            key={h.id}
                            className="glass-card rounded-2xl overflow-hidden flex flex-col justify-between"
                          >
                            <div>
                              <div className="h-32 w-full bg-white/5">
                                <img
                                  src={getItemImageSrc(h)}
                                  alt={h.headline}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="p-4 space-y-1">
                                <div className="text-sm font-bold text-[#FFFFFF]">
                                  {h.headline}
                                </div>
                                <p className="text-xs glass-muted">
                                  {h.subtext}
                                </p>
                              </div>
                            </div>
                            <div className="glass-row px-4 py-2.5 flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => openEditHero(h)}
                                className="glass-btn px-3 py-1 rounded-lg text-[#FFFFFF] text-xs font-medium flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3 glass-muted" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDelete({ kind: 'hero', hero: h })
                                }
                                className="glass-chip is-danger p-1.5 rounded-lg text-[#FFFFFF] cursor-pointer"
                                aria-label="Delete hero banner"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    </section>
                  </div>
                )}
              </motion.div>
            )}

            {/* 3. OVERVIEW: ZERO START + NO WHITE BORDERS */}
            {activeTab === 'overview' && (
              <motion.div
                key="sec-overview"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={tabSectionTransition}
                className="space-y-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] uppercase tracking-[0.2em] glass-muted block">
                      Zero Baseline Overview
                    </span>
                    <h1 className="text-2xl sm:text-3xl font-serif text-[#FFFFFF] mt-0.5">
                      Overview
                    </h1>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportDateToSheets}
                    className="glass-btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="glass-card p-5 rounded-[24px] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#BABABA]">
                        Cash
                      </span>
                      <Banknote className="w-4 h-4 glass-muted" />
                    </div>
                    <span className="text-2xl sm:text-3xl font-bold text-[#FFFFFF] tabular-nums block">
                      ₹{stats.cashTotal.toFixed(0)}
                    </span>
                  </div>

                  <div className="glass-card p-5 rounded-[24px] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#BABABA]">
                        UPI
                      </span>
                      <Smartphone className="w-4 h-4 glass-muted" />
                    </div>
                    <span className="text-2xl sm:text-3xl font-bold text-[#FFFFFF] tabular-nums block">
                      ₹{stats.upiTotal.toFixed(0)}
                    </span>
                  </div>

                  <div className="glass-card p-5 rounded-[24px] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#FFFFFF]">
                        Total Earnings
                      </span>
                      <Wallet className="w-4 h-4 glass-accent-text" />
                    </div>
                    <span className="text-2xl sm:text-3xl font-bold text-[#FFFFFF] tabular-nums block">
                      ₹{stats.totalEarnings.toFixed(0)}
                    </span>
                  </div>
                </div>

                <section className="glass-card p-5 sm:p-6 rounded-[24px] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#FFFFFF]">
                      Daily Sales Dot Graph
                    </h2>
                    <div className="flex items-center gap-4 text-[11px] text-[#BABABA]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#FF6D29] shadow-[0_0_8px_rgba(255,109,41,0.55)]" />
                        <span>High Sale</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#BABABA]" />
                        <span>Low Sale</span>
                      </span>
                    </div>
                  </div>

                  <div className="glass relative h-52 w-full rounded-2xl p-4 flex flex-col justify-between">
                    <div className="relative flex-1 w-full">
                      <svg
                        viewBox="0 0 700 140"
                        preserveAspectRatio="none"
                        className="w-full h-full overflow-visible"
                      >
                        <polyline
                          fill="none"
                          stroke="rgba(186, 186, 186, 0.45)"
                          strokeWidth="2.5"
                          points={dotGraphPoints
                            .map((pt, idx) => {
                              const x =
                                (idx / Math.max(1, dotGraphPoints.length - 1)) *
                                  640 +
                                30;
                              const y = 120 - (pt.yPct / 100) * 95;
                              return `${x},${y}`;
                            })
                            .join(' ')}
                        />
                        {dotGraphPoints.map((pt, idx) => {
                          const x =
                            (idx / Math.max(1, dotGraphPoints.length - 1)) *
                              640 +
                            30;
                          const y = 120 - (pt.yPct / 100) * 95;
                          const dotColor = pt.isHigh
                            ? '#FF6D29'
                            : pt.isLow
                            ? '#BABABA'
                            : '#453027';
                          return (
                            <g key={pt.day}>
                              {(pt.isHigh || pt.isLow) && (
                                <circle
                                  cx={x}
                                  cy={y}
                                  r="10"
                                  fill={dotColor}
                                  opacity="0.22"
                                />
                              )}
                              <circle
                                cx={x}
                                cy={y}
                                r="5.5"
                                fill={dotColor}
                                stroke="#161316"
                                strokeWidth="2"
                              />
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    <div className="grid grid-cols-7 gap-1 pt-2 text-center">
                      {dotGraphPoints.map((pt) => (
                        <div key={pt.day} className="leading-tight">
                          <span className="text-[10px] glass-muted block">
                            {pt.day}
                          </span>
                          <span className="text-[11px] font-bold text-[#FFFFFF] tabular-nums">
                            ₹{pt.sales}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              </motion.div>
            )}

            {/* 4. ORDER HISTORY: ZERO START */}
            {activeTab === 'history' && (
              <motion.div
                key="sec-history"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={tabSectionTransition}
                className="space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] uppercase tracking-[0.2em] glass-muted block">
                      {calendarDate}
                    </span>
                    <h1 className="text-2xl sm:text-3xl font-serif text-[#FFFFFF] mt-0.5">
                      Order History
                    </h1>
                  </div>
                  <span className="glass-chip px-3.5 py-1.5 rounded-full text-[#BABABA] text-xs font-medium tabular-nums">
                    {historyBillsToShow.length} Orders
                  </span>
                </div>

                {historyBillsToShow.length === 0 ? (
                  <div className="glass-card p-8 rounded-[24px] text-center space-y-1">
                    <p className="text-sm font-semibold text-[#FFFFFF]">
                      0 Orders on {calendarDate}
                    </p>
                    <p className="text-xs glass-muted">
                      Select any date in Calendar to inspect that date&apos;s
                      orders here.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                    {historyBillsToShow.map((b) => {
                      const lines = historyOrderLinesMap[b.billNo] || [];
                      return (
                        <button
                          key={b.billNo}
                          type="button"
                          onClick={() => setSelectedHistoryBill(b)}
                          className="glass-card text-left p-5 rounded-[24px] cursor-pointer flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#FFFFFF]">
                                {b.billNo} • {b.time}
                              </span>
                              <span className="glass-chip px-2.5 py-0.5 rounded-full text-[#FFFFFF] text-[10px] font-bold">
                                {b.paymentMode === 'cash' ? 'Cash' : 'UPI'}
                              </span>
                            </div>

                            <div className="space-y-1 pt-1">
                              {lines.map((line, i) => (
                                <div
                                  key={`${b.billNo}-h-${i}`}
                                  className="glass-row text-xs text-[#BABABA] flex items-center justify-between gap-2 pb-1"
                                >
                                  <span className="truncate">
                                    {line.name} × {line.qty}
                                  </span>
                                  <span className="glass-muted tabular-nums shrink-0">
                                    ₹{(line.qty * line.price).toFixed(0)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="glass-row pt-3 flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-[#BABABA]">
                              {b.paymentMode === 'cash' ? 'Cash' : 'UPI'}
                            </span>
                            <span className="text-base font-bold text-[#FFFFFF] tabular-nums">
                              ₹{b.total.toFixed(0)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}
        </main>

        {/* LIVE ORDER RIGHT-TO-LEFT ROUNDED DRAWER */}
        <AnimatePresence>
          {selectedLiveOrder && (
            <div
              onClick={() => setSelectedLiveOrderId(null)}
              className="glass-overlay fixed inset-0 z-50 flex justify-end"
            >
              <motion.div
                initial={{ x: '100%', opacity: 0.85 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: '100%', opacity: 0.85 }}
                transition={orielSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-full max-w-md h-full rounded-l-[28px] rounded-r-none p-6 flex flex-col justify-between gap-6 overflow-y-auto"
              >
                <div className="space-y-5">
                  <div className="glass-row flex items-center justify-between pb-4">
                    <div>
                      <span className="text-xs font-bold glass-muted block">
                        {selectedLiveOrder.billId} •{' '}
                        {selectedLiveOrder.serveCode}
                      </span>
                      <h3 className="text-lg font-bold text-[#FFFFFF]">
                        {selectedLiveOrder.guestName || 'Guest'}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedLiveOrderId(null)}
                      aria-label="Close order popup"
                      className="glass-button w-11 h-11 p-0 rounded-full flex items-center justify-center text-[#BABABA] hover:text-[#FFFFFF] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider glass-muted">
                      Items
                    </h4>
                    <div className="glass rounded-2xl">
                      {getOrderLines(selectedLiveOrder, menuItems).map((line, idx) => (
                        <div
                          key={`live-item-${idx}`}
                          className="glass-row px-3.5 py-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[#FFFFFF] block truncate">
                              {line.name}
                            </span>
                            <span className="text-[11px] glass-muted tabular-nums">
                              Qty: {line.qty} • ₹
                              {(line.qty * line.price).toFixed(0)}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                handleAdjustLineQty(
                                  selectedLiveOrder.billId,
                                  idx,
                                  1,
                                )
                              }
                              aria-label="Add quantity"
                              className="glass-button w-11 h-11 p-0 rounded-xl flex items-center justify-center text-[#FFFFFF] cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleAdjustLineQty(
                                  selectedLiveOrder.billId,
                                  idx,
                                  -1,
                                )
                              }
                              aria-label="Decrease quantity"
                              className="glass-button w-11 h-11 p-0 rounded-xl flex items-center justify-center text-[#FFFFFF] cursor-pointer"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleCancelLineItem(
                                  selectedLiveOrder.billId,
                                  idx,
                                )
                              }
                              className="glass-chip is-danger min-h-[44px] px-3 py-1.5 rounded-xl text-rose-200 text-[11px] font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="glass p-3.5 rounded-2xl space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#FF6D29] flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Waiter PIN Verification</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => router.push('/waiter?brand=deepthis')}
                        className="text-[10px] text-[#BABABA] hover:text-white underline cursor-pointer"
                      >
                        Open Waiter Floor
                      </button>
                    </div>

                    {selectedLiveOrder.served ? (
                      <div className="glass-chip is-ok w-full px-3 py-2 rounded-xl text-emerald-200 font-bold flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" />
                          <span>
                            Verified
                            {selectedLiveOrder.verifiedByWaiter
                              ? ` by ${selectedLiveOrder.verifiedByWaiter}`
                              : ''}{' '}
                            • Code {selectedLiveOrder.serveCode}
                          </span>
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {linkedWaiters.length > 0 && (
                          <select
                            aria-label="Select waiter"
                            value={selectedWaiterIdentifier}
                            onChange={(e) =>
                              setSelectedWaiterIdentifier(e.target.value)
                            }
                            className="glass-input rounded-xl px-3 py-2 text-xs text-white"
                          >
                            <option value="">Any Active Waiter (staff_accounts)</option>
                            {linkedWaiters.map((w) => (
                              <option key={w.id} value={w.identifier}>
                                {w.name} ({w.identifier})
                              </option>
                            ))}
                          </select>
                        )}
                        <div className="flex items-center gap-2">
                          <input
                            type="password"
                            inputMode="numeric"
                            placeholder="Waiter PIN (staff_accounts)"
                            value={waiterPinInput}
                            onChange={(e) => {
                              setPinVerifyError('');
                              setWaiterPinInput(e.target.value);
                            }}
                            className="glass-input flex-1 rounded-xl px-3 py-2 text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={isVerifyingPin}
                            onClick={() =>
                              void handleVerifyWaiterPin(selectedLiveOrder)
                            }
                            className="glass-btn-primary px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {isVerifyingPin ? 'Checking...' : 'Verify PIN'}
                          </button>
                        </div>
                        {pinVerifyError && (
                          <p className="text-[11px] text-rose-300 font-semibold">
                            {pinVerifyError}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="glass p-4 rounded-2xl flex items-center justify-between">
                    <span className="text-xs font-bold text-[#BABABA]">
                      Total
                    </span>
                    <span className="text-xl font-bold text-[#FFFFFF] tabular-nums">
                      ₹{selectedLiveOrder.total.toFixed(0)}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={handleSelectCash}
                        className={`py-2.5 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                          selectedPayMethod === 'cash'
                            ? 'glass-btn-primary'
                            : 'glass-btn text-[#FFFFFF]'
                        }`}
                      >
                        Cash
                      </button>

                      <button
                        type="button"
                        onClick={handleSelectUpi}
                        className={`py-2.5 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                          selectedPayMethod === 'upi'
                            ? 'glass-btn-primary'
                            : 'glass-btn text-[#FFFFFF]'
                        }`}
                      >
                        UPI
                      </button>

                      <button
                        type="button"
                        onClick={handleConfirmPaid}
                        className="glass-btn-primary py-2.5 px-3 rounded-full text-xs font-bold cursor-pointer"
                      >
                        Paid
                      </button>
                    </div>

                    {showCashBox && selectedPayMethod === 'cash' && (
                      <div className="glass p-4 rounded-2xl space-y-2.5 text-xs">
                        <label
                          htmlFor="mm-cash-input"
                          className="font-semibold text-[#BABABA] block"
                        >
                          Cash Received (₹)
                        </label>
                        <input
                          id="mm-cash-input"
                          type="number"
                          min="0"
                          value={cashGivenInput}
                          onChange={(e) => setCashGivenInput(e.target.value)}
                          className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF] font-bold tabular-nums"
                        />
                        <div className="glass-row flex items-center justify-between pt-2">
                          <span className="glass-muted">
                            Cash - How much I have to pay
                          </span>
                          <span className="text-sm font-bold text-[#FFFFFF] tabular-nums">
                            ₹{cashMinusPayable.toFixed(0)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* ORDER HISTORY DETAIL MODAL */}
        <AnimatePresence>
          {selectedHistoryBill && (
            <div
              onClick={() => setSelectedHistoryBill(null)}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-full max-w-sm rounded-[24px] p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold glass-muted block">
                      {selectedHistoryBill.billNo} •{' '}
                      {selectedHistoryBill.paymentMode === 'cash'
                        ? 'Cash'
                        : 'UPI'}
                    </span>
                    <h3 className="text-sm font-bold text-[#FFFFFF]">
                      {selectedHistoryBill.customerName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label="Close bill detail"
                    onClick={() => setSelectedHistoryBill(null)}
                    className="glass-btn w-9 h-9 p-0 rounded-full flex items-center justify-center text-[#BABABA] hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="glass rounded-2xl">
                  {getOrderLines(selectedHistoryBill).map((line, i) => (
                    <div
                      key={`hist-detail-${i}`}
                      className="glass-row px-3.5 py-2.5 flex items-center justify-between"
                    >
                      <span className="text-[#FFFFFF] font-medium">
                        {line.name} × {line.qty}
                      </span>
                      <span className="text-[#BABABA] font-bold tabular-nums">
                        ₹{(line.qty * line.price).toFixed(0)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="glass p-3.5 rounded-2xl flex items-center justify-between">
                  <span className="font-bold text-[#BABABA]">
                    {selectedHistoryBill.paymentMode === 'cash' ? 'Cash' : 'UPI'}
                  </span>
                  <span className="text-base font-bold text-[#FFFFFF] tabular-nums">
                    ₹{selectedHistoryBill.total.toFixed(0)}
                  </span>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* CALENDAR MODAL */}
        <AnimatePresence>
          {showCalendarModal && (
            <div
              onClick={() => setShowCalendarModal(false)}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-full max-w-sm rounded-[28px] p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 shrink-0">
                    <Sparkles className="w-4 h-4 glass-muted" />
                    <h3 className="text-sm font-bold text-[#FFFFFF]">
                      Calendar
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="month"
                      value={calendarMonth}
                      onChange={(e) =>
                        setCalendarMonth(e.target.value || '2026-12')
                      }
                      aria-label="Select month"
                      className="glass-input w-auto min-h-[36px] rounded-full px-3 py-1 text-[11px] text-[#FFFFFF] cursor-pointer"
                    />
                    <button
                      type="button"
                      aria-label="Close calendar"
                      onClick={() => setShowCalendarModal(false)}
                      className="glass-btn w-9 h-9 p-0 rounded-full flex items-center justify-center text-[#BABABA] hover:text-[#FFFFFF] cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {calendarDays.map((d) => {
                    const isSelected = d.dateStr === calendarDate;
                    return (
                      <button
                        key={d.dateStr}
                        type="button"
                        data-active={isSelected ? 'true' : undefined}
                        onClick={() =>
                          handleSelectCalendarDateToHistory(d.dateStr)
                        }
                        className={`glass-chip py-2 rounded-xl text-xs font-semibold tabular-nums cursor-pointer justify-center ${
                          isSelected
                            ? 'text-white font-bold'
                            : 'text-[#BABABA]'
                        }`}
                      >
                        {d.dayNum}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* CHANGE PASSWORD MODAL */}
        <AnimatePresence>
          {showPasswordModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                className="glass-modal w-full max-w-sm rounded-[24px] p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 glass-muted" />
                    <span>Change Password</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowPasswordModal(false)}
                    className="glass-muted hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {passwordStatus && (
                  <div
                    role="status"
                    className={`glass-chip w-full p-3 rounded-2xl text-xs font-medium ${
                      passwordStatus.type === 'ok'
                        ? 'is-ok text-[#FFFFFF]'
                        : 'is-danger text-[#FFFFFF]'
                    }`}
                  >
                    {passwordStatus.text}
                  </div>
                )}

                <form onSubmit={handleUpdatePassword} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={loginIdInput}
                    onChange={(e) => setLoginIdInput(e.target.value)}
                    placeholder="Mastermind ID"
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <input
                    type="password"
                    required
                    value={currentPasswordInput}
                    onChange={(e) => setCurrentPasswordInput(e.target.value)}
                    placeholder="Current Password"
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <input
                    type="password"
                    required
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="New Password"
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="glass-btn-primary w-full py-3 rounded-full font-semibold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {savingPassword ? 'Saving...' : 'Update Password'}
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* CATEGORY MODAL */}
        <AnimatePresence>
          {showCatModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                className="glass-modal w-full max-w-sm rounded-[24px] p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#FFFFFF]">
                    {editingCat ? 'Edit Category' : 'Add Category'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowCatModal(false)}
                    className="glass-muted hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSaveCat} className="space-y-3">
                  <input
                    type="text"
                    required
                    placeholder="Category name"
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <input
                    type="text"
                    placeholder="Note (optional)"
                    value={catDesc}
                    onChange={(e) => setCatDesc(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-semibold uppercase tracking-wider cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* ITEM MODAL */}
        <AnimatePresence>
          {showItemModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                className="glass-modal w-full max-w-sm rounded-[24px] p-6 space-y-4 text-xs max-h-[90dvh] overflow-y-auto"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#FFFFFF]">
                    {editingItem ? 'Edit Item' : 'Add Item'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowItemModal(false)}
                    className="glass-muted hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveItem} className="space-y-3">
                  <div className="space-y-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleComputerImageUpload(e, 'item')}
                      className="hidden"
                    />
                    <div className="glass h-28 w-full rounded-2xl overflow-hidden flex items-center justify-center">
                      {itemImage ? (
                        <img
                          src={itemImage}
                          alt="Preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 glass-muted" />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="glass-btn w-full py-2.5 px-3.5 rounded-xl text-[#FFFFFF] font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 glass-muted" />
                      <span>Upload Pic from Computer</span>
                    </button>
                  </div>

                  <input
                    type="text"
                    required
                    placeholder="Name"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      required
                      min="1"
                      placeholder="Price ₹"
                      value={itemPrice}
                      onChange={(e) => setItemPrice(e.target.value)}
                      className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                    />
                    <select
                      value={itemCat}
                      onChange={(e) => setItemCat(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2.5 text-[#FFFFFF]"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <input
                    type="text"
                    placeholder="Dish Description / Tagline (shown on Deepthi's)"
                    value={itemTeluguTag}
                    onChange={(e) => setItemTeluguTag(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setItemFoodType((prev) =>
                          prev === 'veg' ? 'non_veg' : 'veg',
                        )
                      }
                      className={`glass-chip py-2.5 rounded-xl text-xs font-semibold justify-center cursor-pointer ${
                        itemFoodType === 'veg'
                          ? 'is-ok text-[#FFFFFF]'
                          : 'text-[#FFFFFF]'
                      }`}
                    >
                      {itemFoodType === 'veg' ? 'Veg Dish' : 'Non-Veg Dish'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setItemIsStar((v) => !v)}
                      className={`glass-chip py-2.5 rounded-xl text-xs font-semibold justify-center cursor-pointer flex items-center gap-1.5 ${
                        itemIsStar
                          ? 'border-[#FFFFFF] bg-[#453027]/70 text-[#FFFFFF]'
                          : 'text-[#BABABA]'
                      }`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          itemIsStar ? 'fill-[#FFFFFF]' : ''
                        }`}
                      />
                      <span>{itemIsStar ? 'Top List: ON' : 'Top List: OFF'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setItemAvailable((v) => !v)}
                    className={`glass-chip w-full py-2.5 rounded-xl text-xs font-bold justify-center cursor-pointer ${
                      itemAvailable
                        ? 'is-ok text-[#FFFFFF]'
                        : 'is-danger text-rose-200'
                    }`}
                  >
                    {itemAvailable ? 'Available' : 'Out of Stock'}
                  </button>

                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-semibold uppercase tracking-wider cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* PROMO MODAL */}
        <AnimatePresence>
          {showPromoModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                className="glass-modal w-full max-w-sm rounded-[24px] p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#FFFFFF]">
                    {editingPromo ? 'Edit Promo' : 'Add Promo'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowPromoModal(false)}
                    className="glass-muted hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSavePromo} className="space-y-3">
                  <input
                    type="text"
                    required
                    placeholder="Promo title"
                    value={promoTitle}
                    onChange={(e) => setPromoTitle(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <input
                    type="text"
                    placeholder="Promo code"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <input
                    type="text"
                    placeholder="Offer details"
                    value={promoDiscount}
                    onChange={(e) => setPromoDiscount(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-semibold uppercase tracking-wider cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* HERO BANNER MODAL */}
        <AnimatePresence>
          {showHeroModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                className="glass-modal w-full max-w-sm rounded-[24px] p-6 space-y-4 text-xs max-h-[90dvh] overflow-y-auto"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#FFFFFF]">
                    {editingHero ? 'Edit Hero Banner' : 'Add Hero Banner'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowHeroModal(false)}
                    className="glass-muted hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSaveHero} className="space-y-3">
                  <div className="space-y-2">
                    <input
                      ref={heroFileRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleComputerImageUpload(e, 'hero')}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => heroFileRef.current?.click()}
                      className="glass-btn w-full py-2.5 px-3.5 rounded-xl text-[#FFFFFF] font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 glass-muted" />
                      <span>Upload Banner from Computer</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Headline"
                    value={heroHeadline}
                    onChange={(e) => setHeroHeadline(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <input
                    type="text"
                    placeholder="Subtext"
                    value={heroSubtext}
                    onChange={(e) => setHeroSubtext(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-[#FFFFFF]"
                  />
                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-semibold uppercase tracking-wider cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* IN-APP DELETE CONFIRMATION MODAL */}
        <AnimatePresence>
          {pendingDelete && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={orielQuickSpring}
                className="glass-modal w-full max-w-sm rounded-[24px] p-6 space-y-4 text-xs"
              >
                <h3 className="text-sm font-bold text-[#FFFFFF]">
                  Confirm Delete
                </h3>
                <p className="text-[#BABABA]">
                  {pendingDelete.kind === 'category'
                    ? `Delete "${pendingDelete.category.name}"?`
                    : pendingDelete.kind === 'item'
                    ? `Delete "${pendingDelete.item.name}"?`
                    : pendingDelete.kind === 'promo'
                    ? `Delete "${pendingDelete.promo.title}"?`
                    : `Delete "${pendingDelete.hero.headline}"?`}
                </p>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPendingDelete(null)}
                    className="glass-btn px-4 py-2 rounded-full text-[#FFFFFF] font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmPendingDelete}
                    className="glass-btn-primary px-4 py-2 rounded-full font-semibold cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
