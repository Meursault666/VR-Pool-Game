// locomotion.js
// -----------------------------------------------------------------------------
// Everything about moving the player (or the table) around.
//
// VR (Quest controllers), two modes toggled with B or Y:
//   MOVE  - how the left stick moves you is per player (js/settings.js):
//             walk:     the stick slides you, relative to where you look
//             teleport: push the stick forward to aim an arc from the left
//                       controller, let go to jump there (facing kept).
//                       Red arc/marker = can't go there (wall, table).
//           Right stick turns: snap (30 degree steps) or smooth, per player.
//           The tag on the left controller reads WALK or TELEPORT.
//   PLACE - hold grip to grab the table: move the hand to drag it, twist the
//           hand left/right to rotate it, push the same hand's thumbstick
//           up/down to raise/lower it. Release grip to set it down.
// In both modes A or X = re-rack. (Trigger and, in MOVE mode, grip belong
// to the cue: see cue-control.js. Left stick click opens the wrist menu.)
// getMotion() reports how much the sticks moved/turned you this frame, for
// the comfort vignette (js/vignette.js).
//
// Desktop (no headset): right-drag to look, WASD to move, R = re-rack.
// (The left mouse button belongs to the cue: see cue-control.js.)
//
// The player can never leave the room: after every move the head position is
// pushed back inside the walls (minus SPEC.player.wallMargin). That also
// covers physically walking out of bounds in room-scale VR.
//
// Scene graph this module expects (built in main.js):
//   scene
//    ├─ rig (Group)              player origin on the floor; moved/turned here
//    │   ├─ camera               the head (WebXR drives it while in VR)
//    │   └─ controllers          added here
//    └─ tableAnchor (Group)      table x/z position and yaw (placement)
//        └─ tableLift (Group)    table height offset (placement)
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { SPEC } from './spec.js';
import { labelTexture, drawLabel } from './textures.js';

const P = SPEC.player;
const ROOM = SPEC.room;
const UP = new THREE.Vector3(0, 1, 0);

// xr-standard gamepad layout used by Quest controllers.
const BTN_A_OR_X = 4;
const BTN_B_OR_Y = 5;

const MODES = {
  walk: { label: 'WALK', color: '#9fd8ff', ray: 0xbfe6ff },
  place: { label: 'PLACE TABLE', color: '#ffd08a', ray: 0xffc060 },
};

// -----------------------------------------------------------------------------
// Shared helper: keep a head (world position) inside the room by shifting the
// rig. Used by both VR and desktop movement.
// -----------------------------------------------------------------------------
const _head = new THREE.Vector3();
function keepHeadInRoom(rig, camera) {
  rig.updateMatrixWorld(true);       // rig may have moved this frame
  camera.getWorldPosition(_head);
  const hx = ROOM.length / 2 - P.wallMargin;
  const hz = ROOM.width / 2 - P.wallMargin;
  if (_head.x > hx) rig.position.x -= _head.x - hx;
  if (_head.x < -hx) rig.position.x += -hx - _head.x;
  if (_head.z > hz) rig.position.z -= _head.z - hz;
  if (_head.z < -hz) rig.position.z += -hz - _head.z;
}

// =============================================================================
// VR locomotion
// =============================================================================
export function createVRLocomotion({ renderer, scene, rig, camera, tableAnchor, tableLift,
  tableFootprint, settings, onRerack }) {

  let mode = 'walk';         // 'walk' = MOVE mode (walk or teleport), 'place' = table
  const hands = [];          // one entry per controller slot (0, 1)
  let grab = null;           // active table grab, or null
  let isStickBlocked = null; // optional (inputSource) => bool, see setStickFilter
  let motion = 0;            // 0..1 stick movement this frame (vignette)

  // Mode tag shown on the left controller.
  let labelText = MODES[mode].label;
  const labelTex = labelTexture(labelText, { color: MODES[mode].color });
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.12, 0.03),
    new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, depthWrite: false }),
  );
  label.position.set(0, 0.045, 0.03);
  label.rotation.x = -Math.PI / 4;     // tilted toward the face when held normally

  for (let i = 0; i < 2; i++) {
    // Target-ray space: where the controller points (used for the ray/strike).
    const controller = renderer.xr.getController(i);
    // Grip space: where the hand holds it (used for the model and grabbing).
    const grip = renderer.xr.getControllerGrip(i);
    rig.add(controller);
    rig.add(grip);

    grip.add(makeControllerModel());
    const ray = makeRay();
    controller.add(ray);

    const hand = {
      index: i, controller, grip, ray,
      source: null,          // XRInputSource once connected
      handedness: 'none',
      prevButtons: [],       // for edge detection
      snapArmed: true,       // snap turn re-arms when the stick returns to center
    };
    hands.push(hand);

    controller.addEventListener('connected', (e) => {
      hand.source = e.data;
      hand.handedness = e.data.handedness;
      // Show rays only for tracked-pointer controllers (not for bare hands).
      ray.visible = e.data.targetRayMode === 'tracked-pointer';
      if (hand.handedness === 'left' || !label.parent) grip.add(label);
    });
    controller.addEventListener('disconnected', () => {
      if (grab && grab.hand === hand) grab = null;
      hand.source = null;
      hand.handedness = 'none';
    });

    controller.addEventListener('squeezestart', () => {
      if (mode !== 'place' || grab) return;
      startGrab(hand);
      pulse(hand, 0.3, 30);
    });
    controller.addEventListener('squeezeend', () => {
      if (grab && grab.hand === hand) {
        grab = null;
        pulse(hand, 0.2, 20);
      }
    });
  }

  function setMode(next) {
    mode = next;
    grab = null;
    for (const h of hands) h.ray.material.color.setHex(MODES[mode].ray);
    refreshLabel(true);
  }
  // The tag says WALK / TELEPORT / PLACE TABLE, sized by the player's text scale.
  function refreshLabel(force = false) {
    const p = settings.player();
    const text = mode === 'place' ? MODES.place.label : p.move === 'teleport' ? 'TELEPORT' : 'WALK';
    if (force || text !== labelText) {
      labelText = text;
      drawLabel(labelTex, text, MODES[mode].color);
    }
    label.scale.setScalar(p.textScale);
  }

  // --- Table grab ------------------------------------------------------------
  // We only use the hand's horizontal position and its yaw (from the
  // controller's right-hand axis, which stays level when the wrist pitches
  // or rolls). The table never tilts.
  const _gripPos = new THREE.Vector3();
  const _gripQuat = new THREE.Quaternion();
  const _right = new THREE.Vector3();
  const _offset = new THREE.Vector3();

  function handYaw(hand) {
    hand.grip.getWorldQuaternion(_gripQuat);
    _right.set(1, 0, 0).applyQuaternion(_gripQuat);
    return Math.atan2(-_right.z, _right.x);
  }

  function startGrab(hand) {
    hand.grip.getWorldPosition(_gripPos);
    grab = {
      hand,
      startHandPos: _gripPos.clone().setY(0),
      startHandYaw: handYaw(hand),
      startTablePos: tableAnchor.position.clone(),
      startTableYaw: tableAnchor.rotation.y,
    };
  }

  function updateGrab(dt) {
    const { hand } = grab;
    hand.grip.getWorldPosition(_gripPos);
    _gripPos.y = 0;

    const dYaw = wrapAngle(handYaw(hand) - grab.startHandYaw);

    // Table keeps the same offset from the hand, rotated by the hand's turn.
    _offset.copy(grab.startTablePos).sub(grab.startHandPos).applyAxisAngle(UP, dYaw);
    tableAnchor.position.copy(_gripPos).add(_offset);
    tableAnchor.position.y = 0;
    tableAnchor.rotation.y = wrapAngle(grab.startTableYaw + dYaw);

    // Height: thumbstick on the grabbing hand. Stick up (negative Y) = raise.
    const [, sy] = stick(hand);
    if (Math.abs(sy) > P.stickDeadzone) {
      tableLift.position.y = THREE.MathUtils.clamp(
        tableLift.position.y - sy * P.tableHeightSpeed * dt,
        -P.tableHeightRange, P.tableHeightRange);
    }

    keepTableInRoom();
  }

  // Clamp the table so its rotated outer footprint stays inside the walls.
  function keepTableInRoom() {
    const c = Math.abs(Math.cos(tableAnchor.rotation.y));
    const s = Math.abs(Math.sin(tableAnchor.rotation.y));
    const fx = c * tableFootprint.halfLength + s * tableFootprint.halfWidth;
    const fz = s * tableFootprint.halfLength + c * tableFootprint.halfWidth;
    const limX = Math.max(0, ROOM.length / 2 - fx);
    const limZ = Math.max(0, ROOM.width / 2 - fz);
    tableAnchor.position.x = THREE.MathUtils.clamp(tableAnchor.position.x, -limX, limX);
    tableAnchor.position.z = THREE.MathUtils.clamp(tableAnchor.position.z, -limZ, limZ);
  }

  // --- Walk + snap turn --------------------------------------------------------
  const _fwd = new THREE.Vector3();
  const _move = new THREE.Vector3();
  const _headPos = new THREE.Vector3();

  // Returns how hard the stick is pushed (0..1), for the vignette.
  function walk(hand, dt) {
    const [sx, sy] = stick(hand);
    const amount = Math.hypot(sx, sy);
    if (amount < P.stickDeadzone) return 0;
    // Forward = where the head looks, flattened onto the floor.
    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) return 0;
    _fwd.normalize();
    // right = forward x up
    _move.set(-_fwd.z * sx + _fwd.x * -sy, 0, _fwd.x * sx + _fwd.z * -sy);
    rig.position.addScaledVector(_move, P.walkSpeed * dt);
    return Math.min(1, amount);
  }

  // Smooth turn around the head. Returns 0..1 for the vignette.
  function smoothTurn(hand, dt) {
    const [sx] = stick(hand);
    if (Math.abs(sx) < P.stickDeadzone) return 0;
    const angle = -sx * THREE.MathUtils.degToRad(P.smoothTurnDegPerSec) * dt;
    camera.getWorldPosition(_headPos);
    rig.position.sub(_headPos).applyAxisAngle(UP, angle).add(_headPos);
    rig.rotation.y += angle;
    return Math.min(1, Math.abs(sx));
  }

  // --- Teleport ------------------------------------------------------------------
  // Push the stick forward: a ballistic arc leaves the controller and lands
  // on the floor. Let go of the stick to jump there. Facing is unchanged:
  // the rig is shifted so the HEAD lands on the marker.
  const ARC_POINTS = 40;
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
  const arc = new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: 0x7fe08a }));
  arc.frustumCulled = false;
  arc.visible = false;
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.22, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7fe08a, transparent: true, opacity: 0.8, depthWrite: false }),
  );
  marker.visible = false;
  scene.add(arc, marker);
  const tp = { aiming: false, hand: null, valid: false, target: new THREE.Vector3() };
  const _p = new THREE.Vector3();
  const _v = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _local = new THREE.Vector3();

  function teleportAim(hand) {
    const [sx, sy] = stick(hand);
    if (!tp.aiming) {
      if (sy > -0.6) return;            // stick pushed forward starts aiming
      tp.aiming = true;
      tp.hand = hand;
    }
    if (Math.hypot(sx, sy) < 0.3) {     // stick let go: jump (if allowed)
      if (tp.valid) {
        camera.getWorldPosition(_headPos);
        rig.position.x += tp.target.x - _headPos.x;
        rig.position.z += tp.target.z - _headPos.z;
        pulse(hand, 0.3, 25);
      }
      endTeleport();
      return;
    }
    // Ballistic arc from the controller (world space, floor at y = 0).
    hand.controller.getWorldPosition(_p);
    hand.controller.getWorldQuaternion(_q);
    _v.set(0, 0, -1).applyQuaternion(_q).multiplyScalar(P.teleportArcSpeed);
    const pos = arcGeo.attributes.position;
    const step = 0.025;
    let landed = false;
    let n = 0;
    let x = _p.x, y = _p.y, z = _p.z, vy = _v.y;
    for (; n < ARC_POINTS; n++) {
      pos.setXYZ(n, x, y, z);
      const ny = y + vy * step;
      if (ny <= 0) {                     // crosses the floor in this step
        const f = y / (y - ny);
        x += _v.x * step * f; z += _v.z * step * f; y = 0;
        if (n + 1 < ARC_POINTS) pos.setXYZ(++n, x, 0, z);
        landed = true;
        break;
      }
      x += _v.x * step; y = ny; z += _v.z * step;
      vy -= 9.8 * step;
    }
    for (let i = n + 1; i < ARC_POINTS; i++) pos.setXYZ(i, x, y, z);
    pos.needsUpdate = true;

    tp.target.set(x, 0, z);
    tp.valid = landed && teleportAllowed(tp.target);
    const color = tp.valid ? 0x7fe08a : 0xff5050;
    arc.material.color.setHex(color);
    marker.material.color.setHex(color);
    marker.position.set(x, 0.005, z);
    marker.visible = landed;
    arc.visible = true;
  }
  // Inside the room (same margin as walking) and not under the table.
  function teleportAllowed(target) {
    const hx = ROOM.length / 2 - P.wallMargin;
    const hz = ROOM.width / 2 - P.wallMargin;
    if (Math.abs(target.x) > hx || Math.abs(target.z) > hz) return false;
    tableAnchor.updateMatrixWorld();
    tableAnchor.worldToLocal(_local.copy(target));
    const m = P.teleportTableMargin;
    return !(Math.abs(_local.x) < tableFootprint.halfLength + m && Math.abs(_local.z) < tableFootprint.halfWidth + m);
  }
  function endTeleport() {
    tp.aiming = false;
    tp.hand = null;
    tp.valid = false;
    arc.visible = false;
    marker.visible = false;
  }

  function snapTurn(hand) {
    const [sx] = stick(hand);
    if (hand.snapArmed && Math.abs(sx) > 0.7) {
      hand.snapArmed = false;
      // Stick right = turn right = negative yaw. Turn around the HEAD, not
      // the rig origin, so the view pivots in place.
      const angle = -Math.sign(sx) * THREE.MathUtils.degToRad(P.snapTurnDegrees);
      camera.getWorldPosition(_headPos);
      rig.position.sub(_headPos).applyAxisAngle(UP, angle).add(_headPos);
      rig.rotation.y += angle;
    } else if (Math.abs(sx) < 0.3) {
      hand.snapArmed = true;
    }
  }

  // --- Per-frame ---------------------------------------------------------------
  function update(dt) {
    const prof = settings.player();
    motion = 0;
    let teleporting = false;
    for (const hand of hands) {
      const gp = hand.source && hand.source.gamepad;
      if (!gp) continue;

      // Button edges: B/Y toggles mode, A/X re-racks.
      if (pressedNow(hand, gp, BTN_B_OR_Y)) {
        setMode(mode === 'walk' ? 'place' : 'walk');
        pulse(hand, 0.4, 30);
      }
      if (pressedNow(hand, gp, BTN_A_OR_X)) {
        onRerack();
        pulse(hand, 0.4, 30);
      }
      hand.prevButtons = gp.buttons.map((b) => b.pressed);

      // Another module may borrow a stick (one-handed spin adjust).
      if (mode === 'walk' && !(isStickBlocked && isStickBlocked(hand.source))) {
        if (hand.handedness === 'left') {
          if (prof.move === 'teleport') { teleportAim(hand); teleporting = tp.aiming || teleporting; }
          else motion = Math.max(motion, walk(hand, dt));
        }
        if (hand.handedness === 'right') {
          if (prof.turn === 'smooth') motion = Math.max(motion, smoothTurn(hand, dt));
          else snapTurn(hand);
        }
      }
    }
    if (!teleporting && tp.aiming) endTeleport();   // mode/profile changed mid-aim

    if (grab) updateGrab(dt);
    keepHeadInRoom(rig, camera);
    refreshLabel();
  }

  // --- Seated / standing ----------------------------------------------------------
  // Seated play lifts the whole player rig so a seated head ends up at
  // standing eye height. measureSeatedLift() reads the CURRENT head height
  // (local-floor space, so camera.position.y = head height above the real
  // floor) and returns the lift needed; setLift() applies one.
  function measureSeatedLift() {
    return THREE.MathUtils.clamp(P.standingEyeHeight - camera.position.y, 0, P.maxSeatedLift);
  }
  function setLift(y) { rig.position.y = y; }

  setMode('walk');
  return {
    update,
    getMode: () => mode,
    getMotion: () => motion,
    setStickFilter: (fn) => { isStickBlocked = fn; },
    measureSeatedLift,
    setLift,
  };
}

// --- small VR helpers ----------------------------------------------------------

// Thumbstick [x, y]. Quest reports it on axes 2/3 (0/1 are an unused touchpad).
function stick(hand) {
  const gp = hand.source && hand.source.gamepad;
  if (!gp) return [0, 0];
  const a = gp.axes;
  return a.length >= 4 ? [a[2], a[3]] : [a[0] || 0, a[1] || 0];
}

function pressedNow(hand, gp, index) {
  const b = gp.buttons[index];
  return !!b && b.pressed && !hand.prevButtons[index];
}

function pulse(hand, intensity, ms) {
  const act = hand.source && hand.source.gamepad && hand.source.gamepad.hapticActuators;
  if (act && act[0] && act[0].pulse) act[0].pulse(intensity, ms);
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Simple stand-in controller: dark handle with a light ring at the front.
function makeControllerModel() {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.02, 0.11, 12),
    new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 }),
  );
  handle.rotation.x = Math.PI / 2;
  handle.position.z = 0.02;
  g.add(handle);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.03, 0.005, 6, 20),
    new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.4 }),
  );
  ring.position.set(0, 0.01, -0.045);
  ring.rotation.x = Math.PI / 2.6;
  g.add(ring);
  return g;
}

// Pointer ray: a thin line pointing down -Z of the target-ray space.
function makeRay() {
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1.5),
  ]);
  return new THREE.Line(geo, new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.6,
  }));
}

// =============================================================================
// Desktop (flat screen) controls
// =============================================================================
export function createDesktopControls({ dom, rig, camera, onRerack }) {
  let yaw = 0;               // 0 = looking toward -Z (at the table from spawn)
  let pitch = -0.35;         // look a little down at the table
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const keys = new Set();
  // Other modules can claim a press (e.g. the shot input on the cue ball):
  // the filter returns false to stop a look-drag from starting.
  let pointerFilter = null;

  dom.addEventListener('pointerdown', (e) => {
    if (pointerFilter && !pointerFilter(e)) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    dom.setPointerCapture(e.pointerId);
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
  };
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', endDrag);
  dom.addEventListener('pointermove', (e) => {
    if (!dragging || override) return;
    yaw -= (e.clientX - lastX) * 0.005;
    pitch -= (e.clientY - lastY) * 0.005;
    pitch = THREE.MathUtils.clamp(pitch, -1.4, 1.4);
    lastX = e.clientX;
    lastY = e.clientY;
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (k === 'r') onRerack();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  // Camera override (aim view): a function filling { x, z, eyeY, yaw, pitch }
  // every frame. While set, WASD and mouse-look are ignored; clearing it
  // puts the camera back exactly where it was before.
  let override = null;
  let saved = null;
  const pose = { x: 0, z: 0, eyeY: 0, yaw: 0, pitch: 0 };
  function setOverride(fn) {
    if (fn && !override) saved = { x: rig.position.x, z: rig.position.z, yaw, pitch };
    if (!fn && override && saved) {
      rig.position.x = saved.x;
      rig.position.z = saved.z;
      yaw = saved.yaw;
      pitch = saved.pitch;
    }
    override = fn;
  }

  function update(dt) {
    // In flat mode the rig never rotates; yaw/pitch live on the camera.
    rig.rotation.y = 0;
    if (override) {
      override(pose);
      rig.position.x = pose.x;
      rig.position.z = pose.z;
      camera.position.set(0, pose.eyeY - rig.position.y, 0);
      camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
      keepHeadInRoom(rig, camera);
      return;
    }
    camera.position.set(0, P.desktopEyeHeight, 0);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');

    let f = 0;
    let s = 0;
    if (keys.has('w')) f += 1;
    if (keys.has('s')) f -= 1;
    if (keys.has('d')) s += 1;
    if (keys.has('a')) s -= 1;
    if (f || s) {
      const len = Math.hypot(f, s);
      f /= len; s /= len;
      // forward = (-sin yaw, 0, -cos yaw), right = (cos yaw, 0, -sin yaw)
      const sy = Math.sin(yaw);
      const cy = Math.cos(yaw);
      rig.position.x += (-sy * f + cy * s) * P.walkSpeed * dt;
      rig.position.z += (-cy * f - sy * s) * P.walkSpeed * dt;
    }
    keepHeadInRoom(rig, camera);
  }

  return {
    update,
    getYaw: () => yaw,
    setYaw: (y) => { yaw = y; },
    setPitch: (p) => { pitch = THREE.MathUtils.clamp(p, -1.4, 1.4); },
    setPointerFilter: (fn) => { pointerFilter = fn; },
    setOverride,
  };
}
