'use client';

import { useEffect, useRef } from 'react';

type Ctx = CanvasRenderingContext2D;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
type Spring = { p: number; v: number };
const makeSpring = (p: number): Spring => ({ p, v: 0 });
const stepSpring = (s: Spring, target: number, dt: number, f = 7, zeta = 0.82) => {
  const a = f * f * (target - s.p) - 2 * zeta * f * s.v;
  s.v += a * dt;
  s.p += s.v * dt;
  return s.p;
};
const hashNoise = (i: number, seed: number) => {
  const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453123;
  return (v - Math.floor(v)) * 2 - 1;
};
const noise1 = (x: number, seed = 0) => {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hashNoise(i, seed) * (1 - u) + hashNoise(i + 1, seed) * u;
};
const fbm = (x: number, seed = 0) =>
  noise1(x, seed) * 0.57 + noise1(x * 2.03 + 17, seed + 3) * 0.29 + noise1(x * 4.17 + 43, seed + 7) * 0.14;

const STALLS = [
  { sign: 'Juices', icon: '🥤', robe: '#0f8b6d', hair: '#17100d', style: 0 },
  { sign: 'Ice cream', icon: '🍨', robe: '#c2185b', hair: '#1c120e', style: 1 },
  { sign: 'Curries', icon: '🍛', robe: '#e65100', hair: '#141010', style: 2 },
  { sign: 'Burgers', icon: '🍔', robe: '#1e4fa3', hair: '#1a1210', style: 3 },
];
const LINES = [
  'You’ve got this!', 'Dream big, eat well!', 'Small steps count!', 'Keep going, champ!',
  'Today is your day!', 'Never give up!', 'Start now, shine later!', 'Hard work pays off!',
  'Smile, you’re doing great!', 'Fuel up and win!',
];
const IDLE = ['wipe', 'prep', 'wave', 'taste'];

let lit = false;
const shade = (c: Ctx, x: number, y: number, rx: number, ry: number) => {
  if (!lit || rx < 6 || ry < 4) return;
  const g = c.createRadialGradient(x - rx * 0.35, y - ry * 0.45, 1, x, y, Math.max(rx, ry) * 1.25);
  g.addColorStop(0, 'rgba(255,225,170,.22)');
  g.addColorStop(0.55, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(20,5,0,.45)');
  c.fillStyle = g;
  c.fill();
};
const box = (c: Ctx, x: number, y: number, w: number, h: number, col: string, r = 0) => {
  c.fillStyle = col;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
  if (col[0] === '#') shade(c, x + w / 2, y + h / 2, w / 2, h / 2);
};
const dot = (c: Ctx, x: number, y: number, rx: number, col: string, ry = rx) => {
  c.fillStyle = col;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
  if (col[0] === '#') shade(c, x, y, rx, ry);
};
const line = (c: Ctx, p: number[], col: string, w: number) => {
  c.strokeStyle = col;
  c.lineWidth = w;
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.stroke();
};
const text = (c: Ctx, s: string, x: number, y: number, size: number, col: string) => {
  c.fillStyle = col;
  c.font = `bold ${size}px serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y);
};

function head(c: Ctx, x: number, y: number, s: any, blink: boolean, happy: boolean, gazeX = 0, gazeY = 0) {
  if (s.style === 0) for (let k = 0; k < 6; k++) dot(c, x + 28 + k * 1.5, y + 8 + k * 13, 11 - k, s.hair, 10);
  if (s.style === 1) {
    dot(c, x, y - 34, 16, s.hair);
    for (let k = 0; k < 7; k++) dot(c, x - 18 + k * 6, y - 38 - Math.sin((k / 6) * 3.14) * 12, 4, '#fffdf0');
  }
  dot(c, x, y - 4, 33, s.hair);
  dot(c, x, y + 4, 28, '#d99a6c', 29);
  // fringe
  c.fillStyle = s.hair;
  c.beginPath();
  c.moveTo(x - 31, y);
  [[-30, -30], [0, -40], [30, -30], [31, 0], [18, -14], [12, -3], [2, -17], [-8, -5], [-16, -16]]
    .forEach(([a, b]) => c.lineTo(x + a, y + b));
  c.fill();
  if (s.style === 2) {
    box(c, x - 24, y - 52, 48, 28, '#fff', 4);
    [-18, 0, 18].forEach((k) => dot(c, x + k, y - 52, 14, '#fff'));
  }
  if (s.style === 3) {
    dot(c, x, y - 28, 34, '#ff9933', 18);
    for (let k = -1; k < 2; k++) line(c, [x - 30, y - 24 + k * 7, x + 28, y - 38 + k * 7], '#d9731a', 3);
  }
  line(c, [x + 1, y + 9, x - 2, y + 16, x + 2, y + 16], '#a96c45', 1.5);
  [-12, 12].forEach((e) => {
    if (blink || happy) line(c, [x + e - 6, y + 8, x + e, y + (happy ? 4 : 9), x + e + 6, y + 8], '#2a1a18', 2.5);
    else {
      dot(c, x + e, y + 7, 5.5, '#f7efe6', 3.5);
      dot(c, x + e + gazeX, y + 7 + gazeY, 2.8, '#2a160e');
      dot(c, x + e + gazeX + 1, y + 6 + gazeY, 0.9, '#fff');
      line(c, [x + e - 6, y + 3, x + e, y + 1, x + e + 6, y + 3], '#2a1a18', 1.6);
    }
    dot(c, x + e * 1.5, y + 19, 5, 'rgba(240,110,100,.4)', 3);
  });
  line(c, [x - 5, y + 21, x, y + (happy ? 27 : 23), x + 5, y + 21], '#8c3b34', 2);
  if (s.style < 2) dot(c, x, y - 4, 3, '#c1121f');
  else line(c, [x - 10, y + 19, x, y + 16, x + 10, y + 19], s.hair, 4);
  if (s.style < 2) [-30, 30].forEach((k) => dot(c, x + k, y + 16, 4, '#ffd166'));
}

function drawStall(c: Ctx, i: number, w: any, t: number, dt: number) {
  const s = STALLS[i];
  const p = w.t / w.dur;
  const busy = w.task === 'make';
  const wob = fbm(t * 1.7 + i * 13, i + 1);

  if (i === 2) {
    box(c, 168, 0, 62, 62, '#6f767d', 4);
    c.fillStyle = '#9aa1a8';
    c.beginPath();
    c.moveTo(168, 60); c.lineTo(230, 60); c.lineTo(268, 104); c.lineTo(130, 104);
    c.fill();
  } else if (i === 3) {
    box(c, 98, 40, 104, 28, '#5b1f12', 6);
    text(c, 'Burgers', 150, 55, 16, '#ffd98a');
    box(c, 30, 74, 240, 6, '#c9ced3');
    [48, 100, 152].forEach((x, k) => box(c, x + fbm(t * 0.7 + k * 4, i + 3) * w.wind, 80, 26, 34, '#fff6dc', 2));
  } else {
    box(c, 40, 102, 220, 7, '#7a3f1d');
    for (let x = 54; x < 240; x += 40) {
      dot(c, x + 9, 90, 13, x % 3 ? '#d4a237' : '#b5652f', 12);
      box(c, x + 3, 73, 12, 7, '#d4a237', 3);
    }
  }

  // worker
  w.px ??= 105;
  const goal = busy ? 108 + fbm(t * 0.55 + i * 7, i + 11) * 7 : w.spot ?? 105;
  w.px = stepSpring(w.position, goal, dt, 2.8, 0.92);
  const bob = stepSpring(w.breath, 0.6 + fbm(t * 0.38 + i * 4, i + 5) * 0.5, dt, 1.8, 0.85);
  const step = Math.abs(goal - w.px) > 3 ? Math.abs(fbm(t * 2.8 + i * 5, i + 17)) * 2.8 : 0;
  const x = w.px;
  const y = 154 + bob - step;
  dot(c, 105, 232, 62, 'rgba(0,0,0,.35)', 12);
  box(c, x - 9, y + 18, 18, 18, '#c4875a', 6);
  box(c, x - 34, y + 30, 68, 82, s.robe, 20);
  line(c, [x - 20, y + 32, x, y + 56, x + 20, y + 32], '#f4ead5', 6);
  box(c, x - 22, y + 66, 44, 44, '#e9dcc0', 4);
  c.save();
  c.translate(x, y + 30);
  c.rotate(stepSpring(w.tilt, (busy ? 0.07 : 0) + fbm(t * 0.22 + i * 8, i + 19) * 0.045 + (w.look ?? 0), dt, 2.2, 0.9));
  c.scale(0.78, 0.82);
  head(c, 0, -30, s, w.blink > 0, w.task === 'serve' || w.task === 'wave', w.gaze?.p ?? 0, fbm(t * 0.3 + i * 9, i + 23) * 0.7);
  c.restore();

  // hands
  let rx = x + 48, ry = y + 66, lx = x - 40, ly = y + 74;
  if (busy) { rx = 178 + wob * 5; ry = i === 2 ? 190 + Math.cos(t * 5) * 6 : 192 + wob * 6; lx = x + 6; }
  if (w.task === 'serve') { rx = 222; ry = 205; }
  if (w.task === 'wave') { rx = x + 52 + wob * 8; ry = y + 4; }
  if (w.task === 'wipe') { rx = x + 40 + fbm(t * 1.9 + i * 6, i + 25) * 22; ry = 224; }
  if (w.task === 'prep') ry += wob * 8;
  if (w.task === 'taste') { rx = x + 12; ry = y + 30; }
  const h: Spring[] = (w.h ||= [makeSpring(lx), makeSpring(ly), makeSpring(rx), makeSpring(ry)]);
  [lx, ly, rx, ry] = [lx, ly, rx, ry].map((v, k) => stepSpring(h[k], v + fbm(t * 1.3 + i * 11 + k * 8, i + 29) * 1.8, dt, 9, 0.76));
  [[x - 28, lx, ly], [x + 28, rx, ry]].forEach(([sx, hx, hy]) => {
    line(c, [sx, y + 42, (sx + hx) / 2, Math.max(hy, y + 42) + 8, hx, hy], s.robe, 15);
    dot(c, hx, hy, 8, '#d99a6c');
  });

  // counter
  box(c, -12, 222, 322, 14, '#b8bec4');
  box(c, -12, 236, 322, 58, '#80868d');
  for (let k = 24; k < 285; k += 18) line(c, [k, 240, k, 290], '#747a82', 2);
  if (w.task === 'wipe') box(c, rx - 12, 218, 24, 8, '#dfe8ea', 3);

  const puff = (px: number, py: number, n: number) => {
    for (let k = 0; k < n; k++) {
      const a = (t * 0.31 + k / n + fbm(k * 5 + i * 7, k + i) * 0.12) % 1;
      const curl = fbm(t * 0.8 + a * 5 + k, i + k * 3) * 10;
      dot(c, px + curl + w.wind * a * 9, py - a * 55, 4 + a * 9, `rgba(255,255,255,${0.3 * (1 - a)})`);
    }
  };

  if (i === 0) {
    const jx = 195 + (busy && p > 0.3 ? wob * 2 : 0);
    box(c, 178, 208, 36, 16, '#2b2b33', 4);
    box(c, jx - 17, 160, 34, 50, 'rgba(210,240,255,.35)', 5);
    const f = busy ? Math.min(1, p * 2) * 38 : 8;
    box(c, jx - 14, 207 - f, 28, f, w.flavor, 3);
    if (busy && p > 0.3) for (let k = 0; k < 6; k++) dot(c, jx + rnd(-11, 11), 205 - rnd(0, f), 2.5, '#fff8');
    box(c, jx - 18, 153, 36, 9, '#2b2b33', 3);
    if ((busy && p > 0.72) || w.task === 'serve') {
      const fill = busy ? Math.min(1, (p - 0.72) / 0.25) : 1;
      if (busy && fill < 1) line(c, [212, 172, 232, 180, 232, 214], w.flavor, 3);
      box(c, 223, 220 - fill * 24, 18, fill * 24, w.flavor, 3);
      box(c, 222, 192, 20, 30, 'rgba(220,245,255,.3)', 4);
    }
    ['#ff9f1c', '#e63965', '#8ac926'].forEach((col, k) => dot(c, 38 + k * 20, 213, 11, col));
  }
  if (i === 1) {
    box(c, 22, 198, 80, 26, '#cfd8dc', 5);
    ['#fff1b8', '#ff9ebb', '#8d5a3b'].forEach((col, k) => dot(c, 40 + k * 23, 199, 11, col));
    c.fillStyle = '#f4ead5';
    c.beginPath();
    c.moveTo(176, 196); c.lineTo(214, 196); c.lineTo(207, 222); c.lineTo(183, 222);
    c.fill();
    const n = busy ? Math.floor(p * 4) : w.task === 'serve' ? 3 : 0;
    for (let k = 0; k < Math.min(n, 3); k++) dot(c, 195 + (k % 2) * 4, 191 - k * 16, 16 - k * 2, ['#fff1b8', '#ff9ebb', '#8d5a3b'][k], 12);
    if (n >= 3) dot(c, 198, 147, 5, '#d62839');
  }
  if (i === 2) {
    box(c, 160, 214, 80, 10, '#222');
    c.globalCompositeOperation = 'lighter';
    dot(c, 199, 208, 58, `rgba(255,110,20,${busy ? 0.14 + Math.abs(fbm(t * 4 + i, 71)) * 0.07 : 0.06})`, 34);
    for (let k = 0; k < 8; k++) {
      const fx = 170 + k * 8, hh = busy ? 12 + Math.abs(fbm(t * 5 + k * 3, i + k)) * 14 : 5;
      [['rgba(255,90,0,.85)', 5, 1], ['rgba(255,220,90,.9)', 2.5, 0.55]].forEach(([col, wd, m]: any) => {
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(fx - wd, 214);
        c.quadraticCurveTo(fx - wd, 214 - hh * m * 0.6, fx + rnd(-2, 2), 214 - hh * m);
        c.quadraticCurveTo(fx + wd, 214 - hh * m * 0.6, fx + wd, 214);
        c.fill();
      });
    }
    c.globalCompositeOperation = 'source-over';
    box(c, 164, 180, 70, 32, '#4a4e57', 12);
    dot(c, 199, 182, 36, '#d98b1f', 8);
    for (let k = 0; k < 5; k++) dot(c, 178 + k * 11, 182 + fbm(t * 1.8 + k * 2, i + 61) * 3, 4, ['#c1121f', '#588157'][k % 2]);
    if (busy) line(c, [rx, ry, 202 + fbm(t * 1.5 + i * 5, i + 63) * 18, 182], '#ddd', 4);
    puff(199, 172, busy ? 8 : 3);
    if (busy && t < (w.sparkUntil || 0))
      for (let k = 0; k < 7; k++) {
        const a = 0.7 + Math.abs(fbm(t * 3.5 + k * 7, i + k)) * 0.7;
        dot(c, 176 + k * 8 + fbm(t * 2.4 + k * 9, i + 12) * 4, 180 - a * 55, 3.4, ['#c1121f', '#588157', '#ffb703'][k % 3]);
      }
    for (let k = 0; k < 3; k++) { dot(c, 38 + k * 22, 218, 10, '#eee', 6); dot(c, 38 + k * 22, 215, 7, '#d98b1f', 3); }
  }
  if (i === 3) {
    box(c, 148, 210, 66, 14, '#33353c', 3);
    const flip = busy && p < 0.55 ? Math.max(0, Math.sin(p * 22)) * 34 : 0;
    if (busy && p < 0.55) { dot(c, 180, 206 - flip, 21, '#6b3519', 6); puff(180, 198, 5); }
    const layers = busy && p >= 0.55 ? Math.ceil((p - 0.55) * 11) : w.task === 'serve' ? 5 : 0;
    ['#d99a4e', '#5d2f16', '#ffca3a', '#6a994e', '#e5a85a'].slice(0, layers)
      .forEach((col, k) => box(c, 232, 214 - k * 8, 44, 9, col, k === 4 ? 9 : 3));
  }
  if (w.say) {
    box(c, 148, 112, 118, 28, '#fffdf5', 14);
    text(c, w.say, 207, 127, 14, '#222');
  }
}

export default function LiveShopScene() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current!;
    const c = cv.getContext('2d')!;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduceMotion = motionQuery.matches;
    let W = 0, H = 0, raf = 0, last = performance.now(), lastFrame = 0, t = 0;

    const resize = () => {
      const d = Math.min(window.devicePixelRatio || 1, window.innerWidth < 640 ? 1.5 : 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = W * d; cv.height = H * d;
      c.setTransform(d, 0, 0, d, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const workers = STALLS.map((_, i) => ({
      task: pick(IDLE), t: 0, dur: rnd(1, 4), say: '', blink: 0, blinkWait: rnd(1, 4),
      wind: 1, flavor: '#e63965', guest: null as any, px: 105, position: makeSpring(105),
      breath: makeSpring(0), tilt: makeSpring(0), gaze: makeSpring(0),
    }));
    const tables: any[] = Array.from({ length: 4 }, () => ({
      on: Math.random() < 0.7, t: rnd(5, 20), cols: [pick(['#7b2d8b', '#1d6fa5', '#b23a48']), pick(['#2e7d32', '#c77700', '#455a64'])],
      nextGesture: rnd(2, 7), lean: makeSpring(0), bite: makeSpring(0), toast: 0, blink: 0, blinkWait: rnd(1, 5),
    }));
    let fx: any[] = [], nextEvent = 2, wind = 1, windTarget = 1, windSpring = makeSpring(1);
    const lanternSway = makeSpring(0), lanternGlow = makeSpring(0.3);

    const event = () => {
      const e = pick(['petals', 'cat', 'flare', 'bell', 'fan', 'moth']);
      if (e === 'fan') windTarget = rnd(2.5, 4);
      else if (e === 'petals') for (let k = 0; k < 24; k++) fx.push({ e, x: rnd(0, W), y: rnd(-H * 0.4, 0), vx: rnd(-15, 25), vy: rnd(50, 90), col: pick(['#ff9f1c', '#ffd60a']), life: 14, ph: rnd(0, 40) });
      else if (e === 'cat') { const dir = pick([-1, 1]); fx.push({ e, x: dir > 0 ? -50 : W + 50, y: H - 22, vx: dir * rnd(45, 75), vy: 0, life: 45, phase: 'trot', nextAction: t + rnd(2, 5), dir }); }
      else if (e === 'flare') for (let k = 0; k < 30; k++) fx.push({ e, x: W * rnd(0.45, 0.55), y: H * 0.78, vx: rnd(-40, 40), vy: -rnd(50, 140), life: rnd(0.5, 1.5) });
      else if (e === 'moth') fx.push({ e, x: W * rnd(0.12, 0.88), y: H * 0.24, vx: rnd(-9, 9), vy: rnd(-5, 5), life: rnd(5, 9), ph: rnd(0, 100), targetX: rnd(0, W), targetY: rnd(H * 0.15, H * 0.42) });
      else fx.push({ e, x: rnd(0.2, 0.8) * W, y: H * 0.3, vx: 0, vy: -12, life: 2.5 });
      if (fx.length > 180) fx.splice(0, fx.length - 180);
    };

    const update = (w: any, i: number, dt: number) => {
      w.t += dt; w.wind = wind;
      if (w.blink > 0) w.blink = Math.max(0, w.blink - dt);
      else if ((w.blinkWait -= dt) <= 0) { w.blink = rnd(0.09, 0.16); w.blinkWait = rnd(1.8, 6.5); }
      if (!w.nextLook || (w.nextLook -= dt) <= 0) {
        w.lookTarget = w.guest ? rnd(-0.28, 0.08) : pick([-0.22, 0, 0.18]);
        w.nextLook = rnd(1.2, 4.8);
      }
      stepSpring(w.gaze, w.lookTarget || 0, dt, 10, 0.68);
      if (w.sparkNext === undefined) w.sparkNext = t + rnd(1, 5);
      if (w.task === 'make' && t >= w.sparkNext) {
        w.sparkUntil = t + rnd(0.12, 0.28);
        w.sparkNext = t + rnd(2.2, 6.5);
      }
      const g = w.guest;
      if (!g && Math.random() < dt / 9) w.guest = { x: 345, vx: 0, a: 0, col: '#f1eee6', got: false, phase: 'approach', wait: true, lean: makeSpring(0), head: makeSpring(0), pause: rnd(0.5, 1.8), blink: rnd(1, 4) };
      if (g) {
        g.a = Math.min(1, g.a + (g.got ? -dt * 0.6 : dt));
        if (g.phase === 'approach') {
          g.vx = stepSpring(g.motion ||= makeSpring(g.x), 255 + fbm(w.t * 0.25 + i * 3, i + 37) * 4, dt, 2.3, 0.94) - g.x;
          g.x += g.vx;
          if (Math.abs(g.x - 255) < 2) { g.x = 255; g.phase = 'pause'; g.pause = rnd(0.7, 2.2); }
        } else if (g.phase === 'pause') {
          g.pause -= dt;
          stepSpring(g.lean, Math.sin(g.pause * 2) * 0.04, dt, 2, 0.8);
        } else if (g.phase === 'leave') {
          const target = 350;
          g.vx = stepSpring(g.motion ||= makeSpring(g.x), target, dt, 2.1, 0.9) - g.x;
          g.x += g.vx;
        }
        if (g.blink > 0) g.blink -= dt;
        else if (Math.random() < dt * 0.3) g.blink = rnd(0.09, 0.15);
        if (g.got && g.a <= 0) w.guest = null;
      }
      if (g?.wait && g.phase === 'pause' && g.pause <= 0 && w.task !== 'make' && w.task !== 'serve') {
        g.wait = false;
        g.phase = 'order';
        Object.assign(w, { task: 'make', t: 0, dur: rnd(6, 11), say: 'Order! ' + STALLS[i].icon, flavor: pick(['#e63965', '#ff9f1c', '#8ac926', '#7b2cbf']) });
      }
      if (w.say && w.t > 2.2) w.say = '';
      if (w.t >= w.dur) {
        if (w.task === 'make' && w.guest) Object.assign(w, { task: 'serve', dur: rnd(2, 3), say: 'Ready! ' + STALLS[i].icon });
        else {
          if (w.task === 'serve' && w.guest) { w.guest.got = true; w.guest.phase = 'leave'; }
          const chat = Math.random() < 0.3 ? pick(['Chai?', 'Super!', 'Jaldi!', 'Nice one!', 'One more!']) : '';
          Object.assign(w, { task: pick(IDLE), dur: rnd(2, 6), say: chat, spot: rnd(70, 135), look: rnd(-0.14, 0.14) });
        }
        w.t = 0;
      }
    };

    const frame = (now: number) => {
      if (document.hidden) return;
      if (reduceMotion && now - lastFrame < 250) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastFrame = now;
      const dt = reduceMotion ? 0 : Math.min((now - last) / 1000, 0.05);
      last = now; t += dt;
      windTarget += (1 - windTarget) * dt * 0.22;
      wind = stepSpring(windSpring, windTarget, dt, 1.4, 0.9);
      const lanternX = stepSpring(lanternSway, fbm(t * 0.24 + 16) * 5 * wind, dt, 1.6, 0.82);
      const filament = stepSpring(lanternGlow, 0.3 + fbm(t * 2.4 + 60) * 0.035 + fbm(t * 7.2 + 9) * 0.012, dt, 5, 0.75);
      if (!reduceMotion && (nextEvent -= dt) < 0) { event(); nextEvent = rnd(3, 9); }

      const wide = W / H > 1.05;
      const cols = wide ? 4 : 2, rows = wide ? 1 : 2;
      const sc = Math.min(W / (cols * 320), (H * (wide ? 0.4 : 0.52)) / (rows * 310));
      const ox = (W - cols * 320 * sc) / 2, oy = H - rows * 310 * sc - H * 0.11;

      // terracotta wall, tiles, arched windows, marigold toran, floor
      const wall = c.createLinearGradient(0, 0, 0, H);
      wall.addColorStop(0, '#060608'); wall.addColorStop(1, '#2a160c');
      c.fillStyle = wall; c.fillRect(0, 0, W, H);
      for (let y = oy, r = 0; y < H; y += 28, r++)
        for (let x = (r % 2) * -24; x < W; x += 48) box(c, x + 1, y + 1, 46, 26, (r + Math.round(x / 48)) % 5 ? '#3a2014' : '#4a3a18', 3);
      [0.12, 0.88].forEach((k) => {
        box(c, W * k - 42, oy - 130, 84, 115, '#e0a458', 42);
        box(c, W * k - 34, oy - 122, 68, 100, '#16213e', 34);
        dot(c, W * k + 8, oy - 90, 11, '#ffe9b3');
        line(c, [W * k, oy - 122, W * k, oy - 22], '#e0a458', 4);
      });
      for (let x = 0, k = 0; x < W + 20; x += 18, k++) {
        const y = oy - 8 + Math.sin((x / 160) * Math.PI) ** 2 * 22 + Math.sin(t + k) * wind;
        dot(c, x, y, 8, k % 2 ? '#ff9f1c' : '#ffd60a');
        if (k % 4 === 0) dot(c, x, y + 15, 5, '#2d8a3e', 11);
      }
      box(c, 0, H - 40, W, 40, '#3a1a10');

      workers.forEach((w, i) => {
        update(w, i, dt);
        c.save();
        c.translate(ox + ((i % cols) * 320 + 10) * sc, oy + Math.floor(i / cols) * 310 * sc);
        c.scale(sc, sc);
        lit = true;
        drawStall(c, i, w, t, dt);
        lit = false;
        const g = w.guest;
        if (g) {
          c.globalAlpha = Math.max(0, g.a);
          const moving = g.phase === 'approach' || g.phase === 'leave';
          const y = 238 + (moving ? -Math.abs(fbm(t * 3 + i * 11, i + 50)) * 5 : fbm(t * 0.7 + i * 4, i + 52) * 1.3);
          c.save(); c.translate(g.x, y); c.rotate(stepSpring(g.lean, g.phase === 'order' ? -0.07 : 0, dt, 3, 0.82));
          box(c, -27, 18, 54, 55, g.col, 18);
          dot(c, 0, 0, 25, '#1d1a22');
          dot(c, 0, 3, 19, '#d99a6c');
          dot(c, -6, 0, 2.1, '#21130e'); dot(c, 5, 0, 2.1, '#21130e');
          line(c, [-18, 34, -36, 38], '#d99a6c', 9);
          dot(c, -38, 34, 22, '#c9ced3', 5);
          if (g.got) text(c, STALLS[i].icon, -38, 22, 26, '#fff');
          c.restore();
        }
        const sway = lanternX;
        c.globalCompositeOperation = 'lighter';
        const glow = c.createRadialGradient(150 + sway, 40, 4, 150 + sway, 130, 170);
        glow.addColorStop(0, `rgba(255,170,70,${0.22 + filament * 0.06})`);
        glow.addColorStop(1, 'rgba(255,140,40,0)');
        c.fillStyle = glow;
        c.fillRect(-20, -40, 340, 340);
        c.globalCompositeOperation = 'source-over';
        line(c, [150, -30, 150 + sway, 12], '#1a0e08', 2);
        dot(c, 150 + sway, 20, 20, '#b8862f', 10);
        dot(c, 150 + sway, 28, 7 + filament * 2, '#fff1c2', 5 + filament);
        c.restore();
      });

      for (let k = 0; k < 45; k++) {
        const mx = ((k * 137 + t * (4 + (k % 5)) + fbm(t * 0.11 + k, k) * 22) % W + W) % W;
        const my = oy + ((k * 53) % 200) + fbm(t * 0.2 + k * 4, k + 10) * 14;
        const moteAlpha = 0.14 + (fbm(t * 0.48 + k * 3, k + 30) + 1) * 0.055;
        dot(c, mx, my, 1.2, `rgba(255,220,160,${moteAlpha})`);
      }

      // soft dark edges for depth
      const edge = c.createRadialGradient(W / 2, H * 0.65, H * 0.25, W / 2, H * 0.65, Math.max(W, H) * 0.75);
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(1, 'rgba(0,0,0,.55)');
      c.fillStyle = edge;
      c.fillRect(0, 0, W, H);

      const n = wide ? 4 : 2;
      const ts = Math.min(1.15, W / (n * 260), H / 800);
      lit = true;
      tables.slice(0, n).forEach((tb, k) => {
        if ((tb.t -= dt) < 0) { tb.on = !tb.on; tb.t = tb.on ? rnd(15, 35) : rnd(3, 9); }
        c.save();
        c.translate((W * (k + 0.5)) / n, H - 62 * ts);
        c.scale(ts, ts);
        dot(c, 0, 55, 100, 'rgba(0,0,0,.4)', 14);
        if ((tb.nextGesture -= dt) <= 0) {
          tb.gesture = pick(['chat', 'bite', 'clink', 'pause', 'nod']);
          tb.nextGesture = rnd(2.2, 7.5);
          tb.leanTarget = tb.gesture === 'chat' ? rnd(-0.16, 0.16) : tb.gesture === 'nod' ? rnd(-0.1, 0.1) : 0;
          tb.biteTarget = tb.gesture === 'bite' ? 1 : 0;
          tb.toast = tb.gesture === 'clink' ? rnd(0.45, 0.8) : 0;
        }
        if (tb.gesture === 'nod' && tb.nextGesture > 6.8) tb.leanTarget = -0.12;
        const lean = stepSpring(tb.lean, tb.leanTarget || 0, dt, 3.2, 0.78);
        const bite = stepSpring(tb.bite, tb.biteTarget || 0, dt, 6, 0.68);
        if (tb.toast > 0) tb.toast -= dt;
        if (tb.blink > 0) tb.blink -= dt;
        else if ((tb.blinkWait -= dt) <= 0) { tb.blink = rnd(0.1, 0.16); tb.blinkWait = rnd(2, 6); }
        [-1, 1].forEach((d, j) => {
          box(c, d * 92 - 8, -40, 16, 95, '#4a2412', 6);
          if (!tb.on) return;
          box(c, d * 70 - 22, -28 + lean * 5, 44, 66, tb.cols[j], 16);
          dot(c, d * 66, -46 + lean * 5, 19, '#c98a60');
          dot(c, d * 70, -53 + lean * 5, 19, '#1a1210', 15);
          if (tb.blink > 0) line(c, [d * 72 - 5, -47 + lean * 5, d * 72, -44 + lean * 5, d * 72 + 5, -47 + lean * 5], '#21140f', 1.5);
          line(c, [d * 60, -14, d * 40, 4 - bite * 10, d * (36 + bite * 14), -4 - bite * 34], '#c98a60', 8);
        });
        box(c, -7, 5, 14, 50, '#3a1c0e');
        dot(c, 0, 4, 68, '#f1e4c8', 17);
        if (tb.on) [-30, 30].forEach((x) => { dot(c, x, 1, 18, '#fff', 6); dot(c, x, -1, 9, '#d98b1f', 4); });
        if (tb.toast > 0) {
          const clink = clamp(tb.toast / 0.7);
          line(c, [-26, -10, -18, -18, 0, -22, 18, -18, 26, -10], `rgba(255,235,170,${clink})`, 2);
          dot(c, 0, -20, 2.5 * clink, '#fff4c5');
        }
        dot(c, 0, -6, 6, '#ffb347', 9);
        // a guest says something encouraging now and then
        if ((tb.wait = (tb.wait ?? rnd(1, 6)) - dt) < 0) {
          tb.line = tb.line ? '' : pick(LINES);
          tb.side = pick([-1, 1]);
          tb.wait = tb.line ? rnd(3, 5) : rnd(3, 9);
        }
        if (tb.on && tb.line) {
          const wd = tb.line.length * 7.5 + 24;
          box(c, tb.side * 40 - wd / 2, -104, wd, 28, '#fffdf5', 14);
          text(c, tb.line, tb.side * 40, -90, 14, '#222');
        }
        c.restore();
      });
      lit = false;

      fx = fx.filter((f) => (f.life -= dt) > 0);
      fx.forEach((f) => {
        if (f.e === 'cat') {
          if (f.phase === 'trot' && t >= f.nextAction && f.x > W * 0.34 && f.x < W * 0.68) {
            f.phase = 'sniff'; f.vx = 0; f.nextAction = t + rnd(0.7, 1.5);
          } else if (f.phase === 'sniff' && t >= f.nextAction) {
            f.phase = 'hop'; f.nextAction = t + rnd(0.35, 0.55); f.hopStart = t;
          } else if (f.phase === 'hop' && t >= f.nextAction) {
            f.phase = 'trot'; f.vx = f.dir * rnd(45, 75); f.nextAction = Infinity;
          }
          if (f.phase !== 'sniff') f.x += f.vx * dt;
          const hop = f.phase === 'hop' ? Math.sin(clamp((t - f.hopStart) / Math.max(0.35, f.nextAction - f.hopStart)) * Math.PI) * 18 : 0;
          f.y = H - 22 - hop;
        } else if (f.e === 'moth') {
          f.motionX ||= makeSpring(f.x); f.motionY ||= makeSpring(f.y);
          const tx = f.targetX + fbm(t * 0.4 + f.ph, f.ph) * 34;
          const ty = f.targetY + fbm(t * 0.58 + f.ph + 17, f.ph + 2) * 22;
          f.x = stepSpring(f.motionX, tx, dt, 1.4, 0.78);
          f.y = stepSpring(f.motionY, ty, dt, 1.6, 0.74);
        } else {
          f.x += f.vx * dt * (f.e === 'petals' ? wind : 1);
          f.y += f.vy * dt;
        }
        if (f.e === 'petals') dot(c, f.x + fbm(t * 0.65 + f.ph, f.ph) * 12, f.y, 5, f.col, 3);
        if (f.e === 'flare') dot(c, f.x, f.y, 3, '#ffb000');
        if (f.e === 'bell') {
          const bellX = f.x + fbm(t * 4 + f.y, 11) * 4;
          c.strokeStyle = '#fff'; c.lineWidth = 2.5;
          c.beginPath(); c.moveTo(bellX - 9, f.y + 8); c.quadraticCurveTo(bellX - 7, f.y - 14, bellX, f.y - 15); c.quadraticCurveTo(bellX + 7, f.y - 14, bellX + 9, f.y + 8); c.stroke();
          line(c, [bellX - 11, f.y + 8, bellX + 11, f.y + 8], '#fff', 2.5);
          dot(c, bellX, f.y + 12, 3, '#ffd56b');
        }
        if (f.e === 'moth') {
          const flutter = 0.45 + 0.55 * Math.abs(fbm(t * 8 + f.ph, 4));
          dot(c, f.x - 3, f.y, 3 * flutter, '#ffe6a8', 1.7);
          dot(c, f.x + 3, f.y, 3 * flutter, '#fff4d6', 1.7);
          line(c, [f.x, f.y - 2, f.x, f.y + 3], '#59422c', 1.2);
        }
        if (f.e === 'cat') {
          const d = f.dir, s = fbm(t * 1.4 + f.x * 0.03, 7) * 5;
          if (f.phase === 'hop') box(c, f.x - 25, H - 27, 50, 18, '#805331', 3);
          dot(c, f.x, f.y, 20, '#e8dccb', 11);
          dot(c, f.x + d * 19, f.y - 10, 10, '#e8dccb');
          [-1, 1].forEach((k) => line(c, [f.x + d * 19 + k * 7, f.y - 15, f.x + d * 19 + k * 7, f.y - 23], '#d08a4a', 5));
          line(c, [f.x - d * 18, f.y - 3, f.x - d * 30, f.y - 18 + s], '#d08a4a', 5);
          [-10, 10].forEach((k, n) => line(c, [f.x + k, f.y + 6, f.x + k + (n ? s : -s), f.y + 17], '#e8dccb', 5));
          if (f.phase === 'sniff') {
            line(c, [f.x + d * 25, f.y - 2, f.x + d * 33, f.y - 4], '#fff0da', 1);
            dot(c, f.x + d * 22, f.y - 5, 1.8, '#49372b');
          }
        }
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
      } else {
        last = lastFrame = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    const onMotionChange = (event: MediaQueryListEvent) => {
      reduceMotion = event.matches;
      last = lastFrame = performance.now();
    };
    motionQuery.addEventListener('change', onMotionChange);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      motionQuery.removeEventListener('change', onMotionChange);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 w-full h-full z-0" />;
}
