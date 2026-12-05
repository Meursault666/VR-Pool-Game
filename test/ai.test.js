// ai.test.js
// -----------------------------------------------------------------------------
// Headless tests for js/ai.js (the CPU opponent), using the real physics and
// the real rules.
//
//   node test/ai.test.js
//
// Also runs in the browser via test/run.html. Exit code 1 on failure (Node).
// -----------------------------------------------------------------------------

import { World, CUE, createTuning } from '../js/physics.js';
import { EightBall, makeRuleOptions, SOLIDS, STRIPES } from '../js/rules.js';
import { decide, createAiTuning, shotSpeed } from '../js/ai.js';
import { cueBallSpotProblem } from '../js/placement.js';

const results = [];
function test(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail || '' });
  } catch (e) {
    results.push({ name, ok: false, detail: e && e.message ? e.message : String(e) });
  }
}
function check(cond, msg) { if (!cond) throw new Error(msg); }

// Seeded random (mulberry32) so every run is the same.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PHYS = createTuning();
const AIT = createAiTuning();
const geo = new World().geo;
const R = geo.R;

// A world with only the listed balls on the table.
function worldWith(balls) {
  const w = new World();
  w.setLayout(balls.map(([id, x, y]) => ({ id, x, y, state: 'onTable' })));
  return w;
}
// A game past the break: player 0 = solids, player 1 = stripes; only the
// listed balls still on the table.
function gameWith(ids, { current = 0, options = makeRuleOptions('casual') } = {}) {
  const g = new EightBall({ options, breaker: 0 });
  g.isBreak = false;
  g.groups = ['solid', 'stripe'];
  g.onTable = new Set(ids.filter((id) => id !== CUE));
  g.current = current;
  return g;
}

// Take one AI turn for real: place, strike, run, judge.
function play(world, game, level, rand, ballInHand = null) {
  const d = decide({ layout: world.getLayout(), geo: world.geo, game, ballInHand, level, physTuning: world.tuning, tuning: AIT, rand });
  if (d.place) world.placeCueBall(d.place.x, d.place.y);
  if (d.call !== null) game.callPocket(d.call);
  const pockets = {};
  let summary = null;
  const off1 = world.on('pocket', (e) => { pockets[e.ballId] = e.pocketId; });
  const off2 = world.on('shotEnd', (e) => { summary = e; });
  world.strike(d.strike);
  world.runUntilStopped(60);
  off1(); off2();
  const res = game.shot({ ...summary, pockets });
  for (const id of res.respot) world.spotBall(id);
  return { d, res, summary };
}

// Straight-in shot: object ball `d2` from the corner pocket, cue ball `d1`
// behind it on the same line. Returns the make rate over `n` tries.
function straightInRate(level, d1, d2, n, seed) {
  const rand = seeded(seed);
  const pk = geo.pockets.find((p) => p.kind === 'corner' && p.x > 0 && p.y > 0);
  const aim = { x: geo.halfLength + 0.012, y: geo.halfWidth + 0.012 };
  // Come in along a line 20 degrees off the rail, not the diagonal.
  const ang = (180 + 20) * Math.PI / 180;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const ox = aim.x + ux * d2;
  const oy = aim.y + uy * d2;
  let made = 0;
  for (let i = 0; i < n; i++) {
    const w = worldWith([[CUE, ox + ux * (d1 + 2 * R), oy + uy * (d1 + 2 * R)], [3, ox, oy]]);
    const g = gameWith([3, 8, 12]);
    const { res, d } = play(w, g, level, rand);
    if (i === 0) check(d.target === 3 && d.kind === 'pot', `wanted a pot on the 3, got ${d.kind} ${d.target}`);
    if (res.pocketed.includes(3) && !res.foul) made++;
    void pk;
  }
  return made / n;
}

// --- tests ---------------------------------------------------------------------------
test('shot speed: soft on short shots, firm on long ones', () => {
  const s = shotSpeed(0.2, 0.2, 0);
  const l = shotSpeed(1.5, 1.5, 0);
  const cut = shotSpeed(0.5, 0.5, 60 * Math.PI / 180);
  const st = shotSpeed(0.5, 0.5, 0);
  check(s < 1.6 && l > s * 1.5 && cut > st, `short ${s.toFixed(2)}, long ${l.toFixed(2)}, cut ${cut.toFixed(2)} vs ${st.toFixed(2)}`);
  return `short ${s.toFixed(2)} m/s, long ${l.toFixed(2)} m/s, 60deg cut ${cut.toFixed(2)} vs straight ${st.toFixed(2)}`;
});

test('the AI always aims at a legal ball (every level)', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    for (let k = 0; k < 4; k++) {
      const rand = seeded(10 + k);
      const w = worldWith([[CUE, -0.6, 0.1 * k], [3, 0.3, 0.2], [5, -0.2, -0.35], [11, 0.5, -0.3], [12, 0.1, 0.1], [8, 0, 0.4]]);
      for (const current of [0, 1]) {
        const g = gameWith([3, 5, 11, 12, 8], { current });
        const d = decide({ layout: w.getLayout(), geo, game: g, ballInHand: null, level, physTuning: PHYS, tuning: AIT, rand });
        check(g.legalTargets(current).includes(d.target), `${level}: player ${current} aimed at ${d.target}`);
        check(Number.isFinite(d.strike.dirX) && d.strike.speed > 0, `${level}: bad strike`);
      }
    }
  }
  return 'solids player picks a solid, stripes player a stripe';
});

let hardRate = 0;
test('Hard pots a medium straight-in ball nearly every time', () => {
  hardRate = straightInRate('hard', 0.45, 0.45, 30, 1);
  check(hardRate >= 0.85, `only ${(hardRate * 100).toFixed(0)}%`);
  return `${(hardRate * 100).toFixed(0)}% made`;
});

test('Easy misses the same shot measurably more', () => {
  const easy = straightInRate('easy', 0.45, 0.45, 30, 2);
  check(easy <= hardRate - 0.25, `easy ${(easy * 100).toFixed(0)}% vs hard ${(hardRate * 100).toFixed(0)}%`);
  return `easy ${(easy * 100).toFixed(0)}% vs hard ${(hardRate * 100).toFixed(0)}%`;
});

test('Hard still misses sometimes (long straight-in)', () => {
  const r = straightInRate('hard', 1.1, 1.1, 30, 3);
  check(r < 1 && r > 0.2, `${(r * 100).toFixed(0)}%`);
  return `${(r * 100).toFixed(0)}% made from 1.1 m + 1.1 m`;
});

test('snookered: Medium and Hard play a legal safety', () => {
  // Only the 1 is left for solids; the cue ball sits right behind two
  // stripes, so no pot is possible. A good safety still hits the 1 first.
  for (const level of ['medium', 'hard']) {
    const w = worldWith([[CUE, -1.05, 0], [9, -0.93, 0.0], [10, -0.95, 0.075], [14, -0.95, -0.075], [1, 0.9, 0.05], [8, 0.5, -0.3]]);
    const g = gameWith([1, 8, 9, 10, 14]);
    const d = decide({ layout: w.getLayout(), geo, game: g, ballInHand: null, level, physTuning: PHYS, tuning: AIT, rand: seeded(5) });
    check(d.kind === 'safety', `${level}: chose ${d.kind}`);
    // The nominal (no-wobble) shot must be legal.
    const w2 = worldWith([[CUE, -1.05, 0], [9, -0.93, 0.0], [10, -0.95, 0.075], [14, -0.95, -0.075], [1, 0.9, 0.05], [8, 0.5, -0.3]]);
    let summary = null;
    w2.on('shotEnd', (e) => { summary = e; });
    w2.strike(d.nominal);
    w2.runUntilStopped();
    const res = gameWith([1, 8, 9, 10, 14]).shot({ ...summary, pockets: {} });
    check(!res.foul, `${level}: the safety fouls (${res.foul}, first contact ${summary.firstContact})`);
  }
  return 'kicks / thin hits found, no foul';
});

test('ball in hand: placed legally (anywhere, and behind the head string)', () => {
  const rand = seeded(7);
  for (const region of ['anywhere', 'kitchen']) {
    for (const level of ['easy', 'medium', 'hard']) {
      const w = worldWith([[CUE, 0, 0], [3, 0.3, 0.2], [5, -0.2, -0.35], [11, 0.5, -0.3], [12, 0.1, 0.1], [8, 0, 0.4]]);
      w.balls[CUE].active = false;
      w.balls[CUE].state = 'pocketed';
      const g = gameWith([3, 5, 11, 12, 8]);
      const d = decide({ layout: w.getLayout(), geo, game: g, ballInHand: region, level, physTuning: PHYS, tuning: AIT, rand });
      check(d.place, `${level} ${region}: no spot`);
      const prob = cueBallSpotProblem(w.balls, geo, d.place.x, d.place.y, region);
      check(prob === null, `${level} ${region}: illegal spot (${prob}) at ${d.place.x.toFixed(2)}, ${d.place.y.toFixed(2)}`);
    }
  }
  return 'every spot passes the placement rules';
});

test('calls the pocket it is shooting the 8 at (Regulation)', () => {
  const w = worldWith([[CUE, 0.5, 0.1], [8, 0.9, 0.3], [12, -0.5, 0.2]]);
  const g = gameWith([8, 12], { options: makeRuleOptions('regulation') });
  check(g.needsCall(), 'should need a call');
  const d = decide({ layout: w.getLayout(), geo, game: g, ballInHand: null, level: 'hard', physTuning: PHYS, tuning: AIT, rand: seeded(9) });
  check(d.target === 8 && d.call !== null && d.call === d.pocket, `target ${d.target}, call ${d.call}, pocket ${d.pocket}`);
  return `8 into pocket ${d.call}`;
});

// The big net: complete racks, AI vs AI, through the real rules.
for (const [a, b, seed] of [['easy', 'easy', 21], ['medium', 'medium', 22], ['hard', 'hard', 23], ['easy', 'hard', 24]]) {
  for (const preset of ['casual', 'regulation']) {
    test(`AI vs AI full rack: ${a} vs ${b}, ${preset}`, () => {
      const rand = seeded(seed + (preset === 'casual' ? 0 : 100));
      const w = new World();
      w.rack();
      const g = new EightBall({ options: makeRuleOptions(preset), breaker: 0 });
      const levels = [a, b];
      let hand = null;
      let shots = 0;
      const stats = { fouls: 0, made: 0, safeties: 0 };
      while (!g.over) {
        check(++shots <= 400, `no winner after 400 shots (${g.onTable.size} balls left)`);
        const { d, res } = play(w, g, levels[g.current], rand, hand);
        if (res.foul) stats.fouls++;
        stats.made += res.pocketed.length;
        if (d.kind === 'safety') stats.safeties++;
        hand = res.ballInHand;
        // Consistency: the rules' ball count matches the table.
        const onCloth = w.balls.filter((x) => x.id !== CUE && x.active).length;
        check(g.over || onCloth === g.onTable.size, `table has ${onCloth} balls, rules think ${g.onTable.size}`);
      }
      void SOLIDS; void STRIPES;
      return `${levels[g.winner]} (player ${g.winner + 1}) won in ${shots} shots; ${stats.fouls} fouls, ${stats.safeties} safeties, reason ${g.lastResult.gameOver.reason}`;
    });
  }
}

// --- report ------------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
globalThis.__aiTestResults = results;
if (typeof process !== 'undefined') process.exitCode = failed.length ? 1 : 0;
