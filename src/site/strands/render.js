// WebGL drawing for the strands, in three parts.
//
// Ribbons: every strand is a ribbon wide enough for its glow; the fragment shader shapes the hot
// centre, the halo and the travelling pulses. The weave is settled per pixel, without sorting: a
// first pass draws every strand's depth into a height map, keeping the nearest strand at each
// pixel, and the light pass dims a strand wherever the map shows something clearly in front.
//
// Fibres: the 214 fibres of PearlyQ's fan are one mesh placed entirely by its vertex shader, so
// opening the fan, the pointer's pull and the pulses cost nothing on the script side.
//
// Nodes: the small glows at the fan's splitter and at the end of the rope.

import { DEFS, FIBRES, FIBRE_PULSES } from './looks.js';

const COUNT = DEFS.length;
const FIBRE_STEPS = 48;

const PRECISION = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const RIBBON_VERT = /* glsl */ `
attribute vec4 aDyn;    // x, y in document pixels, glow from the pointer, distance from the centre line
attribute vec3 aStat;   // distance along in pulse spacings, strand, depth
uniform vec2 uView;
uniform vec2 uScroll;
uniform vec4 uLook[${COUNT}];  // centre width, half ribbon width, brightness, halo strength
uniform vec4 uTint[${COUNT}];  // halo colour, seed
uniform vec3 uHot[${COUNT}];   // centre colour
uniform vec2 uLive[${COUNT}];  // pulse travel, highlight
varying vec2 vRib;      // distance from the centre line in CSS pixels, distance along
varying vec4 vLook;
varying vec4 vTint;
varying vec3 vHot;
varying vec2 vLive;
varying vec2 vNode;     // depth, glow from the pointer
void main() {
  int i = int(aStat.y + 0.5);
  vRib = vec2(aDyn.w, aStat.x);
  vLook = uLook[i];
  vTint = uTint[i];
  vHot = uHot[i];
  vLive = uLive[i];
  vNode = vec2(aStat.z, aDyn.z);
  vec2 c = (aDyn.xy - uScroll) / uView * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}
`;

const RIBBON_FRAG = /* glsl */ `
${PRECISION}
uniform float uPx;          // CSS pixels for each buffer pixel
uniform vec2 uSize;         // drawing buffer size
uniform float uPass;        // 0 writes the height map, 1 draws the light
uniform sampler2D uRoof;    // the height map: depth of the nearest strand at each pixel
varying vec2 vRib;
varying vec4 vLook;
varying vec4 vTint;
varying vec3 vHot;
varying vec2 vLive;
varying vec2 vNode;

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void main() {
  float halfW = vLook.y;
  float d = abs(vRib.x);
  float side = d / halfW;
  float depth = vNode.x, glow = vNode.y, lit = vLive.y;
  // A lit strand is lifted to full strength whatever its own, so even a faint far one stands
  // out. Wide soft strands are lifted less: they already cover more of the screen.
  float sigma = mix(vLook.x, max(vLook.x, 0.95), lit);
  float gain = mix(vLook.z, max(vLook.z, 1.12 / pow(max(1.0, vLook.x / 1.1), 0.7)), lit * 0.85);

  if (uPass < 0.5) {
    // The strand's depth, flat across its body and dropping away steeply at its sides, so the
    // band it shades has a soft edge. Depths from -2 to 2 are packed into 0..1.
    float edge = smoothstep(sigma + 0.4, sigma * 2.0 + 3.0, d);
    gl_FragColor = vec4(clamp((depth - 4.0 * edge) * 0.25 + 0.5, 0.0, 1.0), 0.0, 0.0, 1.0);
    return;
  }

  // Pulses: each spacing along the strand may carry one, bright at its head, a long tail behind.
  float x = vRib.y - vLive.x;
  float cell = floor(x), f = x - cell;
  float r = hash(mod(cell, 64.0) + vTint.a);
  float amp = step(0.18, r) * (0.5 + 0.5 * fract(r * 7.31));
  float tail = pow(f, mix(3.0, 7.0, fract(r * 3.17)));
  float pulse = amp * tail * (1.0 - smoothstep(0.955, 1.0, f));
  pulse *= 1.0 + 0.9 * glow + 0.35 * lit;

  // The fibre itself glows faintly along its whole length, more when lit or near the pointer.
  float base = 0.3 + 0.07 * sin(vRib.y * 5.0 + vTint.a * 3.0) + 0.6 * lit + 0.3 * glow;
  float level = base + pulse * 1.5;

  // A pulse is thickest at its head and thins down its tail. The centre is also widened by the
  // size of a buffer pixel so hair-thin strands do not shimmer.
  float wide = sigma * (1.0 + 0.38 * min(pulse, 1.3) + 0.1 * lit);
  float s2 = wide * wide + uPx * uPx * 0.2;
  float core = exp(-d * d / (2.0 * s2)) * sqrt(sigma * sigma / (sigma * sigma + uPx * uPx * 0.2));
  float halo = exp(-d / (halfW * 0.2)) * smoothstep(0.0, 0.4, 1.0 - side);

  // Dim light is deeper in colour, bright light burns towards the hot centre colour.
  vec3 deep = vTint.rgb * vec3(1.0, 0.86, 0.68);
  vec3 col = mix(deep, vHot, clamp(level * 0.85, 0.0, 1.0)) * core * level
    + deep * halo * vLook.w * (base * 0.2 + pulse * 0.42);

  // A strand deep in the twist is a little dimmer, and dimmer still where another passes over it.
  float over = (texture2D(uRoof, gl_FragCoord.xy / uSize).r - 0.5) * 4.0 - depth;
  float under = 1.0 - 0.9 * smoothstep(0.1, 0.5, over);
  float shade = 0.62 + 0.38 * smoothstep(-0.9, 0.4, depth);
  gl_FragColor = vec4(col * gain * shade * under, 1.0);
}
`;

const FIBRE_VERT = /* glsl */ `
attribute vec4 aFib;    // distance along (0..1), side (-1 or 1), place in the fan (-1..1), pulses
attribute vec4 aRnd;    // four random numbers that stay with the fibre
uniform vec2 uView;
uniform vec2 uScroll;
uniform vec4 uField;    // splitter x, centre y, right end x, half the spread at the right end
uniform float uOpen;    // how far the fan is open
uniform float uFlow;    // travel of the pulses
uniform float uSway;    // slow time, for a faint drift of the fibres
uniform vec4 uPull;     // pointer x, y in document pixels, how far it moves a fibre, radius
uniform float uNear;    // how strongly the pointer is there, 0..1
varying vec4 vFib;      // side, distance along * pulses, travel, glow from the pointer
varying vec4 vShape;    // half width, centre width, brightness, tone

// Where the fibre runs at distance t along it.
vec2 place(float t) {
  // Fibres leave the splitter close together, spread, and run nearly level at the far end.
  float spread = mix(t, t * t * (3.0 - 2.0 * t), 0.8);
  float y = uField.y + aFib.z * uField.w * uOpen * spread;
  // A slow bow of its own keeps each one from looking ruled. It dies away at both ends.
  float bow = sin(3.14159 * t) * (aRnd.x - 0.5) * uField.w * 0.07;
  y += uOpen * bow * sin(t * (2.2 + aRnd.y * 3.6) + aRnd.z * 6.2832 + uSway * (0.12 + 0.2 * aRnd.w));
  vec2 p = vec2(mix(uField.x, uField.z, t), y);
  vec2 e = uPull.xy - p;
  float q = dot(e, e) / (uPull.w * uPull.w);
  // The pull lets go towards the splitter, where every fibre is held.
  if (q < 1.0) p += e * (1.0 - q) * (1.0 - q) * uPull.z * smoothstep(0.0, 0.12, t);
  return p;
}

void main() {
  float t = aFib.x;
  vec2 p = place(t);
  vec2 along = place(t + 0.004) - place(t - 0.004);
  vec2 across = normalize(vec2(-along.y, along.x));
  // A few fibres are nearer: wider, softer. Most are hair-thin.
  float near = step(0.9, aRnd.w);
  float halfW = mix(3.2, 7.0, near);
  p += across * aFib.y * halfW;

  vec2 e = uPull.xy - p;
  float q = clamp(dot(e, e) / (uPull.w * uPull.w), 0.0, 1.0);
  float glow = (1.0 - q) * (1.0 - q) * uNear;

  // Where fibres lie on top of each other each gives less light, so the closed fan and the
  // crowded stretch at the splitter read as one strand instead of burning out.
  float spread = mix(t, t * t * (3.0 - 2.0 * t), 0.8);
  float room = uField.w * uOpen * spread * 2.0 / ${(FIBRES - 1).toFixed(1)};
  float share = clamp(room / 2.4, 0.019, 1.0);

  // Pulses run at a few set paces, so the travel can wrap round without a jump.
  float pace = (6.0 + floor(aRnd.y * 5.0)) / 8.0;
  vFib = vec4(aFib.y, t * aFib.w, fract(aRnd.z + uFlow * pace), glow);
  // Most fibres are faint and a few bright, which is what gives the fan its depth.
  vShape = vec4(halfW, mix(0.5, 1.1, near), share * mix(0.24 + 0.76 * aRnd.x * aRnd.x, 0.42, near), aRnd.y);
  vec2 c = (p - uScroll) / uView * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}
`;

const FIBRE_FRAG = /* glsl */ `
${PRECISION}
uniform float uPx;
uniform float uLit;
varying vec4 vFib;
varying vec4 vShape;
void main() {
  float d = abs(vFib.x) * vShape.x;
  float f = fract(vFib.y - vFib.z);
  float pulse = pow(f, 5.0) * (1.0 - smoothstep(0.9, 1.0, f)) * (1.0 + vFib.w);
  float level = 0.17 + 0.16 * uLit + 0.3 * vFib.w + pulse * 2.3;
  float sigma = vShape.y * (1.0 + 0.3 * pulse);
  float s2 = sigma * sigma + uPx * uPx * 0.2;
  float core = exp(-d * d / (2.0 * s2)) * sqrt(vShape.y * vShape.y / (vShape.y * vShape.y + uPx * uPx * 0.2));
  float halo = exp(-d / (vShape.x * 0.3)) * (1.0 - abs(vFib.x));
  // Warm white to pale gold, deeper where dim, as on the strands.
  vec3 tint = mix(vec3(1.0, 0.965, 0.91), vec3(0.949, 0.851, 0.651), vShape.w);
  vec3 deep = tint * vec3(1.0, 0.86, 0.68);
  vec3 col = mix(deep, mix(tint, vec3(1.0, 0.985, 0.95), 0.6), clamp(level * 0.8, 0.0, 1.0)) * core * level
    + deep * halo * (0.03 + pulse * 0.14);
  gl_FragColor = vec4(col * vShape.z, 1.0);
}
`;

const NODE_VERT = /* glsl */ `
attribute vec4 aSpot;   // centre x, y in document pixels, corner x, y (-1..1)
attribute vec4 aGlow;   // radius, red, green, blue
uniform vec2 uView;
uniform vec2 uScroll;
varying vec2 vAt;
varying vec3 vCol;
void main() {
  vAt = aSpot.zw;
  vCol = aGlow.gba;
  vec2 c = (aSpot.xy + aSpot.zw * aGlow.r - uScroll) / uView * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}
`;

const NODE_FRAG = /* glsl */ `
${PRECISION}
varying vec2 vAt;
varying vec3 vCol;
void main() {
  float r = length(vAt);
  float fade = max(0.0, 1.0 - r);
  gl_FragColor = vec4(vCol * exp(-r * r * 5.0) * fade, 1.0);
}
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'shader failed');
  return shader;
}

function program(gl, vert, frag, attribs) {
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, frag));
  attribs.forEach((name, i) => gl.bindAttribLocation(prog, i, name));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link failed');
  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(prog, i).name.replace(/\[0\]$/, '');
    uniforms[name] = gl.getUniformLocation(prog, name);
  }
  return { prog, uniforms };
}

/** The fan's mesh: for every fibre a strip of quads, described only by numbers the shader places. */
function fibreMesh() {
  const rows = FIBRE_STEPS + 1;
  const fib = new Float32Array(FIBRES * rows * 2 * 4);
  const rnd = new Float32Array(FIBRES * rows * 2 * 4);
  const index = new Uint16Array(FIBRES * FIBRE_STEPS * 6);
  let seed = 214;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let q = 0;
  for (let k = 0; k < FIBRES; k++) {
    const place = (k / (FIBRES - 1)) * 2 - 1;
    const r = [rand(), rand(), rand(), rand()];
    for (let j = 0; j < rows; j++) {
      // Closer steps near the splitter, where the fibres curve most.
      const t = (j / FIBRE_STEPS) ** 1.5;
      for (let side = 0; side < 2; side++) {
        const o = ((k * rows + j) * 2 + side) * 4;
        fib.set([t, side ? 1 : -1, place, FIBRE_PULSES[k]], o);
        rnd.set(r, o);
      }
      if (j < FIBRE_STEPS) {
        const a = (k * rows + j) * 2;
        index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q);
        q += 6;
      }
    }
  }
  return { fib, rnd, index };
}

/** Returns a renderer for the canvas, or null when WebGL is not available. */
export function createRenderer(canvas) {
  const opts = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' };
  const gl2 = canvas.getContext('webgl2', opts);
  const gl = gl2 || canvas.getContext('webgl', opts);
  if (!gl) return null;

  // Keeping the nearest strand per pixel needs "max" blending. Without it the strands still
  // draw, only without the dimming at crossings.
  const minmax = gl2 ? null : gl.getExtension('EXT_blend_minmax');
  const MAX = gl2 ? gl.MAX : minmax && minmax.MAX_EXT;
  // A long page can need more vertices than 16-bit indices reach.
  const wide = Boolean(gl2 || gl.getExtension('OES_element_index_uint'));

  const ribbons = program(gl, RIBBON_VERT, RIBBON_FRAG, ['aDyn', 'aStat']);
  const fibres = program(gl, FIBRE_VERT, FIBRE_FRAG, ['aFib', 'aRnd']);
  const nodes = program(gl, NODE_VERT, NODE_FRAG, ['aSpot', 'aGlow']);

  const buffer = (target, data, usage = gl.STATIC_DRAW) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    if (data) gl.bufferData(target, data, usage);
    return b;
  };
  const dynBuffer = buffer(gl.ARRAY_BUFFER);
  const statBuffer = buffer(gl.ARRAY_BUFFER);
  const indexBuffer = buffer(gl.ELEMENT_ARRAY_BUFFER);
  const mesh = fibreMesh();
  const fibBuffer = buffer(gl.ARRAY_BUFFER, mesh.fib);
  const rndBuffer = buffer(gl.ARRAY_BUFFER, mesh.rnd);
  const fibIndex = buffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
  const nodeBuffer = buffer(gl.ARRAY_BUFFER);
  let nodeCount = 0;

  const roof = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, roof);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  const roofTarget = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, roofTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, roof, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  let dyn = new Float32Array(0);
  let indexType = gl.UNSIGNED_SHORT;
  let indexBytes = 2;
  let view = { w: 1, h: 1, dpr: 1 };
  let ground = [7 / 255, 8 / 255, 10 / 255];
  const look = new Float32Array(COUNT * 4);
  const tint = new Float32Array(COUNT * 4);
  const hot = new Float32Array(COUNT * 3);
  const live = new Float32Array(COUNT * 2);

  const bindRibbons = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, statBuffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  };

  const drawRanges = (ranges) => {
    for (const [piece, a, b] of ranges) {
      if (b > a) gl.drawElements(gl.TRIANGLES, (b - a) * 6, indexType, (piece.quadAt + a) * 6 * indexBytes);
    }
  };

  return {
    /** True when the page is longer than this device can index: the caller then uses fewer nodes. */
    fits: (vertices) => wide || vertices <= 65535,

    setView(next, colour) {
      view = next;
      if (colour) ground = colour;
      const w = Math.round(view.w * view.dpr), h = Math.round(view.h * view.dpr);
      // Setting a canvas's size wipes it, so only do it when the size has really changed.
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w;
      canvas.height = h;
      if (MAX) {
        gl.bindTexture(gl.TEXTURE_2D, roof);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
    },

    /**
     * Takes the pieces of a new route: allots each its run of vertices, uploads what never
     * changes and the looks of the strands. `looks` gives each strand's widths for this screen.
     */
    setRoute(route, looks) {
      let total = 0;
      let quads = 0;
      for (const piece of route.pieces) {
        piece.first = total;
        piece.quadAt = quads;
        total += piece.n * 2;
        quads += piece.n - 1;
      }
      dyn = new Float32Array(total * 4);
      const stat = new Float32Array(total * 3);
      const big = total > 65535;
      const index = new (big ? Uint32Array : Uint16Array)(quads * 6);
      indexType = big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      indexBytes = big ? 4 : 2;
      for (const piece of route.pieces) {
        for (let j = 0; j < piece.n; j++) {
          const o = (piece.first + j * 2) * 3;
          stat[o] = stat[o + 3] = piece.along[j];
          stat[o + 1] = stat[o + 4] = piece.strand;
          stat[o + 2] = stat[o + 5] = piece.z[j];
          if (j < piece.n - 1) {
            const a = piece.first + j * 2;
            index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], (piece.quadAt + j) * 6);
          }
        }
        this.fill(piece, 0, piece.n - 1);
      }
      looks.forEach((st, s) => {
        look.set([st.sigma, st.half, st.peak, st.halo], s * 4);
        tint.set([...st.tint, st.seed], s * 4);
        hot.set(st.hot, s * 3);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, dynBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, dyn, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, statBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, stat, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

      // The glows: [x, y, radius, r, g, b] each.
      const spots = route.spots;
      const data = new Float32Array(spots.length * 6 * 8);
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]];
      spots.forEach(([x, y, radius, r, g, b], i) => {
        corners.forEach(([cx, cy], c) => data.set([x, y, cx, cy, radius, r, g, b], (i * 6 + c) * 8));
      });
      nodeCount = spots.length * 6;
      gl.bindBuffer(gl.ARRAY_BUFFER, nodeBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    },

    /** Works out the ribbon's two edges for nodes a..b of a piece from where its nodes are now. */
    fill(piece, a, b) {
      const { px, py, glow, half, n } = piece;
      let o = (piece.first + a * 2) * 4;
      for (let j = a; j <= b; j++) {
        const i0 = j > 0 ? j - 1 : 0, i1 = j < n - 1 ? j + 1 : j;
        let nx = py[i0] - py[i1], ny = px[i1] - px[i0];
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl;
        ny /= nl;
        // On the inside of a bend the ribbon may reach no further than the centre of the bend,
        // or it would fold over itself.
        let left = half, right = half;
        if (i0 !== j && i1 !== j) {
          const ax = px[j] - px[i0], ay = py[j] - py[i0], bx = px[i1] - px[j], by = py[i1] - py[j];
          const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
          const cross = ax * by - ay * bx;
          const reach = (0.42 * (la + lb) * la * lb) / (Math.abs(cross) + 1e-6);
          if (cross > 0) right = Math.min(half, reach);
          else left = Math.min(half, reach);
        }
        dyn[o] = px[j] - nx * left; dyn[o + 1] = py[j] - ny * left; dyn[o + 2] = glow[j]; dyn[o + 3] = -left;
        dyn[o + 4] = px[j] + nx * right; dyn[o + 5] = py[j] + ny * right; dyn[o + 6] = glow[j]; dyn[o + 7] = right;
        o += 8;
      }
    },

    /** Sends the ribbon edges of nodes a..b of a piece to the graphics card. */
    upload(piece, a, b) {
      const from = (piece.first + a * 2) * 4, to = (piece.first + b * 2 + 2) * 4;
      gl.bindBuffer(gl.ARRAY_BUFFER, dynBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, from * 4, dyn.subarray(from, to));
    },

    /**
     * Draws one frame. `frame` holds the scroll position, `ranges` of [piece, first node, last
     * node] on screen, per-strand `phase` and `lit`, and for the fan `open`, `flow`, `sway`,
     * `pull` [x, y, bend, radius], `near` and `fanLit`; `fan` is null when it is off screen.
     */
    draw(frame) {
      for (let s = 0; s < COUNT; s++) {
        live[s * 2] = frame.phase[s];
        live[s * 2 + 1] = frame.lit[s];
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.activeTexture(gl.TEXTURE0);

      gl.useProgram(ribbons.prog);
      bindRibbons();
      gl.uniform2f(ribbons.uniforms.uView, view.w, view.h);
      gl.uniform2f(ribbons.uniforms.uScroll, frame.scrollX, frame.scrollY);
      gl.uniform2f(ribbons.uniforms.uSize, canvas.width, canvas.height);
      gl.uniform1f(ribbons.uniforms.uPx, 1 / view.dpr);
      gl.uniform4fv(ribbons.uniforms.uLook, look);
      gl.uniform4fv(ribbons.uniforms.uTint, tint);
      gl.uniform3fv(ribbons.uniforms.uHot, hot);
      gl.uniform2fv(ribbons.uniforms.uLive, live);
      gl.uniform1i(ribbons.uniforms.uRoof, 0);

      // Height map: the nearest strand at each pixel.
      if (MAX) {
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, roofTarget);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.blendEquation(MAX);
        gl.uniform1f(ribbons.uniforms.uPass, 0);
        drawRanges(frame.ranges);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.blendEquation(gl.FUNC_ADD);
      }

      // Light simply adds up on the page's own black.
      gl.clearColor(ground[0], ground[1], ground[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindTexture(gl.TEXTURE_2D, roof);
      gl.uniform1f(ribbons.uniforms.uPass, 1);
      drawRanges(frame.ranges);

      if (frame.fan) {
        const f = frame.fan;
        gl.useProgram(fibres.prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, fibBuffer);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, rndBuffer);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fibIndex);
        gl.uniform2f(fibres.uniforms.uView, view.w, view.h);
        gl.uniform2f(fibres.uniforms.uScroll, frame.scrollX, frame.scrollY);
        gl.uniform4f(fibres.uniforms.uField, f.x, f.y, f.right, f.half);
        gl.uniform1f(fibres.uniforms.uOpen, frame.open);
        gl.uniform1f(fibres.uniforms.uFlow, frame.flow);
        gl.uniform1f(fibres.uniforms.uSway, frame.sway);
        gl.uniform4fv(fibres.uniforms.uPull, frame.pull);
        gl.uniform1f(fibres.uniforms.uNear, frame.near);
        gl.uniform1f(fibres.uniforms.uPx, 1 / view.dpr);
        gl.uniform1f(fibres.uniforms.uLit, frame.fanLit);
        gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_SHORT, 0);
      }

      if (nodeCount) {
        gl.useProgram(nodes.prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, nodeBuffer);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
        gl.uniform2f(nodes.uniforms.uView, view.w, view.h);
        gl.uniform2f(nodes.uniforms.uScroll, frame.scrollX, frame.scrollY);
        gl.drawArrays(gl.TRIANGLES, 0, nodeCount);
      }
    },

    /** Gives the context back, for good. */
    release() {
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    },
  };
}
