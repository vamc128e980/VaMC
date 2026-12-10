'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { supabase } from '@/lib/supabase';
import {
  emitShopRealtimePing,
  subscribeCoalescedChannel,
  subscribeShopRealtimePing,
} from '@/lib/realtime';
import { formatVariantLabel } from '@/lib/format';
import { useRouter } from 'next/navigation';

import {
  ShieldCheck,
  Trash2,
  Plus,
  Minus,
  RefreshCw,
  LayoutGrid,
  Receipt,
  UtensilsCrossed,
  Check,
  X,
  Edit3,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  LogOut,
  RotateCcw,
  Store,
  UserCheck,
  ImageIcon,
  SlidersHorizontal,
  FileSpreadsheet,
  UploadCloud,
  PackagePlus,
  Printer,
  Calculator,
  Smartphone,
  Banknote,
  CheckCircle,
  ChefHat,
  MessageSquare,
  Bell,
  Sparkles,
  Layers,
  Scale,
  Search,
  Settings,
  Hash,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  Phone,
  UserPlus,
} from 'lucide-react';

const butterSpring = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.45,
};

const toLocalDateStr = (dateInput: string | Date): string => {
  return new Date(dateInput).toLocaleDateString('en-CA');
};

const escapeHtml = (unsafe: unknown): string => {
  return String(unsafe ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

const sanitizeSheetCell = (raw: unknown): string => {
  const str = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!str) return '';
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
};

function broadcastTablesUpdate() {
  if (typeof window === 'undefined') return;
  try {
    const bc = new BroadcastChannel('vamc_tables_sync');
    bc.postMessage({ type: 'tables_updated', at: Date.now() });
    bc.close();
  } catch {
    // Ignore unsupported environments
  }
}

function broadcastSettledTable(tableName?: string | null) {
  if (typeof window === 'undefined' || !tableName) return;
  try {
    const bc = new BroadcastChannel('deepthis-catalog-sync');
    bc.postMessage({
      type: 'deepthi_bill_paid',
      settledTable: tableName,
      tableName,
    });
    bc.close();
  } catch {
    // Ignore unsupported environments
  }
}

const ADMIN_CSS = `
.admin-gold{background:#000!important;color:#f3e7bf}
.admin-gold .glass,.admin-gold .glass-card,.admin-gold .glass-nav,.admin-gold .glass-modal{background:#0a0a0a!important;border:1px solid rgba(212,175,55,.3)!important;box-shadow:none!important;backdrop-filter:none!important;border-radius:16px!important}
.admin-gold .glass-overlay{background:rgba(0,0,0,.88)!important}
.admin-gold .glass-input{background:#000!important;border:1px solid rgba(212,175,55,.35)!important;color:#fff!important;min-height:44px;width:100%}
.admin-gold .glass-input:focus{border-color:#d4af37!important;outline:none}
.admin-gold .glass-btn{background:#0f0f0f!important;border:1px solid rgba(212,175,55,.35)!important;color:#f3e7bf!important}
.admin-gold .glass-btn-primary,.admin-gold [class*="bg-amber-400 "],.admin-gold [class*="bg-emerald-400 "]{background:#d4af37!important;color:#000!important;border-color:#d4AF37!important}
.admin-gold button{border-radius:12px!important}
.admin-gold button[aria-label]{min-width:40px;min-height:40px;display:inline-flex;align-items:center;justify-content:center}
.admin-gold button:focus-visible{outline:2px solid #f5d76e;outline-offset:2px}
.admin-gold [class*="text-[7px]"],.admin-gold [class*="text-[8px]"],.admin-gold [class*="text-[9px]"],.admin-gold [class*="text-[10px]"]{font-size:11px!important}
`;

interface WaiterEntry {
  id: string | number;
  name: string;
  phone: string;
  identifier?: string;
}

export default function LuxuryGoldAdminPanel() {
  const router = useRouter();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastWaiterSyncVersionRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  // Floating Top Tabs
  const [activeFloatingTab, setActiveFloatingTab] = useState<
    'none' | 'history' | 'security' | 'waiter' | 'tables'
  >('none');

  // Main Workspace
  const [activeWorkspace, setActiveWorkspace] = useState<'live_orders' | 'menu_hub'>(
    'live_orders',
  );
  const [menuHubTab, setMenuHubTab] = useState<'items' | 'combos' | 'addons' | 'promos'>(
    'items',
  );

  // Brand Info
  const [shopName, setShopName] = useState('VUJWALA SIMHA DRY FRUITS & NUTS');
  const [tagline, setTagline] = useState('ROYAL FINE-DINE OPERATIONS');
  const [isNameModalOpen, setIsNameModalOpen] = useState(false);
  const [tempBrandName, setTempBrandName] = useState('');
  const [tempTagline, setTempTagline] = useState('');

  // Core Data States
  const [tables, setTables] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [addons, setAddons] = useState<any[]>([]);
  const [combos, setCombos] = useState<any[]>([]);
  const [orderItems, setOrderItems] = useState<any[]>([]);
  const [banners, setBanners] = useState<any[]>([]);
  const [waiterCalls, setWaiterCalls] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);

  // Unified VaMC POS & Inventory States
  const [showVaMCModal, setShowVaMCModal] = useState(false);
  const [vamcCounterItems, setVamcCounterItems] = useState<any[]>([]);
  const [iceItems, setIceItems] = useState<any[]>([]);
  const [dfItems, setDfItems] = useState<any[]>([]);

  // POS Interaction States
  const [posCategory, setPosCategory] = useState<'main' | 'ice_cream' | 'df'>('main');
  const [vamcSearch, setVamcSearch] = useState('');
  const vamcTabCounter = useRef(1);
  const [vamcTabs, setVamcTabs] = useState<any[]>([
    {
      id: 'C1',
      name: 'Customer C1',
      cart: [],
      customerName: '',
      customerPhone: '',
      paymentMode: 'cash',
      customerHanded: '',
    },
  ]);
  const [activeVamcTabId, setActiveVamcTabId] = useState('C1');

  // Unified CRUD Modal States
  const [showVaMCCrudModal, setShowVaMCCrudModal] = useState(false);
  const [crudCategory, setCrudCategory] = useState<'main' | 'ice_cream' | 'df'>('main');
  const [vamcCrudSearch, setVamcCrudSearch] = useState('');
  const [editingCrudItem, setEditingCrudItem] = useState<any | null>(null);

  // Form States for CRUD
  const [crudItemName, setCrudItemName] = useState('');
  const [crudItemPrice, setCrudItemPrice] = useState('');

  // Purchase / Add Stock Modal States
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [purchaseType, setPurchaseType] = useState<'ice_cream' | 'df'>('ice_cream');
  const [selectedInvItem, setSelectedInvItem] = useState<any | null>(null);
  const [purchaseQty, setPurchaseQty] = useState('');
  const [purchaseInvestment, setPurchaseInvestment] = useState('');

  // Admin Password Modal
  const [isAdminPassModalOpen, setIsAdminPassModalOpen] = useState(false);
  const [adminCurrentId, setAdminCurrentId] = useState('admin');
  const [adminNewId, setAdminNewId] = useState('admin');
  const [adminCurrentPassword, setAdminCurrentPassword] = useState('');
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminPassError, setAdminPassError] = useState('');

  // Waiters List Modal (1 to N waiters: Name, Password, Number only)
  const [isWaitersModalOpen, setIsWaitersModalOpen] = useState(false);
  const [waitersList, setWaitersList] = useState<WaiterEntry[]>([]);
  const [waiterFormName, setWaiterFormName] = useState('');
  const waiterPasswordRef = useRef<HTMLInputElement | null>(null);
  const [waiterFormNumber, setWaiterFormNumber] = useState('');
  const [editingWaiterId, setEditingWaiterId] = useState<string | number | null>(null);
  const [waiterError, setWaiterError] = useState('');

  useEffect(() => {
    try { localStorage.removeItem('vamc_waiters_roster'); } catch { /* storage may be unavailable */ }
  }, []);

  // Live Orders State
  const [selectedRunningSessionId, setSelectedRunningSessionId] = useState<string | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<Record<string, 'cash' | 'upi'>>({});
  const [customerHandedAmounts, setCustomerHandedAmounts] = useState<Record<string, string>>(
    {},
  );

  // Tables CRUD
  const [showAddTableModal, setShowAddTableModal] = useState(false);
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTableCapacity, setNewTableCapacity] = useState('4');
  const [newTableName, setNewTableName] = useState('');
  const [editingTableObj, setEditingTableObj] = useState<any | null>(null);
  const [showEditTableNameModal, setShowEditTableNameModal] = useState(false);
  const [tempCustomTableName, setTempCustomTableName] = useState('');

  // Categories CRUD
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categoryType, setCategoryType] = useState<'dine_in' | 'retail'>('dine_in');
  const [editingCategory, setEditingCategory] = useState<any | null>(null);
  const [selectedCatId, setSelectedCatId] = useState<number | string | 'all'>('all');

  // Add-ons Master CRUD
  const [showAddonModal, setShowAddonModal] = useState(false);
  const [editingAddon, setEditingAddon] = useState<any | null>(null);
  const [addonName, setAddonName] = useState('');
  const [addonPrice, setAddonPrice] = useState('');
  const [addonCategory, setAddonCategory] = useState<
    'ice_cream' | 'nuts' | 'dips' | 'toppings' | 'general'
  >('ice_cream');

  // Menu Items CRUD
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState<number | string | null>(null);
  const [itemFoodType, setItemFoodType] = useState<'veg' | 'non_veg'>('veg');
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [itemHasAddons, setItemHasAddons] = useState(false);
  const [itemAddonIds, setItemAddonIds] = useState<number[]>([]);
  const [itemSuggestedIds, setItemSuggestedIds] = useState<Array<number | string>>([]);
  const [itemIsRetail, setItemIsRetail] = useState(false);
  const [itemWeightVariants, setItemWeightVariants] = useState<
    { size: string; price: number }[]
  >([
    { size: '250g', price: 0 },
    { size: '500g', price: 0 },
    { size: '1kg', price: 0 },
  ]);
  const itemFileRef = useRef<HTMLInputElement>(null);

  // Combos CRUD
  const [showComboModal, setShowComboModal] = useState(false);
  const [editingCombo, setEditingCombo] = useState<any | null>(null);
  const [comboName, setComboName] = useState('');
  const [selectedComboItemIds, setSelectedComboItemIds] = useState<Array<number | string>>([]);
  const [comboOfferPrice, setComboOfferPrice] = useState('');
  const [comboDescription, setComboDescription] = useState('');
  const [comboFoodType, setComboFoodType] = useState<'veg' | 'non_veg'>('veg');
  const [comboImageUrl, setComboImageUrl] = useState('');
  const comboFileRef = useRef<HTMLInputElement>(null);

  // Promo Banners State
  const [newBannerTitle, setNewBannerTitle] = useState('');
  const [newBannerImageUrl, setNewBannerImageUrl] = useState('');
  const [editingBanner, setEditingBanner] = useState<any | null>(null);
  const bannerFileRef = useRef<HTMLInputElement>(null);

  // Calendar State (Local IST Date)
  const getTodayStr = () => toLocalDateStr(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr());
  const selectedDateRef = useRef<string>(selectedDate);
  selectedDateRef.current = selectedDate;

  const [showCalendar, setShowCalendar] = useState(false);
  const [calViewDate, setCalViewDate] = useState<Date>(new Date());
  const calRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;

    const verifyAdminSession = async () => {
      try {
        const res = await fetch('/api/auth/login/verify', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const data = res.ok ? await res.json() : null;

        if (!active) return;
        if (res.ok && data?.authenticated && data?.role === 'admin') {
          document.cookie = 'staff_role=admin; path=/; max-age=86400; SameSite=Lax';
          setIsAuthenticated(true);
          setAuthChecking(false);
          return;
        }
      } catch {
        // Server session check failed
      }

      if (!active) return;
      setIsAuthenticated(false);
      setAuthChecking(false);
      window.location.replace('/login?role=admin');
    };

    void verifyAdminSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const open = document.querySelectorAll('.glass-overlay');
      const top = open[open.length - 1];
      top?.querySelector<HTMLButtonElement>('button[aria-label^="Close"]')?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadBrandSettings = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('restaurant_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (data) {
        if (data.restaurant_name) setShopName(data.restaurant_name);
        if (data.tagline) setTagline(data.tagline);
      }
    } catch (err) {
      console.error('Settings load err:', err);
    }
  }, []);

  const loadWaiters = useCallback(async () => {
    try {
      localStorage.removeItem('vamc_waiters_roster');
      const res = await fetch('/api/staff', { credentials: 'same-origin', cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not load waiter accounts.');
      const data = Array.isArray(json.waiters) ? json.waiters : [];
      if (data.length > 0) {
        const mapped: WaiterEntry[] = data.map((row: any, idx: number) => ({
          id: row.id ?? idx + 1,
          name: String(row.name || row.full_name || row.identifier || `Waiter ${idx + 1}`),
          phone: String(row.phone || ''),
          identifier: String(row.identifier || row.username || `waiter_${idx + 1}`),
        }));
        setWaitersList(mapped);
        return;
      }
      setWaitersList([]);
    } catch (err) {
      console.error('Waiters load err:', err);
      showToast(err instanceof Error ? err.message : 'Could not load waiter accounts.');
    }
  }, []);

  const openAdminPassModal = () => {
    setIsAdminPassModalOpen(true);
    setAdminPassError('');
    setAdminCurrentPassword('');
    setAdminNewPassword('');
    setAdminConfirmPassword('');
    setShowAdminPass(false);
  };

  const handleSaveAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPassError('');

    const cleanCurrentId = adminCurrentId.trim();
    const cleanNewId = adminNewId.trim().toLowerCase();

    if (!cleanCurrentId || !adminCurrentPassword) {
      setAdminPassError('Current ID మరియు Current Password ఇవ్వండి.');
      return;
    }
    if (!cleanNewId || adminNewPassword.length < 6) {
      setAdminPassError('New ID మరియు కనీసం 4 అక్షరాల New Password ఇవ్వండి.');
      return;
    }
    if (adminNewPassword !== adminConfirmPassword) {
      setAdminPassError('New Password మరియు Confirm Password ఒకేలా లేవు.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/staff', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'admin_self',
          currentIdentifier: cleanCurrentId,
          currentPassword: adminCurrentPassword,
          identifier: cleanNewId,
          newPassword: adminNewPassword,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Admin password update failed.');
      }

      showToast('Admin ID & Password updated.');
      setIsAdminPassModalOpen(false);
      setAdminCurrentPassword('');
      setAdminNewPassword('');
      setAdminConfirmPassword('');
    } catch (err: any) {
      setAdminPassError(err?.message || 'Admin password update failed.');
    } finally {
      setLoading(false);
    }
  };

  const openWaitersModal = () => {
    setIsWaitersModalOpen(true);
    setWaiterError('');
    setEditingWaiterId(null);
    setWaiterFormName('');
    if (waiterPasswordRef.current) waiterPasswordRef.current.value = '';
    setWaiterFormNumber('');
    void loadWaiters();
  };

  const handleAddOrUpdateWaiter = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaiterError('');
    const cleanName = waiterFormName.trim();
    const cleanPassword = waiterPasswordRef.current?.value.trim() || '';
    const cleanNumber = waiterFormNumber.trim();
    if (!cleanName || !cleanNumber) {
      setWaiterError('Waiter name and number are required.');
      return;
    }
    if ((!editingWaiterId && cleanPassword.length < 6) || (editingWaiterId && cleanPassword && cleanPassword.length < 6)) {
      setWaiterError('Password must contain at least 6 characters.');
      return;
    }
    setLoading(true);
    try {
      const editing = Boolean(editingWaiterId);
      const res = await fetch('/api/staff', {
        method: editing ? 'PATCH' : 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(editing ? { id: editingWaiterId } : {}), name: cleanName,
          identifier: cleanNumber, phone: cleanNumber, ...(cleanPassword ? { password: cleanPassword } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not save waiter.');
      await loadWaiters();
      setEditingWaiterId(null); setWaiterFormName(''); setWaiterFormNumber('');
      if (waiterPasswordRef.current) waiterPasswordRef.current.value = '';
      showToast(editing ? 'Waiter updated.' : 'New waiter added.');
    } catch (err: any) {
      setWaiterError(err?.message || 'Could not save waiter.');
    } finally { setLoading(false); }
  };

  const handleDeleteWaiter = async (waiter: WaiterEntry) => {
    if (!confirm(`"${waiter.name}" waiter ni remove cheyala?`)) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/staff?id=${encodeURIComponent(String(waiter.id))}`, {
        method: 'DELETE', credentials: 'same-origin',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not remove waiter.');
      await loadWaiters();
      if (editingWaiterId === waiter.id) {
        setEditingWaiterId(null); setWaiterFormName(''); setWaiterFormNumber('');
        if (waiterPasswordRef.current) waiterPasswordRef.current.value = '';
      }
      showToast(`${waiter.name} removed.`);
    } catch (err: any) {
      setWaiterError(err?.message || 'Could not remove waiter.');
      showToast(err?.message || 'Could not remove waiter.');
    } finally { setLoading(false); }
  };

  const warn = <T extends { error: any }>(r: T): T => {
    if (r.error) {
      console.error('Load error:', r.error);
      showToast('Could not load some data. Check your connection.');
    }
    return r;
  };

  const loadCounterAndInventoryData = useCallback(async () => {
    try {
      const [{ data: vItems }, { data: iItems }, { data: dItems }] = await Promise.all([
        supabase.from('vamc_menu_items').select('*').order('name').then(warn),
        supabase.from('ice_cream_menu_items').select('*').order('name').then(warn),
        supabase.from('df_menu_items').select('*').order('name').then(warn),
      ]);

      if (vItems) setVamcCounterItems(vItems);
      if (iItems) setIceItems(iItems);
      if (dItems) setDfItems(dItems);
    } catch (e) {
      console.error('Error loading counter/inventory data', e);
    }
  }, []);

  const loadLiveOrdersAndSessions = useCallback(
    async (targetDate = selectedDateRef.current) => {
      try {
        const startOfDay = new Date(`${targetDate}T00:00:00`).toISOString();
        const endOfDay = new Date(`${targetDate}T23:59:59.999`).toISOString();

        const [tableResult, sessionResponse, callsResult] = await Promise.all([
          supabase.from('restaurant_tables').select('*').order('table_number').then(warn),
          fetch(`/api/desk/sessions?history=1&start=${encodeURIComponent(startOfDay)}&end=${encodeURIComponent(endOfDay)}`, { credentials: 'same-origin', cache: 'no-store' }),
          supabase
            .from('waiter_calls')
            .select('*')
            .eq('status', 'pending')
            .order('created_at', { ascending: false }).then(warn),
        ]);

        const deskData = await sessionResponse.json().catch(() => ({}));
        if (!sessionResponse.ok || !deskData?.success) throw new Error(deskData?.error || 'Failed to load authorized desk sessions.');
        const tbls = tableResult.data;
        const calls = callsResult.data;
        const sess = deskData.sessions;

        if (tbls) setTables(tbls);
        if (calls) setWaiterCalls(calls);

        if (sess) {
          setSessions(sess);
          setOrderItems(Array.isArray(deskData.items) ? deskData.items : []);
          setBatches(Array.isArray(deskData.batches) ? deskData.batches : []);
        }
      } catch (err) {
        console.error('Live Orders Load Error:', err);
      }
    },
    [],
  );

  const loadMenuCatalog = useCallback(async () => {
    try {
      const [
        { data: cats },
        { data: itms },
        { data: adns },
        { data: bnrs },
        { data: cmbs },
      ] = await Promise.all([
        supabase.from('categories').select('*').order('sort_order', { ascending: true }).then(warn),
        supabase.from('menu_items').select('*').order('id', { ascending: true }).then(warn),
        supabase.from('menu_addons').select('*').order('id', { ascending: true }).then(warn),
        supabase.from('promo_banners').select('*').then(warn),
        supabase.from('combos').select('*').order('id', { ascending: true }).then(warn),
      ]);

      if (cats) setCategories(cats);
      if (itms) setMenuItems(itms);
      if (adns) setAddons(adns);
      if (cmbs) setCombos(cmbs);
      if (bnrs) setBanners(bnrs);
    } catch (err) {
      console.error('Menu Catalog Load Error:', err);
    }
  }, []);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([
        loadLiveOrdersAndSessions(selectedDateRef.current),
        loadMenuCatalog(),
        loadCounterAndInventoryData(),
        loadWaiters(),
      ]);
    } finally {
      setLoading(false);
    }
  }, [
    loadLiveOrdersAndSessions,
    loadMenuCatalog,
    loadCounterAndInventoryData,
    loadWaiters,
  ]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadBrandSettings();
    void loadAdminData();
  }, [isAuthenticated, loadBrandSettings, loadAdminData]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadLiveOrdersAndSessions(selectedDate);
  }, [selectedDate, isAuthenticated, loadLiveOrdersAndSessions]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const refreshLiveOrders = () => {
      void loadLiveOrdersAndSessions(selectedDateRef.current);
    };
    const refreshMenuCatalog = () => {
      void loadMenuCatalog();
    };
    const refreshCounterInventory = () => {
      void loadCounterAndInventoryData();
    };

    const reconcileWaiterSync = async () => {
      try {
        const res = await fetch('/api/waiter/sync', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          state?: { version?: number };
        };
        const nextVersion = Number(json?.state?.version ?? 0);
        if (nextVersion > lastWaiterSyncVersionRef.current) {
          lastWaiterSyncVersionRef.current = nextVersion;
          refreshLiveOrders();
        }
      } catch {
        // Ignore transient polling failures
      }
    };

    const unsubDb = subscribeCoalescedChannel('admin-realtime-sync', [
      { table: 'table_sessions', onEvent: refreshLiveOrders },
      { table: 'order_batches', onEvent: refreshLiveOrders },
      { table: 'order_items', onEvent: refreshLiveOrders },
      { table: 'restaurant_tables', onEvent: refreshLiveOrders },
      { table: 'waiter_calls', onEvent: refreshLiveOrders },
      { table: 'menu_items', onEvent: refreshMenuCatalog },
      { table: 'menu_addons', onEvent: refreshMenuCatalog },
      { table: 'categories', onEvent: refreshMenuCatalog },
      { table: 'combos', onEvent: refreshMenuCatalog },
      { table: 'promo_banners', onEvent: refreshMenuCatalog },
      { table: 'vamc_menu_items', onEvent: refreshCounterInventory },
      { table: 'ice_cream_menu_items', onEvent: refreshCounterInventory },
      { table: 'df_menu_items', onEvent: refreshCounterInventory },
    ]);

    const unsubShopSync = subscribeShopRealtimePing(
      ['admin', 'shop-status'],
      () => {
        refreshLiveOrders();
      },
    );

    const channels: BroadcastChannel[] = [];
    for (const chName of ['vamc_admin_sync', 'vamc_tables_sync']) {
      try {
        const bc = new BroadcastChannel(chName);
        bc.onmessage = () => {
          refreshLiveOrders();
        };
        channels.push(bc);
      } catch {
        // Ignore unsupported browsers
      }
    }

    const syncInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void reconcileWaiterSync();
      }
    }, 5000);

    const onFocusOrVisibility = () => {
      if (document.visibilityState === 'visible') {
        void reconcileWaiterSync();
      }
    };
    window.addEventListener('focus', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);

    return () => {
      unsubDb();
      unsubShopSync();
      window.clearInterval(syncInterval);
      window.removeEventListener('focus', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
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
    loadLiveOrdersAndSessions,
    loadMenuCatalog,
    loadCounterAndInventoryData,
  ]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (calRef.current && !calRef.current.contains(e.target as Node)) {
        setShowCalendar(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const compressAndUploadImage = (file: File, callback: (base64: string) => void) => {
    if (!file.type || !file.type.startsWith('image/')) {
      showToast('Please choose a valid image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('The photo must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => showToast('Could not read the image file.');
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => showToast('Corrupted or unsupported image.');
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDimension = 900;

        if (width > height && width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.72);
        callback(compressedBase64);
      };
    };
  };

  const postAdminAction = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/admin/actions', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      throw new Error(json?.error || 'Admin operation failed.');
    }
    return json;
  };

  const handleCancelOrderItem = async (
    orderItemId: number | string,
    sessionId: string,
    dishName: string,
  ) => {
    if (!confirm(`"${dishName}" - cancel this dish?`)) return;
    try {
      setLoading(true);
      await postAdminAction({
        action: 'cancel_order_item',
        order_item_id: orderItemId,
        session_id: sessionId,
      });
      await loadLiveOrdersAndSessions(selectedDateRef.current);
    } catch (err: any) {
      showToast('Cancel failed: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateItemQuantity = async (
    orderItemId: number | string,
    currentQty: number,
    delta: number,
    sessionId: string,
  ) => {
    const nextQty = currentQty + delta;
    if (nextQty <= 0)
      return showToast('To remove the dish, press "Cancel Dish".');
    try {
      setLoading(true);
      await postAdminAction({
        action: 'update_item_qty',
        order_item_id: orderItemId,
        session_id: sessionId,
        quantity: nextQty,
      });
      await loadLiveOrdersAndSessions(selectedDateRef.current);
    } catch (err: any) {
      showToast('Qty error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSettleOrder = async (
    sessionId: string,
    tableNum: number,
    mode: 'cash' | 'upi',
  ) => {
    if (loading) return;
    const bill = Number(sessions.find((s) => s.id === sessionId)?.total_amount ?? 0);
    if (!confirm(`Settle Table #${tableNum}: ₹${bill.toFixed(2)} by ${mode.toUpperCase()}?`)) return;
    try {
      setLoading(true);
      setSettlingId(sessionId);
      const activeSess = sessions.find((s) => s.id === sessionId);
      const matchingTable = tables.find((t) => t.table_number === tableNum);

      const res = await fetch('/api/settle', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          payment_mode: mode,
          customer_name: activeSess?.customer_name ?? null,
          customer_phone: activeSess?.customer_phone ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Settlement failed.');
      }

      broadcastSettledTable(matchingTable?.table_name);
      emitShopRealtimePing('admin');
      await loadLiveOrdersAndSessions(selectedDateRef.current);
      await loadMenuCatalog();
      showToast(`Table #${tableNum} Bill settled via ${mode.toUpperCase()}!`);
    } catch (err: any) {
      showToast('Settle error: ' + err.message);
    } finally {
      setSettlingId(null);
      setLoading(false);
    }
  };

  const handleResetFloor = async () => {
    if (loading) return;
    const due = activeSessions.reduce((n, s) => n + Number(s.total_amount ?? 0), 0);
    if (!confirm(`Reset the floor? ${activeSessions.length} running table(s) with ₹${due.toFixed(2)} unpaid will be cleared. This cannot be undone.`)) return;
    setLoading(true);
    try {
      for (const s of activeSessions) {
        const res = await fetch('/api/floor/reset', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: s.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || `Failed to reset session ${s.id}`);
        }
      }

      await postAdminAction({ action: 'reset_floor_tables' });

      broadcastTablesUpdate();
      await loadLiveOrdersAndSessions(selectedDateRef.current);
      showToast('Floor reset. All tables are vacant.');
    } catch (err: any) {
      showToast('Reset error: ' + err.message);
      await loadLiveOrdersAndSessions(selectedDateRef.current);
    } finally {
      setLoading(false);
    }
  };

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
      window.location.replace('/login?role=admin');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Logout failed. Please retry.');
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    const tNum = parseInt(newTableNumber, 10);
    const tCap = parseInt(newTableCapacity, 10) || 4;
    const tName = newTableName.trim() || `Table-${tNum}`;

    if (!tNum || tNum <= 0) return showToast('Enter a valid table number.');
    if (tables.some((t) => t.table_number === tNum))
      return showToast(`Table #${tNum} already exists.`);

    try {
      setLoading(true);
      await postAdminAction({
        action: 'add_table',
        table_number: tNum,
        capacity: tCap,
        table_name: tName,
      });
      setNewTableNumber('');
      setNewTableName('');
      setShowAddTableModal(false);
      broadcastTablesUpdate();
      await loadLiveOrdersAndSessions(selectedDateRef.current);
    } catch (err: any) {
      showToast('Error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateTableName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTableObj) return;
    const cleanName = tempCustomTableName.trim();
    if (!cleanName) return showToast('Enter a table name.');

    try {
      setLoading(true);
      await postAdminAction({
        action: 'update_table_name',
        table_number: editingTableObj.table_number,
        table_name: cleanName,
      });

      setShowEditTableNameModal(false);
      setEditingTableObj(null);
      broadcastTablesUpdate();
      await loadLiveOrdersAndSessions(selectedDateRef.current);
    } catch (err: any) {
      showToast('Name update error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTable = async (tableNum: number, isOccupied: boolean) => {
    if (isOccupied) return showToast(`Table #${tableNum} is occupied and cannot be deleted.`);
    if (!confirm(`Table #${tableNum} - delete?`)) return;
    try {
      setLoading(true);
      await postAdminAction({ action: 'delete_table', table_number: tableNum });
      broadcastTablesUpdate();
      await loadLiveOrdersAndSessions(selectedDateRef.current);
    } catch (err: any) {
      showToast('Error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = categoryName.trim();
    if (!cleanName) return showToast('Enter a category name.');

    setLoading(true);
    try {
      const nextSort =
        (categories.length > 0
          ? Math.max(...categories.map((c) => Number(c.sort_order ?? 0)))
          : 0) + 1;
      await postAdminAction({
        action: 'save_category',
        id: editingCategory?.id ?? null,
        name: cleanName,
        category_type: categoryType,
        sort_order: nextSort,
      });
      setCategoryName('');
      setCategoryType('dine_in');
      setEditingCategory(null);
      setShowCategoryModal(false);
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Category error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCategory = async (catId: number | string, catName: string) => {
    if (!confirm(`"${catName}" category - delete?`)) return;
    try {
      setLoading(true);
      await postAdminAction({ action: 'delete_category', id: catId });
      if (selectedCatId === catId) setSelectedCatId('all');
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Delete error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAddon = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = addonName.trim();
    const prNum = parseFloat(addonPrice);
    if (!cleanName || !Number.isFinite(prNum) || prNum < 0)
      return showToast('Enter an add-on name and a valid price.');

    setLoading(true);
    try {
      await postAdminAction({
        action: 'save_addon',
        id: editingAddon?.id ?? null,
        name: cleanName,
        price: prNum,
        category: addonCategory,
        is_available: editingAddon ? Boolean(editingAddon.is_available ?? true) : true,
      });

      setShowAddonModal(false);
      setEditingAddon(null);
      setAddonName('');
      setAddonPrice('');
      setAddonCategory('ice_cream');
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Add-on save error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleAddon = async (addonId: number | string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;
    setAddons((prev) =>
      prev.map((a) => (a.id === addonId ? { ...a, is_available: nextStatus } : a)),
    );
    try {
      await postAdminAction({
        action: 'toggle_addon',
        id: addonId,
        is_available: nextStatus,
      });
    } catch (err) {
      console.error('Addon toggle err:', err);
      void loadMenuCatalog();
    }
  };

  const handleDeleteAddon = async (addonId: number | string, name: string) => {
    if (!confirm(`"${name}" add-on - delete?`)) return;
    try {
      setLoading(true);
      await postAdminAction({ action: 'delete_addon', id: addonId });
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Delete error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStock = async (itemId: number | string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;
    setMenuItems((prev) =>
      prev.map((m) => (m.id === itemId ? { ...m, is_available: nextStatus } : m)),
    );
    try {
      await postAdminAction({
        action: 'toggle_stock',
        id: itemId,
        is_available: nextStatus,
      });
    } catch (err) {
      console.error('Stock toggle err:', err);
      void loadMenuCatalog();
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = parseFloat(itemPrice);
    if (!itemName.trim()) return showToast('Enter a dish name.');
    if (!Number.isFinite(priceNum) || priceNum <= 0) return showToast('Enter a valid price.');
    if (!itemCategoryId) return showToast('Select a category.');

    setLoading(true);
    try {
      const payload = {
        name: itemName.trim(),
        name_en: itemName.trim(),
        price: priceNum,
        description_en: itemDescription.trim(),
        description: itemDescription.trim(),
        category_id: itemCategoryId,
        food_type: itemFoodType,
        image_url: itemImageUrl.trim(),
        is_available: editingItem ? Boolean(editingItem.is_available ?? true) : true,
        has_addons: itemHasAddons,
        addon_ids: itemAddonIds,
        suggested_item_ids: itemSuggestedIds,
        is_retail_item: itemIsRetail,
        weight_variants: itemIsRetail
          ? itemWeightVariants.filter((v) => Number.isFinite(v.price) && v.price > 0)
          : [],
      };

      await postAdminAction({
        action: 'save_item',
        id: editingItem?.id ?? null,
        payload,
      });

      setShowItemModal(false);
      setEditingItem(null);
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Dish save error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteItem = async (itemId: number | string, name: string) => {
    if (!confirm(`"${name}" dish - delete?`)) return;
    try {
      await postAdminAction({ action: 'delete_item', id: itemId });
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Delete error: ' + err.message);
    }
  };

  const comboSumActualPrice = useMemo<number>(() => {
    return selectedComboItemIds.reduce<number>((sum, id) => {
      const dish = menuItems.find((m) => m.id === id);
      return sum + (dish ? Number(dish.price ?? 0) : 0);
    }, 0);
  }, [selectedComboItemIds, menuItems]);

  const handleSaveCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    const offerPriceNum = parseFloat(comboOfferPrice);
    if (!comboName.trim()) return showToast('Enter a combo title.');
    if (selectedComboItemIds.length === 0 && !editingCombo)
      return showToast('Select the dishes.');
    if (!Number.isFinite(offerPriceNum) || offerPriceNum <= 0)
      return showToast('Enter a valid combo price.');

    setLoading(true);
    try {
      const selectedDishObjects = menuItems.filter((m) =>
        selectedComboItemIds.includes(m.id),
      );
      const comboSummaryDesc = selectedDishObjects
        .map((d) => d.name_en || d.name)
        .join(', ');

      const payload = {
        name: comboName.trim(),
        name_en: comboName.trim(),
        price: offerPriceNum,
        original_price:
          selectedComboItemIds.length > 0
            ? comboSumActualPrice
            : Number(editingCombo?.original_price ?? offerPriceNum),
        description: comboDescription.trim() || `Includes: ${comboSummaryDesc}`,
        food_type: comboFoodType,
        image_url: comboImageUrl.trim(),
        is_available: editingCombo ? Boolean(editingCombo.is_available ?? true) : true,
      };

      await postAdminAction({
        action: 'save_combo',
        id: editingCombo?.id ?? null,
        payload,
      });

      setShowComboModal(false);
      setEditingCombo(null);
      setSelectedComboItemIds([]);
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Combo save error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCombo = async (comboId: number | string, name: string) => {
    if (!confirm(`"${name}" combo - delete?`)) return;
    try {
      await postAdminAction({ action: 'delete_combo', id: comboId });
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Delete error: ' + err.message);
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBannerTitle.trim() || !newBannerImageUrl.trim())
      return showToast('Add a banner title and image.');
    setLoading(true);
    try {
      await postAdminAction({
        action: 'save_banner',
        id: editingBanner?.id ?? null,
        title: newBannerTitle.trim(),
        image_url: newBannerImageUrl.trim(),
      });
      setEditingBanner(null);
      setNewBannerTitle('');
      setNewBannerImageUrl('');
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Banner save error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteBanner = async (bannerId: number | string) => {
    if (!confirm('Banner - delete?')) return;
    try {
      await postAdminAction({ action: 'delete_banner', id: bannerId });
      await loadMenuCatalog();
    } catch (err: any) {
      showToast('Delete error: ' + err.message);
    }
  };

  const orderItemsBySession = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const oi of orderItems) {
      if (!map[oi.session_id]) map[oi.session_id] = [];
      map[oi.session_id].push(oi);
    }
    return map;
  }, [orderItems]);

  const latestBatchBySession = useMemo(() => {
    const map: Record<string, any> = {};
    for (const b of batches) {
      if (!map[b.session_id]) map[b.session_id] = b;
    }
    return map;
  }, [batches]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => toLocalDateStr(s.created_at) === selectedDate);
  }, [sessions, selectedDate]);

  const { totalCashRevenue, totalUpiRevenue, totalOverallRevenue } = useMemo(() => {
    let cash = 0;
    let upi = 0;
    let other = 0;
    filteredSessions.forEach((s) => {
      if (s.payment_status === 'paid' || s.status === 'completed') {
        const amt = Number(s.total_amount ?? 0);
        if (s.payment_mode === 'cash') cash += amt;
        else if (s.payment_mode === 'upi') upi += amt;
        else other += amt;
      }
    });
    return {
      totalCashRevenue: cash,
      totalUpiRevenue: upi,
      totalOverallRevenue: cash + upi + other,
    };
  }, [filteredSessions]);

  const activeSessions = useMemo(
    () =>
      sessions.filter(
        (s) =>
          (s.status === 'active' || s.status === 'billing_pending') &&
          s.payment_status !== 'paid',
      ),
    [sessions],
  );

  const getSessionOrderedItems = (sessionId: string) => {
    return (orderItemsBySession[sessionId] || [])
      .filter((oi) => oi.item_status !== 'cancelled')
      .map((oi) => {
        let resolvedName = oi.menu_items?.name_en || oi.menu_items?.name;
        if (
          !resolvedName &&
          oi.cooking_notes &&
          oi.cooking_notes.includes('VaMC Counter Item:')
        ) {
          resolvedName = oi.cooking_notes
            .replace(/VaMC Counter Item: (\[[A-Z]+\] )?/g, '')
            .trim();
        }
        if (!resolvedName) {
          resolvedName = 'Counter Item';
        }

        return {
          id: oi.id,
          name: resolvedName,
          quantity: oi.quantity ?? 1,
          price: Number(oi.unit_price ?? oi.menu_items?.price ?? 0),
          cooking_notes: oi.cooking_notes || null,
          selected_addons: oi.selected_addons || [],
          is_complimentary: oi.is_complimentary || false,
          selected_weight_variant: oi.selected_weight_variant || null,
        };
      });
  };

  const getSessionItemsDetailed = (sessionId: string) => {
    return orderItemsBySession[sessionId] || [];
  };

  const printKitchenOrderTicket = (session: any) => {
    const items = getSessionOrderedItems(session.id);
    const matchingTable = tables.find((t) => t.table_number === session.table_number);
    const tableName = matchingTable?.table_name || `Table #${session.table_number}`;

    const printWindow = window.open('', '_blank', 'width=320,height=500');
    if (!printWindow) return showToast('Allow pop-ups to print KOT.');
    printWindow.opener = null;

    const kotHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>KOT - ${escapeHtml(tableName)}</title>
          <style>
            @page { size: 80mm auto; margin: 0; }
            body {
              width: 72mm;
              margin: 0 auto;
              padding: 6mm 2mm;
              font-family: 'Courier New', Courier, monospace;
              font-size: 13px;
              color: #000;
              line-height: 1.3;
            }
            .text-center { text-align: center; }
            .bold { font-weight: bold; }
            .divider { border-top: 2px dashed #000; margin: 6px 0; }
            .kot-title { font-size: 16px; font-weight: 900; letter-spacing: 1px; }
            .table-badge { font-size: 18px; font-weight: 900; margin: 4px 0; }
            .item-row { display: flex; justify-content: space-between; margin-bottom: 2px; font-size: 13px; font-weight: bold; }
            .item-name { width: 75%; word-break: break-word; }
            .item-qty { width: 25%; text-align: right; font-size: 15px; }
            .addon-line { font-size: 11px; margin-left: 8px; color: #222; }
            .note-box { font-size: 11px; font-style: italic; background: #eee; padding: 2px 4px; margin-top: 2px; margin-bottom: 5px; }
          </style>
        </head>
        <body>
          <div class="text-center kot-title">*** KITCHEN ORDER TICKET ***</div>
          <div class="text-center table-badge">${escapeHtml(tableName)}</div>
          <div class="text-center" style="font-size: 10px;">Time: ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} | Guest: ${escapeHtml(session.customer_name || 'Walk-in')}</div>
          <div class="divider"></div>
          <div class="item-row">
            <span class="item-name">ITEM (PREPARATION)</span>
            <span class="item-qty">QTY</span>
          </div>
          <div class="divider"></div>
          ${items
            .map(
              (it) => `
            <div style="margin-bottom: 6px;">
              <div class="item-row">
                <span class="item-name">
                  • ${escapeHtml(it.name)} ${formatVariantLabel(it.selected_weight_variant) ? `(${escapeHtml(formatVariantLabel(it.selected_weight_variant))})` : ''}
                </span>
                <span class="item-qty">[ ${Number(it.quantity)} ]</span>
              </div>
              ${
                Array.isArray(it.selected_addons) && it.selected_addons.length > 0
                  ? it.selected_addons
                      .map(
                        (a: any) => `
                <div class="addon-line">+ Extra: ${escapeHtml(a.name)}</div>
              `,
                      )
                      .join('')
                  : ''
              }
              ${it.cooking_notes && !it.cooking_notes.startsWith('VaMC Counter Item:') ? `<div class="note-box">>> NOTE: ${escapeHtml(it.cooking_notes)}</div>` : ''}
            </div>
          `,
            )
            .join('')}
          <div class="divider"></div>
          <div class="text-center" style="font-size: 10px; margin-top: 8px;">PREPARE & DISPATCH DIRECTLY TO FLOOR</div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            }
          </script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(kotHtml);
    printWindow.document.close();
  };

  const printThermalSlip = (session: any) => {
    const items = getSessionOrderedItems(session.id);
    const gross = Number(session.total_amount ?? 0);
    const matchingTable = tables.find((t) => t.table_number === session.table_number);
    const tableName = matchingTable?.table_name || `Table #${session.table_number}`;
    const pMode = (session.payment_mode || 'Cash/UPI').toUpperCase();

    const printWindow = window.open('', '_blank', 'width=350,height=600');
    if (!printWindow) return showToast('Allow pop-ups to print receipt.');
    printWindow.opener = null;

    const slipHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Receipt - ${escapeHtml(tableName)}</title>
          <style>
            @page { size: 80mm auto; margin: 0; }
            body {
              width: 72mm;
              margin: 0 auto;
              padding: 8mm 2mm;
              font-family: 'Courier New', Courier, monospace;
              font-size: 11px;
              color: #000;
              line-height: 1.25;
            }
            .text-center { text-align: center; }
            .bold { font-weight: bold; }
            .divider { border-top: 1px dashed #000; margin: 5px 0; }
            .item-row { display: flex; justify-content: space-between; margin-bottom: 2px; }
            .item-name { width: 55%; word-break: break-word; }
            .item-qty { width: 15%; text-align: center; }
            .item-total { width: 30%; text-align: right; }
            .addon-line { font-size: 9px; margin-left: 6px; color: #333; }
            .total-row { display: flex; justify-content: space-between; font-size: 14px; font-weight: bold; margin-top: 5px; }
            .footer { font-size: 9px; text-align: center; margin-top: 10px; }
          </style>
        </head>
        <body>
          <div class="text-center bold" style="font-size: 14px;">${escapeHtml(shopName)}</div>
          <div class="text-center" style="font-size: 9px;">${escapeHtml(tagline)}</div>
          <div class="divider"></div>
          <div>Date: ${new Date(session.created_at).toLocaleDateString('en-IN')} ${new Date(session.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
          <div>Table: <span class="bold">${escapeHtml(tableName)}</span></div>
          <div>Guest: ${escapeHtml(session.customer_name || 'Walk-in')} (${escapeHtml(session.customer_phone || '-')})</div>
          <div>Payment: <span class="bold">${escapeHtml(pMode)}</span></div>
          <div class="divider"></div>
          <div class="item-row bold">
            <span class="item-name">ITEM</span>
            <span class="item-qty">QTY</span>
            <span class="item-total">AMT</span>
          </div>
          <div class="divider"></div>
          ${items
            .map((it) => {
              const addOnsCost = Array.isArray(it.selected_addons)
                ? it.selected_addons.reduce(
                    (sum: number, a: any) => sum + Number(a.price ?? 0),
                    0,
                  )
                : 0;
              const singleItemPrice = it.is_complimentary ? 0 : it.price + addOnsCost;
              const lineTotal = singleItemPrice * it.quantity;

              return `
              <div style="margin-bottom: 3px;">
                <div class="item-row">
                  <span class="item-name">${escapeHtml(it.name)} ${formatVariantLabel(it.selected_weight_variant) ? `(${escapeHtml(formatVariantLabel(it.selected_weight_variant))})` : ''}</span>
                  <span class="item-qty">${Number(it.quantity)}</span>
                  <span class="item-total">${it.is_complimentary ? 'FREE' : `₹${lineTotal.toFixed(2)}`}</span>
                </div>
                ${
                  Array.isArray(it.selected_addons) && it.selected_addons.length > 0
                    ? it.selected_addons
                        .map(
                          (a: any) => `
                  <div class="addon-line">+ ${escapeHtml(a.name)} (+₹${(Number(a.price ?? 0) * it.quantity).toFixed(2)})</div>
                `,
                        )
                        .join('')
                    : ''
                }
              </div>
            `;
            })
            .join('')}
          <div class="divider"></div>
          <div class="total-row">
            <span>NET PAYABLE (Zero GST):</span>
            <span>₹${gross.toFixed(2)}</span>
          </div>
          <div class="divider"></div>
          <div class="footer">
            <div>Thank you! Visit Us Again!</div>
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            }
          </script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(slipHtml);
    printWindow.document.close();
  };

  const copyToGoogleSheets = async () => {
    const headers = [
      'Date',
      'Time',
      'Table #',
      'Table Name',
      'Customer Name',
      'Phone',
      'Ordered Dishes & Addons',
      'Bill Total',
      'Payment Mode',
      'Status',
    ];
    const rows = filteredSessions.map((s) => {
      const d = new Date(s.created_at);
      const itemsList = getSessionOrderedItems(s.id)
        .map((i) => {
          const extraNames =
            Array.isArray(i.selected_addons) && i.selected_addons.length > 0
              ? ` (+ ${i.selected_addons.map((a: any) => a.name).join(', ')})`
              : '';
          return `${i.quantity}x ${i.name}${extraNames}`;
        })
        .join('; ');

      const gross = Number(s.total_amount ?? 0);
      const matchingTable = tables.find((t) => t.table_number === s.table_number);

      return [
        sanitizeSheetCell(d.toLocaleDateString('en-IN')),
        sanitizeSheetCell(
          d.toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          }),
        ),
        String(s.table_number),
        sanitizeSheetCell(matchingTable?.table_name || `Table #${s.table_number}`),
        sanitizeSheetCell(s.customer_name || 'Guest'),
        sanitizeSheetCell(s.customer_phone || '-'),
        `"${sanitizeSheetCell(itemsList || 'None').replace(/"/g, '""')}"`,
        String(gross),
        sanitizeSheetCell((s.payment_mode || 'Cash').toUpperCase()),
        sanitizeSheetCell(s.payment_status || s.status),
      ];
    });

    const tsvContent = [headers.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n');
    try {
      await navigator.clipboard.writeText(tsvContent);
      setCopySuccess(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopySuccess(false), 3000);
    } catch {
      showToast('Clipboard permission denied.');
    }
  };

  const renderCalendarDays = () => {
    const year = calViewDate.getFullYear();
    const month = calViewDate.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const weekDays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

    return (
      <>
        <div className="grid grid-cols-7 gap-1 place-items-center mb-2 pb-1 border-b border-white/5 text-[10px] font-mono font-bold text-neutral-400">
          {weekDays.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1 place-items-center">
          {Array.from({ length: firstDayIndex }).map((_, i) => (
            <div key={'empty-' + i} className="h-8 w-8" />
          ))}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const d = i + 1;
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const isSelected = selectedDate === dateStr;
            const isToday = getTodayStr() === dateStr;
            return (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setSelectedDate(dateStr);
                  setShowCalendar(false);
                }}
                className={`h-8 w-8 rounded-xl text-xs font-bold font-mono transition-colors flex items-center justify-center cursor-pointer ${
                  isSelected
                    ? 'bg-[#D4AF37] text-black shadow-md font-black'
                    : isToday
                      ? 'border border-[#D4AF37] text-[#FCF6BA] bg-[#D4AF37]/20 font-bold'
                      : 'text-neutral-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {d}
              </button>
            );
          })}
        </div>
      </>
    );
  };

  const formattedSelectedDateHeader = useMemo(() => {
    if (!selectedDate) return '';
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [selectedDate]);

  if (authChecking || !isAuthenticated) {
    return (
      <div
        data-portal="table"
        className="admin-gold min-h-[100dvh] w-full bg-black text-[#FCF6BA] flex flex-col items-center justify-center space-y-4 relative overflow-hidden selection:bg-[#D4AF37] selection:text-black"
      >
        <div className="glass-bg" aria-hidden="true" />
        <div className="glass relative z-10 p-6 rounded-[28px] flex flex-col items-center gap-3">
          <div className="w-11 h-11 border-2 border-white/20 border-t-[#D4AF37] rounded-full animate-spin" />
          <span className="text-[#D4AF37] font-mono text-xs tracking-widest uppercase font-bold">
            Verifying Master Admin Credentials...
          </span>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <style>{ADMIN_CSS}</style>
      <div
        data-portal="table"
        className="min-h-[100dvh] w-full bg-black text-[#FCF6BA] font-simha pb-32 relative overflow-x-clip antialiased selection:bg-[#D4AF37] selection:text-black"
      >
        <div className="glass-bg" aria-hidden="true" />
        <AnimatePresence>
          {toastMsg && (
            <motion.div
              key={toastMsg}
              initial={{ opacity: 0, y: -20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.96 }}
              transition={butterSpring}
              className="fixed top-20 inset-x-4 sm:inset-x-auto sm:right-6 z-[80] px-4 py-3 rounded-2xl glass text-[#FCF6BA] font-mono text-xs font-bold flex items-center gap-2 will-change-transform"
            >
              <CheckCircle className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>{toastMsg}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <header className="glass-nav sticky top-2 z-40 mx-3 sm:mx-6 mt-2 px-4 sm:px-6 py-3">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#D4AF37]/10 border border-[#D4AF37]/40 flex items-center justify-center shadow-lg shrink-0">
                <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
              </div>

              <div className="min-w-0">
                <span className="text-[10px] tracking-[0.2em] font-mono uppercase text-[#D4AF37] block font-bold">
                  {tagline}
                </span>
                <h1 className="text-sm sm:text-base font-black tracking-wide text-amber-200 uppercase truncate max-w-[180px] sm:max-w-none">
                  {shopName}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                transition={butterSpring}
                onClick={() => setShowVaMCModal(true)}
                className="glass-btn-primary flex items-center gap-2 px-5 py-2.5 rounded-2xl text-sm font-mono font-black tracking-wider cursor-pointer min-h-[44px]"
                title="Quick Bill POS (VaMC, Ice Cream, Dry Fruits)"
              >
                <Calculator className="w-4 h-4 text-black stroke-[2.5]" />
                <span>VaMC</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={butterSpring}
                onClick={() => {
                  setTempBrandName(shopName);
                  setTempTagline(tagline);
                  setIsNameModalOpen(true);
                }}
                className="hidden sm:flex glass-btn items-center gap-1.5 px-3.5 py-2 rounded-2xl text-[#FCF6BA] text-xs font-mono font-bold min-h-[44px]"
              >
                <Store className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Edit Brand</span>
              </motion.button>

              <motion.button
                type="button"
                disabled={loading}
                aria-busy={loading}
                whileTap={{ scale: 0.94 }}
                transition={butterSpring}
                onClick={() => void handleResetFloor()}
                className="glass-btn flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-[#FCF6BA] text-xs font-mono font-bold disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]"
                title="Reset all tables to vacant"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span className="hidden sm:inline">Reset Floor</span>
                <span>({activeSessions.length})</span>
              </motion.button>

              <motion.button
                type="button"
                disabled={loading}
                aria-busy={loading}
                aria-label="Refresh admin data"
                whileTap={{ scale: 0.92 }}
                transition={butterSpring}
                onClick={() => void loadAdminData()}
                className="glass-btn w-11 h-11 p-0 rounded-2xl flex items-center justify-center text-[#FCF6BA] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loading ? 'animate-spin text-[#FCF6BA]' : ''}`}
                />
              </motion.button>

              <motion.button
                type="button"
                aria-label="Logout"
                whileTap={{ scale: 0.92 }}
                transition={butterSpring}
                onClick={() => void handleLogout()}
                className="glass-btn w-11 h-11 p-0 rounded-2xl flex items-center justify-center border-rose-500/45 text-rose-300"
                title="Logout"
              >
                <LogOut className="w-4 h-4" />
              </motion.button>
            </div>
          </div>
        </header>

        {/* FLOATING ACTION DOCK */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 relative z-40">
          <div className="glass p-3 rounded-[28px] flex flex-wrap lg:flex-nowrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 lg:pb-0 w-full lg:w-auto">
              {[
                { id: 'history', label: '1. Order History', icon: Receipt },
                { id: 'security', label: '2. Admin Password', icon: SlidersHorizontal },
                { id: 'waiter', label: '3. Waiters', icon: UserCheck },
                { id: 'tables', label: '4. Tables CRUD', icon: LayoutGrid },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive =
                  activeFloatingTab === tab.id ||
                  (tab.id === 'security' && isAdminPassModalOpen) ||
                  (tab.id === 'waiter' && isWaitersModalOpen);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      if (tab.id === 'security') return openAdminPassModal();
                      if (tab.id === 'waiter') return openWaitersModal();
                      setActiveFloatingTab(isActive ? 'none' : (tab.id as any));
                    }}
                    className={`px-4 py-2.5 rounded-full text-xs font-bold font-mono uppercase tracking-wider flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer shrink-0 min-h-[44px] ${
                      isActive
                        ? 'glass-btn-primary text-black font-black'
                        : 'glass-btn text-neutral-200 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="relative flex items-center gap-2 shrink-0 ml-auto" ref={calRef}>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={butterSpring}
                onClick={() => setShowCalendar((prev) => !prev)}
                className="glass-btn flex items-center gap-2 px-4 py-2.5 rounded-[20px] border border-[#D4AF37]/40 text-[#FCF6BA] text-xs font-mono font-black cursor-pointer whitespace-nowrap min-h-[44px]"
              >
                <CalendarIcon className="w-4 h-4 text-[#D4AF37]" />
                <span>{formattedSelectedDateHeader}</span>
              </motion.button>

              <AnimatePresence>
                {showCalendar && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.94, y: 10 }}
                    transition={butterSpring}
                    className="glass-modal absolute right-0 top-14 w-[min(20rem,calc(100vw-2rem))] p-4 z-50 select-none will-change-transform rounded-[24px]"
                  >
                    <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3 font-mono">
                      <button
                        type="button"
                        onClick={() =>
                          setCalViewDate(
                            new Date(calViewDate.getFullYear(), calViewDate.getMonth() - 1, 1),
                          )
                        }
                        className="p-1 rounded-lg hover:bg-white/10 text-neutral-300 hover:text-white cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-black text-[#FCF6BA] uppercase tracking-wider">
                        {calViewDate.toLocaleString('default', {
                          month: 'long',
                          year: 'numeric',
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCalViewDate(
                            new Date(calViewDate.getFullYear(), calViewDate.getMonth() + 1, 1),
                          )
                        }
                        className="p-1 rounded-lg hover:bg-white/10 text-neutral-300 hover:text-white cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div>{renderCalendarDays()}</div>

                    <div className="pt-3 mt-3 border-t border-white/10 flex justify-between items-center text-[11px] font-mono">
                      <span className="text-neutral-400">Jump to:</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(getTodayStr());
                          setCalViewDate(new Date());
                          setShowCalendar(false);
                        }}
                        className="px-3 py-1 rounded-xl glass-btn-primary text-black font-black uppercase tracking-wider text-[10px] cursor-pointer"
                      >
                        Today
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {activeFloatingTab !== 'none' && (
                <button
                  type="button"
                  onClick={() => setActiveFloatingTab('none')}
                  className="glass-btn px-3 py-2 rounded-[18px] text-neutral-300 hover:text-white text-xs font-mono flex items-center gap-1 shrink-0 cursor-pointer min-h-[44px]"
                >
                  <X className="w-3.5 h-3.5" /> Close
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Floating Views Container */}
        <AnimatePresence>
          {activeFloatingTab === 'history' && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={butterSpring}
              className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 will-change-transform"
            >
              <div className="glass-card p-6 rounded-[32px] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                  <div>
                    <h3 className="text-base font-black text-white uppercase font-mono flex items-center gap-2">
                      <Receipt className="w-5 h-5 text-[#D4AF37]" /> Single Day Sales Ledger:{' '}
                      {formattedSelectedDateHeader}
                    </h3>
                    <p className="text-xs text-neutral-400 font-mono mt-0.5">
                      Selected day settled orders, Cash vs UPI totals, and flat receipts.
                    </p>
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono flex-wrap">
                    <div className="glass p-3 rounded-2xl border-amber-400/35">
                      <span className="text-neutral-400 block text-[10px]">CASH SALES</span>
                      <span className="text-amber-300 font-bold text-sm">
                        ₹{totalCashRevenue.toFixed(2)}
                      </span>
                    </div>
                    <div className="glass p-3 rounded-2xl border-emerald-400/35">
                      <span className="text-neutral-400 block text-[10px]">UPI SALES</span>
                      <span className="text-emerald-400 font-bold text-sm">
                        ₹{totalUpiRevenue.toFixed(2)}
                      </span>
                    </div>
                    <div className="glass-card p-3 rounded-2xl border-[#D4AF37]/50">
                      <span className="text-neutral-400 block text-[10px]">TOTAL SALES</span>
                      <span className="text-[#FCF6BA] font-black text-sm">
                        ₹{totalOverallRevenue.toFixed(2)}
                      </span>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      transition={butterSpring}
                      onClick={copyToGoogleSheets}
                      className="glass-btn flex items-center gap-1.5 px-4 py-3 rounded-2xl text-xs font-mono font-bold min-h-[44px]"
                    >
                      {copySuccess ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5 text-[#D4AF37]" />
                      )}
                      <span>{copySuccess ? 'Copied' : 'Export'}</span>
                    </motion.button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[450px] overflow-y-auto custom-gold-scrollbar pr-1">
                  {filteredSessions.length === 0 ? (
                    <div className="col-span-full py-12 text-center text-neutral-400 font-mono text-xs">
                      No completed orders found for {formattedSelectedDateHeader}.
                    </div>
                  ) : (
                    filteredSessions.map((sess) => {
                      const items = getSessionOrderedItems(sess.id);
                      const matchingTable = tables.find(
                        (t) => t.table_number === sess.table_number,
                      );
                      const isCash = sess.payment_mode === 'cash';

                      return (
                        <div
                          key={sess.id}
                          className="glass-card p-4 rounded-2xl space-y-2 text-xs font-mono"
                        >
                          <div className="flex justify-between items-center border-b border-white/10 pb-2">
                            <span className="font-bold text-white">
                              {matchingTable?.table_name || `Table #${sess.table_number}`}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                                  isCash
                                    ? 'border-amber-500/40 text-amber-300 bg-amber-950/20'
                                    : 'border-emerald-500/40 text-emerald-300 bg-emerald-950/20'
                                }`}
                              >
                                {sess.payment_mode || 'Cash'}
                              </span>
                              <button
                                type="button"
                                onClick={() => printThermalSlip(sess)}
                                className="p-1 hover:text-[#D4AF37] cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="text-[11px] text-neutral-400">
                            Guest:{' '}
                            <strong className="text-white">
                              {sess.customer_name || 'Guest'}
                            </strong>{' '}
                            ({sess.customer_phone || '-'})
                          </div>

                          <div className="space-y-1 text-[11px]">
                            {items.map((it, idx) => {
                              const addOnsCost = Array.isArray(it.selected_addons)
                                ? it.selected_addons.reduce(
                                    (sum: number, a: any) => sum + Number(a.price ?? 0),
                                    0,
                                  )
                                : 0;
                              const itemNetPrice = it.is_complimentary
                                ? 0
                                : (it.price + addOnsCost) * it.quantity;

                              return (
                                <div
                                  key={idx}
                                  className="space-y-0.5 border-b border-white/5 pb-1 last:border-b-0"
                                >
                                  <div className="flex justify-between text-neutral-300 font-bold">
                                    <span>
                                      {it.quantity}x {it.name}{' '}
                                      {formatVariantLabel(it.selected_weight_variant)
                                        ? `(${formatVariantLabel(it.selected_weight_variant)})`
                                        : ''}
                                    </span>
                                    <span>
                                      {it.is_complimentary
                                        ? 'FREE'
                                        : `₹${itemNetPrice.toFixed(2)}`}
                                    </span>
                                  </div>
                                  {Array.isArray(it.selected_addons) &&
                                    it.selected_addons.length > 0 && (
                                      <div className="pl-3 space-y-0.5">
                                        {it.selected_addons.map((a: any, aIdx: number) => (
                                          <div
                                            key={aIdx}
                                            className="flex justify-between text-[10px] text-amber-300"
                                          >
                                            <span>+ {a.name}</span>
                                            <span>
                                              +₹
                                              {(
                                                Number(a.price ?? 0) * it.quantity
                                              ).toFixed(2)}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="pt-2 border-t border-white/10 flex justify-between font-bold text-white">
                            <span>Total Paid:</span>
                            <span className="text-[#D4AF37]">
                              ₹{Number(sess.total_amount ?? 0).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {activeFloatingTab === 'tables' && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={butterSpring}
              className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 will-change-transform"
            >
              <div className="glass-card p-6 rounded-[32px] space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div>
                    <h3 className="text-base font-black text-white uppercase font-mono flex items-center gap-2">
                      <LayoutGrid className="w-5 h-5 text-[#D4AF37]" /> Manage Floor Tables
                    </h3>
                    <p className="text-xs text-neutral-400 font-mono mt-0.5">
                      Add new dining tables, rename labels, or delete tables.
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    transition={butterSpring}
                    onClick={() => setShowAddTableModal(true)}
                    className="glass-btn-primary px-4 py-2.5 rounded-2xl text-xs uppercase flex items-center gap-1.5 font-black min-h-[44px]"
                  >
                    <Plus className="w-4 h-4 stroke-[3]" /> Add Table
                  </motion.button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                  {tables.map((t) => {
                    const isOccupied = activeSessions.some(
                      (s) =>
                        s.table_number === t.table_number &&
                        s.status === 'active',
                    );
                    const hasWaiterAlert = waiterCalls.some(
                      (c) => c.table_number === t.table_number,
                    );

                    return (
                      <div
                        key={t.id || t.table_number}
                        className={`glass-card p-4 rounded-[24px] space-y-2 text-xs font-mono flex flex-col justify-between ${
                          hasWaiterAlert
                            ? 'border-amber-400 ring-2 ring-amber-400/30'
                            : ''
                        }`}
                      >
                        <div>
                          <div className="flex justify-between items-center">
                            <span className="text-base font-black text-white">
                              #{t.table_number}
                            </span>
                            <span
                              className={`w-2 h-2 rounded-full ${
                                isOccupied ? 'bg-rose-500' : 'bg-emerald-500'
                              }`}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const finalName = t.table_name
                                ? t.table_name.trim()
                                : `Table-${t.table_number}`;
                              router.push(`/table/${encodeURIComponent(finalName)}`);
                            }}
                            className="text-[11px] text-[#D4AF37] block mt-1 truncate hover:underline text-left cursor-pointer w-full"
                            title="Click to open customer menu"
                          >
                            {t.table_name || `Table #${t.table_number}`}
                          </button>
                          <span className="text-[10px] text-neutral-500">
                            {t.capacity ?? 4} Seats
                          </span>
                        </div>

                        <div className="flex gap-1.5 pt-2 border-t border-white/10">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTableObj(t);
                              setTempCustomTableName(
                                t.table_name || `Table-${t.table_number}`,
                              );
                              setShowEditTableNameModal(true);
                            }}
                            className="flex-1 py-1 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-neutral-300 text-[10px] cursor-pointer"
                          >
                            Rename
                          </button>
                          <button
                            aria-label="Delete"
                            type="button"
                            onClick={() => void handleDeleteTable(t.table_number, isOccupied)}
                            className="p-1.5 rounded-xl bg-rose-950/30 text-rose-300 hover:bg-rose-950/50 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* MAIN WORKSPACE */}
        <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
          <div className="glass glass-nav-pill p-1.5 inline-flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-full">
            <button
              type="button"
              onClick={() => setActiveWorkspace('live_orders')}
              className={`relative z-10 px-6 py-2.5 rounded-full text-xs font-mono font-black uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer min-h-[44px] ${
                activeWorkspace === 'live_orders'
                  ? 'bg-[#D4AF37] text-black shadow-md'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Calculator className="w-4 h-4" />
              <span>Live Dining Orders Desk ({activeSessions.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveWorkspace('menu_hub')}
              className={`relative z-10 px-6 py-2.5 rounded-full text-xs font-mono font-black uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer min-h-[44px] ${
                activeWorkspace === 'menu_hub'
                  ? 'bg-[#D4AF37] text-black shadow-md'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <UtensilsCrossed className="w-4 h-4" />
              <span>Menu, Add-ons, Combos & Promos</span>
            </button>
          </div>

          {/* VIEW A: LIVE RUNNING ORDERS DESK */}
          {activeWorkspace === 'live_orders' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              <div className="md:col-span-4 space-y-2.5 max-h-[75vh] overflow-y-auto custom-gold-scrollbar pr-1">
                <span className="text-xs font-mono text-[#D4AF37] font-bold block uppercase mb-1">
                  Open Dining &amp; Counter Sessions ({activeSessions.length}):
                </span>

                {activeSessions.length === 0 ? (
                  <div className="glass-card p-8 text-center rounded-[28px] text-neutral-400 font-mono text-xs">
                    All dining tables are vacant.
                  </div>
                ) : (
                  activeSessions.map((sess) => {
                    const isSelected =
                      (selectedRunningSessionId ?? activeSessions[0]?.id) ===
                      sess.id;
                    const matchingTbl = tables.find(
                      (t) => t.table_number === sess.table_number,
                    );
                    const finalAmt = Number(sess.total_amount ?? 0);
                    const hasCallAlert = waiterCalls.some(
                      (c) => c.table_number === sess.table_number,
                    );
                    const latestBatch = latestBatchBySession[sess.id];
                    const isBillingPending = sess.status === 'billing_pending';

                    return (
                      <motion.div
                        key={sess.id}
                        layout="position"
                        whileTap={{ scale: 0.985 }}
                        transition={butterSpring}
                        onClick={() => setSelectedRunningSessionId(String(sess.id))}
                        className={`p-4 rounded-[24px] border text-xs font-mono transition-colors cursor-pointer flex justify-between items-center will-change-transform ${
                          hasCallAlert
                            ? 'border-amber-400 ring-2 ring-amber-400/40 bg-amber-950/20'
                            : isSelected
                              ? 'bg-[#D4AF37] text-black font-black border-transparent shadow-md'
                              : 'glass-card text-white hover:border-[#D4AF37]/40'
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold block">
                              {matchingTbl?.table_name || `Table #${sess.table_number}`}
                            </span>
                            {hasCallAlert && (
                              <Bell className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                isSelected
                                  ? 'bg-black/80 text-[#FCF6BA]'
                                  : isBillingPending
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              }`}
                            >
                              {isBillingPending
                                ? 'Awaiting Counter Payment'
                                : 'Active Dining'}
                            </span>
                          </div>
                          <span className="text-[11px] opacity-85 block mt-0.5">
                            {sess.customer_name || 'Guest'}
                            {sess.customer_phone ? ` • ${sess.customer_phone}` : ''}
                          </span>
                          {latestBatch && (
                            <span
                              className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                isSelected
                                  ? 'bg-black/80 text-[#FCF6BA]'
                                  : latestBatch.status === 'pending_waiter'
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              }`}
                            >
                              #{latestBatch.order_pin || 'ORD'} •{' '}
                              {latestBatch.status === 'pending_waiter'
                                ? 'Pending Steward'
                                : 'In Kitchen'}
                            </span>
                          )}
                        </div>
                        <span className="text-base font-black shrink-0 ml-2">
                          ₹{finalAmt.toFixed(2)}
                        </span>
                      </motion.div>
                    );
                  })
                )}
              </div>

              <div className="md:col-span-8">
                {(() => {
                  const curSession =
                    activeSessions.find(
                      (s) => String(s.id) === String(selectedRunningSessionId),
                    ) || activeSessions[0];
                  if (!curSession) {
                    return (
                      <div className="glass-card p-12 rounded-[32px] text-center text-neutral-400 font-mono text-xs">
                        Select an occupied table from the left to view dishes, change qty, or
                        settle bill.
                      </div>
                    );
                  }

                  const items = getSessionItemsDetailed(curSession.id);
                  const grossTotal = Number(curSession.total_amount ?? 0);
                  const matchingTbl = tables.find(
                    (t) => t.table_number === curSession.table_number,
                  );
                  const latestBatch = latestBatchBySession[curSession.id];

                  const curMode = paymentMethods[curSession.id] || 'cash';
                  const handedInput = customerHandedAmounts[curSession.id] || '';
                  const handedNum = parseFloat(handedInput) || 0;
                  const balanceToReturn =
                    handedNum >= grossTotal ? (handedNum - grossTotal).toFixed(2) : '0.00';
                  const remainingDue =
                    handedNum < grossTotal ? (grossTotal - handedNum).toFixed(2) : '0.00';

                  return (
                    <motion.div
                      key={curSession.id}
                      initial={{ opacity: 0.85, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={butterSpring}
                      className="glass-card p-6 rounded-[32px] space-y-4 font-mono will-change-transform"
                    >
                      <div className="flex justify-between items-center border-b border-white/10 pb-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-lg font-black text-white block">
                              {matchingTbl?.table_name || `Table #${curSession.table_number}`}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border ${
                                curSession.status === 'billing_pending'
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                              }`}
                            >
                              {curSession.status === 'billing_pending'
                                ? 'Awaiting Counter Payment'
                                : 'Active Dining'}
                            </span>
                            {latestBatch && (
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border flex items-center gap-1 ${
                                  latestBatch.status === 'pending_waiter'
                                    ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                                }`}
                              >
                                <Hash className="w-3 h-3" />
                                {latestBatch.order_pin || 'ORD'} •{' '}
                                {latestBatch.status === 'pending_waiter'
                                  ? 'Pending Steward'
                                  : 'In Kitchen'}
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-neutral-400">
                            Guest:{' '}
                            <strong className="text-white">
                              {curSession.customer_name || 'Guest'}
                            </strong>{' '}
                            ({curSession.customer_phone || '-'})
                          </span>
                        </div>
                        <span className="text-xs text-[#D4AF37] font-bold">
                          Seated:{' '}
                          {new Date(curSession.created_at).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div className="space-y-2">
                        <span className="text-xs text-neutral-400 font-bold uppercase block">
                          Ordered Dishes (
                          {items.filter((i) => i.item_status !== 'cancelled').length}):
                        </span>

                        <div className="space-y-2 max-h-56 overflow-y-auto custom-gold-scrollbar p-3 rounded-[24px] bg-black/40 border border-white/5">
                          {items.map((it) => {
                            const isCancelled = it.item_status === 'cancelled';
                            const dName =
                              it.menu_items?.name_en ||
                              it.menu_items?.name ||
                              it.cooking_notes
                                ?.replace(/VaMC Counter Item: (\[[A-Z]+\] )?/g, '')
                                .trim() ||
                              'Counter Item';
                            const dPrice = Number(it.unit_price ?? it.menu_items?.price ?? 0);
                            const addOnsCost = Array.isArray(it.selected_addons)
                              ? it.selected_addons.reduce(
                                  (sum: number, a: any) => sum + Number(a.price ?? 0),
                                  0,
                                )
                              : 0;
                            const totalLineCost = it.is_complimentary
                              ? 0
                              : (dPrice + addOnsCost) * Number(it.quantity ?? 1);

                            return (
                              <div
                                key={it.id}
                                className={`p-3 rounded-2xl border space-y-1.5 ${
                                  isCancelled
                                    ? 'bg-rose-950/20 border-rose-500/30'
                                    : 'glass-card'
                                }`}
                              >
                                <div className="flex justify-between items-center">
                                  <div>
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`font-bold block ${
                                          isCancelled
                                            ? 'line-through text-rose-300'
                                            : 'text-white'
                                        }`}
                                      >
                                        {it.quantity}x {dName}{' '}
                                        {formatVariantLabel(it.selected_weight_variant)
                                          ? `(${formatVariantLabel(it.selected_weight_variant)})`
                                          : ''}
                                      </span>
                                    </div>
                                    <span className="text-xs font-bold text-[#FCF6BA]">
                                      {it.is_complimentary
                                        ? '₹0.00'
                                        : `₹${totalLineCost.toFixed(2)}`}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    {!isCancelled ? (
                                      <div className="flex items-center glass-pill px-1.5 py-0.5 gap-1">
                                        <button
                                          type="button"
                                          disabled={loading}
                                          onClick={() =>
                                            void handleUpdateItemQuantity(
                                              it.id,
                                              it.quantity,
                                              -1,
                                              curSession.id,
                                            )
                                          }
                                          className="w-7 h-7 rounded-full flex items-center justify-center text-[#FCF6BA] hover:bg-white/10 cursor-pointer disabled:opacity-40"
                                        >
                                          <Minus className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={loading}
                                          onClick={() =>
                                            void handleUpdateItemQuantity(
                                              it.id,
                                              it.quantity,
                                              1,
                                              curSession.id,
                                            )
                                          }
                                          className="w-7 h-7 rounded-full flex items-center justify-center text-[#FCF6BA] hover:bg-white/10 cursor-pointer disabled:opacity-40"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={loading}
                                          onClick={() =>
                                            void handleCancelOrderItem(
                                              it.id,
                                              curSession.id,
                                              dName,
                                            )
                                          }
                                          className="px-2.5 py-1 rounded-full bg-rose-950/40 border border-rose-500/40 text-rose-300 font-bold text-[10px] cursor-pointer disabled:opacity-40"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-[10px] font-bold text-rose-400 uppercase bg-rose-950/40 px-2 py-0.5 rounded-md border border-rose-500/30">
                                        Cancelled
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {Array.isArray(it.selected_addons) &&
                                  it.selected_addons.length > 0 && (
                                    <div className="pl-3.5 space-y-1 border-l-2 border-[#D4AF37]/60 my-1 pt-0.5">
                                      {it.selected_addons.map((a: any, aIdx: number) => (
                                        <div
                                          key={aIdx}
                                          className="flex justify-between items-center text-[11px] font-mono text-[#D4AF37]"
                                        >
                                          <span className="font-bold">+ {a.name}</span>
                                          <span className="font-black">
                                            +₹
                                            {(
                                              Number(a.price ?? 0) * Number(it.quantity ?? 1)
                                            ).toFixed(2)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                {it.cooking_notes &&
                                  !it.cooking_notes.startsWith('VaMC Counter Item:') && (
                                    <div className="flex items-center gap-1.5 text-[10px] text-amber-300 bg-amber-950/30 px-2.5 py-1 rounded-lg border border-amber-500/30 font-sans">
                                      <MessageSquare className="w-3 h-3 text-amber-400 shrink-0" />
                                      <span>Note: {it.cooking_notes}</span>
                                    </div>
                                  )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="p-4 rounded-[24px] glass space-y-3">
                        <div className="flex justify-between items-center text-sm font-bold">
                          <span className="text-neutral-400">
                            Total Flat Amount (Zero GST):
                          </span>
                          <span className="text-xl font-black text-[#D4AF37]">
                            ₹{grossTotal.toFixed(2)}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                          <button
                            type="button"
                            onClick={() =>
                              setPaymentMethods((prev) => ({
                                ...prev,
                                [curSession.id]: 'cash',
                              }))
                            }
                            className={`py-3 rounded-full text-xs font-black uppercase flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[44px] ${
                              curMode === 'cash'
                                ? 'bg-amber-400 text-black border border-transparent shadow-md'
                                : 'glass-btn text-neutral-300 hover:text-white'
                            }`}
                          >
                            <Banknote className="w-4 h-4" />
                            <span>Cash Payment</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setPaymentMethods((prev) => ({
                                ...prev,
                                [curSession.id]: 'upi',
                              }))
                            }
                            className={`py-3 rounded-full text-xs font-black uppercase flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[44px] ${
                              curMode === 'upi'
                                ? 'bg-emerald-400 text-black border border-transparent shadow-md'
                                : 'glass-btn text-neutral-300 hover:text-white'
                            }`}
                          >
                            <Smartphone className="w-4 h-4" />
                            <span>UPI / QR Scan</span>
                          </button>
                        </div>

                        {curMode === 'cash' && (
                          <div className="glass p-4 rounded-[22px] border-amber-400/40 space-y-2.5 mt-2">
                            <span className="text-[11px] font-bold text-amber-300 uppercase block">
                              Cash Handover Calculator :
                            </span>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                              <div>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="Customer Handed ₹"
                                  value={handedInput}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/[^0-9.]/g, '');
                                    setCustomerHandedAmounts((prev) => ({
                                      ...prev,
                                      [curSession.id]: val,
                                    }));
                                  }}
                                  className="glass-input rounded-xl px-3 py-2 text-white font-black text-base"
                                />

                                <div className="flex gap-1.5 mt-2">
                                  {[100, 200, 500, 1000].map((amt) => (
                                    <button
                                      key={amt}
                                      type="button"
                                      onClick={() =>
                                        setCustomerHandedAmounts((prev) => ({
                                          ...prev,
                                          [curSession.id]: String(amt),
                                        }))
                                      }
                                      className="px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-amber-200 text-[10px] font-bold border border-white/5 cursor-pointer"
                                    >
                                      ₹{amt}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCustomerHandedAmounts((prev) => ({
                                        ...prev,
                                        [curSession.id]: String(grossTotal),
                                      }))
                                    }
                                    className="px-2 py-1 rounded-lg bg-white/[0.05] text-neutral-300 text-[10px] cursor-pointer"
                                  >
                                    Exact
                                  </button>
                                </div>
                              </div>

                              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-right">
                                <span className="text-[10px] uppercase text-neutral-400 block">
                                  Change to Return:
                                </span>
                                <span
                                  className={`text-xl font-black ${
                                    handedNum >= grossTotal && handedNum > 0
                                      ? 'text-emerald-400'
                                      : 'text-neutral-500'
                                  }`}
                                >
                                  ₹{balanceToReturn}
                                </span>
                                {handedNum > 0 && handedNum < grossTotal && (
                                  <span className="text-[10px] text-rose-400 block mt-0.5">
                                    Still Short: ₹{remainingDue}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2 pt-1 flex-wrap sm:flex-nowrap">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          transition={butterSpring}
                          disabled={loading}
                          onClick={() =>
                            void handleSettleOrder(
                              curSession.id,
                              curSession.table_number,
                              curMode,
                            )
                          }
                          className={`flex-1 py-3.5 rounded-[20px] font-black uppercase text-xs shadow-lg cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 min-h-[44px] ${
                            curMode === 'cash'
                              ? 'bg-amber-400 text-black'
                              : 'bg-emerald-400 text-black'
                          }`}
                        >
                          <CheckCircle className="w-4 h-4" />
                          <span>
                            {settlingId === curSession.id
                              ? 'Settling...'
                              : `Settle Bill via ${curMode.toUpperCase()}`}
                          </span>
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          transition={butterSpring}
                          onClick={() => printKitchenOrderTicket(curSession)}
                          className="px-4 py-3.5 rounded-[20px] border border-amber-400/40 bg-amber-400/10 text-amber-200 font-bold text-xs uppercase flex items-center gap-1.5 hover:bg-amber-400/20 cursor-pointer min-h-[44px]"
                          title="Print Kitchen Order Ticket (Dishes & Add-ons)"
                        >
                          <ChefHat className="w-4 h-4 text-amber-400" />
                          <span>KOT Print</span>
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          transition={butterSpring}
                          onClick={() => printThermalSlip(curSession)}
                          className="glass-btn px-4 py-3 rounded-2xl text-white font-bold text-xs uppercase flex items-center gap-1.5 min-h-[44px]"
                        >
                          <Printer className="w-4 h-4 text-[#D4AF37]" />
                          <span>Receipt</span>
                        </motion.button>
                      </div>
                    </motion.div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* VIEW B: MENU, ADD-ONS, COMBOS & PROMOS OPERATIONS HUB */}
          {activeWorkspace === 'menu_hub' && (
            <div className="space-y-5">
              <div className="glass glass-nav-pill p-1.5 flex items-center gap-2 overflow-x-auto no-scrollbar rounded-full">
                {[
                  { id: 'items', label: '1. Dishes & Retail', icon: UtensilsCrossed },
                  { id: 'addons', label: '2. Add-ons Master (Full CRUD)', icon: Sparkles },
                  { id: 'combos', label: '3. Smart Combos', icon: PackagePlus },
                  { id: 'promos', label: '4. Slider Banners', icon: ImageIcon },
                ].map((sub) => {
                  const Icon = sub.icon;
                  const isCur = menuHubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setMenuHubTab(sub.id as any)}
                      className={`px-5 py-2.5 rounded-full text-xs font-mono font-bold uppercase flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer min-h-[44px] ${
                        isCur
                          ? 'bg-[#D4AF37] text-black font-black shadow-md'
                          : 'text-neutral-300 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{sub.label}</span>
                    </button>
                  );
                })}
              </div>

              {menuHubTab === 'items' && (
                <div className="space-y-5">
                  <div className="glass-card p-5 rounded-[28px] space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-mono font-bold text-white uppercase">
                        Categories ({categories.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategory(null);
                          setCategoryName('');
                          setCategoryType('dine_in');
                          setShowCategoryModal(true);
                        }}
                        className="glass-btn-primary px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1 min-h-[44px]"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[3]" /> Add Category
                      </button>
                    </div>

                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCatId('all')}
                        className={`px-4 py-2 rounded-full text-xs font-mono font-bold whitespace-nowrap cursor-pointer min-h-[44px] ${
                          selectedCatId === 'all'
                            ? 'glass-btn-primary text-black'
                            : 'glass-btn text-neutral-300'
                        }`}
                      >
                        All Items ({menuItems.length})
                      </button>
                      {categories.map((c) => (
                        <div
                          key={c.id}
                          className="glass-chip flex items-center rounded-full px-3.5 py-1.5 gap-1.5 shrink-0 text-xs font-mono"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedCatId(c.id)}
                            className={`cursor-pointer ${
                              selectedCatId === c.id
                                ? 'text-[#D4AF37] font-bold'
                                : 'text-neutral-300'
                            }`}
                          >
                            {c.name_en || c.name}{' '}
                            {c.category_type === 'retail' ? '🛍️' : ''}
                          </button>
                          <button
                            aria-label="Edit"
                            type="button"
                            onClick={() => {
                              setEditingCategory(c);
                              setCategoryName(c.name_en || c.name);
                              setCategoryType(c.category_type || 'dine_in');
                              setShowCategoryModal(true);
                            }}
                            className="text-neutral-400 hover:text-white ml-1 p-0.5 cursor-pointer"
                            title="Edit Category Name"
                          >
                            <Edit3 className="w-3 h-3 text-[#D4AF37]" />
                          </button>
                          <button
                            aria-label="Delete"
                            type="button"
                            onClick={() =>
                              void handleDeleteCategory(c.id, c.name_en || c.name)
                            }
                            className="text-rose-400 hover:text-rose-300 p-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-mono font-bold text-neutral-400 uppercase">
                        Menu Dishes & Products (
                        {selectedCatId === 'all'
                          ? menuItems.length
                          : menuItems.filter((m) => m.category_id === selectedCatId).length}
                        )
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingItem(null);
                          setItemName('');
                          setItemPrice('');
                          setItemDescription('');
                          setItemCategoryId(
                            selectedCatId !== 'all'
                              ? selectedCatId
                              : categories[0]?.id ?? null,
                          );
                          setItemFoodType('veg');
                          setItemImageUrl('');
                          setItemHasAddons(false);
                          setItemAddonIds([]);
                          setItemSuggestedIds([]);
                          setItemIsRetail(false);
                          setItemWeightVariants([
                            { size: '250g', price: 0 },
                            { size: '500g', price: 0 },
                            { size: '1kg', price: 0 },
                          ]);
                          setShowItemModal(true);
                        }}
                        className="glass-btn-primary px-4 py-2 rounded-2xl font-black text-xs uppercase flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                      >
                        <Plus className="w-4 h-4 stroke-[3]" /> Add Item / Retail
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {(selectedCatId === 'all'
                        ? menuItems
                        : menuItems.filter((m) => m.category_id === selectedCatId)
                      ).map((item) => (
                        <div
                          key={item.id}
                          className="glass-card p-4 rounded-[24px] flex items-center justify-between gap-3 font-mono text-xs"
                        >
                          <div className="flex items-center gap-2.5 truncate">
                            {item.image_url ? (
                              <img
                                src={item.image_url}
                                alt={item.name_en}
                                className="w-12 h-12 rounded-xl object-cover border border-white/10 shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-xl glass flex items-center justify-center shrink-0 text-neutral-500">
                                <UtensilsCrossed className="w-5 h-5" />
                              </div>
                            )}
                            <div className="truncate">
                              <div className="flex items-center gap-1">
                                <span className="font-bold text-white truncate">
                                  {item.name_en || item.name}
                                </span>
                                {item.is_retail_item && (
                                  <span className="text-[9px] bg-amber-400/20 text-amber-300 px-1 rounded">
                                    RETAIL
                                  </span>
                                )}
                              </div>
                              <span className="text-[#D4AF37] font-bold text-xs">
                                ₹{Number(item.price ?? 0).toFixed(2)}
                              </span>
                              {item.has_addons && (
                                <span className="text-[9px] text-neutral-400 block">
                                  + {item.addon_ids?.length || 0} Add-ons
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleStock(item.id, item.is_available)
                              }
                              className={`px-2.5 py-1 rounded-xl text-[10px] font-bold uppercase border transition-colors cursor-pointer ${
                                item.is_available
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                                  : 'bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25'
                              }`}
                            >
                              {item.is_available ? 'In Stock' : 'Out'}
                            </button>
                            <button
                              aria-label="Edit"
                              type="button"
                              onClick={() => {
                                setEditingItem(item);
                                setItemName(item.name_en || item.name || '');
                                setItemPrice(String(item.price ?? ''));
                                setItemDescription(
                                  item.description_en || item.description || '',
                                );
                                setItemCategoryId(item.category_id);
                                setItemFoodType(item.food_type || 'veg');
                                setItemImageUrl(item.image_url || '');
                                setItemHasAddons(Boolean(item.has_addons));
                                setItemAddonIds(item.addon_ids || []);
                                setItemSuggestedIds(item.suggested_item_ids || []);
                                setItemIsRetail(Boolean(item.is_retail_item));
                                setItemWeightVariants(
                                  item.weight_variants?.length > 0
                                    ? item.weight_variants
                                    : [
                                        { size: '250g', price: 0 },
                                        { size: '500g', price: 0 },
                                        { size: '1kg', price: 0 },
                                      ],
                                );
                                setShowItemModal(true);
                              }}
                              className="p-1 text-neutral-300 hover:text-white cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              aria-label="Delete"
                              type="button"
                              onClick={() =>
                                void handleDeleteItem(item.id, item.name_en || item.name)
                              }
                              className="p-1 text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {menuHubTab === 'addons' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <div>
                      <h4 className="text-sm font-black text-white uppercase font-mono">
                        Add-ons Master CRUD ({addons.length})
                      </h4>
                      <p className="text-xs text-neutral-400 font-mono">
                        Add, Edit Name & Price, Toggle Floor Stock, or Delete Add-ons.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAddon(null);
                        setAddonName('');
                        setAddonPrice('');
                        setAddonCategory('ice_cream');
                        setShowAddonModal(true);
                      }}
                      className="glass-btn-primary px-4 py-2 rounded-full text-xs uppercase flex items-center gap-1.5 font-black min-h-[44px]"
                    >
                      <Plus className="w-4 h-4 stroke-[3]" /> Add New Addon
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 font-mono text-xs">
                    {addons.length === 0 ? (
                      <div className="col-span-full py-12 text-center text-neutral-400 font-mono text-xs">
                        No add-ons created yet. Click &ldquo;+ Add New Addon&rdquo; to
                        create.
                      </div>
                    ) : (
                      addons.map((a) => (
                        <div
                          key={a.id}
                          className="glass-card p-4 rounded-[22px] flex justify-between items-center gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-white text-sm block truncate">
                              {a.name}
                            </span>
                            <span className="text-[#D4AF37] font-black text-sm mt-0.5 block">
                              +₹{Number(a.price ?? 0).toFixed(2)}
                            </span>
                            <span className="text-[10px] text-neutral-500 uppercase block mt-0.5">
                              [{a.category || 'general'}]
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleToggleAddon(a.id, a.is_available)}
                              className={`px-2.5 py-1 rounded-xl text-[10px] font-bold uppercase border cursor-pointer ${
                                a.is_available
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                  : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                              }`}
                            >
                              {a.is_available ? 'Active' : 'Off'}
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit ${a.name}`}
                              onClick={() => {
                                setEditingAddon(a);
                                setAddonName(a.name || '');
                                setAddonPrice(String(a.price ?? ''));
                                setAddonCategory(a.category || 'general');
                                setShowAddonModal(true);
                              }}
                              className="glass-btn w-10 h-10 p-0 rounded-xl flex items-center justify-center text-[#D4AF37]"
                              title="Edit Name & Price"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${a.name}`}
                              onClick={() => void handleDeleteAddon(a.id, a.name)}
                              className="glass-btn w-10 h-10 p-0 rounded-xl flex items-center justify-center border-rose-500/40 text-rose-300"
                              title="Delete Addon"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {menuHubTab === 'combos' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <div>
                      <h4 className="text-sm font-black text-white uppercase font-mono">
                        Dynamic Combo Deals ({combos.length})
                      </h4>
                      <p className="text-xs text-neutral-400 font-mono">
                        Select multiple dishes to auto-sum and publish offer prices.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCombo(null);
                        setComboName('');
                        setComboDescription('');
                        setComboFoodType('veg');
                        setSelectedComboItemIds([]);
                        setComboOfferPrice('');
                        setComboImageUrl('');
                        setShowComboModal(true);
                      }}
                      className="glass-btn-primary px-4 py-2.5 rounded-2xl font-black text-xs uppercase flex items-center gap-1.5 cursor-pointer min-h-[44px]"
                    >
                      <Plus className="w-4 h-4 stroke-[3]" /> Create New Combo
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {combos.map((combo) => (
                      <div
                        key={combo.id}
                        className="glass-card p-5 rounded-[28px] space-y-2.5 font-mono text-xs"
                      >
                        {combo.image_url && (
                          <div className="h-32 rounded-2xl overflow-hidden mb-2 glass">
                            <img
                              src={combo.image_url}
                              alt={combo.name}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-bold text-white text-sm block">
                            {combo.name || combo.name_en}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Edit ${combo.name || combo.name_en}`}
                              onClick={() => {
                                setEditingCombo(combo);
                                setComboName(combo.name || combo.name_en || '');
                                setComboDescription(combo.description || '');
                                setComboFoodType(combo.food_type || 'veg');
                                setComboOfferPrice(String(combo.price ?? ''));
                                setComboImageUrl(combo.image_url || '');
                                setSelectedComboItemIds([]);
                                setShowComboModal(true);
                              }}
                              className="glass-btn w-10 h-10 p-0 rounded-xl flex items-center justify-center text-[#D4AF37]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${combo.name || combo.name_en}`}
                              onClick={() =>
                                void handleDeleteCombo(
                                  combo.id,
                                  combo.name || combo.name_en,
                                )
                              }
                              className="glass-btn w-10 h-10 p-0 rounded-xl flex items-center justify-center text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-neutral-400">
                          {combo.description || 'Includes selected dishes.'}
                        </p>

                        <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                          <span className="text-[#D4AF37] font-black text-base">
                            ₹{Number(combo.price ?? 0).toFixed(2)}
                          </span>
                          {Number(combo.original_price ?? 0) > Number(combo.price ?? 0) && (
                            <span className="line-through text-neutral-500 text-xs">
                              ₹{Number(combo.original_price).toFixed(2)}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {menuHubTab === 'promos' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <div>
                      <h4 className="text-sm font-black text-white uppercase font-mono">
                        Menu Promotion Banners ({banners.length})
                      </h4>
                      <p className="text-xs text-neutral-400 font-mono">
                        Customer QR menu page top carousel slides.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="glass-card p-5 rounded-[28px] space-y-3 font-mono text-xs">
                      <span className="font-bold text-white block uppercase">
                        Deploy New Slide
                      </span>
                      <form onSubmit={handleSaveBanner} className="space-y-3">
                        <input
                          type="text"
                          required
                          placeholder="Banner Title"
                          value={newBannerTitle}
                          onChange={(e) => setNewBannerTitle(e.target.value)}
                          className="glass-input rounded-xl px-3 py-2 text-white"
                        />

                        <input
                          type="file"
                          accept="image/*"
                          ref={bannerFileRef}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file)
                              compressAndUploadImage(file, (b64) =>
                                setNewBannerImageUrl(b64),
                              );
                          }}
                          className="hidden"
                        />

                        <button
                          type="button"
                          onClick={() => bannerFileRef.current?.click()}
                          className="glass-btn w-full py-2.5 rounded-2xl border-dashed text-neutral-200 flex items-center justify-center gap-2 text-xs min-h-[44px]"
                        >
                          <UploadCloud className="w-4 h-4 text-[#D4AF37]" />
                          <span>
                            {newBannerImageUrl
                              ? 'Change Selected PC Photo'
                              : 'Choose PC Photo (Up to 3MB)'}
                          </span>
                        </button>

                        {newBannerImageUrl && (
                          <div className="h-24 rounded-xl overflow-hidden border border-white/10">
                            <img
                              src={newBannerImageUrl}
                              alt="Preview"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={loading}
                          className="glass-btn-primary w-full py-2.5 rounded-full uppercase text-xs font-black min-h-[44px]"
                        >
                          Publish Slide
                        </button>
                      </form>
                    </div>

                    <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {banners.map((b) => (
                        <div
                          key={b.id}
                          className="glass-card p-4 rounded-[24px] space-y-2 font-mono text-xs"
                        >
                          <div className="h-32 rounded-2xl overflow-hidden glass">
                            <img
                              src={b.image_url}
                              alt={b.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="font-bold text-white truncate">{b.title}</span>
                            <button
                              aria-label="Delete"
                              type="button"
                              onClick={() => void handleDeleteBanner(b.id)}
                              className="text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>

        {/* ADMIN PASSWORD MODAL */}
        <AnimatePresence>
          {isAdminPassModalOpen && (
            <motion.div
              key="admin-pass-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setIsAdminPassModalOpen(false)}
              className="glass-overlay fixed inset-0 z-[75] flex items-center justify-center p-4 font-mono"
            >
              <motion.div
                initial={{ scale: 0.94, opacity: 0, y: 10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.94, opacity: 0, y: 8 }}
                transition={butterSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-full max-w-md rounded-[28px] p-6 space-y-4 text-xs will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white uppercase">
                        Admin Password Update
                      </h3>
                      <span className="text-[10px] text-neutral-400">
                        Admin login password మార్చండి
                      </span>
                    </div>
                  </div>

                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setIsAdminPassModalOpen(false)}
                    className="glass-btn w-9 h-9 p-0 rounded-full flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {adminPassError && (
                  <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs font-bold">
                    {adminPassError}
                  </div>
                )}

                <form onSubmit={handleSaveAdminPassword} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-neutral-300 font-bold block mb-1">
                        Current ID *
                      </label>
                      <input
                        type="text"
                        required
                        value={adminCurrentId}
                        onChange={(e) => setAdminCurrentId(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-neutral-300 font-bold block mb-1">
                        New ID *
                      </label>
                      <input
                        type="text"
                        required
                        value={adminNewId}
                        onChange={(e) => setAdminNewId(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-neutral-300 font-bold block mb-1">
                      Current Password *
                    </label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-[#D4AF37] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showAdminPass ? 'text' : 'password'}
                        required
                        value={adminCurrentPassword}
                        onChange={(e) => setAdminCurrentPassword(e.target.value)}
                        placeholder="Enter current password"
                        className="glass-input rounded-xl pl-9 pr-9 py-2 text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPass((p) => !p)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                      >
                        {showAdminPass ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-neutral-300 font-bold block mb-1">
                        New Password *
                      </label>
                      <input
                        type={showAdminPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={adminNewPassword}
                        onChange={(e) => setAdminNewPassword(e.target.value)}
                        placeholder="New password"
                        className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-neutral-300 font-bold block mb-1">
                        Confirm Password *
                      </label>
                      <input
                        type={showAdminPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={adminConfirmPassword}
                        onChange={(e) => setAdminConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl glass-btn-primary font-black uppercase text-xs cursor-pointer mt-2 min-h-[44px] disabled:opacity-50"
                  >
                    {loading ? 'Updating...' : 'Save Admin Password'}
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* WAITERS LIST MODAL (1 TO N: NAME, PASSWORD, NUMBER ONLY) */}
        <AnimatePresence>
          {isWaitersModalOpen && (
            <motion.div
              key="waiters-list-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setIsWaitersModalOpen(false)}
              className="glass-overlay fixed inset-0 z-[75] flex items-center justify-center p-4 font-mono"
            >
              <motion.div
                initial={{ scale: 0.94, opacity: 0, y: 10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.94, opacity: 0, y: 8 }}
                transition={butterSpring}
                onClick={(e) => e.stopPropagation()}
                className="glass-modal w-full max-w-lg rounded-[28px] p-6 space-y-4 text-xs max-h-[90dvh] overflow-y-auto custom-gold-scrollbar will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white uppercase">
                        Waiters ({waitersList.length})
                      </h3>
                      <span className="text-[10px] text-neutral-400">
                        1 to N waiters — Name, Password & Number
                      </span>
                    </div>
                  </div>

                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setIsWaitersModalOpen(false)}
                    className="glass-btn w-9 h-9 p-0 rounded-full flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {waiterError && (
                  <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs font-bold">
                    {waiterError}
                  </div>
                )}

                <form
                  onSubmit={handleAddOrUpdateWaiter}
                  className="glass-card p-4 rounded-2xl space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-[#D4AF37] uppercase">
                      {editingWaiterId ? 'Edit Waiter' : `Add Waiter #${waitersList.length + 1}`}
                    </span>
                    {editingWaiterId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingWaiterId(null);
                          setWaiterFormName('');
                          if (waiterPasswordRef.current) waiterPasswordRef.current.value = '';
                          setWaiterFormNumber('');
                        }}
                        className="text-[10px] text-neutral-400 hover:text-white cursor-pointer"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-neutral-300 font-bold block mb-1">
                        Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={waiterFormName}
                        onChange={(e) => setWaiterFormName(e.target.value)}
                        placeholder="Waiter name"
                        className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                      />
                    </div>

                    <div>
                      <label className="text-neutral-300 font-bold block mb-1">
                        Password *
                      </label>
                      <input
                        type="password"
                        ref={waiterPasswordRef}
                        required={!editingWaiterId}
                        minLength={6}
                        placeholder={editingWaiterId ? 'Leave blank to keep' : 'Password'}
                        className="glass-input rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div>
                      <label className="text-neutral-300 font-bold block mb-1">
                        Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={waiterFormNumber}
                        onChange={(e) => setWaiterFormNumber(e.target.value)}
                        placeholder="Phone / number"
                        className="glass-input rounded-xl px-3 py-2 text-[#D4AF37] font-bold"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl glass-btn-primary font-black uppercase text-xs cursor-pointer flex items-center justify-center gap-1.5 min-h-[44px] disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4 stroke-[2.5]" />
                    <span>
                      {loading
                        ? 'Saving...'
                        : editingWaiterId
                          ? 'Update Waiter'
                          : 'Add Waiter'}
                    </span>
                  </button>
                </form>

                <div className="space-y-2 max-h-60 overflow-y-auto custom-gold-scrollbar pr-1">
                  {waitersList.length === 0 ? (
                    <div className="py-6 text-center text-neutral-400 text-xs">
                      No waiters added yet. Add Waiter #1 above.
                    </div>
                  ) : (
                    waitersList.map((w, index) => {
                      const keyStr = String(w.id);
                      return (
                        <div
                          key={keyStr}
                          className="glass-card p-3.5 rounded-2xl flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-[#D4AF37]/20 text-[#D4AF37] font-black text-[10px]">
                                #{index + 1}
                              </span>
                              <span className="font-bold text-white text-sm truncate">
                                {w.name}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-neutral-300">
                              <span className="inline-flex items-center gap-1 text-[#FCF6BA]">
                                <Phone className="w-3 h-3 text-[#D4AF37]" />
                                {w.phone || '-'}
                              </span>

                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              aria-label={`Edit ${w.name}`}
                              type="button"
                              onClick={() => {
                                setEditingWaiterId(w.id);
                                setWaiterFormName(w.name);
                                setWaiterFormNumber(w.phone);
                                if (waiterPasswordRef.current) waiterPasswordRef.current.value = '';
                              }}
                              className="glass-btn w-10 h-10 p-0 rounded-xl flex items-center justify-center text-[#D4AF37] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              aria-label={`Delete ${w.name}`}
                              type="button"
                              onClick={() => void handleDeleteWaiter(w)}
                              className="glass-btn w-10 h-10 p-0 rounded-xl flex items-center justify-center border-rose-500/40 text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* UNIFIED VAMC POS MODAL */}
        <AnimatePresence>
          {showVaMCModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4 font-mono">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-4xl p-6 flex flex-col max-h-[92dvh] overflow-y-auto md:overflow-hidden will-change-transform"
              >
                <div className="flex flex-col gap-3 border-b border-white/10 pb-3">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-2xl bg-[#D4AF37]/20 border border-[#D4AF37] flex items-center justify-center text-[#D4AF37] shadow-lg">
                        <Calculator className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-black text-white uppercase tracking-wider">
                          VaMC Multi-Customer POS (C+)
                        </h2>
                        <span className="text-[10px] text-neutral-400">
                          Tap item to +1 quantity. Unified billing for General, Ice Cream & Dry
                          Fruits.
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowVaMCCrudModal(true)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 text-black font-black text-xs uppercase cursor-pointer hover:bg-amber-300 transition-colors"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Manage Menu Items</span>
                      </button>

                      <button
                        aria-label="Close"
                        type="button"
                        onClick={() => setShowVaMCModal(false)}
                        className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 hover:text-rose-400 text-neutral-400 cursor-pointer transition-colors"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto custom-gold-scrollbar pt-1">
                    {vamcTabs.map((tab) => {
                      const isActive = tab.id === activeVamcTabId;
                      return (
                        <div
                          key={tab.id}
                          onClick={() => setActiveVamcTabId(tab.id)}
                          className={`flex items-center gap-2 px-4 py-2 rounded-t-xl border-t border-x cursor-pointer transition-colors select-none ${
                            isActive
                              ? 'glass-card border-[#D4AF37] text-white font-black shadow-lg'
                              : 'glass border-white/10 text-neutral-400 hover:text-white'
                          }`}
                        >
                          <span>
                            {tab.name} (
                            {tab.cart.reduce(
                              (s: number, i: any) => s + Number(i.quantity ?? 0),
                              0,
                            )}
                            )
                          </span>
                          {vamcTabs.length > 1 && (
                            <button
                              aria-label="Close"
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextTabs = vamcTabs.filter((t) => t.id !== tab.id);
                                setVamcTabs(nextTabs);
                                if (isActive) setActiveVamcTabId(nextTabs[0].id);
                              }}
                              className="p-0.5 hover:text-rose-400 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        vamcTabCounter.current += 1;
                        const nextId = `C${vamcTabCounter.current}`;
                        setVamcTabs([
                          ...vamcTabs,
                          {
                            id: nextId,
                            name: `Customer ${nextId}`,
                            cart: [],
                            customerName: '',
                            customerPhone: '',
                            paymentMode: 'cash',
                            customerHanded: '',
                          },
                        ]);
                        setActiveVamcTabId(nextId);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#D4AF37]/20 border border-[#D4AF37] text-[#FCF6BA] font-black text-xs hover:bg-[#D4AF37]/30 cursor-pointer flex items-center gap-1 shrink-0 transition-colors ml-2"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[3]" />
                      <span>C+</span>
                    </button>
                  </div>
                </div>

                {(() => {
                  const currentTab =
                    vamcTabs.find((t) => t.id === activeVamcTabId) || vamcTabs[0];
                  const updateCurrentTab = (updates: any) =>
                    setVamcTabs((prev) =>
                      prev.map((t) => (t.id === currentTab.id ? { ...t, ...updates } : t)),
                    );
                  const tabCart: any[] = currentTab.cart;
                  const cartTotal = tabCart.reduce(
                    (s, i) => s + Number(i.cartPrice ?? 0) * Number(i.quantity ?? 0),
                    0,
                  );

                  let displayItems: any[] = [];
                  if (posCategory === 'main') displayItems = vamcCounterItems;
                  if (posCategory === 'ice_cream') displayItems = iceItems;
                  if (posCategory === 'df') displayItems = dfItems;

                  displayItems = displayItems.filter((m) =>
                    (m.name || '').toLowerCase().includes(vamcSearch.toLowerCase()),
                  );

                  return (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 mt-4 overflow-hidden flex-1 relative">
                      <div className="md:col-span-7 flex flex-col space-y-3 overflow-hidden z-10">
                        <div className="relative">
                          <Search className="w-4 h-4 text-[#D4AF37] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search items..."
                            value={vamcSearch}
                            onChange={(e) => setVamcSearch(e.target.value)}
                            className="w-full glass-input rounded-2xl pl-10 pr-4 py-2.5 text-xs text-white outline-none transition-colors"
                          />
                        </div>

                        <div className="flex gap-2 overflow-x-auto custom-gold-scrollbar pb-1">
                          <button
                            type="button"
                            onClick={() => setPosCategory('main')}
                            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-colors border ${
                              posCategory === 'main'
                                ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#FCF6BA]'
                                : 'bg-white/[0.02] border-white/10 text-neutral-400 hover:border-[#D4AF37]/50'
                            }`}
                          >
                            🛒 General
                          </button>
                          <button
                            type="button"
                            onClick={() => setPosCategory('ice_cream')}
                            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-colors border ${
                              posCategory === 'ice_cream'
                                ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#FCF6BA]'
                                : 'bg-white/[0.02] border-white/10 text-neutral-400 hover:border-[#D4AF37]/50'
                            }`}
                          >
                            🍦 Ice Creams
                          </button>
                          <button
                            type="button"
                            onClick={() => setPosCategory('df')}
                            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-colors border ${
                              posCategory === 'df'
                                ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#FCF6BA]'
                                : 'bg-white/[0.02] border-white/10 text-neutral-400 hover:border-[#D4AF37]/50'
                            }`}
                          >
                            🥜 Dry Fruits
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 overflow-y-auto custom-gold-scrollbar pr-1 flex-1">
                          {displayItems.map((item) => {
                            const itemPrice =
                              posCategory === 'main' ? item.price : item.selling_price;
                            const inCartItem = tabCart.find(
                              (ci) => ci.id === item.id && ci.itemType === posCategory,
                            );
                            const isSelected = Boolean(inCartItem);

                            return (
                              <motion.div
                                key={item.id}
                                whileTap={{ scale: 0.96 }}
                                transition={butterSpring}
                                onClick={() => {
                                  const newCart = inCartItem
                                    ? tabCart.map((ci) =>
                                        ci.id === item.id && ci.itemType === posCategory
                                          ? { ...ci, quantity: ci.quantity + 1 }
                                          : ci,
                                      )
                                    : [
                                        ...tabCart,
                                        {
                                          ...item,
                                          quantity: 1,
                                          cartPrice: itemPrice,
                                          itemType: posCategory,
                                        },
                                      ];
                                  updateCurrentTab({ cart: newCart });
                                }}
                                className={`p-3 rounded-2xl border cursor-pointer transition-colors flex flex-col justify-between select-none will-change-transform ${
                                  isSelected
                                    ? 'bg-[#D4AF37]/20 border-[#D4AF37] ring-1 ring-[#D4AF37] shadow-[0_0_16px_rgba(212,175,55,0.25)]'
                                    : 'glass-card hover:border-[#D4AF37]/50'
                                }`}
                              >
                                <div>
                                  <div className="flex justify-between items-center gap-1">
                                    <span className="text-xs font-bold text-white block line-clamp-1">
                                      {item.name}
                                    </span>
                                    {isSelected && (
                                      <span className="px-2 py-0.5 rounded-md bg-[#D4AF37] text-black font-black text-[10px] shrink-0 shadow-sm">
                                        {inCartItem.quantity}x
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] font-black text-[#D4AF37] block mt-1.5">
                                    ₹{Number(itemPrice ?? 0).toFixed(2)}
                                  </span>
                                  {posCategory !== 'main' && (
                                    <span
                                      className={`text-[9px] font-bold block mt-0.5 ${
                                        Number(item.stock_quantity ?? 0) > 0
                                          ? 'text-emerald-400/80'
                                          : 'text-rose-400/80'
                                      }`}
                                    >
                                      Stock: {item.stock_quantity ?? 0}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center justify-end mt-2">
                                  <span
                                    className={`text-[9px] font-bold uppercase ${
                                      isSelected ? 'text-[#FCF6BA]' : 'text-neutral-500'
                                    }`}
                                  >
                                    {isSelected ? '✓ +1 More' : '+1 Add'}
                                  </span>
                                </div>
                              </motion.div>
                            );
                          })}
                          {displayItems.length === 0 && (
                            <div className="col-span-full py-6 text-center text-neutral-500 text-xs">
                              No items found in this category.
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="md:col-span-5 glass-card rounded-3xl p-5 flex flex-col justify-between space-y-4 relative overflow-hidden z-10 shadow-lg">
                        <div className="relative z-10 flex flex-col h-full">
                          <div>
                            <div className="flex justify-between items-center border-b border-white/10 pb-2.5 mb-3">
                              <h3 className="text-xs font-black text-[#FCF6BA] uppercase flex items-center gap-1.5 tracking-wide">
                                <Receipt className="w-4 h-4" /> Bill Cart ({currentTab.name})
                              </h3>
                              <span className="text-[10px] text-neutral-400 font-bold bg-white/5 px-2 py-0.5 rounded-md">
                                {tabCart.length} Items
                              </span>
                            </div>

                            <div className="space-y-2.5 max-h-40 overflow-y-auto custom-gold-scrollbar pr-1">
                              {tabCart.length === 0 ? (
                                <div className="text-center py-6 text-neutral-500 text-xs font-bold">
                                  No items selected. Tap blocks on left.
                                </div>
                              ) : (
                                tabCart.map((ci, idx) => (
                                  <div
                                    key={`${ci.itemType}-${ci.id}`}
                                    className="flex justify-between items-center text-xs border-b border-white/5 pb-2.5"
                                  >
                                    <div className="truncate pr-2">
                                      <span className="text-white font-bold block truncate">
                                        {ci.name}
                                        <span className="text-[8px] uppercase ml-1 px-1 rounded bg-white/10 text-neutral-400">
                                          {ci.itemType === 'main'
                                            ? 'GEN'
                                            : ci.itemType === 'ice_cream'
                                              ? 'ICE'
                                              : 'DF'}
                                        </span>
                                      </span>
                                      <span className="text-[10px] text-[#D4AF37] font-black tracking-wide">
                                        ₹{Number(ci.cartPrice ?? 0).toFixed(2)} x{' '}
                                        {ci.quantity}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0 bg-white/5 rounded-lg p-1 border border-white/10">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const newCart = tabCart
                                            .map((item, i) =>
                                              i === idx
                                                ? { ...item, quantity: item.quantity - 1 }
                                                : item,
                                            )
                                            .filter((item) => item.quantity > 0);
                                          updateCurrentTab({ cart: newCart });
                                        }}
                                        className="p-1 rounded hover:bg-white/10 text-white cursor-pointer transition-colors"
                                      >
                                        <Minus className="w-3 h-3" />
                                      </button>
                                      <span className="px-1 text-white font-black w-4 text-center">
                                        {ci.quantity}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const newCart = tabCart.map((item, i) =>
                                            i === idx
                                              ? { ...item, quantity: item.quantity + 1 }
                                              : item,
                                          );
                                          updateCurrentTab({ cart: newCart });
                                        }}
                                        className="p-1 rounded hover:bg-white/10 text-white cursor-pointer transition-colors"
                                      >
                                        <Plus className="w-3 h-3" />
                                      </button>
                                    </div>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>

                          <div className="space-y-3 mt-auto pt-4 text-xs">
                            <input
                              type="text"
                              placeholder="Customer Name (Optional)"
                              value={currentTab.customerName}
                              onChange={(e) =>
                                updateCurrentTab({ customerName: e.target.value })
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-white transition-colors"
                            />
                            <input
                              type="tel"
                              maxLength={10}
                              placeholder="Phone Number (Optional)"
                              value={currentTab.customerPhone}
                              onChange={(e) =>
                                updateCurrentTab({
                                  customerPhone: e.target.value.replace(/\D/g, ''),
                                })
                              }
                              className="glass-input rounded-xl px-3.5 py-2.5 text-white font-mono transition-colors"
                            />

                            <div className="grid grid-cols-2 gap-2.5 pt-2">
                              <button
                                type="button"
                                onClick={() => updateCurrentTab({ paymentMode: 'cash' })}
                                className={`py-2.5 rounded-xl text-xs font-black uppercase flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                                  currentTab.paymentMode === 'cash'
                                    ? 'bg-amber-400 text-black border-transparent shadow-md'
                                    : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                                }`}
                              >
                                <Banknote className="w-4 h-4" /> Cash
                              </button>
                              <button
                                type="button"
                                onClick={() => updateCurrentTab({ paymentMode: 'upi' })}
                                className={`py-2.5 rounded-xl text-xs font-black uppercase flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                                  currentTab.paymentMode === 'upi'
                                    ? 'bg-emerald-400 text-black border-transparent shadow-md'
                                    : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                                }`}
                              >
                                <Smartphone className="w-4 h-4" /> PhonePe / Paid
                              </button>
                            </div>

                            {currentTab.paymentMode === 'cash' && (
                              <div className="p-3.5 rounded-xl bg-black/40 border border-amber-400/30 space-y-2.5 mt-2 shadow-inner">
                                <div className="relative">
                                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-amber-500 font-bold">
                                    ₹
                                  </span>
                                  <input
                                    type="number"
                                    onWheel={(e) =>
                                      (e.target as HTMLInputElement).blur()
                                    }
                                    placeholder="Customer Handed Cash"
                                    value={currentTab.customerHanded}
                                    onChange={(e) =>
                                      updateCurrentTab({ customerHanded: e.target.value })
                                    }
                                    className="w-full bg-transparent rounded-lg pl-7 pr-3 py-1.5 text-white font-bold outline-none border-b border-white/10 focus:border-amber-400 transition-colors"
                                  />
                                </div>
                                <div className="flex gap-1.5">
                                  {[100, 200, 500].map((amt) => (
                                    <button
                                      key={amt}
                                      type="button"
                                      onClick={() =>
                                        updateCurrentTab({
                                          customerHanded: String(amt),
                                        })
                                      }
                                      className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-amber-200 text-[10px] font-bold cursor-pointer"
                                    >
                                      ₹{amt}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateCurrentTab({
                                        customerHanded: String(cartTotal),
                                      })
                                    }
                                    className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-neutral-300 text-[10px] cursor-pointer"
                                  >
                                    Exact
                                  </button>
                                </div>
                                <div className="flex justify-between items-center text-[11px] pt-1 px-1">
                                  <span className="text-neutral-400 font-bold">
                                    Change to return:
                                  </span>
                                  <span className="text-emerald-400 font-black text-sm">
                                    ₹
                                    {(parseFloat(currentTab.customerHanded) || 0) >=
                                    cartTotal
                                      ? (
                                          (parseFloat(currentTab.customerHanded) || 0) -
                                          cartTotal
                                        ).toFixed(2)
                                      : '0.00'}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="pt-4 mt-4 border-t border-white/10 space-y-3">
                            <div className="flex justify-between items-center text-sm font-black text-white px-1">
                              <span>Total Bill:</span>
                              <span className="text-[#D4AF37] text-xl tracking-wide">
                                ₹{cartTotal.toFixed(2)}
                              </span>
                            </div>

                            <button
                              type="button"
                              disabled={loading || tabCart.length === 0}
                              onClick={async () => {
                                if (loading || tabCart.length === 0) return;
                                const total = cartTotal;
                                const cartSnapshot = [...tabCart];
                                const tabSnapshot = { ...currentTab };

                                setIceItems((prev) =>
                                  prev.map((i) => {
                                    const sold = cartSnapshot.find(
                                      (c) => c.itemType === 'ice_cream' && c.id === i.id,
                                    );
                                    return sold
                                      ? {
                                          ...i,
                                          stock_quantity: Math.max(
                                            0,
                                            Number(i.stock_quantity ?? 0) -
                                              Number(sold.quantity ?? 0),
                                          ),
                                        }
                                      : i;
                                  }),
                                );
                                setDfItems((prev) =>
                                  prev.map((d) => {
                                    const sold = cartSnapshot.find(
                                      (c) => c.itemType === 'df' && c.id === d.id,
                                    );
                                    return sold
                                      ? {
                                          ...d,
                                          stock_quantity: Math.max(
                                            0,
                                            Number(d.stock_quantity ?? 0) -
                                              Number(sold.quantity ?? 0),
                                          ),
                                        }
                                      : d;
                                  }),
                                );

                                setLoading(true);
                                try {
                                  const saleRes = await fetch('/api/counter-sale', {
                                    method: 'POST',
                                    credentials: 'same-origin',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                      payment_mode: tabSnapshot.paymentMode,
                                      customer_name:
                                        tabSnapshot.customerName.trim() ||
                                        `${tabSnapshot.name} Counter`,
                                      customer_phone:
                                        tabSnapshot.customerPhone.trim() || '0000000000',
                                      items: cartSnapshot.map((ci) => ({
                                        name: ci.name,
                                        quantity: ci.quantity,
                                        unit_price: ci.cartPrice,
                                        cooking_notes: `VaMC Counter Item: ${ci.name}`,
                                        source_table:
                                          ci.itemType === 'ice_cream'
                                            ? 'ice_cream_menu_items'
                                            : ci.itemType === 'df'
                                              ? 'df_menu_items'
                                              : 'vamc_menu_items',
                                        source_item_id: ci.id,
                                      })),
                                    }),
                                  });
                                  const saleJson = await saleRes.json().catch(() => ({}));
                                  if (!saleRes.ok || !saleJson?.success) {
                                    throw new Error(saleJson?.error || 'Counter sale failed.');
                                  }

                                  showToast(
                                    `Sale Complete! ₹${total.toFixed(2)} (${tabSnapshot.paymentMode.toUpperCase()})`,
                                  );

                                  setVamcTabs((prevTabs) => {
                                    const nextTabs = prevTabs.filter(
                                      (t) => t.id !== tabSnapshot.id,
                                    );
                                    if (nextTabs.length === 0) {
                                      vamcTabCounter.current += 1;
                                      const freshId = `C${vamcTabCounter.current}`;
                                      setActiveVamcTabId(freshId);
                                      return [
                                        {
                                          id: freshId,
                                          name: `Customer ${freshId}`,
                                          cart: [],
                                          customerName: '',
                                          customerPhone: '',
                                          paymentMode: 'cash',
                                          customerHanded: '',
                                        },
                                      ];
                                    }
                                    setActiveVamcTabId(nextTabs[0].id);
                                    return nextTabs;
                                  });

                                  void loadLiveOrdersAndSessions(
                                    selectedDateRef.current,
                                  );
                                } catch (err: any) {
                                  void loadCounterAndInventoryData();
                                  showToast('Error: ' + err.message);
                                } finally {
                                  setLoading(false);
                                }
                              }}
                              className="w-full py-3.5 rounded-xl glass-btn-primary font-black uppercase text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]"
                            >
                              {loading
                                ? 'Processing...'
                                : `Complete Sale (${currentTab.name})`}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* UNIFIED CRUD MODAL */}
        <AnimatePresence>
          {showVaMCCrudModal && (
            <div className="glass-overlay fixed inset-0 z-[60] flex items-center justify-center p-4 font-mono">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-3xl p-4 sm:p-6 flex flex-col max-h-[88dvh] overflow-y-auto md:overflow-hidden custom-gold-scrollbar will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3 mb-3">
                  <h3 className="text-sm font-black text-white uppercase flex items-center gap-2">
                    <Settings className="w-4 h-4 text-[#D4AF37]" /> Manage Menu Items
                  </h3>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowVaMCCrudModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex gap-2 border-b border-white/10 pb-3 overflow-x-auto custom-gold-scrollbar">
                  <button
                    type="button"
                    onClick={() => {
                      setCrudCategory('main');
                      setEditingCrudItem(null);
                      setCrudItemName('');
                      setCrudItemPrice('');
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-colors border ${
                      crudCategory === 'main'
                        ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#FCF6BA]'
                        : 'bg-white/[0.02] border-white/10 text-neutral-400 hover:border-[#D4AF37]/50'
                    }`}
                  >
                    General Items
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCrudCategory('ice_cream');
                      setEditingCrudItem(null);
                      setCrudItemName('');
                      setCrudItemPrice('');
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-colors border ${
                      crudCategory === 'ice_cream'
                        ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#FCF6BA]'
                        : 'bg-white/[0.02] border-white/10 text-neutral-400 hover:border-[#D4AF37]/50'
                    }`}
                  >
                    Ice Creams
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCrudCategory('df');
                      setEditingCrudItem(null);
                      setCrudItemName('');
                      setCrudItemPrice('');
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-colors border ${
                      crudCategory === 'df'
                        ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#FCF6BA]'
                        : 'bg-white/[0.02] border-white/10 text-neutral-400 hover:border-[#D4AF37]/50'
                    }`}
                  >
                    Dry Fruits
                  </button>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const cleanName = crudItemName.trim();
                    const pr = parseFloat(crudItemPrice);
                    if (!cleanName || isNaN(pr) || pr <= 0) {
                      return showToast('Enter a valid name and price.');
                    }

                    setLoading(true);
                    try {
                      await postAdminAction({
                        action: 'save_counter_item',
                        category: crudCategory === 'main' ? 'vamc' : crudCategory,
                        id: editingCrudItem?.id ?? null,
                        name: cleanName,
                        price: pr,
                      });

                      setCrudItemName('');
                      setCrudItemPrice('');
                      setEditingCrudItem(null);
                      void loadCounterAndInventoryData();
                    } catch (err: any) {
                      showToast('Error: ' + err.message);
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="space-y-3 py-3 border-b border-white/10"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <label className="text-[10px] text-neutral-400 block mb-1 font-bold">
                        Item Name
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Item Name"
                        value={crudItemName}
                        onChange={(e) => setCrudItemName(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2 text-white text-xs transition-colors"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="text-[10px] text-neutral-400 block mb-1 font-bold">
                        Price ₹
                      </label>
                      <input
                        type="number"
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        required
                        min="1"
                        step="0.01"
                        placeholder="₹ Price"
                        value={crudItemPrice}
                        onChange={(e) => setCrudItemPrice(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2 text-[#D4AF37] text-xs font-bold transition-colors"
                      />
                    </div>

                    <div className="sm:col-span-4 flex items-end">
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2 min-h-[44px] rounded-xl glass-btn-primary font-black uppercase text-xs cursor-pointer"
                      >
                        {editingCrudItem ? 'Update' : '+ Add Item'}
                      </button>
                    </div>
                  </div>
                </form>

                <div className="relative mt-3">
                  <Search className="w-4 h-4 text-[#D4AF37] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search in list..."
                    value={vamcCrudSearch}
                    onChange={(e) => setVamcCrudSearch(e.target.value)}
                    className="w-full glass-input rounded-xl pl-9 pr-3 py-2 text-xs text-white outline-none transition-colors"
                  />
                </div>

                <div className="space-y-2 overflow-y-auto custom-gold-scrollbar pr-1 flex-1 mt-3">
                  {(() => {
                    let listData: any[] = [];
                    if (crudCategory === 'main') listData = vamcCounterItems;
                    if (crudCategory === 'ice_cream') listData = iceItems;
                    if (crudCategory === 'df') listData = dfItems;

                    listData = listData.filter((item) =>
                      (item.name || '').toLowerCase().includes(vamcCrudSearch.toLowerCase()),
                    );

                    if (listData.length === 0)
                      return (
                        <div className="text-center py-8 text-neutral-500 text-xs">
                          No items found.
                        </div>
                      );

                    return listData.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-2xl glass-card flex justify-between items-center text-xs hover:border-[#D4AF37]/50 transition-colors"
                      >
                        <div>
                          <span className="font-bold text-white block">{item.name}</span>
                          {crudCategory === 'main' ? (
                            <span className="text-[#D4AF37] font-black">
                              ₹{Number(item.price ?? 0).toFixed(2)}
                            </span>
                          ) : (
                            <div className="flex gap-2 text-[10px] mt-1 items-center">
                              <span className="text-[#D4AF37] font-black">
                                ₹{Number(item.selling_price ?? 0).toFixed(2)}
                              </span>
                              <span
                                className={`font-bold ml-2 px-1.5 rounded ${
                                  Number(item.stock_quantity ?? 0) > 0
                                    ? 'bg-emerald-900/30 text-emerald-400'
                                    : 'bg-rose-900/30 text-rose-400'
                                }`}
                              >
                                Stock: {item.stock_quantity ?? 0}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="flex gap-1.5 items-center">
                          {crudCategory !== 'main' && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedInvItem(item);
                                setPurchaseType(crudCategory);
                                setPurchaseQty('');
                                setPurchaseInvestment('');
                                setShowPurchaseModal(true);
                              }}
                              className="glass-btn min-h-[44px] px-3 py-1.5 rounded-xl text-xs"
                            >
                              + Stock
                            </button>
                          )}
                          <button
                            aria-label="Edit"
                            type="button"
                            onClick={() => {
                              setEditingCrudItem(item);
                              setCrudItemName(item.name);
                              if (crudCategory === 'main')
                                setCrudItemPrice(String(item.price ?? ''));
                              else {
                                setCrudItemPrice(String(item.selling_price ?? ''));
                              }
                            }}
                            className="p-1.5 rounded-lg bg-white/5 text-[#D4AF37] hover:bg-white/10 cursor-pointer transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            aria-label="Delete"
                            type="button"
                            disabled={loading}
                            onClick={async () => {
                              if (!confirm(`"${item.name}" - delete?`)) return;
                              try {
                                setLoading(true);
                                await postAdminAction({
                                  action: 'delete_counter_item',
                                  category: crudCategory === 'main' ? 'vamc' : crudCategory,
                                  id: item.id,
                                });
                                await loadCounterAndInventoryData();
                              } catch (err: any) {
                                showToast('Delete error: ' + err.message);
                              } finally {
                                setLoading(false);
                              }
                            }}
                            className="p-1.5 rounded-lg bg-rose-950/40 text-rose-300 hover:bg-rose-900/60 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* INVENTORY PURCHASE MODAL */}
        <AnimatePresence>
          {showPurchaseModal && selectedInvItem && (
            <div className="glass-overlay fixed inset-0 z-[70] flex items-center justify-center p-4 font-mono">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-sm p-6 flex flex-col will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3 mb-4">
                  <div>
                    <h3 className="text-sm font-black text-white uppercase">Add Bulk Stock</h3>
                    <span className="text-[10px] text-[#D4AF37] block font-bold tracking-wide">
                      {selectedInvItem.name}
                    </span>
                  </div>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowPurchaseModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const qty = purchaseType === 'df' ? parseFloat(purchaseQty) : parseInt(purchaseQty, 10);
                    if (isNaN(qty) || qty <= 0) return showToast('Invalid entry');

                    const enteredInv = Number(purchaseInvestment);
                    if (purchaseInvestment.trim() === '' && selectedInvItem.cost_price == null)
                      return showToast('Enter the total investment amount.');
                    const cost =
                      Number.isFinite(enteredInv) && enteredInv >= 0 && purchaseInvestment.trim() !== ''
                        ? enteredInv
                        : qty * Number(selectedInvItem.cost_price);

                    setLoading(true);
                    try {
                      await postAdminAction({
                        action: 'add_bulk_stock',
                        kind: purchaseType,
                        item_id: selectedInvItem.id,
                        quantity: qty,
                        total_investment: cost,
                      });

                      setShowPurchaseModal(false);
                      setPurchaseInvestment('');
                      void loadCounterAndInventoryData();
                    } catch (err: any) {
                      showToast('Error: ' + err.message);
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="text-[10px] text-neutral-400 font-bold block mb-1">
                      Quantity Adding (e.g. 50 items)
                    </label>
                    <input
                      type="number"
                      onWheel={(e) => (e.target as HTMLInputElement).blur()}
                      required
                      min={purchaseType === 'df' ? '0.001' : '1'}
                      step={purchaseType === 'df' ? '0.001' : '1'}
                      value={purchaseQty}
                      onChange={(e) => {
                        setPurchaseQty(e.target.value);
                      }}
                      className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-neutral-400 font-bold block mb-1">
                      Total Purchase Cost ₹ (optional)
                    </label>
                    <input
                      type="number"
                      onWheel={(e) => (e.target as HTMLInputElement).blur()}
                      min="0"
                      step="0.01"
                      placeholder="Auto from unit cost if blank"
                      value={purchaseInvestment}
                      onChange={(e) => setPurchaseInvestment(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl glass-btn-primary font-black uppercase text-xs cursor-pointer mt-2 min-h-[44px]"
                  >
                    Confirm & Update Stock
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Add-on Master CRUD Modal */}
        <AnimatePresence>
          {showAddonModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-sm p-6 space-y-4 font-mono text-xs will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <span className="text-sm font-black text-white uppercase">
                    {editingAddon ? 'Edit Add-on' : 'Create New Add-on'}
                  </span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowAddonModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveAddon} className="space-y-3.5">
                  <div>
                    <label className="text-neutral-400 block mb-1">Add-on Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Vanilla Ice Cream Scoop"
                      value={addonName}
                      onChange={(e) => setAddonName(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-neutral-400 block mb-1">Price (₹) *</label>
                      <input
                        type="number"
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        required
                        min="0"
                        step="0.01"
                        placeholder="e.g. 30"
                        value={addonPrice}
                        onChange={(e) => setAddonPrice(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                      />
                    </div>

                    <div>
                      <label className="text-neutral-400 block mb-1">Group Tag</label>
                      <select
                        value={addonCategory}
                        onChange={(e) => setAddonCategory(e.target.value as any)}
                        className="glass-input rounded-xl px-3 py-2 text-white"
                      >
                        <option value="ice_cream">Ice Cream</option>
                        <option value="nuts">Dry Fruits</option>
                        <option value="dips">Dips & Sauces</option>
                        <option value="toppings">Toppings</option>
                        <option value="general">General</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl glass-btn-primary font-black uppercase text-xs mt-2 cursor-pointer min-h-[44px]"
                  >
                    {loading
                      ? 'Saving...'
                      : editingAddon
                        ? 'Update Add-on'
                        : 'Save Add-on'}
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Menu Item Modal */}
        <AnimatePresence>
          {showItemModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-lg p-6 space-y-4 font-mono text-xs max-h-[92dvh] overflow-y-auto custom-gold-scrollbar will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <span className="text-sm font-black text-white uppercase">
                    {editingItem ? 'Edit Dish / Product' : 'Add Dish / Product'}
                  </span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowItemModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveItem} className="space-y-3.5">
                  <div>
                    <label className="text-neutral-400 block mb-1">
                      Item / Product Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Pomegranate Juice or Afghani Anjeer"
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-neutral-400 block mb-1">Base Price (₹) *</label>
                      <input
                        type="number"
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        required
                        min="1"
                        step="0.01"
                        value={itemPrice}
                        onChange={(e) => setItemPrice(e.target.value)}
                        className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                      />
                    </div>

                    <div>
                      <label className="text-neutral-400 block mb-1">
                        Food / Item Type
                      </label>
                      <select
                        value={itemFoodType}
                        onChange={(e) => setItemFoodType(e.target.value as any)}
                        className="glass-input rounded-xl px-3 py-2 text-white"
                      >
                        <option value="veg">Veg</option>
                        <option value="non_veg">Non-Veg</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-neutral-400 block mb-1">Category *</label>
                    <div className="flex gap-2 overflow-x-auto custom-gold-scrollbar p-1 border border-white/10 rounded-xl">
                      {categories.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setItemCategoryId(c.id)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap border cursor-pointer ${
                            itemCategoryId === c.id
                              ? 'bg-[#D4AF37] text-black border-transparent'
                              : 'bg-white/[0.03] text-neutral-400 border-white/5'
                          }`}
                        >
                          {c.name_en || c.name}{' '}
                          {c.category_type === 'retail' ? '🛍️' : ''}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl glass-card space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={itemHasAddons}
                          onChange={(e) => setItemHasAddons(e.target.checked)}
                          className="w-4 h-4 accent-[#D4AF37]"
                        />
                        <span className="font-bold text-white">
                          Enable Add-ons (e.g. Ice Cream, Dry Fruits)
                        </span>
                      </label>
                      <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                    </div>

                    {itemHasAddons && (
                      <div className="pt-2 border-t border-white/5 space-y-1">
                        <span className="text-[10px] text-neutral-400 block">
                          Select Add-ons applicable for this item:
                        </span>
                        <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto custom-gold-scrollbar p-1">
                          {addons.map((a) => {
                            const isSel = itemAddonIds.includes(Number(a.id));
                            return (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() => {
                                  const aId = Number(a.id);
                                  if (isSel)
                                    setItemAddonIds(
                                      itemAddonIds.filter((id) => id !== aId),
                                    );
                                  else setItemAddonIds([...itemAddonIds, aId]);
                                }}
                                className={`p-2 rounded-xl text-[10px] text-left border flex justify-between items-center cursor-pointer ${
                                  isSel
                                    ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-white'
                                    : 'bg-white/[0.02] border-white/5 text-neutral-400'
                                }`}
                              >
                                <span className="truncate">{a.name}</span>
                                <span className="font-bold text-[#D4AF37]">
                                  ₹{Number(a.price ?? 0).toFixed(0)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl glass-card space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-amber-400" />
                        Suggested Pairings (e.g. Mojito, Dips, Juices)
                      </span>
                      <span className="text-[10px] text-neutral-500">Cross-sell</span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto custom-gold-scrollbar p-1">
                      {menuItems
                        .filter((m) => m.id !== editingItem?.id)
                        .map((m) => {
                          const isSel = itemSuggestedIds.includes(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                if (isSel)
                                  setItemSuggestedIds(
                                    itemSuggestedIds.filter((id) => id !== m.id),
                                  );
                                else setItemSuggestedIds([...itemSuggestedIds, m.id]);
                              }}
                              className={`p-2 rounded-xl text-[10px] text-left border flex justify-between items-center cursor-pointer ${
                                isSel
                                  ? 'bg-amber-400/20 border-amber-400 text-white'
                                  : 'bg-white/[0.02] border-white/5 text-neutral-400'
                              }`}
                            >
                              <span className="truncate">{m.name_en || m.name}</span>
                              <span className="font-bold text-amber-300">
                                ₹{Number(m.price ?? 0).toFixed(0)}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl glass-card space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={itemIsRetail}
                        onChange={(e) => setItemIsRetail(e.target.checked)}
                        className="w-4 h-4 accent-[#D4AF37]"
                      />
                      <span className="font-bold text-white flex items-center gap-1.5">
                        <Scale className="w-3.5 h-3.5 text-emerald-400" />
                        Retail Item (Pack Sizes: 250g, 500g, 1kg)
                      </span>
                    </label>

                    {itemIsRetail && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-white/5">
                        {itemWeightVariants.map((v, vIdx) => (
                          <div key={v.size}>
                            <label className="text-[10px] text-neutral-400 block mb-0.5">
                              {v.size} Price (₹)
                            </label>
                            <input
                              type="number"
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              min="0"
                              placeholder="Price"
                              value={v.price || ''}
                              onChange={(e) => {
                                const parsedVal = Math.max(0, parseFloat(e.target.value) || 0);
                                setItemWeightVariants((prev) =>
                                  prev.map((entry, idx) =>
                                    idx === vIdx ? { ...entry, price: parsedVal } : entry,
                                  ),
                                );
                              }}
                              className="glass-input rounded-xl px-2.5 py-1.5 text-white font-bold"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-neutral-400 block mb-1">Photo (Up to 3MB)</label>
                    <input
                      type="file"
                      accept="image/*"
                      ref={itemFileRef}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file)
                          compressAndUploadImage(file, (b64) => setItemImageUrl(b64));
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => itemFileRef.current?.click()}
                      className="w-full py-2.5 rounded-xl border border-dashed border-white/20 text-neutral-300 hover:border-[#D4AF37] flex items-center justify-center gap-2 text-xs cursor-pointer"
                    >
                      <UploadCloud className="w-4 h-4 text-[#D4AF37]" />
                      <span>{itemImageUrl ? 'Change Photo' : 'Choose PC Photo'}</span>
                    </button>
                    {itemImageUrl && (
                      <div className="h-20 w-24 rounded-xl overflow-hidden border border-white/10 mt-2">
                        <img
                          src={itemImageUrl}
                          alt="Preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl glass-btn-primary font-black uppercase text-xs mt-2 cursor-pointer min-h-[44px]"
                  >
                    {editingItem ? 'Update Dish / Product' : 'Publish Dish / Product'}
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Dynamic Combo Modal */}
        <AnimatePresence>
          {showComboModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-lg p-6 space-y-4 font-mono text-xs max-h-[92dvh] overflow-y-auto custom-gold-scrollbar will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <span className="text-sm font-black text-white uppercase">
                    {editingCombo ? 'Edit Combo' : 'Smart Combo Creator'}
                  </span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowComboModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveCombo} className="space-y-3.5">
                  <div>
                    <label className="text-neutral-400 block mb-1">Combo Title *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Royal Dry Fruit Feast"
                      value={comboName}
                      onChange={(e) => setComboName(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-neutral-400 block">
                        Select Dishes to Include *
                      </label>
                      <span className="text-[#D4AF37] font-bold">
                        Sum: ₹{comboSumActualPrice.toFixed(2)}
                      </span>
                    </div>

                    <div className="max-h-40 overflow-y-auto custom-gold-scrollbar border border-white/10 rounded-xl p-2 space-y-1 bg-white/[0.02]">
                      {menuItems.map((m) => {
                        const isChecked = selectedComboItemIds.includes(m.id);
                        return (
                          <div
                            key={m.id}
                            onClick={() => {
                              if (isChecked)
                                setSelectedComboItemIds(
                                  selectedComboItemIds.filter((id) => id !== m.id),
                                );
                              else
                                setSelectedComboItemIds([...selectedComboItemIds, m.id]);
                            }}
                            className={`p-2 rounded-lg flex justify-between items-center cursor-pointer transition-colors ${
                              isChecked
                                ? 'bg-[#D4AF37]/20 border border-[#D4AF37]/50 text-white'
                                : 'hover:bg-white/[0.04] text-neutral-400'
                            }`}
                          >
                            <span className="truncate">{m.name_en || m.name}</span>
                            <span className="font-bold text-[#D4AF37]">
                              ₹{Number(m.price ?? 0).toFixed(2)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-neutral-400 block mb-1">
                        Actual Combined Total
                      </label>
                      <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-neutral-300 font-bold">
                        ₹{comboSumActualPrice.toFixed(2)}
                      </div>
                    </div>

                    <div>
                      <label className="text-emerald-400 block mb-1 font-bold">
                        Offer / Combo Price (₹) *
                      </label>
                      <input
                        type="number"
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        required
                        min="1"
                        placeholder="e.g. 299"
                        value={comboOfferPrice}
                        onChange={(e) => setComboOfferPrice(e.target.value)}
                        className="glass-input border-emerald-500/50 rounded-xl px-3 py-2 text-white font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-neutral-400 block mb-1">
                      Combo Photo (Up to 3MB)
                    </label>
                    <input
                      type="file"
                      accept="image/*"
                      ref={comboFileRef}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file)
                          compressAndUploadImage(file, (b64) => setComboImageUrl(b64));
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => comboFileRef.current?.click()}
                      className="w-full py-2.5 rounded-xl border border-dashed border-white/20 text-neutral-300 hover:border-[#D4AF37] flex items-center justify-center gap-2 text-xs cursor-pointer"
                    >
                      <UploadCloud className="w-4 h-4 text-[#D4AF37]" />
                      <span>{comboImageUrl ? 'Change Photo' : 'Choose PC Photo'}</span>
                    </button>
                    {comboImageUrl && (
                      <div className="h-20 w-24 rounded-xl overflow-hidden border border-white/10 mt-2">
                        <img
                          src={comboImageUrl}
                          alt="Preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl glass-btn-primary font-black uppercase mt-2 cursor-pointer min-h-[44px]"
                  >
                    Publish Combo
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Category Modal */}
        <AnimatePresence>
          {showCategoryModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-sm p-6 space-y-4 font-mono text-xs will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <span className="text-sm font-black text-white uppercase">
                    {editingCategory ? 'Edit Category' : 'New Category'}
                  </span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowCategoryModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveCategory} className="space-y-3">
                  <div>
                    <label className="text-neutral-400 block mb-1">Category Title *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Dry Fruits or Juices"
                      value={categoryName}
                      onChange={(e) => setCategoryName(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                    />
                  </div>

                  <div>
                    <label className="text-neutral-400 block mb-1">Category Type</label>
                    <select
                      value={categoryType}
                      onChange={(e) => setCategoryType(e.target.value as any)}
                      className="glass-input rounded-xl px-3 py-2 text-white"
                    >
                      <option value="dine_in">Dine-in Food / Juice</option>
                      <option value="retail">Take-Home Retail / Gourmet</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl glass-btn-primary font-black uppercase mt-2 cursor-pointer min-h-[44px]"
                  >
                    {editingCategory ? 'Update Category' : 'Save Category'}
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Add Table Modal */}
        <AnimatePresence>
          {showAddTableModal && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-sm p-6 space-y-4 font-mono text-xs will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <span className="text-sm font-black text-white uppercase">
                    Add Dining Table
                  </span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowAddTableModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleAddTable} className="space-y-3">
                  <div>
                    <label className="text-neutral-400 block mb-1">Table Number *</label>
                    <input
                      type="number"
                      onWheel={(e) => (e.target as HTMLInputElement).blur()}
                      required
                      min="1"
                      placeholder="e.g. 12"
                      value={newTableNumber}
                      onChange={(e) => setNewTableNumber(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white"
                    />
                  </div>

                  <div>
                    <label className="text-neutral-400 block mb-1">
                      Dedicated Name (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Royal VIP-1"
                      value={newTableName}
                      onChange={(e) => setNewTableName(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl glass-btn-primary font-black uppercase mt-2 cursor-pointer min-h-[44px]"
                  >
                    Deploy Table
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Edit Table Modal */}
        <AnimatePresence>
          {showEditTableNameModal && editingTableObj && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-sm p-6 space-y-4 font-mono text-xs will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <span className="text-sm font-black text-white uppercase">
                    Rename Table #{editingTableObj.table_number}
                  </span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setShowEditTableNameModal(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleUpdateTableName} className="space-y-3">
                  <div>
                    <label className="text-neutral-400 block mb-1">
                      Custom Table Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={tempCustomTableName}
                      onChange={(e) => setTempCustomTableName(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white font-bold"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl glass-btn-primary font-black uppercase mt-2 cursor-pointer min-h-[44px]"
                  >
                    Update Name
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Brand Modal */}
        <AnimatePresence>
          {isNameModalOpen && (
            <div className="glass-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={butterSpring}
                className="glass-modal w-full max-w-sm p-6 space-y-4 font-mono text-xs will-change-transform"
              >
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <span className="text-sm font-black text-white uppercase">
                    Edit Restaurant Title
                  </span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setIsNameModalOpen(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (loading) return;
                    const cleanName = tempBrandName.trim().toUpperCase();
                    const cleanTag = tempTagline.trim();
                    if (!cleanName) return;
                    try {
                      setLoading(true);
                      await postAdminAction({
                        action: 'save_settings',
                        restaurant_name: cleanName,
                        tagline: cleanTag,
                      });
                      setShopName(cleanName);
                      setTagline(cleanTag);
                      setIsNameModalOpen(false);
                    } catch (err: any) {
                      showToast('Error: ' + err.message);
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label className="text-neutral-400 block mb-1">Restaurant Name</label>
                    <input
                      type="text"
                      required
                      value={tempBrandName}
                      onChange={(e) => setTempBrandName(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white uppercase font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-neutral-400 block mb-1">Tagline</label>
                    <input
                      type="text"
                      value={tempTagline}
                      onChange={(e) => setTempTagline(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl glass-btn-primary font-black uppercase mt-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                  >
                    {loading ? 'Saving...' : 'Save Changes'}
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
