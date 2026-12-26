// Turns a hand-laid sheet from board-data.js into geometry, and paints it.
// The same geometry is painted twice: once in gold for the lens, once as a plain mask for the emboss.

import { FINGERS } from './board-data.js';

const MONO = '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace';
// How wide one letter of the board's typeface is, as a share of its size.
const ADVANCE = 0.6;
const key = (x, y) => `${Math.round(x * 2)}:${Math.round(y * 2)}`;

/** Follows the steps of one trace and returns its corner points, with the pads it starts and ends on. */
function follow(steps, padAt, cut, measured) {
  const pts = [];
  let k = cut;
  let cur = null;
  let from = null;
  let to = null;
  const push = (x, y) => {
    if (cur && cur.x === x && cur.y === y) return;
    cur = { x, y, k };
    pts.push(cur);
  };
  // Any point that is not straight ahead is reached with a vertical run first, then a horizontal one.
  const reach = (x, y) => {
    if (cur && cur.x !== x && cur.y !== y) push(cur.x, y);
    push(x, y);
  };
  for (const raw of steps) {
    const step = raw.replace(/\$(\w+)/, (_, name) => measured[name]);
    let m;
    if ((m = /^k([\d.]+)$/.exec(step))) k = +m[1];
    else if ((m = /^x(-?[\d.]+)$/.exec(step))) push(+m[1], cur.y);
    else if ((m = /^y(-?[\d.]+)$/.exec(step))) push(cur.x, +m[1]);
    else if ((m = /^d(-?[\d.]+),(-?[\d.]+)$/.exec(step))) push(cur.x + +m[1], cur.y + +m[2]);
    else if ((m = /^@(-?[\d.]+),(-?[\d.]+)$/.exec(step))) reach(+m[1], +m[2]);
    else {
      const pad = padAt(step);
      if (!cur) from = pad;
      else to = pad;
      reach(pad.x, pad.y);
    }
  }
  return { pts, from, to };
}

/** Cuts every right-angle corner at 45 degrees, never deeper than half of either run. */
function chamfer(pts) {
  const out = [[pts[0].x, pts[0].y]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const p = pts[i];
    const b = pts[i + 1];
    const ax = p.x - a.x;
    const ay = p.y - a.y;
    const bx = b.x - p.x;
    const by = b.y - p.y;
    const straightIn = ax === 0 || ay === 0;
    const straightOut = bx === 0 || by === 0;
    const square = straightIn && straightOut && ax * bx + ay * by === 0;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    const c = square ? Math.min(p.k, la / 2, lb / 2) : 0;
    if (c <= 0) {
      out.push([p.x, p.y]);
      continue;
    }
    out.push([p.x - (ax / la) * c, p.y - (ay / la) * c], [p.x + (bx / lb) * c, p.y + (by / lb) * c]);
  }
  const last = pts[pts.length - 1];
  out.push([last.x, last.y]);
  return out;
}

/** True when point q lies on the segment a-b (all in board units). */
function onSegment(a, b, q) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (!len2) return false;
  const t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / len2;
  if (t <= 0.001 || t >= 0.999) return false;
  const px = a[0] + dx * t - q[0];
  const py = a[1] + dy * t - q[1];
  return px * px + py * py < 0.05;
}

const lengthOf = (line) => {
  let l = 0;
  for (let i = 1; i < line.length; i++) l += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return l;
};

/**
 * Builds blocks, pads, rails, the connector, the graph signals travel on, and the outlines used for
 * painting. `dock` is the connector's rectangle in board units, measured from the page.
 */
export function buildBoard(sheet, dock) {
  const m = sheet.metrics;
  const blocks = [];
  const byId = new Map();
  const pads = [];

  for (const def of sheet.blocks) {
    // A block may override the sheet's measurements (the main block is set larger) and may print its
    // name on more than one line, which pushes its pads down by a line each time.
    const bm = { ...m, ...def.metrics };
    const titleLines = def.title || [def.name];
    const lineHeight = bm.title + 2;
    const titleY = def.y + bm.top - 19;
    bm.top += (titleLines.length - 1) * lineHeight;
    const rows = Math.max(def.left.length, def.right.length);
    const h = bm.top + (rows - 1) * bm.pitch + bm.bottom;
    const block = {
      ...def, h, m: bm, titleLines, titleY, lineHeight,
      cx: def.x + def.w / 2, cy: def.y + h / 2, pads: [], rails: [], glow: 0, finger: null,
    };
    const add = (label, row, side) => {
      if (!label) return;
      const pad = {
        block, label, side, row, rail: null, pulse: -10, bare: Boolean(def.bare && def.bare.includes(label)),
        x: side === 'L' ? def.x : def.x + def.w,
        y: def.y + bm.top + row * bm.pitch,
      };
      block.pads.push(pad);
      pads.push(pad);
    };
    def.left.forEach((label, row) => add(label, row, 'L'));
    def.right.forEach((label, row) => add(label, row, 'R'));
    block.outline = new Path2D();
    block.outline.roundRect(def.x, def.y, def.w, h, 5);
    blocks.push(block);
    byId.set(def.id, block);
  }

  // The connector: twelve fingers across the measured rectangle, one per project and a wide one for Java.
  const slot = dock.w / FINGERS.length;
  const fingers = FINGERS.map((id, i) => {
    const java = id === 'java';
    const finger = {
      id, java, block: byId.get(id) || null, sink: true, pulse: -10,
      x: dock.x + (i + 0.5) * slot, y: dock.y, w: slot * (java ? 0.88 : 0.46), h: dock.h,
    };
    if (finger.block) finger.block.finger = finger;
    return finger;
  });
  const wide = fingers.find((f) => f.java);
  const comb = dock.y - m.comb;
  const measured = { comb, java: wide.x, top: dock.y };

  const padAt = (ref) => {
    const slash = ref.indexOf('/');
    const block = byId.get(ref.slice(0, slash));
    const label = ref.slice(slash + 1);
    const pad = block && block.pads.find((p) => p.label === label);
    if (!pad) throw new Error(`No pad "${ref}" on the board`);
    return pad;
  };

  const rails = sheet.rails.map((def) => {
    const rail = { ...def, traces: [], dots: [], terminals: [], blocks: new Set(), glow: 0, tail: null };
    for (const steps of def.paths) {
      const { pts, from, to } = follow(steps, padAt, m.cut, measured);
      rail.traces.push({ line: chamfer(pts), from, to, fine: false });
      for (const pad of [from, to]) {
        if (!pad) continue;
        pad.rail = rail;
        rail.terminals.push(pad);
        rail.blocks.add(pad.block);
        if (!pad.block.rails.includes(rail)) pad.block.rails.push(rail);
      }
    }

    // The rail that ends in the connector: a fine bar just above the fingers, with a tooth down to
    // each thin one. Its first trace is the one that arrives at the wide finger.
    if (def.dock) {
      rail.tail = rail.traces[0].line;
      rail.traces.push({ line: fingers.map((f) => [f.x, comb]), from: null, to: null, fine: true });
      for (const f of fingers) {
        if (!f.java) rail.traces.push({ line: [[f.x, comb], [f.x, f.y]], from: null, to: null, fine: true });
      }
    }

    // Where a trace starts or ends on another trace, split that trace there and mark a solder dot.
    for (const t of rail.traces) {
      const ends = [];
      if (!t.from) ends.push(t.line[0]);
      if (!t.to) ends.push(t.line[t.line.length - 1]);
      for (const q of ends) {
        let joined = false;
        for (const other of rail.traces) {
          if (other === t) continue;
          for (let i = 0; i < other.line.length - 1; i++) {
            if (onSegment(other.line[i], other.line[i + 1], q)) {
              other.line.splice(i + 1, 0, [q[0], q[1]]);
              joined = true;
              break;
            }
          }
          if (!joined && other.line.some((p) => key(p[0], p[1]) === key(q[0], q[1]))) joined = true;
          if (joined) break;
        }
        if (joined && !t.fine) rail.dots.push(q);
      }
    }
    if (def.dock) rail.dots.push([wide.x, comb]);

    // The graph: every corner is a node, every run an edge.
    const nodes = new Map();
    const node = (p) => {
      const id = key(p[0], p[1]);
      if (!nodes.has(id)) nodes.set(id, { id, x: p[0], y: p[1], links: [] });
      return nodes.get(id);
    };
    for (const t of rail.traces) {
      for (let i = 0; i < t.line.length - 1; i++) {
        const a = node(t.line[i]);
        const b = node(t.line[i + 1]);
        a.links.push(b);
        b.links.push(a);
      }
    }
    rail.nodes = nodes;
    rail.routes = new Map();

    // Painted outlines, with a gap wherever the rail's name is printed on it. Fine traces get their own.
    const half = (def.name.length * m.railLabel * ADVANCE) / 2 + 4;
    rail.prints = (def.labels || []).map(([x, y]) => ({ x, y, upright: false, placed: false }));
    rail.outline = new Path2D();
    rail.fine = new Path2D();
    rail.casing = new Path2D();
    for (const t of rail.traces) {
      const into = t.fine ? rail.fine : rail.outline;
      for (let i = 0; i < t.line.length - 1; i++) {
        const a = t.line[i];
        const b = t.line[i + 1];
        const gaps = [];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (const print of t.fine ? [] : rail.prints) {
          // A name is printed only on a straight run with room to spare on both sides of it.
          if (print.placed || (a[0] !== b[0] && a[1] !== b[1]) || !onSegment(a, b, [print.x, print.y])) continue;
          const at = Math.hypot(print.x - a[0], print.y - a[1]);
          if (at - half < 2 || at + half > len - 2) continue;
          print.upright = a[0] === b[0];
          print.placed = true;
          gaps.push([(at - half) / len, (at + half) / len]);
        }
        gaps.sort((p, q) => p[0] - q[0]);
        let t0 = 0;
        const point = (s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
        for (const [g0, g1] of gaps) {
          into.moveTo(...point(t0));
          into.lineTo(...point(g0));
          t0 = g1;
        }
        into.moveTo(...point(t0));
        into.lineTo(...point(1));
      }
      // An unbroken outline as well: it is what clears space around the rail in the pours.
      rail.casing.moveTo(t.line[0][0], t.line[0][1]);
      for (let i = 1; i < t.line.length; i++) rail.casing.lineTo(t.line[i][0], t.line[i][1]);
    }
    rail.prints = rail.prints.filter((print) => print.placed);
    rail.length = rail.traces.reduce((sum, t) => sum + (t.fine ? 0 : lengthOf(t.line)), 0);
    return rail;
  });

  const docked = rails.find((rail) => rail.dock) || null;
  return { sheet, metrics: m, blocks, byId, pads, rails, fingers, dock, comb, docked };
}

/** The way along a rail from one point to another: points and running length. Found once, then kept. */
export function route(rail, from, to) {
  const id = `${key(from.x, from.y)}>${key(to.x, to.y)}`;
  if (rail.routes.has(id)) return rail.routes.get(id);
  const start = rail.nodes.get(key(from.x, from.y));
  const goal = rail.nodes.get(key(to.x, to.y));
  let found = null;
  if (start && goal) {
    const prev = new Map([[start, null]]);
    const queue = [start];
    while (queue.length) {
      const n = queue.shift();
      if (n === goal) break;
      for (const next of n.links) {
        if (!prev.has(next)) {
          prev.set(next, n);
          queue.push(next);
        }
      }
    }
    if (prev.has(goal)) {
      const pts = [];
      for (let n = goal; n; n = prev.get(n)) pts.unshift([n.x, n.y]);
      const at = [0];
      for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      found = { pts, at, length: at[at.length - 1], to };
    }
  }
  rail.routes.set(id, found);
  return found;
}

/** The point at distance s along a route, written into `out`. */
export function along(r, s, out) {
  const { pts, at } = r;
  if (s <= 0) { out[0] = pts[0][0]; out[1] = pts[0][1]; return out; }
  if (s >= r.length) { out[0] = pts[pts.length - 1][0]; out[1] = pts[pts.length - 1][1]; return out; }
  let i = 1;
  while (at[i] < s) i++;
  const f = (s - at[i - 1]) / (at[i] - at[i - 1]);
  out[0] = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f;
  out[1] = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f;
  return out;
}

/** The last `length` units of a line, as points, starting from its end. */
export function tailOf(line, length) {
  const out = [line[line.length - 1]];
  let left = length;
  for (let i = line.length - 1; i > 0 && left > 0; i--) {
    const a = line[i];
    const b = line[i - 1];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (seg <= left) out.push(b);
    else out.push([a[0] + ((b[0] - a[0]) * left) / seg, a[1] + ((b[1] - a[1]) * left) / seg]);
    left -= seg;
  }
  return out;
}

// ---------- Painting ----------

/** Gold for the lens; plain white with different strengths for the mask the emboss is pressed from. */
export const GOLD = {
  trace: '#B8913F', core: '#E2BE68', pad: '#E4C36D', padRing: '#8F7030',
  body: 'rgba(184, 145, 63, 0.085)', edge: '#C29A45', edgeMain: '#E0BC66',
  title: '#F1E9D2', label: '#CFC3A2', railName: '#EBCB7C', rule: 'rgba(184, 145, 63, 0.45)',
  hatch: 'rgba(184, 145, 63, 0.2)', pourEdge: 'rgba(184, 145, 63, 0.5)', dot: 'rgba(184, 145, 63, 0.4)',
  fine: 'rgba(201, 162, 75, 0.85)',
  finger: ['#E2BE68', '#B8913F', '#8F7030'], fingerWide: ['#FBE7AE', '#F3D58A', '#D9B45B'], fingerEdge: 'rgba(255, 244, 214, 0.75)',
};
export const MASK = {
  trace: 'rgba(255, 255, 255, 1)', core: null, pad: 'rgba(255, 255, 255, 1)', padRing: null,
  body: 'rgba(255, 255, 255, 0.10)', edge: 'rgba(255, 255, 255, 0.95)', edgeMain: 'rgba(255, 255, 255, 1)',
  title: 'rgba(255, 255, 255, 0.8)', label: 'rgba(255, 255, 255, 0.42)', railName: 'rgba(255, 255, 255, 0.6)', rule: 'rgba(255, 255, 255, 0.4)',
  hatch: 'rgba(255, 255, 255, 0.3)', pourEdge: 'rgba(255, 255, 255, 0.45)', dot: 'rgba(255, 255, 255, 0.4)',
  fine: 'rgba(255, 255, 255, 0.7)',
  finger: null, fingerWide: null, fingerEdge: null,
};

function setFont(g, size, spacing = 0) {
  g.font = `500 ${size}px ${MONO}`;
  if ('letterSpacing' in g) g.letterSpacing = `${spacing}px`;
}

/** Rubs out whatever is already painted under the next shapes, so they sit in clear space. */
function clearing(g, draw) {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  g.strokeStyle = '#000';
  draw();
  g.restore();
}

/** An eight-sided outline: a rectangle with its corners cut, the shape copper pours usually take. */
function octagon(g, x, y, w, h, c) {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w - c, y);
  g.lineTo(x + w, y + c);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x + c, y + h);
  g.lineTo(x, y + h - c);
  g.lineTo(x, y + c);
  g.closePath();
}

/** One finger of the connector: a bar with a slightly rounded top, running off the bottom edge. */
export function fingerShape(g, f) {
  g.beginPath();
  g.roundRect(f.x - f.w / 2, f.y, f.w, f.h + 4, [Math.min(1.6, f.w / 3), Math.min(1.6, f.w / 3), 0, 0]);
}

/**
 * Paints the whole board into `g`, which is already scaled to board units. `area` is the part of the
 * board that is in view, [x0, y0, x1, y1]; `extra` carries filler that only some windows have room for.
 * Order matters: ground first, then each layer clears the space it needs before it is drawn.
 */
export function paintBoard(g, board, ink, area, extra) {
  const { sheet, metrics: m, blocks, rails, pads, fingers, dock } = board;
  const fill = (name) => [...(sheet[name] || []), ...((extra && extra[name]) || [])];
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // Drill grid: a faint dot at every step across everything in view.
  g.fillStyle = ink.dot;
  const step = m.grid;
  for (let y = Math.floor(area[1] / step) * step + step / 2; y < area[3]; y += step) {
    for (let x = Math.floor(area[0] / step) * step + step / 2; x < area[2]; x += step) g.fillRect(x - 0.45, y - 0.45, 0.9, 0.9);
  }

  // Copper pours: hatched at 45 degrees inside an eight-sided outline.
  for (const [x, y, w, h] of fill('pours')) {
    g.save();
    clearing(g, () => { octagon(g, x, y, w, h, 7); g.fill(); });
    octagon(g, x, y, w, h, 7);
    g.clip();
    g.strokeStyle = ink.hatch;
    g.lineWidth = 0.7;
    g.beginPath();
    for (let d = -h; d < w; d += 5) {
      g.moveTo(x + d, y + h);
      g.lineTo(x + d + h, y);
    }
    g.stroke();
    g.restore();
    octagon(g, x, y, w, h, 7);
    g.strokeStyle = ink.pourEdge;
    g.lineWidth = 0.8;
    g.stroke();
  }

  // Small parts: two pads and a body outline.
  for (const [x, y, dir] of fill('parts')) {
    g.save();
    g.translate(x, y);
    if (dir === 'v') g.rotate(Math.PI / 2);
    clearing(g, () => g.fillRect(-9, -5, 18, 10));
    g.fillStyle = ink.fine;
    g.fillRect(-6.5, -2.5, 4, 5);
    g.fillRect(2.5, -2.5, 4, 5);
    g.strokeStyle = ink.rule;
    g.lineWidth = 0.6;
    g.strokeRect(-8, -4, 16, 8);
    g.restore();
  }

  for (const [x, y] of fill('testPoints')) {
    clearing(g, () => { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); });
    g.strokeStyle = ink.fine;
    g.lineWidth = 0.9;
    g.beginPath();
    g.arc(x, y, 3.2, 0, 7);
    g.stroke();
    g.fillStyle = ink.fine;
    g.beginPath();
    g.arc(x, y, 1, 0, 7);
    g.fill();
  }

  // Meanders: a trace folded back and forth between two small pads, the way length is added to a line.
  for (const [x, y, w, h, turns] of fill('meanders')) {
    const pitch = w / turns;
    const mid = y + h / 2;
    clearing(g, () => g.fillRect(x - 8, y - 5, w + 16, h + 10));
    g.strokeStyle = ink.fine;
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(x, mid);
    for (let i = 0; i < turns; i++) {
      const x0 = x + i * pitch;
      const edge = i % 2 === 0 ? y : y + h;
      g.arcTo(x0, edge, x0 + pitch, edge, pitch / 2);
      g.arcTo(x0 + pitch, edge, x0 + pitch, mid, pitch / 2);
    }
    g.lineTo(x + w, mid);
    g.stroke();
    g.fillStyle = ink.fine;
    for (const end of [x, x + w]) {
      g.beginPath();
      g.arc(end, mid, 2, 0, 7);
      g.fill();
    }
  }

  for (const [x, y] of fill('fiducials')) {
    clearing(g, () => { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); });
    g.strokeStyle = ink.rule;
    g.lineWidth = 0.6;
    g.beginPath();
    g.arc(x, y, 7.5, 0, 7);
    g.stroke();
    g.fillStyle = ink.fine;
    g.beginPath();
    g.arc(x, y, 2.6, 0, 7);
    g.fill();
  }

  for (const [x, y] of fill('holes')) {
    clearing(g, () => { g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill(); });
    g.strokeStyle = ink.fine;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(x, y, 9, 0, 7);
    g.stroke();
    g.lineWidth = 0.6;
    g.beginPath();
    g.arc(x, y, 5, 0, 7);
    g.stroke();
  }

  // Room for the blocks and the connector, then the short stubs of pads that no rail reaches.
  clearing(g, () => {
    for (const b of blocks) {
      g.beginPath();
      g.roundRect(b.x - 7, b.y - 7, b.w + 14, b.h + 14, 9);
      g.fill();
    }
    g.fillRect(dock.x - 8, dock.y - m.comb - 6, dock.w + 16, dock.h + m.comb + 12);
  });
  g.strokeStyle = ink.fine;
  g.lineWidth = 0.9;
  for (const pad of pads) {
    if (pad.rail || pad.bare) continue;
    const dir = pad.side === 'L' ? -1 : 1;
    const end = pad.x + dir * m.stub;
    clearing(g, () => { g.beginPath(); g.arc(end, pad.y, 4.4, 0, 7); g.fill(); });
    g.beginPath();
    g.moveTo(pad.x, pad.y);
    g.lineTo(end - dir * 2, pad.y);
    g.stroke();
    g.beginPath();
    g.arc(end, pad.y, 1.9, 0, 7);
    g.stroke();
  }

  // Rails. Each one first clears a channel, which also opens a neat gap in any rail it crosses.
  for (const rail of rails) {
    clearing(g, () => {
      g.lineWidth = rail.width + 6.5;
      g.stroke(rail.casing);
    });
    g.strokeStyle = ink.trace;
    g.lineWidth = 1.1;
    g.stroke(rail.fine);
    g.lineWidth = rail.width;
    g.stroke(rail.outline);
    if (ink.core) {
      g.strokeStyle = ink.core;
      g.lineWidth = rail.width * 0.5;
      g.stroke(rail.outline);
    }
    for (const [x, y] of rail.dots) {
      g.fillStyle = ink.core || ink.trace;
      g.beginPath();
      g.arc(x, y, rail.width * 0.5 + 1.5, 0, 7);
      g.fill();
    }
  }

  // Rail names, printed in the gaps left for them.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  setFont(g, m.railLabel, 0.4);
  g.fillStyle = ink.railName;
  for (const rail of rails) {
    for (const print of rail.prints) {
      g.save();
      g.translate(print.x, print.y);
      if (print.upright) g.rotate(-Math.PI / 2);
      g.fillText(rail.name, 0, 0.5);
      g.restore();
    }
  }

  // The connector's fingers: brushed gold, the Java finger wider and brighter than the rest.
  for (const f of fingers) {
    const tones = f.java ? ink.fingerWide : ink.finger;
    if (tones) {
      const tone = g.createLinearGradient(0, f.y, 0, f.y + f.h);
      tone.addColorStop(0, tones[0]);
      tone.addColorStop(0.22, tones[1]);
      tone.addColorStop(1, tones[2]);
      g.fillStyle = tone;
    } else g.fillStyle = ink.trace;
    fingerShape(g, f);
    g.fill();
    if (ink.fingerEdge) {
      g.fillStyle = ink.fingerEdge;
      g.fillRect(f.x - f.w / 2 + 0.8, f.y + 0.6, f.w - 1.6, 0.7);
    }
  }

  // Blocks: body, outline, title, pads and their labels.
  for (const b of blocks) {
    g.fillStyle = ink.body;
    g.fill(b.outline);
    g.strokeStyle = b.main ? ink.edgeMain : ink.edge;
    g.lineWidth = b.main ? 1.5 : 1.1;
    g.stroke(b.outline);
    if (b.main) {
      // The largest block carries a second outline, like the keep-out line around a main chip.
      g.strokeStyle = ink.rule;
      g.lineWidth = 0.7;
      g.beginPath();
      g.roundRect(b.x - 4.5, b.y - 4.5, b.w + 9, b.h + 9, 8);
      g.stroke();
    }

    // Title, a hairline under it, and the dot that marks pin one.
    const bm = b.m;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    setFont(g, bm.title, 0.3);
    g.fillStyle = ink.title;
    b.titleLines.forEach((line, i) => g.fillText(line, b.x + bm.inset, b.titleY + i * b.lineHeight));
    g.strokeStyle = ink.rule;
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(b.x + bm.inset, b.y + bm.top - 12.5);
    g.lineTo(b.x + b.w - bm.inset, b.y + bm.top - 12.5);
    g.stroke();
    g.fillStyle = ink.fine;
    g.beginPath();
    g.arc(b.x + b.w - bm.inset - 2, b.titleY - 3.5, 1.6, 0, 7);
    g.fill();

    setFont(g, bm.label, 0);
    g.textBaseline = 'middle';
    for (const pad of b.pads) {
      g.fillStyle = ink.label;
      g.textAlign = pad.side === 'L' ? 'left' : 'right';
      g.fillText(pad.label, pad.side === 'L' ? b.x + bm.inset : b.x + b.w - bm.inset, pad.y + 0.5);
    }
  }
  for (const pad of pads) {
    g.fillStyle = ink.pad;
    g.beginPath();
    g.arc(pad.x, pad.y, m.pad, 0, 7);
    g.fill();
    if (ink.padRing) {
      g.strokeStyle = ink.padRing;
      g.lineWidth = 0.7;
      g.stroke();
    }
    clearing(g, () => { g.beginPath(); g.arc(pad.x, pad.y, m.pad * 0.36, 0, 7); g.fill(); });
  }
}
