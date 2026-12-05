// physics.js
// =============================================================================
// POOL BALL PHYSICS — pure, deterministic, no Three.js, no DOM.
//
// Runs identically in the browser and in Node (see test/physics.test.js).
// Imports only SPEC (plain numbers) for the table and ball dimensions.
//
// -----------------------------------------------------------------------------
// COORDINATES (physics frame, right-handed)
//   origin = center of the cloth
//   +x     = along the table length, toward the FOOT (where the rack sits)
//   +y     = across the width
//   +z     = up (out of the cloth)
// Units: meters, seconds, radians, mass = 1 (all balls weigh the same, so
// mass cancels out everywhere and impulses are "per unit mass" = m/s).
//
// The renderer maps this to Three.js as (x, y, z) -> (x, z, -y).
//
// -----------------------------------------------------------------------------
// BALL STATE
//   x, y          center position on the cloth plane
//   vx, vy        linear velocity
//   wx, wy, wz    angular velocity (rad/s). wx/wy = top/back spin components,
//                 wz = sidespin ("english"), positive = counter-clockwise
//                 seen from above.
// Balls never leave the plane (no jump or masse shots in v1).
//
// -----------------------------------------------------------------------------
// MOTION MODEL (per ball, every substep)
//   The key quantity is the SLIP velocity of the point where the ball touches
//   the cloth:  u = v + w x (0, 0, -R)  =  (vx - R*wy,  vy + R*wx)
//
//   SLIDING (|u| > 0): kinetic cloth friction (mu_s * g) acts against u. It
//     slows/redirects the ball AND changes its spin. For a solid sphere the
//     slip shrinks at 7/2 * mu_s * g, in a fixed direction, until it reaches
//     zero. This phase is what makes draw come back, follow push through and
//     stun shots stop: the cue ball keeps its spin through the collision and
//     the cloth converts it into motion afterwards.
//
//   ROLLING (u = 0): the ball rolls without slipping. Only the small rolling
//     resistance (mu_r * g, "cloth speed") slows it, and the spin is locked to
//     the velocity (wx = -vy/R, wy = vx/R).
//
//   SIDESPIN (wz) is independent of the above: it decays at a constant rate
//     from spinning friction (mu_sp) and only matters at collisions (cushions
//     and, slightly, object balls).
//
// COLLISIONS
//   Ball-ball: equal-mass impulse along the line of centers with restitution
//     e_b, plus a small friction impulse along the contact tangent (capped by
//     mu_b * normal impulse). That friction is the "throw" on cut shots and
//     the small transfer of english to the object ball.
//
//   Ball-cushion: the cushion nose touches the ball ABOVE its center
//     (nose height = 63.5% of diameter), so the contact point sits up at
//     angle theta. Normal impulse with restitution e_c, plus friction at that
//     contact point (capped by mu_c * normal impulse). Friction at a raised
//     contact is what lets english change the rebound angle and lets follow
//     / draw "bite" off a rail.
//
//   Cushions are line segments along the cushion noses plus the angled pocket
//   jaws. Hitting a segment end behaves like hitting a rounded point, so near
//   misses rattle off the jaw tips naturally (lip-outs).
//
// POCKETS
//   A capture circle at each pocket center with radius = half the pocket
//   mouth (4.5" corners, 5" sides, from SPEC). A ball whose CENTER enters the
//   circle drops. The jaws stop balls that come in at bad angles, so too-thin
//   approaches and fast rattles bounce out instead of falling.
//
// TIMESTEP
//   Fixed 480 Hz substeps (TUNING.substepHz). Each substep integrates motion
//   and then resolves contacts in a FIXED order, so the same shot from the
//   same layout gives bit-identical results every time. At 480 Hz a 10 m/s
//   break moves 2.1 cm per step, less than a ball radius, so nothing can
//   tunnel through a ball or a cushion. The renderer interpolates between
//   the last two substeps (see advance()).
//
// EVENTS (consumed by the Phase 4 rules; physics never decides turns/fouls)
//   See the EVENTS section near the World class for the full list.
// =============================================================================

import { SPEC } from './spec.js';

// =============================================================================
// TUNING — every knob that changes how the game FEELS.
// The debug panel edits a live copy of this; nothing here is cached, so a
// change takes effect on the very next substep.
// =============================================================================
export const TUNING_DEFAULTS = Object.freeze({
  // Gravity. Only here so friction coefficients can be real-world values.
  gravity: 9.81,                 // m/s^2

  // Cloth friction while the ball SLIDES (after the cue hit or a collision,
  // before natural roll). Typical cloth 0.15-0.25. Higher = draw/follow
  // "take" sooner and over a shorter distance.
  slidingFriction: 0.20,         // mu_s

  // Rolling resistance = "cloth speed". 0.010 is a normal medium-fast cloth:
  // a ball rolling 1 m/s travels ~5 m. Lower = faster cloth, balls roll
  // further. The most noticeable single setting.
  rollingFriction: 0.010,        // mu_r

  // Spinning friction about the vertical axis = how fast english dies off.
  // Expressed as a coefficient; the sidespin decel is 5*mu_sp*g/(2R) rad/s^2
  // (about 11 rad/s^2 at the default). Higher = english fades sooner.
  spinFriction: 0.0127,          // mu_sp

  // Ball-ball: coefficient of restitution (1 = perfectly elastic).
  // Phenolic balls are ~0.92-0.98.
  ballRestitution: 0.95,         // e_b

  // Ball-ball friction = THROW. Caps the tangential impulse at mu_b times
  // the normal impulse. 0.05 gives ~1-3 degrees of throw on a stun cut shot,
  // like real (clean) balls. 0 = no throw at all.
  ballFriction: 0.05,            // mu_b ("throw coefficient")

  // Cushion: restitution of the rubber. 0.75-0.85 for good cushions.
  cushionRestitution: 0.80,      // e_c

  // Cushion: friction between ball and cushion cloth at the contact point.
  // Higher = english bends the rebound more, rail-first follow/draw bite more.
  cushionFriction: 0.20,         // mu_c

  // Fixed physics rate. Do not lower below ~300 or break shots may tunnel.
  substepHz: 480,

  // Never run more than this many substeps per rendered frame. If the frame
  // rate collapses the simulation slows down instead of freezing the page.
  maxSubstepsPerFrame: 24,

  // A rolling ball slower than this (and with little sidespin) is put to
  // sleep: velocities zeroed, skipped until something hits it. Keeps the
  // shot from ending with an endless sub-millimeter creep.
  sleepSpeed: 0.005,             // m/s
  sleepSpin: 0.5,                // rad/s: sidespin must also be below this

  // Cue tip offset limit, as a fraction of the ball radius. Beyond ~0.5 R a
  // real cue miscues; strike() clamps to this.
  maxTipOffset: 0.5,

  // Fastest strike we accept (m/s). A hard pro break is ~9-11 m/s.
  maxStrikeSpeed: 11,
});

export function createTuning(overrides = {}) {
  return { ...TUNING_DEFAULTS, ...overrides };
}

// =============================================================================
// Ball identities
// =============================================================================
export const CUE = 0;
export const BALL_COUNT = 16;
export const ballKind = (id) => (id === 0 ? 'cue' : id === 8 ? 'eight' : id < 8 ? 'solid' : 'stripe');

// Fixed, legal 8-ball rack (8 in the middle, a solid and a stripe in the two
// back corners). Fixed so the same break is reproducible; randomize the order
// in the rules phase if wanted. Row 0 is the apex on the foot spot.
export const RACK_ORDER = [
  [1],
  [10, 2],
  [3, 8, 11],
  [12, 4, 13, 5],
  [6, 14, 7, 15, 9],
];

// =============================================================================
// Table geometry, derived from SPEC (same numbers table.js draws with)
// =============================================================================
export function buildTableGeometry(spec = SPEC) {
  const T = spec.table;
  const R = spec.ball.radius;
  const L2 = T.playLength / 2;
  const W2 = T.playWidth / 2;
  const cw = T.cushionWidth;
  const dC = T.cornerPocketMouth / Math.SQRT2;   // nose end distance from corner
  const dS = T.sidePocketMouth / 2;              // nose end distance from side pocket center
  const jS = T.sideJawSetback;

  // Cushion pieces as plan-view quads: [noseStart, noseEnd, backEnd, backStart].
  // Identical to table.js (which uses Three's z = -y; the table is symmetric
  // in y, so the same formulas apply).
  const pieces = [];
  for (const s of [-1, 1]) {
    for (const sx of [-1, 1]) {
      pieces.push([
        [sx * (L2 - dC), s * W2],
        [sx * dS, s * W2],
        [sx * (dS - jS), s * (W2 + cw)],
        [sx * (L2 - dC + cw), s * (W2 + cw)],
      ]);
    }
    pieces.push([
      [s * L2, -(W2 - dC)],
      [s * L2, W2 - dC],
      [s * (L2 + cw), W2 - dC + cw],
      [s * (L2 + cw), -(W2 - dC + cw)],
    ]);
  }

  // Collision segments: the nose edge and the two jaw faces of every piece.
  // (The back edge sits against the rail and can't be reached.)
  const segments = [];
  for (const [n0, n1, b1, b0] of pieces) {
    segments.push(makeSegment(n0, n1));   // nose
    segments.push(makeSegment(n0, b0));   // jaw at the n0 end
    segments.push(makeSegment(n1, b1));   // jaw at the n1 end
  }

  // Pockets: capture circle at the pocket center, radius = half the mouth.
  const pockets = [];
  let id = 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      pockets.push({
        id: id++, kind: 'corner',
        x: sx * (L2 + T.cornerPocketOffset), y: sy * (W2 + T.cornerPocketOffset),
        captureRadius: T.cornerPocketMouth / 2,
      });
    }
  }
  for (const sy of [-1, 1]) {
    pockets.push({
      id: id++, kind: 'side',
      x: 0, y: sy * (W2 + T.sidePocketOffset),
      captureRadius: T.sidePocketMouth / 2,
    });
  }

  // Cushion contact height: nose height above the cloth, relative to center.
  // sinTheta > 0 means the cushion touches above the ball's equator.
  const noseHeight = spec.ball.diameter * T.cushionNoseRatio;
  const sinTheta = (noseHeight - R) / R;

  return {
    R,
    halfLength: L2,
    halfWidth: W2,
    cushionWidth: cw,
    segments,
    pockets,
    sinTheta,
    cosTheta: Math.sqrt(1 - sinTheta * sinTheta),
    footSpot: { x: T.playLength / 4, y: 0 },
    headString: -T.playLength / 4,
  };
}

function makeSegment([ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  return { ax, ay, bx, by, dx, dy, lenSq: dx * dx + dy * dy };
}

// =============================================================================
// EVENTS
// -----------------------------------------------------------------------------
// world.on(type, handler) subscribes; it returns an unsubscribe function.
// Handlers are called synchronously during world.advance()/step(), in the
// order things happen. Every event object carries `type`, `time` (simulation
// seconds since the world was created) and `shot` (shot number, 1-based).
//
//   'shotStart'    { cueSpeed, spinSide, spinVert }   strike() was called
//   'firstContact' { ballId }      first object ball the cue ball touched
//                                   this shot (fires at most once per shot)
//   'rail'         { ballId, afterFirstContact, speed, x, y }   a ball hit a
//                                   cushion (speed = into the cushion).
//                                   afterFirstContact is true once the cue
//                                   ball has touched any object ball.
//   'collision'    { a, b, speed, x, y }   any ball-ball hit (for sound)
//   'pocket'       { ballId, pocketId, pocketKind, order }   ball dropped.
//                                   order = 1, 2, 3... within the shot.
//   'cuePocketed'  { pocketId }    the cue ball dropped (scratch); also
//                                   reported as a normal 'pocket' event.
//   'offTable'     { ballId }      a ball left the playing area some other
//                                   way (should not happen without jumps;
//                                   reported so rules can treat it as a foul)
//   'shotEnd'      summary: every ball has stopped or dropped.
//       { firstContact: ballId|null,
//         pocketed: [ballId...]          in the order they dropped,
//         railAfterFirstContact: bool,
//         railBallsAfterContact: [ballId...] distinct balls that hit a rail
//                                         after first contact,
//         cuePocketed: bool,
//         offTable: [ballId...] }
//
// Phase 4 rules should consume ONLY these events and world.getBalls();
// physics never decides fouls, turns, or ball-in-hand.
// =============================================================================

// =============================================================================
// World
// =============================================================================
export class World {
  constructor({ tuning = createTuning(), spec = SPEC } = {}) {
    this.tuning = tuning;              // live object: edit fields any time
    this.geo = buildTableGeometry(spec);
    this.R = this.geo.R;
    this.time = 0;
    this.accumulator = 0;
    this.listeners = new Map();
    this.shotNumber = 0;
    this.shot = null;                  // per-shot record while balls are moving
    this.balls = [];
    for (let id = 0; id < BALL_COUNT; id++) this.balls.push(newBall(id));
    this.rack();
  }

  // --- events ---------------------------------------------------------------
  on(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
    return () => this.listeners.get(type).delete(handler);
  }

  emit(type, data = {}) {
    const set = this.listeners.get(type);
    if (!set || set.size === 0) return;
    const ev = { type, time: this.time, shot: this.shotNumber, ...data };
    for (const h of set) h(ev);
  }

  // --- setup ------------------------------------------------------------------
  // Standard triangle rack, apex on the foot spot, cue ball behind the head
  // string. `gap` is the space between neighboring balls (a real rack is
  // tight but never perfect; a tiny gap keeps the break well defined).
  rack({ gap = 0.0002 } = {}) {
    const R = this.R;
    const { footSpot } = this.geo;
    const d = 2 * R + gap;
    const rowStep = d * Math.sqrt(3) / 2;
    for (const b of this.balls) resetBall(b);
    RACK_ORDER.forEach((row, i) => {
      row.forEach((id, j) => {
        const b = this.balls[id];
        b.x = footSpot.x + i * rowStep;
        b.y = (j - i / 2) * d;
      });
    });
    this.placeCueBall();
    for (const b of this.balls) { b.px = b.x; b.py = b.y; }
    this.shot = null;
    this.accumulator = 0;
  }

  // Put the cue ball at (x, y); by default behind the head string (rack).
  // Slides sideways if something is in the way. Ball in hand
  // (js/ball-in-hand.js) checks the spot first, so it lands exactly there.
  placeCueBall(x = this.geo.headString - 0.12, y = 0) {
    const cue = this.balls[CUE];
    resetBall(cue);
    const R = this.R;
    for (let k = 0; k < 40; k++) {
      const ty = y + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 2.2 * R;
      if (Math.abs(ty) > this.geo.halfWidth - R) continue;
      const blocked = this.balls.some((o) => o !== cue && o.active
        && (o.x - x) ** 2 + (o.y - ty) ** 2 < (2 * R) ** 2);
      if (!blocked) { cue.x = x; cue.y = ty; break; }
    }
    cue.px = cue.x;
    cue.py = cue.y;
  }

  // Put an object ball back on the table (rules: a re-spotted 8). It goes on
  // the foot spot, or if that is taken, as close behind it (toward the foot
  // rail) as it fits; if the whole line is blocked, in front of the spot.
  spotBall(id) {
    const b = this.balls[id];
    if (!b || id === CUE) return false;
    resetBall(b);
    const R = this.R;
    const { footSpot, halfLength } = this.geo;
    const free = (x) => this.balls.every((o) => o === b || !o.active
      || (o.x - x) ** 2 + (o.y - footSpot.y) ** 2 >= (2 * R + 0.001) ** 2);
    let x = footSpot.x;
    const step = R / 4;
    for (let tx = footSpot.x; tx <= halfLength - R; tx += step) if (free(tx)) { x = tx; break; }
    if (!free(x)) for (let tx = footSpot.x; tx >= 0; tx -= step) if (free(tx)) { x = tx; break; }
    b.x = b.px = x;
    b.y = b.py = footSpot.y;
    return true;
  }

  // --- layouts (shot log / replay) ------------------------------------------
  // A layout is the resting state of every ball: [{ id, x, y, state }].
  // Only meaningful between shots (all balls asleep).
  getLayout() {
    return this.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, state: b.state }));
  }

  setLayout(layout) {
    for (const b of this.balls) {
      resetBall(b);
      b.active = false;
      b.state = 'offTable';
    }
    for (const { id, x, y, state } of layout) {
      const b = this.balls[id];
      if (!b) continue;
      // Balls that were already down are simply off the table now
      // (no pocket to animate a drop into).
      b.active = !state || state === 'onTable';
      b.state = b.active ? 'onTable' : 'offTable';
      b.x = b.px = x;
      b.y = b.py = y;
    }
    this.shot = null;
    this.accumulator = 0;
  }

  // --- the cue strike -----------------------------------------------------------
  // dirX, dirY: shot direction on the table (any length, normalized here)
  // speed:     cue ball speed right after the hit (m/s)
  // spinSide:  tip offset left/right of center, fraction of R (+ = right
  //            english, makes the ball spin counter-clockwise seen from above)
  // spinVert:  tip offset above/below center, fraction of R (+ = follow,
  //            - = draw). 0.4 R above center gives natural roll immediately.
  // The cue is assumed level. No squirt / swerve in v1.
  strike({ dirX, dirY, speed, spinSide = 0, spinVert = 0 }) {
    const cue = this.balls[CUE];
    if (!cue.active) return false;
    const len = Math.hypot(dirX, dirY);
    if (len < 1e-9) return false;
    const T = this.tuning;
    const dx = dirX / len;
    const dy = dirY / len;
    const v = Math.max(0, Math.min(speed, T.maxStrikeSpeed));

    // Clamp the tip offset to the miscue limit.
    let a = spinSide;
    let b = spinVert;
    const off = Math.hypot(a, b);
    if (off > T.maxTipOffset) { a *= T.maxTipOffset / off; b *= T.maxTipOffset / off; }

    // Impulse J = v (per unit mass) along d, at contact offset
    // r = R (a*s + b*z - c*d) where s = d x z is "right". Angular impulse
    // r x J / I with I = 2/5 R^2 gives:
    //   sidespin  wz = 5 v a / (2R)
    //   top/back  w  = 5 v b / (2R) about (z x d) = (-dy, dx, 0)
    const k = (5 * v) / (2 * this.R);
    cue.vx = dx * v;
    cue.vy = dy * v;
    cue.wx = -dy * k * b;
    cue.wy = dx * k * b;
    cue.wz = k * a;
    cue.asleep = false;

    this.shotNumber++;
    this.shot = {
      firstContact: null,
      pocketed: [],
      railAfterFirstContact: false,
      railBallsAfterContact: new Set(),
      cuePocketed: false,
      offTable: [],
    };
    this.emit('shotStart', { cueSpeed: v, spinSide: a, spinVert: b });
    return true;
  }

  // --- time ---------------------------------------------------------------------
  // Advance by a real frame time. Runs whole fixed substeps and returns the
  // interpolation factor alpha in [0, 1): render each ball at
  //   prev + (current - prev) * alpha   (see getRenderPosition)
  advance(frameDt) {
    const T = this.tuning;
    const h = 1 / T.substepHz;
    if (this.allAsleep()) {
      // Nothing moving: don't burn CPU, and snap interpolation to current.
      this.accumulator = 0;
      for (const b of this.balls) { b.px = b.x; b.py = b.y; }
      this.maybeEndShot();
      return 0;
    }
    this.accumulator += frameDt;
    let steps = 0;
    while (this.accumulator >= h && steps < T.maxSubstepsPerFrame) {
      this.step(h);
      this.accumulator -= h;
      steps++;
    }
    // Hit the cap: drop the backlog (slow motion beats a death spiral).
    if (steps >= T.maxSubstepsPerFrame) this.accumulator = 0;
    return this.accumulator / h;
  }

  // Run until everything stops (used by tests and tools). Returns seconds simulated.
  runUntilStopped(maxSeconds = 60) {
    const h = 1 / this.tuning.substepHz;
    const start = this.time;
    while (!this.allAsleep() && this.time - start < maxSeconds) this.step(h);
    this.maybeEndShot();
    return this.time - start;
  }

  // One fixed substep. Order matters for determinism and must not change
  // casually: 1) motion  2) ball-ball  3) cushions  4) pockets  5) sleep.
  step(h) {
    const balls = this.balls;
    for (const b of balls) { b.px = b.x; b.py = b.y; }

    for (const b of balls) if (b.active && !b.asleep) this.integrate(b, h);

    // Ball-ball, every pair once, fixed order. Two sleeping balls can't
    // collide with each other, so those pairs are skipped.
    const R2 = 2 * this.R;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a.active) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (!b.active || (a.asleep && b.asleep)) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < R2 * R2) this.collideBalls(a, b, h);
      }
    }

    // Cushions and pockets only matter near the edge of the cloth.
    const g = this.geo;
    const innerX = g.halfLength - this.R;
    const innerY = g.halfWidth - this.R;
    for (const b of balls) {
      if (!b.active || b.asleep) continue;
      if (Math.abs(b.x) < innerX && Math.abs(b.y) < innerY) continue;
      this.collideCushions(b);
      this.checkPockets(b);
    }

    this.time += h;
    this.maybeEndShot();
  }

  // --- motion between collisions ------------------------------------------------
  integrate(b, h) {
    const T = this.tuning;
    const R = this.R;
    const g = T.gravity;

    // Slip of the contact point with the cloth.
    const ux = b.vx - R * b.wy;
    const uy = b.vy + R * b.wx;
    const uMag = Math.hypot(ux, uy);

    if (uMag > 1e-6) {
      // SLIDING. Friction "impulse" this substep (per unit mass). For a
      // solid sphere, 1 unit of it reduces slip by 7/2 units, so never apply
      // more than uMag / 3.5 or the slip would overshoot past zero.
      const j = Math.min(T.slidingFriction * g * h, uMag / 3.5);
      const nx = ux / uMag;
      const ny = uy / uMag;
      b.vx -= j * nx;
      b.vy -= j * ny;
      // Torque from friction at the bottom contact: dw = (r x F) / I.
      b.wx -= (2.5 * j * ny) / R;
      b.wy += (2.5 * j * nx) / R;
    } else {
      // ROLLING. Rolling resistance slows the ball; spin follows velocity.
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 0) {
        const newSpeed = Math.max(0, speed - T.rollingFriction * g * h);
        const s = newSpeed / speed;
        b.vx *= s;
        b.vy *= s;
      }
      b.wx = -b.vy / R;
      b.wy = b.vx / R;
    }

    // Sidespin decays on its own (spinning friction at the contact patch).
    if (b.wz !== 0) {
      const dec = ((5 * T.spinFriction * g) / (2 * R)) * h;
      b.wz = Math.abs(b.wz) <= dec ? 0 : b.wz - Math.sign(b.wz) * dec;
    }

    b.x += b.vx * h;
    b.y += b.vy * h;

    // Sleep: rolling (not sliding), nearly stopped, little sidespin left.
    if (uMag <= 1e-6 && Math.hypot(b.vx, b.vy) < T.sleepSpeed && Math.abs(b.wz) < T.sleepSpin) {
      b.vx = b.vy = b.wx = b.wy = b.wz = 0;
      b.asleep = true;
    }
  }

  // --- ball vs ball -------------------------------------------------------------
  collideBalls(a, b, h) {
    const T = this.tuning;
    const R = this.R;
    const D = 2 * R;

    // We only notice a contact after the balls already overlap (by up to one
    // substep of travel). Using that overlapped position for the line of
    // centers would bend cut angles by a degree or more at normal speeds, so
    // first REWIND both balls along their velocities to the exact moment they
    // touched: solve |p - s*w| = 2R for s >= 0, with p = relative position,
    // w = relative velocity. After the impulse we replay the same time s with
    // the new velocities, so no time is lost.
    let px = b.x - a.x;
    let py = b.y - a.y;
    const wx = b.vx - a.vx;
    const wy = b.vy - a.vy;
    const ww = wx * wx + wy * wy;
    let rewind = 0;
    if (ww > 1e-12) {
      const pw = px * wx + py * wy;
      const disc = pw * pw - ww * (px * px + py * py - D * D);
      if (disc >= 0) {
        rewind = (pw + Math.sqrt(disc)) / ww;
        rewind = rewind < 0 ? 0 : rewind > h ? h : rewind;
      }
    }
    if (rewind > 0) {
      a.x -= a.vx * rewind; a.y -= a.vy * rewind;
      b.x -= b.vx * rewind; b.y -= b.vy * rewind;
      px = b.x - a.x;
      py = b.y - a.y;
    }

    let dist = Math.hypot(px, py);
    let nx;
    let ny;
    if (dist < 1e-9) { nx = 1; ny = 0; dist = 0; } else { nx = px / dist; ny = py / dist; }

    // If they still overlap (resting contact, or a rewind capped at one
    // substep), push apart evenly so no shot ever ends with balls inside
    // each other.
    if (dist < D) {
      const overlap = D - dist;
      a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
      b.x += nx * overlap / 2; b.y += ny * overlap / 2;
    }

    // Approach speed along the line of centers (a toward b).
    const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (vn <= 0) {
      // Separating already: undo the rewind and leave velocities alone.
      if (rewind > 0) {
        a.x += a.vx * rewind; a.y += a.vy * rewind;
        b.x += b.vx * rewind; b.y += b.vy * rewind;
      }
      return;
    }

    a.asleep = false;
    b.asleep = false;

    // Tangential slip at the contact point, measured BEFORE the impulse:
    // s = (va - vb).t + R (wz_a + wz_b), t = (-ny, nx). This is what friction
    // (throw) acts against. Vertical slip from top/back spin is ignored
    // because balls are kept on the plane.
    const tx = -ny;
    const ty = nx;
    const slip = (a.vx - b.vx) * tx + (a.vy - b.vy) * ty + R * (a.wz + b.wz);

    // Normal impulse, equal masses.
    const jn = ((1 + T.ballRestitution) / 2) * vn;
    a.vx -= jn * nx; a.vy -= jn * ny;
    b.vx += jn * nx; b.vy += jn * ny;

    // Friction impulse (throw). One unit of it changes the slip by 7 units
    // (both balls' linear + angular response), so slip/7 stops it fully;
    // otherwise Coulomb-limited by mu_b * jn.
    if (Math.abs(slip) > 1e-9) {
      const jt = Math.min(T.ballFriction * jn, Math.abs(slip) / 7) * Math.sign(slip);
      a.vx -= jt * tx; a.vy -= jt * ty;
      b.vx += jt * tx; b.vy += jt * ty;
      // Both balls get the same change in sidespin (n x t = +z for both).
      const dwz = (-2.5 * jt) / R;
      a.wz += dwz;
      b.wz += dwz;
    }

    // Replay the rewound time with the post-collision velocities.
    if (rewind > 0) {
      a.x += a.vx * rewind; a.y += a.vy * rewind;
      b.x += b.vx * rewind; b.y += b.vy * rewind;
    }

    // For sound: every ball-ball hit with its closing speed (no effect on
    // the simulation; nothing listens during AI look-ahead).
    if (this.listeners.has('collision')) {
      this.emit('collision', { a: a.id, b: b.id, speed: vn, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }

    const shot = this.shot;
    if (shot && shot.firstContact === null && (a.id === CUE || b.id === CUE)) {
      shot.firstContact = a.id === CUE ? b.id : a.id;
      this.emit('firstContact', { ballId: shot.firstContact });
    }
  }

  // --- ball vs cushion ------------------------------------------------------------
  collideCushions(b) {
    const R = this.R;
    for (const s of this.geo.segments) {
      // Closest point on the segment to the ball center.
      let t = ((b.x - s.ax) * s.dx + (b.y - s.ay) * s.dy) / s.lenSq;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = s.ax + s.dx * t;
      const cy = s.ay + s.dy * t;
      const ox = b.x - cx;
      const oy = b.y - cy;
      const d2 = ox * ox + oy * oy;
      if (d2 >= R * R || d2 < 1e-18) continue;
      const d = Math.sqrt(d2);
      const nx = ox / d;           // cushion -> ball
      const ny = oy / d;
      // Push out to exactly touching.
      b.x = cx + nx * R;
      b.y = cy + ny * R;
      const vIn = -(b.vx * nx + b.vy * ny);
      if (vIn > 0) this.bounceCushion(b, nx, ny, vIn);
    }
  }

  bounceCushion(b, nx, ny, vIn) {
    const T = this.tuning;
    const R = this.R;
    const { sinTheta, cosTheta } = this.geo;

    // Contact point relative to the ball center, 3D: into the cushion and up.
    const rx = -R * cosTheta * nx;
    const ry = -R * cosTheta * ny;
    const rz = R * sinTheta;

    // Slip velocity of the ball surface at the contact (before the impulse):
    // u = v + w x r   (v has no z component)
    let ux = b.vx + (b.wy * rz - b.wz * ry);
    let uy = b.vy + (b.wz * rx - b.wx * rz);
    let uz = b.wx * ry - b.wy * rx;
    // Remove the part along the contact normal (d = -r/R); keep tangential.
    const dX = -rx / R;
    const dY = -ry / R;
    const dZ = -rz / R;
    const un = ux * dX + uy * dY + uz * dZ;
    ux -= un * dX; uy -= un * dY; uz -= un * dZ;
    const uMag = Math.hypot(ux, uy, uz);

    // Normal impulse (horizontal): bounce back with restitution e_c.
    const jn = (1 + T.cushionRestitution) * vIn;
    b.vx += jn * nx;
    b.vy += jn * ny;

    // Friction at the raised contact. One unit of tangential impulse changes
    // slip by 1 + R^2/I = 3.5 units, so cap at uMag/3.5 (stop slipping) or
    // the Coulomb limit mu_c * jn.
    if (uMag > 1e-9) {
      const jt = Math.min(T.cushionFriction * jn, uMag / 3.5);
      const Px = (-jt * ux) / uMag;
      const Py = (-jt * uy) / uMag;
      const Pz = (-jt * uz) / uMag;
      b.vx += Px;              // vertical part (Pz) is absorbed by the cloth
      b.vy += Py;
      // dw = (r x P) / I,  I = 2/5 R^2
      const k = 2.5 / (R * R);
      b.wx += k * (ry * Pz - rz * Py);
      b.wy += k * (rz * Px - rx * Pz);
      b.wz += k * (rx * Py - ry * Px);
    }
    b.asleep = false;

    const shot = this.shot;
    if (shot) {
      const after = shot.firstContact !== null;
      if (after) {
        shot.railAfterFirstContact = true;
        shot.railBallsAfterContact.add(b.id);
      }
      if (vIn > 0.01) this.emit('rail', { ballId: b.id, afterFirstContact: after, speed: vIn, x: b.x, y: b.y });
    }
  }

  // --- pockets ---------------------------------------------------------------------
  checkPockets(b) {
    for (const p of this.geo.pockets) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy < p.captureRadius * p.captureRadius) {
        this.removeBall(b, 'pocketed', p);
        return;
      }
    }
    // Safety net: center beyond the cushion back line without being captured
    // means it left the table (shouldn't happen on a flat table, but rules
    // need to hear about it if it ever does).
    const g = this.geo;
    if (Math.abs(b.x) > g.halfLength + g.cushionWidth || Math.abs(b.y) > g.halfWidth + g.cushionWidth) {
      this.removeBall(b, 'offTable', null);
    }
  }

  removeBall(b, how, pocket) {
    b.active = false;
    b.asleep = true;
    b.state = how;
    b.pocketId = pocket ? pocket.id : -1;
    b.dropSpeed = Math.hypot(b.vx, b.vy);
    b.vx = b.vy = b.wx = b.wy = b.wz = 0;
    const shot = this.shot;
    if (how === 'pocketed') {
      if (shot) shot.pocketed.push(b.id);
      this.emit('pocket', {
        ballId: b.id, pocketId: pocket.id, pocketKind: pocket.kind,
        order: shot ? shot.pocketed.length : 0,
      });
      if (b.id === CUE) {
        if (shot) shot.cuePocketed = true;
        this.emit('cuePocketed', { pocketId: pocket.id });
      }
    } else {
      if (shot) shot.offTable.push(b.id);
      this.emit('offTable', { ballId: b.id });
    }
  }

  // --- queries ------------------------------------------------------------------------
  allAsleep() {
    for (const b of this.balls) if (b.active && !b.asleep) return false;
    return true;
  }

  maybeEndShot() {
    if (!this.shot || !this.allAsleep()) return;
    const s = this.shot;
    this.shot = null;
    this.emit('shotEnd', {
      firstContact: s.firstContact,
      pocketed: s.pocketed.slice(),
      railAfterFirstContact: s.railAfterFirstContact,
      railBallsAfterContact: [...s.railBallsAfterContact],
      cuePocketed: s.cuePocketed,
      offTable: s.offTable.slice(),
    });
  }

  isShotInProgress() { return this.shot !== null; }

  getBalls() { return this.balls; }

  // Interpolated render position (alpha from advance()).
  getRenderPosition(b, alpha, out = { x: 0, y: 0 }) {
    out.x = b.px + (b.x - b.px) * alpha;
    out.y = b.py + (b.y - b.py) * alpha;
    return out;
  }

  maxSpeed() {
    let m = 0;
    for (const b of this.balls) if (b.active) m = Math.max(m, Math.hypot(b.vx, b.vy));
    return m;
  }
}

function newBall(id) {
  const b = { id, kind: ballKind(id) };
  resetBall(b);
  return b;
}

function resetBall(b) {
  b.x = 0; b.y = 0; b.px = 0; b.py = 0;
  b.vx = 0; b.vy = 0;
  b.wx = 0; b.wy = 0; b.wz = 0;
  b.active = true;        // on the table and simulated
  b.asleep = true;        // at rest, skipped until hit
  b.state = 'onTable';    // 'onTable' | 'pocketed' | 'offTable'
  b.pocketId = -1;
  b.dropSpeed = 0;
}
