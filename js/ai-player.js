// ai-player.js
// -----------------------------------------------------------------------------
// The CPU opponent at the table: runs the pure search (js/ai.js) a few
// milliseconds per frame, then places the cue ball (ball in hand: instantly),
// calls the pocket, and plays the shot with its own cue: the cue comes in,
// settles, draws back (further for harder shots), strokes through, follows
// through and goes away. The shot itself is a normal World.strike() with the
// same numbers a person's cue makes, logged in the shot log like any shot.
//
// No aim guide is drawn for the CPU (you just watch it shoot).
//
// js/game.js decides WHEN it is the CPU's turn (phase 'ai'); this module
// only acts while game.aiState() says so. The menu pauses it; a new rack
// cancels it.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { CUE } from './physics.js';
import { think } from './ai.js';
import { captureShot } from './shot-log.js';
import { buildCue, poseCue } from './cue.js';

const SLICE_MS = 5;                     // search time per frame (72 Hz frame = 13.9 ms)
const THINK_MIN = 0.8;                  // s, the visible "thinking" pause (min..min+range)
const THINK_RANGE = 0.7;
const ELEVATION = THREE.MathUtils.degToRad(5);
const ADDRESS_GAP = 0.025;              // m between tip and ball when settled

export function createAiPlayer({ surface, world, ballSet, game, aiTuning, shotLog, onShot = () => {} }) {
  const R = world.geo.R;
  const cue = buildCue();
  cue.name = 'cpu-cue';
  cue.visible = false;
  surface.add(cue);

  let job = null;
  const center = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const tip = new THREE.Vector3();

  function startJob(s) {
    const it = think({
      layout: world.getLayout(), geo: world.geo, game: s.rules, ballInHand: s.hand,
      level: s.level, physTuning: world.tuning, tuning: aiTuning, rand: Math.random,
    });
    job = {
      turn: s.turn, token: s.token, it, result: null, stage: 'think', t: 0,
      wait: THINK_MIN + Math.random() * THINK_RANGE,
    };
  }

  function cancel() {
    job = null;
    cue.visible = false;
  }

  // Fallback if the search ever fails: tap the nearest legal ball.
  function fallback(s) {
    const c = world.balls[CUE];
    const legal = s.rules.legalTargets();
    let best = null;
    for (const b of world.balls) {
      if (!b.active || !legal.includes(b.id)) continue;
      const d = Math.hypot(b.x - c.x, b.y - c.y);
      if (!best || d < best.d) best = { b, d };
    }
    const dx = best ? best.b.x - c.x : 1;
    const dy = best ? best.b.y - c.y : 0;
    const l = Math.hypot(dx, dy) || 1;
    return { strike: { dirX: dx / l, dirY: dy / l, speed: 2.5, spinSide: 0, spinVert: 0 }, place: null, call: null };
  }

  // Cue pose for a tip distance `gap` from the cue ball (negative = through it).
  function pose(gap) {
    const st = job.result.strike;
    const b = world.balls[CUE];
    center.set(b.x, R, -b.y);
    dir.set(st.dirX * Math.cos(ELEVATION), -Math.sin(ELEVATION), -st.dirY * Math.cos(ELEVATION)).normalize();
    side.set(st.dirY, 0, st.dirX).normalize();     // to the right of the shot (surface frame)
    tip.copy(center).addScaledVector(dir, -(R + gap));
    tip.addScaledVector(side, (st.spinSide || 0) * R * 0.8);
    tip.y += (st.spinVert || 0) * R * 0.8;
    poseCue(cue, tip, dir);
  }

  const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));

  function update(dt) {
    const s = game.aiState();
    if (job && job.stage !== 'follow' && job.stage !== 'away') {
      if (!s) {
        if (game.isMenuOpen()) return;         // paused while the menu is up
        cancel();                              // new rack / back to menu
        return;
      }
      if (s.turn !== job.turn || s.token !== job.token) cancel();
    }
    if (!job) {
      if (s) startJob(s);
      else return;
    }
    job.t += Math.max(0, dt);

    switch (job.stage) {
      case 'think': {
        // Search a slice of time per frame (never a hitch).
        const t0 = performance.now();
        try {
          while (!job.result && performance.now() - t0 < SLICE_MS) {
            const r = job.it.next();
            if (r.done) job.result = r.value;
          }
        } catch (e) {
          console.warn('AI search failed, playing a safe tap instead', e);
          job.result = fallback(s);
        }
        if (job.result && job.t >= job.wait) {
          const { place, call } = job.result;
          if (place) {
            world.placeCueBall(place.x, place.y);
            ballSet.reset();
          }
          if (call !== null && call !== undefined) game.aiCall(call);
          job.stage = 'approach';
          job.t = 0;
          // How far it draws back: more for harder shots.
          job.power = Math.min(1, job.result.strike.speed / 9);
          job.back = 0.05 + 0.17 * job.power;
        }
        break;
      }
      case 'approach': {                        // slides in from behind
        cue.visible = true;
        const k = ease(job.t / 0.6);
        pose(ADDRESS_GAP + (1 - k) * 0.45);
        if (job.t >= 0.6) { job.stage = 'settle'; job.t = 0; }
        break;
      }
      case 'settle': {                          // two small practice strokes
        const w = Math.sin(job.t / 0.7 * Math.PI * 2) * 0.012;
        pose(ADDRESS_GAP + 0.012 + w);
        if (job.t >= 0.7) { job.stage = 'back'; job.t = 0; }
        break;
      }
      case 'back': {
        const k = ease(job.t / 0.45);
        pose(ADDRESS_GAP + 0.012 + k * job.back);
        if (job.t >= 0.55) { job.stage = 'stroke'; job.t = 0; }
        break;
      }
      case 'stroke': {
        const dur = 0.2 - 0.12 * job.power;
        const k = Math.min(1, job.t / dur);
        pose((ADDRESS_GAP + 0.012 + job.back) * (1 - k * k));
        if (k >= 1) {
          const strike = job.result.strike;
          if (!world.allAsleep()) { cancel(); break; }
          shotLog.add(captureShot(world, strike));
          world.strike(strike);
          onShot(strike, { cpu: true });
          job.stage = 'follow';
          job.t = 0;
          job.hit = { ...world.balls[CUE] };
        }
        break;
      }
      case 'follow': {                          // through the ball, then hold
        const k = ease(job.t / 0.18);
        poseAt(job.hit, -k * (0.04 + 0.1 * job.power));
        if (job.t >= 0.6) { job.stage = 'away'; job.t = 0; }
        break;
      }
      case 'away': {
        const k = ease(job.t / 0.5);
        poseAt(job.hit, -(0.04 + 0.1 * job.power) + k * 0.6);
        if (job.t >= 0.5) cancel();
        break;
      }
      default:
        cancel();
    }
  }

  // After the strike the cue ball is gone: pose from where it was hit.
  function poseAt(b, gap) {
    const st = job.result.strike;
    center.set(b.x, R, -b.y);
    dir.set(st.dirX * Math.cos(ELEVATION), -Math.sin(ELEVATION), -st.dirY * Math.cos(ELEVATION)).normalize();
    tip.copy(center).addScaledVector(dir, -(R + gap));
    poseCue(cue, tip, dir);
  }

  return {
    update,
    isBusy: () => !!job,
    // 'thinking' | 'shooting' | null (for the HUD)
    status: () => (!job ? null : job.stage === 'think' ? 'thinking' : 'shooting'),
    cancel,
  };
}
