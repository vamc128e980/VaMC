'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { supabase } from '@/lib/supabase';
import { subscribeCoalescedChannel } from '@/lib/realtime';
import {
  escapeIlikePattern,
  isValidStrictGuestName,
  isValidStrictIndianMobile,
  normalizeIndianPhone,
  normalizeStrictGuestName,
} from '@/lib/validation';
import {
  MobileScreenShell,
  GlassGridSkeleton,
  listContainerVariants,
  listItemVariants,
} from '@/components/LiquidGlass';
import { LanguageToggle } from '@/components/LanguageToggle';
import {
  Plus,
  Minus,
  ShoppingBag,
  X,
  Receipt,
  Sparkles,
  Image as ImgIcon,
  AlertTriangle,
  Search,
  BellRing,
  Check,
  Hash,
  CheckCircle2,
  User,
  Phone,
  MapPin,
} from 'lucide-react';

const butterSpring = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.45,
};

const triggerHaptic = (ms = 12) => {
  if (typeof window !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms);
    } catch {}
  }
};

interface MenuCategory {
  id: string | number;
  name?: string | null;
  name_en?: string | null;
  sort_order?: number | null;
}

interface MenuAddonItem {
  id: string | number;
  name: string;
  price: number;
  is_available?: boolean;
}

interface WeightVariant {
  size: string;
  price: number;
}

interface MenuDishItem {
  id: string | number;
  name?: string | null;
  name_en?: string | null;
  price: number;
  image_url?: string | null;
  food_type?: string | null;
  category_id?: string | number | null;
  is_available?: boolean;
  has_addons?: boolean;
  addon_ids?: Array<string | number> | null;
  is_retail_item?: boolean;
  weight_variants?: WeightVariant[] | null;
}

interface TableCartItem {
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  itemType?: string;
  isCombo?: boolean;
  selectedAddons?: MenuAddonItem[];
  selectedWeightVariant?: WeightVariant | null;
  isComplimentary?: boolean;
}

interface RetailDfItem {
  id: string | number;
  name: string;
  selling_price: number;
  image_url?: string | null;
  weight_variants?: WeightVariant[] | null;
}

interface PromoBanner {
  id: string | number;
  title?: string | null;
  image_url: string;
  is_active?: boolean;
}

interface SessionOrderedItem {
  id?: string | number;
  quantity: number;
  unit_price: number;
  item_name?: string;
  cooking_notes?: string | null;
  menu_items?: {
    name_en?: string;
    name?: string;
    price?: number;
  } | null;
}

export default function LuxuryCustomerTablePage() {
  const params = useParams();
  const rawTableParam = useMemo(() => {
    try {
      return decodeURIComponent((params?.id as string) || '');
    } catch {
      return '';
    }
  }, [params?.id]);

  const [realTableNumber, setRealTableNumber] = useState<number | null>(null);
  const [displayTableName, setDisplayTableName] = useState<string>('');
  const [tableResolved, setTableResolved] = useState<boolean>(false);
  const [tableNotFound, setTableNotFound] = useState<boolean>(false);

  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuDishItem[]>([]);
  const [addons, setAddons] = useState<MenuAddonItem[]>([]);

  // Retail Dry Fruits for Cart Impulse Slider
  const [dfItems, setDfItems] = useState<RetailDfItem[]>([]);

  const [banners, setBanners] = useState<PromoBanner[]>([]);
  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | number | null>(null);

  // Customization Bottom Sheet States (Only for Item Add-ons & Retail Pack Sizes)
  const [customizingItem, setCustomizingItem] = useState<MenuDishItem | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<number[]>([]);
  const [selectedWeightVariant, setSelectedWeightVariant] = useState<WeightVariant | null>(
    null,
  );

  const [cart, setCart] = useState<TableCartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Customer & Check-In States
  const [customerName, setCustomerName] = useState('');
  const [nameError, setNameError] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [sessionHasVerifiedPhone, setSessionHasVerifiedPhone] = useState(false);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [guestNameInput, setGuestNameInput] = useState('');
  const [guestPhoneInput, setGuestPhoneInput] = useState('');
  const [guestModalError, setGuestModalError] = useState('');
  const guestPromptedRef = useRef<boolean>(false);

  const [activeOrderToken, setActiveOrderToken] = useState<string | null>(null);
  const [activeBatchStatus, setActiveBatchStatus] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSessionStatus, setActiveSessionStatus] = useState<'active' | 'billing_pending' | null>(null);
  const [requestingBill, setRequestingBill] = useState(false);
  const activeSessionIdRef = useRef<string | null>(null);
  const [activeSessionTotal, setActiveSessionTotal] = useState<number>(0);
  const [sessionOrderedItems, setSessionOrderedItems] = useState<SessionOrderedItem[]>([]);
  const [isTotalBillModalOpen, setIsTotalBillModalOpen] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [menuLoading, setMenuLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3800);
  }, []);

  // Resolve table strictly by Admin-configured table_name
  const resolveTableIdentity = useCallback(async () => {
    const cleanParam = rawTableParam.trim();
    if (!cleanParam) {
      setTableResolved(false);
      setTableNotFound(true);
      return;
    }

    setTableResolved(false);
    try {
      const escapedName = escapeIlikePattern(cleanParam);
      const { data: matched, error } = await supabase
        .from('restaurant_tables')
        .select('*')
        .ilike('table_name', escapedName)
        .maybeSingle();

      if (error || !matched || !matched.table_name) {
        setRealTableNumber(null);
        setTableResolved(false);
        setTableNotFound(true);
        return;
      }

      setRealTableNumber(Number(matched.table_number));
      setDisplayTableName(String(matched.table_name));
      setTableResolved(true);
      setTableNotFound(false);
    } catch {
      setTableResolved(false);
      setTableNotFound(true);
    }
  }, [rawTableParam]);

  useEffect(() => {
    void resolveTableIdentity();
  }, [resolveTableIdentity]);

  const isGuestCheckedIn =
    sessionHasVerifiedPhone ||
    (isValidStrictGuestName(customerName) &&
      isValidStrictIndianMobile(customerPhone));

  const resetClientForNewGuest = useCallback(
    (previousSessionId?: string | null, toastMessage?: string) => {
      if (typeof window !== 'undefined') {
        try {
          if (previousSessionId) {
            localStorage.removeItem(
              `vamc_simha_session_token_${previousSessionId}`,
            );
          }
          if (realTableNumber) {
            localStorage.removeItem(
              `vamc_simha_last_session_${realTableNumber}`,
            );
            sessionStorage.removeItem(`vamc_simha_guest_v1_${realTableNumber}`);
          }
        } catch {
          // Ignore storage cleanup errors
        }
      }
      setActiveSessionId(null);
      activeSessionIdRef.current = null;
      setActiveSessionStatus(null);
      setSessionHasVerifiedPhone(false);
      setActiveSessionTotal(0);
      setSessionOrderedItems([]);
      setActiveOrderToken(null);
      setActiveBatchStatus(null);
      setCustomerName('');
      setCustomerPhone('');
      setGuestNameInput('');
      setGuestPhoneInput('');
      setNameError('');
      setPhoneError('');
      setGuestModalError('');
      if (toastMessage) {
        setCart([]);
        setIsCartOpen(false);
        setIsTotalBillModalOpen(false);
        showToast(toastMessage);
      }
    },
    [realTableNumber, showToast],
  );

  const loadSessionFromServer = useCallback(async (sessionId: string) => {
    try {
      const storedToken =
        typeof window !== 'undefined'
          ? localStorage.getItem(`vamc_simha_session_token_${sessionId}`) || ''
          : '';
      const res = await fetch(`/api/session?sessionId=${encodeURIComponent(sessionId)}`, {
        cache: 'no-store',
        headers: storedToken ? { 'x-session-token': storedToken } : undefined,
      });
      if (res.status === 403 || res.status === 404) {
        if (typeof window !== 'undefined' && storedToken) {
          try {
            localStorage.removeItem(`vamc_simha_session_token_${sessionId}`);
            if (realTableNumber) {
              localStorage.removeItem(`vamc_simha_last_session_${realTableNumber}`);
            }
          } catch {
            // ignore storage cleanup errors
          }
        }
        if (activeSessionIdRef.current === sessionId) {
          resetClientForNewGuest(sessionId);
        }
        return;
      }
      if (!res.ok) return;
      const data = await res.json();

      if (data?.session) {
        const isOpenStatus =
          data.session.status === 'active' ||
          data.session.status === 'billing_pending';
        if (!isOpenStatus || data.session.payment_status === 'paid') {
          resetClientForNewGuest(
            String(data.session.id || sessionId),
            'Bill paid & table cleared — ready for next guest',
          );
          guestPromptedRef.current = true;
          setShowGuestModal(true);
          return;
        }

        setActiveSessionId(data.session.id);
        activeSessionIdRef.current = data.session.id;
        setActiveSessionStatus(
          data.session.status === 'billing_pending'
            ? 'billing_pending'
            : 'active',
        );
        setActiveSessionTotal(Number(data.session.total_amount ?? 0));
        const serverHasValidPhone = Boolean(
          data.session.has_customer_phone ||
            isValidStrictIndianMobile(data.session.customer_phone),
        );
        setSessionHasVerifiedPhone(serverHasValidPhone);
        if (data.session.customer_name) {
          const n = String(data.session.customer_name);
          setCustomerName(n);
          setGuestNameInput(n);
          setNameError('');
        }
        if (data.session.customer_phone) {
          const p = normalizeIndianPhone(String(data.session.customer_phone));
          if (isValidStrictIndianMobile(p)) {
            setCustomerPhone(p);
            setGuestPhoneInput(p);
            setPhoneError('');
          }
        }
        if (serverHasValidPhone) {
          setShowGuestModal(false);
        } else if (!guestPromptedRef.current) {
          guestPromptedRef.current = true;
          setShowGuestModal(true);
        }
        if (data.session.order_pin) {
          setActiveOrderToken(String(data.session.order_pin));
        }
      }

      if (Array.isArray(data?.batches) && data.batches.length > 0) {
        const latestBatch = data.batches[data.batches.length - 1];
        if (latestBatch?.status) setActiveBatchStatus(String(latestBatch.status));
      }

      if (Array.isArray(data?.items)) {
        setSessionOrderedItems(data.items as SessionOrderedItem[]);
      }
    } catch {}
  }, [realTableNumber, resetClientForNewGuest]);

  const syncSessionData = useCallback(async () => {
    if (!realTableNumber) return;
    try {
      let storedToken = '';
      if (typeof window !== 'undefined') {
        try {
          const candidateId =
            activeSessionIdRef.current ||
            localStorage.getItem(`vamc_simha_last_session_${realTableNumber}`) ||
            '';
          if (candidateId) {
            storedToken =
              localStorage.getItem(`vamc_simha_session_token_${candidateId}`) || '';
          }
        } catch {
          storedToken = '';
        }
      }
      const res = await fetch(`/api/session?table=${realTableNumber}`, {
        cache: 'no-store',
        headers: storedToken ? { 'x-session-token': storedToken } : undefined,
      });
      if (!res.ok) return;
      const data = await res.json();

      if (data?.session?.id) {
        const sid = String(data.session.id);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`vamc_simha_last_session_${realTableNumber}`, sid);
          } catch {
            // ignore storage errors
          }
        }
        await loadSessionFromServer(sid);
      } else {
        const previousSessionId = activeSessionIdRef.current;
        if (previousSessionId) {
          resetClientForNewGuest(
            previousSessionId,
            'Bill paid & table cleared — ready for next guest',
          );
          guestPromptedRef.current = true;
          setShowGuestModal(true);
        } else {
          setActiveSessionId(null);
          activeSessionIdRef.current = null;
          setSessionHasVerifiedPhone(false);
          setActiveSessionTotal(0);
          setSessionOrderedItems([]);
          setActiveOrderToken(null);
          setActiveBatchStatus(null);
          if (!guestPromptedRef.current) {
            guestPromptedRef.current = true;
            setShowGuestModal(true);
          }
        }
      }
    } catch {}
  }, [realTableNumber, loadSessionFromServer, resetClientForNewGuest]);

  const fetchBannersOnly = useCallback(async () => {
    const { data: bnrs } = await supabase
      .from('promo_banners')
      .select('*')
      .eq('is_active', true)
      .order('id', { ascending: false });
    if (bnrs) {
      setBanners(bnrs as PromoBanner[]);
      setCurrentBannerIndex(0);
    }
  }, []);

  const fetchMenuData = useCallback(async () => {
    try {
      const [
        { data: cats },
        { data: items },
        { data: adns },
        { data: bnrs },
        { data: dfs },
      ] = await Promise.all([
        supabase.from('categories').select('*').order('sort_order', { ascending: true }),
        supabase.from('menu_items').select('*').eq('is_available', true).order('id', { ascending: true }),
        supabase.from('menu_addons').select('*').eq('is_available', true).order('id', { ascending: true }),
        supabase.from('promo_banners').select('*').eq('is_active', true).order('id', { ascending: false }),
        supabase.from('df_menu_items').select('id, name, selling_price, stock_quantity, image_url, weight_variants').order('name', { ascending: true }),
      ]);

      if (cats && cats.length > 0) {
        setCategories(cats as MenuCategory[]);
        setSelectedCategory((prev) => prev ?? cats[0].id);
      }
      if (items) setMenuItems(items as MenuDishItem[]);
      if (adns) setAddons(adns as MenuAddonItem[]);
      if (dfs) setDfItems(dfs as RetailDfItem[]);

      if (bnrs) {
        setBanners(bnrs as PromoBanner[]);
        setCurrentBannerIndex(0);
      }
    } finally {
      setMenuLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!tableResolved || !realTableNumber) return;
    void syncSessionData();
    void fetchMenuData();

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncSessionData();
      }
    }, 8000);

    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncSessionData();
      }
    };
    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);

    const unsubscribe = subscribeCoalescedChannel(`table-${realTableNumber}-rt`, [
      {
        table: 'table_sessions',
        filter: `table_number=eq.${realTableNumber}`,
        onEvent: () => {
          void syncSessionData();
        },
      },
      {
        table: 'order_batches',
        filter: `table_number=eq.${realTableNumber}`,
        onEvent: () => {
          if (activeSessionIdRef.current) {
            void loadSessionFromServer(activeSessionIdRef.current);
          } else {
            void syncSessionData();
          }
        },
      },
      {
        table: 'promo_banners',
        onEvent: () => {
          void fetchBannersOnly();
        },
      },
    ]);

    return () => {
      window.clearInterval(pollTimer);
      window.removeEventListener('focus', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      unsubscribe();
    };
  }, [
    realTableNumber,
    tableResolved,
    syncSessionData,
    fetchMenuData,
    loadSessionFromServer,
    fetchBannersOnly,
  ]);

  useEffect(() => {
    if (banners.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentBannerIndex((prev) => (prev + 1) % banners.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [banners.length]);

  const addToCartDirect = (
    item: MenuDishItem | RetailDfItem,
    isCombo = false,
    chosenAddons: MenuAddonItem[] = [],
    chosenVariant: WeightVariant | null = null,
    isFree = false,
    itemType = 'main',
  ) => {
    if (!isGuestCheckedIn) {
      setGuestNameInput(customerName);
      setGuestPhoneInput(customerPhone);
      setGuestModalError(
        'Enter your Guest Name & 10-digit Indian mobile (+91) before adding items.',
      );
      setShowGuestModal(true);
      return;
    }
    triggerHaptic(15);
    const rawPrice =
      itemType === 'main'
        ? Number((item as MenuDishItem).price ?? 0)
        : Number((item as RetailDfItem).selling_price ?? 0);
    const effectivePrice = isFree ? 0 : chosenVariant ? Number(chosenVariant.price) : rawPrice;
    const displayName = (item as MenuDishItem).name_en || item.name || 'Item';

    setCart((prev) => {
      const existing = prev.find(
        (ci) =>
          String(ci.menuItemId) === String(item.id) &&
          (ci.itemType ?? 'main') === itemType &&
          Boolean(ci.isComplimentary) === isFree &&
          (ci.selectedWeightVariant?.size ?? '') === (chosenVariant?.size ?? '') &&
          JSON.stringify((ci.selectedAddons ?? []).map((a) => Number(a.id)).sort((a, b) => a - b)) ===
            JSON.stringify(chosenAddons.map((a) => Number(a.id)).sort((a, b) => a - b)),
      );

      if (existing) {
        return prev.map((ci) => (ci === existing ? { ...ci, quantity: ci.quantity + 1 } : ci));
      }

      return [
        ...prev,
        {
          menuItemId: String(item.id),
          name: displayName,
          unitPrice: effectivePrice,
          quantity: 1,
          itemType,
          isCombo,
          selectedAddons: chosenAddons,
          selectedWeightVariant: chosenVariant,
          isComplimentary: isFree,
        },
      ];
    });
  };

  const handleItemAddClick = (item: MenuDishItem) => {
    if (!isGuestCheckedIn) {
      setGuestNameInput(customerName);
      setGuestPhoneInput(customerPhone);
      setGuestModalError(
        'Enter your Guest Name & 10-digit Indian mobile (+91) to start ordering.',
      );
      setShowGuestModal(true);
      return;
    }
    triggerHaptic(15);
    const itemAddons = item.has_addons
      ? addons.filter((a) =>
          Array.isArray(item.addon_ids)
            ? item.addon_ids.map(Number).includes(Number(a.id))
            : true,
        )
      : [];
    const hasRetailVariants =
      item.is_retail_item &&
      Array.isArray(item.weight_variants) &&
      item.weight_variants.length > 0;

    if (itemAddons.length > 0 || hasRetailVariants) {
      setCustomizingItem(item);
      setSelectedAddonIds([]);
      setSelectedWeightVariant(
        hasRetailVariants && item.weight_variants ? item.weight_variants[0] : null,
      );
    } else {
      addToCartDirect(item, false);
    }
  };

  const confirmCustomizationAndAdd = () => {
    if (!customizingItem) return;
    const chosenAddons = addons.filter((a) => selectedAddonIds.includes(Number(a.id)));
    addToCartDirect(customizingItem, false, chosenAddons, selectedWeightVariant, false, 'main');
    setCustomizingItem(null);
    setSelectedAddonIds([]);
    setSelectedWeightVariant(null);
  };

  const removeFromCart = (index: number) => {
    triggerHaptic(12);
    setCart((prev) => {
      const target = prev[index];
      if (!target) return prev;
      if (target.quantity > 1) {
        return prev.map((ci, i) => (i === index ? { ...ci, quantity: ci.quantity - 1 } : ci));
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const cartGrandTotal = useMemo(() => {
    return cart.reduce((sum, ci) => {
      if (ci.isComplimentary) return sum;
      const basePrice = Number(ci.unitPrice ?? 0);
      const addOnsTotal = (ci.selectedAddons ?? []).reduce(
        (aSum, a) => aSum + Number(a.price ?? 0),
        0,
      );
      return sum + (basePrice + addOnsTotal) * ci.quantity;
    }, 0);
  }, [cart]);

  const cartItemCount = cart.reduce((sum, ci) => sum + ci.quantity, 0);
  const runningGrandTotal = activeSessionTotal + cartGrandTotal;

  const handleCallWaiter = async (callType: 'water' | 'waiter') => {
    if (!realTableNumber) return;
    triggerHaptic(25);
    try {
      const qt =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('qt') ||
            new URLSearchParams(window.location.search).get('t')
          : null;
      const sid = activeSessionIdRef.current;
      const storedToken =
        sid && typeof window !== 'undefined'
          ? localStorage.getItem(`vamc_simha_session_token_${sid}`) || undefined
          : undefined;
      const res = await fetch('/api/table/call-waiter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(storedToken ? { 'x-session-token': storedToken } : {}),
        },
        body: JSON.stringify({
          table_number: realTableNumber,
          call_type: callType,
          qr_token: qt || null,
          session_id: sid || null,
          session_token: storedToken || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Unable to notify steward right now.');
      }
      showToast(`🔔 Steward notified for ${displayTableName}!`);
    } catch {
      showToast('Unable to notify steward right now.');
    }
  };

  const handlePlaceOrder = async () => {
    if (loading || cart.length === 0) return;
    triggerHaptic(30);
    if (!realTableNumber) return showToast('Invalid table QR.');

    const currentSessionId = activeSessionIdRef.current;
    const cleanName = normalizeStrictGuestName(customerName);
    const cleanPhone = normalizeIndianPhone(customerPhone);
    const requiresIdentity = !currentSessionId || !sessionHasVerifiedPhone;

    if (requiresIdentity || cleanName.length > 0) {
      if (!isValidStrictGuestName(cleanName)) {
        const msg =
          'Enter a real Guest Name (2–45 letters only; numbers or placeholders not allowed).';
        setNameError(msg);
        setGuestNameInput(customerName);
        setGuestPhoneInput(customerPhone);
        setGuestModalError(msg);
        setShowGuestModal(true);
        return showToast(msg);
      }
      setNameError('');
    }

    if (requiresIdentity || cleanPhone.length > 0) {
      if (!isValidStrictIndianMobile(cleanPhone)) {
        const msg =
          'Orders without a valid 10-digit Indian mobile number (+91, starting 6–9) are not accepted.';
        setPhoneError(msg);
        setGuestNameInput(customerName);
        setGuestPhoneInput(customerPhone);
        setGuestModalError(msg);
        setShowGuestModal(true);
        return showToast(msg);
      }
      setPhoneError('');
    }

    setLoading(true);
    try {
      const mainItems = cart.filter((ci) => (ci.itemType ?? 'main') === 'main');
      const dfCartItems = cart.filter((ci) => ci.itemType === 'df');

      let resolvedSessionId = currentSessionId;
      let resolvedPin = activeOrderToken;

      const qt =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('qt') ||
            new URLSearchParams(window.location.search).get('t')
          : null;

      const storedSessionToken =
        currentSessionId && typeof window !== 'undefined'
          ? localStorage.getItem(`vamc_simha_session_token_${currentSessionId}`) || undefined
          : undefined;

      const orderRes = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(storedSessionToken ? { 'x-session-token': storedSessionToken } : {}),
        },
        body: JSON.stringify({
          table_number: realTableNumber,
          session_id: currentSessionId,
          session_token: storedSessionToken || null,
          source: 'qr',
          qr_token: qt || null,
          customer_name: cleanName || null,
          customer_phone: cleanPhone || null,
          items: mainItems.map((ci) => {
            const addonNames = (ci.selectedAddons ?? []).map((a) => a.name).join(', ');
            const variantText = ci.selectedWeightVariant?.size
              ? `[${ci.selectedWeightVariant.size}]`
              : '';
            const noteParts = [variantText, addonNames ? `+ ${addonNames}` : '']
              .filter(Boolean)
              .join(' ');

            return {
              menu_item_id: Number(ci.menuItemId),
              quantity: ci.quantity,
              cooking_notes: noteParts || null,
              selected_weight_variant: ci.selectedWeightVariant?.size
                ? { size: String(ci.selectedWeightVariant.size) }
                : null,
              selected_addons: (ci.selectedAddons ?? []).map((a) => ({
                name: String(a.name),
              })),
            };
          }),
          df_items: dfCartItems.map((ci) => ({
            menu_item_id: Number(ci.menuItemId),
            quantity: ci.quantity,
            is_complimentary: Boolean(ci.isComplimentary),
          })),
        }),
      });

      const orderData = await orderRes.json();
      if (!orderRes.ok || !orderData?.success) {
        throw new Error(orderData?.error || 'Order placement failed.');
      }

      resolvedSessionId = orderData.order?.session_id ?? resolvedSessionId;
      resolvedPin = orderData.order?.order_pin ?? resolvedPin;
      if (resolvedSessionId && orderData.sessionToken && typeof window !== 'undefined') {
        localStorage.setItem(
          `vamc_simha_session_token_${String(resolvedSessionId)}`,
          String(orderData.sessionToken),
        );
        if (realTableNumber) {
          localStorage.setItem(
            `vamc_simha_last_session_${realTableNumber}`,
            String(resolvedSessionId),
          );
        }
      }

      if (resolvedPin) setActiveOrderToken(String(resolvedPin));
      setActiveBatchStatus('sent_to_kitchen');
      setCart([]);
      setIsCartOpen(false);

      if (resolvedSessionId) {
        await loadSessionFromServer(String(resolvedSessionId));
      } else {
        await syncSessionData();
      }

      showToast(`Order placed! Token #${resolvedPin ?? 'Active'}`);
    } catch (err) {
      showToast('Order error: ' + (err instanceof Error ? err.message : 'Unable to submit order'));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGuestCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = normalizeStrictGuestName(guestNameInput);
    const cleanPhone = normalizeIndianPhone(guestPhoneInput);

    if (!isValidStrictGuestName(cleanName)) {
      setGuestModalError(
        'Enter a valid Guest Name (2–45 letters only; no numbers or fake placeholders).',
      );
      return;
    }
    if (!isValidStrictIndianMobile(cleanPhone)) {
      setGuestModalError(
        'Only valid 10-digit Indian mobile numbers (+91, starting with 6–9) are accepted.',
      );
      return;
    }

    setCustomerName(cleanName);
    setCustomerPhone(cleanPhone);
    setNameError('');
    setPhoneError('');
    setGuestModalError('');
    setShowGuestModal(false);

    let recoveredTotal = 0;
    if (realTableNumber) {
      try {
        const previousSessionId = localStorage.getItem(`vamc_simha_last_session_${realTableNumber}`);
        const previousSessionToken = previousSessionId
          ? localStorage.getItem(`vamc_simha_session_token_${previousSessionId}`)
          : null;
        const recoverRes = await fetch('/api/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            table_number: realTableNumber,
            customer_name: cleanName,
            customer_phone: cleanPhone,
            session_token: previousSessionToken,
          }),
        });
        const recoverData = await recoverRes.json().catch(() => null);
        if (
          recoverRes.ok &&
          recoverData?.session?.id
        ) {
          const sid = String(recoverData.session.id);
          if (typeof window !== 'undefined' && recoverData.sessionToken) {
            try {
              localStorage.setItem(
                `vamc_simha_session_token_${sid}`,
                String(recoverData.sessionToken),
              );
              localStorage.setItem(
                `vamc_simha_last_session_${realTableNumber}`,
                sid,
              );
            } catch {
              // ignore storage errors
            }
          }
          setActiveSessionId(sid);
          activeSessionIdRef.current = sid;
          setActiveSessionStatus(
            recoverData.session.status === 'billing_pending'
              ? 'billing_pending'
              : 'active',
          );
          recoveredTotal = Number(recoverData.session.total_amount ?? 0);
          setActiveSessionTotal(recoveredTotal);
          setSessionHasVerifiedPhone(true);
          if (recoverData.session.order_pin) {
            setActiveOrderToken(String(recoverData.session.order_pin));
          }
          if (Array.isArray(recoverData.batches) && recoverData.batches.length > 0) {
            const latestBatch = recoverData.batches[recoverData.batches.length - 1];
            if (latestBatch?.status) {
              setActiveBatchStatus(String(latestBatch.status));
            }
          }
          if (Array.isArray(recoverData.items)) {
            setSessionOrderedItems(recoverData.items as SessionOrderedItem[]);
          }
        }
      } catch {
        // Ignore recovery errors and allow normal check-in
      }
    }

    showToast(
      recoveredTotal > 0
        ? `Welcome back, ${cleanName}! Running bill ₹${recoveredTotal.toFixed(0)} restored.`
        : `Welcome, ${cleanName}! Checked in for ${displayTableName}.`,
    );
  };

  const handleRequestCounterBill = async () => {
    const sid = activeSessionIdRef.current;
    if (!sid || requestingBill) return;
    setRequestingBill(true);
    triggerHaptic(20);
    try {
      const storedToken =
        typeof window !== 'undefined'
          ? localStorage.getItem(`vamc_simha_session_token_${sid}`) || undefined
          : undefined;
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(storedToken ? { 'x-session-token': storedToken } : {}),
        },
        body: JSON.stringify({
          action: 'request_bill',
          session_id: sid,
          session_token: storedToken,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Unable to move bill to counter.');
      }
      setActiveSessionStatus('billing_pending');
      showToast('Bill sent to Counter — Awaiting Counter Payment');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to request counter bill.');
    } finally {
      setRequestingBill(false);
    }
  };

  const filteredMenuItems = useMemo(() => {
    return menuItems.filter((item) => {
      if (item.is_retail_item) return false;
      const dishName = (item.name_en || item.name || '').toLowerCase();
      if (searchQuery.trim()) return dishName.includes(searchQuery.toLowerCase());
      return item.category_id === selectedCategory;
    });
  }, [menuItems, searchQuery, selectedCategory]);

  if (tableNotFound) {
    return (
      <div data-portal="table" className="min-h-[100svh] bg-black text-[#FCF6BA] flex flex-col items-center justify-center p-6 text-center font-mono relative selection:bg-[#D4AF37] selection:text-black">
        <div className="glass-bg" aria-hidden="true" />
        <AlertTriangle className="w-12 h-12 text-[#D4AF37] mb-3" />
        <h2 className="text-xl font-bold uppercase text-white">Table QR Invalid</h2>
        <p className="text-xs text-neutral-400 mt-1.5 max-w-xs">
          Please scan the official QR code placed on your table.
        </p>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div data-portal="table" className="min-h-[100svh] bg-black text-[#FCF6BA] font-simha antialiased relative overflow-x-clip selection:bg-[#D4AF37] selection:text-black">
      <div className="glass-bg" aria-hidden="true" />
      <MobileScreenShell className="pb-[calc(9rem+env(safe-area-inset-bottom))]">
      {/* Non-blocking Toast Banner */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            key={toastMsg}
            initial={{ opacity: 0, y: -20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.96 }}
            transition={butterSpring}
            className="fixed top-20 inset-x-4 max-w-md mx-auto z-[70] px-4 py-3 rounded-2xl glass text-[#FCF6BA] font-mono text-xs font-bold flex items-center gap-2 will-change-transform"
          >
            <CheckCircle2 className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>{toastMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Header */}
      <header className="sticky top-2 z-40 mx-3 sm:mx-auto max-w-6xl mt-2 glass-nav px-3 sm:px-4 py-2.5 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] tracking-[0.2em] font-mono uppercase text-[#D4AF37] block font-bold">
              ROYAL FINE-DINE
            </span>
            <h1 className="text-base font-black text-amber-200 tracking-wide mt-0.5 truncate">
              {displayTableName}
            </h1>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <LanguageToggle variant="table" />
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={butterSpring}
              onClick={() => {
                setGuestNameInput(customerName);
                setGuestPhoneInput(customerPhone);
                setGuestModalError('');
                setShowGuestModal(true);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-mono font-bold cursor-pointer min-h-[44px] ${
                isGuestCheckedIn
                  ? 'glass-btn text-[#FCF6BA]'
                  : 'glass-chip is-warn text-amber-200 border-amber-400/50'
              }`}
              title="Guest Name & Indian Mobile Check-In"
            >
              <User className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span className="truncate max-w-[100px]">
                {isGuestCheckedIn
                  ? customerName || 'Verified'
                  : 'Check-In *'}
              </span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={butterSpring}
              onClick={() => setIsTotalBillModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl glass-btn text-left cursor-pointer min-h-[44px]"
            >
              <Receipt className="w-3.5 h-3.5 text-[#D4AF37]" />
              <div>
                <span className="text-[10px] block uppercase font-mono text-neutral-400 leading-none">
                  LEDGER
                </span>
                <span className="text-xs font-mono font-black text-[#FCF6BA]">
                  ₹{runningGrandTotal.toFixed(2)}
                </span>
              </div>
            </motion.button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="relative z-10 max-w-6xl mx-auto px-3 sm:px-6 pt-4 space-y-5">
        {/* Token Badge */}
        <AnimatePresence>
          {activeOrderToken && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={butterSpring}
              className="p-3.5 rounded-[24px] glass-card flex items-center justify-between font-mono will-change-transform"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#D4AF37] text-black flex items-center justify-center font-black">
                  <Hash className="w-4 h-4 stroke-[3]" />
                </div>
                <div>
                  <span className="text-xs text-neutral-400 uppercase block">
                    Order Token
                  </span>
                  <span className="text-base font-black text-white">#{activeOrderToken}</span>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-xl text-xs font-black uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-400/40">
                {activeBatchStatus === 'pending_waiter' ? 'Pending Steward' : 'In Kitchen 👨‍🍳'}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#D4AF37]/80 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search our handcrafted delights..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full glass-input text-white placeholder-neutral-500 rounded-2xl pl-11 pr-4 py-2.5 text-base sm:text-xs transition-colors outline-none"
          />
        </div>

        {/* PROMO SLIDER BANNERS */}
        {banners.length > 0 && (
          <div className="relative w-full min-h-[175px] aspect-[16/9] sm:min-h-[210px] sm:aspect-[16/7] md:min-h-[240px] lg:aspect-[16/7] overflow-hidden rounded-[24px] border border-[#D4AF37]/35 shadow-xl bg-neutral-950">
            <AnimatePresence mode="wait">
              {banners[currentBannerIndex] && (
                <motion.img
                  key={banners[currentBannerIndex].id}
                  initial={{ opacity: 0, scale: 1.02 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: 'easeOut' }}
                  src={banners[currentBannerIndex].image_url}
                  alt={banners[currentBannerIndex].title || 'Promo Banner'}
                  className="w-full h-full object-cover object-center will-change-transform"
                />
              )}
            </AnimatePresence>
            {banners.length > 1 && (
              <div className="absolute bottom-2.5 right-3 flex gap-1 z-10">
                {banners.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCurrentBannerIndex(idx)}
                    aria-label={`Slide ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                      idx === currentBannerIndex ? 'w-5 bg-[#D4AF37]' : 'w-1.5 bg-white/40'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Categories Bar */}
        <div className="sticky top-[74px] z-30 py-1">
          <div
            ref={categoryScrollRef}
            className="glass glass-nav-pill p-1.5 flex gap-2 overflow-x-auto no-scrollbar select-none items-center scroll-smooth"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            {categories.map((cat) => {
              const isSelected = selectedCategory === cat.id;
              return (
                <motion.button
                  type="button"
                  key={cat.id}
                  whileTap={{ scale: 0.95 }}
                  transition={butterSpring}
                  onClick={(e) => {
                    triggerHaptic(15);
                    setSelectedCategory(cat.id);
                    e.currentTarget.scrollIntoView({
                      behavior: 'smooth',
                      inline: 'center',
                      block: 'nearest',
                    });
                  }}
                  className={`relative z-10 px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isSelected
                      ? 'text-black font-black'
                      : 'text-neutral-300 hover:text-white'
                  } min-h-[44px]`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="table-category-pill"
                      transition={butterSpring}
                      className="absolute inset-0 rounded-full bg-[#D4AF37] shadow-md -z-10"
                    />
                  )}
                  <span>{cat.name_en || cat.name}</span>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Dishes Grid */}
        {menuLoading ? (
          <GlassGridSkeleton count={8} colsClass="grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" cardHeight="h-44" />
        ) : filteredMenuItems.length === 0 ? (
          <div className="glass-card rounded-[24px] p-8 text-center space-y-1.5">
            <p className="text-sm font-bold text-white">No dishes match your filter</p>
            <p className="text-xs text-neutral-400">
              Try another category or clear your search.
            </p>
          </div>
        ) : (
        <motion.div
          key={String(selectedCategory ?? 'search')}
          variants={listContainerVariants}
          initial="hidden"
          animate="visible"
          className="grid grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4"
        >
          {filteredMenuItems.map((item) => {
            const inCart = cart.find(
              (ci) =>
                String(ci.menuItemId) === String(item.id) &&
                (ci.itemType ?? 'main') === 'main',
            );
            const dishTitle = item.name_en || item.name || 'Dish';

            return (
              <motion.div
                key={item.id}
                layout="position"
                variants={listItemVariants}
                whileHover={{ y: -3, transition: butterSpring }}
                className="glass-card rounded-[22px] p-3 flex flex-col justify-between relative will-change-transform transition-colors"
              >
                <div>
                  <div className="h-28 w-full rounded-2xl overflow-hidden glass mb-2.5 relative">
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={dishTitle}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-500">
                        <ImgIcon className="w-6 h-6" />
                      </div>
                    )}
                    {item.food_type === 'non_veg' ? (
                      <span
                        title="Non-Vegetarian"
                        className="absolute top-2 left-2 w-4 h-4 rounded-[4px] bg-black/75 backdrop-blur-sm border-[1.5px] border-red-500 flex items-center justify-center shadow-md"
                      >
                        <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 fill-red-500">
                          <polygon points="6,1.5 11,10.5 1,10.5" />
                        </svg>
                      </span>
                    ) : (
                      <span
                        title="Vegetarian"
                        className="absolute top-2 left-2 w-4 h-4 rounded-[4px] bg-black/75 backdrop-blur-sm border-[1.5px] border-emerald-500 flex items-center justify-center shadow-md"
                      >
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      </span>
                    )}
                  </div>
                  <h4 className="text-xs font-bold text-white line-clamp-2 leading-snug min-h-[2rem]">
                    {dishTitle}
                  </h4>
                </div>

                <div className="flex items-center justify-between mt-2 pt-2 border-t border-white/10 gap-1.5">
                  <div>
                    <span className="font-mono text-xs font-black text-[#D4AF37]">
                      ₹{Number(item.price).toFixed(0)}
                    </span>
                  </div>
                  {inCart ? (
                    <div className="flex items-center glass-pill px-1 py-0.5 gap-0.5">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.85 }}
                        aria-label={`Remove ${dishTitle}`}
                        onClick={() => removeFromCart(cart.indexOf(inCart))}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[#FCF6BA] hover:bg-white/10 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </motion.button>
                      <span className="font-mono font-bold text-xs text-white px-1 tabular-nums">
                        {inCart.quantity}
                      </span>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.85 }}
                        aria-label={`Add more ${dishTitle}`}
                        onClick={() => handleItemAddClick(item)}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[#FCF6BA] hover:bg-white/10 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </motion.button>
                    </div>
                  ) : (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      transition={butterSpring}
                      aria-label={`Add ${dishTitle}`}
                      onClick={() => handleItemAddClick(item)}
                      className="w-10 h-10 rounded-full glass-btn-primary flex items-center justify-center font-black cursor-pointer min-h-[40px] min-w-[40px]"
                    >
                      <Plus className="w-4 h-4 stroke-[3]" />
                    </motion.button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </motion.div>
        )}
      </main>

      {/* Floating Bottom Action Dock */}
      <div className="fixed bottom-4 inset-x-3 sm:inset-x-4 max-w-md md:max-w-xl mx-auto z-40">
        <div className="p-2 glass glass-nav-bottom flex items-center justify-between gap-1.5 sm:gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={butterSpring}
            onClick={() => void handleCallWaiter('water')}
            className="flex items-center gap-1.5 px-3 py-2.5 rounded-2xl glass-btn text-[11px] sm:text-xs font-mono font-bold text-neutral-200 cursor-pointer transition-colors min-h-[44px] shrink-0 whitespace-nowrap"
          >
            <BellRing className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>Call Steward</span>
          </motion.button>

          {cartItemCount > 0 ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={butterSpring}
              onClick={() => setIsCartOpen(true)}
              className="flex-1 min-w-0 glass-btn-primary py-2.5 px-3 sm:px-4 rounded-2xl flex items-center justify-between gap-1.5 font-black text-[11px] sm:text-xs font-mono cursor-pointer min-h-[44px]"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="bg-black text-[#FCF6BA] border border-black/30 px-2 py-0.5 rounded-lg text-xs font-black shrink-0">
                  {cartItemCount}
                </span>
                <span className="truncate whitespace-nowrap">View Cart</span>
              </div>
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                ₹{cartGrandTotal.toFixed(0)} ➔
              </span>
            </motion.button>
          ) : (
            <button
              type="button"
              onClick={() => setIsTotalBillModalOpen(true)}
              className="flex-1 min-w-0 py-2 rounded-2xl text-xs font-mono text-neutral-300 hover:text-white text-right pr-2 cursor-pointer transition-colors min-h-[44px] truncate"
            >
              Running Bill: <strong className="text-[#D4AF37]">₹{runningGrandTotal.toFixed(2)}</strong>
            </button>
          )}
        </div>
      </div>

      {/* CART DRAWER */}
      <AnimatePresence>
        {isCartOpen && (
          <motion.div
            key="cart-drawer-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex flex-col justify-end"
          >
            <div
              onClick={() => setIsCartOpen(false)}
              className="fixed inset-0 glass-overlay cursor-pointer"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={butterSpring}
              className="relative w-full max-w-md mx-auto glass-modal rounded-t-[36px] p-6 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-4 z-10 max-h-[92dvh] overflow-y-auto custom-gold-scrollbar font-mono text-xs will-change-transform"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-5 h-5 text-[#D4AF37]" />
                  <h3 className="font-black text-white text-base">Your Dining Cart</h3>
                </div>
                <button
                  type="button"
                  aria-label="Close cart"
                  onClick={() => setIsCartOpen(false)}
                  className="glass-btn w-10 h-10 p-0 rounded-full flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {cart.length === 0 ? (
                <div className="text-center py-4 glass-muted text-xs">
                  Your cart is empty.
                </div>
              ) : (
                <div className="space-y-3 divide-y divide-white/5 pb-2">
                  {cart.map((ci, idx) => {
                    const addOnsCost = (ci.selectedAddons ?? []).reduce(
                      (sum, a) => sum + Number(a.price ?? 0),
                      0,
                    );
                    const singleUnitPrice = ci.isComplimentary
                      ? 0
                      : Number(ci.unitPrice ?? 0) + addOnsCost;
                    return (
                      <div key={idx} className="pt-2 flex justify-between items-center">
                        <div>
                          <span className="font-bold text-white block">
                            {ci.name}
                            {ci.selectedWeightVariant
                              ? ` (${ci.selectedWeightVariant.size})`
                              : ''}
                          </span>
                          {ci.selectedAddons && ci.selectedAddons.length > 0 && (
                            <div className="text-xs text-[#D4AF37] mt-0.5">
                              {ci.selectedAddons.map((a) => `+ ${a.name}`).join(', ')}
                            </div>
                          )}
                          <span className="text-[#D4AF37]">
                            {ci.isComplimentary ? 'FREE' : `₹${singleUnitPrice.toFixed(2)}`}
                          </span>
                        </div>
                        <div className="flex items-center glass-card rounded-xl p-0.5">
                          <button
                            type="button"
                            onClick={() => removeFromCart(idx)}
                            className="p-1 text-[#D4AF37] cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2 font-bold text-white">{ci.quantity}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((entry, i) =>
                                  i === idx
                                    ? { ...entry, quantity: entry.quantity + 1 }
                                    : entry,
                                ),
                              )
                            }
                            className="p-1 text-[#D4AF37] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {(!activeSessionId || !sessionHasVerifiedPhone) && (
                <div className="space-y-3 pt-4 border-t border-white/10 mt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white block">
                      Guest Verification *
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/35">
                      Indian +91 Mandatory
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                      Guest Name *
                    </label>
                    <input
                      type="text"
                      maxLength={45}
                      autoComplete="name"
                      placeholder="Full Name (letters only) *"
                      value={customerName}
                      onChange={(e) => {
                        const sanitized = e.target.value.replace(/[^A-Za-z .'-]/g, '');
                        setCustomerName(sanitized);
                        const clean = normalizeStrictGuestName(sanitized);
                        if (!clean) {
                          setNameError('Guest Name is required.');
                        } else if (!isValidStrictGuestName(clean)) {
                          setNameError(
                            'Enter 2–45 real letters only (no numbers or fake placeholders).',
                          );
                        } else {
                          setNameError('');
                        }
                      }}
                      className={`w-full rounded-xl glass-input px-4 py-3 text-white text-base sm:text-xs transition-colors outline-none ${
                        nameError
                          ? 'border-rose-500 focus:border-rose-500'
                          : 'border-white/20 focus:border-[#D4AF37]'
                      }`}
                    />
                    {nameError && (
                      <span className="text-rose-400 text-xs mt-1 block">{nameError}</span>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                      Indian Mobile Number * (Required to Order)
                    </label>
                    <div className="flex items-stretch gap-2">
                      <span className="glass-chip px-3 rounded-xl text-xs font-black text-[#D4AF37] border border-[#D4AF37]/35 shrink-0">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={13}
                        autoComplete="tel-national"
                        placeholder="10-digit Indian mobile *"
                        value={customerPhone}
                        onChange={(e) => {
                          const clean = normalizeIndianPhone(e.target.value).slice(0, 10);
                          setCustomerPhone(clean);
                          if (!clean) {
                            setPhoneError('Indian mobile number is required to place an order.');
                          } else if (clean.length < 10) {
                            setPhoneError(
                              /^[6-9]/.test(clean)
                                ? `Enter all 10 digits (${clean.length}/10).`
                                : 'Indian mobile numbers must start with 6, 7, 8, or 9.',
                            );
                          } else if (isValidStrictIndianMobile(clean)) {
                            setPhoneError('');
                          } else {
                            setPhoneError(
                              'Invalid Indian mobile number (no repeated or sequential digits).',
                            );
                          }
                        }}
                        className={`w-full rounded-xl glass-input px-4 py-3 text-white text-base sm:text-xs transition-colors ${
                          phoneError
                            ? 'border-rose-500 focus:border-rose-500'
                            : 'border-white/20 focus:border-[#D4AF37]'
                        } outline-none`}
                      />
                    </div>
                    {phoneError ? (
                      <span className="text-rose-400 text-xs mt-1 block">{phoneError}</span>
                    ) : (
                      <span className="text-[11px] text-neutral-400 mt-1 block">
                        Strict check: valid 10-digit Indian mobile (+91, starting 6–9) required.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {dfItems.length > 0 && (
                <div className="pt-4 mt-2">
                  <h4 className="text-[12px] font-black text-white mb-3 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                    Premium Dry Fruits & Spices
                  </h4>
                  <div className="flex gap-3 overflow-x-auto custom-gold-scrollbar pb-3 snap-x">
                    {dfItems.map((df) => {
                      const hasVariants =
                        df.weight_variants && df.weight_variants.length > 0;
                      return (
                        <div
                          key={df.id}
                          className="min-w-[130px] sm:min-w-[140px] glass-card rounded-[24px] p-3 flex flex-col relative snap-start"
                        >
                          <div className="h-20 w-full mb-3 flex items-center justify-center">
                            {df.image_url ? (
                              <img
                                src={df.image_url}
                                alt={df.name}
                                loading="lazy"
                                className="h-full object-contain drop-shadow-md"
                              />
                            ) : (
                              <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center">
                                <ShoppingBag className="w-6 h-6 text-[#D4AF37]/50" />
                              </div>
                            )}
                          </div>
                          <span className="font-bold text-white text-[12px] leading-tight line-clamp-1">
                            {df.name}
                          </span>
                          <span className="text-[11px] text-neutral-400 mt-1 mb-3">
                            Premium Quality
                          </span>

                          {hasVariants && df.weight_variants && (
                            <div className="flex gap-1.5 overflow-x-auto no-scrollbar mb-3">
                              {df.weight_variants.map((v, vIdx) => (
                                <button
                                  key={vIdx}
                                  type="button"
                                  onClick={() =>
                                    addToCartDirect(df, false, [], v, false, 'df')
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-transparent border border-white/25 hover:border-[#D4AF37] text-[11px] text-neutral-200 font-bold whitespace-nowrap transition-colors cursor-pointer min-h-[34px]"
                                >
                                  {v.size} (₹{v.price})
                                </button>
                              ))}
                            </div>
                          )}

                          <div className="mt-auto flex justify-between items-end pt-1">
                            <span className="text-white font-black text-sm">
                              ₹{Number(df.selling_price).toFixed(0)}
                            </span>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.9 }}
                              onClick={() =>
                                addToCartDirect(df, false, [], null, false, 'df')
                              }
                              className="w-10 h-10 glass-btn-primary rounded-xl flex items-center justify-center cursor-pointer min-h-[40px] min-w-[40px]"
                            >
                              <Plus className="w-4 h-4 stroke-[3]" />
                            </motion.button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-xl glass-card space-y-3 mt-4">
                <div className="flex justify-between items-center text-white font-bold text-sm">
                  <span>Payable at Counter:</span>
                  <span className="text-[#D4AF37] text-base font-black">
                    ₹{cartGrandTotal.toFixed(2)}
                  </span>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={
                  loading ||
                  cart.length === 0 ||
                  ((!activeSessionId || !sessionHasVerifiedPhone) &&
                    (!isValidStrictGuestName(customerName) ||
                      !isValidStrictIndianMobile(customerPhone)))
                }
                onClick={() => void handlePlaceOrder()}
                className="w-full py-4 rounded-xl glass-btn-primary font-black uppercase text-xs cursor-pointer mt-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]"
              >
                {loading
                  ? 'Submitting Order...'
                  : (!activeSessionId || !sessionHasVerifiedPhone) &&
                      (!isValidStrictGuestName(customerName) ||
                        !isValidStrictIndianMobile(customerPhone))
                    ? 'Enter Name & Indian Phone to Order'
                    : 'Submit Order & Get Token'}
              </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ITEM ADD-ONS & RETAIL PACK SIZE SHEET */}
      <AnimatePresence>
        {customizingItem && (
          <motion.div
            key="customize-sheet-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex flex-col justify-end"
          >
            <div
              onClick={() => setCustomizingItem(null)}
              className="fixed inset-0 glass-overlay cursor-pointer"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={butterSpring}
              className="relative w-full max-w-md mx-auto glass-modal rounded-t-[36px] p-5 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-4 z-10 max-h-[85dvh] overflow-y-auto custom-gold-scrollbar font-mono text-xs will-change-transform"
            >
              <div className="flex justify-between items-center border-b border-white/10 pb-3">
                <h3 className="font-black text-white text-base">
                  {customizingItem.name_en || customizingItem.name || 'Customize Item'}
                </h3>
                <button
                  type="button"
                  aria-label="Close customization sheet"
                  onClick={() => setCustomizingItem(null)}
                  className="glass-btn w-10 h-10 p-0 rounded-full flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {customizingItem.is_retail_item &&
                Array.isArray(customizingItem.weight_variants) &&
                customizingItem.weight_variants.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-neutral-400 block mb-1">Choose Pack Size:</span>
                    <div className="grid grid-cols-3 gap-2">
                      {customizingItem.weight_variants.map((v, idx) => {
                        const isSel = selectedWeightVariant?.size === v.size;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedWeightVariant(v)}
                            className={`p-3 rounded-2xl border text-center cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white'
                                : 'bg-transparent border-white/10 text-neutral-300'
                            }`}
                          >
                            <span className="font-bold block">{v.size}</span>
                            <span className="text-[#D4AF37] font-black">
                              ₹{Number(v.price).toFixed(0)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {customizingItem.has_addons &&
                addons.filter((a) =>
                  Array.isArray(customizingItem.addon_ids)
                    ? customizingItem.addon_ids.map(Number).includes(Number(a.id))
                    : true,
                ).length > 0 && (
                  <div className="space-y-2">
                    <span className="text-neutral-400 block mb-1">
                      Upgrade with Add-ons:
                    </span>
                    {addons
                      .filter((a) =>
                        Array.isArray(customizingItem.addon_ids)
                          ? customizingItem.addon_ids.map(Number).includes(Number(a.id))
                          : true,
                      )
                      .map((addon) => {
                        const isChecked = selectedAddonIds.includes(Number(addon.id));
                        return (
                          <div
                            key={addon.id}
                            onClick={() => {
                              const aId = Number(addon.id);
                              setSelectedAddonIds((prev) =>
                                prev.includes(aId)
                                  ? prev.filter((id) => id !== aId)
                                  : [...prev, aId],
                              );
                            }}
                            className={`p-3.5 rounded-2xl border flex items-center justify-between cursor-pointer transition-colors ${
                              isChecked
                                ? 'bg-transparent border-[#D4AF37] text-white shadow-md'
                                : 'bg-transparent border-white/10 text-neutral-300'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-5 h-5 rounded-lg border flex items-center justify-center text-black font-black ${
                                  isChecked
                                    ? 'bg-[#D4AF37] border-[#D4AF37]'
                                    : 'border-white/30'
                                }`}
                              >
                                {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </div>
                              <span className="font-bold">{addon.name}</span>
                            </div>
                            <span className="text-[#D4AF37] font-black">
                              +₹{Number(addon.price).toFixed(0)}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                )}

              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={confirmCustomizationAndAdd}
                className="w-full py-4 rounded-xl glass-btn-primary font-black uppercase text-xs cursor-pointer mt-2 transition-colors min-h-[44px]"
              >
                Add to Dining Cart
              </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Table Ledger Modal */}
      <AnimatePresence>
        {isTotalBillModalOpen && (
          <motion.div
            key="ledger-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setIsTotalBillModalOpen(false)}
            className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0, y: 8 }}
              transition={butterSpring}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm glass-modal rounded-[28px] p-6 space-y-4 font-mono text-xs will-change-transform"
            >
              <div className="flex justify-between items-center border-b border-white/10 pb-3">
                <h3 className="font-black text-white text-base uppercase tracking-wider flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#D4AF37]" /> Table Ledger & Bill
                </h3>
                <button
                  type="button"
                  aria-label="Close ledger"
                  onClick={() => setIsTotalBillModalOpen(false)}
                  className="glass-btn w-10 h-10 p-0 rounded-full flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {activeOrderToken && (
                <div className="p-3 rounded-xl bg-transparent border border-[#D4AF37]/40 flex justify-between items-center gap-2">
                  <div>
                    <span className="text-neutral-400 font-bold uppercase tracking-wider text-xs block">
                      Order Token:
                    </span>
                    {activeSessionStatus === 'billing_pending' && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-400/50">
                        Awaiting Counter Payment
                      </span>
                    )}
                  </div>
                  <span className="text-[#D4AF37] font-black text-base">
                    #{activeOrderToken}
                  </span>
                </div>
              )}

              <div className="space-y-2.5 max-h-48 overflow-y-auto custom-gold-scrollbar pr-1 my-4">
                {sessionOrderedItems.length === 0 ? (
                  <div className="text-center glass-muted py-4">
                    No items ordered yet.
                  </div>
                ) : (
                  sessionOrderedItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex justify-between items-center border-b border-white/5 pb-2"
                    >
                      <div className="truncate pr-2">
                        <span className="text-white font-bold block">
                          {item.menu_items?.name_en ||
                            item.menu_items?.name ||
                            item.item_name ||
                            item.cooking_notes?.replace(
                              /VaMC Counter Item: \[[A-Z]+\] /g,
                              '',
                            ) ||
                            'Item'}
                        </span>
                        <span className="text-xs text-neutral-400">
                          Qty: {item.quantity}
                        </span>
                      </div>
                      <span className="text-[#D4AF37] font-black">
                        ₹{(Number(item.unit_price) * item.quantity).toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-between items-center font-black text-white text-sm pt-3 border-t border-[#D4AF37]/50 mt-4">
                <span className="uppercase tracking-wider">Net Payable:</span>
                <span className="text-[#D4AF37] text-lg">
                  ₹{runningGrandTotal.toFixed(2)}
                </span>
              </div>
              {activeSessionId &&
                sessionOrderedItems.length > 0 &&
                activeSessionStatus !== 'billing_pending' && (
                  <button
                    type="button"
                    disabled={requestingBill}
                    onClick={() => void handleRequestCounterBill()}
                    className="w-full py-3 rounded-xl border border-[#D4AF37]/60 text-[#FCF6BA] font-bold uppercase cursor-pointer transition-colors hover:bg-[#D4AF37]/15 disabled:opacity-50 min-h-[44px]"
                  >
                    {requestingBill
                      ? 'Sending to Counter...'
                      : 'Head to Counter / Pay Bill'}
                  </button>
                )}
              <button
                type="button"
                onClick={() => setIsTotalBillModalOpen(false)}
                className="w-full py-3.5 rounded-xl glass-btn-primary font-black uppercase cursor-pointer transition-colors mt-2 min-h-[44px]"
              >
                Close Ledger
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* GUEST CHECK-IN MODAL */}
      <AnimatePresence>
        {showGuestModal && (
          <motion.div
            key="table-guest-checkin-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => {
              if (isGuestCheckedIn) setShowGuestModal(false);
            }}
            className="fixed inset-0 z-[75] glass-overlay flex items-center justify-center p-3 sm:p-4"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0, y: 10 }}
              transition={butterSpring}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[28px] glass-modal p-6 space-y-4 font-sans text-xs will-change-transform"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="glass-chip is-warn inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold text-[#D4AF37]">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{displayTableName}</span>
                </span>
                {isGuestCheckedIn && (
                  <button
                    type="button"
                    aria-label="Close guest check-in"
                    onClick={() => setShowGuestModal(false)}
                    className="glass-btn w-10 h-10 p-0 rounded-full flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <h3 className="text-lg font-black text-[#FCF6BA] tracking-wide">
                  QR Guest Check-In
                </h3>
                <p className="text-[11px] text-neutral-300 leading-relaxed">
                  Enter your real Name and 10-digit Indian mobile number (+91).
                  Orders without a valid Indian phone number are not accepted.
                </p>
              </div>

              {guestModalError && (
                <div className="glass-chip is-danger p-2.5 rounded-xl text-rose-200 text-xs font-semibold w-full">
                  {guestModalError}
                </div>
              )}

              <form onSubmit={handleSaveGuestCheckIn} className="space-y-3">
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    Full Name *
                  </label>
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-[#D4AF37] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={45}
                      autoComplete="name"
                      placeholder="Full Name (letters only)"
                      value={guestNameInput}
                      onChange={(e) => {
                        setGuestModalError('');
                        setGuestNameInput(
                          e.target.value.replace(/[^A-Za-z .'-]/g, ''),
                        );
                      }}
                      className="w-full min-h-[44px] glass-input rounded-2xl pl-9 pr-3.5 py-2.5 text-white text-base sm:text-xs outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    Indian Mobile Number (+91) *
                  </label>
                  <div className="flex items-stretch gap-2">
                    <span className="glass-chip px-3 rounded-2xl text-xs font-black text-[#D4AF37] border border-[#D4AF37]/40 shrink-0 select-none">
                      +91
                    </span>
                    <div className="relative flex-1">
                      <Phone className="w-3.5 h-3.5 text-[#D4AF37] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        inputMode="numeric"
                        maxLength={13}
                        autoComplete="tel-national"
                        placeholder="10-digit mobile (6–9...)"
                        value={guestPhoneInput}
                        onChange={(e) => {
                          setGuestModalError('');
                          setGuestPhoneInput(
                            normalizeIndianPhone(e.target.value).slice(0, 10),
                          );
                        }}
                        className="w-full min-h-[44px] glass-input rounded-2xl pl-9 pr-3.5 py-2.5 text-white text-base sm:text-xs tabular-nums outline-none"
                      />
                    </div>
                  </div>
                </div>

                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.97 }}
                  transition={butterSpring}
                  disabled={
                    !isValidStrictGuestName(guestNameInput) ||
                    !isValidStrictIndianMobile(guestPhoneInput)
                  }
                  className="w-full min-h-[44px] py-3 rounded-2xl glass-btn-primary font-black uppercase tracking-wider text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Continue to Order
                </motion.button>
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