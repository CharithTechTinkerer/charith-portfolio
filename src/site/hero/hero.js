// The home screen: a matte black sheet with an embossed circuit board, and a round lens that follows
// the pointer and shows the same board underneath in gold, with signals running along its rails.
// The board ends at the bottom-left in a gold edge connector that is always lit; the page's strands
// of light start there.
//
// Everything on the two canvases is drawn with Canvas 2D, so the picture is the same with or without
// WebGL. Only the portrait's lighting uses WebGL, and the plain photo stands in when it is missing.

import { DESKTOP, PHONE } from './board-data.js';
import { buildBoard, paintBoard, route, along, tailOf, fingerShape, GOLD, MASK } from './board.js';

const MAGNIFY = 1.06;
const TAU = Math.PI * 2;

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Seeded random numbers in [0, 1), so the grain and the traffic are the same on every visit. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** A copy of the mask filled with one colour. */
function tinted(mask, colour, into) {
  const g = into.getContext('2d');
  g.globalCompositeOperation = 'copy';
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = colour;
  g.fillRect(0, 0, into.width, into.height);
  return into;
}

/** A soft round glow, drawn once and stamped wherever a signal or a pad shines. */
function makeGlow() {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 244, 214, 1)');
  grad.addColorStop(0.18, 'rgba(250, 222, 150, 0.6)');
  grad.addColorStop(0.5, 'rgba(217, 180, 91, 0.16)');
  grad.addColorStop(1, 'rgba(217, 180, 91, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/**
 * Starts the home screen inside `stage`. Returns `{ ready }`, a promise that resolves once the fonts
 * are in and the first complete resting frame has been drawn.
 */
export function initHero(stage) {
  const embossCanvas = stage.querySelector('.layer--emboss');
  const lensCanvas = stage.querySelector('.layer--lens');
  const figureEl = stage.querySelector('.figure');
  const dockEl = stage.querySelector('[data-rope-start]');
  const lg = lensCanvas.getContext('2d');
  const glowSprite = makeGlow();

  const stillQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const phoneQuery = window.matchMedia('(max-width: 700px), (max-aspect-ratio: 1 / 1)');

  let resolveReady;
  const ready = new Promise((done) => { resolveReady = done; });

  // ---------- View: how the sheet maps to the stage ----------

  const view = { w: 0, h: 0, dpr: 1, u: 1, ox: 0, oy: 0, sheet: null, board: null, area: [0, 0, 1, 1], extra: null, built: '' };
  let gold = null; // the gold board, painted once, already magnified for the lens
  let lit = null; // the embossed board caught by light, for the glow that leaks around the lens
  let signals = [];
  let feeders = [];
  const patch = { x: 0, y: 0, w: 0, h: 0 }; // the always-lit area around the connector, in stage pixels

  const lens = { x: 0, y: 0, r: 0, press: 0, pressV: 0, reveal: 0, vx: 0, vy: 0, placed: false, glide: 0 };
  const pointer = { cx: 0, cy: 0, x: 0, y: 0, active: false, down: false, fine: false, overText: false, armed: null, movedAt: -10, idle: 0 };
  const dirty = { x: 0, y: 0, w: 0, h: 0 };
  let hovered = null;
  let focused = null;
  let clock = 0;
  let scrolled = 0; // how far the stage has been scrolled away, 0 to 1

  function measure() {
    view.w = stage.clientWidth;
    view.h = stage.clientHeight;
    const sheet = phoneQuery.matches ? PHONE : DESKTOP;
    let u = sheet.cover ? Math.max(view.w / sheet.size[0], view.h / sheet.size[1]) : view.w / sheet.size[0];
    if (view.h / u < sheet.fit) u = view.h / sheet.fit;
    view.u = u;
    view.ox = (view.w - sheet.size[0] * u) / 2;
    view.oy = sheet.cover ? (view.h - sheet.size[1] * u) / 2 : 0;
    view.dpr = Math.min(window.devicePixelRatio || 1, view.w < 700 ? 1.5 : 2);
    view.area = [-view.ox / u, -view.oy / u, (view.w - view.ox) / u, (view.h - view.oy) / u];
    view.extra = sheet.tall && view.h / u >= sheet.tall.from ? sheet.tall : null;

    // The type and the portrait are placed in CSS with the same numbers the board is drawn with.
    stage.style.setProperty('--vw', `${view.w}px`);
    stage.style.setProperty('--vh', `${view.h}px`);
    stage.style.setProperty('--u', `${u}px`);
    stage.style.setProperty('--ox', `${view.ox}px`);
    stage.style.setProperty('--oy', `${view.oy}px`);

    // The connector is wherever the page put its marker; without one it takes the bottom-left corner.
    const round = (v) => Math.round(v * 100) / 100;
    let dock = { x: round(view.area[0] + 64), y: round(view.area[3] - 30), w: 152, h: 30 };
    if (dockEl) {
      const sb = stage.getBoundingClientRect();
      const db = dockEl.getBoundingClientRect();
      if (db.width > 0) {
        dock = {
          x: round((db.left - sb.left - view.ox) / u), y: round((db.top - sb.top - view.oy) / u),
          w: round(db.width / u), h: round(db.height / u),
        };
      }
    }
    const built = `${sheet.name}|${dock.x}|${dock.y}|${dock.w}|${dock.h}`;
    if (built !== view.built) {
      view.built = built;
      view.sheet = sheet;
      view.board = buildBoard(sheet, dock);
      seedSignals();
      hovered = null;
      focused = null;
    }
  }

  const toScreenX = (x) => view.ox + x * view.u;
  const toScreenY = (y) => view.oy + y * view.u;

  // ---------- Static layers ----------

  function paintStatic() {
    const { w, h, dpr, u, ox, oy, board, area, extra } = view;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);

    // The board as a plain mask, the stamp the emboss is pressed from.
    const mask = canvas(pw, ph);
    const mg = mask.getContext('2d');
    mg.setTransform(dpr * u, 0, 0, dpr * u, dpr * ox, dpr * oy);
    paintBoard(mg, board, MASK, area, extra);

    embossCanvas.width = pw;
    embossCanvas.height = ph;
    const eg = embossCanvas.getContext('2d');

    // The sheet itself: near black, a touch lighter towards the middle, with fine grain.
    const sheetTone = eg.createRadialGradient(pw * 0.56, ph * 0.54, 0, pw * 0.56, ph * 0.54, Math.hypot(pw, ph) * 0.62);
    sheetTone.addColorStop(0, '#0C0C0F');
    sheetTone.addColorStop(0.6, '#08080A');
    sheetTone.addColorStop(1, '#07080A');
    eg.fillStyle = sheetTone;
    eg.fillRect(0, 0, pw, ph);

    // Pressed in three passes: a shadow below-right, a lit edge above-left, then the raised face itself.
    const tmp = canvas(pw, ph);
    const off = Math.max(1, dpr * 0.8);
    eg.globalAlpha = 0.9;
    eg.drawImage(tinted(mask, '#000000', tmp), off, off);
    eg.globalAlpha = 0.13;
    eg.drawImage(tinted(mask, '#FFFFFF', tmp), -off * 0.8, -off * 0.8);
    eg.globalAlpha = 1;
    eg.drawImage(tinted(mask, '#131314', tmp), 0, 0);

    const grain = canvas(160, 160);
    const gg = grain.getContext('2d');
    const px = gg.createImageData(160, 160);
    const rand = rng(7);
    for (let i = 0; i < px.data.length; i += 4) {
      const v = rand();
      const light = v > 0.5;
      px.data[i] = px.data[i + 1] = px.data[i + 2] = light ? 255 : 0;
      px.data[i + 3] = light ? rand() * 9 : rand() * 46;
    }
    gg.putImageData(px, 0, 0);
    eg.fillStyle = eg.createPattern(grain, 'repeat');
    eg.fillRect(0, 0, pw, ph);

    // The same emboss in warm light, kept small: it is only ever seen as a soft glow.
    lit = canvas(w, h);
    lit.getContext('2d').drawImage(tinted(mask, '#C7A250', tmp), 0, 0, w, h);

    // The gold board, painted at the lens's magnification so it is sharp when shown through it.
    const s = dpr * MAGNIFY;
    gold = canvas(w * s, h * s);
    const gold2d = gold.getContext('2d');
    gold2d.setTransform(s * u, 0, 0, s * u, s * ox, s * oy);
    paintBoard(gold2d, board, GOLD, area, extra);

    paintPatch(eg);

    lensCanvas.width = pw;
    lensCanvas.height = ph;
    dirty.w = 0;
  }

  /**
   * The connector and the last stretch of the Java rail are lit for good: the gold board at life size,
   * a little dimmer than in the lens, fading out softly into the sheet. It becomes part of the still layer.
   */
  function paintPatch(eg) {
    const { w, h, dpr, u, ox, oy, board, area, extra } = view;
    const { dock, metrics: m } = board;
    const tail = tailOf(board.docked.tail, view.sheet.cover ? 190 : 150);
    const soft = 26;
    let x0 = dock.x;
    let x1 = dock.x + dock.w;
    let y0 = dock.y - m.comb;
    for (const [x, y] of tail) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
    }
    const margin = soft * 2.2;
    patch.x = Math.max(0, Math.floor(ox + (x0 - margin) * u));
    patch.y = Math.max(0, Math.floor(oy + (y0 - margin) * u));
    patch.w = Math.min(w, Math.ceil(ox + (x1 + margin) * u)) - patch.x;
    patch.h = h - patch.y;
    if (patch.w <= 0 || patch.h <= 0) return;

    const cw = patch.w * dpr;
    const ch = patch.h * dpr;
    const place = (g) => g.setTransform(dpr * u, 0, 0, dpr * u, dpr * (ox - patch.x), dpr * (oy - patch.y));

    // Ground, lit from the connector, then the gold board over it.
    const lay = canvas(cw, ch);
    const g = lay.getContext('2d');
    place(g);
    const cx = dock.x + dock.w / 2;
    const ground = g.createRadialGradient(cx, dock.y, 0, cx, dock.y, 220);
    ground.addColorStop(0, '#1E170C');
    ground.addColorStop(0.5, '#110D08');
    ground.addColorStop(1, '#080706');
    g.fillStyle = ground;
    g.fillRect(area[0], area[1], area[2] - area[0], area[3] - area[1]);
    const gilt = canvas(cw, ch);
    const gg = gilt.getContext('2d');
    place(gg);
    paintBoard(gg, board, GOLD, area, extra);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 0.86;
    g.drawImage(gilt, 0, 0);
    g.globalAlpha = 1;

    // The soft edge: the connector's own area and a band along the rail, both heavily blurred. The
    // shapes are drawn off-canvas and only their blurred shadows land on it.
    const veil = canvas(cw, ch);
    const vg = veil.getContext('2d');
    place(vg);
    const away = cw + 4000;
    vg.shadowColor = '#fff';
    vg.shadowBlur = soft * u * dpr;
    vg.shadowOffsetX = away;
    vg.translate(-away / (dpr * u), 0);
    vg.fillStyle = '#fff';
    vg.strokeStyle = '#fff';
    vg.lineCap = 'round';
    vg.lineJoin = 'round';
    for (let pass = 0; pass < 2; pass++) {
      vg.beginPath();
      vg.roundRect(dock.x - 10, dock.y - m.comb - 8, dock.w + 20, dock.h + m.comb + 60, 12);
      vg.fill();
      vg.lineWidth = 30;
      vg.beginPath();
      vg.moveTo(tail[0][0], tail[0][1]);
      for (let i = 1; i < tail.length; i++) vg.lineTo(tail[i][0], tail[i][1]);
      vg.stroke();
    }
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(veil, 0, 0);

    eg.drawImage(lay, patch.x * dpr, patch.y * dpr);
  }

  // ---------- Signals ----------

  function pickRoute(rail, from, rand) {
    const others = rail.terminals.filter((p) => p.block !== from.block);
    for (let tries = 0; tries < 6 && others.length; tries++) {
      const r = route(rail, from, others[Math.floor(rand() * others.length)]);
      if (r && r.length > 1) return r;
    }
    return null;
  }

  /** Sends a feeder on its way: from its project's own Java pad (any pad, for the wide finger) to its finger. */
  function feed(sig) {
    const rail = view.board.docked;
    const own = sig.finger.block && sig.finger.block.pads.find((p) => p.rail === rail);
    const from = own || rail.terminals[Math.floor(sig.rand() * rail.terminals.length)];
    sig.r = route(rail, from, sig.finger);
    sig.s = 0;
  }

  function seedSignals() {
    const rand = rng(41);
    const { board } = view;
    signals = [];
    feeders = [];
    for (const rail of board.rails) {
      if (rail.blocks.size < 2) continue;
      const count = clamp(Math.round(rail.length / 250), 3, 14);
      for (let i = 0; i < count; i++) {
        const from = rail.terminals[Math.floor(rand() * rail.terminals.length)];
        const r = pickRoute(rail, from, rand);
        if (!r) continue;
        signals.push({ rail, r, s: rand() * r.length, speed: 150 + rand() * 90, wait: 0, rand, finger: null });
      }
    }
    // The block the lens rests on always has traffic: a signal leaves each of its connected pads, close
    // enough to be in view while the lens stands over it.
    const main = board.blocks.find((b) => b.main);
    let nth = 0;
    for (const pad of main ? main.pads : []) {
      const r = pad.rail && pickRoute(pad.rail, pad, rand);
      if (!r) continue;
      signals.push({ rail: pad.rail, r, s: Math.min(r.length * 0.9, 22 + 31 * (nth++ % 5)), speed: 150 + rand() * 90, wait: 0, rand, finger: null });
    }
    // One feeder per finger keeps light arriving at the connector. A few start close to it, so the
    // connector is never without traffic, not even in a still frame.
    board.fingers.forEach((finger, i) => {
      const sig = { rail: board.docked, r: null, s: 0, speed: 170 + rand() * 80, wait: 0, rand, finger };
      feed(sig);
      if (!sig.r) return;
      const near = [5, 1, 9].indexOf(i);
      sig.s = near < 0 ? rand() * sig.r.length : Math.max(0, sig.r.length - 28 - 40 * near);
      signals.push(sig);
      feeders.push(sig);
    });
  }

  function stepSignals(dt, now) {
    for (const sig of signals) {
      if (sig.wait > 0) {
        sig.wait -= dt;
        continue;
      }
      sig.s += sig.speed * dt;
      if (sig.s < sig.r.length) continue;
      if (sig.finger) {
        // Arrived at the connector: the finger lights up, and after a pause the next one sets out.
        sig.finger.pulse = now;
        feed(sig);
        sig.wait = 0.8 + sig.rand() * 5.5;
        continue;
      }
      // Arrived at a pad: it lights up, and after a short rest the signal leaves for another block.
      const pad = sig.r.to;
      pad.pulse = now;
      const next = pickRoute(sig.rail, pad, sig.rand);
      if (next) sig.r = next;
      sig.s = 0;
      sig.wait = 0.25 + sig.rand() * 1.3;
    }
  }

  // ---------- Lens and pointer ----------

  const cursor = document.createElement('div');
  cursor.className = 'cursor';
  cursor.setAttribute('aria-hidden', 'true');
  stage.append(cursor);

  function restPoint(time) {
    const { sheet } = view;
    const still = stillQuery.matches;
    const dx = still ? 0 : Math.cos(time * 0.42) * sheet.drift[0];
    const dy = still ? 0 : Math.sin(time * 0.31 + 0.6) * sheet.drift[1];
    return [toScreenX(sheet.rest[0] + dx), toScreenY(sheet.rest[1] + dy)];
  }

  /** The block under a point of the stage, seen through the lens. */
  function blockAt(px, py) {
    if (Math.hypot(px - lens.x, py - lens.y) > lens.r) return null;
    const qx = lens.x + (px - lens.x) / MAGNIFY;
    const qy = lens.y + (py - lens.y) / MAGNIFY;
    const bx = (qx - view.ox) / view.u;
    const by = (qy - view.oy) / view.u;
    for (const b of view.board.blocks) {
      if (bx >= b.x - 4 && bx <= b.x + b.w + 4 && by >= b.y - 4 && by <= b.y + b.h + 4) return b;
    }
    return null;
  }

  function update(dt, now) {
    const base = (view.sheet.lens * view.u) / 2;
    const { dock } = view.board;

    // The pointer is kept in window coordinates, so it stays right while the page scrolls under it.
    const box = stage.getBoundingClientRect();
    pointer.x = pointer.cx - box.left;
    pointer.y = pointer.cy - box.top;
    scrolled = clamp(-box.top / view.h);

    let tx;
    let ty;
    let follow;
    if (pointer.active) {
      tx = pointer.x;
      ty = pointer.y;
      follow = 0.07;
    } else if (focused) {
      tx = toScreenX(focused.cx);
      ty = toScreenY(focused.cy);
      follow = 0.22;
    } else {
      [tx, ty] = restPoint(now);
      follow = 0.5;
    }

    // As the page is scrolled away and the pointer rests, the lens glides down to the connector, where
    // the strands begin, and stands a little above it.
    const resting = now - pointer.movedAt > 0.6;
    const lead = resting ? smooth(0.015, 0.3, scrolled) : 0;
    lens.glide += (lead - lens.glide) * (stillQuery.matches ? 1 : Math.min(1, dt * 3.2));
    if (lens.glide > 0.002) {
      const dx = toScreenX(dock.x + dock.w / 2);
      const dy = toScreenY(dock.y) - 0.55 * base;
      tx += (dx - tx) * lens.glide;
      ty += (dy - ty) * lens.glide;
      follow = Math.max(follow, 0.16);
    }

    if (!lens.placed) {
      lens.x = tx;
      lens.y = ty;
      lens.placed = true;
    }
    // The lens closes most of the gap to the pointer within a tenth of a second, and glides the rest.
    const k = stillQuery.matches ? 1 : 1 - Math.exp(-dt / follow);
    const nx = lens.x + (tx - lens.x) * k;
    const ny = lens.y + (ty - lens.y) * k;
    if (dt > 0) {
      lens.vx += ((nx - lens.x) / dt - lens.vx) * Math.min(1, dt * 10);
      lens.vy += ((ny - lens.y) / dt - lens.vy) * Math.min(1, dt * 10);
    }
    lens.x = nx;
    lens.y = ny;

    // Pressing widens the lens on a spring, so it swells and settles instead of snapping.
    const want = pointer.down ? 1 : 0;
    if (stillQuery.matches) {
      lens.press = want;
      lens.pressV = 0;
    } else {
      const steps = Math.max(1, Math.ceil(dt / 0.008));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        lens.pressV += (230 * (want - lens.press) - 21 * lens.pressV) * h;
        lens.press += lens.pressV * h;
      }
    }
    lens.r = base * lens.reveal * (1 + 0.4 * lens.press);

    hovered = pointer.active && pointer.fine ? blockAt(pointer.x, pointer.y) : null;
    const leadBlock = hovered || (pointer.active ? null : focused);
    const ease = Math.min(1, dt * 9);
    for (const b of view.board.blocks) b.glow += ((b === leadBlock ? 1 : 0) - b.glow) * ease;
    for (const rail of view.board.rails) rail.glow += ((leadBlock && leadBlock.rails.includes(rail) ? 1 : 0) - rail.glow) * ease;

    if (!stillQuery.matches) stepSignals(dt, now);
  }

  /** Copies part of a painted layer onto the lens canvas. Coordinates are CSS pixels on the stage. */
  function blit(g, layer, scale, shiftX, shiftY, x0, y0, x1, y1) {
    const sx0 = Math.max(0, (x0 - shiftX) * scale);
    const sy0 = Math.max(0, (y0 - shiftY) * scale);
    const sx1 = Math.min(layer.width, (x1 - shiftX) * scale);
    const sy1 = Math.min(layer.height, (y1 - shiftY) * scale);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    g.drawImage(layer, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 / scale + shiftX, sy0 / scale + shiftY, (sx1 - sx0) / scale, (sy1 - sy0) / scale);
  }

  const spot = [0, 0];

  /** One signal: a bright head with a short tail that follows the bends of the rail. */
  function drawSignal(g, sig, strength) {
    along(sig.r, sig.s, spot);
    const hx = spot[0];
    const hy = spot[1];
    const tail = 46;
    let px = hx;
    let py = hy;
    g.lineWidth = Math.max(1.2, sig.rail.width * 0.8);
    for (let i = 1; i <= 6; i++) {
      const s = sig.s - (tail * i) / 6;
      if (s < 0) break;
      along(sig.r, s, spot);
      g.strokeStyle = `rgba(255, 232, 170, ${0.62 * strength * (1 - (i - 0.5) / 6)})`;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(spot[0], spot[1]);
      g.stroke();
      px = spot[0];
      py = spot[1];
    }
    g.globalAlpha = strength;
    g.drawImage(glowSprite, hx - 12, hy - 12, 24, 24);
    g.fillStyle = '#FFF6DE';
    g.beginPath();
    g.arc(hx, hy, 1.5, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  }

  /** The connector's fingers: each one flashes as a signal lands on it, and glows with its project's block. */
  function drawFingers(g, now, strength) {
    for (const f of view.board.fingers) {
      const age = now - f.pulse;
      const flash = age >= 0 && age < 1.2 ? (1 - age / 1.2) ** 2 : 0;
      const level = Math.max(flash, f.block ? f.block.glow * 0.8 : 0) * strength;
      if (level < 0.01) continue;
      g.globalAlpha = level * 0.75;
      g.fillStyle = '#FFF3CF';
      fingerShape(g, f);
      g.fill();
      if (flash > 0.01) {
        const size = 14 + 20 * (age / 1.2);
        g.globalAlpha = flash * strength;
        g.drawImage(glowSprite, f.x - size / 2, f.y - size / 2, size, size);
      }
      g.globalAlpha = 1;
    }
  }

  /** Everything that moves inside the lens, drawn in board units. */
  function drawLive(g, now) {
    const { board } = view;
    const m = board.metrics;
    // The part of the board the lens can see, in board units, for skipping what is out of sight.
    const bx = (lens.x - view.ox) / view.u;
    const by = (lens.y - view.oy) / view.u;
    const reach = lens.r / view.u + 50;
    const seen = (x, y) => Math.abs(x - bx) < reach && Math.abs(y - by) < reach;

    // A hovered block and the rails that leave it, brightened.
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const rail of board.rails) {
      if (rail.glow < 0.01) continue;
      g.strokeStyle = `rgba(243, 213, 138, ${0.16 * rail.glow})`;
      g.lineWidth = rail.width + 6;
      g.stroke(rail.outline);
      g.strokeStyle = `rgba(250, 226, 160, ${rail.glow})`;
      g.lineWidth = rail.width + 0.4;
      g.stroke(rail.outline);
    }
    for (const b of board.blocks) {
      if (b.glow < 0.01) continue;
      g.fillStyle = `rgba(243, 213, 138, ${0.075 * b.glow})`;
      g.fill(b.outline);
      g.strokeStyle = `rgba(247, 222, 150, ${b.glow})`;
      g.lineWidth = 1.7;
      g.stroke(b.outline);
    }

    g.globalCompositeOperation = 'lighter';
    for (const sig of signals) {
      if (sig.wait > 0) continue;
      along(sig.r, sig.s, spot);
      if (seen(spot[0], spot[1])) drawSignal(g, sig, 1);
    }

    // Pads glow as a signal arrives, then fade.
    for (const pad of board.pads) {
      const age = now - pad.pulse;
      if (age < 0 || age > 1.1 || !seen(pad.x, pad.y)) continue;
      const t = age / 1.1;
      const fade = (1 - t) * (1 - t);
      const size = 16 + 22 * t;
      g.globalAlpha = fade;
      g.drawImage(glowSprite, pad.x - size / 2, pad.y - size / 2, size, size);
      g.fillStyle = '#FFF3CF';
      g.beginPath();
      g.arc(pad.x, pad.y, m.pad, 0, TAU);
      g.fill();
      g.globalAlpha = fade * 0.8;
      g.strokeStyle = '#F3D58A';
      g.lineWidth = 0.8;
      g.beginPath();
      g.arc(pad.x, pad.y, m.pad + 2 + 9 * t, 0, TAU);
      g.stroke();
      g.globalAlpha = 1;
    }
    drawFingers(g, now, 1);
    g.globalCompositeOperation = 'source-over';
  }

  /** What moves in the always-lit area around the connector, outside the lens: arriving signals and the fingers. */
  function drawPatchLive(g, now) {
    if (patch.w <= 0) return;
    g.save();
    g.beginPath();
    g.rect(patch.x, patch.y, patch.w, patch.h);
    if (lens.r > 0.5) {
      g.moveTo(lens.x + lens.r, lens.y);
      g.arc(lens.x, lens.y, lens.r, 0, TAU);
    }
    g.clip('evenodd');
    g.translate(view.ox, view.oy);
    g.scale(view.u, view.u);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.globalCompositeOperation = 'lighter';
    for (const sig of feeders) {
      if (sig.wait > 0) continue;
      // A signal comes into view as it nears the connector, the way the lit area itself fades in.
      const left = sig.r.length - sig.s;
      const strength = 0.9 * (1 - smooth(110, 175, left));
      if (strength > 0.01) drawSignal(g, sig, strength);
    }
    drawFingers(g, now, 0.9);
    g.restore();
  }

  function draw(now) {
    const { dpr, w, h } = view;
    const g = lg;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (dirty.w) g.clearRect(dirty.x, dirty.y, dirty.w, dirty.h);
    if (patch.w > 0) g.clearRect(patch.x, patch.y, patch.w, patch.h);
    dirty.w = 0;

    const R = lens.r;
    const open = R >= 0.5 && gold;
    const cx = lens.x;
    const cy = lens.y;
    const outer = R + Math.max(46, R * 0.5);

    if (open) {
      // Light leaking out around the lens catches the emboss next to it.
      g.save();
      g.beginPath();
      g.rect(cx - outer, cy - outer, outer * 2, outer * 2);
      g.clip();
      g.globalAlpha = 0.46;
      blit(g, lit, 1, 0, 0, cx - outer, cy - outer, cx + outer, cy + outer);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'destination-in';
      const leak = g.createRadialGradient(cx, cy, R, cx, cy, outer);
      leak.addColorStop(0, 'rgba(0, 0, 0, 1)');
      leak.addColorStop(0.35, 'rgba(0, 0, 0, 0.42)');
      leak.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = leak;
      g.fillRect(cx - outer, cy - outer, outer * 2, outer * 2);
      g.restore();
    }

    drawPatchLive(g, now);
    if (!open) return;

    // Inside the lens: the gold board, slightly larger than life, on a ground lit from above-left.
    g.save();
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.clip();
    g.clearRect(cx - R - 1, cy - R - 1, R * 2 + 2, R * 2 + 2);
    // A point q of the flat board shows at q * MAGNIFY + shift. The shift is snapped to whole device
    // pixels so the line work and lettering stay crisp while the lens moves.
    const shiftX = Math.round(cx * (1 - MAGNIFY) * dpr) / dpr;
    const shiftY = Math.round(cy * (1 - MAGNIFY) * dpr) / dpr;
    blit(g, gold, dpr, shiftX, shiftY, cx - R, cy - R, cx + R, cy + R);

    // A sheen that sits above-left and leans against the direction of travel, as on brushed metal.
    const lean = 0.00022;
    const sx = cx - R * 0.3 - clamp(lens.vx * lean, -0.25, 0.25) * R;
    const sy = cy - R * 0.36 - clamp(lens.vy * lean, -0.25, 0.25) * R;
    g.globalCompositeOperation = 'source-atop';
    const sheen = g.createRadialGradient(sx, sy, 0, sx, sy, R * 1.15);
    sheen.addColorStop(0, 'rgba(255, 238, 186, 0.5)');
    sheen.addColorStop(0.4, 'rgba(250, 222, 150, 0.2)');
    sheen.addColorStop(1, 'rgba(184, 145, 63, 0)');
    g.fillStyle = sheen;
    g.fillRect(cx - R, cy - R, R * 2, R * 2);

    g.globalCompositeOperation = 'destination-over';
    const ground = g.createRadialGradient(sx, sy, 0, cx, cy, R);
    ground.addColorStop(0, '#241C0E');
    ground.addColorStop(0.5, '#120E08');
    ground.addColorStop(1, '#070706');
    g.fillStyle = ground;
    g.fillRect(cx - R, cy - R, R * 2, R * 2);
    g.globalCompositeOperation = 'source-over';

    g.save();
    g.translate(shiftX, shiftY);
    g.scale(MAGNIFY, MAGNIFY);
    g.translate(view.ox, view.oy);
    g.scale(view.u, view.u);
    drawLive(g, now);
    g.restore();

    // The rim of the porthole throws a soft shadow inwards.
    const shade = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R);
    shade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(0.75, 'rgba(0, 0, 0, 0.16)');
    shade.addColorStop(0.94, 'rgba(0, 0, 0, 0.55)');
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.9)');
    g.fillStyle = shade;
    g.fillRect(cx - R, cy - R, R * 2, R * 2);
    // A thin catch of light on the glass, just inside the upper-left rim.
    g.strokeStyle = 'rgba(255, 240, 200, 0.11)';
    g.lineWidth = Math.max(2, R * 0.014);
    g.lineCap = 'round';
    g.beginPath();
    g.arc(cx, cy, Math.max(0.1, R - Math.max(6, R * 0.04)), Math.PI * 1.1, Math.PI * 1.4);
    g.stroke();
    g.restore();

    // The ring: brushed gold, brighter where the light meets it, with a faint second ring outside.
    const ring = g.createLinearGradient(cx - R * 0.7, cy - R * 0.7, cx + R * 0.7, cy + R * 0.7);
    ring.addColorStop(0, '#F3D58A');
    ring.addColorStop(0.3, '#C9A24B');
    ring.addColorStop(0.62, '#7F632A');
    ring.addColorStop(0.86, '#D9B45B');
    ring.addColorStop(1, '#B8913F');
    g.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    g.lineWidth = 3.5;
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.stroke();
    g.strokeStyle = ring;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.stroke();
    g.globalAlpha = 0.3;
    g.lineWidth = 0.75;
    g.beginPath();
    g.arc(cx, cy, R + 7, 0, TAU);
    g.stroke();
    // Four short ticks on the outer ring, like the marks on a loupe.
    g.globalAlpha = 0.75;
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      g.moveTo(cx + Math.cos(a) * (R + 4), cy + Math.sin(a) * (R + 4));
      g.lineTo(cx + Math.cos(a) * (R + 12), cy + Math.sin(a) * (R + 12));
    }
    g.stroke();
    g.globalAlpha = 1;

    const pad = 4;
    dirty.x = Math.max(0, Math.floor(cx - outer - pad));
    dirty.y = Math.max(0, Math.floor(cy - outer - pad));
    dirty.w = Math.min(w, Math.ceil(cx + outer + pad)) - dirty.x;
    dirty.h = Math.min(h, Math.ceil(cy + outer + pad)) - dirty.y;
  }

  // ---------- Portrait: lit from wherever the lens is ----------

  const figure = { renderer: null, scene: null, camera: null, model: null, box: null, light: [-0.9, 0.3], near: 0, shown: [9, 9, 9], settled: false };

  async function startFigure() {
    const photo = figureEl.querySelector('.figure__photo');
    const litCanvas = figureEl.querySelector('.figure__lit');
    try {
      await photo.decode();
    } catch {
      // An undecodable photo leaves the page as it is: type and board still stand on their own.
    }
    // The same picture, already loaded, masks the shadow that falls on him.
    try {
      const copy = await (await fetch(photo.currentSrc || photo.src)).blob();
      figureEl.style.setProperty('--photo-mask', `url("${URL.createObjectURL(copy)}")`);
      figureEl.classList.add('has-mask');
    } catch {
      // Without the mask the shadow is left off; the toned photo stands on its own.
    }
    photo.classList.add('is-loaded');
    figureEl.classList.add('is-loaded');
    if (!photo.naturalWidth) {
      figure.settled = true;
      return;
    }
    try {
      const probe = document.createElement('canvas');
      if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no webgl');
      const [THREE, { createFigure }] = await Promise.all([import('../../js/three.js'), import('../../js/figure.js')]);
      const renderer = new THREE.WebGLRenderer({ canvas: litCanvas, alpha: true, antialias: false, premultipliedAlpha: true });
      renderer.setClearColor(0x000000, 0);
      const model = createFigure(photo);
      // A dark room: the fill is low, the key is soft, and the lower body sinks into shadow.
      model.material.uniforms.uFill.value = 0.34;
      model.material.uniforms.uKey.value = 0.5;
      model.material.uniforms.uRim.value = 0.4;
      model.material.uniforms.uFade.value = 0.24;
      // The figure fills its own small canvas edge to edge.
      model.mesh.scale.set(2, 2, 1);
      model.mesh.position.set(0, 0, 0);
      const scene = new THREE.Scene();
      scene.add(model.mesh);
      Object.assign(figure, { renderer, scene, model, camera: new THREE.Camera() });
      sizeFigure();
      lightFigure(1);
      figureEl.classList.add('is-lit');
    } catch {
      // No WebGL or no network for the library: the toned-down photo stays, which is a complete picture.
    }
    figure.settled = true;
  }

  function sizeFigure() {
    if (!figure.renderer) return;
    const box = figureEl.getBoundingClientRect();
    const sb = stage.getBoundingClientRect();
    figure.box = { left: box.left - sb.left, top: box.top - sb.top, width: box.width, height: box.height };
    figure.renderer.setPixelRatio(view.dpr);
    figure.renderer.setSize(Math.round(box.width), Math.round(box.height), false);
    figure.shown[0] = 9;
  }

  /** Turns the light on the portrait towards the lens and brightens his edge as the lens comes close. */
  function lightFigure(blend) {
    if (!figure.model || !figure.box || !figure.box.width) return;
    const box = figure.box;
    const fx = box.left + box.width * 0.5;
    const fy = box.top + box.height * 0.34;
    // A steady pull from the upper left keeps the light from flipping when the lens passes behind him.
    let dx = (lens.x - fx) / box.width - 0.45;
    let dy = -(lens.y - fy) / box.width + 0.25;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const dist = Math.hypot(lens.x - fx, lens.y - fy) / box.height;
    const near = 1 - smooth(0.25, 1.1, dist);
    figure.light[0] += (dx - figure.light[0]) * blend;
    figure.light[1] += (dy - figure.light[1]) * blend;
    figure.near += (near - figure.near) * blend;
    const [lx, ly] = figure.light;
    if (Math.abs(lx - figure.shown[0]) + Math.abs(ly - figure.shown[1]) + Math.abs(figure.near - figure.shown[2]) < 0.002) return;
    figure.shown = [lx, ly, figure.near];
    const uniforms = figure.model.material.uniforms;
    uniforms.uLight.value.set(lx, ly);
    uniforms.uRim.value = 0.3 + 0.55 * figure.near;
    uniforms.uKey.value = 0.44 + 0.16 * figure.near;
    figure.renderer.render(figure.scene, figure.camera);
  }

  // ---------- Loop ----------

  let frame = 0;
  let last = 0;
  let introFrom = -1;
  let drawnOnce = false;
  let painted = false;
  let isReady = false;
  let inView = true;
  let running = false;

  function showCursor() {
    if (!pointer.fine) return;
    cursor.style.transform = `translate3d(${pointer.x}px, ${pointer.y}px, 0)`;
    cursor.classList.toggle('is-on', pointer.active && !pointer.overText);
    cursor.classList.toggle('is-link', Boolean(hovered));
  }

  function tick(time) {
    frame = requestAnimationFrame(tick);
    if (!painted) return;
    const now = time / 1000;
    const dt = last ? Math.min(0.05, now - last) : 0;
    last = now;
    clock += dt;

    // The lens opens once, after the board has been painted.
    if (stillQuery.matches) lens.reveal = 1;
    else if (lens.reveal < 1) {
      if (introFrom < 0) introFrom = clock;
      const t = clamp((clock - introFrom - 0.25) / 1.15);
      lens.reveal = 1 - (1 - t) ** 4;
    }

    update(dt, clock);
    draw(clock);
    lightFigure(Math.min(1, dt * 7));
    showCursor();

    // Ready: lens fully open, portrait settled, and that frame on screen.
    if (!isReady && lens.reveal >= 1 && figure.settled) {
      if (drawnOnce) {
        isReady = true;
        resolveReady();
      }
      drawnOnce = true;
    }
  }

  /** The loop runs only while the tab is showing and at least a third of the stage is in view. */
  function run() {
    cancelAnimationFrame(frame);
    last = 0;
    running = !document.hidden && inView;
    if (running) frame = requestAnimationFrame(tick);
  }

  /** One complete resting frame, for when the loop is not running. */
  function stillFrame() {
    lens.reveal = 1;
    update(0, clock);
    draw(clock);
    lightFigure(1);
  }

  // ---------- Input ----------

  const insideStage = (e) => {
    const box = stage.getBoundingClientRect();
    return e.clientX >= box.left && e.clientX < box.right && e.clientY >= box.top && e.clientY < box.bottom;
  };
  const onStage = (e) => {
    const box = stage.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };

  // A finger scrolls the page, as anywhere else. It takes hold of the lens only on purpose: by moving
  // mostly sideways, or by resting on the screen for a moment.
  let touch = null;

  function hold() {
    if (!touch) return;
    touch.on = true;
    pointer.fine = false;
    pointer.active = true;
    pointer.down = true;
    pointer.cx = touch.x;
    pointer.cy = touch.y;
    pointer.movedAt = clock;
    clearTimeout(pointer.idle);
    stage.classList.remove('lens-on');
  }

  function letGo(after) {
    if (!touch) return;
    clearTimeout(touch.timer);
    if (touch.on) {
      pointer.down = false;
      clearTimeout(pointer.idle);
      pointer.idle = setTimeout(() => { pointer.active = false; }, after);
    }
    touch = null;
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      if (!touch || e.pointerId !== touch.id) return;
      const dx = e.clientX - touch.x0;
      const dy = e.clientY - touch.y0;
      touch.x = e.clientX;
      touch.y = e.clientY;
      if (!touch.on) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.3) hold();
        else if (Math.abs(dy) > 10) letGo(0);
        return;
      }
      pointer.cx = e.clientX;
      pointer.cy = e.clientY;
      pointer.movedAt = clock;
      return;
    }
    pointer.cx = e.clientX;
    pointer.cy = e.clientY;
    pointer.movedAt = clock;
    pointer.fine = true;
    pointer.active = insideStage(e);
    if (!pointer.active) pointer.down = false;
    pointer.overText = Boolean(e.target.closest && e.target.closest('a, button, .role, .name, .lede, .caption'));
    stage.classList.toggle('lens-on', pointer.active);
  }, { passive: true });

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('a')) return;
    // A press opens a block only if that block was already under the lens when the press began, so a
    // finger can move the lens somewhere new without leaving the page.
    pointer.armed = blockAt(...onStage(e));
    if (e.pointerType === 'touch') {
      letGo(0);
      touch = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, timer: setTimeout(hold, 180) };
      return;
    }
    pointer.cx = e.clientX;
    pointer.cy = e.clientY;
    pointer.fine = true;
    pointer.active = true;
    pointer.down = true;
  }, { passive: true });

  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') letGo(1400);
    else pointer.down = false;
  }, { passive: true });
  // The browser took the touch over to scroll the page: the lens goes home at once.
  window.addEventListener('pointercancel', (e) => {
    if (e.pointerType === 'touch') letGo(0);
    else pointer.down = false;
  }, { passive: true });

  // The mouse left the window: let the lens go home and give the arrow back.
  document.documentElement.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    pointer.active = false;
    pointer.down = false;
    stage.classList.remove('lens-on');
  });
  window.addEventListener('blur', () => { pointer.down = false; });

  stage.addEventListener('click', (e) => {
    if (e.target.closest('a') || !window.getSelection().isCollapsed) return;
    const block = blockAt(...onStage(e));
    if (block && block === pointer.armed) window.location.hash = block.id;
  });

  // Keyboard: focusing a project's link carries the lens to its block.
  for (const link of stage.querySelectorAll('.projects a')) {
    link.addEventListener('focus', () => { focused = view.board.byId.get(link.dataset.block) || null; });
    link.addEventListener('blur', () => { focused = null; });
  }

  // ---------- Start ----------

  function layout() {
    measure();
    paintStatic();
    painted = true;
    sizeFigure();
    lens.placed = pointer.active;
    if (!running) stillFrame();
  }

  let resizeTimer = 0;
  new ResizeObserver(() => {
    if (!painted) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (stage.clientWidth !== view.w || stage.clientHeight !== view.h) layout();
    }, 120);
  }).observe(stage);

  // A window dragged to a screen with a different pixel density keeps its size but needs repainting.
  function watchDensity() {
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => {
      if (painted) layout();
      watchDensity();
    }, { once: true });
  }
  watchDensity();

  document.addEventListener('visibilitychange', run);
  stillQuery.addEventListener('change', () => { lens.placed = false; });
  new IntersectionObserver(([entry]) => {
    const now = entry.intersectionRatio >= 0.33;
    if (now === inView) return;
    inView = now;
    run();
  }, { threshold: [0, 0.33, 0.34] }).observe(stage);

  async function start() {
    // The lettering on the board needs its typeface before the board is painted; the page text does not wait.
    const fonts = Promise.all([
      document.fonts.load('500 12px "IBM Plex Mono"'),
      document.fonts.load('680 100px "Archivo"'),
    ]).catch(() => {});
    const waited = await Promise.race([fonts.then(() => true), new Promise((done) => setTimeout(done, 2500, false))]);
    const box = stage.getBoundingClientRect();
    inView = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0) >= box.height * 0.33;
    running = !document.hidden && inView;
    layout();
    stage.classList.add('is-drawn');
    if (!waited) fonts.then(() => { if (painted) layout(); });
    run();
    // Out of view or in a hidden tab the loop does not run, so the resting frame drawn above is the first frame.
    if (!running) {
      const settle = () => {
        if (!figure.settled) return setTimeout(settle, 60);
        stillFrame();
        isReady = true;
        return resolveReady();
      };
      settle();
    }
  }

  startFigure();
  start().catch((error) => {
    resolveReady();
    throw error;
  });
  // Whatever happens, the page is not kept waiting for the home screen.
  setTimeout(resolveReady, 7000);

  return { ready };
}
