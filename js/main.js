// main.js
// -----------------------------------------------------------------------------
// Entry point: renderer, scene graph, render loop, and switching between flat
// (desktop) mode and VR mode.
//
// Scene graph:
//   scene
//    ├─ room                    floor, walls, ceiling, fill light   (room.js)
//    ├─ tableAnchor             table x/z + yaw, moved in placement mode
//    │   ├─ rug, lamp           follow the table around the room    (room.js)
//    │   └─ tableLift           table height offset (placement mode)
//    │       └─ table root      the table itself                    (table.js)
//    │           └─ surface     cloth-local frame; balls live here  (balls.js)
//    └─ rig                     the player: position on the floor + yaw
//        ├─ camera              head (WebXR drives it in VR)
//        └─ controllers         (locomotion.js, cue-control.js, wrist-menu.js)
//
// Simulation: js/physics.js owns all ball state (pure, no Three.js).
// Each frame: world.advance(dt) runs fixed 480 Hz substeps, then balls.js
// draws the interpolated result.
//
// URL options (handy for testing on desktop):
//   ?cam=x,z,yaw,pitch   start the desktop camera somewhere else
//                        (yaw/pitch in degrees)
//   ?nopanel             start with the tuning panel collapsed
//   ?autobreak           break automatically one second after loading
//                        (quick physics check without aiming)
//   ?debughooks          expose internals (window.__pool) for
//                        test/desktop-smoke.html
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SPEC } from './spec.js';
import { buildRoom, buildRug, buildLamp } from './room.js';
import { buildTable } from './table.js';
import { createVRLocomotion, createDesktopControls } from './locomotion.js';
import { World, createTuning, CUE } from './physics.js';
import { createBallSet } from './balls.js';
import { createCueTuning } from './cue-math.js';
import { ShotLog, replayShot } from './shot-log.js';
import { createCueControl } from './cue-control.js';
import { createWristMenu } from './wrist-menu.js';
import { loadSettings } from './settings.js';
import { createDebugPanel } from './debug-panel.js';

// Build number, shown in the help panel and the VR wrist menu so it's easy
// to tell which version actually loaded. Keep in step with the ?v= numbers
// in index.html.
const BUILD = '3.1';
const buildEl = document.getElementById('build');
if (buildEl) buildEl.textContent = BUILD;

const params = new URLSearchParams(location.search);

// --- Renderer ------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');  // y = 0 is the real floor
document.body.appendChild(renderer.domElement);

// --- Scene -------------------------------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0806);

// A small generated environment map, used only for reflections on the balls
// and the varnished rails (not as scene lighting). Built once at startup.
const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();

buildRoom(scene);

const tableAnchor = new THREE.Group();
tableAnchor.name = 'table-anchor';
scene.add(tableAnchor);
tableAnchor.add(buildRug());
tableAnchor.add(buildLamp());

const tableLift = new THREE.Group();
tableLift.name = 'table-lift';
tableAnchor.add(tableLift);

const table = buildTable({ envMap });
tableLift.add(table.root);

// --- Physics + balls -----------------------------------------------------------------
const world = new World({ tuning: createTuning() });
const ballSet = createBallSet({ surface: table.surface, world, envMap });

function rerack() {
  world.rack();
  ballSet.reset();
}

// Temporary until Phase 4 ball-in-hand: after a scratch, put the cue ball
// back behind the head string once the shot is over.
world.on('shotEnd', () => {
  if (world.balls[CUE].active) return;
  setTimeout(() => {
    if (world.balls[CUE].active || !world.allAsleep()) return;
    world.placeCueBall();
    ballSet.reset();
  }, 700);
});

// --- Player rig + camera ----------------------------------------------------------
const rig = new THREE.Group();
rig.name = 'player-rig';
rig.position.set(0, 0, SPEC.player.spawnZ);
scene.add(rig);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.02, 30);
rig.add(camera);

// --- Controls ------------------------------------------------------------------------
const settings = loadSettings();
const cueTuning = createCueTuning();
let shotLog;
try { shotLog = new ShotLog(window.localStorage); } catch { shotLog = new ShotLog(null); }

const desktop = createDesktopControls({ dom: renderer.domElement, rig, camera, onRerack: rerack });
const vr = createVRLocomotion({
  renderer, rig, camera, tableAnchor, tableLift,
  tableFootprint: table.footprint, onRerack: rerack,
});
const cueControl = createCueControl({
  renderer, camera, surface: table.surface, world, desktop, vr, settings, cueTuning, shotLog,
});
vr.setStickFilter(cueControl.isStickBlocked);

// Wrist menu (VR): left thumbstick click opens it.
function applyStance() {
  if (renderer.xr.isPresenting) vr.setLift(settings.seated ? settings.seatedLift : 0);
}
const menu = createWristMenu({
  renderer,
  title: `VR Pool  ·  build ${BUILD}`,
  rows: [
    {
      label: () => `Cue: ${settings.cueMode === 'two' ? 'Two-handed' : 'One-handed'}`,
      action: () => cueControl.setCueMode(settings.cueMode === 'two' ? 'one' : 'two'),
    },
    {
      label: () => `Aim guide: ${settings.aimGuide ? 'On' : 'Off'}`,
      action: () => cueControl.setAimGuide(!settings.aimGuide),
    },
    {
      label: () => `Stance: ${settings.seated ? 'Seated' : 'Standing'}`,
      action: () => {
        // Switching to seated measures how high the head is right now
        // (so sit down first), then lifts the view to standing height.
        settings.seated = !settings.seated;
        if (settings.seated) settings.seatedLift = vr.measureSeatedLift();
        settings.save();
        applyStance();
      },
    },
    { label: () => 'Close', action: () => menu.close() },
  ],
});
cueControl.attachMenu(menu);

// Shot log replay (desktop debug panel).
function replayLastShot() {
  const rec = shotLog.last();
  if (!rec || !world.allAsleep()) return false;
  replayShot(world, rec);
  ballSet.reset();
  return true;
}
const debugPanel = createDebugPanel({
  world, renderer, cueTuning, onReplay: replayLastShot, getLastShot: () => shotLog.last(),
});
if (params.has('nopanel')) document.getElementById('debug-panel').classList.add('collapsed');

if (params.has('cam')) {
  const [x, z, yawDeg, pitchDeg] = params.get('cam').split(',').map(Number);
  rig.position.set(x || 0, 0, z || 0);
  desktop.setYaw(THREE.MathUtils.degToRad(yawDeg || 0));
  if (Number.isFinite(pitchDeg)) desktop.setPitch(THREE.MathUtils.degToRad(pitchDeg));
}

// ?debughooks: expose internals for test/desktop-smoke.html (not used in play).
if (params.has('debughooks')) {
  const v = new THREE.Vector3();
  window.__pool = {
    world, cueControl, shotLog, settings, renderer, camera,
    // Physics (x, y) on the cloth -> page pixel coordinates.
    toScreen(x, y) {
      v.set(x, SPEC.ball.radius, -y);
      table.surface.localToWorld(v).project(camera);
      const r = renderer.domElement.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    },
  };
}

if (params.has('autobreak')) {
  setTimeout(() => {
    const cue = world.balls[CUE];
    const apex = world.balls[1];
    world.strike({ dirX: apex.x - cue.x, dirY: apex.y - cue.y, speed: 8 });
    // ?autobreak=settle: skip straight to the end of the break.
    if (params.get('autobreak') === 'settle') world.runUntilStopped();
  }, 1000);
}

// --- Flat <-> VR switching ------------------------------------------------------------
// Entering VR: keep the player where they stood and facing the same way.
// Leaving VR: drop the desktop camera where the headset was, facing the same way.
const _v = new THREE.Vector3();
renderer.xr.addEventListener('sessionstart', () => {
  rig.rotation.y = desktop.getYaw();
  document.body.classList.add('in-vr');
  vr.setLift(settings.seated ? settings.seatedLift : 0);   // seated / standing
});
renderer.xr.addEventListener('sessionend', () => {
  camera.getWorldPosition(_v);
  rig.position.set(_v.x, 0, _v.z);
  camera.getWorldDirection(_v);
  desktop.setYaw(Math.atan2(-_v.x, -_v.z));
  document.body.classList.remove('in-vr');
});

document.body.appendChild(VRButton.createButton(renderer));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Render loop ----------------------------------------------------------------------
// setAnimationLoop (not requestAnimationFrame) so WebXR drives the timing
// at the headset's refresh rate (72 Hz by default on Quest 3).
const timer = new THREE.Timer();
timer.connect(document);   // pauses cleanly while the tab is hidden
renderer.setAnimationLoop(frameStep);
function frameStep(time) {
  // Clamp dt so a hitch (or a headset taken off and put back) can't
  // fast-forward the simulation.
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);

  if (renderer.xr.isPresenting) {
    vr.update(dt);
    menu.update();
  } else {
    desktop.update(dt);
  }

  const alpha = world.advance(dt);
  ballSet.sync(alpha, dt);
  // Cue after the balls: it needs this frame's head/hand poses and ball
  // positions. Time in seconds for stroke-speed tracking.
  cueControl.update(time / 1000, dt);

  renderer.render(scene, camera);
  if (!renderer.xr.isPresenting) debugPanel.update(dt);
}

// ?debughooks: let a test stop the real loop and step frames itself
// (deterministic, independent of how fast the machine renders).
if (window.__pool) {
  window.__pool.manualFrames = () => renderer.setAnimationLoop(null);
  window.__pool.tick = (timeMs) => frameStep(timeMs);
}
