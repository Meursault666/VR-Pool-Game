// cue-control.js
// =============================================================================
// Drives the cue stick and turns player input into World.strike() calls.
// Replaces Phase 2's temporary shot-input.js.
//
// VR TWO-HANDED (default, realistic)
//   - Squeeze GRIP on either hand: that hand picks up the cue by the butt
//     (the "back hand"). Release grip to put the cue down.
//   - The cue points from the back hand toward the other ("front") hand,
//     which acts as the bridge. With the front hand away, it points where
//     the back controller points.
//   - Squeeze GRIP on the front hand too: BRIDGE LOCK. The cue line freezes,
//     so moving the back hand only slides the cue along that line.
//   - Stroke the back hand forward: when the tip reaches the cue ball the
//     shot fires. Power = tip speed at contact (smoothed). Spin = where the
//     cue line meets the ball. Outside the miscue limit = miscue.
//
// VR ONE-HANDED (assist)
//   - The cue sits behind the cue ball, aimed where the last-used controller
//     points. Hold TRIGGER, pull that controller back (pull = power, shown on
//     a meter), release to shoot. While holding, the OTHER thumbstick moves
//     the spin dot (walking/turning with that stick is paused meanwhile).
//
// DESKTOP
//   - Move the mouse over the table: the cue aims from the cue ball toward
//     the pointer. Hold LEFT button and pull the mouse down (back) then push
//     up (forward) through the ball. Right-drag looks around.
//   - C toggles aim view (low, behind the cue ball). In aim view, A/D or
//     the arrow keys turn the aim (hold Shift for fine).
//   - G toggles the aim guide. Spin: picker at the bottom-left.
//
// Shots are only taken when every ball has stopped. Every shot is recorded
// in the shot log (js/shot-log.js) before it is played.
// =============================================================================

import * as THREE from 'three';
import { SPEC } from './spec.js';
import { CUE } from './physics.js';
import {
  strokeToBallSpeed, powerToBallSpeed, contactOffset, StrokeTracker,
  predictAim, miscue, isMiscue,
} from './cue-math.js';
import { captureShot } from './shot-log.js';
import { buildCue, poseCue } from './cue.js';
import { createAimGuide } from './aim-guide.js';
import { createSpinPicker, drawSpinDiagram } from './spin-picker.js';

const CUE_SPEC = SPEC.cue;
const TIP_FROM_HAND = CUE_SPEC.length - CUE_SPEC.gripFromButt;
const R = SPEC.ball.radius;
const REST_GAP = 0.03;               // tip gap behind the ball when aiming (one-handed/desktop)
const REARM_GAP = 0.03;              // tip must back off this far before the next shot
const ONE_HANDED_ELEVATION = THREE.MathUtils.degToRad(4);
const DESKTOP_MAX_PULL = 0.35;       // m of draw-back on desktop
const UP = new THREE.Vector3(0, 1, 0);

// Three.js (surface-local) <-> physics frame. physics (x, y, z) = (x, -z, y).
const toP = (v, out = {}) => { out.x = v.x; out.y = -v.z; out.z = v.y; return out; };

export function createCueControl({
  renderer, camera, surface, world, desktop, vr, settings, cueTuning, shotLog,
  onShot = () => {},
}) {
  const spin = { side: 0, vert: 0 };          // one-handed + desktop tip offset
  const limit = () => world.tuning.maxTipOffset;
  const canShoot = () => world.allAsleep() && world.balls[CUE].active;

  const cue = buildCue();
  cue.visible = false;
  surface.add(cue);
  const guide = createAimGuide({ surface, R });
  const picker = createSpinPicker({ spin, getLimit: limit });

  let armed = true;                           // false right after a shot until the tip backs off

  // --- shared helpers ---------------------------------------------------------
  const ballCenter = new THREE.Vector3();       // cue ball center, surface-local
  function updateBallCenter() {
    const b = world.balls[CUE];
    ballCenter.set(b.x, R, -b.y);
  }

  function takeShot(strike, hand = null) {
    if (!canShoot()) return false;
    shotLog.add(captureShot(world, strike));
    world.strike(strike);
    armed = false;
    onShot(strike);
    if (hand) pulse(hand, 0.25 + 0.75 * Math.min(1, strike.speed / cueTuning.maxBallSpeed), 60);
    return true;
  }

  function showGuide(dirX, dirY) {
    if (!settings.aimGuide || !canShoot()) { guide.hide(); return; }
    const c = world.balls[CUE];
    guide.update(predictAim(world.balls, c, dirX, dirY, world.geo), c);
  }

  // Tip and direction (surface-local) -> contact info, in physics terms.
  const _pt = {};
  const _pd = {};
  const _pc = {};
  function contact(tip, dir) {
    return contactOffset(toP(tip, _pt), toP(dir, _pd), toP(ballCenter, _pc), R);
  }

  // Velocity of the tip (surface-local), least-squares over recent frames.
  const trackX = new StrokeTracker(cueTuning.strokeSamples);
  const trackY = new StrokeTracker(cueTuning.strokeSamples);
  const trackZ = new StrokeTracker(cueTuning.strokeSamples);
  function trackTip(time, tip) { trackX.push(time, tip.x); trackY.push(time, tip.y); trackZ.push(time, tip.z); }
  function resetTracking() { trackX.reset(); trackY.reset(); trackZ.reset(); }
  const tipSpeedAlong = (dir) => trackX.speed() * dir.x + trackY.speed() * dir.y + trackZ.speed() * dir.z;

  // =============================================================================
  // VR
  // =============================================================================
  const hands = [];
  const meterBg = new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    const grip = renderer.xr.getControllerGrip(i);
    // Power meter (one-handed mode), hidden until charging.
    const meter = new THREE.Group();
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(0.136, 0.014).translate(0.068, 0, 0.0005),
      new THREE.MeshBasicMaterial({ color: 0x55dd55 }));
    fill.position.x = -0.068;
    meter.add(new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.018), meterBg), fill);
    meter.position.set(0, 0.04, -0.08);
    meter.rotation.x = -Math.PI / 4;
    meter.visible = false;
    controller.add(meter);

    const hand = {
      index: i, controller, grip, meter, fill, source: null,
      gripHeld: false,
      charging: false, chargeStart: new THREE.Vector3(), power: 0,
    };
    hands.push(hand);
    controller.addEventListener('connected', (e) => { hand.source = e.data; });
    controller.addEventListener('disconnected', () => {
      hand.source = null;
      hand.gripHeld = false;
      hand.charging = false;
      meter.visible = false;
      if (twoHand.back === hand) dropCue();
    });
    controller.addEventListener('squeezestart', () => onSqueeze(hand, true));
    controller.addEventListener('squeezeend', () => onSqueeze(hand, false));
    controller.addEventListener('selectstart', () => onTrigger(hand, true));
    controller.addEventListener('selectend', () => onTrigger(hand, false));
  }
  const other = (hand) => hands.find((h) => h !== hand && h.source) || null;
  const walking = () => vr.getMode() === 'walk';

  // ---- two-handed state ----
  const twoHand = {
    back: null,                 // hand holding the butt
    lock: null,                 // { point, dir } when the bridge is locked
    prevEntry: Infinity,
    touched: false,
  };
  function dropCue() {
    twoHand.back = null;
    twoHand.lock = null;
    twoHand.prevEntry = Infinity;
    resetTracking();
  }

  function onSqueeze(hand, down) {
    hand.gripHeld = down;
    if (settings.cueMode !== 'two' || !walking()) return;
    if (down) {
      if (!twoHand.back) {
        twoHand.back = hand;
        resetTracking();
        pulse(hand, 0.2, 20);
      } else if (hand !== twoHand.back && cue.visible) {
        // Bridge lock: freeze the current cue line. Remember where the tip
        // and the back hand were, so later hand motion along the line moves
        // the tip by the same amount.
        twoHand.lock = {
          tip: cueTip.clone(),
          dir: cueDir.clone(),
          hand: handLocal(twoHand.back, new THREE.Vector3()),
        };
        pulse(hand, 0.35, 25);
      }
    } else if (hand === twoHand.back) {
      dropCue();
    } else {
      twoHand.lock = null;
    }
  }

  // ---- one-handed state ----
  let aimHand = null;            // hand the one-handed cue follows
  const oneHandDirH = new THREE.Vector3(0, 0, -1);   // horizontal aim, surface-local

  function onTrigger(hand, down) {
    if (down && menu && menu.handleSelect(hand.controller)) return;
    if (settings.cueMode !== 'one' || !walking()) return;
    if (down) {
      aimHand = hand;
      if (!canShoot()) { pulse(hand, 0.1, 15); return; }
      hand.charging = true;
      hand.power = 0;
      handLocal(hand, hand.chargeStart);
      hand.meter.visible = true;
    } else if (hand.charging) {
      hand.charging = false;
      hand.meter.visible = false;
      if (hand.power > 0.02) {
        takeShot({
          dirX: oneHandDirH.x, dirY: -oneHandDirH.z,
          speed: powerToBallSpeed(hand.power, cueTuning),
          spinSide: spin.side, spinVert: spin.vert,
        }, hand);
      }
    }
  }

  // Grip position of a hand in table-surface coordinates.
  const _w = new THREE.Vector3();
  function handLocal(hand, out) {
    hand.grip.getWorldPosition(_w);
    return surface.worldToLocal(out.copy(_w));
  }
  // Direction a controller points (its ray), in table-surface coordinates.
  const _q = new THREE.Quaternion();
  const _sq = new THREE.Quaternion();
  function handForward(hand, out) {
    hand.controller.getWorldQuaternion(_q);
    surface.getWorldQuaternion(_sq).invert();
    return out.set(0, 0, -1).applyQuaternion(_q).applyQuaternion(_sq);
  }

  // Let locomotion know a stick is busy (one-handed spin adjust).
  function isStickBlocked(source) {
    return settings.cueMode === 'one' && hands.some((h) => h.charging && h.source !== source && source);
  }

  const cueTip = new THREE.Vector3();
  const cueDir = new THREE.Vector3(0, 0, -1);
  const _b = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _tmp = new THREE.Vector3();

  function updateTwoHanded(time) {
    const back = twoHand.back;
    if (!back || !walking()) {
      if (back) dropCue();
      cue.visible = false;
      guide.hide();
      hideDiagram();
      return;
    }
    handLocal(back, _b);

    if (twoHand.lock) {
      // Slide along the frozen line: only hand motion ALONG the line counts.
      const L = twoHand.lock;
      cueDir.copy(L.dir);
      const along = _tmp.copy(_b).sub(L.hand).dot(cueDir);
      cueTip.copy(L.tip).addScaledVector(cueDir, along);
    } else {
      const front = other(back);
      let dirSet = false;
      if (front) {
        handLocal(front, _f);
        const d = _f.distanceTo(_b);
        if (d > 0.12 && d < 1.0) {
          cueDir.copy(_f).sub(_b).normalize();
          dirSet = true;
        }
      }
      if (!dirSet) handForward(back, cueDir).normalize();
      cueTip.copy(_b).addScaledVector(cueDir, TIP_FROM_HAND);
    }

    trackTip(time, cueTip);
    updateBallCenter();
    const hit = world.balls[CUE].active ? contact(cueTip, cueDir) : { hits: false, entryDist: Infinity };

    // Fire when the tip crosses the ball surface moving forward.
    if (hit.hits && hit.entryDist <= 0 && twoHand.prevEntry > 0 && armed && canShoot()
      && hit.elevation < THREE.MathUtils.degToRad(60)) {
      const v = tipSpeedAlong(cueDir);
      let strike = {
        dirX: hit.dirX, dirY: hit.dirY,
        speed: strokeToBallSpeed(v, cueTuning),
        spinSide: hit.side, spinVert: hit.vert,
      };
      if (strike.speed > 0) {
        if (isMiscue(hit.side, hit.vert, limit())) {
          strike = miscue(strike, cueTuning);
          pulse(back, 1, 120);
        }
        takeShot(strike, back);
      } else if (!twoHand.touched) {
        twoHand.touched = true;          // a gentle touch: tick, no shot
        pulse(back, 0.1, 10);
      }
    }
    if (!hit.hits || hit.entryDist > REARM_GAP) { armed = true; twoHand.touched = false; }
    twoHand.prevEntry = hit.hits ? hit.entryDist : Infinity;

    // Never draw the tip inside the ball: slide the cue back to touch it.
    _tmp.copy(cueTip);
    if (hit.hits && hit.entryDist < 0) _tmp.addScaledVector(cueDir, hit.entryDist);
    poseCue(cue, _tmp, cueDir);
    cue.visible = true;

    // Guide + spin diagram while the cue line is on the ball.
    if (hit.hits) {
      showGuide(hit.dirX, hit.dirY);
      liveSpin.side = hit.side;
      liveSpin.vert = hit.vert;
      showDiagram(liveSpin);
    } else {
      guide.hide();
      hideDiagram();
    }
  }
  const liveSpin = { side: 0, vert: 0 };

  function updateOneHanded(dt) {
    if (!walking() || !canShoot()) { cue.visible = false; guide.hide(); hideDiagram(); return; }
    const hand = aimHand && aimHand.source ? aimHand
      : hands.find((h) => h.source && h.source.handedness === 'right') || hands.find((h) => h.source);
    if (!hand) { cue.visible = false; return; }

    // Aim: controller ray flattened onto the cloth (keep the old aim when
    // the controller points almost straight up/down).
    handForward(hand, _f);
    _f.y = 0;
    if (_f.lengthSq() > 0.04) oneHandDirH.copy(_f.normalize());

    // Charging: pull distance along the aim = power. Other stick = spin.
    let pull = 0;
    if (hand.charging) {
      handLocal(hand, _b);
      pull = Math.max(0, _tmp.copy(hand.chargeStart).sub(_b).dot(oneHandDirH));
      pull = Math.min(pull, cueTuning.onePullFull * 1.2);
      hand.power = Math.min(1, pull / cueTuning.onePullFull);
      hand.fill.scale.x = Math.max(0.001, hand.power);
      hand.fill.material.color.setHSL(0.33 * (1 - hand.power), 0.9, 0.5);
      const o = other(hand);
      const gp = o && o.source.gamepad;
      if (gp && gp.axes.length >= 4) {
        const sx = Math.abs(gp.axes[2]) > 0.2 ? gp.axes[2] : 0;
        const sy = Math.abs(gp.axes[3]) > 0.2 ? gp.axes[3] : 0;
        spin.side += sx * dt * 0.8;
        spin.vert -= sy * dt * 0.8;
        const lim = limit() * 0.98;
        const off = Math.hypot(spin.side, spin.vert);
        if (off > lim) { spin.side *= lim / off; spin.vert *= lim / off; }
        if (sx || sy) picker.redraw();
      }
    }
    placeCueBehindBall(oneHandDirH, ONE_HANDED_ELEVATION, spin, REST_GAP + pull);
    showGuide(oneHandDirH.x, -oneHandDirH.z);
    showDiagram(spin);
  }

  // Cue resting behind the ball along horizontal aim dirH (surface-local),
  // butt raised by `elevation`, tip aimed at the spin contact point.
  const _s = new THREE.Vector3();
  const _u = new THREE.Vector3();
  function placeCueBehindBall(dirH, elevation, sp, gap) {
    updateBallCenter();
    cueDir.copy(dirH).multiplyScalar(Math.cos(elevation));
    cueDir.y = -Math.sin(elevation);
    cueDir.normalize();
    // Across-cue axes in surface-local terms (right and up of the cue).
    _s.crossVectors(cueDir, UP).normalize();
    _u.crossVectors(_s, cueDir).normalize();
    const ox = sp.side * R;
    const oy = sp.vert * R;
    const depth = Math.sqrt(Math.max(0, R * R - ox * ox - oy * oy));
    cueTip.copy(ballCenter)
      .addScaledVector(_s, ox).addScaledVector(_u, oy)
      .addScaledVector(cueDir, -(depth + gap));
    poseCue(cue, cueTip, cueDir);
    cue.visible = true;
  }

  // ---- floating spin diagram over the cue ball (VR) ----
  const diagCanvas = document.createElement('canvas');
  diagCanvas.width = diagCanvas.height = 128;
  const diagTex = new THREE.CanvasTexture(diagCanvas);
  diagTex.colorSpace = THREE.SRGBColorSpace;
  const diagram = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07),
    new THREE.MeshBasicMaterial({ map: diagTex, transparent: true, depthWrite: false }));
  diagram.visible = false;
  surface.add(diagram);
  let diagKey = '';
  const _cam = new THREE.Vector3();
  const _dp = new THREE.Vector3();
  function showDiagram(sp) {
    const key = `${sp.side.toFixed(2)},${sp.vert.toFixed(2)}`;
    if (key !== diagKey) {
      const ctx = diagCanvas.getContext('2d');
      const miss = isMiscue(sp.side, sp.vert, limit());
      drawSpinDiagram(ctx, 128, sp, limit(), { dotColor: miss ? '#ff9a00' : '#c0262d' });
      diagTex.needsUpdate = true;
      diagKey = key;
    }
    diagram.position.set(ballCenter.x, R + 0.11, ballCenter.z);
    // Face the player (lookAt works in WORLD coordinates), staying upright.
    diagram.updateMatrixWorld();
    diagram.getWorldPosition(_dp);
    camera.getWorldPosition(_cam);
    diagram.lookAt(_cam.x, _dp.y, _cam.z);
    diagram.visible = true;
  }
  function hideDiagram() { diagram.visible = false; }

  // =============================================================================
  // Desktop
  // =============================================================================
  const dom = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const _hit = new THREE.Vector3();
  const desk = {
    dirH: new THREE.Vector3(1, 0, 0),   // horizontal aim, surface-local
    stroking: false, endPending: false, startY: 0, pull: 0, prevEntry: Infinity,
    aimView: false, keys: new Set(),
  };

  // Right/middle button looks around; left button belongs to the cue.
  desktop.setPointerFilter((e) => e.button !== 0);
  dom.addEventListener('contextmenu', (e) => e.preventDefault());

  function pointerOnCloth(e) {
    const rect = dom.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    surface.updateMatrixWorld();
    const n = _tmp.set(0, 1, 0).transformDirection(surface.matrixWorld);
    const p = surface.localToWorld(_b.set(0, R, 0));
    plane.setFromNormalAndCoplanarPoint(n, p);
    if (!raycaster.ray.intersectPlane(plane, _hit)) return null;
    return surface.worldToLocal(_hit);
  }

  dom.addEventListener('pointermove', (e) => {
    if (renderer.xr.isPresenting) return;
    if (desk.stroking) {
      desk.pull = THREE.MathUtils.clamp((e.clientY - desk.startY) * cueTuning.desktopCuePerPixel,
        -REST_GAP - 0.05, DESKTOP_MAX_PULL);
      return;
    }
    if (desk.aimView || e.buttons) return;
    const p = pointerOnCloth(e);
    if (!p || !world.balls[CUE].active) return;
    updateBallCenter();
    const dx = p.x - ballCenter.x;
    const dz = p.z - ballCenter.z;
    if (Math.hypot(dx, dz) > 0.02) desk.dirH.set(dx, 0, dz).normalize();
  });
  dom.addEventListener('pointerdown', (e) => {
    if (renderer.xr.isPresenting || e.button !== 0 || !canShoot()) return;
    desk.stroking = true;
    desk.endPending = false;
    desk.startY = e.clientY;
    desk.pull = 0;
    desk.prevEntry = Infinity;
    armed = true;
    resetTracking();
    try { dom.setPointerCapture(e.pointerId); } catch { /* synthetic/stale pointer */ }
  });
  // Releasing the button ends the stroke after the next frame has seen the
  // final mouse position, so a quick flick-and-release still hits the ball.
  const endStroke = (e) => {
    if (!desk.stroking) return;
    desk.endPending = true;
    try { if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  dom.addEventListener('pointerup', endStroke);
  dom.addEventListener('pointercancel', endStroke);

  window.addEventListener('keydown', (e) => {
    if (renderer.xr.isPresenting || e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    if (k === 'c' && !e.repeat) setAimView(!desk.aimView);
    else if (k === 'g' && !e.repeat) setAimGuide(!settings.aimGuide);
    desk.keys.add(e.key === 'ArrowLeft' ? 'left' : e.key === 'ArrowRight' ? 'right' : k);
    if (e.key.startsWith('Arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    desk.keys.delete(e.key === 'ArrowLeft' ? 'left' : e.key === 'ArrowRight' ? 'right' : k);
  });
  window.addEventListener('blur', () => desk.keys.clear());

  function setAimView(on) {
    desk.aimView = on;
    desktop.setOverride(on ? aimViewPose : null);
  }

  // Desktop camera pose for aim view: low and behind the cue ball.
  const _wpos = new THREE.Vector3();
  const _wdir = new THREE.Vector3();
  function aimViewPose(out) {
    updateBallCenter();
    surface.localToWorld(_wpos.copy(ballCenter).addScaledVector(desk.dirH, -0.75));
    _wdir.copy(desk.dirH).transformDirection(surface.matrixWorld);
    surface.getWorldPosition(_tmp);
    out.x = _wpos.x;
    out.z = _wpos.z;
    out.eyeY = _tmp.y + R + 0.28;
    out.yaw = Math.atan2(-_wdir.x, -_wdir.z);
    out.pitch = THREE.MathUtils.degToRad(-14);
    return out;
  }

  function updateDesktop(time, dt) {
    if (!world.balls[CUE].active) { cue.visible = false; guide.hide(); return; }

    // Aim view: A/D or arrows turn the aim (Shift = fine).
    if (desk.aimView) {
      const turn = (desk.keys.has('a') || desk.keys.has('left') ? 1 : 0)
        - (desk.keys.has('d') || desk.keys.has('right') ? 1 : 0);
      if (turn) {
        const rate = desk.keys.has('shift') ? 0.08 : 0.6;     // rad/s
        desk.dirH.applyAxisAngle(UP, turn * rate * dt);
      }
    }

    if (!canShoot()) {
      cue.visible = false; guide.hide();
      if (desk.endPending) { desk.stroking = false; desk.endPending = false; desk.pull = 0; }
      return;
    }

    placeCueBehindBall(desk.dirH, ONE_HANDED_ELEVATION, spin, REST_GAP + desk.pull);
    if (desk.stroking) {
      trackTip(time, cueTip);
      const hit = contact(cueTip, cueDir);
      if (hit.hits && hit.entryDist <= 0 && desk.prevEntry > 0 && armed) {
        const v = tipSpeedAlong(cueDir);
        const speed = strokeToBallSpeed(v, cueTuning);
        if (speed > 0) {
          takeShot({ dirX: desk.dirH.x, dirY: -desk.dirH.z, speed, spinSide: spin.side, spinVert: spin.vert });
          desk.stroking = false;
          desk.pull = 0;
        }
      }
      desk.prevEntry = hit.hits ? hit.entryDist : Infinity;
      // Keep the drawn tip outside the ball.
      if (hit.hits && hit.entryDist < 0) {
        poseCue(cue, _tmp.copy(cueTip).addScaledVector(cueDir, hit.entryDist), cueDir);
      }
      if (desk.endPending) { desk.stroking = false; desk.endPending = false; desk.pull = 0; }
    }
    showGuide(desk.dirH.x, -desk.dirH.z);
  }

  // =============================================================================
  // Mode switching + per-frame
  // =============================================================================
  let menu = null;   // set by attachMenu (wrist menu needs this module's setters)

  function setCueMode(mode) {
    settings.cueMode = mode;
    settings.save();
    dropCue();
    for (const h of hands) { h.charging = false; h.meter.visible = false; }
  }
  function setAimGuide(on) {
    settings.aimGuide = on;
    settings.save();
    if (!on) guide.hide();
    if (menu) menu.refresh();
  }

  function update(time, dt) {
    if (renderer.xr.isPresenting) {
      if (desk.aimView) setAimView(false);
      if (settings.cueMode === 'two') updateTwoHanded(time);
      else updateOneHanded(dt);
    } else {
      hideDiagram();
      updateDesktop(time, dt);
    }
  }

  return {
    update,
    spin,
    isStickBlocked,
    setCueMode,
    setAimGuide,
    attachMenu: (m) => { menu = m; },
    isAimView: () => desk.aimView,
  };
}

function pulse(hand, intensity, ms) {
  const act = hand.source && hand.source.gamepad && hand.source.gamepad.hapticActuators;
  if (act && act[0] && act[0].pulse) act[0].pulse(Math.min(1, intensity), ms);
}
