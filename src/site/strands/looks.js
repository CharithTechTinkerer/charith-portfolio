// The twelve strands: which is which, and how each one looks and moves.

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = (t) => { t = clamp(t); return t * t * t * (t * (6 * t - 15) + 10); };

// How a strand looks and moves depends on how near it is. Near strands are wide, soft and slow to
// follow the pointer; far ones are hair-thin, sharp and quick. LEAD is PearlyQ, the brightest
// project strand; CORE is Java, the one coloured strand. Widths are in CSS pixels.
const FAR = { sigma: 0.6, half: 9, peak: 0.66, halo: 1, depth: -0.75, omega: 17, pull: 0.36 };
const MID = { sigma: 0.85, half: 15, peak: 0.84, halo: 1, depth: 0, omega: 14, pull: 0.45 };
const NEAR = { sigma: 1.8, half: 28, peak: 0.5, halo: 1.2, depth: 0.8, omega: 10.5, pull: 0.56 };
const LEAD = { sigma: 1, half: 20, peak: 1.08, halo: 1.3, depth: 0.4, omega: 13, pull: 0.48 };
const CORE = { sigma: 1.45, half: 34, peak: 1.5, halo: 2.6, depth: 0, omega: 12, pull: 0.42 };

// Warm white (#FFF6E8) to pale gold (#F2D9A6).
const tone = (t) => [lerp(1, 0.949, t), lerp(0.965, 0.851, t), lerp(0.91, 0.651, t)];

// In the order the strands leave the connector, left to right. Columns: id, layer, tone, radius
// of its turn around the core, twist rate, pulse speed in pixels a second, pixels between pulses.
// The row without a tone is the core.
const TABLE = [
  ['television-streaming', MID, 0.2, 1, 1, 120, 560],
  ['onecrm', FAR, 0.7, 0.75, 0.93, 165, 430],
  ['ifs-erp', NEAR, 0.45, 1.3, 1.06, 85, 720],
  ['file-storage-migration', MID, 0.85, 0.9, 0.97, 140, 500],
  ['pearlyq', LEAD, 0, 1.1, 1.03, 150, 520],
  ['java', CORE, null, 0.12, 1, 190, 640],
  ['hubbed', MID, 0.55, 0.85, 1.05, 110, 600],
  ['data-retention', FAR, 0.3, 1.15, 0.95, 175, 410],
  ['customer-blocklist', MID, 1, 0.95, 1.02, 130, 540],
  ['dtv679', NEAR, 0.15, 1.25, 0.94, 80, 760],
  ['number-pool', MID, 0.6, 1.05, 0.99, 145, 480],
  ['document-tracking', FAR, 0.9, 0.7, 1.07, 160, 450],
];

export const DEFS = TABLE.map(([id, layer, t, radius, rate, speed, cell], index) => {
  const core = t === null;
  const tint = core ? [1, 0.357, 0.18] : tone(t);
  return {
    ...layer,
    id,
    index,
    core,
    tint,
    hot: core ? [1, 0.69, 0.54] : tint.map((c, i) => lerp(c, [1, 0.985, 0.95][i], 0.6)),
    radius,
    rate,
    speed,
    cell,
    // Strands start spread evenly around the core.
    phase: (index * 0.618034) % 1,
    seed: index * 7.3 + 1.7,
  };
});

export const CORE_INDEX = DEFS.findIndex((d) => d.core);
export const LEAD_INDEX = DEFS.findIndex((d) => d.id === 'pearlyq');

// PearlyQ's fan: one fibre for each of its 214 API endpoints, one pulse for each of its 1,205
// end-to-end tests. 135 fibres carry six pulses and 79 carry five; the fives are spread evenly
// through the fan.
export const FIBRES = 214;
const FIVES = 79;
export const FIBRE_PULSES = Array.from({ length: FIBRES }, (_, k) => (
  Math.floor(((k + 1) * FIVES) / FIBRES) > Math.floor((k * FIVES) / FIBRES) ? 5 : 6
));
export const PULSES = FIBRE_PULSES.reduce((sum, n) => sum + n, 0);
