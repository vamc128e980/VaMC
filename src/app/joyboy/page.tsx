'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
  ShoppingBag,
  User,
  Star,
  ArrowRight,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  X,
  CheckCircle2,
  QrCode,
  ShieldCheck,
  Utensils,
  ReceiptText,
  TicketCheck,
  Clock,
  Phone,
  MapPin,
  Trash2,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  JoyBoyStoreState,
  JoyBoyMenuItem,
  DEFAULT_JOYBOY_STATE,
  JOYBOY_CHANNEL,
  JOYBOY_STORAGE_KEY,
  readJoyBoyStore,
  writeJoyBoyStore,
  getJoyBoyAddonsForItem as getAddonsForItem,
  getJoyBoyAddonPrice as getAddonPrice,
  formatJoyBoyAddonCounts,
  parseJoyBoyAddonCounts,
  splitJoyBoySummaryParts,
  getResolvedJoyBoyCategories,
  toRoundFigure,
} from '@/lib/joyboy-store';
import { safeImageUrl } from '@/lib/format';
import { MobileScreenShell } from '@/components/LiquidGlass';
import { LanguageToggle } from '@/components/LanguageToggle';
import {
  DEEPTHIS_ORDERING_KEY,
  JOYBOY_ORDERING_KEY,
  fetchServerShopStatus,
} from '@/lib/shop-status-client';
import {
  emitShopRealtimePing,
  subscribeShopRealtimePing,
} from '@/lib/realtime';
import {
  isSameMaskedOrFullGuestIdentity as isSameGuestIdentity,
  mergeSummaryItems,
} from '@/lib/order-merge';

type JoyBoyNavTab = 'home' | 'menu';
type MenuCategoryFilter = string;

interface GuestSession {
  name: string;
  phone: string;
  tableName: string;
}

interface CartEntry {
  item: JoyBoyMenuItem;
  quantity: number;
  addon?: string;
}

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
  verifiedSummary?: string;
  verifiedTotal?: number;
}

interface ParsedSummaryLine {
  qty: number;
  name: string;
  addon: string | null;
}

interface AddonOption {
  label: string;
  price: number;
}

const GUEST_SESSION_KEY = 'vamc_joyboy_guest_ephemeral_v1';
const RUNNING_BILLS_KEY = 'vamc_joyboy_running_bills_v1';

const iosButterSpring = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 32,
  mass: 0.85,
};

const iosUltraSmoothTab = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.7,
};

const iosButtonSpring = {
  type: 'spring' as const,
  stiffness: 540,
  damping: 30,
  mass: 0.55,
};

// Canonical add-on options, pricing, and rounding live in '@/lib/joyboy-store'.

function randomFourDigits(): number {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return 1000 + (arr[0] % 9000);
  }
  return Math.floor(1000 + Math.random() * 9000);
}

function generateServeCode(): string {
  return `SRV-${randomFourDigits()}`;
}

// safeImageUrl imported from '@/lib/format'

function normalizeGuestName(raw: string): string {
  return raw
    .replace(/[^A-Za-z0-9 .'-]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 45);
}

function isValidGuestName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 45) return false;
  return /[A-Za-z]/.test(trimmed) && /^[A-Za-z0-9 .'-]+$/.test(trimmed);
}

function isValidIndianMobile(digits: string): boolean {
  if (!/^[6-9]\d{9}$/.test(digits)) return false;
  if (/^(\d)\1{9}$/.test(digits)) return false;
  return true;
}

function isStarOrSpecial(item: JoyBoyMenuItem): boolean {
  const tag = `${item.uniqueness || ''} ${item.name || ''}`.toLowerCase();
  return (
    item.rating >= 4.8 ||
    tag.includes('special') ||
    tag.includes('signature') ||
    tag.includes('star')
  );
}

function isVegItem(
  item: Pick<
    JoyBoyMenuItem,
    'name' | 'category' | 'uniqueness' | 'description'
  >,
): boolean {
  const combined = `${item.name || ''} ${item.category || ''} ${
    item.uniqueness || ''
  } ${item.description || ''}`.toLowerCase();
  const nonVegKeywords = [
    'chicken',
    'non-veg',
    'non veg',
    'meat',
    'beef',
    'mutton',
    'lamb',
    'pork',
    'fish',
    'prawn',
    'shrimp',
    'egg',
    'bacon',
  ];
  return !nonVegKeywords.some((kw) => combined.includes(kw));
}

function FoodDietMark({
  item,
}: {
  item: Pick<
    JoyBoyMenuItem,
    'name' | 'category' | 'uniqueness' | 'description'
  >;
}) {
  const veg = isVegItem(item);

  if (veg) {
    return (
      <span
        title="Veg"
        aria-label="Veg item"
        className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] border-[1.5px] border-[#16A34A] bg-white shrink-0"
      >
        <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
      </span>
    );
  }

  return (
    <span
      title="Non-Veg"
      aria-label="Non-Veg item"
      className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] border-[1.5px] border-[#DC2626] bg-white shrink-0"
    >
      <svg
        width="9"
        height="8"
        viewBox="0 0 10 9"
        aria-hidden="true"
        className="block"
      >
        <polygon points="5,0.5 9.5,8.5 0.5,8.5" fill="#DC2626" />
      </svg>
    </span>
  );
}

function resolveQrTableName(
  rawParam: string | null,
  fallbackName: string,
): string {
  const cleaned = (rawParam || '')
    .replace(/[\r\n\t<>]/g, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .slice(0, 64);
  if (cleaned.length >= 2) {
    return cleaned
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }
  const cleanFallback = (fallbackName || '')
    .replace(/^table\s*\d*/i, '')
    .trim()
    .slice(0, 64);
  return cleanFallback && cleanFallback.toLowerCase() !== 'joyboy.'
    ? cleanFallback
    : 'Garden Lounge';
}

function parseSummaryLines(summary: string): ParsedSummaryLine[] {
  const cleaned = (summary || '')
    .replace(/\[PAID\]\s*/gi, '')
    .replace(/\[Code\s+[^\]]+\]\s*/gi, '')
    .trim();

  if (!cleaned) return [];

  const parts = splitJoyBoySummaryParts(cleaned);

  return parts.map((part) => {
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
}

function serializeSummaryLines(lines: ParsedSummaryLine[]): string {
  return lines
    .map((l) => `${l.qty}x ${l.name}${l.addon ? ` (${l.addon})` : ''}`)
    .join(', ');
}

function mergeItemsSummary(
  existingSummary: string,
  addedSummary: string,
): string {
  const cleanExisting = (existingSummary || '').trim();
  const cleanAdded = (addedSummary || '').trim();
  if (!cleanExisting) return cleanAdded;
  if (!cleanAdded) return cleanExisting;

  const map = new Map<string, number>();
  const allParts = `${cleanExisting}, ${cleanAdded}`
    .split(/,\s*(?=\d+x\s)/i)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of allParts) {
    const match = part.match(/^(\d+)x\s+(.*)$/i);
    if (match) {
      const q = Math.max(1, Number(match[1]) || 1);
      const label = match[2].trim();
      map.set(label, (map.get(label) || 0) + q);
    } else {
      map.set(part, (map.get(part) || 0) + 1);
    }
  }

  return Array.from(map.entries())
    .map(([label, q]) => `${q}x ${label}`)
    .join(', ');
}

function LiveFireCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const particles: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      life: number;
      maxLife: number;
    }> = [];

    let lastTs = performance.now();

    const spawn = () => {
      particles.push({
        x: 11 + (Math.random() - 0.5) * 6,
        y: 19,
        vx: (Math.random() - 0.5) * 26,
        vy: -(38 + Math.random() * 44),
        size: 3.4 + Math.random() * 2.4,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.24,
      });
    };

    const render = (ts: number) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) {
        lastTs = ts;
        return;
      }
      const dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;
      ctx.clearRect(0, 0, 22, 22);
      ctx.globalCompositeOperation = 'lighter';

      if (particles.length < 22) {
        spawn();
        spawn();
      }

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.life += dt;
        p.x += (p.vx + Math.sin(p.life * 20) * 10) * dt;
        p.y += p.vy * dt;

        const progress = p.life / p.maxLife;
        if (progress >= 1) {
          particles.splice(i, 1);
          continue;
        }

        const radius = p.size * (1 - progress * 0.72);
        const alpha = (1 - progress) * 0.9;
        const grad = ctx.createRadialGradient(
          p.x,
          p.y,
          0.2,
          p.x,
          p.y,
          radius,
        );

        if (progress < 0.35) {
          grad.addColorStop(0, `rgba(255, 250, 210, ${alpha})`);
          grad.addColorStop(0.55, `rgba(233, 160, 59, ${alpha * 0.9})`);
          grad.addColorStop(1, 'rgba(197, 74, 23, 0)');
        } else {
          grad.addColorStop(0, `rgba(233, 160, 59, ${alpha})`);
          grad.addColorStop(0.6, `rgba(197, 74, 23, ${alpha * 0.75})`);
          grad.addColorStop(1, 'rgba(83, 59, 32, 0)');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const onVisibility = () => {
      if (!document.hidden) lastTs = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibility);
    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={22}
      height={22}
      aria-hidden="true"
      className="w-[18px] h-[18px] shrink-0 -my-0.5"
    />
  );
}

function RealSparklesIcon() {
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex items-center justify-center w-6 h-6 shrink-0"
    >
      <motion.svg
        viewBox="0 0 24 24"
        fill="none"
        initial={{ scale: 0.88, rotate: -12, opacity: 0.85 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="w-5 h-5 glass-accent-text drop-shadow-[0_0_8px_rgba(233,160,59,0.85)]"
      >
        <path
          d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
          fill="currentColor"
        />
      </motion.svg>
      <motion.svg
        viewBox="0 0 24 24"
        initial={{ scale: 0.65, opacity: 0.4 }}
        animate={{ scale: 1, opacity: 0.95 }}
        transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        className="w-3 h-3 text-[#E9A03B] drop-shadow-[0_0_6px_#E9A03B] absolute -top-0.5 -right-0.5"
      >
        <path
          d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z"
          fill="currentColor"
        />
      </motion.svg>
    </span>
  );
}

export default function JoyBoyStorefrontPage() {
  const router = useRouter();

  const [store, setStore] = useState<JoyBoyStoreState>(DEFAULT_JOYBOY_STATE);
  const [activeNav, setActiveNav] = useState<JoyBoyNavTab>('home');
  const [promoIndex, setPromoIndex] = useState(0);
  const [qrTableName, setQrTableName] = useState<string>('Garden Lounge');

  const [guest, setGuest] = useState<GuestSession | null>(null);
  const [checkedOutSession, setCheckedOutSession] = useState<{
    name: string;
    tableName: string;
    billId?: string;
  } | null>(null);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [showGuestPopover, setShowGuestPopover] = useState(false);
  const [guestNameInput, setGuestNameInput] = useState('');
  const [guestPhoneInput, setGuestPhoneInput] = useState('');
  const [guestValidationError, setGuestValidationError] = useState('');

  const [cardQuantities, setCardQuantities] = useState<Record<string, number>>(
    {},
  );
  const [menuFilter, setMenuFilter] = useState<MenuCategoryFilter>('all');
  const [selectedItemDetail, setSelectedItemDetail] =
    useState<JoyBoyMenuItem | null>(null);
  const [editingCartIndex, setEditingCartIndex] = useState<number | null>(null);
  const [selectedAddonCounts, setSelectedAddonCounts] = useState<Record<string, number>>({});

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [runningBills, setRunningBills] = useState<RunningBillRecord[]>([]);
  const [orderingEnabled, setOrderingEnabled] = useState<boolean>(true);
  const [deepthisOrderingOn, setDeepthisOrderingOn] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showOrderPopup, setShowOrderPopup] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const guestPopoverRef = useRef<HTMLDivElement | null>(null);
  const orderPopupRef = useRef<HTMLDivElement | null>(null);
  const orderPopupPanelRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const runningBillsRef = useRef<RunningBillRecord[]>([]);
  const storeRef = useRef<JoyBoyStoreState>(DEFAULT_JOYBOY_STATE);
  const guestRef = useRef<GuestSession | null>(null);
  const myBillIdsRef = useRef<Set<string>>(new Set());
  const ignoredPreexistingPaidIdsRef = useRef<Set<string>>(new Set());
  const initialPaidSnapshotDoneRef = useRef<boolean>(false);
  const initialModalCheckedRef = useRef<boolean>(false);
  const localBillMutationVersionRef = useRef(0);

  useEffect(() => {
    runningBillsRef.current = runningBills;
  }, [runningBills]);

  useEffect(() => {
    storeRef.current = store;
  }, [store]);

  useEffect(() => {
    guestRef.current = guest;
  }, [guest]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2500);
  }, []);

  const showTimedBanner = useCallback((msg: string) => {
    setStatusBanner(msg);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setStatusBanner(null);
    }, 6000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    };
  }, []);

  const syncRunningBills = useCallback((nextBills: RunningBillRecord[]) => {
    localBillMutationVersionRef.current += 1;
    runningBillsRef.current = nextBills;
    setRunningBills(nextBills);
    try {
      const bc = new BroadcastChannel(JOYBOY_CHANNEL);
      bc.postMessage({ type: 'running_bills_sync', runningBills: nextBills });
      bc.close();
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        guestPopoverRef.current &&
        !guestPopoverRef.current.contains(target)
      ) {
        setShowGuestPopover(false);
      }
      if (
        target &&
        orderPopupPanelRef.current &&
        !orderPopupPanelRef.current.contains(target) &&
        !target.closest('[data-my-orders-trigger="true"]')
      ) {
        setShowOrderPopup(false);
      }
    };
    if (showGuestPopover || showOrderPopup) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showGuestPopover, showOrderPopup]);

  const syncJoyBoyGuestFromServer = useCallback(
    async (overrideGuest?: GuestSession | null) => {
      try {
        const billSnapshotVersion = localBillMutationVersionRef.current;
        const activeGuest =
          overrideGuest !== undefined ? overrideGuest : guestRef.current;
        const billTokens: Record<string, string> = {};
        if (typeof window !== 'undefined') {
          try {
            for (let i = 0; i < localStorage.length; i += 1) {
              const k = localStorage.key(i);
              if (k && k.startsWith('vamc_joyboy_token_')) {
                const bid = k.slice('vamc_joyboy_token_'.length);
                const tok = localStorage.getItem(k);
                if (bid && tok) billTokens[bid] = tok;
              }
            }
          } catch {
            // Ignore storage errors
          }
        }
        const knownBillIds = Array.from(
          new Set([...myBillIdsRef.current, ...Object.keys(billTokens)]),
        );

        const res = await fetch('/api/joyboy/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'guest_sync',
            guestName: activeGuest?.name || undefined,
            guestPhone: activeGuest?.phone || undefined,
            billTokens,
            knownBillIds,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            store?: JoyBoyStoreState;
            runningBills?: RunningBillRecord[];
            billTokensById?: Record<string, string>;
            settledBillIds?: string[];
            orderingEnabled?: boolean;
            deepthisOrderingEnabled?: boolean;
          };

          if (billSnapshotVersion !== localBillMutationVersionRef.current) return;

          if (data.billTokensById && typeof window !== 'undefined') {
            try {
              for (const [bid, tok] of Object.entries(data.billTokensById)) {
                if (bid && tok) {
                  localStorage.setItem(`vamc_joyboy_token_${bid}`, tok);
                  myBillIdsRef.current.add(bid);
                }
              }
            } catch {
              // Ignore storage errors
            }
          }

          if (typeof data.deepthisOrderingEnabled === 'boolean') {
            setDeepthisOrderingOn(data.deepthisOrderingEnabled);
          }
          if (typeof data.orderingEnabled === 'boolean') {
            const nextOn = data.orderingEnabled;
            setOrderingEnabled((prev) => {
              if (prev && !nextOn) {
                setShowGuestModal(false);
                setSelectedItemDetail(null);
                setShowOrderPopup(false);
              }
              return nextOn;
            });
            if (!initialModalCheckedRef.current) {
              initialModalCheckedRef.current = true;
              if (nextOn && !activeGuest) {
                setShowGuestModal(true);
              }
            }
          }

          if (data.store) {
            const paidIds = new Set<string>(
              (data.settledBillIds || []).map((id) => String(id)),
            );
            const verifiedIds = new Set(
              data.store.orders
                .filter((o) => o.status === 'served')
                .map((o) => o.orderId),
            );
            for (const o of data.store.orders) {
              if (
                String(o.status).toLowerCase() === 'paid' ||
                o.itemsSummary.includes('[PAID]') ||
                o.guestName.includes('• Settled (')
              ) {
                paidIds.add(o.orderId);
              }
            }

            if (Array.isArray(data.runningBills)) {
              for (const rb of data.runningBills) {
                if (rb.status === 'paid') paidIds.add(rb.billId);
              }
            }

            const ownedOrders = data.store.orders.filter(
              (o) =>
                myBillIdsRef.current.has(o.orderId) ||
                (activeGuest
                  ? isSameGuestIdentity(
                      { guestName: o.guestName },
                      activeGuest.name,
                      activeGuest.phone,
                    )
                  : false),
            );
            const scopedStore: JoyBoyStoreState = {
              ...data.store,
              orders: ownedOrders,
            };
            storeRef.current = scopedStore;
            setStore(scopedStore);

            if (Array.isArray(data.runningBills)) {
              const reconciled = data.runningBills
                .filter(
                  (rb) =>
                    rb.status === 'running' &&
                    !paidIds.has(rb.billId) &&
                    (myBillIdsRef.current.has(rb.billId) ||
                      (activeGuest
                        ? isSameGuestIdentity(
                            rb,
                            activeGuest.name,
                            activeGuest.phone,
                          )
                        : false)),
                )
                .map((rb) =>
                  verifiedIds.has(rb.billId) ? { ...rb, served: true } : rb,
                );
              runningBillsRef.current = reconciled;
              setRunningBills(reconciled);
            }

            if (typeof window !== 'undefined') {
              const runningSet = new Set(
                (Array.isArray(data.runningBills) ? data.runningBills : [])
                  .filter((rb) => rb.status === 'running' && !paidIds.has(rb.billId))
                  .map((rb) => rb.billId),
              );
              try {
                for (let i = localStorage.length - 1; i >= 0; i -= 1) {
                  const k = localStorage.key(i);
                  if (k && k.startsWith('vamc_joyboy_token_')) {
                    const bid = k.slice('vamc_joyboy_token_'.length);
                    if (
                      paidIds.has(bid) ||
                      (initialPaidSnapshotDoneRef.current && !runningSet.has(bid))
                    ) {
                      localStorage.removeItem(k);
                    }
                  }
                }
              } catch {
                // Ignore storage errors
              }
            }

            if (!initialPaidSnapshotDoneRef.current) {
              for (const pid of paidIds) {
                ignoredPreexistingPaidIdsRef.current.add(pid);
              }
              initialPaidSnapshotDoneRef.current = true;
            }

            setGuest((curr) => {
              if (!curr) {
                for (const pid of paidIds) {
                  ignoredPreexistingPaidIdsRef.current.add(pid);
                }
                return curr;
              }
              const myPaidBill = Array.isArray(data.runningBills)
                ? data.runningBills.find(
                    (rb) =>
                      paidIds.has(rb.billId) &&
                      (myBillIdsRef.current.has(rb.billId) ||
                        (!ignoredPreexistingPaidIdsRef.current.has(rb.billId) &&
                          isSameGuestIdentity(rb, curr.name, curr.phone))),
                  )
                : undefined;
              const myPaidOrder = data.store?.orders.find(
                (o) =>
                  paidIds.has(o.orderId) &&
                  (myBillIdsRef.current.has(o.orderId) ||
                    (!ignoredPreexistingPaidIdsRef.current.has(o.orderId) &&
                      isSameGuestIdentity(
                        { guestName: o.guestName },
                        curr.name,
                        curr.phone,
                      ))),
              );
              const settledKnownId = Array.from(myBillIdsRef.current).find((bid) =>
                paidIds.has(bid),
              );
              const paidBillId =
                myPaidBill?.billId || myPaidOrder?.orderId || settledKnownId;
              if (paidBillId) {
                for (const pid of paidIds) {
                  ignoredPreexistingPaidIdsRef.current.add(pid);
                }
                if (typeof window !== 'undefined') {
                  localStorage.removeItem(`vamc_joyboy_token_${paidBillId}`);
                  myBillIdsRef.current.delete(paidBillId);
                }
                setCheckedOutSession({
                  name: curr.name,
                  tableName: curr.tableName,
                  billId: paidBillId,
                });
                setGuestNameInput('');
                setGuestPhoneInput('');
                setCart([]);
                setShowOrderPopup(false);
                setShowGuestPopover(false);
                setSelectedItemDetail(null);
                showTimedBanner(
                  `${curr.name} checked out • Bill marked Paid (session closed)`,
                );
                return null;
              }
              return curr;
            });
          } else if (Array.isArray(data.runningBills)) {
            const runningOnly = data.runningBills.filter(
              (rb) =>
                rb.status === 'running' &&
                (myBillIdsRef.current.has(rb.billId) ||
                  (activeGuest
                    ? isSameGuestIdentity(
                        rb,
                        activeGuest.name,
                        activeGuest.phone,
                      )
                    : false)),
            );
            runningBillsRef.current = runningOnly;
            setRunningBills(runningOnly);
          }
          return;
        }
      } catch {
        // Fallback to shop-status endpoint
      }

      const status = await fetchServerShopStatus();
      if (!status) return;
      setDeepthisOrderingOn(status.deepthis);
      setOrderingEnabled((prev) => {
        if (prev && !status.joyboy) {
          setShowGuestModal(false);
          setSelectedItemDetail(null);
          setShowOrderPopup(false);
        }
        return status.joyboy;
      });
    },
    [showTimedBanner],
  );

  useEffect(() => {
    const initialStore = readJoyBoyStore();
    setStore({ ...initialStore, orders: [] });

    let resolvedTable = resolveQrTableName(null, initialStore.hero.brandName);
    try {
      const params = new URLSearchParams(window.location.search);
      const rawQrTable = params.get('tableName') || params.get('table');
      resolvedTable = resolveQrTableName(rawQrTable, initialStore.hero.brandName);
    } catch {
      // Keep default
    }
    setQrTableName(resolvedTable);

    let active = true;

    const applyServerStatus = async () => {
      if (!active) return;
      await syncJoyBoyGuestFromServer();
    };
    void applyServerStatus();

    const unsubRealtime = subscribeShopRealtimePing(
      ['joyboy', 'shop-status'],
      () => {
        if (active) void applyServerStatus();
      },
    );

    const statusPollTimer = window.setInterval(() => {
      if (active && document.visibilityState === 'visible') {
        void applyServerStatus();
      }
    }, 30000);

    let bc: BroadcastChannel | null = null;
    let deepthisBc: BroadcastChannel | null = null;
    try {
      deepthisBc = new BroadcastChannel('deepthis-catalog-sync');
      deepthisBc.onmessage = (ev) => {
        if (
          ev.data?.type === 'deepthis_ordering_toggle' &&
          typeof ev.data.orderingEnabled === 'boolean'
        ) {
          setDeepthisOrderingOn(ev.data.orderingEnabled);
        }
      };
    } catch {
      // Ignore
    }
    try {
      bc = new BroadcastChannel(JOYBOY_CHANNEL);
      bc.onmessage = (ev) => {
        if (
          ev.data?.type === 'joyboy_ordering_toggle' &&
          typeof ev.data.orderingEnabled === 'boolean'
        ) {
          const nextOn = ev.data.orderingEnabled;
          setOrderingEnabled(nextOn);
          if (!nextOn) {
            setShowGuestModal(false);
            setSelectedItemDetail(null);
            setShowOrderPopup(false);
            setToast('Not Available right now — Explore Menu mode');
          } else {
            setToast('JoyBoy ordering is now Open!');
          }
          return;
        }
        if (ev.data?.state) {
          localBillMutationVersionRef.current += 1;
          const nextStore = ev.data.state as JoyBoyStoreState;
          const activeGuest = guestRef.current;
          const ownedOrders = nextStore.orders.filter(
            (o) =>
              myBillIdsRef.current.has(o.orderId) ||
              (activeGuest
                ? isSameGuestIdentity(
                    { guestName: o.guestName },
                    activeGuest.name,
                    activeGuest.phone,
                  )
                : false),
          );
          setStore({ ...nextStore, orders: ownedOrders });

          const verifiedIds = new Set(
            nextStore.orders
              .filter((o) => o.status === 'served')
              .map((o) => o.orderId),
          );
          const paidIds = new Set(
            nextStore.orders
              .filter(
                (o) =>
                  String(o.status).toLowerCase() === 'paid' ||
                  o.itemsSummary.includes('[PAID]') ||
                  o.guestName.includes('• Settled ('),
              )
              .map((o) => o.orderId),
          );
          if (Array.isArray(ev.data?.runningBills)) {
            for (const rb of ev.data.runningBills as RunningBillRecord[]) {
              if (rb.status === 'paid') paidIds.add(rb.billId);
            }
          }
          if (ev.data?.orderId && ev.data?.type === 'bill_settled') {
            paidIds.add(String(ev.data.orderId));
          }

          setRunningBills((prev) =>
            prev
              .filter(
                (rb) =>
                  rb.status === 'running' &&
                  !paidIds.has(rb.billId) &&
                  (myBillIdsRef.current.has(rb.billId) ||
                    (activeGuest
                      ? isSameGuestIdentity(
                          rb,
                          activeGuest.name,
                          activeGuest.phone,
                        )
                      : false)),
              )
              .map((rb) =>
                verifiedIds.has(rb.billId) ? { ...rb, served: true } : rb,
              ),
          );

          setGuest((curr) => {
            if (!curr) {
              for (const pid of paidIds) {
                ignoredPreexistingPaidIdsRef.current.add(pid);
              }
              return curr;
            }
            const myPaidOrder = nextStore.orders.find(
              (o) =>
                paidIds.has(o.orderId) &&
                (myBillIdsRef.current.has(o.orderId) ||
                  (!ignoredPreexistingPaidIdsRef.current.has(o.orderId) &&
                    isSameGuestIdentity(
                      { guestName: o.guestName },
                      curr.name,
                      curr.phone,
                    ))),
            );
            if (myPaidOrder) {
              for (const pid of paidIds) {
                ignoredPreexistingPaidIdsRef.current.add(pid);
              }
              if (typeof window !== 'undefined') {
                localStorage.removeItem(`vamc_joyboy_token_${myPaidOrder.orderId}`);
                myBillIdsRef.current.delete(myPaidOrder.orderId);
              }
              setCheckedOutSession({
                name: curr.name,
                tableName: curr.tableName,
                billId: myPaidOrder.orderId,
              });
              setGuestNameInput('');
              setGuestPhoneInput('');
              setCart([]);
              setShowOrderPopup(false);
              setShowGuestPopover(false);
              setSelectedItemDetail(null);
              showTimedBanner(
                `${curr.name} checked out • Bill marked Paid (session closed)`,
              );
              return null;
            }
            return curr;
          });
        } else if (Array.isArray(ev.data?.runningBills)) {
          localBillMutationVersionRef.current += 1;
          const activeGuest = guestRef.current;
          const incoming = (ev.data.runningBills as RunningBillRecord[]).filter(
            (rb) =>
              rb.status === 'running' &&
              (myBillIdsRef.current.has(rb.billId) ||
                (activeGuest
                  ? isSameGuestIdentity(rb, activeGuest.name, activeGuest.phone)
                  : false)),
          );
          setRunningBills(incoming);
        } else {
          const catalogOnly = readJoyBoyStore();
          setStore((prev) => ({ ...catalogOnly, orders: prev.orders }));
        }
      };
    } catch {
      // Ignore
    }

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void applyServerStatus();
      }
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      active = false;
      unsubRealtime();
      window.clearInterval(statusPollTimer);
      if (bc) bc.close();
      if (deepthisBc) deepthisBc.close();
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [syncJoyBoyGuestFromServer, showTimedBanner]);

  const activePromos = useMemo(
    () => store.promos.filter((p) => p.active),
    [store.promos],
  );

  useEffect(() => {
    if (activePromos.length <= 1) return;
    const timer = window.setInterval(() => {
      setPromoIndex((prev) => (prev + 1) % activePromos.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [activePromos.length]);

  const myRunningBills = useMemo(() => {
    if (!guest) return [];
    return runningBills.filter(
      (b) =>
        b.status === 'running' &&
        (myBillIdsRef.current.has(b.billId) ||
          isSameGuestIdentity(b, guest.name, guest.phone)),
    );
  }, [runningBills, guest]);

  const activeRunningBill = useMemo(
    () => myRunningBills[0] || null,
    [myRunningBills],
  );

  const isBillVerifiedByWaiter = useMemo(() => {
    if (!activeRunningBill) return false;
    if (activeRunningBill.served) return true;
    const matchedOrder = store.orders.find(
      (o) => o.orderId === activeRunningBill.billId,
    );
    return matchedOrder?.status === 'served';
  }, [activeRunningBill, store.orders]);

  const handleSaveGuest = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = guestNameInput.trim().replace(/\s+/g, ' ');
    const cleanPhone = guestPhoneInput.replace(/\D/g, '').slice(0, 10);

    if (!isValidGuestName(cleanName)) {
      setGuestValidationError('Enter your name (at least 2 letters).');
      return;
    }
    if (!isValidIndianMobile(cleanPhone)) {
      setGuestValidationError(
        'Enter a valid 10-digit Indian mobile number (starts with 6–9).',
      );
      return;
    }

    setGuestValidationError('');
    setCheckedOutSession(null);
    for (const o of storeRef.current.orders) {
      if (
        String(o.status).toLowerCase() === 'paid' ||
        o.itemsSummary.includes('[PAID]') ||
        o.guestName.includes('• Settled (')
      ) {
        ignoredPreexistingPaidIdsRef.current.add(o.orderId);
      }
    }
    for (const b of runningBillsRef.current) {
      if (b.status === 'paid') {
        ignoredPreexistingPaidIdsRef.current.add(b.billId);
      }
    }
    const prevGuest = guest;
    const session: GuestSession = {
      name: cleanName,
      phone: cleanPhone,
      tableName: qrTableName,
    };
    setGuest(session);
    guestRef.current = session;
    setShowGuestModal(false);
    setShowGuestPopover(false);
    void syncJoyBoyGuestFromServer(session);

    if (
      prevGuest &&
      (prevGuest.phone !== cleanPhone ||
        prevGuest.name.trim().toLowerCase() !== cleanName.toLowerCase())
    ) {
      const latest = runningBillsRef.current;
      const oldBill = latest.find(
        (b) =>
          b.status === 'running' &&
          (myBillIdsRef.current.has(b.billId) ||
            isSameGuestIdentity(b, prevGuest.name, prevGuest.phone)),
      );
      if (oldBill) {
        const updatedBills = latest.map((b) =>
          b.billId === oldBill.billId
            ? { ...b, guestName: cleanName, guestPhone: cleanPhone }
            : b,
        );
        syncRunningBills(updatedBills);
      }
    }

    const existingBill = runningBillsRef.current.find(
      (b) =>
        b.status === 'running' &&
        (myBillIdsRef.current.has(b.billId) ||
          isSameGuestIdentity(b, cleanName, cleanPhone)),
    );

    if (existingBill) {
      notify(`Welcome back ${cleanName} • Active Bill ${existingBill.billId}`);
    } else {
      notify(`Checked in • ${qrTableName}`);
    }
  };

  const getCardQty = (id: string) => cardQuantities[id] ?? 1;

  const adjustCardQty = (id: string, delta: number) => {
    setCardQuantities((prev) => {
      const next = Math.max(1, Math.min(20, (prev[id] ?? 1) + delta));
      return { ...prev, [id]: next };
    });
  };

  const handleAddAndOpenPopup = (item: JoyBoyMenuItem, qty = 1) => {
    if (!orderingEnabled) {
      notify('Not Available right now — Explore Menu only');
      return;
    }
    if (
      !guest ||
      !isValidGuestName(guest.name) ||
      !isValidIndianMobile(guest.phone)
    ) {
      setShowGuestModal(true);
      return;
    }
    const safeQty = Math.max(1, qty);
    const defaultOpt = getAddonsForItem(item)[0]?.label || 'Classic (No Extra)';

    setCart((prev) => {
      const idx = prev.findIndex(
        (c) =>
          c.item.id === item.id && (c.addon || defaultOpt) === defaultOpt,
      );
      if (idx > -1) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + safeQty };
        return copy;
      }
      return [...prev, { item, quantity: safeQty, addon: defaultOpt }];
    });

    setEditingCartIndex(null);
    setSelectedAddonCounts({});
    setSelectedItemDetail(item);
  };

  const openCustomizeForItem = (item: JoyBoyMenuItem, cartIdx?: number) => {
    const existing =
      typeof cartIdx === 'number'
        ? cart[cartIdx]
        : cart.find((c) => c.item.id === item.id);
    const options = getAddonsForItem(item);
    setEditingCartIndex(typeof cartIdx === 'number' ? cartIdx : null);
    setSelectedAddonCounts(parseJoyBoyAddonCounts(existing?.addon, options));
    setSelectedItemDetail(item);
  };

  const adjustAddonCount = (label: string, delta: number) => {
    setSelectedAddonCounts((prev) => {
      const nextQty = Math.max(0, Math.min(20, (prev[label] || 0) + delta));
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[label];
        return copy;
      }
      return { ...prev, [label]: nextQty };
    });
  };

  const updateCartQty = (index: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((entry, idx) =>
          idx === index ? { ...entry, quantity: entry.quantity + delta } : entry,
        )
        .filter((entry) => entry.quantity > 0),
    );
  };

  const removeCartItem = (index: number) => {
    setCart((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAdjustPlacedLineQty = (lineIndex: number, delta: number) => {
    if (!orderingEnabled) {
      notify('Not Available right now — Explore Menu only');
      return;
    }
    if (!activeRunningBill || isBillVerifiedByWaiter) return;

    const lines = parseSummaryLines(activeRunningBill.itemsSummary);
    const updatedLines = lines
      .map((l, idx) => (idx === lineIndex ? { ...l, qty: l.qty + delta } : l))
      .filter((l) => l.qty > 0);

    if (updatedLines.length === 0) {
      handleCancelActiveRunningBill();
      return;
    }

    const totalQtyBefore = Math.max(
      1,
      lines.reduce((acc, x) => acc + x.qty, 0),
    );
    const avgFallback = Math.max(
      0,
      toRoundFigure(Number(activeRunningBill.total || 0) / totalQtyBefore),
    );
    const nextSummary = serializeSummaryLines(updatedLines);
    const recomputedTotal = toRoundFigure(
      updatedLines.reduce((sum, l) => {
        const matched = storeRef.current.menu.find(
          (m) => m.name.toLowerCase() === l.name.toLowerCase(),
        );
        const base = matched ? toRoundFigure(matched.price) : avgFallback;
        const extra = getAddonPrice(l.addon);
        return sum + (base + extra) * l.qty;
      }, 0),
    );

    const updatedBill: RunningBillRecord = {
      ...activeRunningBill,
      itemsSummary: nextSummary,
      total: recomputedTotal,
    };

    const nextBills = runningBillsRef.current.map((b) =>
      b.billId === updatedBill.billId ? updatedBill : b,
    );
    syncRunningBills(nextBills);

    const nextOrderRecord = {
      orderId: updatedBill.billId,
      guestName: `${guest?.name || activeRunningBill.guestName || 'Guest'} (+91 ${
        guest?.phone || activeRunningBill.guestPhone || ''
      })`,
      tableOrMode: updatedBill.tableName,
      itemsSummary: `[Code ${updatedBill.serveCode}] ${nextSummary}`,
      total: recomputedTotal,
      time: updatedBill.time,
      status: 'preparing' as const,
    };

    const nextOrders = storeRef.current.orders.map((o) =>
      o.orderId === updatedBill.billId ? nextOrderRecord : o,
    );
    const saved = writeJoyBoyStore(
      { ...storeRef.current, orders: nextOrders },
      'joyboy',
    );
    storeRef.current = saved;
    setStore(saved);
    const savedToken =
      typeof window !== 'undefined'
        ? localStorage.getItem(`vamc_joyboy_token_${updatedBill.billId}`) || undefined
        : undefined;
    void fetch('/api/joyboy/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        action: 'adjust_bill',
        bill: updatedBill,
        order: nextOrderRecord,
        billToken: savedToken,
      }),
    })
      .then((res) => {
        if (res.ok) {
          emitShopRealtimePing('joyboy');
        } else if (res.status === 403) {
          setOrderingEnabled(false);
          notify('Not Available right now — Explore Menu only');
        }
      })
      .catch(() => {
        // Keep local cache if offline
      });
    notify('Order updated');
  };

  const handleCancelActiveRunningBill = () => {
    if (!orderingEnabled) {
      notify('Not Available right now — Explore Menu only');
      return;
    }
    if (!activeRunningBill || isBillVerifiedByWaiter) return;

    const targetBillId = activeRunningBill.billId;
    const nextBills = runningBillsRef.current.filter(
      (b) => b.billId !== targetBillId,
    );
    syncRunningBills(nextBills);

    const nextOrders = storeRef.current.orders.filter(
      (o) => o.orderId !== targetBillId,
    );
    const saved = writeJoyBoyStore(
      { ...storeRef.current, orders: nextOrders },
      'joyboy',
    );
    storeRef.current = saved;
    setStore(saved);

    const savedToken =
      typeof window !== 'undefined'
        ? localStorage.getItem(`vamc_joyboy_token_${targetBillId}`) || undefined
        : undefined;
    void fetch('/api/joyboy/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        action: 'cancel_bill',
        cancelBillId: targetBillId,
        billToken: savedToken,
      }),
    })
      .then((res) => {
        if (res.ok) emitShopRealtimePing('joyboy');
      })
      .catch(() => {
        // Keep local cache if offline
      });

    setShowOrderPopup(false);
    notify(`Order ${targetBillId} cancelled`);
  };

  const cartCount = useMemo(
    () => cart.reduce((sum, c) => sum + c.quantity, 0),
    [cart],
  );

  const cartSubtotal = useMemo(
    () =>
      toRoundFigure(
        cart.reduce((sum, c) => {
          const base = toRoundFigure(c.item.price);
          const extra = getAddonPrice(c.addon);
          return sum + (base + extra) * c.quantity;
        }, 0),
      ),
    [cart],
  );

  const displayTotal = toRoundFigure(
    (activeRunningBill ? activeRunningBill.total : 0) + cartSubtotal,
  );

  const handleFinalAddToCart = async () => {
    if (!orderingEnabled) {
      notify('Not Available right now — Explore Menu only');
      return;
    }
    if (isSubmitting || cart.length === 0) return;
    if (
      !guest ||
      !isValidGuestName(guest.name) ||
      !isValidIndianMobile(guest.phone)
    ) {
      setShowGuestModal(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const latestBills = runningBillsRef.current;
      const latestStore = storeRef.current;
      const activeTable = guest.tableName || qrTableName;
      const currentBill =
        latestBills.find(
          (b) =>
            b.status === 'running' &&
            (myBillIdsRef.current.has(b.billId) ||
              isSameGuestIdentity(b, guest.name, guest.phone)),
        ) || null;

      const addedSummary = cart
        .map(
          (c) =>
            `${c.quantity}x ${c.item.name}${
              c.addon &&
              c.addon !== 'Standard' &&
              c.addon !== 'Classic (No Extra)'
                ? ` (${c.addon})`
                : ''
            }`,
        )
        .join(', ');
      const timeStr = new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      });

      let updatedBill: RunningBillRecord;
      let nextBills: RunningBillRecord[];

      if (currentBill) {
        const nextServeCode = currentBill.served
          ? generateServeCode()
          : currentBill.serveCode;

        updatedBill = {
          ...currentBill,
          serveCode: nextServeCode,
          guestName: guest.name,
          guestPhone: guest.phone,
          itemsSummary: mergeSummaryItems(currentBill.itemsSummary, addedSummary),
          total: toRoundFigure(currentBill.total + cartSubtotal),
          time: timeStr,
          status: 'running',
          served: false,
          verifiedSummary:
            currentBill.verifiedSummary ||
            (currentBill.served ? currentBill.itemsSummary : undefined),
          verifiedTotal:
            currentBill.verifiedTotal ??
            (currentBill.served ? Number(currentBill.total || 0) : undefined),
        };
        nextBills = latestBills.map((b) =>
          b.billId === currentBill.billId ? updatedBill : b,
        );
      } else {
        const billId = `JB-${randomFourDigits()}`;
        updatedBill = {
          billId,
          serveCode: generateServeCode(),
          guestName: guest.name,
          guestPhone: guest.phone,
          tableName: activeTable,
          itemsSummary: mergeSummaryItems('', addedSummary),
          total: cartSubtotal,
          time: timeStr,
          status: 'running',
          served: false,
        };
        nextBills = [updatedBill, ...latestBills];
      }

      myBillIdsRef.current.add(updatedBill.billId);
      syncRunningBills(nextBills);

      const existingOrderIdx = latestStore.orders.findIndex(
        (o) => o.orderId === updatedBill.billId,
      );

      const orderPayload = {
        orderId: updatedBill.billId,
        guestName: `${guest.name} (+91 ${guest.phone})`,
        tableOrMode: activeTable,
        itemsSummary: `[Code ${updatedBill.serveCode}] ${updatedBill.itemsSummary}`,
        total: updatedBill.total,
        time: timeStr,
        status: 'preparing' as const,
      };

      const nextOrders =
        existingOrderIdx > -1
          ? latestStore.orders.map((o, idx) =>
              idx === existingOrderIdx ? orderPayload : o,
            )
          : [orderPayload, ...latestStore.orders];

      const savedStore = { ...latestStore, orders: nextOrders };
      storeRef.current = savedStore;
      setStore(savedStore);

      let issuedToken: string | undefined;
      let serverConfirmed = false;
      try {
        const savedToken =
          typeof window !== 'undefined'
            ? localStorage.getItem(`vamc_joyboy_token_${updatedBill.billId}`) || undefined
            : undefined;
        const qt =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('qt') ||
              new URLSearchParams(window.location.search).get('t') ||
              undefined
            : undefined;
        const syncRes = await fetch('/api/joyboy/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'place_order',
            bill: updatedBill,
            addedItemsSummary: addedSummary,
            order: orderPayload,
            billToken: savedToken,
            qrToken: qt,
          }),
        });
        if (syncRes.ok) {
          serverConfirmed = true;
          const syncJson = (await syncRes.json().catch(() => ({}))) as {
            billToken?: string;
            serveCode?: string;
            bill?: RunningBillRecord;
            order?: typeof orderPayload;
          };
          issuedToken = syncJson.billToken;
          if (syncJson.bill) {
            const optimisticId = updatedBill.billId;
            updatedBill = syncJson.bill;
            myBillIdsRef.current.add(updatedBill.billId);
            const reconciledBills = [
              updatedBill,
              ...runningBillsRef.current.filter(
                (b) => b.billId !== optimisticId && b.billId !== updatedBill.billId,
              ),
            ];
            runningBillsRef.current = reconciledBills;
            setRunningBills(reconciledBills);
          } else if (syncJson.serveCode) {
            updatedBill = { ...updatedBill, serveCode: syncJson.serveCode };
          }
          if (syncJson.order) {
            const serverOrder = syncJson.order;
            const reconciledOrders = [
              serverOrder,
              ...storeRef.current.orders.filter(
                (o) => o.orderId !== updatedBill.billId && o.orderId !== serverOrder.orderId,
              ),
            ];
            const nextState = { ...storeRef.current, orders: reconciledOrders };
            storeRef.current = nextState;
            setStore(nextState);
          }
          if (issuedToken && typeof window !== 'undefined') {
            localStorage.setItem(`vamc_joyboy_token_${updatedBill.billId}`, issuedToken);
          }
          emitShopRealtimePing('joyboy');
        } else if (syncRes.status === 403) {
          setOrderingEnabled(false);
          setShowGuestModal(false);
          setShowOrderPopup(false);
          notify('Not Available right now ? Explore Menu only');
          return;
        } else {
          const failure = await syncRes.json().catch(() => ({}));
          notify(failure?.error || 'Order sync failed. Your cart is still available to retry.');
          return;
        }
      } catch (error) {
        console.error('[joyboy] Order sync failed:', error);
        notify('Order sync failed. Your cart is still available to retry.');
        return;
      }

      if (!serverConfirmed) return;

      try {
        const res = await fetch('/api/joyboy/serve-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tableId: activeTable,
            total: updatedBill.total,
            billId: updatedBill.billId,
            billToken: issuedToken,
          }),
        });
        if (!res.ok) {
          // Local broadcast & store sync remain active
        }
      } catch {
        // Local broadcast & store sync remain active
      }

      setCart([]);
      showTimedBanner(
        `Waiter Code ${updatedBill.serveCode} • Bill ${updatedBill.billId} (₹${updatedBill.total})`,
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const availableMenu = useMemo(
    () => store.menu.filter((m) => m.isAvailable),
    [store.menu],
  );

  const homeStarAndSpecialItems = useMemo(() => {
    const matches = availableMenu.filter(isStarOrSpecial);
    const list =
      matches.length >= 5 ? matches : [...matches, ...availableMenu];
    const unique: JoyBoyMenuItem[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        unique.push(item);
      }
      if (unique.length === 5) break;
    }
    return unique;
  }, [availableMenu]);

  const joyboyCategories = useMemo(
    () => getResolvedJoyBoyCategories(store),
    [store],
  );

  const filteredMenu = useMemo(() => {
    if (menuFilter === 'all') return availableMenu;
    return availableMenu.filter((m) => m.category === menuFilter);
  }, [availableMenu, menuFilter]);

  const currentPromo =
    activePromos[promoIndex % Math.max(1, activePromos.length)] || null;

  const heroRoundPrice = toRoundFigure(store.hero.heroPrice);

  const heroMenuItem = useMemo<JoyBoyMenuItem>(() => {
    const matched = availableMenu.find(
      (m) => m.name.toLowerCase() === store.hero.heroItemName.toLowerCase(),
    );
    if (matched) {
      return {
        ...matched,
        price: heroRoundPrice || toRoundFigure(matched.price),
        image: store.hero.heroImage || matched.image,
      };
    }
    return {
      id: 'hero-sig',
      name: store.hero.heroItemName,
      category: 'burgers',
      price: heroRoundPrice,
      rating: store.hero.heroRating,
      uniqueness: store.hero.heroUniqueness,
      description: store.hero.subtitle,
      image: store.hero.heroImage,
      isAvailable: true,
    };
  }, [availableMenu, store.hero, heroRoundPrice]);

  const placedBillLines = useMemo(
    () =>
      activeRunningBill
        ? parseSummaryLines(activeRunningBill.itemsSummary)
        : [],
    [activeRunningBill],
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-portal="joyboy"
        data-glass="light"
        className="min-h-[100svh] w-full text-[#060504] font-sans antialiased selection:bg-[#C54A17] selection:text-white overflow-x-clip relative isolate"
      >
        <div className="glass-bg" aria-hidden="true" />
        <MobileScreenShell className="pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast}
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.96 }}
              transition={iosButterSpring}
              className="fixed top-[calc(env(safe-area-inset-top)+0.75rem)] left-1/2 -translate-x-1/2 w-[min(22rem,calc(100vw-2rem))] z-[95] px-4 py-2 rounded-full glass text-[#060504] text-xs font-semibold flex items-center justify-center gap-2 text-center"
            >
              <CheckCircle2 className="w-4 h-4 glass-accent-text shrink-0" />
              <span>{toast}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {statusBanner && (
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.96 }}
              transition={iosButterSpring}
              className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[95] w-[min(32rem,calc(100vw-2rem))] px-4 py-2.5 rounded-2xl glass-strong text-[#060504] text-xs font-semibold flex items-center justify-center gap-2.5 text-center"
            >
              <TicketCheck className="w-4 h-4 glass-accent-text shrink-0" />
              <span className="truncate">{statusBanner}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* TOP PROMO BAR */}
        {currentPromo && (
          <div className="mx-2.5 mt-2 glass-nav px-2.5 py-1 flex items-center justify-between gap-2 text-[11px]">
            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.9 }}
              transition={iosButtonSpring}
              onClick={() =>
                setPromoIndex(
                  (prev) =>
                    (prev - 1 + activePromos.length) % activePromos.length,
                )
              }
              aria-label="Previous promo"
              className="w-10 h-10 rounded-full glass-btn flex items-center justify-center shrink-0 cursor-pointer min-h-[40px] min-w-[40px]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </motion.button>

            <div className="flex-1 flex items-center justify-center overflow-hidden min-w-0">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={currentPromo.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={iosUltraSmoothTab}
                  className="flex items-center gap-1.5 text-center truncate"
                >
                  <span className="glass-chip is-warn px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider shrink-0">
                    {currentPromo.badge}
                  </span>
                  <span className="font-medium truncate">
                    {currentPromo.text}
                  </span>
                </motion.div>
              </AnimatePresence>
            </div>

            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.9 }}
              transition={iosButtonSpring}
              onClick={() =>
                setPromoIndex((prev) => (prev + 1) % activePromos.length)
              }
              aria-label="Next promo"
              className="w-10 h-10 rounded-full glass-btn flex items-center justify-center shrink-0 cursor-pointer min-h-[40px] min-w-[40px]"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </motion.button>
          </div>
        )}

        {/* HEADER */}
        <header className="sticky top-2 z-30 mx-2.5 mt-2 glass-nav">
          <div className="w-full px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 shrink-0 order-1">
              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.9 }}
                transition={iosButtonSpring}
                onClick={() => router.push('/')}
                className="w-10 h-10 rounded-full glass-btn flex items-center justify-center text-[#060504] cursor-pointer min-h-[40px] min-w-[40px]"
                aria-label="Back to Hub"
              >
                <ArrowLeft className="w-4 h-4" />
              </motion.button>

              <button
                type="button"
                onClick={() => setActiveNav('home')}
                className="text-lg sm:text-2xl font-joyboy tracking-tight glass-accent-text cursor-pointer"
              >
                {store.hero.brandName}
              </button>

              <span className="glass-chip is-ok inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs sm:text-[11px] font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#6F8E30]" />
                {qrTableName}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 order-2">
              <LanguageToggle variant="joyboy" />
              {/* MY ORDERS BUTTON (POPUP RENDERED FIXED IN VIEWPORT) */}
              <div ref={orderPopupRef}>
                <motion.button
                  type="button"
                  data-my-orders-trigger="true"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.94 }}
                  transition={iosButtonSpring}
                  onClick={() => setShowOrderPopup((prev) => !prev)}
                  aria-label="Open My Orders"
                  aria-expanded={showOrderPopup}
                  className="relative h-9 px-3 rounded-full glass-btn flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                >
                  <ReceiptText className="w-3.5 h-3.5 glass-accent-text" />
                  <span>My Orders</span>
                  <span className="glass-accent-text font-extrabold tabular-nums">
                    • ₹{displayTotal}
                  </span>
                  {cartCount > 0 && (
                    <span className="min-w-4 h-4 px-1 rounded-full bg-[#C54A17] text-white text-xs font-black flex items-center justify-center">
                      {cartCount}
                    </span>
                  )}
                </motion.button>
              </div>

              {/* GUEST PILL + POPOVER */}
              <div ref={guestPopoverRef}>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.94 }}
                  transition={iosButtonSpring}
                  onClick={() => {
                    if (guest) {
                      setShowGuestPopover((prev) => !prev);
                    } else {
                      setShowGuestModal(true);
                    }
                  }}
                  className="h-9 flex items-center gap-1.5 pl-1.5 pr-2.5 rounded-full glass-btn text-xs font-bold text-[#060504] cursor-pointer min-h-[40px] min-w-[40px]"
                >
                  <span className="w-5 h-5 rounded-full bg-[#C54A17] text-white flex items-center justify-center shrink-0">
                    <User className="w-3 h-3" />
                  </span>
                  <span className="max-w-[96px] truncate">
                    {guest
                      ? guest.name
                      : checkedOutSession
                        ? `${checkedOutSession.name} • Left`
                        : 'Check-In'}
                  </span>
                </motion.button>

                <AnimatePresence>
                  {showGuestPopover && guest && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.95 }}
                      transition={iosButterSpring}
                      className="absolute right-0 top-full mt-2 w-[min(17rem,calc(100%-0.5rem))] rounded-2xl glass-modal p-3 z-50 space-y-2 text-xs"
                    >
                      <div className="glass-row flex items-center justify-between gap-2 pb-1.5">
                        <span className="text-xs font-black uppercase tracking-wider glass-accent-text">
                          Checked-In Guest
                        </span>
                        <span className="glass-chip is-ok px-2 py-0.5 rounded-full text-xs font-bold inline-flex items-center gap-1">
                          <MapPin className="w-2.5 h-2.5 text-[#6F8E30]" />
                          {guest.tableName}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <p className="font-extrabold text-[#060504] truncate">
                          {guest.name}
                        </p>
                        <p className="text-[11px] font-semibold glass-muted inline-flex items-center gap-1.5 tabular-nums">
                          <Phone className="w-3 h-3 glass-accent-text shrink-0" />
                          <span>+91 {guest.phone}</span>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setShowGuestPopover(false);
                          setGuestNameInput(guest.name);
                          setGuestPhoneInput(guest.phone);
                          setShowGuestModal(true);
                        }}
                        className="w-full py-1.5 rounded-xl glass-btn text-[#060504] text-[11px] font-bold transition-colors cursor-pointer min-h-[44px]"
                      >
                        Update Details
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <nav
              role="tablist"
              aria-label="JoyBoy navigation"
              className="w-full flex items-center justify-center gap-1 glass glass-nav-pill border border-[#FF6B2B]/65 p-1 order-3"
            >
              {(
                [
                  { id: 'home', label: 'Home' },
                  { id: 'menu', label: 'Menu' },
                ] as const
              ).map((item) => {
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveNav(item.id)}
                    className={`relative z-10 flex-1 px-4 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-colors cursor-pointer justify-center ${
                      active
                        ? 'text-[#B53D0E] font-extrabold'
                        : 'glass-muted hover:text-[#060504]'
                    } min-h-[44px]`}
                  >
                    {active && (
                      <motion.span
                        layoutId="joyboy-pos-header-pill"
                        transition={iosUltraSmoothTab}
                        className="absolute inset-0 rounded-full bg-white/85 border border-[#FF6B2B] shadow-[0_4px_14px_rgba(255,107,43,0.22)] -z-10"
                      />
                    )}
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* MAIN CONTENT */}
        <main className="relative z-10 w-full max-w-7xl mx-auto px-3 sm:px-6 pt-3.5 sm:pt-5">
          {checkedOutSession && !guest && (
            <div className="mb-4 rounded-2xl glass-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="glass-chip is-ok px-2.5 py-0.5 rounded-full text-emerald-900 font-bold uppercase tracking-wider">
                  Checked Out
                </span>
                <span className="font-bold text-[#060504]">
                  {checkedOutSession.name}
                </span>
                <span className="glass-muted">
                  • Payment completed &amp; session closed
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCheckedOutSession(null);
                  setGuestNameInput('');
                  setGuestPhoneInput('');
                  setGuestValidationError('');
                  setShowGuestModal(true);
                }}
                className="px-3 py-1.5 rounded-full glass-btn-primary text-[11px] font-bold cursor-pointer min-h-[38px]"
              >
                New Guest Check-In
              </button>
            </div>
          )}

          {!orderingEnabled && (
            <div className="mb-4 rounded-2xl glass-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="glass-chip is-danger px-2.5 py-0.5 rounded-full text-red-800 font-bold uppercase tracking-wider text-xs">
                  Not Available
                </span>
                <span className="font-medium">
                  Ordering is paused. Explore our menu or switch to an open counter:
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveNav('menu')}
                  className="px-3 py-1.5 rounded-full glass-btn-primary text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors min-h-[44px]"
                >
                  Explore Menu
                </button>
                <button
                  type="button"
                  onClick={() =>
                    router.push(`/table/${encodeURIComponent(qrTableName)}`)
                  }
                  className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 text-[11px] font-bold cursor-pointer transition-colors min-h-[44px]"
                >
                  Open Now: <span className="font-simha ml-1">Simha</span>
                </button>
                {deepthisOrderingOn && (
                  <button
                    type="button"
                    onClick={() =>
                      router.push(
                        `/deepthis?tableName=${encodeURIComponent(qrTableName)}`,
                      )
                    }
                    className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 text-[11px] font-bold cursor-pointer transition-colors min-h-[44px]"
                  >
                    Open Now: <span className="font-deepthis ml-1">Deepthi&apos;s</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <AnimatePresence mode="wait">
            {activeNav === 'home' && (
              <motion.div
                key="jb-tab-home"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-4 sm:space-y-5"
              >
                <div className="relative overflow-hidden w-full grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-6 items-center rounded-[26px] glass-card p-4 sm:p-6 md:p-8">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-20 -left-16 w-64 h-64 rounded-full bg-[#E9A03B]/10 blur-3xl"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-24 right-8 w-72 h-72 rounded-full bg-[#C54A17]/10 blur-3xl"
                  />

                  <div className="relative z-10 md:col-span-7 space-y-2.5 sm:space-y-3">
                    <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full glass-chip glass-accent-text text-xs font-bold uppercase tracking-wider">
                      <LiveFireCanvas />
                      <span>{store.hero.badgeText}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <FoodDietMark item={heroMenuItem} />
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#533B20]">
                        {store.hero.heroItemName}
                      </span>
                    </div>

                    <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-[#060504] leading-[1.06] uppercase">
                      {store.hero.headlineTop}{' '}
                      <span className="glass-accent-text">
                        {store.hero.headlineAccent}
                      </span>
                    </h1>

                    <p className="text-xs sm:text-sm glass-muted leading-relaxed max-w-xl">
                      {store.hero.subtitle}
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {orderingEnabled ? (
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.95 }}
                          transition={iosButtonSpring}
                          onClick={() => handleAddAndOpenPopup(heroMenuItem, 1)}
                          className="px-4 py-2.5 rounded-2xl glass-btn-primary font-bold text-xs uppercase tracking-wider cursor-pointer min-h-[44px]"
                        >
                          {store.hero.ctaText} • ₹{heroRoundPrice}
                        </motion.button>
                      ) : (
                        <span className="glass-chip px-4 py-2.5 rounded-2xl font-bold text-xs uppercase tracking-wider">
                          Not Available
                        </span>
                      )}

                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.95 }}
                        transition={iosButtonSpring}
                        onClick={() => setActiveNav('menu')}
                        className="px-4 py-2.5 rounded-2xl glass-btn text-[#060504] font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                      >
                        <span>{orderingEnabled ? 'Full Menu' : 'Explore Menu'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </motion.button>
                    </div>
                  </div>

                  <div className="relative z-10 md:col-span-5 flex items-center justify-center">
                    <div className="relative w-full flex items-center justify-center py-1">
                      <div className="absolute inset-6 rounded-full bg-gradient-to-tr from-[#C54A17]/20 via-[#E9A03B]/15 to-transparent blur-3xl pointer-events-none" />
                      <img
                        src={store.hero.heroImage}
                        alt={store.hero.heroItemName}
                        className="relative z-10 w-44 h-44 sm:w-52 sm:h-52 md:w-64 md:h-64 object-contain drop-shadow-[0_24px_28px_rgba(6,5,4,0.28)] select-none"
                      />
                      <div className="absolute top-0 right-1 z-20 px-2.5 py-0.5 rounded-full bg-[#C54A17] text-white text-xs font-black flex items-center gap-1 shadow-md">
                        <Star className="w-3 h-3 fill-white" />
                        <span>{store.hero.heroRating.toFixed(1)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <RealSparklesIcon />
                      <h2 className="text-xs sm:text-sm font-black text-[#060504] uppercase tracking-wide">
                        Star Items &amp; Specials
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveNav('menu')}
                      className="text-xs font-bold glass-accent-text hover:underline cursor-pointer"
                    >
                      All items in Menu →
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-4">
                    {homeStarAndSpecialItems.map((item) => {
                      const qty = getCardQty(item.id);
                      const price = toRoundFigure(item.price);
                      return (
                        <motion.div
                          key={item.id}
                          whileHover={{ y: -2 }}
                          transition={iosButtonSpring}
                          className="relative overflow-hidden min-w-0 p-3.5 rounded-[22px] glass-card flex flex-col justify-between gap-2.5 group"
                        >
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute -top-8 -left-8 w-28 h-28 rounded-full bg-gradient-to-br from-[#E9A03B]/20 via-[#C54A17]/12 to-transparent blur-2xl transition-opacity duration-300 group-hover:opacity-100 opacity-75"
                          />

                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <img
                              src={item.image}
                              alt={item.name}
                              className="w-12 h-12 object-contain drop-shadow-[0_8px_12px_rgba(197,74,23,0.16)] select-none shrink-0"
                            />
                            <div className="flex items-center gap-1.5 shrink-0">
                              <FoodDietMark item={item} />
                              <span className="px-2 py-0.5 rounded-full glass-chip text-[#060504] text-xs font-extrabold inline-flex items-center gap-0.5">
                                <Star className="w-2.5 h-2.5 text-[#E9A03B] fill-[#E9A03B]" />
                                {item.rating.toFixed(1)}
                              </span>
                            </div>
                          </div>

                          <div className="relative z-10 min-w-0">
                            <span className="text-xs font-bold uppercase tracking-wider glass-accent-text block truncate">
                              {item.uniqueness || 'Special'}
                            </span>
                            <h3 className="text-xs sm:text-sm font-extrabold text-[#060504] truncate">
                              {item.name}
                            </h3>
                            <span className="text-xs font-black glass-accent-text tabular-nums">
                              ₹{price}
                            </span>
                          </div>

                          <div className="glass-row relative z-10 flex items-center justify-between gap-1.5 pt-1.5">
                            <div className="flex items-center gap-1">
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.85 }}
                                transition={iosButtonSpring}
                                onClick={() => adjustCardQty(item.id, -1)}
                                aria-label="Decrease item quantity"
                                className="glass-btn p-0 w-10 h-10 rounded-full flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                              >
                                <Minus className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                              </motion.button>
                              <span className="w-4 text-center text-xs font-extrabold tabular-nums">
                                {qty}
                              </span>
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.85 }}
                                transition={iosButtonSpring}
                                onClick={() => adjustCardQty(item.id, 1)}
                                aria-label="Increase item quantity"
                                className="w-10 h-10 p-0 rounded-full glass-btn-primary flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.75] shrink-0" />
                              </motion.button>
                            </div>

                            {orderingEnabled ? (
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.9 }}
                                transition={iosButtonSpring}
                                onClick={() => handleAddAndOpenPopup(item, qty)}
                                className="min-h-[38px] px-3.5 rounded-full glass-btn-primary text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                              >
                                <ShoppingBag className="w-3 h-3" />
                                <span>Add</span>
                              </motion.button>
                            ) : (
                              <span className="glass-chip min-h-[32px] px-2.5 rounded-full text-[11px] font-bold flex items-center whitespace-nowrap shrink-0">
                                Not Available
                              </span>
                            )}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}

            {/* MENU PAGE WITH SMOOTH SHARED-PILL TAB SWITCHING & GRID TRANSITIONS */}
            {activeNav === 'menu' && (
              <motion.div
                key="jb-tab-menu"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                <div className="flex flex-col gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider glass-accent-text">
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Complete Menu • {qrTableName}</span>
                    </span>
                    <h2 className="text-xl font-black text-[#060504] tracking-tight">
                      {joyboyCategories.map((c) => c.label).join(', ')}
                    </h2>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Menu categories"
                    className="sticky top-[8.25rem] sm:top-[7.25rem] z-20 -mx-1 px-1 py-1.5 w-[calc(100%+0.5rem)] flex items-center gap-2 sm:gap-2.5 overflow-x-auto no-scrollbar scroll-smooth"
                  >
                    {[
                      { id: 'all', label: 'All' },
                      ...joyboyCategories,
                    ].map((cat) => {
                      const active = menuFilter === cat.id;
                      return (
                        <motion.button
                          key={cat.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          whileHover={{ y: -1 }}
                          whileTap={{ scale: 0.96 }}
                          transition={iosButtonSpring}
                          onClick={() => setMenuFilter(cat.id)}
                          className={`shrink-0 px-4 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap transition-colors duration-200 cursor-pointer min-h-[44px] border ${
                            active
                              ? 'bg-[#C54A17] text-white border-[#A5390D] shadow-[0_6px_18px_rgba(197,74,23,0.34)]'
                              : 'glass border-[#FF6B2B]/45 text-[#060504]/80 hover:text-[#060504] hover:border-[#FF6B2B]/80 shadow-[0_4px_12px_rgba(6,5,4,0.08)]'
                          }`}
                        >
                          {cat.label}
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={`menu-grid-${menuFilter}`}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 gap-y-10 pt-4"
                  >
                    {filteredMenu.map((item, idx) => {
                      const qty = getCardQty(item.id);
                      const price = toRoundFigure(item.price);
                      return (
                        <motion.article
                          key={item.id}
                          initial={{ opacity: 0, y: 12, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ ...iosUltraSmoothTab, delay: Math.min(idx * 0.04, 0.24) }}
                          whileHover={{ y: -3, transition: iosButtonSpring }}
                          className="relative mt-4 rounded-[28px] glass-card p-5 sm:p-6 overflow-visible flex flex-col justify-between will-change-transform"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2.5">
                              <img
                                src={safeImageUrl(item.image, DEFAULT_JOYBOY_STATE.hero.heroImage)}
                                alt={item.name}
                                className="-mt-11 w-24 h-24 sm:w-28 sm:h-28 object-contain rounded-2xl drop-shadow-[0_18px_20px_rgba(6,5,4,0.22)] select-none"
                              />

                              <div className="flex flex-col items-end gap-2">
                                <div className="flex items-center gap-1.5">
                                  <FoodDietMark item={item} />
                                  <span className="px-2.5 py-0.5 rounded-full glass-chip text-xs font-extrabold text-[#060504] flex items-center gap-1">
                                    <Star className="w-3 h-3 text-[#E9A03B] fill-[#E9A03B]" />
                                    <span>{item.rating.toFixed(1)}</span>
                                  </span>
                                </div>

                                <div className="flex items-center gap-1">
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.85 }}
                                    transition={iosButtonSpring}
                                    onClick={() => adjustCardQty(item.id, -1)}
                                    aria-label="Decrease quantity"
                                    className="w-10 h-10 p-0 rounded-full glass-btn text-[#060504] flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                                  >
                                    <Minus className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                                  </motion.button>
                                  <span className="w-5 text-center text-xs font-extrabold tabular-nums">
                                    {qty}
                                  </span>
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.85 }}
                                    transition={iosButtonSpring}
                                    onClick={() => adjustCardQty(item.id, 1)}
                                    aria-label="Increase quantity"
                                    className="w-10 h-10 p-0 rounded-full glass-btn-primary flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                                  >
                                    <Plus className="w-3.5 h-3.5 stroke-[2.75] shrink-0" />
                                  </motion.button>
                                </div>
                              </div>
                            </div>

                            <div className="mt-3 space-y-1">
                              <span className="text-xs font-bold uppercase tracking-wider glass-accent-text block truncate">
                                {item.uniqueness}
                              </span>
                              <h3 className="text-base sm:text-lg font-extrabold text-[#060504]">
                                {item.name}
                              </h3>
                              <p className="text-xs glass-muted leading-relaxed line-clamp-2">
                                {item.description}
                              </p>
                            </div>
                          </div>

                          <div className="glass-row pt-4 mt-4 flex items-center justify-between gap-2">
                            <span className="text-lg sm:text-xl font-black text-[#060504] tabular-nums">
                              ₹{price}
                            </span>

                            {orderingEnabled ? (
                              <motion.button
                                type="button"
                                whileHover={{ scale: 1.03 }}
                                whileTap={{ scale: 0.92 }}
                                transition={iosButtonSpring}
                                onClick={() => handleAddAndOpenPopup(item, qty)}
                                className="px-4 py-2 rounded-xl glass-btn-primary text-xs font-bold flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                              >
                                <ShoppingBag className="w-3.5 h-3.5" />
                                <span>Add</span>
                              </motion.button>
                            ) : (
                              <span className="glass-chip px-3 py-1.5 rounded-xl text-[11px] font-bold">
                                Not Available
                              </span>
                            )}
                          </div>
                        </motion.article>
                      );
                    })}
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* FLOATING BAR FOR "MY ORDERS" ACROSS ALL TABS */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={iosButterSpring}
          className="fixed bottom-3.5 inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
        >
          {orderingEnabled ? (
            <div className="glass-nav glass-nav-bottom glass pointer-events-auto w-full max-w-[420px] md:max-w-xl rounded-2xl px-3.5 py-2 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#C54A17] text-white flex items-center justify-center shrink-0">
                  <ReceiptText className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <span className="text-xs font-black text-[#060504] block truncate">
                    My Orders •{' '}
                    {cartCount > 0
                      ? `${cartCount} New`
                      : activeRunningBill
                      ? `${activeRunningBill.billId} (${activeRunningBill.serveCode})`
                      : '0 Items'}
                  </span>
                  <span className="text-[11px] glass-accent-text font-bold tabular-nums">
                    Running Total: ₹{displayTotal}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={iosButtonSpring}
                  onClick={() => setShowOrderPopup(true)}
                  className="px-2.5 sm:px-3 py-1.5 rounded-xl glass-btn text-[11px] sm:text-xs font-bold cursor-pointer min-h-[40px] whitespace-nowrap"
                >
                  View Order
                </motion.button>
                {cart.length > 0 && (
                  <motion.button
                    type="button"
                    disabled={isSubmitting}
                    whileTap={{ scale: 0.94 }}
                    transition={iosButtonSpring}
                    onClick={() => void handleFinalAddToCart()}
                    className="px-2.5 sm:px-3 py-1.5 rounded-xl glass-btn-primary text-[11px] sm:text-xs font-bold cursor-pointer disabled:opacity-50 min-h-[40px] whitespace-nowrap"
                  >
                    {isSubmitting ? 'Saving...' : 'Add to Cart'}
                  </motion.button>
                )}
              </div>
            </div>
          ) : (
            <div className="glass-nav glass-nav-bottom glass pointer-events-auto w-full max-w-[416px] md:max-w-xl px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setActiveNav('menu')}
                className="px-3.5 py-2 rounded-full glass-btn-primary font-bold whitespace-nowrap cursor-pointer transition-colors min-h-[40px]"
              >
                Explore Menu
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    router.push(`/table/${encodeURIComponent(qrTableName)}`)
                  }
                  className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 font-bold whitespace-nowrap cursor-pointer transition-colors min-h-[40px]"
                >
                  <span className="font-simha">Simha</span>
                </button>
                {deepthisOrderingOn && (
                  <button
                    type="button"
                    onClick={() =>
                      router.push(
                        `/deepthis?tableName=${encodeURIComponent(qrTableName)}`,
                      )
                    }
                    className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 font-bold whitespace-nowrap cursor-pointer transition-colors min-h-[40px]"
                  >
                    <span className="font-deepthis">Deepthi&apos;s</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </motion.div>

        {/* FIXED VIEWPORT MY ORDERS POPUP */}
        <AnimatePresence>
          {showOrderPopup && (
            <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.5rem)] z-[70] flex justify-center px-3 pointer-events-none">
              <motion.div
                ref={orderPopupPanelRef}
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={iosButterSpring}
                className="pointer-events-auto w-full max-w-[420px] max-h-[min(460px,calc(100dvh-7.5rem))] rounded-3xl glass-modal flex flex-col overflow-hidden text-xs shadow-2xl"
              >
                <div className="glass-row px-4 py-3 flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-black text-[#060504]">
                        My Orders
                      </span>
                      {activeRunningBill && (
                        <span className="glass-chip is-warn px-2 py-0.5 rounded-full font-black tracking-wider text-xs">
                          {activeRunningBill.serveCode}
                        </span>
                      )}
                    </div>
                    <p className="text-xs glass-muted truncate">
                      {guest
                        ? `${guest.name}${guest.phone ? ` • +91 ${guest.phone}` : ''} • ${guest.tableName}`
                        : qrTableName}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setShowOrderPopup(false);
                        setActiveNav('menu');
                      }}
                      className="px-2.5 py-1 rounded-full glass-btn text-[#060504] text-xs font-bold transition-colors cursor-pointer min-h-[44px]"
                    >
                      + Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowOrderPopup(false)}
                      aria-label="Close My Orders popup"
                      className="w-10 h-10 p-0 rounded-full glass-btn text-[#060504] flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 space-y-3 [scrollbar-width:thin] [scrollbar-color:#DECFC4_transparent]">
                  {cart.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-xs font-black uppercase tracking-wider glass-accent-text block">
                        New Items
                      </span>
                      {cart.map((entry, idx) => {
                        const extra = getAddonPrice(entry.addon);
                        const lineTotal = toRoundFigure(
                          (toRoundFigure(entry.item.price) + extra) *
                            entry.quantity,
                        );
                        return (
                          <div
                            key={`${entry.item.id}-${idx}`}
                            className="p-2.5 rounded-2xl glass-card flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <FoodDietMark item={entry.item} />
                                <span className="font-bold text-[#060504] truncate">
                                  {entry.item.name}
                                </span>
                              </div>
                              <span className="text-xs glass-muted block truncate">
                                {entry.addon || 'Classic (No Extra)'}
                              </span>
                              <span className="text-[11px] font-extrabold glass-accent-text tabular-nums">
                                ₹{lineTotal}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  openCustomizeForItem(entry.item, idx)
                                }
                                className="px-2.5 py-1 rounded-lg glass-btn text-[#060504] text-xs font-bold cursor-pointer min-h-[34px]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                aria-label="Decrease quantity"
                                onClick={() => updateCartQty(idx, -1)}
                                className="glass-btn w-8 h-8 p-0 rounded-lg flex items-center justify-center cursor-pointer min-h-[34px] min-w-[34px]"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-4 text-center font-bold tabular-nums">
                                {entry.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label="Increase quantity"
                                onClick={() => updateCartQty(idx, 1)}
                                className="w-8 h-8 p-0 rounded-lg glass-btn-primary flex items-center justify-center cursor-pointer min-h-[34px] min-w-[34px]"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeCartItem(idx)}
                                aria-label="Delete item"
                                className="glass-chip is-danger w-8 h-8 p-0 rounded-lg text-red-700 flex items-center justify-center cursor-pointer min-h-[34px] min-w-[34px]"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {activeRunningBill && (
                    <div className="space-y-2">
                      <div className="px-3 py-2 rounded-2xl glass flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-bold uppercase tracking-wider glass-muted block">
                            Waiter Code
                          </span>
                          <span className="text-sm font-black tracking-widest glass-accent-text">
                            {activeRunningBill.serveCode}
                          </span>
                        </div>

                        <div className="text-right">
                          <span className="text-xs glass-muted block">
                            {activeRunningBill.billId}
                          </span>
                          {isBillVerifiedByWaiter ? (
                            <span className="glass-chip is-ok inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-emerald-900 text-[11px] font-bold">
                              <Lock className="w-2.5 h-2.5" />
                              Accepted
                            </span>
                          ) : (
                            <span className="glass-chip is-warn inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold">
                              <Clock className="w-2.5 h-2.5" />
                              Pending Verify
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {placedBillLines.map((line, idx) => (
                          <div
                            key={`${line.name}-${idx}`}
                            className="p-2.5 rounded-2xl glass-card flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-[#060504] block truncate">
                                {line.qty}x {line.name}
                              </span>
                              {line.addon && (
                                <span className="text-xs glass-accent-text font-semibold block truncate">
                                  {line.addon}
                                </span>
                              )}
                            </div>

                            {!isBillVerifiedByWaiter ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label="Decrease placed quantity"
                                  onClick={() =>
                                    handleAdjustPlacedLineQty(idx, -1)
                                  }
                                  className="glass-btn w-8 h-8 p-0 rounded-lg flex items-center justify-center cursor-pointer min-h-[34px] min-w-[34px]"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-4 text-center font-bold tabular-nums">
                                  {line.qty}
                                </span>
                                <button
                                  type="button"
                                  aria-label="Increase placed quantity"
                                  onClick={() =>
                                    handleAdjustPlacedLineQty(idx, 1)
                                  }
                                  className="w-8 h-8 p-0 rounded-lg glass-btn-primary flex items-center justify-center cursor-pointer min-h-[34px] min-w-[34px]"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleAdjustPlacedLineQty(
                                      idx,
                                      -line.qty,
                                    )
                                  }
                                  aria-label="Delete placed item"
                                  className="glass-chip is-danger w-8 h-8 p-0 rounded-lg text-red-700 flex items-center justify-center cursor-pointer min-h-[34px] min-w-[34px]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full glass-chip text-xs font-bold shrink-0">
                                Locked
                              </span>
                            )}
                          </div>
                        ))}
                      </div>

                      {!isBillVerifiedByWaiter && (
                        <button
                          type="button"
                          onClick={handleCancelActiveRunningBill}
                          className="glass-chip is-danger w-full py-1.5 rounded-xl text-red-700 text-xs font-bold cursor-pointer transition-colors min-h-[44px] justify-center"
                        >
                          Cancel Order
                        </button>
                      )}
                    </div>
                  )}

                  {cart.length === 0 && !activeRunningBill && (
                    <div className="py-8 text-center space-y-2">
                      <p className="font-bold text-[#060504]">
                        No items yet
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setShowOrderPopup(false);
                          setActiveNav('menu');
                        }}
                        className="px-3.5 py-1.5 rounded-xl glass-btn-primary text-[11px] font-bold cursor-pointer min-h-[44px]"
                      >
                        Browse Menu
                      </button>
                    </div>
                  )}
                </div>

                <div className="glass-row px-4 py-3 space-y-2 shrink-0">
                  <div className="flex items-center justify-between font-black text-[#060504]">
                    <span>Total</span>
                    <span className="text-sm glass-accent-text tabular-nums">
                      ₹{displayTotal}
                    </span>
                  </div>

                  {cart.length > 0 ? (
                    <button
                      type="button"
                      disabled={isSubmitting || !orderingEnabled}
                      onClick={() => void handleFinalAddToCart()}
                      className="w-full py-2 rounded-xl glass-btn-primary font-bold text-[11px] uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]"
                    >
                      {!orderingEnabled
                        ? 'Not Available • Explore Menu'
                        : isSubmitting
                        ? 'Submitting...'
                        : activeRunningBill
                        ? `Add to Bill • ₹${displayTotal}`
                        : `Place Order • ₹${displayTotal}`}
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 text-xs glass-muted">
                      <ShieldCheck className="w-3.5 h-3.5 glass-accent-text shrink-0" />
                      <span className="truncate">
                        Active until Megamind marks Paid.
                      </span>
                    </div>
                  )}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* GUEST CHECK-IN MODAL */}
        <AnimatePresence>
          {showGuestModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => {
                if (guest) setShowGuestModal(false);
              }}
              className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-2.5 sm:p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 12 }}
                transition={iosButterSpring}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-[28px] glass-modal grid grid-cols-1 max-h-[92dvh] overflow-y-auto will-change-transform"
              >
                <div className="p-5 flex flex-col justify-between space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-[#C54A17] text-white flex items-center justify-center">
                        <Utensils className="w-4 h-4" />
                      </span>
                      <span className="text-lg sm:text-xl font-joyboy tracking-tight glass-accent-text">
                        {store.hero.brandName}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="px-3 py-1 rounded-full glass-chip is-warn text-[11px] font-bold">
                        {qrTableName}
                      </span>
                      {guest && (
                        <button
                          type="button"
                          onClick={() => setShowGuestModal(false)}
                          aria-label="Close check-in modal"
                          className="w-10 h-10 rounded-full glass-btn flex items-center justify-center text-[#533B20] cursor-pointer min-h-[40px] min-w-[40px]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-lg sm:text-2xl font-black text-[#060504] tracking-tight">
                      QR Check-In • {qrTableName}
                    </h3>
                    <p className="text-xs glass-muted leading-relaxed">
                      Enter your name and 10-digit Indian mobile number to
                      start your personal running bill.
                    </p>
                  </div>

                  {guestValidationError && (
                    <div className="glass-chip is-danger p-2.5 rounded-xl text-red-700 text-xs font-semibold w-full">
                      {guestValidationError}
                    </div>
                  )}

                  <form onSubmit={handleSaveGuest} className="space-y-3 text-xs">
                    <div>
                      <label className="font-bold text-[#060504] block mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={45}
                        placeholder="Enter your name"
                        value={guestNameInput}
                        onChange={(e) => {
                          setGuestValidationError('');
                          setGuestNameInput(normalizeGuestName(e.target.value));
                        }}
                        className="min-h-[42px] glass-input rounded-2xl px-3.5 py-2 text-sm text-[#060504] outline-none"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-[#060504] block mb-1">
                        Mobile Number (+91)
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="min-h-[42px] px-3 rounded-2xl glass text-sm font-bold text-[#060504] flex items-center select-none">
                          +91
                        </span>
                        <input
                          type="tel"
                          required
                          inputMode="numeric"
                          maxLength={10}
                          placeholder="9876543210"
                          value={guestPhoneInput}
                          onChange={(e) => {
                            setGuestValidationError('');
                            const digits = e.target.value
                              .replace(/\D/g, '')
                              .slice(0, 10);
                            setGuestPhoneInput(digits);
                          }}
                          className="flex-1 min-h-[42px] glass-input rounded-2xl px-3.5 py-2 text-sm text-[#060504] tabular-nums outline-none"
                        />
                      </div>
                    </div>

                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.96 }}
                      transition={iosButtonSpring}
                      disabled={
                        !isValidGuestName(guestNameInput) ||
                        !isValidIndianMobile(guestPhoneInput)
                      }
                      className="w-full min-h-[44px] mt-1 py-2.5 rounded-2xl glass-btn-primary font-bold text-xs uppercase tracking-wider cursor-pointer disabled:opacity-45"
                    >
                      Continue to Order
                    </motion.button>
                  </form>
                </div>

                <div className="hidden glass p-6 flex-col justify-between items-center text-center rounded-l-none">
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="glass-chip is-warn px-3.5 py-1 rounded-full text-xs font-black tracking-wide">
                      {qrTableName}
                    </span>
                    <span className="text-xs font-joyboy uppercase tracking-wider glass-muted">
                      {store.hero.brandName}
                    </span>
                  </div>

                  <img
                    src={store.hero.heroImage}
                    alt={store.hero.heroItemName}
                    className="w-36 h-36 object-contain drop-shadow-[0_20px_24px_rgba(0,0,0,0.28)]"
                  />

                  <div>
                    <h4 className="text-sm font-extrabold">
                      {store.hero.heroItemName}
                    </h4>
                    <p className="text-xs glass-muted">₹{heroRoundPrice}</p>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ITEM ADD-ONS POPUP */}
        <AnimatePresence>
          {selectedItemDetail && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => {
                setEditingCartIndex(null);
                setSelectedItemDetail(null);
              }}
              className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 12 }}
                transition={iosButterSpring}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-[28px] glass-modal max-h-[90dvh] overflow-y-auto will-change-transform"
              >
                <div className="glass-row relative h-36 sm:h-40 flex items-center justify-center p-4">
                  <img
                    src={safeImageUrl(selectedItemDetail.image, DEFAULT_JOYBOY_STATE.hero.heroImage)}
                    alt={selectedItemDetail.name}
                    className="h-28 sm:h-32 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCartIndex(null);
                      setSelectedItemDetail(null);
                    }}
                    className="absolute top-3 right-3 w-10 h-10 rounded-full glass-btn text-[#060504] flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <FoodDietMark item={selectedItemDetail} />
                      <span className="text-[11px] font-bold uppercase glass-accent-text">
                        {selectedItemDetail.uniqueness}
                      </span>
                    </div>
                    <h3 className="text-base font-black text-[#060504] mt-1">
                      {selectedItemDetail.name}
                    </h3>
                    <p className="text-xs glass-muted mt-1 leading-relaxed">
                      Choose extras &amp; add-ons tailored for this item:
                    </p>
                  </div>

                  {(() => {
                    const addonOptions = getAddonsForItem(selectedItemDetail);
                    const formattedSelection = formatJoyBoyAddonCounts(
                      selectedAddonCounts,
                      addonOptions,
                    );
                    const extrasUnitTotal = getAddonPrice(formattedSelection);
                    const qtyToUse =
                      editingCartIndex !== null && cart[editingCartIndex]
                        ? cart[editingCartIndex].quantity
                        : getCardQty(selectedItemDetail.id);
                    const finalUnitTotal =
                      toRoundFigure(selectedItemDetail.price) + extrasUnitTotal;
                    const finalPrice = toRoundFigure(finalUnitTotal * qtyToUse);

                    return (
                      <>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <button
                              type="button"
                              onClick={() => setSelectedAddonCounts({})}
                              data-active={extrasUnitTotal === 0 ? 'true' : undefined}
                              className={`glass-chip px-3 py-1.5 rounded-full font-bold cursor-pointer ${
                                extrasUnitTotal === 0
                                  ? 'border-[#E9A03B] text-[#060504]'
                                  : 'text-[#533B20]'
                              }`}
                            >
                              Classic (No Extra)
                            </button>
                            {extrasUnitTotal > 0 && (
                              <span className="font-extrabold glass-accent-text tabular-nums">
                                Extras: +₹{extrasUnitTotal} / item
                              </span>
                            )}
                          </div>

                          <div className="space-y-2">
                            {addonOptions
                              .filter((opt) => opt.price > 0)
                              .map((opt) => {
                                const addonQty = selectedAddonCounts[opt.label] || 0;
                                const active = addonQty > 0;
                                return (
                                  <div
                                    key={opt.label}
                                    data-active={active ? 'true' : undefined}
                                    className={`glass-chip px-3 py-2 rounded-2xl flex items-center justify-between gap-2 text-xs ${
                                      active
                                        ? 'border-[#E9A03B] text-[#060504] font-bold'
                                        : 'text-[#533B20]'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <span className="block font-bold leading-snug truncate">
                                        {opt.label}
                                      </span>
                                      {addonQty > 0 && (
                                        <span className="text-[11px] font-extrabold glass-accent-text tabular-nums">
                                          {addonQty} × ₹{opt.price} = +₹{addonQty * opt.price}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Decrease ${opt.label}`}
                                        disabled={addonQty <= 0}
                                        onClick={() => adjustAddonCount(opt.label, -1)}
                                        className="glass-btn w-8 h-8 p-0 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        <Minus className="w-3.5 h-3.5" />
                                      </button>
                                      <span className="w-5 text-center font-black tabular-nums text-[#060504]">
                                        {addonQty}
                                      </span>
                                      <button
                                        type="button"
                                        aria-label={`Increase ${opt.label}`}
                                        onClick={() => adjustAddonCount(opt.label, 1)}
                                        className="glass-btn-primary w-8 h-8 p-0 rounded-full flex items-center justify-center cursor-pointer"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        </div>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          transition={iosButtonSpring}
                          onClick={() => {
                            const itemId = selectedItemDetail.id;
                            const nextAddonLabel = formattedSelection;
                            setCart((prev) => {
                              if (editingCartIndex !== null && prev[editingCartIndex]) {
                                return prev.map((c, idx) =>
                                  idx === editingCartIndex
                                    ? { ...c, addon: nextAddonLabel }
                                    : c,
                                );
                              }
                              const matchIdx = prev.findIndex(
                                (c) =>
                                  c.item.id === itemId &&
                                  (c.addon || 'Classic (No Extra)') ===
                                    nextAddonLabel,
                              );
                              if (matchIdx > -1) {
                                return prev.map((c, idx) =>
                                  idx === matchIdx
                                    ? { ...c, quantity: c.quantity + qtyToUse }
                                    : c,
                                );
                              }
                              return [
                                ...prev,
                                {
                                  item: selectedItemDetail,
                                  quantity: qtyToUse,
                                  addon: nextAddonLabel,
                                },
                              ];
                            });
                            setEditingCartIndex(null);
                            setSelectedItemDetail(null);
                            notify(
                              `Added ${selectedItemDetail.name} (${nextAddonLabel})`,
                            );
                          }}
                          className="w-full py-3 rounded-2xl glass-btn-primary font-bold text-xs uppercase tracking-wider cursor-pointer min-h-[44px]"
                        >
                          Confirm &amp; Keep in Order • ₹{finalPrice}
                        </motion.button>
                      </>
                    );
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        </MobileScreenShell>
      </div>
    </MotionConfig>
  );
}
