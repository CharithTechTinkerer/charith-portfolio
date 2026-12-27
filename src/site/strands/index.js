// The strands of light that run through the whole page: twelve strands that start at the gold
// connector under the home screen, twist into a rope down the left lane, leave one by one along
// the strips under the project titles, come back in along the rows of the technology table and
// end at the Send button. PearlyQ's strand opens into a fan of 225 fibres carrying 1,250 pulses.
//
// The canvas is fixed to the window, but everything is laid out in document pixels and drawn
// shifted by the scroll position, so the strands stay glued to the text they belong to.

import { clamp, DEFS, LEAD_INDEX, FIBRES, PULSES } from './looks.js';
import { buildRoute } from './route.js';
import { createRenderer } from './render.js';

const COUNT = DEFS.length;
// How far the pointer's pull reaches, and how far beyond the window strands are kept ready.
const REACH = 220;
const MARGIN = 280;
// The pull is strongest a short way from the pointer: this share of the reach, times the offset.
const PEAK = 0.286;
const FAN_BEND = 26;

/** An element's laid-out box in document pixels. Transforms (text still arriving) do not count. */
function box(el) {
  let left = 0, top = 0;
  for (let n = el; n; n = n.offsetParent) {
    left += n.offsetLeft + (n === el ? 0 : n.clientLeft);
    top += n.offsetTop + (n === el ? 0 : n.clientTop);
  }
  return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight, width: el.offsetWidth };
}

/** Reads the anchors of the page. Returns null when the connector is not there. */
function measure() {
  const start = document.querySelector('[data-rope-start]');
  if (!start) return null;
  const s = box(start);
  const m = {
    width: document.documentElement.clientWidth,
    start: s,
    end: null,
    strips: {},
    lanes: {},
    burst: null,
    gutter: s.left + 40,
  };
  const end = document.querySelector('[data-rope-end]');
  if (end) { const b = box(end); m.end = { x: b.left, y: (b.top + b.bottom) / 2 }; }
  for (const el of document.querySelectorAll('[data-strand]')) {
    const b = box(el);
    m.strips[el.dataset.strand] = { y: (b.top + b.bottom) / 2, left: b.left, right: b.right };
  }
  for (const el of document.querySelectorAll('[data-fan] [data-lane]')) {
    const b = box(el);
    m.lanes[el.dataset.lane] = { y: (b.top + b.bottom) / 2, left: b.left, right: b.right };
    // Rows start where the page's text starts.
    m.gutter = b.left;
  }
  const burst = document.querySelector('[data-burst]');
  if (burst) m.burst = box(burst);
  return m;
}

/** The page's own background colour, as three numbers from 0 to 1. */
function groundColour() {
  const parts = getComputedStyle(document.documentElement).backgroundColor.match(/[\d.]+/g);
  return parts && parts.length >= 3 ? parts.slice(0, 3).map((v) => v / 255) : null;
}

export function createStrands(canvas) {
  const root = document.documentElement;
  let done;
  const ready = new Promise((resolve) => { done = resolve; });
  const stats = { fibres: FIBRES, pulses: PULSES };

  let renderer = null;
  try { renderer = createRenderer(canvas); } catch { renderer = null; }
  if (!renderer) {
    // Without WebGL the page keeps its plain lines.
    done();
    return { ready, stats, refresh() {}, setLit() {}, setBurst() {}, destroy() {} };
  }

  const phoneQuery = matchMedia('(max-width: 760px)');
  const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');

  let view = { w: 1, h: 1, dpr: 1, phone: false };
  let route = null;
  let signature = '';
  let raf = 0;
  let last = 0;
  let alive = true;
  let shown = false;
  let resizeTimer = 0;

  // Per-strand state that outlives a rebuild.
  const phase = new Float32Array(COUNT);
  const lit = new Float32Array(COUNT);
  const near = new Float32Array(COUNT);
  [0.9, 3.4, 1.2, 5.7, 2.35, 4.1, 6.6, 0.3, 3.9, 2.8, 5.2, 1.6].forEach((p, s) => { phase[s] = p; });
  let fixed = null;         // strands lit by the page, or null to light the nearest one
  let burstGoal = 1;        // open until the page says otherwise
  let burst = 1;
  let flow = 0;
  let sway = 0;

  // The pointer in window pixels; `s` is how strongly it pulls right now.
  const pointer = { cx: 0, cy: 0, x: 0, y: 0, s: 0, on: false, fresh: true };
  // The fan follows the pointer through one spring of its own.
  const fanPull = { x: 0, y: 0, vx: 0, vy: 0 };
  const pull = new Float32Array(4);

  const still = () => calmQuery.matches;

  /** Measures the page and rebuilds the strands if anything they depend on has moved. */
  function refresh() {
    if (!alive) return;
    const phone = phoneQuery.matches;
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    view = { w, h, phone, dpr: Math.min(devicePixelRatio || 1, phone ? 1.5 : 2) };
    renderer.setView(view, groundColour());

    const m = measure();
    const next = JSON.stringify(m) + phone;
    if (next !== signature) {
      signature = next;
      route = m ? build(m, phone) : null;
    }
    invalidate();
  }

  function build(m, phone) {
    const looks = DEFS.map((def) => ({ ...def, half: def.half * (phone ? 0.72 : 1) }));
    const o = {
      // The rope is about 22 pixels wide on wide screens and 14 on phones.
      tight: phone ? 4.6 : 8,
      // How far below the connector the strands have gathered into the rope. On phones the
      // first line of text comes sooner, so they gather sooner.
      gather: phone ? 76 : 160,
      pitch: phone ? 110 : 150,
      step: phone ? 8 : 10,
      cellPx: (def) => def.cell * (phone ? 0.62 : 1),
    };
    let built = buildRoute(m, o);
    // A very long page on a device with short indices gets wider-spaced nodes.
    const vertices = () => built.pieces.reduce((sum, p) => sum + p.n * 2, 0);
    while (!renderer.fits(vertices()) && o.step < 40) {
      o.step *= 1.3;
      built = buildRoute(m, o);
    }

    for (const piece of built.pieces) {
      const def = looks[piece.strand];
      const n = piece.n;
      Object.assign(piece, {
        half: def.half,
        dx: new Float32Array(n), dy: new Float32Array(n),
        vx: new Float32Array(n), vy: new Float32Array(n),
        px: Float32Array.from(piece.rx), py: Float32Array.from(piece.ry),
        glow: new Float32Array(n),
        // A damped spring for every node, a little under critical so it overshoots and settles.
        k: def.omega * def.omega,
        c: 2 * 0.62 * def.omega,
        // The pointer moves a node by its limit at most; nearer strands use more of it.
        gain: (def.pull / 0.56) / (PEAK * REACH),
        moving: false,
        from: 0, to: -1,
      });
    }
    // How fast each strand's pulses travel, in pulse spacings a second.
    built.pace = looks.map((def) => (def.speed * (phone ? 0.7 : 1)) / o.cellPx(def));

    // Small glows: the splitter the fan opens from, a faint warmth behind the fan, and the
    // terminal where the rope plugs into the Send button.
    built.spots = [];
    if (built.fan) {
      const { x, y, half } = built.fan;
      built.spots.push([x, y, half * 1.5, 0.05, 0.026, 0.012], [x, y, phone ? 16 : 22, 1, 0.82, 0.56], [x, y, phone ? 5 : 6.5, 1.5, 1.45, 1.3]);
    }
    if (built.end) {
      const { x, y } = built.end;
      built.spots.push([x, y, phone ? 20 : 28, 0.9, 0.34, 0.16], [x, y, phone ? 5.5 : 7, 1.6, 1.4, 1.15]);
    }
    renderer.setRoute(built, looks);
    return built;
  }

  /** First and last node of a piece within a band of the page, or null. */
  function onScreen(piece, y0, y1) {
    const { gy, n } = piece;
    if (gy[n - 1] < y0 || gy[0] > y1) return null;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (gy[mid] < y0) lo = mid + 1; else hi = mid; }
    const a = Math.max(0, lo - 1);
    lo = a; hi = n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (gy[mid] > y1) hi = mid - 1; else lo = mid; }
    return [a, Math.min(n - 1, lo + 1)];
  }

  /** Puts nodes a..b of a piece back at rest. */
  function settle(piece, a, b) {
    if (b < a) return;
    for (let j = a; j <= b; j++) {
      piece.dx[j] = piece.dy[j] = piece.vx[j] = piece.vy[j] = piece.glow[j] = 0;
      piece.px[j] = piece.rx[j];
      piece.py[j] = piece.ry[j];
    }
    renderer.fill(piece, a, b);
    renderer.upload(piece, a, b);
  }

  /**
   * Moves the nodes a..b of a piece towards where the pointer wants them, on their springs.
   * Returns true while anything is still off its resting place.
   */
  function simulate(piece, a, b, dt) {
    const { rx, ry, dx, dy, vx, vy, px, py, glow, limit, n, k, c, gain } = piece;
    const R2 = REACH * REACH;
    const pulling = pointer.s > 0.002;
    let busy = 0, peak = 0;
    for (let j = a; j <= b; j++) {
      let tx = 0, ty = 0, g = 0;
      if (pulling) {
        const ex = pointer.x - rx[j], ey = pointer.y - ry[j];
        const q = (ex * ex + ey * ey) / R2;
        if (q < 1) {
          // Strongest a short way off, nothing at the pointer itself and nothing beyond the
          // reach: strands lean towards the pointer but never cross it.
          g = (1 - q) * (1 - q) * pointer.s;
          const m = g * gain * limit[j];
          tx = ex * m;
          ty = ey * m;
        }
      }
      // Neighbouring nodes tug on each other, so a bend travels a little way along the strand.
      const jm = j > 0 ? j - 1 : j, jp = j < n - 1 ? j + 1 : j;
      vx[j] += (k * (tx - dx[j]) - c * vx[j] + 600 * (dx[jm] + dx[jp] - 2 * dx[j])) * dt;
      vy[j] += (k * (ty - dy[j]) - c * vy[j] + 600 * (dy[jm] + dy[jp] - 2 * dy[j])) * dt;
      dx[j] += vx[j] * dt;
      dy[j] += vy[j] * dt;
      px[j] = rx[j] + dx[j];
      py[j] = ry[j] + dy[j];
      glow[j] = g;
      if (g > peak) peak = g;
      busy = Math.max(busy, Math.abs(dx[j]), Math.abs(dy[j]), Math.abs(vx[j]) * 0.05, Math.abs(vy[j]) * 0.05, g);
    }
    if (peak > near[piece.strand]) near[piece.strand] = peak;
    return busy > 0.02;
  }

  /** The strand to light when the page has not chosen: the one whose place is nearest mid-window. */
  function nearest(mid) {
    let best = -1, bestD = view.h * 0.6;
    for (const mark of route.marks) {
      const d = mid < mark.top ? mark.top - mid : mid > mark.bottom ? mid - mark.bottom : 0;
      if (d < bestD) { bestD = d; best = mark.strand; }
    }
    return best;
  }

  const ranges = [];
  const frameData = { scrollX: 0, scrollY: 0, ranges, phase, lit, fan: null, open: 1, flow: 0, sway: 0, pull, near: 0, fanLit: 0 };

  function frame(now) {
    raf = 0;
    if (!alive) return;
    const calm = still();
    const dt = calm ? 0 : clamp((now - last) / 1000, 0.001, 0.05);
    last = now;
    if (!calm && !document.hidden) raf = requestAnimationFrame(frame);

    const scrollX = window.scrollX, scrollY = window.scrollY;
    // Without the connector there is nothing to draw, and the page keeps its plain lines.
    if (!route) { done(); return; }
    // Everything above the connector is behind the home screen: nothing to do while only that shows.
    if (shown && scrollY + view.h < route.top - 40) return;

    // The pointer's pull fades in quickly and lets go slowly; its place is eased just enough to
    // take the jitter out of fast moves. It is tracked in window pixels and placed on the page
    // each frame, so the pull stays under the pointer while the page scrolls.
    if (calm) pointer.s = 0;
    else pointer.s += ((pointer.on ? 1 : 0) - pointer.s) * (1 - Math.exp(-dt * (pointer.on ? 9 : 2.4)));
    const follow = pointer.fresh ? 1 : 1 - Math.exp(-dt * 30);
    pointer.fresh = false;
    pointer.x += (pointer.cx + scrollX - pointer.x) * follow;
    pointer.y += (pointer.cy + scrollY - pointer.y) * follow;

    const y0 = scrollY - MARGIN, y1 = scrollY + view.h + MARGIN;
    const pulling = pointer.s > 0.002;
    const steps = Math.min(4, Math.ceil(dt * 90));
    near.fill(0);
    ranges.length = 0;
    for (const piece of route.pieces) {
      const span = onScreen(piece, y0, y1);
      if (piece.moving) {
        // Nodes that have scrolled out of the band go back to rest, so nothing waits there bent.
        if (!span) { settle(piece, piece.from, piece.to); piece.moving = false; }
        else {
          if (piece.from < span[0]) settle(piece, piece.from, Math.min(piece.to, span[0] - 1));
          if (piece.to > span[1]) settle(piece, Math.max(piece.from, span[1] + 1), piece.to);
        }
      }
      if (!span) continue;
      const [a, b] = span;
      if (pulling || piece.moving) {
        let busy = false;
        for (let i = 0; i < steps; i++) busy = simulate(piece, a, b, dt / steps);
        if (busy || piece.moving) {
          if (busy) {
            renderer.fill(piece, a, b);
            renderer.upload(piece, a, b);
            piece.from = a;
            piece.to = b;
          } else {
            settle(piece, a, b);
          }
          piece.moving = busy;
        }
      }
      ranges.push([piece, a, b]);
    }

    // Which strands are lit, and how fast their pulses run.
    const auto = fixed ? -1 : nearest(scrollY + view.h / 2);
    // One lit strand stands out at full strength; when the page lights many at once each is
    // lifted less, so the rope they share does not burn out.
    const full = fixed ? clamp(1.35 / Math.sqrt(fixed.size || 1), 0.38, 1) : 1;
    for (let s = 0; s < COUNT; s++) {
      const goal = fixed ? (fixed.has(s) ? full : 0) : (s === auto ? 1 : 0);
      lit[s] = calm ? goal : lit[s] + (goal - lit[s]) * (1 - Math.exp(-dt * (goal ? 9 : 4.5)));
      phase[s] = (phase[s] + dt * route.pace[s] * (1 + 1.8 * near[s] + 0.4 * lit[s])) % 64;
    }

    // The fan: eased opening, its own springy pull, pulses that never stop.
    const fan = route.fan && route.fan.bottom > y0 && route.fan.top < y1 ? route.fan : null;
    burst = calm ? burstGoal : burst + (burstGoal - burst) * (1 - Math.exp(-dt * 7));
    if (fan) {
      const pace = clamp(600 / (fan.right - fan.x), 0.5, 1.7);
      const close = pulling && pointer.y > fan.top - REACH && pointer.y < fan.bottom + REACH ? pointer.s : 0;
      flow = (flow + dt * pace * (1 + 0.8 * close)) % 512;
      sway += dt;
      fanPull.vx += (150 * (pointer.x - fanPull.x) - 15 * fanPull.vx) * dt;
      fanPull.vy += (150 * (pointer.y - fanPull.y) - 15 * fanPull.vy) * dt;
      fanPull.x += fanPull.vx * dt;
      fanPull.y += fanPull.vy * dt;
      pull[0] = fanPull.x;
      pull[1] = fanPull.y;
      pull[2] = (pointer.s * FAN_BEND) / (PEAK * REACH);
      pull[3] = REACH;
    } else {
      fanPull.x = pointer.x; fanPull.y = pointer.y;
      fanPull.vx = fanPull.vy = 0;
    }

    frameData.scrollX = scrollX;
    frameData.scrollY = scrollY;
    frameData.fan = fan;
    // Opening eases in and out, however evenly the page asks for it.
    frameData.open = burst * burst * (3 - 2 * burst);
    frameData.flow = flow;
    frameData.sway = sway;
    frameData.fanLit = lit[LEAD_INDEX];
    frameData.near = pointer.s;
    renderer.draw(frameData);
    if (!shown) reveal();
  }

  /** The first complete frame is up: the page can drop its plain-line stand-ins. */
  function reveal() {
    shown = true;
    root.classList.add('has-strands');
    done();
  }

  /** Asks for a frame. When motion is reduced this is the only way one gets drawn. */
  function invalidate() {
    if (!alive || raf || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  const onScroll = () => { if (still()) invalidate(); };
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(refresh, 160); };
  const onVisible = () => { if (!document.hidden) invalidate(); };
  const onMove = (e) => {
    if (e.pointerType === 'touch') return;
    place(e.clientX, e.clientY);
  };
  const onTouch = (e) => {
    const t = e.touches[0];
    if (t) place(t.clientX, t.clientY);
  };
  const place = (x, y) => {
    if (!pointer.on && pointer.s < 0.05) pointer.fresh = true;
    pointer.cx = x;
    pointer.cy = y;
    pointer.on = true;
  };
  const release = () => { pointer.on = false; };
  const onLost = (e) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    raf = 0;
    shown = false;
    root.classList.remove('has-strands');
  };
  const onRestored = () => {
    try { renderer = createRenderer(canvas); } catch { renderer = null; }
    if (!renderer) { alive = false; return; }
    signature = '';
    refresh();
  };

  // Passive listeners throughout: a finger pulls the strands while it scrolls, never instead.
  const passive = { passive: true };
  addEventListener('scroll', onScroll, passive);
  addEventListener('resize', onResize, passive);
  addEventListener('pointermove', onMove, passive);
  addEventListener('pointerdown', onMove, passive);
  addEventListener('touchstart', onTouch, passive);
  addEventListener('touchmove', onTouch, passive);
  addEventListener('touchend', release, passive);
  addEventListener('touchcancel', release, passive);
  addEventListener('blur', release);
  root.addEventListener('pointerleave', release);
  document.addEventListener('visibilitychange', onVisible);
  calmQuery.addEventListener('change', invalidate);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  // Text that reflows (fonts arriving, a status line appearing) moves the anchors.
  const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  if (watcher) watcher.observe(document.body);

  refresh();

  return {
    ready,
    stats,
    refresh,
    /** Strand ids to light along their length, or null to light the one nearest mid-window. */
    setLit(ids) {
      fixed = ids ? new Set(ids.map((id) => DEFS.findIndex((d) => d.id === id)).filter((s) => s >= 0)) : null;
      invalidate();
    },
    /** How far PearlyQ's fan is open, from 0 (one strand) to 1. */
    setBurst(p) {
      burstGoal = clamp(Number(p) || 0);
      invalidate();
    },
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      clearTimeout(resizeTimer);
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onResize);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerdown', onMove);
      removeEventListener('touchstart', onTouch);
      removeEventListener('touchmove', onTouch);
      removeEventListener('touchend', release);
      removeEventListener('touchcancel', release);
      removeEventListener('blur', release);
      root.removeEventListener('pointerleave', release);
      document.removeEventListener('visibilitychange', onVisible);
      calmQuery.removeEventListener('change', invalidate);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      if (watcher) watcher.disconnect();
      root.classList.remove('has-strands');
      renderer.release();
    },
  };
}
