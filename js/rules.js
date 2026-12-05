// rules.js
// =============================================================================
// 8-BALL RULES — pure, no Three.js, no DOM (test/rules.test.js runs it in Node).
//
// Input: one summary per shot, built from the physics events (physics.js):
//   {
//     firstContact: ballId | null,        first object ball the cue ball hit
//     pocketed: [ballId...],              in the order they dropped (may include 0)
//     pockets: { [ballId]: pocketId },    where each one dropped (needed to
//                                         check a called 8; optional otherwise)
//     railAfterFirstContact: bool,
//     railBallsAfterContact: [ballId...], distinct balls that hit a rail after
//                                         first contact
//     cuePocketed: bool,
//     offTable: [ballId...],
//   }
// Output: a result object (see shot()) and the updated game state. The game
// glue (js/game.js) moves the balls, shows messages and hands the headset over.
//
// -----------------------------------------------------------------------------
// RULE OPTIONS
//   base          'casual' | 'regulation'. Sets the three toggles below AND
//                 two rules that have no toggle:
//                   8 on the break:  casual = breaker WINS
//                                    regulation = 8 is re-spotted, breaker
//                                    keeps shooting (table stays open)
//                   foul while pocketing the 8 (scratch, wrong ball first...):
//                                    casual = 8 re-spotted, foul, turn passes
//                                    regulation = LOSS
//   ballInHand    foul = incoming player places the cue ball anywhere.
//                 Off: foul just ends the turn; after a scratch the cue ball
//                 goes in hand BEHIND THE HEAD STRING (the "kitchen").
//   callEight     the shooter must call a pocket before shooting at the 8;
//                 the 8 in any other pocket loses.
//   railRequired  after the cue ball hits a ball, something must be pocketed
//                 or some ball (cue ball included) must touch a rail.
//
// FOULS (first that applies is the one reported)
//   scratch       cue ball pocketed
//   cueOff        cue ball left the table
//   noContact     cue ball hit nothing
//   wrongBall     first ball hit was not one of yours (open table: the 8)
//   noRail        railRequired and nothing pocketed / no rail after contact
//   ballOff       an object ball left the table (it is re-spotted)
//   weakBreak     break: nothing pocketed and fewer than 4 object balls
//                 reached a rail. A foul in both presets; with ball in hand
//                 off (Casual) a foul is just a turn change, as the spec asks.
//
// OPEN TABLE: after the break, until someone legally pockets a ball. The
// group of the FIRST ball pocketed on that shot becomes theirs (if a solid
// and a stripe drop together, the first one to drop decides). On an open
// table any ball but the 8 may be hit first. Balls pocketed on the break do
// not assign groups.
// =============================================================================

export const RULE_PRESETS = Object.freeze({
  casual: Object.freeze({ ballInHand: false, callEight: false, railRequired: false }),
  regulation: Object.freeze({ ballInHand: true, callEight: true, railRequired: true }),
});
export const TOGGLES = ['ballInHand', 'callEight', 'railRequired'];

export const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
export const STRIPES = [9, 10, 11, 12, 13, 14, 15];
export const EIGHT = 8;
export const groupOf = (id) => (id >= 1 && id <= 7 ? 'solid' : id >= 9 && id <= 15 ? 'stripe' : null);
const otherGroup = (g) => (g === 'solid' ? 'stripe' : 'solid');
const groupBalls = (g) => (g === 'solid' ? SOLIDS : STRIPES);

// Full options from a base preset name plus optional toggle overrides.
export function makeRuleOptions(base = 'casual', overrides = {}) {
  const b = base === 'regulation' ? 'regulation' : 'casual';
  const o = { base: b, ...RULE_PRESETS[b] };
  for (const k of TOGGLES) if (typeof overrides[k] === 'boolean') o[k] = overrides[k];
  return o;
}

// 'Casual' | 'Regulation' | 'Casual (custom)' ...
export function rulesLabel(o) {
  const name = o.base === 'regulation' ? 'Regulation' : 'Casual';
  const custom = TOGGLES.some((k) => o[k] !== RULE_PRESETS[o.base][k]);
  return custom ? `${name} (custom)` : name;
}

export const FOUL_TEXT = {
  scratch: 'scratch (cue ball pocketed)',
  cueOff: 'cue ball off the table',
  noContact: 'the cue ball didn’t hit any ball',
  wrongBall: 'hit the wrong ball first',
  noRail: 'no ball hit a rail after contact',
  ballOff: 'a ball left the table',
  weakBreak: 'weak break (nothing pocketed, fewer than 4 balls hit a rail)',
};

export class EightBall {
  // options: from makeRuleOptions(). breaker: 0 | 1.
  constructor({ options = makeRuleOptions(), breaker = 0 } = {}) {
    this.options = { ...options };
    this.breaker = breaker;
    this.current = breaker;
    this.groups = [null, null];          // 'solid' | 'stripe' per player
    this.isBreak = true;
    this.onTable = new Set([...SOLIDS, EIGHT, ...STRIPES]);
    this.calledPocket = null;
    this.over = false;
    this.winner = null;
    this.shots = 0;
    this.lastResult = null;
  }

  get open() { return this.groups[0] === null; }

  // An independent copy (the AI judges simulated shots with it).
  clone() {
    const c = new EightBall({ options: this.options, breaker: this.breaker });
    c.current = this.current;
    c.groups = [...this.groups];
    c.isBreak = this.isBreak;
    c.onTable = new Set(this.onTable);
    c.calledPocket = this.calledPocket;
    c.over = this.over;
    c.winner = this.winner;
    c.shots = this.shots;
    return c;
  }

  // Balls of the player's group still on the table (null while open).
  remaining(player) {
    const g = this.groups[player];
    return g ? groupBalls(g).filter((id) => this.onTable.has(id)) : null;
  }

  // Shooting at the 8: group assigned and every ball of it is down.
  onEight(player) {
    const r = this.remaining(player);
    return r !== null && r.length === 0;
  }

  // What the player must hit first: 'any' (open, not the 8) | group | 'eight'.
  target(player = this.current) {
    if (this.onEight(player)) return 'eight';
    return this.groups[player] || 'any';
  }

  // Ball ids the player may legally hit first right now.
  legalTargets(player = this.current) {
    const t = this.target(player);
    if (t === 'eight') return [EIGHT];
    const on = [...this.onTable].sort((a, b) => a - b);
    return t === 'any' ? on.filter((id) => id !== EIGHT) : on.filter((id) => groupOf(id) === t);
  }

  // Does the current shooter have to call a pocket before shooting?
  needsCall() {
    return !this.over && !this.isBreak && this.options.callEight && this.onEight(this.current);
  }

  callPocket(pocketId) { this.calledPocket = pocketId; }

  // Apply one finished shot. Returns:
  //   { shooter, isBreak, foul: null | code, pocketed: [object ball ids],
  //     assigned: null | group (to shooter), continues: bool,
  //     next: player, ballInHand: null | 'anywhere' | 'kitchen',
  //     respot: [ids to put back on the foot spot],
  //     gameOver: null | { winner, reason }, eightPocket }
  // gameOver.reason: 'eight' (legal 8) | 'breakEight' | 'earlyEight' |
  //   'eightFoul' (foul on the 8) | 'wrongPocket' (8 not in the called pocket)
  shot(ev) {
    if (this.over) throw new Error('game is over');
    const o = this.options;
    const shooter = this.current;
    const opp = 1 - shooter;
    const isBreak = this.isBreak;
    const pocketedAll = ev.pocketed || [];
    const offTable = ev.offTable || [];
    const cueGone = !!ev.cuePocketed || pocketedAll.includes(0) || offTable.includes(0);
    const objects = pocketedAll.filter((id) => id !== 0);
    const objectsOff = offTable.filter((id) => id !== 0);
    const eightDown = objects.includes(EIGHT);
    const wasOnEight = this.onEight(shooter);
    const target = this.target(shooter);
    const first = ev.firstContact ?? null;
    const eightPocket = ev.pockets && ev.pockets[EIGHT] !== undefined ? ev.pockets[EIGHT] : null;

    // --- foul ---------------------------------------------------------------
    let foul = null;
    if (ev.cuePocketed || pocketedAll.includes(0)) foul = 'scratch';
    else if (offTable.includes(0)) foul = 'cueOff';
    else if (first === null) foul = 'noContact';
    else if (!isBreak && !legalFirst(first, target)) foul = 'wrongBall';
    else if (!isBreak && o.railRequired && objects.length === 0 && !ev.railAfterFirstContact) foul = 'noRail';
    else if (objectsOff.length) foul = 'ballOff';
    else if (isBreak && objects.length === 0) {
      const railed = (ev.railBallsAfterContact || []).filter((id) => id !== 0);
      if (railed.length < 4) foul = 'weakBreak';
    }

    // Book-keeping: pocketed / off-table balls leave the table.
    for (const id of objects) this.onTable.delete(id);
    const respot = [...objectsOff];

    const res = {
      shooter, isBreak, foul, pocketed: objects, assigned: null, continues: false,
      next: opp, ballInHand: null, respot, gameOver: null, eightPocket,
    };

    // --- the 8 ----------------------------------------------------------------
    if (eightDown) {
      if (isBreak) {
        if (o.base === 'casual' && !foul) return this.finish(res, shooter, 'breakEight');
        respot.push(EIGHT);                     // regulation, or casual + foul
      } else if (!wasOnEight) {
        return this.finish(res, opp, 'earlyEight');
      } else if (foul) {
        if (o.base === 'regulation') return this.finish(res, opp, 'eightFoul');
        respot.push(EIGHT);                     // casual: 8 back up, foul stands
      } else if (o.callEight && this.calledPocket !== null && eightPocket !== null
        && eightPocket !== this.calledPocket) {
        return this.finish(res, opp, 'wrongPocket');
      } else {
        return this.finish(res, shooter, 'eight');
      }
    }
    for (const id of respot) this.onTable.add(id);

    // --- groups + whose turn ---------------------------------------------------
    const pocketedNow = objects.filter((id) => id !== EIGHT && !respot.includes(id));
    if (!foul) {
      if (isBreak) {
        res.continues = pocketedNow.length > 0 || (eightDown && o.base === 'regulation');
      } else {
        if (this.open && pocketedNow.length) {
          const g = groupOf(pocketedNow[0]);
          this.groups[shooter] = g;
          this.groups[opp] = otherGroup(g);
          res.assigned = g;
        }
        const mine = this.groups[shooter];
        res.continues = !!mine && pocketedNow.some((id) => groupOf(id) === mine);
      }
    }
    if (res.continues) res.next = shooter;

    if (foul) {
      if (o.ballInHand) res.ballInHand = 'anywhere';
      else if (cueGone) res.ballInHand = 'kitchen';
    }

    this.current = res.next;
    this.isBreak = false;
    this.calledPocket = null;
    this.shots++;
    this.lastResult = res;
    return res;
  }

  finish(res, winner, reason) {
    this.over = true;
    this.winner = winner;
    this.isBreak = false;
    this.calledPocket = null;
    this.shots++;
    res.gameOver = { winner, reason };
    res.next = winner;
    res.continues = false;
    this.lastResult = res;
    return res;
  }
}

function legalFirst(first, target) {
  if (target === 'eight') return first === EIGHT;
  if (target === 'any') return first !== EIGHT;
  return groupOf(first) === target;
}

// -----------------------------------------------------------------------------
// Plain-language result lines. names = ['Player 1', 'Player 2'].
// -----------------------------------------------------------------------------
const GROUP_NAME = { solid: 'solids', stripe: 'stripes' };
export const groupName = (g) => GROUP_NAME[g] || 'open table';

function ballList(ids) {
  const s = ids.map((id) => `the ${id}`);
  return s.length <= 1 ? s.join('') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`;
}

export function describeResult(res, names) {
  const who = names[res.shooter];
  const next = names[res.next];
  if (res.gameOver) {
    const w = names[res.gameOver.winner];
    switch (res.gameOver.reason) {
      case 'eight': return `${who} pocketed the 8. ${w} wins the rack!`;
      case 'breakEight': return `${who} made the 8 on the break. ${w} wins the rack!`;
      case 'earlyEight': return `${who} pocketed the 8 too early. ${w} wins the rack.`;
      case 'eightFoul': return `${who} pocketed the 8 on a foul: ${FOUL_TEXT[res.foul]}. ${w} wins the rack.`;
      case 'wrongPocket': return `${who} pocketed the 8 in the wrong pocket. ${w} wins the rack.`;
      default: return `${w} wins the rack.`;
    }
  }
  const parts = [];
  if (res.foul) {
    let s = `Foul: ${FOUL_TEXT[res.foul]}.`;
    if (res.respot.includes(EIGHT)) s += ' The 8 goes back on the spot.';
    if (res.ballInHand === 'anywhere') s += ` Ball in hand, ${next}.`;
    else if (res.ballInHand === 'kitchen') s += ` ${next}: cue ball behind the line.`;
    else s += ` ${next}'s turn.`;
    return s;
  }
  const made = res.pocketed.filter((id) => !res.respot.includes(id));
  if (made.length) parts.push(`${who} pocketed ${ballList(made)}`);
  else if (res.isBreak && res.respot.includes(EIGHT)) parts.push(`${who} made the 8 on the break`);
  else if (res.isBreak) parts.push(`${who} broke, nothing went in`);
  else parts.push(`${who} missed`);
  if (res.respot.includes(EIGHT)) parts.push('the 8 goes back on the spot');
  if (res.assigned) parts.push(`${who} has ${GROUP_NAME[res.assigned]}`);
  let s = parts.join(' — ');
  s += res.continues ? ' — shoots again.' : ` — ${next}'s turn.`;
  return s;
}
