'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

export type SupportedLangCode = 'en' | 'te' | 'hi';
export type LanguageToggleVariant = 'table' | 'deepthis' | 'joyboy' | 'qr';

interface LanguageToggleProps {
  variant: LanguageToggleVariant;
  layoutIdSuffix?: string;
}

const LANG_OPTIONS: ReadonlyArray<{
  code: SupportedLangCode;
  label: string;
  title: string;
}> = [
  { code: 'en', label: 'EN', title: 'English' },
  { code: 'te', label: 'Tel', title: 'తెలుగు (Telugu)' },
  { code: 'hi', label: 'Hin', title: 'हिन्दी (Hindi)' },
];

const LANG_STORAGE_KEY = 'vamc_preferred_lang_v1';

declare global {
  interface Window {
    google?: {
      translate?: {
        TranslateElement?: new (
          options: {
            pageLanguage: string;
            includedLanguages?: string;
            autoDisplay?: boolean;
          },
          elementId: string,
        ) => unknown;
      };
    };
    googleTranslateElementInit?: () => void;
  }
}

function readGoogTransCookie(): SupportedLangCode {
  if (typeof document === 'undefined') return 'en';
  const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
  if (match && match[1]) {
    const val = decodeURIComponent(match[1]);
    if (val.endsWith('/te')) return 'te';
    if (val.endsWith('/hi')) return 'hi';
    if (val.endsWith('/en')) return 'en';
  }
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'te' || saved === 'hi' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

function writeGoogTransCookie(code: SupportedLangCode) {
  if (typeof document === 'undefined') return;
  const host = window.location.hostname;
  if (code === 'en') {
    document.cookie = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=${host};`;
    document.cookie = 'googtrans=/en/en; path=/;';
  } else {
    const value = `/en/${code}`;
    document.cookie = `googtrans=${value}; path=/;`;
    if (host && host !== 'localhost') {
      document.cookie = `googtrans=${value}; path=/; domain=${host};`;
    }
  }
  try {
    localStorage.setItem(LANG_STORAGE_KEY, code);
  } catch {
    // Ignore storage errors
  }
}

let pendingTranslatePollTimer: number | null = null;
let pendingLangSwitchTimer: number | null = null;

function applyGoogleTranslateLanguage(code: SupportedLangCode) {
  if (typeof document === 'undefined') return;
  if (pendingTranslatePollTimer !== null) {
    window.clearInterval(pendingTranslatePollTimer);
    pendingTranslatePollTimer = null;
  }
  if (pendingLangSwitchTimer !== null) {
    window.clearTimeout(pendingLangSwitchTimer);
    pendingLangSwitchTimer = null;
  }
  writeGoogTransCookie(code);

  const trySelect = (): boolean => {
    const combo = document.querySelector(
      'select.goog-te-combo',
    ) as HTMLSelectElement | null;
    if (!combo) return false;

    if (code === 'en') {
      const hasEnOpt = Array.from(combo.options).some(
        (opt) => opt.value === 'en' || opt.value === '',
      );
      if (!hasEnOpt) return false;

      const bannerFrame = document.querySelector(
        'iframe.goog-te-banner-frame, iframe.VIpgJd-ZVi9od-ORHb-OEVmcd',
      ) as HTMLIFrameElement | null;
      try {
        const restoreBtn =
          bannerFrame?.contentDocument?.getElementById(':1.restore') ||
          bannerFrame?.contentDocument?.querySelector<HTMLElement>(
            'button[id*="restore"]',
          );
        restoreBtn?.click();
      } catch {
        // Cross-origin frame access ignored
      }

      combo.value = '';
      combo.dispatchEvent(new Event('change', { bubbles: true }));
      if (document.documentElement.classList.contains('translated-ltr')) {
        combo.value = 'en';
        combo.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }

    const hasTargetOption = Array.from(combo.options).some(
      (opt) => opt.value === code,
    );
    if (!hasTargetOption) return false;

    if (combo.value === code) {
      // Force re-translation when switching routes with an already-active language
      combo.value = 'en';
      combo.dispatchEvent(new Event('change', { bubbles: true }));
      pendingLangSwitchTimer = window.setTimeout(() => {
        pendingLangSwitchTimer = null;
        combo.value = code;
        combo.dispatchEvent(new Event('change', { bubbles: true }));
      }, 60);
    } else {
      combo.value = code;
      combo.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  };

  if (trySelect()) return;

  let attempts = 0;
  pendingTranslatePollTimer = window.setInterval(() => {
    attempts += 1;
    if (trySelect() || attempts >= 40) {
      if (pendingTranslatePollTimer !== null) {
        window.clearInterval(pendingTranslatePollTimer);
        pendingTranslatePollTimer = null;
      }
    }
  }, 150);
}

function ensureGoogleTranslateScript() {
  if (typeof document === 'undefined') return;

  let hostDiv = document.getElementById('google_translate_element');
  if (!hostDiv) {
    hostDiv = document.createElement('div');
    hostDiv.id = 'google_translate_element';
    hostDiv.setAttribute('aria-hidden', 'true');
    hostDiv.style.position = 'fixed';
    hostDiv.style.left = '-9999px';
    hostDiv.style.top = '0px';
    hostDiv.style.width = '1px';
    hostDiv.style.height = '1px';
    hostDiv.style.overflow = 'hidden';
    hostDiv.style.opacity = '0.01';
    hostDiv.style.pointerEvents = 'none';
    document.body.appendChild(hostDiv);
  }

  const initElement = () => {
    const container = document.getElementById('google_translate_element');
    if (
      container &&
      !container.hasChildNodes() &&
      window.google?.translate?.TranslateElement
    ) {
      new window.google.translate.TranslateElement(
        {
          pageLanguage: 'en',
          includedLanguages: 'en,te,hi',
          autoDisplay: false,
        },
        'google_translate_element',
      );
    }
  };

  window.googleTranslateElementInit = () => {
    initElement();
    const current = readGoogTransCookie();
    if (current !== 'en') {
      window.setTimeout(() => applyGoogleTranslateLanguage(current), 200);
    }
  };

  if (window.google?.translate?.TranslateElement) {
    initElement();
    return;
  }

  if (!document.getElementById('google-translate-script')) {
    const script = document.createElement('script');
    script.id = 'google-translate-script';
    script.src =
      'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
    script.async = true;
    document.body.appendChild(script);
  }
}

const VARIANT_CLASSES: Record<
  LanguageToggleVariant,
  {
    shell: string;
    activePill: string;
    activeText: string;
    inactiveText: string;
  }
> = {
  table: {
    shell:
      'bg-black/65 border border-[#D4AF37]/35 shadow-[inset_0_1px_0_rgba(252,246,186,0.2)] font-mono',
    activePill: 'bg-[#D4AF37] shadow-[0_2px_10px_rgba(212,175,55,0.45)]',
    activeText: 'text-black font-black',
    inactiveText: 'text-[#FCF6BA]/80 hover:text-white font-bold',
  },
  deepthis: {
    shell:
      'glass glass-nav-pill bg-[#EFE3D0]/75 border border-[#4A2C1D]/30',
    activePill: 'bg-[#5C341F] shadow-xs',
    activeText: 'text-[#FDF7EE] font-bold',
    inactiveText: 'text-[#4A2C1D]/80 hover:text-[#2D1B12] font-semibold',
  },
  joyboy: {
    shell: 'glass glass-nav-pill border border-[#FF6B2B]/55',
    activePill: 'bg-[#C54A17] shadow-[0_4px_12px_rgba(197,74,23,0.3)]',
    activeText: 'text-white font-bold',
    inactiveText: 'text-[#533B20] hover:text-[#060504] font-semibold',
  },
  qr: {
    shell: 'glass glass-nav-pill border border-[color:var(--edge)]',
    activePill: 'bg-[#e8604c] shadow-[0_3px_10px_rgba(232,96,76,0.35)]',
    activeText: 'text-white font-bold',
    inactiveText: 'text-[color:var(--ink2)] hover:text-[color:var(--ink)] font-semibold',
  },
};

export function LanguageToggle({
  variant,
  layoutIdSuffix = variant,
}: LanguageToggleProps) {
  const [lang, setLang] = useState<SupportedLangCode>('en');

  useEffect(() => {
    const initial = readGoogTransCookie();
    setLang(initial);
    ensureGoogleTranslateScript();
    if (initial !== 'en') {
      applyGoogleTranslateLanguage(initial);
    }
  }, []);

  const styles = VARIANT_CLASSES[variant];

  const handleSelect = (next: SupportedLangCode) => {
    if (next === lang && next === 'en') {
      applyGoogleTranslateLanguage('en');
      return;
    }
    const wasTranslated = lang !== 'en' && next === 'en';
    setLang(next);
    applyGoogleTranslateLanguage(next);

    // If reverting from Google-translated DOM back to clean original English,
    // ensure pristine English strings are restored even if script frame restore is blocked.
    if (wasTranslated && document.documentElement.classList.contains('translated-ltr')) {
      window.setTimeout(() => {
        if (document.documentElement.classList.contains('translated-ltr')) {
          window.location.reload();
        }
      }, 280);
    }
  };

  return (
    <div
      translate="no"
      role="group"
      aria-label="Language switcher"
      className={`notranslate inline-flex items-center gap-0.5 p-0.5 rounded-full shrink-0 ${styles.shell}`}
    >
      {LANG_OPTIONS.map((opt) => {
        const active = lang === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            title={opt.title}
            aria-pressed={active}
            onClick={() => handleSelect(opt.code)}
            className={`relative z-10 px-2.5 py-1 rounded-full text-[11px] leading-none transition-colors cursor-pointer min-h-[30px] flex items-center justify-center ${
              active ? styles.activeText : styles.inactiveText
            }`}
          >
            {active && (
              <motion.span
                layoutId={`lang-toggle-pill-${layoutIdSuffix}`}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 32,
                  mass: 0.7,
                }}
                className={`absolute inset-0 rounded-full -z-10 ${styles.activePill}`}
              />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
