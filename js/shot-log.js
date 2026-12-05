// shot-log.js
// -----------------------------------------------------------------------------
// Records every shot so it can be replayed EXACTLY (the physics is
// deterministic: same layout + same strike + same TUNING = same result).
//
// A shot record is plain JSON:
//   { v: 1, shot, savedAt, layout: [{ id, x, y, state }...],
//     strike: { dirX, dirY, speed, spinSide, spinVert },
//     tuning: { ...every physics TUNING value at the time } }
//
// Pure apart from the optional storage adapter (localStorage in the game,
// nothing in tests), so test/cue.test.js can replay records headless.
// -----------------------------------------------------------------------------

export const SHOT_LOG_CAPACITY = 50;
const STORAGE_KEY = 'vrpool.shotlog.v1';

// Snapshot the table right before a strike.
export function captureShot(world, strike) {
  return {
    v: 1,
    shot: world.shotNumber + 1,
    savedAt: new Date().toISOString(),
    layout: world.getLayout(),
    strike: { ...strike },
    tuning: { ...world.tuning },
  };
}

// Put the table back exactly as recorded and take the same shot.
// Note: this also sets the world's TUNING to the recorded values.
export function replayShot(world, record) {
  world.setLayout(record.layout);
  Object.assign(world.tuning, record.tuning);
  return world.strike(record.strike);
}

// Ring buffer of the last SHOT_LOG_CAPACITY shots, newest last.
// storage: { getItem(key), setItem(key, value) } or null (memory only).
export class ShotLog {
  constructor(storage = null) {
    this.storage = storage;
    this.records = [];
    if (storage) {
      try {
        const saved = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
        if (Array.isArray(saved)) this.records = saved.slice(-SHOT_LOG_CAPACITY);
      } catch { /* corrupt or blocked storage: start empty */ }
    }
  }

  add(record) {
    this.records.push(record);
    if (this.records.length > SHOT_LOG_CAPACITY) this.records.shift();
    if (this.storage) {
      try { this.storage.setItem(STORAGE_KEY, JSON.stringify(this.records)); } catch { /* full/blocked */ }
    }
  }

  last() { return this.records[this.records.length - 1] || null; }
}
