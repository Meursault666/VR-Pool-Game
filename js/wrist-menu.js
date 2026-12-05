// wrist-menu.js
// -----------------------------------------------------------------------------
// Small VR menu on the left wrist. Click the LEFT thumbstick to open/close.
// Point the RIGHT controller at a row and pull its trigger to change it.
// While the menu is open, triggers never shoot.
//
// The menu has pages: { pageName: [rows] }, starting on 'main'. A row is
// { label: () => string, action: () => void }; an action may call
// menu.showPage(name) to switch pages. The title is a function too, so it
// can show the current player. getScale() sizes the panel (text scale).
// The panel is one canvas-textured plane, redrawn only when something changes.
// -----------------------------------------------------------------------------

import * as THREE from 'three';

const BTN_THUMBSTICK = 3;     // xr-standard: thumbstick press
const W = 512;
const ROW_H = 84;
const TITLE_H = 70;
const PAD = 16;

export function createWristMenu({ renderer, pages, title = () => 'VR Pool', getScale = () => 1, onClick = () => {} }) {
  const maxRows = Math.max(...Object.values(pages).map((p) => p.length));
  const H = TITLE_H + maxRows * ROW_H + PAD;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  // The plane is sized for the longest page and stands on its BOTTOM edge
  // (so a bigger text scale grows it upward, away from the hand). Shorter
  // pages are drawn at the bottom and leave transparent space on top.
  const widthM = 0.17;
  const heightM = widthM * (H / W);
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(widthM, heightM).translate(0, heightM / 2, 0),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  // Above the back of the wrist, tilted toward the face.
  panel.position.set(0, 0.04, 0.06);
  panel.rotation.x = -Math.PI / 5;
  panel.visible = false;
  panel.renderOrder = 10;

  let page = 'main';
  let hover = -1;
  let dirty = true;
  let ownerHand = null;          // hand the menu is attached to
  const hands = [];
  const rows = () => pages[page];
  // Canvas y where the current page starts (pages sit at the bottom).
  const top = () => H - (TITLE_H + rows().length * ROW_H + PAD);

  function draw() {
    const list = rows();
    const y0 = top();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(15,10,6,0.92)';
    ctx.beginPath(); ctx.roundRect(0, y0, W, H - y0, 26); ctx.fill();
    ctx.fillStyle = '#ffd08a';
    ctx.font = 'bold 34px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(title(page), 28, y0 + TITLE_H / 2 + 6, W - 56);
    list.forEach((row, i) => {
      const y = y0 + TITLE_H + i * ROW_H;
      ctx.fillStyle = i === hover ? '#6b4a2c' : '#3a2a1c';
      ctx.beginPath(); ctx.roundRect(PAD, y + 5, W - 2 * PAD, ROW_H - 10, 16); ctx.fill();
      ctx.fillStyle = '#f0e2cc';
      ctx.font = '32px sans-serif';
      ctx.fillText(row.label(), 36, y + ROW_H / 2, W - 72);
    });
    tex.needsUpdate = true;
    dirty = false;
  }

  function open(hand) {
    ownerHand = hand;
    hand.grip.add(panel);
    page = 'main';
    panel.visible = true;
    dirty = true;
  }

  function close() {
    panel.visible = false;
    hover = -1;
    ownerHand = null;
  }

  function showPage(name) {
    if (!pages[name]) return;
    page = name;
    hover = -1;
    dirty = true;
  }

  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    const grip = renderer.xr.getControllerGrip(i);
    const hand = { controller, grip, source: null, prevStick: false };
    hands.push(hand);
    controller.addEventListener('connected', (e) => { hand.source = e.data; });
    controller.addEventListener('disconnected', () => {
      hand.source = null;
      if (ownerHand === hand) close();
    });
  }

  const raycaster = new THREE.Raycaster();
  const m = new THREE.Matrix4();

  // Which row is the pointing hand's ray on? -1 if none.
  function rowUnderRay(hand) {
    m.identity().extractRotation(hand.controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(hand.controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(m);
    const hit = raycaster.intersectObject(panel, false)[0];
    if (!hit || !hit.uv) return -1;
    const py = (1 - hit.uv.y) * H;
    const r = Math.floor((py - top() - TITLE_H) / ROW_H);
    return r >= 0 && r < rows().length ? r : -1;
  }

  // Per frame: open/close on the thumbstick click, hover highlight, size.
  function update() {
    for (const hand of hands) {
      const gp = hand.source && hand.source.gamepad;
      const pressed = !!(gp && gp.buttons[BTN_THUMBSTICK] && gp.buttons[BTN_THUMBSTICK].pressed);
      // Only the LEFT stick click opens the menu (the right stick click is
      // left free for later phases).
      if (pressed && !hand.prevStick && hand.source.handedness === 'left') {
        if (panel.visible) close(); else open(hand);
      }
      hand.prevStick = pressed;
    }
    if (!panel.visible) return;
    panel.scale.setScalar(getScale());
    const pointer = hands.find((h) => h !== ownerHand && h.source);
    const r = pointer ? rowUnderRay(pointer) : -1;
    if (r !== hover) { hover = r; dirty = true; }
    if (dirty) draw();
  }

  // Called from trigger handlers BEFORE anything else uses the trigger.
  // Returns true if the menu consumed the click.
  function handleSelect(controller) {
    if (!panel.visible) return false;
    const hand = hands.find((h) => h.controller === controller);
    if (!hand || hand === ownerHand) return true;     // trigger on the menu hand: swallow
    const r = rowUnderRay(hand);
    if (r >= 0) {
      rows()[r].action();
      onClick();
      dirty = true;
      const act = hand.source && hand.source.gamepad && hand.source.gamepad.hapticActuators;
      if (act && act[0] && act[0].pulse) act[0].pulse(0.3, 20);
    }
    return true;   // while the menu is open, triggers never shoot
  }

  return {
    update,
    handleSelect,
    showPage,
    isOpen: () => panel.visible,
    refresh: () => { dirty = true; },
    close,
  };
}
