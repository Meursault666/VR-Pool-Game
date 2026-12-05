// room.test.js
// -----------------------------------------------------------------------------
// Headless tests for js/room-save.js: the decoration catalog, the versioned
// room save (decor + chalkboard tally), loading Phase 5 / corrupt data, and
// the tally following player slots.
//
//   node test/room.test.js
//
// Also runs in the browser via test/run.html. Exit code 1 on failure (Node).
// -----------------------------------------------------------------------------

import { loadRoom, cleanRoom, CATALOG, DECOR_DEFAULTS, ROOM_KEY, NEON_PRESETS, NEON_MAX, option } from '../js/room-save.js';
import { loadSettings } from '../js/settings.js';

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

test('catalog: every slot has options with unique ids; required slots exist', () => {
  for (const s of CATALOG) {
    check(s.options.length >= 2, `${s.id} has too few options`);
    check(new Set(s.options.map((o) => o.id)).size === s.options.length, `${s.id} has duplicate ids`);
  }
  const ids = CATALOG.map((s) => s.id);
  for (const need of ['wall', 'floor', 'cloth', 'rug', 'posterL', 'posterR', 'neon', 'lampStyle', 'lampColor', 'seating', 'plant', 'music']) {
    check(ids.includes(need), `missing slot ${need}`);
  }
  const wall = CATALOG.find((s) => s.id === 'wall');
  check(wall.options.length >= 4 && wall.options.length <= 6, 'wall should have 4-6 colors');
  const cloth = CATALOG.find((s) => s.id === 'cloth').options.map((o) => o.id);
  check(cloth[0] === 'green' && ['blue', 'burgundy', 'grey'].every((c) => cloth.includes(c)), 'cloth options');
  check(CATALOG.find((s) => s.id === 'rug').options.some((o) => o.id === 'none'), 'rug needs a none option');
  return `${CATALOG.length} slots, ${CATALOG.reduce((n, s) => n + s.options.length, 0)} options`;
});

test('fresh load (nothing saved, like Phase 5 data): defaults, tally 0-0', () => {
  // A Phase 5 browser has only the settings key.
  const st = fakeStorage({ 'vrpool.settings.v2': JSON.stringify({ v: 3, players: [{ name: 'A' }, { name: 'B' }] }) });
  const r = loadRoom(st);
  check(JSON.stringify(r.decor) === JSON.stringify(DECOR_DEFAULTS), 'decor not default');
  check(r.tally.wins[0] === 0 && r.tally.wins[1] === 0 && r.tally.last === null, 'tally not empty');
  check(r.neonText === NEON_PRESETS[0], 'neon text default');
  check(loadSettings(st).players[0].name === 'A', 'settings were disturbed');
  return 'defaults';
});

test('corrupt / junk data never throws and falls back per field', () => {
  for (const junk of ['{not json', 'null', '42', '"str"', '[]', JSON.stringify({ decor: 5, tally: 'x' }),
    JSON.stringify({ decor: { wall: 'nope', floor: 'walnut' }, tally: { wins: [-3, 'a'], last: 'yesterday' }, neonText: 7 })]) {
    const r = loadRoom(fakeStorage({ [ROOM_KEY]: junk }));
    check(option('wall', r.decor.wall).id === r.decor.wall, `bad wall from ${junk}`);
    check(r.tally.wins.every((n) => Number.isInteger(n) && n >= 0), `bad wins from ${junk}`);
    check(typeof r.neonText === 'string' && r.neonText.length > 0, `bad neon from ${junk}`);
  }
  const r = loadRoom(fakeStorage({ [ROOM_KEY]: JSON.stringify({ decor: { wall: 'nope', floor: 'walnut' } }) }));
  check(r.decor.wall === DECOR_DEFAULTS.wall && r.decor.floor === 'walnut', 'valid field lost / invalid kept');
  check(loadRoom({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }).decor.wall
    === DECOR_DEFAULTS.wall, 'blocked storage');
  check(loadRoom(null).tally.wins[0] === 0, 'no storage');
  return 'all fell back';
});

test('decor choices save and survive reload; unknown ids ignored', () => {
  const st = fakeStorage();
  const r = loadRoom(st);
  check(r.set('wall', 'navy') && r.set('cloth', 'blue') && r.set('rug', 'none'), 'set failed');
  check(!r.set('wall', 'chartreuse') && !r.set('sofa', 'x'), 'unknown accepted');
  r.cycle('neon', 1);
  r.setNeonText('  Our\n Pool  Hall  ');
  const r2 = loadRoom(st);
  check(r2.decor.wall === 'navy' && r2.decor.cloth === 'blue' && r2.decor.rug === 'none', 'not persisted');
  check(r2.decor.neon === CATALOG.find((s) => s.id === 'neon').options[1].id, 'cycle not persisted');
  check(r2.neonText === 'Our Pool Hall', `neon text cleaned wrong: "${r2.neonText}"`);
  r2.setNeonText('x'.repeat(80));
  check(r2.neonText.length === NEON_MAX, 'neon text not capped');
  r2.cycle('wall', -1);
  check(r2.decor.wall !== 'navy', 'cycle back');
  r2.resetDecor();
  check(JSON.stringify(loadRoom(st).decor) === JSON.stringify(DECOR_DEFAULTS), 'reset not saved');
  return 'persisted';
});

test('tally: wins by player slot, persist, date, names can change', () => {
  const st = fakeStorage();
  const r = loadRoom(st);
  const when = new Date('2026-12-05T20:00:00Z');
  r.recordWin(1, when);
  r.recordWin(1, when);
  r.recordWin(0, when);
  r.recordWin(2);           // not a player slot: ignored
  r.recordWin(null);
  const r2 = loadRoom(st);
  check(r2.tally.wins[0] === 1 && r2.tally.wins[1] === 2, `wins ${r2.tally.wins}`);
  check(r2.tally.last === when.toISOString(), 'last date');
  // The tally holds no names at all: renaming can't move wins.
  check(!JSON.stringify(JSON.parse(st.getItem(ROOM_KEY)).tally).match(/Player|name/), 'tally stores names');
  let fired = 0;
  r2.onChange((w) => { if (w === 'tally') fired++; });
  r2.resetTally();
  check(fired === 1 && loadRoom(st).tally.wins.join() === '0,0' && loadRoom(st).tally.last === null, 'reset');
  return '2-1 then reset';
});

test('cleanRoom keeps a future-looking save usable', () => {
  const r = cleanRoom({ v: 9, decor: { wall: 'forest', extra: 'x' }, tally: { wins: [3.7, 1e9] } });
  check(r.v === 1 && r.decor.wall === 'forest' && !('extra' in r.decor), 'decor');
  check(r.tally.wins[0] === 3 && r.tally.wins[1] === 99999, `wins ${r.tally.wins}`);
  return 'cleaned';
});

// --- report ------------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
globalThis.__roomTestResults = results;
if (typeof process !== 'undefined') process.exitCode = failed.length ? 1 : 0;
