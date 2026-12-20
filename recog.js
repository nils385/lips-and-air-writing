// Recognition helpers. No camera or browser needed, so they can be tested
// on their own (see test.mjs).
//
//  - Letters: the $P point-cloud recognizer (Vatavu, Anthony, Wobbrock 2012).
//    It ignores stroke order and direction, which suits shaky air-writing.
//  - Lip words: dynamic time warping (DTW) between sequences of mouth
//    measurements, compared with words the user taught it.

// ---------------- letters ($P) ----------------

const N = 32;

function arc(cx, cy, rx, ry, a0, a1, steps = 16) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((a0 + (a1 - a0) * (i / steps)) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

// Built-in shapes, drawn in a 1x1 box with y pointing down.
const SHAPES = {
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.25, 0.55], [0.75, 0.55]]],
  B: [[[0, 0], [0, 1]], [[0, 0], [0.7, 0], [0.85, 0.12], [0.85, 0.38], [0.7, 0.5], [0, 0.5]],
      [[0, 0.5], [0.75, 0.5], [0.95, 0.65], [0.95, 0.85], [0.75, 1], [0, 1]]],
  C: [arc(0.5, 0.5, 0.5, 0.5, -45, -315)],
  D: [[[0, 0], [0, 1]], [[0, 0], [0.55, 0], [0.9, 0.25], [0.9, 0.75], [0.55, 1], [0, 1]]],
  E: [[[0.9, 0], [0, 0], [0, 1], [0.9, 1]], [[0, 0.5], [0.7, 0.5]]],
  F: [[[0.9, 0], [0, 0], [0, 1]], [[0, 0.5], [0.7, 0.5]]],
  G: [[...arc(0.5, 0.5, 0.5, 0.5, -45, -360), [0.55, 0.5]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  I: [[[0.5, 0], [0.5, 1]]],
  J: [[[0.8, 0], [0.8, 0.7], ...arc(0.45, 0.7, 0.35, 0.3, 0, 180)]],
  K: [[[0, 0], [0, 1]], [[0.9, 0], [0, 0.55], [0.9, 1]]],
  L: [[[0, 0], [0, 1], [0.8, 1]]],
  M: [[[0, 1], [0, 0], [0.5, 0.6], [1, 0], [1, 1]]],
  N: [[[0, 1], [0, 0], [1, 1], [1, 0]]],
  O: [arc(0.5, 0.5, 0.5, 0.5, -90, -450, 24)],
  P: [[[0, 1], [0, 0], [0.7, 0], [0.9, 0.15], [0.9, 0.35], [0.7, 0.5], [0, 0.5]]],
  Q: [arc(0.5, 0.5, 0.5, 0.5, -90, -450, 24), [[0.6, 0.7], [1, 1]]],
  R: [[[0, 1], [0, 0], [0.7, 0], [0.9, 0.15], [0.9, 0.35], [0.7, 0.5], [0, 0.5]], [[0.35, 0.5], [0.9, 1]]],
  S: [[[0.9, 0.1], [0.6, 0], [0.3, 0], [0.05, 0.15], [0.05, 0.35], [0.3, 0.48], [0.7, 0.52],
       [0.95, 0.65], [0.95, 0.85], [0.7, 1], [0.35, 1], [0.05, 0.9]]],
  T: [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]],
  U: [[[0, 0], ...arc(0.5, 0.6, 0.5, 0.4, 180, 0), [1, 0]]],
  V: [[[0, 0], [0.5, 1], [1, 0]]],
  W: [[[0, 0], [0.25, 1], [0.5, 0.4], [0.75, 1], [1, 0]]],
  X: [[[0, 0], [1, 1]], [[1, 0], [0, 1]]],
  Y: [[[0, 0], [0.5, 0.5]], [[1, 0], [0.5, 0.5], [0.5, 1]]],
  Z: [[[0, 0], [1, 0], [0, 1], [1, 1]]],
  0: [arc(0.5, 0.5, 0.28, 0.5, -90, -450, 24)],
  1: [[[0.3, 0.2], [0.5, 0], [0.5, 1]]],
  2: [[[0.1, 0.25], [0.3, 0.02], [0.7, 0.02], [0.9, 0.25], [0.85, 0.45], [0, 1], [1, 1]]],
  3: [[[0.1, 0.05], [0.8, 0.05], [0.9, 0.2], [0.8, 0.4], [0.4, 0.5], [0.85, 0.6], [0.95, 0.8], [0.8, 0.97], [0.1, 0.95]]],
  4: [[[0.7, 1], [0.7, 0], [0, 0.7], [1, 0.7]]],
  5: [[[0.9, 0], [0.15, 0], [0.1, 0.45], [0.6, 0.4], [0.9, 0.6], [0.9, 0.85], [0.6, 1], [0.1, 0.95]]],
  6: [[[0.8, 0], [0.35, 0.25], [0.1, 0.6], [0.15, 0.9], [0.45, 1], [0.8, 0.9], [0.85, 0.65], [0.5, 0.5], [0.15, 0.65]]],
  7: [[[0, 0], [1, 0], [0.35, 1]]],
  8: [[[0.5, 0.5], [0.15, 0.3], [0.2, 0.05], [0.5, 0], [0.8, 0.05], [0.85, 0.3], [0.5, 0.5],
       [0.1, 0.7], [0.15, 0.95], [0.5, 1], [0.85, 0.95], [0.9, 0.7], [0.5, 0.5]]],
  9: [[[0.85, 0.3], [0.6, 0.05], [0.3, 0.05], [0.1, 0.25], [0.25, 0.48], [0.6, 0.5], [0.85, 0.3], [0.85, 1]]],
};

function pathLength(pts) {
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].id === pts[i - 1].id) d += dist(pts[i - 1], pts[i]);
  }
  return d;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function resample(pts, n) {
  const I = pathLength(pts) / (n - 1);
  if (!(I > 0)) return null;
  let D = 0;
  const out = [pts[0]];
  pts = pts.slice();
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].id !== pts[i - 1].id) continue;
    const d = dist(pts[i - 1], pts[i]);
    if (D + d >= I) {
      const t = (I - D) / d;
      const q = {
        x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x),
        y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y),
        id: pts[i].id,
      };
      out.push(q);
      pts.splice(i, 0, q);
      D = 0;
    } else {
      D += d;
    }
  }
  while (out.length < n) out.push(pts[pts.length - 1]);
  return out.slice(0, n);
}

function normalize(strokes) {
  // strokes: [[ [x,y], ... ], ...] -> resampled, scaled, centred point cloud
  const pts = [];
  strokes.forEach((s, id) => s.forEach(([x, y]) => pts.push({ x, y, id })));
  if (pts.length < 2) return null;
  let r = resample(pts, N);
  if (!r) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of r) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const size = Math.max(maxX - minX, maxY - minY) || 1;
  r = r.map((p) => ({ x: (p.x - minX) / size, y: (p.y - minY) / size, id: p.id }));
  const cx = r.reduce((a, p) => a + p.x, 0) / N;
  const cy = r.reduce((a, p) => a + p.y, 0) / N;
  return r.map((p) => ({ x: p.x - cx, y: p.y - cy, id: p.id }));
}

function cloudDistance(a, b, start) {
  const matched = new Array(N).fill(false);
  let sum = 0;
  let i = start;
  do {
    let best = Infinity, index = -1;
    for (let j = 0; j < N; j++) {
      if (!matched[j]) {
        const d = dist(a[i], b[j]);
        if (d < best) { best = d; index = j; }
      }
    }
    matched[index] = true;
    const weight = 1 - ((i - start + N) % N) / N;
    sum += weight * best;
    i = (i + 1) % N;
  } while (i !== start);
  return sum;
}

function greedyMatch(a, b) {
  const step = Math.floor(Math.sqrt(N));
  let min = Infinity;
  for (let i = 0; i < N; i += step) {
    min = Math.min(min, cloudDistance(a, b, i), cloudDistance(b, a, i));
  }
  return min;
}

export class LetterRecognizer {
  constructor() {
    this.templates = [];
    for (const [label, strokes] of Object.entries(SHAPES)) this.add(label, strokes, true);
  }

  add(label, strokes, builtIn = false) {
    const cloud = normalize(strokes);
    if (cloud) this.templates.push({ label, cloud, builtIn });
  }

  // Returns [{label, score}] best first; score 0..1, higher is better.
  recognize(strokes, top = 3) {
    const cloud = normalize(strokes);
    if (!cloud) return [];
    const best = new Map();
    for (const t of this.templates) {
      let d = greedyMatch(cloud, t.cloud);
      if (!t.builtIn) d *= 0.85; // the user's own examples count a bit more
      if (!best.has(t.label) || d < best.get(t.label)) best.set(t.label, d);
    }
    return [...best.entries()]
      .sort((a, b) => a[1] - b[1])
      .slice(0, top)
      .map(([label, d]) => ({ label, score: Math.max(0, 1 - d / 12) }));
  }
}

export const BUILT_IN_SHAPES = SHAPES;

// ---------------- air-writing strokes from hand landmarks ----------------

// Landmarks: 21 points {x, y} in 0..1 (MediaPipe hand model).
export function penIsDown(lm, mode = "point") {
  const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  const palm = d(0, 9) || 1e-6;
  if (mode === "pinch") return d(4, 8) / palm < 0.35;
  const indexOut = d(0, 8) > d(0, 6) * 1.15;
  const middleIn = d(0, 12) < d(0, 10) * 1.1;
  const ringIn = d(0, 16) < d(0, 14) * 1.1;
  return indexOut && middleIn && ringIn;
}

// Turns a stream of frames into letters.
// feed({t, tip:{x,y}|null, down:boolean}) ; returns letters finished so far.
export class AirWriter {
  constructor({ letterGap = 0.6, spaceGap = 1.6, minLength = 0.04 } = {}) {
    Object.assign(this, { letterGap, spaceGap, minLength });
    this.reset();
  }

  reset() {
    this.strokes = [];   // strokes of the letter being written
    this.current = null; // stroke being drawn
    this.upSince = null;
    this.lastLetterEnd = null;
    this.smooth = null;
    this.downCount = 0;
    this.upCount = 0;
  }

  // Returns an event: null, {type:"letter", strokes}, or {type:"space"}
  feed({ t, tip, down }) {
    // two frames in a row are needed to switch, to ignore flicker
    if (down && tip) { this.downCount++; this.upCount = 0; } else { this.upCount++; this.downCount = 0; }
    const penDown = this.current ? this.upCount < 2 : this.downCount >= 2;

    if (penDown && tip) {
      this.smooth = this.smooth
        ? { x: this.smooth.x * 0.5 + tip.x * 0.5, y: this.smooth.y * 0.5 + tip.y * 0.5 }
        : { ...tip };
      if (!this.current) this.current = [];
      this.current.push([this.smooth.x, this.smooth.y]);
      this.upSince = null;
      return null;
    }

    if (this.current) {
      if (strokeLength(this.current) >= this.minLength) this.strokes.push(this.current);
      this.current = null;
      this.smooth = null;
      this.upSince = t;
    }
    if (this.upSince === null) this.upSince = t;

    const gap = t - this.upSince;
    if (this.strokes.length && gap >= this.letterGap) {
      const strokes = this.strokes;
      this.strokes = [];
      this.lastLetterEnd = t;
      return { type: "letter", strokes };
    }
    // a long rest after a letter (counted from when the pen lifted) = space
    if (!this.strokes.length && this.lastLetterEnd !== null && gap >= this.spaceGap) {
      this.lastLetterEnd = null;
      return { type: "space" };
    }
    return null;
  }

  // Call at the end of a video: finishes any letter in progress.
  flush() {
    if (this.current && strokeLength(this.current) >= this.minLength) this.strokes.push(this.current);
    this.current = null;
    this.smooth = null;
    if (!this.strokes.length) return null;
    const strokes = this.strokes;
    this.strokes = [];
    return { type: "letter", strokes };
  }
}

function strokeLength(s) {
  let d = 0;
  for (let i = 1; i < s.length; i++) d += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  return d;
}

// ---------------- lip words ----------------

export const MOUTH_SHAPES = [
  "jawOpen", "mouthClose", "mouthFunnel", "mouthPucker", "mouthLeft", "mouthRight",
  "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight",
  "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper",
  "mouthPressLeft", "mouthPressRight", "mouthLowerDownLeft", "mouthLowerDownRight",
  "mouthUpperUpLeft", "mouthUpperUpRight",
];

// One frame -> feature vector. `shapes` is {name: score}, `lm` face landmarks.
export function mouthFeatures(shapes, lm) {
  const v = MOUTH_SHAPES.map((n) => shapes[n] || 0);
  if (lm) {
    const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
    const eyes = d(33, 263) || 1e-6;
    v.push((d(13, 14) / eyes) * 2, (d(61, 291) / eyes) * 1.5);
  } else {
    v.push(0, 0);
  }
  return v;
}

// How "open/moving" the mouth is in each frame, used to find spoken parts.
export function activity(frames) {
  const open = frames.map((f) => f[MOUTH_SHAPES.length] ?? 0);
  const sorted = [...open].sort((a, b) => a - b);
  const base = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  return frames.map((f, i) => {
    const moved = i ? Math.hypot(...f.map((x, k) => x - frames[i - 1][k])) : 0;
    return Math.max(0, open[i] - base) * 3 + moved;
  });
}

// Split a clip into spoken parts. Returns [[start, end), ...] frame indexes.
export function findWords(frames, fps, { threshold = 0.12, gap = 0.35, minLen = 0.2, pad = 0.12 } = {}) {
  const a = activity(frames);
  const sm = a.map((_, i) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(a.length - 1, i + 2); k++) { s += a[k]; n++; }
    return s / n;
  });
  const parts = [];
  let start = -1, lastOn = -1;
  for (let i = 0; i < sm.length; i++) {
    if (sm[i] > threshold) {
      if (start < 0) start = i;
      lastOn = i;
    } else if (start >= 0 && (i - lastOn) / fps > gap) {
      parts.push([start, lastOn + 1]);
      start = -1;
    }
  }
  if (start >= 0) parts.push([start, lastOn + 1]);
  const p = Math.round(pad * fps);
  return parts
    .filter(([s, e]) => (e - s) / fps >= minLen)
    .map(([s, e]) => [Math.max(0, s - p), Math.min(frames.length, e + p)]);
}

export function dtw(a, b, band = 0.25) {
  const n = a.length, m = b.length;
  if (!n || !m) return Infinity;
  const w = Math.max(Math.ceil(Math.max(n, m) * band), Math.abs(n - m));
  let prev = new Float64Array(m + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    const cur = new Float64Array(m + 1).fill(Infinity);
    const lo = Math.max(1, Math.round((i * m) / n) - w);
    const hi = Math.min(m, Math.round((i * m) / n) + w);
    for (let j = lo; j <= hi; j++) {
      let c = 0;
      for (let k = 0; k < a[i - 1].length; k++) c += (a[i - 1][k] - b[j - 1][k]) ** 2;
      cur[j] = Math.sqrt(c) + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    }
    prev = cur;
  }
  return prev[m] / (n + m);
}

// words: {word: [sequence, ...]}. Returns [{word, distance}] best first,
// plus `sure`: false when the best guess is not clearly better than others
// or is far from every example the user taught.
export function recognizeWord(seq, words) {
  const scores = [];
  for (const [word, examples] of Object.entries(words)) {
    if (!examples.length) continue;
    const ds = examples.map((e) => dtw(seq, e)).sort((x, y) => x - y);
    // average of the two closest examples is steadier than just the closest
    const d = ds.length > 1 ? (ds[0] + ds[1]) / 2 : ds[0];
    scores.push({ word, distance: d });
  }
  scores.sort((x, y) => x.distance - y.distance);
  if (!scores.length) return { ranked: [], sure: false };
  const spread = typicalSpread(words);
  const best = scores[0].distance;
  const second = scores[1]?.distance ?? Infinity;
  const sure = best <= spread * 1.6 && second / best >= 1.15;
  return { ranked: scores, sure };
}

// Typical distance between two examples of the SAME word.
function typicalSpread(words) {
  const ds = [];
  for (const ex of Object.values(words)) {
    for (let i = 0; i < ex.length; i++)
      for (let j = i + 1; j < ex.length; j++) ds.push(dtw(ex[i], ex[j]));
  }
  if (!ds.length) return 0.25;
  ds.sort((a, b) => a - b);
  return ds[Math.floor(ds.length / 2)];
}
