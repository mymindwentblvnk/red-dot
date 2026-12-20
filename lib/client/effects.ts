'use client';
/**
 * Background effects drawn on one canvas behind the dot. They grow wilder
 * with time held:
 *  20 s    Pulsring: a thin ring breathes out of the dot
 *  45 s    Glimmer: faint stars twinkle in the background
 *  90 s    Nebel: soft clouds of colour drift across the screen
 *   2 min   orbiting sparks
 *   3 min   ripples from the dot
 *   4 min   Glühwürmchen: slow lights wander about
 *   5 min   warm halo (CSS, see dotStyle), sparks change colour
 *   7 min   Kometen: now and then one streaks across the screen
 *  10 min   trails, more sparks, the halo slowly cycles its hue
 *  15 min   Satellit: a small light circles the dot
 *  20 min   a soft flash every minute, a rushing star field
 *  25 min   Prisma: a rainbow ring turns around the dot
 *  30 min   Herzschlag: the dot beats like a heart (CSS, see dotStyle)
 *  40 min   Feuerwerk: bursts go off in the background
 *  45 min   Aurora: flowing bands of light in the background
 *  60 min   Supernova: a one-time burst, then a turning corona of rays
 *  75 min   Strudel: spiral streaks turn out of the dot
 *  90 min   Sternbild: nearby sparks join into a web of lines
 * 120 min   Gold: golden rim on the dot, sparks turn gold
 * 150 min   Doppelstern: a second small star circles the first
 * 180 min   Galaxie: sparks gather into two spiral arms
 * 240 min   Pulsar: two beams sweep round, a strong wave every few seconds
 *
 * Every full minute adds a little more: a burst off the dot, and from then on accents, pulse
 * rings, comets, fireworks, fireflies and twinkling stars come somewhat more often (see `boost`).
 *
 * Besides the steady effects, small accents happen every now and then (see `accent`): a shower
 * of sparks, a double ripple, a glint on the satellite, a burst of speed in the star field,
 * a surge in the aurora, a flare of the corona. They come more often the longer the run.
 */

type Spark = { a: number; r: number; speed: number; size: number; hue: number; wobble: number };
type Ripple = { born: number; hue: number };
type Star = { x: number; y: number; z: number };
type Debris = { x: number; y: number; vx: number; vy: number; born: number; hue: number; size: number; life?: number; g?: number };
type Comet = { x: number; y: number; vx: number; vy: number; born: number; hue: number };
type Twinkle = { x: number; y: number; ph: number; sp: number };
type Fly = { x: number; y: number; a: number; ph: number; sp: number };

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
  private debris: Debris[] = [];
  private novaDone = false;
  private pulses: number[] = [];
  private lastPulse = 0;
  private twinkles: Twinkle[] = [];
  private flies: Fly[] = [];
  private comets: Comet[] = [];
  private nextComet = 0;
  private nextFirework = 0;
  private lastPulsar = 0;
  private nextAccent = 0;
  private warp = 0;
  private surge = 0;
  private flare = 0;
  private lastLevel = 0;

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
    this.debris = [];
    this.novaDone = false;
    this.pulses = [];
    this.lastPulse = 0;
    this.flies = [];
    this.comets = [];
    this.nextComet = 0;
    this.nextFirework = 0;
    this.lastPulsar = 0;
    this.nextAccent = 0;
    this.warp = 0;
    this.surge = 0;
    this.flare = 0;
    this.lastLevel = 0;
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
    const gold = ramp(s, 7200, 7206);
    const baseHue = warmHue(s, now) * (1 - gold) + 38 * gold;

    // every full minute adds a little more of everything
    const lvl = live ? Math.floor(s / 60) : this.lastLevel;
    const boost = 1 + Math.min(lvl, 50) * 0.06; // 1x at the start, 4x after 50 minutes
    if (live && lvl > this.lastLevel) {
      this.lastLevel = lvl;
      this.burst(now, dot.x, dot.y, baseHue, 14 + Math.min(lvl, 40) * 2, 3 + Math.min(lvl, 30) * 0.1);
      this.flash = Math.max(this.flash, Math.min(0.9, 0.25 + lvl * 0.02));
    }

    // Nebel: big soft clouds of colour drifting about
    const fog = ramp(s, 90, 240) * k;
    if (fog > 0) {
      const rad = Math.max(w, h) * 0.55;
      for (let i = 0; i < 3; i++) {
        const cx = w * (0.5 + 0.38 * Math.sin(t * 0.07 + i * 2.1));
        const cy = h * (0.5 + 0.3 * Math.cos(t * 0.05 + i * 1.7));
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, `hsla(${baseHue + i * 35 - 20},80%,50%,${0.07 * fog})`);
        g.addColorStop(1, 'hsla(0,0%,0%,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }

    // Glimmer: faint stars twinkling in place
    const glim = ramp(s, 45, 300) * k;
    if (glim > 0) {
      if (!this.twinkles.length) {
        for (let i = 0; i < 140; i++) this.twinkles.push({ x: Math.random(), y: Math.random(), ph: Math.random() * 6.3, sp: 0.8 + Math.random() * 2 });
      }
      const n = Math.round(glim / Math.max(k, 0.01) * (70 + Math.min(lvl, 35) * 2));
      ctx.fillStyle = 'rgb(255,255,255)';
      for (let i = 0; i < Math.min(n, this.twinkles.length); i++) {
        const tw = this.twinkles[i];
        ctx.globalAlpha = (0.5 + 0.5 * Math.sin(t * tw.sp + tw.ph)) * 0.5 * k;
        ctx.fillRect(tw.x * w, tw.y * h, 1.6, 1.6);
      }
      ctx.globalAlpha = 1;
    }

    // Glühwürmchen: slow lights wandering about
    const flyAmt = ramp(s, 240, 300) * k;
    if (flyAmt > 0) {
      if (!this.flies.length) {
        for (let i = 0; i < 16; i++) this.flies.push({ x: Math.random() * w, y: Math.random() * h, a: Math.random() * 6.3, ph: Math.random() * 6.3, sp: 0.6 + Math.random() });
      }
      while (this.flies.length < 16 + Math.min(lvl, 40)) {
        this.flies.push({ x: Math.random() * w, y: Math.random() * h, a: Math.random() * 6.3, ph: Math.random() * 6.3, sp: 0.6 + Math.random() });
      }
      for (const f of this.flies) {
        f.a += (Math.random() - 0.5) * 0.2;
        f.x = (f.x + Math.cos(f.a) * 0.45 + w) % w;
        f.y = (f.y + Math.sin(f.a) * 0.45 + h) % h;
        const b = 0.25 + 0.75 * Math.max(0, Math.sin(t * f.sp + f.ph));
        ctx.fillStyle = `hsla(${baseHue + 50},100%,70%,${0.12 * b * flyAmt})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `hsla(${baseHue + 50},100%,80%,${0.85 * b * flyAmt})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Kometen: now and then one streaks across the screen
    if (live && s >= 420 && now >= this.nextComet) {
      this.nextComet = now + (5000 + Math.random() * 7000) / boost;
      const fromLeft = Math.random() < 0.5;
      const speed = 6 + Math.random() * 4;
      this.comets.push({
        x: fromLeft ? -20 : w + 20, y: Math.random() * h * 0.6,
        vx: (fromLeft ? 1 : -1) * speed, vy: speed * (0.25 + Math.random() * 0.45), born: now, hue: baseHue + Math.random() * 40,
      });
    }
    this.comets = this.comets.filter((c) => now - c.born < 6000 && c.x > -80 && c.x < w + 80 && c.y < h + 80);
    for (const c of this.comets) {
      c.x += c.vx; c.y += c.vy;
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = `hsla(${c.hue},100%,${88 - i * 2}%,${(1 - i / 18) * 0.7 * k})`;
        ctx.beginPath();
        ctx.arc(c.x - c.vx * i * 1.4, c.y - c.vy * i * 1.4, 2.6 * (1 - i / 22), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Feuerwerk: bursts going off in the upper part of the screen
    if (live && s >= 2400 && now >= this.nextFirework) {
      this.nextFirework = now + (9000 + Math.random() * 7000) / boost;
      const fx = w * (0.15 + Math.random() * 0.7);
      const fy = h * (0.1 + Math.random() * 0.3);
      const hue0 = Math.random() * 360;
      for (let i = 0; i < 70; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 1.5 + Math.random() * 4;
        this.debris.push({ x: fx, y: fy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: now, hue: hue0 + Math.random() * 30, size: 1 + Math.random() * 1.6, life: 2200, g: 0.04 });
      }
      this.flash = Math.max(this.flash, 0.35);
    }

    // Aurora: soft bands of light flowing across the screen, drawn in thin
    // vertical slices so each band can wave while its edges stay soft
    const aurora = ramp(s, 2700, 2706) * k * (1 + this.surge * 2.2);
    if (aurora > 0) {
      const half = h * 0.09;
      for (let band = 0; band < 3; band++) {
        const y0 = h * (0.18 + band * 0.32);
        const hue = baseHue - 30 + band * 25;
        const mid = `hsla(${hue},90%,55%,${0.06 * aurora})`;
        for (let x = 0; x < w; x += 10) {
          const yc = y0 + Math.sin((x / w) * 5 + t * (0.5 + band * 0.2) + band) * h * 0.05;
          const g = ctx.createLinearGradient(0, yc - half, 0, yc + half);
          g.addColorStop(0, 'hsla(0,0%,0%,0)');
          g.addColorStop(0.5, mid);
          g.addColorStop(1, 'hsla(0,0%,0%,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x, yc - half, 10, half * 2);
        }
      }
    }

    // Supernova: one burst when the hour is reached
    if (live && s >= 3600 && !this.novaDone) {
      this.novaDone = true;
      this.flash = 1.6;
      for (let i = 0; i < 220; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 2 + Math.random() * 9;
        this.debris.push({
          x: dot.x + Math.cos(a) * dot.r, y: dot.y + Math.sin(a) * dot.r,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: now,
          hue: baseHue + Math.random() * 50 - 15, size: 1 + Math.random() * 2.5,
        });
      }
      navigator.vibrate?.([300, 100, 500]);
    }
    this.debris = this.debris.filter((d) => now - d.born < (d.life ?? 3000));
    for (const d of this.debris) {
      const life = 1 - (now - d.born) / (d.life ?? 3000);
      d.x += d.vx; d.y += d.vy; d.vx *= 0.985; d.vy *= 0.985; d.vy += d.g ?? 0;
      ctx.fillStyle = `hsla(${d.hue},100%,65%,${life})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size * life + 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Korona: rays turning around the dot after the supernova
    const corona = ramp(s, 3600, 3606) * k;
    if (corona > 0) {
      const rays = 24;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + t * 0.25;
        const len = dot.r * (0.35 + 0.25 * Math.sin(t * 2 + i * 1.7)) * (1 + this.flare * 1.3);
        const r0 = dot.r * 1.12;
        ctx.strokeStyle = `hsla(${baseHue + 15},100%,65%,${0.4 * corona})`;
        ctx.beginPath();
        ctx.moveTo(dot.x + Math.cos(a) * r0, dot.y + Math.sin(a) * r0);
        ctx.lineTo(dot.x + Math.cos(a) * (r0 + len), dot.y + Math.sin(a) * (r0 + len));
        ctx.stroke();
      }
    }

    // Satellit: a small light circling the dot, with a tail
    const sat = ramp(s, 900, 904) * k;
    if (sat > 0) {
      const orbit = dot.r * 1.55;
      const a = t * 1.3;
      ctx.strokeStyle = `rgba(255,255,255,${0.06 * sat})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, orbit, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 14; i++) {
        const ai = a - i * 0.05;
        ctx.fillStyle = `hsla(${baseHue + 30},100%,${85 - i * 2}%,${sat * (1 - i / 14) * 0.9})`;
        ctx.beginPath();
        ctx.arc(dot.x + Math.cos(ai) * orbit, dot.y + Math.sin(ai) * orbit, 3.2 * (1 - i / 18), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Pulsring: a thin ring breathing out of the dot
    if (live && s >= 20 && now - this.lastPulse > 3500 / (1 + Math.min(lvl, 30) * 0.04)) {
      this.pulses.push(now);
      this.lastPulse = now;
    }
    this.pulses = this.pulses.filter((b) => now - b < 2200);
    for (const b of this.pulses) {
      const p = (now - b) / 2200;
      ctx.strokeStyle = `hsla(${baseHue},95%,70%,${(1 - p) * 0.3 * k})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.r * (1.05 + 0.9 * p), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Prisma: a rainbow ring turning around the dot
    const prism = ramp(s, 1500, 1506) * k;
    if (prism > 0) {
      const segs = 72;
      ctx.lineWidth = 2.5;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2 + t * 0.4;
        ctx.strokeStyle = `hsla(${(i / segs) * 360 + t * 40},85%,65%,${0.38 * prism})`;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, dot.r * 1.28, a0, a0 + (Math.PI * 2 / segs) * 1.05);
        ctx.stroke();
      }
    }

    // Strudel: spiral streaks turning out of the dot
    const swirl = ramp(s, 4500, 4506) * k;
    if (swirl > 0) {
      ctx.lineWidth = 1.2;
      const far = Math.max(w, h) * 0.6;
      for (let arm = 0; arm < 3; arm++) {
        ctx.strokeStyle = `hsla(${baseHue + arm * 20},90%,65%,${0.12 * swirl})`;
        ctx.beginPath();
        for (let j = 0; j <= 40; j++) {
          const rad = dot.r * 1.1 + (far - dot.r) * (j / 40);
          const a = (arm / 3) * Math.PI * 2 + j * 0.2 + t * 0.3;
          const x = dot.x + Math.cos(a) * rad;
          const y = dot.y + Math.sin(a) * rad;
          if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    // Doppelstern: a second small star circling the first
    const twin = ramp(s, 9000, 9006) * k;
    if (twin > 0) {
      const orbit = dot.r * 2.1;
      const a = -t * 0.8 + Math.PI;
      const px = dot.x + Math.cos(a) * orbit;
      const py = dot.y + Math.sin(a) * orbit;
      ctx.strokeStyle = `rgba(255,255,255,${0.05 * twin})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(dot.x, dot.y, orbit, 0, Math.PI * 2); ctx.stroke();
      const g = ctx.createRadialGradient(px, py, 0, px, py, dot.r * 0.5);
      g.addColorStop(0, `hsla(${baseHue + 20},100%,85%,${0.95 * twin})`);
      g.addColorStop(0.35, `hsla(${baseHue + 20},100%,65%,${0.45 * twin})`);
      g.addColorStop(1, 'hsla(0,0%,0%,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px, py, dot.r * 0.5, 0, Math.PI * 2); ctx.fill();
    }

    // Pulsar: two beams sweeping round and a strong wave every few seconds
    const pulsar = ramp(s, 14400, 14406) * k;
    if (pulsar > 0) {
      const far = Math.hypot(w, h);
      for (let side = 0; side < 2; side++) {
        const a = t * 0.5 + side * Math.PI;
        const nx = -Math.sin(a), ny = Math.cos(a);
        const ex = dot.x + Math.cos(a) * far, ey = dot.y + Math.sin(a) * far;
        const g = ctx.createLinearGradient(dot.x, dot.y, ex, ey);
        g.addColorStop(0, `hsla(${baseHue + 10},100%,80%,${0.2 * pulsar})`);
        g.addColorStop(1, 'hsla(0,0%,0%,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(dot.x + nx * dot.r * 0.15, dot.y + ny * dot.r * 0.15);
        ctx.lineTo(ex + nx * far * 0.08, ey + ny * far * 0.08);
        ctx.lineTo(ex - nx * far * 0.08, ey - ny * far * 0.08);
        ctx.lineTo(dot.x - nx * dot.r * 0.15, dot.y - ny * dot.r * 0.15);
        ctx.closePath();
        ctx.fill();
      }
      if (live && now - this.lastPulsar > 5000) {
        this.lastPulsar = now;
        this.ripples.push({ born: now, hue: baseHue });
        this.flash = Math.max(this.flash, 0.5);
      }
    }

    // small accents that support whichever effects are running
    if (live && s >= 30) {
      if (this.nextAccent === 0) this.nextAccent = now + 8000;
      if (now >= this.nextAccent) {
        this.accent(now, s, t, dot, baseHue);
        this.nextAccent = now + ((22000 - 15000 * ramp(s, 30, 3600)) * (0.6 + Math.random() * 0.8)) / boost;
      }
    }
    this.warp *= 0.97;
    this.surge *= 0.985;
    this.flare *= 0.96;

    // star field, rushing outward from the dot
    const starAmt = ramp(s, 1200, 3600) * k;
    const wantStars = Math.round(starAmt * (160 + Math.min(lvl, 60) * 3));
    while (this.stars.length < wantStars) this.stars.push(this.newStar());
    if (this.stars.length > wantStars) this.stars.length = wantStars;
    const speed = (0.004 + starAmt * 0.012) * (1 + this.warp * 6);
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
      if (p < 0) continue; // a ripple that is still waiting for its turn
      const r = dot.r + (maxR - dot.r) * (1 - Math.pow(1 - p, 2));
      ctx.strokeStyle = `hsla(${rp.hue},95%,62%,${(1 - p) * 0.35 * Math.max(rippleAmt, k * 0.3)})`;
      ctx.lineWidth = 1 + 2 * (1 - p);
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // orbiting sparks
    const sparkAmt = ramp(s, 120, 1800);
    const want = live ? Math.round(6 + sparkAmt * 110 + Math.min(lvl, 60)) * (s >= 120 ? 1 : 0) : this.sparks.length;
    while (this.sparks.length < want) this.sparks.push(this.newSpark(dot.r, s));
    if (this.sparks.length > want) this.sparks.length = want;
    const colourful = ramp(s, 300, 900);
    const wild = ramp(s, 600, 3600);
    const galaxy = ramp(s, 10800, 10810);
    const net = ramp(s, 5400, 5406) * k;
    const pts: [number, number][] = [];
    for (const sp of this.sparks) {
      sp.a += sp.speed * (1 + wild * 2.5);
      const wob = Math.sin(t * 2 + sp.wobble) * dot.r * 0.25 * (0.3 + wild);
      const r = sp.r + wob;
      // Galaxie: pull each spark onto one of two spiral arms
      const arm = (sp.wobble > Math.PI ? Math.PI : 0) + (sp.r / dot.r) * 1.4 - t * 0.35;
      const a = sp.a * (1 - galaxy) + arm * galaxy;
      const x = dot.x + Math.cos(a) * r;
      const y = dot.y + Math.sin(a) * r * (1 - 0.15 * Math.sin(t * 0.5));
      pts.push([x, y]);
      const hue = colourful > 0 ? baseHue + sp.hue * colourful * (1 - gold * 0.8) : 0;
      ctx.fillStyle = `hsla(${hue},100%,${70 - 10 * colourful + 8 * gold}%,${0.8 * k})`;
      ctx.beginPath();
      ctx.arc(x, y, sp.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sternbild: lines between nearby sparks
    if (net > 0) {
      const maxD = dot.r * 0.75;
      ctx.lineWidth = 0.6;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
          if (d > maxD) continue;
          ctx.strokeStyle = `hsla(${baseHue + 20},90%,75%,${(1 - d / maxD) * 0.35 * net})`;
          ctx.beginPath();
          ctx.moveTo(pts[i][0], pts[i][1]);
          ctx.lineTo(pts[j][0], pts[j][1]);
          ctx.stroke();
        }
      }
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
      ctx.fillStyle = `hsla(${baseHue + 10},100%,70%,${Math.min(1, this.flash) * 0.18 + Math.max(0, this.flash - 1) * 0.5})`;
      ctx.fillRect(0, 0, w, h);
      this.flash *= 0.94;
    }
  }

  private burst(now: number, x: number, y: number, hue: number, n: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.debris.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: now, hue: hue + Math.random() * 40 - 10, size: 0.8 + Math.random() * 1.6, life: 1400 });
    }
  }

  /** One small extra that suits what is running at this point of the run. */
  private accent(now: number, s: number, t: number, dot: { x: number; y: number; r: number }, hue: number) {
    const options: (() => void)[] = [
      // a shower of sparks off the dot
      () => this.burst(now, dot.x + (Math.random() - 0.5) * dot.r, dot.y + (Math.random() - 0.5) * dot.r, hue, 16 + Math.round(ramp(s, 30, 3600) * 30), 2.6),
    ];
    if (s >= 180) {
      // two ripples one after the other
      options.push(() => {
        this.ripples.push({ born: now, hue });
        this.ripples.push({ born: now + 350, hue: hue + 15 });
      });
    }
    if (s >= 900) {
      // a glint on the satellite
      options.push(() => {
        const a = t * 1.3;
        this.burst(now, dot.x + Math.cos(a) * dot.r * 1.55, dot.y + Math.sin(a) * dot.r * 1.55, hue + 30, 10, 1.8);
      });
    }
    if (s >= 1200) options.push(() => { this.warp = 1; });
    if (s >= 2700) options.push(() => { this.surge = 1; });
    if (s >= 3600) options.push(() => { this.flare = 1; });
    options[Math.floor(Math.random() * options.length)]();
  }

  private newSpark(dotR: number, s: number): Spark {
    const spread = 1.15 + Math.random() * (0.6 + ramp(s, 300, 1800) * 2.2);
    return {
      a: Math.random() * Math.PI * 2,
      r: dotR * spread,
      speed: (0.004 + Math.random() * 0.012) * (Math.random() < 0.5 ? 1 : -1),
      size: 0.8 + Math.random() * 1.8,
      hue: Math.random() * 90 - 45,
      wobble: Math.random() * Math.PI * 2,
    };
  }

  private newStar(): Star {
    return { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: 0.2 + Math.random() * 0.8 };
  }
}

/** Milestones: seconds, label and vibration pattern. Named ones bring a new effect. */
export const MILESTONES: { s: number; label: string; buzz?: number | number[] }[] = [
  { s: 10, label: '10 Sekunden' },
  { s: 20, label: '20 Sekunden · Pulsring', buzz: 12 },
  { s: 30, label: '30 Sekunden', buzz: 15 },
  { s: 45, label: '45 Sekunden · Glimmer', buzz: 20 },
  { s: 60, label: '1 Minute · Glow', buzz: 40 },
  { s: 90, label: '1,5 Minuten · Nebel', buzz: [30, 50, 30] },
  { s: 120, label: '2 Minuten · Funken', buzz: [30, 60, 30] },
  { s: 180, label: '3 Minuten · Wellen', buzz: [30, 60, 30] },
  { s: 240, label: '4 Minuten · Glühwürmchen', buzz: [40, 50, 40] },
  { s: 300, label: '5 Minuten · Halo', buzz: [60, 40, 60] },
  { s: 420, label: '7 Minuten · Kometen', buzz: [60, 40, 60] },
  { s: 600, label: '10 Minuten · Schweif', buzz: [80, 50, 80, 50, 80] },
  { s: 900, label: '15 Minuten · Satellit', buzz: [80, 50, 80, 50, 80] },
  { s: 1200, label: '20 Minuten · Sterne', buzz: [100, 60, 100, 60, 200] },
  { s: 1500, label: '25 Minuten · Prisma', buzz: [100, 60, 100, 60, 200] },
  { s: 1800, label: '30 Minuten · Herzschlag', buzz: [100, 60, 100, 60, 300] },
  { s: 2400, label: '40 Minuten · Feuerwerk', buzz: [100, 60, 100, 60, 300] },
  { s: 2700, label: '45 Minuten · Aurora', buzz: [100, 60, 100, 60, 300] },
  { s: 3600, label: '1 Stunde · Supernova' },
  { s: 4500, label: '1,25 Stunden · Strudel', buzz: [200, 80, 200, 80, 400] },
  { s: 5400, label: '1,5 Stunden · Sternbild', buzz: [200, 80, 200, 80, 400] },
  { s: 7200, label: '2 Stunden · Gold', buzz: [200, 80, 200, 80, 400] },
  { s: 9000, label: '2,5 Stunden · Doppelstern', buzz: [250, 90, 250, 90, 500] },
  { s: 10800, label: '3 Stunden · Galaxie', buzz: [300, 100, 300, 100, 600] },
  { s: 14400, label: '4 Stunden · Pulsar', buzz: [300, 100, 300, 100, 600] },
];

/** Milestone for a whole second, if any. After three hours: every hour. */
export function milestoneAt(s: number) {
  const fixed = MILESTONES.find((m) => m.s === s);
  if (fixed) return fixed;
  if (s > 14400 && s % 3600 === 0) return { s, label: `${s / 3600} Stunden`, buzz: [300, 100, 300, 100, 600] };
  return null;
}

/**
 * The colour drifts with time held, but stays warm: it swings between
 * magenta, red and orange and never leaves the red family.
 */
export function warmHue(s: number, now: number) {
  return ramp(s, 600, 3600) * 40 * Math.sin(now / 2200);
}

/** CSS custom properties for the dot and the halo behind it. */
export function dotStyle(s: number, now: number) {
  return {
    ring: ramp(s, 10, 20),
    glow: ramp(s, 60, 66) * 0.45 + ramp(s, 66, 600) * 0.55, // a light glow at one minute, growing after
    pulse: 4 - 2.8 * ramp(s, 60, 1800), // seconds per breath
    shimmer: ramp(s, 600, 1200),
    hue: warmHue(s, now) * (1 - ramp(s, 7200, 7206)),
    halo: ramp(s, 300, 900),
    beat: s >= 1800, // Herzschlag
    gold: ramp(s, 7200, 7206),
  };
}
