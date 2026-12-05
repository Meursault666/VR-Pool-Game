// room-save.js
// -----------------------------------------------------------------------------
// The decoration catalog and the room's save object (Phase 6).
//
// Saved in localStorage as ONE versioned JSON object, separate from the
// settings (js/settings.js stays as it was):
//
//   {
//     v: 1,
//     decor: { wall: 'terracotta', floor: 'oak', ... },   one option id per slot
//     neonText: 'Rack ’em',
//     tally: { wins: [n, n], last: '2026-12-05T20:14:00.000Z' | null },
//   }
//
// The tally is the all-time 2-player win count between the two human
// players, by player SLOT (index 0 / 1), never by name: renaming a player
// keeps their wins. CPU games never touch it (main.js only records racks
// won in 2-player matches).
//
// Photos are NOT here: they live in IndexedDB on this device (js/photos.js).
//
// Pure module (no DOM, no Three.js): test/room.test.js runs it in Node with
// a fake storage object. Anything missing, unknown or corrupt in storage
// falls back to the defaults, so a bad save can never break the room.
// -----------------------------------------------------------------------------

export const ROOM_KEY = 'vrpool.room.v1';
export const ROOM_VERSION = 1;
export const NEON_MAX = 24;

// Slots: [id, label, options]. Each option: { id, name, ...look values }.
// The FIRST option of each slot is the default: the room has to look
// finished before anyone decorates.
export const CATALOG = [
  {
    id: 'wall', name: 'Wall color', options: [
      { id: 'terracotta', name: 'Terracotta', color: '#b5784a' },
      { id: 'oxblood', name: 'Oxblood', color: '#7a2f2a' },
      { id: 'forest', name: 'Forest green', color: '#3f5a40' },
      { id: 'mustard', name: 'Mustard', color: '#b8893a' },
      { id: 'navy', name: 'Midnight blue', color: '#2f3d5c' },
      { id: 'cream', name: 'Warm cream', color: '#c9b28c' },
    ],
  },
  {
    id: 'floor', name: 'Floor', options: [
      { id: 'oak', name: 'Honey oak', tone: [1, 0.66, 0.4], base: 120 },
      { id: 'walnut', name: 'Dark walnut', tone: [1, 0.62, 0.42], base: 70 },
      { id: 'ash', name: 'Light ash', tone: [1, 0.86, 0.66], base: 150 },
      { id: 'cherry', name: 'Cherry', tone: [1, 0.5, 0.32], base: 115 },
      { id: 'checker', name: 'Checkered tile', checker: ['#1c1a18', '#d9cfbc'] },
    ],
  },
  {
    id: 'cloth', name: 'Table cloth', options: [
      { id: 'green', name: 'Tournament green', color: '#1f6b3a', cushion: '#1a5c32' },
      { id: 'blue', name: 'Electric blue', color: '#1f4f8c', cushion: '#1a4479' },
      { id: 'burgundy', name: 'Burgundy', color: '#6e1f2a', cushion: '#5e1a24' },
      { id: 'grey', name: 'Steel grey', color: '#4d5257', cushion: '#42464a' },
      { id: 'teal', name: 'Teal', color: '#16615f', cushion: '#125351' },
    ],
  },
  {
    id: 'rug', name: 'Rug', options: [
      { id: 'persian', name: 'Persian red' },
      { id: 'navy', name: 'Navy border' },
      { id: 'stripes', name: 'Warm stripes' },
      { id: 'diamond', name: 'Diamond pattern' },
      { id: 'none', name: 'None' },
    ],
  },
  {
    id: 'posterL', name: 'Poster (left)', options: [
      { id: 'eightball', name: 'Eight Ball' },
      { id: 'rack', name: 'Rack ’em' },
      { id: 'club', name: 'Corner Pocket Club' },
      { id: 'chalk', name: 'Chalk Up' },
      { id: 'sunset', name: 'Sunset (abstract)' },
      { id: 'none', name: 'None' },
    ],
  },
  {
    id: 'posterR', name: 'Poster (right)', options: [
      { id: 'club', name: 'Corner Pocket Club' },
      { id: 'eightball', name: 'Eight Ball' },
      { id: 'rack', name: 'Rack ’em' },
      { id: 'chalk', name: 'Chalk Up' },
      { id: 'sunset', name: 'Sunset (abstract)' },
      { id: 'none', name: 'None' },
    ],
  },
  {
    id: 'neon', name: 'Neon color', options: [
      { id: 'pink', name: 'Hot pink', color: '#ff4fa3' },
      { id: 'blue', name: 'Ice blue', color: '#4fd8ff' },
      { id: 'amber', name: 'Amber', color: '#ffb347' },
      { id: 'green', name: 'Lime', color: '#8dff5a' },
      { id: 'red', name: 'Red', color: '#ff4040' },
      { id: 'white', name: 'Warm white', color: '#fff1d6' },
      { id: 'off', name: 'Off (unlit)', color: '#8a7f74', off: true },
    ],
  },
  {
    id: 'lampStyle', name: 'Lamp shade', options: [
      { id: 'long', name: 'Long shade' },
      { id: 'domes', name: 'Three domes' },
      { id: 'lanterns', name: 'Two lanterns' },
    ],
  },
  {
    id: 'lampColor', name: 'Lamp color', options: [
      { id: 'green', name: 'Banker green', color: '#173d2a' },
      { id: 'burgundy', name: 'Burgundy', color: '#5a1a22' },
      { id: 'black', name: 'Black', color: '#141414' },
      { id: 'brass', name: 'Brass', color: '#9a7a3a', metal: true },
      { id: 'cream', name: 'Cream', color: '#d8ccb0' },
    ],
  },
  {
    id: 'seating', name: 'Armchairs', options: [
      { id: 'leather', name: 'Brown leather', color: '#5a3320' },
      { id: 'oxblood', name: 'Oxblood', color: '#5e1c1c' },
      { id: 'green', name: 'Bottle green', color: '#24432e' },
      { id: 'navy', name: 'Navy', color: '#22304d' },
      { id: 'mustard', name: 'Mustard', color: '#a87b2a' },
      { id: 'none', name: 'None' },
    ],
  },
  {
    id: 'sideTable', name: 'Side table', options: [
      { id: 'walnut', name: 'Walnut', color: '#4a2e1c' },
      { id: 'oak', name: 'Oak', color: '#8a6238' },
      { id: 'black', name: 'Black', color: '#1a1714' },
      { id: 'none', name: 'None' },
    ],
  },
  {
    id: 'plant', name: 'Plant', options: [
      { id: 'fern', name: 'Fern' },
      { id: 'snake', name: 'Snake plant' },
      { id: 'palm', name: 'Little palm' },
      { id: 'none', name: 'None' },
    ],
  },
  {
    id: 'music', name: 'Music prop', options: [
      { id: 'jukebox', name: 'Jukebox' },
      { id: 'radio', name: 'Old radio' },
      { id: 'none', name: 'None' },
    ],
  },
  {
    id: 'frames', name: 'Photo frames', options: [
      { id: 'walnut', name: 'Walnut', color: '#3a2414' },
      { id: 'black', name: 'Black', color: '#121212' },
      { id: 'gold', name: 'Gold', color: '#a8842f', metal: true },
      { id: 'white', name: 'White', color: '#e8e2d6' },
    ],
  },
];

// Quick presets for the neon text (the VR wrist menu cycles these; the 2D
// page can type anything).
export const NEON_PRESETS = ['Rack ’em', 'Game Room', '8-Ball', 'Cozy Corner', 'Open Late', 'Chalk Up'];

const SLOT = Object.fromEntries(CATALOG.map((s) => [s.id, s]));
export const slot = (id) => SLOT[id] || null;
export function option(slotId, optionId) {
  const s = SLOT[slotId];
  if (!s) return null;
  return s.options.find((o) => o.id === optionId) || s.options[0];
}
export const DECOR_DEFAULTS = Object.freeze(Object.fromEntries(CATALOG.map((s) => [s.id, s.options[0].id])));

export function cleanNeon(text) {
  if (typeof text !== 'string') return NEON_PRESETS[0];
  // One line, printable, short.
  const t = text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NEON_MAX);
  return t || NEON_PRESETS[0];
}

function cleanCount(n) {
  return Number.isFinite(n) && n > 0 ? Math.min(99999, Math.floor(n)) : 0;
}

// Raw (anything) -> a valid room object. Never throws.
export function cleanRoom(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const decor = {};
  const d = r.decor && typeof r.decor === 'object' ? r.decor : {};
  for (const s of CATALOG) {
    decor[s.id] = s.options.some((o) => o.id === d[s.id]) ? d[s.id] : s.options[0].id;
  }
  const t = r.tally && typeof r.tally === 'object' ? r.tally : {};
  const wins = Array.isArray(t.wins) ? t.wins : [];
  const last = typeof t.last === 'string' && !Number.isNaN(Date.parse(t.last)) ? t.last : null;
  return {
    v: ROOM_VERSION,
    decor,
    neonText: cleanNeon(r.neonText),
    tally: { wins: [cleanCount(wins[0]), cleanCount(wins[1])], last },
  };
}

// storage: localStorage-like or null. Returns the live room object with
// helper methods (not saved): set, cycle, recordWin, resetTally, save,
// onChange.
export function loadRoom(storage = globalThis.localStorage ?? null) {
  let raw = null;
  try {
    const text = storage && storage.getItem(ROOM_KEY);
    raw = text ? JSON.parse(text) : null;
  } catch {
    raw = null;            // blocked storage or broken JSON: defaults
  }
  const room = cleanRoom(raw);
  const listeners = new Set();
  const notify = (what) => { for (const fn of listeners) fn(what); };

  Object.defineProperties(room, {
    save: {
      value: () => {
        const plain = { v: ROOM_VERSION, decor: room.decor, neonText: room.neonText, tally: room.tally };
        try { if (storage) storage.setItem(ROOM_KEY, JSON.stringify(plain)); } catch { /* blocked / full */ }
      },
    },
    // Pick an option for a slot (unknown ids ignored). Returns true if changed.
    set: {
      value: (slotId, optionId) => {
        const s = SLOT[slotId];
        if (!s || !s.options.some((o) => o.id === optionId) || room.decor[slotId] === optionId) return false;
        room.decor[slotId] = optionId;
        room.save();
        notify(slotId);
        return true;
      },
    },
    // Next (dir = 1) or previous (-1) option, wrapping.
    cycle: {
      value: (slotId, dir = 1) => {
        const s = SLOT[slotId];
        if (!s) return;
        const i = s.options.findIndex((o) => o.id === room.decor[slotId]);
        const n = s.options.length;
        room.set(slotId, s.options[(((i + dir) % n) + n) % n].id);
      },
    },
    setNeonText: {
      value: (text) => {
        const t = cleanNeon(text);
        if (t === room.neonText) return;
        room.neonText = t;
        room.save();
        notify('neonText');
      },
    },
    cycleNeonText: {
      value: () => {
        const i = NEON_PRESETS.indexOf(room.neonText);
        room.setNeonText(NEON_PRESETS[(i + 1) % NEON_PRESETS.length]);
      },
    },
    resetDecor: {
      value: () => {
        Object.assign(room.decor, DECOR_DEFAULTS);
        room.neonText = NEON_PRESETS[0];
        room.save();
        notify('all');
      },
    },
    // A 2-player rack was won by player slot 0 or 1.
    recordWin: {
      value: (winner, when = new Date()) => {
        if (winner !== 0 && winner !== 1) return;
        room.tally.wins[winner]++;
        room.tally.last = when.toISOString();
        room.save();
        notify('tally');
      },
    },
    resetTally: {
      value: () => {
        room.tally = { wins: [0, 0], last: null };
        room.save();
        notify('tally');
      },
    },
    onChange: { value: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } },
  });
  return room;
}
