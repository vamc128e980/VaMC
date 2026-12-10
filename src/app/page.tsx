// @ts-nocheck
'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import LiveShopScene from '@/components/LiveShopScene';
import {
  Crown,
  QrCode,
  ShieldCheck,
  UtensilsCrossed,
  ArrowRight,
  ChefHat,
  Flame,
  Utensils,
  Cpu,
  LayoutGrid,
} from 'lucide-react';

const fluidSpring = {
  type: 'spring',
  stiffness: 440,
  damping: 34,
  mass: 0.5,
};

const QUICK_PORTALS = [
  {
    id: 'joyboy',
    label: 'JoyBoy',
    href: '/joyboy',
    icon: Flame,
  },
  {
    id: 'deepthi',
    label: 'Deepthi',
    href: '/deepthis',
    icon: Utensils,
  },
  {
    id: 'megamind',
    label: 'Megamind',
    href: '/megamind',
    icon: Cpu,
  },
  {
    id: 'mastermind',
    label: 'Mastermind',
    href: '/mastermind',
    icon: LayoutGrid,
  },
] as const;

export default function RestaurantLandingPage() {
  const router = useRouter();
  const [tables, setTables] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [shopName, setShopName] = useState('VUJWALA SIMHA');
  const [tagline, setTagline] = useState('DRY FRUITS, NUTS & ROYAL FINE-DINE');

  const glowRef = useRef<HTMLDivElement | null>(null);

  // Rainbow header glow: speed, direction and brightness drift at random
  useEffect(() => {
    let raf = 0, angle = 0, speed = 60, target = 60, glow = 0.8, glowTarget = 0.8;
    let last = performance.now(), next = 0;
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (now > next) {
        target = (Math.random() < 0.25 ? -1 : 1) * (30 + Math.random() * 130);
        glowTarget = 0.55 + Math.random() * 0.45;
        next = now + 1500 + Math.random() * 3000;
      }
      speed += (target - speed) * dt;
      glow += (glowTarget - glow) * dt;
      angle = (angle + speed * dt) % 360;
      document.documentElement.style.setProperty('--a', `${angle}deg`);
      document.documentElement.style.setProperty('--g', `${glow}`);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const fetchLandingData = async () => {
      try {
        const [{ data: tbls }, { data: settings }] = await Promise.all([
          supabase
            .from('restaurant_tables')
            .select('*')
            .order('table_number', { ascending: true }),
          supabase
            .from('restaurant_settings')
            .select('*')
            .eq('id', 1)
            .maybeSingle(),
        ]);

        if (tbls) setTables(tbls);
        if (settings) {
          if (settings.restaurant_name) setShopName(settings.restaurant_name);
          if (settings.tagline) setTagline(settings.tagline);
        }
      } catch (err) {
        console.error('Landing load error:', err);
      } finally {
        setLoading(false);
      }
    };

    void fetchLandingData();
  }, []);

  const handleWaiterClick = async () => {
    try {
      const response = await fetch('/api/auth/login/verify', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Logout could not be verified.');
      localStorage.removeItem('staff_name');
      localStorage.removeItem('vamc_waiters_roster');
      window.location.href = '/login?role=waiter';
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Logout failed. Please retry.');
    }
  };

  const handleAdminClick = () => {
    window.location.href = '/login?role=admin';
  };

  const primaryTableName = tables[0]?.table_name || 'Parasurama';
  const primaryTableNumber = tables[0]?.table_number || 1;

  return (
    <div className="min-h-screen w-full bg-[#060608] text-[#FCF6BA] font-sans antialiased relative overflow-x-clip flex flex-col justify-between p-4 sm:p-8 selection:bg-[#D4AF37] selection:text-black">
      {/* Live shop scene, with a soft shade so the text stays readable */}
      <LiveShopScene />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[60%] bg-gradient-to-b from-black/60 via-black/30 to-transparent z-0"
      />

      {/* Smooth Clear iOS Glass Header */}
      <div ref={glowRef} className="relative w-full max-w-7xl mx-auto z-30">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1 rounded-[28px] blur-xl"
          style={{ background: 'conic-gradient(from var(--a, 0deg), #ff3b3b, #ff9500, #ffe600, #34d058, #00d4ff, #3b6cff, #a855f7, #ff4fd8, #ff3b3b)', opacity: 'var(--g, 0.8)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] rounded-[26px]"
          style={{ background: 'conic-gradient(from var(--a, 0deg), #ff3b3b, #ff9500, #ffe600, #34d058, #00d4ff, #3b6cff, #a855f7, #ff4fd8, #ff3b3b)' }}
        />
      <header className="relative w-full flex flex-col lg:flex-row items-center justify-between gap-3.5 px-4 py-3 rounded-[24px] bg-[#08080c]/65 backdrop-blur-2xl border border-white/[0.2] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.2),0_18px_50px_rgba(0,0,0,0.38)]">
        <div className="flex items-center gap-3 w-full sm:w-auto justify-between lg:justify-start">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/[0.08] border border-white/[0.2] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.32)] flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5 text-[#FACC15]" />
            </div>
            <div>
              <span className="text-[9px] font-mono tracking-[0.22em] text-[#E5C158] font-bold block uppercase">
                FINE-DINE OPERATIONS
              </span>
              <h1 className="text-sm sm:text-base font-black text-white uppercase tracking-wide">
                {shopName}
              </h1>
            </div>
          </div>
        </div>

        <nav aria-label="Counters" className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full lg:w-auto font-mono">
          {QUICK_PORTALS.map((portal) => {
            const Icon = portal.icon;
            return (
              <motion.button
                key={portal.id}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
                transition={fluidSpring}
                onClick={() => router.push(portal.href)}
                className="min-w-0 px-2 sm:px-3 py-2 rounded-2xl bg-[#0e0f13]/55 backdrop-blur-xl border border-[#D4AF37]/45 hover:border-[#FACC15] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.24),0_10px_28px_rgba(0,0,0,0.45)] flex flex-col sm:flex-row items-center justify-center gap-1.5 cursor-pointer"
              >
                <Icon className="w-4 h-4 shrink-0 text-[#FACC15]" />
                <span className="text-[10px] sm:text-xs font-bold text-white truncate max-w-full">{portal.label}</span>
              </motion.button>
            );
          })}
        </nav>

        {/* Waiter Floor + Admin Portal  */}
        <div className="flex items-center gap-2.5 w-full lg:w-auto justify-end">
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            transition={fluidSpring}
            onClick={handleWaiterClick}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-white/[0.12] backdrop-blur-xl hover:bg-white/[0.18] border border-white/[0.28] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.45)] text-white text-xs font-mono font-bold uppercase transition cursor-pointer"
          >
            <ChefHat className="w-4 h-4 text-[#F8FAFC]" />
            <span>Waiter Floor</span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            transition={fluidSpring}
            onClick={handleAdminClick}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#FACC15]/20 backdrop-blur-xl hover:bg-[#FACC15]/28 border border-[#FEF08A]/55 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.45)] text-[#FEF9C3] text-xs font-mono font-bold uppercase transition cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#FACC15]" />
            <span>Admin Portal</span>
          </motion.button>

        </div>
      </header>
      </div>

      {/* Main View — Tables & QR Actions Directly (No Center Card Box) */}
      <main className="w-full max-w-3xl mx-auto text-center space-y-6 z-10 mb-auto pt-6 sm:pt-8 pb-20 sm:pb-[28vh] lg:pb-[36vh]">
        <div className="space-y-3">
          <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight uppercase leading-tight">
            Table &amp; <span className="text-[#FACC15]">QR Ordering</span>
          </h2>
          <p className="text-xs sm:text-sm font-sans text-neutral-300/85 max-w-md mx-auto leading-relaxed">
            {tagline}. Scan your table QR or pick a dining table below to open the
            live menu.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-6 pt-3 font-mono">
          <div className="relative w-full sm:w-auto">
            <div aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-[22px] blur-lg" style={{ background: 'conic-gradient(from var(--a, 0deg), #ff3b3b, #ff9500, #ffe600, #34d058, #00d4ff, #3b6cff, #a855f7, #ff4fd8, #ff3b3b)', opacity: 'var(--g, 0.8)' }} />
            <div aria-hidden="true" className="pointer-events-none absolute -inset-[2px] rounded-[18px]" style={{ background: 'conic-gradient(from var(--a, 0deg), #ff3b3b, #ff9500, #ffe600, #34d058, #00d4ff, #3b6cff, #a855f7, #ff4fd8, #ff3b3b)' }} />
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            transition={fluidSpring}
            onClick={() => setShowTablePicker(true)}
            className="relative w-full sm:w-auto px-7 py-5 rounded-2xl bg-[#FACC15] hover:bg-[#FDE047] border border-[#FEF08A] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.5),0_10px_28px_rgba(0,0,0,0.4)] text-black font-black text-sm uppercase flex items-center justify-center gap-2.5 cursor-pointer transition"
          >
            <UtensilsCrossed className="w-4 h-4 text-black" />
            <span>Tables &amp; QR Menu</span>
            <ArrowRight className="w-4 h-4 text-black" />
          </motion.button>
          </div>

          <div className="relative w-full sm:w-auto">
            <div aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-[22px] blur-lg" style={{ background: 'conic-gradient(from var(--a, 0deg), #ff3b3b, #ff9500, #ffe600, #34d058, #00d4ff, #3b6cff, #a855f7, #ff4fd8, #ff3b3b)', opacity: 'var(--g, 0.8)' }} />
            <div aria-hidden="true" className="pointer-events-none absolute -inset-[2px] rounded-[18px]" style={{ background: 'conic-gradient(from var(--a, 0deg), #ff3b3b, #ff9500, #ffe600, #34d058, #00d4ff, #3b6cff, #a855f7, #ff4fd8, #ff3b3b)' }} />
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            transition={fluidSpring}
            onClick={() =>
              router.push(`/table/${encodeURIComponent(primaryTableName)}`)
            }
              className="relative w-full sm:w-auto px-6 py-5 rounded-2xl bg-[#0e0f13]/75 backdrop-blur-xl hover:bg-[#1b1c22]/85 border border-[#D4AF37]/60 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.28),0_10px_28px_rgba(0,0,0,0.35)] text-white font-bold text-sm uppercase flex items-center justify-center gap-2 cursor-pointer transition"
          >
            <QrCode className="w-4 h-4 text-[#E5C158]" />
            <span>
              Open QR • {primaryTableName} #{primaryTableNumber}
            </span>
          </motion.button>
          </div>
        </div>

      </main>


      {/* Table & QR Selection Modal */}
      <AnimatePresence>
        {showTablePicker && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={fluidSpring}
              className="w-full max-w-md bg-[#0e0f13]/95 border border-white/[0.2] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.3),0_24px_60px_rgba(0,0,0,0.75)] rounded-[28px] p-6 space-y-4 font-mono max-h-[85vh] overflow-y-auto custom-gold-scrollbar"
            >
              <div className="flex items-center justify-between border-b border-white/[0.12] pb-3">
                <div>
                  <h3 className="text-sm font-black text-white uppercase flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-[#FACC15]" /> Tables &amp; QR
                  </h3>
                  <p className="text-[10px] text-neutral-400 mt-0.5">
                    Select your table to launch QR menu
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTablePicker(false)}
                  className="px-2.5 py-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.18] text-neutral-200 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {loading ? (
                <div className="py-12 text-center text-xs text-neutral-400">
                  Loading floor tables...
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {tables.map((t) => {
                    const routeSlug = t.table_name || `Table-${t.table_number}`;
                    return (
                      <motion.button
                        key={t.table_number}
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        onClick={() =>
                          router.push(`/table/${encodeURIComponent(routeSlug)}`)
                        }
                        className="p-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.18] hover:border-[#FACC15]/60 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.25)] flex flex-col items-center justify-center gap-1 transition text-left cursor-pointer"
                      >
                        <span className="text-sm font-black text-white">
                          #{t.table_number}
                        </span>
                        <span className="text-[10px] text-[#FACC15] truncate max-w-full">
                          {routeSlug}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
  
}
