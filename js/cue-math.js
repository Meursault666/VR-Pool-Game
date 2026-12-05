// cue-math.js
// =============================================================================
// Pure cue math: no Three.js, no DOM. Shared by js/cue-control.js (in the
// game) and test/cue.test.js (in Node or the browser test page).
//
// All vectors here are plain objects in the PHYSICS frame (see physics.js):
//   x along the table, y across, z up, origin at the cloth center.
// cue-control.js converts from Three.js with toPhysics() before calling in.
//
// Contents
//   CUE_TUNING_DEFAULTS   feel knobs for stroking/power (debug panel sliders)
//   strokeToBallSpeed()   cue speed at contact -> cue ball speed
//   powerToBallSpeed()    0..1 power (simple cue pull-back) -> cue ball speed
//   contactOffset()       where a cue line meets the ball -> spin offsets
//   StrokeTracker         smoothed cue speed from per-frame positions
//   predictAim()          aim guide: ghost ball and the two paths
//   miscue()              what a miscue does to a strike
// =============================================================================

export const CUE_TUNING_DEFAULTS = Object.freeze({
  // VR / desktop STROKE: cue speed (m/s along the cue) that gives full power.
  // Real players hit a hard break with ~6-8 m/s of cue speed, but swinging
  // a controller that fast in a small room is neither safe nor accurate,
  // so full power arrives much sooner. Lower = less effort for big shots.
  strokeFullSpeed: 2.6,

  // Shape of the stroke curve: ballSpeed = max * (cue/full)^curve.
  // 1 = linear. >1 = more control for soft shots (recommended 1.2-1.6).
  strokeCurve: 1.35,

  // Cue tip slower than this at contact only nudges... nothing: the shot
  // is ignored (stops accidental taps while lining up).
  strokeMinSpeed: 0.08,

  // Fastest cue ball any input can produce (m/s). Physics also caps this.
  maxBallSpeed: 10,

  // SIMPLE cue (default, VR): how far (m) the controller is pulled back for
  // full power, and the power curve (same idea as strokeCurve). The desktop
  // uses the same curve, and the drawn cue pulls back by the same distance.
  onePullFull: 0.30,
  onePowerCurve: 1.6,

  // SIMPLE cue (desktop): pixels of mouse drag (down) for full power.
  desktopPullFullPx: 220,

  // SIMPLE cue (VR) aim steadiness: the aim angle goes through a "1 Euro"
  // filter: heavy smoothing while the hand is nearly still (kills tremor),
  // light smoothing when it turns on purpose (no lag on big moves).
  //   aimSmoothing  lower = steadier but laggier when barely moving
  //                 (the filter's minimum cutoff, Hz)
  //   aimResponse   higher = catches up faster on deliberate turns (beta)
  aimSmoothing: 0.5,
  aimResponse: 2.0,
  // When the trigger is pulled, the aim is taken from this long BEFORE the
  // pull (s), so the small jolt of squeezing the trigger doesn't move it.
  aimFreezeLookback: 0.12,

  // Miscue (tip lands outside the miscue limit, realistic cue only): the ball
  // gets this fraction of the speed, no spin, and a small random deflection.
  miscueSpeedFactor: 0.25,
  miscueMaxAngleDeg: 4,

  // How many recent frames the stroke speed is averaged over.
  strokeSamples: 4,
});

export function createCueTuning(overrides = {}) {
  return { ...CUE_TUNING_DEFAULTS, ...overrides };
}

// --- power mappings -----------------------------------------------------------

// Cue speed at contact (m/s) -> cue ball speed (m/s). Monotonic, clamped.
// Returns 0 for strokes below strokeMinSpeed (no shot).
export function strokeToBallSpeed(cueSpeed, t = CUE_TUNING_DEFAULTS) {
  if (!(cueSpeed >= t.strokeMinSpeed)) return 0;
  const x = Math.min(cueSpeed / t.strokeFullSpeed, 1);
  return t.maxBallSpeed * Math.pow(x, t.strokeCurve);
}

// 0..1 power -> cue ball speed (one-handed meter / pull-back).
export function powerToBallSpeed(power, t = CUE_TUNING_DEFAULTS) {
  const p = Math.min(Math.max(power, 0), 1);
  return t.maxBallSpeed * Math.pow(p, t.onePowerCurve);
}

// --- tip contact -------------------------------------------------------------------

// Where does the cue line meet the ball, and how far is the tip from it?
//   tip    {x,y,z}  cue tip position
//   dir    {x,y,z}  unit vector pointing from the butt toward the tip
//   center {x,y,z}  cue ball center
// Returns
//   hits       true if the cue line passes through the ball at all
//   entryDist  distance from the tip forward to the ball surface along the
//              cue line (negative = the tip is already inside the ball)
//   side       english: + right of center, as a fraction of R (matches
//              World.strike's spinSide)
//   vert       follow (+) / draw (-), fraction of R (World.strike's spinVert)
//   dirX/dirY  the cue direction flattened onto the cloth (unit), or 0,0 if
//              the cue points (almost) straight down/up
//   elevation  cue angle above horizontal, radians (+ = butt raised)
export function contactOffset(tip, dir, center, R) {
  // Vector from the tip to the center, split into along-cue and across-cue.
  const px = center.x - tip.x;
  const py = center.y - tip.y;
  const pz = center.z - tip.z;
  const along = px * dir.x + py * dir.y + pz * dir.z;
  // Offset of the cue LINE from the ball center (center -> closest point).
  const ox = tip.x + dir.x * along - center.x;
  const oy = tip.y + dir.y * along - center.y;
  const oz = tip.z + dir.z * along - center.z;
  const o2 = ox * ox + oy * oy + oz * oz;

  const h = Math.hypot(dir.x, dir.y);
  const out = {
    hits: o2 < R * R,
    entryDist: Infinity,
    side: 0,
    vert: 0,
    dirX: h > 1e-6 ? dir.x / h : 0,
    dirY: h > 1e-6 ? dir.y / h : 0,
    elevation: Math.atan2(-dir.z, h),
  };
  if (!out.hits) return out;
  out.entryDist = along - Math.sqrt(R * R - o2);

  // Axes across the cue: s = "right" (horizontal), u = "up" (perpendicular
  // to the cue in the vertical plane). s = d_h x z, u = s x d.
  const sx = out.dirY;
  const sy = -out.dirX;
  const ux = sy * dir.z;               // s x d with s.z = 0
  const uy = -sx * dir.z;
  const uz = sx * dir.y - sy * dir.x;
  const ul = Math.hypot(ux, uy, uz) || 1;
  out.side = (ox * sx + oy * sy) / R;
  out.vert = (ox * ux + oy * uy + oz * uz) / ul / R;
  return out;
}

// --- stroke speed -------------------------------------------------------------------

// Feed it the cue's position along its own axis every frame; it returns a
// smoothed speed (least-squares slope over the last few samples). Using the
// slope instead of the last frame's difference hides tracking jitter.
export class StrokeTracker {
  constructor(samples = CUE_TUNING_DEFAULTS.strokeSamples) {
    this.n = Math.max(2, samples);
    this.t = [];
    this.s = [];
  }

  reset() { this.t.length = 0; this.s.length = 0; }

  push(time, pos) {
    this.t.push(time);
    this.s.push(pos);
    while (this.t.length > this.n) { this.t.shift(); this.s.shift(); }
  }

  // m/s, positive = moving toward the tip end.
  speed() {
    const n = this.t.length;
    if (n < 2) return 0;
    let mt = 0;
    let ms = 0;
    for (let i = 0; i < n; i++) { mt += this.t[i]; ms += this.s[i]; }
    mt /= n; ms /= n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const dt = this.t[i] - mt;
      num += dt * (this.s[i] - ms);
      den += dt * dt;
    }
    return den > 1e-12 ? num / den : 0;
  }
}

// --- aim smoothing ------------------------------------------------------------------

// "1 Euro" filter (Casiez et al., 2012) for an ANGLE in radians: a low-pass
// filter whose cutoff rises with speed, so slow jitter is smoothed hard and
// fast deliberate motion passes with little lag. Angles are unwrapped, so
// crossing +-pi is fine.
export class AngleFilter {
  constructor(minCutoff = 1, beta = 0, dCutoff = 1) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() { this.x = null; this.dx = 0; this.t = 0; }

  // value: raw angle (rad), t: time (s). Returns the filtered angle.
  filter(value, t) {
    if (this.x === null) { this.x = value; this.t = t; this.dx = 0; return value; }
    const dt = t - this.t;
    if (!(dt > 0)) return this.x;
    this.t = t;
    // Unwrap relative to the current estimate.
    const v = this.x + Math.atan2(Math.sin(value - this.x), Math.cos(value - this.x));
    const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.dx += alpha(this.dCutoff) * ((v - this.x) / dt - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff) * (v - this.x);
    return this.x;
  }
}

// --- aim guide -------------------------------------------------------------------------

// Straight-line prediction for the aim guide (no spin, no throw, no
// sliding curve: what a player would "see" when aiming).
//   balls  World.balls (or any [{ id, x, y, active }])
//   cue    the cue ball ({ x, y })
//   dirX, dirY  aim direction on the cloth (any length)
//   geo    World.geo (halfLength, halfWidth, R)
// Returns
//   { kind: 'ball', ghost:{x,y}, objectId, object:{x,y}, objDir:{x,y}, cueDir:{x,y}|null }
//   { kind: 'rail', end:{x,y} }       the cue ball reaches a cushion first
//   null                              no direction
export function predictAim(balls, cue, dirX, dirY, geo) {
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-9) return null;
  const dx = dirX / len;
  const dy = dirY / len;
  const R = geo.R;
  const D2 = 4 * R * R;

  // First object ball along the path.
  let best = Infinity;
  let hit = null;
  for (const b of balls) {
    if (!b.active || b === cue || (b.x === cue.x && b.y === cue.y)) continue;
    const px = b.x - cue.x;
    const py = b.y - cue.y;
    const tc = px * dx + py * dy;
    if (tc <= 0) continue;
    const perp2 = px * px + py * py - tc * tc;
    if (perp2 >= D2) continue;
    const t = tc - Math.sqrt(D2 - perp2);
    if (t >= 0 && t < best) { best = t; hit = b; }
  }

  // Where the cue ball center would meet a cushion line.
  const mx = geo.halfLength - R;
  const my = geo.halfWidth - R;
  const tx = dx > 0 ? (mx - cue.x) / dx : dx < 0 ? (-mx - cue.x) / dx : Infinity;
  const ty = dy > 0 ? (my - cue.y) / dy : dy < 0 ? (-my - cue.y) / dy : Infinity;
  const tRail = Math.max(0, Math.min(tx, ty));

  if (!hit || best > tRail) {
    return { kind: 'rail', end: { x: cue.x + dx * tRail, y: cue.y + dy * tRail } };
  }

  const gx = cue.x + dx * best;
  const gy = cue.y + dy * best;
  // Object ball leaves along the line of centers (ghost -> object).
  let nx = hit.x - gx;
  let ny = hit.y - gy;
  const nl = Math.hypot(nx, ny) || 1;
  nx /= nl; ny /= nl;
  // Stun cue ball leaves along the tangent line (perpendicular to n, on
  // the side it was heading). Full-ball hits have no tangent path.
  const along = dx * nx + dy * ny;
  let cx = dx - along * nx;
  let cy = dy - along * ny;
  const cl = Math.hypot(cx, cy);
  const cueDir = cl > 1e-3 ? { x: cx / cl, y: cy / cl } : null;
  return {
    kind: 'ball',
    ghost: { x: gx, y: gy },
    objectId: hit.id,
    object: { x: hit.x, y: hit.y },
    objDir: { x: nx, y: ny },
    cueDir,
  };
}

// --- miscue ------------------------------------------------------------------------------

// A miscue keeps the rough direction but loses most of the speed and all of
// the spin, with a small random deflection. `rand` returns 0..1 (pass a
// seeded function in tests; the game uses Math.random). The resulting
// strike is what gets logged, so replays stay exact.
export function miscue(strike, t = CUE_TUNING_DEFAULTS, rand = Math.random) {
  const a = ((rand() * 2 - 1) * t.miscueMaxAngleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return {
    dirX: strike.dirX * c - strike.dirY * s,
    dirY: strike.dirX * s + strike.dirY * c,
    speed: strike.speed * t.miscueSpeedFactor,
    spinSide: 0,
    spinVert: 0,
  };
}

export function isMiscue(side, vert, limit) {
  return Math.hypot(side, vert) > limit;
}
