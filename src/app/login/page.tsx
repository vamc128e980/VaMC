'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import {
  ShieldCheck,
  UserCheck,
  Mail,
  Lock,
  User,
  ArrowRight,
  Store,
} from 'lucide-react';

type UserRole = 'waiter' | 'admin';

const loginSpring = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 32,
  mass: 0.55,
};

const VOID_GLASS_CSS = `
.void-canvas {
  background-color: #f4f2ee;
  background-image:
    radial-gradient(circle at 18% 12%, rgba(255, 255, 255, 0.92) 0%, rgba(244, 242, 238, 0) 55%),
    radial-gradient(circle at 84% 18%, rgba(82, 68, 173, 0.14) 0%, transparent 48%),
    radial-gradient(circle at 14% 92%, rgba(16, 16, 22, 0.28) 0%, transparent 45%),
    radial-gradient(circle at 82% 96%, rgba(82, 68, 173, 0.34) 0%, rgba(15, 15, 21, 0.22) 38%, transparent 65%);
}
.void-wave-blur {
  background:
    radial-gradient(120% 85% at 22% 100%, rgba(12, 12, 16, 0.88) 0%, rgba(76, 61, 168, 0.52) 42%, transparent 74%),
    radial-gradient(110% 90% at 82% 100%, rgba(79, 64, 172, 0.72) 0%, rgba(14, 14, 20, 0.82) 48%, transparent 78%);
  filter: blur(36px);
  transform: translateZ(0);
}
.void-glass-card {
  background: linear-gradient(155deg, rgba(255, 255, 255, 0.74) 0%, rgba(248, 246, 242, 0.56) 100%);
  backdrop-filter: blur(26px) saturate(165%);
  -webkit-backdrop-filter: blur(26px) saturate(165%);
  border: 1px solid rgba(255, 255, 255, 0.85);
  box-shadow:
    0 24px 60px -16px rgba(22, 20, 38, 0.2),
    0 2px 10px rgba(22, 20, 38, 0.05),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
}
.void-glass-well {
  background: rgba(235, 232, 226, 0.65);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.75);
  box-shadow: inset 0 1px 3px rgba(20, 18, 34, 0.08);
}
.void-glass-input {
  background: rgba(255, 255, 255, 0.78);
  border: 1px solid rgba(26, 25, 38, 0.14);
  color: #141418;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;
}
.void-glass-input::placeholder {
  color: #8b8994;
}
.void-glass-input:focus {
  outline: none;
  background: rgba(255, 255, 255, 0.96);
  border-color: #4f40ac;
  box-shadow: 0 0 0 3px rgba(79, 64, 172, 0.16);
}
.void-glass-submit {
  background: linear-gradient(135deg, #16161d 0%, #2b2459 55%, #4f40ac 100%);
  color: #f7f5f0;
  border: 1px solid rgba(255, 255, 255, 0.24);
  box-shadow:
    0 12px 26px -8px rgba(45, 36, 98, 0.48),
    inset 0 1px 0 rgba(255, 255, 255, 0.26);
}
.void-glass-submit:hover:not(:disabled) {
  filter: brightness(1.06);
}
.font-alro-ui {
  font-family: 'Alro', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}
`;

function LoginContent() {
  const searchParams = useSearchParams();
  const queryRole = searchParams.get('role');

  const [role, setRole] = useState<UserRole>('waiter');

  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  const [waiterInput, setWaiterInput] = useState('');
  const [waiterPassword, setWaiterPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  useEffect(() => {
    void fetch('/api/auth/login/verify', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (queryRole === 'admin') {
      setRole('admin');
    } else if (queryRole === 'waiter') {
      setRole('waiter');
    }
    setErrorMsg('');
    setLockoutSeconds(0);
  }, [queryRole]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const handleLogin = async (
    identifier: string,
    password: string,
    targetRole: UserRole,
  ) => {
    if (loading || lockoutSeconds > 0) return;

    setErrorMsg('');
    const cleanIdentifier = identifier.trim();
    const cleanPassword = password.trim();

    if (!cleanIdentifier || !cleanPassword) {
      setErrorMsg('All fields are required.');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/login/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        cache: 'no-store',
        body: JSON.stringify({
          identifier: cleanIdentifier,
          password: cleanPassword,
          role: targetRole,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const result = contentType.includes('application/json')
        ? await response.json()
        : null;

      if (response.status === 423 || response.status === 429) {
        const retrySecs = Number(result?.retryAfterSeconds ?? 60);
        setLockoutSeconds(retrySecs > 0 ? retrySecs : 60);
        throw new Error(
          result?.error || 'Account temporarily locked. Please wait before retrying.',
        );
      }

      if (!response.ok || !result?.success) {
        throw new Error(
          result?.error ||
            `Login failed (${response.status}). Please try again.`,
        );
      }

      if (result.role !== targetRole) {
        throw new Error('Invalid authentication response.');
      }

      const nextPath = targetRole === 'admin' ? '/admin' : '/waiter';
      window.location.replace(nextPath);
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : 'Unable to login. Please try again.',
      );
      setLoading(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <style>{VOID_GLASS_CSS}</style>
      <div className="font-alro-ui void-canvas min-h-[100dvh] w-full text-[#141418] flex items-center justify-center p-4 antialiased selection:bg-[#4f40ac] selection:text-white relative overflow-x-clip overflow-y-auto">
        {/* Bottom Obsidian + Indigo Aurora Wave */}
        <div
          aria-hidden="true"
          className="void-wave-blur pointer-events-none fixed inset-x-0 bottom-[-6%] h-[36vh] z-0"
        />

        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={loginSpring}
          className="void-glass-card relative z-10 w-full max-w-sm rounded-[32px] p-6 sm:p-8 space-y-5 will-change-transform"
        >
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#16161d] via-[#2b2459] to-[#4f40ac] text-[#f7f5f0] shadow-lg flex items-center justify-center mx-auto">
              <Store className="w-6 h-6" />
            </div>

            <h1 className="text-base font-black uppercase tracking-[0.14em] text-[#141418]">
              STAFF COMMAND ACCESS
            </h1>

            <p className="text-xs text-[#666473] tracking-wide font-semibold">
              Vujwala Simha Restaurant &amp; Dine
            </p>
          </div>

          <div className="void-glass-well grid grid-cols-2 p-1.5 rounded-2xl text-xs relative">
            {(['waiter', 'admin'] as const).map((tabRole) => {
              const isSelected = role === tabRole;
              const Icon = tabRole === 'waiter' ? UserCheck : ShieldCheck;
              return (
                <button
                  key={tabRole}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setRole(tabRole);
                    setErrorMsg('');
                    setLockoutSeconds(0);
                  }}
                  className={`relative z-10 min-h-[44px] py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'text-white font-black'
                      : 'text-[#5b5968] hover:text-[#141418]'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="login-role-pill"
                      transition={loginSpring}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#16161d] via-[#2c2559] to-[#4f40ac] shadow-md -z-10"
                    />
                  )}
                  <Icon className="w-4 h-4" />
                  {tabRole === 'waiter' ? 'Waiter Login' : 'Admin Login'}
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            {errorMsg && (
              <motion.div
                key={errorMsg}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={loginSpring}
                role="alert"
                aria-live="polite"
                className="w-full rounded-2xl p-3 bg-rose-500/12 border border-rose-500/35 text-rose-700 text-xs font-semibold text-center space-y-1 flex flex-col justify-center"
              >
                <p>{errorMsg}</p>
                {lockoutSeconds > 0 && (
                  <p className="text-[#4f40ac] font-black">
                    Retry available in {Math.floor(lockoutSeconds / 60)}:
                    {String(lockoutSeconds % 60).padStart(2, '0')}
                  </p>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait">
            {role === 'waiter' ? (
              <motion.form
                key="waiter-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleLogin(waiterInput, waiterPassword, 'waiter');
                }}
                className="space-y-3.5"
              >
                <div>
                  <label
                    htmlFor="waiter-identifier"
                    className="text-xs font-bold text-[#4a4856] block mb-1.5"
                  >
                    Staff / Waiter Name or ID
                  </label>

                  <div className="relative">
                    <User className="w-4 h-4 text-[#4f40ac] absolute left-3.5 top-1/2 -translate-y-1/2" />

                    <input
                      id="waiter-identifier"
                      name="waiterIdentifier"
                      type="text"
                      required
                      autoComplete="username"
                      disabled={loading || lockoutSeconds > 0}
                      placeholder="Enter waiter name or ID"
                      value={waiterInput}
                      onChange={(e) => setWaiterInput(e.target.value)}
                      className="void-glass-input w-full min-h-[44px] rounded-2xl pl-10 pr-3 py-2.5 text-base disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="waiter-password"
                    className="text-xs font-bold text-[#4a4856] block mb-1.5"
                  >
                    Waiter PIN / Password
                  </label>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#4f40ac] absolute left-3.5 top-1/2 -translate-y-1/2" />

                    <input
                      id="waiter-password"
                      name="waiterPassword"
                      type="password"
                      required
                      autoComplete="current-password"
                      disabled={loading || lockoutSeconds > 0}
                      placeholder="••••••••"
                      value={waiterPassword}
                      onChange={(e) => setWaiterPassword(e.target.value)}
                      className="void-glass-input w-full min-h-[44px] rounded-2xl pl-10 pr-3 py-2.5 text-base disabled:opacity-50"
                    />
                  </div>
                </div>

                <motion.button
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.97 }}
                  transition={loginSpring}
                  disabled={loading || lockoutSeconds > 0}
                  type="submit"
                  className="void-glass-submit w-full min-h-[46px] mt-2 py-3 rounded-2xl font-black text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {loading
                      ? 'Verifying Staff...'
                      : lockoutSeconds > 0
                        ? 'Temporarily Locked'
                        : 'Access Waiter Floor'}
                  </span>

                  {!loading && lockoutSeconds === 0 && (
                    <ArrowRight className="w-4 h-4" />
                  )}
                </motion.button>
              </motion.form>
            ) : (
              <motion.form
                key="admin-form"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleLogin(adminEmail, adminPassword, 'admin');
                }}
                className="space-y-3.5"
              >
                <div>
                  <label
                    htmlFor="admin-email"
                    className="text-xs font-bold text-[#4a4856] block mb-1.5"
                  >
                    Admin Email Address
                  </label>

                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#4f40ac] absolute left-3.5 top-1/2 -translate-y-1/2" />

                    <input
                      id="admin-email"
                      name="adminEmail"
                      type="email"
                      required
                      autoComplete="username"
                      disabled={loading || lockoutSeconds > 0}
                      placeholder="admin@restaurant.com"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      className="void-glass-input w-full min-h-[44px] rounded-2xl pl-10 pr-3 py-2.5 text-base disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-password"
                    className="text-xs font-bold text-[#4a4856] block mb-1.5"
                  >
                    Admin Password
                  </label>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#4f40ac] absolute left-3.5 top-1/2 -translate-y-1/2" />

                    <input
                      id="admin-password"
                      name="adminPassword"
                      type="password"
                      required
                      autoComplete="current-password"
                      disabled={loading || lockoutSeconds > 0}
                      placeholder="••••••••"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      className="void-glass-input w-full min-h-[44px] rounded-2xl pl-10 pr-3 py-2.5 text-base disabled:opacity-50"
                    />
                  </div>
                </div>

                <motion.button
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.97 }}
                  transition={loginSpring}
                  disabled={loading || lockoutSeconds > 0}
                  type="submit"
                  className="void-glass-submit w-full min-h-[46px] mt-2 py-3 rounded-2xl font-black text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {loading
                      ? 'Verifying Admin...'
                      : lockoutSeconds > 0
                        ? 'Temporarily Locked'
                        : 'Access Admin Dashboard'}
                  </span>

                  {!loading && lockoutSeconds === 0 && (
                    <ArrowRight className="w-4 h-4" />
                  )}
                </motion.button>
              </motion.form>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </MotionConfig>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="font-alro-ui min-h-screen bg-[#f4f2ee] flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-[#4f40ac] border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}