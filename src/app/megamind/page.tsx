'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { sanitizeSheetCell } from '@/lib/format';
import {
  ArrowLeft,
  Cpu,
  Lock,
  LogOut,
  CheckCircle2,
  ReceiptText,
  Sparkles,
  Megaphone,
  UtensilsCrossed,
  Plus,
  Minus,
  Edit3,
  Trash2,
  Camera,
  X,
  ExternalLink,
  BarChart3,
  Clock,
  CalendarDays,
  Wallet,
  BadgeCheck,
  Printer,
  Merge,
  Banknote,
  Smartphone,
  Layers,
  Check,
  KeyRound,
  Ban,
  RefreshCw,
  Calendar,
  Tag,
  PanelLeftOpen,
  PanelLeftClose,
  Eye,
  EyeOff,
  Copy,
  FileSpreadsheet,
  FolderPlus,
  Power,
  ChevronRight,
  User,
} from 'lucide-react';
import {
  JoyBoyStoreState,
  JoyBoyCategory,
  JoyBoyMenuItem,
  JoyBoyPromoSlide,
  DEFAULT_JOYBOY_CATEGORIES,
  DEFAULT_JOYBOY_STATE,
  JOYBOY_CHANNEL,
  JOYBOY_STORAGE_KEY,
  getJoyBoyAddonPrice,
  getResolvedJoyBoyCategories,
  readJoyBoyStore,
  splitJoyBoySummaryParts,
  writeJoyBoyStore,
} from '@/lib/joyboy-store';
import {
  JOYBOY_ORDERING_KEY,
  fetchServerShopStatus,
  saveServerShopStatus,
} from '@/lib/shop-status-client';
import {
  emitShopRealtimePing,
  subscribeShopRealtimePing,
} from '@/lib/realtime';
import { playNewOrderChime } from '@/lib/live-sound';

type MegamindTab =
  | 'orders'
  | 'menu'
  | 'promos'
  | 'brand'
  | 'dashboard';

interface RunningBillRecord {
  billId: string;
  serveCode: string;
  guestName?: string;
  guestPhone?: string;
  tableName: string;
  itemsSummary: string;
  total: number;
  time: string;
  status: 'running' | 'paid';
  served: boolean;
}

interface ParsedOrderLine {
  qty: number;
  name: string;
  addon: string | null;
}

interface ExtraHeroShowcaseItem {
  id: string;
  name: string;
  price: number;
  tag: string;
  image: string;
}

interface OrderTimestampEntry {
  createdTime: string;
  paidTime?: string;
  dateKey: string;
  paymentMode?: 'UPI' | 'Cash';
  amountPaid?: number;
  changeGiven?: number;
}

const RUNNING_BILLS_KEY = 'vamc_joyboy_running_bills_v1';
const ORDER_DATE_MAP_KEY = 'vamc_joyboy_order_dates_v1';
const ORDER_TIMESTAMPS_KEY = 'vamc_joyboy_order_timestamps_v1';
const EXTRA_HERO_ITEMS_KEY = 'vamc_joyboy_extra_hero_items_v1';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const saasEase = [0.22, 1, 0.36, 1] as const;

const iosSpring = {
  type: 'tween' as const,
  duration: 0.16,
  ease: saasEase,
};

const drawerSlideSpring = {
  type: 'tween' as const,
  duration: 0.2,
  ease: saasEase,
};

const tapSpring = {
  type: 'tween' as const,
  duration: 0.12,
  ease: saasEase,
};

const SIDE_TABS: ReadonlyArray<{
  id: MegamindTab;
  label: string;
  icon: typeof ReceiptText;
}> = [
  { id: 'orders', label: 'Live Orders', icon: ReceiptText },
  { id: 'menu', label: 'Menu Stocks', icon: UtensilsCrossed },
  { id: 'promos', label: 'Promos', icon: Megaphone },
  { id: 'brand', label: 'Brand & Hero', icon: Sparkles },
  { id: 'dashboard', label: 'Analytics', icon: BarChart3 },
];

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TIME_SLOTS = [
  { label: '11 AM–2 PM', short: 'Lunch' },
  { label: '2 PM–5 PM', short: 'Afternoon' },
  { label: '5 PM–8 PM', short: 'Evening' },
  { label: '8 PM–11 PM', short: 'Night' },
];

function getTodayIsoDateKey(now = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateDDMMYYYY(isoDateKey: string): string {
  const parts = isoDateKey.split('-');
  if (parts.length !== 3) return isoDateKey;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

function formatCurrentRealTime(now = new Date()): string {
  return now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function buildCalendarCells(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<{ day: number | null; isoKey: string | null }> = [];

  for (let i = 0; i < firstDay; i++) {
    cells.push({ day: null, isoKey: null });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const mm = String(monthIndex + 1).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    cells.push({ day: d, isoKey: `${year}-${mm}-${dd}` });
  }
  return cells;
}

function toRoundFigure(amount: number): number {
  const safe = Math.max(0, Number(amount) || 0);
  if (safe === 0) return 0;
  return Math.round(safe / 10) * 10;
}

function parseHourFromTimeStr(timeStr: string): number {
  const match = (timeStr || '').match(
    /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i,
  );
  if (!match) return 19;
  let hr = Number(match[1]) || 19;
  const meridiem = (match[4] || '').toLowerCase();
  if (meridiem === 'pm' && hr < 12) hr += 12;
  if (meridiem === 'am' && hr === 12) hr = 0;
  return hr;
}

function getAddonPriceFromLabel(addonLabel?: string | null): number {
  return getJoyBoyAddonPrice(addonLabel);
}

function parseOrderSummary(summary: string): {
  serveCode: string | null;
  isPaidTag: boolean;
  lines: ParsedOrderLine[];
} {
  const isPaidTag = /\[PAID\]/i.test(summary || '');
  const codeMatch = (summary || '').match(/\[Code\s+([^\]]+)\]/i);
  const serveCode = codeMatch ? codeMatch[1] : null;
  const cleaned = (summary || '')
    .replace(/\[PAID\]\s*/gi, '')
    .replace(/\[Code\s+[^\]]+\]\s*/gi, '')
    .trim();

  if (!cleaned) return { serveCode, isPaidTag, lines: [] };

  const parts = splitJoyBoySummaryParts(cleaned);

  const lines: ParsedOrderLine[] = parts.map((part) => {
    const qtyMatch = part.match(/^(\d+)x\s+(.*)$/i);
    const qty = qtyMatch ? Math.max(1, Number(qtyMatch[1]) || 1) : 1;
    const rest = qtyMatch ? qtyMatch[2] : part;
    const addonMatch = rest.match(/^(.*?)\s*\(([^)]+)\)$/);
    if (addonMatch) {
      return {
        qty,
        name: addonMatch[1].trim(),
        addon: addonMatch[2].trim(),
      };
    }
    return { qty, name: rest.trim(), addon: null };
  });

  return { serveCode, isPaidTag, lines };
}

function serializeOrderLines(
  lines: ParsedOrderLine[],
  serveCode: string | null,
  isPaidTag: boolean,
): string {
  const body = lines
    .map((l) => `${l.qty}x ${l.name}${l.addon ? ` (${l.addon})` : ''}`)
    .join(', ');
  const codePrefix = serveCode ? `[Code ${serveCode}] ` : '';
  const paidPrefix = isPaidTag ? '[PAID] ' : '';
  return `${paidPrefix}${codePrefix}${body}`.trim();
}

function isComboItem(item: JoyBoyMenuItem): boolean {
  const tag = `${item.uniqueness || ''} ${item.name || ''}`.toLowerCase();
  return tag.includes('combo');
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function isOrderPaid(ord: JoyBoyStoreState['orders'][number]): boolean {
  return (
    String(ord.status).toLowerCase() === 'paid' ||
    ord.itemsSummary.includes('[PAID]') ||
    ord.guestName.startsWith('Settled (')
  );
}

function LiveAnalogDigitalClock({ now }: { now: Date }) {
  const seconds = now.getSeconds();
  const minutes = now.getMinutes();
  const hours = now.getHours() % 12;

  const secDeg = seconds * 6;
  const minDeg = minutes * 6 + seconds * 0.1;
  const hourDeg = hours * 30 + minutes * 0.5;

  const digitalTime = now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const dateLabel = formatDateDDMMYYYY(getTodayIsoDateKey(now));

  return (
    <div className="neu-well flex items-center gap-2.5 px-3 py-1 rounded-full">
      <svg
        width="26"
        height="26"
        viewBox="0 0 32 32"
        className="shrink-0"
        aria-label="Analog clock"
      >
        <circle
          cx="16"
          cy="16"
          r="14.5"
          fill="#121212"
          stroke="rgba(255, 255, 255, 0.14)"
          strokeWidth="1.5"
        />
        <line
          x1="16"
          y1="3"
          x2="16"
          y2="5.5"
          stroke="#B3B3B3"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <line
          x1="29"
          y1="16"
          x2="26.5"
          y2="16"
          stroke="#727272"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <line
          x1="16"
          y1="29"
          x2="16"
          y2="26.5"
          stroke="#727272"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <line
          x1="3"
          y1="16"
          x2="5.5"
          y2="16"
          stroke="#727272"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <line
          x1="16"
          y1="16"
          x2="16"
          y2="8.5"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
          transform={`rotate(${hourDeg} 16 16)`}
        />
        <line
          x1="16"
          y1="16"
          x2="16"
          y2="6"
          stroke="#B3B3B3"
          strokeWidth="1.4"
          strokeLinecap="round"
          transform={`rotate(${minDeg} 16 16)`}
        />
        <line
          x1="16"
          y1="19"
          x2="16"
          y2="4.5"
          stroke="#1DB954"
          strokeWidth="1.2"
          strokeLinecap="round"
          transform={`rotate(${secDeg} 16 16)`}
        />
        <circle cx="16" cy="16" r="1.6" fill="#FFFFFF" />
      </svg>

      <div className="leading-tight">
        <span className="text-[11px] font-bold text-[#FFFFFF] tabular-nums block">
          {digitalTime}
        </span>
        <span className="text-[9px] font-semibold text-[#B3B3B3] tabular-nums block">
          {dateLabel}
        </span>
      </div>
    </div>
  );
}

const saasSurfaceCard = 'neu-card';

const saasSurfaceInset = 'neu-well';

export default function MegamindPage() {
  const router = useRouter();

  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  const [activeTab, setActiveTab] = useState<MegamindTab>('orders');
  const [sidePanelOpen, setSidePanelOpen] = useState(false);

  const [store, setStore] = useState<JoyBoyStoreState>(DEFAULT_JOYBOY_STATE);
  const [orderingEnabled, setOrderingEnabled] = useState<boolean>(true);
  const [isTogglingOrdering, setIsTogglingOrdering] = useState<boolean>(false);
  const isTogglingOrderingRef = useRef<boolean>(false);
  const [runningBills, setRunningBills] = useState<RunningBillRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const [nowClock, setNowClock] = useState<Date>(() => new Date());

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedTime, setLastRefreshedTime] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getTodayIsoDateKey(),
  );
  const [calendarViewYear, setCalendarViewYear] = useState(() =>
    new Date().getFullYear(),
  );
  const [calendarViewMonth, setCalendarViewMonth] = useState(() =>
    new Date().getMonth(),
  );
  const [orderDateMap, setOrderDateMap] = useState<Record<string, string>>({});
  const orderDateMapRef = useRef<Record<string, string>>({});
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const initialOrdersSyncedRef = useRef<boolean>(false);
  const [orderTimestamps, setOrderTimestamps] = useState<
    Record<string, OrderTimestampEntry>
  >({});
  const [showCalendarPopover, setShowCalendarPopover] = useState(false);
  const calendarPopoverRef = useRef<HTMLDivElement | null>(null);

  // Change Password Modal State (server scrypt backed, no localStorage credentials)
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [megamindIdInput, setMegamindIdInput] = useState('joyboy');
  const [currentPwdInput, setCurrentPwdInput] = useState('');
  const [newPwdInput, setNewPwdInput] = useState('');
  const [confirmPwdInput, setConfirmPwdInput] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [pwdModalError, setPwdModalError] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'Cash'>('UPI');
  const [cashTendered, setCashTendered] = useState('');
  const [waiterPinInput, setWaiterPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedMergeIds, setSelectedMergeIds] = useState<string[]>([]);

  const [menuSubView, setMenuSubView] = useState<'items' | 'combos'>('items');
  const [showComboModal, setShowComboModal] = useState(false);
  const [comboName, setComboName] = useState('');
  const [comboSelectedIds, setComboSelectedIds] = useState<string[]>([]);
  const [comboOfferPrice, setComboOfferPrice] = useState('');
  const [comboImage, setComboImage] = useState('');

  const [showPromoModal, setShowPromoModal] = useState(false);
  const [editingPromo, setEditingPromo] = useState<JoyBoyPromoSlide | null>(null);
  const [promoBadge, setPromoBadge] = useState('');
  const [promoText, setPromoText] = useState('');

  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<JoyBoyMenuItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState<string>('burgers');
  const [itemPrice, setItemPrice] = useState('');
  const [itemImage, setItemImage] = useState('');

  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const [showBrandNameModal, setShowBrandNameModal] = useState(false);
  const [brandNameDraft, setBrandNameDraft] = useState('');
  const [extraHeroItems, setExtraHeroItems] = useState<ExtraHeroShowcaseItem[]>(
    [],
  );
  const [showExtraHeroModal, setShowExtraHeroModal] = useState(false);
  const [extraHeroName, setExtraHeroName] = useState('');
  const [extraHeroPrice, setExtraHeroPrice] = useState('');
  const [extraHeroTag, setExtraHeroTag] = useState('Featured Special');
  const [extraHeroImage, setExtraHeroImage] = useState('');

  // Server-backed Auth Guard (no localStorage session/password)
  useEffect(() => {
    try {
      localStorage.removeItem('vamc_megamind_auth_session_v1');
      localStorage.removeItem('vamc_megamind_custom_pwd_v1');
      sessionStorage.removeItem('vamc_megamind_auth_session_v1');
      sessionStorage.removeItem('vamc_megamind_custom_pwd_v1');
    } catch {
      // Ignore
    }

    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/megamind', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data?.authenticated) {
          router.replace('/megamind/login');
          return;
        }
        if (data.identifier) {
          setMegamindIdInput(String(data.identifier));
        }
        setAuthenticated(true);
      } catch {
        if (active) router.replace('/megamind/login');
      } finally {
        if (active) setAuthChecking(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    let lastDay = getTodayIsoDateKey();
    const tick = window.setInterval(() => {
      const current = new Date();
      setNowClock(current);
      const currentDay = getTodayIsoDateKey(current);
      if (currentDay !== lastDay) {
        setSelectedDate((prev) => (prev === lastDay ? currentDay : prev));
        lastDay = currentDay;
      }
    }, 1000);
    return () => window.clearInterval(tick);
  }, []);

  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
      toastTimerRef.current = null;
    }, 2500);
  }, []);

  const broadcastCustomPayload = useCallback(
    (payload: Record<string, unknown>) => {
      try {
        const bc = new BroadcastChannel(JOYBOY_CHANNEL);
        bc.postMessage(payload);
        bc.close();
      } catch {
        // Ignore
      }
    },
    [],
  );

  const handleToggleOrdering = useCallback(async () => {
    if (isTogglingOrderingRef.current) return;
    isTogglingOrderingRef.current = true;
    setIsTogglingOrdering(true);
    const next = !orderingEnabled;
    setOrderingEnabled(next);
    try {
      for (const chName of [JOYBOY_CHANNEL, 'vamc_megamind_sync']) {
        try {
          const ch = new BroadcastChannel(chName);
          ch.postMessage({
            type: 'joyboy_ordering_toggle',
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
          ? 'JoyBoy ordering ON — customers can place orders'
          : 'JoyBoy ordering OFF — Explore Menu & Not Available mode',
      );

      const saved = await saveServerShopStatus('joyboy', next);
      if (!saved.ok) {
        setOrderingEnabled(!next);
        notify('Failed to sync JoyBoy ordering toggle to server');
      }
    } finally {
      isTogglingOrderingRef.current = false;
      setIsTogglingOrdering(false);
    }
  }, [notify, orderingEnabled]);

  const syncOrderDatesAndTimes = useCallback(
    (orders: JoyBoyStoreState['orders']) => {
      const todayKey = getTodayIsoDateKey();
      const nowTime = formatCurrentRealTime();
      const currentDateMap = orderDateMapRef.current;

      let dateChanged = false;
      const nextDateMap = { ...currentDateMap };
      for (const ord of orders) {
        if (!nextDateMap[ord.orderId]) {
          nextDateMap[ord.orderId] = todayKey;
          dateChanged = true;
        }
      }
      if (dateChanged) {
        orderDateMapRef.current = nextDateMap;
        setOrderDateMap(nextDateMap);
      }

      setOrderTimestamps((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const ord of orders) {
          const ordDateKey = nextDateMap[ord.orderId] || todayKey;
          const totalRounded = toRoundFigure(ord.total);
          if (!next[ord.orderId]) {
            const paidAlready = isOrderPaid(ord);
            next[ord.orderId] = {
              createdTime: ord.time || nowTime,
              paidTime: paidAlready ? nowTime : undefined,
              dateKey: ordDateKey,
              paymentMode: paidAlready ? 'UPI' : undefined,
              amountPaid: paidAlready ? totalRounded : undefined,
              changeGiven: paidAlready ? 0 : undefined,
            };
            changed = true;
          } else if (isOrderPaid(ord) && !next[ord.orderId].paidTime) {
            next[ord.orderId] = {
              ...next[ord.orderId],
              paidTime: nowTime,
              paymentMode: next[ord.orderId].paymentMode || 'UPI',
              amountPaid: next[ord.orderId].amountPaid ?? totalRounded,
              changeGiven: next[ord.orderId].changeGiven ?? 0,
            };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [],
  );

  const pushJoyBoyToServer = useCallback(
    async (
      action: 'catalog_update' | 'orders_update',
      payload: Record<string, unknown>,
    ) => {
      try {
        const res = await fetch('/api/joyboy/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action, ...payload }),
        });
        if (res.ok) {
          emitShopRealtimePing('joyboy');
        }
      } catch {
        // Keep optimistic local state if offline
      }
    },
    [],
  );

  const syncFromServer = useCallback(
    async (showSyncToast = false) => {
      try {
        const res = await fetch('/api/joyboy/sync', {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          store?: JoyBoyStoreState;
          runningBills?: RunningBillRecord[];
          extraHeroItems?: ExtraHeroShowcaseItem[];
          orderDateMap?: Record<string, string>;
          orderTimestamps?: Record<string, OrderTimestampEntry>;
          orderingEnabled?: boolean;
        };

        if (typeof data.orderingEnabled === 'boolean') {
          setOrderingEnabled(data.orderingEnabled);
        }
        if (data.orderDateMap && typeof data.orderDateMap === 'object') {
          orderDateMapRef.current = {
            ...data.orderDateMap,
            ...orderDateMapRef.current,
          };
          setOrderDateMap(orderDateMapRef.current);
        }
        if (data.orderTimestamps && typeof data.orderTimestamps === 'object') {
          setOrderTimestamps((prev) => ({ ...data.orderTimestamps, ...prev }));
        }
        if (data.store) {
          const nextOrders = data.store.orders || [];
          const activeIds = nextOrders
            .filter(
              (o) =>
                String(o.status).toLowerCase() !== 'paid' &&
                !o.itemsSummary.includes('[PAID]'),
            )
            .map((o) => o.orderId);
          if (initialOrdersSyncedRef.current) {
            const hasNew = activeIds.some(
              (id) => !knownOrderIdsRef.current.has(id),
            );
            if (hasNew) {
              playNewOrderChime();
              notify('New JoyBoy order received!');
            }
          }
          knownOrderIdsRef.current = new Set(activeIds);
          initialOrdersSyncedRef.current = true;

          writeJoyBoyStore(data.store, 'megamind');
          setStore(data.store);
          syncOrderDatesAndTimes(nextOrders);
        }
        if (Array.isArray(data.runningBills)) {
          setRunningBills(data.runningBills);
        }
        if (Array.isArray(data.extraHeroItems)) {
          setExtraHeroItems(data.extraHeroItems);
        }
        setLastRefreshedTime(formatCurrentRealTime());
        if (showSyncToast) notify('Orders synced live');
      } catch {
        // Keep in-memory state if transient network error
      }
    },
    [notify, syncOrderDatesAndTimes],
  );

  const refreshLiveOrders = useCallback(
    (showToast = false) => {
      setIsRefreshing(true);
      void syncFromServer(showToast);
      setLastRefreshedTime(formatCurrentRealTime());
      window.setTimeout(() => setIsRefreshing(false), 360);
    },
    [syncFromServer],
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        calendarPopoverRef.current &&
        !calendarPopoverRef.current.contains(e.target as Node)
      ) {
        setShowCalendarPopover(false);
      }
    };
    if (showCalendarPopover) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showCalendarPopover]);

  useEffect(() => {
    if (!authenticated) return;

    void fetchServerShopStatus().then((status) => {
      if (status) setOrderingEnabled(status.joyboy);
    });

    setLastRefreshedTime(formatCurrentRealTime());

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(JOYBOY_CHANNEL);
      bc.onmessage = (ev) => {
        if (
          ev.data?.type === 'joyboy_ordering_toggle' &&
          typeof ev.data.orderingEnabled === 'boolean'
        ) {
          setOrderingEnabled(ev.data.orderingEnabled);
          return;
        }
        if (ev.data?.state) {
          const next = ev.data.state as JoyBoyStoreState;
          setStore(next);
          syncOrderDatesAndTimes(next.orders);
        }
        if (Array.isArray(ev.data?.runningBills)) {
          setRunningBills(ev.data.runningBills as RunningBillRecord[]);
        }
        if (!ev.data?.state && !Array.isArray(ev.data?.runningBills)) {
          const latest = readJoyBoyStore();
          setStore(latest);
          syncOrderDatesAndTimes(latest.orders);
        }
      };
    } catch {
      // Ignore
    }

    void syncFromServer();

    const unsubRealtime = subscribeShopRealtimePing(
      ['joyboy', 'shop-status'],
      () => {
        void syncFromServer();
      },
    );

    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncFromServer();
      }
    };
    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);

    return () => {
      unsubRealtime();
      if (bc) bc.close();
      window.removeEventListener('focus', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
    };
  }, [authenticated, syncOrderDatesAndTimes, syncFromServer]);

  useEffect(() => {
    if (!authenticated) return;
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncFromServer();
      }
    }, 6000);
    return () => window.clearInterval(pollTimer);
  }, [authenticated, syncFromServer]);

  const commitStore = (next: JoyBoyStoreState, msg = 'Synced to JoyBoy') => {
    const saved = writeJoyBoyStore(next, 'megamind');
    setStore(saved);
    syncOrderDatesAndTimes(saved.orders);
    void pushJoyBoyToServer('catalog_update', { store: saved });
    notify(msg);
  };

  const handleLogout = async () => {
    try {
      const res = await fetch('/api/auth/megamind', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ action: 'logout' }),
      });
      if (!res.ok) return;
      router.replace('/megamind/login');
    } catch {
      // Preserve session page if revocation request failed
    }
  };

  const openChangePasswordModal = () => {
    setCurrentPwdInput('');
    setNewPwdInput('');
    setConfirmPwdInput('');
    setShowNewPwd(false);
    setPwdModalError('');
    setShowPasswordModal(true);
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPwd) return;
    setPwdModalError('');

    const cleanNew = newPwdInput.trim();
    if (cleanNew.length < 6) {
      setPwdModalError('New password must be at least 6 characters.');
      return;
    }

    if (cleanNew !== confirmPwdInput.trim()) {
      setPwdModalError('New password and confirmation do not match.');
      return;
    }

    setSavingPwd(true);
    try {
      const res = await fetch('/api/auth/megamind/credentials', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          currentPassword: currentPwdInput.trim(),
          newIdentifier: megamindIdInput.trim().toLowerCase() || 'joyboy',
          newPassword: cleanNew,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        setPwdModalError(data?.error || 'Failed to update password.');
        return;
      }

      setShowPasswordModal(false);
      setCurrentPwdInput('');
      setNewPwdInput('');
      setConfirmPwdInput('');
      notify('Scrypt password updated');
    } catch {
      setPwdModalError('Network error while updating password.');
    } finally {
      setSavingPwd(false);
    }
  };

  const todayIsoKey = getTodayIsoDateKey(nowClock);
  const isTodaySelected = selectedDate === todayIsoKey;

  const ordersForSelectedDate = useMemo(() => {
    return store.orders.filter((ord) => {
      const assignedDate = orderDateMap[ord.orderId] || todayIsoKey;
      return assignedDate === selectedDate;
    });
  }, [store.orders, orderDateMap, selectedDate, todayIsoKey]);

  const availableCalendarDates = useMemo(() => {
    const set = new Set<string>([todayIsoKey]);
    Object.values(orderDateMap).forEach((d) => {
      if (d) set.add(d);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [orderDateMap, todayIsoKey]);

  const handleCopyOrdersSheet = useCallback(async () => {
    const headers = [
      'Order ID',
      'Table / Mode',
      'Guest Name',
      'Order Items',
      'Date',
      'Order Created Time',
      'Order Paid Time',
      'Payment Mode',
      'Total Bill (₹)',
      'Amount Paid (₹)',
      'Change Returned (₹)',
      'Status',
    ];

    const rows = ordersForSelectedDate.map((ord) => {
      const ts = orderTimestamps[ord.orderId];
      const paid = isOrderPaid(ord);
      const dateStr = formatDateDDMMYYYY(
        ts?.dateKey || orderDateMap[ord.orderId] || selectedDate,
      );
      const createdAt = ts?.createdTime || ord.time || '-';
      const paidAt = paid ? ts?.paidTime || '-' : 'Pending';
      const total = toRoundFigure(ord.total);
      const mode = paid ? ts?.paymentMode || 'UPI' : 'Unpaid';
      const amtPaid = paid ? ts?.amountPaid ?? total : 0;
      const changeBack = paid ? ts?.changeGiven ?? 0 : 0;
      const cleanItems = ord.itemsSummary
        .replace(/\[PAID\]\s*/gi, '')
        .replace(/\[Code\s+[^\]]+\]\s*/gi, '')
        .replace(/\t|\n|\r/g, ' ')
        .trim();
      const cleanGuest = (ord.guestName || '')
        .replace(/\t|\n|\r/g, ' ')
        .trim();

      return [
        sanitizeSheetCell(ord.orderId),
        sanitizeSheetCell(ord.tableOrMode),
        sanitizeSheetCell(cleanGuest),
        sanitizeSheetCell(cleanItems),
        sanitizeSheetCell(dateStr),
        sanitizeSheetCell(createdAt),
        sanitizeSheetCell(paidAt),
        sanitizeSheetCell(mode),
        sanitizeSheetCell(total),
        sanitizeSheetCell(amtPaid),
        sanitizeSheetCell(changeBack),
        paid ? 'Paid' : 'Live',
      ].join('\t');
    });

    const tsvContent = [headers.join('\t'), ...rows].join('\n');

    try {
      await navigator.clipboard.writeText(tsvContent);
      notify(
        `Copied ${ordersForSelectedDate.length} orders sheet! Paste in Google Sheets`,
      );
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = tsvContent;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      notify(
        `Copied ${ordersForSelectedDate.length} orders sheet! Paste in Google Sheets`,
      );
    }
  }, [ordersForSelectedDate, orderTimestamps, orderDateMap, selectedDate, notify]);

  const selectedOrder = useMemo(
    () => store.orders.find((o) => o.orderId === selectedOrderId) || null,
    [store.orders, selectedOrderId],
  );

  const isOrderWaiterConfirmed = useCallback(
    (ord: JoyBoyStoreState['orders'][number]) => {
      if (ord.status === 'served') return true;
      const matchingBill = runningBills.find((b) => b.billId === ord.orderId);
      return Boolean(matchingBill?.served);
    },
    [runningBills],
  );

  const handleConfirmWaiterPin = async (
    ord: JoyBoyStoreState['orders'][number],
  ) => {
    const parsed = parseOrderSummary(ord.itemsSummary);
    const matchingBill = runningBills.find((b) => b.billId === ord.orderId);
    const expectedRaw = (
      matchingBill?.serveCode ||
      parsed.serveCode ||
      ''
    ).toUpperCase();
    const entered = waiterPinInput.trim().toUpperCase();

    if (!entered) {
      setPinError('Enter the 3-digit or SRV waiter PIN.');
      return;
    }

    try {
      const verifyRes = await fetch('/api/joyboy/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'verify_waiter_order',
          billId: ord.orderId,
          serveCode: entered,
          verifiedBy: 'Megamind',
        }),
      });
      const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
        error?: string;
        store?: JoyBoyStoreState;
        runningBills?: RunningBillRecord[];
      };
      if (!verifyRes.ok) {
        setPinError(
          verifyJson.error ||
            `Invalid PIN. Match customer code (${expectedRaw || 'SRV-XXX'}).`,
        );
        return;
      }

      setPinError('');
      setWaiterPinInput('');

      const nextOrders: JoyBoyStoreState['orders'] =
        verifyJson.store?.orders ||
        store.orders.map((o) =>
          o.orderId === ord.orderId ? { ...o, status: 'served' as const } : o,
        );

      const nextBills: RunningBillRecord[] =
        verifyJson.runningBills ||
        runningBills.map((rb) =>
          rb.billId === ord.orderId ? { ...rb, served: true } : rb,
        );

      setRunningBills(nextBills);

      const saved = writeJoyBoyStore(
        verifyJson.store || { ...store, orders: nextOrders },
        'megamind',
      );
      setStore(saved);

      broadcastCustomPayload({
        type: 'waiter_confirmed',
        state: saved,
        runningBills: nextBills,
      });
      emitShopRealtimePing('joyboy');
      emitShopRealtimePing('admin');

      notify(`Waiter PIN verified on server for ${ord.orderId}`);
    } catch {
      setPinError('Network error verifying Waiter PIN on server.');
    }
  };

  const handleAdjustOrderLineQty = (
    ord: JoyBoyStoreState['orders'][number],
    lineIndex: number,
    delta: number,
  ) => {
    if (isOrderWaiterConfirmed(ord) || isOrderPaid(ord)) return;

    const parsed = parseOrderSummary(ord.itemsSummary);
    const updatedLines = parsed.lines
      .map((line, idx) =>
        idx === lineIndex ? { ...line, qty: line.qty + delta } : line,
      )
      .filter((line) => line.qty > 0);

    if (updatedLines.length === 0) {
      handleCancelLiveOrder(ord.orderId, ord.tableOrMode);
      return;
    }

    const nextSummary = serializeOrderLines(
      updatedLines,
      parsed.serveCode,
      parsed.isPaidTag,
    );

    const recomputedTotal = toRoundFigure(
      updatedLines.reduce((sum, line) => {
        const matchedItem = store.menu.find(
          (m) => m.name.toLowerCase() === line.name.toLowerCase(),
        );
        const basePrice = matchedItem ? toRoundFigure(matchedItem.price) : 200;
        const extraPrice = getAddonPriceFromLabel(line.addon);
        return sum + (basePrice + extraPrice) * line.qty;
      }, 0),
    );

    const nextOrders: JoyBoyStoreState['orders'] = store.orders.map((o) =>
      o.orderId === ord.orderId
        ? { ...o, itemsSummary: nextSummary, total: recomputedTotal }
        : o,
    );

    const nextBills: RunningBillRecord[] = runningBills.map((rb) =>
      rb.billId === ord.orderId
        ? {
            ...rb,
            itemsSummary: nextSummary.replace(/\[Code\s+[^\]]+\]\s*/gi, ''),
            total: recomputedTotal,
          }
        : rb,
    );

    setRunningBills(nextBills);

    const saved = writeJoyBoyStore({ ...store, orders: nextOrders }, 'megamind');
    setStore(saved);

    broadcastCustomPayload({
      type: 'running_bills_sync',
      state: saved,
      runningBills: nextBills,
    });
    void pushJoyBoyToServer('orders_update', {
      store: saved,
      runningBills: nextBills,
    });
  };

  const handleCancelLiveOrder = (orderId: string, tableOrMode: string) => {
    const nextOrders = store.orders.filter((o) => o.orderId !== orderId);
    const nextBills = runningBills.filter(
      (rb) =>
        rb.billId !== orderId &&
        !(rb.status === 'running' && rb.tableName === tableOrMode),
    );

    setRunningBills(nextBills);

    const saved = writeJoyBoyStore({ ...store, orders: nextOrders }, 'megamind');
    setStore(saved);

    broadcastCustomPayload({
      type: 'order_cancelled',
      state: saved,
      runningBills: nextBills,
    });
    void pushJoyBoyToServer('orders_update', {
      store: saved,
      runningBills: nextBills,
    });

    setSelectedOrderId(null);
    notify(`Order ${orderId} cancelled`);
  };

  const handleMarkBillPaid = (orderId: string, tableOrMode: string) => {
    const settledAtTime = formatCurrentRealTime();
    const targetOrder = store.orders.find((o) => o.orderId === orderId);
    const billTotal = targetOrder ? toRoundFigure(targetOrder.total) : 0;
    const cashGivenVal = Number(cashTendered) || 0;
    const actualAmountPaid =
      paymentMode === 'Cash' && cashGivenVal >= billTotal
        ? cashGivenVal
        : billTotal;
    const actualChangeReturned =
      paymentMode === 'Cash' && cashGivenVal > billTotal
        ? cashGivenVal - billTotal
        : 0;

    const cleanBillGuestName =
      targetOrder?.guestName
        ?.replace(/\(\+91\s*\d+\)/g, '')
        .replace(/\+91\s*\d+/g, '')
        .replace(/\s*•\s*Settled\s*\([^)]*\)/gi, '')
        .trim() || '';

    const nextOrders: JoyBoyStoreState['orders'] = store.orders.map((ord) => {
      if (ord.orderId !== orderId) return ord;
      const cleanNameOnly = ord.guestName
        .replace(/\(\+91\s*\d+\)/g, '')
        .replace(/\+91\s*\d+/g, '')
        .trim();
      return {
        ...ord,
        guestName: `${cleanNameOnly || 'Guest'} • Settled (${tableOrMode})`,
        itemsSummary: ord.itemsSummary.includes('[PAID]')
          ? ord.itemsSummary
          : `[PAID] ${ord.itemsSummary}`,
        status: 'paid' as const,
      };
    });

    const nextBills: RunningBillRecord[] = runningBills.map((rb) =>
      rb.billId === orderId ||
      (rb.status === 'running' && rb.tableName === tableOrMode)
        ? {
            ...rb,
            status: 'paid' as const,
            guestName:
              rb.guestName
                ?.replace(/\(\+91\s*\d+\)/g, '')
                .replace(/\+91\s*\d+/g, '')
                .trim() ||
              cleanBillGuestName ||
              'Guest',
            guestPhone: undefined,
          }
        : rb,
    );

    let nextTimestampsMap = orderTimestamps;
    setOrderTimestamps((prev) => {
      const existing = prev[orderId] || {
        createdTime: targetOrder?.time || settledAtTime,
        dateKey: orderDateMapRef.current[orderId] || selectedDate,
      };
      const updated: Record<string, OrderTimestampEntry> = {
        ...prev,
        [orderId]: {
          ...existing,
          paidTime: settledAtTime,
          paymentMode,
          amountPaid: actualAmountPaid,
          changeGiven: actualChangeReturned,
        },
      };
      nextTimestampsMap = updated;
      return updated;
    });

    setRunningBills(nextBills);

    const saved = writeJoyBoyStore({ ...store, orders: nextOrders }, 'megamind');
    setStore(saved);

    broadcastCustomPayload({
      type: 'bill_settled',
      state: saved,
      runningBills: nextBills,
      paidTime: settledAtTime,
      orderId,
    });
    void pushJoyBoyToServer('orders_update', {
      store: saved,
      runningBills: nextBills,
      orderTimestamps: nextTimestampsMap,
      orderDateMap: orderDateMapRef.current,
    });

    setSelectedOrderId(null);
    setCashTendered('');
    notify(
      `Paid ₹${actualAmountPaid} (${paymentMode})${
        actualChangeReturned > 0 ? ` • Change ₹${actualChangeReturned}` : ''
      }`,
    );
  };

  const handleMergeSelectedOrders = () => {
    if (selectedMergeIds.length < 2) return;
    const toMerge = ordersForSelectedDate.filter((o) =>
      selectedMergeIds.includes(o.orderId),
    );
    if (toMerge.length < 2) return;

    const primary = toMerge[0];
    const combinedTables = Array.from(
      new Set(toMerge.map((o) => o.tableOrMode)),
    ).join(' + ');
    const combinedItems = toMerge
      .map((o) => o.itemsSummary.replace(/\[Code\s+[^\]]+\]\s*/gi, ''))
      .join(', ');
    const combinedTotal = toRoundFigure(
      toMerge.reduce((sum, o) => sum + (Number(o.total) || 0), 0),
    );
    const timeStr = formatCurrentRealTime();

    const mergedOrder: JoyBoyStoreState['orders'][number] = {
      orderId: primary.orderId,
      guestName: `${primary.guestName} + Group (${combinedTables})`,
      tableOrMode: combinedTables,
      itemsSummary: combinedItems,
      total: combinedTotal,
      time: timeStr,
      status: 'preparing',
    };

    const remaining = store.orders.filter(
      (o) => !selectedMergeIds.includes(o.orderId),
    );
    const nextOrders = [mergedOrder, ...remaining];

    const saved = writeJoyBoyStore({ ...store, orders: nextOrders }, 'megamind');
    setStore(saved);
    void pushJoyBoyToServer('orders_update', { store: saved });
    setMergeMode(false);
    setSelectedMergeIds([]);
    setSelectedOrderId(mergedOrder.orderId);
    notify(`Merged ${toMerge.length} bills into ${mergedOrder.orderId}`);
  };

  const handlePrintOrderBill = (ord: JoyBoyStoreState['orders'][number]) => {
    const parsed = parseOrderSummary(ord.itemsSummary);
    const ts = orderTimestamps[ord.orderId];
    const createdAt = ts?.createdTime || ord.time;
    const paidAt =
      ts?.paidTime || (isOrderPaid(ord) ? formatCurrentRealTime() : 'Pending');
    const total = toRoundFigure(ord.total);
    const modeUsed = ts?.paymentMode || paymentMode;
    const paidAmt =
      ts?.amountPaid ??
      (paymentMode === 'Cash' && Number(cashTendered) >= total
        ? Number(cashTendered)
        : total);
    const changeVal =
      ts?.changeGiven ??
      (paymentMode === 'Cash' && Number(cashTendered) > total
        ? Number(cashTendered) - total
        : 0);

    const printWin = window.open('', '_blank', 'width=380,height=600');
    if (!printWin) {
      notify('Allow pop-ups to print bill');
      return;
    }
    printWin.opener = null;

    const linesHtml = parsed.lines
      .map(
        (line) =>
          `<div style="display:flex;justify-content:space-between;margin:6px 0;font-size:13px;">
            <span><strong>${Number(line.qty)}x</strong> ${escapeHtml(line.name)}${
              line.addon ? ` <em style="color:#555;">(${escapeHtml(line.addon)})</em>` : ''
            }</span>
          </div>`,
      )
      .join('');

    printWin.document.write(`
      <html>
        <head><title>Bill ${escapeHtml(ord.orderId)}</title></head>
        <body style="font-family:monospace;padding:20px;color:#000;max-width:320px;margin:auto;">
          <h2 style="margin:0;text-align:center;">${escapeHtml(store.hero.brandName)}</h2>
          <p style="text-align:center;font-size:12px;margin:4px 0 14px;">Table: ${escapeHtml(ord.tableOrMode)} • ${escapeHtml(ord.orderId)} • Date: ${escapeHtml(formatDateDDMMYYYY(selectedDate))}</p>
          <hr style="border:none;border-top:1px dashed #333;" />
          <p style="font-size:12px;">Guest: ${escapeHtml(ord.guestName)}<br/>Created: ${escapeHtml(createdAt)}<br/>Paid Time: ${escapeHtml(paidAt)}</p>
          <hr style="border:none;border-top:1px dashed #333;" />
          ${linesHtml}
          <hr style="border:none;border-top:1px dashed #333;" />
          <div style="display:flex;justify-content:space-between;font-size:16px;font-weight:bold;margin-top:10px;">
            <span>TOTAL</span>
            <span>₹${Number(total)}</span>
          </div>
          <p style="font-size:12px;margin-top:8px;">Payment Mode: ${escapeHtml(modeUsed)}<br/>Amount Paid: ₹${Number(paidAmt)}${
            changeVal > 0 ? ` | Change Returned: ₹${Number(changeVal)}` : ''
          }</p>
          <p style="text-align:center;font-size:11px;margin-top:18px;">Thank you for dining at ${escapeHtml(store.hero.brandName)}!</p>
          <script>window.onload = function() { window.print(); window.close(); };</script>
        </body>
      </html>
    `);
    printWin.document.close();
  };

  const analyticsMetrics = useMemo(() => {
    const selectedDayPaid = ordersForSelectedDate.filter(isOrderPaid);
    const selectedDayRevenue = toRoundFigure(
      selectedDayPaid.reduce((sum, o) => sum + (Number(o.total) || 0), 0),
    );

    const currentMonthPrefix = selectedDate.slice(0, 7);
    const monthPaidOrders = store.orders.filter((o) => {
      if (!isOrderPaid(o)) return false;
      const d = orderDateMap[o.orderId] || todayIsoKey;
      return d.startsWith(currentMonthPrefix);
    });
    const monthlyRevenue = toRoundFigure(
      monthPaidOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0),
    );

    const paidCount = selectedDayPaid.length;
    const runningCount = ordersForSelectedDate.filter(
      (o) => !isOrderPaid(o),
    ).length;

    const selectedParts = selectedDate.split('-').map(Number);
    const selectedDt =
      selectedParts.length === 3
        ? new Date(selectedParts[0], selectedParts[1] - 1, selectedParts[2])
        : new Date();
    const activeDayIdx = (selectedDt.getDay() + 6) % 7;

    const dayBreakdown = WEEK_DAYS.map((day, idx) => ({
      day,
      value: idx === activeDayIdx ? selectedDayRevenue : 0,
      isToday: idx === activeDayIdx,
    }));

    const slotTotals = [0, 0, 0, 0];
    for (const ord of selectedDayPaid) {
      const ts = orderTimestamps[ord.orderId];
      const timeSource = ts?.paidTime || ord.time;
      const hr = parseHourFromTimeStr(timeSource);
      const amt = toRoundFigure(ord.total);
      if (hr >= 11 && hr < 14) slotTotals[0] += amt;
      else if (hr >= 14 && hr < 17) slotTotals[1] += amt;
      else if (hr >= 17 && hr < 20) slotTotals[2] += amt;
      else slotTotals[3] += amt;
    }

    const timeBreakdown = TIME_SLOTS.map((slot, idx) => ({
      ...slot,
      value: toRoundFigure(slotTotals[idx]),
    }));

    const baseYear = selectedParts[0] || new Date().getFullYear();
    const baseMonth = (selectedParts[1] || new Date().getMonth() + 1) - 1;
    const monthlyTrend = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(baseYear, baseMonth - (5 - i), 1);
      const label = MONTH_NAMES[d.getMonth()].slice(0, 3);
      const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        '0',
      )}`;
      const isCurrent = i === 5;
      const val = isCurrent
        ? monthlyRevenue
        : toRoundFigure(
            store.orders
              .filter(
                (o) =>
                  isOrderPaid(o) &&
                  (orderDateMap[o.orderId] || todayIsoKey).startsWith(prefix),
              )
              .reduce((s, o) => s + (Number(o.total) || 0), 0),
          );
      return { month: label, value: val, isCurrent };
    });

    return {
      dailyRevenue: selectedDayRevenue,
      monthlyRevenue,
      liveOrdersCount: ordersForSelectedDate.length,
      paidCount,
      runningCount,
      dayBreakdown,
      timeBreakdown,
      monthlyTrend,
    };
  }, [
    ordersForSelectedDate,
    store.orders,
    orderDateMap,
    orderTimestamps,
    selectedDate,
    todayIsoKey,
  ]);

  const comboOriginalTotal = useMemo(() => {
    return toRoundFigure(
      comboSelectedIds.reduce((sum, id) => {
        const found = store.menu.find((m) => m.id === id);
        return sum + (found ? toRoundFigure(found.price) : 0);
      }, 0),
    );
  }, [comboSelectedIds, store.menu]);

  const comboItemsList = useMemo(
    () => store.menu.filter(isComboItem),
    [store.menu],
  );

  const regularMenuItemsList = useMemo(
    () => store.menu.filter((m) => !isComboItem(m)),
    [store.menu],
  );

  const resolvedCategories = useMemo(
    () => getResolvedJoyBoyCategories(store),
    [store],
  );

  const categorizedMenuGrids = useMemo(() => {
    return resolvedCategories.map((cat) => ({
      key: cat.id,
      title: cat.label,
      isDefault: DEFAULT_JOYBOY_CATEGORIES.some((d) => d.id === cat.id),
      items: regularMenuItemsList.filter(
        (m) => String(m.category || '').toLowerCase() === cat.id,
      ),
    }));
  }, [resolvedCategories, regularMenuItemsList]);

  const toggleComboItemSelection = (id: string) => {
    setComboSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const openCreateComboModal = () => {
    setComboName('');
    setComboSelectedIds([]);
    setComboOfferPrice('');
    setComboImage(DEFAULT_JOYBOY_STATE.menu[0]?.image || '');
    setShowComboModal(true);
  };

  const handleSaveCombo = (e: React.FormEvent) => {
    e.preventDefault();
    const selectedObjects = store.menu.filter((m) =>
      comboSelectedIds.includes(m.id),
    );
    if (selectedObjects.length === 0) return;

    const offer = toRoundFigure(parseFloat(comboOfferPrice));
    if (!offer || offer <= 0) return;

    const autoTitle =
      comboName.trim() || selectedObjects.map((s) => s.name).join(' + ');
    const includedNames = selectedObjects.map((s) => s.name).join(' + ');

    const newComboItem: JoyBoyMenuItem = {
      id: `jb-combo-${Date.now()}`,
      name: autoTitle,
      category: 'burgers',
      price: offer,
      rating: 4.9,
      uniqueness: `Combo • Save ₹${Math.max(0, comboOriginalTotal - offer)}`,
      description: `Combo includes: ${includedNames} (Worth ₹${comboOriginalTotal})`,
      image: comboImage.trim() || selectedObjects[0].image,
      isAvailable: true,
    };

    const newComboPromo: JoyBoyPromoSlide = {
      id: `pr-combo-${Date.now()}`,
      badge: 'COMBO',
      text: `${autoTitle} — Worth ₹${comboOriginalTotal}, Now ₹${offer}!`,
      active: true,
    };

    commitStore(
      {
        ...store,
        menu: [newComboItem, ...store.menu],
        promos: [newComboPromo, ...store.promos],
      },
      `Combo "${autoTitle}" published`,
    );
    setShowComboModal(false);
  };

  const handleAddExtraHeroItem = (e: React.FormEvent) => {
    e.preventDefault();
    const price = toRoundFigure(parseFloat(extraHeroPrice));
    if (!extraHeroName.trim() || !price || price <= 0) return;

    const newEntry: ExtraHeroShowcaseItem = {
      id: `hero-extra-${Date.now()}`,
      name: extraHeroName.trim(),
      price,
      tag: extraHeroTag.trim() || 'Featured Hero',
      image: extraHeroImage || store.hero.heroImage,
    };

    const nextExtras = [newEntry, ...extraHeroItems];
    setExtraHeroItems(nextExtras);

    const featuredMenuItem: JoyBoyMenuItem = {
      id: newEntry.id,
      name: newEntry.name,
      category: 'burgers',
      price: newEntry.price,
      rating: 4.9,
      uniqueness: `Star Hero • ${newEntry.tag}`,
      description: `Featured hero showcase item: ${newEntry.name}`,
      image: newEntry.image,
      isAvailable: true,
    };

    commitStore(
      { ...store, menu: [featuredMenuItem, ...store.menu] },
      `Hero item "${newEntry.name}" added`,
    );
    void pushJoyBoyToServer('catalog_update', { extraHeroItems: nextExtras });

    setExtraHeroName('');
    setExtraHeroPrice('');
    setExtraHeroTag('Featured Special');
    setExtraHeroImage('');
    setShowExtraHeroModal(false);
  };

  const handleRemoveExtraHeroItem = (id: string) => {
    const nextExtras = extraHeroItems.filter((item) => item.id !== id);
    setExtraHeroItems(nextExtras);
    commitStore(
      { ...store, menu: store.menu.filter((m) => m.id !== id) },
      'Hero item removed',
    );
    void pushJoyBoyToServer('catalog_update', { extraHeroItems: nextExtras });
  };

  const handleImageFileUpload = (
    file: File | undefined,
    onResult: (dataUrl: string) => void,
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onResult(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const openAddPromo = () => {
    setEditingPromo(null);
    setPromoBadge('OFFER');
    setPromoText('');
    setShowPromoModal(true);
  };

  const openEditPromo = (p: JoyBoyPromoSlide) => {
    setEditingPromo(p);
    setPromoBadge(p.badge);
    setPromoText(p.text);
    setShowPromoModal(true);
  };

  const handleSavePromo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoText.trim()) return;
    const nextPromos = editingPromo
      ? store.promos.map((p) =>
          p.id === editingPromo.id
            ? {
                ...p,
                badge: promoBadge.trim() || 'PROMO',
                text: promoText.trim(),
              }
            : p,
        )
      : [
          ...store.promos,
          {
            id: `pr-${Date.now()}`,
            badge: promoBadge.trim() || 'PROMO',
            text: promoText.trim(),
            active: true,
          },
        ];
    commitStore({ ...store, promos: nextPromos }, 'Promos synced');
    setShowPromoModal(false);
  };

  const openAddItem = () => {
    setEditingItem(null);
    setItemName('');
    setItemCategory(resolvedCategories[0]?.id || 'burgers');
    setItemPrice('');
    setItemImage(DEFAULT_JOYBOY_STATE.menu[0].image);
    setShowItemModal(true);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newCategoryName.trim().slice(0, 48);
    if (label.length < 2) return;
    const slugBase = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const id = slugBase || `cat-${Date.now()}`;
    if (resolvedCategories.some((c) => c.id === id)) {
      notify(`Category "${label}" already exists`);
      return;
    }
    const nextCategories: JoyBoyCategory[] = [
      ...resolvedCategories,
      { id, label },
    ];
    commitStore({ ...store, categories: nextCategories }, `Category "${label}" added`);
    setNewCategoryName('');
    setShowCategoryModal(false);
  };

  const handleDeleteCategory = (catId: string) => {
    const nextCategories = resolvedCategories.filter((c) => c.id !== catId);
    commitStore(
      {
        ...store,
        categories:
          nextCategories.length > 0 ? nextCategories : DEFAULT_JOYBOY_CATEGORIES,
      },
      'Category removed',
    );
  };

  const openEditItem = (item: JoyBoyMenuItem) => {
    setEditingItem(item);
    setItemName(item.name);
    setItemCategory(item.category);
    setItemPrice(String(toRoundFigure(item.price)));
    setItemImage(item.image);
    setShowItemModal(true);
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    const price = toRoundFigure(parseFloat(itemPrice));
    if (!itemName.trim() || isNaN(price) || price <= 0) return;

    const nextMenu = editingItem
      ? store.menu.map((m) =>
          m.id === editingItem.id
            ? {
                ...m,
                name: itemName.trim(),
                category: itemCategory,
                price,
                image: itemImage || m.image,
              }
            : m,
        )
      : [
          {
            id: `jb-${Date.now()}`,
            name: itemName.trim(),
            category: itemCategory,
            price,
            rating: 4.9,
            uniqueness: 'Craft Signature',
            description: `Freshly crafted ${itemName.trim()}`,
            image: itemImage || DEFAULT_JOYBOY_STATE.menu[0].image,
            isAvailable: true,
          },
          ...store.menu,
        ];

    commitStore({ ...store, menu: nextMenu }, 'Menu synced');
    setShowItemModal(false);
  };

  if (authChecking || !authenticated) {
    return (
      <div
        data-portal="megamind"
        className="min-h-[100dvh] w-full bg-[#121212] flex items-center justify-center relative"
      >
        <div className="glass-bg" aria-hidden="true" />
        <div className="neu-card relative z-10 px-6 py-5 rounded-[28px] flex flex-col items-center gap-3">
          <div className="w-7 h-7 border-2 border-[#1DB954] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold uppercase tracking-wider text-[#B3B3B3]">
            Verifying Megamind Session...
          </span>
        </div>
      </div>
    );
  }

  const maxDayVal = Math.max(
    1,
    ...analyticsMetrics.dayBreakdown.map((d) => d.value),
  );
  const maxTimeVal = Math.max(
    1,
    ...analyticsMetrics.timeBreakdown.map((t) => t.value),
  );
  const maxMonthVal = Math.max(
    1,
    ...analyticsMetrics.monthlyTrend.map((m) => m.value),
  );

  const selectedOrderTotal = selectedOrder
    ? toRoundFigure(selectedOrder.total)
    : 0;
  const parsedCashTendered = Number(cashTendered) || 0;
  const cashChangeDue =
    paymentMode === 'Cash' && parsedCashTendered > selectedOrderTotal
      ? parsedCashTendered - selectedOrderTotal
      : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-portal="megamind"
        className="min-h-[100svh] w-full bg-[#121212] text-[#FFFFFF] font-sans antialiased selection:bg-[#1DB954] selection:text-[#000000] relative overflow-x-clip sm:p-2 sm:bg-[#000000]"
      >
        <div className="min-h-[calc(100svh-1rem)] w-full bg-[#121212] sm:rounded-[30px] sm:border sm:border-white/[0.05] relative overflow-x-clip">
        <div className="glass-bg" aria-hidden />
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={iosSpring}
              className="neu-pill-bar fixed top-[calc(env(safe-area-inset-top)+1rem)] left-1/2 -translate-x-1/2 z-[95] w-[min(28rem,calc(100vw-2rem))] px-4 py-2 rounded-full text-xs font-semibold text-[#FFFFFF] flex items-center justify-center gap-2 text-center"
            >
              <span className="w-5 h-5 rounded-full bg-[#1DB954]/20 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1DB954]" />
              </span>
              <span>{toast}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Left-to-Right Collapsible Rounded Side Panel */}
        <AnimatePresence>
          {sidePanelOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={iosSpring}
              className="glass-overlay fixed inset-0 z-50 flex"
              onClick={() => setSidePanelOpen(false)}
            >
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={drawerSlideSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-72 max-w-[86vw] h-[100svh] max-h-[100svh] rounded-l-none rounded-r-[28px] flex flex-col justify-between px-4 sm:px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]"
              >
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="neu-icon-well w-10 h-10 flex items-center justify-center shrink-0">
                        <Cpu className="w-4 h-4 text-[#1DB954] stroke-[2.2]" />
                      </span>
                      <div>
                        <span className="text-sm font-bold tracking-tight text-[#FFFFFF] block leading-none">
                          Megamind
                        </span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#B3B3B3] block mt-1">
                          <span className="font-joyboy">JoyBoy</span> Studio
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSidePanelOpen(false)}
                      aria-label="Close side panel"
                      className="glass-btn w-9 h-9 p-0 rounded-full text-[#B3B3B3] hover:text-[#FFFFFF] flex items-center justify-center cursor-pointer"
                    >
                      <PanelLeftClose className="w-4 h-4" />
                    </button>
                  </div>

                  <nav aria-label="Megamind sections" className="space-y-2">
                    {SIDE_TABS.map((tab) => {
                      const Icon = tab.icon;
                      const active = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            setActiveTab(tab.id);
                            setSidePanelOpen(false);
                          }}
                          className={`w-full px-3 py-2 rounded-full text-xs flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                            active
                              ? 'glass-btn-primary font-bold'
                              : 'neu-row-pill text-[#B3B3B3] hover:text-[#FFFFFF] font-semibold'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                                active
                                  ? 'bg-[#000000]/20 text-[#000000]'
                                  : 'neu-icon-well text-[#1DB954]'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </span>
                            <span className="truncate">{tab.label}</span>
                          </span>

                          <span className="flex items-center gap-1.5 shrink-0">
                            {tab.id === 'orders' &&
                              analyticsMetrics.runningCount > 0 && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                                    active
                                      ? 'bg-[#000000] text-[#1ED760]'
                                      : 'bg-[#1DB954] text-[#000000]'
                                  }`}
                                >
                                  {analyticsMetrics.runningCount}
                                </span>
                              )}
                            <ChevronRight
                              className={`w-3.5 h-3.5 ${
                                active ? 'text-[#000000]' : 'text-[#727272]'
                              }`}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </nav>
                </div>

                <div className="space-y-2 pt-4 border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setSidePanelOpen(false);
                      openChangePasswordModal();
                    }}
                    className="neu-row-pill w-full px-3 py-2 text-[#FFFFFF] hover:text-[#1ED760] text-xs font-semibold flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="neu-icon-well w-7 h-7 flex items-center justify-center shrink-0">
                        <Lock className="w-3.5 h-3.5 text-[#1DB954]" />
                      </span>
                      <span>Change Password</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#727272]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => router.push('/')}
                    className="neu-row-pill w-full px-3 py-2 text-[#B3B3B3] hover:text-[#FFFFFF] text-xs font-semibold flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="neu-icon-well w-7 h-7 flex items-center justify-center shrink-0">
                        <ArrowLeft className="w-3.5 h-3.5 text-[#B3B3B3]" />
                      </span>
                      <span>Hub</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#727272]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => window.open('/joyboy', '_blank')}
                    className="neu-row-pill w-full px-3 py-2 text-[#B3B3B3] hover:text-[#FFFFFF] text-xs font-semibold flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="neu-icon-well w-7 h-7 flex items-center justify-center shrink-0">
                        <ExternalLink className="w-3.5 h-3.5 text-[#1DB954]" />
                      </span>
                      <span>
                        Preview <span className="font-joyboy">JoyBoy</span>
                      </span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#727272]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="neu-row-pill w-full px-3 py-2 text-[#FFFFFF] hover:text-[#1ED760] text-xs font-bold flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="neu-icon-well w-7 h-7 flex items-center justify-center shrink-0">
                        <LogOut className="w-3.5 h-3.5 text-[#B3B3B3]" />
                      </span>
                      <span>Logout</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#727272]" />
                  </button>
                </div>
              </motion.aside>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Horizontal Neumorphic Pill Header */}
        <header className="sticky top-2 z-30 w-full px-3 sm:px-6 pt-2">
          <div className="neu-pill-bar max-w-7xl mx-auto px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSidePanelOpen((prev) => !prev)}
                aria-label="Toggle side panel"
                aria-expanded={sidePanelOpen}
                className="glass-btn h-10 pl-1.5 pr-4 py-0 rounded-full text-[#FFFFFF] text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <span className="neu-icon-well w-7 h-7 flex items-center justify-center shrink-0">
                  <PanelLeftOpen className="w-3.5 h-3.5 text-[#1DB954]" />
                </span>
                <span>{SIDE_TABS.find((t) => t.id === activeTab)?.label}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                role="switch"
                aria-checked={orderingEnabled}
                aria-busy={isTogglingOrdering}
                disabled={isTogglingOrdering}
                onClick={handleToggleOrdering}
                title={
                  orderingEnabled
                    ? 'JoyBoy Ordering is ON — Click to disable customer orders'
                    : 'JoyBoy Ordering is OFF — Click to enable customer orders'
                }
                className={`glass-chip h-10 pl-2 pr-3 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed ${
                  orderingEnabled ? 'is-ok text-[#FFFFFF]' : 'text-[#B3B3B3]'
                }`}
              >
                <span className="neu-icon-well w-6 h-6 flex items-center justify-center shrink-0">
                  <Power
                    className={`w-3.5 h-3.5 ${
                      orderingEnabled ? 'text-[#1DB954]' : 'text-[#727272]'
                    }`}
                  />
                </span>
                <span>Orders: {orderingEnabled ? 'ON' : 'OFF'}</span>
                <span
                  className={`neu-well w-8 h-4 rounded-full p-0.5 flex items-center transition-colors ${
                    orderingEnabled ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <span
                    className={`w-3 h-3 rounded-full ${
                      orderingEnabled ? 'bg-[#1DB954]' : 'bg-[#727272]'
                    }`}
                  />
                </span>
              </button>

              <LiveAnalogDigitalClock now={nowClock} />

              <button
                type="button"
                disabled={isRefreshing}
                aria-busy={isRefreshing}
                onClick={() => refreshLiveOrders(true)}
                aria-label="Auto-refresh"
                title={`Auto-refreshes every 5s • Last: ${lastRefreshedTime}`}
                className="glass-btn w-10 h-10 p-0 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <RefreshCw
                  className={`w-4 h-4 text-[#1DB954] ${
                    isRefreshing ? 'animate-spin' : ''
                  }`}
                />
              </button>

              <div ref={calendarPopoverRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const parts = selectedDate.split('-').map(Number);
                    if (parts.length === 3 && !parts.some(isNaN)) {
                      setCalendarViewYear(parts[0]);
                      setCalendarViewMonth(parts[1] - 1);
                    }
                    setShowCalendarPopover((prev) => !prev);
                  }}
                  aria-label="Calendar"
                  aria-expanded={showCalendarPopover}
                  className={`w-10 h-10 p-0 rounded-full flex items-center justify-center cursor-pointer ${
                    showCalendarPopover || !isTodaySelected
                      ? 'glass-btn-primary'
                      : 'glass-btn text-[#B3B3B3] hover:text-[#FFFFFF]'
                  }`}
                >
                  <Calendar className="w-4 h-4" />
                </button>

                <AnimatePresence>
                  {showCalendarPopover && (
                    <motion.div
                      initial={{ opacity: 0, y: -10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.95 }}
                      transition={iosSpring}
                      className="glass-strong absolute right-0 top-full mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-3xl p-4 z-50 space-y-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider glass-accent-text block">
                            Active Date
                          </span>
                          <span className="text-sm font-black text-white tabular-nums">
                            {formatDateDDMMYYYY(selectedDate)}
                          </span>
                        </div>

                        {!isTodaySelected && (
                          <button
                            type="button"
                            onClick={() => {
                              const now = new Date();
                              setSelectedDate(getTodayIsoDateKey(now));
                              setCalendarViewYear(now.getFullYear());
                              setCalendarViewMonth(now.getMonth());
                              setShowCalendarPopover(false);
                            }}
                            className="glass-chip is-warn px-3 py-1 rounded-full text-[11px] font-bold glass-accent-text cursor-pointer whitespace-nowrap"
                          >
                            Today
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-extrabold text-white">
                          {MONTH_NAMES[calendarViewMonth]} {calendarViewYear}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (calendarViewMonth === 0) {
                                setCalendarViewMonth(11);
                                setCalendarViewYear((y) => y - 1);
                              } else {
                                setCalendarViewMonth((m) => m - 1);
                              }
                            }}
                            className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white font-bold cursor-pointer"
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (calendarViewMonth === 11) {
                                setCalendarViewMonth(0);
                                setCalendarViewYear((y) => y + 1);
                              } else {
                                setCalendarViewMonth((m) => m + 1);
                              }
                            }}
                            className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white font-bold cursor-pointer"
                          >
                            ›
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold glass-muted">
                        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                          <span key={d} className="py-1">
                            {d}
                          </span>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-1 text-center">
                        {buildCalendarCells(
                          calendarViewYear,
                          calendarViewMonth,
                        ).map((cell, idx) => {
                          if (!cell.day || !cell.isoKey) {
                            return <span key={`empty-${idx}`} className="h-8" />;
                          }
                          const isSelected = cell.isoKey === selectedDate;
                          const orderCount = store.orders.filter(
                            (o) =>
                              (orderDateMap[o.orderId] || todayIsoKey) ===
                              cell.isoKey,
                          ).length;

                          return (
                            <button
                              key={cell.isoKey}
                              type="button"
                              onClick={() => {
                                setSelectedDate(cell.isoKey!);
                                setShowCalendarPopover(false);
                              }}
                              className={`relative h-8 rounded-full text-xs font-bold flex flex-col items-center justify-center cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#1DB954] text-[#000000] font-black'
                                  : 'bg-[#141414] hover:bg-[#242424] text-[#FFFFFF]'
                              }`}
                            >
                              <span className="tabular-nums">{cell.day}</span>
                              {orderCount > 0 && (
                                <span
                                  className={`w-1 h-1 rounded-full ${
                                    isSelected ? 'bg-[#000000]' : 'bg-[#1DB954]'
                                  }`}
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider glass-muted block">
                          Logged Dates
                        </span>
                        <div className="max-h-24 overflow-y-auto space-y-1 pr-1">
                          {availableCalendarDates.map((dKey) => {
                            const countForDay = store.orders.filter(
                              (o) =>
                                (orderDateMap[o.orderId] || todayIsoKey) ===
                                dKey,
                            ).length;
                            const active = dKey === selectedDate;
                            return (
                              <button
                                key={dKey}
                                type="button"
                                onClick={() => {
                                  setSelectedDate(dKey);
                                  setShowCalendarPopover(false);
                                }}
                                className={`w-full px-3 py-1.5 rounded-full flex items-center justify-between text-left cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-[#1DB954]/20 border border-[#1DB954]/50 text-[#FFFFFF] font-bold'
                                    : 'hover:bg-[#242424] text-[#B3B3B3] hover:text-[#FFFFFF]'
                                }`}
                              >
                                <span className="tabular-nums">
                                  {formatDateDDMMYYYY(dKey)}
                                </span>
                                <span className="text-[10px] font-bold glass-accent-text">
                                  {countForDay} orders
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </header>

        {/* Full-Page Workspace */}
        <main className="relative z-10 w-full max-w-7xl mx-auto px-3 sm:px-6 pt-5 pb-16 space-y-6">
          {/* Horizontal Greeting & Status Pill Strip */}
          <section className="neu-pill-bar px-3.5 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <span className="neu-icon-well w-9 h-9 flex items-center justify-center shrink-0">
                <Cpu className="w-4 h-4 text-[#1DB954]" />
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#FFFFFF] truncate">
                  Megamind Control • <span className="font-joyboy">{store.hero.brandName}</span>
                </p>
                <p className="text-[11px] text-[#B3B3B3] truncate tabular-nums">
                  {formatDateDDMMYYYY(selectedDate)} • ₹{analyticsMetrics.dailyRevenue} settled today
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="neu-well inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-semibold text-[#FFFFFF]">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    orderingEnabled ? 'bg-[#1DB954]' : 'bg-[#727272]'
                  }`}
                />
                <span>{orderingEnabled ? 'Storefront Live' : 'Orders Paused'}</span>
              </span>
            </div>
          </section>

          {/* Square-ish Rounded Module Tiles */}
          <section
            aria-label="Workspace modules"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
          >
            {SIDE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const metricHint =
                tab.id === 'orders'
                  ? `${analyticsMetrics.runningCount} live`
                  : tab.id === 'menu'
                  ? `${store.menu.length} items`
                  : tab.id === 'promos'
                  ? `${store.promos.length} slides`
                  : tab.id === 'brand'
                  ? 'Hero & Brand'
                  : `₹${analyticsMetrics.monthlyRevenue}`;

              return (
                <button
                  key={tab.id}
                  type="button"
                  data-active={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className="neu-tile p-4 text-left flex flex-col justify-between gap-3.5 cursor-pointer min-h-[104px]"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="neu-icon-well w-9 h-9 flex items-center justify-center shrink-0">
                      <Icon
                        className={`w-4 h-4 ${
                          isActive ? 'text-[#1DB954]' : 'text-[#B3B3B3]'
                        }`}
                      />
                    </span>
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        isActive ? 'bg-[#1DB954]' : 'bg-[#727272]/60'
                      }`}
                    />
                  </div>

                  <div className="min-w-0">
                    <span
                      className={`text-xs sm:text-sm font-bold block truncate ${
                        isActive ? 'text-[#FFFFFF]' : 'text-[#B3B3B3]'
                      }`}
                    >
                      {tab.label}
                    </span>
                    <span className="text-[11px] font-medium text-[#727272] tabular-nums block truncate mt-0.5">
                      {metricHint}
                    </span>
                  </div>
                </button>
              );
            })}
          </section>

          <AnimatePresence>
            {activeTab === 'orders' && (
              <motion.div
                key="mm-orders"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={iosSpring}
                className="space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
                    <h1 className="text-xl sm:text-3xl font-black tracking-tight text-white">
                      Live Orders
                    </h1>
                    <span className="glass-chip is-warn px-3 py-1 rounded-full glass-accent-text text-xs font-extrabold tabular-nums">
                      {ordersForSelectedDate.length}
                    </span>
                    <span className="text-xs font-semibold glass-muted tabular-nums">
                      {formatDateDDMMYYYY(selectedDate)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 [&>button]:min-h-10 [&>button]:justify-center">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={tapSpring}
                      onClick={() => void handleCopyOrdersSheet()}
                      className="glass-btn-primary px-4 py-1.5 rounded-full text-xs font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Export</span>
                      <Copy className="w-3 h-3" />
                    </motion.button>

                    {analyticsMetrics.runningCount >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMergeMode((prev) => !prev);
                          setSelectedMergeIds([]);
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                          mergeMode
                            ? 'glass-btn-primary font-black'
                            : 'glass-btn text-white'
                        }`}
                      >
                        <Merge className="w-3.5 h-3.5" />
                        <span>
                          {mergeMode ? 'Cancel Merge' : 'Merge Tables'}
                        </span>
                      </button>
                    )}

                    {mergeMode && selectedMergeIds.length >= 2 && (
                      <button
                        type="button"
                        onClick={handleMergeSelectedOrders}
                        className="glass-btn-primary px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-wider cursor-pointer"
                      >
                        Combine {selectedMergeIds.length} Bills
                      </button>
                    )}
                  </div>
                </div>

                {ordersForSelectedDate.length === 0 ? (
                  <div
                    className={`p-16 rounded-3xl ${saasSurfaceCard} text-center space-y-1.5`}
                  >
                    <p className="text-sm font-bold text-white tabular-nums">
                      No orders on {formatDateDDMMYYYY(selectedDate)}
                    </p>
                    <p className="text-xs glass-muted">
                      Auto-sync runs every 5 seconds.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {ordersForSelectedDate.map((ord) => {
                      const paid = isOrderPaid(ord);
                      const confirmed = isOrderWaiterConfirmed(ord);
                      const isSelectedForMerge = selectedMergeIds.includes(
                        ord.orderId,
                      );
                      const ts = orderTimestamps[ord.orderId];
                      const createdAt = ts?.createdTime || ord.time;
                      const paidAt = ts?.paidTime;
                      const ordDate = formatDateDDMMYYYY(
                        ts?.dateKey || orderDateMap[ord.orderId] || selectedDate,
                      );
                      const cleanSummary = ord.itemsSummary
                        .replace(/\[PAID\]\s*/gi, '')
                        .replace(/\[Code\s+[^\]]+\]\s*/gi, '');

                      return (
                        <div
                          key={ord.orderId}
                          onClick={() => {
                            if (mergeMode) {
                              if (paid) return;
                              setSelectedMergeIds((prev) =>
                                prev.includes(ord.orderId)
                                  ? prev.filter((id) => id !== ord.orderId)
                                  : [...prev, ord.orderId],
                              );
                              return;
                            }
                            setSelectedOrderId(ord.orderId);
                            setPaymentMode('UPI');
                            setCashTendered('');
                            setWaiterPinInput('');
                            setPinError('');
                          }}
                          className={`p-4 rounded-[26px] ${saasSurfaceCard} cursor-pointer flex flex-col justify-between gap-3 ${
                            isSelectedForMerge
                              ? 'border-[#1DB954] ring-1 ring-[#1DB954]/50'
                              : paid
                              ? 'opacity-80'
                              : ''
                          }`}
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                <span className="font-bold text-[#1DB954]">
                                  {ord.orderId}
                                </span>
                                <span className="text-[#727272]">•</span>
                                <span className="font-bold text-[#FFFFFF] truncate">
                                  {ord.tableOrMode}
                                </span>
                              </div>
                              <span className="text-[10px] text-[#B3B3B3] shrink-0 tabular-nums">
                                {ordDate} • {createdAt}
                              </span>
                            </div>

                            <div className="neu-row-pill px-2.5 py-1.5 text-[11px] font-semibold text-[#FFFFFF] flex items-center justify-between gap-2">
                              <span className="flex items-center gap-2 min-w-0">
                                <span className="neu-icon-well w-6 h-6 flex items-center justify-center shrink-0">
                                  <User className="w-3 h-3 text-[#1DB954]" />
                                </span>
                                <span className="truncate">{ord.guestName}</span>
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-[#727272] shrink-0" />
                            </div>

                            <p className="text-xs text-[#B3B3B3] line-clamp-2 leading-relaxed">
                              {cleanSummary}
                            </p>

                            {paid && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-bold tabular-nums">
                                {paidAt && (
                                  <span className="text-[#1DB954]">
                                    Paid: {paidAt}
                                  </span>
                                )}
                                {typeof ts?.amountPaid === 'number' && (
                                  <span className="text-[#B3B3B3]">
                                    Rec: ₹{ts.amountPaid}
                                  </span>
                                )}
                                {typeof ts?.changeGiven === 'number' &&
                                  ts.changeGiven > 0 && (
                                    <span className="text-[#1ED760]">
                                      Change: ₹{ts.changeGiven}
                                    </span>
                                  )}
                              </div>
                            )}
                          </div>

                          <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2 text-xs">
                            <span className="font-black text-sm text-[#FFFFFF] tabular-nums">
                              ₹{toRoundFigure(ord.total)}
                            </span>

                            <div className="flex items-center gap-1.5">
                              {!paid && confirmed && (
                                <span className="glass-chip px-2 py-0.5 rounded-full text-[#FFFFFF] text-[9px] font-bold uppercase">
                                  PIN Verified
                                </span>
                              )}

                              {paid ? (
                                <span className="glass-chip is-ok px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase text-[#1ED760]">
                                  Paid
                                </span>
                              ) : (
                                <span className="glass-chip is-warn inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase text-[#1ED760]">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                                  LIVE
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'menu' && (
              <motion.div
                key="mm-menu"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={iosSpring}
                className="space-y-6 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                      <span className="font-joyboy">JoyBoy</span> Catalog
                    </span>
                    <h2 className="text-2xl sm:text-3xl font-black text-white">
                      Menu Stocks &amp; Combos
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="neu-well flex items-center gap-1 p-1 rounded-full">
                      <button
                        type="button"
                        data-active={menuSubView === 'items'}
                        onClick={() => setMenuSubView('items')}
                        className={`glass-chip px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                          menuSubView === 'items'
                            ? 'text-[#000000] font-black'
                            : 'text-[#B3B3B3] hover:text-[#FFFFFF]'
                        }`}
                      >
                        Items ({regularMenuItemsList.length})
                      </button>
                      <button
                        type="button"
                        data-active={menuSubView === 'combos'}
                        onClick={() => setMenuSubView('combos')}
                        className={`glass-chip px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                          menuSubView === 'combos'
                            ? 'text-[#000000] font-black'
                            : 'text-[#B3B3B3] hover:text-[#FFFFFF]'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Combos ({comboItemsList.length})</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setNewCategoryName('');
                        setShowCategoryModal(true);
                      }}
                      className="glass-btn px-4 py-2 rounded-full font-bold text-white flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5 glass-accent-text" />
                      <span>Add Category</span>
                    </button>

                    <button
                      type="button"
                      onClick={
                        menuSubView === 'items'
                          ? openAddItem
                          : openCreateComboModal
                      }
                      className="glass-btn-primary px-4 py-2 rounded-full font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {menuSubView === 'items' ? 'Add Item' : 'Create Combo'}
                      </span>
                    </button>
                  </div>
                </div>

                {menuSubView === 'items' ? (
                  <div className="space-y-6">
                    {categorizedMenuGrids.map((section) => (
                      <div
                        key={section.key}
                        className={`p-5 sm:p-6 rounded-3xl ${saasSurfaceCard} space-y-4`}
                      >
                        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                          <h3 className="text-base font-black text-white">
                            {section.title}
                          </h3>
                          <div className="flex items-center gap-2">
                            <span className="glass-chip is-warn px-3 py-0.5 rounded-full glass-accent-text text-[11px] font-bold">
                              {section.items.length}
                            </span>
                            {!section.isDefault && section.items.length === 0 && (
                              <button
                                type="button"
                                aria-label={`Delete category ${section.title}`}
                                onClick={() => handleDeleteCategory(section.key)}
                                className="glass-btn p-1.5 rounded-xl text-white/75 hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {section.items.length === 0 ? (
                          <p className="glass-muted py-4 text-center">
                            No items in {section.title}.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                            {section.items.map((item) => (
                              <div
                                key={item.id}
                                className={`p-4 rounded-2xl ${saasSurfaceInset} flex flex-col justify-between gap-3`}
                              >
                                <div className="flex items-center gap-3">
                                  <img
                                    src={item.image}
                                    alt={item.name}
                                    className="w-16 h-16 object-contain rounded-2xl bg-[#121212] border border-white/[0.05] p-1.5 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <h4 className="text-sm font-bold text-[#FFFFFF] truncate">
                                      {item.name}
                                    </h4>
                                    <span className="text-[#1DB954] font-black text-sm tabular-nums block mt-0.5">
                                      ₹{toRoundFigure(item.price)}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between pt-2.5 border-t border-white/[0.06]">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      commitStore({
                                        ...store,
                                        menu: store.menu.map((m) =>
                                          m.id === item.id
                                            ? {
                                                ...m,
                                                isAvailable: !m.isAvailable,
                                              }
                                            : m,
                                        ),
                                      })
                                    }
                                    className={`glass-chip px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                                      item.isAvailable
                                        ? 'is-ok text-[#1ED760]'
                                        : 'text-[#727272]'
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        item.isAvailable
                                          ? 'bg-[#1DB954]'
                                          : 'bg-[#727272]'
                                      }`}
                                    />
                                    <span>
                                      {item.isAvailable ? 'Available' : 'Sold Out'}
                                    </span>
                                  </button>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openEditItem(item)}
                                      className="glass-btn px-2.5 py-1 rounded-full font-semibold flex items-center gap-1 cursor-pointer"
                                    >
                                      <Edit3 className="w-3 h-3 text-[#1DB954]" />
                                      <span>Edit</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        commitStore({
                                          ...store,
                                          menu: store.menu.filter(
                                            (m) => m.id !== item.id,
                                          ),
                                        })
                                      }
                                      className="glass-btn p-1.5 rounded-full text-[#B3B3B3] hover:text-[#FFFFFF] cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : comboItemsList.length === 0 ? (
                  <div
                    className={`p-12 rounded-3xl ${saasSurfaceCard} text-center space-y-2`}
                  >
                    <p className="text-sm font-bold text-white">No Combos Yet</p>
                    <p className="glass-muted">
                      Click <strong>Create Combo</strong> to bundle items with a
                      custom offer price.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {comboItemsList.map((combo) => (
                      <div
                        key={combo.id}
                        className={`p-4 rounded-3xl ${saasSurfaceCard} flex flex-col justify-between gap-3`}
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={combo.image}
                            alt={combo.name}
                            className="w-16 h-16 object-contain rounded-xl bg-white/5 border border-white/10 p-1.5 shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="glass-chip is-warn px-2 py-0.5 rounded-full glass-accent-text text-[10px] font-black uppercase inline-block mb-1">
                              {combo.uniqueness}
                            </span>
                            <h3 className="text-sm font-bold text-white truncate">
                              {combo.name}
                            </h3>
                            <p className="text-[11px] glass-muted line-clamp-2">
                              {combo.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
                          <span className="text-sm font-black glass-accent-text tabular-nums">
                            ₹{toRoundFigure(combo.price)}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                commitStore({
                                  ...store,
                                  menu: store.menu.map((m) =>
                                    m.id === combo.id
                                      ? { ...m, isAvailable: !m.isAvailable }
                                      : m,
                                  ),
                                })
                              }
                              className={`glass-chip px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer ${
                                combo.isAvailable
                                  ? 'is-ok text-[#1ED760]'
                                  : 'text-[#727272]'
                              }`}
                            >
                              {combo.isAvailable ? 'Active' : 'Paused'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                commitStore({
                                  ...store,
                                  menu: store.menu.filter(
                                    (m) => m.id !== combo.id,
                                  ),
                                })
                              }
                              className="glass-btn p-1.5 rounded-full text-[#B3B3B3] hover:text-[#FFFFFF] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'promos' && (
              <motion.div
                key="mm-promos"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={iosSpring}
                className="space-y-5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                      Storefront Ticker
                    </span>
                    <h2 className="text-2xl sm:text-3xl font-black text-white">
                      Promo Slides
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={openAddPromo}
                    className="glass-btn-primary px-4 py-2 rounded-full font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Slide</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {store.promos.map((p) => (
                    <div
                      key={p.id}
                      className={`p-5 rounded-3xl ${saasSurfaceCard} flex flex-col justify-between gap-4`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="glass-chip is-warn px-2.5 py-0.5 rounded-full glass-accent-text text-[10px] font-black uppercase">
                            {p.badge}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              commitStore({
                                ...store,
                                promos: store.promos.map((item) =>
                                  item.id === p.id
                                    ? { ...item, active: !item.active }
                                    : item,
                                ),
                              })
                            }
                            className={`glass-chip px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                              p.active
                                ? 'is-ok text-[#1ED760]'
                                : 'text-[#727272]'
                            }`}
                          >
                            {p.active ? 'Live' : 'Hidden'}
                          </button>
                        </div>

                        <p className="text-sm font-bold text-[#FFFFFF] leading-snug">
                          {p.text}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-white/[0.06] flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditPromo(p)}
                          className="glass-btn px-3 py-1.5 rounded-full font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3 text-[#1DB954]" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitStore({
                              ...store,
                              promos: store.promos.filter(
                                (item) => item.id !== p.id,
                              ),
                            })
                          }
                          className="glass-btn p-1.5 rounded-full text-[#B3B3B3] hover:text-[#FFFFFF] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {activeTab === 'brand' && (
              <motion.div
                key="mm-brand"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={iosSpring}
                className="space-y-6 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                      Storefront Identity
                    </span>
                    <h2 className="text-2xl sm:text-3xl font-black text-white">
                      Brand &amp; Hero
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBrandNameDraft(store.hero.brandName);
                        setShowBrandNameModal(true);
                      }}
                      className="glass-btn px-4 py-2 rounded-full text-white font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5 glass-accent-text" />
                      <span>{store.hero.brandName}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExtraHeroName('');
                        setExtraHeroPrice('');
                        setExtraHeroTag('Featured Special');
                        setExtraHeroImage(store.hero.heroImage);
                        setShowExtraHeroModal(true);
                      }}
                      className="glass-btn-primary px-4 py-2 rounded-full font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Hero Item</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className={`p-5 rounded-3xl ${saasSurfaceCard} space-y-4`}>
                    <h3 className="text-sm font-black glass-accent-text uppercase tracking-wider">
                      Hero Copy
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="glass-muted block mb-1.5">
                          Badge Text
                        </label>
                        <input
                          type="text"
                          value={store.hero.badgeText}
                          onChange={(e) =>
                            commitStore({
                              ...store,
                              hero: { ...store.hero, badgeText: e.target.value },
                            })
                          }
                          className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                        />
                      </div>

                      <div>
                        <label className="glass-muted block mb-1.5">
                          CTA Label
                        </label>
                        <input
                          type="text"
                          value={store.hero.ctaText}
                          onChange={(e) =>
                            commitStore({
                              ...store,
                              hero: { ...store.hero, ctaText: e.target.value },
                            })
                          }
                          className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                        />
                      </div>

                      <div>
                        <label className="glass-muted block mb-1.5">
                          Headline Line 1
                        </label>
                        <input
                          type="text"
                          value={store.hero.headlineTop}
                          onChange={(e) =>
                            commitStore({
                              ...store,
                              hero: {
                                ...store.hero,
                                headlineTop: e.target.value,
                              },
                            })
                          }
                          className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                        />
                      </div>

                      <div>
                        <label className="glass-muted block mb-1.5">
                          Headline Accent
                        </label>
                        <input
                          type="text"
                          value={store.hero.headlineAccent}
                          onChange={(e) =>
                            commitStore({
                              ...store,
                              hero: {
                                ...store.hero,
                                headlineAccent: e.target.value,
                              },
                            })
                          }
                          className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="glass-muted block mb-1.5">
                          Subtitle
                        </label>
                        <input
                          type="text"
                          value={store.hero.subtitle}
                          onChange={(e) =>
                            commitStore({
                              ...store,
                              hero: { ...store.hero, subtitle: e.target.value },
                            })
                          }
                          className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className={`p-5 rounded-3xl ${saasSurfaceCard} space-y-4`}>
                    <h3 className="text-sm font-black glass-accent-text uppercase tracking-wider">
                      Signature Hero Item
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="glass-muted block mb-1.5">
                          Item Name
                        </label>
                        <input
                          type="text"
                          value={store.hero.heroItemName}
                          onChange={(e) =>
                            commitStore({
                              ...store,
                              hero: {
                                ...store.hero,
                                heroItemName: e.target.value,
                              },
                            })
                          }
                          className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                        />
                      </div>

                      <div>
                        <label className="glass-muted block mb-1.5">
                          Price (₹)
                        </label>
                        <input
                          type="number"
                          value={store.hero.heroPrice}
                          onChange={(e) =>
                            commitStore({
                              ...store,
                              hero: {
                                ...store.hero,
                                heroPrice: toRoundFigure(
                                  Number(e.target.value) || 0,
                                ),
                              },
                            })
                          }
                          className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                        />
                      </div>

                      <div className="sm:col-span-2 flex items-center gap-4 pt-1">
                        <img
                          src={store.hero.heroImage}
                          alt="Hero Item"
                          className="w-20 h-20 object-contain rounded-2xl bg-white/5 border border-white/10 p-2 shrink-0"
                        />
                        <label className="glass-btn flex-1 py-3 px-4 rounded-2xl glass-accent-text font-bold flex items-center justify-center gap-2 cursor-pointer">
                          <Camera className="w-4 h-4" />
                          <span>Upload Hero Image</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) =>
                              handleImageFileUpload(e.target.files?.[0], (url) =>
                                commitStore({
                                  ...store,
                                  hero: { ...store.hero, heroImage: url },
                                }),
                              )
                            }
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                <div className={`p-5 rounded-3xl ${saasSurfaceCard} space-y-4`}>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Extra Hero Items ({extraHeroItems.length})
                    </h3>
                    <p className="text-[11px] glass-muted">
                      Featured items shown in JoyBoy&apos;s hero showcase.
                    </p>
                  </div>

                  {extraHeroItems.length === 0 ? (
                    <div
                      className={`py-8 rounded-2xl ${saasSurfaceInset} border-dashed text-center glass-muted`}
                    >
                      Click <strong>Add Hero Item</strong> to feature extra items.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {extraHeroItems.map((extra) => (
                        <div
                          key={extra.id}
                          className={`p-4 rounded-2xl ${saasSurfaceInset} flex flex-col justify-between gap-3`}
                        >
                          <div className="flex items-center gap-3">
                            <img
                              src={extra.image}
                              alt={extra.name}
                              className="w-14 h-14 object-contain rounded-xl bg-white/5 border border-white/10 p-1.5 shrink-0"
                            />
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase glass-accent-text block truncate">
                                {extra.tag}
                              </span>
                              <h4 className="text-sm font-bold text-white truncate">
                                {extra.name}
                              </h4>
                              <span className="text-xs font-black text-white tabular-nums">
                                ₹{extra.price}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveExtraHeroItem(extra.id)}
                            className="glass-btn w-full py-1.5 rounded-full text-[#B3B3B3] hover:text-[#FFFFFF] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {activeTab === 'dashboard' && (
              <motion.div
                key="mm-dashboard"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={iosSpring}
                className="space-y-6 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                      Store Performance
                    </span>
                    <h2 className="text-2xl sm:text-3xl font-black text-white">
                      Analytics
                    </h2>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    transition={tapSpring}
                    onClick={() => void handleCopyOrdersSheet()}
                    className="glass-btn-primary px-4 py-2 rounded-full text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Export</span>
                    <Copy className="w-3 h-3" />
                  </motion.button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className={`p-5 rounded-[26px] ${saasSurfaceCard} space-y-2`}>
                    <div className="flex items-center justify-between text-[#B3B3B3]">
                      <span className="font-bold uppercase tracking-wider text-[10px] tabular-nums">
                        Daily Revenue ({formatDateDDMMYYYY(selectedDate)})
                      </span>
                      <span className="neu-icon-well w-9 h-9 text-[#1DB954] flex items-center justify-center shrink-0">
                        <Wallet className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-[#FFFFFF] tabular-nums">
                      ₹{analyticsMetrics.dailyRevenue}
                    </div>
                    <span className="text-[11px] text-[#727272] block">
                      Settled bills on selected date
                    </span>
                  </div>

                  <div className={`p-5 rounded-[26px] ${saasSurfaceCard} space-y-2`}>
                    <div className="flex items-center justify-between text-[#B3B3B3]">
                      <span className="font-bold uppercase tracking-wider text-[10px]">
                        Monthly Revenue
                      </span>
                      <span className="neu-icon-well w-9 h-9 text-[#1DB954] flex items-center justify-center shrink-0">
                        <CalendarDays className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-[#FFFFFF] tabular-nums">
                      ₹{analyticsMetrics.monthlyRevenue}
                    </div>
                    <span className="text-[11px] text-[#727272] block">
                      Actual settled revenue
                    </span>
                  </div>

                  <div className={`p-5 rounded-[26px] ${saasSurfaceCard} space-y-2`}>
                    <div className="flex items-center justify-between text-[#B3B3B3]">
                      <span className="font-bold uppercase tracking-wider text-[10px]">
                        Active Live Bills
                      </span>
                      <span className="neu-icon-well w-9 h-9 text-[#1DB954] flex items-center justify-center shrink-0">
                        <Clock className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-[#FFFFFF] tabular-nums">
                      {analyticsMetrics.runningCount}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('orders')}
                      className="text-[11px] font-bold text-[#1DB954] hover:text-[#1ED760] hover:underline cursor-pointer"
                    >
                      View Live Orders →
                    </button>
                  </div>

                  <div className={`p-5 rounded-[26px] ${saasSurfaceCard} space-y-2`}>
                    <div className="flex items-center justify-between text-[#B3B3B3]">
                      <span className="font-bold uppercase tracking-wider text-[10px]">
                        Settled Bills
                      </span>
                      <span className="neu-icon-well w-9 h-9 text-[#1DB954] flex items-center justify-center shrink-0">
                        <BadgeCheck className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-[#FFFFFF] tabular-nums">
                      {analyticsMetrics.paidCount}
                    </div>
                    <span className="text-[11px] text-[#727272] block">
                      {analyticsMetrics.liveOrdersCount} orders on date
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div
                    className={`lg:col-span-7 p-6 rounded-3xl ${saasSurfaceCard} space-y-5`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                          Weekly Breakdown
                        </span>
                        <h3 className="text-base sm:text-lg font-black text-white">
                          Sales by Day (₹)
                        </h3>
                      </div>
                      <span className="glass-chip px-3 py-1 rounded-full text-[11px] glass-muted">
                        Starts at ₹0 daily
                      </span>
                    </div>

                    <div className="h-52 flex items-end justify-between gap-2.5 sm:gap-4 pt-4 px-1">
                      {analyticsMetrics.dayBreakdown.map((item) => {
                        const heightPct =
                          item.value > 0
                            ? Math.max(
                                14,
                                Math.round((item.value / maxDayVal) * 100),
                              )
                            : 4;
                        return (
                          <div
                            key={item.day}
                            className="flex-1 h-full flex flex-col items-center justify-end gap-2 group"
                          >
                            <span className="text-[10px] font-bold glass-muted group-hover:text-white tabular-nums">
                              ₹{item.value}
                            </span>
                            <div
                              className={`w-full max-w-[44px] h-36 rounded-2xl ${saasSurfaceInset} p-1 flex items-end`}
                            >
                              <div
                                style={{ height: `${heightPct}%` }}
                                className={`w-full rounded-xl transition-all duration-300 ${
                                  item.value > 0 && item.isToday
                                    ? 'bg-[#1DB954]'
                                    : item.value > 0
                                    ? 'bg-[#B3B3B3]/40'
                                    : 'bg-white/[0.04]'
                                }`}
                              />
                            </div>
                            <span
                              className={`text-[11px] font-bold ${
                                item.isToday
                                  ? 'glass-accent-text'
                                  : 'glass-muted'
                              }`}
                            >
                              {item.day}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className={`lg:col-span-5 p-6 rounded-3xl ${saasSurfaceCard} space-y-4`}
                  >
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                        Hourly Windows
                      </span>
                      <h3 className="text-base sm:text-lg font-black text-white">
                        Sales by Time of Day
                      </h3>
                    </div>

                    <div className="space-y-3.5 pt-1">
                      {analyticsMetrics.timeBreakdown.map((slot) => {
                        const pct =
                          slot.value > 0
                            ? Math.max(
                                8,
                                Math.round((slot.value / maxTimeVal) * 100),
                              )
                            : 0;
                        return (
                          <div
                            key={slot.label}
                            className={`p-3.5 rounded-2xl ${saasSurfaceInset} space-y-2`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-white">
                                {slot.short} • {slot.label}
                              </span>
                              <span className="font-black glass-accent-text tabular-nums">
                                ₹{slot.value}
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-[#121212] overflow-hidden">
                              <div
                                style={{ width: `${pct}%` }}
                                className="h-full rounded-full bg-[#1DB954] transition-all duration-300"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className={`p-6 rounded-3xl ${saasSurfaceCard} space-y-4`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                        6-Month Trend
                      </span>
                      <h3 className="text-base sm:text-lg font-black text-white">
                        Monthly Revenue
                      </h3>
                    </div>
                    <span className="text-sm font-black glass-accent-text tabular-nums">
                      Current Month: ₹{analyticsMetrics.monthlyRevenue}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-1">
                    {analyticsMetrics.monthlyTrend.map((m) => {
                      const pct =
                        m.value > 0
                          ? Math.max(
                              18,
                              Math.round((m.value / maxMonthVal) * 100),
                            )
                          : 0;
                      return (
                        <div
                          key={m.month}
                          className={`p-3.5 rounded-2xl border space-y-2 ${
                            m.isCurrent
                              ? 'bg-[#1DB954]/12 border-[#1DB954]/55'
                              : `${saasSurfaceInset}`
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[#B3B3B3]">
                              {m.month}
                            </span>
                            {m.isCurrent && (
                              <span className="glass-chip is-warn px-2 py-0.5 rounded-full text-[#1ED760] text-[9px] font-black uppercase">
                                Live
                              </span>
                            )}
                          </div>
                          <div className="text-sm sm:text-base font-black text-[#FFFFFF] tabular-nums">
                            ₹{m.value}
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#121212] overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-[#1DB954]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* CHANGE PASSWORD MODAL (SCRYPT SERVER-BACKED) */}
        <AnimatePresence>
          {showPasswordModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={iosSpring}
                className="glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                      Scrypt Security
                    </span>
                    <h3 className="text-sm font-black text-white">
                      Change Password
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label="Close password modal"
                    onClick={() => setShowPasswordModal(false)}
                    className="glass-button w-11 h-11 p-0 rounded-full glass-muted hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {pwdModalError && (
                  <div className="glass-chip is-danger p-3 rounded-xl text-rose-200 font-semibold w-full">
                    {pwdModalError}
                  </div>
                )}

                <form onSubmit={handleUpdatePassword} className="space-y-3">
                  <div>
                    <label className="glass-muted block mb-1">
                      Operator ID
                    </label>
                    <input
                      type="text"
                      required
                      value={megamindIdInput}
                      onChange={(e) => setMegamindIdInput(e.target.value)}
                      placeholder="joyboy"
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                  </div>

                  <div>
                    <label className="glass-muted block mb-1">
                      Current Password
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPwdInput}
                      onChange={(e) => setCurrentPwdInput(e.target.value)}
                      placeholder="Current password"
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                  </div>

                  <div>
                    <label className="glass-muted block mb-1">
                      New Password (min 6 chars)
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPwd ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={newPwdInput}
                        onChange={(e) => setNewPwdInput(e.target.value)}
                        placeholder="New password"
                        className="glass-input rounded-xl pl-3.5 pr-11 py-2.5 text-white"
                      />
                      <button
                        type="button"
                        aria-label={showNewPwd ? 'Hide password' : 'Show password'}
                        onClick={() => setShowNewPwd((prev) => !prev)}
                        className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-lg glass-muted hover:text-white cursor-pointer"
                      >
                        {showNewPwd ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="glass-muted block mb-1">
                      Confirm New Password
                    </label>
                    <input
                      type={showNewPwd ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPwdInput}
                      onChange={(e) => setConfirmPwdInput(e.target.value)}
                      placeholder="Confirm new password"
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingPwd}
                    className="glass-btn-primary w-full py-3 rounded-full font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {savingPwd ? 'Saving Hash...' : 'Save Password'}
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* SIDE ORDER DRAWER */}
        <AnimatePresence>
          {selectedOrder && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex justify-end p-2.5 sm:p-4"
            >
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={drawerSlideSpring}
                className="glass-modal w-full max-w-md h-full max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] rounded-3xl p-5 sm:p-6 flex flex-col justify-between overflow-hidden text-xs"
              >
                {(() => {
                  const parsed = parseOrderSummary(selectedOrder.itemsSummary);
                  const paid = isOrderPaid(selectedOrder);
                  const waiterConfirmed = isOrderWaiterConfirmed(selectedOrder);
                  const canModifyItems = !paid && !waiterConfirmed;
                  const ts = orderTimestamps[selectedOrder.orderId];
                  const createdAt = ts?.createdTime || selectedOrder.time;
                  const paidAt = ts?.paidTime;
                  const ordDate = formatDateDDMMYYYY(
                    ts?.dateKey ||
                      orderDateMap[selectedOrder.orderId] ||
                      selectedDate,
                  );
                  const addonsOnly = parsed.lines
                    .filter((l) => Boolean(l.addon))
                    .map((l) => `${l.name}: ${l.addon}`);

                  return (
                    <>
                      <div className="space-y-3.5 overflow-y-auto pr-1">
                        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                                {ordDate}
                              </span>
                              <h3 className="text-base sm:text-lg font-black text-white">
                                {selectedOrder.orderId} (
                                {selectedOrder.tableOrMode})
                              </h3>
                            </div>
                            {!paid && (
                              <span className="glass-chip is-warn inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase text-[#1ED760]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                                LIVE
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            aria-label="Close order drawer"
                            onClick={() => setSelectedOrderId(null)}
                            className="glass-button w-11 h-11 p-0 rounded-full text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div
                          className={`p-3.5 rounded-2xl ${saasSurfaceInset} flex items-center justify-between gap-2`}
                        >
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase glass-muted block">
                              {paid
                                ? 'Settled Guest'
                                : 'Customer Name & Number'}
                            </span>
                            <span className="font-bold text-white block truncate">
                              {selectedOrder.guestName}
                            </span>
                          </div>
                          {parsed.serveCode && (
                            <span className="glass-chip is-warn px-2.5 py-1 rounded-full glass-accent-text font-black text-[11px] shrink-0">
                              {parsed.serveCode}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className={`p-3 rounded-2xl ${saasSurfaceInset}`}>
                            <span className="text-[10px] font-bold uppercase glass-muted block">
                              Order Created Time
                            </span>
                            <span className="font-black glass-accent-text text-xs tabular-nums mt-0.5 block">
                              {createdAt}
                            </span>
                          </div>

                          <div className={`p-3 rounded-2xl ${saasSurfaceInset}`}>
                            <span className="text-[10px] font-bold uppercase glass-muted block">
                              Order Paid Time
                            </span>
                            <span
                              className={`font-black text-xs tabular-nums mt-0.5 block ${
                                paid && paidAt
                                  ? 'text-[#1DB954]'
                                  : 'text-[#B3B3B3]'
                              }`}
                            >
                              {paid && paidAt ? paidAt : 'Not Paid Yet'}
                            </span>
                          </div>
                        </div>

                        {paid && typeof ts?.amountPaid === 'number' && (
                          <div className="grid grid-cols-2 gap-2.5">
                            <div
                              className={`p-3 rounded-2xl ${saasSurfaceInset}`}
                            >
                              <span className="text-[10px] font-bold uppercase glass-muted block">
                                Paid ({ts.paymentMode || 'UPI'})
                              </span>
                              <span className="font-black text-white text-xs tabular-nums mt-0.5 block">
                                ₹{ts.amountPaid}
                              </span>
                            </div>

                            <div
                              className={`p-3 rounded-2xl ${saasSurfaceInset}`}
                            >
                              <span className="text-[10px] font-bold uppercase glass-muted block">
                                Change Returned
                              </span>
                              <span className="font-black text-emerald-400 text-xs tabular-nums mt-0.5 block">
                                ₹{ts.changeGiven ?? 0}
                              </span>
                            </div>
                          </div>
                        )}

                        {!paid && (
                          <div
                            className={`p-3 rounded-2xl ${saasSurfaceInset} space-y-2`}
                          >
                            {waiterConfirmed ? (
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold text-[#1ED760] flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Waiter PIN Confirmed • Items Locked
                                </span>
                              </div>
                            ) : (
                              <>
                                <span className="text-[10px] font-black uppercase tracking-wider glass-accent-text flex items-center gap-1">
                                  <KeyRound className="w-3 h-3" />
                                  Confirm Waiter PIN to Lock Order
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    type="text"
                                    placeholder={parsed.serveCode || 'SRV-123'}
                                    value={waiterPinInput}
                                    onChange={(e) => {
                                      setPinError('');
                                      setWaiterPinInput(e.target.value);
                                    }}
                                    className="glass-input flex-1 rounded-xl px-3 py-1.5 text-xs font-bold text-white uppercase"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleConfirmWaiterPin(selectedOrder)
                                    }
                                    className="glass-btn-primary min-h-[44px] px-3.5 py-1.5 rounded-xl font-black text-[11px] uppercase cursor-pointer shrink-0"
                                  >
                                    Confirm PIN
                                  </button>
                                </div>
                                {pinError && (
                                  <p className="text-[11px] text-rose-300 font-semibold">
                                    {pinError}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        )}

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-wider glass-accent-text">
                              Items &amp; Quantities
                            </span>
                            {canModifyItems && (
                              <span className="text-[10px] glass-muted">
                                Editable until PIN confirmed
                              </span>
                            )}
                          </div>

                          <div className="space-y-2">
                            {parsed.lines.map((line, idx) => (
                              <div
                                key={idx}
                                className={`p-3 rounded-2xl ${saasSurfaceInset} flex items-center justify-between gap-2`}
                              >
                                <div className="min-w-0">
                                  <span className="font-bold text-white block truncate">
                                    {line.qty}x {line.name}
                                  </span>
                                  {line.addon && (
                                    <span className="text-[11px] glass-accent-text font-semibold block">
                                      Add-on: {line.addon}
                                    </span>
                                  )}
                                </div>

                                {canModifyItems && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleAdjustOrderLineQty(
                                          selectedOrder,
                                          idx,
                                          -1,
                                        )
                                      }
                                      aria-label="Decrease quantity"
                                      className="glass-button w-11 h-11 p-0 rounded-xl text-white flex items-center justify-center cursor-pointer"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="w-5 text-center font-black tabular-nums">
                                      {line.qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleAdjustOrderLineQty(
                                          selectedOrder,
                                          idx,
                                          1,
                                        )
                                      }
                                      aria-label="Increase quantity"
                                      className="glass-btn-primary w-11 h-11 p-0 rounded-xl flex items-center justify-center cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        {addonsOnly.length > 0 && (
                          <div className="glass-chip is-warn p-3 rounded-2xl space-y-1 flex-col items-start w-full">
                            <span className="text-[10px] font-black uppercase tracking-wider glass-accent-text block">
                              Extras &amp; Customizations
                            </span>
                            {addonsOnly.map((a, idx) => (
                              <p key={idx} className="text-[11px] text-white">
                                • {a}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-3.5 border-t border-white/[0.08] space-y-3 shrink-0">
                        <div className="flex items-center justify-between text-base sm:text-lg font-black text-white">
                          <span>Total Bill</span>
                          <span className="glass-accent-text tabular-nums">
                            ₹{selectedOrderTotal}
                          </span>
                        </div>

                        {!paid && (
                          <div className="space-y-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider glass-muted block">
                              Payment Mode
                            </span>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setPaymentMode('UPI')}
                                className={`py-2 rounded-2xl font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                                  paymentMode === 'UPI'
                                    ? 'glass-btn-primary'
                                    : 'glass-btn glass-muted hover:text-white'
                                }`}
                              >
                                <Smartphone className="w-3.5 h-3.5" />
                                <span>UPI</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setPaymentMode('Cash')}
                                className={`py-2 rounded-2xl font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                                  paymentMode === 'Cash'
                                    ? 'glass-btn-primary'
                                    : 'glass-btn glass-muted hover:text-white'
                                }`}
                              >
                                <Banknote className="w-3.5 h-3.5" />
                                <span>Cash</span>
                              </button>
                            </div>

                            {paymentMode === 'Cash' && (
                              <div
                                className={`p-2.5 rounded-2xl ${saasSurfaceInset} space-y-1.5`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <label className="font-bold text-white">
                                    Cash Given (₹)
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder={String(selectedOrderTotal)}
                                    value={cashTendered}
                                    onChange={(e) =>
                                      setCashTendered(e.target.value)
                                    }
                                    className="glass-input w-28 rounded-xl px-3 py-1 text-right font-black text-sm text-white tabular-nums"
                                  />
                                </div>

                                <div className="flex items-center justify-between text-xs pt-1 border-t border-white/[0.07]">
                                  <span className="glass-muted font-semibold">
                                    Change to Return
                                  </span>
                                  <span className="text-sm font-black text-[#1DB954] tabular-nums">
                                    ₹{cashChangeDue}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          {!paid ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleMarkBillPaid(
                                  selectedOrder.orderId,
                                  selectedOrder.tableOrMode,
                                )
                              }
                              className="glass-btn-primary py-2.5 rounded-2xl font-black text-xs uppercase tracking-wider cursor-pointer"
                            >
                              Paid &amp; Settle
                            </button>
                          ) : (
                            <div className="glass-chip is-ok py-2.5 rounded-2xl text-[#1ED760] font-black text-xs uppercase justify-center">
                              Paid &amp; Settled
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => handlePrintOrderBill(selectedOrder)}
                            className="glass-btn py-2.5 rounded-2xl text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 glass-accent-text" />
                            <span>Print Bill</span>
                          </button>
                        </div>

                        {canModifyItems && (
                          <button
                            type="button"
                            onClick={() =>
                              handleCancelLiveOrder(
                                selectedOrder.orderId,
                                selectedOrder.tableOrMode,
                              )
                            }
                            className="glass-btn w-full py-2 rounded-2xl glass-accent-text font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Cancel Order</span>
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* BRAND NAME MODAL */}
        <AnimatePresence>
          {showBrandNameModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={iosSpring}
                className="glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-white">Brand Name</h3>
                  <button
                    type="button"
                    aria-label="Close brand name modal"
                    onClick={() => setShowBrandNameModal(false)}
                    className="glass-button w-11 h-11 p-0 rounded-full glass-muted hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!brandNameDraft.trim()) return;
                    commitStore(
                      {
                        ...store,
                        hero: {
                          ...store.hero,
                          brandName: brandNameDraft.trim(),
                        },
                      },
                      'Brand name updated',
                    );
                    setShowBrandNameModal(false);
                  }}
                  className="space-y-3"
                >
                  <input
                    type="text"
                    required
                    placeholder="Brand name"
                    value={brandNameDraft}
                    onChange={(e) => setBrandNameDraft(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-sm font-bold text-white"
                  />
                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-black uppercase cursor-pointer"
                  >
                    Save Brand Name
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ADD EXTRA HERO ITEM MODAL */}
        <AnimatePresence>
          {showExtraHeroModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={iosSpring}
                className="glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-white">
                    Add Hero Item
                  </h3>
                  <button
                    type="button"
                    aria-label="Close hero item modal"
                    onClick={() => setShowExtraHeroModal(false)}
                    className="glass-button w-11 h-11 p-0 rounded-full glass-muted hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleAddExtraHeroItem} className="space-y-3">
                  <input
                    type="text"
                    required
                    placeholder="Item name"
                    value={extraHeroName}
                    onChange={(e) => setExtraHeroName(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      required
                      min="10"
                      placeholder="Price ₹"
                      value={extraHeroPrice}
                      onChange={(e) => setExtraHeroPrice(e.target.value)}
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                    <input
                      type="text"
                      placeholder="Tag"
                      value={extraHeroTag}
                      onChange={(e) => setExtraHeroTag(e.target.value)}
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    {extraHeroImage && (
                      <img
                        src={extraHeroImage}
                        alt="Hero preview"
                        className="w-12 h-12 object-contain rounded-xl bg-white/5 border border-white/10 p-1 shrink-0"
                      />
                    )}
                    <label className="glass-btn flex-1 py-2.5 px-4 rounded-xl text-center font-bold text-white flex items-center justify-center gap-2 cursor-pointer">
                      <Camera className="w-4 h-4 glass-accent-text" />
                      <span>Upload Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleImageFileUpload(e.target.files?.[0], (url) =>
                            setExtraHeroImage(url),
                          )
                        }
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-black uppercase cursor-pointer"
                  >
                    Publish Hero Item
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* CREATE COMBO POPUP */}
        <AnimatePresence>
          {showComboModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={iosSpring}
                className="glass-modal w-full max-w-lg rounded-3xl p-5 sm:p-6 space-y-4 text-xs max-h-[90dvh] overflow-y-auto"
              >
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest glass-accent-text">
                      Combo Builder
                    </span>
                    <h3 className="text-base font-black text-white">
                      Select Items for Combo
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label="Close combo modal"
                    onClick={() => setShowComboModal(false)}
                    className="glass-button w-11 h-11 p-0 rounded-full glass-muted hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveCombo} className="space-y-4">
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold glass-muted block">
                      Select items to bundle:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                      {regularMenuItemsList.map((item) => {
                        const checked = comboSelectedIds.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleComboItemSelection(item.id)}
                            className={`p-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              checked
                                ? 'bg-[#1DB954]/15 border-[#1DB954] text-[#FFFFFF]'
                                : `${saasSurfaceInset} text-[#B3B3B3] hover:text-[#FFFFFF]`
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <img
                                src={item.image}
                                alt={item.name}
                                className="w-8 h-8 object-contain rounded-lg bg-white/5 border border-white/10 shrink-0"
                              />
                              <div className="min-w-0">
                                <span className="font-bold block truncate text-white">
                                  {item.name}
                                </span>
                                <span className="text-[10px] glass-accent-text font-bold tabular-nums">
                                  ₹{toRoundFigure(item.price)}
                                </span>
                              </div>
                            </div>

                            <span
                              className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-[#1DB954] border-[#1ED760] text-[#000000]'
                                  : 'border-white/25'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className={`p-3.5 rounded-2xl ${saasSurfaceInset} grid grid-cols-2 gap-3 items-center`}
                  >
                    <div>
                      <span className="text-[10px] font-bold uppercase glass-muted block">
                        Items Total
                      </span>
                      <span className="text-lg font-black text-white tabular-nums">
                        ₹{comboOriginalTotal}
                      </span>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase glass-accent-text block mb-1">
                        Offer Price (₹)
                      </label>
                      <input
                        type="number"
                        required
                        min="10"
                        placeholder="350"
                        value={comboOfferPrice}
                        onChange={(e) => setComboOfferPrice(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2 font-black text-sm text-white tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="glass-muted block mb-1">
                      Combo Title (optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Auto-fills from selected items"
                      value={comboName}
                      onChange={(e) => setComboName(e.target.value)}
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                  </div>

                  <div className="flex items-center gap-3">
                    {comboImage && (
                      <img
                        src={comboImage}
                        alt="Combo preview"
                        className="w-12 h-12 object-contain rounded-xl bg-white/5 border border-white/10 p-1 shrink-0"
                      />
                    )}
                    <label className="glass-btn flex-1 py-2.5 px-4 rounded-xl text-center font-bold text-white flex items-center justify-center gap-2 cursor-pointer">
                      <Camera className="w-4 h-4 glass-accent-text" />
                      <span>Upload Combo Pic</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleImageFileUpload(e.target.files?.[0], (url) =>
                            setComboImage(url),
                          )
                        }
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={comboSelectedIds.length === 0 || !comboOfferPrice}
                    className="glass-btn-primary w-full py-3 rounded-full font-black uppercase tracking-wider cursor-pointer disabled:opacity-40"
                  >
                    Publish Combo
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* PROMO MODAL */}
        <AnimatePresence>
          {showPromoModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={iosSpring}
                className="glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-white">
                    {editingPromo ? 'Edit Promo Slide' : 'Add Promo Slide'}
                  </h3>
                  <button
                    type="button"
                    aria-label="Close promo modal"
                    onClick={() => setShowPromoModal(false)}
                    className="glass-button w-11 h-11 p-0 rounded-full glass-muted hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSavePromo} className="space-y-3">
                  <input
                    type="text"
                    required
                    placeholder="Badge (e.g., OFFER)"
                    value={promoBadge}
                    onChange={(e) => setPromoBadge(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Promo text"
                    value={promoText}
                    onChange={(e) => setPromoText(e.target.value)}
                    className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                  />
                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-black uppercase cursor-pointer"
                  >
                    Save Slide
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* MENU ITEM MODAL */}
        <AnimatePresence>
          {showItemModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={iosSpring}
                className="glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-white">
                    {editingItem ? 'Edit Item' : 'Add Item'}
                  </h3>
                  <button
                    type="button"
                    aria-label="Close item modal"
                    onClick={() => setShowItemModal(false)}
                    className="glass-button w-11 h-11 p-0 rounded-full glass-muted hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSaveItem} className="space-y-3.5">
                  <div>
                    <label className="glass-muted block mb-1">Item Name</label>
                    <input
                      type="text"
                      required
                      placeholder="Item name"
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="glass-muted block mb-1">
                        Price (₹)
                      </label>
                      <input
                        type="number"
                        required
                        min="1"
                        placeholder="220"
                        value={itemPrice}
                        onChange={(e) => setItemPrice(e.target.value)}
                        className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                      />
                    </div>

                    <div>
                      <label className="glass-muted block mb-1">
                        Category
                      </label>
                      <select
                        value={itemCategory}
                        onChange={(e) => setItemCategory(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2.5 text-white"
                      >
                        {resolvedCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    {itemImage && (
                      <img
                        src={itemImage}
                        alt="Item preview"
                        className="w-12 h-12 object-contain rounded-xl bg-white/5 border border-white/10 p-1 shrink-0"
                      />
                    )}
                    <label className="glass-btn flex-1 py-2.5 px-4 rounded-xl text-center font-bold text-white flex items-center justify-center gap-2 cursor-pointer">
                      <Camera className="w-4 h-4 glass-accent-text" />
                      <span>Upload Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleImageFileUpload(e.target.files?.[0], (url) =>
                            setItemImage(url),
                          )
                        }
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-black uppercase cursor-pointer"
                  >
                    Save &amp; Sync
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ADD CATEGORY MODAL */}
        <AnimatePresence>
          {showCategoryModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={iosSpring}
                className="glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-white">Add Category</h3>
                  <button
                    type="button"
                    aria-label="Close category modal"
                    onClick={() => setShowCategoryModal(false)}
                    className="glass-button w-11 h-11 p-0 rounded-full glass-muted hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveCategory} className="space-y-3.5">
                  <div>
                    <label className="glass-muted block mb-1">
                      Category Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={48}
                      placeholder="e.g. Loaded Wraps"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      className="glass-input rounded-xl px-3.5 py-2.5 text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    className="glass-btn-primary w-full py-3 rounded-full font-black uppercase cursor-pointer"
                  >
                    Create Category
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
