// main.js
// -----------------------------------------------------------------------------
// Entry point: renderer, scene graph, render loop, and switching between flat
// (desktop) mode and VR mode.
//
// Scene graph:
//   scene
//    ├─ room                    floor, walls, ceiling, fill light   (room.js)
//    ├─ decor                   posters, frames, chalkboard, neon,  (room-decor.js)
//    │                          furniture (it also recolors the room)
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
import { loadRoom, CATALOG, option } from './room-save.js';
import { createRoomDecor } from './room-decor.js';
import { createRoomPanel } from './room-panel.js';
import { buildTable } from './table.js';
import { createVRLocomotion, createDesktopControls } from './locomotion.js';
import { World, createTuning, CUE } from './physics.js';
import { createBallSet } from './balls.js';
import { createCueTuning } from './cue-math.js';
import { ShotLog, replayShot } from './shot-log.js';
import { createCueControl } from './cue-control.js';
import { createWristMenu } from './wrist-menu.js';
import { loadSettings, cycle, VIGNETTE_STEPS, TEXT_SCALES } from './settings.js';
import { createDebugPanel } from './debug-panel.js';
import { createBallInHand } from './ball-in-hand.js';
import { createVignette } from './vignette.js';
import { createPlayerPanel, vignetteName } from './player-panel.js';
import { createGame } from './game.js';
import { createGameUI } from './game-ui.js';
import { createVRUI } from './vr-ui.js';
import { createScoreboard } from './scoreboard.js';
import { createAiTuning } from './ai.js';
import { createAiPlayer } from './ai-player.js';
import { createSounds } from './sounds.js';

// Build number, shown in the help panel and the VR wrist menu so it's easy
// to tell which version actually loaded. Keep in step with the ?v= numbers
// in index.html.
const BUILD = '6.1';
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

const room = buildRoom(scene);

const tableAnchor = new THREE.Group();
tableAnchor.name = 'table-anchor';
scene.add(tableAnchor);
const rug = buildRug();
const lamp = buildLamp();
tableAnchor.add(rug);
tableAnchor.add(lamp);

const tableLift = new THREE.Group();
tableLift.name = 'table-lift';
tableAnchor.add(tableLift);

const table = buildTable({ envMap });
tableLift.add(table.root);

// --- Physics + balls -----------------------------------------------------------------
const world = new World({ tuning: createTuning() });
const ballSet = createBallSet({ surface: table.surface, world, envMap });

let ballInHand = null;    // created below, once the camera exists
let game = null;          // game flow (js/game.js), created below
let sounds = null;        // js/sounds.js, created below
// R / A / X re-rack: practice only (during a game it would wipe the rack;
// use the menu's New game instead).
function rerack() {
  if (game && !game.canRerack()) return;
  if (ballInHand) ballInHand.abort();
  world.rack();
  ballSet.reset();
  if (sounds) sounds.onRack();
}
// Ball in hand after a scratch / foul is decided by js/game.js.

// --- Player rig + camera ----------------------------------------------------------
const rig = new THREE.Group();
rig.name = 'player-rig';
rig.position.set(0, 0, SPEC.player.spawnZ);
scene.add(rig);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.02, 30);
rig.add(camera);

// --- Controls ------------------------------------------------------------------------
const settings = loadSettings();
// Room decoration + the chalkboard tally (Phase 6): a save object of its own.
const roomSave = loadRoom();
const decor = createRoomDecor({ scene, room, rug, lamp, table, roomSave, settings, renderer });
const cueTuning = createCueTuning();
const aiTuning = createAiTuning();      // live copy, edited by the desktop tuning panel
sounds = createSounds({ world, surface: table.surface, camera, renderer, settings, build: BUILD });
let shotLog;
try { shotLog = new ShotLog(window.localStorage); } catch { shotLog = new ShotLog(null); }

const desktop = createDesktopControls({ dom: renderer.domElement, rig, camera, onRerack: rerack });
const vr = createVRLocomotion({
  renderer, scene, rig, camera, tableAnchor, tableLift,
  tableFootprint: table.footprint, settings, onRerack: rerack,
});
const cueControl = createCueControl({
  renderer, camera, surface: table.surface, world, desktop, vr, settings, cueTuning, shotLog,
  onShot: (strike, info) => sounds.onShot(strike, info),
});
vr.setStickFilter(cueControl.isStickBlocked);
ballInHand = createBallInHand({
  renderer, camera, surface: table.surface, world, ballSet,
  onChange: (active) => {
    if (menu) menu.refresh();
    if (game) game.onBallInHand(active);
  },
  // Picking the cue ball up by hand (B, menus) is for practice only.
  canHandStart: () => !game || game.canMoveCueBall(),
});
cueControl.attachBallInHand(ballInHand);
const vignette = createVignette({ camera });

// --- Game flow: rules, turns, menus, scoreboard (Phase 4) ------------------------------
game = createGame({
  world, ballSet, ballInHand, settings, onRack: () => sounds.onRack(),
  // The chalkboard counts 2-player racks only; CPU games never touch it.
  onRackWon: ({ winner, vsAI }) => { if (!vsAI) roomSave.recordWin(winner); },
});
const scoreboard = createScoreboard();
scene.add(scoreboard.group);
const vrUi = createVRUI({ renderer, scene, camera, surface: table.surface, world, game, settings, onClick: () => sounds.click() });
createGameUI({ game, settings });
// The CPU opponent (Phase 5): thinks, places, calls and shoots on its turns.
const aiPlayer = createAiPlayer({ surface: table.surface, world, ballSet, game, aiTuning, shotLog });
// Desktop button clicks (game menus, player panel; not the tuning panel).
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t && t.closest && t.closest('button') && !t.closest('#debug-panel')) sounds.click();
});
const updateScoreboard = () => scoreboard.update(game.view());
game.onChange(updateScoreboard);
settings.onChange(updateScoreboard);
updateScoreboard();

// Seated / standing is per player (different people, different heights).
function applyStance() {
  const p = settings.player();
  if (renderer.xr.isPresenting) vr.setLift(p.seated ? p.seatedLift : 0);
}

// Wrist menu (VR): left thumbstick click opens it. Two pages: the main page
// and the current player's comfort/readability settings.
const P = () => settings.player();
const toggle = (field) => () => { P()[field] = !P()[field]; settings.changed(); };
const GUIDE_NAMES = { full: 'Full', short: 'Short', off: 'Off' };
// Decorate pages: each row shows a slot's current choice; pulling the
// trigger on it steps to the next option and the room changes right away
// (that's the preview). Photos are added on the 2D page (file picker).
const SLOT_NAMES = Object.fromEntries(CATALOG.map((s) => [s.id, s.name]));
const decorRow = (slotId) => ({
  label: () => `${SLOT_NAMES[slotId]}: ${option(slotId, roomSave.decor[slotId]).name}`,
  action: () => roomSave.cycle(slotId, 1),
});
const menu = createWristMenu({
  renderer,
  onClick: () => sounds.click(),
  getScale: () => P().textScale,
  title: (page) => (page === 'settings' ? `Settings: ${P().name}`
    : page.startsWith('decor') ? `Decorate (${page === 'decor' ? '1' : '2'}/2)` : `${P().name}  ·  build ${BUILD}`),
  pages: {
    main: [
      {
        label: () => (game.isMatch() || game.isPractice() ? 'New game / menu' : 'Game menu'),
        action: () => { game.openMenu(); menu.close(); },
      },
      {
        // During a game this follows the turn by itself; this is the override.
        label: () => `Player: ${P().name}  (switch)`,
        action: () => { settings.activePlayer = 1 - settings.activePlayer; settings.changed(); },
      },
      {
        label: () => `Cue: ${settings.cueMode === 'realistic' ? 'Realistic (experimental)' : 'Simple'}`,
        action: () => cueControl.setCueMode(settings.cueMode === 'realistic' ? 'simple' : 'realistic'),
      },
      {
        label: () => `Aim guide: ${GUIDE_NAMES[P().aimGuide]}`,
        action: () => cueControl.cycleAimGuide(),
      },
      {
        label: () => (ballInHand.isActive() ? (ballInHand.isCancelable() ? 'Cancel moving cue ball' : 'Placing cue ball…')
          : game.canMoveCueBall() ? 'Move cue ball' : 'Move cue ball (practice only)'),
        action: () => {
          if (ballInHand.isActive()) ballInHand.cancel();
          else if (ballInHand.start({ cancelable: true })) menu.close();
        },
      },
      {
        label: () => `Stance: ${P().seated ? 'Seated' : 'Standing'}`,
        action: () => {
          // Switching to seated measures how high the head is right now
          // (so sit down first), then lifts the view to standing height.
          const p = P();
          p.seated = !p.seated;
          if (p.seated) p.seatedLift = vr.measureSeatedLift();
          settings.changed();
        },
      },
      {
        label: () => `Sound: ${settings.sound ? 'On' : 'Off'}`,
        action: () => { settings.sound = !settings.sound; settings.changed(); },
      },
      { label: () => `${P().name}'s settings  ▸`, action: () => menu.showPage('settings') },
      { label: () => 'Room: decorate, photos  ▸', action: () => menu.showPage('decor') },
      { label: () => 'Close', action: () => menu.close() },
    ],
    decor: [
      ...['wall', 'floor', 'cloth', 'rug', 'lampStyle', 'lampColor', 'frames'].map(decorRow),
      { label: () => 'More: posters, neon, furniture  ▸', action: () => menu.showPage('decor2') },
      {
        // Adding photos needs the browser's file picker, which can't open
        // inside VR: leave VR and show the Room panel on the 2D page.
        label: () => 'Photos & chalkboard (leaves VR)',
        action: () => openRoomPanelOutsideVR('photos'),
      },
      { label: () => '◂  Back', action: () => menu.showPage('main') },
    ],
    decor2: [
      ...['posterL', 'posterR', 'neon'].map(decorRow),
      { label: () => `Neon text: ${roomSave.neonText}`, action: () => roomSave.cycleNeonText() },
      ...['seating', 'sideTable', 'plant', 'music'].map(decorRow),
      { label: () => '◂  Back', action: () => menu.showPage('decor') },
    ],
    settings: [
      {
        label: () => `Movement: ${P().move === 'teleport' ? 'Teleport' : 'Walk'}`,
        action: () => { P().move = cycle(['walk', 'teleport'], P().move); settings.changed(); },
      },
      {
        label: () => `Turning: ${P().turn === 'smooth' ? 'Smooth' : 'Snap'}`,
        action: () => { P().turn = cycle(['snap', 'smooth'], P().turn); settings.changed(); },
      },
      {
        label: () => `Comfort vignette: ${vignetteName(P().vignette)}`,
        action: () => { P().vignette = cycle(VIGNETTE_STEPS, P().vignette); settings.changed(); },
      },
      { label: () => `Guide lines: ${P().guideThick ? 'Thick' : 'Thin'}`, action: toggle('guideThick') },
      { label: () => `Guide colors: ${P().guideContrast ? 'High contrast' : 'Normal'}`, action: toggle('guideContrast') },
      {
        label: () => `Text size: ${P().textScale > 1 ? 'Large' : 'Normal'}`,
        action: () => { P().textScale = cycle(TEXT_SCALES, P().textScale); settings.changed(); },
      },
      { label: () => '◂  Back', action: () => menu.showPage('main') },
    ],
  },
});
// The cue sees the wrist menu and the game prompts as one "menu": the cue is
// put away while either is up, and a trigger goes to the wrist menu first,
// then to the game's VR panels / pocket picker.
vrUi.setWristOpen(() => menu.isOpen());
cueControl.attachMenu({
  isOpen: () => menu.isOpen() || game.isBlocking(),
  handleSelect: (c) => menu.handleSelect(c) || vrUi.handleSelect(c),
});
game.onChange(() => menu.refresh());
const roomPanel = createRoomPanel({ roomSave, decor, settings });
createPlayerPanel({ settings, onPlaceCueBall: () => ballInHand.toggle(), onRoom: () => roomPanel.toggle() });
roomSave.onChange(() => menu.refresh());
// From the VR wrist menu: end the VR session and open the Room panel on the
// 2D page (it is hidden while in VR). Enter VR again to go back in.
function openRoomPanelOutsideVR(tab) {
  menu.close();
  roomPanel.open();
  roomPanel.showTab(tab);
  const session = renderer.xr.getSession();
  if (session) session.end().catch(() => {});
}
settings.onChange(() => { menu.refresh(); applyStance(); });

// Shot log replay (desktop debug panel). Not during a game: the rules
// would count the replay as a real shot.
function replayLastShot() {
  const rec = shotLog.last();
  if (!rec || !world.allAsleep() || game.isMatch()) return false;
  ballInHand.abort();
  replayShot(world, rec);
  ballSet.reset();
  return true;
}
const debugPanel = createDebugPanel({
  world, renderer, cueTuning, aiTuning, onReplay: replayLastShot, getLastShot: () => shotLog.last(),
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
    world, cueControl, shotLog, settings, renderer, camera, cueTuning, game, vrUi, aiPlayer, aiTuning, sounds,
    roomSave, decor, roomPanel, menu,
    get ballInHand() { return ballInHand; },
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
  game.startPractice();       // free table, so the rules don't get involved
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
  applyStance();   // seated / standing for the current player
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
  // The CPU's turn: a few ms of thinking per frame, then its cue animation.
  aiPlayer.update(dt);
  // Sounds: listener follows the head; rolling loop volume.
  sounds.update(dt);
  // Game prompts / turn banner / pocket markers (after the controllers moved).
  vrUi.update(dt, time / 1000);
  // Comfort vignette (VR only): follows stick walking / smooth turning.
  vignette.update(dt, vr.getMotion(), settings.player().vignette, renderer.xr.isPresenting);

  renderer.render(scene, camera);
  if (!renderer.xr.isPresenting) debugPanel.update(dt);
}

// ?debughooks: let a test stop the real loop and step frames itself
// (deterministic, independent of how fast the machine renders).
if (window.__pool) {
  window.__pool.manualFrames = () => renderer.setAnimationLoop(null);
  window.__pool.tick = (timeMs) => frameStep(timeMs);
}
