// locomotion.js
// -----------------------------------------------------------------------------
// Everything about moving the player (or the table) around.
//
// VR (Quest controllers), two styles toggled with B or Y:
//   WALK  - left stick moves the player rig relative to where the head faces,
//           right stick snap-turns in SPEC.player.snapTurnDegrees steps.
//   PLACE - hold grip to grab the table: move the hand to drag it, twist the
//           hand left/right to rotate it, push the same hand's thumbstick
//           up/down to raise/lower it. Release grip to set it down.
// In both styles A or X = re-rack. (Trigger and, in WALK mode, grip belong
// to the cue: see cue-control.js. Left stick click opens the wrist menu.)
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
export function createVRLocomotion({ renderer, rig, camera, tableAnchor, tableLift,
  tableFootprint, onRerack }) {

  let mode = 'walk';
  const hands = [];          // one entry per controller slot (0, 1)
  let grab = null;           // active table grab, or null
  let isStickBlocked = null; // optional (inputSource) => bool, see setStickFilter

  // Mode tag shown on the left controller.
  const labelTex = labelTexture(MODES[mode].label, { color: MODES[mode].color });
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
    drawLabel(labelTex, MODES[mode].label, MODES[mode].color);
    for (const h of hands) h.ray.material.color.setHex(MODES[mode].ray);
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

  function walk(hand, dt) {
    const [sx, sy] = stick(hand);
    if (Math.hypot(sx, sy) < P.stickDeadzone) return;
    // Forward = where the head looks, flattened onto the floor.
    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) return;
    _fwd.normalize();
    // right = forward x up
    _move.set(-_fwd.z * sx + _fwd.x * -sy, 0, _fwd.x * sx + _fwd.z * -sy);
    rig.position.addScaledVector(_move, P.walkSpeed * dt);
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
        if (hand.handedness === 'left') walk(hand, dt);
        if (hand.handedness === 'right') snapTurn(hand);
      }
    }

    if (grab) updateGrab(dt);
    keepHeadInRoom(rig, camera);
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
