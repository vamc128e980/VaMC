'use client';

import { useEffect, useRef } from 'react';

/* ------------------------------------------------------------------ *
 *  LiveScene – Painterly Anime Lakeside Scenery (Shinkai / Ghibli)
 *  - Multi-stop cerulean/peach/sunset/starry skies + god rays + Milky Way
 *  - Sculpted sunlit & lavender-shadowed anime cumulus & wispy cirrus clouds
 *  - 3 layered atmospheric mountain ridges + valley mist
 *  - Lush foliage-cluster trees & sakura blossom trees on mossy/stone banks
 *  - Wooden pier with dusk-lit lantern, cel-shaded bunny, lotus lily pads,
 *    hopping frog, hovering dragonflies, skimming swallows & diamond water glitter
 *  - C2 quintic fBm noise + second-order spring physics + non-repeating events
 *  - Test helpers:  ?hour=17.8   ?hour=22   ?rain=1
 * ------------------------------------------------------------------ */

type RGB = [number, number, number];

const hex = (h: string): RGB => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};
const quintic = (t: number) => {
  const x = clamp(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const damp = (cur: number, tgt: number, lambda: number, dt: number) =>
  lerp(cur, tgt, 1 - Math.exp(-lambda * dt));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const rint = (a: number, b: number) => Math.floor(rnd(a, b + 1));
const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const css = (c: RGB, a = 1) =>
  `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const TAU = Math.PI * 2;

/* C2-continuous quintic noise table — fresh random world per visit */
const N_SIZE = 4096;
const NT = Array.from({ length: N_SIZE }, () => Math.random());
const vn = (x: number) => {
  const i = Math.floor(x);
  const f = x - i;
  const idx0 = ((i % N_SIZE) + N_SIZE) % N_SIZE;
  const idx1 = (idx0 + 1) % N_SIZE;
  const t = quintic(f);
  return NT[idx0] + (NT[idx1] - NT[idx0]) * t;
};
const fbm = (x: number) =>
  (vn(x) * 0.56 + vn(x * 2.13 + 17.3) * 0.29 + vn(x * 4.71 + 41.9) * 0.15 - 0.5) * 2.2;

const BASE = {
  treeDeep: '#214842',
  treeMid: '#3a7259',
  treeLight: '#7eb96e',
  treeRim: '#cde789',
  sakuraDark: '#c96f86',
  sakuraMid: '#f4a9bd',
  sakuraLight: '#ffe3ec',
  trunk: '#573c32',
  trunkHi: '#856050',
  grass: '#6cad6b',
  grassTip: '#b6db7e',
  grassD: '#386c4d',
  dirt: '#6d5445',
  dirtD: '#44332b',
  stone: '#7b878c',
  stoneHi: '#aeb8bc',
  cloudHi: '#fffdf7',
  cloudMid: '#e6eff8',
  cloudSh: '#9bb0cb',
  mtnFar: '#7d9ec4',
  mtnMid: '#58829a',
  mtnNear: '#3b6a67',
  wood: '#b07b50',
  woodHi: '#d8a677',
  woodD: '#6a4630',
  rod: '#533524',
  bW: '#fffaf3',
  bS: '#dcd3c7',
  bP: '#f4a4ad',
  bJ: '#e45c47',
  bJD: '#b63e30',
  leafA: '#ffbfd2',
  leafB: '#ffd86f',
  leafC: '#8ad17a',
  bird: '#253944',
  waterTop: '#5aaed0',
  waterMid: '#2d7a94',
  waterDeep: '#184961',
  waterL: '#e8fbff',
  waterD: '#15475e',
  pad: '#4d9b6b',
  padD: '#2f6c4a',
  reed: '#7a5236',
};
type PalKey = keyof typeof BASE;
const BASE_RGB = Object.fromEntries(
  (Object.keys(BASE) as PalKey[]).map((k) => [k, hex(BASE[k])]),
) as Record<PalKey, RGB>;
const NIGHT_C = hex('#09132b');
const WARM_C = hex('#ff9157');

interface SkyStops {
  h: number;
  zenith: RGB;
  mid: RGB;
  low: RGB;
  horizon: RGB;
}

const SKY: SkyStops[] = [
  { h: 0, zenith: hex('#040817'), mid: hex('#0b1736'), low: hex('#162a52'), horizon: hex('#203b66') },
  { h: 4.8, zenith: hex('#050a1c'), mid: hex('#0e1c40'), low: hex('#1b315c'), horizon: hex('#2a4572') },
  { h: 6.2, zenith: hex('#2f4c85'), mid: hex('#6c76ad'), low: hex('#d98fa2'), horizon: hex('#ffd59e') },
  { h: 8.2, zenith: hex('#2676d1'), mid: hex('#61b2eb'), low: hex('#a9e0f2'), horizon: hex('#f7f1db') },
  { h: 15.8, zenith: hex('#1e6ec9'), mid: hex('#5cb0eb'), low: hex('#aee2f4'), horizon: hex('#faf2de') },
  { h: 17.6, zenith: hex('#374e94'), mid: hex('#91669b'), low: hex('#eb8878'), horizon: hex('#ffcf87') },
  { h: 18.8, zenith: hex('#161b48'), mid: hex('#56356b'), low: hex('#c45b68'), horizon: hex('#f79d65') },
  { h: 20.1, zenith: hex('#050a1c'), mid: hex('#0e1c40'), low: hex('#1b315c'), horizon: hex('#264069') },
  { h: 24, zenith: hex('#040817'), mid: hex('#0b1736'), low: hex('#162a52'), horizon: hex('#203b66') },
];

function skyAt(h: number) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const a = SKY[i];
    const b = SKY[i + 1];
    if (h >= a.h && h <= b.h) {
      const t = smooth((h - a.h) / (b.h - a.h || 1));
      return {
        zenith: mix(a.zenith, b.zenith, t),
        mid: mix(a.mid, b.mid, t),
        low: mix(a.low, b.low, t),
        horizon: mix(a.horizon, b.horizon, t),
      };
    }
  }
  return { zenith: SKY[0].zenith, mid: SKY[0].mid, low: SKY[0].low, horizon: SKY[0].horizon };
}

type Mood = 'wander' | 'idle' | 'dart' | 'follow' | 'surface' | 'bobber';
interface Spring {
  p: number;
  v: number;
}
interface FoliageCluster {
  ox: number;
  oy: number;
  rx: number;
  ry: number;
  layer: 0 | 1 | 2;
  ph: number;
}
interface Tree {
  x: number;
  h: number;
  w: number;
  isSakura: boolean;
  lean: number;
  phase: number;
  k: number;
  sway: Spring;
  clusters: FoliageCluster[];
}
interface Blade {
  x: number;
  h: number;
  phase: number;
  col: PalKey;
  hasReed: boolean;
}
interface Flower {
  x: number;
  h: number;
  phase: number;
  col: string;
}
interface CloudPuff {
  dx: number;
  dy: number;
  rx: number;
  ry: number;
  ph: number;
}
interface Cloud {
  x: number;
  y: number;
  puffs: CloudPuff[];
  w: number;
  h: number;
  speed: number;
  wakeAt: number;
  ph: number;
  isCirrus: boolean;
}
interface Fish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ang: number;
  angVel: number;
  tx: number;
  ty: number;
  speed: number;
  next: number;
  burst: number;
  size: number;
  tail: number;
  col: RGB;
  air: boolean;
  mood: Mood;
  moodUntil: number;
  follow: Fish | null;
  bloops: number;
  pref: number;
  turn: number;
}
interface Big {
  x: number;
  y: number;
  dir: number;
  L: number;
  sp: number;
  tail: number;
}
interface Ripple {
  x: number;
  y: number;
  r: number;
  max: number;
  sp: number;
  a: number;
}
interface Bubble {
  x: number;
  y: number;
  vy: number;
  r: number;
  ph: number;
  life: number;
}
interface Petal {
  x: number;
  y: number;
  vy: number;
  phase: number;
  rot: number;
  col: PalKey;
  floating: boolean;
  life: number;
}
interface SeedFluff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ph: number;
  life: number;
  max: number;
}
interface Bird {
  x: number;
  y: number;
  vx: number;
  ph: number;
  rate: number;
  rateT: number;
  bob: number;
  s: number;
}
interface Swooper {
  x: number;
  y: number;
  dir: number;
  startX: number;
  span: number;
  t: number;
  dur: number;
  touched: boolean;
  wing: number;
}
interface Firefly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ph: number;
  on: boolean;
  next: number;
  glow: number;
}
interface Star {
  x: number;
  y: number;
  r: number;
  cur: number;
  tgt: number;
  next: number;
  warm: boolean;
}
interface Streak {
  x: number;
  y: number;
  len: number;
  life: number;
  max: number;
  sp: number;
}
interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}
interface Glint {
  x: number;
  y: number;
  life: number;
  max: number;
  size: number;
  star: boolean;
}
interface Butterfly {
  x: number;
  y: number;
  tx: number;
  ty: number;
  ph: number;
  rate: number;
  col: string;
  life: number;
  next: number;
}
interface Dragonfly {
  x: number;
  y: number;
  tx: number;
  ty: number;
  vx: number;
  vy: number;
  ph: number;
  state: 'cruise' | 'hover' | 'perch' | 'leave';
  stateUntil: number;
  life: number;
  perchPadIdx?: number;
}
interface LilyPad {
  x: number;
  yOff: number;
  r: number;
  rot: number;
  ph: number;
  hasLotus: boolean;
}
interface Frog {
  padIdx: number;
  x: number;
  y: number;
  vy: number;
  jumpFrom: number;
  jumpTo: number;
  jumpT: number;
  jumping: boolean;
  blink: number;
  croak: number;
  nextAction: number;
  dir: number;
  gaze: Spring;
}
interface Note {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  ch: string;
  s: number;
}
interface Rain {
  x: number;
  y: number;
  vy: number;
  ly: number;
}
type NibKind = 'tap' | 'double' | 'sink' | 'yank';

const stepSpring = (s: Spring, target: number, freq: number, zeta: number, dt: number) => {
  const f = freq;
  const accel = f * f * (target - s.p) - 2 * zeta * f * s.v;
  s.v += accel * dt;
  s.p += s.v * dt;
  return s.p;
};

export default function LiveScene() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduce = motionQuery.matches;
    const qp = new URLSearchParams(window.location.search);
    const fh = parseFloat(qp.get('hour') || '');
    const forceH = Number.isNaN(fh) ? null : fh;
    const fr = qp.get('rain');
    const forceRain = fr === null ? null : clamp(parseFloat(fr) || 0, 0, 1);

    const hourNow = () => {
      if (forceH !== null) return forceH;
      const d = new Date();
      return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    };

    const sch: Record<string, number> = {};
    const due = (key: string, lo: number, hi: number, now: number) => {
      if (sch[key] === undefined) {
        sch[key] = now + rnd(lo, hi);
        return false;
      }
      if (now >= sch[key]) {
        sch[key] = now + rnd(lo, hi);
        return true;
      }
      return false;
    };

    let W = 0,
      H = 0,
      k = 1,
      waterY = 0,
      rows = 0,
      yb = 0,
      bankL = 0,
      bankR = 0,
      dockX = 0,
      dockW = 0,
      dockTop = 0;

    let trees: Tree[] = [],
      blades: Blade[] = [],
      flowers: Flower[] = [],
      clouds: Cloud[] = [],
      fish: Fish[] = [],
      bigs: Big[] = [],
      ripples: Ripple[] = [],
      bubbles: Bubble[] = [],
      petals: Petal[] = [],
      fluff: SeedFluff[] = [],
      birds: Bird[] = [],
      swoopers: Swooper[] = [],
      flies: Firefly[] = [],
      stars: Star[] = [],
      streaks: Streak[] = [],
      drops: Drop[] = [],
      glints: Glint[] = [],
      flutters: Butterfly[] = [],
      dragonflies: Dragonfly[] = [],
      pads: LilyPad[] = [],
      notes: Note[] = [],
      rdrops: Rain[] = [],
      stones: { x: number; y: number; rx: number; ry: number; rot: number }[] = [];
    let frog: Frog | null = null;
    let shoot: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
    let hp0 = 0,
      hp1 = 0,
      hp2 = 0,
      hp3 = 0;
    let P = {} as Record<PalKey, string>;

    /* atmospheric / physical state */
    let windTarget = 0.28,
      gustTarget = 0,
      windNow = 0.28;
    const windSpring: Spring = { p: 0.28, v: 0 };
    const gustSpring: Spring = { p: 0, v: 0 };
    const wph = [0, 0, 0, 0, 0, 0, 0];
    const WSP = [0.75, -0.58, 0.94, -0.44, 1.08, -0.66, 0.51];
    let rain = 0,
      rainTarget = 0,
      rainEnd = 0,
      rainAcc = 0,
      rainbowT = 0,
      rainbowMax = 1,
      mistBoost = 0;

    /* bunny & fishing springs */
    let nib: { t: number; dur: number; kind: NibKind } | null = null;
    let tug = 0,
      bobDrift = 0,
      blink = 0,
      blinkQueue = 0,
      twitch = 0,
      twitchSide = 0;
    let gazeTarget = 0;
    const gazeSpring: Spring = { p: 0, v: 0 };
    const earLSpring: Spring = { p: -0.12, v: 0 };
    const earRSpring: Spring = { p: 0.2, v: 0 };
    const bobBuoySpring: Spring = { p: 0, v: 0 };
    const pointerPos = { x: -9999, y: -9999, active: false };
    let yawnT = 0,
      humUntil = 0,
      drowseUntil = 0,
      noteAcc = 0,
      leanForward = 0;
    let bobOff = 3.6,
      bobFrom = 3.6,
      bobTo = 3.6,
      castT = -1,
      castDur = 1.2,
      castSplashed = false;

    /* 3 layered painterly mountain silhouettes */
    const mtnFar = (x: number) =>
      k *
      (128 +
        58 * Math.sin(x * 0.0026 + hp0) +
        32 * Math.sin(x * 0.0068 + hp1) +
        14 * fbm(x * 0.012 + hp3));
    const mtnMid = (x: number) =>
      k *
      (84 +
        36 * Math.sin(x * 0.0041 + hp1) +
        20 * Math.sin(x * 0.0105 + hp2) +
        10 * fbm(x * 0.018 + hp0));
    const hillNear = (x: number) =>
      k * (44 + 19 * Math.sin(x * 0.0058 + hp2) + 11 * Math.sin(x * 0.015 + hp0));

    const makeCloud = (initial: boolean, now: number, forceCirrus = false): Cloud => {
      const isCirrus = forceCirrus || Math.random() < 0.28;
      if (isCirrus) {
        const w = rnd(140, 260) * k;
        return {
          x: initial ? rnd(-80, W) : -w - rnd(30, 140),
          y: rnd(waterY * 0.08, waterY * 0.34),
          puffs: [
            { dx: 0, dy: 0, rx: w * 0.36, ry: 6 * k, ph: rnd(0, 50) },
            { dx: w * 0.28, dy: -4 * k, rx: w * 0.32, ry: 5 * k, ph: rnd(0, 50) },
            { dx: w * 0.56, dy: 2 * k, rx: w * 0.26, ry: 4 * k, ph: rnd(0, 50) },
          ],
          w,
          h: 16 * k,
          speed: rnd(0.45, 0.9),
          wakeAt: initial ? 0 : now + rnd(1, 18),
          ph: rnd(0, 100),
          isCirrus: true,
        };
      }

      const sc = rnd(0.95, 1.85) * k;
      const count = rint(6, 9);
      const puffs: CloudPuff[] = [];
      let cx = 0;
      let maxH = 0;
      for (let i = 0; i < count; i++) {
        const arc = Math.sin(((i + 0.5) / count) * Math.PI);
        const rx = rnd(24, 48) * sc * (0.65 + arc * 0.65);
        const ry = rx * rnd(0.75, 0.98);
        const dy = -arc * rnd(26, 56) * sc - rnd(-6, 8) * sc;
        puffs.push({ dx: cx, dy, rx, ry, ph: rnd(0, 100) });
        maxH = Math.max(maxH, -dy + ry);
        cx += rx * rnd(0.62, 0.95);
      }
      return {
        x: initial ? rnd(-120, W) : -cx - rnd(50, 220),
        y: rnd(waterY * 0.22, waterY * 0.54),
        puffs,
        w: cx,
        h: maxH,
        speed: rnd(0.35, 1.05),
        wakeAt: initial ? 0 : now + rnd(1, 20),
        ph: rnd(0, 100),
        isCirrus: false,
      };
    };

    const makeFish = (): Fish => ({
      x: rnd(24, Math.max(40, W - 24)),
      y: rnd(waterY + 18 * k, Math.max(waterY + 24 * k, H - 14 * k)),
      vx: rnd(-18, 18),
      vy: 0,
      ang: 0,
      angVel: 0,
      tx: rnd(24, Math.max(40, W - 24)),
      ty: rnd(waterY + 18 * k, Math.max(waterY + 24 * k, H - 14 * k)),
      speed: rnd(24, 58) * k,
      next: performance.now() / 1000 + rnd(1.5, 6),
      burst: 0,
      size: rnd(14, 29) * k,
      tail: rnd(0, 6),
      col: hex(pick(['#f4844a', '#f5c452', '#e8f4fa', '#eb5f4b', '#f2a1a8'])),
      air: false,
      mood: 'wander',
      moodUntil: performance.now() / 1000 + rnd(2, 9),
      follow: null,
      bloops: 0,
      pref: rnd(0.08, 0.92),
      turn: rnd(1.5, 3.2),
    });

    const build = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 640 ? 1.5 : 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      k = clamp(Math.min(W / 1100, H / 800), 0.6, 1.5);
      waterY = H * 0.78;
      rows = H - waterY;
      yb = waterY - 28 * k;
      bankL = W * rnd(0.16, 0.22);
      bankR = W - W * rnd(0.16, 0.22);
      dockW = 152 * k;
      dockX = clamp(W * rnd(0.32, 0.48), bankL + 20, Math.max(bankL + 20, bankR - 330 * k));
      dockTop = waterY - 10 * k;
      hp0 = rnd(0, 6);
      hp1 = rnd(0, 6);
      hp2 = rnd(0, 6);
      hp3 = rnd(0, 6);
      bobOff = bobFrom = bobTo = rnd(2.8, 5);

      const mkTrees = (x0: number, x1: number) => {
        const out: Tree[] = [];
        let x = x0 + rnd(12, 28);
        let idx = 0;
        while (x < x1 - 12) {
          const h = H * rnd(0.19, 0.34);
          const w = h * rnd(0.55, 0.72);
          const isSakura = idx % 3 === 1 || Math.random() < 0.28;
          const clusters: FoliageCluster[] = [];
          const clusterCount = rint(10, 14);
          for (let c = 0; c < clusterCount; c++) {
            const tPos = c / Math.max(1, clusterCount - 1);
            const yFrac = 0.26 + tPos * 0.56;
            const spread = (1 - (1 - tPos) * 0.4) * w * 0.42;
            const ox = rnd(-spread, spread);
            const oy = -h * yFrac + rnd(-h * 0.06, h * 0.06);
            const rx = w * rnd(0.24, 0.38);
            const ry = rx * rnd(0.72, 0.94);
            const layer: 0 | 1 | 2 = oy < -h * 0.66 ? 2 : oy < -h * 0.48 ? 1 : 0;
            clusters.push({ ox, oy, rx, ry, layer, ph: rnd(0, 50) });
          }
          clusters.sort((a, b) => a.layer - b.layer);
          out.push({
            x,
            h,
            w,
            isSakura,
            lean: rnd(-0.08, 0.08),
            phase: rnd(0, 6.28),
            k: rnd(0.8, 1.25),
            sway: { p: 0, v: 0 },
            clusters,
          });
          x += w * rnd(0.45, 0.66);
          idx++;
        }
        return out;
      };
      trees = [...mkTrees(0, bankL), ...mkTrees(bankR, W)];

      stones = [
        { x: bankL - 12 * k, y: waterY + 1 * k, rx: 16 * k, ry: 7 * k, rot: -0.1 },
        { x: bankL - 28 * k, y: waterY + 3 * k, rx: 10 * k, ry: 5 * k, rot: 0.15 },
        { x: bankR + 14 * k, y: waterY + 2 * k, rx: 15 * k, ry: 6.5 * k, rot: 0.12 },
        { x: bankR + 30 * k, y: waterY + 4 * k, rx: 9 * k, ry: 4.5 * k, rot: -0.18 },
      ];

      blades = [];
      flowers = [];
      const fill = (x0: number, x1: number) => {
        for (let x = x0; x < x1; x += rnd(3, 5.5)) {
          blades.push({
            x,
            h: rnd(9, 26) * k,
            phase: rnd(0, 100),
            col: pick<PalKey>(['grass', 'grassD', 'grassTip']),
            hasReed: Math.random() < 0.08,
          });
        }
        for (let i = 0, n = Math.max(2, Math.round((x1 - x0) / 40)); i < n; i++) {
          flowers.push({
            x: rnd(x0 + 6, x1 - 6),
            h: rnd(20, 36) * k,
            phase: rnd(0, 100),
            col: pick(['#f06078', '#ffd36b', '#fff5ea', '#ff9ebd']),
          });
        }
      };
      fill(2, bankL - W * 0.02);
      fill(bankR + W * 0.02, W - 2);

      pads = [];
      const padCandidates = [
        rnd(bankL + 24 * k, Math.max(bankL + 40 * k, dockX - 28 * k)),
        rnd(dockX + dockW + 38 * k, Math.max(dockX + dockW + 56 * k, bankR - 26 * k)),
        rnd(dockX + dockW + 72 * k, Math.max(dockX + dockW + 90 * k, bankR - 18 * k)),
      ];
      padCandidates.forEach((px, idx) => {
        if (px > bankL + 10 && px < bankR - 10) {
          pads.push({
            x: px,
            yOff: rnd(12, 28) * k + (idx % 2) * 8 * k,
            r: rnd(12, 18) * k,
            rot: rnd(-0.6, 0.6),
            ph: rnd(0, 100),
            hasLotus: idx === 1 || Math.random() < 0.4,
          });
        }
      });

      const now = performance.now() / 1000;
      frog =
        pads.length > 0
          ? {
              padIdx: 0,
              x: pads[0].x,
              y: waterY + pads[0].yOff,
              vy: 0,
              jumpFrom: pads[0].x,
              jumpTo: pads[0].x,
              jumpT: 0,
              jumping: false,
              blink: 0,
              croak: 0,
              nextAction: now + rnd(4, 14),
              dir: 1,
              gaze: { p: 0, v: 0 },
            }
          : null;

      clouds = [
        ...Array.from({ length: clamp(Math.round(W / 320), 3, 5) }, () => makeCloud(true, now, false)),
        ...Array.from({ length: 2 }, () => makeCloud(true, now, true)),
      ];
      fish = Array.from({ length: clamp(Math.round(W / 150), 5, 11) }, makeFish);
      stars = Array.from({ length: Math.round(W * waterY * 0.00016) }, () => ({
        x: rnd(0, W),
        y: rnd(0, waterY * 0.78),
        r: rnd(0.5, 1.5),
        cur: rnd(0.2, 1),
        tgt: rnd(0.2, 1),
        next: now + rnd(0.3, 3),
        warm: Math.random() < 0.25,
      }));
      flies = Array.from({ length: 24 }, () => ({
        x: rnd(0, W),
        y: rnd(waterY * 0.48, waterY - 8),
        vx: 0,
        vy: 0,
        ph: rnd(0, 100),
        on: Math.random() < 0.5,
        next: now + rnd(0.3, 3),
        glow: 0,
      }));
      ripples = [];
      bubbles = [];
      petals = [];
      fluff = [];
      birds = [];
      swoopers = [];
      streaks = [];
      drops = [];
      glints = [];
      flutters = [];
      dragonflies = [];
      notes = [];
      rdrops = [];
      bigs = [];
    };

    /* ---------- helpers ---------- */
    const ripple = (x: number, y: number, max = rnd(30, 60), a = 0.7) => {
      if (ripples.length > 90) ripples.shift();
      ripples.push({
        x,
        y: Math.max(y, waterY + 3 * k),
        r: 2,
        max: max * k,
        sp: rnd(24, 44) * k,
        a,
      });
    };
    const splash = (x: number) => {
      for (let i = 0; i < 9; i++) {
        if (drops.length > 48) drops.shift();
        drops.push({
          x,
          y: waterY + 2,
          vx: rnd(-70, 70) * k,
          vy: -rnd(120, 260) * k,
          life: rnd(0.5, 0.9),
        });
      }
      ripple(x, waterY + 6 * k, rnd(50, 80), 0.9);
      ripple(x, waterY + 6 * k, rnd(30, 45), 0.6);
    };
    const spawnBubble = (x: number, y: number) => {
      if (bubbles.length > 40) bubbles.shift();
      bubbles.push({
        x: x + rnd(-4, 4) * k,
        y,
        vy: rnd(22, 42) * k,
        r: rnd(1.3, 3) * k,
        ph: rnd(0, 100),
        life: 1,
      });
    };
    const launchFish = (f: Fish, x: number) => {
      f.air = true;
      f.x = x;
      f.y = waterY + 10 * k;
      f.vy = -rnd(380, 580) * k;
      f.vx = rnd(45, 120) * k * (Math.random() < 0.5 ? -1 : 1);
    };
    const circle = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.01, r), 0, TAU);
      ctx.fill();
    };
    const ell = (x: number, y: number, rx: number, ry: number, rot = 0) => {
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU);
      ctx.fill();
    };
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
      ctx.fill();
    };
    const sparkle4 = (x: number, y: number, s: number) => {
      ctx.beginPath();
      ctx.moveTo(x, y - s * 1.4);
      ctx.quadraticCurveTo(x, y, x + s * 2.4, y);
      ctx.quadraticCurveTo(x, y, x, y + s * 1.4);
      ctx.quadraticCurveTo(x, y, x - s * 2.4, y);
      ctx.quadraticCurveTo(x, y, x, y - s * 1.4);
      ctx.fill();
    };

    /* ---------- frame ---------- */
    const tick = (now: number, dt: number) => {
      const h = hourNow();
      const phase = ((h - 6 + 24) % 24) / 12;
      const elev = Math.sin(Math.PI * phase);
      const light = smooth((elev + 0.12) / 0.42);
      const n = 1 - light;
      const warm = clamp(1 - Math.abs(elev) / 0.34);
      const tint = (c: RGB) =>
        mix(mix(c, NIGHT_C, n * 0.62), WARM_C, warm * 0.16 * (1 - n * 0.6));
      const g = (c: RGB, a = 1) => css(tint(c), a);
      for (const key of Object.keys(BASE_RGB) as PalKey[]) P[key] = g(BASE_RGB[key]);

      /* wind regimes smoothly eased via spring-damper physics */
      if (due('wind', 5, 24, now)) {
        const r = Math.random();
        windTarget =
          r < 0.25
            ? rnd(0.01, 0.08)
            : r < 0.72
              ? rnd(0.14, 0.48)
              : r < 0.93
                ? rnd(0.54, 0.88)
                : rnd(0.98, 1.28);
      }
      if (due('gust', 3, 16, now)) gustTarget = rnd(0.18, 0.62);
      gustTarget *= Math.exp(-dt * 1.4);
      const smoothWind = stepSpring(windSpring, windTarget, 0.85, 0.92, dt);
      const smoothGust = stepSpring(gustSpring, gustTarget, 1.8, 0.75, dt);
      windNow =
        clamp(smoothWind + smoothGust + 0.12 * smoothWind * fbm(now * 0.45 + 200), 0, 1.35) *
        (reduce ? 0.35 : 1);

      for (let j = 0; j < 7; j++) {
        wph[j] += dt * WSP[j] * (0.42 + windNow * 1.35) * (0.6 + 0.6 * vn(now * 0.14 + j * 31));
      }
      const swayFor = (ph: number) =>
        windNow * (0.72 + 0.82 * fbm(now * 0.45 + ph * 13)) +
        0.26 * windNow * fbm(now * 1.4 + ph * 7 + 50) +
        0.09 * fbm(now * 0.25 + ph * 5 + 90);

      /* weather: random drizzle/rain -> lingering mist -> occasional rainbow */
      if (forceRain !== null) rainTarget = forceRain;
      else {
        if (rainTarget === 0 && due('weather', 45, 160, now) && Math.random() < 0.42) {
          rainTarget = rnd(0.32, 1);
          rainEnd = now + rnd(16, 52);
        }
        if (rainTarget > 0 && now > rainEnd) {
          rainTarget = 0;
          mistBoost = Math.max(mistBoost, rain * 0.85);
          if (light > 0.55 && rain > 0.25 && Math.random() < 0.6) {
            rainbowMax = rnd(26, 52);
            rainbowT = rainbowMax;
          }
        }
      }
      rain = damp(rain, rainTarget, 0.42, dt);
      mistBoost = Math.max(0, mistBoost - dt * 0.025);

      /* ---- 1. Painterly Shinkai Anime Sky ---- */
      const sky = skyAt(h);
      const sg = ctx.createLinearGradient(0, 0, 0, waterY);
      sg.addColorStop(0, css(mix(sky.zenith, [62, 78, 96], rain * 0.5)));
      sg.addColorStop(0.42, css(mix(sky.mid, [78, 94, 112], rain * 0.52)));
      sg.addColorStop(0.76, css(mix(sky.low, [102, 116, 130], rain * 0.55)));
      sg.addColorStop(1, css(mix(sky.horizon, [118, 128, 140], rain * 0.5)));
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, W, waterY + 2);

      const bodyT = phase < 1 ? phase : phase - 1;
      const bx = W * (0.1 + 0.8 * bodyT);
      const by = waterY - 14 * k - Math.sin(Math.PI * bodyT) * waterY * 0.68;

      /* Subtle diagonal Milky Way stardust veil on clear nights */
      if (n > 0.35 && rain < 0.4) {
        ctx.save();
        ctx.globalAlpha = Math.pow(n, 1.4) * (1 - rain * 1.5) * 0.28;
        ctx.translate(W * 0.52, waterY * 0.38);
        ctx.rotate(-0.42);
        const mw = ctx.createRadialGradient(0, 0, 10, 0, 0, W * 0.62);
        mw.addColorStop(0, 'rgba(170, 200, 255, 0.36)');
        mw.addColorStop(0.45, 'rgba(130, 155, 230, 0.16)');
        mw.addColorStop(1, 'rgba(20, 30, 70, 0)');
        ctx.fillStyle = mw;
        ell(0, 0, W * 0.65, waterY * 0.24);
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      if (warm > 0.05) {
        const hg = ctx.createRadialGradient(bx, waterY, 0, bx, waterY, W * 0.72);
        hg.addColorStop(0, `rgba(255,180,122,${warm * 0.48 * (1 - n * 0.5)})`);
        hg.addColorStop(0.55, `rgba(245,130,150,${warm * 0.2 * (1 - n * 0.5)})`);
        hg.addColorStop(1, 'rgba(255,170,120,0)');
        ctx.fillStyle = hg;
        ctx.fillRect(0, 0, W, waterY);
      }

      /* stars + shooting stars */
      if (n > 0.05) {
        for (const s of stars) {
          if (now > s.next) {
            s.tgt = rnd(0.15, 1);
            s.next = now + rnd(0.5, 4);
          }
          s.cur = damp(s.cur, s.tgt, 2.6, dt);
          ctx.fillStyle = s.warm ? '#ffe6c7' : '#eaf2ff';
          ctx.globalAlpha = Math.pow(n, 1.5) * s.cur * (1 - rain * 0.85);
          if (s.r > 1.25 && s.cur > 0.78) {
            sparkle4(s.x, s.y, s.r * k * 1.4);
          } else {
            circle(s.x, s.y, s.r * k);
          }
        }
        ctx.globalAlpha = 1;
        if (n > 0.58 && !shoot && rain < 0.3 && due('shoot', 16, 72, now)) {
          const d = Math.random() < 0.5 ? 1 : -1;
          shoot = {
            x: rnd(W * 0.15, W * 0.85),
            y: rnd(10, waterY * 0.32),
            vx: d * rnd(380, 740) * k,
            vy: rnd(110, 260) * k,
            life: 1,
          };
        }
        if (shoot) {
          shoot.x += shoot.vx * dt;
          shoot.y += shoot.vy * dt;
          shoot.life -= dt * 1.15;
          const tl = ctx.createLinearGradient(
            shoot.x,
            shoot.y,
            shoot.x - shoot.vx * 0.19,
            shoot.y - shoot.vy * 0.19,
          );
          tl.addColorStop(0, `rgba(255,255,255,${clamp(shoot.life)})`);
          tl.addColorStop(0.35, `rgba(180,220,255,${clamp(shoot.life) * 0.55})`);
          tl.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = tl;
          ctx.lineWidth = 2.2 * k;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(shoot.x, shoot.y);
          ctx.lineTo(shoot.x - shoot.vx * 0.19, shoot.y - shoot.vy * 0.19);
          ctx.stroke();
          if (shoot.life <= 0) shoot = null;
        }
      }

      /* Celestial Sun (with crepuscular god rays) / Luminous Anime Moon */
      if (phase < 1) {
        const rayAlpha = (1 - rain * 0.85) * smooth(elev * 2.2 + 0.35) * 0.14;
        if (rayAlpha > 0.01) {
          for (let rIdx = 0; rIdx < 5; rIdx++) {
            const ang = -0.55 + rIdx * 0.27 + fbm(now * 0.08 + rIdx * 11) * 0.05;
            const len = Math.max(W, waterY) * 0.95;
            const spread = (34 + rIdx * 12) * k;
            const ex = bx + Math.sin(ang) * len;
            const ey = by + Math.cos(ang) * len;
            const rg = ctx.createLinearGradient(bx, by, ex, ey);
            rg.addColorStop(0, `rgba(255, 246, 206, ${rayAlpha})`);
            rg.addColorStop(0.55, `rgba(255, 230, 175, ${rayAlpha * 0.35})`);
            rg.addColorStop(1, 'rgba(255, 230, 175, 0)');
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(ex - spread, ey);
            ctx.lineTo(ex + spread, ey);
            ctx.closePath();
            ctx.fill();
          }
        }
        const gl = ctx.createRadialGradient(bx, by, 4 * k, bx, by, 190 * k);
        gl.addColorStop(0, 'rgba(255,250,220,0.88)');
        gl.addColorStop(0.32, 'rgba(255,222,150,0.34)');
        gl.addColorStop(1, 'rgba(255,220,150,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(bx - 200 * k, by - 200 * k, 400 * k, 400 * k);
        ctx.fillStyle = css(mix(hex('#fffdf0'), hex('#ffab66'), warm * 0.8));
        circle(bx, by, 21 * k);
      } else {
        ctx.globalAlpha = smooth(n * 1.6);
        const gl = ctx.createRadialGradient(bx, by, 0, bx, by, 130 * k);
        gl.addColorStop(0, 'rgba(220,234,255,0.45)');
        gl.addColorStop(0.45, 'rgba(170,200,255,0.16)');
        gl.addColorStop(1, 'rgba(170,200,255,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(bx - 140 * k, by - 140 * k, 280 * k, 280 * k);
        ctx.fillStyle = '#f8f9ee';
        circle(bx, by, 18 * k);
        ctx.fillStyle = 'rgba(182,198,212,0.48)';
        circle(bx - 5 * k, by - 4 * k, 4 * k);
        circle(bx + 5 * k, by + 5 * k, 3 * k);
        circle(bx + 4 * k, by - 7 * k, 2 * k);
        ctx.globalAlpha = 1;
      }

      if (rain > 0.01) {
        ctx.fillStyle = `rgba(52,70,92,${rain * 0.36})`;
        ctx.fillRect(0, 0, W, waterY);
      }

      /* ---- 2. Sculpted Multi-Tone Anime Cumulus & Cirrus Clouds ---- */
      const cloudLit = mix(
        mix(BASE_RGB.cloudHi, [255, 206, 174], warm * 0.65),
        [135, 148, 166],
        rain * 0.65,
      );
      const cloudMidC = mix(
        mix(BASE_RGB.cloudMid, [238, 174, 188], warm * 0.45),
        [108, 122, 140],
        rain * 0.65,
      );
      const cloudShC = mix(
        mix(BASE_RGB.cloudSh, [138, 118, 165], warm * 0.42),
        [72, 86, 104],
        rain * 0.68,
      );
      const cloudDarkCss = css(mix(cloudShC, NIGHT_C, n * 0.72));
      const cloudMidCss = css(mix(cloudMidC, NIGHT_C, n * 0.68));
      const cloudHiCss = css(mix(cloudLit, NIGHT_C, n * 0.62));
      const rimSign = bx >= W * 0.5 ? 1 : -1;

      for (const c of clouds) {
        if (c.wakeAt > now) continue;
        c.x +=
          (3.6 + windNow * 34) *
          c.speed *
          (0.68 + 0.64 * vn(now * 0.09 + c.ph)) *
          dt *
          k;
        if (c.x > W + 80) Object.assign(c, makeCloud(false, now, c.isCirrus));

        if (c.isCirrus) {
          ctx.globalAlpha = (0.34 - rain * 0.2) * (1 - n * 0.45);
          ctx.fillStyle = cloudHiCss;
          for (const p of c.puffs) {
            ell(c.x + p.dx, c.y + p.dy, p.rx, p.ry, -0.06);
          }
          ctx.globalAlpha = 1;
          continue;
        }

        // Shadow base volume
        const cGrad = ctx.createLinearGradient(c.x, c.y - c.h, c.x, c.y + 14 * k);
        cGrad.addColorStop(0, cloudMidCss);
        cGrad.addColorStop(0.55, cloudMidCss);
        cGrad.addColorStop(1, cloudDarkCss);
        ctx.fillStyle = cGrad;
        for (let i = 0; i < c.puffs.length; i++) {
          const p = c.puffs[i];
          const breathe = 1 + fbm(now * 0.2 + p.ph + i * 7) * 0.045;
          ell(c.x + p.dx, c.y + p.dy + 3 * k, p.rx * breathe, p.ry * breathe);
        }
        ell(c.x + c.w * 0.42, c.y + 4 * k, c.w * 0.56, 12 * k);

        // Sun-facing bright anime rim highlights
        ctx.fillStyle = cloudHiCss;
        ctx.globalAlpha = 0.92 * (1 - rain * 0.55);
        for (let i = 0; i < c.puffs.length; i++) {
          const p = c.puffs[i];
          const breathe = 1 + fbm(now * 0.2 + p.ph + i * 7) * 0.045;
          ell(
            c.x + p.dx + rimSign * 3.5 * k,
            c.y + p.dy - 3.5 * k,
            p.rx * 0.88 * breathe,
            p.ry * 0.84 * breathe,
          );
        }
        ctx.globalAlpha = 1;
      }

      /* rainbow */
      if (rainbowT > 0) {
        rainbowT -= dt;
        const a = Math.max(0, Math.min(1, rainbowT / 6, (rainbowMax - rainbowT) / 6)) * 0.34 * light;
        const cx = clamp(W - bx, W * 0.2, W * 0.8),
          cy = waterY + W * 0.05,
          R0 = W * 0.44;
        ctx.lineWidth = 7 * k;
        ctx.globalAlpha = a;
        ['#ff6b6b', '#ffb86b', '#ffe66b', '#7be37b', '#6bb8ff', '#a78bff'].forEach((col, i) => {
          ctx.strokeStyle = col;
          ctx.beginPath();
          ctx.arc(cx, cy, R0 - i * 7 * k, Math.PI * 1.08, Math.PI * 1.92);
          ctx.stroke();
        });
        ctx.globalAlpha = 1;
      }

      /* ---- 3. Layered Atmospheric Mountain Ridges ---- */
      const hazeCol = mix(sky.horizon, NIGHT_C, n * 0.65);
      for (const [fn, colK, hazeAmt, ridgeH] of [
        [mtnFar, 'mtnFar', 0.42, 185],
        [mtnMid, 'mtnMid', 0.28, 125],
        [hillNear, 'mtnNear', 0.18, 70],
      ] as const) {
        const topC = tint(BASE_RGB[colK]);
        const gh = ctx.createLinearGradient(0, waterY - ridgeH * k, 0, waterY);
        gh.addColorStop(0, css(topC));
        gh.addColorStop(1, css(mix(topC, hazeCol, hazeAmt + 0.32)));
        ctx.fillStyle = gh;
        ctx.beginPath();
        ctx.moveTo(0, waterY);
        for (let x = 0; x <= W + 10; x += 10) ctx.lineTo(x, waterY - fn(x));
        ctx.lineTo(W, waterY);
        ctx.closePath();
        ctx.fill();
      }

      /* random distant flocks + skimming swallow */
      if (light > 0.5 && rain < 0.2 && due('bird', 12, 55, now)) {
        const dir = Math.random() < 0.5 ? 1 : -1,
          y0 = rnd(waterY * 0.1, waterY * 0.45);
        for (let i = 0, c = rint(1, 5); i < c; i++) {
          birds.push({
            x: dir > 0 ? -20 - i * rnd(25, 60) : W + 20 + i * rnd(25, 60),
            y: y0 + rnd(-30, 30),
            vx: dir * rnd(55, 115) * k,
            ph: rnd(0, 6),
            rate: rnd(8, 12),
            rateT: 0,
            bob: rnd(0, 100),
            s: rnd(0.8, 1.3),
          });
        }
      }
      birds = birds.filter((b) => b.x > -90 && b.x < W + 90);
      ctx.strokeStyle = P.bird;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const b of birds) {
        b.x += (b.vx + windNow * 22) * dt;
        b.rateT -= dt;
        if (b.rateT <= 0) {
          b.rate = Math.random() < 0.35 ? 0 : rnd(6, 12);
          b.rateT = rnd(0.8, 3.2);
        }
        b.ph += dt * b.rate;
        const y = b.y + fbm(now * 0.55 + b.bob) * 14 * k;
        const wing = 11 * k * b.s;
        const fl =
          b.rate === 0
            ? 1.5 * k + fbm(now * 0.7 + b.bob) * 2 * k
            : Math.sin(b.ph) * 8 * k * b.s;
        ctx.lineWidth = 1.9 * k;
        ctx.beginPath();
        ctx.moveTo(b.x - wing, y - fl * 0.6);
        ctx.quadraticCurveTo(b.x - wing * 0.4, y - fl - 3 * k, b.x, y);
        ctx.quadraticCurveTo(b.x + wing * 0.4, y - fl - 3 * k, b.x + wing, y - fl * 0.6);
        ctx.stroke();
      }

      if (light > 0.45 && rain < 0.25 && swoopers.length < 1 && due('swoop', 22, 68, now)) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        const startX = dir > 0 ? -40 : W + 40;
        const span = W + 80;
        swoopers.push({
          x: startX,
          y: waterY * 0.3,
          dir,
          startX,
          span,
          t: 0,
          dur: rnd(3.2, 4.6),
          touched: false,
          wing: 0,
        });
      }
      swoopers = swoopers.filter((sw) => sw.t < sw.dur);
      for (const sw of swoopers) {
        sw.t += dt;
        const p = clamp(sw.t / sw.dur);
        sw.x = sw.startX + sw.dir * sw.span * p;
        const dipCurve = Math.exp(-Math.pow((p - 0.52) / 0.16, 2));
        sw.y = lerp(waterY * 0.22, waterY - 2 * k, dipCurve);
        if (!sw.touched && p >= 0.51 && sw.x > bankL && sw.x < bankR) {
          sw.touched = true;
          ripple(sw.x, waterY + 4 * k, rnd(26, 44), 0.75);
        }
        sw.wing += dt * (dipCurve > 0.65 ? 2 : 11);
        const wingSpan = 13 * k;
        const fl = dipCurve > 0.65 ? -3 * k : Math.sin(sw.wing) * 8 * k;
        ctx.strokeStyle = P.bird;
        ctx.lineWidth = 2.2 * k;
        ctx.beginPath();
        ctx.moveTo(sw.x - wingSpan, sw.y - fl * 0.6);
        ctx.quadraticCurveTo(sw.x - wingSpan * 0.4, sw.y - fl - 3 * k, sw.x, sw.y);
        ctx.quadraticCurveTo(sw.x + wingSpan * 0.4, sw.y - fl - 3 * k, sw.x + wingSpan, sw.y - fl * 0.6);
        ctx.stroke();
      }

      /* ---- 4. Painterly Anime Foliage Trees & Sakura Blossoms ---- */
      const treeBase = yb + 8 * k;
      for (const t of trees) {
        const sw = stepSpring(t.sway, swayFor(t.phase) * t.k, 2.0, 0.72, dt);
        const topY = treeBase - t.h * 0.72;
        const swayTop = sw * t.h * 0.14;

        // Curved shaded trunk + main branches
        const baseW = Math.max(6 * k, t.w * 0.085);
        ctx.fillStyle = P.trunk;
        ctx.beginPath();
        ctx.moveTo(t.x - baseW, treeBase + 2);
        ctx.quadraticCurveTo(
          t.x - baseW * 0.4 + swayTop * 0.35,
          treeBase - t.h * 0.35,
          t.x + t.lean * 24 * k + swayTop * 0.65 - baseW * 0.32,
          topY,
        );
        ctx.lineTo(t.x + t.lean * 24 * k + swayTop * 0.65 + baseW * 0.32, topY);
        ctx.quadraticCurveTo(
          t.x + baseW * 0.5 + swayTop * 0.35,
          treeBase - t.h * 0.35,
          t.x + baseW,
          treeBase + 2,
        );
        ctx.closePath();
        ctx.fill();

        // Warm bark rim on sunlit side
        ctx.strokeStyle = P.trunkHi;
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        ctx.moveTo(t.x + rimSign * baseW * 0.65, treeBase);
        ctx.quadraticCurveTo(
          t.x + rimSign * baseW * 0.35 + swayTop * 0.35,
          treeBase - t.h * 0.35,
          t.x + t.lean * 24 * k + swayTop * 0.65 + rimSign * baseW * 0.2,
          topY,
        );
        ctx.stroke();

        // Organic overlapping canopy leaf-clusters (shadow -> mid -> sun-lit highlight)
        for (const c of t.clusters) {
          const heightRatio = clamp(-c.oy / t.h);
          const offX = sw * Math.pow(heightRatio, 1.5) * t.h * 0.16 +
            fbm(now * 1.4 + c.ph) * windNow * 3.5 * k;
          const offY = fbm(now * 1.2 + c.ph + 19) * windNow * 1.8 * k;
          const cx = t.x + c.ox + t.lean * 18 * k + offX;
          const cy = treeBase + c.oy + offY;

          if (t.isSakura) {
            ctx.fillStyle = c.layer === 0 ? P.sakuraDark : c.layer === 1 ? P.sakuraMid : P.sakuraLight;
          } else {
            ctx.fillStyle = c.layer === 0 ? P.treeDeep : c.layer === 1 ? P.treeMid : P.treeLight;
          }
          ell(cx, cy, c.rx, c.ry);

          if (c.layer >= 1) {
            ctx.fillStyle = t.isSakura ? P.sakuraLight : P.treeRim;
            ctx.globalAlpha = c.layer === 2 ? 0.65 : 0.32;
            ell(cx + rimSign * c.rx * 0.18, cy - c.ry * 0.24, c.rx * 0.68, c.ry * 0.58);
            ctx.globalAlpha = 1;
          }
        }
      }

      /* ---- 5. Mossy Banks, Stones, Reeds & Wildflowers ---- */
      const bankPath = (left: boolean) => {
        const r = W * 0.028;
        ctx.beginPath();
        if (left) {
          ctx.moveTo(0, yb);
          ctx.lineTo(bankL - r, yb);
          ctx.quadraticCurveTo(bankL + r * 0.35, yb, bankL - r * 0.15, yb + (waterY - yb) * 0.56);
          ctx.quadraticCurveTo(bankL - r * 0.9, waterY + 2, bankL - r * 1.35, waterY + 14 * k);
          ctx.lineTo(0, waterY + 14 * k);
        } else {
          ctx.moveTo(W, yb);
          ctx.lineTo(bankR + r, yb);
          ctx.quadraticCurveTo(bankR - r * 0.35, yb, bankR + r * 0.15, yb + (waterY - yb) * 0.56);
          ctx.quadraticCurveTo(bankR + r * 0.9, waterY + 2, bankR + r * 1.35, waterY + 14 * k);
          ctx.lineTo(W, waterY + 14 * k);
        }
        ctx.closePath();
      };
      const bg = ctx.createLinearGradient(0, yb, 0, waterY + 14 * k);
      bg.addColorStop(0, P.grass);
      bg.addColorStop(0.3, P.grassD);
      bg.addColorStop(0.36, P.dirt);
      bg.addColorStop(1, P.dirtD);
      ctx.fillStyle = bg;
      bankPath(true);
      ctx.fill();
      bankPath(false);
      ctx.fill();

      /* mossy lakeside pebbles/stones */
      for (const st of stones) {
        ctx.fillStyle = P.stone;
        ell(st.x, st.y, st.rx, st.ry, st.rot);
        ctx.fillStyle = P.stoneHi;
        ctx.globalAlpha = 0.55;
        ell(st.x + rimSign * st.rx * 0.15, st.y - st.ry * 0.25, st.rx * 0.65, st.ry * 0.55, st.rot);
        ctx.globalAlpha = 1;
      }

      /* shore grass + cattails swaying smoothly */
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.7 * k;
      for (const b of blades) {
        let pPush = 0;
        if (pointerPos.active) {
          const pdx = b.x - pointerPos.x;
          const pdy = yb - pointerPos.y;
          const dist = Math.hypot(pdx, pdy);
          if (dist < 85 * k) pPush = Math.sign(pdx || 1) * (1 - dist / (85 * k)) * 0.9;
        }
        const bend =
          (swayFor(b.phase) * 0.85 + 0.22 * fbm(now * 1.05 + b.phase * 9) + pPush) * b.h * 0.6;
        ctx.strokeStyle = P[b.col];
        ctx.beginPath();
        ctx.moveTo(b.x, yb + 4 * k);
        ctx.quadraticCurveTo(b.x, yb - b.h * 0.6, b.x + bend, yb - b.h);
        ctx.stroke();

        if (b.hasReed) {
          ctx.fillStyle = P.reed;
          ell(b.x + bend * 0.85, yb - b.h * 0.85, 1.8 * k, 4.8 * k, bend * 0.02);
        }
      }
      for (const f of flowers) {
        const bend =
          (swayFor(f.phase) * 0.85 + 0.22 * fbm(now * 0.9 + f.phase * 9)) * f.h * 0.35;
        const hx = f.x + bend,
          hy = yb - f.h;
        ctx.strokeStyle = P.grassD;
        ctx.lineWidth = 1.8 * k;
        ctx.beginPath();
        ctx.moveTo(f.x, yb + 4 * k);
        ctx.quadraticCurveTo(f.x, yb - f.h * 0.6, hx, hy);
        ctx.stroke();
        ctx.fillStyle = g(hex(f.col));
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + fbm(now * 0.18 + f.phase) * 0.55;
          circle(hx + Math.cos(a) * 3.5 * k, hy + Math.sin(a) * 3.5 * k, 2.6 * k);
        }
        ctx.fillStyle = g(hex('#ffe070'));
        circle(hx, hy, 2.2 * k);
      }

      /* gentle mist drifting over distant valley & pond surface */
      const mistStrength = clamp(Math.max(warm * 0.45, mistBoost), 0, 0.58) * (1 - rain * 0.5);
      if (mistStrength > 0.04) {
        for (let i = 0; i < 4; i++) {
          const mx = ((W * (0.18 + i * 0.24) + now * (4 + i) * k) % (W + 180 * k)) - 90 * k;
          const my = waterY - (6 + i * 4) * k + fbm(now * 0.2 + i * 19) * 6 * k;
          ctx.fillStyle = css(mix([238, 246, 250], [255, 214, 188], warm * 0.45), mistStrength * 0.24);
          ell(mx, my, (125 + i * 25) * k, (13 + i * 3) * k);
        }
      }

      /* butterflies */
      if (light > 0.58 && rain < 0.1 && flutters.length < 3 && due('fly', 8, 36, now)) {
        const x = Math.random() < 0.5 ? rnd(10, bankL) : rnd(bankR, W - 10);
        flutters.push({
          x,
          y: yb - 20 * k,
          tx: x,
          ty: yb - 40 * k,
          ph: rnd(0, 6),
          rate: rnd(13, 18),
          col: pick(['#f4a261', '#f7cf62', '#f29bc0', '#8fc6f0']),
          life: rnd(14, 34),
          next: 0,
        });
      }
      flutters = flutters.filter((b) => b.life > 0);
      for (const b of flutters) {
        b.life -= dt;
        b.ph += dt * b.rate;
        if (now > b.next) {
          b.tx = clamp(b.x + rnd(-140, 140) * k, 10, W - 10);
          b.ty = clamp(rnd(waterY * 0.45, yb - 10 * k), 20, yb);
          b.rate = rnd(12, 18);
          b.next = now + rnd(0.8, 3.2);
        }
        b.x = damp(b.x, b.tx, 1.4, dt) + windNow * 16 * dt;
        b.y = damp(b.y, b.ty, 1.4, dt) + fbm(now * 2.1 + b.ph * 0.1) * 26 * k * dt;
        const flap = Math.abs(Math.sin(b.ph)),
          a = clamp(b.life / 2);
        ctx.globalAlpha = a;
        ctx.fillStyle = g(hex(b.col));
        ell(b.x - 3 * k * flap, b.y - 2 * k, 4 * k * flap + 0.5, 4 * k, -0.3);
        ell(b.x + 3 * k * flap, b.y - 2 * k, 4 * k * flap + 0.5, 4 * k, 0.3);
        ctx.fillStyle = '#3a2f2a';
        ell(b.x, b.y, 0.9 * k, 3 * k);
        ctx.globalAlpha = 1;
      }

      /* dandelion seed fluff */
      if (light > 0.4 && rain < 0.15 && fluff.length < 10 && due('fluff', 2, 7, now)) {
        const fromLeft = Math.random() < 0.7;
        fluff.push({
          x: fromLeft ? -10 : W + 10,
          y: rnd(waterY * 0.25, yb - 12 * k),
          vx: (fromLeft ? 1 : -1) * rnd(10, 26) * k,
          vy: rnd(-4, 6) * k,
          ph: rnd(0, 100),
          life: 0,
          max: rnd(12, 24),
        });
      }
      fluff = fluff.filter((s) => s.life < s.max && s.x > -30 && s.x < W + 30);
      for (const s of fluff) {
        s.life += dt;
        s.x += (s.vx + windNow * 42 * k + fbm(now * 0.4 + s.ph) * 14 * k) * dt;
        s.y += (s.vy + fbm(now * 0.6 + s.ph + 20) * 16 * k) * dt;
        const a = Math.min(1, s.life / 1.5, (s.max - s.life) / 2) * 0.75;
        ctx.fillStyle = css([255, 250, 240], a);
        circle(s.x, s.y, 1.5 * k);
      }

      /* ---- 6. Crystalline Anime Lake Water & Reflections ---- */
      const amp = (1 + 2.4 * windNow) * k;
      const edge = (x: number) =>
        waterY +
        amp *
          (0.65 * Math.sin(x * 0.018 + wph[6]) +
            0.45 * Math.sin(x * 0.043 + wph[1]) +
            0.35 * fbm(x * 0.008 + now * 0.35));
      const wg = ctx.createLinearGradient(0, waterY, 0, H);
      wg.addColorStop(0, css(mix(tint(BASE_RGB.waterTop), sky.horizon, 0.34)));
      wg.addColorStop(0.32, g(BASE_RGB.waterMid));
      wg.addColorStop(1, g(BASE_RGB.waterDeep));
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W + 8; x += 8) ctx.lineTo(x, edge(x));
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      /* Quiet underwater caustics and shore-lap foam, both driven by the same gust/wave field. */
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 22; i++) {
        const drift = (i * 73 + now * (5 + windNow * 12) + fbm(now * 0.14 + i * 7) * 20) % Math.max(1, W);
        const y = waterY + rows * (0.18 + ((i * 0.173) % 0.7));
        const shimmer = 0.03 + 0.045 * (0.5 + 0.5 * fbm(now * 0.8 + i * 11));
        ctx.globalAlpha = shimmer * light * (1 - rain * 0.7);
        ctx.fillStyle = '#c9f5ed';
        ctx.beginPath();
        ctx.ellipse(drift, y, (8 + 13 * Math.abs(fbm(now * 0.28 + i * 5))) * k, 1.8 * k, fbm(now * 0.35 + i) * 0.22, 0, TAU);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.2 + light * 0.22;
      ctx.strokeStyle = '#e7fbf5';
      ctx.lineWidth = 1.4 * k;
      for (const shore of [bankL, bankR]) {
        for (let i = 0; i < 5; i++) {
          const x = shore + (i - 2) * 9 * k + fbm(now * 0.38 + i * 8) * 3 * k;
          const y = waterY + 2 * k + fbm(now * 0.6 + i * 4) * 2 * k;
          ctx.beginPath();
          ctx.moveTo(x - (5 + windNow * 3) * k, y);
          ctx.quadraticCurveTo(x, y + 2 * k, x + (5 + windNow * 3) * k, y + fbm(now * 0.8 + i) * 1.5 * k);
          ctx.stroke();
        }
      }
      ctx.restore();

      /* Soft inverted reflections of distant peaks & shore canopies */
      if (rain < 0.55) {
        ctx.globalAlpha = (1 - rain * 1.4) * 0.14;
        for (const t of trees) {
          ctx.fillStyle = t.isSakura ? P.sakuraMid : P.treeDeep;
          const refH = Math.min(rows * 0.85, t.h * 0.45);
          for (let s = 0; s < 3; s++) {
            const ry = waterY + (s + 1) * (refH * 0.25);
            const rx = t.x + fbm(now * 0.8 + t.phase + s * 7) * (4 + s * 2.5) * k;
            ell(rx, ry, t.w * (0.28 - s * 0.05), 3.6 * k);
          }
        }
        ctx.globalAlpha = 1;
      }

      /* deep fish silhouette */
      if (bigs.length < 1 && due('big', 36, 120, now)) {
        const dir = Math.random() < 0.5 ? 1 : -1,
          L = rnd(110, 180) * k;
        bigs.push({
          x: dir > 0 ? -L : W + L,
          y: waterY + rows * rnd(0.55, 0.8),
          dir,
          L,
          sp: rnd(16, 34) * k,
          tail: 0,
        });
      }
      bigs = bigs.filter((q) => q.x > -q.L * 1.5 && q.x < W + q.L * 1.5);
      for (const q of bigs) {
        q.x += q.dir * q.sp * dt;
        q.tail += dt * 2.2;
        q.y += fbm(now * 0.3 + q.L) * 6 * dt;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.scale(q.dir, 1);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = g(hex('#103546'));
        const s = Math.sin(q.tail) * q.L * 0.06;
        ell(0, 0, q.L * 0.5, q.L * 0.17);
        ctx.beginPath();
        ctx.moveTo(-q.L * 0.42, 0);
        ctx.lineTo(-q.L * 0.72, -q.L * 0.16 + s);
        ctx.lineTo(-q.L * 0.72, q.L * 0.16 + s);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      /* lily pads + delicate lotus blossoms */
      for (const pad of pads) {
        const py = waterY + pad.yOff + fbm(now * 0.65 + pad.ph) * 1.6 * k;
        const rot = pad.rot + fbm(now * 0.35 + pad.ph) * 0.14;
        ctx.save();
        ctx.translate(pad.x, py);
        ctx.rotate(rot);
        ctx.fillStyle = P.padD;
        ctx.beginPath();
        ctx.ellipse(0, 1.5 * k, pad.r, pad.r * 0.38, 0, 0.2, TAU - 0.2);
        ctx.lineTo(0, 1.5 * k);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = P.pad;
        ctx.beginPath();
        ctx.ellipse(0, 0, pad.r, pad.r * 0.36, 0, 0.2, TAU - 0.2);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();
        if (pad.hasLotus) {
          ctx.fillStyle = g(hex('#ffcadc'));
          ell(-3 * k, -3 * k, 3.8 * k, 2.2 * k, -0.4);
          ell(3 * k, -3 * k, 3.8 * k, 2.2 * k, 0.4);
          ctx.fillStyle = g(hex('#fff0f5'));
          ell(0, -4 * k, 3.4 * k, 3.2 * k);
          ctx.fillStyle = g(hex('#ffd766'));
          circle(0, -3.6 * k, 1.5 * k);
        }
        ctx.restore();
      }

      /* tiny pond frog on lily pad */
      if (frog && pads.length > 0 && light > 0.2 && rain < 0.7) {
        if (frog.blink > 0) frog.blink -= dt;
        if (frog.croak > 0) frog.croak -= dt;
        if (!frog.jumping && now >= frog.nextAction) {
          const roll = Math.random();
          if (roll < 0.45) {
            frog.blink = 0.16;
            frog.nextAction = now + rnd(2.5, 7);
          } else if (roll < 0.78) {
            frog.croak = rnd(0.5, 0.9);
            ripple(frog.x, frog.y + 3 * k, rnd(14, 24), 0.45);
            frog.nextAction = now + rnd(4, 11);
          } else if (pads.length > 1) {
            const others = pads.map((_, idx) => idx).filter((i) => i !== frog!.padIdx);
            const targetIdx = pick(others);
            frog.padIdx = targetIdx;
            frog.jumpFrom = frog.x;
            frog.jumpTo = pads[targetIdx].x;
            frog.dir = frog.jumpTo >= frog.jumpFrom ? 1 : -1;
            frog.jumpT = 0;
            frog.jumping = true;
            ripple(frog.x, frog.y + 2 * k, 18, 0.55);
          } else {
            frog.nextAction = now + rnd(3, 8);
          }
        }
        const curPad = pads[frog.padIdx];
        const nearbyDragon = dragonflies.reduce<Dragonfly | null>((best, df) => {
          const dNow = Math.hypot(df.x - frog!.x, df.y - frog!.y);
          return dNow < 58 * k && (!best || dNow < Math.hypot(best.x - frog!.x, best.y - frog!.y)) ? df : best;
        }, null);
        const frogGaze = stepSpring(frog.gaze, nearbyDragon ? clamp((nearbyDragon.x - frog.x) / (48 * k), -0.55, 0.55) : 0, dt, 5.5, 0.76);
        const padBaseY =
          waterY + curPad.yOff + fbm(now * 0.65 + curPad.ph) * 1.6 * k - 2 * k;
        if (frog.jumping) {
          frog.jumpT += dt / 0.52;
          const p = clamp(frog.jumpT);
          frog.x = lerp(frog.jumpFrom, frog.jumpTo, p);
          frog.y = padBaseY - Math.sin(Math.PI * p) * 26 * k;
          if (p >= 1) {
            frog.jumping = false;
            frog.x = pads[frog.padIdx].x;
            frog.y = padBaseY;
            ripple(frog.x, frog.y + 3 * k, rnd(20, 32), 0.7);
            frog.nextAction = now + rnd(5, 15);
          }
        } else {
          frog.x = curPad.x;
          frog.y = padBaseY;
        }
        ctx.save();
        ctx.translate(frog.x, frog.y);
        ctx.scale(frog.dir * k, k);
        ctx.fillStyle = P.padD;
        ell(-1.5, -1, 4.2, 3.2, -0.2);
        ctx.fillStyle = P.leafC;
        ell(0.5, -2.5, 4.4, 3.0, -0.15);
        if (frog.croak > 0) {
          const puff = Math.sin(Math.PI * clamp(frog.croak / 0.7));
          ctx.fillStyle = '#e7d79d';
          circle(3.8, -1.6, 2.3 * puff + 0.5);
        }
        ctx.fillStyle = P.leafC;
        circle(2.8, -5.2, 1.5);
        circle(0.8, -5.0, 1.4);
        ctx.fillStyle = '#182420';
        ell(3.1 + frogGaze * 1.2, -5.3, 0.65, frog.blink > 0 ? 0.15 : 0.75);
        ctx.restore();
      }

      /* ---- 7. Wooden Pier, Dusk Lantern & Cel-Shaded Bunny ---- */
      const dBob = fbm(now * 0.42) * 1.8 * k + fbm(now * 1.6 + 33) * 0.35 * k;
      const dTop = dockTop + dBob;
      ctx.fillStyle = P.woodD;
      rr(dockX + dockW * 0.08, dTop, 8 * k, waterY - dTop + 22 * k, 3);
      rr(dockX + dockW * 0.84, dTop, 8 * k, waterY - dTop + 22 * k, 3);
      ctx.fillStyle = P.wood;
      rr(dockX, dTop - 3 * k, dockW, 10 * k, 4 * k);
      ctx.fillStyle = P.woodHi;
      rr(dockX + 2 * k, dTop - 3 * k, dockW - 4 * k, 2.5 * k, 2 * k);
      ctx.fillStyle = P.woodD;
      rr(dockX, dTop + 5 * k, dockW, 3 * k, 2);
      ctx.strokeStyle = P.woodD;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.5;
      for (let x = dockX + 22 * k; x < dockX + dockW - 10; x += 26 * k) {
        ctx.beginPath();
        ctx.moveTo(x, dTop - 3 * k);
        ctx.lineTo(x, dTop + 5 * k);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      /* Lantern post at far end of wooden pier — glows gently at dusk/night */
      const postX = dockX + dockW * 0.11;
      const postTop = dTop - 34 * k;
      ctx.fillStyle = P.woodD;
      rr(postX - 2 * k, postTop, 4 * k, dTop - postTop, 2);
      rr(postX - 2 * k, postTop, 11 * k, 3 * k, 1.5);
      const lanX = postX + 7.5 * k;
      const lanY = postTop + 6 * k;
      const lanGlow = clamp(Math.max(n * 1.15, warm * 0.72), 0.12, 1);
      const lg = ctx.createRadialGradient(lanX, lanY, 1, lanX, lanY, 34 * k * lanGlow);
      lg.addColorStop(0, `rgba(255, 224, 140, ${0.75 * lanGlow})`);
      lg.addColorStop(0.5, `rgba(255, 165, 78, ${0.28 * lanGlow})`);
      lg.addColorStop(1, 'rgba(255, 165, 78, 0)');
      ctx.fillStyle = lg;
      circle(lanX, lanY, 34 * k * lanGlow);
      ctx.fillStyle = '#2d2420';
      rr(lanX - 3.2 * k, lanY - 4.2 * k, 6.4 * k, 1.6 * k, 1);
      ctx.fillStyle = css(mix([210, 220, 225], [255, 228, 130], lanGlow));
      rr(lanX - 2.4 * k, lanY - 2.6 * k, 4.8 * k, 6 * k, 1.2);
      ctx.fillStyle = '#2d2420';
      rr(lanX - 3 * k, lanY + 3.4 * k, 6 * k, 1.4 * k, 1);

      const u = 4.6 * k,
        bunX = dockX + dockW * 0.34,
        bunY = dTop - 3 * k;
      const gx = bunX + 2.0 * u,
        gy = bunY - 4.3 * u;

      if (light > 0.4 && rain < 0.2 && dragonflies.length < 1 && due('dragon', 18, 52, now)) {
        const fromLeft = Math.random() < 0.5;
        dragonflies.push({
          x: fromLeft ? -20 : W + 20,
          y: rnd(waterY * 0.55, waterY - 24 * k),
          tx: gx + 14 * u,
          ty: gy - 8 * u,
          vx: 0,
          vy: 0,
          ph: 0,
          state: 'cruise',
          stateUntil: now + rnd(2, 4.5),
          life: 1,
        });
      }

      let castP = 0;
      if (castT >= 0) {
        castT += dt;
        castP = clamp(castT / castDur);
        bobOff = lerp(bobFrom, bobTo, smooth(castP));
        if (!castSplashed && castP >= 0.88) {
          castSplashed = true;
          const dropX = gx + 14 * u + bobTo * u + bobDrift;
          ripple(dropX, waterY + 4 * k, rnd(26, 42), 0.78);
          for (const f of fish) {
            if (!f.air && Math.abs(f.x - dropX) < 160 * k && Math.random() < 0.65) {
              f.mood = 'bobber';
              f.moodUntil = now + rnd(5, 11);
              f.next = Infinity;
            }
          }
        }
        if (castP >= 1) {
          castT = -1;
          castSplashed = false;
        }
      }

      const swing = castT >= 0 ? Math.sin(Math.PI * castP) : 0;
      const tipX =
        gx +
        14 * u -
        Math.sin(TAU * castP) * 2.5 * u * (castT >= 0 ? 1 : 0);
      const tipY = gy - 8 * u + tug * 1.6 * u - swing * 3 * u;

      let perchedDragon: Dragonfly | null = null;
      dragonflies = dragonflies.filter((df) => df.x > -60 && df.x < W + 60);
      for (const df of dragonflies) {
        df.ph += dt * 42;
        if (df.state === 'perch') perchedDragon = df;
        if (now >= df.stateUntil) {
          if (df.state === 'cruise') {
            if (!nib && castT < 0 && Math.random() < 0.55) {
              df.state = 'perch';
              df.stateUntil = now + rnd(3.5, 7.5);
              df.perchPadIdx = pads.length && Math.random() < 0.45 ? rint(0, pads.length - 1) : undefined;
            } else {
              df.state = 'hover';
              df.tx = clamp(rnd(bankL + 20, bankR - 20), 30, W - 30);
              df.ty = waterY - rnd(14, 52) * k;
              df.stateUntil = now + rnd(1.5, 3.5);
            }
          } else if (df.state === 'hover') {
            df.state = Math.random() < 0.45 ? 'perch' : 'leave';
            df.stateUntil = now + rnd(3, 6.5);
            df.perchPadIdx = df.state === 'perch' && pads.length && Math.random() < 0.45 ? rint(0, pads.length - 1) : undefined;
            if (df.state === 'leave') {
              df.tx = Math.random() < 0.5 ? -50 : W + 50;
              df.ty = waterY * 0.45;
            }
          } else if (df.state === 'perch') {
            df.state = 'leave';
            df.perchPadIdx = undefined;
            df.tx = Math.random() < 0.5 ? -50 : W + 50;
            df.ty = waterY * 0.4;
            df.stateUntil = now + 8;
          }
        }
        if (df.state === 'perch') {
          const perchPad = df.perchPadIdx === undefined ? null : pads[df.perchPadIdx];
          df.tx = perchPad ? perchPad.x : tipX;
          df.ty = perchPad
            ? waterY + perchPad.yOff - (perchPad.hasLotus ? 5 * k : 2 * k)
            : tipY - 2 * k;
          df.x = damp(df.x, df.tx, 10, dt);
          df.y = damp(df.y, df.ty, 10, dt);
        } else {
          if (df.state === 'cruise') {
            df.tx = clamp(gx + 14 * u + fbm(now * 0.9) * 40 * k, 20, W - 20);
            df.ty = gy - 8 * u + fbm(now * 1.1 + 12) * 18 * k;
          }
          df.vx = damp(df.vx, (df.tx - df.x) * 2.2, 4, dt);
          df.vy = damp(df.vy, (df.ty - df.y) * 2.2, 4, dt);
          df.x += df.vx * dt;
          df.y += df.vy * dt;
        }
      }

      /* bunny behaviours — smooth springs & reactive curiosity */
      const drowsing = n > 0.6 && now < drowseUntil && !nib;
      if (n > 0.6 && !drowsing && !nib && due('drowse', 14, 48, now)) {
        drowseUntil = now + rnd(5, 12);
      }
      if (blink > 0) blink -= dt;
      else if (blinkQueue > 0 && (blinkQueue -= dt) <= 0) blink = 0.12;
      else if (due('blink', 1.6, 7.5, now)) {
        blink = rnd(0.12, 0.19);
        if (Math.random() < 0.28) blinkQueue = rnd(0.14, 0.28);
      }
      if (twitch > 0) twitch -= dt;
      else if (due('twitch', 3, 15, now)) {
        twitch = rnd(0.22, 0.36);
        twitchSide = Math.random() < 0.5 ? 0 : 1;
      }

      const pointerGaze = pointerPos.active && Math.abs(pointerPos.x - bunX) < W * 0.42
        ? clamp((pointerPos.x - bunX) / Math.max(1, W * 0.75), -0.34, 0.34)
        : 0;
      const nearbyRipple = ripples.find((q) => Math.abs(q.x - bunX) < 125 * k && q.y >= waterY);
      if (perchedDragon) gazeTarget = -0.14;
      else if (pointerGaze) gazeTarget = pointerGaze;
      else if (nearbyRipple) gazeTarget = clamp((nearbyRipple.x - bunX) / (170 * k), -0.3, 0.3);
      else if (nib) gazeTarget = 0.18;
      else if (due('gaze', 1.2, 5.5, now)) gazeTarget = rnd(-0.28, 0.26);
      const gaze = stepSpring(gazeSpring, gazeTarget + (drowsing ? 0.26 : 0), 5.5, 0.88, dt);

      if (yawnT > 0) yawnT -= dt;
      else if (!nib && due('yawn', 20, 72, now)) yawnT = 1.4;
      if (now > humUntil && light > 0.4 && due('hum', 16, 62, now)) humUntil = now + rnd(2.5, 6);

      if (!nib && due('nib', 3.5, 18, now)) {
        const r = Math.random();
        const kind: NibKind =
          r < 0.35 ? 'tap' : r < 0.6 ? 'double' : r < 0.8 ? 'sink' : 'yank';
        nib = {
          t: 0,
          kind,
          dur:
            kind === 'tap'
              ? rnd(0.32, 0.52)
              : kind === 'double'
                ? rnd(0.8, 1.2)
                : kind === 'sink'
                  ? rnd(1.6, 2.5)
                  : rnd(0.85, 1.4),
        };
        tug = kind === 'yank' ? 1 : kind === 'sink' ? 0.6 : 0.3;
      }
      if (castT < 0 && !nib && !perchedDragon && due('cast', 28, 92, now)) {
        castT = 0;
        castSplashed = false;
        castDur = rnd(1.05, 1.45);
        bobFrom = bobOff;
        bobTo = rnd(2.2, 6.2);
      }

      leanForward = damp(leanForward, nib ? 0.09 : drowsing ? 0.06 : 0, 6, dt);
      const eyesShut = blink > 0 || yawnT > 0.25 || drowsing;
      const droop = drowsing ? 0.42 : 0;
      const breath = fbm(now * 0.45 + 7) * 0.045 * (drowsing ? 1.5 : 1);
      const tw = twitch > 0 ? Math.sin((twitch / 0.3) * Math.PI) * 0.38 : 0;
      const earLAng = stepSpring(
        earLSpring,
        -0.12 - droop + windNow * 0.09 - gaze * 0.35 + (twitchSide === 0 ? tw : 0),
        9,
        0.7,
        dt,
      );
      const earRAng = stepSpring(
        earRSpring,
        0.2 + droop * 1.1 + windNow * 0.12 - gaze * 0.3 + (twitchSide === 1 ? tw : 0),
        8.5,
        0.72,
        dt,
      );

      ctx.save();
      ctx.translate(bunX, bunY);
      ctx.scale(u, u);
      ctx.fillStyle = P.bS;
      circle(-2.7, -1.8, 0.95);
      ell(0.9, -0.3, 1.3, 0.55);
      ell(-1.3, -0.3, 1.2, 0.5);
      ctx.save();
      ctx.rotate(leanForward);
      ctx.fillStyle = P.bJ;
      ell(0, -3.2, 2.5, 3.0 * (1 + breath));
      ctx.fillStyle = P.bJD;
      ell(0, -1.2, 2.3, 1.1);
      // Warm anime scarf tail fluttering softly in breeze
      ctx.fillStyle = '#f4b95e';
      ell(-1.8, -5.2, 1.6, 0.55, -0.25 + windNow * 0.35 + fbm(now * 3) * 0.12);
      ctx.save();
      ctx.translate(0.2, -5.4);
      ctx.rotate(gaze);
      ctx.translate(-0.2, 5.4);
      ctx.fillStyle = P.bW;
      circle(0.5, -7.3, 2.5);
      ctx.save();
      ctx.translate(-0.7, -9.7);
      ctx.rotate(earLAng);
      ctx.fillStyle = P.bW;
      ell(0, 0, 0.85, 2.6);
      ctx.fillStyle = P.bP;
      ell(0, 0.1, 0.4, 1.8);
      ctx.restore();
      ctx.save();
      ctx.translate(1.5, -9.7);
      ctx.rotate(earRAng);
      ctx.fillStyle = P.bW;
      ell(0, 0, 0.85, 2.6);
      ctx.fillStyle = P.bP;
      ell(0, 0.2, 0.4, 1.8);
      ctx.restore();
      ctx.fillStyle = '#233238';
      ell(1.5, -7.6, 0.34, 0.36 * (eyesShut ? 0.15 : 1));
      if (!eyesShut) {
        ctx.fillStyle = '#ffffff';
        circle(1.58, -7.7, 0.1);
      }
      ctx.fillStyle = P.bP;
      circle(2.9, -7.0, 0.28);
      ctx.globalAlpha = 0.52;
      circle(1.8, -6.6, 0.42);
      ctx.globalAlpha = 1;
      if (yawnT > 0) {
        const y = Math.sin(Math.PI * (1 - yawnT / 1.4));
        ctx.fillStyle = '#c4565e';
        ell(2.5, -6.1, 0.4 * y + 0.01, 0.65 * y + 0.01);
      }
      ctx.restore();
      ctx.restore();
      ctx.restore();

      if (now < humUntil) {
        noteAcc += dt;
        if (noteAcc > rnd(0.45, 0.9) && notes.length < 24) {
          noteAcc = 0;
          notes.push({
            x: bunX + 3 * u,
            y: bunY - 10 * u,
            vx: rnd(8, 22) * k,
            vy: -rnd(22, 38) * k,
            life: 2.2,
            ch: pick(['♪', '♫']),
            s: rnd(13, 19) * k,
          });
        }
      }
      if (drowsing && notes.length < 24) {
        noteAcc += dt;
        if (noteAcc > rnd(1.0, 1.8)) {
          noteAcc = 0;
          notes.push({
            x: bunX + 3 * u,
            y: bunY - 10 * u,
            vx: rnd(6, 14) * k,
            vy: -rnd(14, 24) * k,
            life: 2.8,
            ch: 'z',
            s: rnd(12, 20) * k,
          });
        }
      }
      notes = notes.filter((q) => q.life > 0);
      for (const q of notes) {
        q.life -= dt;
        q.x += (q.vx + fbm(now * 1.4 + q.s) * 14 * k) * dt;
        q.y += q.vy * dt;
        ctx.globalAlpha = clamp(q.life / 1.2) * 0.85;
        ctx.fillStyle = n > 0.5 ? '#e8f0ff' : '#2f6b5a';
        ctx.font = `${q.s}px sans-serif`;
        ctx.fillText(q.ch, q.x, q.y);
      }
      ctx.globalAlpha = 1;

      /* rod, line & buoyant bobber */
      ctx.strokeStyle = P.rod;
      ctx.lineWidth = 0.38 * u;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(
        gx + 7 * u,
        gy - 5.8 * u + tug * 0.6 * u - swing * 2 * u,
        tipX,
        tipY,
      );
      ctx.stroke();
      ctx.strokeStyle = P.bJD;
      ctx.lineWidth = 0.9 * u;
      ctx.beginPath();
      ctx.moveTo(bunX + 1.4 * u, bunY - 4.3 * u);
      ctx.lineTo(gx, gy);
      ctx.stroke();

      for (const df of dragonflies) {
        ctx.save();
        ctx.translate(df.x, df.y);
        const dir = df.state === 'perch' ? -1 : df.vx >= 0 ? 1 : -1;
        ctx.scale(dir * k, k);
        const wFlap = df.state === 'perch' ? 0.2 : Math.sin(df.ph) * 0.7;
        ctx.fillStyle = 'rgba(235, 248, 255, 0.72)';
        ell(-1.5, -3.5, 5.5, 1.5, -0.35 + wFlap * 0.25);
        ell(-2.5, -2.5, 4.8, 1.3, 0.15 - wFlap * 0.25);
        ctx.fillStyle = '#38a3a5';
        ell(-3, 0, 5.5, 0.9);
        ctx.fillStyle = '#1f5a60';
        circle(3, 0, 1.3);
        ctx.restore();
      }

      tug = Math.max(0, tug - dt * 0.9);
      bobDrift = damp(bobDrift, windNow * 1.4 * u, 0.65, dt);
      let dipTarget = 0;
      if (nib) {
        nib.t += dt;
        const p = clamp(nib.t / nib.dur);
        dipTarget =
          nib.kind === 'tap'
            ? 0.85 * u * Math.sin(Math.PI * p)
            : nib.kind === 'double'
              ? 1.05 * u * Math.abs(Math.sin(TAU * p)) * (1 - p * 0.3)
              : nib.kind === 'sink'
                ? 1.75 * u * Math.pow(Math.sin(Math.PI * p), 0.5)
                : 2.35 * u * Math.sin(Math.PI * p) + fbm(now * 16) * 0.35 * u;
        if (nib.t > nib.dur) {
          const bx0 = tipX + bobOff * u + bobDrift;
          if (nib.kind === 'yank' && Math.random() < 0.62) {
            const f = fish.find((q) => !q.air);
            if (f) launchFish(f, bx0);
          }
          ripple(bx0, waterY + 4 * k, rnd(30, 60), 0.8);
          nib = null;
        }
      }
      const bobDip = stepSpring(bobBuoySpring, dipTarget, 10, 0.55, dt);
      const bobX = tipX + bobOff * u + bobDrift + fbm(now * 0.38) * 4 * k;
      const bobY =
        waterY +
        3 * k +
        fbm(now * 1.4 + 44) * 0.9 * k +
        bobDip -
        (castT >= 0 ? Math.sin(Math.PI * castP) * 10 * u : 0);
      ctx.strokeStyle = 'rgba(240,248,245,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.quadraticCurveTo(
        (tipX + bobX) / 2 + windNow * u,
        (tipY + bobY) / 2 + 1.2 * u * (1 - tug * 0.7),
        bobX,
        bobY - 0.9 * u,
      );
      ctx.stroke();

      /* ---- fish: curved-spine swim, bubbles & organic moods ---- */
      if (due('leap', 9, 38, now)) {
        const f =
          fish.find((q) => !q.air && q.y < waterY + 60 * k) ?? fish.find((q) => !q.air);
        if (f) {
          f.y = waterY + 14 * k;
          launchFish(f, f.x);
        }
      }
      for (const f of fish) {
        if (f.air) {
          f.vy += 1500 * k * dt;
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          if (f.vy > 0 && f.y >= waterY + 8 * k) {
            f.air = false;
            f.y = waterY + 22 * k;
            f.vy = 0;
            f.vx *= 0.3;
            splash(f.x);
            f.mood = 'wander';
            f.moodUntil = now + rnd(1.5, 4.5);
            f.next = 0;
          }
        } else {
          if (now > f.moodUntil) {
            const r = Math.random();
            if (r < 0.42) {
              f.mood = 'wander';
              f.moodUntil = now + rnd(4, 14);
              f.next = 0;
            } else if (r < 0.58) {
              f.mood = 'idle';
              f.moodUntil = now + rnd(2, 7);
              f.next = Infinity;
              f.speed = rnd(2, 9) * k;
              f.tx = clamp(f.x + rnd(-40, 40) * k, 16, W - 16);
              f.ty = clamp(f.y + rnd(-18, 18) * k, waterY + 16 * k, H - 12 * k);
            } else if (r < 0.7) {
              f.mood = 'dart';
              f.moodUntil = now + rnd(0.7, 1.5);
              const a = rnd(0, TAU);
              f.tx = clamp(f.x + Math.cos(a) * rnd(150, 320) * k, 16, W - 16);
              f.ty = clamp(
                f.y + Math.sin(a) * rnd(40, 80) * k,
                waterY + 16 * k,
                H - 12 * k,
              );
              f.speed = rnd(40, 60) * k;
              f.burst = 1.2;
              f.next = Infinity;
            } else if (r < 0.82) {
              const o = pick(fish);
              if (o !== f && !o.air) {
                f.mood = 'follow';
                f.follow = o;
                f.moodUntil = now + rnd(5, 15);
                f.next = Infinity;
              } else f.moodUntil = now + 1;
            } else if (r < 0.93) {
              f.mood = 'surface';
              f.bloops = rint(1, 3);
              f.tx = clamp(f.x + rnd(-160, 160) * k, 16, W - 16);
              f.ty = waterY + 13 * k;
              f.speed = rnd(25, 45) * k;
              f.moodUntil = now + rnd(6, 10);
              f.next = Infinity;
            } else {
              f.mood = 'bobber';
              f.moodUntil = now + rnd(4, 10);
              f.next = Infinity;
            }
          }
          if (f.mood === 'follow' && f.follow && !f.follow.air) {
            const o = f.follow;
            f.tx = clamp(o.x - Math.sign(o.vx || 1) * f.size * 1.8, 16, W - 16);
            f.ty = o.y;
            f.speed = Math.max(20 * k, Math.hypot(o.vx, o.vy) * 1.05);
          } else if (f.mood === 'bobber') {
            f.tx = clamp(bobX, 16, W - 16);
            f.ty = waterY + 26 * k;
            f.speed = 28 * k;
            if (nib && nib.kind === 'yank') {
              f.mood = 'dart';
              f.moodUntil = now + 1.2;
              f.burst = 1;
              f.speed = rnd(40, 60) * k;
              f.tx = clamp(f.x + rnd(-300, 300) * k, 16, W - 16);
              f.ty = rnd(waterY + 16 * k, H - 12 * k);
              f.next = Infinity;
            }
          }
          const dx = f.tx - f.x,
            dy = f.ty - f.y,
            d = Math.hypot(dx, dy) || 1;
          if (d < 14 || now > f.next) {
            if (f.mood === 'surface' && f.y < waterY + 30 * k) {
              ripple(f.x, waterY + 4 * k, rnd(14, 28), 0.7);
              spawnBubble(f.x, f.y - 3 * k);
              for (let i = 0; i < 3; i++) {
                drops.push({
                  x: f.x,
                  y: waterY + 2,
                  vx: rnd(-30, 30) * k,
                  vy: -rnd(60, 120) * k,
                  life: rnd(0.3, 0.5),
                });
              }
              f.bloops -= 1;
              if (f.bloops <= 0) f.moodUntil = now;
              else f.tx = clamp(f.x + rnd(-90, 90) * k, 16, W - 16);
            } else if (f.mood === 'wander') {
              f.tx = clamp(
                Math.random() < 0.7 ? f.x + rnd(-280, 280) * k : rnd(20, W - 20),
                16,
                W - 16,
              );
              f.ty = waterY + 16 * k + (rows - 28 * k) * clamp(f.pref + rnd(-0.25, 0.25));
              f.speed = rnd(25, 65) * k;
              f.next = now + rnd(1.5, 6);
              if (Math.random() < 0.2) f.burst = rnd(0.3, 0.8);
              if (Math.random() < 0.15) f.speed = rnd(4, 14) * k;
            } else if (f.mood === 'idle') {
              f.tx = clamp(f.x + rnd(-30, 30) * k, 16, W - 16);
              f.ty = clamp(f.y + rnd(-12, 12) * k, waterY + 16 * k, H - 12 * k);
            } else if (f.mood === 'dart') f.moodUntil = now;
          }
          const sp = f.speed * (f.burst > 0 ? 2.5 : 1);
          f.burst = Math.max(0, f.burst - dt);
          f.vx = damp(f.vx, (dx / d) * sp, f.turn, dt);
          f.vy = damp(f.vy, (dy / d) * sp * 0.72, f.turn, dt);
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          f.x = clamp(f.x, 10, W - 10);
          f.y = clamp(f.y, waterY + 14 * k, H - 8 * k);
          if (Math.random() < dt * 0.22 && f.y > waterY + 28 * k) spawnBubble(f.x, f.y);
          if (
            f.y < waterY + 30 * k &&
            Math.hypot(f.vx, f.vy) > 55 * k &&
            Math.random() < dt * 0.8
          ) {
            ripple(f.x, waterY + 5 * k, rnd(20, 36), 0.45);
          }
        }
        const speedNow = Math.hypot(f.vx, f.vy);
        f.tail += dt * (2.8 + (speedNow * 0.06) / k);
        const target = Math.atan2(f.air ? f.vy : f.vy * 0.6, f.vx);
        let da = target - f.ang;
        while (da > Math.PI) da -= TAU;
        while (da < -Math.PI) da += TAU;
        if (speedNow > 3) {
          const prevAng = f.ang;
          f.ang += da * (1 - Math.exp(-6 * dt));
          f.angVel = damp(f.angVel, (f.ang - prevAng) / Math.max(dt, 0.001), 12, dt);
        }

        const L = f.size,
          hh = L * 0.34;
        const depth = f.air ? 0 : 0.2 + clamp((f.y - waterY) / rows) * 0.5;
        const wc = BASE_RGB.waterDeep;
        const body = g(mix(f.col, wc, depth)),
          belly = g(mix(mix(f.col, [255, 255, 255], 0.45), wc, depth)),
          dark = g(mix(mix(f.col, [20, 30, 40], 0.35), wc, depth));
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.ang);
        const flipped = Math.cos(f.ang) < 0 ? -1 : 1;
        if (flipped < 0) ctx.scale(1, -1);
        ctx.globalAlpha = f.air ? 1 : 0.85;
        const wag = Math.sin(f.tail) + clamp(f.angVel * 0.08 * flipped, -0.5, 0.5);
        const ty = wag * hh * 0.62,
          wag2 = Math.sin(f.tail - 0.75);
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(-L * 0.5, ty * 0.6);
        ctx.lineTo(-L * 0.98, ty * 0.6 - hh * 0.95 + wag2 * hh * 0.52);
        ctx.quadraticCurveTo(
          -L * 0.82,
          ty * 0.6 + wag2 * hh * 0.4,
          -L * 0.98,
          ty * 0.6 + hh * 0.95 + wag2 * hh * 0.52,
        );
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(L * 0.1, -hh * 0.9);
        ctx.lineTo(-L * 0.12, -hh * 1.55);
        ctx.lineTo(-L * 0.28, -hh * 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.moveTo(L * 0.6, 0);
        ctx.bezierCurveTo(
          L * 0.35,
          -hh * 1.15,
          -L * 0.25,
          -hh * 1.0 + ty * 0.25,
          -L * 0.55,
          ty * 0.65 - hh * 0.22,
        );
        ctx.lineTo(-L * 0.55, ty * 0.65 + hh * 0.22);
        ctx.bezierCurveTo(
          -L * 0.25,
          hh * 1.0 + ty * 0.25,
          L * 0.35,
          hh * 1.15,
          L * 0.6,
          0,
        );
        ctx.fill();
        ctx.fillStyle = belly;
        ctx.globalAlpha *= 0.7;
        ell(L * 0.05, hh * 0.38 + ty * 0.12, L * 0.38, hh * 0.34);
        ctx.globalAlpha = f.air ? 1 : 0.85;
        ctx.fillStyle = dark;
        ell(-L * 0.02, hh * 0.1, L * 0.14, hh * 0.28, 0.5);
        ctx.fillStyle = '#10202a';
        circle(L * 0.38, -hh * 0.22, Math.max(1, L * 0.065));
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      /* rising underwater bubbles */
      bubbles = bubbles.filter((b) => b.life > 0);
      ctx.strokeStyle = 'rgba(235, 250, 255, 0.58)';
      ctx.lineWidth = 1;
      for (const b of bubbles) {
        b.y -= b.vy * dt;
        b.x += fbm(now * 2.4 + b.ph) * 14 * k * dt;
        if (b.y <= waterY + 4 * k) {
          ripple(b.x, b.y, rnd(8, 15), 0.38);
          b.life = 0;
        } else {
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r, 0, TAU);
          ctx.stroke();
        }
      }

      /* ---- water shimmer waves & diamond glitter ---- */
      ctx.lineCap = 'round';
      for (let j = 0; j < 6; j++) {
        const yj = waterY + rows * (0.1 + j * 0.15),
          ph = wph[j];
        const a = amp * (0.8 + j * 0.25) * (0.6 + 0.8 * vn(now * 0.2 + j * 57));
        ctx.strokeStyle = j % 2 ? P.waterD : P.waterL;
        ctx.globalAlpha = (j % 2 ? 0.18 : 0.26) + 0.14 * vn(now * 0.3 + j * 13);
        ctx.lineWidth = (1.1 + j * 0.22) * k;
        ctx.beginPath();
        for (let x = 0; x <= W + 10; x += 10) {
          const y =
            yj +
            a *
              (Math.sin(x * (0.012 + j * 0.002) + ph) +
                0.5 * Math.sin(x * 0.031 + wph[(j + 3) % 7] * 1.4));
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = P.waterL;
      ctx.lineWidth = 1.6 * k;
      ctx.beginPath();
      for (let x = 0; x <= W + 8; x += 8) {
        const y = edge(x) + 1;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (glints.length < 32 && due('glint', 0.04, 0.2, now)) {
        const nearSun = Math.random() < 0.65;
        glints.push({
          x: nearSun ? clamp(bx + rnd(-160, 160) * k, 20, W - 20) : rnd(0, W),
          y: waterY + rnd(4, rows - 6),
          life: 0,
          max: rnd(0.4, 1.4),
          size: rnd(3.5, 9.5) * k,
          star: Math.random() < 0.42,
        });
      }
      glints = glints.filter((s) => s.life < s.max);
      ctx.fillStyle = n > 0.5 ? '#dff0ff' : '#fffdf0';
      ctx.strokeStyle = n > 0.5 ? '#dff0ff' : '#fffdf0';
      ctx.lineWidth = 1.4 * k;
      for (const s of glints) {
        s.life += dt;
        const vis = Math.sin((Math.PI * s.life) / s.max);
        ctx.globalAlpha = vis * (0.45 + 0.35 * light + 0.15 * n) * (1 - rain * 0.7);
        if (s.star) {
          sparkle4(s.x, s.y, s.size * 0.48 * vis);
        } else {
          ctx.beginPath();
          ctx.moveTo(s.x - s.size, s.y);
          ctx.lineTo(s.x + s.size, s.y);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      const bodyAlpha =
        (phase < 1 ? smooth(elev * 3 + 0.25) : smooth(n * 1.4) * 0.85) * (1 - rain * 0.7);
      if (bodyAlpha > 0.05) {
        const cx = clamp(bx, W * 0.1, W * 0.9);
        ctx.strokeStyle = phase < 1 ? '#fff4c8' : '#e6edff';
        ctx.lineWidth = 2.2 * k;
        for (let i = 0; i < 12; i++) {
          const y = waterY + 6 * k + (i * (rows - 10)) / 12;
          const wv =
            (0.4 + 0.6 * vn(now * (1.2 + i * 0.11) + i * 9)) * (10 + i * 3.2) * k;
          const ox = fbm(now * (0.6 + i * 0.05) + i * 7) * (6 + i * 1.4) * k;
          ctx.globalAlpha = bodyAlpha * 0.58 * (1 - i / 14);
          ctx.beginPath();
          ctx.moveTo(cx + ox - wv, y);
          ctx.lineTo(cx + ox + wv, y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      /* ripples */
      if (due('ambient', 1.4, 6.2, now)) {
        ripple(rnd(20, W - 20), waterY + rnd(10, rows - 10), rnd(25, 60), 0.5);
      }
      if (due('bobripple', 3, 14, now)) ripple(bobX, waterY + 4 * k, rnd(15, 28), 0.5);
      ripples = ripples.filter((q) => q.r < q.max);
      ctx.strokeStyle = P.waterL;
      ctx.lineWidth = 1.6 * k;
      for (const q of ripples) {
        q.r += q.sp * dt;
        ctx.globalAlpha = q.a * (1 - q.r / q.max);
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, q.r, q.r * 0.3, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(232,250,255,0.5)';
      ctx.lineWidth = 1.3 * k;
      for (const px of [dockX + dockW * 0.08 + 4 * k, dockX + dockW * 0.84 + 4 * k]) {
        const r = (7 + fbm(now * 0.9 + px) * 2) * k;
        ctx.beginPath();
        ctx.ellipse(px, waterY + 6 * k, r, r * 0.3, 0, 0, TAU);
        ctx.stroke();
      }

      const br0 = 0.9 * u;
      ctx.strokeStyle = 'rgba(232,250,255,0.58)';
      ctx.beginPath();
      ctx.ellipse(
        bobX,
        waterY + 3 * k,
        br0 * (1.8 + 0.25 * fbm(now * 1.3)),
        br0 * 0.5,
        0,
        0,
        TAU,
      );
      ctx.stroke();
      ctx.fillStyle = '#e8604c';
      ctx.beginPath();
      ctx.arc(bobX, bobY, br0, Math.PI, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(bobX, bobY, br0, 0, Math.PI);
      ctx.fill();

      drops = drops.filter((d) => d.life > 0);
      ctx.fillStyle = P.waterL;
      for (const d of drops) {
        d.vy += 900 * k * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.life -= dt;
        ctx.globalAlpha = clamp(d.life * 2) * 0.9;
        circle(d.x, d.y, 1.8 * k);
      }
      ctx.globalAlpha = 1;

      /* drifting sakura petals & foliage leaves */
      if (light > 0.2 && trees.length && due('petal', 0.9, 5.2, now)) {
        const t = pick(trees);
        petals.push({
          x: t.x + rnd(-t.w, t.w) * 0.38,
          y: waterY - t.h * rnd(0.32, 0.85),
          vy: rnd(20, 44) * k,
          phase: rnd(0, 100),
          rot: rnd(0, 6),
          col: t.isSakura ? 'leafA' : pick<PalKey>(['leafB', 'leafC']),
          floating: false,
          life: rnd(9, 18),
        });
      }
      if (petals.length > 100) petals.splice(0, petals.length - 100);
      petals = petals.filter((l) => l.life > 0 && l.x > -20 && l.x < W + 20);
      for (const l of petals) {
        if (!l.floating) {
          l.y += l.vy * dt;
          l.x += (windNow * 88 + fbm(now * 0.9 + l.phase) * 42) * dt;
          l.rot += dt * (1.5 + fbm(now + l.phase) * 2);
          if (l.y >= waterY + 4 * k) {
            l.floating = true;
            l.y = waterY + rnd(6, 24) * k;
            ripple(l.x, l.y, 20, 0.4);
          } else if (l.y >= yb && (l.x < bankL || l.x > bankR)) l.life = 0;
        } else {
          l.x += windNow * 22 * dt;
          l.life -= dt;
          l.rot = fbm(now * 0.5 + l.phase) * 0.4;
        }
        ctx.globalAlpha = l.floating ? clamp(l.life / 3) : 0.95;
        ctx.fillStyle = P[l.col];
        ell(
          l.x,
          l.y,
          4.2 * k,
          (l.floating ? 1.4 : 2.3 * Math.abs(Math.cos(l.rot * 1.3)) + 0.6) * k,
          l.rot,
        );
      }
      ctx.globalAlpha = 1;

      /* wind streaks */
      if (windNow > 0.5 && due('streak', 0.15, 0.9, now)) {
        const m = rnd(0.8, 1.8);
        streaks.push({
          x: rnd(-60, W * 0.7),
          y: rnd(waterY * 0.15, waterY - 40 * k),
          len: rnd(50, 160) * k,
          life: m,
          max: m,
          sp: (200 + windNow * 380) * k,
        });
      }
      streaks = streaks.filter((s) => s.life > 0);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.5 * k;
      for (const s of streaks) {
        s.life -= dt;
        s.x += s.sp * dt;
        ctx.globalAlpha = 0.36 * Math.sin(Math.PI * (1 - s.life / s.max));
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.quadraticCurveTo(s.x + s.len * 0.5, s.y - 8 * k, s.x + s.len, s.y + 2 * k);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      /* rain */
      if (rain > 0.02) {
        rainAcc += rain * dt * W * 0.55;
        while (rainAcc >= 1) {
          rainAcc -= 1;
          if (rdrops.length >= 500) continue;
          const x = rnd(-40, W + 40);
          rdrops.push({
            x,
            y: -20,
            vy: rnd(650, 950) * k,
            ly: x < bankL || x > bankR ? rnd(yb * 0.5, yb + 10) : rnd(waterY, H),
          });
        }
        ctx.strokeStyle = `rgba(225,238,248,${0.18 + 0.32 * rain})`;
        ctx.lineWidth = 1.2 * k;
        ctx.lineCap = 'round';
        const vx = windNow * 150 * k;
        ctx.beginPath();
        rdrops = rdrops.filter((r) => {
          r.y += r.vy * dt;
          r.x += vx * dt;
          if (r.y >= r.ly) {
            if (r.ly >= waterY && ripples.length < 70 && Math.random() < 0.3) {
              ripple(r.x, r.ly, rnd(10, 20), 0.4);
            }
            return false;
          }
          ctx.moveTo(r.x - vx * 0.03, r.y - r.vy * 0.03);
          ctx.lineTo(r.x, r.y);
          return true;
        });
        ctx.stroke();
      } else rdrops = [];

      /* fireflies */
      if (n > 0.35) {
        const vis = smooth((n - 0.35) / 0.4);
        for (const f of flies) {
          const ax = fbm(now * 0.7 + f.ph) * 44;
          const ay = fbm(now * 0.8 + f.ph + 31) * 30;
          f.vx = damp(f.vx, ax + windNow * 14, 2.2, dt);
          f.vy = damp(f.vy, ay, 2.2, dt);
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          if (f.x < 0) f.x = W;
          if (f.x > W) f.x = 0;
          f.y = clamp(f.y, waterY * 0.45, waterY - 10);
          if (now > f.next) {
            f.on = !f.on;
            f.next = now + (f.on ? rnd(0.5, 2.4) : rnd(0.6, 4.2));
          }
          f.glow = damp(f.glow, f.on ? 1 : 0, 3.6, dt);
          if (f.glow < 0.03) continue;
          const a = f.glow * vis * (1 - rain * 0.8);
          ctx.fillStyle = '#dfff8a';
          ctx.globalAlpha = 0.1 * a;
          circle(f.x, f.y, 9 * k);
          ctx.globalAlpha = 0.25 * a;
          circle(f.x, f.y, 4.5 * k);
          ctx.globalAlpha = a;
          ctx.fillStyle = '#f4ffb0';
          circle(f.x, f.y, 1.6 * k);
        }
        ctx.globalAlpha = 1;
      }

      if (n > 0.05) {
        ctx.fillStyle = `rgba(6,12,34,${n * 0.1})`;
        ctx.fillRect(0, 0, W, H);
      }
    };

    /* ---------- loop ---------- */
    build();
    let raf = 0,
      last = performance.now();
    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) {
        last = ts;
        return;
      }
      const d = ts - last;
      if (reduce && d < 66) return;
      last = ts;
      tick(ts / 1000, Math.min(d / 1000, 0.05));
    };
    raf = requestAnimationFrame(frame);

    let rt = 0;
    const onResize = () => {
      window.clearTimeout(rt);
      rt = window.setTimeout(build, 150);
    };
    window.addEventListener('resize', onResize);

    const onVisibility = () => {
      if (!document.hidden) last = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const onMotionChange = (event: MediaQueryListEvent) => {
      reduce = event.matches;
      last = performance.now();
    };
    motionQuery.addEventListener('change', onMotionChange);

    const onPointerMove = (e: PointerEvent) => {
      pointerPos.x = e.clientX;
      pointerPos.y = e.clientY;
      pointerPos.active = true;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const rippleTimers = new Set<number>();
    const onPointer = (e: PointerEvent) => {
      const x = e.clientX,
        y = e.clientY;
      const now = performance.now() / 1000;
      if (y < waterY) {
        if (Math.abs(x - (dockX + dockW * 0.34)) < 110 * k) {
          twitch = 0.34;
          twitchSide = Math.random() < 0.5 ? 0 : 1;
          gazeTarget = clamp((x - (dockX + dockW * 0.34)) * 0.004, -0.35, 0.35);
        }
        return;
      }
      ripple(x, y, rnd(60, 90), 0.9);
      const timer = window.setTimeout(() => {
        rippleTimers.delete(timer);
        ripple(x, y, rnd(35, 55), 0.6);
      }, 160);
      rippleTimers.add(timer);
      for (const f of fish) {
        if (f.air || Math.hypot(f.x - x, f.y - y) > 140 * k) continue;
        f.mood = 'dart';
        f.moodUntil = now + rnd(1, 2);
        f.tx = clamp(
          f.x + Math.sign(f.x - x || 1) * rnd(160, 340) * k,
          16,
          W - 16,
        );
        f.ty = rnd(waterY + 16 * k, H - 12 * k);
        f.burst = rnd(0.6, 1.1);
        f.speed = rnd(40, 60) * k;
        f.next = Infinity;
      }
    };
    window.addEventListener('pointerdown', onPointer, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(rt);
      rippleTimers.forEach((timer) => window.clearTimeout(timer));
      rippleTimers.clear();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      motionQuery.removeEventListener('change', onMotionChange);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}
