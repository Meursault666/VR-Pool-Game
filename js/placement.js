// placement.js
// -----------------------------------------------------------------------------
// Pure rules for putting the cue ball down by hand (ball in hand). No
// Three.js, no DOM: js/ball-in-hand.js uses it in the game and
// test/player.test.js checks it in Node.
//
// Coordinates are the PHYSICS frame (see physics.js): x along the table,
// y across, origin at the cloth center.
// -----------------------------------------------------------------------------

// Extra space kept from other balls, so a placed ball never starts touching.
const BALL_GAP = 0.001;

// Why the cue ball can't go at (x, y), or null if the spot is fine.
//   balls  World.balls
//   geo    World.geo (halfLength, halfWidth, R, pockets)
//   region 'anywhere' (default) | 'kitchen' = behind the head string (the
//          ball's center on or behind the line; Casual rules after a scratch)
// Returns 'off table' | 'kitchen' | 'pocket' | 'ball' | null.
export function cueBallSpotProblem(balls, geo, x, y, region = 'anywhere') {
  const R = geo.R;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 'off table';
  // Whole ball on the cloth, inside the cushion noses.
  if (Math.abs(x) > geo.halfLength - R || Math.abs(y) > geo.halfWidth - R) return 'off table';
  if (region === 'kitchen' && x > geo.headString) return 'kitchen';
  // Not in (or hanging over) a pocket mouth: keep the ball's edge outside
  // the capture circle the physics uses.
  for (const p of geo.pockets) {
    if (Math.hypot(x - p.x, y - p.y) < p.captureRadius + R) return 'pocket';
  }
  // Not overlapping any ball still on the table.
  const min = 2 * R + BALL_GAP;
  for (const b of balls) {
    if (b.id === 0 || !b.active) continue;
    if ((b.x - x) ** 2 + (b.y - y) ** 2 < min * min) return 'ball';
  }
  return null;
}
