'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { supabase } from '@/lib/supabase';
import {
  emitShopRealtimePing,
  subscribeCoalescedChannel,
  subscribeShopRealtimePing,
} from '@/lib/realtime';
import {
  DEFAULT_DEEPTHI_CATEGORIES,
  DEFAULT_DEEPTHI_MENU,
  STORAGE_KEYS as DEEPTHIS_STORAGE_KEYS,
  type DeepthiMenuItem,
} from '@/lib/deepthis-catalog';
import {
  DEFAULT_JOYBOY_CATEGORIES,
  DEFAULT_JOYBOY_STATE,
  JOYBOY_CHANNEL,
  getJoyBoyAddonsForItem,
  toRoundFigure,
  type JoyBoyCategory,
  type JoyBoyMenuItem,
} from '@/lib/joyboy-store';
import {
  Bell,
  CheckCircle2,
  Clock,
  Utensils,
  RefreshCw,
  Receipt,
  Check,
  X,
  LogOut,
  MessageSquare,
  Plus,
  Minus,
  Search,
  Hash,
  Trash2,
  Sparkles,
  ShoppingBag,
  ShieldCheck,
  Send,
  Radio,
  QrCode,
} from 'lucide-react';

type BrandTab = 'simha' | 'deepthis' | 'joyboy';
type WaiterHeaderTab = 'live_orders' | BrandTab;

interface PunchCartEntry {
  key: string;
  menuItem: any;
  quantity: number;
  selectedAddons: any[];
  selectedWeightVariant: any | null;
}

interface ExternalBillRecord {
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
  routedTo?: 'Admin' | 'Mastermind' | 'Megamind';
  verifiedByWaiter?: string;
  verifiedAt?: string;
  status: 'running' | 'paid';
  served: boolean;
}

interface AuditEntry {
  id: string;
  staff: string;
  brand: BrandTab;
  targetAdmin: 'Admin' | 'Mastermind' | 'Megamind';
  tableName: string;
  tableNumber: number;
  action: string;
  dateLabel: string;
  timeLabel: string;
}

const SHOP_QUICK_NOTE_CHIPS: Record<BrandTab, readonly string[]> = {
  simha: ['Less Ice', 'No Ice', 'No Sugar', 'Extra Dry Fruits', 'Parcel'],
  deepthis: ['Less Spicy', 'Extra Spicy', 'No Tasting Salt', 'Extra Ghee', 'Parcel'],
  joyboy: ['No Onions', 'Extra Crispy', 'Less Spicy', 'Light Ice', 'Parcel'],
};

const liquidSpring = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 38,
  mass: 0.75,
};

const smoothCardSpring = {
  duration: 0.2,
  ease: [0.22, 1, 0.36, 1] as const,
};

const triggerHaptic = (ms = 15) => {
  if (typeof window !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms);
    } catch {
      // Ignore unsupported devices
    }
  }
};

function getRandomFourDigits(): number {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return 1000 + (arr[0] % 9000);
  }
  return Math.floor(1000 + Math.random() * 9000);
}

function WaiterLiveClock({ staffName }: { staffName: string }) {
  const [clock, setClock] = useState<{ dateLabel: string; timeLabel: string }>(
    () => getRealTimeStamp(new Date()),
  );
  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(getRealTimeStamp(new Date()));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <p className="text-[10px] font-semibold glass-muted truncate tabular-nums">
      {staffName} • {clock.dateLabel} • {clock.timeLabel}
    </p>
  );
}

function getTargetAdminForBrand(
  brand: BrandTab,
): 'Admin' | 'Mastermind' | 'Megamind' {
  if (brand === 'deepthis') return 'Mastermind';
  if (brand === 'joyboy') return 'Megamind';
  return 'Admin';
}

function getRealTimeStamp(d = new Date()) {
  return {
    iso: d.toISOString(),
    dateLabel: d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
    timeLabel: d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }),
  };
}

function getTableDisplayLabel(tbl: any): string {
  const name = String(tbl?.table_name || '').trim();
  const num = Number(tbl?.table_number ?? 0);
  if (name && num > 0) return `${name} • #${num}`;
  if (name) return name;
  if (num > 0) return `Table #${num}`;
  return 'Dining Table';
}

function getTableNameOnly(tbl: any): string {
  const name = String(tbl?.table_name || '').trim();
  if (name) return name;
  const num = Number(tbl?.table_number ?? 0);
  return num > 0 ? `Table-${num}` : 'Dining Table';
}

function getDishTitle(dish: any): string {
  return String(dish?.name_en || dish?.name || 'Item').trim();
}

function getDishPrice(dish: any): number {
  return Number(dish?.price ?? dish?.selling_price ?? 0);
}

const DARK_ABSTRACT_GLASS_CSS = `
.waiter-dark-glass {
  background-color: #06070a;
  color: #f4f6fb;
}
.waiter-dark-glass .glass-bg {
  background:
    radial-gradient(circle at 50% 24%, rgba(168, 178, 198, 0.14) 0%, rgba(22, 26, 36, 0.08) 38%, transparent 68%),
    radial-gradient(circle at 14% 88%, rgba(110, 128, 165, 0.12) 0%, transparent 46%),
    radial-gradient(circle at 86% 84%, rgba(88, 106, 145, 0.12) 0%, transparent 46%),
    linear-gradient(180deg, #050608 0%, #090b10 55%, #050608 100%);
}
.waiter-dark-glass .glass,
.waiter-dark-glass .glass-card,
.waiter-dark-glass .glass-nav,
.waiter-dark-glass .glass-modal {
  background: linear-gradient(155deg, rgba(255, 255, 255, 0.085) 0%, rgba(18, 22, 30, 0.78) 100%);
  backdrop-filter: blur(14px) saturate(145%);
  -webkit-backdrop-filter: blur(14px) saturate(145%);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #f4f6fb;
  box-shadow:
    0 14px 36px -14px rgba(0, 0, 0, 0.75),
    inset 0 1px 0 rgba(255, 255, 255, 0.16);
  transition: border-color 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.waiter-dark-glass .glass-overlay {
  background: rgba(3, 4, 7, 0.78);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.waiter-dark-glass .glass-input {
  width: 100%;
  box-sizing: border-box;
  background: rgba(12, 15, 22, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #ffffff;
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.45);
  transition: border-color 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.waiter-dark-glass .glass-input::placeholder {
  color: #8c95a8;
}
.waiter-dark-glass .glass-input:focus {
  outline: none;
  border-color: rgba(235, 240, 250, 0.45);
  background: rgba(18, 22, 32, 0.88);
}
.waiter-dark-glass .glass-btn,
.waiter-dark-glass .glass-btn-primary {
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease, background-color 180ms ease, border-color 180ms ease;
}
.waiter-dark-glass button {
  min-height: 40px;
}
.waiter-dark-glass .glass-btn:active:not(:disabled),
.waiter-dark-glass .glass-btn-primary:active:not(:disabled) {
  transform: scale(0.97);
}
@media (prefers-reduced-motion: reduce) {
  .waiter-dark-glass * {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }
  .waiter-dark-glass .glass-btn:active:not(:disabled),
  .waiter-dark-glass .glass-btn-primary:active:not(:disabled) {
    transform: none;
  }
}
.waiter-dark-glass .glass-btn {
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.1) 0%, rgba(255, 255, 255, 0.03) 100%);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #eef2fa;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
}
.waiter-dark-glass .glass-btn-primary {
  background: linear-gradient(135deg, rgba(240, 244, 252, 0.94) 0%, rgba(196, 206, 226, 0.86) 100%);
  border: 1px solid rgba(255, 255, 255, 0.55);
  color: #07080b;
  box-shadow:
    0 8px 24px -6px rgba(210, 220, 242, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.85);
}
.waiter-dark-glass .glass-pill {
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #eef2fa;
}
.waiter-dark-glass .glass-chip {
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.13);
  color: #e2e8f4;
}
.waiter-dark-glass .glass-row {
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}
.waiter-dark-glass .glass-muted {
  color: #9aa4b8;
}
.waiter-dark-glass .glass-accent-text {
  color: #eef2fb;
}
`;

export default function WaiterMobileCommandPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [staffName, setStaffName] = useState('Floor Steward');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [activeHeaderTab, setActiveHeaderTab] =
    useState<WaiterHeaderTab>('live_orders');
  const [liveShopFilter, setLiveShopFilter] = useState<'all' | BrandTab>('all');
  const [activeBrand, setActiveBrand] = useState<BrandTab>('simha');
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);

  const toastTimerRef = useRef<number | null>(null);
  const actionLockRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    try { localStorage.removeItem('vamc_waiters_roster'); } catch { /* storage may be unavailable */ }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const appendAudit = useCallback(
    (brand: BrandTab, tbl: any, action: string) => {
      const stamp = getRealTimeStamp(new Date());
      const entry: AuditEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        staff: staffName,
        brand,
        targetAdmin: getTargetAdminForBrand(brand),
        tableName: getTableNameOnly(tbl),
        tableNumber: Number(tbl?.table_number ?? 0),
        action,
        dateLabel: stamp.dateLabel,
        timeLabel: stamp.timeLabel,
      };
      setAuditLogs((prev) => [entry, ...prev].slice(0, 12));
    },
    [staffName],
  );

  const audioCtxRef = useRef<AudioContext | null>(null);
  const playChimeTone = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;

      const triggerNodes = () => {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gainNode = ctx.createGain();

        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(880, ctx.currentTime);
        osc1.frequency.exponentialRampToValueAtTime(
          1760,
          ctx.currentTime + 0.15,
        );

        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(587.33, ctx.currentTime);

        gainNode.gain.setValueAtTime(0.22, ctx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(
          0.001,
          ctx.currentTime + 0.55,
        );

        osc1.connect(gainNode);
        osc2.connect(gainNode);
        gainNode.connect(ctx.destination);

        osc1.start();
        osc2.start();
        osc1.stop(ctx.currentTime + 0.55);
        osc2.stop(ctx.currentTime + 0.55);
      };

      if (ctx.state === 'suspended') {
        void ctx.resume().then(triggerNodes).catch(() => {});
      } else {
        triggerNodes();
      }
    } catch {
      // Ignore audio errors
    }
  }, []);

  const [tables, setTables] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [orderItems, setOrderItems] = useState<any[]>([]);
  const [waiterCalls, setWaiterCalls] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [addons, setAddons] = useState<any[]>([]);

  const [deepthisMenu, setDeepthisMenu] = useState<DeepthiMenuItem[]>(
    DEFAULT_DEEPTHI_MENU,
  );
  const [joyboyMenu, setJoyboyMenu] = useState<JoyBoyMenuItem[]>(
    DEFAULT_JOYBOY_STATE.menu,
  );
  const [joyboyCategories, setJoyboyCategories] = useState<JoyBoyCategory[]>(
    DEFAULT_JOYBOY_CATEGORIES,
  );
  const [deepthisBills, setDeepthisBills] = useState<ExternalBillRecord[]>([]);
  const [joyboyBills, setJoyboyBills] = useState<ExternalBillRecord[]>([]);

  const [selectedTableNumber, setSelectedTableNumber] = useState<number | null>(
    null,
  );
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const [showPunchOrderModal, setShowPunchOrderModal] = useState(false);
  const [punchTable, setPunchTable] = useState<any | null>(null);
  const [punchCart, setPunchCart] = useState<PunchCartEntry[]>([]);
  const [punchCategory, setPunchCategory] = useState<string>('all');
  const [punchSearch, setPunchSearch] = useState('');
  const [punchNotes, setPunchNotes] = useState('');
  const [punchCustomerName, setPunchCustomerName] = useState('Walk-in Guest');
  const [punchCustomerPhone, setPunchCustomerPhone] = useState('');

  const [customizingPunchItem, setCustomizingPunchItem] = useState<any | null>(
    null,
  );
  const isWaiterModalOpen = Boolean(
    selectedTableNumber !== null || showPunchOrderModal || customizingPunchItem,
  );

  useEffect(() => {
    if (!isWaiterModalOpen) return;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
    };
  }, [isWaiterModalOpen]);
  const [selectedPunchAddonIds, setSelectedPunchAddonIds] = useState<string[]>(
    [],
  );
  const [selectedPunchVariant, setSelectedPunchVariant] = useState<any | null>(
    null,
  );

  const [liveClock, setLiveClock] = useState<{
    dateLabel: string;
    timeLabel: string;
  }>(() => getRealTimeStamp(new Date()));
  const deepthisBillsRef = useRef<ExternalBillRecord[]>([]);
  const joyboyBillsRef = useRef<ExternalBillRecord[]>([]);

  useEffect(() => {
    deepthisBillsRef.current = deepthisBills;
  }, [deepthisBills]);

  useEffect(() => {
    joyboyBillsRef.current = joyboyBills;
  }, [joyboyBills]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;

    const verifySession = async () => {
      try {
        const res = await fetch('/api/auth/login/verify', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });

        if (res.ok) {
          const data = await res.json();
          if (!active) return;
          if (
            data?.authenticated &&
            (data?.role === 'waiter' || data?.role === 'admin')
          ) {
            setStaffName(data.name || 'Floor Steward');
            setIsAuthenticated(true);
            setAuthChecking(false);
            return;
          }
        }
      } catch {
        // Server verification failed
      }

      if (!active) return;
      localStorage.removeItem('staff_name');
      document.cookie =
        'staff_role=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0;';
      document.cookie =
        'session_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0;';
      setIsAuthenticated(false);
      setAuthChecking(false);
      window.location.replace('/login?role=waiter');
    };

    void verifySession();
    try {
      const params = new URLSearchParams(window.location.search);
      const qBrand = params.get('brand');
      const qView = params.get('view');
      if (qBrand === 'simha' || qBrand === 'deepthis' || qBrand === 'joyboy') {
        setActiveBrand(qBrand);
        setLiveShopFilter(qBrand);
        if (qView === 'tables') {
          setActiveHeaderTab(qBrand);
        }
      }
    } catch {
      // Ignore query parsing issues
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const tick = () => setLiveClock(getRealTimeStamp(new Date()));
    tick();
    const interval = setInterval(tick, 60000);
    return () => clearInterval(interval);
  }, []);

  const syncExternalBrandData = useCallback(async () => {
    try {
      const [dpRes, jbRes] = await Promise.all([
        fetch('/api/deepthis/sync', { cache: 'no-store', credentials: 'same-origin' }),
        fetch('/api/joyboy/sync', { cache: 'no-store', credentials: 'same-origin' }),
      ]);

      if (dpRes.ok) {
        const dpData = (await dpRes.json()) as {
          menuItems?: DeepthiMenuItem[];
          runningBills?: ExternalBillRecord[];
        };
        if (Array.isArray(dpData.menuItems) && dpData.menuItems.length > 0) {
          setDeepthisMenu(dpData.menuItems.filter((m) => m.isAvailable !== false));
        }
        if (Array.isArray(dpData.runningBills)) {
          setDeepthisBills(dpData.runningBills.filter((b) => b.status === 'running'));
        }
      }

      if (jbRes.ok) {
        const jbData = (await jbRes.json()) as {
          store?: { menu?: JoyBoyMenuItem[]; categories?: JoyBoyCategory[] };
          runningBills?: ExternalBillRecord[];
        };
        if (
          Array.isArray(jbData.store?.categories) &&
          jbData.store.categories.length > 0
        ) {
          setJoyboyCategories(jbData.store.categories);
        }
        if (Array.isArray(jbData.store?.menu) && jbData.store.menu.length > 0) {
          setJoyboyMenu(jbData.store.menu.filter((m) => m.isAvailable !== false));
        }
        if (Array.isArray(jbData.runningBills)) {
          setJoyboyBills(jbData.runningBills.filter((b) => b.status === 'running'));
        }
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const loadFloorState = useCallback(async () => {
    try {
      const [tableResult, sessionResponse, callsResult] = await Promise.all([
        supabase.from('restaurant_tables').select('*').order('table_number'),
        fetch('/api/desk/sessions', { credentials: 'same-origin', cache: 'no-store' }),
        supabase
          .from('waiter_calls')
          .select('*')
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ]);

      if (tableResult.error) throw tableResult.error;
      if (callsResult.error) throw callsResult.error;
      const deskData = await sessionResponse.json().catch(() => ({}));
      if (!sessionResponse.ok || !deskData?.success) throw new Error(deskData?.error || 'Failed to load authorized waiter sessions.');
      const tbls = tableResult.data;
      const calls = callsResult.data;
      const sess = deskData.sessions;

      if (tbls && tbls.length > 0) setTables(tbls);
      if (calls) setWaiterCalls(calls);

      const activeSess = sess || [];
      setSessions(activeSess);

      setBatches(Array.isArray(deskData.batches) ? deskData.batches : []);
      setOrderItems(Array.isArray(deskData.items) ? deskData.items : []);
    } catch (err) {
      console.error('Waiter floor sync error:', err);
    }
  }, []);

  const loadMenuAndAddons = useCallback(async () => {
    try {
      const [{ data: cats }, { data: mItems }, { data: adns }] =
        await Promise.all([
          supabase
            .from('categories')
            .select('*')
            .order('sort_order', { ascending: true }),
          supabase
            .from('menu_items')
            .select('*')
            .eq('is_available', true)
            .order('id', { ascending: true }),
          supabase
            .from('menu_addons')
            .select('*')
            .eq('is_available', true)
            .order('id', { ascending: true }),
        ]);

      if (cats && cats.length > 0) setCategories(cats);
      if (mItems) setMenuItems(mItems);
      if (adns) setAddons(adns);
    } catch (err) {
      console.error('Menu fetch error:', err);
    }
  }, []);

  const loadWaiterData = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([
        syncExternalBrandData(),
        loadFloorState(),
        loadMenuAndAddons(),
      ]);
    } finally {
      setLoading(false);
    }
  }, [syncExternalBrandData, loadFloorState, loadMenuAndAddons]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadWaiterData();

    const refreshFloor = () => {
      void loadFloorState();
    };
    const refreshMenu = () => {
      void loadMenuAndAddons();
    };

    const unsubRealtime = subscribeCoalescedChannel('waiter-realtime-sync', [
      { table: 'table_sessions', onEvent: refreshFloor },
      { table: 'restaurant_tables', onEvent: refreshFloor },
      {
        table: 'order_batches',
        event: 'INSERT',
        onEvent: () => {
          triggerHaptic(25);
          playChimeTone();
          void loadFloorState();
        },
      },
      { table: 'order_batches', event: 'UPDATE', onEvent: refreshFloor },
      { table: 'order_items', onEvent: refreshFloor },
      {
        table: 'waiter_calls',
        event: 'INSERT',
        onEvent: () => {
          triggerHaptic(50);
          playChimeTone();
          void loadFloorState();
        },
      },
      { table: 'waiter_calls', event: 'UPDATE', onEvent: refreshFloor },
      { table: 'menu_items', onEvent: refreshMenu },
      { table: 'menu_addons', onEvent: refreshMenu },
      { table: 'categories', onEvent: refreshMenu },
    ]);

    const unsubShopRealtime = subscribeShopRealtimePing(
      ['deepthis', 'joyboy', 'shop-status', 'admin'],
      (target) => {
        if (target === 'admin') {
          void loadFloorState();
        } else {
          void syncExternalBrandData();
        }
      },
    );

    const channels: BroadcastChannel[] = [];
    for (const chName of [
      'vamc_tables_sync',
      'vamc_admin_sync',
      'vamc_mastermind_sync',
      'vamc_megamind_sync',
      DEEPTHIS_STORAGE_KEYS.CHANNEL_NAME,
      JOYBOY_CHANNEL,
    ]) {
      try {
        const bc = new BroadcastChannel(chName);
        bc.onmessage = (ev) => {
          void syncExternalBrandData();
          if (chName === 'vamc_tables_sync' || chName === 'vamc_admin_sync') {
            void loadFloorState();
          }
          if (ev?.data?.type === 'deepthi_new_order') {
            triggerHaptic(25);
            playChimeTone();
          }
        };
        channels.push(bc);
      } catch {
        // Ignore
      }
    }

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadFloorState();
        void syncExternalBrandData();
      }
    }, 6000);

    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadFloorState();
        void syncExternalBrandData();
      }
    };
    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);

    return () => {
      unsubRealtime();
      unsubShopRealtime();
      window.clearInterval(pollInterval);
      window.removeEventListener('focus', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      for (const bc of channels) {
        try {
          bc.close();
        } catch {
          // Ignore
        }
      }
    };
  }, [
    isAuthenticated,
    loadWaiterData,
    loadFloorState,
    loadMenuAndAddons,
    syncExternalBrandData,
    playChimeTone,
  ]);

  const handleLogout = async () => {
    try {
      const response = await fetch('/api/auth/login/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Logout could not be verified.');
      localStorage.removeItem('staff_name');
      localStorage.removeItem('vamc_waiters_roster');
      window.location.replace('/login?role=waiter');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Logout failed. Please retry.');
    }
  };

  const isTableFullByQr = useCallback(
    (tbl: any): boolean => {
      const tNum = Number(tbl?.table_number ?? 0);
      const tName = getTableNameOnly(tbl).toLowerCase();
      const statusStr = String(tbl?.status || '').toLowerCase();

      const hasSimhaSession = sessions.some(
        (s) => Number(s.table_number) === tNum && s.status === 'active',
      );
      const hasDeepthisRunning = deepthisBills.some(
        (b) =>
          b.status === 'running' &&
          String(b.tableName || '').trim().toLowerCase() === tName,
      );
      const hasJoyboyRunning = joyboyBills.some(
        (b) =>
          b.status === 'running' &&
          String(b.tableName || '').trim().toLowerCase() === tName,
      );

      return (
        hasSimhaSession ||
        hasDeepthisRunning ||
        hasJoyboyRunning ||
        (statusStr === 'occupied' &&
          !sessions.some(
            (s) =>
              Number(s.table_number) === tNum && s.status === 'billing_pending',
          ))
      );
    },
    [sessions, deepthisBills, joyboyBills],
  );

  // Confirm per-shop table code & route to respective admin
  const handleConfirmShopCode = async (
    brand: BrandTab,
    code: string,
    tbl: any,
    batchOrBillId: string,
  ) => {
    const lockKey = `${brand}-${batchOrBillId}`;
    if (actionLockRef.current.has(lockKey)) return;
    actionLockRef.current.add(lockKey);
    setActionLoadingId(lockKey);
    triggerHaptic(25);

    const stamp = getRealTimeStamp(new Date());
    const targetAdmin = getTargetAdminForBrand(brand);

    try {
      const expectedName = getTableNameOnly(tbl).toLowerCase();
      const expectedNum = Number(tbl?.table_number ?? 0);

      if (brand === 'simha') {
        const targetBatch = batches.find(
          (b) => String(b.id) === String(batchOrBillId),
        );
        if (targetBatch && Number(targetBatch.table_number) !== expectedNum) {
          showToast('Table mismatch blocked for security.');
          return;
        }
        const confirmRes = await fetch('/api/waiter/actions', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'confirm_simha_batch',
            batch_id: batchOrBillId,
            table_number: expectedNum,
          }),
        });
        const confirmJson = await confirmRes.json().catch(() => ({}));
        if (!confirmRes.ok || !confirmJson?.success) {
          throw new Error(confirmJson?.error || 'Failed to confirm order.');
        }

        try {
          const bc = new BroadcastChannel('vamc_admin_sync');
          bc.postMessage({
            type: 'simha_order_confirmed',
            routedTo: 'Admin',
            tableName: getTableNameOnly(tbl),
            tableNumber: expectedNum,
            code,
            orderedAt: stamp.iso,
          });
          bc.close();
        } catch {
          // Ignore
        }

        appendAudit('simha', tbl, `Confirmed code #${code} -> ${targetAdmin}`);
        emitShopRealtimePing('admin');
        showToast(`Confirmed #${code} for ${targetAdmin} (${stamp.timeLabel})`);
        await loadFloorState();
      } else if (brand === 'deepthis') {
        const prevDpBills = deepthisBillsRef.current;
        const dpConfirmRes = await fetch('/api/deepthis/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'verify_waiter_order',
            billId: batchOrBillId,
            serveCode: code,
            verifiedBy: staffName,
          }),
        });
        const dpPayload = await dpConfirmRes.json().catch(() => ({}));
        if (!dpConfirmRes.ok) {
          deepthisBillsRef.current = prevDpBills;
          setDeepthisBills(prevDpBills);
          throw new Error(
            dpPayload?.error || 'Failed to confirm Deepthi order on server.',
          );
        }
        const nextBills: ExternalBillRecord[] = Array.isArray(
          dpPayload?.runningBills,
        )
          ? (dpPayload.runningBills as ExternalBillRecord[]).filter(
              (b) => b.status === 'running',
            )
          : prevDpBills.map((b) =>
              b.billId === batchOrBillId
                ? {
                    ...b,
                    served: true,
                    routedTo: 'Mastermind' as const,
                    verifiedByWaiter: staffName,
                    verifiedAt: stamp.iso,
                    dateStr: stamp.dateLabel,
                    time: stamp.timeLabel,
                  }
                : b,
            );
        deepthisBillsRef.current = nextBills;
        setDeepthisBills(nextBills);
        emitShopRealtimePing('deepthis');
        emitShopRealtimePing('admin');
        void syncExternalBrandData();

        for (const chName of [
          DEEPTHIS_STORAGE_KEYS.CHANNEL_NAME,
          'vamc_mastermind_sync',
        ]) {
          try {
            const bc = new BroadcastChannel(chName);
            bc.postMessage({
              type: 'deepthi_running_bills_sync',
              routedTo: 'Mastermind',
              runningBills: nextBills,
              orderedAt: stamp.iso,
            });
            bc.close();
          } catch {
            // Ignore
          }
        }

        appendAudit(
          'deepthis',
          tbl,
          `Confirmed code ${code} -> ${targetAdmin}`,
        );
        showToast(
          `Confirmed ${code} for ${targetAdmin} (${stamp.timeLabel})`,
        );
      } else if (brand === 'joyboy') {
        const prevJbBills = joyboyBillsRef.current;
        const jbConfirmRes = await fetch('/api/joyboy/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'verify_waiter_order',
            billId: batchOrBillId,
            serveCode: code,
            verifiedBy: staffName,
          }),
        });
        const jbPayload = await jbConfirmRes.json().catch(() => ({}));
        if (!jbConfirmRes.ok) {
          joyboyBillsRef.current = prevJbBills;
          setJoyboyBills(prevJbBills);
          throw new Error(
            jbPayload?.error || 'Failed to confirm JoyBoy order on server.',
          );
        }
        const nextBills: ExternalBillRecord[] = Array.isArray(
          jbPayload?.runningBills,
        )
          ? (jbPayload.runningBills as ExternalBillRecord[]).filter(
              (b) => b.status === 'running',
            )
          : prevJbBills.map((b) =>
              b.billId === batchOrBillId
                ? {
                    ...b,
                    served: true,
                    routedTo: 'Megamind' as const,
                    dateStr: stamp.dateLabel,
                    time: stamp.timeLabel,
                  }
                : b,
            );
        joyboyBillsRef.current = nextBills;
        setJoyboyBills(nextBills);
        emitShopRealtimePing('joyboy');
        emitShopRealtimePing('admin');
        void syncExternalBrandData();

        for (const chName of [JOYBOY_CHANNEL, 'vamc_megamind_sync']) {
          try {
            const bc = new BroadcastChannel(chName);
            bc.postMessage({
              type: 'running_bills_sync',
              routedTo: 'Megamind',
              runningBills: nextBills,
              orderedAt: stamp.iso,
            });
            bc.close();
          } catch {
            // Ignore
          }
        }

        appendAudit('joyboy', tbl, `Confirmed code ${code} -> ${targetAdmin}`);
        showToast(
          `Confirmed ${code} for ${targetAdmin} (${stamp.timeLabel})`,
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Unable to confirm code');
    } finally {
      actionLockRef.current.delete(lockKey);
      setActionLoadingId((prev) => (prev === lockKey ? null : prev));
    }
  };

  const handleModifyQuantity = async (
    orderItemId: number | string,
    currentQty: number,
    delta: number,
    sessionId: string,
  ) => {
    if (loading) return;
    const nextQty = currentQty + delta;
    if (nextQty <= 0) {
      return showToast('Use the trash icon to remove a dish completely.');
    }
    try {
      setLoading(true);
      const res = await fetch('/api/waiter/actions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'modify_quantity',
          order_item_id: orderItemId,
          session_id: sessionId,
          quantity: nextQty,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Quantity update failed');
      }
      await loadFloorState();
      emitShopRealtimePing('admin');
    } catch (err: any) {
      showToast(err?.message || 'Quantity update failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelDish = async (
    orderItemId: number | string,
    dishName: string,
    sessionId: string,
  ) => {
    if (loading) return;
    if (!confirm(`Remove "${dishName}" from order?`)) return;
    try {
      setLoading(true);
      const res = await fetch('/api/waiter/actions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cancel_item',
          order_item_id: orderItemId,
          session_id: sessionId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Remove failed');
      }
      await loadFloorState();
      emitShopRealtimePing('admin');
      showToast(`Removed ${dishName}`);
    } catch (err: any) {
      showToast(err?.message || 'Remove failed');
    } finally {
      setLoading(false);
    }
  };

  const handleMarkItemServed = async (itemId: number | string) => {
    const lockKey = `serve-item-${itemId}`;
    if (actionLockRef.current.has(lockKey)) return;
    actionLockRef.current.add(lockKey);
    triggerHaptic(15);
    try {
      const res = await fetch('/api/waiter/actions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_item_served',
          order_item_id: itemId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to mark served');
      }
      setOrderItems((prev) =>
        prev.map((oi) =>
          oi.id === itemId ? { ...oi, item_status: 'served' } : oi,
        ),
      );
      emitShopRealtimePing('admin');
    } catch (err: any) {
      showToast(err?.message || 'Failed to mark served');
    } finally {
      actionLockRef.current.delete(lockKey);
    }
  };

  const handleDismissWaiterCall = async (callId: number | string) => {
    const lockKey = `call-${callId}`;
    if (actionLockRef.current.has(lockKey)) return;
    actionLockRef.current.add(lockKey);
    triggerHaptic(20);
    try {
      const res = await fetch('/api/waiter/actions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'dismiss_waiter_call',
          call_id: callId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Unable to close call');
      }
      setWaiterCalls((prev) => prev.filter((c) => c.id !== callId));
      emitShopRealtimePing('admin');
    } catch {
      showToast('Unable to close call');
    } finally {
      actionLockRef.current.delete(lockKey);
    }
  };

  const getScopedPunchAddons = useCallback(
    (dish: any, brand: BrandTab): any[] => {
      if (!dish) return [];

      if (brand === 'joyboy') {
        return getJoyBoyAddonsForItem(dish)
          .filter((opt) => opt.price > 0)
          .map((opt) => ({
            id: opt.label,
            name: opt.label,
            price: opt.price,
            category: dish.category || 'joyboy',
          }));
      }

      if (brand === 'deepthis') {
        return [];
      }

      if (!dish.has_addons) return [];

      const explicitIds = Array.isArray(dish.addon_ids)
        ? dish.addon_ids.map(Number).filter((n: number) => Number.isFinite(n))
        : [];
      const dishCat = categories.find(
        (c) => Number(c.id) === Number(dish.category_id),
      );
      const dishCatStr = `${dishCat?.category_type || ''} ${dishCat?.name_en || ''} ${
        dishCat?.name || ''
      }`.toLowerCase();
      const isDryFruitDish =
        dish.is_retail_item ||
        dishCatStr.includes('dry') ||
        dishCatStr.includes('nut') ||
        dishCatStr.includes('spice');

      return addons.filter((a) => {
        const addonNameLower = String(a.name || '').toLowerCase();
        const addonCatLower = String(a.category || '').toLowerCase();
        if (
          addonNameLower.includes('ghee') ||
          addonNameLower.includes('burger') ||
          addonNameLower.includes('pulao') ||
          addonNameLower.includes('biryani')
        ) {
          return false;
        }
        if (explicitIds.length > 0) {
          return explicitIds.includes(Number(a.id));
        }
        if (!addonCatLower || addonCatLower === 'all' || addonCatLower === 'general') {
          return !isDryFruitDish;
        }
        if (isDryFruitDish) {
          return addonCatLower.includes('dry') || addonCatLower.includes('nut');
        }
        return !addonCatLower.includes('pulao') && !addonCatLower.includes('joyboy');
      });
    },
    [addons, categories],
  );

  const addPunchCartItem = (
    dish: any,
    chosenAddons: any[] = [],
    chosenVariant: any = null,
  ) => {
    triggerHaptic(15);
    const sortedAddonIds = chosenAddons
      .map((a) => String(a.id))
      .sort()
      .join(',');
    const variantKey = chosenVariant?.size || 'std';
    const key = `${dish.id}-${variantKey}-${sortedAddonIds}`;

    setPunchCart((prev) => {
      const existing = prev.find((e) => e.key === key);
      if (existing) {
        return prev.map((e) =>
          e.key === key ? { ...e, quantity: e.quantity + 1 } : e,
        );
      }
      return [
        ...prev,
        {
          key,
          menuItem: dish,
          quantity: 1,
          selectedAddons: chosenAddons,
          selectedWeightVariant: chosenVariant,
        },
      ];
    });
  };

  const updatePunchCartQty = (key: string, delta: number) => {
    triggerHaptic(10);
    setPunchCart((prev) =>
      prev
        .map((e) =>
          e.key === key ? { ...e, quantity: e.quantity + delta } : e,
        )
        .filter((e) => e.quantity > 0),
    );
  };

  const handlePunchTileClick = (dish: any) => {
    const applicableAddons = getScopedPunchAddons(dish, activeBrand);
    const hasVariants =
      activeBrand === 'simha' &&
      dish.is_retail_item &&
      Array.isArray(dish.weight_variants) &&
      dish.weight_variants.length > 0;

    if (applicableAddons.length > 0 || hasVariants) {
      setCustomizingPunchItem(dish);
      setSelectedPunchAddonIds([]);
      setSelectedPunchVariant(hasVariants ? dish.weight_variants[0] : null);
    } else {
      addPunchCartItem(dish, [], null);
    }
  };

  const confirmPunchCustomization = () => {
    if (!customizingPunchItem) return;
    const applicableAddons = getScopedPunchAddons(
      customizingPunchItem,
      activeBrand,
    );
    const chosenAddons = applicableAddons.filter((a) =>
      selectedPunchAddonIds.includes(String(a.id)),
    );
    addPunchCartItem(customizingPunchItem, chosenAddons, selectedPunchVariant);
    setCustomizingPunchItem(null);
    setSelectedPunchAddonIds([]);
    setSelectedPunchVariant(null);
  };

  const punchCartTotal = useMemo(() => {
    const raw = punchCart.reduce((sum, entry) => {
      const rawBase = Number(
        entry.selectedWeightVariant
          ? (entry.selectedWeightVariant.price ?? 0)
          : getDishPrice(entry.menuItem),
      );
      const basePr = activeBrand === 'joyboy' ? toRoundFigure(rawBase) : rawBase;
      const addonsPr = entry.selectedAddons.reduce(
        (aSum, a) => aSum + Number(a.price ?? 0),
        0,
      );
      return sum + (basePr + addonsPr) * Number(entry.quantity ?? 1);
    }, 0);
    return activeBrand === 'joyboy' ? toRoundFigure(raw) : raw;
  }, [punchCart, activeBrand]);

  // Push order to brand-specific admin: Deepthis -> Mastermind, JoyBoy -> Megamind, Simha -> Admin
  const handlePunchOrderSubmit = async () => {
    if (!punchTable || loading) return;
    if (isTableFullByQr(punchTable)) {
      return showToast(
        `${getTableDisplayLabel(punchTable)} is FULL — Push disabled.`,
      );
    }
    if (punchCart.length === 0) {
      return showToast('Select at least 1 dish first.');
    }

    const submitKey = `punch-submit-${punchTable.table_number}`;
    if (actionLockRef.current.has(submitKey)) return;
    actionLockRef.current.add(submitKey);
    setLoading(true);
    triggerHaptic(35);

    const stamp = getRealTimeStamp(new Date());
    const targetAdmin = getTargetAdminForBrand(activeBrand);

    try {
      const tNum = Number(punchTable.table_number);
      const tName = getTableNameOnly(punchTable);

      if (activeBrand === 'deepthis') {
        const summary = punchCart
          .map((e) => {
            const notes = [
              e.selectedAddons.map((a) => a.name).join(', '),
              punchNotes.trim(),
            ]
              .filter(Boolean)
              .join(' • ');
            return `${e.quantity}x ${getDishTitle(e.menuItem)}${
              notes ? ` (${notes})` : ''
            }`;
          })
          .join(', ');

        const newDpBill: ExternalBillRecord = {
          billId: `DP-${getRandomFourDigits()}`,
          serveCode: `SRV-${getRandomFourDigits()}`,
          guestName: punchCustomerName.trim() || 'Walk-in Guest',
          guestPhone: punchCustomerPhone.trim() || undefined,
          tableName: tName,
          itemsSummary: summary,
          total: punchCartTotal,
          time: stamp.timeLabel,
          dateStr: stamp.dateLabel,
          createdAt: stamp.iso,
          routedTo: 'Mastermind',
          status: 'running',
          served: true,
        };

        const prevDpBills = deepthisBillsRef.current;
        const nextDpBills = [newDpBill, ...prevDpBills];
        deepthisBillsRef.current = nextDpBills;
        setDeepthisBills(nextDpBills);
        const dpSyncRes = await fetch('/api/deepthis/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'bills_update',
            runningBills: nextDpBills,
          }),
        });
        if (!dpSyncRes.ok) {
          deepthisBillsRef.current = prevDpBills;
          setDeepthisBills(prevDpBills);
          const errBody = await dpSyncRes.json().catch(() => ({}));
          throw new Error(
            errBody?.error || 'Failed to sync Deepthi order to server.',
          );
        }
        emitShopRealtimePing('deepthis');
        emitShopRealtimePing('admin');
        void syncExternalBrandData();

        for (const chName of [
          DEEPTHIS_STORAGE_KEYS.CHANNEL_NAME,
          'vamc_mastermind_sync',
        ]) {
          try {
            const bc = new BroadcastChannel(chName);
            bc.postMessage({
              type: 'deepthi_new_order',
              routedTo: 'Mastermind',
              order: newDpBill,
              runningBills: nextDpBills,
              orderedAt: stamp.iso,
            });
            bc.close();
          } catch {
            // Ignore
          }
        }

        appendAudit(
          'deepthis',
          punchTable,
          `Pushed ${punchCart.length} item(s) -> ${targetAdmin}`,
        );
        setPunchCart([]);
        setPunchNotes('');
        setShowPunchOrderModal(false);
        showToast(
          `Sent to ${targetAdmin} • ${getTableDisplayLabel(punchTable)} (${stamp.timeLabel})`,
        );
        return;
      }

      if (activeBrand === 'joyboy') {
        const summary = punchCart
          .map((e) => {
            const notes = [
              e.selectedAddons.map((a) => a.name).join(' • '),
              punchNotes.trim(),
            ]
              .filter(Boolean)
              .join(' • ');
            return `${e.quantity}x ${getDishTitle(e.menuItem)}${
              notes ? ` (${notes})` : ''
            }`;
          })
          .join(', ');

        const newJbBill: ExternalBillRecord = {
          billId: `JB-${getRandomFourDigits()}`,
          serveCode: `SRV-${getRandomFourDigits()}`,
          guestName: punchCustomerName.trim() || 'Walk-in Guest',
          guestPhone: punchCustomerPhone.trim() || undefined,
          tableName: tName,
          itemsSummary: summary,
          total: punchCartTotal,
          time: stamp.timeLabel,
          dateStr: stamp.dateLabel,
          createdAt: stamp.iso,
          routedTo: 'Megamind',
          status: 'running',
          served: true,
        };

        const prevJbBills = joyboyBillsRef.current;
        const nextJbBills = [newJbBill, ...prevJbBills];
        joyboyBillsRef.current = nextJbBills;
        setJoyboyBills(nextJbBills);
        const jbSyncRes = await fetch('/api/joyboy/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'place_order',
            bill: {
              billId: newJbBill.billId,
              serveCode: newJbBill.serveCode,
              guestName: newJbBill.guestName || 'Walk-in Guest',
              guestPhone: newJbBill.guestPhone,
              tableName: newJbBill.tableName,
              itemsSummary: newJbBill.itemsSummary,
              total: newJbBill.total,
              time: newJbBill.time,
              status: 'running',
              served: true,
            },
            order: {
              orderId: newJbBill.billId,
              guestName: newJbBill.guestPhone
                ? `${newJbBill.guestName || 'Walk-in Guest'} (+91 ${newJbBill.guestPhone})`
                : newJbBill.guestName || 'Walk-in Guest',
              tableOrMode: newJbBill.tableName,
              itemsSummary: `[Code ${newJbBill.serveCode}] ${newJbBill.itemsSummary}`,
              total: newJbBill.total,
              time: newJbBill.time,
              status: 'served',
            },
          }),
        });
        if (!jbSyncRes.ok) {
          joyboyBillsRef.current = prevJbBills;
          setJoyboyBills(prevJbBills);
          const errBody = await jbSyncRes.json().catch(() => ({}));
          throw new Error(errBody?.error || 'Failed to sync JoyBoy order.');
        }
        emitShopRealtimePing('joyboy');
        void syncExternalBrandData();

        for (const chName of [JOYBOY_CHANNEL, 'vamc_megamind_sync']) {
          try {
            const bc = new BroadcastChannel(chName);
            bc.postMessage({
              type: 'joyboy_new_order',
              routedTo: 'Megamind',
              order: newJbBill,
              runningBills: nextJbBills,
              orderedAt: stamp.iso,
            });
            bc.close();
          } catch {
            // Ignore
          }
        }

        appendAudit(
          'joyboy',
          punchTable,
          `Pushed ${punchCart.length} item(s) -> ${targetAdmin}`,
        );
        setPunchCart([]);
        setPunchNotes('');
        setShowPunchOrderModal(false);
        showToast(
          `Sent to ${targetAdmin} • ${getTableDisplayLabel(punchTable)} (${stamp.timeLabel})`,
        );
        return;
      }

      const existingSession = sessions.find(
        (s) =>
          Number(s.table_number) === Number(punchTable.table_number) &&
          s.status === 'active',
      );

      const res = await fetch('/api/orders', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          table_number: tNum,
          session_id: existingSession?.id ?? null,
          source: 'waiter',
          customer_name: punchCustomerName.trim() || 'Walk-in Guest',
          customer_phone: punchCustomerPhone.trim() || null,
          items: punchCart.map((entry) => {
            const addonNames = entry.selectedAddons
              .map((a) => a.name)
              .join(', ');
            const variantLabel = entry.selectedWeightVariant?.size
              ? `[${entry.selectedWeightVariant.size}]`
              : '';
            const combinedNotes = [
              variantLabel,
              addonNames ? `+ ${addonNames}` : '',
              punchNotes.trim(),
              `${stamp.dateLabel} ${stamp.timeLabel}`,
            ]
              .filter(Boolean)
              .join(' · ');

            return {
              menu_item_id: String(entry.menuItem.id),
              quantity: entry.quantity,
              cooking_notes: combinedNotes || null,
              selected_weight_variant: entry.selectedWeightVariant?.size
                ? { size: String(entry.selectedWeightVariant.size) }
                : null,
              selected_addons: entry.selectedAddons.map((a) => ({
                name: String(a.name),
              })),
            };
          }),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to punch order.');
      }

      try {
        const bc = new BroadcastChannel('vamc_admin_sync');
        bc.postMessage({
          type: 'simha_new_order',
          routedTo: 'Admin',
          tableName: tName,
          tableNumber: tNum,
          orderedAt: stamp.iso,
        });
        bc.close();
      } catch {
        // Ignore
      }

      appendAudit(
        'simha',
        punchTable,
        `Punched ${punchCart.length} item(s) -> ${targetAdmin}`,
      );
      setPunchCart([]);
      setPunchNotes('');
      setShowPunchOrderModal(false);
      await loadFloorState();
      emitShopRealtimePing('admin');
      showToast(
        `Sent to ${targetAdmin} • ${getTableDisplayLabel(punchTable)} (${stamp.timeLabel})`,
      );
    } catch (err: any) {
      showToast(err?.message || 'Punch failed');
    } finally {
      actionLockRef.current.delete(submitKey);
      setLoading(false);
    }
  };

  const itemsByBatch = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const oi of orderItems) {
      if (oi.item_status === 'cancelled') continue;
      if (!map[oi.batch_id]) map[oi.batch_id] = [];
      map[oi.batch_id].push(oi);
    }
    return map;
  }, [orderItems]);

  const selectedTableLive = useMemo(() => {
    if (selectedTableNumber === null) return null;
    const tbl = tables.find(
      (t) => Number(t.table_number) === Number(selectedTableNumber),
    );
    if (!tbl) return null;
    const tableSessions = sessions.filter(
      (s) =>
        Number(s.table_number) === Number(selectedTableNumber) &&
        (s.status === 'active' || s.status === 'billing_pending') &&
        s.payment_status !== 'paid',
    );
    if (tableSessions.length === 0) return null;
    const activeSession =
      (selectedSessionId
        ? tableSessions.find(
            (s) => String(s.id) === String(selectedSessionId),
          )
        : null) ||
      tableSessions.find((s) => s.status === 'active') ||
      tableSessions[0];
    if (!activeSession) return null;
    const tableBatches = batches.filter(
      (b) =>
        Number(b.table_number) === Number(selectedTableNumber) &&
        String(b.session_id) === String(activeSession.id),
    );
    return { ...tbl, activeSession, tableSessions, tableBatches };
  }, [selectedTableNumber, selectedSessionId, tables, sessions, batches]);

  const activePunchCatalog = useMemo(() => {
    if (activeBrand === 'deepthis') return deepthisMenu;
    if (activeBrand === 'joyboy') return joyboyMenu;
    return menuItems;
  }, [activeBrand, deepthisMenu, joyboyMenu, menuItems]);

  const punchFilterTabs = useMemo(() => {
    if (activeBrand === 'deepthis') {
      return [
        { id: 'all', label: `All (${deepthisMenu.length})` },
        ...DEFAULT_DEEPTHI_CATEGORIES.map((c) => ({
          id: c.id,
          label: c.name,
        })),
      ];
    }
    if (activeBrand === 'joyboy') {
      return [
        { id: 'all', label: `All (${joyboyMenu.length})` },
        ...joyboyCategories.map((c) => ({ id: c.id, label: c.label })),
      ];
    }
    return [
      { id: 'all', label: `All (${menuItems.length})` },
      ...categories.map((c) => ({
        id: String(c.id),
        label: String(c.name_en || c.name),
      })),
    ];
  }, [
    activeBrand,
    deepthisMenu.length,
    joyboyCategories,
    joyboyMenu.length,
    menuItems.length,
    categories,
  ]);

  const filteredPunchMenuItems = useMemo(() => {
    const cleanQuery = punchSearch.trim().toLowerCase();
    return activePunchCatalog.filter((m: any) => {
      const title = getDishTitle(m).toLowerCase();
      if (cleanQuery) {
        return title.includes(cleanQuery);
      }
      if (punchCategory === 'all') return true;

      if (activeBrand === 'deepthis') {
        const catStr = String(
          m.categoryId || m.category_id || m.category || '',
        ).toLowerCase();
        return catStr === punchCategory.toLowerCase();
      }
      if (activeBrand === 'joyboy') {
        return (
          String(m.category || '').toLowerCase() ===
          punchCategory.toLowerCase()
        );
      }
      return String(m.category_id) === String(punchCategory);
    });
  }, [activePunchCatalog, punchSearch, punchCategory, activeBrand]);

  const liveSimhaBatches = useMemo(() => {
    return batches
      .map((batch) => {
        const sess = sessions.find(
          (s) =>
            String(s.id) === String(batch.session_id) &&
            (s.status === 'active' || s.status === 'billing_pending') &&
            s.payment_status !== 'paid',
        );
        if (!sess) return null;
        const tbl = tables.find(
          (t) => Number(t.table_number) === Number(batch.table_number),
        );
        const batchItems = itemsByBatch[batch.id] || [];
        return {
          batch,
          session: sess,
          table: tbl,
          items: batchItems,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .sort((a, b) => {
        const aPending = a.batch.status === 'pending_waiter' ? 0 : 1;
        const bPending = b.batch.status === 'pending_waiter' ? 0 : 1;
        if (aPending !== bPending) return aPending - bPending;
        return (
          new Date(b.batch.created_at || 0).getTime() -
          new Date(a.batch.created_at || 0).getTime()
        );
      });
  }, [batches, sessions, tables, itemsByBatch]);

  const totalLiveOrdersCount =
    liveSimhaBatches.length + deepthisBills.length + joyboyBills.length;

  if (authChecking || !isAuthenticated) {
    return (
      <div className="waiter-dark-glass min-h-[100dvh] flex flex-col items-center justify-center space-y-4 relative overflow-hidden">
        <div className="glass-bg" aria-hidden="true" />
        <div className="glass relative z-10 p-6 rounded-3xl flex flex-col items-center gap-3">
          <ShieldCheck className="w-10 h-10 text-white/75" aria-hidden="true" />
          <span className="text-white text-xs tracking-widest uppercase font-bold">
            Verifying Waiter Session...
          </span>
        </div>
      </div>
    );
  }

  const currentTargetAdmin = getTargetAdminForBrand(activeBrand);

  return (
    <MotionConfig reducedMotion="user">
      <style>{DARK_ABSTRACT_GLASS_CSS}</style>
      <div
        data-portal="waiter"
        data-glass="dark"
        className="waiter-dark-glass min-h-[100dvh] w-full text-[#f4f6fb] font-sans pb-[calc(5.5rem+env(safe-area-inset-bottom))] relative overflow-x-clip antialiased"
      >
        <div className="glass-bg" aria-hidden />

        <style jsx global>{`
          .linen-sage-scroll::-webkit-scrollbar {
            width: 6px;
            height: 6px;
          }
          .linen-sage-scroll::-webkit-scrollbar-track {
            background: rgba(255, 255, 255, 0.04);
            border-radius: 9999px;
          }
          .linen-sage-scroll::-webkit-scrollbar-thumb {
            background: rgba(255, 255, 255, 0.22);
            border-radius: 9999px;
          }
          .linen-sage-scroll::-webkit-scrollbar-thumb:hover {
            background: rgba(255, 255, 255, 0.36);
          }
          @media (max-width: 639px) {
            .waiter-dark-glass button { min-height: 40px; }
          }
        `}</style>

        <AnimatePresence>
          {toastMsg && (
            <motion.div
              key={toastMsg}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.96 }}
              transition={liquidSpring}
              className="glass fixed top-20 inset-x-4 max-w-md mx-auto z-[80] px-4 py-3 rounded-full text-xs font-bold flex items-center gap-2 will-change-transform"
            >
              <CheckCircle2 className="w-4 h-4 glass-accent-text shrink-0" />
              <span className="truncate">{toastMsg}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Header with Liquid Brand Tabs: Simha (Admin) | Deepthis (Mastermind) | JoyBoy (Megamind) */}
        <header className="glass-nav sticky top-0 z-40 px-3 sm:px-6 pt-[max(0.65rem,env(safe-area-inset-top))] pb-2.5 sm:py-3 space-y-2.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 glass-accent-text shrink-0" />
                <h1 className="text-[11px] sm:text-sm font-black tracking-wide uppercase truncate">
                  {activeHeaderTab === 'live_orders'
                    ? 'WAITER FLOOR • LIVE ORDERS'
                    : `WAITER FLOOR • ${currentTargetAdmin}`}
                </h1>
              </div>
              <WaiterLiveClock staffName={staffName} />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <motion.button
                type="button"
                disabled={loading}
                aria-busy={loading}
                aria-label="Refresh waiter floor"
                whileTap={{ scale: 0.94 }}
                transition={smoothCardSpring}
                onClick={() => void loadWaiterData()}
                className="glass-btn min-h-11 min-w-11 p-0 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title="Refresh"
              >
                <RefreshCw
                  className="w-4 h-4"
                />
              </motion.button>

              <motion.button
                type="button"
                aria-label="Logout"
                whileTap={{ scale: 0.94 }}
                transition={smoothCardSpring}
                onClick={() => void handleLogout()}
                className="glass-btn min-h-11 min-w-11 p-0 rounded-full text-rose-300 flex items-center justify-center cursor-pointer"
                title="Logout"
              >
                <LogOut className="w-4 h-4" />
              </motion.button>
            </div>
          </div>

          {/* Liquid Header Tabs — Live Orders FIRST */}
          <div
            role="tablist"
            aria-label="Waiter portal views"
            className="glass max-w-7xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-[24px] sm:rounded-full relative"
          >
            {(
              [
                {
                  id: 'live_orders',
                  label: 'Live Orders',
                  count: totalLiveOrdersCount,
                },
                { id: 'simha', label: 'Simha' },
                { id: 'deepthis', label: 'Deepthis' },
                { id: 'joyboy', label: 'JoyBoy' },
              ] as ReadonlyArray<{
                id: WaiterHeaderTab;
                label: string;
                count?: number;
              }>
            ).map((tab) => {
              const active = activeHeaderTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    triggerHaptic(12);
                    setActiveHeaderTab(tab.id);
                    if (tab.id !== 'live_orders') {
                      if (tab.id !== activeBrand) {
                        setPunchCart([]);
                        setPunchNotes('');
                        setCustomizingPunchItem(null);
                      }
                      setActiveBrand(tab.id);
                    }
                  }}
                  className={`relative z-10 min-h-11 px-2 sm:px-3 py-1.5 rounded-full text-[10px] sm:text-xs font-black uppercase leading-tight tracking-tight sm:tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1 min-w-0 ${
                    active
                      ? 'text-[#06070a]'
                      : 'glass-muted hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="waiter-liquid-pill"
                      transition={liquidSpring}
                      className="absolute inset-0 rounded-full bg-gradient-to-r from-[#f4f7fd] to-[#c9d3e8] shadow-sm -z-10"
                    />
                  )}
                  <span
                    className={`truncate ${
                      tab.id === 'joyboy'
                        ? 'font-joyboy tracking-tight'
                        : tab.id === 'deepthis'
                        ? 'font-deepthis tracking-wide'
                        : tab.id === 'simha'
                        ? 'font-simha tracking-wide'
                        : 'tracking-tight sm:tracking-wide'
                    }`}
                  >
                    {tab.label}
                  </span>
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-black tabular-nums shrink-0 ${
                        active
                          ? 'bg-[#06070a] text-white'
                          : 'bg-white/20 text-white'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </header>

        {waiterCalls.length > 0 && (
          <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-3 space-y-2">
            {waiterCalls.map((call) => {
              const matchingTable = tables.find(
                (t) => Number(t.table_number) === Number(call.table_number),
              );
              const tLabel = matchingTable
                ? getTableDisplayLabel(matchingTable)
                : `Table #${call.table_number}`;
              const isWater = call.call_type === 'water';

              return (
                <div
                  key={call.id}
                  className="glass-card p-3 sm:p-3.5 rounded-[22px] sm:rounded-[26px] flex items-center justify-between gap-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Bell className="w-4 h-4 glass-accent-text shrink-0" />
                    <div className="min-w-0">
                      <strong className="block truncate">
                        {tLabel}
                      </strong>
                      <span className="text-[11px] glass-muted">
                        {isWater ? 'Water request' : 'Steward call'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDismissWaiterCall(call.id)}
                  className="glass-btn min-h-11 px-4 rounded-full font-black uppercase text-[10px] cursor-pointer shrink-0"
                  >
                    Done ✓
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <main className="relative z-10 max-w-7xl mx-auto px-3 sm:px-6 pt-3.5 sm:pt-4 space-y-5 sm:space-y-6">
          <AnimatePresence mode="wait" initial={false}>
            {activeHeaderTab === 'live_orders' ? (
              <motion.section
                key="waiter-live-orders-view"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                transition={smoothCardSpring}
                className="space-y-4 will-change-transform"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <h2 className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
                    <Radio className="w-4 h-4 glass-accent-text shrink-0" />
                    <span>
                      Live QR &amp; Floor Orders ({totalLiveOrdersCount})
                    </span>
                  </h2>

                  <div className="glass glass-nav-pill w-full sm:w-auto max-w-full grid grid-cols-2 sm:flex items-center gap-1 p-1 rounded-[22px] sm:rounded-full">
                    {(
                      [
                        { id: 'all', label: `All (${totalLiveOrdersCount})` },
                        { id: 'simha', label: `Simha (${liveSimhaBatches.length})` },
                        { id: 'deepthis', label: `Deepthis (${deepthisBills.length})` },
                        { id: 'joyboy', label: `JoyBoy (${joyboyBills.length})` },
                      ] as const
                    ).map((chip) => {
                      const activeChip = liveShopFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => setLiveShopFilter(chip.id)}
                          className={`w-full sm:w-auto min-w-0 px-3 sm:px-3.5 py-1.5 rounded-full text-[10px] sm:text-[11px] font-black uppercase cursor-pointer transition-colors min-h-10 whitespace-nowrap ${
                            activeChip
                              ? 'glass-btn-primary'
                              : 'glass-muted hover:text-white'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {totalLiveOrdersCount === 0 ? (
                  <div className="glass-card p-8 rounded-[28px] text-center space-y-1 text-xs">
                    <p className="font-black text-sm">No Live Orders Right Now</p>
                    <p className="glass-muted">
                      Direct QR orders from Simha, Deepthi&apos;s, and JoyBoy appear here immediately with verification codes.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                    {(liveShopFilter === 'all' || liveShopFilter === 'simha') &&
                      liveSimhaBatches.map(({ batch, session, table, items }) => {
                        const tLabel = table
                          ? getTableDisplayLabel(table)
                          : `Table #${batch.table_number}`;
                        const isPending = batch.status === 'pending_waiter';
                        const verifyCode = String(
                          batch.order_pin || session.order_pin || 'NEW',
                        );
                        const confirmKey = `simha-${batch.id}`;
                        const isQrDirect =
                          !batch.source || batch.source === 'qr';
                        const batchTotal = items.reduce((sum, oi) => {
                          if (oi.is_complimentary) return sum;
                          const basePr = Number(
                            oi.unit_price ?? oi.menu_items?.price ?? 0,
                          );
                          const addOnsPr = Array.isArray(oi.selected_addons)
                            ? oi.selected_addons.reduce(
                                (s: number, a: any) => s + Number(a.price ?? 0),
                                0,
                              )
                            : 0;
                          return sum + (basePr + addOnsPr) * Number(oi.quantity ?? 1);
                        }, 0);

                        return (
                          <motion.div
                            key={`live-simha-${batch.id}`}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={smoothCardSpring}
                            className="glass-card p-4 sm:p-5 rounded-[24px] sm:rounded-[26px] flex flex-col justify-between gap-3 text-xs min-w-0"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="glass-chip px-2 py-0.5 rounded-full text-[10px] font-black font-simha">
                                      Simha → Admin
                                    </span>
                                    <span className="glass-chip px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1">
                                      <QrCode className="w-2.5 h-2.5" />
                                      <span>{isQrDirect ? 'Direct QR Order' : 'Waiter Push'}</span>
                                    </span>
                                    <span
                                      className={`glass-chip px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                        session.status === 'billing_pending'
                                          ? 'text-amber-300'
                                          : 'text-emerald-300'
                                      }`}
                                    >
                                      {session.status === 'billing_pending'
                                        ? 'Awaiting Counter Payment'
                                        : 'Active Dining'}
                                    </span>
                                  </div>
                                  <p className="font-black text-sm mt-1 truncate">
                                    {tLabel}
                                  </p>
                                  <p className="text-[11px] glass-muted truncate">
                                    {session.customer_name || 'Guest'}
                                    {session.customer_phone
                                      ? ` • ${session.customer_phone}`
                                      : ''}
                                  </p>
                                </div>

                                <span
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase shrink-0 ${
                                    isPending
                                      ? 'glass-chip text-amber-300'
                                      : 'glass-chip text-emerald-300'
                                  }`}
                                >
                                  {isPending ? 'Pending Verify' : 'In Kitchen'}
                                </span>
                              </div>

                              <div className="glass p-2.5 rounded-2xl flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider glass-muted">
                                  Verification Code
                                </span>
                                <span className="text-sm font-black tracking-widest glass-accent-text flex items-center gap-1 tabular-nums">
                                  <Hash className="w-3.5 h-3.5" />
                                  {verifyCode}
                                </span>
                              </div>

                              <div className="space-y-1 max-h-28 overflow-y-auto linen-sage-scroll pr-1">
                                {items.map((oi) => (
                                  <div
                                    key={oi.id}
                                    className="flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <span className="font-semibold truncate">
                                      {oi.quantity}x{' '}
                                      {oi.menu_items?.name_en ||
                                        oi.menu_items?.name ||
                                        oi.item_name ||
                                        oi.cooking_notes
                                          ?.replace(
                                            /VaMC Counter Item: (\[[A-Z]+\] )?/g,
                                            '',
                                          )
                                          .trim() ||
                                        'Counter Item'}
                                    </span>
                                    {oi.cooking_notes && (
                                      <span className="text-[10px] glass-muted truncate max-w-[120px]">
                                        {oi.cooking_notes}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="glass-row pt-2.5 flex items-center justify-between gap-2">
                              <span className="font-black text-sm tabular-nums">
                                ₹{Math.round(batchTotal || Number(session.total_amount ?? 0))}
                              </span>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {isPending && (
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === confirmKey}
                                    onClick={() =>
                                      void handleConfirmShopCode(
                                        'simha',
                                        verifyCode,
                                        table || {
                                          table_number: batch.table_number,
                                          table_name: session.table_name,
                                        },
                                        String(batch.id),
                                      )
                                    }
                                    className="glass-btn-primary min-h-11 px-3.5 rounded-full text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <Check className="w-3 h-3 stroke-[3]" />
                                    <span>Confirm #{verifyCode}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedTableNumber(Number(batch.table_number));
                                    setSelectedSessionId(String(session.id));
                                  }}
                                  className="glass-btn min-h-11 px-3.5 rounded-full text-[10px] font-bold cursor-pointer"
                                >
                                  Ledger
                                </button>
                              </div>
                            </div>
                          </motion.div>
                        );
                      })}

                    {(liveShopFilter === 'all' || liveShopFilter === 'deepthis') &&
                      deepthisBills.map((bill) => {
                        const matchedTable = tables.find(
                          (t) =>
                            getTableNameOnly(t).toLowerCase() ===
                            String(bill.tableName || '').trim().toLowerCase(),
                        ) || {
                          table_number: 0,
                          table_name: bill.tableName,
                        };
                        const confirmKey = `deepthis-${bill.billId}`;
                        return (
                          <motion.div
                            key={`live-dp-${bill.billId}`}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={smoothCardSpring}
                            className="glass-card p-4 sm:p-5 rounded-[24px] sm:rounded-[26px] flex flex-col justify-between gap-3 text-xs min-w-0"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="glass-chip px-2 py-0.5 rounded-full text-[10px] font-black font-deepthis">
                                      Deepthi&apos;s → Mastermind
                                    </span>
                                    <span className="glass-chip px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1">
                                      <QrCode className="w-2.5 h-2.5" />
                                      <span>
                                        {bill.routedTo === 'Mastermind' && bill.served
                                          ? 'Verified Order'
                                          : 'Direct QR Order'}
                                      </span>
                                    </span>
                                  </div>
                                  <p className="font-black text-sm mt-1 truncate">
                                    {bill.tableName} • {bill.billId}
                                  </p>
                                  <p className="text-[11px] glass-muted truncate">
                                    {bill.guestName || 'Guest'} • {bill.time}
                                  </p>
                                </div>

                                <span
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase shrink-0 ${
                                    bill.served
                                      ? 'glass-chip text-emerald-300'
                                      : 'glass-chip text-amber-300'
                                  }`}
                                >
                                  {bill.served
                                    ? bill.verifiedByWaiter
                                      ? `Verified (${bill.verifiedByWaiter})`
                                      : 'Confirmed'
                                    : 'Pending Verify'}
                                </span>
                              </div>

                              <div className="glass p-2.5 rounded-2xl flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider glass-muted">
                                  Verification Code
                                </span>
                                <span className="text-sm font-black tracking-widest glass-accent-text flex items-center gap-1 tabular-nums">
                                  <Hash className="w-3.5 h-3.5" />
                                  {bill.serveCode}
                                </span>
                              </div>

                              <p className="text-[11px] font-semibold line-clamp-3">
                                {bill.itemsSummary}
                              </p>
                            </div>

                            <div className="glass-row pt-2.5 flex items-center justify-between gap-2">
                              <span className="font-black text-sm tabular-nums">
                                ₹{Number(bill.total ?? 0).toFixed(0)}
                              </span>

                              {!bill.served ? (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === confirmKey}
                                  onClick={() =>
                                    void handleConfirmShopCode(
                                      'deepthis',
                                      bill.serveCode,
                                      matchedTable,
                                      bill.billId,
                                    )
                                  }
                                  className="glass-btn-primary min-h-11 px-4 rounded-full text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="w-3 h-3 stroke-[3]" />
                                  <span>Confirm {bill.serveCode}</span>
                                </button>
                              ) : (
                                <span className="glass-chip px-2.5 py-1 rounded-full text-[10px] font-bold text-emerald-300">
                                  Linked to Mastermind
                                </span>
                              )}
                            </div>
                          </motion.div>
                        );
                      })}

                    {(liveShopFilter === 'all' || liveShopFilter === 'joyboy') &&
                      joyboyBills.map((bill) => {
                        const matchedTable = tables.find(
                          (t) =>
                            getTableNameOnly(t).toLowerCase() ===
                            String(bill.tableName || '').trim().toLowerCase(),
                        ) || {
                          table_number: 0,
                          table_name: bill.tableName,
                        };
                        const confirmKey = `joyboy-${bill.billId}`;
                        return (
                          <motion.div
                            key={`live-jb-${bill.billId}`}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={smoothCardSpring}
                            className="glass-card p-4 sm:p-5 rounded-[24px] sm:rounded-[26px] flex flex-col justify-between gap-3 text-xs min-w-0"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="glass-chip px-2 py-0.5 rounded-full text-[10px] font-black font-joyboy">
                                      JoyBoy → Megamind
                                    </span>
                                    <span className="glass-chip px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1">
                                      <QrCode className="w-2.5 h-2.5" />
                                      <span>Direct QR Order</span>
                                    </span>
                                  </div>
                                  <p className="font-black text-sm mt-1 truncate">
                                    {bill.tableName} • {bill.billId}
                                  </p>
                                  <p className="text-[11px] glass-muted truncate">
                                    {bill.guestName || 'Guest'} • {bill.time}
                                  </p>
                                </div>

                                <span
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase shrink-0 ${
                                    bill.served
                                      ? 'glass-chip text-emerald-300'
                                      : 'glass-chip text-amber-300'
                                  }`}
                                >
                                  {bill.served ? 'Confirmed' : 'Pending Verify'}
                                </span>
                              </div>

                              <div className="glass p-2.5 rounded-2xl flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider glass-muted">
                                  Verification Code
                                </span>
                                <span className="text-sm font-black tracking-widest glass-accent-text flex items-center gap-1 tabular-nums">
                                  <Hash className="w-3.5 h-3.5" />
                                  {bill.serveCode}
                                </span>
                              </div>

                              <p className="text-[11px] font-semibold line-clamp-3">
                                {bill.itemsSummary}
                              </p>
                            </div>

                            <div className="glass-row pt-2.5 flex items-center justify-between gap-2">
                              <span className="font-black text-sm tabular-nums">
                                ₹{Number(bill.total ?? 0).toFixed(0)}
                              </span>

                              {!bill.served && (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === confirmKey}
                                  onClick={() =>
                                    void handleConfirmShopCode(
                                      'joyboy',
                                      bill.serveCode,
                                      matchedTable,
                                      bill.billId,
                                    )
                                  }
                                  className="glass-btn-primary min-h-11 px-4 rounded-full text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="w-3 h-3 stroke-[3]" />
                                  <span>Confirm {bill.serveCode}</span>
                                </button>
                              )}
                            </div>
                          </motion.div>
                        );
                      })}
                  </div>
                )}
              </motion.section>
            ) : (
            <motion.section
              key={`brand-section-${activeBrand}`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
              transition={smoothCardSpring}
              className="space-y-3 will-change-transform"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
                  <Utensils className="w-4 h-4 glass-accent-text" />
                  <span>
                    {activeBrand === 'simha'
                      ? (
                        <>
                          <span className="font-simha normal-case">Vujwala Simha</span> Tables &amp; Codes → Admin
                        </>
                      )
                      : activeBrand === 'deepthis'
                      ? (
                        <>
                          <span className="font-deepthis normal-case">Deepthi&apos;s Pulao</span> Tables &amp; Codes → Mastermind
                        </>
                      )
                      : (
                        <>
                          <span className="font-joyboy">JoyBoy</span> Tables &amp; Codes → Megamind
                        </>
                      )}{' '}
                    ({tables.length})
                  </span>
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {tables.map((t, idx) => {
                  const tNum = Number(t.table_number);
                  const tName = getTableNameOnly(t);
                  const tFullLabel = getTableDisplayLabel(t);
                  const tableIsFull = isTableFullByQr(t);

                  const openTableSessions = sessions.filter(
                    (s) =>
                      Number(s.table_number) === tNum &&
                      (s.status === 'active' || s.status === 'billing_pending') &&
                      s.payment_status !== 'paid',
                  );
                  const activeSession =
                    openTableSessions.find((s) => s.status === 'active') ||
                    openTableSessions[0];
                  const tableBatches = batches.filter(
                    (b) =>
                      Number(b.table_number) === tNum &&
                      b.session_id === activeSession?.id,
                  );
                  const pendingSimhaBatch = tableBatches.find(
                    (b) => b.status === 'pending_waiter',
                  );

                  const matchedDpBill = deepthisBills.find(
                    (b) =>
                      b.status === 'running' &&
                      String(b.tableName || '').trim().toLowerCase() ===
                        tName.toLowerCase(),
                  );
                  const matchedJbBill = joyboyBills.find(
                    (b) =>
                      b.status === 'running' &&
                      String(b.tableName || '').trim().toLowerCase() ===
                        tName.toLowerCase(),
                  );

                  const activeShopCode =
                    activeBrand === 'simha'
                      ? pendingSimhaBatch?.order_pin ||
                        tableBatches[tableBatches.length - 1]?.order_pin ||
                        null
                      : activeBrand === 'deepthis'
                      ? matchedDpBill?.serveCode || null
                      : matchedJbBill?.serveCode || null;

                  const needsShopConfirm =
                    activeBrand === 'simha'
                      ? Boolean(pendingSimhaBatch)
                      : activeBrand === 'deepthis'
                      ? Boolean(matchedDpBill && !matchedDpBill.served)
                      : Boolean(matchedJbBill && !matchedJbBill.served);

                  const confirmTargetId =
                    activeBrand === 'simha'
                      ? pendingSimhaBatch?.id
                      : activeBrand === 'deepthis'
                      ? matchedDpBill?.billId
                      : matchedJbBill?.billId;

                  const confirmLockKey = `${activeBrand}-${confirmTargetId}`;

                  return (
                    <motion.div
                      key={t.id || tNum}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={smoothCardSpring}
                      className={`glass-card p-4 sm:p-5 rounded-[24px] sm:rounded-[28px] flex flex-col justify-between gap-3 min-w-0 ${
                        tableIsFull ? 'border-white/30' : ''
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-sm font-black block truncate">
                              {tName}
                            </span>
                            <span className="text-[11px] font-semibold glass-muted">
                              Table #{tNum} • {t.capacity ?? 4} Seats
                            </span>
                          </div>

                          {tableIsFull ? (
                            <span className="glass-chip px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase text-amber-300 shrink-0">
                              FULL
                            </span>
                          ) : (
                            <span className="glass-chip px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase text-emerald-300 shrink-0">
                              Open
                            </span>
                          )}
                        </div>

                        {activeShopCode && (
                          <div className="glass p-2.5 rounded-full flex items-center justify-between gap-2 text-[11px] px-3.5">
                            <span className="font-bold flex items-center gap-1">
                              <Hash className="w-3.5 h-3.5 glass-accent-text" />
                              <span>{activeShopCode}</span>
                            </span>
                            <span className="text-[10px] uppercase font-bold glass-muted">
                              {currentTargetAdmin}
                            </span>
                          </div>
                        )}

                        {activeBrand === 'simha' && activeSession && (
                          <div className="glass-row text-[11px] flex items-center justify-between gap-2 pt-1.5">
                            <span className="truncate font-semibold">
                              {activeSession.customer_name || 'Guest'}
                              {openTableSessions.length > 1
                                ? ` (+${openTableSessions.length - 1} parallel)`
                                : ''}
                            </span>
                            <span className="font-black tabular-nums">
                              ₹
                              {Number(
                                activeSession.total_amount ?? 0,
                              ).toFixed(0)}
                            </span>
                          </div>
                        )}

                        {activeBrand === 'deepthis' && matchedDpBill && (
                          <div className="glass-row text-[11px] space-y-0.5 pt-1.5">
                            <p className="truncate font-semibold">
                              {matchedDpBill.itemsSummary}
                            </p>
                            <p className="font-black tabular-nums">
                              ₹{Number(matchedDpBill.total ?? 0).toFixed(0)}
                            </p>
                          </div>
                        )}

                        {activeBrand === 'joyboy' && matchedJbBill && (
                          <div className="glass-row text-[11px] space-y-0.5 pt-1.5">
                            <p className="truncate font-semibold">
                              {matchedJbBill.itemsSummary}
                            </p>
                            <p className="font-black tabular-nums">
                              ₹{Number(matchedJbBill.total ?? 0).toFixed(0)}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="glass-row flex flex-wrap gap-2 pt-2">
                        {needsShopConfirm &&
                          activeShopCode &&
                          confirmTargetId && (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.95 }}
                              transition={liquidSpring}
                              disabled={actionLoadingId === confirmLockKey}
                              onClick={() =>
                                void handleConfirmShopCode(
                                  activeBrand,
                                  String(activeShopCode),
                                  t,
                                  String(confirmTargetId),
                                )
                              }
                              className="glass-btn-primary flex-1 min-h-11 px-3.5 rounded-full font-black uppercase text-[10px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                              <span>Confirm {activeShopCode}</span>
                            </motion.button>
                          )}

                        {activeBrand === 'simha' && activeSession && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTableNumber(tNum);
                              setSelectedSessionId(String(activeSession.id));
                            }}
                            className="glass-btn min-h-11 px-3.5 rounded-full text-[10px] font-bold cursor-pointer"
                          >
                            Ledger
                          </button>
                        )}

                        {!tableIsFull && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.95 }}
                            transition={liquidSpring}
                            onClick={() => {
                              setPunchTable(t);
                              setPunchCart([]);
                              setPunchCategory('all');
                              setPunchSearch('');
                              setPunchNotes('');
                              setPunchCustomerName('Walk-in Guest');
                              setPunchCustomerPhone('');
                              setShowPunchOrderModal(true);
                            }}
                          className="glass-btn-primary flex-1 min-h-11 px-3.5 rounded-full font-bold text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                            title={`Push order to ${tFullLabel}`}
                          >
                            <Send className="w-3 h-3" />
                            <span>Push</span>
                          </motion.button>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </motion.section>
            )}
          </AnimatePresence>

          {auditLogs.length > 0 && (
            <section className="glass p-4 rounded-[28px] space-y-2 text-[11px]">
              <span className="text-[10px] font-black uppercase tracking-wider block">
                Recent Orders &amp; Real-Time Timestamps
              </span>
              <div className="space-y-1 max-h-36 overflow-y-auto linen-sage-scroll pr-1">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="glass-row flex items-center justify-between gap-2 pb-1"
                  >
                    <span className="truncate">
                      <strong>{log.staff}</strong> •{' '}
                      <span className="uppercase glass-accent-text font-bold">
                        {log.brand} → {log.targetAdmin}
                      </span>{' '}
                      • {log.tableName} (#{log.tableNumber}) — {log.action}
                    </span>
                    <span className="text-[10px] glass-muted font-semibold shrink-0 tabular-nums">
                      {log.dateLabel} • {log.timeLabel}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>

        {/* MODAL 1: Table Service Ledger & Token Verification */}
        <AnimatePresence>
          {selectedTableLive && (
            <motion.div
              key="waiter-ledger-modal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => {
                setSelectedTableNumber(null);
                setSelectedSessionId(null);
              }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <motion.div
                initial={{ scale: 0.98, opacity: 0, y: 4 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.98, opacity: 0, y: 3 }}
                transition={liquidSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-full max-w-lg rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 space-y-4 max-h-[88dvh] overflow-y-auto overscroll-contain linen-sage-scroll will-change-transform"
              >
                <div className="glass-row flex items-center justify-between pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                        <Receipt className="w-5 h-5 glass-accent-text" />
                        <span>{getTableDisplayLabel(selectedTableLive)}</span>
                      </h3>
                      <span
                        className={`glass-chip px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          selectedTableLive.activeSession?.status === 'billing_pending'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {selectedTableLive.activeSession?.status === 'billing_pending'
                          ? 'Awaiting Counter Payment'
                          : 'Active Dining'}
                      </span>
                    </div>
                    <span className="text-xs glass-muted">
                      Guest:{' '}
                      {selectedTableLive.activeSession?.customer_name || 'Guest'}{' '}
                      ({selectedTableLive.activeSession?.customer_phone || '-'})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTableNumber(null);
                      setSelectedSessionId(null);
                    }}
                    className="glass-btn min-h-11 min-w-11 p-0 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {selectedTableLive.tableSessions &&
                  selectedTableLive.tableSessions.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedTableLive.tableSessions.map((ts: any) => {
                        const isCur =
                          String(ts.id) ===
                          String(selectedTableLive.activeSession?.id);
                        return (
                          <button
                            key={ts.id}
                            type="button"
                            onClick={() => setSelectedSessionId(String(ts.id))}
                            className={`px-3 py-1.5 rounded-full text-[10px] font-black cursor-pointer min-h-10 ${
                              isCur ? 'glass-btn-primary' : 'glass-btn'
                            }`}
                          >
                            {ts.customer_name || 'Guest'} •{' '}
                            {ts.status === 'billing_pending'
                              ? 'Counter'
                              : 'Dining'}{' '}
                            (₹{Number(ts.total_amount ?? 0).toFixed(0)})
                          </button>
                        );
                      })}
                    </div>
                  )}

                <div className="space-y-3">
                  {selectedTableLive.tableBatches?.map(
                    (batch: any, bIdx: number) => {
                      const bItems = itemsByBatch[batch.id] || [];
                      const isPending = batch.status === 'pending_waiter';
                      const confirmKey = `simha-${batch.id}`;

                      return (
                        <div
                          key={batch.id}
                          className="glass-card p-4 rounded-[24px]"
                        >
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black">
                                Batch #{bIdx + 1}
                              </span>
                              {batch.order_pin && (
                                <span className="glass-chip px-2.5 py-0.5 rounded-full text-[11px] font-black">
                                  Code #{batch.order_pin}
                                </span>
                              )}
                            </div>

                            <span
                              className={`glass-chip px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                isPending
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                              }`}
                            >
                              {isPending ? 'Pending Confirm' : 'Confirmed'}
                            </span>
                          </div>

                          <div className="space-y-2 text-xs">
                            {bItems.map((item: any) => {
                              const dPrice = Number(
                                item.unit_price ?? item.menu_items?.price ?? 0,
                              );
                              const addOnsCost = Array.isArray(
                                item.selected_addons,
                              )
                                ? item.selected_addons.reduce(
                                    (sum: number, a: any) =>
                                      sum + Number(a.price ?? 0),
                                    0,
                                  )
                                : 0;
                              const lineTotal = item.is_complimentary
                                ? 0
                                : (dPrice + addOnsCost) *
                                  Number(item.quantity ?? 1);
                              const dName =
                                item.menu_items?.name_en ||
                                item.menu_items?.name ||
                                item.cooking_notes
                                  ?.replace(
                                    /VaMC Counter Item: \[[A-Z]+\] /g,
                                    '',
                                  )
                                  .trim() ||
                                'Dish';

                              return (
                                <div
                                  key={item.id}
                                  className="glass-row pt-2 pb-2 flex flex-col gap-1.5"
                                >
                                  <div className="flex justify-between items-center gap-2">
                                    <div>
                                      <span className="font-bold block">
                                        {item.quantity}x {dName}
                                      </span>
                                      <span className="text-[11px] font-semibold glass-muted tabular-nums">
                                        {item.is_complimentary
                                          ? 'FREE'
                                          : `₹${lineTotal.toFixed(2)}`}
                                      </span>
                                    </div>

                                    {isPending ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={loading}
                                          onClick={() =>
                                            void handleModifyQuantity(
                                              item.id,
                                              item.quantity,
                                              -1,
                                              selectedTableLive.activeSession?.id,
                                            )
                                          }
                                          className="glass-btn min-h-11 min-w-11 p-0 rounded-full flex items-center justify-center cursor-pointer"
                                        >
                                          <Minus className="w-3.5 h-3.5" />
                                        </button>
                                        <span className="font-bold px-1.5 tabular-nums">
                                          {item.quantity}
                                        </span>
                                        <button
                                          type="button"
                                          disabled={loading}
                                          onClick={() =>
                                            void handleModifyQuantity(
                                              item.id,
                                              item.quantity,
                                              1,
                                              selectedTableLive.activeSession?.id,
                                            )
                                          }
                                          className="glass-btn min-h-11 min-w-11 p-0 rounded-full flex items-center justify-center cursor-pointer"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={loading}
                                          onClick={() =>
                                            void handleCancelDish(
                                              item.id,
                                              dName,
                                              selectedTableLive.activeSession?.id,
                                            )
                                          }
                                          className="glass-btn min-h-11 min-w-11 p-0 rounded-full text-rose-300 flex items-center justify-center cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    ) : item.item_status !== 'served' ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleMarkItemServed(item.id)
                                        }
                                        className="glass-btn min-h-11 px-3.5 rounded-full text-[11px] font-bold cursor-pointer"
                                      >
                                        Serve ✓
                                      </button>
                                    ) : (
                                      <span className="glass-muted text-[10px] font-black">
                                        Served
                                      </span>
                                    )}
                                  </div>

                                  {item.cooking_notes && (
                                    <div className="glass flex items-center gap-1.5 text-[10px] px-2.5 py-1 rounded-full">
                                      <MessageSquare className="w-3 h-3 glass-accent-text shrink-0" />
                                      <span>{item.cooking_notes}</span>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {isPending && (
                            <div className="glass-row mt-3 pt-3 flex items-center justify-between gap-2">
                              <span className="text-xs glass-accent-text font-black">
                                Code #{batch.order_pin || 'NEW'}
                              </span>

                              <button
                                type="button"
                                disabled={actionLoadingId === confirmKey}
                                onClick={() =>
                                  void handleConfirmShopCode(
                                    'simha',
                                    String(batch.order_pin || 'NEW'),
                                    selectedTableLive,
                                    String(batch.id),
                                  )
                                }
                                className="glass-btn-primary min-h-11 px-4 rounded-full font-black uppercase text-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                              >
                                <Check className="w-4 h-4 stroke-[3]" />
                                <span>Confirm → Admin</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    },
                  )}
                </div>

                <div className="glass p-4 rounded-[24px] text-xs flex justify-between items-center">
                  <span className="glass-muted font-bold">
                    Table Bill Total:
                  </span>
                  <span className="font-black text-base tabular-nums">
                    ₹
                    {Number(
                      selectedTableLive.activeSession?.total_amount ?? 0,
                    ).toFixed(2)}
                  </span>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* MODAL 2: Brand-Aware Punch Modal (Simha -> Admin, Deepthis -> Mastermind, JoyBoy -> Megamind) */}
        <AnimatePresence>
          {showPunchOrderModal && punchTable && (
            <motion.div
              key="waiter-punch-modal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setShowPunchOrderModal(false)}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <motion.div
                initial={{ scale: 0.98, opacity: 0, y: 4 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.98, opacity: 0, y: 3 }}
                transition={liquidSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-full max-w-2xl rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 space-y-3.5 max-h-[88dvh] overflow-y-auto overscroll-contain linen-sage-scroll text-xs will-change-transform"
              >
                <div className="glass-row flex items-center justify-between pb-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-black uppercase">
                      Punch ➔ {getTableDisplayLabel(punchTable)}
                    </h3>
                    <span className="text-[11px] font-bold glass-accent-text tabular-nums">
                      {activeBrand.toUpperCase()} → {currentTargetAdmin} •{' '}
                      {liveClock.dateLabel} {liveClock.timeLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPunchOrderModal(false)}
                    className="glass-btn min-h-11 min-w-11 p-0 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 glass-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search dish name..."
                    value={punchSearch}
                    onChange={(e) => setPunchSearch(e.target.value)}
                    className="glass-input min-h-[42px] rounded-full pl-10 pr-4 py-2 text-xs"
                  />
                </div>

                <div className="glass glass-nav-pill flex gap-1.5 overflow-x-auto no-scrollbar scroll-smooth p-1.5">
                  {punchFilterTabs.map((tabItem) => {
                    const isSel = punchCategory === tabItem.id && !punchSearch;
                    return (
                      <button
                        key={tabItem.id}
                        type="button"
                        data-active={isSel ? 'true' : undefined}
                        onClick={() => {
                          setPunchCategory(tabItem.id);
                          setPunchSearch('');
                        }}
                        className={`glass-chip min-h-10 px-4 rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0 ${
                          isSel ? 'glass-btn-primary font-black' : ''
                        }`}
                      >
                        {tabItem.label}
                      </button>
                    );
                  })}
                </div>

                <div className="glass max-h-56 overflow-y-auto linen-sage-scroll p-2.5 rounded-[24px]">
                  <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-2">
                    {filteredPunchMenuItems.map((dish: any) => {
                      const matchingEntries = punchCart.filter(
                        (e) => String(e.menuItem.id) === String(dish.id),
                      );
                      const totalDishQty = matchingEntries.reduce(
                        (s, e) => s + Number(e.quantity ?? 0),
                        0,
                      );
                      const hasAddons =
                        getScopedPunchAddons(dish, activeBrand).length > 0;

                      return (
                        <motion.div
                          key={dish.id}
                          whileTap={{ scale: 0.97 }}
                          transition={smoothCardSpring}
                          onClick={() => handlePunchTileClick(dish)}
                          className={`glass-card p-3 rounded-[22px] cursor-pointer flex flex-col justify-between will-change-transform ${
                            totalDishQty > 0 ? 'border-white/40' : ''
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-1">
                              <span className="font-bold text-xs line-clamp-2">
                                {getDishTitle(dish)}
                              </span>
                              {totalDishQty > 0 && (
                                <span className="glass-chip px-2 py-0.5 rounded-full font-black text-[10px] shrink-0 text-amber-300">
                                  {totalDishQty}x
                                </span>
                              )}
                            </div>
                            {hasAddons && (
                              <span className="inline-flex items-center gap-1 text-[9px] font-semibold glass-muted mt-1">
                                <Sparkles className="w-2.5 h-2.5" /> + Add-ons
                              </span>
                            )}
                          </div>

                          <div className="glass-row flex items-center justify-between mt-2.5 pt-2">
                            <span className="font-black text-xs tabular-nums">
                              ₹{getDishPrice(dish).toFixed(0)}
                            </span>
                            <span className="glass-btn-primary w-11 h-11 p-0 rounded-full flex items-center justify-center font-black">
                              <Plus className="w-4 h-4 stroke-[3]" />
                            </span>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>

                {punchCart.length > 0 && (
                  <div className="glass-card p-3.5 rounded-[22px] space-y-2">
                    <div className="glass-row flex justify-between items-center pb-1.5">
                      <span className="text-[11px] font-black uppercase flex items-center gap-1.5">
                        <ShoppingBag className="w-3.5 h-3.5 glass-accent-text" />
                        <span>Selected ({punchCart.length})</span>
                      </span>
                      <span className="text-sm font-black glass-accent-text tabular-nums">
                        ₹{punchCartTotal.toFixed(0)}
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-28 overflow-y-auto linen-sage-scroll pr-1">
                      {punchCart.map((entry) => (
                        <div
                          key={entry.key}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="font-bold truncate">
                            {entry.quantity}x {getDishTitle(entry.menuItem)}
                            {entry.selectedAddons.length > 0
                              ? ` (+${entry.selectedAddons
                                  .map((a) => a.name)
                                  .join(', ')})`
                              : ''}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => updatePunchCartQty(entry.key, -1)}
                              className="glass-btn min-h-10 min-w-10 p-0 rounded-full flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updatePunchCartQty(entry.key, 1)}
                              className="glass-btn-primary min-h-10 min-w-10 p-0 rounded-full flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="glass-muted font-bold block text-[11px]">
                    Quick Notes:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {SHOP_QUICK_NOTE_CHIPS[activeBrand].map((chip) => {
                      const activeChip = punchNotes
                        .toLowerCase()
                        .includes(chip.toLowerCase());
                      return (
                        <button
                          key={chip}
                          type="button"
                          data-active={activeChip ? 'true' : undefined}
                          onClick={() => {
                            setPunchNotes((prev) => {
                              if (!prev.trim()) return chip;
                              if (
                                prev.toLowerCase().includes(chip.toLowerCase())
                              ) {
                                return prev;
                              }
                              return `${prev}, ${chip}`;
                            });
                          }}
                          className={`glass-chip min-h-10 px-3.5 rounded-full text-[11px] font-bold cursor-pointer ${
                            activeChip ? 'glass-btn-primary' : ''
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Custom note (optional)..."
                    value={punchNotes}
                    onChange={(e) => setPunchNotes(e.target.value)}
                    className="glass-input min-h-11 rounded-full px-4 py-2 text-xs"
                  />
                </div>

                <div className="sticky bottom-0 z-10 -mx-1 px-1 pt-2 pb-[max(0.25rem,env(safe-area-inset-bottom))] bg-[#080a0f]/95 backdrop-blur-xl">
                <button
                  type="button"
                  disabled={loading || punchCart.length === 0}
                  onClick={() => void handlePunchOrderSubmit()}
                  className="glass-btn-primary w-full min-h-11 rounded-full font-black uppercase text-xs cursor-pointer disabled:opacity-50"
                >
                  {loading
                    ? `Sending to ${currentTargetAdmin}...`
                    : `Push to ${currentTargetAdmin} ${
                        punchCart.length > 0
                          ? `(₹${punchCartTotal.toFixed(0)})`
                          : ''
                      }`}
                </button>
                </div>

                <AnimatePresence>
                  {customizingPunchItem && (
                    <motion.div
                      key="waiter-customize-modal"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.18 }}
                      onClick={() => setCustomizingPunchItem(null)}
                      className="glass-overlay fixed inset-0 z-[60] flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
                    >
                      <motion.div
                        initial={{ scale: 0.98, opacity: 0, y: 4 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.98, opacity: 0, y: 3 }}
                        transition={liquidSpring}
                        onClick={(e) => e.stopPropagation()}
                        className="glass-modal w-full max-w-sm rounded-[24px] p-4 sm:p-5 space-y-3.5 max-h-[88dvh] overflow-y-auto overscroll-contain linen-sage-scroll will-change-transform"
                      >
                        <div className="glass-row flex justify-between items-center pb-2">
                          <h4 className="font-black text-sm">
                            {getDishTitle(customizingPunchItem)}
                          </h4>
                          <button
                            type="button"
                            aria-label="Close customization modal"
                            onClick={() => setCustomizingPunchItem(null)}
                            className="glass-btn min-h-11 min-w-11 p-0 rounded-full flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {customizingPunchItem.is_retail_item &&
                          Array.isArray(customizingPunchItem.weight_variants) &&
                          customizingPunchItem.weight_variants.length > 0 && (
                            <div className="space-y-1.5">
                              <span className="text-[11px] font-bold glass-muted block">
                                Pack Size:
                              </span>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {customizingPunchItem.weight_variants.map(
                                  (v: any, vIdx: number) => {
                                    const isSel =
                                      selectedPunchVariant?.size === v.size;
                                    return (
                                      <button
                                        key={vIdx}
                                        type="button"
                                        data-active={isSel ? 'true' : undefined}
                                        onClick={() =>
                                          setSelectedPunchVariant(v)
                                        }
                                        className={`glass-chip min-h-11 p-2 rounded-2xl text-center cursor-pointer transition-colors flex-col ${
                                          isSel ? 'border-white/50' : ''
                                        }`}
                                      >
                                        <span className="font-bold block text-[11px]">
                                          {v.size}
                                        </span>
                                        <span className="font-black text-[11px]">
                                          ₹{Number(v.price ?? 0).toFixed(0)}
                                        </span>
                                      </button>
                                    );
                                  },
                                )}
                              </div>
                            </div>
                          )}

                        <div className="space-y-1.5 max-h-52 overflow-y-auto linen-sage-scroll pr-1">
                          {getScopedPunchAddons(customizingPunchItem, activeBrand).map(
                            (addon) => {
                              const aKey = String(addon.id);
                              const isChecked = selectedPunchAddonIds.includes(aKey);
                              return (
                                <button
                                  key={aKey}
                                  type="button"
                                  data-active={isChecked ? 'true' : undefined}
                                  onClick={() => {
                                    if (isChecked) {
                                      setSelectedPunchAddonIds(
                                        selectedPunchAddonIds.filter(
                                          (id) => id !== aKey,
                                        ),
                                      );
                                    } else {
                                      setSelectedPunchAddonIds([
                                        ...selectedPunchAddonIds,
                                        aKey,
                                      ]);
                                    }
                                  }}
                                  className={`glass-pill w-full min-h-11 px-4 py-2.5 rounded-full flex items-center justify-between cursor-pointer transition-colors ${
                                    isChecked ? 'font-extrabold' : ''
                                  }`}
                                >
                                  <span className="flex items-center gap-2 font-bold">
                                    {isChecked && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" />}
                                    <span>{addon.name}</span>
                                  </span>
                                  <span className="font-black tabular-nums">
                                    +₹{Number(addon.price ?? 0).toFixed(0)}
                                  </span>
                                </button>
                              );
                            },
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={confirmPunchCustomization}
                          className="glass-btn-primary w-full min-h-[42px] rounded-full font-black uppercase text-xs cursor-pointer"
                        >
                          Add Item
                        </button>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
