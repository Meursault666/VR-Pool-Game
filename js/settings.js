// settings.js
// -----------------------------------------------------------------------------
// Saved preferences (localStorage), as ONE JSON object:
//
//   {
//     v: 3,                              (2 = builds 3.x-4.x; same shape)
//     sound: bool,                       shared: sound effects on/off
//     cueMode: 'simple' | 'realistic',   shared: how the cue works
//     activePlayer: 0 | 1,               whose profile is in use right now
//     players: [ profile, profile ]      one per player, see PLAYER_DEFAULTS
//     game: { ... }                      startup-menu choices, see GAME_DEFAULTS
//   }
//
// Two players share one headset, so comfort and readability settings are
// per player. During a game activePlayer follows the turn (js/game.js);
// the wrist menu / Player panel can still switch by hand.
//
// Pure module (no DOM, no Three.js): test/player.test.js runs it in Node
// with a fake storage object.
// -----------------------------------------------------------------------------

const KEY = 'vrpool.settings.v2';
const OLD_KEY = 'vrpool.settings.v1';   // Phase 3 (flat object)

// Profile fields:
//   name          shown in the menu; edit on the desktop Player panel
//   move          'walk' (left stick slides you) | 'teleport' (left stick
//                 forward aims an arc, let go to jump there)
//   turn          'snap' (30 degree steps) | 'smooth' (continuous)
//   vignette      0 = off, up to 1 = strongest tunnel vision while moving
//                 with the sticks (a comfort aid against motion sickness)
//   aimGuide      'full' | 'short' (cue ball path + ghost ball) | 'off'
//   guideThick    thicker aim guide lines
//   guideContrast high-contrast guide colors with a dark outline
//   textScale     1 = normal, 1.4 = large (menu, help, meters)
//   seated        seated play: lift the viewpoint to standing height
//   seatedLift    meters, measured when this player picks Seated
//
// Player 2 starts with a comfort preset (vignette, bold guide, large text)
// but the same movement as Player 1 (walk; teleport was harder to use).
// Everything stays adjustable per player.
export const PLAYER_DEFAULTS = Object.freeze([
  Object.freeze({
    name: 'Player 1', move: 'walk', turn: 'snap', vignette: 0,
    aimGuide: 'full', guideThick: false, guideContrast: false, textScale: 1,
    seated: false, seatedLift: 0.45,
  }),
  Object.freeze({
    name: 'Player 2', move: 'walk', turn: 'snap', vignette: 0.7,
    aimGuide: 'full', guideThick: true, guideContrast: true, textScale: 1.4,
    seated: false, seatedLift: 0.45,
  }),
]);

// Allowed values, used to clean whatever is in storage (old versions,
// hand edits, corruption) so bad data can never crash the game.
const ENUMS = {
  move: ['walk', 'teleport'],
  turn: ['snap', 'smooth'],
  aimGuide: ['full', 'short', 'off'],
};
export const VIGNETTE_STEPS = [0, 0.4, 0.7, 1];
export const TEXT_SCALES = [1, 1.4];

function cleanProfile(raw, def) {
  const p = { ...def };
  if (!raw || typeof raw !== 'object') return p;
  if (typeof raw.name === 'string' && raw.name.trim()) p.name = raw.name.trim().slice(0, 20);
  for (const [k, allowed] of Object.entries(ENUMS)) if (allowed.includes(raw[k])) p[k] = raw[k];
  for (const k of ['guideThick', 'guideContrast', 'seated']) if (typeof raw[k] === 'boolean') p[k] = raw[k];
  if (Number.isFinite(raw.vignette)) p.vignette = Math.min(1, Math.max(0, raw.vignette));
  if (Number.isFinite(raw.textScale)) p.textScale = Math.min(2, Math.max(0.8, raw.textScale));
  if (Number.isFinite(raw.seatedLift)) p.seatedLift = Math.min(0.9, Math.max(0, raw.seatedLift));
  return p;
}

// Phase 3 saved { cueMode: 'two'|'one', aimGuide: bool, seated, seatedLift }.
// Both old cue modes map to the simple cue: two-handed was only the old
// default, never a choice, and simple is the default now.
function migrateV1(old) {
  const shared = {};
  if (typeof old.aimGuide === 'boolean') shared.aimGuide = old.aimGuide ? 'full' : 'off';
  if (typeof old.seated === 'boolean') shared.seated = old.seated;
  if (Number.isFinite(old.seatedLift)) shared.seatedLift = old.seatedLift;
  return {
    cueMode: 'simple',
    activePlayer: 0,
    players: PLAYER_DEFAULTS.map((d) => ({ ...d, ...shared })),
  };
}

// Startup-menu choices (Phase 4), shared by both players:
//   rulesBase     'casual' | 'regulation'   preset (see js/rules.js)
//   ballInHand, callEight, railRequired      house-rule toggles; null = use
//                                            the preset's value
//   aiLevel       'easy' | 'medium' | 'hard'
//   opponent      'human' (2 PLAYER) | 'ai' (vs the CPU, Phase 5)
// Missing in older saves: they just get these defaults.
export const GAME_DEFAULTS = Object.freeze({
  rulesBase: 'casual', ballInHand: null, callEight: null, railRequired: null, aiLevel: 'medium',
  opponent: 'human',
});
export const AI_LEVELS = ['easy', 'medium', 'hard'];

function cleanGame(raw) {
  const g = { ...GAME_DEFAULTS };
  if (!raw || typeof raw !== 'object') return g;
  if (raw.rulesBase === 'regulation') g.rulesBase = 'regulation';
  if (raw.opponent === 'ai') g.opponent = 'ai';
  for (const k of ['ballInHand', 'callEight', 'railRequired']) if (typeof raw[k] === 'boolean') g[k] = raw[k];
  if (AI_LEVELS.includes(raw.aiLevel)) g.aiLevel = raw.aiLevel;
  return g;
}

function read(storage, key) {
  try {
    const text = storage && storage.getItem(key);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;     // blocked storage or broken JSON: start fresh
  }
}

// storage: localStorage-like ({ getItem, setItem }) or null (nothing saved).
export function loadSettings(storage = globalThis.localStorage ?? null) {
  let raw = read(storage, KEY);
  if (!raw || typeof raw !== 'object') {
    const old = read(storage, OLD_KEY);
    raw = old && typeof old === 'object' ? migrateV1(old) : {};
  }

  const s = {
    cueMode: raw.cueMode === 'realistic' ? 'realistic' : 'simple',
    activePlayer: raw.activePlayer === 1 ? 1 : 0,
    players: PLAYER_DEFAULTS.map((d, i) => cleanProfile(Array.isArray(raw.players) ? raw.players[i] : null, d)),
    game: cleanGame(raw.game),
    sound: raw.sound !== false,          // shared: sound effects on/off
  };
  // Saves from before build 5.0 (v 2) still carry the old Player 2 default
  // of teleport; move them to walk once. A choice made after that sticks.
  if (raw.v === 2 && s.players[1].move === 'teleport') s.players[1].move = 'walk';

  const listeners = new Set();
  Object.defineProperties(s, {
    // The profile in use right now.
    player: { value: () => s.players[s.activePlayer] },
    // Persist without notifying (e.g. typing a name).
    save: {
      value: () => {
        const plain = {
          v: 3, cueMode: s.cueMode, activePlayer: s.activePlayer, players: s.players, game: s.game, sound: s.sound,
        };
        try { if (storage) storage.setItem(KEY, JSON.stringify(plain)); } catch { /* blocked */ }
      },
    },
    // Persist AND tell every listener (menus, panels, guide...) to refresh.
    changed: { value: () => { s.save(); for (const fn of listeners) fn(s); } },
    onChange: { value: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } },
  });
  return s;
}

// Next value in a list (wraps), for menu rows that cycle through options.
export function cycle(list, value) {
  const i = list.indexOf(value);
  return list[(i + 1) % list.length];
}
