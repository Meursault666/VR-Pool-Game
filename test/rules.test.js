// rules.test.js
// -----------------------------------------------------------------------------
// Headless tests for js/rules.js (8-ball): scripted shot-event sequences.
//
//   node test/rules.test.js
//
// Also runs in the browser via test/run.html. Exit code 1 on failure (Node).
// -----------------------------------------------------------------------------

import { World, CUE } from '../js/physics.js';
import {
  EightBall, makeRuleOptions, rulesLabel, describeResult, SOLIDS, STRIPES,
} from '../js/rules.js';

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

const CASUAL = makeRuleOptions('casual');
const REG = makeRuleOptions('regulation');
const NAMES = ['Player 1', 'Player 2'];

// A shot summary like physics.js 'shotEnd', plus where balls dropped.
// rail: true = some ball hit a rail after contact. railBalls: count of
// distinct OBJECT balls that reached a rail (break rule).
function ev({ first = null, pocketed = [], rail = true, railBalls = 0, cue = false, off = [], pockets = {} } = {}) {
  const list = cue ? [...pocketed, CUE] : pocketed;
  const p = { ...pockets };
  for (const id of list) if (p[id] === undefined) p[id] = 0;
  return {
    firstContact: first,
    pocketed: list,
    pockets: p,
    railAfterFirstContact: rail,
    railBallsAfterContact: Array.from({ length: railBalls }, (_, i) => i + 1),
    cuePocketed: cue,
    offTable: off,
  };
}

// A game past the break with groups set: player 0 solids, player 1 stripes,
// player 0 to shoot.
function midGame(options = CASUAL) {
  const g = new EightBall({ options, breaker: 0 });
  g.shot(ev({ first: 1, pocketed: [], railBalls: 6 }));          // legal break, nothing down -> P2
  g.shot(ev({ first: 9, pocketed: [9] }));                        // P2 takes stripes, continues
  g.shot(ev({ first: 10, pocketed: [] }));                        // P2 misses -> P1
  check(g.current === 0 && g.groups[0] === 'solid' && g.groups[1] === 'stripe', 'midGame setup failed');
  return g;
}
// Player 0 cleared their solids, now on the 8.
function onEight(options = CASUAL) {
  const g = midGame(options);
  for (const id of SOLIDS) g.onTable.delete(id);
  check(g.onEight(0) && g.target(0) === 'eight', 'onEight setup failed');
  return g;
}

// --- break -----------------------------------------------------------------------------
test('break: legal break with a ball down -> breaker shoots again, table stays open', () => {
  const g = new EightBall({ options: CASUAL, breaker: 1 });
  const r = g.shot(ev({ first: 1, pocketed: [3, 12], railBalls: 5 }));
  check(!r.foul && r.continues && r.next === 1 && g.current === 1, 'breaker should continue');
  check(g.open && !r.assigned, 'groups must not be assigned on the break');
  check(!g.onTable.has(3) && !g.onTable.has(12), 'pocketed balls still counted');
  return describeResult(r, NAMES);
});

test('break: nothing down, 4+ balls to a rail -> legal, turn passes', () => {
  const g = new EightBall({ options: REG, breaker: 0 });
  const r = g.shot(ev({ first: 1, railBalls: 4 }));
  check(!r.foul && !r.continues && r.next === 1 && !r.ballInHand, 'should be a plain turn change');
  return describeResult(r, NAMES);
});

test('break: weak break (nothing down, <4 rails): Regulation = ball in hand, Casual = turn change', () => {
  const reg = new EightBall({ options: REG, breaker: 0 }).shot(ev({ first: 1, railBalls: 3 }));
  check(reg.foul === 'weakBreak' && reg.next === 1 && reg.ballInHand === 'anywhere', 'regulation: foul + ball in hand');
  const cas = new EightBall({ options: CASUAL, breaker: 0 }).shot(ev({ first: 1, railBalls: 2 }));
  check(cas.next === 1 && cas.ballInHand === null, 'casual: just a turn change');
  return describeResult(reg, NAMES);
});

test('break: missing the rack entirely is a foul', () => {
  const r = new EightBall({ options: REG }).shot(ev({ first: null, railBalls: 0 }));
  check(r.foul === 'noContact' && r.ballInHand === 'anywhere', `got ${r.foul}`);
  return describeResult(r, NAMES);
});

test('break scratch: Casual = behind the head string, Regulation = anywhere', () => {
  const cas = new EightBall({ options: CASUAL }).shot(ev({ first: 1, pocketed: [5], cue: true, railBalls: 6 }));
  check(cas.foul === 'scratch' && cas.ballInHand === 'kitchen' && cas.next === 1, 'casual kitchen');
  const reg = new EightBall({ options: REG }).shot(ev({ first: 1, cue: true, railBalls: 6 }));
  check(reg.foul === 'scratch' && reg.ballInHand === 'anywhere' && reg.next === 1, 'regulation anywhere');
  return describeResult(cas, NAMES);
});

test('8 on the break: Casual wins; Regulation re-spots and breaker continues', () => {
  const cg = new EightBall({ options: CASUAL, breaker: 1 });
  const c = cg.shot(ev({ first: 1, pocketed: [8], railBalls: 4 }));
  check(c.gameOver && c.gameOver.winner === 1 && c.gameOver.reason === 'breakEight' && cg.over, 'casual should win');
  const rg = new EightBall({ options: REG, breaker: 1 });
  const r = rg.shot(ev({ first: 1, pocketed: [8], railBalls: 4 }));
  check(!r.gameOver && r.respot.includes(8) && rg.onTable.has(8) && r.continues && r.next === 1, 'regulation re-spot');
  return `${describeResult(c, NAMES)} | ${describeResult(r, NAMES)}`;
});

test('8 on the break with a scratch: re-spot + foul in both presets', () => {
  for (const o of [CASUAL, REG]) {
    const g = new EightBall({ options: o, breaker: 0 });
    const r = g.shot(ev({ first: 1, pocketed: [8], cue: true, railBalls: 4 }));
    check(!r.gameOver && r.foul === 'scratch' && r.respot.includes(8) && g.onTable.has(8) && r.next === 1, o.base);
  }
  return 'game goes on, 8 back on the spot';
});

// --- open table -----------------------------------------------------------------------
test('open table: first legal pocket assigns groups; shooter continues', () => {
  const g = new EightBall({ options: CASUAL, breaker: 0 });
  g.shot(ev({ first: 1, railBalls: 6 }));                       // -> player 2
  const r = g.shot(ev({ first: 4, pocketed: [12, 4] }));        // stripe dropped first
  check(r.assigned === 'stripe' && g.groups[1] === 'stripe' && g.groups[0] === 'solid', 'first ball decides');
  check(r.continues && g.current === 1, 'should shoot again');
  return describeResult(r, NAMES);
});

test('open table: hitting the 8 first is a foul and assigns nothing', () => {
  const g = new EightBall({ options: REG, breaker: 0 });
  g.shot(ev({ first: 1, railBalls: 6 }));
  const r = g.shot(ev({ first: 8, pocketed: [3] }));
  check(r.foul === 'wrongBall' && g.open && r.next === 0 && r.ballInHand === 'anywhere', 'foul expected');
  return describeResult(r, NAMES);
});

test('open table: a foul while pocketing does not assign groups', () => {
  const g = new EightBall({ options: CASUAL, breaker: 0 });
  g.shot(ev({ first: 1, railBalls: 6 }));
  const r = g.shot(ev({ first: 2, pocketed: [2], cue: true }));
  check(r.foul === 'scratch' && g.open && !r.assigned, 'table should stay open');
  return describeResult(r, NAMES);
});

// --- fouls ----------------------------------------------------------------------------
test('wrong group first: foul; Casual = turn ends, Regulation = ball in hand', () => {
  const c = midGame(CASUAL).shot(ev({ first: 11, pocketed: [2] }));
  check(c.foul === 'wrongBall' && c.next === 1 && c.ballInHand === null && !c.continues, 'casual');
  const r = midGame(REG).shot(ev({ first: 11, pocketed: [2] }));
  check(r.foul === 'wrongBall' && r.next === 1 && r.ballInHand === 'anywhere', 'regulation');
  return describeResult(c, NAMES);
});

test('no contact: foul', () => {
  const r = midGame(REG).shot(ev({ first: null, rail: false }));
  check(r.foul === 'noContact' && r.ballInHand === 'anywhere', `got ${r.foul}`);
  return describeResult(r, NAMES);
});

test('no rail after contact: foul only when rail required', () => {
  const r = midGame(REG).shot(ev({ first: 2, rail: false }));
  check(r.foul === 'noRail' && r.ballInHand === 'anywhere', 'regulation should call it');
  const c = midGame(CASUAL).shot(ev({ first: 2, rail: false }));
  check(!c.foul && c.next === 1, 'casual should not');
  const ok = midGame(REG).shot(ev({ first: 2, pocketed: [2], rail: false }));
  check(!ok.foul && ok.continues, 'a pocketed ball satisfies the rail rule');
  return describeResult(r, NAMES);
});

test('scratch mid-game: Casual = behind the line, Regulation = anywhere', () => {
  const c = midGame(CASUAL).shot(ev({ first: 2, pocketed: [2], cue: true }));
  check(c.foul === 'scratch' && c.ballInHand === 'kitchen' && c.next === 1, 'casual');
  const g = midGame(REG);
  const r = g.shot(ev({ first: 2, pocketed: [2], cue: true }));
  check(r.foul === 'scratch' && r.ballInHand === 'anywhere' && !g.onTable.has(2), 'regulation; 2 stays down');
  return describeResult(c, NAMES);
});

test('cue ball off the table: foul', () => {
  const r = midGame(CASUAL).shot(ev({ first: 2, off: [CUE] }));
  check(r.foul === 'cueOff' && r.ballInHand === 'kitchen' && r.next === 1, `got ${r.foul} ${r.ballInHand}`);
  return describeResult(r, NAMES);
});

test('object ball off the table: foul, ball re-spotted', () => {
  const g = midGame(REG);
  const r = g.shot(ev({ first: 2, off: [5] }));
  check(r.foul === 'ballOff' && r.respot.includes(5) && g.onTable.has(5), 'respot expected');
  return describeResult(r, NAMES);
});

test('pocketing only the opponent’s ball: no foul, turn passes', () => {
  const g = midGame(CASUAL);
  const r = g.shot(ev({ first: 2, pocketed: [13] }));
  check(!r.foul && !r.continues && r.next === 1 && !g.onTable.has(13), 'turn should pass');
  const r2 = midGame(CASUAL).shot(ev({ first: 2, pocketed: [13, 2] }));
  check(r2.continues, 'own ball + opponent ball = shoot again');
  return describeResult(r, NAMES);
});

// --- the 8 ----------------------------------------------------------------------------
test('pocketing the 8 early loses (both presets)', () => {
  for (const o of [CASUAL, REG]) {
    const g = midGame(o);
    const r = g.shot(ev({ first: 2, pocketed: [2, 8] }));
    check(r.gameOver && r.gameOver.winner === 1 && r.gameOver.reason === 'earlyEight' && g.over, o.base);
  }
  // On an open table too.
  const g = new EightBall({ options: CASUAL });
  g.shot(ev({ first: 1, railBalls: 6 }));
  const r = g.shot(ev({ first: 3, pocketed: [8] }));
  check(r.gameOver && r.gameOver.winner === 0, 'open table early 8');
  return describeResult(r, NAMES);
});

test('clearing the group and the 8 on the same shot is still early', () => {
  const g = midGame(CASUAL);
  for (const id of [1, 2, 3, 4, 5, 6]) g.onTable.delete(id);
  const r = g.shot(ev({ first: 7, pocketed: [7, 8] }));
  check(r.gameOver && r.gameOver.reason === 'earlyEight', 'should lose');
  return 'loses';
});

test('legal 8 wins (Casual: no call needed)', () => {
  const g = onEight(CASUAL);
  check(!g.needsCall(), 'casual should not ask for a call');
  const r = g.shot(ev({ first: 8, pocketed: [8], pockets: { 8: 3 } }));
  check(r.gameOver && r.gameOver.winner === 0 && r.gameOver.reason === 'eight', 'should win');
  return describeResult(r, NAMES);
});

test('Regulation: called pocket wins, wrong pocket loses', () => {
  const g = onEight(REG);
  check(g.needsCall(), 'should need a call');
  g.callPocket(2);
  const win = g.shot(ev({ first: 8, pocketed: [8], pockets: { 8: 2 } }));
  check(win.gameOver && win.gameOver.winner === 0, 'called pocket should win');
  const g2 = onEight(REG);
  g2.callPocket(2);
  const lose = g2.shot(ev({ first: 8, pocketed: [8], pockets: { 8: 5 } }));
  check(lose.gameOver && lose.gameOver.winner === 1 && lose.gameOver.reason === 'wrongPocket', 'wrong pocket should lose');
  return describeResult(lose, NAMES);
});

test('missing the 8 just passes the turn; the call resets', () => {
  const g = onEight(REG);
  g.callPocket(1);
  const r = g.shot(ev({ first: 8 }));
  check(!r.gameOver && !r.foul && r.next === 1 && g.calledPocket === null, 'turn should pass');
  return describeResult(r, NAMES);
});

test('on the 8, hitting another ball first is a foul', () => {
  const r = onEight(CASUAL).shot(ev({ first: 12 }));
  check(r.foul === 'wrongBall' && r.next === 1, `got ${r.foul}`);
  return describeResult(r, NAMES);
});

test('scratch on the 8: Regulation loses, Casual re-spots it (foul)', () => {
  const rg = onEight(REG);
  rg.callPocket(0);
  const r = rg.shot(ev({ first: 8, pocketed: [8], cue: true, pockets: { 8: 0 } }));
  check(r.gameOver && r.gameOver.winner === 1 && r.gameOver.reason === 'eightFoul', 'regulation should lose');
  const cg = onEight(CASUAL);
  const c = cg.shot(ev({ first: 8, pocketed: [8], cue: true }));
  check(!c.gameOver && c.foul === 'scratch' && c.respot.includes(8) && cg.onTable.has(8)
    && c.ballInHand === 'kitchen' && c.next === 1, 'casual should re-spot');
  return `${describeResult(r, NAMES)} | ${describeResult(c, NAMES)}`;
});

// --- presets / toggles ------------------------------------------------------------------
test('presets and house-rule toggles (Custom label)', () => {
  check(rulesLabel(CASUAL) === 'Casual' && rulesLabel(REG) === 'Regulation', 'preset labels');
  const o = makeRuleOptions('casual', { ballInHand: true });
  check(o.ballInHand && !o.callEight && rulesLabel(o) === 'Casual (custom)', 'custom label');
  const r = midGame(o).shot(ev({ first: 11 }));
  check(r.foul === 'wrongBall' && r.ballInHand === 'anywhere', 'toggle should give ball in hand');
  const noRail = makeRuleOptions('regulation', { railRequired: false });
  check(!midGame(noRail).shot(ev({ first: 2, rail: false })).foul, 'rail toggle off');
  return 'toggles override the preset';
});

test('result lines read naturally', () => {
  const g = midGame(CASUAL);
  g.current = 1;
  const r = g.shot(ev({ first: 15, pocketed: [15] }));
  const s = describeResult(r, NAMES);
  check(s === 'Player 2 pocketed the 15 — shoots again.', s);
  const f = describeResult(midGame(REG).shot(ev({ first: 2, cue: true, pocketed: [] })), NAMES);
  check(f === 'Foul: scratch (cue ball pocketed). Ball in hand, Player 2.', f);
  return `${s} / ${f}`;
});

// --- with the real physics ---------------------------------------------------------------
test('a real break from physics.js feeds the rules without trouble', () => {
  const w = new World();
  w.rack();
  const pockets = {};
  let summary = null;
  w.on('pocket', (e) => { pockets[e.ballId] = e.pocketId; });
  w.on('shotEnd', (e) => { summary = e; });
  const cue = w.balls[CUE];
  w.strike({ dirX: w.balls[1].x - cue.x, dirY: w.balls[1].y - cue.y, speed: 9 });
  w.runUntilStopped();
  check(summary, 'no shotEnd');
  const g = new EightBall({ options: REG });
  const r = g.shot({ ...summary, pockets });
  check(summary.firstContact === 1, 'break should hit the apex first');
  const down = summary.pocketed.filter((id) => id !== CUE);
  check(down.every((id) => !g.onTable.has(id) || r.respot.includes(id)), 'onTable out of sync');
  check(r.next === (r.continues ? 0 : 1), 'next player inconsistent');
  return `${down.length} down, ${summary.railBallsAfterContact.length} balls railed: ${describeResult(r, NAMES)}`;
});

test('re-spotting the 8 puts it on the foot spot, or behind it if taken', () => {
  const w = new World();
  w.rack();                                     // the 1 is on the foot spot
  const eight = w.balls[8];
  eight.active = false;
  eight.state = 'pocketed';
  w.spotBall(8);
  const f = w.geo.footSpot;
  check(eight.active && eight.state === 'onTable' && eight.y === f.y && eight.x > f.x, 'should be behind the spot');
  const minGap = Math.min(...w.balls.filter((b) => b.id !== 8 && b.active)
    .map((b) => Math.hypot(b.x - eight.x, b.y - eight.y)));
  check(minGap >= 2 * w.R, `overlaps a ball (${minGap.toFixed(4)})`);
  // Clear table: exactly on the spot.
  const w2 = new World();
  w2.setLayout([{ id: 0, x: -0.6, y: 0, state: 'onTable' }]);
  w2.spotBall(8);
  check(w2.balls[8].x === f.x && w2.balls[8].y === f.y, 'should be on the spot');
  return `spotted at x=${eight.x.toFixed(3)} (foot spot ${f.x.toFixed(3)})`;
});

check(STRIPES.length === 7, 'sanity');

// --- report ------------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
globalThis.__rulesTestResults = results;
if (typeof process !== 'undefined') process.exitCode = failed.length ? 1 : 0;
