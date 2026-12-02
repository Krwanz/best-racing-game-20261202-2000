// track.js — the Senja Circuit: one closed loop, its shape and its geometry.
//
// The track is a closed Catmull-Rom spline through hand-placed control points:
// a long sunset straight, a right-hander, a tight hairpin, an S-curve section,
// a fast left sweeper and a chicane back onto the straight. Everything the race
// needs — where the road is, how sharp the next corner is, where the finish
// line sits — is answered from the sampled centreline below.

/** Control points of the loop, in world pixels (the world is 3600 x 2400). */
export const CONTROL_POINTS = [
  { x: 500, y: 1900 },
  { x: 1200, y: 1900 },
  { x: 2000, y: 1880 },
  { x: 2700, y: 1800 },
  { x: 3150, y: 1500 },
  { x: 3250, y: 1050 },
  { x: 2950, y: 650 },
  { x: 2400, y: 600 },
  { x: 2000, y: 800 },
  { x: 1650, y: 1150 },
  { x: 1250, y: 1000 },
  { x: 900, y: 700 },
  { x: 500, y: 850 },
  { x: 350, y: 1300 },
  { x: 450, y: 1900 },
];

/** Half the drivable width of the road, in world pixels. */
export const TRACK_HALF_WIDTH = 58;

/** How many interpolated samples each control-point segment contributes. */
const SAMPLES_PER_SEGMENT = 44;

/** One Catmull-Rom sample between p1 and p2, with p0 and p3 as neighbours. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

/** Build the sampled centreline: points, per-point heading and cumulative length. */
function buildCentreline() {
  const pts = CONTROL_POINTS;
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  const count = raw.length;
  const heading = new Float64Array(count);
  const cumLength = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) {
    const a = raw[(i - 1 + count) % count];
    const b = raw[(i + 1) % count];
    heading[i] = Math.atan2(b.y - a.y, b.x - a.x);
    const dx = raw[(i + 1) % count].x - raw[i].x;
    const dy = raw[(i + 1) % count].y - raw[i].y;
    cumLength[i + 1] = cumLength[i] + Math.hypot(dx, dy);
  }
  return { points: raw, heading, cumLength, count, totalLength: cumLength[count] };
}

const centreline = buildCentreline();

/** Number of centreline samples. */
export const SAMPLE_COUNT = centreline.count;
/** Total length of one lap, in world pixels. */
export const LAP_LENGTH = centreline.totalLength;
/** The start/finish line sits at sample 0, on the long straight. */
export const START_SAMPLE = 0;

/** Centreline point at sample `i` (wraps around the loop). */
export function samplePoint(i) {
  return centreline.points[((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT];
}

/** Heading of the road at sample `i`, in radians. */
export function sampleHeading(i) {
  return centreline.heading[((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT];
}

/** Distance along the lap (0..LAP_LENGTH) of sample `i`. */
export function sampleDistance(i) {
  const k = ((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
  return centreline.cumLength[k];
}

/**
 * Nearest centreline sample to (x, y). Searches a window around `hint` first
 * (cars move a little each frame, so the answer stays near the last one) and
 * falls back to a full scan when the window finds nothing close — that keeps
 * a teleported car (a staged screenshot, a reset) honest too.
 * Returns { index, distance } where distance is the lateral offset in pixels.
 */
export function nearestSample(x, y, hint = 0) {
  const pts = centreline.points;
  let best = hint;
  let bestD = Infinity;
  const window = 60;
  for (let k = -window; k <= window; k++) {
    const i = ((hint + k) % SAMPLE_COUNT + SAMPLE_COUNT) % SAMPLE_COUNT;
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  // If the window's best is suspiciously far away, the hint was stale: rescan all.
  if (bestD > 400 * 400) {
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const dx = pts[i].x - x;
      const dy = pts[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  return { index: best, distance: Math.sqrt(bestD) };
}

/** True when (x, y) is on the asphalt (inside the road's half width). */
export function isOnTrack(x, y, hint = 0) {
  return nearestSample(x, y, hint).distance <= TRACK_HALF_WIDTH;
}

/**
 * How sharp the road ahead of sample `i` is: the largest heading change over
 * the next `lookahead` samples, in radians. AI drivers brake for it; the
 * racing line through a corner is worth more than raw speed.
 */
export function cornerSharpness(i, lookahead = 26) {
  const h0 = sampleHeading(i);
  let max = 0;
  for (let k = 4; k <= lookahead; k += 4) {
    let dh = sampleHeading(i + k) - h0;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    max = Math.max(max, Math.abs(dh));
  }
  return max;
}

/** The track's bounding box, for the minimap and the camera. */
export function trackBounds() {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of centreline.points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}
