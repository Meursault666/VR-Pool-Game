// player-panel.js
// -----------------------------------------------------------------------------
// Desktop "Player" panel (bottom-right): switch between
// the two player profiles, rename them, and change every per-player setting
// (js/settings.js). The same settings are in the VR wrist menu. P hides it.
//
// Names are stored only in this browser (localStorage), never in the code.
// Settings also apply to the page itself: text size scales the help panel.
// -----------------------------------------------------------------------------

import { VIGNETTE_STEPS } from './settings.js';

// [field, label, [[value, text]...]] — per-player selects.
const FIELDS = [
  ['move', 'Movement (VR)', [['walk', 'Walk'], ['teleport', 'Teleport']]],
  ['turn', 'Turning (VR)', [['snap', 'Snap'], ['smooth', 'Smooth']]],
  ['vignette', 'Comfort vignette (VR)', VIGNETTE_STEPS.map((v) => [v, vignetteName(v)])],
  ['aimGuide', 'Aim guide', [['full', 'Full'], ['short', 'Short'], ['off', 'Off']]],
  ['guideThick', 'Guide lines', [[false, 'Thin'], [true, 'Thick']]],
  ['guideContrast', 'Guide colors', [[false, 'Normal'], [true, 'High contrast']]],
  ['textScale', 'Text size', [[1, 'Normal'], [1.4, 'Large']]],
];

export function vignetteName(v) {
  return v <= 0 ? 'Off' : v < 0.5 ? 'Low' : v < 0.85 ? 'Medium' : 'High';
}

export function createPlayerPanel({ settings, onPlaceCueBall, onRoom = null }) {
  const panel = document.createElement('div');
  panel.id = 'player-panel';
  panel.innerHTML = `
    <div class="pp-head"><b>Player</b> <span class="pp-hint">P to hide</span></div>
    <div class="pp-body">
      <div class="pp-players">
        <button type="button" data-player="0"></button>
        <button type="button" data-player="1"></button>
      </div>
      <label class="pp-row"><span>Name</span><input type="text" maxlength="20" class="pp-name"></label>
      <div class="pp-fields"></div>
      <label class="pp-row pp-shared"><span>Cue (both players)</span><select class="pp-cue">
        <option value="simple">Simple</option>
        <option value="realistic">Realistic (experimental, VR)</option>
      </select></label>
      <label class="pp-row pp-shared"><span>Sound (both players)</span><select class="pp-sound">
        <option value="on">On</option>
        <option value="off">Off</option>
      </select></label>
      <button type="button" class="pp-place">Place cue ball (B)</button>
      <button type="button" class="pp-room">Room: decorate, photos, chalkboard (O)</button>
    </div>`;
  document.body.appendChild(panel);

  const fieldsBox = panel.querySelector('.pp-fields');
  const selects = [];
  for (const [field, label, options] of FIELDS) {
    const row = document.createElement('label');
    row.className = 'pp-row';
    row.innerHTML = `<span>${label}</span><select></select>`;
    const sel = row.querySelector('select');
    options.forEach(([value, text], i) => {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = text;
      sel.appendChild(o);
    });
    sel.addEventListener('change', () => {
      settings.player()[field] = options[Number(sel.value)][0];
      settings.changed();
    });
    selects.push({ sel, field, options });
    fieldsBox.appendChild(row);
  }

  const nameInput = panel.querySelector('.pp-name');
  nameInput.addEventListener('input', () => {
    settings.player().name = nameInput.value.slice(0, 20);
    settings.save();
    refreshButtons();
  });
  nameInput.addEventListener('change', () => {
    if (!nameInput.value.trim()) nameInput.value = settings.player().name = `Player ${settings.activePlayer + 1}`;
    settings.changed();
  });
  // Keys typed into the panel must not move the camera or re-rack.
  panel.addEventListener('keydown', (e) => e.stopPropagation());

  for (const b of panel.querySelectorAll('[data-player]')) {
    b.addEventListener('click', () => {
      settings.activePlayer = Number(b.dataset.player);
      settings.changed();
    });
  }
  const cueSel = panel.querySelector('.pp-cue');
  cueSel.addEventListener('change', () => { settings.cueMode = cueSel.value; settings.changed(); });
  const soundSel = panel.querySelector('.pp-sound');
  soundSel.addEventListener('change', () => { settings.sound = soundSel.value === 'on'; settings.changed(); });
  panel.querySelector('.pp-place').addEventListener('click', (e) => { onPlaceCueBall(); e.target.blur(); });
  const roomBtn = panel.querySelector('.pp-room');
  if (onRoom) roomBtn.addEventListener('click', (e) => { onRoom(); e.target.blur(); });
  else roomBtn.remove();

  function refreshButtons() {
    for (const b of panel.querySelectorAll('[data-player]')) {
      const i = Number(b.dataset.player);
      b.textContent = settings.players[i].name || `Player ${i + 1}`;
      b.classList.toggle('active', i === settings.activePlayer);
    }
  }

  function refresh() {
    const p = settings.player();
    refreshButtons();
    if (document.activeElement !== nameInput) nameInput.value = p.name;
    for (const { sel, field, options } of selects) {
      const i = options.findIndex(([v]) => v === p[field]);
      sel.value = String(i >= 0 ? i : 0);
    }
    cueSel.value = settings.cueMode;
    soundSel.value = settings.sound ? 'on' : 'off';
    document.body.style.setProperty('--ts', String(p.textScale));
  }
  settings.onChange(refresh);
  refresh();

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT')) return;
    if (e.key.toLowerCase() === 'p' && !e.repeat) {
      panel.classList.toggle('collapsed');
      document.body.classList.toggle('pp-open', !panel.classList.contains('collapsed'));
    }
  });
  document.body.classList.add('pp-open');   // the tuning panel makes room above

  return { refresh };
}
