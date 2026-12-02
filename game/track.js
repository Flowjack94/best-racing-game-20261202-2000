// track.js — the Emberline Canyon circuit.
//
// A closed Catmull-Rom spline through hand-placed control points, sampled
// into a dense polyline. Every other system asks this module three things:
// where the road is (sampleAt / nearestIndex), how sharp it is ahead
// (curvatureAhead, used by the AI brake points), and what the world holds
// off the road (decorations: cacti, rocks, tyre stacks, floodlights).
//
// The circuit: a long floodlit main straight, a tightening hairpin, a
// fast S-section through the canyon, and a downhill sweeper back home.
// Start/finish sits on the main straight, sample 0.

export const TRACK_HALF_WIDTH = 58;
export const SAMPLE_COUNT = 1200;

// Hand-placed control points (world units, y grows downwards).
const CONTROL = [
  [700, 1500], [950, 950], [1500, 620], [2250, 560], [2950, 700],
  [3450, 1050], [3650, 1550], [3400, 2050], [3650, 2500], [3050, 2750],
  [2250, 2620], [1650, 2800], [1050, 2620], [620, 2100],
];

// Deterministic RNG so the world is identical on every load.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSamples() {
  const pts = [];
  const n = CONTROL.length;
  const per = SAMPLE_COUNT / n;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let s = 0; s < per; s++) {
      const [x, y] = catmullRom(p0, p1, p2, p3, s / per);
      pts.push({ x, y });
    }
  }
  // Cumulative distance and heading per sample.
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    a.dist = total;
    a.angle = Math.atan2(b.y - a.y, b.x - a.x);
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  // Curvature: heading change over the next ~90 px, signed.
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i].angle;
    const b = pts[(i + 28) % pts.length].angle;
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    pts[i].curv = d;
  }
  return { points: pts, length: total };
}

function buildDecorations(track) {
  const rand = mulberry32(20261202);
  const items = [];
  const kinds = ['cactus', 'cactus', 'rock', 'rock', 'tires', 'bush', 'bush', 'bones'];
  for (let i = 0; i < 110; i++) {
    const idx = Math.floor(rand() * SAMPLE_COUNT);
    const side = rand() < 0.5 ? -1 : 1;
    const off = TRACK_HALF_WIDTH + 46 + rand() * 260;
    const p = track.points[idx];
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    const x = p.x + nx * off * side, y = p.y + ny * off * side;
    if (x < 40 || y < 40 || x > 4200 || y > 3100) continue;
    items.push({ kind: kinds[Math.floor(rand() * kinds.length)], x, y, s: 0.7 + rand() * 0.9, r: rand() * Math.PI * 2 });
  }
  // Floodlight poles along the main straight (samples 0..~90) and the
  // hairpin exit, so the night race reads as a lit event.
  for (let i = 0; i < 14; i++) {
    const idx = Math.floor((i / 14) * 110);
    const side = i % 2 === 0 ? -1 : 1;
    const p = track.points[idx];
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    items.push({ kind: 'light', x: p.x + nx * (TRACK_HALF_WIDTH + 26) * side, y: p.y + ny * (TRACK_HALF_WIDTH + 26) * side, s: 1, r: 0 });
  }
  return items;
}

export function buildTrack() {
  const { points, length } = buildSamples();
  const track = {
    points,
    length,
    halfWidth: TRACK_HALF_WIDTH,
    sampleCount: SAMPLE_COUNT,
    startIndex: 0,
    decorations: [],
    bounds: { minX: 380, minY: 380, maxX: 3880, maxY: 3020 },
  };
  track.decorations = buildDecorations(track);
  return track;
}

// Sample at an absolute distance along the loop (wraps).
export function sampleAt(track, dist) {
  const d = ((dist % track.length) + track.length) % track.length;
  const step = track.length / track.sampleCount;
  const i = Math.floor(d / step) % track.sampleCount;
  return { point: track.points[i], index: i };
}

// Nearest sample to (x, y), searching a window around a hint index.
// The window is wide enough for a car at full speed between frames.
export function nearestIndex(track, x, y, hint) {
  const N = track.sampleCount;
  const W = 70;
  let best = hint, bestD = Infinity;
  for (let k = -W; k <= W; k++) {
    const i = (hint + k + N) % N;
    const p = track.points[i];
    const dx = p.x - x, dy = p.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

// Signed lateral offset from the centreline at a sample (+ = left of travel).
export function lateralOffset(track, index, x, y) {
  const p = track.points[index];
  const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
  return (x - p.x) * nx + (y - p.y) * ny;
}

// How much the road turns over the next `aheadPx` from a sample, signed.
// The AI reads this to decide its brake point: a big |turn| means slow down.
export function curvatureAhead(track, index, aheadPx) {
  const step = track.length / track.sampleCount;
  const steps = Math.max(4, Math.round(aheadPx / step));
  const a = track.points[index].angle;
  const b = track.points[(index + steps) % track.sampleCount].angle;
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Pose (position + heading) a car should have at a given lap progress.
export function poseAtProgress(track, lapDist) {
  const { point } = sampleAt(track, lapDist);
  return { x: point.x, y: point.y, angle: point.angle };
}
