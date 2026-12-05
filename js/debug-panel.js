// debug-panel.js
// -----------------------------------------------------------------------------
// Desktop tuning panel: sliders that edit the LIVE physics TUNING object, so
// changes apply on the very next substep. Tuning is play, not code edits.
//
// When a set of values feels right, copy them from the "Copy values" button
// into TUNING_DEFAULTS in js/physics.js to make them permanent.
//
// Also shows FPS, draw calls, ball speeds and the last shot's event summary
// (a live view of the events API Phase 4 rules will consume).
// Toggle with the T key. Hidden while in VR.
// -----------------------------------------------------------------------------

import { TUNING_DEFAULTS } from './physics.js';

// [key, label, min, max, step, help]
const SLIDERS = [
  ['rollingFriction', 'Cloth speed (rolling μ)', 0.004, 0.030, 0.0005, 'lower = faster cloth, balls roll further'],
  ['slidingFriction', 'Sliding friction μ', 0.08, 0.35, 0.01, 'how quickly spin "takes" on the cloth'],
  ['spinFriction', 'Spin decay (sidespin μ)', 0.002, 0.05, 0.0005, 'higher = english dies sooner'],
  ['ballRestitution', 'Ball restitution', 0.80, 1.00, 0.005, '1 = perfectly bouncy'],
  ['ballFriction', 'Throw (ball friction μ)', 0.0, 0.15, 0.005, '0 = no throw on cut shots'],
  ['cushionRestitution', 'Cushion restitution', 0.55, 0.95, 0.01, 'lively vs dead rails'],
  ['cushionFriction', 'Cushion friction μ', 0.0, 0.45, 0.01, 'how much english bends rebounds'],
];

export function createDebugPanel({ world, renderer }) {
  const panel = document.createElement('div');
  panel.id = 'debug-panel';
  panel.innerHTML = `
    <div class="dp-head"><b>Physics tuning</b> <span class="dp-hint">T to hide</span></div>
    <div class="dp-sliders"></div>
    <div class="dp-buttons">
      <button type="button" data-act="reset">Reset defaults</button>
      <button type="button" data-act="copy">Copy values</button>
    </div>
    <div class="dp-stats"></div>
    <div class="dp-shot"></div>`;
  document.body.appendChild(panel);

  const sliderBox = panel.querySelector('.dp-sliders');
  const inputs = {};
  const decimals = (step) => Math.max(0, -Math.floor(Math.log10(step)));
  for (const [key, label, min, max, step, help] of SLIDERS) {
    const row = document.createElement('label');
    row.className = 'dp-row';
    row.title = help;
    row.innerHTML = `<span class="dp-label">${label}</span>
      <input type="range" min="${min}" max="${max}" step="${step}">
      <span class="dp-val"></span>`;
    const input = row.querySelector('input');
    const val = row.querySelector('.dp-val');
    const show = () => { val.textContent = Number(world.tuning[key]).toFixed(decimals(step)); };
    input.value = world.tuning[key];
    show();
    input.addEventListener('input', () => {
      world.tuning[key] = Number(input.value);
      show();
    });
    inputs[key] = { input, show };
    sliderBox.appendChild(row);
  }

  panel.querySelector('[data-act="reset"]').addEventListener('click', () => {
    for (const [key] of SLIDERS) {
      world.tuning[key] = TUNING_DEFAULTS[key];
      inputs[key].input.value = TUNING_DEFAULTS[key];
      inputs[key].show();
    }
  });
  panel.querySelector('[data-act="copy"]').addEventListener('click', async (e) => {
    const text = SLIDERS.map(([k]) => `  ${k}: ${world.tuning[k]},`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      e.target.textContent = 'Copied!';
    } catch {
      console.log(text);
      e.target.textContent = 'See console';
    }
    setTimeout(() => { e.target.textContent = 'Copy values'; }, 1200);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 't' && !(e.target instanceof HTMLInputElement)) {
      panel.classList.toggle('collapsed');
    }
  });

  // --- shot event log ---------------------------------------------------------
  const shotEl = panel.querySelector('.dp-shot');
  let live = [];
  const name = (id) => (id === 0 ? 'cue' : id === null ? '—' : String(id));
  world.on('shotStart', (e) => {
    live = [`shot ${e.shot}: ${e.cueSpeed.toFixed(2)} m/s`];
    shotEl.textContent = live.join(' · ');
  });
  world.on('firstContact', (e) => { live.push(`first hit ${name(e.ballId)}`); shotEl.textContent = live.join(' · '); });
  world.on('pocket', (e) => { live.push(`${name(e.ballId)} in ${e.pocketKind}`); shotEl.textContent = live.join(' · '); });
  world.on('shotEnd', (e) => {
    shotEl.textContent = `Last shot — first contact: ${name(e.firstContact)}; `
      + `pocketed: ${e.pocketed.length ? e.pocketed.map(name).join(', ') : 'none'}; `
      + `rail after contact: ${e.railAfterFirstContact ? 'yes' : 'no'}; `
      + `scratch: ${e.cuePocketed ? 'YES' : 'no'}`
      + `${e.offTable.length ? `; off table: ${e.offTable.map(name).join(', ')}` : ''}`;
  });

  // --- stats ---------------------------------------------------------------------
  const statsEl = panel.querySelector('.dp-stats');
  let acc = 0;
  let frames = 0;
  let peak = 0;
  function update(dt) {
    frames++;
    acc += dt;
    const cue = world.balls[0];
    peak = Math.max(peak, world.maxSpeed());
    if (acc < 0.25) return;
    const cueSpeed = cue.active ? Math.hypot(cue.vx, cue.vy) : 0;
    statsEl.textContent = `FPS ${Math.round(frames / acc)} · draw calls ${renderer.info.render.calls}`
      + ` · cue ${cueSpeed.toFixed(2)} m/s · fastest ${peak.toFixed(2)} m/s`
      + ` · ${world.allAsleep() ? 'at rest' : 'moving'}`;
    acc = 0;
    frames = 0;
    peak = 0;
  }

  return { update };
}
