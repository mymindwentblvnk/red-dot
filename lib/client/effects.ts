'use client';
/**
 * Background effects drawn on one canvas behind the dot. They grow wilder
 * with time held:
 *   2 min   orbiting sparks
 *   3 min   ripples from the dot
 *   5 min   warm halo, sparks change colour
 *  10 min   trails, more sparks, the halo slowly cycles its hue
 *  20 min   a soft flash every minute, a rushing star field
 *  60 min   everything at full strength
 */

type Spark = { a: number; r: number; speed: number; size: number; hue: number; wobble: number };
type Ripple = { born: number; hue: number };
type Star = { x: number; y: number; z: number };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 0 before `from` seconds, 1 after `to` seconds, linear between. */
const ramp = (s: number, from: number, to: number) => clamp01((s - from) / (to - from));

export class Effects {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private sparks: Spark[] = [];
  private ripples: Ripple[] = [];
  private stars: Star[] = [];
  private lastRipple = 0;
  private lastFlashMinute = -1;
  private flash = 0;
  private fade = 0; // fades everything out after a run

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  reset() {
    this.sparks = [];
    this.ripples = [];
    this.stars = [];
    this.lastRipple = 0;
    this.lastFlashMinute = -1;
    this.flash = 0;
    this.fade = 0;
  }

  /**
   * @param now   performance.now()
   * @param s     seconds held (frozen after a run)
   * @param dot   dot centre and radius in CSS px
   * @param live  whether a run is in progress
   */
  frame(now: number, s: number, dot: { x: number; y: number; r: number }, live: boolean) {
    const { ctx, w, h } = this;
    this.fade = live ? Math.min(1, this.fade + 0.05) : Math.max(0, this.fade - 0.02);
    const k = this.fade;

    const trails = ramp(s, 600, 1200) * 0.75 * k;
    if (trails > 0.02) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0,0,0,${1 - trails * 0.9})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.clearRect(0, 0, w, h);
    }
    if (k <= 0) return;

    const t = now / 1000;
    const baseHue = 0 + ramp(s, 600, 3600) * ((t * 12) % 360);

    // halo
    const halo = ramp(s, 300, 900) * k;
    if (halo > 0) {
      const g = ctx.createRadialGradient(dot.x, dot.y, dot.r * 0.5, dot.x, dot.y, Math.max(w, h) * 0.9);
      g.addColorStop(0, `hsla(${baseHue + 8},90%,50%,${0.22 * halo})`);
      g.addColorStop(0.4, `hsla(${baseHue + 30},90%,40%,${0.08 * halo})`);
      g.addColorStop(1, 'hsla(0,0%,0%,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // star field, rushing outward from the dot
    const starAmt = ramp(s, 1200, 3600) * k;
    const wantStars = Math.round(starAmt * 160);
    while (this.stars.length < wantStars) this.stars.push(this.newStar());
    if (this.stars.length > wantStars) this.stars.length = wantStars;
    const speed = 0.004 + starAmt * 0.012;
    ctx.fillStyle = `rgba(255,255,255,${0.55 * starAmt})`;
    for (const st of this.stars) {
      st.z -= speed;
      if (st.z <= 0.02) Object.assign(st, this.newStar(), { z: 1 });
      const px = dot.x + (st.x / st.z) * w * 0.15;
      const py = dot.y + (st.y / st.z) * w * 0.15;
      const size = (1 - st.z) * 2.2;
      ctx.fillRect(px, py, size, size);
    }

    // ripples
    const rippleAmt = ramp(s, 180, 600) * k;
    if (rippleAmt > 0 && live) {
      const every = 2600 - 1800 * ramp(s, 180, 1800);
      if (now - this.lastRipple > every) {
        this.ripples.push({ born: now, hue: baseHue + Math.random() * 30 * ramp(s, 600, 1200) });
        this.lastRipple = now;
      }
    }
    const maxR = Math.hypot(w, h) * 0.6;
    this.ripples = this.ripples.filter((rp) => now - rp.born < 3200);
    for (const rp of this.ripples) {
      const p = (now - rp.born) / 3200;
      const r = dot.r + (maxR - dot.r) * (1 - Math.pow(1 - p, 2));
      ctx.strokeStyle = `hsla(${rp.hue},95%,62%,${(1 - p) * 0.35 * Math.max(rippleAmt, k * 0.3)})`;
      ctx.lineWidth = 1 + 2 * (1 - p);
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // orbiting sparks
    const sparkAmt = ramp(s, 120, 1800);
    const want = live ? Math.round(6 + sparkAmt * 110) * (s >= 120 ? 1 : 0) : this.sparks.length;
    while (this.sparks.length < want) this.sparks.push(this.newSpark(dot.r, s));
    if (this.sparks.length > want) this.sparks.length = want;
    const colourful = ramp(s, 300, 900);
    const wild = ramp(s, 600, 3600);
    for (const sp of this.sparks) {
      sp.a += sp.speed * (1 + wild * 2.5);
      const wob = Math.sin(t * 2 + sp.wobble) * dot.r * 0.25 * (0.3 + wild);
      const r = sp.r + wob;
      const x = dot.x + Math.cos(sp.a) * r;
      const y = dot.y + Math.sin(sp.a) * r * (1 - 0.15 * Math.sin(t * 0.5));
      const hue = colourful > 0 ? baseHue + sp.hue * colourful : 0;
      ctx.fillStyle = `hsla(${hue},100%,${70 - 10 * colourful}%,${0.8 * k})`;
      ctx.beginPath();
      ctx.arc(x, y, sp.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // a soft flash once a minute after 20 minutes
    if (live && s >= 1200) {
      const minute = Math.floor(s / 60);
      if (minute !== this.lastFlashMinute) {
        this.lastFlashMinute = minute;
        this.flash = 1;
      }
    }
    if (this.flash > 0.01) {
      ctx.fillStyle = `hsla(${baseHue + 10},100%,70%,${this.flash * 0.18})`;
      ctx.fillRect(0, 0, w, h);
      this.flash *= 0.94;
    }
  }

  private newSpark(dotR: number, s: number): Spark {
    const spread = 1.15 + Math.random() * (0.6 + ramp(s, 300, 1800) * 2.2);
    return {
      a: Math.random() * Math.PI * 2,
      r: dotR * spread,
      speed: (0.004 + Math.random() * 0.012) * (Math.random() < 0.5 ? 1 : -1),
      size: 0.8 + Math.random() * 1.8,
      hue: Math.random() * 120 - 40,
      wobble: Math.random() * Math.PI * 2,
    };
  }

  private newStar(): Star {
    return { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: 0.2 + Math.random() * 0.8 };
  }
}

/** Milestones: seconds, label and vibration pattern. */
export const MILESTONES: { s: number; label: string; buzz?: number | number[] }[] = [
  { s: 10, label: '10 Sekunden' },
  { s: 20, label: 'Folge dem Punkt' },
  { s: 30, label: '30 Sekunden', buzz: 15 },
  { s: 60, label: '1 Minute', buzz: 40 },
  { s: 120, label: '2 Minuten', buzz: [30, 60, 30] },
  { s: 180, label: '3 Minuten', buzz: [30, 60, 30] },
  { s: 300, label: '5 Minuten', buzz: [60, 40, 60] },
  { s: 600, label: '10 Minuten', buzz: [80, 50, 80, 50, 80] },
  { s: 900, label: '15 Minuten', buzz: [80, 50, 80, 50, 80] },
  { s: 1200, label: '20 Minuten', buzz: [100, 60, 100, 60, 200] },
  { s: 1800, label: '30 Minuten', buzz: [100, 60, 100, 60, 300] },
  { s: 2700, label: '45 Minuten', buzz: [100, 60, 100, 60, 300] },
  { s: 3600, label: '1 Stunde', buzz: [200, 80, 200, 80, 400] },
];

/** Milestone label for times past the list: every 30 minutes after one hour. */
export function milestoneAt(s: number) {
  const fixed = MILESTONES.find((m) => m.s === s);
  if (fixed) return fixed;
  if (s > 3600 && s % 1800 === 0) {
    const h = Math.floor(s / 3600);
    const m = (s % 3600) / 60;
    return { s, label: m ? `${h} h ${m} min` : `${h} Stunden`, buzz: [200, 80, 200, 80, 400] };
  }
  return null;
}

/** CSS custom properties for the dot itself. */
export function dotStyle(s: number) {
  return {
    ring: ramp(s, 10, 20),
    glow: ramp(s, 60, 120) * 0.6 + ramp(s, 120, 600) * 0.4,
    pulse: 4 - 2.8 * ramp(s, 60, 1800), // seconds per breath
    shimmer: ramp(s, 600, 1200),
    hue: ramp(s, 1800, 3600),
  };
}
