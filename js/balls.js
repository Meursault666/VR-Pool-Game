// balls.js
// -----------------------------------------------------------------------------
// The 16 ball MESHES: draws whatever js/physics.js says. No physics here.
//
// Each frame, sync() copies physics positions into the meshes, using the
// interpolation factor from world.advance() so motion stays smooth even
// though physics runs at 480 Hz and the headset at 72 Hz.
//
// Physics -> Three.js mapping (inside the table surface group, cloth y = 0):
//   position  (x, y)          -> (x, R, -y)
//   spin      (wx, wy, wz)    -> (wx, wz, -wy)
//
// Pocketed balls play a short drop animation into the pocket and then hide.
// Blob shadows are one InstancedMesh (one draw call for all 16).
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { SPEC } from './spec.js';
import { BALL_COUNT } from './physics.js';
import { numberedBallTexture, cueBallTexture, blobShadowTexture } from './textures.js';

const R = SPEC.ball.radius;
const DROP_TIME = 0.35;        // seconds for a pocketed ball to sink out of sight
const DROP_DEPTH = 0.09;       // how far below the cloth it sinks before hiding

export function createBallSet({ surface, world, envMap = null }) {
  const geometry = new THREE.SphereGeometry(R, 32, 16);
  const meshes = [];
  for (let id = 0; id < BALL_COUNT; id++) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
      map: id === 0 ? cueBallTexture() : numberedBallTexture(id),
      roughness: 0.18,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMap,
      envMapIntensity: 0.5,
    }));
    mesh.name = `ball-${id}`;
    // Random-but-fixed starting orientation so the numbers don't all face
    // the same way in the rack.
    mesh.rotation.set(id * 1.7, id * 2.3, id * 0.9);
    surface.add(mesh);
    meshes.push(mesh);
  }

  // Blob shadows (the lamp is overhead, so straight down under each ball).
  const shadowGeo = new THREE.PlaneGeometry(R * 2.6, R * 2.6).rotateX(-Math.PI / 2);
  const shadows = new THREE.InstancedMesh(shadowGeo, new THREE.MeshBasicMaterial({
    map: blobShadowTexture(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }), BALL_COUNT);
  shadows.frustumCulled = false;   // instances move all over the table
  surface.add(shadows);

  // Per-ball drop animation state.
  const drops = new Array(BALL_COUNT).fill(null);

  const pos = { x: 0, y: 0 };
  const omega = new THREE.Vector3();
  const dq = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  function sync(alpha, dt) {
    const balls = world.getBalls();
    for (let id = 0; id < BALL_COUNT; id++) {
      const b = balls[id];
      const mesh = meshes[id];

      if (b.active) {
        drops[id] = null;
        mesh.visible = true;
        world.getRenderPosition(b, alpha, pos);
        mesh.position.set(pos.x, R, -pos.y);
        // Integrate the spin for the visual orientation.
        omega.set(b.wx, b.wz, -b.wy);
        const w = omega.length();
        if (w > 1e-6) {
          dq.setFromAxisAngle(omega.multiplyScalar(1 / w), w * dt);
          mesh.quaternion.premultiply(dq);
        }
        m.makeTranslation(pos.x, 0.0005, -pos.y);
        shadows.setMatrixAt(id, m);
        continue;
      }

      // Off the table: animate a drop into the pocket once, then hide.
      if (b.state === 'pocketed' && mesh.visible) {
        if (!drops[id]) {
          const p = world.geo.pockets[b.pocketId];
          drops[id] = {
            t: 0,
            fromX: mesh.position.x, fromZ: mesh.position.z,
            toX: p.x, toZ: -p.y,
          };
        }
        const d = drops[id];
        d.t += dt / DROP_TIME;
        const t = Math.min(d.t, 1);
        const ease = 1 - (1 - t) * (1 - t);
        mesh.position.x = d.fromX + (d.toX - d.fromX) * ease;
        mesh.position.z = d.fromZ + (d.toZ - d.fromZ) * ease;
        mesh.position.y = R - (R + DROP_DEPTH) * t * t;
        if (t >= 1) mesh.visible = false;
      } else if (b.state !== 'pocketed') {
        mesh.visible = false;
      }
      shadows.setMatrixAt(id, hidden);
    }
    shadows.instanceMatrix.needsUpdate = true;
  }

  // Call after world.rack() / placeCueBall() so drop animations are cleared.
  function reset() {
    for (let id = 0; id < BALL_COUNT; id++) drops[id] = null;
    sync(0, 0);
  }

  return { meshes, sync, reset, cueMesh: meshes[0] };
}
