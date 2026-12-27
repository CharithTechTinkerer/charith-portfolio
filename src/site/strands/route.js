// Where the strands lie at rest, in document pixels, from the measured anchors of the page.
//
// Each strand follows a guide and winds around it like one fibre of a twisted rope seen from the
// side: it swings across the guide while its depth swings a quarter turn out of step, so at every
// crossing one strand is truly in front of the other. A project strand comes in two pieces: from
// the connector down the rope and out along its project's strip, and later back in along its row
// of the technology table and down the rope to the end.

import { clamp, lerp, ease, DEFS, CORE_INDEX, LEAD_INDEX } from './looks.js';

const TAU = Math.PI * 2;

/** Unit tangent of a polyline of [x, y, ...] rows at index i. */
function tangent(rows, i) {
  const a = rows[Math.max(0, i - 1)], b = rows[Math.min(rows.length - 1, i + 1)];
  const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

/**
 * Re-spaces a polyline of rows into points `step` apart along its length. Every column is
 * carried along, and each returned row gains the unit normal of the curve there.
 */
function respace(rows, step) {
  const m = rows.length;
  const acc = new Float64Array(m);
  for (let i = 1; i < m; i++) acc[i] = acc[i - 1] + Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]);
  const length = acc[m - 1];
  const n = Math.max(2, Math.round(length / step) + 1);
  const gap = length / (n - 1);
  const out = [];
  let k = 0;
  for (let j = 0; j < n; j++) {
    const s = gap * j;
    while (k < m - 2 && acc[k + 1] < s) k++;
    const span = acc[k + 1] - acc[k];
    const t = span > 0 ? clamp((s - acc[k]) / span) : 0;
    out.push(rows[k].map((v, c) => lerp(v, rows[k + 1][c], t)));
  }
  out.forEach((row, j) => {
    const [tx, ty] = tangent(out, j);
    row.push(-ty, tx);
  });
  return { stations: out, gap };
}

/** Adds a cubic bend to rows. `cols(t)` gives the other columns along it. */
function bend(rows, p0, c1, c2, p3, cols) {
  const n = 18;
  for (let k = 1; k <= n; k++) {
    const t = k / n, u = 1 - t;
    rows.push([
      u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p3[1],
      ...cols(t),
    ]);
  }
}

/**
 * Winds one piece of a strand around its guide. Rows are [x, y, swing, free, limit]: the guide
 * point, how far the strand swings off it there, how far it has come free of the rope (0..1) and
 * how many pixels the pointer may move it there.
 */
function wind(rows, def, o) {
  const { stations, gap } = respace(rows, o.step);
  const n = stations.length;
  const piece = {
    strand: def.index,
    n,
    rx: new Float32Array(n), ry: new Float32Array(n), z: new Float32Array(n),
    // The guide's own height never runs backwards, which makes finding the part on screen quick.
    gy: new Float32Array(n),
    limit: new Float32Array(n),
    // Distance along the piece, counted in pulse spacings.
    along: new Float32Array(n),
  };
  let theta = def.phase * TAU;
  for (let j = 0; j < n; j++) {
    const [x, y, swing, free, limit, nx, ny] = stations[j];
    // The twist is tight inside the rope and slackens as the strand comes free.
    theta += (TAU * gap) / (lerp(o.pitch, o.pitch * 4, free) * def.rate);
    const amp = swing * def.radius;
    const off = amp * Math.cos(theta);
    piece.rx[j] = x + nx * off;
    piece.ry[j] = y + ny * off;
    piece.gy[j] = y;
    piece.limit[j] = limit;
    piece.along[j] = (j * gap) / o.cellPx(def);
    // While it still swings, depth follows the turn (a wider turn reaches further forward and
    // back); once the strand runs straight it settles on its own layer.
    const wound = ease(amp / (o.tight * 0.7));
    piece.z[j] = Math.sin(theta) * wound * (0.55 + 0.45 * def.radius) + def.depth * (1 - wound);
  }
  return piece;
}

/**
 * Builds every piece of every strand from the measured anchors.
 *
 * `m` holds, in document pixels: `width` of the page, `start` { left, width, bottom } of the
 * connector, `end` { x, y } at the Send button, `strips` and `lanes` by strand id as { y, left,
 * right }, `burst` { left, top, right, bottom } and `gutter`, the x where text begins.
 */
export function buildRoute(m, o) {
  const X = m.start.left;
  const { tight } = o;
  const edge = (right) => Math.max(right, m.width) + 40;
  // Bends stay in the empty lane between the rope and the text.
  const room = Math.max(14, m.gutter - X);
  const turn = clamp(room * 0.94, 14, 64);
  const ROPE = 10, STRIP = 8, LANE = 6;

  const pieces = [];
  const marks = [];

  /** From the connector's bottom edge straight down, then gathering into the rope. */
  const gather = (def) => {
    const x0 = m.start.left + ((def.index + 0.5) * m.start.width) / DEFS.length;
    const y0 = m.start.bottom;
    const rows = [[x0, y0 - 30, 0, 1, ROPE], [x0, y0, 0, 1, ROPE]];
    for (let k = 1; k <= 24; k++) {
      const t = k / 24;
      rows.push([lerp(x0, X, ease(t)), y0 + o.gather * t, tight * ease((t - 0.3) / 0.7), 1 - ease(t), ROPE]);
    }
    return rows;
  };
  const ropeTop = m.start.bottom + o.gather;

  /**
   * Out of the rope in a quarter turn and level to the right. A strand that ends at something
   * fixed is `held` there: the pointer moves it less and less over its last stretch.
   */
  const leave = (rows, y, to, limit, held) => {
    const from = Math.max(y - turn, ropeTop + 4);
    rows.push([X, from, tight, 0, ROPE]);
    bend(rows, [X, from], [X, lerp(from, y, 0.56)], [X + turn * 0.44, y], [X + turn, y],
      (t) => [tight * (1 - ease(t)), ease(t), lerp(ROPE, limit, t)]);
    if (held && to - X - turn > 70) rows.push([to - 70, y, 0, 1, limit]);
    rows.push([to, y, 0, 1, held ? 0 : limit]);
  };

  /** Down the rope to the level of the Send button, right, and into its left end. */
  const finish = (rows) => {
    if (!m.end) return;
    const { x: ex, y: ey } = m.end;
    const r = clamp(ex - X, 8, turn);
    const run = Math.max(0, ex - X - r);
    // The strands close in on one another over the last stretch, so the rope ends in a point,
    // and the pointer lets go of them there.
    const close = (left) => ease(left / 56);
    rows.push([X, ey - r, tight, 0, ROPE]);
    bend(rows, [X, ey - r], [X, ey - r * 0.44], [X + r * 0.44, ey], [X + r, ey], (t) => {
      const c = close(run + (1 - t) * r * 1.5);
      return [tight * c, 0, ROPE * c];
    });
    if (run > 56) rows.push([ex - 56, ey, tight, 0, ROPE]);
    if (run > 0) rows.push([ex, ey, 0, 0, 0]);
  };

  for (const def of DEFS) {
    if (def.index === CORE_INDEX) {
      const rows = gather(def);
      finish(rows);
      pieces.push(wind(rows, def, o));
      continue;
    }

    // Out: to the fan's splitter for PearlyQ, along its strip for every other project.
    const out = gather(def);
    const strip = m.strips[def.id];
    if (def.index === LEAD_INDEX && m.burst) {
      const y = (m.burst.top + m.burst.bottom) / 2;
      leave(out, y, lerp(m.burst.left, m.burst.right, 0.26), ROPE, true);
      marks.push({ strand: def.index, top: m.burst.top, bottom: m.burst.bottom });
    } else if (strip) {
      leave(out, strip.y, edge(strip.right), STRIP);
      marks.push({ strand: def.index, top: strip.y, bottom: strip.y });
    } else {
      finish(out);
    }
    pieces.push(wind(out, def, o));

    // Back: in from the right along its row, a bend down into the rope, and on to the end.
    const lane = m.lanes[def.id];
    if (lane && (strip || def.index === LEAD_INDEX)) {
      const back = [[edge(lane.right), lane.y, 0, 1, LANE], [lane.left, lane.y, 0, 1, LANE]];
      const drop = (lane.left - X) * 1.15;
      bend(back, [lane.left, lane.y], [lerp(lane.left, X, 0.56), lane.y], [X, lane.y + drop * 0.44], [X, lane.y + drop],
        (t) => [tight * ease(t), 1 - ease(t), lerp(LANE, ROPE, t)]);
      finish(back);
      pieces.push(wind(back, def, o));
      marks.push({ strand: def.index, top: lane.y, bottom: lane.y });
    }
  }

  let fan = null;
  if (m.burst) {
    const height = m.burst.bottom - m.burst.top;
    fan = {
      x: lerp(m.burst.left, m.burst.right, 0.26),
      y: (m.burst.top + m.burst.bottom) / 2,
      right: edge(m.burst.right),
      // The fibres end spread over 86% of the field's height.
      half: height * 0.43,
      top: m.burst.top,
      bottom: m.burst.bottom,
    };
  }

  return { pieces, marks, fan, end: m.end, top: m.start.bottom, ropeX: X };
}
