// textures.js
// -----------------------------------------------------------------------------
// Procedural textures drawn on <canvas>. The project has no external image
// files: every texture is generated here at startup.
//
// Each maker returns a THREE.CanvasTexture. Canvas sizes are kept small
// (256-1024 px) so startup and GPU memory stay cheap on the Quest.
// -----------------------------------------------------------------------------

import * as THREE from 'three';

// Seeded random so textures look the same on every load (easier to judge
// changes between builds than a pattern that reshuffles each refresh).
export function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(width, height, draw, { repeat = false, anisotropy = 4 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

// Pool cloth: flat green with fine speckle so it reads as felt up close.
// color: the cloth color (Phase 6 decoration picks it).
export function feltTexture(color = '#1f6b3a') {
  const rand = makeRandom(11);
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rand() - 0.5) * 22;
      img.data[i] += n * 0.6;
      img.data[i + 1] += n;
      img.data[i + 2] += n * 0.6;
    }
    ctx.putImageData(img, 0, 0);
  }, { repeat: true, anisotropy: 8 });
}

// Dark polished wood for the rails/legs. Grain runs along the U axis.
export function darkWoodTexture() {
  const rand = makeRandom(23);
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#3a1f12';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const y = rand() * h;
      const amp = 2 + rand() * 6;
      const freq = 0.004 + rand() * 0.01;
      ctx.strokeStyle = `rgba(${rand() < 0.5 ? '20,8,4' : '90,50,30'},${0.15 + rand() * 0.25})`;
      ctx.lineWidth = 0.5 + rand() * 2;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const yy = y + Math.sin(x * freq + i) * amp;
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
  }, { repeat: true });
}

// Floor planks running along U. One texture tile = `planks` planks across V.
// wood: { base, tone: [r, g, b] multipliers } picks the wood (Phase 6).
export function floorTexture(planks = 8, wood = { base: 120, tone: [1, 0.66, 0.4] }) {
  const rand = makeRandom(37);
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    const ph = h / planks;
    for (let p = 0; p < planks; p++) {
      // Each row is split into planks of varying length with staggered joints.
      let x = -rand() * w * 0.5;
      while (x < w) {
        const len = w * (0.35 + rand() * 0.4);
        const tone = wood.base + rand() * 40;
        const [kr, kg, kb] = wood.tone;
        ctx.fillStyle = `rgb(${tone * kr}, ${tone * kg}, ${tone * kb})`;
        ctx.fillRect(x, p * ph, len, ph);
        // grain
        for (let g = 0; g < 10; g++) {
          ctx.strokeStyle = `rgba(60,35,18,${0.08 + rand() * 0.12})`;
          ctx.lineWidth = 1 + rand() * 1.5;
          const gy = p * ph + rand() * ph;
          ctx.beginPath();
          ctx.moveTo(x, gy);
          ctx.bezierCurveTo(x + len * 0.3, gy + (rand() - 0.5) * 6,
            x + len * 0.7, gy + (rand() - 0.5) * 6, x + len, gy);
          ctx.stroke();
        }
        // joint line at the plank end
        ctx.fillStyle = 'rgba(30,16,8,0.7)';
        ctx.fillRect(x + len - 2, p * ph, 2, ph);
        x += len;
      }
      // seam between rows
      ctx.fillStyle = 'rgba(30,16,8,0.8)';
      ctx.fillRect(0, p * ph, w, 2);
    }
  }, { repeat: true, anisotropy: 8 });
}

// Warm plaster wall, darkened toward the edges so room corners fall off
// into shadow (cheap stand-in for ambient occlusion).
export function wallTexture(color = '#b5784a') {
  const rand = makeRandom(41);
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rand() - 0.5) * 10;
      img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    // corners (left/right edges) and ceiling line (top edge) darken
    const side = ctx.createLinearGradient(0, 0, w, 0);
    side.addColorStop(0, 'rgba(0,0,0,0.55)');
    side.addColorStop(0.18, 'rgba(0,0,0,0)');
    side.addColorStop(0.82, 'rgba(0,0,0,0)');
    side.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = side;
    ctx.fillRect(0, 0, w, h);
    const top = ctx.createLinearGradient(0, 0, 0, h);
    top.addColorStop(0, 'rgba(0,0,0,0.45)');
    top.addColorStop(0.3, 'rgba(0,0,0,0)');
    top.addColorStop(0.9, 'rgba(0,0,0,0)');
    top.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, w, h);
  });
}

// Rug: deep red field, cream border band, simple inner border.
export function rugTexture() {
  const rand = makeRandom(53);
  return canvasTexture(768, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5a1a1c';
    ctx.fillRect(0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rand() - 0.5) * 18;
      img.data[i] += n; img.data[i + 1] += n * 0.5; img.data[i + 2] += n * 0.5;
    }
    ctx.putImageData(img, 0, 0);
    ctx.strokeStyle = '#c9a66b';
    ctx.lineWidth = 18;
    ctx.strokeRect(30, 30, w - 60, h - 60);
    ctx.strokeStyle = '#2b2440';
    ctx.lineWidth = 6;
    ctx.strokeRect(58, 58, w - 116, h - 116);
  });
}

// Standard ball colors (1-7 solids; 9-15 stripes reuse 1-7's color; 8 black).
export const BALL_COLORS = {
  1: '#f2c11b', 2: '#1f4fb4', 3: '#d12a2a', 4: '#5a2a8c',
  5: '#f07a1a', 6: '#1d7a3a', 7: '#7a1f1f', 8: '#111111',
};

// Numbered pool ball, equirectangular map for a SphereGeometry.
// At the equator 1 px is the same size both ways (512 px = 2*pi*R around,
// 256 px = pi*R top to bottom), so the number discs stay round there.
// Each ball shows its number twice, on opposite sides.
export function numberedBallTexture(n) {
  const isStripe = n >= 9;
  const color = BALL_COLORS[isStripe ? n - 8 : n];
  return canvasTexture(512, 256, (ctx, w, h) => {
    const ivory = '#f6f1e4';
    if (isStripe) {
      ctx.fillStyle = ivory;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.fillRect(0, h * 0.30, w, h * 0.40);   // the stripe band
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
    }
    for (const u of [0.25, 0.75]) {
      const cx = u * w;
      const cy = h / 2;
      ctx.fillStyle = ivory;
      ctx.beginPath();
      ctx.arc(cx, cy, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#111';
      ctx.font = `bold ${n >= 10 ? 30 : 36}px Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(n), cx, cy + 2);
      if (n === 6 || n === 9) {                 // underline so 6 and 9 read right
        ctx.fillRect(cx - 9, cy + 17, 18, 3);
      }
    }
  });
}

// Cue ball: white with a few small red dots so you can see it spin.
export function cueBallTexture() {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f7f5ef';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b3242a';
    // Equirectangular map: positions spread around the sphere.
    const dots = [[0.0, 0.5], [0.25, 0.5], [0.5, 0.5], [0.75, 0.5], [0.125, 0.15], [0.625, 0.85]];
    for (const [u, v] of dots) {
      ctx.beginPath();
      ctx.ellipse(u * w + 4, v * h, 5, 5 / Math.max(0.3, Math.sin(v * Math.PI)), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

// Soft round dark spot used as a fake shadow under the ball.
export function blobShadowTexture() {
  return canvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.65)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

// Small text label (used for the VR movement-mode tag on the left controller).
export function labelTexture(text, { width = 256, height = 64, color = '#ffd08a' } = {}) {
  const tex = canvasTexture(width, height, () => {});
  drawLabel(tex, text, color);
  return tex;
}

export function drawLabel(tex, text, color = '#ffd08a') {
  const canvas = tex.image;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(10,10,10,0.75)';
  ctx.beginPath();
  ctx.roundRect(2, 2, canvas.width - 4, canvas.height - 4, 14);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = `bold ${Math.floor(canvas.height * 0.5)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  tex.needsUpdate = true;
}
