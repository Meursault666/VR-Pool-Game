// player.test.js
// -----------------------------------------------------------------------------
// Headless tests for js/settings.js (player profiles + migration) and
// js/placement.js (ball-in-hand spot rules).
//
//   node test/player.test.js
//
// Also runs in the browser via test/run.html. Exit code 1 on failure (Node).
// -----------------------------------------------------------------------------

import { World, CUE } from '../js/physics.js';
import { loadSettings, PLAYER_DEFAULTS, GAME_DEFAULTS } from '../js/settings.js';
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
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
}

// --- settings ----------------------------------------------------------------------
test('fresh load: simple cue, player 1 active, comfort preset on player 2', () => {
  const s = loadSettings(fakeStorage());
  check(s.cueMode === 'simple', `cue mode ${s.cueMode}`);
  check(s.activePlayer === 0 && s.player() === s.players[0], 'player 1 not active');
  const [a, b] = s.players;
  check(a.move === 'walk' && a.turn === 'snap' && a.vignette === 0 && a.aimGuide === 'full', 'player 1 defaults');
  check(b.move === 'walk' && b.turn === 'snap' && b.vignette > 0 && b.aimGuide === 'full'
    && b.guideThick && b.guideContrast && b.textScale > 1, 'player 2 defaults');
  return 'defaults correct';
});

test('Phase 3 settings migrate (old two-handed default -> simple cue)', () => {
  const st = fakeStorage({ 'vrpool.settings.v1': JSON.stringify({ cueMode: 'two', aimGuide: false, seated: true, seatedLift: 0.5 }) });
  const s = loadSettings(st);
  check(s.cueMode === 'simple', 'old cue mode should become simple');
  for (const p of s.players) check(p.aimGuide === 'off' && p.seated && p.seatedLift === 0.5, 'old values not carried over');
  check(s.players[1].vignette > 0 && s.players[1].textScale > 1, 'player 2 lost its preset');
  return 'aim guide off, seated + lift carried to both players';
});

test('Player 2 walks by default; old saves with teleport move to walk once', () => {
  const old = { v: 2, players: [{}, { move: 'teleport', vignette: 0.4 }] };
  const st = fakeStorage({ 'vrpool.settings.v2': JSON.stringify(old) });
  const s = loadSettings(st);
  check(s.players[1].move === 'walk' && s.players[1].vignette === 0.4, 'old teleport default not moved to walk');
  s.players[1].move = 'teleport';           // chosen again on purpose: keep it
  s.changed();
  check(loadSettings(st).players[1].move === 'teleport', 'a new teleport choice was overwritten');
  check(loadSettings(st).sound === true, 'sound should default to on');
  return 'walk by default, later choices kept';
});

test('save -> reload round trip, and switching player', () => {
  const st = fakeStorage();
  const s = loadSettings(st);
  s.activePlayer = 1;
  s.player().name = 'Someone';
  s.player().aimGuide = 'short';
  s.cueMode = 'realistic';
  let notified = 0;
  s.onChange(() => notified++);
  s.changed();
  check(notified === 1, 'listener not called');
  const r = loadSettings(st);
  check(r.activePlayer === 1 && r.player().name === 'Someone' && r.player().aimGuide === 'short'
    && r.cueMode === 'realistic', 'did not survive reload');
  check(r.players[0].name === PLAYER_DEFAULTS[0].name, 'player 1 changed');
  return 'profile + active player + cue mode persisted';
});

test('garbage in storage never crashes and falls back to defaults', () => {
  for (const bad of ['{not json', 'null', '42', JSON.stringify({ players: 'x', cueMode: 7 }),
    JSON.stringify({ players: [{ move: 'fly', vignette: 'lots', textScale: 99, name: '' }, null] })]) {
    const s = loadSettings(fakeStorage({ 'vrpool.settings.v2': bad }));
    const p = s.players[0];
    check(s.cueMode === 'simple' && ['walk', 'teleport'].includes(p.move) && p.textScale <= 2
      && typeof p.name === 'string' && p.name.length > 0, `bad value got through: ${bad}`);
  }
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  loadSettings(blocked).changed();
  loadSettings(null).changed();
  return 'broken JSON, wrong types, blocked storage all handled';
});

test('Phase 3.1 saves (no game menu choices) load with defaults; menu choices persist', () => {
  // Exactly what build 3.3 wrote: v2 without the `game` field.
  const old = { v: 2, cueMode: 'simple', activePlayer: 1, players: [{ name: 'A' }, { name: 'B', move: 'walk' }] };
  const st = fakeStorage({ 'vrpool.settings.v2': JSON.stringify(old) });
  const s = loadSettings(st);
  check(s.activePlayer === 1 && s.players[1].name === 'B' && s.players[1].move === 'walk', 'old profile lost');
  check(JSON.stringify(s.game) === JSON.stringify(GAME_DEFAULTS), 'game defaults missing');
  s.game.rulesBase = 'regulation';
  s.game.callEight = false;
  s.game.aiLevel = 'hard';
  s.changed();
  const r = loadSettings(st);
  check(r.game.rulesBase === 'regulation' && r.game.callEight === false && r.game.ballInHand === null
    && r.game.aiLevel === 'hard', 'menu choices not saved');
  const bad = loadSettings(fakeStorage({ 'vrpool.settings.v2': JSON.stringify({ game: { rulesBase: 9, callEight: 'yes', aiLevel: 'god' } }) }));
  check(JSON.stringify(bad.game) === JSON.stringify(GAME_DEFAULTS), 'bad game values got through');
  return 'old saves fine, new choices round-trip, junk cleaned';
});

// --- ball in hand ------------------------------------------------------------------------
test('ball in hand: open cloth ok; off table, pockets and other balls rejected', () => {
  const w = new World();
  w.rack();
  const g = w.geo;
  const R = g.R;
  const spot = (x, y) => cueBallSpotProblem(w.balls, g, x, y);
  check(spot(-0.6, 0.2) === null, 'open spot rejected');
  check(spot(g.halfLength, 0) === 'off table', 'past the cushion accepted');
  check(spot(0, g.halfWidth - R / 2) === 'off table', 'over the side cushion accepted');
  check(spot(-(g.halfLength - R - 0.0005), g.halfWidth - R - 0.0005) === 'pocket', 'corner pocket mouth accepted');
  check(spot(0, g.halfWidth - R - 0.001) === 'pocket', 'side pocket mouth accepted');
  const one = w.balls[1];
  check(spot(one.x - 1.5 * R, one.y) === 'ball', 'overlapping the 1 ball accepted');
  check(spot(one.x - 2.2 * R, one.y) === null, 'just clear of the 1 ball rejected');
  // The cue ball itself never blocks its own new spot.
  const cue = w.balls[CUE];
  check(spot(cue.x + 0.01, cue.y) === null, 'cue ball blocked itself');
  // A placed ball goes exactly where asked.
  w.placeCueBall(-0.6, 0.2);
  check(cue.active && cue.x === -0.6 && cue.y === 0.2, 'placeCueBall moved the ball');
  return 'all spot rules hold';
});

test('ball in hand behind the head string (Casual scratch)', () => {
  const w = new World();
  w.rack();
  const g = w.geo;
  const k = (x, y) => cueBallSpotProblem(w.balls, g, x, y, 'kitchen');
  check(k(g.headString - 0.05, 0.1) === null, 'behind the line rejected');
  check(k(g.headString, 0) === null, 'on the line rejected');
  check(k(g.headString + 0.05, 0) === 'kitchen', 'past the line accepted');
  check(k(0.3, 0) === 'kitchen', 'far end accepted');
  check(cueBallSpotProblem(w.balls, g, 0.3, 0.3) === null, 'anywhere mode should allow it');
  return 'kitchen limit holds';
});

// --- report ------------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
globalThis.__playerTestResults = results;
if (typeof process !== 'undefined') process.exitCode = failed.length ? 1 : 0;
