// aim-guide.js
// -----------------------------------------------------------------------------
// Draws the aim guide from a predictAim() result (js/cue-math.js):
//   - cue ball center -> ghost ball (or -> cushion if nothing is in the way)
//   - a ring where the cue ball will be at contact (the "ghost ball")
//   - object ball path after contact
//   - cue ball tangent path after contact (stun shot)
// Two draw calls (line segments + ring). Lines sit just above the cloth.
// Coordinates: physics (x, y) -> table surface local (x, y_cloth, -y).
// -----------------------------------------------------------------------------

import * as THREE from 'three';

const LIFT = 0.002;            // height above the cloth
const OBJ_LEN = 0.45;          // length of the object ball path line
const CUE_LEN = 0.30;          // length of the cue ball tangent line

export function createAimGuide({ surface, R }) {
  const segGeo = new THREE.BufferGeometry();
  segGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
  segGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
  const segments = new THREE.LineSegments(segGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false,
  }));
  segments.frustumCulled = false;
  segments.visible = false;
  surface.add(segments);

  const ringPts = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R));
  }
  const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ringPts),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
  ring.visible = false;
  surface.add(ring);

  const white = new THREE.Color(0xffffff);
  const yellow = new THREE.Color(0xffd36b);
  const blue = new THREE.Color(0x9fd8ff);

  function set(i, x, y, col) {
    segGeo.attributes.position.setXYZ(i, x, LIFT, -y);
    segGeo.attributes.color.setXYZ(i, col.r, col.g, col.b);
  }

  // pred: predictAim() result (or null to hide); cue: the cue ball {x, y}
  function update(pred, cue) {
    if (!pred) { hide(); return; }
    const p = segGeo.attributes.position;
    if (pred.kind === 'rail') {
      set(0, cue.x, cue.y, white);
      set(1, pred.end.x, pred.end.y, white);
      for (let i = 2; i < 6; i++) set(i, pred.end.x, pred.end.y, white);   // collapsed
      ring.visible = false;
    } else {
      set(0, cue.x, cue.y, white);
      set(1, pred.ghost.x, pred.ghost.y, white);
      set(2, pred.object.x, pred.object.y, yellow);
      set(3, pred.object.x + pred.objDir.x * OBJ_LEN, pred.object.y + pred.objDir.y * OBJ_LEN, yellow);
      if (pred.cueDir) {
        set(4, pred.ghost.x, pred.ghost.y, blue);
        set(5, pred.ghost.x + pred.cueDir.x * CUE_LEN, pred.ghost.y + pred.cueDir.y * CUE_LEN, blue);
      } else {
        set(4, pred.ghost.x, pred.ghost.y, blue);
        set(5, pred.ghost.x, pred.ghost.y, blue);
      }
      ring.position.set(pred.ghost.x, LIFT, -pred.ghost.y);
      ring.visible = true;
    }
    p.needsUpdate = true;
    segGeo.attributes.color.needsUpdate = true;
    segments.visible = true;
  }

  function hide() {
    segments.visible = false;
    ring.visible = false;
  }

  return { update, hide };
}
