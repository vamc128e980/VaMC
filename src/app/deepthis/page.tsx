'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { escapeIlikePattern } from '@/lib/validation';
import {
  Plus,
  Minus,
  ReceiptText,
  Star,
  X,
  CheckCircle2,
  Trash2,
  MapPin,
  Phone,
  User,
  ShoppingBag,
  Pencil,
  Ban,
  Lock,
  Clock,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  DeepthiCategory,
  DeepthiMenuItem,
  DEFAULT_DEEPTHI_CATEGORIES,
  DEFAULT_DEEPTHI_MENU,
  STORAGE_KEYS,
} from '@/lib/deepthis-catalog';
import {
  DEEPTHIS_ORDERING_KEY,
  JOYBOY_ORDERING_KEY,
  fetchServerShopStatus,
} from '@/lib/shop-status-client';
import {
  emitShopRealtimePing,
  subscribeShopRealtimePing,
} from '@/lib/realtime';
import { safeImageUrl } from '@/lib/format';
import {
  isSameMaskedOrFullGuestIdentity as isSameGuestIdentity,
  mergeSummaryItems,
} from '@/lib/order-merge';
import { MobileScreenShell } from '@/components/LiquidGlass';
import { LanguageToggle } from '@/components/LanguageToggle';

type DeepthiViewTab = 'home' | 'menu';

interface DeepthiHeroConfig {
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

interface DeepthiPromoEntry {
  id: string;
  title: string;
  code: string;
  discountText: string;
  active: boolean;
}

interface DeepthiHeroBannerEntry {
  id: string;
  headline: string;
  subtext: string;
  image?: string;
}

interface CartEntry {
  item: DeepthiMenuItem;
  qty: number;
  note?: string;
}

interface RunningBillRecord {
  billId: string;
  serveCode: string;
  guestName: string;
  guestPhone: string;
  tableName: string;
  itemsSummary: string;
  total: number;
  time: string;
  status: 'running' | 'paid';
  served: boolean;
  verifiedSummary?: string;
  verifiedTotal?: number;
}

interface GuestProfile {
  name: string;
  phone: string;
  tableName: string;
}

interface ParsedBillLine {
  qty: number;
  name: string;
  note: string | null;
}

const HERO_CONFIG_KEY = 'vamc_deepthis_hero_config_v1';
const RUNNING_BILLS_KEY = 'vamc_deepthis_qr_running_bills_v1';
const GUEST_PROFILE_KEY = 'vamc_deepthis_qr_guest_v1';
const GUEST_SESSION_FLAG_KEY = 'vamc_deepthis_qr_scan_checked_v1';

const DEFAULT_HERO: DeepthiHeroConfig = {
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

const FALLBACK_DISH_IMAGE =
  'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=700&q=80';

const smoothEase = [0.22, 1, 0.36, 1] as const;

const tabPillSpring = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.65,
};

const cardSpring = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 32,
  mass: 0.75,
};

function getDishImageSrc(
  item: Partial<DeepthiMenuItem> & { image?: string },
): string {
  return safeImageUrl(item.image, FALLBACK_DISH_IMAGE);
}

function sanitizeExplicitTableName(rawParam: string | null): string | null {
  const cleaned = (rawParam || '').replace(/[\r\n\t<>]/g, '').trim().slice(0, 64);
  if (!cleaned) return null;
  if (/^(table\s*)?\d+$/i.test(cleaned)) return null;
  return cleaned;
}

function randomDigits(min: number, maxExclusive: number): number {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return min + (arr[0] % (maxExclusive - min));
  }
  return Math.floor(min + Math.random() * (maxExclusive - min));
}

function isValidIndianMobile(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits) && !/^(\d)\1{9}$/.test(digits);
}

function parseBillLines(summary: string): ParsedBillLine[] {
  const clean = (summary || '').replace(/\[PAID\]\s*/gi, '').trim();
  if (!clean) return [];
  return clean
    .split(/,\s*(?=\d+[x×]\s)/i)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(\d+)[x×]\s+(.*)$/i);
      const qty = m ? Math.max(1, Number(m[1]) || 1) : 1;
      const rest = m ? m[2] : part;
      const n = rest.match(/^(.*?)\s*\(([^)]+)\)$/);
      return n
        ? { qty, name: n[1].trim(), note: n[2].trim() }
        : { qty, name: rest.trim(), note: null };
    });
}

function serializeBillLines(lines: ParsedBillLine[]): string {
  return lines
    .map((l) => `${l.qty}x ${l.name}${l.note ? ` (${l.note})` : ''}`)
    .join(', ');
}

function mergeBillSummaries(existingSummary: string, addedSummary: string): string {
  const a = (existingSummary || '').trim();
  const b = (addedSummary || '').trim();
  if (!a) return b;
  if (!b) return a;

  const map = new Map<string, number>();
  for (const part of `${a}, ${b}`.split(/,\s*(?=\d+x\s)/i)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\d+)x\s+(.*)$/i);
    if (match) {
      const q = Math.max(1, Number(match[1]) || 1);
      const label = match[2].trim();
      map.set(label, (map.get(label) || 0) + q);
    } else {
      map.set(trimmed, (map.get(trimmed) || 0) + 1);
    }
  }

  return Array.from(map.entries())
    .map(([label, q]) => `${q}x ${label}`)
    .join(', ');
}

function UpwardSmokeBackdrop() {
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
    let width = 1;
    let height = 1;
    const resize = () => {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    interface SmokeWisp {
      x: number;
      y: number;
      baseX: number;
      vy: number;
      radius: number;
      maxRadius: number;
      alpha: number;
      phase: number;
      freq: number;
      tint: 'cream' | 'sage' | 'amber';
    }

    const tints: Array<SmokeWisp['tint']> = ['cream', 'sage', 'amber'];

    const makeWisp = (fromBottom = true): SmokeWisp => {
      const baseX = width * (0.05 + Math.random() * 0.9);
      const y = fromBottom
        ? height + 30 + Math.random() * 90
        : Math.random() * (height + 80);
      return {
        x: baseX,
        y,
        baseX,
        vy: 26 + Math.random() * 28,
        radius: 34 + Math.random() * 26,
        maxRadius: 120 + Math.random() * 80,
        alpha: 0.22 + Math.random() * 0.14,
        phase: Math.random() * Math.PI * 2,
        freq: 0.35 + Math.random() * 0.25,
        tint: tints[Math.floor(Math.random() * tints.length)],
      };
    };

    const wisps: SmokeWisp[] = Array.from({ length: 18 }, () => makeWisp(false));
    let lastTs = performance.now();

    const draw = (ts: number) => {
      rafId = requestAnimationFrame(draw);
      if (document.hidden) {
        lastTs = ts;
        return;
      }
      const dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < wisps.length; i += 1) {
        const w = wisps[i];
        w.phase += w.freq * dt;
        w.y -= w.vy * dt;
        w.x = w.baseX + Math.sin(w.phase) * 34;

        const progress = Math.max(
          0,
          Math.min(1, 1 - w.y / Math.max(1, height + 60)),
        );
        const r = w.radius + (w.maxRadius - w.radius) * progress;

        const fadeIn = Math.min(1, Math.max(0, (height + 70 - w.y) / 120));
        const fadeOut = Math.min(1, Math.max(0, (w.y + 80) / 180));
        const a = w.alpha * fadeIn * fadeOut;

        if (w.y < -r || a <= 0.004) {
          wisps[i] = makeWisp(true);
          continue;
        }

        const grad = ctx.createRadialGradient(w.x, w.y, r * 0.08, w.x, w.y, r);
        if (w.tint === 'sage') {
          grad.addColorStop(0, `rgba(182, 198, 178, ${a})`);
          grad.addColorStop(1, 'rgba(182, 198, 178, 0)');
        } else if (w.tint === 'amber') {
          grad.addColorStop(0, `rgba(226, 177, 122, ${a})`);
          grad.addColorStop(1, 'rgba(226, 177, 122, 0)');
        } else {
          grad.addColorStop(0, `rgba(255, 252, 246, ${a * 1.15})`);
          grad.addColorStop(1, 'rgba(255, 252, 246, 0)');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const onVisibility = () => {
      if (!document.hidden) lastTs = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibility);
    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 w-full h-full z-0 bg-transparent"
    />
  );
}

export default function DeepthisPulaoPage() {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<DeepthiViewTab>('home');
  const [heroConfig, setHeroConfig] = useState<DeepthiHeroConfig>(DEFAULT_HERO);
  const [categories, setCategories] = useState<DeepthiCategory[]>(
    DEFAULT_DEEPTHI_CATEGORIES,
  );
  const [menuItems, setMenuItems] = useState<DeepthiMenuItem[]>(
    DEFAULT_DEEPTHI_MENU,
  );
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const [tableName, setTableName] = useState<string>('Parasurama');
  const [guest, setGuest] = useState<GuestProfile | null>(null);
  const [checkedOutSession, setCheckedOutSession] = useState<{
    name: string;
    tableName: string;
    billId?: string;
  } | null>(null);
  const [guestNameInput, setGuestNameInput] = useState('');
  const [guestPhoneInput, setGuestPhoneInput] = useState('');
  const [guestLoginError, setGuestLoginError] = useState('');
  const [showGuestModal, setShowGuestModal] = useState(false);

  const [showMyOrdersPopup, setShowMyOrdersPopup] = useState(false);
  const [showCustomerPopup, setShowCustomerPopup] = useState(false);
  const [editingLineKey, setEditingLineKey] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState<string>('');
  const [orderInstructions, setOrderInstructions] = useState<string>('');

  const [showItemsDrawer, setShowItemsDrawer] = useState(false);

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [heroSlideIdx, setHeroSlideIdx] = useState<number>(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [promos, setPromos] = useState<DeepthiPromoEntry[]>([]);
  const [heroBanners, setHeroBanners] = useState<DeepthiHeroBannerEntry[]>([]);
  const [runningBills, setRunningBills] = useState<RunningBillRecord[]>([]);
  const [orderingEnabled, setOrderingEnabled] = useState<boolean>(true);
  const [joyboyOrderingOn, setJoyboyOrderingOn] = useState<boolean>(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const myOrdersRef = useRef<HTMLDivElement | null>(null);
  const customerRef = useRef<HTMLDivElement | null>(null);
  const runningBillsRef = useRef<RunningBillRecord[]>([]);
  const guestRef = useRef<GuestProfile | null>(null);
  const myBillIdsRef = useRef<Set<string>>(new Set());
  const ignoredPreexistingPaidIdsRef = useRef<Set<string>>(new Set());
  const initialPaidSnapshotDoneRef = useRef<boolean>(false);
  const localBillMutationVersionRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    runningBillsRef.current = runningBills;
  }, [runningBills]);

  useEffect(() => {
    guestRef.current = guest;
  }, [guest]);

  useEffect(() => {
    router.prefetch('/');
  }, [router]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const persistBillsAndBroadcast = useCallback(
    (
      nextBills: RunningBillRecord[],
      serverSync?: {
        action: 'place_order' | 'adjust_bill';
        bill?: RunningBillRecord;
        addedItemsSummary?: string;
        removeBillId?: string;
      },
    ): Promise<boolean> => {
      localBillMutationVersionRef.current += 1;
      runningBillsRef.current = nextBills;
      setRunningBills(nextBills);
      try {
        const bc = new BroadcastChannel(STORAGE_KEYS.CHANNEL_NAME);
        bc.postMessage({ type: 'deepthi_running_bills_sync', runningBills: nextBills });
        bc.close();
      } catch { /* local state remains available if BroadcastChannel is unavailable */ }

      if (!serverSync) return Promise.resolve(true);
      const targetBillId = serverSync.bill?.billId || serverSync.removeBillId || '';
      const savedToken = typeof window !== 'undefined' && targetBillId
        ? localStorage.getItem(`vamc_deepthis_token_${targetBillId}`) || undefined
        : undefined;
      const qt = typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('qt') || new URLSearchParams(window.location.search).get('t') || undefined
        : undefined;

      return fetch('/api/deepthis/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ ...serverSync, billToken: savedToken, qrToken: qt }),
      }).then(async (res) => {
        if (!res.ok) {
          if (res.status === 403) {
            setOrderingEnabled(false); setShowGuestModal(false); setShowItemsDrawer(false);
            showToast('Not Available right now ? Explore Menu only');
          } else {
            const failure = await res.json().catch(() => ({}));
            showToast(failure?.error || 'Order sync failed. Your cart is still available to retry.');
          }
          return false;
        }
        const payload = await res.json().catch(() => ({})) as {
          billToken?: string; serveCode?: string; bill?: RunningBillRecord;
        };
        const authoritativeBill = payload.bill;
        const resolvedId = authoritativeBill?.billId || targetBillId;
        if (resolvedId) myBillIdsRef.current.add(resolvedId);
        if (payload.billToken && resolvedId && typeof window !== 'undefined') {
          localStorage.setItem(`vamc_deepthis_token_${resolvedId}`, payload.billToken);
        }
        if (authoritativeBill) {
          const reconciled = [authoritativeBill, ...runningBillsRef.current.filter((bill) =>
            bill.billId !== targetBillId && bill.billId !== authoritativeBill.billId)];
          runningBillsRef.current = reconciled;
          setRunningBills(reconciled);
        } else if (payload.serveCode && targetBillId) {
          const updated = runningBillsRef.current.map((bill) => bill.billId === targetBillId
            ? { ...bill, serveCode: payload.serveCode! } : bill);
          runningBillsRef.current = updated;
          setRunningBills(updated);
        }
        emitShopRealtimePing('deepthis');
        return true;
      }).catch((error) => {
        console.error('[deepthis] Order sync failed:', error);
        showToast('Order sync failed. Your cart is still available to retry.');
        return false;
      });
    },
    [showToast],
  );

  const applyMastermindStateToBills = useCallback(
    (
      rawBills: RunningBillRecord[],
      mastermindOrders?: Array<{
        billId?: string;
        orderId?: string;
        status?: string;
        served?: boolean;
        tableName?: string;
      }>,
      settledIds?: string[],
      settledTables?: string[],
    ) => {
      const paidIdSet = new Set<string>(
        (settledIds || []).map((id) => String(id).toLowerCase()),
      );
      const settledTableSet = new Set<string>(
        (settledTables || []).map((t) => String(t).trim().toLowerCase()),
      );
      const confirmedIdSet = new Set<string>();

      if (Array.isArray(mastermindOrders)) {
        for (const ord of mastermindOrders) {
          const oid = String(ord?.billId || ord?.orderId || '').toLowerCase();
          const st = String(ord?.status || '').toLowerCase();
          if (st === 'paid' || st === 'settled') {
            if (oid) paidIdSet.add(oid);
            if (ord?.tableName) {
              settledTableSet.add(String(ord.tableName).trim().toLowerCase());
            }
          } else if (
            ord?.served ||
            st === 'confirmed' ||
            st === 'accepted' ||
            st === 'served'
          ) {
            if (oid) confirmedIdSet.add(oid);
          }
        }
      }

      const currGuest = guestRef.current;
      const next = rawBills
        .filter((b) => {
          const idMatch = paidIdSet.has(String(b.billId).toLowerCase());
          const ownedByMe =
            myBillIdsRef.current.has(b.billId) ||
            (currGuest
              ? isSameGuestIdentity(b, currGuest.name, currGuest.phone)
              : false);
          const tblMatch =
            paidIdSet.size === 0 &&
            b.status === 'running' &&
            settledTableSet.has(String(b.tableName).trim().toLowerCase());
          return b.status === 'running' && ownedByMe && !idMatch && !tblMatch;
        })
        .map((b) =>
          confirmedIdSet.has(String(b.billId).toLowerCase())
            ? { ...b, served: true }
            : b,
        );

      const paidBillsInPayload = rawBills.filter(
        (b) =>
          b.status === 'paid' ||
          paidIdSet.has(String(b.billId).toLowerCase()) ||
          (paidIdSet.size === 0 &&
            settledTableSet.has(String(b.tableName).trim().toLowerCase())),
      );
      for (const pb of paidBillsInPayload) {
        paidIdSet.add(String(pb.billId).toLowerCase());
      }

      if (typeof window !== 'undefined') {
        const runningIdsSet = new Set(next.map((b) => b.billId));
        try {
          for (let i = localStorage.length - 1; i >= 0; i -= 1) {
            const k = localStorage.key(i);
            if (k && k.startsWith('vamc_deepthis_token_')) {
              const bid = k.slice('vamc_deepthis_token_'.length);
              if (
                paidIdSet.has(bid.toLowerCase()) ||
                (initialPaidSnapshotDoneRef.current && !runningIdsSet.has(bid))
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
        for (const pid of paidIdSet) {
          ignoredPreexistingPaidIdsRef.current.add(pid);
        }
        initialPaidSnapshotDoneRef.current = true;
      }

      let settledCurrentGuest = false;
      if (currGuest) {
        const wasPaidForMe =
          paidBillsInPayload.some((b) => {
            const lowerId = String(b.billId).toLowerCase();
            if (myBillIdsRef.current.has(b.billId)) return true;
            if (ignoredPreexistingPaidIdsRef.current.has(lowerId)) return false;
            return isSameGuestIdentity(b, currGuest.name, currGuest.phone);
          }) ||
          Array.from(myBillIdsRef.current).some((bid) =>
            paidIdSet.has(bid.toLowerCase()),
          );

        if (wasPaidForMe) {
          settledCurrentGuest = true;
          for (const pb of paidBillsInPayload) {
            ignoredPreexistingPaidIdsRef.current.add(String(pb.billId).toLowerCase());
          }
          for (const bid of Array.from(myBillIdsRef.current)) {
            if (typeof window !== 'undefined') {
              localStorage.removeItem(`vamc_deepthis_token_${bid}`);
            }
            myBillIdsRef.current.delete(bid);
          }
          setCheckedOutSession({
            name: currGuest.name,
            tableName: currGuest.tableName,
          });
          setGuest(null);
          setGuestNameInput('');
          setGuestPhoneInput('');
          setCart([]);
          setOrderInstructions('');
          setShowItemsDrawer(false);
          setShowMyOrdersPopup(false);
          setShowCustomerPopup(false);
          showToast(
            `${currGuest.name} checked out • Bill Paid & session closed`,
          );
        }
      } else {
        for (const pid of paidIdSet) {
          ignoredPreexistingPaidIdsRef.current.add(pid);
        }
      }

      const serialized = JSON.stringify(next);
      if (serialized !== JSON.stringify(runningBillsRef.current)) {
        runningBillsRef.current = next;
        setRunningBills(next);
      }
      return settledCurrentGuest;
    },
    [showToast],
  );

  const syncFromMastermind = useCallback(
    async (overrideGuest?: GuestProfile | null) => {
      try {
        const billSnapshotVersion = localBillMutationVersionRef.current;
        const activeGuest =
          overrideGuest !== undefined ? overrideGuest : guestRef.current;
        const billTokens: Record<string, string> = {};
        if (typeof window !== 'undefined') {
          try {
            for (let i = 0; i < localStorage.length; i += 1) {
              const k = localStorage.key(i);
              if (k && k.startsWith('vamc_deepthis_token_')) {
                const bid = k.slice('vamc_deepthis_token_'.length);
                const tok = localStorage.getItem(k);
                if (bid && tok) billTokens[bid] = tok;
              }
            }
          } catch {
            // ignore storage errors
          }
        }
        const knownBillIds = Array.from(
          new Set([...myBillIdsRef.current, ...Object.keys(billTokens)]),
        );

        const res = await fetch('/api/deepthis/sync', {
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
        if (!res.ok) return;
        const data = (await res.json()) as {
          categories?: DeepthiCategory[];
          menuItems?: DeepthiMenuItem[];
          promos?: DeepthiPromoEntry[];
          heroBanners?: DeepthiHeroBannerEntry[];
          heroConfig?: Partial<DeepthiHeroConfig>;
          runningBills?: RunningBillRecord[];
          billTokensById?: Record<string, string>;
          settledBillIds?: string[];
          orderingEnabled?: boolean;
          joyboyOrderingEnabled?: boolean;
        };
        const canApplyBillSnapshot =
          billSnapshotVersion === localBillMutationVersionRef.current;

        if (canApplyBillSnapshot && data.billTokensById && typeof window !== 'undefined') {
          try {
            for (const [bid, tok] of Object.entries(data.billTokensById)) {
              if (bid && tok) {
                localStorage.setItem(`vamc_deepthis_token_${bid}`, tok);
                myBillIdsRef.current.add(bid);
              }
            }
          } catch {
            // ignore storage errors
          }
        }

        if (typeof data.joyboyOrderingEnabled === 'boolean') {
          setJoyboyOrderingOn(data.joyboyOrderingEnabled);
        }
        if (typeof data.orderingEnabled === 'boolean') {
          const nextOn = data.orderingEnabled;
          setOrderingEnabled((prev) => {
            if (prev && !nextOn) {
              setShowGuestModal(false);
              setShowItemsDrawer(false);
            }
            return nextOn;
          });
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
        if (data.heroConfig) {
          setHeroConfig((prev) => ({
            ...prev,
            ...data.heroConfig,
            heroImage: safeImageUrl(data.heroConfig?.heroImage, prev.heroImage),
          }));
        }
        if (canApplyBillSnapshot && Array.isArray(data.runningBills)) {
          applyMastermindStateToBills(
            data.runningBills,
            undefined,
            data.settledBillIds,
          );
        }
      } catch {
        // Ignore
      }
    },
    [applyMastermindStateToBills],
  );

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        myOrdersRef.current &&
        !myOrdersRef.current.contains(target) &&
        !target.closest('[data-my-orders-trigger="true"]')
      ) {
        setShowMyOrdersPopup(false);
      }
      if (target && customerRef.current && !customerRef.current.contains(target)) {
        setShowCustomerPopup(false);
      }
    };
    if (showMyOrdersPopup || showCustomerPopup) {
      document.addEventListener('mousedown', onOutside);
    }
    return () => document.removeEventListener('mousedown', onOutside);
  }, [showMyOrdersPopup, showCustomerPopup]);

  useEffect(() => {
    let active = true;
    syncFromMastermind();

    const resolveTableAndPromptLogin = async () => {
      let resolved = 'Parasurama';
      try {
        const params = new URLSearchParams(window.location.search);
        const explicit = sanitizeExplicitTableName(
          params.get('tableName') || params.get('name'),
        );
        const rawSlot =
          params.get('table') || params.get('qr') || params.get('t');

        if (explicit) {
          const escaped = escapeIlikePattern(explicit);
          const { data: matched } = await supabase
            .from('restaurant_tables')
            .select('table_name')
            .ilike('table_name', escaped)
            .maybeSingle();
          if (matched?.table_name) {
            resolved = String(matched.table_name).trim();
          } else {
            const { data: firstRow } = await supabase
              .from('restaurant_tables')
              .select('table_name')
              .order('table_number', { ascending: true })
              .limit(1)
              .maybeSingle();
            resolved = String(firstRow?.table_name || explicit).trim();
          }
        } else {
          const { data: rows } = await supabase
            .from('restaurant_tables')
            .select('table_number, table_name')
            .order('table_number', { ascending: true });

          if (Array.isArray(rows) && rows.length > 0) {
            const numMatch = (rawSlot || '').match(/\d+/);
            const targetNum = numMatch ? Number(numMatch[0]) : null;
            const found =
              targetNum !== null
                ? rows.find((r) => Number(r.table_number) === targetNum)
                : rows[0];
            resolved = String(
              found?.table_name || rows[0]?.table_name || 'Parasurama',
            ).trim();
          } else {
            const nonNum = sanitizeExplicitTableName(rawSlot);
            if (nonNum) resolved = nonNum;
          }
        }
      } catch {
        // Keep fallback name
      }

      if (!active) return;
      setTableName(resolved);

      const status = await fetchServerShopStatus();
      if (!active) return;
      const isOrderingOn = status ? status.deepthis : true;
      if (status) {
        setOrderingEnabled(status.deepthis);
        setJoyboyOrderingOn(status.joyboy);
      }

      if (!guestRef.current && isOrderingOn) {
        setGuestNameInput('');
        setGuestPhoneInput('');
        setShowGuestModal(true);
      }
    };

    void resolveTableAndPromptLogin();

    const applyServerStatus = async () => {
      await syncFromMastermind();
    };
    void applyServerStatus();

    const unsubRealtime = subscribeShopRealtimePing(
      ['deepthis', 'shop-status'],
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
    let joyboyBc: BroadcastChannel | null = null;
    try {
      joyboyBc = new BroadcastChannel('vamc_joyboy_qsr_channel_v2');
      joyboyBc.onmessage = (ev) => {
        if (
          ev.data?.type === 'joyboy_ordering_toggle' &&
          typeof ev.data.orderingEnabled === 'boolean'
        ) {
          setJoyboyOrderingOn(ev.data.orderingEnabled);
        }
      };
    } catch {
      // Ignore
    }
    try {
      bc = new BroadcastChannel(STORAGE_KEYS.CHANNEL_NAME);
      bc.onmessage = (ev) => {
        if (
          ev.data?.type === 'deepthis_ordering_toggle' &&
          typeof ev.data.orderingEnabled === 'boolean'
        ) {
          const nextOn = ev.data.orderingEnabled;
          setOrderingEnabled(nextOn);
          if (!nextOn) {
            setShowGuestModal(false);
            setShowItemsDrawer(false);
            showToast('Not Available right now — Explore Menu mode');
          } else {
            showToast("Deepthi's ordering is now Open!");
          }
          return;
        }
        if (Array.isArray(ev.data?.categories)) setCategories(ev.data.categories);
        if (Array.isArray(ev.data?.menuItems)) setMenuItems(ev.data.menuItems);
        if (Array.isArray(ev.data?.promos)) setPromos(ev.data.promos);
        if (Array.isArray(ev.data?.heroBanners)) setHeroBanners(ev.data.heroBanners);
        if (ev.data?.heroConfig) {
          setHeroConfig((prev) => ({ ...prev, ...ev.data.heroConfig }));
        }

        const settledIds: string[] = [];
        const settledTables: string[] = [];
        if (ev.data?.settledBillId) settledIds.push(String(ev.data.settledBillId));
        if (ev.data?.billId && String(ev.data?.status).toLowerCase() === 'paid') {
          settledIds.push(String(ev.data.billId));
        }
        if (ev.data?.settledTable) settledTables.push(String(ev.data.settledTable));
        if (ev.data?.type === 'deepthi_bill_paid' && ev.data?.tableName) {
          settledTables.push(String(ev.data.tableName));
        }

        if (Array.isArray(ev.data?.runningBills)) {
          localBillMutationVersionRef.current += 1;
        }
        const baseBills: RunningBillRecord[] = Array.isArray(ev.data?.runningBills)
          ? (ev.data.runningBills as RunningBillRecord[])
          : runningBillsRef.current;

        const settledMySession = applyMastermindStateToBills(
          baseBills,
          ev.data?.orders,
          settledIds,
          settledTables,
        );

        if (settledMySession) {
          setCart([]);
          showToast('Bill marked Paid in Mastermind — ready for next guest');
        }

        if (!ev.data) syncFromMastermind();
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
      if (joyboyBc) joyboyBc.close();
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [syncFromMastermind, applyMastermindStateToBills, showToast]);

  const handleSaveGuest = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = guestNameInput.trim();
    const cleanPhone = guestPhoneInput.replace(/\D/g, '').slice(0, 10);

    if (cleanName.length < 2) {
      setGuestLoginError('Please enter your name (at least 2 letters).');
      return;
    }
    if (!isValidIndianMobile(cleanPhone)) {
      setGuestLoginError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setGuestLoginError('');
    setCheckedOutSession(null);
    for (const b of runningBillsRef.current) {
      if (b.status === 'paid') {
        ignoredPreexistingPaidIdsRef.current.add(String(b.billId).toLowerCase());
      }
    }
    const profile: GuestProfile = {
      name: cleanName,
      phone: cleanPhone,
      tableName,
    };
    setGuest(profile);
    guestRef.current = profile;
    setShowGuestModal(false);
    void syncFromMastermind(profile);
    showToast(`Welcome ${cleanName} • ${tableName}`);
  };

  const addItemToCart = (item: DeepthiMenuItem) => {
    if (!orderingEnabled) {
      showToast('Not Available right now — Explore Menu only');
      return;
    }
    if (item.isAvailable === false) return;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.item.id === item.id);
      if (idx > -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { item, qty: 1 }];
    });
    showToast(`Added ${item.name}`);
  };

  const adjustCartQty = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.item.id === itemId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0),
    );
  };

  const availableMenu = useMemo(
    () => menuItems.filter((item) => item.isAvailable !== false),
    [menuItems],
  );

  const topThreeItems = useMemo(() => {
    const starred = availableMenu.filter((m) => m.isStar);
    const merged = starred.length >= 3 ? starred : [...starred, ...availableMenu];
    const unique: DeepthiMenuItem[] = [];
    const seen = new Set<string>();
    for (const item of merged) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        unique.push(item);
      }
      if (unique.length === 3) break;
    }
    return unique;
  }, [availableMenu]);

  const heroSlideCount =
    1 +
    heroBanners
      .filter(
        (banner) =>
          banner.headline &&
          banner.headline.trim() !== heroConfig.headline.trim(),
      )
      .slice(0, 3).length +
    Math.min(2, topThreeItems.length);

  useEffect(() => {
    if (activeTab !== 'home' || heroPaused || heroSlideCount < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setHeroSlideIdx((current) => (current + 1) % heroSlideCount);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [activeTab, heroPaused, heroSlideCount]);

  const filteredMenuList = useMemo(() => {
    if (selectedCategory === 'all') return availableMenu;
    return availableMenu.filter((item) => item.categoryId === selectedCategory);
  }, [availableMenu, selectedCategory]);

  const cartCount = useMemo(
    () => cart.reduce((sum, c) => sum + c.qty, 0),
    [cart],
  );

  const cartTotal = useMemo(
    () => cart.reduce((sum, c) => sum + c.qty * Number(c.item.price || 0), 0),
    [cart],
  );

  const activeBillsForTable = useMemo(
    () =>
      runningBills.filter((b) => {
        if (!b || b.status !== 'running') return false;
        if (myBillIdsRef.current.has(b.billId)) return true;
        return guest ? isSameGuestIdentity(b, guest.name, guest.phone) : false;
      }),
    [runningBills, guest],
  );

  const primaryRunningBill =
    activeBillsForTable.find((b) => !b.served) || activeBillsForTable[0] || null;
  const isConfirmedByWaiter = Boolean(primaryRunningBill?.served);

  const runningBillTotal = useMemo(
    () =>
      activeBillsForTable.reduce((sum, b) => sum + Number(b.total || 0), 0),
    [activeBillsForTable],
  );

  const combinedTotal = runningBillTotal + cartTotal;

  const handlePlaceOrder = async () => {
    if (!orderingEnabled) {
      showToast('Not Available right now — Explore Menu only');
      return;
    }
    if (cart.length === 0) return;
    if (!guest || !isValidIndianMobile(guest.phone)) {
      setShowGuestModal(true);
      return;
    }

    const latestBills = runningBillsRef.current;
    const latestForGuest = latestBills.filter(
      (b) =>
        b &&
        b.status === 'running' &&
        (myBillIdsRef.current.has(b.billId) ||
          isSameGuestIdentity(b, guest.name, guest.phone)),
    );
    const targetBill =
      latestForGuest.find((b) => !b.served) || latestForGuest[0] || null;

    const nowTime = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const cleanInstruction = orderInstructions
      .replace(/[()]/g, '')
      .replace(/,\s*\d+x\s/gi, ', ')
      .trim()
      .slice(0, 120);
    const addedSummary = cart
      .map((c) => {
        const combinedNote = [c.note, cleanInstruction]
          .filter(Boolean)
          .join(' • ');
        return `${c.qty}x ${c.item.name}${combinedNote ? ` (${combinedNote})` : ''}`;
      })
      .join(', ');

    let nextBills: RunningBillRecord[];
    let syncedBill: RunningBillRecord;

    if (targetBill) {
      const mergedSummary = mergeSummaryItems(
        targetBill.itemsSummary,
        addedSummary,
      );
      syncedBill = {
        ...targetBill,
        itemsSummary: mergedSummary,
        total: Number(targetBill.total || 0) + cartTotal,
        time: nowTime,
        served: false,
        verifiedSummary:
          targetBill.verifiedSummary ||
          (targetBill.served ? targetBill.itemsSummary : undefined),
        verifiedTotal:
          targetBill.verifiedTotal ??
          (targetBill.served ? Number(targetBill.total || 0) : undefined),
      };
      nextBills = latestBills.map((b) =>
        b.billId === targetBill.billId ? syncedBill : b,
      );
      showToast(`Added to Bill ${syncedBill.billId}`);
    } else {
      const billId = `DP-${randomDigits(1000, 10000)}`;
      const serveCode = `SRV-${randomDigits(1000, 10000)}`;
      syncedBill = {
        billId,
        serveCode,
        guestName: guest.name,
        guestPhone: guest.phone,
        tableName,
        itemsSummary: addedSummary,
        total: cartTotal,
        time: nowTime,
        status: 'running',
        served: false,
      };
      nextBills = [syncedBill, ...latestBills];
      showToast(`Order ${billId} • Code ${serveCode}`);
    }

    myBillIdsRef.current.add(syncedBill.billId);
    const serverConfirmed = await persistBillsAndBroadcast(nextBills, {
      action: 'place_order',
      bill: syncedBill,
      addedItemsSummary: addedSummary,
    });
    if (!serverConfirmed) {
      setShowMyOrdersPopup(true);
      return;
    }
    setCart([]);
    setOrderInstructions('');
    setShowItemsDrawer(false);
    setShowMyOrdersPopup(true);
  };

  const handleAdjustBillItemQty = (
    bill: RunningBillRecord,
    lineIndex: number,
    delta: number,
  ) => {
    if (!orderingEnabled) {
      showToast('Not Available right now — Explore Menu only');
      return;
    }
    if (bill.served) return;
    if (
      guest &&
      !myBillIdsRef.current.has(bill.billId) &&
      !isSameGuestIdentity(bill, guest.name, guest.phone)
    ) {
      return;
    }
    const latestBills = runningBillsRef.current;
    const lines = parseBillLines(bill.itemsSummary);
    const updated = lines
      .map((l, idx) => (idx === lineIndex ? { ...l, qty: l.qty + delta } : l))
      .filter((l) => l.qty > 0);

    if (updated.length === 0) {
      handleCancelBill(bill.billId);
      return;
    }

    const totalQtyBefore = Math.max(
      1,
      lines.reduce((acc, x) => acc + x.qty, 0),
    );
    const avgFallbackPrice = Math.max(
      0,
      Math.round(Number(bill.total || 0) / totalQtyBefore),
    );
    const nextSummary = serializeBillLines(updated);
    const nextTotal = updated.reduce((sum, l) => {
      const found = menuItems.find(
        (m) => m.name.toLowerCase() === l.name.toLowerCase(),
      );
      const unitPrice = found ? Number(found.price ?? 0) : avgFallbackPrice;
      return sum + unitPrice * l.qty;
    }, 0);

    const updatedBillRecord: RunningBillRecord = {
      ...bill,
      itemsSummary: nextSummary,
      total: nextTotal,
    };
    const nextBills = latestBills.map((b) =>
      b.billId === bill.billId ? updatedBillRecord : b,
    );
    persistBillsAndBroadcast(nextBills, {
      action: 'adjust_bill',
      bill: updatedBillRecord,
    });
  };

  const handleSaveLineEdit = (bill: RunningBillRecord, lineIndex: number) => {
    if (bill.served) return;
    if (
      guest &&
      !myBillIdsRef.current.has(bill.billId) &&
      !isSameGuestIdentity(bill, guest.name, guest.phone)
    ) {
      return;
    }
    const latestBills = runningBillsRef.current;
    const lines = parseBillLines(bill.itemsSummary);
    const cleanNote = editingNoteValue
      .replace(/[()]/g, '')
      .replace(/,\s*\d+x\s/gi, ', ')
      .trim()
      .slice(0, 100);
    const nextLines = lines.map((l, idx) =>
      idx === lineIndex ? { ...l, note: cleanNote || null } : l,
    );
    const updatedBillRecord: RunningBillRecord = {
      ...bill,
      itemsSummary: serializeBillLines(nextLines),
    };
    const nextBills = latestBills.map((b) =>
      b.billId === bill.billId ? updatedBillRecord : b,
    );
    persistBillsAndBroadcast(nextBills, {
      action: 'adjust_bill',
      bill: updatedBillRecord,
    });
    setEditingLineKey(null);
    setEditingNoteValue('');
    showToast('Item updated');
  };

  const handleCancelBill = (billId: string) => {
    const latestBills = runningBillsRef.current;
    const target = latestBills.find((b) => b.billId === billId);
    if (!target || target.served) return;
    if (
      guest &&
      !myBillIdsRef.current.has(target.billId) &&
      !isSameGuestIdentity(target, guest.name, guest.phone)
    ) {
      return;
    }
    const nextBills = latestBills.filter((b) => b.billId !== billId);
    persistBillsAndBroadcast(nextBills, {
      action: 'adjust_bill',
      removeBillId: billId,
    });
    setEditingLineKey(null);
    showToast(`Order ${billId} cancelled`);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-portal="deepthis"
        data-glass="light"
        className="min-h-[100svh] w-full text-[#181613] font-sans antialiased relative overflow-x-clip"
      >
        <div className="glass-bg" aria-hidden="true" />
        <UpwardSmokeBackdrop />
        <MobileScreenShell className="pb-[calc(6rem+env(safe-area-inset-bottom))]">

        <style jsx global>{`
          .deepthis-warm-scroll::-webkit-scrollbar {
            width: 6px;
          }
          .deepthis-warm-scroll::-webkit-scrollbar-track {
            background: rgba(234, 224, 208, 0.45);
            border-radius: 9999px;
          }
          .deepthis-warm-scroll::-webkit-scrollbar-thumb {
            background: rgba(154, 91, 42, 0.45);
            border-radius: 9999px;
          }
          .deepthis-warm-scroll::-webkit-scrollbar-thumb:hover {
            background: rgba(154, 91, 42, 0.7);
          }
        `}</style>

        <AnimatePresence>
          {toastMsg && (
            <motion.div
              key={toastMsg}
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2, ease: smoothEase }}
              className="fixed top-5 left-1/2 -translate-x-1/2 z-[90] w-[min(28rem,calc(100vw-2rem))] px-4 py-2 rounded-full glass text-[#181613] text-xs font-semibold flex items-center justify-center gap-2 text-center"
            >
              <CheckCircle2 className="w-4 h-4 glass-accent-text shrink-0" />
              <span>{toastMsg}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <header className="glass-nav sticky top-1 sm:top-2 z-30 mx-2 sm:mx-2.5 mt-1 sm:mt-2 px-2.5 sm:px-4 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="text-base sm:text-xl font-deepthis tracking-wide glass-accent-text hover:opacity-85 cursor-pointer truncate max-w-[135px] sm:max-w-[180px]"
          >
            {heroConfig.brandTitle || "Deepthi's Pulao"}
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wider uppercase">
            <LanguageToggle variant="deepthis" />
            <nav
              role="tablist"
              aria-label="Primary navigation"
              className="glass glass-nav-pill flex items-center gap-1 p-1"
            >
              {(
                [
                  { id: 'home', label: 'HOME' },
                  { id: 'menu', label: 'MENU' },
                ] as const
              ).map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative z-10 px-3 sm:px-4 py-1.5 rounded-full text-xs font-bold tracking-wider transition-colors cursor-pointer ${
                      isActive
                        ? 'text-white'
                        : 'text-[#181613]/75 hover:text-[#181613]'
                    } min-h-[44px]`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="deepthis-nav-active-pill"
                        transition={tabPillSpring}
                        className="absolute inset-0 rounded-full bg-[#5C341F] shadow-xs -z-10"
                      />
                    )}
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            <div ref={myOrdersRef}>
              <button
                type="button"
                onClick={() => {
                  setShowMyOrdersPopup((prev) => !prev);
                  setShowCustomerPopup(false);
                }}
                className="px-3 py-1.5 rounded-full glass-btn text-[#181613] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors min-h-[44px]"
              >
                <ReceiptText className="w-3.5 h-3.5 glass-accent-text" />
                <span>My Orders</span>
                <span className="glass-accent-text tabular-nums">
                  ({activeBillsForTable.length})
                </span>
              </button>

              <AnimatePresence>
                {showMyOrdersPopup && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.18, ease: smoothEase }}
                    className="fixed top-[calc(env(safe-area-inset-top)+4.5rem)] inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[24rem] md:w-[26rem] max-h-[75svh] overflow-y-auto overscroll-contain rounded-3xl glass-modal z-50 p-4 space-y-3 text-xs normal-case tracking-normal"
                  >
                    <div className="glass-row flex items-center justify-between pb-2.5">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider glass-accent-text block">
                          {tableName} • Running Bill ₹{runningBillTotal}
                        </span>
                        <h3 className="text-sm font-bold text-[#181613]">
                          My Orders
                        </h3>
                      </div>
                      <button
                        type="button"
                        aria-label="Close My Orders"
                        onClick={() => setShowMyOrdersPopup(false)}
                        className="w-11 h-11 min-h-11 min-w-11 p-0 rounded-full glass-btn text-[#181613] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="max-h-64 overflow-y-auto deepthis-warm-scroll pr-1 space-y-2.5">
                      {activeBillsForTable.length === 0 ? (
                        <p className="py-8 text-center glass-muted">
                          No active orders on this bill yet.
                        </p>
                      ) : (
                        activeBillsForTable.map((bill) => {
                          const lines = parseBillLines(bill.itemsSummary);
                          return (
                            <div
                              key={bill.billId}
                              className="p-3 rounded-2xl glass-card space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[#181613]">
                                  {bill.billId} • {bill.serveCode}
                                </span>
                                {bill.served ? (
                                  <span className="glass-chip is-ok inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-emerald-800 text-xs font-bold">
                                    <Lock className="w-2.5 h-2.5" />
                                    Waiter Confirmed
                                  </span>
                                ) : (
                                  <span className="glass-chip is-warn inline-flex items-center gap-1 px-2 py-0.5 rounded-full glass-accent-text text-xs font-bold">
                                    <Clock className="w-2.5 h-2.5" />
                                    Awaiting Waiter
                                  </span>
                                )}
                              </div>

                              <div className="space-y-1.5">
                                {lines.map((line, idx) => {
                                  const key = `${bill.billId}-${idx}`;
                                  const isEditingThis = editingLineKey === key;
                                  return (
                                    <div
                                      key={key}
                                      className="p-2 rounded-xl glass space-y-1.5"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <span className="font-bold text-[#181613] block truncate">
                                            {line.qty}x {line.name}
                                          </span>
                                          {line.note && (
                                            <span className="text-xs glass-accent-text block truncate">
                                              Note: {line.note}
                                            </span>
                                          )}
                                        </div>

                                        {!bill.served && (
                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleAdjustBillItemQty(
                                                  bill,
                                                  idx,
                                                  1,
                                                )
                                              }
                                              title="Add 1 more"
                                              aria-label="Add 1 more"
                                              className="w-9 h-9 p-0 rounded-full glass-btn-primary flex items-center justify-center cursor-pointer min-h-[36px] min-w-[36px]"
                                            >
                                              <Plus className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingLineKey(key);
                                                setEditingNoteValue(
                                                  line.note || '',
                                                );
                                              }}
                                              title="Edit note"
                                              aria-label="Edit note"
                                              className="w-9 h-9 p-0 rounded-full glass-btn text-[#181613] flex items-center justify-center cursor-pointer min-h-[36px] min-w-[36px]"
                                            >
                                              <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleAdjustBillItemQty(
                                                  bill,
                                                  idx,
                                                  -line.qty,
                                                )
                                              }
                                              title="Delete item"
                                              aria-label="Delete item"
                                              className="glass-chip is-danger w-9 h-9 p-0 rounded-full text-red-700 flex items-center justify-center cursor-pointer min-h-[36px] min-w-[36px]"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        )}
                                      </div>

                                      {!bill.served && isEditingThis && (
                                        <div className="flex items-center gap-1.5 pt-1">
                                          <input
                                            type="text"
                                            maxLength={100}
                                            value={editingNoteValue}
                                            onChange={(e) =>
                                              setEditingNoteValue(e.target.value)
                                            }
                                            placeholder="Spice or note..."
                                            className="flex-1 min-h-[36px] h-9 rounded-lg glass-input px-2.5 text-[11px] text-[#181613] outline-none"
                                          />
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleSaveLineEdit(bill, idx)
                                            }
                                            className="min-h-[36px] h-9 px-3 rounded-lg glass-btn-primary text-xs font-bold cursor-pointer shrink-0"
                                          >
                                            Save
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>

                              <div className="glass-row flex items-center justify-between pt-2">
                                <span className="font-bold text-[#181613] tabular-nums">
                                  Bill Total: ₹{bill.total}
                                </span>

                                {!bill.served && (
                                  <button
                                    type="button"
                                    onClick={() => handleCancelBill(bill.billId)}
                                    className="glass-chip is-danger inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-red-700 text-xs font-bold cursor-pointer min-h-[44px]"
                                  >
                                    <Ban className="w-3 h-3" />
                                    <span>Cancel Order</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div ref={customerRef}>
              <button
                type="button"
                onClick={() => {
                  setShowCustomerPopup((prev) => !prev);
                  setShowMyOrdersPopup(false);
                }}
                className="px-3 py-1.5 rounded-full glass-btn text-[#181613] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors min-h-[44px]"
              >
                <User className="w-3.5 h-3.5 glass-accent-text" />
                <span className="max-w-[96px] truncate">
                  {guest
                    ? guest.name
                    : checkedOutSession
                      ? `${checkedOutSession.name} • Left`
                      : 'Customer'}
                </span>
              </button>

              <AnimatePresence>
                {showCustomerPopup && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.18, ease: smoothEase }}
                    className="absolute right-0 top-full mt-2 w-[min(18rem,calc(100%-0.5rem))] rounded-3xl glass-modal z-50 p-4 space-y-2.5 text-xs normal-case tracking-normal"
                  >
                    <div className="glass-row flex items-center justify-between pb-2">
                      <span className="text-xs font-bold uppercase tracking-wider glass-accent-text">
                        Customer Details
                      </span>
                      <button
                        type="button"
                        aria-label="Close customer details"
                        onClick={() => setShowCustomerPopup(false)}
                        className="w-8 h-8 p-0 rounded-full glass-btn text-[#181613] flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5 text-[#181613]">
                      <p className="font-bold flex items-center gap-1.5 truncate">
                        <User className="w-3.5 h-3.5 glass-accent-text shrink-0" />
                        <span>
                          {guest?.name || checkedOutSession?.name || 'Not entered'}
                        </span>
                      </p>
                      <p className="glass-muted flex items-center gap-1.5 tabular-nums">
                        <Phone className="w-3.5 h-3.5 glass-accent-text shrink-0" />
                        <span>
                          {guest?.phone
                            ? `+91 ${guest.phone}`
                            : checkedOutSession
                              ? 'Cleared (Checked Out)'
                              : 'No number'}
                        </span>
                      </p>
                      <p className="glass-muted flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 glass-accent-text shrink-0" />
                        <span>{tableName}</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowCustomerPopup(false);
                        setCheckedOutSession(null);
                        setGuestNameInput(guest?.name || '');
                        setGuestPhoneInput(guest?.phone || '');
                        setGuestLoginError('');
                        setShowGuestModal(true);
                      }}
                      className="w-full py-1.5 rounded-xl glass-btn-primary font-bold text-[11px] cursor-pointer min-h-[44px]"
                    >
                      Edit Details
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {!orderingEnabled && (
          <div className="relative z-20 max-w-5xl mx-auto px-4 sm:px-8 pb-2">
            <div className="rounded-2xl glass-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="glass-chip is-danger px-2.5 py-0.5 rounded-full text-red-800 font-bold uppercase tracking-wider text-xs">
                  Not Available
                </span>
                <span className="text-[#181613]/90 font-medium">
                  Ordering is paused. Explore our menu or switch to an open counter:
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="px-3 py-1.5 rounded-full glass-btn-primary text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors min-h-[44px]"
                >
                  Explore Menu
                </button>
                <button
                  type="button"
                  onClick={() => router.push(`/table/${encodeURIComponent(tableName)}`)}
                  className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 text-[11px] font-bold cursor-pointer transition-colors min-h-[44px]"
                >
                  Open Now: <span className="font-simha ml-1">Simha</span>
                </button>
                {joyboyOrderingOn && (
                  <button
                    type="button"
                    onClick={() =>
                      router.push(`/joyboy?tableName=${encodeURIComponent(tableName)}`)
                    }
                    className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 text-[11px] font-bold cursor-pointer transition-colors min-h-[44px]"
                  >
                    Open Now: <span className="font-joyboy ml-1">JoyBoy</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <main className="relative z-10 w-full max-w-7xl mx-auto px-3 sm:px-6 pt-4 space-y-8">
          {checkedOutSession && !guest && (
            <div className="rounded-2xl glass-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="glass-chip is-ok px-2.5 py-0.5 rounded-full text-emerald-900 font-bold uppercase tracking-wider">
                  Checked Out
                </span>
                <span className="font-bold text-[#181613]">
                  {checkedOutSession.name}
                </span>
                <span className="glass-muted">
                  • Bill paid &amp; session closed
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCheckedOutSession(null);
                  setGuestNameInput('');
                  setGuestPhoneInput('');
                  setGuestLoginError('');
                  setShowGuestModal(true);
                }}
                className="px-3 py-1.5 rounded-full glass-btn-primary text-[11px] font-bold cursor-pointer min-h-[38px]"
              >
                New Guest Check-In
              </button>
            </div>
          )}
          <AnimatePresence mode="wait" initial={false}>
            {activeTab === 'home' ? (
              <motion.div
                key="deepthis-home"
                initial={{ opacity: 0, x: -18, scale: 0.99 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: -18, scale: 0.99 }}
                transition={{ duration: 0.34, ease: smoothEase }}
                className="space-y-8 will-change-transform"
              >
                {promos.some((p) => p.active !== false) && (
                  <div className="glass-nav px-3.5 py-2 flex items-center justify-between gap-2 text-[11px]">
                    {(() => {
                      const activePromo = promos.find((p) => p.active !== false)!;
                      return (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="glass-chip px-2 py-0.5 text-[10px] font-black uppercase tracking-wider shrink-0">
                              {activePromo.code || 'OFFER'}
                            </span>
                            <span className="font-bold text-[#2D1B12] truncate">
                              {activePromo.title}
                            </span>
                          </div>
                          <span className="text-[10px] font-bold glass-accent-text shrink-0">
                            {activePromo.discountText}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                )}

                <section
                  onMouseEnter={() => setHeroPaused(true)}
                  onMouseLeave={() => setHeroPaused(false)}
                  onFocusCapture={() => setHeroPaused(true)}
                  onBlurCapture={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setHeroPaused(false);
                    }
                  }}
                  className="glass-card rounded-[24px] sm:rounded-[28px] bg-[#F7EFE2]/90 border border-[#4A2C1D]/30 p-3.5 sm:p-6 md:p-8 relative overflow-hidden shadow-[0_14px_34px_rgba(59,33,20,0.08)]"
                >
                  {/* Subtle decorative watermark */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute top-11 right-3 sm:right-6 font-serif italic text-xl md:text-3xl leading-tight text-[#4A2C1D]/[0.08] text-right max-w-[84px] md:max-w-[140px]"
                  >
                    {heroConfig.watermarkText || 'Desi Good Food'}
                  </span>

                  {/* Category quick pills */}
                  <div className="relative z-10 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-3">
                    {categories.map((cat, idx) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat.id);
                          setActiveTab('menu');
                        }}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors min-h-10 border ${
                          idx === 0
                            ? 'bg-[#5C341F] border-[#3B2114]/70 text-[#FDF7EE]'
                            : 'bg-[#EFE3D0]/85 border-[#4A2C1D]/25 text-[#3B2114] hover:border-[#4A2C1D]/55'
                        }`}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>

                  {/* Editorial Hero Content */}
                  {(() => {
                    const extraBannerSlides = heroBanners
                      .filter((hb) => hb.headline && hb.headline.trim() !== heroConfig.headline.trim())
                      .slice(0, 3)
                      .map((hb) => ({
                        eyebrow: `${heroConfig.eyebrow || 'AUTHENTIC VILLAGE KITCHEN'} • ${tableName}`,
                        title: hb.headline,
                        subtext: hb.subtext || heroConfig.subtext,
                        image: safeImageUrl(hb.image, DEFAULT_HERO.heroImage),
                      }));
                    const slides = [
                      {
                        eyebrow: `${heroConfig.eyebrow || 'AUTHENTIC VILLAGE KITCHEN'} • ${tableName}`,
                        title: heroConfig.headline,
                        subtext: heroConfig.subtext,
                        image: safeImageUrl(heroConfig.heroImage, DEFAULT_HERO.heroImage),
                      },
                      ...extraBannerSlides,
                      ...topThreeItems.slice(0, 2).map((dish) => ({
                        eyebrow: `CHEF SPECIAL • ₹${dish.price}`,
                        title: dish.name,
                        subtext:
                          dish.teluguTag ||
                          'Aromatic spices, slow-cooked dum & homestyle comfort.',
                        image: getDishImageSrc(dish),
                      })),
                    ];
                    const activeSlide = slides[heroSlideIdx % slides.length] || slides[0];
                    const words = activeSlide.title.trim().split(/\s+/);
                    const splitAt = words.length > 2 ? Math.ceil(words.length / 2) : 1;
                    const topTitle = words.slice(0, splitAt).join(' ');
                    const accentTitle = words.slice(splitAt).join(' ');

                    return (
                      <>
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.div
                            key={`hero-slide-${heroSlideIdx % slides.length}`}
                            initial={{ opacity: 0, x: 10 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -10 }}
                            transition={{ duration: 0.25, ease: smoothEase }}
                            className="relative z-10 grid grid-cols-1 min-[420px]:grid-cols-12 gap-4 sm:gap-6 items-center pt-1 pb-3"
                          >
                            <div className="min-[420px]:col-span-7 space-y-2 sm:space-y-3 min-w-0">
                              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.16em] text-[#6B3E26] block truncate">
                                {activeSlide.eyebrow}
                              </span>

                              <h1 className="text-[22px] sm:text-3xl md:text-4xl font-black tracking-tight leading-[0.98] text-[#2D1B12]">
                                <span className="block">{topTitle}</span>
                                {accentTitle && (
                                  <span className="block text-[#7D492E]">
                                    {accentTitle}
                                  </span>
                                )}
                              </h1>

                              <p className="text-[10px] sm:text-xs md:text-sm font-semibold uppercase tracking-wider text-[#5C3A28] leading-relaxed line-clamp-3 max-w-lg">
                                {activeSlide.subtext}
                              </p>

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <motion.button
                                  type="button"
                                  whileHover={{ scale: 1.04 }}
                                  whileTap={{ scale: 0.94 }}
                                  transition={cardSpring}
                                  onClick={() => setActiveTab('menu')}
                                  className="w-[68px] h-[68px] rounded-full bg-gradient-to-br from-[#7D492E] via-[#5C341F] to-[#472615] text-[#FDF7EE] border border-[#3B2114]/70 shadow-[0_10px_22px_rgba(74,44,29,0.28)] ring-2 ring-[#F5EFE4]/85 flex flex-col items-center justify-center gap-0.5 text-[10px] font-black leading-tight cursor-pointer shrink-0"
                                >
                                  <span className="text-center px-1">
                                    {orderingEnabled ? heroConfig.ctaLabel : 'Menu'}
                                  </span>
                                  <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                </motion.button>

                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.95 }}
                                  transition={cardSpring}
                                  onClick={() => setShowMyOrdersPopup(true)}
                                  className="px-3 py-1.5 rounded-full glass-btn text-[#2D1B12] text-[10px] font-bold cursor-pointer min-h-11 whitespace-nowrap"
                                >
                                  {heroConfig.secondaryLabel} ({activeBillsForTable.length})
                                </motion.button>
                              </div>
                            </div>

                            <div className="min-[420px]:col-span-5 relative flex items-center justify-center">
                              <div
                                aria-hidden="true"
                                className="absolute inset-2 rounded-full bg-[#8B5A3C]/20 blur-xl pointer-events-none"
                              />
                              <div className="relative w-32 h-32 sm:w-44 sm:h-44 md:w-56 md:h-56 rounded-full p-1.5 bg-[#FAF4E9] shadow-[0_14px_28px_rgba(59,33,20,0.2)] border border-[#4A2C1D]/35 overflow-hidden">
                                <img
                                  src={activeSlide.image}
                                  alt={activeSlide.title}
                                  onError={(e) => {
                                    e.currentTarget.src = DEFAULT_HERO.heroImage;
                                  }}
                                  className="w-full h-full object-cover rounded-full"
                                />
                              </div>
                            </div>
                          </motion.div>
                        </AnimatePresence>

                        {/* Bottom strip: Tradition tagline + Carousel dots/arrows */}
                        <div className="relative z-10 flex items-center justify-between gap-2 pt-2.5 border-t border-[#4A2C1D]/18">
                          <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#6B3E26] truncate">
                            {heroConfig.traditionTag || 'TRADITION SERVED FRESH'}
                          </span>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center gap-1">
                              {slides.map((_, sIdx) => (
                                <button
                                  key={sIdx}
                                  type="button"
                                  aria-label={`Show hero dish ${sIdx + 1}`}
                                  onClick={() => {
                                    setHeroSlideIdx(sIdx);
                                    setHeroPaused(true);
                                  }}
                                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                    heroSlideIdx % slides.length === sIdx
                                      ? 'w-3.5 bg-[#5C341F]'
                                      : 'w-1.5 bg-[#4A2C1D]/25'
                                  }`}
                                />
                              ))}
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label="Previous hero dish"
                                onClick={() => {
                                  setHeroPaused(true);
                                  setHeroSlideIdx(
                                    (prev) => (prev - 1 + slides.length) % slides.length,
                                  );
                                }}
                                className="w-10 h-10 min-h-10 min-w-10 p-0 rounded-full glass-btn flex items-center justify-center text-[#2D1B12] cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Next hero dish"
                                onClick={() => {
                                  setHeroPaused(true);
                                  setHeroSlideIdx((prev) => (prev + 1) % slides.length);
                                }}
                                className="w-10 h-10 min-h-10 min-w-10 p-0 rounded-full glass-btn flex items-center justify-center text-[#2D1B12] cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </section>

                <section className="space-y-2 pt-2">
                  <div className="text-center space-y-0.5 mb-12">
                    <h2 className="text-2xl sm:text-3xl font-medium tracking-tight text-[#181613]">
                      {heroConfig.topListTitle || 'Top List'}
                    </h2>
                    <p className="text-xs glass-muted">
                      {heroConfig.topListSubtitle || 'Our mainstay menu'} • {tableName}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 pt-6">
                    {topThreeItems.map((item, idx) => {
                      const isCenterFeatured = idx === 1;
                      const ratingVal = (9.2 - idx * 0.4).toFixed(1);
                      return (
                        <motion.article
                          key={item.id}
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            ...cardSpring,
                            delay: idx * 0.08,
                          }}
                          whileHover={{ y: -4 }}
                          className={`glass-card relative rounded-3xl pt-16 pb-4 px-4 flex flex-col justify-between transition-colors ${
                            isCenterFeatured ? 'border-[#4A2C1D]/55' : ''
                          }`}
                        >
                          <div className="absolute -top-11 left-1/2 -translate-x-1/2 w-24 h-24 rounded-full p-1 glass overflow-hidden">
                            <img
                              src={getDishImageSrc(item)}
                              alt={item.name}
                              onError={(e) => {
                                e.currentTarget.src = FALLBACK_DISH_IMAGE;
                              }}
                              className="w-full h-full object-cover rounded-full"
                            />
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center gap-1 text-[11px] font-bold glass-accent-text">
                              <Star className="w-3.5 h-3.5 fill-current" />
                              <span>{ratingVal}</span>
                            </div>

                            <h3 className="text-sm font-bold text-[#181613] truncate">
                              {item.name}
                            </h3>

                            <p className="text-[11px] glass-muted line-clamp-2 leading-relaxed">
                              {item.teluguTag ||
                                'Aromatic spices & homestyle preparation'}
                            </p>
                          </div>

                          <div className="pt-4 flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#181613] tabular-nums">
                              ₹{item.price}
                            </span>

                            {orderingEnabled ? (
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.9 }}
                                transition={cardSpring}
                                onClick={() => addItemToCart(item)}
                                aria-label={`Add ${item.name}`}
                                className="w-10 h-10 rounded-full glass-btn-primary flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                              </motion.button>
                            ) : (
                              <span className="glass-chip px-2 py-0.5 rounded-full glass-muted text-xs font-semibold">
                                Not Available
                              </span>
                            )}
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>
                </section>
              </motion.div>
            ) : (
              <motion.div
                key="deepthis-menu"
                initial={{ opacity: 0, x: 18, scale: 0.99 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 18, scale: 0.99 }}
                transition={{ duration: 0.34, ease: smoothEase }}
                className="space-y-8 will-change-transform"
              >
                <div className="flex flex-col gap-3">
                  <div>
                    <h1 className="text-2xl font-medium tracking-tight text-[#181613]">
                      {heroConfig.menuTitle || "Deepthi's Menu"}
                    </h1>
                    <p className="text-xs glass-muted">
                      {tableName} • {heroConfig.menuSubtitle || 'Freshly prepared menu items'}
                    </p>
                  </div>

                  <div className="glass glass-nav-pill w-full flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth p-1">
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('all')}
                      className={`relative z-10 px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors min-h-[44px] ${
                        selectedCategory === 'all'
                          ? 'text-white'
                          : 'text-[#181613]/75 hover:bg-white/30'
                      }`}
                    >
                      {selectedCategory === 'all' && (
                        <motion.span
                          layoutId="deepthis-category-active-pill"
                          transition={tabPillSpring}
                          className="absolute inset-0 rounded-full bg-[#5C341F] shadow-xs -z-10"
                        />
                      )}
                      All ({availableMenu.length})
                    </button>

                    {categories.map((cat) => {
                      const activeCat = selectedCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedCategory(cat.id)}
                          className={`relative z-10 px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors min-h-[44px] ${
                            activeCat
                              ? 'text-white'
                              : 'text-[#181613]/75 hover:bg-white/30'
                          }`}
                        >
                          {activeCat && (
                            <motion.span
                              layoutId="deepthis-category-active-pill"
                              transition={tabPillSpring}
                              className="absolute inset-0 rounded-full bg-[#5C341F] shadow-xs -z-10"
                            />
                          )}
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`menu-items-${selectedCategory}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2, ease: smoothEase }}
                    className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-5 gap-y-12 pt-8"
                  >
                    {filteredMenuList.map((item, idx) => (
                      <motion.article
                        key={item.id}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ ...cardSpring, delay: Math.min(idx * 0.035, 0.24) }}
                        whileHover={{ y: -3 }}
                        className="relative rounded-3xl glass-card pt-14 pb-4 px-3.5 flex flex-col justify-between transition-colors will-change-transform"
                      >
                        <div className="absolute -top-9 left-1/2 -translate-x-1/2 w-20 h-20 rounded-full p-1 glass overflow-hidden">
                          <img
                            src={getDishImageSrc(item)}
                            alt={item.name}
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_DISH_IMAGE;
                            }}
                            className="w-full h-full object-cover rounded-full"
                          />
                        </div>

                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center gap-1 text-[11px] font-bold glass-accent-text">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            <span>4.9</span>
                          </div>

                          <h3 className="text-sm font-bold text-[#181613] truncate">
                            {item.name}
                          </h3>

                          <p className="text-[11px] glass-muted line-clamp-2 leading-relaxed">
                            {item.teluguTag ||
                              'Traditional village recipe & rich flavor'}
                          </p>
                        </div>

                        <div className="pt-4 flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#181613] tabular-nums">
                            ₹{item.price}
                          </span>

                          {orderingEnabled ? (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.9 }}
                              transition={cardSpring}
                              onClick={() => addItemToCart(item)}
                              aria-label={`Add ${item.name}`}
                              className="w-10 h-10 rounded-full glass-btn-primary flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                            >
                              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                            </motion.button>
                          ) : (
                            <span className="glass-chip px-2 py-0.5 rounded-full glass-muted text-[10px] font-semibold whitespace-nowrap shrink-0">
                              Not Available
                            </span>
                          )}
                        </div>
                      </motion.article>
                    ))}
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <div className="fixed bottom-4 inset-x-0 z-30 flex justify-center px-4 pointer-events-none">
          {orderingEnabled ? (
            <div className="glass-nav glass-nav-bottom glass pointer-events-auto rounded-full text-[#181613] px-4 py-2 flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setShowItemsDrawer(true)}
                className="px-3 py-1 rounded-full glass-btn text-[#181613] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors min-h-[44px]"
              >
                <ShoppingBag className="w-3.5 h-3.5 glass-accent-text" />
                <span>View Items ({cartCount})</span>
              </button>

              <span className="text-[#181613]/35">|</span>

              <button
                type="button"
                data-my-orders-trigger="true"
                onClick={() => {
                  setShowMyOrdersPopup((prev) => !prev);
                  setShowCustomerPopup(false);
                }}
                className="px-3 py-1 rounded-full glass-btn-primary font-bold flex items-center gap-1.5 cursor-pointer transition-colors tabular-nums min-h-[44px]"
              >
                <ReceiptText className="w-3.5 h-3.5" />
                <span>My Orders • ₹{combinedTotal}</span>
              </button>
            </div>
          ) : (
            <div className="glass-nav glass-nav-bottom glass pointer-events-auto w-full max-w-md md:max-w-xl text-[#181613] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setActiveTab('menu')}
                className="px-3.5 py-2 rounded-full glass-btn-primary font-bold whitespace-nowrap cursor-pointer transition-colors min-h-[40px]"
              >
                Explore Menu
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => router.push(`/table/${encodeURIComponent(tableName)}`)}
                  className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 font-bold whitespace-nowrap cursor-pointer transition-colors min-h-[40px]"
                >
                  <span className="font-simha">Simha</span>
                </button>
                {joyboyOrderingOn && (
                  <button
                    type="button"
                    onClick={() =>
                      router.push(`/joyboy?tableName=${encodeURIComponent(tableName)}`)
                    }
                    className="glass-chip is-ok px-3 py-1.5 rounded-full text-emerald-900 font-bold whitespace-nowrap cursor-pointer transition-colors min-h-[40px]"
                  >
                    <span className="font-joyboy">JoyBoy</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <AnimatePresence>
          {showItemsDrawer && (
            <motion.div
              key="deepthis-items-drawer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setShowItemsDrawer(false)}
              className="glass-overlay fixed inset-0 z-50 flex justify-end"
            >
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ duration: 0.28, ease: smoothEase }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md h-full glass-modal rounded-none text-[#181613] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col justify-between gap-5 overflow-y-auto deepthis-warm-scroll text-xs will-change-transform"
              >
                <div className="space-y-4">
                  <div className="glass-row flex items-center justify-between pb-3">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider glass-accent-text block">
                        {tableName}
                      </span>
                      <h2 className="text-lg font-bold text-[#181613]">
                        Selected Items ({cartCount})
                      </h2>
                    </div>
                    <button
                      type="button"
                      aria-label="Close items drawer"
                      onClick={() => setShowItemsDrawer(false)}
                      className="w-10 h-10 p-0 rounded-full glass-btn text-[#181613] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {cart.length === 0 ? (
                    <p className="py-10 text-center glass-muted">
                      No items selected yet. Tap + on any dish to add.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {cart.map(({ item, qty }) => (
                        <div
                          key={item.id}
                          className="p-3 rounded-2xl glass-card flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#181613] truncate">
                              {item.name}
                            </p>
                            <p className="text-[11px] glass-muted tabular-nums">
                              ₹{item.price} × {qty} = ₹{item.price * qty}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => adjustCartQty(item.id, -1)}
                              className="glass-btn w-10 h-10 rounded-full flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-4 text-center font-bold tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustCartQty(item.id, 1)}
                              className="w-10 h-10 rounded-full glass-btn-primary flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => adjustCartQty(item.id, -qty)}
                              className="glass-chip is-danger w-10 h-10 rounded-full text-red-700 flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {cart.length > 0 && (
                  <div className="glass-row pt-4 space-y-3">
                    <div className="space-y-2">
                      <label
                        htmlFor="deepthis-order-instructions"
                        className="text-[11px] font-bold uppercase tracking-wider glass-accent-text block"
                      >
                        Order Instructions (Optional)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {(['Spicy', 'No Spice', 'No Tasting Salt', 'Less Oil'] as const).map(
                          (chip) => {
                            const active = orderInstructions
                              .toLowerCase()
                              .includes(chip.toLowerCase());
                            return (
                              <button
                                key={chip}
                                type="button"
                                data-active={active ? 'true' : undefined}
                                onClick={() =>
                                  setOrderInstructions((prev) => {
                                    const list = prev
                                      .split(',')
                                      .map((p) => p.trim())
                                      .filter(Boolean);
                                    const exists = list.some(
                                      (p) => p.toLowerCase() === chip.toLowerCase(),
                                    );
                                    if (exists) {
                                      return list
                                        .filter(
                                          (p) =>
                                            p.toLowerCase() !== chip.toLowerCase(),
                                        )
                                        .join(', ');
                                    }
                                    return [...list, chip].join(', ');
                                  })
                                }
                                className="glass-chip px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer"
                              >
                                {chip}
                              </button>
                            );
                          },
                        )}
                      </div>
                      <input
                        id="deepthis-order-instructions"
                        type="text"
                        maxLength={120}
                        value={orderInstructions}
                        onChange={(e) => setOrderInstructions(e.target.value)}
                        placeholder="e.g. spicy, no spice, no tasting salt"
                        className="glass-input h-10 rounded-xl px-3 text-xs text-[#181613] outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-between text-sm font-bold">
                      <span>Items Total</span>
                      <span className="tabular-nums">₹{cartTotal}</span>
                    </div>
                    <button
                      type="button"
                      disabled={!orderingEnabled}
                      onClick={handlePlaceOrder}
                      className="w-full py-3 rounded-xl glass-btn-primary disabled:opacity-50 disabled:cursor-not-allowed font-bold uppercase tracking-wider cursor-pointer min-h-[44px]"
                    >
                      {!orderingEnabled
                        ? 'Not Available • Explore Menu'
                        : isConfirmedByWaiter
                        ? `Start New Bill • ₹${cartTotal}`
                        : `Send Order • ₹${cartTotal}`}
                    </button>
                  </div>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showGuestModal && (
            <motion.div
              key="deepthis-guest-modal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => {
                if (guest) setShowGuestModal(false);
              }}
              className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={cardSpring}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-3xl glass-modal p-6 space-y-4 text-xs will-change-transform"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 glass-accent-text font-bold">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{tableName}</span>
                  </div>
                  {guest && (
                    <button
                      type="button"
                      aria-label="Close guest details modal"
                      onClick={() => setShowGuestModal(false)}
                      className="w-9 h-9 p-0 rounded-full glass-btn text-[#181613] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="space-y-0.5">
                  <h3 className="text-lg font-bold text-[#181613]">
                    Enter Name &amp; Number
                  </h3>
                  <p className="text-[11px] glass-muted">
                    QR scan check-in for {tableName}
                  </p>
                </div>

                {guestLoginError && (
                  <div className="glass-chip is-danger p-2.5 rounded-xl text-red-700 font-semibold w-full">
                    {guestLoginError}
                  </div>
                )}

                <form onSubmit={handleSaveGuest} className="space-y-3">
                  <div>
                    <label className="glass-muted block mb-1">Name</label>
                    <div className="relative">
                      <User className="w-3.5 h-3.5 glass-accent-text absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        maxLength={50}
                        value={guestNameInput}
                        onChange={(e) => setGuestNameInput(e.target.value)}
                        placeholder="Your name"
                        className="glass-input h-10 rounded-xl pl-9 pr-3 text-[#181613] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="glass-muted block mb-1">
                      Phone Number
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 glass-accent-text absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        maxLength={10}
                        value={guestPhoneInput}
                        onChange={(e) =>
                          setGuestPhoneInput(
                            e.target.value.replace(/\D/g, '').slice(0, 10),
                          )
                        }
                        placeholder="9876543210"
                        className="glass-input h-10 rounded-xl pl-9 pr-3 text-[#181613] tabular-nums outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl glass-btn-primary font-bold uppercase tracking-wider cursor-pointer min-h-[44px]"
                  >
                    Continue
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        </MobileScreenShell>
      </div>
    </MotionConfig>
  );
}
