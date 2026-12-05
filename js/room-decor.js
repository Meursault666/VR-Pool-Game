// room-decor.js
// -----------------------------------------------------------------------------
// The decorated room (Phase 6): applies the saved catalog choices
// (js/room-save.js) to the room, and builds the decoration that hangs in
// fixed slots:
//
//   far wall (-z)    chalkboard (left) · scoreboard (middle, scoreboard.js)
//                    · neon sign over the jukebox (right)
//   left wall (-x)   two posters
//   near wall (+z)   three photo frames, armchair in each corner, side table
//   right wall (+x)  two photo frames
//   corners          plant (far left), jukebox (far right)
//
// Slots only: nothing is dragged around. Every option's meshes are built
// the first time it's picked and then just shown / hidden; colors change
// on shared materials. Nothing is allocated per frame.
//
// Photos: each frame has its own texture (from js/photos.js, stored on
// this device only), cover-cropped to the frame by its UVs, mipmapped, and
// disposed when replaced. Empty frames share one placeholder texture.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPEC } from './spec.js';
import { option } from './room-save.js';
import { buildLampShade } from './room.js';
import { feltTexture, floorTexture, wallTexture, rugTexture, canvasTexture } from './textures.js';
import {
  rugVariantTexture, checkerFloorTexture, posterTexture, drawNeon, photoPlaceholderTexture,
  jukeboxTexture, drawChalkboard,
} from './decor-textures.js';
import { loadAllPhotos, blobToImage } from './photos.js';

const R = SPEC.room;
const L2 = R.length / 2;
const W2 = R.width / 2;
const WALL_GAP = 0.012;          // things hung on a wall sit this far off it

// The photo frames: id, where, size (inner photo area, m).
export const FRAMES = [
  { id: 'f0', name: 'Near wall, middle', wall: 'near', pos: 0, y: 1.55, w: 0.72, h: 0.52 },
  { id: 'f1', name: 'Near wall, left', wall: 'near', pos: 1.15, y: 1.55, w: 0.42, h: 0.56 },
  { id: 'f2', name: 'Near wall, right', wall: 'near', pos: -1.15, y: 1.55, w: 0.42, h: 0.56 },
  { id: 'f3', name: 'Right wall, far', wall: 'right', pos: -0.55, y: 1.55, w: 0.56, h: 0.42 },
  { id: 'f4', name: 'Right wall, near', wall: 'right', pos: 0.55, y: 1.55, w: 0.42, h: 0.56 },
];
// ("left/right" on the near wall as seen when facing it.)

// Put an object flat on a wall, facing into the room.
//   far: z = -W2, faces +z      near: z = +W2, faces -z
//   left: x = -L2, faces +x     right: x = +L2, faces -x
// pos runs along the wall (x for far/near, z for left/right).
function hang(obj, wall, pos, y, off = WALL_GAP) {
  if (wall === 'far') { obj.position.set(pos, y, -W2 + off); obj.rotation.y = 0; }
  if (wall === 'near') { obj.position.set(pos, y, W2 - off); obj.rotation.y = Math.PI; }
  if (wall === 'left') { obj.position.set(-L2 + off, y, pos); obj.rotation.y = Math.PI / 2; }
  if (wall === 'right') { obj.position.set(L2 - off, y, pos); obj.rotation.y = -Math.PI / 2; }
  return obj;
}

// A picture-frame border (four boxes merged), centered, in the XY plane.
function frameGeometry(w, h, border, depth) {
  const parts = [
    new THREE.BoxGeometry(w + 2 * border, border, depth).translate(0, h / 2 + border / 2, 0),
    new THREE.BoxGeometry(w + 2 * border, border, depth).translate(0, -h / 2 - border / 2, 0),
    new THREE.BoxGeometry(border, h, depth).translate(-w / 2 - border / 2, 0, 0),
    new THREE.BoxGeometry(border, h, depth).translate(w / 2 + border / 2, 0, 0),
  ];
  return mergeGeometries(parts);
}

const mergeAll = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

// Cover-crop: show the middle of the image at the frame's aspect, no stretch.
function setCoverUV(geo, imgAspect, frameAspect) {
  let su = 1;
  let sv = 1;
  if (imgAspect > frameAspect) su = frameAspect / imgAspect; else sv = imgAspect / frameAspect;
  const uv = geo.attributes.uv;
  // PlaneGeometry vertex order: (0,1) (1,1) (0,0) (1,0)
  const base = [[0, 1], [1, 1], [0, 0], [1, 0]];
  for (let i = 0; i < 4; i++) {
    uv.setXY(i, 0.5 + (base[i][0] - 0.5) * su, 0.5 + (base[i][1] - 0.5) * sv);
  }
  uv.needsUpdate = true;
}

export function createRoomDecor({ scene, room, rug, lamp, table, roomSave, settings, renderer }) {
  const group = new THREE.Group();
  group.name = 'decor';
  scene.add(group);

  const lambert = (color) => new THREE.MeshLambertMaterial({ color });
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // --- Room surfaces -------------------------------------------------------------------
  const floor = room.getObjectByName('floor');
  const wallMesh = room.getObjectByName('wall');
  const wallMat = wallMesh.material;
  const cloth = table.surface.getObjectByName('cloth');
  const cushions = table.surface.getObjectByName('cushions');

  // Textures are drawn the first time an option is picked and kept, so
  // cycling back through options in decorate mode is instant. The room's
  // original textures are dropped once replaced.
  const texCache = new Map();
  function cached(key, make) {
    if (!texCache.has(key)) texCache.set(key, make());
    return texCache.get(key);
  }
  function swapMap(mat, tex) {
    const old = mat.map;
    if (old === tex) return;
    mat.map = tex;
    mat.needsUpdate = true;
    if (old && ![...texCache.values()].includes(old)) old.dispose();
  }

  function applyWall() {
    const o = option('wall', roomSave.decor.wall);
    swapMap(wallMat, cached(`wall:${o.id}`, () => wallTexture(o.color)));
  }

  function applyFloor() {
    const o = option('floor', roomSave.decor.floor);
    swapMap(floor.material, cached(`floor:${o.id}`, () => {
      if (o.checker) {
        const tex = checkerFloorTexture(o.checker);
        tex.repeat.set(R.length / 2.4, R.width / 2.4);   // 30 cm tiles
        return tex;
      }
      const plankWidth = 0.13;
      const planksPerTile = 8;
      const tex = floorTexture(planksPerTile, o);
      tex.repeat.set(R.length / 1.6, R.width / (plankWidth * planksPerTile));
      return tex;
    }));
  }

  function applyCloth() {
    const o = option('cloth', roomSave.decor.cloth);
    swapMap(cloth.material, cached(`cloth:${o.id}`, () => {
      const tex = feltTexture(o.color);
      tex.repeat.set(2, 2);
      return tex;
    }));
    cushions.material.color.set(o.cushion);
  }

  function applyRug() {
    const id = roomSave.decor.rug;
    rug.visible = id !== 'none';
    if (id === 'none') return;
    swapMap(rug.material, cached(`rug:${id}`, () => (id === 'persian' ? rugTexture() : rugVariantTexture(id))));
  }

  // --- Lamp shade ------------------------------------------------------------------------
  const shadeMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide });
  const shades = {};
  function applyLamp() {
    const style = option('lampStyle', roomSave.decor.lampStyle).id;
    if (!shades[style]) { shades[style] = buildLampShade(style, shadeMat); lamp.add(shades[style]); }
    for (const [k, g] of Object.entries(shades)) g.visible = k === style;
    const c = option('lampColor', roomSave.decor.lampColor);
    shadeMat.color.set(c.color);
    shadeMat.metalness = c.metal ? 0.85 : 0.3;
    shadeMat.roughness = c.metal ? 0.3 : 0.45;
  }

  // --- Posters (left wall) ------------------------------------------------------------------
  const posterTex = {};
  const posterFrameMat = lambert(0x1a1410);
  const posters = ['posterL', 'posterR'].map((slotId, i) => {
    const pw = 0.5;
    const ph = 0.7;
    const g = new THREE.Group();
    const frame = new THREE.Mesh(frameGeometry(pw, ph, 0.025, 0.025), posterFrameMat);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshLambertMaterial());
    face.position.z = -0.004;
    g.add(frame, face);
    // From the spawn point, the left wall runs from the far wall (z < 0) to
    // the near wall: "left" poster is the far one.
    hang(g, 'left', i === 0 ? -0.62 : 0.62, 1.5, 0.02);
    group.add(g);
    return { slotId, g, face };
  });
  function applyPosters() {
    for (const p of posters) {
      const art = roomSave.decor[p.slotId];
      p.g.visible = art !== 'none';
      if (art === 'none') continue;
      if (!posterTex[art]) posterTex[art] = posterTexture(art);
      p.face.material.map = posterTex[art];
      p.face.material.needsUpdate = true;
    }
  }

  // --- Neon sign (far wall, right) ----------------------------------------------------------
  const neonTex = canvasTexture(1024, 256, () => {});
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.25),
    new THREE.MeshBasicMaterial({ map: neonTex, transparent: true, depthWrite: false, toneMapped: false }));
  hang(neon, 'far', 1.45, 1.95, 0.02);
  group.add(neon);
  function applyNeon() {
    const o = option('neon', roomSave.decor.neon);
    drawNeon(neonTex, roomSave.neonText, o.color, !!o.off);
  }

  // --- Chalkboard (far wall, left) ----------------------------------------------------------
  const CW = 1024;
  const CH = 768;
  const chalkCanvas = document.createElement('canvas');
  chalkCanvas.width = CW;
  chalkCanvas.height = CH;
  const chalkCtx = chalkCanvas.getContext('2d');
  const chalkTex = new THREE.CanvasTexture(chalkCanvas);
  chalkTex.colorSpace = THREE.SRGBColorSpace;
  chalkTex.anisotropy = maxAniso;
  {
    const bw = 1.0;
    const bh = bw * CH / CW;
    const g = new THREE.Group();
    const wood = lambert(0x4a2e1c);
    const frame = new THREE.Mesh(mergeAll([
      frameGeometry(bw, bh, 0.045, 0.035),
      // chalk tray
      new THREE.BoxGeometry(bw + 0.09, 0.025, 0.07).translate(0, -bh / 2 - 0.045, 0.03),
    ]), wood);
    // A little self-light so the chalk reads from across the room (the
    // board is outside the lamp's pool of light).
    const face = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshLambertMaterial({
      map: chalkTex, emissive: 0xffffff, emissiveMap: chalkTex, emissiveIntensity: 0.45,
    }));
    face.position.z = -0.005;
    // a stick of chalk and an eraser on the tray
    const bits = new THREE.Mesh(mergeAll([
      new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8).rotateZ(Math.PI / 2).translate(-0.3, -bh / 2 - 0.026, 0.04),
    ]), lambert(0xf2efe6));
    const eraser = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.045).translate(0.32, -bh / 2 - 0.018, 0.035),
      lambert(0x6b4a2c));
    g.add(frame, face, bits, eraser);
    hang(g, 'far', -1.5, 1.5, 0.02);
    group.add(g);
  }
  let chalkKey = '';
  function updateChalkboard() {
    const names = settings.players.map((p, i) => p.name || `Player ${i + 1}`);
    const t = roomSave.tally;
    const key = JSON.stringify([names, t.wins, t.last]);
    if (key === chalkKey) return;
    chalkKey = key;
    drawChalkboard(chalkCtx, CW, CH, { names, wins: t.wins, last: t.last });
    chalkTex.needsUpdate = true;
  }

  // --- Photo frames -------------------------------------------------------------------------
  const frameMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0 });
  const placeholder = photoPlaceholderTexture();
  placeholder.anisotropy = maxAniso;
  // All five borders are one mesh and all five mats another (two draw
  // calls); each photo is its own mesh (its own texture).
  const borderGeos = [];
  const matGeos = [];
  const place = new THREE.Object3D();
  const frames = FRAMES.map((f) => {
    hang(place, f.wall, f.pos, f.y, 0.02);
    place.updateMatrix();
    borderGeos.push(frameGeometry(f.w + 0.06, f.h + 0.06, 0.04, 0.03).applyMatrix4(place.matrix));
    // A pale mat between the photo and the frame.
    matGeos.push(new THREE.PlaneGeometry(f.w + 0.06, f.h + 0.06).translate(0, 0, -0.012).applyMatrix4(place.matrix));
    const geo = new THREE.PlaneGeometry(f.w, f.h);
    const photo = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: placeholder }));
    hang(photo, f.wall, f.pos, f.y, 0.02 - 0.008);    // just in front of the mat
    setCoverUV(geo, 1, f.w / f.h);
    group.add(photo);
    return { ...f, photo, geo, tex: null };
  });
  group.add(new THREE.Mesh(mergeAll(borderGeos), frameMat), new THREE.Mesh(mergeAll(matGeos), lambert(0xeee6d4)));

  function applyFrames() {
    const o = option('frames', roomSave.decor.frames);
    frameMat.color.set(o.color);
    frameMat.metalness = o.metal ? 0.8 : 0;
    frameMat.roughness = o.metal ? 0.35 : 0.55;
  }

  // Show a stored photo (record from js/photos.js) in a frame, or null to
  // empty it. The old texture is disposed.
  async function setPhoto(frameId, rec) {
    const f = frames.find((x) => x.id === frameId);
    if (!f) return;
    let tex = null;
    let aspect = 1;
    if (rec && rec.blob) {
      const img = await blobToImage(rec.blob);
      tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.needsUpdate = true;
      aspect = img.naturalWidth / img.naturalHeight;
    }
    if (f.tex) f.tex.dispose();
    f.tex = tex;
    f.photo.material.map = tex || placeholder;
    f.photo.material.needsUpdate = true;
    setCoverUV(f.geo, tex ? aspect : 1, f.w / f.h);
  }

  async function loadPhotos() {
    let all = {};
    try { all = await loadAllPhotos(); } catch (e) { console.warn('Photos not loaded:', e); return; }
    for (const f of frames) {
      if (all[f.id]) {
        try { await setPhoto(f.id, all[f.id]); } catch (e) { console.warn(`Photo ${f.id} unreadable:`, e); }
      }
    }
  }

  // --- Furniture ------------------------------------------------------------------------------
  const facing = (obj, x, z) => { obj.position.set(x, 0, z); obj.rotation.y = Math.atan2(-x, -z); return obj; };

  // Armchairs (one in each near corner), sharing one upholstery material.
  const upholstery = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
  const darkWood = lambert(0x2a1a10);
  const chairs = new THREE.Group();
  {
    const body = mergeAll([
      new THREE.BoxGeometry(0.6, 0.16, 0.6).translate(0, 0.36, 0.02),          // seat cushion
      new THREE.BoxGeometry(0.78, 0.2, 0.72).translate(0, 0.2, 0),             // base
      new THREE.BoxGeometry(0.78, 0.62, 0.16).translate(0, 0.6, -0.28),        // back
      new THREE.BoxGeometry(0.11, 0.3, 0.66).translate(-0.335, 0.45, 0.02),    // arms
      new THREE.BoxGeometry(0.11, 0.3, 0.66).translate(0.335, 0.45, 0.02),
    ]);
    const legs = mergeAll([-1, 1].flatMap((sx) => [-1, 1].map((sz) =>
      new THREE.CylinderGeometry(0.025, 0.02, 0.1, 8).translate(sx * 0.33, 0.05, sz * 0.3))));
    for (const x of [-1.8, 1.8]) {
      const c = new THREE.Group();
      c.add(new THREE.Mesh(body, upholstery), new THREE.Mesh(legs, darkWood));
      chairs.add(facing(c, x, 1.32));
    }
  }
  group.add(chairs);
  function applySeating() {
    const o = option('seating', roomSave.decor.seating);
    chairs.visible = o.id !== 'none';
    if (o.color) upholstery.color.set(o.color);
  }

  // Side table next to the left armchair (seen facing the table from spawn).
  const tableMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0 });
  const sideTable = new THREE.Mesh(mergeAll([
    new THREE.CylinderGeometry(0.22, 0.22, 0.03, 28).translate(0, 0.56, 0),
    new THREE.CylinderGeometry(0.03, 0.035, 0.52, 10).translate(0, 0.29, 0),
    new THREE.CylinderGeometry(0.16, 0.18, 0.03, 24).translate(0, 0.015, 0),
  ]), tableMat);
  sideTable.position.set(-1.22, 0, 1.5);
  group.add(sideTable);
  function applySideTable() {
    const o = option('sideTable', roomSave.decor.sideTable);
    sideTable.visible = o.id !== 'none';
    if (o.color) tableMat.color.set(o.color);
    placeRadio();
  }

  // Plant (far left corner): pot + one of three leaf shapes.
  const plant = new THREE.Group();
  plant.position.set(-1.95, 0, -1.45);
  const pot = new THREE.Mesh(mergeAll([
    new THREE.CylinderGeometry(0.17, 0.13, 0.32, 20).translate(0, 0.16, 0),
    new THREE.CylinderGeometry(0.185, 0.185, 0.04, 20).translate(0, 0.32, 0),
  ]), lambert(0x9a4a2a));
  plant.add(pot);
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x3f7a35, side: THREE.DoubleSide });
  const plantKinds = {};
  function buildPlant(kind) {
    const parts = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const add = (geo, pos, rot, scale) => {
      q.setFromEuler(e.set(rot[0], rot[1], rot[2], 'YXZ'));   // tilt, then turn
      m.compose(p.set(...pos), q, s.set(...scale));
      parts.push(geo.clone().applyMatrix4(m));
    };
    if (kind === 'snake') {
      const blade = new THREE.ConeGeometry(0.035, 0.7, 4).translate(0, 0.35, 0);
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4;
        const r = 0.03 + (i % 3) * 0.035;
        add(blade, [Math.cos(a) * r, 0.32, Math.sin(a) * r], [Math.sin(a) * 0.12, a, Math.cos(a) * 0.12],
          [1, 0.75 + (i % 4) * 0.12, 0.35]);
      }
    } else if (kind === 'palm') {
      parts.push(new THREE.CylinderGeometry(0.02, 0.03, 0.55, 8).translate(0, 0.6, 0));
      const frond = new THREE.SphereGeometry(1, 10, 4).scale(0.06, 0.012, 0.3).translate(0, 0, 0.27);
      for (let i = 0; i < 8; i++) add(frond, [0, 0.88, 0], [0.35 + (i % 2) * 0.25, i * 0.785, 0], [1, 1, 1]);
    } else {          // fern
      const frond = new THREE.SphereGeometry(1, 10, 4).scale(0.05, 0.01, 0.26).translate(0, 0, 0.24);
      // inner ring stands up, outer ring arches out
      for (let i = 0; i < 16; i++) {
        add(frond, [0, 0.36, 0], [i < 8 ? -0.75 : -0.2, i * 0.785 + (i < 8 ? 0 : 0.39), 0], [1, 1, 1]);
      }
    }
    const mesh = new THREE.Mesh(mergeAll(parts), leafMat);
    plant.add(mesh);
    return mesh;
  }
  group.add(plant);
  function applyPlant() {
    const kind = roomSave.decor.plant;
    plant.visible = kind !== 'none';
    if (kind === 'none') return;
    if (!plantKinds[kind]) plantKinds[kind] = buildPlant(kind);
    for (const [k, mesh] of Object.entries(plantKinds)) mesh.visible = k === kind;
    leafMat.color.set(kind === 'snake' ? 0x4f7a3a : kind === 'palm' ? 0x4a8a3a : 0x3f7a35);
  }

  // Jukebox (far right corner) or a radio on the side table.
  const music = {};
  function buildJukebox() {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a2a14, roughness: 0.35, metalness: 0.1 });
    const body = new THREE.Mesh(mergeAll([
      new THREE.BoxGeometry(0.62, 1.05, 0.42).translate(0, 0.525, 0),
      // half-cylinder top, axis front-to-back, curved side up
      new THREE.CylinderGeometry(0.31, 0.31, 0.42, 24, 1, false, Math.PI / 2, Math.PI)
        .rotateX(Math.PI / 2).translate(0, 1.05, 0),
    ]), wood);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.0),
      new THREE.MeshBasicMaterial({ map: jukeboxTexture(), toneMapped: false }));
    front.position.set(0, 0.62, 0.211);
    g.add(body, front);
    g.position.set(1.83, 0, -1.47);
    g.rotation.y = -0.5;
    group.add(g);
    return g;
  }
  function buildRadio() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.19, 0.13).translate(0, 0.095, 0),
      new THREE.MeshStandardMaterial({ color: 0x6b3a1e, roughness: 0.4 }));
    const grille = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.13), lambert(0xc9b48a));
    grille.position.set(-0.05, 0.095, 0.066);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.035, 20), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
    dial.position.set(0.085, 0.11, 0.066);
    g.add(body, grille, dial);
    group.add(g);
    return g;
  }
  function placeRadio() {
    if (!music.radio) return;
    const onTable = sideTable.visible;
    music.radio.position.set(-1.22, onTable ? 0.575 : 0, 1.5);
    music.radio.rotation.y = Math.PI - 0.4;   // face into the room
  }
  function applyMusic() {
    const id = roomSave.decor.music;
    if (id === 'jukebox' && !music.jukebox) music.jukebox = buildJukebox();
    if (id === 'radio' && !music.radio) { music.radio = buildRadio(); placeRadio(); }
    for (const [k, g] of Object.entries(music)) g.visible = k === id;
  }

  // --- apply ---------------------------------------------------------------------------------
  const APPLY = {
    wall: applyWall, floor: applyFloor, cloth: applyCloth, rug: applyRug,
    posterL: applyPosters, posterR: applyPosters, neon: applyNeon, neonText: applyNeon,
    lampStyle: applyLamp, lampColor: applyLamp, seating: applySeating, sideTable: applySideTable,
    plant: applyPlant, music: applyMusic, frames: applyFrames, tally: updateChalkboard,
  };
  function applyAll() {
    for (const fn of new Set(Object.values(APPLY))) fn();
  }
  applyAll();
  roomSave.onChange((what) => {
    if (what === 'all') applyAll();
    else if (APPLY[what]) APPLY[what]();
  });
  settings.onChange(updateChalkboard);     // names follow the player slots
  loadPhotos();

  return {
    group,
    setPhoto,
    frames: FRAMES,
    chalkCanvas,
  };
}
