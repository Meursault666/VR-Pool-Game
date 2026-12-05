// ai.js
// =============================================================================
// CPU OPPONENT — pure, no Three.js, no DOM (test/ai.test.js runs it in Node).
//
// It plays fair: it sees the same ball positions a player sees, shoots
// through the same World.strike() with the same { dirX, dirY, speed,
// spinSide, spinVert } a human cue produces, and its shots go through the
// same rules (js/rules.js). Difficulty is only (1) how well it CHOOSES and
// (2) how much its EXECUTION wobbles (gaussian aim / speed / spin error,
// applied after the choice). The physics is never different.
//
// How it chooses:
//   1. Ball in hand: try spots straight behind makeable shots (plus a coarse
//      grid, limited to behind the head string when required) and keep the
//      one with the best shot.
//   2. Candidates: every legal target x every pocket (ghost-ball aim). A
//      shot is dropped if the cue ball's path to the ghost ball or the
//      object ball's path to the pocket is blocked (with a small margin:
//      near-misses are allowed), if the cut is too thin, or if the pocket is
//      approached at an angle its jaws would reject. Hard also tries
//      one-rail banks.
//   3. Each candidate gets a make chance from geometry: how big the pocket
//      looks from the object ball, divided by how much an aim error is
//      magnified by the cut and the distances, against this level's aim
//      wobble. Speed comes from the distances (soft short, firm long).
//   4. Medium / Hard SIMULATE the best few with the real physics (headless,
//      deterministic) and judge the outcome with a copy of the real rules:
//      fouls and lost racks are thrown out, and where the cue ball stops is
//      scored by the best shot it leaves (position play). Hard also tries a
//      few speeds / follow / draw and nudges the aim to allow for throw.
//   5. If nothing is a good enough shot, Medium / Hard play a SAFETY: hit a
//      legal ball (directly or off one rail) softly and leave the opponent
//      the worst possible shot. Easy never plays safe; it just picks
//      something (sometimes a poor choice) and swings.
//
// The search is a generator that yields often, so the game can spread it
// over many frames during the "thinking" pause (no frame hitch on the
// Quest). Tests and tools run it straight through with decide().
// =============================================================================

import { World, CUE, TUNING_DEFAULTS } from './physics.js';
import { EIGHT } from './rules.js';
import { cueBallSpotProblem } from './placement.js';

// -----------------------------------------------------------------------------
// AI_TUNING — every difficulty knob, in one place. The desktop tuning panel
// edits a live copy (createAiTuning); copy good values back here.
// -----------------------------------------------------------------------------
export const AI_TUNING_DEFAULTS = Object.freeze({
  easy: Object.freeze({
    aimSigmaDeg: 2.5,       // aim wobble (gaussian sigma, degrees)
    speedError: 0.35,       // speed wobble (fraction, gaussian sigma)
    spinError: 0.04,        // tip offset wobble (fraction of R)
    pickTop: 0.5,           // choose randomly among this fraction of shots (<1) or the top N (>=1)
    position: 0,            // weight of the next shot when choosing (0 = none)
    safety: 0,              // 1 = plays safeties when nothing is on
    banks: 0,               // 1 = considers one-rail banks
    sims: 0,                // physics look-ahead budget (simulated shots)
    safetyBelow: 0,         // play safe when the best make chance is below this
    probe: 0,               // deg: test the aim this far either side and center it (0 = off)
  }),
  medium: Object.freeze({
    aimSigmaDeg: 0.8, speedError: 0.15, spinError: 0.03, pickTop: 3, position: 0.35, safety: 1, banks: 0, sims: 10,
    safetyBelow: 0.07, probe: 0,
  }),
  hard: Object.freeze({
    aimSigmaDeg: 0.25, speedError: 0.06, spinError: 0.015, pickTop: 1, position: 0.8, safety: 1, banks: 1, sims: 26,
    safetyBelow: 0.2, probe: 0.3,
  }),
  // Shared
  blockMargin: 0.003,       // m: a ball may graze this close to a path
  maxCutDeg: 80,            // thinner cuts are not attempted
});

export function createAiTuning(overrides = {}) {
  const t = JSON.parse(JSON.stringify(AI_TUNING_DEFAULTS));
  for (const [k, v] of Object.entries(overrides)) {
    if (v && typeof v === 'object') Object.assign(t[k], v); else t[k] = v;
  }
  return t;
}

export const AI_LEVEL_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

const DEG = Math.PI / 180;
const ROLL_DECEL = 0.12;          // m/s^2, effective (rolling + a little sliding)
const ARRIVE_SPEED = 0.5;         // object ball speed wanted at the pocket
const CORNER_DEPTH = 0.025;       // m past the cloth corner to aim corner shots at
const SIDE_DEPTH = 0.01;          // m past the side cushion line for side shots
const MAX_SPEED = 7.5;

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------
export function gaussian(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

// erf (Abramowitz-Stegun 7.1.26), enough for probabilities.
function erf(x) {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

const balls = (layout) => layout.map((b) => ({ id: b.id, x: b.x, y: b.y, active: !b.state || b.state === 'onTable' }));

// Distance from point (px, py) to segment a-b.
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

// Is the path of a ball (center a -> b) clear of every other ball?
function pathClear(bs, ax, ay, bx, by, skip1, skip2, R, margin) {
  const lim = 2 * R - margin;
  for (const o of bs) {
    if (!o.active || o.id === skip1 || o.id === skip2) continue;
    if (segDist(o.x, o.y, ax, ay, bx, by) < lim) return false;
  }
  return true;
}

// Where to send an object ball for each pocket, and how forgiving it is.
//   aim   point the object ball's center is sent to (inside the mouth)
//   axis  unit direction a ball travels when going straight in
//   half  usable half-width of the mouth for the ball's center
//   maxAngle  steeper approaches than this get rejected by the jaws
function pocketTargets(geo) {
  const R = geo.R;
  return geo.pockets.map((p) => {
    if (p.kind === 'corner') {
      const sx = Math.sign(p.x);
      const sy = Math.sign(p.y);
      const ax = { x: sx / Math.SQRT2, y: sy / Math.SQRT2 };
      // A point past the corner of the cloth, on the diagonal. Measured with
      // the physics: aiming this deep centers the window of angles that
      // drop for approaches along a rail too, not just down the diagonal.
      const aim = { x: sx * (geo.halfLength + CORNER_DEPTH), y: sy * (geo.halfWidth + CORNER_DEPTH) };
      return { id: p.id, kind: p.kind, aim, axis: ax, half: p.captureRadius - 0.55 * R, maxAngle: 58 * DEG };
    }
    const sy = Math.sign(p.y);
    return {
      id: p.id, kind: p.kind, aim: { x: 0, y: sy * (geo.halfWidth + SIDE_DEPTH) }, axis: { x: 0, y: sy },
      half: p.captureRadius - 0.5 * R, maxAngle: 42 * DEG,
    };
  });
}

// Cue speed (m/s) to send the object ball d2 meters at a cut, from d1 away.
export function shotSpeed(d1, d2, cut) {
  const vObjRoll = Math.sqrt(ARRIVE_SPEED * ARRIVE_SPEED + 2 * ROLL_DECEL * (d2 + 0.05));
  const vObj = vObjRoll * 1.25;                       // it starts sliding and loses some
  const vc = vObj / (0.975 * Math.max(0.2, Math.cos(cut)));
  const v0 = Math.sqrt(vc * vc + 2 * ROLL_DECEL * 1.4 * d1);
  return Math.min(MAX_SPEED, Math.max(0.7, v0));
}

// Chance (0..1) to make a shot with aim wobble sigma (radians).
function makeChance(d1, d2, cut, half, approach, sigma) {
  const effHalf = half * Math.cos(approach) - 0.002;
  if (effHalf <= 0) return 0;
  const tolObj = Math.atan(effHalf / Math.max(d2, 0.02));
  const tolAim = tolObj * 2 * 0.028575 * Math.cos(cut) / Math.max(d1, 0.06);
  return Math.max(0, erf(tolAim / (Math.max(sigma, 1e-4) * Math.SQRT2)));
}

// -----------------------------------------------------------------------------
// Candidate shots from a cue ball position (geometry only, no physics).
// Returns [{ target, pocket, dir:{x,y}, speed, cut, d1, d2, p, kind }]
// -----------------------------------------------------------------------------
export function findShots(bs, cue, targets, geo, { sigma, banks = false, tuning = AI_TUNING_DEFAULTS, phys = TUNING_DEFAULTS } = {}) {
  const R = geo.R;
  const throwMu = phys.ballFriction;
  const restitution = phys.ballRestitution;
  const margin = tuning.blockMargin;
  const maxCut = tuning.maxCutDeg * DEG;
  const out = [];
  const pts = pocketTargets(geo);
  const onCloth = (x, y) => Math.abs(x) <= geo.halfLength - R && Math.abs(y) <= geo.halfWidth - R;
  for (const id of targets) {
    const t = bs.find((b) => b.id === id && b.active);
    if (!t) continue;
    for (const pk of pts) {
      // Straight to the pocket, and (Hard) off each rail into it.
      const routes = [{ via: null, ax: pk.aim.x, ay: pk.aim.y, bank: false }];
      if (banks) {
        for (const r of railMirrors(geo, pk.aim)) routes.push({ ...r, bank: true });
      }
      for (const rt of routes) {
        const ux0 = rt.ax - t.x;
        const uy0 = rt.ay - t.y;
        const d2line = Math.hypot(ux0, uy0);
        if (d2line < 1e-6) continue;
        const ux = ux0 / d2line;
        const uy = uy0 / d2line;
        // Line of centers at contact. Cut shots THROW the object ball a
        // little toward the cue ball's direction (ball-ball friction, same
        // formula as physics.js for a ball without english), so aim the
        // contact that much the other way; two passes converge.
        let nx = ux;
        let ny = uy;
        let gx = 0;
        let gy = 0;
        let cx = 0;
        let cy = 0;
        let d1 = 0;
        let cut = 0;
        for (let pass = 0; pass < 3; pass++) {
          gx = t.x - nx * 2 * R;
          gy = t.y - ny * 2 * R;
          cx = gx - cue.x;
          cy = gy - cue.y;
          d1 = Math.hypot(cx, cy);
          if (d1 < 1e-6) break;
          cut = Math.acos(Math.max(-1, Math.min(1, (cx * nx + cy * ny) / d1)));
          if (pass === 2 || cut > maxCut) break;
          const thr = Math.atan(Math.min(throwMu, (2 * Math.tan(Math.min(cut, 1.5))) / (7 * (1 + restitution))));
          const side = Math.sign(ux * cy - uy * cx);       // which way the cue ball travels past
          const r = rot({ x: ux, y: uy }, -side * thr);
          nx = r.x;
          ny = r.y;
        }
        if (d1 < 1e-6 || !onCloth(gx, gy)) continue;
        if (cut > maxCut) continue;
        if (!pathClear(bs, cue.x, cue.y, gx, gy, CUE, id, R, margin)) continue;
        let d2 = d2line;
        let approach;
        let half = pk.half;
        if (rt.bank) {
          // Leg 1: object ball to the rail point; leg 2: rail to the pocket.
          const k = bankHit(t, rt, geo);
          if (!k || !pathClear(bs, t.x, t.y, k.x, k.y, CUE, id, R, margin)) continue;
          if (!pathClear(bs, k.x, k.y, pk.aim.x, pk.aim.y, CUE, id, R, margin)) continue;
          const lx = pk.aim.x - k.x;
          const ly = pk.aim.y - k.y;
          const l2 = Math.hypot(lx, ly);
          approach = Math.acos(Math.max(-1, Math.min(1, (lx * pk.axis.x + ly * pk.axis.y) / l2)));
          d2 = Math.hypot(k.x - t.x, k.y - t.y) + l2;
          half *= 0.6;           // banks are much less certain
        } else {
          if (!pathClear(bs, t.x, t.y, pk.aim.x, pk.aim.y, CUE, id, R, margin)) continue;
          approach = Math.acos(Math.max(-1, Math.min(1, ux * pk.axis.x + uy * pk.axis.y)));
        }
        if (approach > pk.maxAngle) continue;
        const p = makeChance(d1, d2, cut, half, approach, sigma);
        if (p <= 0.001) continue;
        out.push({
          kind: rt.bank ? 'bank' : 'pot', target: id, pocket: pk.id,
          dir: { x: cx / d1, y: cy / d1 }, speed: shotSpeed(d1, rt.bank ? d2 * 1.6 : d2, cut),
          cut, d1, d2, p,
        });
      }
    }
  }
  out.sort((a, b) => b.p - a.p);
  return out;
}

// Mirror the pocket aim point across each rail line (ball-center lines):
// the object ball is sent at the mirror point and comes off the rail into
// the pocket. Only rails the pocket is not on, and the rail hit must stay
// clear of the pockets.
function railMirrors(geo, aim) {
  const R = geo.R;
  const X = geo.halfLength - R;
  const Y = geo.halfWidth - R;
  const res = [];
  const lines = [
    { axis: 'y', v: Y }, { axis: 'y', v: -Y }, { axis: 'x', v: X }, { axis: 'x', v: -X },
  ];
  for (const L of lines) {
    const m = L.axis === 'y' ? { x: aim.x, y: 2 * L.v - aim.y } : { x: 2 * L.v - aim.x, y: aim.y };
    // Same-side rail as the pocket (mirror lands near the pocket): skip.
    if (Math.hypot(m.x - aim.x, m.y - aim.y) < 0.3) continue;
    res.push({ ax: m.x, ay: m.y, line: L });
  }
  return res;
}

// For a bank route: where the line object->mirror meets the rail line.
function bankHit(t, r, geo) {
  const L = r.line;
  const dx = r.ax - t.x;
  const dy = r.ay - t.y;
  const s = L.axis === 'y' ? (L.v - t.y) / dy : (L.v - t.x) / dx;
  if (!(s > 0 && s < 1)) return null;
  const hx = t.x + dx * s;
  const hy = t.y + dy * s;
  // Keep clear of the pocket mouths (and the side pockets on long rails).
  if (L.axis === 'y' && (Math.abs(hx) > geo.halfLength - 0.12 || Math.abs(hx) < 0.1)) return null;
  if (L.axis === 'x' && Math.abs(hy) > geo.halfWidth - 0.12) return null;
  return { x: hx, y: hy };
}

// -----------------------------------------------------------------------------
// Headless simulation of one strike from a layout (generator: yields while
// stepping so a long shot never blocks a frame). Returns the shotEnd
// summary + pockets + the final layout.
// -----------------------------------------------------------------------------
function* simulate(layout, strike, physTuning) {
  const w = new World({ tuning: { ...physTuning } });
  w.setLayout(layout);
  let summary = null;
  const pockets = {};
  w.on('pocket', (e) => { pockets[e.ballId] = e.pocketId; });
  w.on('shotEnd', (e) => { summary = e; });
  if (!w.strike(strike)) return null;
  const h = 1 / w.tuning.substepHz;
  let n = 0;
  while (!w.allAsleep() && w.time < 25) {
    w.step(h);
    if (++n % 500 === 0) yield;
  }
  w.maybeEndShot();
  return { summary, pockets, layout: w.getLayout() };
}

// -----------------------------------------------------------------------------
// The decision
// -----------------------------------------------------------------------------
// state = {
//   layout       world.getLayout()
//   geo          world.geo
//   game         the EightBall (rules) — read only, cloned for judging
//   ballInHand   null | 'anywhere' | 'kitchen'
//   level        'easy' | 'medium' | 'hard'
//   physTuning   world.tuning (copied for simulations)
//   tuning       AI tuning (createAiTuning())
//   rand         () => 0..1   (seeded in tests)
// }
// Result: { strike, place: {x,y}|null, call: pocketId|null, kind, target,
//           pocket, nominal: strike before the wobble, sims }
export function* think(state) {
  const { geo, game, level } = state;
  const tuning = state.tuning || AI_TUNING_DEFAULTS;
  const L = tuning[level] || tuning.medium;
  const rand = state.rand || Math.random;
  const physTuning = state.physTuning;
  const me = game.current;
  const sigma = L.aimSigmaDeg * DEG;
  let layout = state.layout.map((b) => ({ ...b }));
  let sims = 0;

  // --- break -----------------------------------------------------------------
  if (game.isBreak) {
    let place = null;
    if (state.ballInHand) {
      place = { x: geo.headString - 0.12, y: (rand() - 0.5) * 0.3 };
      layout = withCue(layout, place);
    }
    const cue = layout.find((b) => b.id === CUE);
    const apex = layout.filter((b) => b.id !== CUE && isOn(b)).sort((a, b) => a.x - b.x)[0];
    const dir = norm(apex.x - cue.x, apex.y - cue.y);
    const nominal = { dirX: dir.x, dirY: dir.y, speed: 9, spinSide: 0, spinVert: 0 };
    const strike = wobble(nominal, { aimSigmaDeg: 0.35, speedError: 0.04, spinError: 0.01 }, rand);
    strike.speed = Math.min(MAX_SPEED + 3, 8.4 + rand() * 1.0);
    return { strike, place, call: null, kind: 'break', target: apex.id, pocket: null, nominal, sims };
  }

  const targets = game.legalTargets(me);

  // --- ball in hand: pick the spot ---------------------------------------------
  let place = null;
  if (state.ballInHand) {
    place = yield* choosePlacement(layout, geo, targets, state.ballInHand, sigma, L, tuning, rand, physTuning);
    layout = withCue(layout, place);
  }
  const bs = balls(layout);
  const cue = bs.find((b) => b.id === CUE);

  // --- candidate shots -------------------------------------------------------------
  let cands = findShots(bs, cue, targets, geo, { sigma, banks: !!L.banks, tuning, phys: physTuning });
  if (L.banks) cands = cands.map((c) => (c.kind === 'bank' ? { ...c, p: c.p * 0.7 } : c)).sort((a, b) => b.p - a.p);
  yield;

  let choice = null;
  if (L.sims > 0 && cands.length) {
    // Simulate the best few (and variants) and judge them with the rules.
    const variants = level === 'hard'
      ? [[1, 0], [1.35, 0], [0.85, 0], [1, 0.3], [1.1, -0.3]]
      : [[1, 0], [1.3, 0]];
    const aimNudges = level === 'hard' ? [0.5, -0.5, 1.0, -1.0] : [];
    const judged = [];
    for (const c of cands.slice(0, Math.max(1, Math.ceil(L.sims / variants.length)))) {
      let best = null;
      for (const [sm, spin] of variants) {
        if (sims >= L.sims) break;
        const strike = { dirX: c.dir.x, dirY: c.dir.y, speed: Math.min(MAX_SPEED, c.speed * sm), spinSide: 0, spinVert: spin };
        let r = yield* judge(layout, strike, c, state, me, L, sigma);
        sims++;
        // Hard: a cut that just missed in simulation is usually throw; nudge.
        if (r.missed && aimNudges.length && spin === 0 && sm === 1) {
          for (const n of aimNudges) {
            if (sims >= L.sims) break;
            const nd = rot(c.dir, n * DEG);
            const s2 = { ...strike, dirX: nd.x, dirY: nd.y };
            const r2 = yield* judge(layout, s2, c, state, me, L, sigma);
            sims++;
            if (r2.value > r.value) { r = r2; break; }
          }
        }
        if (!best || r.value > best.value) best = r;
      }
      if (best) judged.push(best);
      if (sims >= L.sims) break;
    }
    judged.sort((a, b) => b.value - a.value);
    const good = judged.filter((j) => j.value > 0);
    if (good.length) {
      const n = Math.max(1, Math.min(good.length, L.pickTop >= 1 ? Math.round(L.pickTop) : Math.ceil(good.length * L.pickTop)));
      choice = good[Math.floor(rand() * n)];
    }
  } else if (cands.length) {
    // No look-ahead (Easy): pick among the top part of the list.
    const n = Math.max(1, L.pickTop >= 1 ? Math.min(cands.length, Math.round(L.pickTop)) : Math.ceil(cands.length * L.pickTop));
    const c = cands[Math.floor(rand() * n)];
    choice = { cand: c, strike: { dirX: c.dir.x, dirY: c.dir.y, speed: c.speed, spinSide: 0, spinVert: 0 }, value: c.p };
  }

  // --- Hard: center the aim in the window of angles that actually drop ----------------
  // (the pocket jaws and throw make the true window a little off the
  // geometric line; test either side and move to the middle of what goes in)
  if (L.probe > 0 && choice && (choice.cand.kind === 'pot' || choice.cand.kind === 'bank') && choice.value > 0 && !choice.missed) {
    const makes = [0];
    for (const off of [-2, -1, 1, 2]) {
      const nd = rot({ x: choice.strike.dirX, y: choice.strike.dirY }, off * L.probe * DEG);
      const r = yield* judge(layout, { ...choice.strike, dirX: nd.x, dirY: nd.y }, choice.cand, state, me, L, sigma);
      sims++;
      if (r.value > 0 && !r.missed) makes.push(off);
    }
    // Only the run of makes that includes 0 counts.
    let lo = 0;
    let hi = 0;
    while (makes.includes(lo - 1)) lo--;
    while (makes.includes(hi + 1)) hi++;
    const mid = (lo + hi) / 2;
    if (mid !== 0) {
      const nd = rot({ x: choice.strike.dirX, y: choice.strike.dirY }, mid * L.probe * DEG);
      choice = { ...choice, strike: { ...choice.strike, dirX: nd.x, dirY: nd.y } };
    }
  }

  // --- safety ------------------------------------------------------------------------
  const bestP = choice ? choice.cand.p : 0;
  if (L.safety && (!choice || bestP < L.safetyBelow)) {
    const safe = yield* chooseSafety(layout, bs, cue, targets, state, me, L, sigma);
    sims += safe ? safe.sims : 0;
    if (safe && (!choice || safe.value > 0.15)) {
      return finish({ cand: { kind: 'safety', target: safe.target, pocket: null }, strike: safe.strike }, place);
    }
  }

  // --- nothing makeable at all: swing at the nearest legal ball -----------------------
  if (!choice) {
    const near = targets.map((id) => bs.find((b) => b.id === id && b.active)).filter(Boolean)
      .sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y))[0];
    const d = near ? norm(near.x - cue.x, near.y - cue.y) : { x: 1, y: 0 };
    choice = { cand: { kind: 'swing', target: near ? near.id : null, pocket: null }, strike: { dirX: d.x, dirY: d.y, speed: 2.6, spinSide: 0, spinVert: 0 } };
  }
  return finish(choice, place);

  function finish(ch, pl) {
    const nominal = ch.strike;
    const strike = wobble(nominal, L, rand);
    const call = ch.cand.target === EIGHT && ch.cand.pocket !== null ? ch.cand.pocket : null;
    return { strike, place: pl, call, kind: ch.cand.kind, target: ch.cand.target, pocket: ch.cand.pocket, nominal, sims };
  }
}

// Run think() to the end (tests, tools).
export function decide(state) {
  const it = think(state);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

// Simulate a candidate and score it with a copy of the rules.
function* judge(layout, strike, cand, state, me, L, sigma) {
  const sim = yield* simulate(layout, strike, state.physTuning);
  if (!sim || !sim.summary) return { cand, strike, value: -1, missed: false };
  const g = state.game.clone();
  if (cand.target === EIGHT) g.callPocket(cand.pocket);
  let res;
  try { res = g.shot({ ...sim.summary, pockets: sim.pockets }); } catch { return { cand, strike, value: -1 }; }
  if (res.gameOver) return { cand, strike, value: res.gameOver.winner === me ? 50 : -50, missed: false };
  if (res.foul) return { cand, strike, value: -2, missed: false };
  // Missed even without any wobble: only better than a foul.
  if (!res.continues) return { cand, strike, value: 0.001 * cand.p, missed: true };
  // Made it: how good is the next shot from where the cue ball stopped?
  let next = 0;
  if (L.position > 0) {
    const bs = balls(sim.layout);
    const cue = bs.find((b) => b.id === CUE && b.active);
    if (cue) {
      const nxt = findShots(bs, cue, g.legalTargets(me), state.geo, { sigma, tuning: state.tuning || AI_TUNING_DEFAULTS, phys: state.physTuning });
      next = nxt.length ? nxt[0].p : 0;
      if (g.onEight(me) && nxt.length) next = Math.max(next, 0.2);
    }
  }
  return { cand, strike, value: cand.p * (1 + L.position * next), missed: false };
}

// Ball in hand: choose the spot that leaves the best shot.
function* choosePlacement(layout, geo, targets, region, sigma, L, tuning, rand, phys) {
  const R = geo.R;
  const bs = balls(layout).filter((b) => b.id !== CUE);
  const ok = (x, y) => !cueBallSpotProblem(bs, geo, x, y, region);
  const spots = [];
  // Straight-in spots behind each target for each pocket.
  for (const id of targets) {
    const t = bs.find((b) => b.id === id && b.active);
    if (!t) continue;
    for (const pk of pocketTargets(geo)) {
      const u = norm(pk.aim.x - t.x, pk.aim.y - t.y);
      for (const d of [0.18, 0.32, 0.5]) {
        const x = t.x - u.x * (2 * R + d);
        const y = t.y - u.y * (2 * R + d);
        if (ok(x, y)) spots.push({ x, y });
      }
    }
  }
  // A coarse grid as a fallback (the only option behind the head string).
  const x0 = -geo.halfLength + R + 0.03;
  const x1 = region === 'kitchen' ? geo.headString : geo.halfLength - R - 0.03;
  for (let x = x0; x <= x1 + 1e-9; x += 0.12) {
    for (let y = -geo.halfWidth + R + 0.05; y <= geo.halfWidth - R - 0.05 + 1e-9; y += 0.12) {
      if (ok(x, y)) spots.push({ x, y });
    }
  }
  if (!spots.length) {
    const x = region === 'kitchen' ? geo.headString - 0.12 : -0.6;
    return { x, y: 0 };
  }
  const scored = [];
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    const shots = findShots([...bs, { id: CUE, x: s.x, y: s.y, active: true }], { id: CUE, x: s.x, y: s.y }, targets, geo, { sigma, tuning, phys });
    // Prefer a sure shot; a second option counts a little (fewer dead ends).
    const v = shots.length ? shots[0].p + 0.1 * (shots[1] ? shots[1].p : 0) : 0;
    scored.push({ ...s, v });
    if (i % 25 === 24) yield;
  }
  scored.sort((a, b) => b.v - a.v);
  // Easy is a bit careless with where it puts the ball.
  const n = L.pickTop < 1 ? Math.min(scored.length, 5) : 1;
  const pick = scored[Math.floor(rand() * n)];
  return { x: pick.x, y: pick.y };
}

// Defensive shot: legal contact, leave the opponent nothing.
function* chooseSafety(layout, bs, cue, targets, state, me, L, sigma) {
  const geo = state.geo;
  const R = geo.R;
  const opp = 1 - me;
  const tries = [];
  const blocked = [];
  for (const id of targets) {
    const t = bs.find((b) => b.id === id && b.active);
    if (!t) continue;
    const d = Math.hypot(t.x - cue.x, t.y - cue.y);
    const base = norm(t.x - cue.x, t.y - cue.y);
    // Direct: full ball and half-ball either side (only if the way is clear).
    for (const off of [0, 0.5, -0.5, 0.85, -0.85]) {
      const a = Math.asin(Math.max(-0.99, Math.min(0.99, off * 2 * R / Math.max(d, 2 * R))));
      const dir = rot(base, a);
      const reach = Math.max(0, d * Math.cos(a) - 2 * R * Math.cos(Math.asin(Math.min(0.99, Math.abs(off)))));
      if (!pathClear(bs, cue.x, cue.y, cue.x + dir.x * reach, cue.y + dir.y * reach, CUE, id, R, 0)) continue;
      tries.push({ target: id, dir, d });
    }
    // Kicks: aim at the target's image unfolded across one rail, or two
    // rails (path checked leg by leg, rail hits kept away from pockets).
    const rails = [{ ax: 'y', v: geo.halfWidth - R }, { ax: 'y', v: -(geo.halfWidth - R) }, { ax: 'x', v: geo.halfLength - R }, { ax: 'x', v: -(geo.halfLength - R) }];
    const mirror = (p, r) => (r.ax === 'y' ? { x: p.x, y: 2 * r.v - p.y } : { x: 2 * r.v - p.x, y: p.y });
    const seqs = [];
    for (const a of rails) seqs.push([a]);
    for (const a of rails) for (const b of rails) if (a !== b) seqs.push([a, b]);
    for (const seq of seqs) {
      // Image of the target: mirror across the LAST rail first.
      let img = { x: t.x, y: t.y };
      for (let i = seq.length - 1; i >= 0; i--) img = mirror(img, seq[i]);
      const dir = norm(img.x - cue.x, img.y - cue.y);
      // Walk the real path leg by leg.
      let p = { x: cue.x, y: cue.y };
      let dv = { ...dir };
      let ok = true;
      let clear = true;
      for (const r of seq) {
        const s = r.ax === 'y' ? (r.v - p.y) / dv.y : (r.v - p.x) / dv.x;
        if (!(s > 1e-4) || !Number.isFinite(s)) { ok = false; break; }
        const h = { x: p.x + dv.x * s, y: p.y + dv.y * s };
        if (Math.abs(h.x) > geo.halfLength - R + 1e-6 || Math.abs(h.y) > geo.halfWidth - R + 1e-6) { ok = false; break; }
        // Not into a pocket mouth.
        if (r.ax === 'y' && (Math.abs(h.x) > geo.halfLength - 0.1 || Math.abs(h.x) < 0.08)) { ok = false; break; }
        if (r.ax === 'x' && Math.abs(h.y) > geo.halfWidth - 0.1) { ok = false; break; }
        if (!pathClear(bs, p.x, p.y, h.x, h.y, CUE, id, R, 0)) clear = false;
        p = h;
        dv = r.ax === 'y' ? { x: dv.x, y: -dv.y } : { x: -dv.x, y: dv.y };
      }
      if (!ok) continue;
      if (!pathClear(bs, p.x, p.y, t.x, t.y, CUE, id, R, 0)) clear = false;
      const kick = { target: id, dir, d: Math.hypot(img.x - cue.x, img.y - cue.y), kick: seq.length };
      (clear ? tries : blocked).push(kick);
    }
  }
  if (!tries.length) tries.push(...blocked);
  // Prefer direct hits on near balls; kicks after.
  tries.sort((a, b) => ((a.kick || 0) - (b.kick || 0)) || (a.d - b.d));
  const budget = Math.max(6, Math.min(14, L.sims));
  let best = null;
  let n = 0;
  // Every try becomes a few strikes. Cushions do not bounce like a perfect
  // mirror (the ball comes off a little shorter), so kicks are tried over a
  // small fan of angles; direct hits at two speeds.
  const strikes = [];
  for (const tr of tries) {
    if (tr.kick) {
      const sp = Math.min(5.5, 1.5 + tr.d * 1.2);
      for (const o of [0, -3, 3, -1.5, 1.5, -5, 5]) {
        const dir = rot(tr.dir, o * DEG);
        strikes.push({ tr, s: { dirX: dir.x, dirY: dir.y, speed: sp, spinSide: 0, spinVert: 0 } });
      }
    } else {
      for (const sp of [Math.min(3.2, 0.9 + tr.d * 0.9), Math.min(4.5, 1.4 + tr.d * 1.3)]) {
        strikes.push({ tr, s: { dirX: tr.dir.x, dirY: tr.dir.y, speed: sp, spinSide: 0, spinVert: 0 } });
      }
    }
  }
  for (const { tr, s: strike } of strikes) {
    // Out of budget: stop if something legal was found; otherwise keep
    // looking a while longer (a foul gives ball in hand away).
    if (n >= budget && ((best && best.value >= 0) || n >= budget * 3)) break;
    {
      const sim = yield* simulate(layout, strike, state.physTuning);
      n++;
      if (!sim || !sim.summary) continue;
      const g = state.game.clone();
      let res;
      try { res = g.shot({ ...sim.summary, pockets: sim.pockets }); } catch { continue; }
      let value;
      if (res.gameOver) value = res.gameOver.winner === me ? 10 : -10;
      else if (res.foul) value = -1;
      else if (res.continues) value = 0.8;            // potted one by accident: fine
      else {
        const after = balls(sim.layout);
        const c = after.find((b) => b.id === CUE && b.active);
        const theirs = c ? findShots(after, c, g.legalTargets(opp), geo, { sigma, tuning: state.tuning || AI_TUNING_DEFAULTS, phys: state.physTuning }) : [];
        value = 1 - (theirs.length ? theirs[0].p : 0);
      }
      if (!best || value > best.value) best = { strike, target: tr.target, value };
    }
  }
  if (!best || best.value < 0) return best ? { ...best, sims: n } : null;
  return { ...best, sims: n };
}

// -----------------------------------------------------------------------------
function wobble(s, L, rand) {
  const a = gaussian(rand) * L.aimSigmaDeg * DEG;
  const d = rot({ x: s.dirX, y: s.dirY }, a);
  const speed = Math.max(0.3, Math.min(MAX_SPEED + 3, s.speed * (1 + gaussian(rand) * L.speedError)));
  return {
    dirX: d.x, dirY: d.y, speed,
    spinSide: s.spinSide + gaussian(rand) * L.spinError,
    spinVert: s.spinVert + gaussian(rand) * L.spinError,
  };
}

function rot(v, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

function norm(x, y) {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
}

const isOn = (b) => !b.state || b.state === 'onTable';

function withCue(layout, p) {
  return layout.map((b) => (b.id === CUE ? { ...b, x: p.x, y: p.y, state: 'onTable' } : b));
}
