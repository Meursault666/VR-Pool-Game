// room.js
// -----------------------------------------------------------------------------
// The small room around the table: floor, four walls, ceiling, a rug, the
// hanging lamp and the fill lighting. No decoration yet (later phase).
//
// Coordinates: room centered on the world origin, floor at y = 0.
// X runs along the room's long side (SPEC.room.length), Z along the short one.
//
// The rug and lamp belong with the table, not the room: when a player drags
// the table somewhere else in placement mode, the rug stays under it and the
// lamp stays over it. So buildRug() and buildLamp() return objects that
// main.js parents to the table's anchor instead of adding them to the room.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPEC } from './spec.js';
import { floorTexture, wallTexture, rugTexture } from './textures.js';

const R = SPEC.room;

// Floor, walls, ceiling and ambient fill. Returns the group (already added).
export function buildRoom(scene) {
  const room = new THREE.Group();
  room.name = 'room';

  // --- Floor ---------------------------------------------------------------
  const plankWidth = 0.13;            // meters per plank (chosen)
  const planksPerTile = 8;
  const floorTex = floorTexture(planksPerTile);
  floorTex.repeat.set(R.length / 1.6, R.width / (plankWidth * planksPerTile));
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(R.length, R.width),
    new THREE.MeshLambertMaterial({ map: floorTex }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.name = 'floor';
  room.add(floor);

  // --- Walls -----------------------------------------------------------------
  // Four inward-facing planes sharing one material. The wall texture is
  // darker at its edges, which makes the room corners fall into shadow.
  const wallMat = new THREE.MeshLambertMaterial({ map: wallTexture() });
  const walls = [
    // [width, x, z, rotationY]
    [R.length, 0, -R.width / 2, 0],
    [R.length, 0, R.width / 2, Math.PI],
    [R.width, -R.length / 2, 0, Math.PI / 2],
    [R.width, R.length / 2, 0, -Math.PI / 2],
  ];
  for (const [w, x, z, ry] of walls) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, R.height), wallMat);
    wall.position.set(x, R.height / 2, z);
    wall.rotation.y = ry;
    room.add(wall);
  }

  // --- Ceiling -------------------------------------------------------------
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(R.length, R.width),
    new THREE.MeshLambertMaterial({ color: 0x3b2a20 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = R.height;
  room.add(ceiling);

  // --- Fill light ------------------------------------------------------------
  // Low warm sky / dark floor bounce. The lamp over the table does the real
  // lighting; this just keeps the walls from going pitch black.
  const hemi = new THREE.HemisphereLight(0xffd9b0, 0x2a1a10, 0.9);
  room.add(hemi);

  scene.add(room);
  return room;
}

// Rug that sits under the table. Returned unparented.
export function buildRug() {
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(R.rugLength, R.rugWidth),
    new THREE.MeshLambertMaterial({ map: rugTexture() }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.003;             // just above the floor to avoid z-fighting
  rug.name = 'rug';
  return rug;
}

// Classic long billiard lamp: dark green shade, glowing underside, two cords
// to the ceiling, and the warm point light that lights the table.
// Returned unparented; its origin is on the floor under the table center.
export function buildLamp() {
  const lamp = new THREE.Group();
  lamp.name = 'lamp';

  const shadeBottomY = SPEC.table.surfaceHeight + R.lampHeightAboveCloth;
  const shadeHeight = 0.16;

  // Shade body (one box, open look faked by the glowing panel below it).
  const shade = new THREE.Mesh(
    new THREE.BoxGeometry(R.lampShadeLength, shadeHeight, R.lampShadeWidth),
    new THREE.MeshStandardMaterial({ color: 0x173d2a, roughness: 0.4, metalness: 0.3 }),
  );
  shade.position.y = shadeBottomY + shadeHeight / 2;
  lamp.add(shade);

  // Glowing diffuser panel under the shade (unlit material = always bright).
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(R.lampShadeLength - 0.04, R.lampShadeWidth - 0.04),
    new THREE.MeshBasicMaterial({ color: 0xffe2b0 }),
  );
  glow.rotation.x = Math.PI / 2;      // face down
  glow.position.y = shadeBottomY - 0.001;
  lamp.add(glow);

  // Two hanging cords, merged into one mesh (one draw call).
  const cordLength = R.height - (shadeBottomY + shadeHeight);
  const cordGeos = [-1, 1].map((side) => {
    const g = new THREE.CylinderGeometry(0.004, 0.004, cordLength, 6);
    g.translate(side * R.lampShadeLength * 0.35, shadeBottomY + shadeHeight + cordLength / 2, 0);
    return g;
  });
  const cords = new THREE.Mesh(mergeGeometries(cordGeos),
    new THREE.MeshLambertMaterial({ color: 0x111111 }));
  lamp.add(cords);

  // The table light. Warm, physically based falloff (decay 2), no shadows:
  // the ball gets a blob shadow instead (see ball-test.js).
  const light = new THREE.PointLight(0xffc98a, 3.2, 0, 2);
  light.position.y = shadeBottomY - 0.05;
  lamp.add(light);

  return lamp;
}
