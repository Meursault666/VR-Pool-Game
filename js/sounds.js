// sounds.js
// -----------------------------------------------------------------------------
// Table sounds (Web Audio), driven by the physics events. Files live in
// Sounds/<name>.mp3; a missing or broken file is simply silent.
//
//   cue-hit-soft / cue-hit-hard   the cue strikes (by speed)
//   break                         first shot of a rack, if hit hard
//   miscue                        realistic cue slipped off the ball
//   ball-click-soft / -clack-hard ball on ball (by impact speed)
//   cushion                       ball into a rail
//   pocket / pocket-rattle        ball drops (rattle when it comes in fast)
//   ball-roll                     one quiet loop, louder the more is rolling
//   rack                          a new rack is set up
//   menu-click                    UI buttons (desktop and VR)
//
// Every table sound is positioned where it happens (equal-power panning,
// so it works in the headset and on desktop speakers alike); the listener
// follows the camera every frame. Voices are capped and repeats rate-limited
// so the break doesn't turn into noise.
//
// Browsers only allow audio after a click / key / entering VR, so the audio
// context is resumed on the first such gesture.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { CUE } from './physics.js';

const NAMES = [
  'ball-clack-hard', 'ball-click-soft', 'ball-roll', 'break', 'cue-hit-hard', 'cue-hit-soft',
  'cushion', 'menu-click', 'miscue', 'pocket-rattle', 'pocket', 'rack',
];
const MAX_VOICES = 20;
const MIN_GAP = {                // s between two plays of the same sound
  'ball-click-soft': 0.025, 'ball-clack-hard': 0.02, cushion: 0.025, pocket: 0.05, 'pocket-rattle': 0.05,
};
const BREAK_MUTE = 0.25;         // s of no click sounds right after the break hit

export function createSounds({ world, surface, camera, renderer, settings, build = '' }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return { update() {}, click() {}, onRack() {}, onShot() {} };
  let ctx;
  try { ctx = new AC(); } catch { return { update() {}, click() {}, onRack() {}, onShot() {} }; }

  const master = ctx.createGain();
  master.gain.value = settings.sound ? 0.9 : 0;
  master.connect(ctx.destination);
  const buffers = {};
  const lastPlayed = {};
  let voices = 0;
  let fresh = true;              // next shot is the break
  let muteUntil = 0;
  const R = world.geo.R;

  // --- loading (missing files fail silently) -------------------------------------------
  for (const name of NAMES) {
    fetch(`Sounds/${name}.mp3${build ? `?v=${build}` : ''}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((data) => new Promise((res, rej) => ctx.decodeAudioData(data, res, rej)))
      .then((buf) => { buffers[name] = buf; if (name === 'ball-roll') startRoll(); })
      .catch(() => { /* no file: no sound */ });
  }

  // --- unlocking ---------------------------------------------------------------------------
  const resume = () => { if (ctx.state !== 'running') ctx.resume().catch(() => {}); };
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, resume, { passive: true });
  renderer.xr.addEventListener('sessionstart', resume);

  // --- positions ------------------------------------------------------------------------------
  const v = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const up = new THREE.Vector3();
  const q = new THREE.Quaternion();
  function tablePoint(x, y) {
    v.set(x, R, -y);
    return surface.localToWorld(v);
  }
  function setPannerPos(p, pos) {
    if (p.positionX) {
      p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
    } else p.setPosition(pos.x, pos.y, pos.z);
  }

  // --- play ----------------------------------------------------------------------------------
  // play(name, volume 0..1, at {x, y} on the cloth (physics frame) or null)
  function play(name, vol, at = null, rate = 1) {
    const buf = buffers[name];
    if (!buf || !settings.sound || ctx.state !== 'running' || vol <= 0.01) return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[name] || 0;
    if (gap && lastPlayed[name] !== undefined && now - lastPlayed[name] < gap) return;
    if (voices >= MAX_VOICES) return;
    lastPlayed[name] = now;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = Math.min(1, vol);
    src.connect(g);
    if (at) {
      const p = makePanner();
      setPannerPos(p, tablePoint(at.x, at.y));
      g.connect(p);
      p.connect(master);
    } else g.connect(master);
    voices++;
    src.onended = () => { voices--; };
    src.start();
  }
  function makePanner() {
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 1;
    p.rolloffFactor = 0.6;
    return p;
  }

  // --- rolling loop ---------------------------------------------------------------------------
  let roll = null;
  function startRoll() {
    if (roll || !buffers['ball-roll']) return;
    const src = ctx.createBufferSource();
    src.buffer = buffers['ball-roll'];
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0;
    const p = makePanner();
    src.connect(g);
    g.connect(p);
    p.connect(master);
    src.start();
    roll = { src, g, p };
  }

  // --- physics events -----------------------------------------------------------------------
  world.on('shotStart', (e) => {
    const s = e.cueSpeed || 0;
    const c = world.balls[CUE];
    const at = { x: c.x, y: c.y };
    if (fresh && s > 5 && buffers.break) {
      play('break', 1, at);
      muteUntil = ctx.currentTime + BREAK_MUTE;
    } else if (s >= 4) play('cue-hit-hard', 0.5 + 0.5 * Math.min(1, s / 8), at);
    else play('cue-hit-soft', 0.25 + 0.75 * Math.min(1, s / 4), at);
    fresh = false;
  });
  world.on('collision', (e) => {
    if (ctx.currentTime < muteUntil || e.speed < 0.03) return;
    const at = { x: e.x, y: e.y };
    if (e.speed > 1.2) play('ball-clack-hard', 0.45 + 0.55 * Math.min(1, e.speed / 4), at);
    else play('ball-click-soft', 0.12 + 0.88 * Math.min(1, e.speed / 1.2), at);
  });
  world.on('rail', (e) => {
    if (e.speed < 0.05) return;
    play('cushion', 0.15 + 0.85 * Math.min(1, e.speed / 3), { x: e.x, y: e.y });
  });
  world.on('pocket', (e) => {
    const b = world.balls[e.ballId];
    const pk = world.geo.pockets.find((p) => p.id === e.pocketId);
    const at = pk ? { x: pk.x, y: pk.y } : null;
    if (b && b.dropSpeed > 1.2) play('pocket-rattle', 0.6 + 0.4 * Math.min(1, b.dropSpeed / 3), at);
    else play('pocket', 0.7, at);
  });

  // --- per frame ----------------------------------------------------------------------------
  let lastSound = settings.sound;
  function update(dt) {
    if (settings.sound !== lastSound) {
      lastSound = settings.sound;
      master.gain.setTargetAtTime(settings.sound ? 0.9 : 0, ctx.currentTime, 0.03);
    }
    if (ctx.state !== 'running') return;
    // Listener = the head.
    camera.getWorldPosition(v);
    camera.getWorldDirection(fwd);
    up.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(q));
    const L = ctx.listener;
    if (L.positionX) {
      const t = ctx.currentTime;
      L.positionX.setValueAtTime(v.x, t); L.positionY.setValueAtTime(v.y, t); L.positionZ.setValueAtTime(v.z, t);
      L.forwardX.setValueAtTime(fwd.x, t); L.forwardY.setValueAtTime(fwd.y, t); L.forwardZ.setValueAtTime(fwd.z, t);
      L.upX.setValueAtTime(up.x, t); L.upY.setValueAtTime(up.y, t); L.upZ.setValueAtTime(up.z, t);
    } else {
      L.setPosition(v.x, v.y, v.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
    // Rolling: louder with more (and faster) moving balls; placed at the
    // speed-weighted middle of them.
    if (roll) {
      let sum = 0;
      let mx = 0;
      let my = 0;
      for (const b of world.balls) {
        if (!b.active) continue;
        const s = Math.hypot(b.vx, b.vy);
        if (s < 0.02) continue;
        sum += s;
        mx += b.x * s;
        my += b.y * s;
      }
      const target = Math.min(0.7, sum / 3) * (sum > 0.03 ? 1 : 0);
      roll.g.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
      if (sum > 0) setPannerPos(roll.p, tablePoint(mx / sum, my / sum));
      roll.src.playbackRate.value = 0.85 + Math.min(0.4, sum / 10);
    }
    void dt;
  }

  return {
    update,
    // A new rack was set up: rack sound, and the next shot is a break.
    onRack() {
      fresh = true;
      play('rack', 0.8, { x: world.geo.halfLength * 0.5, y: 0 });
    },
    // From the cue: { miscue } (js/cue-control.js).
    onShot(strike, info = {}) {
      if (info.miscue) {
        const c = world.balls[CUE];
        play('miscue', 0.9, { x: c.x, y: c.y });
      }
    },
    click() { play('menu-click', 0.55, null); },
    loaded: () => Object.keys(buffers).sort(),       // which files decoded (debugging)
    state: () => ctx.state,
  };
}
