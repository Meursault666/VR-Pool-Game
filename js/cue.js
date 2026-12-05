// cue.js
// -----------------------------------------------------------------------------
// The cue stick MODEL only (js/cue-control.js moves it).
//
// One LatheGeometry (a profile spun around the cue's axis) with per-vertex
// colors for tip / ferrule / shaft / joint / butt / wrap / bumper, so the
// whole cue is a single draw call.
//
// Local frame: the TIP is at the origin and the cue extends back along +Z,
// so the direction the cue points (toward the tip) is -Z. To aim it, set
// position = tip point and rotate (0, 0, -1) onto the aim direction.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { SPEC } from './spec.js';

const C = SPEC.cue;

export function buildCue() {
  const tipR = C.tipDiameter / 2;
  const buttR = C.buttDiameter / 2;
  const L = C.length;
  // Shaft radius tapers from the tip to the joint, then the butt swells.
  const jointR = tipR + (buttR - tipR) * 0.55;
  const radiusAt = (d) => {   // d = distance from the tip
    if (d <= C.jointFromTip) return tipR + (jointR - tipR) * Math.pow(d / C.jointFromTip, 1.4);
    return jointR + (buttR - jointR) * ((d - C.jointFromTip) / (L - C.jointFromTip));
  };

  // Profile points (radius, distance from tip) with a color per section.
  const tipCol = new THREE.Color(0x3a5f8a);     // chalked blue tip
  const ferrule = new THREE.Color(0xf2efe6);
  const maple = new THREE.Color(0xe3c79a);
  const joint = new THREE.Color(0xc9b27a);
  const butt = new THREE.Color(0x3b1d10);
  const wrap = new THREE.Color(0x15151a);
  const bumper = new THREE.Color(0x0b0b0b);

  const pts = [];      // Vector2(radius, along)
  const cols = [];
  const add = (r, d, col) => { pts.push(new THREE.Vector2(r, d)); cols.push(col); };

  add(0.0005, 0, tipCol);                           // rounded tip face
  add(tipR * 0.9, 0.0008, tipCol);
  add(tipR, C.tipLength, tipCol);
  add(tipR, C.tipLength, ferrule);
  add(radiusAt(C.tipLength + C.ferruleLength), C.tipLength + C.ferruleLength, ferrule);
  add(radiusAt(C.tipLength + C.ferruleLength), C.tipLength + C.ferruleLength, maple);
  for (let d = 0.1; d < C.jointFromTip; d += 0.12) add(radiusAt(d), d, maple);
  add(radiusAt(C.jointFromTip - 0.01), C.jointFromTip - 0.01, maple);
  add(radiusAt(C.jointFromTip - 0.01), C.jointFromTip - 0.01, joint);
  add(radiusAt(C.jointFromTip + 0.02), C.jointFromTip + 0.02, joint);
  add(radiusAt(C.jointFromTip + 0.02), C.jointFromTip + 0.02, butt);
  const wrapStart = L - C.wrapEndFromButt;
  const wrapEnd = L - C.wrapStartFromButt;
  add(radiusAt(wrapStart), wrapStart, butt);
  add(radiusAt(wrapStart), wrapStart, wrap);
  add(radiusAt(wrapEnd), wrapEnd, wrap);
  add(radiusAt(wrapEnd), wrapEnd, butt);
  add(radiusAt(L - 0.012), L - 0.012, butt);
  add(radiusAt(L - 0.012), L - 0.012, bumper);
  add(buttR * 0.95, L, bumper);
  add(0.0005, L, bumper);                            // closed butt end

  const segments = 14;
  const geo = new THREE.LatheGeometry(pts, segments);
  // LatheGeometry spins the profile around +Y. Rotate so +Y becomes +Z
  // (tip at origin, butt toward +Z).
  geo.rotateX(Math.PI / 2);

  // Per-vertex colors: Lathe vertices are laid out profile-major per segment.
  const colors = new Float32Array(geo.attributes.position.count * 3);
  for (let s = 0; s <= segments; s++) {
    for (let i = 0; i < pts.length; i++) {
      const idx = s * pts.length + i;
      colors[idx * 3] = cols[i].r;
      colors[idx * 3 + 1] = cols[i].g;
      colors[idx * 3 + 2] = cols[i].b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.35, metalness: 0,
  }));
  mesh.name = 'cue';
  mesh.frustumCulled = false;   // moves fast and far; never let it pop out
  return mesh;
}

// Place a cue mesh: tip at `tip`, pointing along unit `dir` (toward the tip).
const FORWARD = new THREE.Vector3(0, 0, -1);
export function poseCue(mesh, tip, dir) {
  mesh.position.copy(tip);
  mesh.quaternion.setFromUnitVectors(FORWARD, dir);
}
