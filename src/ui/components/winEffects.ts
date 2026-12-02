// ---------------------------------------------------------------------------
// Victory effects (Stage 46.1) — the level-reward finish flourishes a player can wear
// (LEVEL_REWARDS slot `winEffect`). Each effect is a CLOSED-FORM drawing: a pure
// `draw(ctx, t)` of the scene at time t (ms), built once from a seeded random, so a
// frame never depends on the previous one. That keeps it cheap (one canvas, a few
// dozen shapes, no per-frame allocation), frame-rate independent, and lets the
// reduced-motion path and the profile thumbnail paint a single still frame.
//
// No DOM/React here — WinEffectCanvas runs the requestAnimationFrame loop.
// ---------------------------------------------------------------------------

export const WIN_EFFECT_IDS = ['confetti', 'fireworks', 'goldRain', 'cardStorm', 'aurora'] as const;
export type WinEffectId = typeof WIN_EFFECT_IDS[number];

export function isWinEffectId(id: unknown): id is WinEffectId {
  return (WIN_EFFECT_IDS as readonly unknown[]).includes(id);
}

/** A built scene: paint frame `t` (ms since start) into a canvas of the built size. */
export interface WinEffectScene {
  /** Total length, ms; the runner fades out over the last FADE_MS and stops. */
  duration: number;
  /** The moment that best shows the effect — the still frame for reduced motion / thumbnails. */
  posterAt: number;
  draw(ctx: CanvasRenderingContext2D, t: number): void;
}

export const FADE_MS = 600;

type Rand = () => number;
/** mulberry32 — a tiny seeded PRNG so a scene (and its poster) is the same every time. */
export function seeded(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const range = (r: Rand, lo: number, hi: number) => lo + (hi - lo) * r();
const pick = <T,>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length];
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const TAU = Math.PI * 2;

/**
 * Ballistic motion with linear drag k (1/s) and gravity g (px/s²), closed form:
 * the particle eases to the terminal velocity g/k. Returns the offset after `s` seconds.
 */
function drift(v0: number, g: number, k: number, s: number): number {
  const vt = g / k;
  return vt * s + (v0 - vt) * (1 - Math.exp(-k * s)) / k;
}

/** Scene scale: 1 at a phone-sized screen; the 40px thumbnail shrinks every shape. */
function unit(w: number, h: number): number {
  return Math.max(0.3, Math.min(1.5, Math.min(w, h) / 390));
}
/** Fewer particles on a small canvas (thumbnail) — area relative to a 390×700 phone. */
function density(w: number, h: number): number {
  return Math.max(0.18, Math.min(1.2, (w * h) / (390 * 700)));
}

// ── Confetti: two cannons fire from the lower corners, paper flutters down. ──────────
const CONFETTI_COLORS = ['#f5c542', '#ffe08a', '#e0435a', '#2fbf8f', '#4b8df8', '#f6efe1', '#b06cf0'];

function confetti(w: number, h: number, r: Rand): WinEffectScene {
  const u = unit(w, h);
  const n = Math.round(130 * density(w, h)) + 14;
  const ps = Array.from({ length: n }, (_, i) => {
    const left = i % 2 === 0;
    const ang = (left ? 1 : -1) * range(r, 0.06, 0.5) - Math.PI / 2; // up and inwards
    const sp = range(r, 1.9, 2.9) * h;
    return {
      x0: left ? w * range(r, -0.02, 0.08) : w * range(r, 0.92, 1.02),
      y0: h * range(r, 0.92, 1.02),
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      delay: range(r, 0, 380) + (i % 3 === 0 ? 260 : 0),
      wPx: range(r, 5, 9) * u, hPx: range(r, 8, 15) * u,
      ribbon: r() < 0.22,
      color: pick(r, CONFETTI_COLORS),
      spin: range(r, 5, 13) * (r() < 0.5 ? -1 : 1),
      flip: range(r, 6, 14),
      sway: range(r, 14, 34) * u,
      phase: range(r, 0, TAU),
    };
  });
  return {
    duration: 3800,
    posterAt: 1000,
    draw(ctx, t) {
      for (const p of ps) {
        const s = (t - p.delay) / 1000;
        if (s <= 0) continue;
        const x = p.x0 + drift(p.vx, 0, 1.9, s) + Math.sin(s * 3.1 + p.phase) * p.sway * clamp01(s - 0.4);
        const y = p.y0 + drift(p.vy, h * 1.1, 2.6, s);
        if (y > h + 20 || x < -30 || x > w + 30) continue;
        const flip = Math.cos(s * p.flip + p.phase);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.phase + s * p.spin);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.78 + 0.22 * Math.abs(flip); // the paper catches the light as it turns
        if (p.ribbon) {
          ctx.scale(1, flip);
          ctx.fillRect(-p.wPx * 0.22, -p.hPx * 0.9, p.wPx * 0.44, p.hPx * 1.8);
        } else {
          ctx.scale(flip, 1);
          ctx.fillRect(-p.wPx / 2, -p.hPx / 2, p.wPx, p.hPx);
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    },
  };
}

// ── Fireworks: rockets climb and burst into glowing, falling stars. ─────────────────
const FIREWORK_HUES = [44, 346, 168, 205, 290, 22];

function fireworks(w: number, h: number, r: Rand): WinEffectScene {
  const u = unit(w, h);
  const shells = Array.from({ length: 5 }, (_, i) => {
    const hue = FIREWORK_HUES[(i + Math.floor(r() * 6)) % FIREWORK_HUES.length];
    const sparks = Math.round(range(r, 34, 46) * Math.max(0.45, density(w, h)));
    return {
      launch: i * 430 + range(r, 0, 160),
      rise: range(r, 520, 700),
      x0: w * range(r, 0.3, 0.7),
      x1: w * (0.16 + 0.68 * ((i * 0.37 + r() * 0.2) % 1)),
      y1: h * range(r, 0.14, 0.42),
      radius: range(r, 0.24, 0.34) * Math.min(w, h * 0.8),
      hue,
      sparks: Array.from({ length: sparks }, (_, k) => ({
        a: (k / sparks) * TAU + range(r, -0.08, 0.08),
        sp: range(r, 0.78, 1.0),
        tw: range(r, 0, TAU),
        white: r() < 0.16,
      })),
    };
  });
  const life = 1500;
  return {
    duration: 3900,
    posterAt: 1580,
    draw(ctx, t) {
      ctx.globalCompositeOperation = 'lighter';
      for (const sh of shells) {
        const tl = t - sh.launch;
        if (tl < 0) continue;
        if (tl < sh.rise) { // the climbing rocket + a short fading tail
          const p = tl / sh.rise;
          const e = 1 - (1 - p) * (1 - p);
          const x = sh.x0 + (sh.x1 - sh.x0) * e;
          const y = h + 10 + (sh.y1 - h - 10) * e;
          const g = ctx.createLinearGradient(x, y, x - (sh.x1 - sh.x0) * 0.06, y + 46 * u);
          g.addColorStop(0, `hsla(${sh.hue} 100% 85% / 0.9)`);
          g.addColorStop(1, `hsla(${sh.hue} 100% 60% / 0)`);
          ctx.strokeStyle = g;
          ctx.lineWidth = 2.2 * u;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - (sh.x1 - sh.x0) * 0.06, y + 46 * u);
          ctx.stroke();
          continue;
        }
        const tb = tl - sh.rise;
        if (tb > life) continue;
        const s = tb / 1000;
        const fade = 1 - tb / life;
        if (tb < 140) { // the burst flash
          const fl = ctx.createRadialGradient(sh.x1, sh.y1, 0, sh.x1, sh.y1, sh.radius * 0.55);
          fl.addColorStop(0, `hsla(${sh.hue} 100% 92% / ${0.55 * (1 - tb / 140)})`);
          fl.addColorStop(1, `hsla(${sh.hue} 100% 60% / 0)`);
          ctx.fillStyle = fl;
          ctx.fillRect(sh.x1 - sh.radius, sh.y1 - sh.radius, sh.radius * 2, sh.radius * 2);
        }
        const norm = 1 - Math.exp(-4.2 * 1.5);
        const at = (sp: { a: number; sp: number }, ms: number) => {
          const q = Math.max(0, ms) / 1000;
          const d = sh.radius * sp.sp * (1 - Math.exp(-4.2 * q)) / norm;
          return [sh.x1 + Math.cos(sp.a) * d, sh.y1 + Math.sin(sp.a) * d + 52 * u * q * q] as const;
        };
        ctx.lineCap = 'round';
        for (const sp of sh.sparks) {
          const [x, y] = at(sp, tb);
          const [px, py] = at(sp, tb - 110); // the trail = where it was a moment ago
          const twinkle = tb > life * 0.5 ? 0.5 + 0.5 * Math.sin(tb / 34 + sp.tw) : 1;
          const a = fade * twinkle;
          if (a <= 0.02) continue;
          const tg = ctx.createLinearGradient(px, py, x, y);
          tg.addColorStop(0, `hsla(${sh.hue} 100% 55% / 0)`);
          tg.addColorStop(1, sp.white ? `hsla(${sh.hue} 40% 92% / ${a * 0.9})` : `hsla(${sh.hue} 100% 64% / ${a * 0.9})`);
          ctx.strokeStyle = tg;
          ctx.lineWidth = 2 * u;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(x, y);
          ctx.stroke();
          ctx.fillStyle = `hsla(${sh.hue} 100% 60% / ${a * 0.22})`; // soft glow
          ctx.beginPath(); ctx.arc(x, y, 5 * u, 0, TAU); ctx.fill();
          ctx.fillStyle = sp.white ? `hsla(0 0% 100% / ${a})` : `hsla(${sh.hue} 100% 82% / ${a})`;
          ctx.beginPath(); ctx.arc(x, y, 2.1 * u, 0, TAU); ctx.fill();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

// ── Golden rain: glinting gold streaks and spinning coins fall from the top. ────────
function goldRain(w: number, h: number, r: Rand): WinEffectScene {
  const u = unit(w, h);
  const dens = density(w, h);
  const drops = Array.from({ length: Math.round(70 * dens) + 8 }, () => ({
    x: range(r, 0, w), delay: range(r, 0, 1600), speed: range(r, 0.75, 1.25) * h * 0.95,
    len: range(r, 18, 42) * u, width: range(r, 1, 2.2) * u, glint: range(r, 0, TAU),
  }));
  const coins = Array.from({ length: Math.round(26 * dens) + 4 }, () => ({
    x: range(r, 0.04, 0.96) * w, delay: range(r, 0, 1900), speed: range(r, 0.55, 0.85) * h * 0.95,
    size: range(r, 7, 12) * u, spin: range(r, 5, 10), phase: range(r, 0, TAU), sway: range(r, 6, 16) * u,
  }));
  return {
    duration: 3800,
    posterAt: 1500,
    draw(ctx, t) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const d of drops) {
        const s = (t - d.delay) / 1000;
        if (s <= 0) continue;
        const y = -d.len + d.speed * s;
        if (y - d.len > h) continue;
        const g = ctx.createLinearGradient(d.x, y - d.len, d.x, y);
        g.addColorStop(0, 'rgba(255, 200, 70, 0)');
        g.addColorStop(1, `rgba(255, 226, 140, ${0.55 + 0.4 * Math.sin(s * 9 + d.glint) ** 2})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = d.width;
        ctx.beginPath();
        ctx.moveTo(d.x, y - d.len);
        ctx.lineTo(d.x, y);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const c of coins) {
        const s = (t - c.delay) / 1000;
        if (s <= 0) continue;
        const y = -c.size * 2 + c.speed * s;
        if (y - c.size > h) continue;
        const x = c.x + Math.sin(s * 2.2 + c.phase) * c.sway;
        const turn = Math.cos(s * c.spin + c.phase); // the coin spins edge-on and back
        const rx = Math.max(0.12, Math.abs(turn)) * c.size;
        const face = turn >= 0;
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = '#b07a1c';
        ctx.beginPath(); ctx.ellipse(0, 0.9 * u, rx, c.size, 0, 0, TAU); ctx.fill(); // rim / thickness
        const g = ctx.createLinearGradient(-rx, -c.size, rx, c.size);
        g.addColorStop(0, face ? '#fff6cc' : '#ffd970');
        g.addColorStop(0.5, face ? '#ffcf3f' : '#e8ac2a');
        g.addColorStop(1, '#c78a1f');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(0, 0, rx, c.size, 0, 0, TAU); ctx.fill();
        if (rx > c.size * 0.45) { // the struck star on the face
          ctx.fillStyle = 'rgba(122, 78, 10, 0.55)';
          ctx.font = `${Math.round(c.size * 1.15)}px serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.scale(rx / c.size, 1);
          ctx.fillText('★', 0, c.size * 0.06);
        }
        ctx.restore();
        // a sparkle that catches the light now and then
        const glint = Math.sin(s * 6 + c.phase);
        if (glint > 0.82) {
          const a = (glint - 0.82) / 0.18;
          ctx.strokeStyle = `rgba(255, 250, 220, ${a})`;
          ctx.lineWidth = 1.2 * u;
          const k = c.size * 1.3 * a;
          ctx.beginPath();
          ctx.moveTo(x - k, y - c.size * 0.4); ctx.lineTo(x + k, y - c.size * 0.4);
          ctx.moveTo(x, y - c.size * 0.4 - k); ctx.lineTo(x, y - c.size * 0.4 + k);
          ctx.stroke();
        }
      }
    },
  };
}

// ── Card storm: a gust of playing cards whirls across the screen. ───────────────────
/** Rounded rectangle path (older WebViews lack ctx.roundRect). */
function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rad: number): void {
  const c = ctx as CanvasRenderingContext2D & { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void };
  if (typeof c.roundRect === 'function') { c.roundRect(x, y, w, h, rad); return; }
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

const SUITS = [['♠', '#1d2330'], ['♥', '#c8283e'], ['♦', '#c8283e'], ['♣', '#1d2330']] as const;
const RANKS = ['A', 'K', 'Q', 'J', '10', '7'];

function cardStorm(w: number, h: number, r: Rand): WinEffectScene {
  const u = unit(w, h);
  const cw = 34 * u, ch = 48 * u;
  const n = Math.round(30 * Math.max(0.3, density(w, h))) + 3;
  const cards = Array.from({ length: n }, (_, i) => {
    const [suit, color] = SUITS[i % 4];
    return {
      suit, color, rank: pick(r, RANKS),
      delay: (i / n) * 1500 + range(r, 0, 220),
      y0: h * range(r, 0.1, 1.05),
      speed: range(r, 0.85, 1.3) * (w + 2 * cw) / 1.7, // px/s across
      lift: range(r, 0.18, 0.55) * h, // swept upwards as it crosses
      loop: range(r, 0.06, 0.13) * Math.min(w, h), // the whirl radius
      loopSp: range(r, 3, 5.5) * (r() < 0.5 ? -1 : 1),
      spin: range(r, 2.5, 6) * (r() < 0.5 ? -1 : 1),
      flipSp: range(r, 3, 7),
      phase: range(r, 0, TAU),
      scale: range(r, 0.8, 1.12),
    };
  });
  const corner = Math.max(2, 4 * u);
  const face = (ctx: CanvasRenderingContext2D, c: typeof cards[number], showFace: boolean) => {
    ctx.beginPath();
    rrect(ctx, -cw / 2, -ch / 2, cw, ch, corner);
    if (showFace) {
      ctx.fillStyle = '#fbf6ea';
      ctx.fill();
      ctx.strokeStyle = 'rgba(40, 30, 10, 0.25)';
      ctx.lineWidth = Math.max(0.5, u);
      ctx.stroke();
      ctx.fillStyle = c.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(22 * u)}px Georgia, serif`;
      ctx.fillText(c.suit, 0, 3 * u);
      if (u > 0.4) {
        ctx.font = `700 ${Math.round(10 * u)}px Georgia, serif`;
        ctx.fillText(c.rank, -cw / 2 + 7 * u, -ch / 2 + 8 * u);
      }
    } else { // the back: deep navy with a gold inner frame
      ctx.fillStyle = '#1c2a55';
      ctx.fill();
      ctx.strokeStyle = '#d9ae4a';
      ctx.lineWidth = Math.max(0.6, 1.4 * u);
      ctx.beginPath();
      rrect(ctx, -cw / 2 + 3 * u, -ch / 2 + 3 * u, cw - 6 * u, ch - 6 * u, corner * 0.6);
      ctx.stroke();
      ctx.fillStyle = 'rgba(217, 174, 74, 0.75)';
      ctx.font = `${Math.round(14 * u)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✦', 0, 1);
    }
  };
  return {
    duration: 3700,
    posterAt: 1500,
    draw(ctx, t) {
      for (const c of cards) {
        const s = (t - c.delay) / 1000;
        if (s <= 0) continue;
        const x = -cw + c.speed * s + Math.cos(s * c.loopSp + c.phase) * c.loop;
        const y = c.y0 - c.lift * s / 1.7 + Math.sin(s * c.loopSp + c.phase) * c.loop * 0.7;
        if (x > w + cw * 1.5) continue;
        const flip = Math.cos(s * c.flipSp + c.phase); // turning over in the wind
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(c.phase + s * c.spin);
        ctx.scale(c.scale * Math.max(0.06, Math.abs(flip)), c.scale);
        face(ctx, c, flip >= 0);
        ctx.restore();
      }
    },
  };
}

// ── Aurora: soft ribbons of northern light ripple across the top, with stars. ───────
const AURORA_BANDS = [
  { hue: 150, y: 0.13, amp: 0.045, k: 1.4, sp: 0.55, thick: 0.22, a: 0.34 },
  { hue: 174, y: 0.22, amp: 0.05, k: 2.0, sp: -0.4, thick: 0.18, a: 0.26 },
  { hue: 292, y: 0.07, amp: 0.03, k: 1.1, sp: 0.3, thick: 0.13, a: 0.2 },
  { hue: 132, y: 0.3, amp: 0.04, k: 2.5, sp: 0.7, thick: 0.12, a: 0.18 },
];

function aurora(w: number, h: number, r: Rand): WinEffectScene {
  const u = unit(w, h);
  const stars = Array.from({ length: Math.round(34 * density(w, h)) + 4 }, () => ({
    x: range(r, 0, w), y: range(r, 0, h * 0.55), size: range(r, 0.6, 1.6) * u, tw: range(r, 0, TAU), sp: range(r, 2, 5),
  }));
  const STEPS = 36;
  const duration = 3900;
  return {
    duration,
    posterAt: 1700,
    draw(ctx, t) {
      const s = t / 1000;
      const grow = clamp01(t / 900); // the light swells in
      ctx.globalCompositeOperation = 'lighter';
      for (const st of stars) {
        const a = (0.35 + 0.65 * Math.abs(Math.sin(s * st.sp + st.tw))) * grow * 0.8;
        ctx.fillStyle = `rgba(235, 245, 255, ${a})`;
        ctx.fillRect(st.x, st.y, st.size * 1.4, st.size * 1.4);
      }
      for (const b of AURORA_BANDS) {
        const thick = b.thick * h * (0.6 + 0.4 * grow);
        // the band's upper edge: a travelling wave; the light hangs down from it in curtains
        const edge = (i: number) => {
          const x = (i / STEPS) * w;
          const p = i / STEPS;
          const y = h * b.y
            + Math.sin(p * TAU * b.k * 0.5 + s * b.sp * 2) * b.amp * h
            + Math.sin(p * TAU * b.k * 1.3 - s * b.sp * 1.4) * b.amp * 0.25 * h;
          return [x, y] as const;
        };
        const g = ctx.createLinearGradient(0, h * (b.y - b.amp * 1.4), 0, h * (b.y + b.amp * 1.4) + thick);
        g.addColorStop(0, `hsla(${b.hue} 90% 70% / 0)`);
        g.addColorStop(0.18, `hsla(${b.hue} 95% 72% / ${b.a * grow})`);
        g.addColorStop(0.5, `hsla(${b.hue + 20} 85% 55% / ${b.a * 0.45 * grow})`);
        g.addColorStop(1, `hsla(${b.hue + 40} 80% 45% / 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        for (let i = 0; i <= STEPS; i++) {
          const [x, y] = edge(i);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        for (let i = STEPS; i >= 0; i--) {
          const [x, y] = edge(i);
          // the lower edge breathes slowly so the ribbon looks folded
          ctx.lineTo(x, y + thick * (0.8 + 0.2 * Math.sin((i / STEPS) * TAU * 1.5 + s * 1.6 + b.hue)));
        }
        ctx.closePath();
        ctx.fill();
        // fine vertical rays hanging from the edge: the curtain texture of real aurora
        ctx.lineWidth = 2.2 * u;
        for (let i = 1; i < STEPS; i += 2) {
          const [x, y] = edge(i);
          const len = thick * (0.55 + 0.45 * Math.sin(i * 2.7 + s * 1.3 + b.hue) ** 2);
          const rg = ctx.createLinearGradient(x, y, x, y + len);
          rg.addColorStop(0, `hsla(${b.hue} 100% 80% / ${b.a * 0.7 * grow})`);
          rg.addColorStop(1, `hsla(${b.hue} 100% 60% / 0)`);
          ctx.strokeStyle = rg;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

const BUILDERS: Record<WinEffectId, (w: number, h: number, r: Rand) => WinEffectScene> = {
  confetti, fireworks, goldRain, cardStorm, aurora,
};

/** Build the scene for `id` sized w×h CSS px (the caller scales the context for DPR). */
export function buildWinEffect(id: WinEffectId, w: number, h: number, seed = 46): WinEffectScene {
  return BUILDERS[id](w, h, seeded(seed));
}

/** Overall opacity at time t: a quick fade-in, a hold, a soft fade-out at the end. */
export function effectAlpha(t: number, duration: number): number {
  if (t <= 0) return 0;
  if (t >= duration) return 0;
  return Math.min(1, t / 120, (duration - t) / FADE_MS);
}
