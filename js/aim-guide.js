// aim-guide.js
// -----------------------------------------------------------------------------
// Draws the aim guide from a predictAim() result (js/cue-math.js):
//   - cue ball center -> ghost ball (or -> cushion if nothing is in the way)
//   - a ring where the cue ball will be at contact (the "ghost ball")
//   - object ball path after contact            (full mode only)
//   - cue ball tangent path after contact        (full mode only)
//
// Per-player style (js/settings.js):
//   mode      'full' | 'short' (first line + ghost ring only) | 'off'
//   thick     wider lines (WebGL lines are always 1 pixel, so every line here
//             is a thin flat strip lying on the cloth, which can be any width)
//   contrast  saturated colors on a dark outline, readable on green cloth
//
// Coordinates: physics (x, y) -> table surface local (x, y_cloth, -y).
// -----------------------------------------------------------------------------

import * as THREE from 'three';

const LIFT = 0.0015;           // height above the cloth
const OBJ_LEN = 0.45;          // length of the object ball path line
const CUE_LEN = 0.30;          // length of the cue ball tangent line
const WIDTH_THIN = 0.004;      // line widths (m)
const WIDTH_THICK = 0.009;
const OUTLINE = 0.004;         // extra width of the dark outline (contrast)

const COLORS = {
  normal: { path: 0xffffff, object: 0xffd36b, cue: 0x9fd8ff, opacity: 0.75 },
  contrast: { path: 0xffffff, object: 0xffff00, cue: 0x00e5ff, opacity: 1 },
};

export function createAimGuide({ surface, R }) {
  const root = new THREE.Group();
  root.visible = false;
  surface.add(root);

  // One flat 1 x 1 strip, scaled per segment. Built along +X from 0 to 1
  // so scale.x = length and the strip starts at its position.
  const strip = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
  function makeLine(renderOrder) {
    const mat = new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const m = new THREE.Mesh(strip, mat);
    m.renderOrder = renderOrder;
    m.frustumCulled = false;
    root.add(m);
    return m;
  }
  // [outline, colored] pairs: 0 = path to ghost/rail, 1 = object, 2 = cue tangent.
  const lines = [0, 1, 2].map(() => ({ outline: makeLine(1), line: makeLine(2) }));
  for (const l of lines) { l.outline.material.color.set(0x000000); l.outline.material.opacity = 0.85; }

  const ringOutline = new THREE.Mesh(new THREE.RingGeometry(1, 2, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(1, 2, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
  ringOutline.renderOrder = 1;
  ring.renderOrder = 2;
  root.add(ringOutline, ring);

  let styleKey = '';
  let width = WIDTH_THIN;
  let contrast = false;
  function applyStyle(thick, hiContrast) {
    const key = `${thick}|${hiContrast}`;
    if (key === styleKey) return;
    styleKey = key;
    width = thick ? WIDTH_THICK : WIDTH_THIN;
    contrast = hiContrast;
    const c = hiContrast ? COLORS.contrast : COLORS.normal;
    const set = (mesh, hex) => { mesh.material.color.set(hex); mesh.material.opacity = c.opacity; };
    set(lines[0].line, c.path);
    set(lines[1].line, c.object);
    set(lines[2].line, c.cue);
    set(ring, c.path);
    // Ring geometry: inner/outer radius around the ghost ball's edge.
    setRing(ring, R - width / 2, R + width / 2);
    setRing(ringOutline, R - width / 2 - OUTLINE / 2, R + width / 2 + OUTLINE / 2);
  }
  function setRing(mesh, inner, outer) {
    mesh.geometry.dispose();
    mesh.geometry = new THREE.RingGeometry(inner, outer, 40).rotateX(-Math.PI / 2);
  }

  // Lay a line from (x0, y0) to (x1, y1) in physics coordinates.
  function setLine(i, x0, y0, x1, y1) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const l = lines[i];
    if (len < 1e-4) { l.line.visible = false; l.outline.visible = false; return; }
    const ang = Math.atan2(y1 - y0, x1 - x0);       // physics y = -z in surface space
    for (const [mesh, w, lift] of [[l.line, width, LIFT], [l.outline, width + OUTLINE, LIFT * 0.6]]) {
      mesh.position.set(x0, lift, -y0);
      mesh.rotation.set(0, ang, 0);
      mesh.scale.set(len, 1, w);
      mesh.visible = true;
    }
    l.outline.visible = contrast;
  }
  const hideLine = (i) => { lines[i].line.visible = false; lines[i].outline.visible = false; };

  // pred:  predictAim() result (or null to hide)
  // cue:   the cue ball {x, y}
  // style: { mode: 'full'|'short'|'off', thick: bool, contrast: bool }
  function update(pred, cue, style = { mode: 'full', thick: false, contrast: false }) {
    if (!pred || style.mode === 'off') { hide(); return; }
    applyStyle(!!style.thick, !!style.contrast);
    const full = style.mode !== 'short';
    if (pred.kind === 'rail') {
      setLine(0, cue.x, cue.y, pred.end.x, pred.end.y);
      hideLine(1);
      hideLine(2);
      ring.visible = false;
      ringOutline.visible = false;
    } else {
      setLine(0, cue.x, cue.y, pred.ghost.x, pred.ghost.y);
      if (full) {
        setLine(1, pred.object.x, pred.object.y,
          pred.object.x + pred.objDir.x * OBJ_LEN, pred.object.y + pred.objDir.y * OBJ_LEN);
        if (pred.cueDir) {
          setLine(2, pred.ghost.x, pred.ghost.y,
            pred.ghost.x + pred.cueDir.x * CUE_LEN, pred.ghost.y + pred.cueDir.y * CUE_LEN);
        } else hideLine(2);
      } else {
        hideLine(1);
        hideLine(2);
      }
      ring.position.set(pred.ghost.x, LIFT, -pred.ghost.y);
      ringOutline.position.set(pred.ghost.x, LIFT * 0.6, -pred.ghost.y);
      ring.visible = true;
      ringOutline.visible = contrast;
    }
    root.visible = true;
  }

  function hide() { root.visible = false; }

  return { update, hide };
}
