// vignette.js
// -----------------------------------------------------------------------------
// Comfort vignette ("tunnel vision"): darkens the edges of the view while
// the player moves or turns with the thumbsticks, which reduces motion
// sickness for many people. Off when standing still or teleporting.
//
// A head-locked plane just in front of the eyes with a radial gradient:
// clear in the middle, black at the edges. Its opacity follows the
// per-player strength (js/settings.js, 0 = off) times how much the sticks
// are moving you, with a short fade in and out. VR only.
// -----------------------------------------------------------------------------

import * as THREE from 'three';

const DIST = 0.1;              // m in front of the eyes (camera near = 0.02)
const HALF = 0.3;              // plane half-size: covers ~72 degrees each way
// Gradient radii as tan(angle off center) * DIST / HALF:
//   clear inside ~28 degrees, fully dark beyond ~52 degrees.
const INNER = Math.tan(THREE.MathUtils.degToRad(28)) * DIST / HALF;
const OUTER = Math.tan(THREE.MathUtils.degToRad(52)) * DIST / HALF;
const FADE_IN = 8;             // 1/s
const FADE_OUT = 4;

export function createVignette({ camera }) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, INNER * size / 2, size / 2, size / 2, OUTER * size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, opacity: 0,
      depthTest: false, depthWrite: false,
    }),
  );
  mesh.position.z = -DIST;
  mesh.renderOrder = 1000;      // drawn last, over everything
  mesh.frustumCulled = false;
  mesh.visible = false;
  camera.add(mesh);

  let level = 0;
  // motion: 0..1 how hard the sticks are moving/turning the player this
  // frame; strength: the player's setting (0 = off).
  function update(dt, motion, strength, active = true) {
    const target = active ? Math.min(1, motion) * strength : 0;
    const rate = target > level ? FADE_IN : FADE_OUT;
    level += (target - level) * Math.min(1, rate * dt);
    if (level < 0.01 && target === 0) level = 0;
    mesh.material.opacity = level * 0.95;
    mesh.visible = level > 0;
  }

  return { update };
}
