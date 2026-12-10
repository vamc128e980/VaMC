'use client';

import type React from 'react';
import { useState, useEffect, useMemo, useCallback } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { Space_Mono } from 'next/font/google';
import LiveScene from '@/components/LiveScene';
import {
  MobileScreenShell,
  GlassGridSkeleton,
  IOS_EASE,
  IOS_SPRING,
  listContainerVariants,
  listItemVariants,
} from '@/components/LiquidGlass';
import { LanguageToggle } from '@/components/LanguageToggle';
import { supabase } from '@/lib/supabase';
import { fetchServerShopStatus } from '@/lib/shop-status-client';
import { subscribeShopRealtimePing } from '@/lib/realtime';
import {
  MapPin,
  Clock,
  ArrowRight,
  Radio,
  ShieldAlert,
  CupSoda,
  UtensilsCrossed,
  Flame,
} from 'lucide-react';

interface CounterCard {
  id: 'vujwala-simha' | 'deepthis' | 'joyboy';
  title: string;
  tag: string;
  timing: string;
  whatsSpecial: string;
  route: string;
  glow: string;
}

interface DiningTableRow {
  table_number: number;
  table_name: string | null;
}

const DEFAULT_COUNTERS: CounterCard[] = [
  {
    id: 'vujwala-simha',
    title: 'Vujwala Simha',
    tag: 'Fruit Juices & Ice Creams',
    timing: 'Full Day • 8:00 AM – 10:00 PM',
    whatsSpecial:
      'Freshly pressed juices, creamy smoothies & dry-fruit blends.',
    route: '/table',
    glow: 'rgba(47, 107, 90, 0.2)',
  },
  {
    id: 'deepthis',
    title: 'Deepthi',
    tag: 'Non-Veg Thali on Banana Leaf',
    timing: '12:00 PM – 4:00 PM',
    whatsSpecial:
      'Traditional meals, aromatic pulaos & homestyle specials.',
    route: '/deepthis',
    glow: 'rgba(47, 107, 90, 0.22)',
  },
  {
    id: 'joyboy',
    title: 'JoyBoy',
    tag: 'Large Burger & French Fries',
    timing: '5:00 PM – 9:00 PM',
    whatsSpecial:
      'Craft burgers, crispy sides & thickshakes.',
    route: '/joyboy',
    glow: 'rgba(232, 96, 76, 0.2)',
  },
];

const SYNC_CHANNELS = [
  'vamc_tables_sync',
  'deepthis-catalog-sync',
  'joyboy-store-channel',
  'vamc_joyboy_qsr_channel_v2',
  'vamc_megamind_sync',
  'vamc_mastermind_sync',
];

const mono = Space_Mono({ subsets: ['latin'], weight: ['400', '700'] });

// true  = the 3 blocks always show and open their pages (without a table name if no valid QR)
// false = blocks open only after a valid table QR (old behaviour)
const ALLOW_BROWSE_WITHOUT_QR = true;

// Want real photos instead of the illustrations? Put images in /public/images
// and fill these in, e.g. 'vujwala-simha': '/images/simha.jpg'
const PHOTOS: Partial<Record<CounterCard['id'], string>> = {};

const smoothEase = [0.22, 1, 0.36, 1] as const;

function extractValidUrlTableName(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) return null;
  if (/^table[-_\s]*\d+$/i.test(trimmed)) return null;
  return trimmed;
}

export default function QrPrivateHubPage() {
  const router = useRouter();

  const [tableName, setTableName] = useState<string | null>(null);
  const [resolvingTable, setResolvingTable] = useState<boolean>(true);
  const [now, setNow] = useState<Date>(() => new Date());
  const [counters, setCounters] = useState<CounterCard[]>(DEFAULT_COUNTERS);
  const [deepthisOrderingOn, setDeepthisOrderingOn] = useState<boolean>(true);
  const [joyboyOrderingOn, setJoyboyOrderingOn] = useState<boolean>(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  const stampSync = useCallback(() => {
    setLastSyncedAt(
      new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
  }, []);

  const syncFromMastermindAndMegamind = useCallback(async () => {
    try {
      const [dpRes, jbRes] = await Promise.all([
        fetch('/api/deepthis/sync', { cache: 'no-store', credentials: 'same-origin' }),
        fetch('/api/joyboy/sync', { cache: 'no-store', credentials: 'same-origin' }),
      ]);

      const dpData = dpRes.ok
        ? ((await dpRes.json()) as { heroConfig?: { subtext?: string }; orderingEnabled?: boolean })
        : null;
      const jbData = jbRes.ok
        ? ((await jbRes.json()) as {
            store?: { hero?: { subtitle?: string } };
            orderingEnabled?: boolean;
          })
        : null;

      if (typeof dpData?.orderingEnabled === 'boolean') {
        setDeepthisOrderingOn(dpData.orderingEnabled);
      }
      if (typeof jbData?.orderingEnabled === 'boolean') {
        setJoyboyOrderingOn(jbData.orderingEnabled);
      }

      setCounters((prev) =>
        prev.map((c) => {
          if (c.id === 'deepthis' && dpData?.heroConfig?.subtext?.trim()) {
            return { ...c, whatsSpecial: dpData.heroConfig.subtext.trim() };
          }
          if (c.id === 'joyboy' && jbData?.store?.hero?.subtitle?.trim()) {
            return { ...c, whatsSpecial: jbData.store.hero.subtitle.trim() };
          }
          return c;
        }),
      );
      stampSync();
    } catch {
      // Ignore transient network errors
    }
  }, [stampSync]);

  const resolvePrivateQrTable = useCallback(async () => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawParam =
        params.get('table') || params.get('tableName') || params.get('qr') || '';
      const urlName = extractValidUrlTableName(rawParam);

      if (!urlName) {
        setTableName(null);
        setResolvingTable(false);
        return;
      }

      const { data: rows } = await supabase
        .from('restaurant_tables')
        .select('table_number, table_name');

      if (Array.isArray(rows) && rows.length > 0) {
        const matched = (rows as DiningTableRow[]).find(
          (r) =>
            typeof r.table_name === 'string' &&
            r.table_name.trim().toLowerCase() === urlName.toLowerCase(),
        );

        if (matched?.table_name?.trim()) {
          setTableName(matched.table_name.trim());
          stampSync();
          setResolvingTable(false);
          return;
        }
      }

      setTableName(null);
    } catch {
      setTableName(null);
    } finally {
      setResolvingTable(false);
    }
  }, [stampSync]);

  useEffect(() => {
    let active = true;

    router.prefetch('/deepthis');
    router.prefetch('/joyboy');

    void resolvePrivateQrTable();
    void syncFromMastermindAndMegamind();

    const syncServerShopStatus = async () => {
      const status = await fetchServerShopStatus();
      if (!active || !status) return;
      setDeepthisOrderingOn(status.deepthis);
      setJoyboyOrderingOn(status.joyboy);
      stampSync();
    };
    void syncServerShopStatus();

    const unsubRealtime = subscribeShopRealtimePing(
      ['shop-status', 'deepthis', 'joyboy'],
      () => {
        if (active) {
          void syncServerShopStatus();
          void syncFromMastermindAndMegamind();
        }
      },
    );

    const statusPollTimer = window.setInterval(() => {
      if (active && document.visibilityState === 'visible') {
        void syncServerShopStatus();
      }
    }, 6000);

    const clockTimer = window.setInterval(() => {
      if (active) setNow(new Date());
    }, 30000);

    const channels: BroadcastChannel[] = [];
    for (const chName of SYNC_CHANNELS) {
      try {
        const bc = new BroadcastChannel(chName);
        bc.onmessage = (event) => {
          if (!active) return;
          const msg = event?.data as
            | { type?: string; orderingEnabled?: boolean }
            | undefined;
          if (msg?.type === 'deepthis_ordering_toggle' && typeof msg.orderingEnabled === 'boolean') {
            setDeepthisOrderingOn(msg.orderingEnabled);
            stampSync();
            return;
          }
          if (msg?.type === 'joyboy_ordering_toggle' && typeof msg.orderingEnabled === 'boolean') {
            setJoyboyOrderingOn(msg.orderingEnabled);
            stampSync();
            return;
          }
          void resolvePrivateQrTable();
          void syncFromMastermindAndMegamind();
        };
        channels.push(bc);
      } catch {
        // Ignore unsupported channel
      }
    }

    const onStorageOrFocus = () => {
      if (!active) return;
      void resolvePrivateQrTable();
      void syncFromMastermindAndMegamind();
      void syncServerShopStatus();
    };

    const onVisibilityChange = () => {
      if (active && document.visibilityState === 'visible') {
        void syncServerShopStatus();
        void syncFromMastermindAndMegamind();
      }
    };

    window.addEventListener('focus', onStorageOrFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active = false;
      unsubRealtime();
      window.clearInterval(clockTimer);
      window.clearInterval(statusPollTimer);
      window.removeEventListener('focus', onStorageOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      for (const bc of channels) {
        try {
          bc.close();
        } catch {
          // Ignore
        }
      }
    };
  }, [resolvePrivateQrTable, syncFromMastermindAndMegamind, router, stampSync]);

  const handleVisit = useCallback(
    (card: CounterCard) => {
      const qt =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('qt') ||
            new URLSearchParams(window.location.search).get('t')
          : null;
      const qtSuffix = qt ? `&qt=${encodeURIComponent(qt)}` : '';
      const qtQuery = qt ? `?qt=${encodeURIComponent(qt)}` : '';

      if (!tableName) {
        if (ALLOW_BROWSE_WITHOUT_QR) router.push(`${card.route}${qtQuery}`);
        return;
      }
      const encodedName = encodeURIComponent(tableName);
      if (card.id === 'vujwala-simha') {
        router.push(`${card.route}/${encodedName}${qtQuery}`);
        return;
      }
      router.push(`${card.route}?tableName=${encodedName}${qtSuffix}`);
    },
    [router, tableName],
  );

  const formattedTime = useMemo(
    () =>
      now.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }),
    [now],
  );

  const hourParam =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('hour') : null;
  const hourNum =
    hourParam !== null && !Number.isNaN(parseFloat(hourParam))
      ? parseFloat(hourParam)
      : now.getHours() + now.getMinutes() / 60;
  const isNight = hourNum < 5.8 || hourNum >= 19.2;

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-portal="qr"
        data-glass={isNight ? 'dark' : 'light'}
        className={`${mono.className} min-h-[100svh] w-full text-[color:var(--ink)] antialiased relative isolate overflow-x-clip`}
        style={
          {
            '--ink': isNight ? '#eaf6f1' : '#0f3d33',
            '--ink2': isNight ? '#bfe0d6' : '#1f5a4a',
            '--glass': isNight ? 'rgba(12,24,48,0.38)' : 'rgba(255,255,255,0.2)',
            '--glass-h': isNight ? 'rgba(12,24,48,0.5)' : 'rgba(255,255,255,0.3)',
            '--edge': isNight ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.6)',
          } as React.CSSProperties
        }
      >
        <div className="glass-bg" aria-hidden="true" />
        <LiveScene />
        <MobileScreenShell className="p-3 sm:p-6 justify-center lg:max-w-5xl">
        <div className="relative z-10 w-full flex-1 flex flex-col justify-between gap-4 py-1">
          <header className="glass-nav flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-3xl sm:rounded-full">
            <span className="glass-chip inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-[color:var(--ink)]">
              <MapPin className="w-3.5 h-3.5 text-[#e8604c]" />
              <span>{tableName || 'QR Locked'}</span>
            </span>

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <LanguageToggle variant="qr" />
              {lastSyncedAt && tableName && (
                <span className="glass-chip inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] text-[color:var(--ink2)]">
                  <Radio className="w-3 h-3" />
                  <span>{lastSyncedAt}</span>
                </span>
              )}

              <span className="glass-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold text-[color:var(--ink)] tabular-nums">
                <Clock className="w-3.5 h-3.5 text-[#e8604c]" />
                <span>{formattedTime}</span>
              </span>
            </div>
          </header>

          <main className="py-1 flex-1 flex flex-col justify-center">
            {resolvingTable ? (
              <GlassGridSkeleton count={3} colsClass="grid-cols-1" cardHeight="h-40" />
            ) : (
              <>
                <div className="text-center space-y-1 mb-3.5">
                  <span className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--ink2)] block">
                    {tableName || 'Choose your counter'}
                  </span>
                  <h1 className="text-xl font-bold tracking-tight text-[color:var(--ink)]">
                    <span className="font-simha">Simha</span> •{' '}
                    <span className="font-deepthis">Deepthi</span> •{' '}
                    <span className="font-joyboy">JoyBoy</span>
                  </h1>
                  {!tableName && (
                    <p
                      className={`glass-chip is-danger inline-flex items-center gap-1.5 text-[11px] rounded-full px-3 py-1 ${
                        isNight ? 'text-rose-200' : 'text-[#9b2c1d]'
                      }`}
                    >
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      Scan your table QR to order from your table
                    </p>
                  )}
                </div>

                <motion.div
                  variants={listContainerVariants}
                  initial="hidden"
                  animate="visible"
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 items-stretch"
                >
                  {counters.map((card, idx) => {
                    const isAvailable =
                      card.id === 'vujwala-simha'
                        ? true
                        : card.id === 'deepthis'
                        ? deepthisOrderingOn
                        : joyboyOrderingOn;
                    return (
                      <motion.div
                        key={card.id}
                        layout="position"
                        variants={listItemVariants}
                        transition={{ duration: 0.36, ease: IOS_EASE, delay: idx * 0.05 }}
                        whileHover={{ y: -4, scale: 1.01, transition: IOS_SPRING }}
                        whileTap={{ scale: 0.975, transition: IOS_SPRING }}
                        role="link"
                        tabIndex={0}
                        aria-label={`Open ${card.title}`}
                        onClick={() => handleVisit(card)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleVisit(card);
                          }
                        }}
                        style={{
                          boxShadow: `inset 0 1px 0 rgba(255,255,255,0.72), inset 0 -1px 0 rgba(255,255,255,0.16), 0 16px 40px ${card.glow}`,
                        }}
                        className="glass-card group relative overflow-hidden w-full cursor-pointer rounded-[24px] p-4 transition-colors flex flex-col items-center justify-between text-center gap-3"
                      >
                        <div className="pointer-events-none absolute inset-0 rounded-[24px] bg-gradient-to-br from-white/35 via-white/5 to-transparent" />
                        {PHOTOS[card.id] ? (
                          <div className="relative w-full h-[76px] md:h-28 rounded-[16px] border border-[color:var(--edge)] overflow-hidden flex items-center justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={PHOTOS[card.id]} alt={card.title} className="h-full w-full object-cover" />
                          </div>
                        ) : (
                          <div className="relative z-10 w-12 h-12 rounded-2xl glass border border-[color:var(--edge)] flex items-center justify-center text-[#e8604c]">
                            {card.id === 'vujwala-simha' ? (
                              <CupSoda className="w-5 h-5" />
                            ) : card.id === 'deepthis' ? (
                              <UtensilsCrossed className="w-5 h-5" />
                            ) : (
                              <Flame className="w-5 h-5" />
                            )}
                          </div>
                        )}

                        <div className="relative z-10 space-y-0.5 px-1">
                          <h2
                            className={`text-lg font-bold text-[color:var(--ink)] ${
                              card.id === 'joyboy'
                                ? 'font-joyboy tracking-tight'
                                : card.id === 'deepthis'
                                ? 'font-deepthis tracking-wide'
                                : 'font-simha tracking-wide'
                            }`}
                          >
                            {card.title}
                          </h2>
                          <p className="text-xs text-[color:var(--ink2)]">{card.tag}</p>
                        </div>

                        <div className="relative z-10 flex items-center gap-3">
                          <span className={`glass-chip ${isAvailable ? 'is-ok' : 'is-warn'} inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[color:var(--ink2)]`}>
                            <span
                              className={`w-2 h-2 rounded-full ${
                                isAvailable ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-[#e8604c]'
                              }`}
                            />
                            {isAvailable ? 'Open' : 'Closed'}
                          </span>
                          <span className="glass-btn-primary inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-bold uppercase tracking-wider min-h-[44px] transition-colors">
                            {isAvailable ? 'Visit' : 'Menu'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </motion.div>
                    );
                  })}
                </motion.div>
              </>
            )}
          </main>

          <footer className="glass-chip mx-auto px-4 py-1.5 text-center text-[11px] text-[color:var(--ink2)]">
            <span className="font-simha">Vujwala Simha</span> •{' '}
            <span className="font-deepthis">Deepthi</span> •{' '}
            <span className="font-joyboy">JoyBoy</span> — All 3 Shops Always Accessible
          </footer>
        </div>
        </MobileScreenShell>
      </div>
    </MotionConfig>
  );
}
