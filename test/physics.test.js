// physics.test.js
// -----------------------------------------------------------------------------
// Headless tests for js/physics.js.
//
//   node test/physics.test.js
//
// Uses no packages and no test framework, only plain JS, so it also runs in a
// browser: open test/run.html through a local web server (see README).
// Exit code 1 if any test fails (Node).
//
// Each test sets up a tiny scenario with only the balls it needs, shoots,
// and checks the outcome against what a real table does. Thresholds are
// deliberately loose: they guard the BEHAVIOR (draw comes back, english
// changes the angle...), not exact numbers, so tuning doesn't break them.
// -----------------------------------------------------------------------------

import { World, createTuning, CUE } from '../js/physics.js';

const results = [];
const R = 0.028575;

function test(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail || '' });
  } catch (e) {
    results.push({ name, ok: false, detail: e && e.message ? e.message : String(e) });
  }
}

function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

const deg = (rad) => (rad * 180) / Math.PI;
const fmt = (n, d = 3) => Number(n).toFixed(d);

// World with only the listed balls on the table: [{ id, x, y }].
function scenario(layout, tuning = createTuning()) {
  const w = new World({ tuning });
  for (const b of w.balls) { b.active = false; b.state = 'offTable'; }
  for (const { id, x, y } of layout) {
    const b = w.balls[id];
    b.active = true; b.asleep = true; b.state = 'onTable';
    b.x = b.px = x; b.y = b.py = y;
  }
  return w;
}

// Step until stopped. If removeAfterContact is set, take the object ball off
// the table right after the cue ball hits it, so its later travel (rails,
// coming back) can't disturb what we're measuring about the cue ball.
function run(w, { removeAfterContact = null, maxSeconds = 30, onStep = null } = {}) {
  const h = 1 / w.tuning.substepHz;
  let contacted = false;
  const off = w.on('firstContact', () => { contacted = true; });
  let t = 0;
  while (!w.allAsleep() && t < maxSeconds) {
    w.step(h);
    t += h;
    if (contacted && removeAfterContact !== null) {
      w.balls[removeAfterContact].active = false;
      removeAfterContact = null;
    }
    if (onStep) onStep(w);
  }
  off();
  return t;
}

// --- 1. Stop shot ----------------------------------------------------------------
// A center hit that is still SLIDING (no roll yet) at contact stops dead.
// From 10 cm at 3 m/s the cloth has only had ~0.03 s to add top spin.
test('straight stop shot: center hit from close range stops the cue ball dead', () => {
  const contactX = -0.2 - 2 * R;
  const w = scenario([{ id: CUE, x: contactX - 0.10, y: 0 }, { id: 1, x: -0.2, y: 0 }]);
  w.strike({ dirX: 1, dirY: 0, speed: 3 });
  let objSpeed = 0;
  w.on('firstContact', () => { objSpeed = Math.hypot(w.balls[1].vx, w.balls[1].vy); });
  run(w, { removeAfterContact: 1 });
  const drift = w.balls[CUE].x - contactX;
  check(Math.abs(drift) < 0.10, `cue ball drifted ${fmt(drift)} m from contact (want |d| < 0.10)`);
  check(objSpeed > 2.5, `object ball only got ${fmt(objSpeed)} m/s`);
  return `cue ball ends ${fmt(drift * 100, 1)} cm from contact, object leaves at ${fmt(objSpeed, 2)} m/s`;
});

// --- 2. Follow ---------------------------------------------------------------------
test('follow-through: top spin carries the cue ball forward after contact', () => {
  const w = scenario([{ id: CUE, x: -0.8, y: 0 }, { id: 1, x: -0.3, y: 0 }]);
  const contactX = -0.3 - 2 * R;
  w.strike({ dirX: 1, dirY: 0, speed: 2, spinVert: 0.45 });
  run(w, { removeAfterContact: 1 });
  const travel = w.balls[CUE].x - contactX;
  check(travel > 0.25, `cue ball only followed ${fmt(travel)} m (want > 0.25)`);
  check(Math.abs(w.balls[CUE].y) < 1e-6, 'cue ball left the line on a straight shot');
  return `cue ball follows ${fmt(travel * 100, 1)} cm past contact`;
});

// --- 3. Draw --------------------------------------------------------------------------
test('draw-back: bottom spin pulls the cue ball back after contact', () => {
  const w = scenario([{ id: CUE, x: -0.6, y: 0 }, { id: 1, x: -0.2, y: 0 }]);
  const contactX = -0.2 - 2 * R;
  w.strike({ dirX: 1, dirY: 0, speed: 3, spinVert: -0.45 });
  // Track the furthest point back: a strong draw can reach the head rail
  // and bounce forward again, so the final resting spot undersells it.
  let minX = Infinity;
  run(w, { removeAfterContact: 1, onStep: (world) => { minX = Math.min(minX, world.balls[CUE].x); } });
  const back = contactX - minX;
  check(back > 0.25, `cue ball only came back ${fmt(back)} m (want > 0.25)`);
  return `cue ball draws back ${fmt(back * 100, 1)} cm`;
});

// --- 4. English off a rail ----------------------------------------------------------------
test('english off a rail changes the rebound angle (running widens, reverse narrows)', () => {
  const W2 = 1.27 / 2;
  // Rolling ball into the long rail, 30 degrees from the rail normal.
  // The angle is read on the first substep after the bounce, so it shows
  // the cushion's effect alone (the later curve from leftover top spin is
  // the "follow bites off the rail" effect, real but not what we test here).
  const angleWith = (side) => {
    const w = scenario([{ id: CUE, x: -0.9, y: -0.4 }]);
    w.strike({ dirX: Math.sin(Math.PI / 6), dirY: Math.cos(Math.PI / 6), speed: 2, spinSide: side });
    let angle = null;
    run(w, {
      maxSeconds: 5,
      onStep: (world) => {
        const c = world.balls[CUE];
        if (angle === null && c.vy < 0 && c.y > W2 - 0.2) {
          angle = deg(Math.atan2(Math.abs(c.vx), Math.abs(c.vy)));   // from the rail normal
        }
      },
    });
    check(angle !== null, `no rebound measured for side=${side}`);
    return angle;
  };
  const reverse = angleWith(-0.4);
  const plain = angleWith(0);
  const running = angleWith(0.4);
  check(running > plain + 3, `running english ${fmt(running, 1)} deg not wider than plain ${fmt(plain, 1)} deg`);
  check(reverse < plain - 3, `reverse english ${fmt(reverse, 1)} deg not narrower than plain ${fmt(plain, 1)} deg`);
  return `rebound from normal: reverse ${fmt(reverse, 1)}°, none ${fmt(plain, 1)}°, running ${fmt(running, 1)}°`;
});

// --- 5. Throw ------------------------------------------------------------------------------
test('cut-shot throw: object ball is thrown slightly toward the cue ball direction', () => {
  // 30 degree cut: object ball center offset sideways by 2R*sin(30) = R.
  const w = scenario([{ id: CUE, x: -0.3, y: 0 }, { id: 1, x: 0, y: R }]);
  w.strike({ dirX: 1, dirY: 0, speed: 1.5 });
  let objAngle = null;
  w.on('firstContact', () => {
    const o = w.balls[1];
    objAngle = deg(Math.atan2(o.vy, o.vx));
  });
  run(w);
  check(objAngle !== null, 'no contact');
  const thrown = 30 - objAngle;
  check(thrown > 0.3 && thrown < 5, `throw ${fmt(thrown, 2)} deg (want 0.3..5, positive = toward cue direction)`);

  // With throw turned off, the object ball must go exactly along the line of centers.
  const w2 = scenario([{ id: CUE, x: -0.3, y: 0 }, { id: 1, x: 0, y: R }], createTuning({ ballFriction: 0 }));
  w2.strike({ dirX: 1, dirY: 0, speed: 1.5 });
  let noThrow = null;
  w2.on('firstContact', () => { noThrow = deg(Math.atan2(w2.balls[1].vy, w2.balls[1].vx)); });
  run(w2);
  check(Math.abs(noThrow - 30) < 0.05, `without throw the cut went ${fmt(noThrow, 3)} deg (want 30)`);
  return `30° cut goes ${fmt(objAngle, 2)}° (thrown ${fmt(thrown, 2)}°); with throw off ${fmt(noThrow, 2)}°`;
});

// --- 6. Pocketing --------------------------------------------------------------------------
test('pocketing: a ball shot into a corner drops; a ball rolling along the rail past a side pocket does not', () => {
  // Start on the corner's diagonal, half a meter out, and roll straight in.
  const w = scenario([{ id: CUE, x: 1.27 - 0.5, y: 0.635 - 0.5 }]);
  const corner = w.geo.pockets.find((p) => p.x > 0 && p.y > 0);
  const events = [];
  w.on('pocket', (e) => events.push(e));
  w.on('cuePocketed', (e) => events.push(e));
  w.strike({ dirX: 1, dirY: 1, speed: 1.5 });
  run(w);
  check(w.balls[CUE].state === 'pocketed', 'ball did not drop');
  check(events.some((e) => e.type === 'pocket' && e.pocketId === corner.id), 'no pocket event');
  check(events.some((e) => e.type === 'cuePocketed'), 'no cuePocketed (scratch) event');

  // Near miss: a ball rolling along the long rail, just off the cushion,
  // crosses the side pocket mouth. Its center passes 0.6 mm outside the
  // capture circle, so it must roll on past (slow enough to stop before
  // reaching the far corner pocket).
  const W2 = 1.27 / 2;
  const w2 = scenario([{ id: CUE, x: -0.25, y: W2 - R - 0.0005 }]);
  w2.strike({ dirX: 1, dirY: 0, speed: 0.5 });
  run(w2);
  const c2 = w2.balls[CUE];
  check(c2.state === 'onTable', `rail-hugger dropped into pocket ${c2.pocketId}`);
  check(c2.x > 0.1, `rail-hugger stopped at x=${fmt(c2.x)}, never crossed the side pocket`);
  return `corner shot dropped (pocket + scratch events); rail-hugger rolled past the side pocket to x=${fmt(c2.x, 2)}`;
});

// --- 7. Break -------------------------------------------------------------------------------
function breakWorld() {
  const w = new World();
  w.rack();
  const cue = w.balls[CUE];
  const apex = w.balls[1];
  w.strike({ dirX: apex.x - cue.x, dirY: apex.y - cue.y, speed: 8 });
  return w;
}

test('break spread sanity: balls reach rails, no overlaps, no NaNs, shot ends', () => {
  const w = breakWorld();
  const railBalls = new Set();
  let ended = null;
  w.on('rail', (e) => railBalls.add(e.ballId));
  w.on('shotEnd', (e) => { ended = e; });
  const secs = run(w, { maxSeconds: 60 });
  check(w.allAsleep(), `balls still moving after ${fmt(secs, 1)} s`);
  w.maybeEndShot();
  check(ended !== null, 'no shotEnd event');
  check(ended.firstContact === 1, `first contact was ${ended.firstContact}, expected the 1 ball`);
  check(railBalls.size >= 6, `only ${railBalls.size} balls reached a rail`);

  const on = w.balls.filter((b) => b.active);
  for (const b of w.balls) {
    for (const k of ['x', 'y', 'vx', 'vy', 'wx', 'wy', 'wz']) {
      check(Number.isFinite(b[k]), `ball ${b.id} has ${k} = ${b[k]}`);
    }
  }
  const L2 = 2.54 / 2;
  const W2 = 1.27 / 2;
  for (const b of on) {
    check(Math.abs(b.x) <= L2 - R + 1e-6 && Math.abs(b.y) <= W2 - R + 1e-6,
      `ball ${b.id} rests outside the cushions at (${fmt(b.x)}, ${fmt(b.y)})`);
  }
  let minGap = Infinity;
  for (let i = 0; i < on.length; i++) {
    for (let j = i + 1; j < on.length; j++) {
      const d = Math.hypot(on[i].x - on[j].x, on[i].y - on[j].y);
      minGap = Math.min(minGap, d - 2 * R);
    }
  }
  check(minGap > -1e-6, `balls overlap by ${fmt(-minGap * 1000, 3)} mm`);

  // Spread: the balls should no longer be bunched at the foot end.
  const xs = on.map((b) => b.x);
  const spread = Math.max(...xs) - Math.min(...xs);
  check(spread > 1.0, `rack only spread ${fmt(spread)} m along the table`);
  return `${railBalls.size} balls hit rails, ${ended.pocketed.length} pocketed [${ended.pocketed.join(', ')}], `
    + `settled in ${fmt(secs, 1)} s, min gap ${fmt(minGap * 1000, 2)} mm`;
});

// --- 8. Determinism ---------------------------------------------------------------------------
test('determinism: the same break twice gives identical results', () => {
  const snap = (w) => JSON.stringify(w.balls.map((b) => [b.x, b.y, b.state, b.pocketId]));
  const a = breakWorld(); run(a, { maxSeconds: 60 });
  const b = breakWorld(); run(b, { maxSeconds: 60 });
  check(snap(a) === snap(b), 'final positions differ between identical breaks');

  // Also: frame timing must not matter. Advance one world with uneven
  // frame times; the fixed substeps should land on exactly the same result.
  const c = breakWorld();
  const frames = [1 / 72, 1 / 90, 1 / 60, 1 / 120, 1 / 72];
  let i = 0;
  let t = 0;
  while (!c.allAsleep() && t < 60) { const f = frames[i++ % frames.length]; c.advance(f); t += f; }
  check(snap(a) === snap(c), 'uneven frame timing changed the result');
  return 'bit-identical across runs and frame timings';
});

// --- 9. Sleep / events ---------------------------------------------------------------------------
test('balls stop cleanly and shotEnd fires once per shot', () => {
  const w = scenario([{ id: CUE, x: -0.5, y: 0.2 }]);
  let ends = 0;
  w.on('shotEnd', () => { ends++; });
  w.strike({ dirX: 1, dirY: 0.2, speed: 1.0 });
  const secs = run(w);
  w.maybeEndShot();
  const c = w.balls[CUE];
  check(c.asleep && c.vx === 0 && c.vy === 0 && c.wz === 0, 'cue ball not fully at rest');
  check(ends === 1, `shotEnd fired ${ends} times`);
  return `stopped after ${fmt(secs, 2)} s`;
});

// --- report -----------------------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
globalThis.__physicsTestResults = results;
if (typeof process !== 'undefined') process.exitCode = failed.length ? 1 : 0;
