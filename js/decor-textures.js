// decor-textures.js
// -----------------------------------------------------------------------------
// Procedural canvas art for the room decoration (Phase 6): rug patterns, a
// checkered tile floor, the wall posters, the neon sign, the chalkboard, the
// empty photo-frame placeholder and the jukebox front. No image files: all
// of it is drawn here. Fonts are the system's own (no web fonts).
// -----------------------------------------------------------------------------

import { canvasTexture, makeRandom, BALL_COLORS } from './textures.js';

// Felt-like noise over whatever is on the canvas.
function noise(ctx, w, h, rand, amount, tint = [1, 1, 1]) {
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    img.data[i] += n * tint[0]; img.data[i + 1] += n * tint[1]; img.data[i + 2] += n * tint[2];
  }
  ctx.putImageData(img, 0, 0);
}

// --- Rugs ---------------------------------------------------------------------------
// 'persian' is the Phase 1 rug (js/textures.js rugTexture); the rest are here.
export function rugVariantTexture(style) {
  const rand = makeRandom(57);
  return canvasTexture(768, 512, (ctx, w, h) => {
    if (style === 'navy') {
      ctx.fillStyle = '#1f2a44';
      ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, rand, 16, [0.6, 0.6, 1]);
      ctx.strokeStyle = '#d8c79a'; ctx.lineWidth = 14; ctx.strokeRect(34, 34, w - 68, h - 68);
      ctx.strokeStyle = '#8a2f2f'; ctx.lineWidth = 6; ctx.strokeRect(60, 60, w - 120, h - 120);
      // medallion
      ctx.strokeStyle = '#d8c79a'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(w / 2, h / 2, 120, 80, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(w / 2, h / 2, 70, 44, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (style === 'stripes') {
      const cols = ['#7a3b22', '#c98a3d', '#5a2a1a', '#d9b77a', '#8a4a2a'];
      const bw = w / 15;
      for (let i = 0; i < 15; i++) {
        ctx.fillStyle = cols[i % cols.length];
        ctx.fillRect(i * bw, 0, bw + 1, h);
      }
      noise(ctx, w, h, rand, 20, [1, 0.8, 0.6]);
      ctx.fillStyle = 'rgba(30,15,8,0.35)';
      ctx.fillRect(0, 0, w, 14); ctx.fillRect(0, h - 14, w, 14);
    } else {          // diamond
      ctx.fillStyle = '#3d2a1e';
      ctx.fillRect(0, 0, w, h);
      const s = 64;
      for (let y = -s; y < h + s; y += s) {
        for (let x = -s; x < w + s; x += s) {
          const odd = ((x / s + y / s) & 1) === 0;
          ctx.fillStyle = odd ? '#b38a4f' : '#5e3a26';
          ctx.beginPath();
          ctx.moveTo(x + s / 2, y); ctx.lineTo(x + s, y + s / 2); ctx.lineTo(x + s / 2, y + s); ctx.lineTo(x, y + s / 2);
          ctx.closePath(); ctx.fill();
        }
      }
      noise(ctx, w, h, rand, 18, [1, 0.8, 0.6]);
      ctx.strokeStyle = '#2a1a12'; ctx.lineWidth = 26; ctx.strokeRect(13, 13, w - 26, h - 26);
    }
  });
}

// --- Checkered tile floor ------------------------------------------------------------
// One tile = 8 x 8 squares; repeat set by the caller.
export function checkerFloorTexture([dark, light]) {
  const rand = makeRandom(61);
  return canvasTexture(512, 512, (ctx, w, h) => {
    const n = 8;
    const s = w / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        ctx.fillStyle = (x + y) % 2 ? light : dark;
        ctx.fillRect(x * s, y * s, s, s);
      }
    }
    noise(ctx, w, h, rand, 12);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(w, i * s); ctx.stroke();
    }
  }, { repeat: true, anisotropy: 8 });
}

// --- Posters -------------------------------------------------------------------------
// Vintage pool-hall style, 512 x 720 (portrait, 5:7).
function ball(ctx, id, x, y, r) {
  const color = id === 0 ? '#f6f1e4' : BALL_COLORS[id > 8 ? id - 8 : id];
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.closePath();
  if (id > 8) {
    ctx.fillStyle = '#f6f1e4'; ctx.fill();
    ctx.clip(); ctx.fillStyle = color; ctx.fillRect(x - r, y - r * 0.5, 2 * r, r);
  } else { ctx.fillStyle = color; ctx.fill(); }
  ctx.restore();
  if (id) {
    ctx.fillStyle = '#f6f1e4';
    ctx.beginPath(); ctx.arc(x, y, r * 0.46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = `bold ${Math.round(r * 0.62)}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(id), x, y + r * 0.04);
  }
  // highlight
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x - r * 0.35, y - r * 0.4, r * 0.8);
  g.addColorStop(0, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function agedPaper(ctx, w, h, color, rand) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  noise(ctx, w, h, rand, 14);
  const g = ctx.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.85);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(40,20,5,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function title(ctx, text, x, y, size, color, font = 'Georgia, "Times New Roman", serif', maxW = 440) {
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y, maxW);
}

export function posterTexture(art) {
  const rand = makeRandom(71 + art.length * 13);
  return canvasTexture(512, 720, (ctx, w, h) => {
    if (art === 'eightball') {
      agedPaper(ctx, w, h, '#e6d6b0', rand);
      ctx.strokeStyle = '#3a2414'; ctx.lineWidth = 6; ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.lineWidth = 2; ctx.strokeRect(36, 36, w - 72, h - 72);
      title(ctx, 'EIGHT', w / 2, 110, 84, '#7a1f1f');
      title(ctx, 'BALL', w / 2, 190, 84, '#7a1f1f');
      ball(ctx, 8, w / 2, 395, 140);
      title(ctx, 'billiards · est. 1926', w / 2, 600, 30, '#3a2414');
      title(ctx, '★  ★  ★', w / 2, 650, 26, '#7a1f1f');
    } else if (art === 'rack') {
      agedPaper(ctx, w, h, '#8a2a24', rand);
      title(ctx, 'RACK ’EM', w / 2, 100, 78, '#f2d9a0');
      const r = 30;
      const ids = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
      let k = 0;
      for (let row = 0; row < 5; row++) {
        for (let i = 0; i <= row; i++) {
          ball(ctx, ids[k++], w / 2 + (i - row / 2) * r * 2.05, 220 + row * r * 1.8, r);
        }
      }
      // wooden triangle
      ctx.strokeStyle = '#d9a25a'; ctx.lineWidth = 10; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(w / 2, 170); ctx.lineTo(w / 2 + 5 * r * 1.1 + 10, 220 + 4 * r * 1.8 + 45);
      ctx.lineTo(w / 2 - 5 * r * 1.1 - 10, 220 + 4 * r * 1.8 + 45); ctx.closePath(); ctx.stroke();
      title(ctx, 'NINE-FOOT TABLES · OPEN LATE', w / 2, 600, 26, '#f2d9a0');
      title(ctx, 'RACK ’EM UP', w / 2, 650, 34, '#f2d9a0');
    } else if (art === 'club') {
      agedPaper(ctx, w, h, '#1f4a33', rand);
      ctx.strokeStyle = '#d9b56a'; ctx.lineWidth = 4;
      for (let i = 0; i < 9; i++) {            // art-deco fan
        const a = Math.PI + (i / 8) * Math.PI;
        ctx.beginPath(); ctx.moveTo(w / 2, 360); ctx.lineTo(w / 2 + Math.cos(a) * 220, 360 + Math.sin(a) * 220); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(w / 2, 360, 220, Math.PI, 0); ctx.stroke();
      ctx.beginPath(); ctx.arc(w / 2, 360, 120, Math.PI, 0); ctx.stroke();
      ball(ctx, 0, w / 2 - 60, 330, 34);
      ball(ctx, 9, w / 2 + 50, 300, 34);
      title(ctx, 'CORNER', w / 2, 90, 66, '#f2d9a0');
      title(ctx, 'POCKET', w / 2, 160, 66, '#f2d9a0');
      ctx.fillStyle = '#d9b56a'; ctx.fillRect(70, 395, w - 140, 6);
      title(ctx, 'CLUB', w / 2, 470, 96, '#d9b56a');
      title(ctx, 'members & guests', w / 2, 560, 30, '#f2d9a0');
      title(ctx, '◆ ◆ ◆', w / 2, 620, 26, '#d9b56a');
    } else if (art === 'chalk') {
      agedPaper(ctx, w, h, '#22304d', rand);
      // crossed cues
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(w / 2, 360);
        ctx.rotate(s * 0.55);
        ctx.fillStyle = '#e8d2a2'; ctx.fillRect(-7, -260, 14, 330);
        ctx.fillStyle = '#3a1f12'; ctx.fillRect(-11, 70, 22, 190);
        ctx.fillStyle = '#f6f1e4'; ctx.fillRect(-7, -266, 14, 10);
        ctx.fillStyle = '#2a4fa0'; ctx.fillRect(-7, -276, 14, 10);
        ctx.restore();
      }
      // chalk cube
      ctx.fillStyle = '#2f6fd0'; ctx.fillRect(w / 2 - 45, 330, 90, 70);
      ctx.fillStyle = '#5a9af0'; ctx.beginPath(); ctx.moveTo(w / 2 - 45, 330); ctx.lineTo(w / 2 - 20, 310);
      ctx.lineTo(w / 2 + 70, 310); ctx.lineTo(w / 2 + 45, 330); ctx.closePath(); ctx.fill();
      title(ctx, 'CHALK UP', w / 2, 110, 80, '#f2d9a0');
      title(ctx, 'every shot, every time', w / 2, 600, 30, '#f2d9a0');
    } else {          // sunset (abstract, not pool)
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#f2c26b'); g.addColorStop(0.55, '#e0703a'); g.addColorStop(1, '#5a2234');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fbe3b0';
      ctx.beginPath(); ctx.arc(w / 2, 330, 110, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = `rgba(60,20,40,${0.35 + i * 0.15})`;
        ctx.beginPath(); ctx.moveTo(0, 430 + i * 60);
        for (let x = 0; x <= w; x += 32) ctx.lineTo(x, 430 + i * 60 + Math.sin(x * 0.02 + i) * 18);
        ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
      }
      noise(ctx, w, h, rand, 10);
    }
  });
}

// --- Neon sign --------------------------------------------------------------------------
// Drawn into an existing canvas texture (redrawn when text or color change).
export function drawNeon(tex, text, color, off) {
  const c = tex.image;
  const ctx = c.getContext('2d');
  const w = c.width;
  const h = c.height;
  ctx.clearRect(0, 0, w, h);
  let size = 150;
  ctx.font = `italic bold ${size}px "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive`;
  const tw = ctx.measureText(text).width;
  if (tw > w - 80) {
    size = Math.floor(size * (w - 80) / tw);
    ctx.font = `italic bold ${size}px "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (off) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 7;
    ctx.strokeText(text, w / 2, h / 2);
  } else {
    // Wide soft glow, tighter glow, then the bright tube core.
    ctx.shadowColor = color;
    ctx.shadowBlur = 50;
    ctx.strokeStyle = color;
    ctx.lineWidth = 14;
    ctx.strokeText(text, w / 2, h / 2);
    ctx.shadowBlur = 18;
    ctx.strokeText(text, w / 2, h / 2);
    ctx.shadowBlur = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.strokeText(text, w / 2, h / 2);
    ctx.shadowBlur = 0;
  }
  tex.needsUpdate = true;
}

// --- Photo-frame placeholder ------------------------------------------------------------
// Shared by every empty frame (one texture, cover-fitted by UV like a photo).
export function photoPlaceholderTexture() {
  const rand = makeRandom(83);
  return canvasTexture(512, 512, (ctx, w, h) => {
    agedPaper(ctx, w, h, '#d9ccb2', rand);
    ctx.strokeStyle = 'rgba(90,60,40,0.55)';
    ctx.lineWidth = 6;
    ctx.setLineDash([18, 12]);
    ctx.strokeRect(70, 70, w - 140, h - 140);
    ctx.setLineDash([]);
    // little mountains + sun icon
    ctx.fillStyle = 'rgba(90,60,40,0.55)';
    ctx.beginPath(); ctx.moveTo(150, 300); ctx.lineTo(215, 215); ctx.lineTo(260, 265); ctx.lineTo(300, 230);
    ctx.lineTo(362, 300); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(320, 180, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a3c28';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('Add a photo', w / 2, 350);
    ctx.font = '24px sans-serif';
    ctx.fillText('Room panel on the 2D page', w / 2, 392, w - 160);
  });
}

// --- Jukebox front -----------------------------------------------------------------------
export function jukeboxTexture() {
  return canvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#2a120c';
    ctx.fillRect(0, 0, w, h);
    // arched glowing window
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#ff6a3a'); g.addColorStop(0.5, '#ffd86a'); g.addColorStop(1, '#ff6a3a');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(20, 230); ctx.lineTo(20, 120); ctx.arc(w / 2, 120, w / 2 - 20, Math.PI, 0);
    ctx.lineTo(w - 20, 230); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(60,20,10,0.75)';
    ctx.beginPath(); ctx.moveTo(48, 222); ctx.lineTo(48, 128); ctx.arc(w / 2, 128, w / 2 - 48, Math.PI, 0);
    ctx.lineTo(w - 48, 222); ctx.closePath(); ctx.fill();
    // record titles
    ctx.fillStyle = '#ffe6b0';
    for (let i = 0; i < 5; i++) ctx.fillRect(66, 110 + i * 22, w - 132, 8);
    // grille
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(24, 270, w - 48, 200);
    ctx.fillStyle = '#2a120c';
    for (let y = 280; y < 465; y += 14) ctx.fillRect(34, y, w - 68, 6);
    // side tubes
    ctx.fillStyle = '#ff9a4a';
    ctx.fillRect(4, 230, 12, 260); ctx.fillRect(w - 16, 230, 12, 260);
  });
}

// --- Chalkboard ------------------------------------------------------------------------------
// tally: { names: [a, b], wins: [n, n], last: ISO | null }
const CHALK = '#f2efe6';
const CHALK_FONT = '"Segoe Print", "Chalkboard SE", "Comic Sans MS", "Bradley Hand", cursive';

export function drawChalkboard(ctx, w, h, { names, wins, last }) {
  const rand = makeRandom(97);
  // Slate with old smudges.
  ctx.fillStyle = '#1f2b25';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(220,230,220,${0.015 + rand() * 0.03})`;
    ctx.beginPath();
    ctx.ellipse(rand() * w, rand() * h, 60 + rand() * 160, 20 + rand() * 50, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = CHALK;
  ctx.fillStyle = CHALK;
  ctx.lineCap = 'round';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'center';
  ctx.font = `bold 56px ${CHALK_FONT}`;
  ctx.fillText('ALL-TIME', w / 2, 52);
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(w / 2 - 170, 88); ctx.lineTo(w / 2 + 170, 90); ctx.stroke();

  const leader = wins[0] === wins[1] ? -1 : wins[0] > wins[1] ? 0 : 1;
  const rowTop = [118, 118 + (h - 190) / 2];
  const rowH = (h - 190) / 2;
  for (let i = 0; i < 2; i++) {
    const y = rowTop[i];
    // name
    ctx.textAlign = 'left';
    ctx.fillStyle = CHALK;
    ctx.font = `bold 52px ${CHALK_FONT}`;
    const nx = 40;
    ctx.fillText(names[i], nx + (leader === i ? 62 : 0), y + 34, 560);
    if (leader === i) drawCrown(ctx, nx + 26, y + 34);
    // total
    ctx.textAlign = 'right';
    ctx.font = `bold 96px ${CHALK_FONT}`;
    ctx.fillStyle = leader === i ? '#ffe08a' : CHALK;
    ctx.fillText(String(wins[i]), w - 40, y + rowH / 2 + 10);
    // tally marks
    drawTally(ctx, wins[i], nx, y + 74, w - 240 - nx, rowH - 86, makeRandom(131 + i * 17));
    if (i === 0) {
      ctx.strokeStyle = 'rgba(242,239,230,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(30, y + rowH - 4); ctx.lineTo(w - 30, y + rowH - 2); ctx.stroke();
    }
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(242,239,230,0.8)';
  ctx.font = `30px ${CHALK_FONT}`;
  ctx.fillText(last ? `Last game: ${formatDate(last)}` : 'No games yet — rack ’em!', w / 2, h - 40, w - 60);

  chalkify(ctx, w, h, rand);
}

function drawCrown(ctx, x, y) {
  ctx.save();
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath();
  ctx.moveTo(x - 24, y + 16); ctx.lineTo(x - 26, y - 14); ctx.lineTo(x - 12, y);
  ctx.lineTo(x, y - 20); ctx.lineTo(x + 12, y); ctx.lineTo(x + 26, y - 14); ctx.lineTo(x + 24, y + 16);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

// Groups of five: four strokes and a slash. Wraps into rows; if there are
// more than fit, the last group slot says "+N".
function drawTally(ctx, n, x0, y0, wAvail, hAvail, rand) {
  const groupW = 84;
  const rowH = 62;
  const perRow = Math.max(1, Math.floor(wAvail / groupW));
  const rows = Math.max(1, Math.floor(hAvail / rowH));
  const maxGroups = perRow * rows;
  let groups = Math.ceil(n / 5);
  let extra = 0;
  if (groups > maxGroups) {
    extra = n - (maxGroups - 1) * 5;
    groups = maxGroups - 1;
  }
  ctx.strokeStyle = CHALK;
  ctx.lineWidth = 5;
  for (let g = 0; g < groups; g++) {
    const gx = x0 + (g % perRow) * groupW;
    const gy = y0 + Math.floor(g / perRow) * rowH;
    const marks = Math.min(5, n - g * 5);
    for (let k = 0; k < Math.min(4, marks); k++) {
      const mx = gx + 8 + k * 14 + (rand() - 0.5) * 3;
      ctx.beginPath();
      ctx.moveTo(mx + (rand() - 0.5) * 4, gy + 4);
      ctx.lineTo(mx + (rand() - 0.5) * 4, gy + 48);
      ctx.stroke();
    }
    if (marks === 5) {
      ctx.beginPath();
      ctx.moveTo(gx - 2, gy + 40 + (rand() - 0.5) * 4);
      ctx.lineTo(gx + 64, gy + 12 + (rand() - 0.5) * 4);
      ctx.stroke();
    }
  }
  if (extra) {
    const g = groups;
    ctx.fillStyle = CHALK;
    ctx.textAlign = 'left';
    ctx.font = `bold 34px ${CHALK_FONT}`;
    ctx.fillText(`+${extra}`, x0 + (g % perRow) * groupW, y0 + Math.floor(g / perRow) * rowH + 28);
  }
}

// Knock random specks out of the chalk so it looks dusty, not printed.
function chalkify(ctx, w, h, rand) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(31,43,37,0.55)';
  for (let i = 0; i < 2600; i++) ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2.5, 1 + rand() * 2);
  ctx.restore();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
