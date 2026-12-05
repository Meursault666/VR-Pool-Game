// table.js
// -----------------------------------------------------------------------------
// The regulation 9 ft pool table, built entirely from SPEC.table numbers.
//
// buildTable() returns:
//   root     - Group whose origin is on the FLOOR under the table center.
//   surface  - Group whose origin is the CENTER OF THE CLOTH (y = 0 is the
//              playing surface). Anything that sits on the table (the ball)
//              should be parented here and use cloth-local coordinates.
//   bounds   - the cloth rectangle half-sizes, for the ball placeholder.
//
// Axes: X along the table's length, Z across its width.
//
// Draw-call budget: the wood (rails, apron, legs) is merged into one mesh,
// the six cushions into one, the six pockets into one, and the 18 diamond
// sights are one InstancedMesh. Whole table = 5 draw calls.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPEC } from './spec.js';
import { feltTexture, darkWoodTexture } from './textures.js';

const T = SPEC.table;

export function buildTable({ envMap = null } = {}) {
  const root = new THREE.Group();
  root.name = 'table';

  const surface = new THREE.Group();
  surface.name = 'table-surface';
  surface.position.y = T.surfaceHeight;
  root.add(surface);

  // Handy derived sizes (all from SPEC).
  const L2 = T.playLength / 2;
  const W2 = T.playWidth / 2;
  const cw = T.cushionWidth;
  const rw = T.railWidth;
  const noseHeight = SPEC.ball.diameter * T.cushionNoseRatio;
  const railTop = noseHeight + T.railLipAboveNose;   // height above cloth

  // --- Cloth (bed) -----------------------------------------------------------
  // Covers the playing area AND the strip under the cushions, so cloth shows
  // through the gaps at the pocket jaws like on a real table.
  const bedL = T.playLength + 2 * cw;
  const bedW = T.playWidth + 2 * cw;
  const felt = feltTexture();
  felt.repeat.set(bedL / 0.5, bedW / 0.5);            // one tile per 50 cm
  const clothMat = new THREE.MeshStandardMaterial({ map: felt, roughness: 0.95, metalness: 0 });
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(bedL, bedW), clothMat);
  cloth.rotation.x = -Math.PI / 2;
  cloth.name = 'cloth';
  surface.add(cloth);

  // --- Cushions --------------------------------------------------------------
  // Each cushion is a plan-view quadrilateral extruded up to the rail top:
  // the nose edge faces the playing area, the back edge meets the rail.
  // Corner pocket jaws are cut at 45 degrees; side pocket jaws only slightly.
  const dC = T.cornerPocketMouth / Math.SQRT2;  // nose end distance from corner
  const dS = T.sidePocketMouth / 2;             // nose end distance from side pocket center
  const jS = T.sideJawSetback;

  const cushionGeos = [];
  for (const s of [-1, 1]) {
    // Long rails (z = s * W2), split by the side pocket into two pieces.
    for (const sx of [-1, 1]) {
      cushionGeos.push(cushionPiece([
        [sx * (L2 - dC), s * W2],
        [sx * dS, s * W2],
        [sx * (dS - jS), s * (W2 + cw)],
        [sx * (L2 - dC + cw), s * (W2 + cw)],
      ], railTop));
    }
    // Short rails (x = s * L2), one piece each.
    cushionGeos.push(cushionPiece([
      [s * L2, -(W2 - dC)],
      [s * L2, W2 - dC],
      [s * (L2 + cw), W2 - dC + cw],
      [s * (L2 + cw), -(W2 - dC + cw)],
    ], railTop));
  }
  const cushions = new THREE.Mesh(mergeGeometries(cushionGeos),
    new THREE.MeshStandardMaterial({ color: 0x1a5c32, roughness: 0.95 }));
  cushions.name = 'cushions';
  surface.add(cushions);

  // --- Wood: rails, body/apron, legs (one merged mesh) ----------------------
  const woodGeos = [];
  const railHeight = railTop + T.bodyDepth;      // rail runs from apron bottom to rail top
  const railCenterY = railTop - railHeight / 2;
  const outerL = T.playLength + 2 * (cw + rw);
  const outerW = T.playWidth + 2 * (cw + rw);

  // Long rails span the full outer length (they cover the corners).
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(outerL, railHeight, rw);
    g.translate(0, railCenterY, s * (W2 + cw + rw / 2));
    woodGeos.push(g);
  }
  // Short rails fit between the long rails.
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(rw, railHeight, bedW);
    g.translate(s * (L2 + cw + rw / 2), railCenterY, 0);
    woodGeos.push(g);
  }
  // Solid body under the cloth (stands in for slate + frame).
  {
    const bodyH = T.bodyDepth - 0.003;
    const g = new THREE.BoxGeometry(bedL, bodyH, bedW);
    g.translate(0, -0.003 - bodyH / 2, 0);
    woodGeos.push(g);
  }
  // Four legs from the floor up to the bottom of the body.
  {
    const legH = T.surfaceHeight - T.bodyDepth;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const g = new THREE.BoxGeometry(T.legSize, legH, T.legSize);
        g.translate(
          sx * (outerL / 2 - T.legInset),
          -T.surfaceHeight + legH / 2,
          sz * (outerW / 2 - T.legInset),
        );
        woodGeos.push(g);
      }
    }
  }
  const woodTex = darkWoodTexture();
  const wood = new THREE.Mesh(mergeGeometries(woodGeos),
    new THREE.MeshStandardMaterial({
      map: woodTex, roughness: 0.35, metalness: 0,
      envMap, envMapIntensity: 0.25,
    }));
  wood.name = 'wood';
  surface.add(wood);

  // --- Pockets -----------------------------------------------------------------
  // Dark cylinders sunk into the corners and sides; their top cap sits just
  // above the rail so from above they read as holes. Pocketing is Phase 2.
  const pocketGeos = [];
  const addPocket = (x, z, radius) => {
    const g = new THREE.CylinderGeometry(radius, radius, T.pocketDepth, 24);
    g.translate(x, railTop + 0.001 - T.pocketDepth / 2, z);
    pocketGeos.push(g);
  };
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addPocket(sx * (L2 + T.cornerPocketOffset), sz * (W2 + T.cornerPocketOffset), T.cornerPocketRadius);
    }
  }
  for (const sz of [-1, 1]) addPocket(0, sz * (W2 + T.sidePocketOffset), T.sidePocketRadius);
  const pockets = new THREE.Mesh(mergeGeometries(pocketGeos),
    new THREE.MeshBasicMaterial({ color: 0x050505 }));
  pockets.name = 'pockets';
  surface.add(pockets);

  // --- Diamond sights ----------------------------------------------------------
  // Three between each pair of pockets: at 1/8 steps of the length on the
  // long rails and 1/4 steps of the width on the short rails.
  const diamondSpots = [];
  for (const sz of [-1, 1]) {
    for (const k of [-3, -2, -1, 1, 2, 3]) {
      diamondSpots.push([k * T.playLength / 8, sz * (W2 + cw + rw / 2)]);
    }
  }
  for (const sx of [-1, 1]) {
    for (const k of [-1, 0, 1]) {
      diamondSpots.push([sx * (L2 + cw + rw / 2), k * T.playWidth / 4]);
    }
  }
  // A 4-sided flat cylinder = a little diamond shape seen from above.
  const diamondGeo = new THREE.CylinderGeometry(T.diamondSize / 2, T.diamondSize / 2, 0.002, 4);
  const diamonds = new THREE.InstancedMesh(diamondGeo,
    new THREE.MeshStandardMaterial({ color: 0xeee6d2, roughness: 0.3, emissive: 0x2a2520 }),
    diamondSpots.length);
  const m = new THREE.Matrix4();
  diamondSpots.forEach(([x, z], i) => {
    m.makeTranslation(x, railTop + 0.001, z);
    diamonds.setMatrixAt(i, m);
  });
  diamonds.name = 'diamonds';
  surface.add(diamonds);

  return {
    root,
    surface,
    bounds: { halfLength: L2, halfWidth: W2 },
    // Outer footprint, used to keep the table inside the room when dragged.
    footprint: { halfLength: outerL / 2, halfWidth: outerW / 2 },
  };
}

// Extrude a plan-view polygon ([x, z] points on the cloth) straight up.
function cushionPiece(points, height) {
  // Shape lives in a 2D (x, y) plane. We extrude along +Z, then rotate the
  // result so extrusion becomes +Y. rotateX(-90deg) maps shape y -> world -z,
  // so feed it -z to land the piece where the points say.
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}
