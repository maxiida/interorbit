'use client';

import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '@/lib/preferences';

/**
 * Login backdrop: a backlit sphere low in the frame, a layered bloom, faint star dust and
 * constellations that answer the cursor, with static film grain on top. Canvas only.
 * Intended as the start of the product's visual identity, so keep the pieces separable.
 */

const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

type Star = { x: number; y: number; z: number; r: number; a: number; tw: number; ts: number };
type Constellation = { pts: [number, number][]; edges: [number, number][]; ph: number; sp: number; z: number };

function startScene(sky: HTMLCanvasElement, glow: HTMLCanvasElement) {
  const ctx = sky.getContext('2d');
  const gctx = glow.getContext('2d');
  if (!ctx || !gctx) return () => {};

  const dust = document.createElement('canvas');
  const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, active: 0, tActive: 0 };
  let W = 0;
  let H = 0;
  let stars: Star[] = [];
  let constellations: Constellation[] = [];
  let raf = 0;

  const radial = (c: CanvasRenderingContext2D, x: number, y: number, r0: number, r1: number, stops: [number, string][]) => {
    const g = c.createRadialGradient(x, y, r0, x, y, r1);
    stops.forEach(([o, color]) => g.addColorStop(o, color));
    return g;
  };

  function seed() {
    stars = Array.from({ length: Math.round((W * H) / 5200) }, () => {
      const z = Math.random();
      return {
        x: Math.random(), y: Math.random() * 0.8, z,
        r: z > 0.97 ? rnd(1, 1.6) : rnd(0.25, 0.8),
        a: rnd(0.15, z > 0.97 ? 0.95 : 0.55),
        tw: rnd(0, TAU), ts: rnd(0.002, 0.008),
      };
    });

    dust.width = W + 60;
    dust.height = H + 40;
    const d = dust.getContext('2d')!;
    const count = Math.round((W * H) / 420);
    for (let i = 0; i < count; i++) {
      const y = Math.random() * dust.height;
      // denser along a soft band, like a faint milky way
      const band = Math.exp(-Math.pow((y / dust.height - 0.2) * 3.2 - (Math.random() - 0.5), 2));
      const a = (0.03 + Math.random() * 0.16) * (0.45 + band * 0.8);
      d.fillStyle = `rgba(220,230,255,${a.toFixed(3)})`;
      const s = Math.random() < 0.92 ? 0.45 : 0.8;
      d.fillRect(Math.random() * dust.width, y, s, s);
    }

    const spots = [[0.12, 0.2], [0.3, 0.1], [0.78, 0.14], [0.9, 0.36], [0.07, 0.5], [0.62, 0.07], [0.86, 0.5], [0.2, 0.52]];
    constellations = spots.map(([fx, fy], k) => {
      let x = fx * W;
      let y = Math.max(40, fy * H);
      const pts: [number, number][] = [[x, y]];
      const n = 4 + (k % 4);
      let ang = Math.random() * TAU;
      for (let i = 1; i < n; i++) {
        ang += rnd(-1.1, 1.1);
        const step = rnd(34, 78);
        let nx = x + Math.cos(ang) * step;
        let ny = y + Math.sin(ang) * step * 0.8;
        // stay on screen and above the planet
        if (nx < 30 || nx > W - 30) { ang = Math.PI - ang; nx = x + Math.cos(ang) * step; }
        if (ny < 30 || ny > H * 0.62) { ang = -ang; ny = y + Math.sin(ang) * step * 0.8; }
        x = nx; y = ny;
        pts.push([x, y]);
      }
      const edges: [number, number][] = pts.slice(1).map((_, i) => [i, i + 1]);
      if (n > 4) edges.push([1, n - 1]);
      return { pts, edges, ph: Math.random() * TAU, sp: rnd(0.00006, 0.00013), z: rnd(0.3, 0.7) };
    });
  }

  function drawConstellations(c: CanvasRenderingContext2D, t: number, horizon: number) {
    const ox = -(mouse.x - 0.5) * 10;
    const oy = -(mouse.y - 0.5) * 6;
    const mx = mouse.x * W;
    const my = mouse.y * H;
    const REACH = 230;
    c.globalAlpha = 0.7;
    c.drawImage(dust, -30 + ox * 0.5, -20 + oy * 0.5);
    c.globalAlpha = 1;
    for (const set of constellations) {
      const vis = 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * set.sp + set.ph));
      const px = ox * (set.z + 0.3) * 1.6;
      const py = oy * (set.z + 0.3) * 1.6;
      // each star leans a few px toward the cursor and lights up as it comes near
      const pts = set.pts.map(([x, y]) => {
        let X = x + px;
        let Y = y + py;
        const d = Math.hypot(X - mx, Y - my);
        const k = d < REACH ? Math.pow(1 - d / REACH, 2) * mouse.active : 0;
        if (d > 0.01) { X += ((mx - X) / d) * k * 10; Y += ((my - Y) / d) * k * 10; }
        return { x: X, y: Y, k, d };
      });
      const near = Math.max(...pts.map((p) => p.k));
      c.lineWidth = 0.6 + near * 0.5;
      c.strokeStyle = `rgba(170,205,255,${(0.15 * vis + near * 0.35).toFixed(3)})`;
      c.beginPath();
      for (const [a, b] of set.edges) { c.moveTo(pts[a].x, pts[a].y); c.lineTo(pts[b].x, pts[b].y); }
      c.stroke();
      if (near > 0.05) {
        const p = pts.reduce((m, q) => (q.d < m.d ? q : m));
        const g = c.createLinearGradient(mx, my, p.x, p.y);
        g.addColorStop(0, 'rgba(170,215,255,0)');
        g.addColorStop(1, `rgba(170,215,255,${(near * 0.28).toFixed(3)})`);
        c.strokeStyle = g;
        c.lineWidth = 0.6;
        c.beginPath(); c.moveTo(mx, my); c.lineTo(p.x, p.y); c.stroke();
      }
      for (const { x, y, k } of pts) {
        if (y > horizon) continue;
        const a = 0.75 * vis + k * 0.5;
        const r = 4 + k * 4;
        c.fillStyle = radial(c, x, y, 0, r, [
          [0, `rgba(225,238,255,${Math.min(1, a).toFixed(3)})`],
          [0.3, `rgba(150,195,255,${(a * 0.22).toFixed(3)})`],
          [1, 'rgba(150,195,255,0)'],
        ]);
        c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
      }
    }
  }

  function drawStars(c: CanvasRenderingContext2D, dt: number, horizon: number) {
    for (const s of stars) {
      s.tw += s.ts * dt;
      const x = s.x * W - (mouse.x - 0.5) * 24 * (s.z + 0.2);
      const y = s.y * H - (mouse.y - 0.5) * 14 * (s.z + 0.2);
      if (y > horizon - 4) continue;
      const a = s.a * (0.78 + Math.sin(s.tw) * 0.22) * Math.min(1, (horizon - y) / (H * 0.18));
      if (s.r > 1) {
        c.fillStyle = radial(c, x, y, 0, s.r * 5, [[0, `rgba(220,235,255,${(a * 0.5).toFixed(3)})`], [1, 'rgba(220,235,255,0)']]);
        c.beginPath(); c.arc(x, y, s.r * 5, 0, TAU); c.fill();
      }
      c.fillStyle = `rgba(225,238,255,${a.toFixed(3)})`;
      c.beginPath(); c.arc(x, y, s.r, 0, TAU); c.fill();
    }
  }

  /** Bloom + backlit sphere, drawn on the soft-focus canvas. */
  function drawPlanet(c: CanvasRenderingContext2D, t: number, cx: number, top: number, R: number) {
    const cy = top + R;
    const breathe = 1 + Math.sin(t * 0.0003) * 0.04;
    const ellipse = (x: number, y: number, rx: number, ry: number, stops: [number, string][]) => {
      c.save();
      c.translate(x, y); c.scale(1, ry / rx); c.translate(-x, -y);
      c.fillStyle = radial(c, x, y, 0, rx, stops);
      c.fillRect(-W, -H * 3, W * 3, H * 8);
      c.restore();
    };
    c.globalCompositeOperation = 'lighter';
    ellipse(cx, top, W * 0.62 * breathe, H * 0.55, [[0, 'rgba(50,90,230,.07)'], [0.5, 'rgba(60,50,200,.04)'], [1, 'rgba(40,40,200,0)']]);
    ellipse(cx, top, W * 0.3 * breathe, H * 0.3, [[0, 'rgba(50,150,255,.18)'], [0.6, 'rgba(40,100,240,.05)'], [1, 'rgba(40,100,240,0)']]);
    ellipse(cx, top, W * 0.11 * breathe, H * 0.07, [[0, 'rgba(170,240,255,.35)'], [1, 'rgba(90,200,255,0)']]);
    c.fillStyle = radial(c, cx, cy, R * 0.9, R * 1.455 * breathe, [
      [0, 'rgba(40,170,255,0)'], [0.18, 'rgba(56,182,255,.23)'], [0.45, 'rgba(46,120,255,.084)'], [1, 'rgba(30,60,255,0)'],
    ]);
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';

    const body = c.createRadialGradient(cx, cy - R * 1.05, R * 0.2, cx, cy, R);
    body.addColorStop(0, '#041821'); body.addColorStop(0.55, '#01070f'); body.addColorStop(1, '#01060d');
    c.fillStyle = body;
    c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();

    // light scattering just inside the limb
    c.save();
    c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.clip();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = radial(c, cx, cy, R * 0.84, R, [[0, 'rgba(30,140,255,0)'], [0.7, 'rgba(30,150,230,.105)'], [1, 'rgba(90,230,255,.315)']]);
    c.fillRect(0, 0, W, H);
    c.restore();

    // shadow side
    const shade = c.createLinearGradient(0, top, 0, cy - R * 0.4);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(1,4,10,.85)');
    c.fillStyle = shade;
    c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();

    // thin luminous rim
    c.globalCompositeOperation = 'lighter';
    const span = Math.min(1, W / (R * 2));
    const rim = c.createLinearGradient(cx - R, 0, cx + R, 0);
    rim.addColorStop(Math.max(0, 0.5 - span * 0.55), 'rgba(47,91,255,0)');
    rim.addColorStop(0.5 - span * 0.25, '#4a5cff');
    rim.addColorStop(0.5, '#effdff');
    rim.addColorStop(0.5 + span * 0.25, '#62d6ff');
    rim.addColorStop(Math.min(1, 0.5 + span * 0.55), 'rgba(47,91,255,0)');
    c.strokeStyle = rim;
    for (const [width, alpha] of [[14, 0.08], [6, 0.18], [2.2, 0.7], [1, 1]]) {
      c.globalAlpha = alpha; c.lineWidth = width;
      c.beginPath(); c.arc(cx, cy, R, Math.PI * 1.02, Math.PI * 1.98); c.stroke();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  function draw(t: number, dt: number) {
    const base = ctx!.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, '#000105'); base.addColorStop(0.6, '#01030a'); base.addColorStop(1, '#00020a');
    ctx!.fillStyle = base;
    ctx!.fillRect(0, 0, W, H);

    const R = Math.min(W * 0.5, H * 0.98);
    const cx = W / 2 - (mouse.x - 0.5) * 12;
    const top = H * 0.79 - (mouse.y - 0.5) * 8;
    ctx!.globalCompositeOperation = 'lighter';
    drawConstellations(ctx!, t, top);
    drawStars(ctx!, dt, top - R * 0.05);
    ctx!.globalCompositeOperation = 'source-over';
    gctx!.clearRect(0, 0, W, H);
    drawPlanet(gctx!, t, cx, top, R);
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    W = sky.clientWidth;
    H = sky.clientHeight;
    for (const [canvas, c] of [[sky, ctx!], [glow, gctx!]] as const) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    seed();
    if (prefersReducedMotion()) draw(0, 0);
  }

  const onMove = (e: PointerEvent) => {
    mouse.tx = e.clientX / W;
    mouse.ty = e.clientY / H;
    mouse.tActive = 1;
  };
  const onLeave = () => { mouse.tActive = 0; };

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(3, (now - last) / 16.67);
    last = now;
    // eased pointer, so every reaction drifts instead of snapping
    const ease = 1 - Math.pow(1 - 0.045, dt);
    mouse.x += (mouse.tx - mouse.x) * ease;
    mouse.y += (mouse.ty - mouse.y) * ease;
    mouse.active += (mouse.tActive - mouse.active) * ease * 1.4;
    draw(now, dt);
    raf = requestAnimationFrame(frame);
  };

  resize();
  window.addEventListener('resize', resize);
  if (!prefersReducedMotion()) {
    window.addEventListener('pointermove', onMove);
    document.addEventListener('pointerleave', onLeave);
    raf = requestAnimationFrame(frame);
  }

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
  };
}

/** Faint, motionless film grain. */
function grainDataUrl(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d');
  if (!c) return '';
  const img = c.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * 255 * 0.7;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

export default function LoginSpaceBackground() {
  const skyRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLCanvasElement>(null);
  const grainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (grainRef.current) grainRef.current.style.backgroundImage = `url(${grainDataUrl(256)})`;
    if (!skyRef.current || !glowRef.current) return;
    return startScene(skyRef.current, glowRef.current);
  }, []);

  return (
    <div className="login-space" aria-hidden="true">
      <canvas ref={skyRef} className="login-space__sky" />
      <canvas ref={glowRef} className="login-space__glow" />
      <div className="login-space__vignette" />
      <div ref={grainRef} className="login-space__grain" />
    </div>
  );
}
