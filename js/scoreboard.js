// scoreboard.js
// -----------------------------------------------------------------------------
// The physical scoreboard on the far wall (a canvas texture, redrawn only when
// the game changes): both names, groups, the balls each still has to sink,
// racks won this session, and whose turn it is. Visible in VR and on desktop.
// Also exports the ball-icon drawing used by the VR turn banner.
// -----------------------------------------------------------------------------

import * as THREE from 'three';
import { SPEC } from './spec.js';
import { BALL_COLORS } from './textures.js';
import { SOLIDS, STRIPES, groupName } from './rules.js';

const W = 1024;
const H = 512;

// A small pool-ball icon (solid, stripe, 8) at (x, y) with radius r.
// faded = already pocketed.
export function drawBallIcon(ctx, id, x, y, r, faded = false) {
  const color = BALL_COLORS[id > 8 ? id - 8 : id];
  ctx.save();
  ctx.globalAlpha = faded ? 0.18 : 1;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.closePath();
  if (id > 8) {
    ctx.fillStyle = '#f6f1e4';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(x - r, y - r * 0.5, 2 * r, r);
    ctx.restore();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.fillStyle = '#f6f1e4';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = `bold ${Math.round(r * (id >= 10 ? 0.62 : 0.72))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(id), x, y + r * 0.05);
  ctx.restore();
}

// The icons a player still needs: their group (pocketed ones faded), then
// the 8 (bright once they're on it). Open table: nothing.
export function drawPlayerBalls(ctx, p, x, y, r, gap) {
  if (!p.group) return;
  const list = p.group === 'solid' ? SOLIDS : STRIPES;
  const left = new Set(p.remaining || []);
  list.forEach((id, i) => drawBallIcon(ctx, id, x + i * gap, y, r, !left.has(id)));
  drawBallIcon(ctx, 8, x + list.length * gap + gap * 0.3, y, r, !p.onEight);
}

export function createScoreboard() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  // Board with a wooden frame, on the far wall facing the spawn point.
  const widthM = 1.4;
  const heightM = widthM * (H / W);
  const group = new THREE.Group();
  group.name = 'scoreboard';
  const frame = new THREE.Mesh(new THREE.BoxGeometry(widthM + 0.08, heightM + 0.08, 0.03),
    new THREE.MeshLambertMaterial({ color: 0x3a2414 }));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(widthM, heightM),
    new THREE.MeshBasicMaterial({ map: tex }));
  face.position.z = 0.016;
  group.add(frame, face);
  // Center 1.3 m: low enough that the lamp shade over the table doesn't
  // hide it from the other side of the table (it does above ~1.8 m).
  group.position.set(0, 1.3, -SPEC.room.width / 2 + 0.02);

  let key = '';
  function update(v) {
    const k = JSON.stringify([v.mode, v.current, v.players, v.rulesText, v.line, v.phase === 'over', v.winner]);
    if (k === key) return;
    key = k;
    draw(v);
    tex.needsUpdate = true;
  }

  function draw(v) {
    ctx.fillStyle = '#16241b';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // Title
    ctx.fillStyle = '#ffd08a';
    ctx.font = 'bold 44px sans-serif';
    const title = v.mode === 'match' ? `8-BALL  ·  ${v.rulesText}` : v.mode === 'practice' ? 'PRACTICE' : 'VR POOL';
    ctx.fillText(title, 40, 50, 700);
    ctx.textAlign = 'right';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#c9a66b';
    ctx.fillText('RACKS', W - 40, 50);

    if (v.mode !== 'match') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f0e2cc';
      ctx.font = '40px sans-serif';
      ctx.fillText(v.mode === 'practice' ? 'Free table — no rules' : 'Pick a game in the menu', W / 2, H / 2);
      return;
    }

    // Player rows
    v.players.forEach((p, i) => {
      const y = 110 + i * 150;
      const turn = v.current === i && v.phase !== 'over';
      const won = v.phase === 'over' && v.winner === i;
      ctx.fillStyle = turn ? '#2f4a36' : won ? '#4a3d1c' : '#1d2f23';
      ctx.beginPath(); ctx.roundRect(24, y, W - 48, 130, 18); ctx.fill();
      if (turn || won) {
        ctx.strokeStyle = '#ffd08a';
        ctx.lineWidth = 6;
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = turn ? '#ffd08a' : '#f0e2cc';
      ctx.font = 'bold 46px sans-serif';
      ctx.fillText(`${turn ? '▶ ' : ''}${p.name}`, 50, y + 42, 520);
      ctx.font = '32px sans-serif';
      ctx.fillStyle = '#c9e7b0';
      const sub = !p.group ? 'Open table'
        : p.onEight ? `${groupName(p.group)} — on the 8` : `${groupName(p.group)} — ${p.remaining.length} left`;
      ctx.fillText(sub.charAt(0).toUpperCase() + sub.slice(1), 50, y + 98, 360);
      drawPlayerBalls(ctx, p, 440, y + 95, 22, 50);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 84px sans-serif';
      ctx.fillText(String(p.score), W - 60, y + 66);
    });

    // Last result
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0e2cc';
    ctx.font = '30px sans-serif';
    ctx.fillText(v.line || '', W / 2, H - 40, W - 60);
  }

  return { group, update };
}
