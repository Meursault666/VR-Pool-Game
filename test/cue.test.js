// cue.test.js
// -----------------------------------------------------------------------------
// Headless tests for js/cue-math.js and js/shot-log.js.
//
//   node test/cue.test.js
//
// Also runs in the browser via test/run.html. Exit code 1 on failure (Node).
// -----------------------------------------------------------------------------

import { World, createTuning, CUE } from '../js/physics.js';
import {
  CUE_TUNING_DEFAULTS, strokeToBallSpeed, powerToBallSpeed, contactOffset,
  StrokeTracker, predictAim, miscue, isMiscue, AngleFilter,
} from '../js/cue-math.js';
import { captureShot, replayShot, ShotLog } from '../js/shot-log.js';

const results = [];
const R = 0.028575;
const T = CUE_TUNING_DEFAULTS;

function test(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail || '' });
  } catch (e) {
    results.push({ name, ok: false, detail: e && e.message ? e.message : String(e) });
  }
}
function check(cond, msg) { if (!cond) throw new Error(msg); }
const fmt = (n, d = 3) => Number(n).toFixed(d);
const deg = (r) => (r * 180) / Math.PI;

// Level cue aimed along +x at a ball at the origin, tip 5 cm short of it,
// with the cue line shifted by (side, up) meters.
function levelCue(sideM, upM, dirX = 1, dirY = 0) {
  const l = Math.hypot(dirX, dirY);
  const dx = dirX / l;
  const dy = dirY / l;
  const s = { x: dy, y: -dx };          // "right" of the cue
  const back = R + 0.05;
  return {
    tip: { x: -dx * back + s.x * sideM, y: -dy * back + s.y * sideM, z: R + upM },
    dir: { x: dx, y: dy, z: 0 },
  };
}
const center = { x: 0, y: 0, z: R };

// --- contact point -> spin ------------------------------------------------------
test('tip contact: center = no spin, low = draw, high = follow, right/left = english', () => {
  const c0 = levelCue(0, 0);
  const center0 = contactOffset(c0.tip, c0.dir, center, R);
  check(center0.hits && Math.abs(center0.side) < 1e-9 && Math.abs(center0.vert) < 1e-9, 'center hit has spin');
  check(Math.abs(center0.entryDist - 0.05) < 1e-9, `entry distance ${center0.entryDist}, want 0.05`);

  const low = contactOffset(levelCue(0, -0.4 * R).tip, c0.dir, center, R);
  const high = contactOffset(levelCue(0, 0.4 * R).tip, c0.dir, center, R);
  check(Math.abs(low.vert + 0.4) < 1e-9 && Math.abs(low.side) < 1e-9, `low hit vert ${low.vert}`);
  check(Math.abs(high.vert - 0.4) < 1e-9, `high hit vert ${high.vert}`);

  // Right of center, cue pointing in some arbitrary direction.
  const rc = levelCue(0.3 * R, 0, 0.6, -0.8);
  const right = contactOffset(rc.tip, rc.dir, center, R);
  check(Math.abs(right.side - 0.3) < 1e-9, `right english side ${right.side}`);
  const lc = levelCue(-0.3 * R, 0, 0.6, -0.8);
  check(Math.abs(contactOffset(lc.tip, lc.dir, center, R).side + 0.3) < 1e-9, 'left english sign');

  // Missing the ball entirely.
  const miss = contactOffset(levelCue(1.2 * R, 0).tip, c0.dir, center, R);
  check(!miss.hits, 'cue line outside the ball reported a hit');
  return 'signs match World.strike (side + = right, vert + = follow)';
});

test('tip contact: right english from the cue really spins the ball the right way', () => {
  // Feed contactOffset's output into the physics and check the sidespin sign
  // matches a direct World.strike with right english.
  const c = levelCue(0.3 * R, 0);
  const hit = contactOffset(c.tip, c.dir, center, R);
  const w = new World();
  w.strike({ dirX: hit.dirX, dirY: hit.dirY, speed: 2, spinSide: hit.side, spinVert: hit.vert });
  const w2 = new World();
  w2.strike({ dirX: 1, dirY: 0, speed: 2, spinSide: 0.3 });
  check(Math.sign(w.balls[CUE].wz) === Math.sign(w2.balls[CUE].wz) && w.balls[CUE].wz > 0, 'sidespin sign differs');
  return `wz = ${fmt(w.balls[CUE].wz, 1)} rad/s (counter-clockwise, as for right english)`;
});

test('elevated cue: elevation is reported, direction flattened onto the cloth', () => {
  const a = (10 * Math.PI) / 180;
  const dir = { x: Math.cos(a), y: 0, z: -Math.sin(a) };   // butt up, tip down
  const tip = { x: -0.06 * dir.x, y: 0, z: R - 0.06 * dir.z };
  const h = contactOffset(tip, dir, center, R);
  check(h.hits, 'elevated cue aimed at the center missed');
  check(Math.abs(deg(h.elevation) - 10) < 1e-6, `elevation ${deg(h.elevation)}`);
  check(Math.abs(h.dirX - 1) < 1e-9 && Math.abs(h.dirY) < 1e-9, 'direction not flattened');
  check(Math.abs(h.vert) < 1e-6, `center-aimed elevated cue gave vert ${h.vert}`);
  return 'elevation 10°, center aim gives no spin';
});

// --- power mapping ---------------------------------------------------------------
test('stroke and power mappings are monotonic and clamped', () => {
  let prev = -1;
  for (let v = 0; v <= 6; v += 0.01) {
    const s = strokeToBallSpeed(v);
    check(s >= prev - 1e-12, `stroke mapping decreased at ${fmt(v, 2)} m/s`);
    check(s <= T.maxBallSpeed + 1e-9, 'stroke mapping above max');
    prev = s;
  }
  check(strokeToBallSpeed(T.strokeMinSpeed * 0.5) === 0, 'tiny tap should not shoot');
  check(Math.abs(strokeToBallSpeed(100) - T.maxBallSpeed) < 1e-9, 'not clamped at max');
  check(strokeToBallSpeed(NaN) === 0, 'NaN stroke produced a shot');
  prev = -1;
  for (let p = -0.5; p <= 1.5; p += 0.01) {
    const s = powerToBallSpeed(p);
    check(s >= prev - 1e-12 && s <= T.maxBallSpeed + 1e-9, `power mapping bad at ${fmt(p, 2)}`);
    prev = s;
  }
  return `half stroke speed -> ${fmt(strokeToBallSpeed(T.strokeFullSpeed / 2), 2)} m/s ball; full -> ${T.maxBallSpeed} m/s`;
});

test('stroke tracker: smoothed speed of a steady stroke is exact, jitter is damped', () => {
  const tr = new StrokeTracker(4);
  for (let i = 0; i < 6; i++) tr.push(i / 72, 1.5 * (i / 72));
  check(Math.abs(tr.speed() - 1.5) < 1e-9, `steady stroke read ${tr.speed()}`);
  const tj = new StrokeTracker(4);
  const jitter = [0.002, -0.002, 0.002, -0.002, 0.002, -0.002];
  for (let i = 0; i < 6; i++) tj.push(i / 72, 1.5 * (i / 72) + jitter[i]);
  const err = Math.abs(tj.speed() - 1.5);
  // One-frame difference would be off by 0.004 m * 72 Hz = 0.29 m/s.
  check(err < 0.2, `jittery stroke off by ${fmt(err)} m/s`);
  return `±2 mm jitter -> speed error ${fmt(err, 3)} m/s (raw frame diff would be 0.288)`;
});

// --- aim smoothing ------------------------------------------------------------------
test('aim filter: hand tremor is damped, a deliberate turn still arrives quickly', () => {
  const f = new AngleFilter(T.aimSmoothing, T.aimResponse);
  // Hold still at 30 deg with +-0.5 deg tremor at 72 Hz (deterministic noise).
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const base = (30 * Math.PI) / 180;
  let maxErr = 0;
  let t = 0;
  for (let i = 0; i < 144; i++, t += 1 / 72) {
    const out = f.filter(base + rand() * (0.5 * Math.PI) / 180, t);
    if (i > 36) maxErr = Math.max(maxErr, Math.abs(out - base));
  }
  check(deg(maxErr) < 0.2, `still hand: aim wanders ${fmt(deg(maxErr), 3)}° (tremor ±0.5°)`);
  // Turn 40 deg in 0.25 s, then hold: within 1 deg of the target 0.25 s later.
  const target = base + (40 * Math.PI) / 180;
  for (let i = 0; i < 18; i++, t += 1 / 72) f.filter(base + ((target - base) * (i + 1)) / 18, t);
  let out = 0;
  for (let i = 0; i < 18; i++, t += 1 / 72) out = f.filter(target, t);
  check(deg(Math.abs(out - target)) < 1, `after a turn the aim lags ${fmt(deg(Math.abs(out - target)), 2)}°`);
  // Wrapping across +-180 deg doesn't spin the aim the long way round.
  const w = new AngleFilter(1, 0);
  w.filter(Math.PI - 0.01, 0);
  const across = w.filter(-Math.PI + 0.01, 0.05);
  check(Math.abs(Math.cos(across) + 1) < 1e-3, 'filter went the long way round at ±180°');
  return `tremor ±0.5° -> ±${fmt(deg(maxErr), 3)}°; 40° turn settles within 1° in 0.25 s`;
});

// --- aim guide ----------------------------------------------------------------------
test('aim guide matches the physics on a stun cut (throw off) within 0.5°', () => {
  const tuning = createTuning({ ballFriction: 0 });
  const w = new World({ tuning });
  w.setLayout([{ id: CUE, x: -0.3, y: 0.01 }, { id: 3, x: 0.1, y: 0.04 }]);
  const cue = w.balls[CUE];
  const dirX = 1;
  const dirY = 0.03;
  const pred = predictAim(w.balls, cue, dirX, dirY, w.geo);
  check(pred && pred.kind === 'ball' && pred.objectId === 3, 'prediction did not find the 3 ball');
  let actual = null;
  w.on('firstContact', () => { const o = w.balls[3]; actual = Math.atan2(o.vy, o.vx); });
  w.strike({ dirX, dirY, speed: 1.5 });
  w.runUntilStopped();
  check(actual !== null, 'physics never hit the object ball');
  const predicted = Math.atan2(pred.objDir.y, pred.objDir.x);
  const diff = Math.abs(deg(actual - predicted));
  check(diff < 0.5, `object ball went ${fmt(deg(actual), 2)}°, guide said ${fmt(deg(predicted), 2)}°`);
  return `guide ${fmt(deg(predicted), 2)}°, physics ${fmt(deg(actual), 2)}° (off by ${fmt(diff, 3)}°)`;
});

test('aim guide: a clear path reports the cushion point; full-ball hit has no tangent path', () => {
  const w = new World();
  w.setLayout([{ id: CUE, x: -0.5, y: 0 }]);
  const toRail = predictAim(w.balls, w.balls[CUE], 0, 1, w.geo);
  check(toRail.kind === 'rail' && Math.abs(toRail.end.y - (0.635 - R)) < 1e-9, 'rail end point wrong');
  w.setLayout([{ id: CUE, x: -0.5, y: 0 }, { id: 1, x: 0, y: 0 }]);
  const full = predictAim(w.balls, w.balls[CUE], 1, 0, w.geo);
  check(full.kind === 'ball' && full.cueDir === null, 'full-ball hit should have no tangent line');
  check(Math.abs(full.ghost.x - (-2 * R)) < 1e-9, `ghost at ${full.ghost.x}`);
  return 'rail end and full-ball ghost correct';
});

// --- miscue --------------------------------------------------------------------------
test('miscue: beyond the limit, weak, no spin, small deflection', () => {
  check(isMiscue(0.45, 0.3, 0.5) && !isMiscue(0.3, 0.3, 0.5), 'miscue limit check wrong');
  const m = miscue({ dirX: 1, dirY: 0, speed: 6, spinSide: 0.5, spinVert: -0.5 }, T, () => 1);
  check(m.spinSide === 0 && m.spinVert === 0, 'miscue kept spin');
  check(Math.abs(m.speed - 6 * T.miscueSpeedFactor) < 1e-9, 'miscue speed wrong');
  check(Math.abs(deg(Math.atan2(m.dirY, m.dirX)) - T.miscueMaxAngleDeg) < 1e-9, 'miscue deflection wrong');
  return `speed x${T.miscueSpeedFactor}, up to ±${T.miscueMaxAngleDeg}°`;
});

// --- shot log replay -----------------------------------------------------------------
test('shot log: a recorded break replays to the identical final layout', () => {
  const w = new World();
  w.rack();
  const cue = w.balls[CUE];
  const apex = w.balls[1];
  const strike = { dirX: apex.x - cue.x, dirY: apex.y - cue.y, speed: 8, spinSide: 0.1, spinVert: -0.2 };
  const record = captureShot(w, strike);
  w.strike(strike);
  w.runUntilStopped();
  const expected = JSON.stringify(w.getLayout());

  // Round-trip through JSON and a fake storage, then replay in a new world
  // whose tuning was deliberately changed first.
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  new ShotLog(storage).add(record);
  const loaded = new ShotLog(storage).last();
  const w2 = new World({ tuning: createTuning({ rollingFriction: 0.02 }) });
  replayShot(w2, JSON.parse(JSON.stringify(loaded)));
  w2.runUntilStopped();
  check(JSON.stringify(w2.getLayout()) === expected, 'replayed layout differs from the original');
  return 'bit-identical after JSON + storage round trip';
});

test('shot log keeps only the last 50 shots', () => {
  const log = new ShotLog(null);
  for (let i = 0; i < 60; i++) log.add({ shot: i });
  check(log.records.length === 50 && log.records[0].shot === 10 && log.last().shot === 59, 'ring buffer wrong');
  return '50 kept, oldest dropped';
});

// --- report ------------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
globalThis.__cueTestResults = results;
if (typeof process !== 'undefined') process.exitCode = failed.length ? 1 : 0;
