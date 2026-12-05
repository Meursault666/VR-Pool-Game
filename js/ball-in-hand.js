// ball-in-hand.js
// -----------------------------------------------------------------------------
// Putting the cue ball down by hand.
//
// Starts automatically after a scratch (cue ball pocketed), or any time the
// balls are still via the wrist menu ("Move cue ball"), the desktop B key or
// the Player panel button. While it is active the cue is put away.
//
//   VR:      point either controller at the cloth; a ghost ball follows.
//            Pull the trigger to set it down.
//   Desktop: the ghost follows the mouse; click (or drag and let go) to set
//            it down. Esc cancels when it was started by hand.
//
// The ghost is white where the ball may go and RED where it may not (off
// the cloth, in a pocket mouth, touching a ball). Pulling the trigger or
// clicking on a red spot just buzzes / does nothing.
//
// After a scratch it can't be cancelled (the ball has to go somewhere);
// started by hand it can (wrist menu row again, B again, or Esc), which
// puts the ball back where it was.
// Rules for valid spots live in js/placement.js (pure, tested).
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { CUE } from './physics.js';
import { cueBallSpotProblem } from './placement.js';

export function createBallInHand({ renderer, camera, surface, world, ballSet, onChange = () => {},
  canHandStart = () => true }) {
  const R = world.R;
  const okColor = new THREE.Color(0xffffff);
  const badColor = new THREE.Color(0xff3030);

  const ghost = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
  ball.position.y = R;
  const ring = new THREE.Mesh(new THREE.RingGeometry(R * 1.05, R * 1.35, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
  ring.position.y = 0.0015;
  ghost.add(ball, ring);
  ghost.visible = false;
  surface.add(ghost);

  // Casual rules after a scratch: the cue ball goes behind the head string.
  // A light patch over that end of the cloth shows where it may go.
  const g = world.geo;
  const kitchenLen = g.headString + g.halfLength;
  const kitchen = new THREE.Mesh(
    new THREE.PlaneGeometry(kitchenLen, 2 * g.halfWidth).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false }));
  kitchen.position.set(-g.halfLength + kitchenLen / 2, 0.001, 0);
  kitchen.visible = false;
  surface.add(kitchen);

  const state = {
    active: false,
    cancelable: false,
    region: 'anywhere',      // 'anywhere' | 'kitchen' (see placement.js)
    saved: null,             // { x, y } of the cue ball when started by hand
    x: 0, y: 0, valid: false, onCloth: false,
    vrHand: null,            // hand chosen for placing in VR (null = right)
    aimHand: null,           // hand actually aiming this frame
  };

  function isActive() { return state.active; }

  // start({ cancelable, region }) — cancelable = started by hand (not after
  // a scratch / foul). region: 'anywhere' or 'kitchen' (behind the head string).
  function start({ cancelable = true, region = 'anywhere' } = {}) {
    if (state.active || !world.allAsleep()) return false;
    state.region = region === 'kitchen' ? 'kitchen' : 'anywhere';
    kitchen.visible = state.region === 'kitchen';
    const cue = world.balls[CUE];
    state.saved = cue.active ? { x: cue.x, y: cue.y } : null;
    state.cancelable = cancelable && !!state.saved;
    if (cue.active) {
      // Lift the cue ball off the table so it can't block its own spot.
      world.setLayout(world.getLayout().map((b) => (b.id === CUE ? { ...b, state: 'offTable' } : b)));
      ballSet.reset();
    }
    state.active = true;
    state.onCloth = false;
    ghost.visible = false;
    onChange(true);
    return true;
  }

  function finish(x, y) {
    world.placeCueBall(x, y);
    ballSet.reset();
    state.active = false;
    ghost.visible = false;
    kitchen.visible = false;
    onChange(false);
  }

  // Put the ball back where it was (hand-started only).
  function cancel() {
    if (!state.active || !state.cancelable) return false;
    finish(state.saved.x, state.saved.y);
    return true;
  }

  // Re-rack while placing: the rack puts the cue ball down itself.
  function abort() {
    state.active = false;
    ghost.visible = false;
    kitchen.visible = false;
    onChange(false);
  }

  // Hand-started (B key, menus): only when the game allows it (practice).
  function toggle() {
    if (state.active) return cancel();
    return canHandStart() ? start({ cancelable: true }) : false;
  }

  // Candidate spot from a point on the cloth (surface-local Three.js coords).
  function setCandidate(local) {
    if (!local) { state.onCloth = false; ghost.visible = false; return; }
    state.x = local.x;
    state.y = -local.z;
    state.onCloth = true;
    state.valid = !cueBallSpotProblem(world.balls, world.geo, state.x, state.y, state.region);
    ghost.position.set(state.x, 0, -state.y);
    const c = state.valid ? okColor : badColor;
    ball.material.color.copy(c);
    ring.material.color.copy(c);
    ghost.visible = true;
  }

  // Try to put the ball down at the current candidate. Returns true if done.
  function confirm() {
    if (!state.active || !state.onCloth || !state.valid) return false;
    finish(state.x, state.y);
    return true;
  }

  // --- ray -> plane through the ball centers ------------------------------------------
  // Ball-center height (not the cloth itself), so the ghost ball's center is
  // exactly under the pointer even when looking along the table at a low angle.
  const plane = new THREE.Plane();
  const _n = new THREE.Vector3();
  const _p = new THREE.Vector3();
  const _hit = new THREE.Vector3();
  function rayToCloth(ray) {
    surface.updateMatrixWorld();
    _n.set(0, 1, 0).transformDirection(surface.matrixWorld);
    surface.localToWorld(_p.set(0, R, 0));
    plane.setFromNormalAndCoplanarPoint(_n, _p);
    if (!ray.intersectPlane(plane, _hit)) return null;
    return surface.worldToLocal(_hit);
  }

  // --- VR -------------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const _m = new THREE.Matrix4();
  // Per frame in VR: follow the placing hand's ray (right hand by default).
  function updateVR(hands) {
    if (!state.active) return;
    const hand = (state.vrHand && state.vrHand.source) ? state.vrHand
      : hands.find((h) => h.source && h.source.handedness === 'right') || hands.find((h) => h.source);
    state.aimHand = hand;
    if (!hand) return;
    const c = hand.controller;
    _m.identity().extractRotation(c.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(c.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(_m);
    setCandidate(rayToCloth(raycaster.ray));
  }
  // Trigger in VR while placing. Returns true if consumed.
  function handleSelect(hand) {
    if (!state.active) return false;
    if (state.aimHand && state.aimHand !== hand) {
      // The other hand's trigger: aim with that hand from now on, place on
      // its next pull.
      state.vrHand = hand;
      return true;
    }
    if (!confirm()) pulse(hand, 0.6, 60);       // red spot: buzz, keep placing
    else pulse(hand, 0.3, 25);
    return true;
  }

  // --- desktop ---------------------------------------------------------------------
  const dom = renderer.domElement;
  const ndc = new THREE.Vector2();
  function fromMouse(e) {
    const r = dom.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    setCandidate(rayToCloth(raycaster.ray));
  }
  dom.addEventListener('pointermove', (e) => {
    if (state.active && !renderer.xr.isPresenting) fromMouse(e);
  });
  dom.addEventListener('pointerdown', (e) => {
    if (state.active && !renderer.xr.isPresenting && e.button === 0) fromMouse(e);
  });
  dom.addEventListener('pointerup', (e) => {
    if (!state.active || renderer.xr.isPresenting || e.button !== 0) return;
    fromMouse(e);
    confirm();
  });
  window.addEventListener('keydown', (e) => {
    if (renderer.xr.isPresenting || e.repeat || isTyping(e)) return;
    if (e.key === 'Escape') cancel();
    else if (e.key.toLowerCase() === 'b') toggle();
  });

  return {
    start, cancel, abort, toggle, confirm, isActive, updateVR, handleSelect,
    isCancelable: () => state.active && state.cancelable,
    getRegion: () => state.region,
    // For tests: place by physics coordinates as if pointing there.
    pointAt(x, y) { setCandidate(new THREE.Vector3(x, 0, -y)); return state.valid; },
  };
}

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
}

function pulse(hand, intensity, ms) {
  const act = hand && hand.source && hand.source.gamepad && hand.source.gamepad.hapticActuators;
  if (act && act[0] && act[0].pulse) act[0].pulse(intensity, ms);
}
