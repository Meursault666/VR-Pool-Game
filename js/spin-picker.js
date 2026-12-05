// spin-picker.js
// -----------------------------------------------------------------------------
// Where the cue tip meets the cue ball, as { side, vert } fractions of R
// (+side = right english, +vert = follow, -vert = draw).
//
// createSpinPicker(): the desktop HTML diagram (bottom-left). Click or drag
// on it; "Center" resets. The dashed ring is the miscue limit.
// drawSpinDiagram(): the same picture onto any canvas, used for the small
// diagram floating over the cue ball in VR.
// -----------------------------------------------------------------------------

export function drawSpinDiagram(ctx, size, spin, limit, { dot = true, dotColor = '#c0262d' } = {}) {
  const r = size / 2 - 4;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#f4f1e8';
  ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#999';
  ctx.lineWidth = Math.max(1, size / 120);
  ctx.setLineDash([size / 30, size / 30]);
  ctx.beginPath(); ctx.arc(c, c, r * limit, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.beginPath();
  ctx.moveTo(c - r, c); ctx.lineTo(c + r, c);
  ctx.moveTo(c, c - r); ctx.lineTo(c, c + r);
  ctx.stroke();
  if (dot) {
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(c + spin.side * r, c - spin.vert * r, size / 20, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function describeSpin(spin) {
  const v = spin.vert > 0.02 ? `follow ${Math.round(spin.vert * 100)}%`
    : spin.vert < -0.02 ? `draw ${Math.round(-spin.vert * 100)}%` : 'center';
  const h = spin.side > 0.02 ? `right ${Math.round(spin.side * 100)}%`
    : spin.side < -0.02 ? `left ${Math.round(-spin.side * 100)}%` : '';
  return h ? `${v}, ${h}` : v;
}

export function createSpinPicker({ spin, getLimit }) {
  const picker = document.createElement('div');
  picker.id = 'spin-picker';
  picker.innerHTML = `
    <div class="spin-title">Cue tip (spin)</div>
    <canvas width="120" height="120"></canvas>
    <div class="spin-read"></div>
    <button type="button">Center</button>`;
  document.body.appendChild(picker);
  const pc = picker.querySelector('canvas');
  const readout = picker.querySelector('.spin-read');
  const ctx = pc.getContext('2d');

  function redraw() {
    drawSpinDiagram(ctx, pc.width, spin, getLimit());
    readout.textContent = describeSpin(spin);
  }

  function setFromEvent(e) {
    const rect = pc.getBoundingClientRect();
    const r = rect.width / 2 - 4 * (rect.width / pc.width);
    let a = (e.clientX - rect.left - rect.width / 2) / r;
    let b = -(e.clientY - rect.top - rect.height / 2) / r;
    const lim = getLimit();
    const off = Math.hypot(a, b);
    if (off > lim) { a *= lim / off; b *= lim / off; }
    spin.side = a;
    spin.vert = b;
    redraw();
  }
  let dragging = false;
  pc.addEventListener('pointerdown', (e) => { dragging = true; pc.setPointerCapture(e.pointerId); setFromEvent(e); });
  pc.addEventListener('pointermove', (e) => { if (dragging) setFromEvent(e); });
  pc.addEventListener('pointerup', () => { dragging = false; });
  picker.querySelector('button').addEventListener('click', () => { spin.side = 0; spin.vert = 0; redraw(); });
  redraw();
  return { redraw };
}
