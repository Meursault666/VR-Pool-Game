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
// the six cushions into one, the six pocket liners into one, and the 18
// diamond sights are one InstancedMesh. Whole table = 5 draw calls.
// The pockets are real holes: the cloth, the body under it and the rail
// deck all have the pocket circles cut out (pocketOutline below).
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

  // --- Pocket holes (plan view) -----------------------------------------------
  // Each pocket is a circle. The cloth bed (out to the cushion backs) has the
  // circles cut OUT of it, and the wood rail deck around it has the same
  // circles cut out too, so the pockets are real holes you can look into.
  const bedL = T.playLength + 2 * cw;
  const bedW = T.playWidth + 2 * cw;
  const holes = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      holes.push({ x: sx * (L2 + T.cornerPocketOffset), z: sz * (W2 + T.cornerPocketOffset), r: T.cornerPocketRadius });
    }
  }
  for (const sz of [-1, 1]) holes.push({ x: 0, z: sz * (W2 + T.sidePocketOffset), r: T.sidePocketRadius });
  const bedX = bedL / 2;
  const bedZ = bedW / 2;
  // Outline of the bed rectangle with the pockets bitten out of it (cloth,
  // body) and of the bed plus the pockets (the hole in the rail deck).
  const bedMinusPockets = pocketOutline(bedX, bedZ, holes, false);
  const bedPlusPockets = pocketOutline(bedX, bedZ, holes, true);

  // --- Cloth (bed) -----------------------------------------------------------
  // Covers the playing area AND the strip under the cushions, so cloth shows
  // through the gaps at the pocket jaws like on a real table.
  const felt = feltTexture();
  felt.repeat.set(2, 2);                               // UVs are meters: one tile per 50 cm
  const clothMat = new THREE.MeshStandardMaterial({ map: felt, roughness: 0.95, metalness: 0 });
  const clothGeo = new THREE.ShapeGeometry(planShape(bedMinusPockets), 8).rotateX(-Math.PI / 2);
  const cloth = new THREE.Mesh(clothGeo, clothMat);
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

  // Rail deck: one frame from the apron bottom up to the rail top, outer
  // rectangle minus (bed + pocket circles). The pocket walls come with it.
  {
    const shape = planShape([[-outerL / 2, -outerW / 2], [outerL / 2, -outerW / 2],
      [outerL / 2, outerW / 2], [-outerL / 2, outerW / 2]]);
    shape.holes.push(new THREE.Path(bedPlusPockets.map(([x, z]) => new THREE.Vector2(x, -z))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: railHeight, bevelEnabled: false, curveSegments: 8 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, railCenterY - railHeight / 2, 0);
    woodGeos.push(g);
  }
  // Solid body under the cloth (stands in for slate + frame), with the
  // pockets cut out so the holes go down.
  {
    const bodyH = T.bodyDepth - 0.003;
    const g = new THREE.ExtrudeGeometry(planShape(bedMinusPockets), { depth: bodyH, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.003 - bodyH, 0);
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
  // Box and extrusion UVs differ (0..1 per face vs meters); legs are boxes.
  // Scale the box UVs to roughly meters so the grain matches everywhere.
  for (const g of woodGeos) {
    if (!(g instanceof THREE.BoxGeometry)) continue;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.6, uv.getY(i) * 0.15);
  }
  const woodTex = darkWoodTexture();
  const wood = new THREE.Mesh(mergeGeometries(woodGeos.map((g) => (g.index ? g.toNonIndexed() : g))),
    new THREE.MeshStandardMaterial({
      map: woodTex, roughness: 0.35, metalness: 0,
      envMap, envMapIntensity: 0.25,
    }));
  wood.name = 'wood';
  surface.add(wood);

  // --- Pockets -----------------------------------------------------------------
  // Inside each hole: a dark leather liner (seen from inside), from the rail
  // top down to pocketDepth, with a dark bottom. Above the cloth the liner
  // only follows the part of the circle that cuts through the rail, so the
  // pocket mouth between the cushion jaws stays open.
  const pocketGeos = [];
  for (const h of holes) {
    const r = h.r - 0.0015;                           // just inside the wood wall
    const below = new THREE.CylinderGeometry(r, r * 0.8, T.pocketDepth, 28, 1, true);
    below.translate(h.x, -T.pocketDepth / 2, h.z);
    pocketGeos.push(below);
    // Arc of this circle that lies outside the bed (through the rail).
    const { a0, sweep } = outsideArc(h, bedX, bedZ);
    // CylinderGeometry angle theta puts a vertex at (sin t, cos t) = (x, z);
    // plan angle phi is (cos p, sin p), so theta = pi/2 - phi.
    const above = new THREE.CylinderGeometry(r, r, railTop + 0.001, 20, 1, true,
      Math.PI / 2 - a0 - sweep, sweep);
    above.translate(h.x, (railTop + 0.001) / 2, h.z);
    pocketGeos.push(above);
    const bottom = new THREE.CircleGeometry(r * 0.8, 24).rotateX(-Math.PI / 2);
    bottom.translate(h.x, -T.pocketDepth + 0.002, h.z);
    pocketGeos.push(bottom.toNonIndexed());
  }
  const pockets = new THREE.Mesh(mergeGeometries(pocketGeos.map((g) => (g.index ? g.toNonIndexed() : g))),
    new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 0.85, side: THREE.DoubleSide }));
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

// --- pocket outlines --------------------------------------------------------------
// Plan-view [x, z] points (no repeat of the first point) for the rectangle
// |x| <= X, |z| <= Z with every pocket circle either bitten out of it
// (outward = false: cloth/body) or added to it (outward = true: the hole in
// the rail deck). Every corner of the rectangle lies inside a corner pocket
// circle, and each straight stretch between two pockets lies on one edge,
// so the outline is: for each pocket in order, arc from where the edge
// enters the circle to where the next edge leaves it, then a straight line.
function pocketOutline(X, Z, holes, outward) {
  // Edges walked counter-clockwise (x right, z down the page).
  const edges = [
    [[-X, -Z], [X, -Z]], [[X, -Z], [X, Z]], [[X, Z], [-X, Z]], [[-X, Z], [-X, -Z]],
  ];
  const find = (x, z) => holes.find((h) => Math.sign(h.x) === Math.sign(x) && Math.sign(h.z) === Math.sign(z));
  // Pockets in walking order with the edges they are entered on / left on.
  const order = [
    [find(0, -1), 0, 0], [find(1, -1), 0, 1], [find(1, 1), 1, 2],
    [find(0, 1), 2, 2], [find(-1, 1), 2, 3], [find(-1, -1), 3, 0],
  ];
  const pts = [];
  for (const [h, inEdge, outEdge] of order) {
    const entry = edgeCircle(edges[inEdge], h)[0];
    const exit = edgeCircle(edges[outEdge], h)[1];
    const a0 = Math.atan2(entry[1] - h.z, entry[0] - h.x);
    const a1 = Math.atan2(exit[1] - h.z, exit[0] - h.x);
    // Away from the table center = outward; toward it = inward.
    const away = Math.atan2(h.z, h.x);
    const want = outward ? away : away + Math.PI;
    const sweep = arcThrough(a0, a1, want);
    const n = Math.max(4, Math.ceil(Math.abs(sweep) / 0.12));
    for (let i = 0; i <= n; i++) {
      const a = a0 + (sweep * i) / n;
      pts.push([h.x + Math.cos(a) * h.r, h.z + Math.sin(a) * h.r]);
    }
  }
  return pts;
}

// Where a pocket circle crosses an edge, sorted along the edge.
function edgeCircle([[ax, az], [bx, bz]], h) {
  const dx = bx - ax;
  const dz = bz - az;
  const fx = ax - h.x;
  const fz = az - h.z;
  const a = dx * dx + dz * dz;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - h.r * h.r;
  const disc = Math.sqrt(Math.max(0, b * b - 4 * a * c));
  return [(-b - disc) / (2 * a), (-b + disc) / (2 * a)].map((t) => [ax + dx * t, az + dz * t]);
}

// Signed sweep from angle a0 to a1 that passes through angle `want`.
function arcThrough(a0, a1, want) {
  const TAU = 2 * Math.PI;
  const ccw = (((a1 - a0) % TAU) + TAU) % TAU;     // counter-clockwise sweep, 0..2pi
  const w = (((want - a0) % TAU) + TAU) % TAU;     // where `want` falls on that sweep
  return w <= ccw ? ccw : ccw - TAU;               // else go the other way round
}

// The arc of a pocket circle lying outside the bed rectangle: start angle
// and positive sweep (plan angles, x = cos, z = sin). Sampled: simple and
// only runs once at load.
function outsideArc(h, X, Z) {
  const N = 180;
  const out = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 2 * Math.PI;
    const x = h.x + Math.cos(a) * h.r;
    const z = h.z + Math.sin(a) * h.r;
    out.push(Math.abs(x) > X || Math.abs(z) > Z);
  }
  // Find the start of the outside run (outside after inside).
  let start = out.findIndex((o, i) => o && !out[(i - 1 + N) % N]);
  if (start < 0) return { a0: 0, sweep: 2 * Math.PI };
  let len = 0;
  while (out[(start + len) % N] && len < N) len++;
  return { a0: (start / N) * 2 * Math.PI, sweep: (len / N) * 2 * Math.PI };
}

// Plan-view [x, z] points -> THREE.Shape (shape y = -z, see cushionPiece).
function planShape(points) {
  return new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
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
