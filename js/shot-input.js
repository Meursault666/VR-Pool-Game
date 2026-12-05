// shot-input.js
// -----------------------------------------------------------------------------
// TEMPORARY SHOT INPUT. Phase 3 replaces this with real cue aiming.
//
// Just enough control to strike the cue ball and watch the physics:
//
// Desktop
//   - Press on the cue ball and drag AWAY from where you want to shoot
//     (like pulling a slingshot). A line shows direction and power.
//     Release to shoot. Longer drag = harder (0.5 m of drag = full power).
//   - Spin picker (bottom-left): click a point on the cue-ball diagram to
//     set where the tip hits. Up = follow, down = draw, left/right = english.
//     The dashed ring is the miscue limit.
//
// VR
//   - Hold the trigger: a power meter on the controller sweeps up and down.
//     Release to strike the cue ball along that controller's ray.
//     Uses the spin set in the desktop picker (center by default).
//
// Shots are only accepted when every ball has stopped.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { CUE } from './physics.js';

const MAX_SPEED = 10;            // m/s at full power (a hard break)
const FULL_DRAG = 0.5;           // meters of drag on the cloth for full power
const PICK_RADIUS = 0.07;        // how close to the cue ball a press must land
const METER_PERIOD = 1.6;        // seconds for the VR meter to go 0 -> 1 -> 0

// Power curve: gentle at the low end so soft position shots are easy.
const powerToSpeed = (p) => MAX_SPEED * Math.pow(p, 1.6);

export function createShotInput({ renderer, camera, surface, world, desktop }) {
  const spin = { side: 0, vert: 0 };
  const canShoot = () => world.allAsleep() && world.balls[CUE].active;

  // ===========================================================================
  // Desktop: drag from the cue ball
  // ===========================================================================
  const dom = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const hit = new THREE.Vector3();
  const local = new THREE.Vector3();
  const surfaceNormal = new THREE.Vector3();
  const surfacePos = new THREE.Vector3();

  // Pointer -> point on the cloth in PHYSICS coords (x, y = -z). null if none.
  function pointerOnCloth(e) {
    const rect = dom.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    surface.updateMatrixWorld();
    surfaceNormal.set(0, 1, 0).transformDirection(surface.matrixWorld);
    surface.getWorldPosition(surfacePos);
    // Aim on the horizontal plane through the ball centers.
    surfacePos.addScaledVector(surfaceNormal, world.R);
    plane.setFromNormalAndCoplanarPoint(surfaceNormal, surfacePos);
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    local.copy(hit);
    surface.worldToLocal(local);
    return { x: local.x, y: -local.z };
  }

  function overCueBall(e) {
    if (!canShoot()) return false;
    const p = pointerOnCloth(e);
    if (!p) return false;
    const c = world.balls[CUE];
    return Math.hypot(p.x - c.x, p.y - c.y) < PICK_RADIUS;
  }

  // Desktop look-drag must not start when the press is on the cue ball.
  desktop.setPointerFilter((e) => !overCueBall(e));

  // Aim line (temporary visual): from the cue ball along the shot direction,
  // length and color by power.
  const aimGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const aimLine = new THREE.Line(aimGeo, new THREE.LineBasicMaterial({ color: 0xffffff }));
  aimLine.visible = false;
  aimLine.frustumCulled = false;
  surface.add(aimLine);

  let aiming = null;   // { pointerId, dirX, dirY, power }

  dom.addEventListener('pointerdown', (e) => {
    if (renderer.xr.isPresenting || !overCueBall(e)) return;
    aiming = { pointerId: e.pointerId, dirX: 0, dirY: 0, power: 0 };
    dom.setPointerCapture(e.pointerId);
  });

  dom.addEventListener('pointermove', (e) => {
    if (!aiming || e.pointerId !== aiming.pointerId) return;
    const p = pointerOnCloth(e);
    if (!p) return;
    const c = world.balls[CUE];
    // Slingshot: shoot opposite to the drag.
    const dx = c.x - p.x;
    const dy = c.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    aiming.dirX = dx / len;
    aiming.dirY = dy / len;
    aiming.power = Math.min(1, len / FULL_DRAG);
    updateAimLine(c, aiming);
  });

  const endAim = (e, shoot) => {
    if (!aiming || e.pointerId !== aiming.pointerId) return;
    if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
    if (shoot && aiming.power > 0.02 && canShoot()) {
      world.strike({
        dirX: aiming.dirX, dirY: aiming.dirY,
        speed: powerToSpeed(aiming.power),
        spinSide: spin.side, spinVert: spin.vert,
      });
    }
    aiming = null;
    aimLine.visible = false;
  };
  dom.addEventListener('pointerup', (e) => endAim(e, true));
  dom.addEventListener('pointercancel', (e) => endAim(e, false));

  const lineColor = new THREE.Color();
  function updateAimLine(c, a) {
    const pos = aimGeo.attributes.position;
    const len = 0.1 + a.power * 0.6;
    pos.setXYZ(0, c.x, world.R, -c.y);
    pos.setXYZ(1, c.x + a.dirX * len, world.R, -(c.y + a.dirY * len));
    pos.needsUpdate = true;
    lineColor.setHSL(0.33 * (1 - a.power), 0.9, 0.55);    // green -> red
    aimLine.material.color.copy(lineColor);
    aimLine.visible = true;
  }

  // ===========================================================================
  // Spin picker (HTML, desktop only)
  // ===========================================================================
  const picker = document.createElement('div');
  picker.id = 'spin-picker';
  picker.innerHTML = `
    <div class="spin-title">Cue tip (spin)</div>
    <canvas width="120" height="120"></canvas>
    <div class="spin-read"></div>
    <button type="button">Center</button>`;
  document.body.appendChild(picker);
  const pc = picker.querySelector('canvas');
  const readout = picker.querySelector('.spin-read');
  const pctx = pc.getContext('2d');
  const maxOff = () => world.tuning.maxTipOffset;

  function drawPicker() {
    const s = pc.width;
    const r = s / 2 - 4;
    pctx.clearRect(0, 0, s, s);
    pctx.fillStyle = '#f4f1e8';
    pctx.beginPath(); pctx.arc(s / 2, s / 2, r, 0, Math.PI * 2); pctx.fill();
    pctx.strokeStyle = '#999';
    pctx.setLineDash([4, 4]);
    pctx.beginPath(); pctx.arc(s / 2, s / 2, r * maxOff(), 0, Math.PI * 2); pctx.stroke();
    pctx.setLineDash([]);
    pctx.beginPath();
    pctx.moveTo(s / 2 - r, s / 2); pctx.lineTo(s / 2 + r, s / 2);
    pctx.moveTo(s / 2, s / 2 - r); pctx.lineTo(s / 2, s / 2 + r);
    pctx.strokeStyle = 'rgba(0,0,0,0.15)'; pctx.stroke();
    pctx.fillStyle = '#c0262d';
    pctx.beginPath();
    pctx.arc(s / 2 + spin.side * r, s / 2 - spin.vert * r, 6, 0, Math.PI * 2);
    pctx.fill();
    const v = spin.vert > 0.02 ? `follow ${Math.round(spin.vert * 100)}%`
      : spin.vert < -0.02 ? `draw ${Math.round(-spin.vert * 100)}%` : 'center';
    const h = spin.side > 0.02 ? `right ${Math.round(spin.side * 100)}%`
      : spin.side < -0.02 ? `left ${Math.round(-spin.side * 100)}%` : '';
    readout.textContent = h ? `${v}, ${h}` : v;
  }

  function setSpinFromEvent(e) {
    const rect = pc.getBoundingClientRect();
    const r = rect.width / 2 - 4 * (rect.width / pc.width);
    let a = (e.clientX - rect.left - rect.width / 2) / r;
    let b = -(e.clientY - rect.top - rect.height / 2) / r;
    const off = Math.hypot(a, b);
    if (off > maxOff()) { a *= maxOff() / off; b *= maxOff() / off; }
    spin.side = a;
    spin.vert = b;
    drawPicker();
  }
  let pickerDrag = false;
  pc.addEventListener('pointerdown', (e) => { pickerDrag = true; pc.setPointerCapture(e.pointerId); setSpinFromEvent(e); });
  pc.addEventListener('pointermove', (e) => { if (pickerDrag) setSpinFromEvent(e); });
  pc.addEventListener('pointerup', () => { pickerDrag = false; });
  picker.querySelector('button').addEventListener('click', () => { spin.side = 0; spin.vert = 0; drawPicker(); });
  drawPicker();

  // ===========================================================================
  // VR: trigger hold = power meter, release = strike along the ray
  // ===========================================================================
  const hands = [];
  const meterBgMat = new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    const meter = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.018), meterBgMat);
    const fillGeo = new THREE.PlaneGeometry(0.136, 0.014).translate(0.068, 0, 0.0005);
    const fill = new THREE.Mesh(fillGeo, new THREE.MeshBasicMaterial({ color: 0x55dd55 }));
    fill.position.x = -0.068;
    meter.add(bg, fill);
    meter.position.set(0, 0.04, -0.08);
    meter.rotation.x = -Math.PI / 4;
    meter.visible = false;
    controller.add(meter);

    const hand = { controller, meter, fill, source: null, charging: false, t: 0, power: 0 };
    hands.push(hand);

    controller.addEventListener('connected', (e) => { hand.source = e.data; });
    controller.addEventListener('disconnected', () => { hand.source = null; hand.charging = false; meter.visible = false; });
    controller.addEventListener('selectstart', () => {
      if (!canShoot()) { pulse(hand, 0.1, 15); return; }
      hand.charging = true;
      hand.t = 0;
      hand.power = 0;
      meter.visible = true;
    });
    controller.addEventListener('selectend', () => {
      if (!hand.charging) return;
      hand.charging = false;
      meter.visible = false;
      if (!canShoot() || hand.power < 0.02) return;
      // Direction: where the controller points (-Z of target-ray space),
      // converted into the table's frame and flattened onto the cloth.
      controller.getWorldDirection(dir).negate();
      surface.getWorldQuaternion(q).invert();
      dir.applyQuaternion(q);
      if (dir.x * dir.x + dir.z * dir.z < 0.02) return;   // pointing straight up/down
      world.strike({
        dirX: dir.x, dirY: -dir.z,
        speed: powerToSpeed(hand.power),
        spinSide: spin.side, spinVert: spin.vert,
      });
      pulse(hand, 0.3 + 0.7 * hand.power, 50);
    });
  }
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const meterColor = new THREE.Color();

  function update(dt) {
    for (const hand of hands) {
      if (!hand.charging) continue;
      hand.t += dt;
      // Triangle wave 0 -> 1 -> 0 so a missed release isn't stuck at max.
      const phase = (hand.t / METER_PERIOD) % 1;
      hand.power = phase < 0.5 ? phase * 2 : 2 - phase * 2;
      hand.fill.scale.x = Math.max(0.001, hand.power);
      meterColor.setHSL(0.33 * (1 - hand.power), 0.9, 0.5);
      hand.fill.material.color.copy(meterColor);
    }
  }

  return { update, spin };
}

function pulse(hand, intensity, ms) {
  const act = hand.source && hand.source.gamepad && hand.source.gamepad.hapticActuators;
  if (act && act[0] && act[0].pulse) act[0].pulse(intensity, ms);
}
