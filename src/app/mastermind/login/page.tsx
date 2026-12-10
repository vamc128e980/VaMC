'use client';

import { useState, useEffect } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  LayoutGrid,
  Mail,
  Lock,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';

const orielSpring = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.85,
};

const orielQuickSpring = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 36,
  mass: 0.65,
};

export default function MastermindLoginPage() {
  const router = useRouter();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    try {
      localStorage.removeItem('vamc_mastermind_local_creds_v1');
    } catch {
      // Ignore
    }
    (async () => {
      try {
        const res = await fetch('/api/auth/mastermind', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const data = await res.json();
        if (active && res.ok && data?.authenticated) {
          window.location.replace('/mastermind');
          return;
        }
      } catch {
        // Ignore
      } finally {
        if (active) setCheckingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setErrorMsg('');
    setLoading(true);

    const cleanId = identifier.trim().toLowerCase();
    const cleanPass = password.trim();

    try {
      const res = await fetch('/api/auth/mastermind', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          identifier: cleanId,
          password: cleanPass,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Invalid Mastermind credentials.');
      }

      setPassword('');
      window.location.replace('/mastermind');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-portal="mastermind"
        className="min-h-[100dvh] w-full text-[#FFFFFF] flex items-center justify-center p-4 antialiased selection:bg-[#FF6D29] selection:text-[#FFFFFF] relative overflow-x-clip overflow-y-auto"
      >
        <div className="glass-bg" aria-hidden />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 55% at 14% 48%, rgba(255, 109, 41, 0.24) 0%, rgba(69, 48, 39, 0.25) 45%, rgba(22, 19, 22, 0) 78%)',
          }}
        />

        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={orielSpring}
          className="glass-card relative z-10 w-full max-w-sm rounded-[28px] p-6 sm:p-8 space-y-5"
        >
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => router.push('/')}
              className="glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[#BABABA] hover:text-[#FFFFFF] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Hub</span>
            </button>

            <span className="glass-chip inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold text-[#BABABA]">
              <ShieldCheck className="w-3 h-3 text-[#FF6D29]" />
              <span>Scrypt Auth</span>
            </span>
          </div>

          <div className="text-center space-y-1.5">
            <div className="glass w-12 h-12 rounded-2xl text-[#FFFFFF] flex items-center justify-center mx-auto">
              <LayoutGrid className="w-5 h-5 text-[#FF6D29]" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[#FFFFFF]">
              Mastermind Login
            </h1>
            <p className="text-xs text-[#BABABA]">
              <span className="font-deepthis text-[#FFFFFF]">Deepthi&apos;s</span> Control Panel Access
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="glass-chip is-danger w-full p-3 rounded-2xl text-[#FFFFFF] text-xs text-center space-y-1 flex-col"
            >
              <p>{errorMsg}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="mm-login-id"
                className="text-xs font-medium text-[#BABABA] block mb-1.5"
              >
                Mastermind ID
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#BABABA] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="mm-login-id"
                  type="text"
                  required
                  autoComplete="username"
                  disabled={loading || checkingSession}
                  placeholder="Enter Mastermind ID"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="glass-input min-h-[44px] rounded-full pl-10 pr-4 py-2.5 text-[#FFFFFF] text-sm disabled:opacity-50"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="mm-login-password"
                className="text-xs font-medium text-[#BABABA] block mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#BABABA] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="mm-login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  disabled={loading || checkingSession}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="glass-input min-h-[44px] rounded-full pl-10 pr-4 py-2.5 text-[#FFFFFF] text-sm disabled:opacity-50"
                />
              </div>
            </div>

            <motion.button
              type="submit"
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.97 }}
              transition={orielQuickSpring}
              disabled={loading || checkingSession}
              className="glass-btn-primary w-full min-h-[44px] mt-2 py-3 rounded-full font-semibold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <span>
                {checkingSession
                  ? 'Checking...'
                  : loading
                  ? 'Signing in...'
                  : 'Sign In'}
              </span>
              {!loading && !checkingSession && (
                <ArrowRight className="w-4 h-4" />
              )}
            </motion.button>
          </form>
        </motion.div>
      </div>
    </MotionConfig>
  );
}
