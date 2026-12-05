// cue-control.js
// =============================================================================
// Drives the cue stick and turns player input into World.strike() calls.
//
// SIMPLE CUE (default, VR and desktop — the one scheme the help describes)
//   Aim: POINT. Shoot: hold the trigger (left mouse button), pull back,
//   release.
//   - VR: point a controller along the shot (like pointing where the cue
//     ball should go). The cue sits behind the cue ball on that line; the
//     aim is smoothed so hand tremor doesn't shake it (aimSmoothing /
//     aimResponse in cue-math.js). Hold TRIGGER: the aim freezes (taken from
//     a split second before the squeeze). Pull the controller back
//     toward you: pull distance = power (meter on the controller). Release
//     to shoot. Let the hand come back to where it started before releasing
//     to cancel. While holding, the OTHER thumbstick moves the spin dot.
//   - Desktop: the mouse aims (cue ball -> pointer). Hold the left button:
//     the aim freezes; drag the mouse DOWN to pull back (power meter at the
//     bottom of the screen); release to shoot. Drag back up to zero before
//     releasing to cancel. Spin: picker bottom-left.
//   - No miscues: spin stays inside the miscue ring.
//
// REALISTIC CUE (experimental, VR only, wrist menu)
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
// Other desktop keys: C aim view (low camera behind the cue ball; A/D or
// arrows turn the aim, Shift = fine), G cycles the aim guide.
//
// The cue is put away while the wrist menu is open or the cue ball is being
// placed by hand (js/ball-in-hand.js). Shots are only taken when every ball
// has stopped. Every shot is recorded in the shot log before it is played.
// =============================================================================

import * as THREE from 'three';
import { SPEC } from './spec.js';
import { CUE } from './physics.js';
import {
  strokeToBallSpeed, powerToBallSpeed, contactOffset, StrokeTracker,
  predictAim, miscue, isMiscue, AngleFilter,
} from './cue-math.js';
import { captureShot } from './shot-log.js';
import { buildCue, poseCue } from './cue.js';
import { createAimGuide } from './aim-guide.js';
import { createSpinPicker, drawSpinDiagram } from './spin-picker.js';
import { cycle } from './settings.js';

const CUE_SPEC = SPEC.cue;
const TIP_FROM_HAND = CUE_SPEC.length - CUE_SPEC.gripFromButt;
const R = SPEC.ball.radius;
const REST_GAP = 0.03;               // tip gap behind the ball when aiming (simple cue)
const REARM_GAP = 0.03;              // realistic: tip must back off this far before the next shot
const SIMPLE_ELEVATION = THREE.MathUtils.degToRad(4);
const MIN_POWER = 0.02;              // below this, releasing cancels the shot
const SIMPLE_SPIN_MARGIN = 0.98;     // simple cue: spin stays inside the miscue ring
const UP = new THREE.Vector3(0, 1, 0);
const GUIDE_MODES = ['full', 'short', 'off'];

// Three.js (surface-local) <-> physics frame. physics (x, y, z) = (x, -z, y).
const toP = (v, out = {}) => { out.x = v.x; out.y = -v.z; out.z = v.y; return out; };

export function createCueControl({
  renderer, camera, surface, world, desktop, vr, settings, cueTuning, shotLog,
  onShot = () => {},
}) {
  const spin = { side: 0, vert: 0 };          // simple cue tip offset (VR stick + desktop picker)
  const limit = () => world.tuning.maxTipOffset;
  const simpleLimit = () => limit() * SIMPLE_SPIN_MARGIN;
  const canShoot = () => world.allAsleep() && world.balls[CUE].active;
  const realistic = () => settings.cueMode === 'realistic';

  let menu = null;          // wrist menu (attachMenu)
  let ballInHand = null;    // ball-in-hand placement (attachBallInHand)
  // Cue put away: menu open or cue ball being placed.
  const paused = () => (menu && menu.isOpen()) || (ballInHand && ballInHand.isActive());

  const cue = buildCue();
  cue.visible = false;
  surface.add(cue);
  const guide = createAimGuide({ surface, R });
  const picker = createSpinPicker({ spin, getLimit: simpleLimit });

  let armed = true;                           // realistic: false right after a shot until the tip backs off

  // --- shared helpers ---------------------------------------------------------
  const ballCenter = new THREE.Vector3();       // cue ball center, surface-local
  function updateBallCenter() {
    const b = world.balls[CUE];
    ballCenter.set(b.x, R, -b.y);
  }

  function takeShot(strike, hand = null, info = {}) {
    if (!canShoot()) return false;
    shotLog.add(captureShot(world, strike));
    world.strike(strike);
    armed = false;
    onShot(strike, info);        // info.miscue: for the miscue sound (js/sounds.js)
    if (hand) pulse(hand, 0.25 + 0.75 * Math.min(1, strike.speed / cueTuning.maxBallSpeed), 60);
    return true;
  }

  // Simple cue strike: spin clamped inside the miscue ring (never a miscue).
  function simpleStrike(dirH, power) {
    let { side, vert } = spin;
    const off = Math.hypot(side, vert);
    const lim = simpleLimit();
    if (off > lim) { side *= lim / off; vert *= lim / off; }
    return { dirX: dirH.x, dirY: -dirH.z, speed: powerToBallSpeed(power, cueTuning), spinSide: side, spinVert: vert };
  }

  function showGuide(dirX, dirY) {
    const p = settings.player();
    if (p.aimGuide === 'off' || !canShoot()) { guide.hide(); return; }
    const c = world.balls[CUE];
    guide.update(predictAim(world.balls, c, dirX, dirY, world.geo), c,
      { mode: p.aimGuide, thick: p.guideThick, contrast: p.guideContrast });
  }

  function hideAll() { cue.visible = false; guide.hide(); hideDiagram(); }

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

  // Ray -> point on the cloth plane at ball-center height (surface-local).
  const plane = new THREE.Plane();
  const _hit = new THREE.Vector3();
  const _n = new THREE.Vector3();
  const _pp = new THREE.Vector3();
  function rayToCloth(ray) {
    surface.updateMatrixWorld();
    _n.set(0, 1, 0).transformDirection(surface.matrixWorld);
    surface.localToWorld(_pp.set(0, R, 0));
    plane.setFromNormalAndCoplanarPoint(_n, _pp);
    if (!ray.intersectPlane(plane, _hit)) return null;
    return surface.worldToLocal(_hit);
  }

  // =============================================================================
  // VR
  // =============================================================================
  const hands = [];
  const meterBg = new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    const grip = renderer.xr.getControllerGrip(i);
    // Power meter (simple cue), hidden until charging.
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
      charging: false, chargeStart: new THREE.Vector3(), pullDir: new THREE.Vector3(), power: 0,
    };
    hands.push(hand);
    controller.addEventListener('connected', (e) => { hand.source = e.data; });
    controller.addEventListener('disconnected', () => {
      hand.source = null;
      hand.gripHeld = false;
      stopCharging(hand);
      if (twoHand.back === hand) dropCue();
    });
    controller.addEventListener('squeezestart', () => onSqueeze(hand, true));
    controller.addEventListener('squeezeend', () => onSqueeze(hand, false));
    controller.addEventListener('selectstart', () => onTrigger(hand, true));
    controller.addEventListener('selectend', () => onTrigger(hand, false));
  }
  const other = (hand) => hands.find((h) => h !== hand && h.source) || null;
  const moveMode = () => vr.getMode() === 'walk';      // not in PLACE TABLE mode

  function stopCharging(hand) {
    hand.charging = false;
    hand.power = 0;
    hand.meter.visible = false;
  }

  // ---- trigger: menu, then ball-in-hand, then the simple cue ----
  let aimHand = null;            // hand the simple cue follows
  const simpleDirH = new THREE.Vector3(0, 0, -1);   // horizontal aim, surface-local

  function onTrigger(hand, down) {
    if (down && menu && menu.handleSelect(hand.controller)) return;
    if (down && ballInHand && ballInHand.handleSelect(hand)) return;
    if (realistic() || !moveMode()) return;
    if (down) {
      aimHand = hand;
      if (!canShoot() || paused()) { pulse(hand, 0.1, 15); return; }
      // Freeze the aim; pull is measured from here, against where the
      // controller points (flattened), so "toward me" = more power.
      freezeAim(hand);
      hand.charging = true;
      hand.power = 0;
      handLocal(hand, hand.chargeStart);
      handForward(hand, hand.pullDir);
      hand.pullDir.y = 0;
      if (hand.pullDir.lengthSq() < 1e-4) hand.pullDir.copy(simpleDirH);
      hand.pullDir.normalize();
      hand.meter.visible = true;
    } else if (hand.charging) {
      const power = hand.power;
      stopCharging(hand);
      if (power > MIN_POWER && !paused()) takeShot(simpleStrike(simpleDirH, power), hand);
    }
  }

  // ---- realistic (two-handed) state ----
  const twoHand = {
    back: null,                 // hand holding the butt
    lock: null,                 // { tip, dir, hand } when the bridge is locked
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
    if (!realistic() || !moveMode() || (down && paused())) return;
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

  // Let locomotion know a stick is busy (simple-cue spin adjust).
  function isStickBlocked(source) {
    return !realistic() && hands.some((h) => h.charging && h.source !== source && source);
  }

  const cueTip = new THREE.Vector3();
  const cueDir = new THREE.Vector3(0, 0, -1);
  const _b = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _tmp = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const _m = new THREE.Matrix4();

  function updateTwoHanded(time) {
    const back = twoHand.back;
    if (!back || !moveMode() || paused()) {
      if (back) dropCue();
      hideAll();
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
        const mis = isMiscue(hit.side, hit.vert, limit());
        if (mis) {
          strike = miscue(strike, cueTuning);
          pulse(back, 1, 120);
        }
        takeShot(strike, back, { miscue: mis });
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

  // Simple cue aim: the direction the controller points, flattened onto the
  // table (its yaw). Not the spot where its ray meets the cloth: at a
  // shallow angle that spot swings a long way for a tiny wrist tremor.
  // The angle goes through a 1 Euro filter (steady when still, quick when
  // turning on purpose) and is remembered for a moment, so the trigger can
  // freeze the aim from just BEFORE the squeeze jolted the controller.
  const aimFilter = new AngleFilter(cueTuning.aimSmoothing, cueTuning.aimResponse);
  const aimHistory = [];          // [{ t, a }] filtered aim over the last 0.5 s
  let aimFilterHand = null;
  let lastTime = 0;
  function setAim(a) { simpleDirH.set(Math.cos(a), 0, Math.sin(a)); }
  function updateSimpleAim(hand, time) {
    handForward(hand, _f);
    _f.y = 0;
    if (_f.lengthSq() < 0.04) return;          // pointing (almost) straight down/up: keep the aim
    if (aimFilterHand !== hand) { aimFilter.reset(); aimHistory.length = 0; aimFilterHand = hand; }
    aimFilter.minCutoff = cueTuning.aimSmoothing;     // live from the tuning panel
    aimFilter.beta = cueTuning.aimResponse;
    const a = aimFilter.filter(Math.atan2(_f.z, _f.x), time);
    aimHistory.push({ t: time, a });
    while (aimHistory.length > 1 && time - aimHistory[0].t > 0.5) aimHistory.shift();
    setAim(a);
  }
  // Freeze the aim for a shot: the filtered aim from `lookback` seconds ago.
  function freezeAim(hand) {
    if (hand !== aimFilterHand || !aimHistory.length) { updateSimpleAim(hand, lastTime); return; }
    const want = lastTime - cueTuning.aimFreezeLookback;
    let a = aimHistory[0].a;
    for (const h of aimHistory) { if (h.t <= want) a = h.a; else break; }
    setAim(a);
  }

  function updateSimpleVR(time, dt) {
    if (!moveMode() || !canShoot() || paused()) {
      for (const h of hands) if (h.charging) stopCharging(h);
      hideAll();
      return;
    }
    const charging = hands.find((h) => h.charging);
    const hand = charging || (aimHand && aimHand.source ? aimHand
      : hands.find((h) => h.source && h.source.handedness === 'right') || hands.find((h) => h.source));
    if (!hand) { hideAll(); return; }

    // Aim follows the pointing hand until the trigger is held (then frozen).
    if (!hand.charging) updateSimpleAim(hand, time);

    // Charging: pull distance back toward the player = power. Other stick = spin.
    let pull = 0;
    const scale = settings.player().textScale;
    hand.meter.scale.setScalar(scale);
    if (hand.charging) {
      handLocal(hand, _b);
      _tmp.copy(hand.chargeStart).sub(_b);
      _tmp.y = 0;
      pull = Math.max(0, _tmp.dot(hand.pullDir));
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
        const lim = simpleLimit();
        const off = Math.hypot(spin.side, spin.vert);
        if (off > lim) { spin.side *= lim / off; spin.vert *= lim / off; }
        if (sx || sy) picker.redraw();
      }
    }
    placeCueBehindBall(simpleDirH, SIMPLE_ELEVATION, spin, REST_GAP + pull);
    showGuide(simpleDirH.x, -simpleDirH.z);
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
      const miss = realistic() && isMiscue(sp.side, sp.vert, limit());
      drawSpinDiagram(ctx, 128, sp, limit(), { dotColor: miss ? '#ff9a00' : '#c0262d' });
      diagTex.needsUpdate = true;
      diagKey = key;
    }
    const scale = settings.player().textScale;
    diagram.scale.setScalar(scale);
    diagram.position.set(ballCenter.x, R + 0.075 + 0.035 * scale, ballCenter.z);
    // Face the player (lookAt works in WORLD coordinates), staying upright.
    diagram.updateMatrixWorld();
    diagram.getWorldPosition(_dp);
    camera.getWorldPosition(_cam);
    diagram.lookAt(_cam.x, _dp.y, _cam.z);
    diagram.visible = true;
  }
  function hideDiagram() { diagram.visible = false; }

  // =============================================================================
  // Desktop (always the simple cue)
  // =============================================================================
  const dom = renderer.domElement;
  const ndc = new THREE.Vector2();
  const desk = {
    dirH: new THREE.Vector3(1, 0, 0),   // horizontal aim, surface-local
    charging: false, startY: 0, power: 0,
    aimView: false, keys: new Set(),
  };

  // Power meter at the bottom of the screen while the button is held.
  const meterEl = document.createElement('div');
  meterEl.id = 'power-meter';
  meterEl.innerHTML = '<div class="pm-fill"></div><div class="pm-text">Power</div>';
  document.body.appendChild(meterEl);
  const meterFill = meterEl.querySelector('.pm-fill');
  const meterText = meterEl.querySelector('.pm-text');
  function showMeter(power) {
    meterEl.classList.add('on');
    meterFill.style.width = `${Math.round(power * 100)}%`;
    meterFill.style.background = `hsl(${Math.round(120 * (1 - power))}, 80%, 48%)`;
    meterText.textContent = power > MIN_POWER ? `Power ${Math.round(power * 100)}% — release to shoot`
      : 'Drag down to pull back · release here to cancel';
  }
  function hideMeter() { meterEl.classList.remove('on'); }

  // Right/middle button looks around; left button belongs to the cue.
  desktop.setPointerFilter((e) => e.button !== 0);
  dom.addEventListener('contextmenu', (e) => e.preventDefault());

  function pointerOnCloth(e) {
    const rect = dom.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return rayToCloth(raycaster.ray);
  }

  dom.addEventListener('pointermove', (e) => {
    if (renderer.xr.isPresenting) return;
    if (desk.charging) {
      desk.power = THREE.MathUtils.clamp((e.clientY - desk.startY) / cueTuning.desktopPullFullPx, 0, 1);
      showMeter(desk.power);
      return;
    }
    if (desk.aimView || e.buttons || paused()) return;
    const p = pointerOnCloth(e);
    if (!p || !world.balls[CUE].active) return;
    updateBallCenter();
    const dx = p.x - ballCenter.x;
    const dz = p.z - ballCenter.z;
    if (Math.hypot(dx, dz) > 0.02) desk.dirH.set(dx, 0, dz).normalize();
  });
  dom.addEventListener('pointerdown', (e) => {
    if (renderer.xr.isPresenting || e.button !== 0 || !canShoot() || paused()) return;
    desk.charging = true;
    desk.startY = e.clientY;
    desk.power = 0;
    showMeter(0);
    try { dom.setPointerCapture(e.pointerId); } catch { /* synthetic/stale pointer */ }
  });
  const release = (e, cancelled) => {
    if (!desk.charging) return;
    const power = desk.power;
    desk.charging = false;
    desk.power = 0;
    hideMeter();
    try { if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!cancelled && power > MIN_POWER && !paused()) takeShot(simpleStrike(desk.dirH, power));
  };
  dom.addEventListener('pointerup', (e) => release(e, false));
  dom.addEventListener('pointercancel', (e) => release(e, true));

  window.addEventListener('keydown', (e) => {
    if (renderer.xr.isPresenting || isTyping(e)) return;
    const k = e.key.toLowerCase();
    if (k === 'c' && !e.repeat) setAimView(!desk.aimView);
    else if (k === 'g' && !e.repeat) cycleAimGuide();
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

  function updateDesktop(dt) {
    if (!world.balls[CUE].active || paused()) {
      if (desk.charging) { desk.charging = false; hideMeter(); }
      hideAll();
      return;
    }

    // Aim view: A/D or arrows turn the aim (Shift = fine).
    if (desk.aimView && !desk.charging) {
      const turn = (desk.keys.has('a') || desk.keys.has('left') ? 1 : 0)
        - (desk.keys.has('d') || desk.keys.has('right') ? 1 : 0);
      if (turn) {
        const rate = desk.keys.has('shift') ? 0.08 : 0.6;     // rad/s
        desk.dirH.applyAxisAngle(UP, turn * rate * dt);
      }
    }

    if (!canShoot()) { hideAll(); return; }

    placeCueBehindBall(desk.dirH, SIMPLE_ELEVATION, spin, REST_GAP + desk.power * cueTuning.onePullFull);
    showGuide(desk.dirH.x, -desk.dirH.z);
  }

  // =============================================================================
  // Mode switching + per-frame
  // =============================================================================
  function setCueMode(mode) {
    settings.cueMode = mode === 'realistic' ? 'realistic' : 'simple';
    settings.changed();
    dropCue();
    for (const h of hands) stopCharging(h);
  }
  function cycleAimGuide() {
    const p = settings.player();
    p.aimGuide = cycle(GUIDE_MODES, p.aimGuide);
    settings.changed();
    if (p.aimGuide === 'off') guide.hide();
  }

  function update(time, dt) {
    lastTime = time;
    if (renderer.xr.isPresenting) {
      if (desk.aimView) setAimView(false);
      if (realistic()) updateTwoHanded(time);
      else updateSimpleVR(time, dt);
      if (ballInHand) ballInHand.updateVR(hands);
    } else {
      hideDiagram();
      updateDesktop(dt);
    }
  }

  return {
    update,
    spin,
    hands,
    isStickBlocked,
    setCueMode,
    cycleAimGuide,
    redrawSpin: () => picker.redraw(),
    attachMenu: (m) => { menu = m; },
    attachBallInHand: (b) => { ballInHand = b; },
    isAimView: () => desk.aimView,
    isCharging: () => desk.charging || hands.some((h) => h.charging),
  };
}

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
}

function pulse(hand, intensity, ms) {
  const act = hand.source && hand.source.gamepad && hand.source.gamepad.hapticActuators;
  if (act && act[0] && act[0].pulse) act[0].pulse(Math.min(1, intensity), ms);
}
