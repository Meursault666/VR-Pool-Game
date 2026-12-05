// room.js
// -----------------------------------------------------------------------------
// The small room around the table: floor, four walls, ceiling, a rug, the
// hanging lamp and the fill lighting. The decoration (wall color, floor,
// rug pattern, lamp shade, posters, furniture...) is applied on top of these
// by js/room-decor.js (Phase 6).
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
    wall.name = 'wall';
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

// Billiard lamp over the table: the warm point light that lights the table,
// plus a shade. Returned unparented; its origin is on the floor under the
// table center. The shade style and color are decoration (js/room-decor.js
// swaps them with buildLampShade); the light never changes.
export const LAMP_SHADE_BOTTOM = SPEC.table.surfaceHeight + R.lampHeightAboveCloth;

export function buildLamp() {
  const lamp = new THREE.Group();
  lamp.name = 'lamp';
  // Warm, physically based falloff (decay 2), no shadows: the balls get blob
  // shadows instead (see balls.js).
  const light = new THREE.PointLight(0xffc98a, 3.2, 0, 2);
  light.position.y = LAMP_SHADE_BOTTOM - 0.05;
  lamp.add(light);
  return lamp;
}

const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });   // unlit = always bright
const cordMat = new THREE.MeshLambertMaterial({ color: 0x111111 });

// One shade style as a group of three merged meshes (shade, glow, cords):
//   'long'      classic long box shade (the Phase 1 lamp)
//   'domes'     three dome shades in a row
//   'lanterns'  two six-sided lanterns
// shadeMat: the (shared) material for the shade body, recolored by decor.
export function buildLampShade(style, shadeMat) {
  const g = new THREE.Group();
  g.name = `lamp-shade-${style}`;
  const y0 = LAMP_SHADE_BOTTOM;
  const shades = [];
  const glows = [];
  const cords = [];
  const cord = (x, z, fromY) => {
    const len = R.height - fromY;
    const c = new THREE.CylinderGeometry(0.004, 0.004, len, 6);
    c.translate(x, fromY + len / 2, z);
    cords.push(c);
  };
  const disc = (x, r, segs = 24) => glows.push(new THREE.CircleGeometry(r, segs).rotateX(Math.PI / 2).translate(x, y0 - 0.001, 0));

  if (style === 'domes') {
    for (const x of [-0.8, 0, 0.8]) {
      const h = 0.2;
      // Open-bottomed dome: a cone frustum plus a cap.
      shades.push(new THREE.CylinderGeometry(0.05, 0.22, h, 24, 1, true).translate(x, y0 + h / 2, 0));
      shades.push(new THREE.SphereGeometry(0.05, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y0 + h, 0));
      disc(x, 0.2);
      cord(x, 0, y0 + h + 0.05);
    }
  } else if (style === 'lanterns') {
    for (const x of [-0.55, 0.55]) {
      const h = 0.3;
      shades.push(new THREE.CylinderGeometry(0.12, 0.2, h, 6, 1, true).translate(x, y0 + h / 2, 0));
      shades.push(new THREE.CylinderGeometry(0.03, 0.12, 0.06, 6).translate(x, y0 + h + 0.03, 0));
      disc(x, 0.19, 6);
      cord(x, 0, y0 + h + 0.06);
    }
  } else {
    const h = 0.16;
    shades.push(new THREE.BoxGeometry(R.lampShadeLength, h, R.lampShadeWidth).translate(0, y0 + h / 2, 0));
    glows.push(new THREE.PlaneGeometry(R.lampShadeLength - 0.04, R.lampShadeWidth - 0.04)
      .rotateX(Math.PI / 2).translate(0, y0 - 0.001, 0));
    for (const side of [-1, 1]) cord(side * R.lampShadeLength * 0.35, 0, y0 + h);
  }
  const merge = (list) => mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)));
  const shade = new THREE.Mesh(merge(shades), shadeMat);
  g.add(shade, new THREE.Mesh(merge(glows), glowMat), new THREE.Mesh(merge(cords), cordMat));
  return g;
}
