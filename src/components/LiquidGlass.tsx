'use client';

import type { ReactNode } from 'react';
import { MotionConfig } from 'framer-motion';

export function GlassMotionRoot({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

export const IOS_EASE = [0.22, 1, 0.36, 1] as const;

export const IOS_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 32,
  mass: 0.75,
};

export const IOS_TAP_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 30,
};

export const listContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.02,
    },
  },
};

export const listItemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.32, ease: IOS_EASE },
  },
};

/**
 * Optional SVG displacement filter for subtle Liquid Glass optical refraction.
 * Browsers without SVG backdrop-filter support (Safari / Firefox) fall back cleanly via CSS.
 */
export function LiquidGlassDefs() {
  return (
    <svg
      aria-hidden="true"
      width="0"
      height="0"
      className="fixed w-0 h-0 pointer-events-none overflow-hidden"
    >
      <defs>
        <filter
          id="liquid-glass-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.012 0.012"
            numOctaves="2"
            seed="7"
            result="noise"
          />
          <feGaussianBlur in="noise" stdDeviation="2" result="softNoise" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="softNoise"
            scale="3"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}

export function GlassSkeleton({ className = 'h-16 w-full rounded-[20px]' }: { className?: string }) {
  return <div aria-hidden="true" className={`glass-skeleton ${className}`} />;
}

export function GlassGridSkeleton({
  count = 6,
  colsClass = 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  cardHeight = 'h-32',
}: {
  count?: number;
  colsClass?: string;
  cardHeight?: string;
}) {
  return (
    <div
      role="status"
      aria-label="Loading content"
      className={`grid ${colsClass} gap-3.5 sm:gap-4`}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={`glass rounded-[22px] p-4 space-y-3 ${cardHeight} flex flex-col justify-between`}
        >
          <div className="flex items-center justify-between gap-3">
            <GlassSkeleton className="h-4 w-28 rounded-full" />
            <GlassSkeleton className="h-5 w-14 rounded-full" />
          </div>
          <GlassSkeleton className="h-3.5 w-3/4 rounded-full" />
          <GlassSkeleton className="h-3 w-1/2 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function MobileScreenShell({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="mobile-shell-stage">
      <div className={`mobile-shell-frame ${className}`}>{children}</div>
    </div>
  );
}
