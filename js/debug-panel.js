// debug-panel.js
// -----------------------------------------------------------------------------
// Desktop tuning panel: sliders that edit the LIVE physics TUNING object, so
// changes apply on the very next substep. Tuning is play, not code edits.
//
// When a set of values feels right, copy them from the "Copy values" button
// into TUNING_DEFAULTS in js/physics.js (physics) and CUE_TUNING_DEFAULTS in
// js/cue-math.js (cue), and AI_TUNING_DEFAULTS in js/ai.js (CPU levels), to
// make them permanent.
//
// Shot log: "Replay last shot" puts the balls back and re-plays the last
// shot exactly; "Copy shot JSON" copies it for a bug report.
//
// Also shows FPS, draw calls, ball speeds and the last shot's event summary
// (a live view of the events API Phase 4 rules will consume).
// Toggle with the T key. Hidden while in VR.
// -----------------------------------------------------------------------------

import { TUNING_DEFAULTS } from './physics.js';
import { CUE_TUNING_DEFAULTS } from './cue-math.js';
import { AI_TUNING_DEFAULTS } from './ai.js';

// Cue feel sliders (edit the live CUE tuning object).
// [key, label, min, max, step, help]
const CUE_SLIDERS = [
  ['maxBallSpeed', 'Max cue ball speed (m/s)', 4, 11, 0.5, 'hardest possible shot'],
  ['onePullFull', 'VR pull-back for full power (m)', 0.1, 0.5, 0.01, 'simple cue: how far to pull the controller back'],
  ['onePowerCurve', 'Pull-back power curve', 0.8, 2.5, 0.05, 'higher = finer control of soft shots'],
  ['desktopPullFullPx', 'Desktop drag for full power (px)', 80, 500, 10, 'simple cue: mouse drag down for full power'],
  ['aimSmoothing', 'VR aim smoothing (Hz, lower = steadier)', 0.1, 3, 0.05, 'how hard hand tremor is smoothed out'],
  ['aimResponse', 'VR aim response (higher = less lag)', 0, 8, 0.1, 'how fast the aim catches up on purposeful turns'],
  ['strokeFullSpeed', 'Realistic: stroke speed for full power (m/s)', 1.0, 5.0, 0.1, 'lower = less effort for hard shots'],
  ['strokeCurve', 'Realistic: stroke power curve', 0.8, 2.5, 0.05, 'higher = finer control of soft shots'],
];

// Physics sliders (edit the live physics TUNING object).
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

// CPU opponent sliders, per level (edit the live AI tuning object).
// [key, label, min, max, step, help]
const AI_LEVEL_SLIDERS = [
  ['aimSigmaDeg', 'aim wobble (deg)', 0, 4, 0.05, 'gaussian aim error; lower = more accurate'],
  ['speedError', 'speed wobble', 0, 0.5, 0.01, 'gaussian speed error (fraction)'],
  ['safetyBelow', 'plays safe below make chance', 0, 0.6, 0.01, 'Medium/Hard: if no shot is this likely, play a safety'],
];
const AI_LEVELS = ['easy', 'medium', 'hard'];

export function createDebugPanel({ world, renderer, cueTuning, aiTuning = null, onReplay, getLastShot }) {
  const panel = document.createElement('div');
  panel.id = 'debug-panel';
  panel.innerHTML = `
    <div class="dp-head"><b>Tuning</b> <span class="dp-hint">T to hide</span></div>
    <div class="dp-sliders">
      <div class="dp-section">Physics</div>
      <div class="dp-physics"></div>
      <div class="dp-section">Cue</div>
      <div class="dp-cue"></div>
      <div class="dp-ai"></div>
    </div>
    <div class="dp-buttons">
      <button type="button" data-act="reset">Reset defaults</button>
      <button type="button" data-act="copy">Copy values</button>
    </div>
    <div class="dp-buttons">
      <button type="button" data-act="replay">Replay last shot</button>
      <button type="button" data-act="shotjson">Copy shot JSON</button>
    </div>
    <div class="dp-stats"></div>
    <div class="dp-shot"></div>`;
  document.body.appendChild(panel);

  const inputs = [];   // { input, show, target, key, def }
  const decimals = (step) => Math.max(0, -Math.floor(Math.log10(step)));
  function addSliders(box, list, target, defaults) {
    for (const [key, label, min, max, step, help] of list) {
      const row = document.createElement('label');
      row.className = 'dp-row';
      row.title = help;
      row.innerHTML = `<span class="dp-label">${label}</span>
        <input type="range" min="${min}" max="${max}" step="${step}">
        <span class="dp-val"></span>`;
      const input = row.querySelector('input');
      const val = row.querySelector('.dp-val');
      const show = () => {
        input.value = target[key];
        val.textContent = Number(target[key]).toFixed(decimals(step));
      };
      show();
      input.addEventListener('input', () => {
        target[key] = Number(input.value);
        show();
      });
      inputs.push({ show, target, key, def: defaults[key] });
      box.appendChild(row);
    }
  }
  addSliders(panel.querySelector('.dp-physics'), SLIDERS, world.tuning, TUNING_DEFAULTS);
  addSliders(panel.querySelector('.dp-cue'), CUE_SLIDERS, cueTuning, CUE_TUNING_DEFAULTS);
  if (aiTuning) {
    const box = panel.querySelector('.dp-ai');
    for (const lv of AI_LEVELS) {
      const h = document.createElement('div');
      h.className = 'dp-section';
      h.textContent = `CPU — ${lv[0].toUpperCase()}${lv.slice(1)}`;
      box.appendChild(h);
      const list = AI_LEVEL_SLIDERS.filter(([k]) => lv !== 'easy' || k !== 'safetyBelow');   // Easy never plays safe
      addSliders(box, list.map(([k, l, ...rest]) => [k, `${lv}: ${l}`, ...rest]), aiTuning[lv], AI_TUNING_DEFAULTS[lv]);
    }
  }
  const refresh = () => inputs.forEach((i) => i.show());

  panel.querySelector('[data-act="reset"]').addEventListener('click', () => {
    for (const i of inputs) i.target[i.key] = i.def;
    refresh();
  });
  const flash = (btn, text, back) => {
    btn.textContent = text;
    setTimeout(() => { btn.textContent = back; }, 1200);
  };
  panel.querySelector('[data-act="replay"]').addEventListener('click', (e) => {
    flash(e.target, onReplay() ? 'Replaying…' : 'No shot yet', 'Replay last shot');
    refresh();   // replay restores the TUNING the shot was taken with
  });
  panel.querySelector('[data-act="shotjson"]').addEventListener('click', async (e) => {
    const rec = getLastShot();
    if (!rec) { flash(e.target, 'No shot yet', 'Copy shot JSON'); return; }
    const text = JSON.stringify(rec);
    try {
      await navigator.clipboard.writeText(text);
      flash(e.target, 'Copied!', 'Copy shot JSON');
    } catch {
      console.log(text);
      flash(e.target, 'See console', 'Copy shot JSON');
    }
  });
  panel.querySelector('[data-act="copy"]').addEventListener('click', async (e) => {
    const text = '// physics TUNING\n' + SLIDERS.map(([k]) => `  ${k}: ${world.tuning[k]},`).join('\n')
      + '\n// CUE tuning\n' + CUE_SLIDERS.map(([k]) => `  ${k}: ${cueTuning[k]},`).join('\n')
      + (aiTuning ? '\n// AI tuning (js/ai.js AI_TUNING_DEFAULTS)\n' + AI_LEVELS.map((lv) => `  ${lv}: { ${AI_LEVEL_SLIDERS
        .filter(([k]) => lv !== 'easy' || k !== 'safetyBelow').map(([k]) => `${k}: ${aiTuning[lv][k]}`).join(', ')} },`).join('\n') : '');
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

  return { update, refresh };
}
