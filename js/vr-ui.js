// vr-ui.js
// -----------------------------------------------------------------------------
// The game's prompts in VR, and the pocket picker (VR + desktop).
//
//   Big panel   startup menu, "Pass to Player 2" + READY, rack over
//               (REMATCH / BACK TO MENU). Appears about 1 m in front of the
//               head when it opens and stays put. Point a controller at a
//               button and pull its trigger. A laser shows where each
//               controller points while a panel is up.
//   Turn banner small strip near the top of the view (follows the head
//               lazily): whose turn, their group, balls left, last result.
//               Sits above the line of sight, so it never covers a shot.
//   Pockets     when the shooter must call the 8 (Regulation), a marker
//               floats over each pocket: point (VR) or click (desktop) one.
//               The called pocket stays marked until the shot.
//
// Everything is canvas-textured planes redrawn only when the game changes,
// sized by the current player's text scale.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { SPEC } from './spec.js';
import { groupName } from './rules.js';

const PW = 1024;               // big panel canvas width (px)
const PANEL_M = 0.9;           // big panel width (m)
const DIST = 1.0;              // big panel distance from the head (m)

export function createVRUI({ renderer, scene, camera, surface, world, game, settings, onClick = () => {} }) {
  const scale = () => settings.player().textScale;

  // ===========================================================================
  // Big panel
  // ===========================================================================
  const canvas = document.createElement('canvas');
  canvas.width = PW;
  canvas.height = 1000;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const panelMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  let panel = null;              // mesh, rebuilt when the canvas height changes
  let panelH = 0;
  const panelRoot = new THREE.Group();
  panelRoot.visible = false;
  scene.add(panelRoot);

  let items = [];                // [{ x, y, w, h, text, onClick, enabled, selected, kind, size }]
  let hover = null;
  let shownOverlay = null;
  let drawKey = '';

  function setPanelHeight(h) {
    if (h === panelH) return;
    panelH = h;
    canvas.height = h;
    if (panel) { panelRoot.remove(panel); panel.geometry.dispose(); }
    panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_M, PANEL_M * h / PW), panelMat);
    panel.renderOrder = 20;
    panelRoot.add(panel);
    tex.dispose();               // size changed: re-upload
  }

  // Layout helpers (canvas px).
  const btn = (x, y, w, h, text, onClick, opt = {}) => items.push({ kind: 'button', x, y, w, h, text, onClick, enabled: true, ...opt });
  const label = (x, y, text, opt = {}) => items.push({ kind: 'text', x, y, text, size: 40, color: '#f0e2cc', align: 'left', ...opt });

  function buildMenu(v) {
    const r = v.menuRules;
    let y = 40;
    label(PW / 2, y + 30, 'VR POOL', { size: 64, color: '#ffd08a', align: 'center', bold: true });
    y += 100;
    label(40, y + 35, 'Game', { color: '#c9a66b' });
    btn(220, y, 360, 70, '2 PLAYER', () => game.setOpponent('human'), { selected: !v.menuVsAI });
    btn(600, y, 384, 70, 'vs AI', () => game.setOpponent('ai'), { selected: v.menuVsAI });
    y += 90;
    if (v.menuVsAI) {
      label(40, y + 35, 'AI level', { color: '#c9a66b' });
      ['easy', 'medium', 'hard'].forEach((lv, i) => btn(220 + i * 255, y, 240, 64,
        lv[0].toUpperCase() + lv.slice(1), () => game.setAiLevel(lv), { selected: v.aiLevel === lv }));
      y += 100;
    }
    label(40, y + 35, 'Rules', { color: '#c9a66b' });
    btn(220, y, 360, 70, 'CASUAL', () => game.setRulesBase('casual'), { selected: r.base === 'casual' });
    btn(600, y, 384, 70, 'REGULATION', () => game.setRulesBase('regulation'), { selected: r.base === 'regulation' });
    y += 80;
    label(220, y + 22, v.rulesText.includes('custom') ? 'House rules: Custom' : 'House rules (preset):',
      { size: 30, color: '#a8957c' });
    y += 50;
    const toggles = [
      ['ballInHand', 'Ball in hand on any foul'],
      ['callEight', 'Call the pocket on the 8'],
      ['railRequired', 'Rail after contact required'],
    ];
    for (const [k, text] of toggles) {
      btn(220, y, 764, 62, `${r[k] ? '☑' : '☐'}  ${text}`, () => game.setToggle(k, !r[k]), { align: 'left', size: 36 });
      y += 72;
    }
    y += 20;
    const mn = v.menuNames;
    label(40, y + 30, v.menuVsAI ? `Player: ${mn[0]}  ·  vs ${v.menuCpuName}` : `Players: ${mn[0]}  ·  ${mn[1]}`, { size: 36 });
    label(40, y + 74, 'Rename them on the 2D page (before Enter VR).', { size: 28, color: '#a8957c' });
    y += 120;
    label(PW / 2, y + 20, 'Who’s playing first? (they break)', { size: 40, color: '#ffd08a', align: 'center' });
    y += 50;
    const first = v.menuVsAI ? [`You (${mn[0]})`, v.menuCpuName] : mn;
    btn(40, y, 462, 100, first[0], () => game.startMatch(0), { big: true, size: 46 });
    btn(522, y, 462, 100, first[1], () => game.startMatch(1), { big: true, size: 46 });
    y += 125;
    btn(40, y, v.canResume ? 462 : 944, 70, 'Practice (no rules)', () => game.startPractice());
    if (v.canResume) btn(522, y, 462, 70, 'Back to game', () => game.closeMenu());
    return y + 100;
  }

  function wrapLines(text, size, maxW) {
    ctx.font = `${size}px sans-serif`;
    const words = String(text).split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function buildHandoff(v) {
    let y = 30;
    for (const line of wrapLines(v.line, 40, PW - 80)) { label(PW / 2, y + 25, line, { align: 'center' }); y += 52; }
    y += 30;
    label(PW / 2, y + 35, `Pass to ${v.names[v.handoffTo]}`, { size: 64, color: '#ffd08a', align: 'center', bold: true });
    y += 85;
    const p = v.players[v.handoffTo];
    const sub = v.isBreak ? 'Break shot' : !p.group ? 'Open table'
      : p.onEight ? `${cap(groupName(p.group))} — shoot the 8` : `${cap(groupName(p.group))} — ${p.remaining.length} left`;
    label(PW / 2, y + 25, sub + (v.pendingHand === 'anywhere' ? '  ·  ball in hand'
      : v.pendingHand === 'kitchen' ? '  ·  cue ball behind the line' : ''), { size: 38, color: '#c9e7b0', align: 'center' });
    y += 70;
    btn(PW / 2 - 260, y, 520, 130, 'READY', () => game.ready(), { big: true, size: 64 });
    return y + 160;
  }

  function buildOver(v) {
    let y = 30;
    for (const line of wrapLines(v.line, 40, PW - 80)) { label(PW / 2, y + 25, line, { align: 'center' }); y += 52; }
    y += 30;
    label(PW / 2, y + 35, `${v.names[v.winner]} wins the rack!`, { size: 64, color: '#ffd08a', align: 'center', bold: true });
    y += 85;
    label(PW / 2, y + 25, `Racks won — ${v.names[0]}: ${v.players[0].score}  ·  ${v.names[1]}: ${v.players[1].score}`,
      { size: 40, align: 'center' });
    y += 75;
    const nextBreaker = v.names[1 - v.breaker];
    btn(40, y, 462, 120, `REMATCH`, () => game.rematch(), { big: true, size: 52, note: `${nextBreaker} breaks` });
    btn(522, y, 462, 120, 'BACK TO MENU', () => game.backToMenu(), { big: true, size: 46 });
    return y + 150;
  }

  function drawPanel() {
    ctx.clearRect(0, 0, PW, panelH);
    ctx.fillStyle = 'rgba(15,10,6,0.94)';
    ctx.beginPath(); ctx.roundRect(0, 0, PW, panelH, 36); ctx.fill();
    ctx.strokeStyle = '#6b5036'; ctx.lineWidth = 4; ctx.stroke();
    ctx.textBaseline = 'middle';
    for (const it of items) {
      if (it.kind === 'text') {
        ctx.fillStyle = it.color;
        ctx.font = `${it.bold ? 'bold ' : ''}${it.size}px sans-serif`;
        ctx.textAlign = it.align;
        ctx.fillText(it.text, it.x, it.y, PW - 60);
        continue;
      }
      const on = it.enabled && it === hover;
      ctx.fillStyle = !it.enabled ? '#2a2520' : it.selected ? '#8a5d2c' : on ? '#6b4a2c' : it.big ? '#4a3420' : '#3a2a1c';
      ctx.beginPath(); ctx.roundRect(it.x, it.y, it.w, it.h, 18); ctx.fill();
      if (it.selected || on) { ctx.strokeStyle = '#ffd08a'; ctx.lineWidth = on ? 6 : 3; ctx.stroke(); }
      ctx.fillStyle = !it.enabled ? '#77695a' : it.selected ? '#ffffff' : '#f0e2cc';
      if (it.dim && !it.selected) ctx.fillStyle = '#b8a890';
      const size = it.size || 38;
      ctx.font = `${it.big || it.selected ? 'bold ' : ''}${size}px sans-serif`;
      ctx.textAlign = it.align === 'left' ? 'left' : 'center';
      const tx = it.align === 'left' ? it.x + 24 : it.x + it.w / 2;
      const ty = it.note ? it.y + it.h / 2 - 16 : it.y + it.h / 2;
      ctx.fillText(it.text, tx, ty, it.w - 30);
      if (it.note) {
        ctx.font = '30px sans-serif';
        ctx.fillStyle = '#d9c6a8';
        ctx.fillText(it.note, tx, it.y + it.h / 2 + 30, it.w - 30);
      }
    }
    tex.needsUpdate = true;
  }

  function rebuild(v) {
    items = [];
    let h = 0;
    if (v.overlay === 'menu') h = buildMenu(v);
    else if (v.overlay === 'handoff') h = buildHandoff(v);
    else if (v.overlay === 'over') h = buildOver(v);
    setPanelHeight(Math.ceil(h));
    hover = null;
    drawPanel();
  }

  // Put the panel in front of the head, level, facing the player.
  const _head = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  function placePanel() {
    camera.getWorldPosition(_head);
    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-4) _fwd.set(0, 0, -1);
    _fwd.normalize();
    panelRoot.position.copy(_head).addScaledVector(_fwd, DIST);
    panelRoot.position.y = _head.y - 0.12;
    panelRoot.lookAt(_head.x, panelRoot.position.y, _head.z);
  }

  // ===========================================================================
  // Turn banner (VR)
  // ===========================================================================
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 1024;
  bCanvas.height = 200;
  const bctx = bCanvas.getContext('2d');
  const bTex = new THREE.CanvasTexture(bCanvas);
  bTex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42 * 200 / 1024),
    new THREE.MeshBasicMaterial({ map: bTex, transparent: true, depthTest: false, depthWrite: false }));
  banner.renderOrder = 19;
  banner.visible = false;
  scene.add(banner);
  let bannerKey = '';
  let bannerYaw = null;
  let bannerPitch = null;

  function drawBanner(v) {
    const p = v.players[v.current];
    bctx.clearRect(0, 0, 1024, 200);
    bctx.fillStyle = 'rgba(15,10,6,0.82)';
    bctx.beginPath(); bctx.roundRect(0, 0, 1024, 200, 30); bctx.fill();
    bctx.textBaseline = 'middle';
    bctx.textAlign = 'left';
    bctx.fillStyle = '#ffd08a';
    bctx.font = 'bold 54px sans-serif';
    const head = v.mode === 'practice' ? 'Practice — free table' : `▶ ${p.name}`;
    bctx.fillText(head, 30, 52, 520);
    if (v.mode === 'match') {
      bctx.font = '40px sans-serif';
      bctx.fillStyle = '#c9e7b0';
      const g = v.isBreak ? 'Break' : !p.group ? 'Open table' : p.onEight ? 'On the 8' : `${cap(groupName(p.group))}: ${p.remaining.length} left`;
      bctx.fillText(g, 560, 52, 230);
      bctx.textAlign = 'right';
      bctx.fillStyle = '#ffffff';
      bctx.font = 'bold 44px sans-serif';
      bctx.fillText(`${v.players[0].score} – ${v.players[1].score}`, 1000, 52);
      bctx.textAlign = 'left';
      bctx.font = '36px sans-serif';
      bctx.fillStyle = '#f0e2cc';
      const line = v.phase === 'call' ? 'Call the 8: point at a pocket, pull the trigger'
        : v.phase === 'placing' ? (v.placingRegion === 'kitchen' ? 'Place the cue ball behind the line' : 'Ball in hand: place the cue ball')
        : v.cpuTurn ? `${v.cpuName} is thinking…`
        : v.line;
      bctx.fillText(line || '', 30, 145, 964);
    }
    bTex.needsUpdate = true;
  }

  function updateBanner(v, dt) {
    const show = renderer.xr.isPresenting && !v.menuOpen && v.overlay !== 'handoff' && v.overlay !== 'over'
      && (v.mode === 'match' || v.mode === 'practice');
    banner.visible = show;
    if (!show) { bannerYaw = null; bannerPitch = null; return; }
    const key = JSON.stringify([v.mode, v.current, v.players, v.line, v.phase, v.isBreak, v.placingRegion, v.cpuTurn]);
    if (key !== bannerKey) { bannerKey = key; drawBanner(v); }
    // Lazy follow: yaw eases toward the head's yaw; stays above eye level.
    camera.getWorldPosition(_head);
    camera.getWorldDirection(_fwd);
    const yaw = Math.atan2(_fwd.x, _fwd.z);
    if (bannerYaw === null) bannerYaw = yaw;
    let d = yaw - bannerYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > 0.35) bannerYaw += d * Math.min(1, dt * 3);
    // Pitch: near the top edge of the view (about 26 degrees above where the
    // player looks), never higher than 15 degrees above the horizon.
    const target = Math.min(Math.asin(THREE.MathUtils.clamp(_fwd.y, -1, 1)) + 0.45, 0.26);
    if (bannerPitch === null) bannerPitch = target;
    const dp = target - bannerPitch;
    if (Math.abs(dp) > 0.12) bannerPitch += dp * Math.min(1, dt * 3);
    const s = scale();
    banner.scale.setScalar(s);
    const c = Math.cos(bannerPitch) * 1.1;
    banner.position.set(_head.x + Math.sin(bannerYaw) * c, _head.y + Math.sin(bannerPitch) * 1.1,
      _head.z + Math.cos(bannerYaw) * c);
    banner.lookAt(_head);
  }

  // ===========================================================================
  // Pocket markers (calling the 8)
  // ===========================================================================
  const R = SPEC.ball.radius;
  const markers = world.geo.pockets.map((p) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 8, 32).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd08a }));
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.06, 12).rotateX(Math.PI),
      new THREE.MeshBasicMaterial({ color: 0xffd08a }));
    arrow.position.y = 0.09;
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.04;
    g.add(ring, arrow, hit);
    g.position.set(p.x, R * 2 + 0.01, -p.y);
    g.visible = false;
    surface.add(g);
    return { id: p.id, group: g, ring, arrow, hit };
  });
  let markerHover = -1;
  function updateMarkers(v, time) {
    const calling = v.overlay === 'call';
    const called = v.mode === 'match' && (v.phase === 'play' || v.phase === 'shot') ? v.calledPocket : null;
    for (const m of markers) {
      const isCalled = called === m.id;
      m.group.visible = calling || isCalled;
      if (!m.group.visible) continue;
      const hot = calling && m.id === markerHover;
      const c = isCalled ? 0x55dd55 : hot ? 0xffffff : 0xffd08a;
      m.ring.material.color.setHex(c);
      m.arrow.material.color.setHex(c);
      m.arrow.position.y = 0.09 + (calling ? 0.015 * Math.sin(time * 4) : 0);
      m.group.scale.setScalar(hot ? 1.3 : 1);
    }
  }
  const hitMeshes = markers.map((m) => m.hit);
  function markerUnderRay(ray) {
    raycaster.ray.copy(ray);
    const hit = raycaster.intersectObjects(hitMeshes, false)[0];
    return hit ? markers.find((m) => m.hit === hit.object).id : -1;
  }

  // ===========================================================================
  // VR pointing: lasers + hover + trigger
  // ===========================================================================
  const raycaster = new THREE.Raycaster();
  const _m = new THREE.Matrix4();
  const hands = [];
  const laserGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    const laser = new THREE.Line(laserGeo, new THREE.LineBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.7 }));
    laser.scale.z = 2;
    laser.visible = false;
    controller.add(laser);
    const hand = { controller, laser, source: null };
    controller.addEventListener('connected', (e) => { hand.source = e.data; });
    controller.addEventListener('disconnected', () => { hand.source = null; });
    hands.push(hand);
  }
  function setRay(hand) {
    _m.identity().extractRotation(hand.controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(hand.controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(_m);
    return raycaster.ray;
  }
  function itemUnderRay(ray) {
    if (!panelRoot.visible || !panel) return null;
    raycaster.ray.copy(ray);
    const hit = raycaster.intersectObject(panel, false)[0];
    if (!hit || !hit.uv) return null;
    const px = hit.uv.x * PW;
    const py = (1 - hit.uv.y) * panelH;
    return items.find((it) => it.kind === 'button' && it.enabled && it.onClick
      && px >= it.x && px <= it.x + it.w && py >= it.y && py <= it.y + it.h)
      || { none: true, dist: hit.distance };
  }

  // Trigger in VR (called by main.js before the cue sees it). True = consumed.
  let wristOpen = () => false;
  function handleSelect(controller) {
    if (!renderer.xr.isPresenting) return false;
    const v = game.view();
    const hand = hands.find((h) => h.controller === controller);
    if (v.overlay === 'menu' || v.overlay === 'handoff' || v.overlay === 'over') {
      if (hand && !wristOpen()) {
        const it = itemUnderRay(setRay(hand));
        if (it && !it.none) { it.onClick(); pulse(hand, 0.35, 25); onClick(); }
      }
      return true;
    }
    if (v.overlay === 'call') {
      if (hand) {
        const id = markerUnderRay(setRay(hand));
        if (id >= 0) { game.callPocket(id); pulse(hand, 0.35, 25); onClick(); } else pulse(hand, 0.1, 15);
      }
      return true;
    }
    return game.isBlocking();
  }

  // ===========================================================================
  // Desktop: click a pocket marker
  // ===========================================================================
  const dom = renderer.domElement;
  const ndc = new THREE.Vector2();
  function mouseRay(e) {
    const r = dom.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.clone();
  }
  dom.addEventListener('pointermove', (e) => {
    if (renderer.xr.isPresenting || game.overlay() !== 'call') return;
    surface.updateMatrixWorld();
    markerHover = markerUnderRay(mouseRay(e));
  });
  dom.addEventListener('pointerup', (e) => {
    if (renderer.xr.isPresenting || e.button !== 0 || game.overlay() !== 'call') return;
    const id = markerUnderRay(mouseRay(e));
    if (id >= 0) game.callPocket(id);
  });

  // ===========================================================================
  // Per frame
  // ===========================================================================
  function update(dt, time) {
    const v = game.view();
    const vr = renderer.xr.isPresenting;
    const big = vr && (v.overlay === 'menu' || v.overlay === 'handoff' || v.overlay === 'over') ? v.overlay : null;
    if (big !== shownOverlay) {
      shownOverlay = big;
      panelRoot.visible = !!big;
      drawKey = '';
      if (big) placePanel();
    }
    if (big) {
      const key = JSON.stringify([v.overlay, v.menuRules, v.rulesText, v.aiLevel, v.names, v.line, v.handoffTo,
        v.pendingHand, v.players, v.canResume, v.winner, v.menuVsAI, v.menuCpuName, v.menuNames]);
      if (key !== drawKey) { drawKey = key; rebuild(v); }
      panelRoot.scale.setScalar(Math.min(1.25, scale()));
    }

    // Lasers + hover while something is pointable.
    const pointing = vr && (big || v.overlay === 'call') && !wristOpen();
    let newHover = null;
    let newMarker = -1;
    for (const h of hands) {
      h.laser.visible = pointing && !!h.source;
      if (!h.laser.visible) continue;
      const ray = setRay(h).clone();
      let len = 2;
      if (big) {
        const it = itemUnderRay(ray);
        if (it) { len = it.dist; if (!it.none) newHover = it; }
      } else {
        surface.updateMatrixWorld();
        const id = markerUnderRay(ray);
        if (id >= 0) newMarker = id;
      }
      h.laser.scale.z = len;
    }
    if (big && newHover !== hover) { hover = newHover; drawPanel(); }
    if (vr) markerHover = newMarker;
    if (v.overlay !== 'call') markerHover = -1;

    updateMarkers(v, time);
    updateBanner(v, dt);
  }

  return {
    update, handleSelect,
    setWristOpen: (fn) => { wristOpen = fn; },
    canvases: { panel: canvas, banner: bCanvas },     // for checking the drawing on desktop
  };
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function pulse(hand, intensity, ms) {
  const act = hand && hand.source && hand.source.gamepad && hand.source.gamepad.hapticActuators;
  if (act && act[0] && act[0].pulse) act[0].pulse(intensity, ms);
}
