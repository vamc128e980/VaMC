'use client';

import { useState, useEffect } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Cpu, Eye, EyeOff, ShieldCheck } from 'lucide-react';

export default function MegamindLoginPage() {
  const router = useRouter();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    try {
      localStorage.removeItem('vamc_megamind_auth_session_v1');
      localStorage.removeItem('vamc_megamind_custom_pwd_v1');
      sessionStorage.removeItem('vamc_megamind_auth_session_v1');
      sessionStorage.removeItem('vamc_megamind_custom_pwd_v1');
    } catch {
      // Ignore storage access errors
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
        if (active && res.ok && data?.authenticated) {
          window.location.replace('/megamind');
          return;
        }
      } catch {
        // Ignore network errors on initial check
      } finally {
        if (active) setCheckingSession(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || checkingSession) return;
    setError('');

    const cleanUser = username.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanUser || !cleanPass) {
      setError('Please enter both ID and password.');
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/megamind', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          action: 'step1',
          identifier: cleanUser,
          password: cleanPass,
          rememberMe,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data?.error || 'Invalid ID or password. Please try again.',
        );
      }

      setPassword('');
      window.location.replace('/megamind');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Invalid ID or password. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const disabledInput = submitting || checkingSession;

  return (
    <MotionConfig reducedMotion="user">
    <div
      data-portal="megamind"
      className="relative min-h-[100dvh] w-full overflow-x-clip overflow-y-auto bg-[#121212] text-[#FFFFFF] font-sans antialiased flex flex-col items-center justify-center px-4 py-8"
    >
      <div className="glass-bg" aria-hidden />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="neu-card relative z-10 w-full max-w-[410px] rounded-[28px] px-6 sm:px-8 pt-6 pb-8"
      >
        <div className="flex items-center justify-between mb-5">
          <button
            type="button"
            onClick={() => router.push('/')}
            className="glass-btn min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#B3B3B3] hover:text-[#FFFFFF] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#1DB954]" />
            <span>Hub</span>
          </button>
          <span className="glass-chip inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-semibold text-[#B3B3B3]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
            <span>Controller</span>
          </span>
        </div>

        <div className="flex flex-col items-center text-center mb-6">
          <div className="neu-icon-well w-14 h-14 flex items-center justify-center mb-4 text-[#1DB954]">
            <Cpu className="w-6 h-6 stroke-[2]" />
          </div>

          <h1 className="text-2xl sm:text-[26px] font-bold tracking-[0.14em] uppercase text-[#FFFFFF]">
            MEGAMIND
          </h1>
          <p className="text-xs text-[#B3B3B3] mt-1.5 font-medium">
            Welcome, please login to the system
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="glass-chip is-danger w-full mb-4 px-3.5 py-2.5 rounded-xl text-red-200 text-xs font-medium text-center space-y-1 flex-col"
          >
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4 text-xs">
          <div>
            <label
              htmlFor="megamind-username"
              className="block text-xs font-semibold text-white/90 mb-1.5"
            >
              ID
            </label>
            <input
              id="megamind-username"
              type="text"
              autoComplete="username"
              required
              disabled={disabledInput}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter Operator ID"
              className="glass-input h-11 rounded-lg px-3.5 text-xs text-white disabled:opacity-50"
            />
          </div>

          <div>
            <label
              htmlFor="megamind-password"
              className="block text-xs font-semibold text-white/90 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="megamind-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                disabled={disabledInput}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="glass-input h-11 rounded-lg pl-3.5 pr-11 text-xs text-white disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-lg glass-muted hover:text-white/90 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-0.5 text-[11px]">
            <label className="inline-flex items-center gap-2 py-1.5 text-[#B3B3B3] hover:text-[#FFFFFF] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-[#1DB954] cursor-pointer"
              />
              <span>Remember me</span>
            </label>

            <button
              type="button"
              onClick={() =>
                setError(
                  'Use Change Password inside Megamind Studio to update credentials.',
                )
              }
              className="py-1.5 text-[#727272] hover:text-[#FFFFFF] transition-colors cursor-pointer"
            >
              Forgot password?
            </button>
          </div>

          <button
            type="submit"
            disabled={disabledInput}
            className="glass-btn-primary w-full h-11 mt-1 rounded-full font-black text-xs uppercase tracking-wider transition-all cursor-pointer disabled:opacity-60"
          >
            {checkingSession
              ? 'Checking...'
              : submitting
              ? 'Entering...'
              : 'Login'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-white/[0.06] flex items-center justify-center gap-1.5 text-[11px] text-[#B3B3B3]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#1DB954]" />
          <span>
            Authorized <span className="font-joyboy text-[#FFFFFF]">JoyBoy</span> Controller Access Only
          </span>
        </div>
      </motion.div>

      <footer className="relative z-10 mt-8 text-[11px] font-semibold tracking-wider text-[#727272] uppercase">
        MEGAMIND ©2026
      </footer>
    </div>
    </MotionConfig>
  );
}
