// room-panel.js
// -----------------------------------------------------------------------------
// Desktop "Room" panel (O, or the Room button on the Player panel). Works on
// the Quest browser's 2D page too, before Enter VR:
//
//   Decorate      one dropdown per catalog slot; the room changes as you pick
//                 (that's the preview). Neon text box.
//   Photos        add / replace / remove a photo per frame, the backup
//                 (export / import a photo pack). "Photos stay on this device."
//   Chalkboard    the all-time tally; Reset is tucked inside "More" and asks
//                 to confirm.
// -----------------------------------------------------------------------------

import { CATALOG, NEON_MAX } from './room-save.js';
import { prepareImage, savePhoto, deletePhoto, loadAllPhotos, exportPack, importPack, backupInfo } from './photos.js';
import { formatDate } from './decor-textures.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createRoomPanel({ roomSave, decor, settings }) {
  const panel = document.createElement('div');
  panel.id = 'room-panel';
  panel.className = 'hidden';
  panel.innerHTML = `
    <div class="rp-head"><b>Room</b> <span class="rp-hint">O to close</span>
      <button type="button" class="rp-close" aria-label="Close">✕</button></div>
    <div class="rp-tabs">
      <button type="button" data-tab="decor" class="on">Decorate</button>
      <button type="button" data-tab="photos">Photos</button>
      <button type="button" data-tab="tally">Chalkboard</button>
    </div>
    <div class="rp-page" data-page="decor">
      <div class="rp-slots"></div>
      <label class="rp-row"><span>Neon text</span><input type="text" class="rp-neon" maxlength="${NEON_MAX}"></label>
      <details class="rp-more"><summary>More</summary>
        <button type="button" class="rp-reset-decor">Reset the room to the defaults…</button>
      </details>
    </div>
    <div class="rp-page" data-page="photos" hidden>
      <p class="rp-private">🔒 Photos stay on this device. They are never uploaded.</p>
      <div class="rp-backup">
        <button type="button" class="rp-export">⬇ Save photo backup</button>
        <div class="rp-backup-note"></div>
      </div>
      <div class="rp-frames"></div>
      <div class="rp-import-row">
        <button type="button" class="rp-import">⬆ Load photo backup…</button>
        <span class="rp-small">Moves photos between PC and Quest.</span>
      </div>
      <div class="rp-status" role="status"></div>
      <input type="file" class="rp-file" accept="image/*" hidden>
      <input type="file" class="rp-pack" accept=".json,application/json" hidden>
    </div>
    <div class="rp-page" data-page="tally" hidden>
      <div class="rp-tally"></div>
      <p class="rp-small">Counts racks won in 2 PLAYER games only (never vs the CPU). It follows the
        player slot, so renaming a player keeps their wins.</p>
      <details class="rp-more"><summary>More</summary>
        <button type="button" class="rp-reset-tally">Reset the all-time tally…</button>
      </details>
    </div>`;
  document.body.appendChild(panel);
  // Keys typed into the panel must not move the camera or re-rack.
  panel.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });

  const $ = (sel) => panel.querySelector(sel);
  const status = $('.rp-status');
  const say = (text, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); };

  // --- tabs ----------------------------------------------------------------------------
  function showTab(name) {
    for (const b of panel.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
    for (const p of panel.querySelectorAll('[data-page]')) p.hidden = p.dataset.page !== name;
    if (name === 'photos') refreshPhotos();
  }
  for (const b of panel.querySelectorAll('[data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab));

  // --- decorate -------------------------------------------------------------------------
  const slotsBox = $('.rp-slots');
  const selects = {};
  for (const s of CATALOG) {
    const row = document.createElement('label');
    row.className = 'rp-row';
    row.innerHTML = `<span>${esc(s.name)}</span><select></select>`;
    const sel = row.querySelector('select');
    for (const o of s.options) {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = o.name;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => roomSave.set(s.id, sel.value));
    // Arrow keys on a focused dropdown preview each option as you go.
    selects[s.id] = sel;
    slotsBox.appendChild(row);
  }
  const neonInput = $('.rp-neon');
  neonInput.addEventListener('input', () => { if (neonInput.value.trim()) roomSave.setNeonText(neonInput.value); });
  neonInput.addEventListener('change', () => { roomSave.setNeonText(neonInput.value); neonInput.value = roomSave.neonText; });
  $('.rp-reset-decor').addEventListener('click', () => {
    if (confirm('Put every decoration back to the defaults? (Photos and the chalkboard are not touched.)')) roomSave.resetDecor();
  });

  function refreshDecor() {
    for (const [id, sel] of Object.entries(selects)) sel.value = roomSave.decor[id];
    if (document.activeElement !== neonInput) neonInput.value = roomSave.neonText;
  }

  // --- photos ----------------------------------------------------------------------------
  const framesBox = $('.rp-frames');
  const fileInput = $('.rp-file');
  const packInput = $('.rp-pack');
  let pickFor = null;
  let stored = {};             // frameId -> record
  const thumbs = {};           // frameId -> object URL (revoked on refresh)

  for (const f of decor.frames) {
    const row = document.createElement('div');
    row.className = 'rp-frame';
    row.dataset.frame = f.id;
    row.innerHTML = `<div class="rp-thumb"></div>
      <div class="rp-fname">${esc(f.name)}<small>${f.w > f.h ? 'landscape' : 'portrait'}</small></div>
      <button type="button" class="rp-add">Add photo</button>
      <button type="button" class="rp-remove">Remove</button>`;
    row.querySelector('.rp-add').addEventListener('click', () => { pickFor = f.id; fileInput.value = ''; fileInput.click(); });
    row.querySelector('.rp-remove').addEventListener('click', async () => {
      try {
        await deletePhoto(f.id);
        await decor.setPhoto(f.id, null);
        say(`Removed the photo from “${f.name}”.`);
      } catch (e) { say(e.message || String(e), true); }
      refreshPhotos();
    });
    framesBox.appendChild(row);
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    const id = pickFor;
    if (!file || !id) return;
    say('Adding photo…');
    try {
      const rec = await prepareImage(file);
      await savePhoto(id, rec);
      await decor.setPhoto(id, rec);
      say(`Photo added (${rec.w}×${rec.h}). Remember to save a backup.`);
    } catch (e) {
      say(e.message || String(e), true);
    }
    refreshPhotos();
  });

  $('.rp-export').addEventListener('click', async () => {
    try {
      const n = await exportPack();
      say(n ? `Saved ${n} photo${n === 1 ? '' : 's'} to a backup file (check your Downloads).` : 'No photos to back up yet.');
    } catch (e) { say(e.message || String(e), true); }
    refreshPhotos();
  });
  $('.rp-import').addEventListener('click', () => { packInput.value = ''; packInput.click(); });
  packInput.addEventListener('change', async () => {
    const file = packInput.files && packInput.files[0];
    if (!file) return;
    say('Loading backup…');
    try {
      const ids = await importPack(file, decor.frames.map((f) => f.id));
      const all = await loadAllPhotos();
      for (const id of ids) await decor.setPhoto(id, all[id]);
      say(ids.length ? `Loaded ${ids.length} photo${ids.length === 1 ? '' : 's'} from the backup.` : 'That backup had no photos for these frames.');
    } catch (e) { say(e.message || String(e), true); }
    refreshPhotos();
  });

  async function refreshPhotos() {
    try { stored = await loadAllPhotos(); } catch (e) { stored = {}; say(e.message || String(e), true); }
    for (const url of Object.values(thumbs)) URL.revokeObjectURL(url);
    for (const k of Object.keys(thumbs)) delete thumbs[k];
    for (const row of framesBox.children) {
      const id = row.dataset.frame;
      const rec = stored[id];
      const th = row.querySelector('.rp-thumb');
      if (rec) {
        thumbs[id] = URL.createObjectURL(rec.blob);
        th.style.backgroundImage = `url("${thumbs[id]}")`;
        th.classList.add('has');
      } else {
        th.style.backgroundImage = '';
        th.classList.remove('has');
      }
      row.querySelector('.rp-add').textContent = rec ? 'Replace' : 'Add photo';
      row.querySelector('.rp-remove').disabled = !rec;
    }
    const n = Object.keys(stored).length;
    const b = backupInfo();
    const note = $('.rp-backup-note');
    const exportBtn = $('.rp-export');
    exportBtn.disabled = n === 0;
    const unsaved = n > 0 && b.changed > b.exported;
    exportBtn.classList.toggle('urgent', unsaved);
    note.classList.toggle('warn', unsaved);
    note.textContent = n === 0 ? 'No photos yet.'
      : unsaved ? `⚠ ${n} photo${n === 1 ? '' : 's'} not backed up since the last change. Clearing browser data would lose ${n === 1 ? 'it' : 'them'}.`
        : `Backed up ${formatDate(new Date(b.exported).toISOString())}.`;
  }

  // --- chalkboard -------------------------------------------------------------------------
  function refreshTally() {
    const t = roomSave.tally;
    const names = settings.players.map((p, i) => p.name || `Player ${i + 1}`);
    $('.rp-tally').innerHTML = names.map((n, i) => `<div class="rp-trow"><span>${esc(n)}</span><b>${t.wins[i]}</b></div>`).join('')
      + `<div class="rp-small">${t.last ? `Last game: ${esc(formatDate(t.last))}` : 'No 2-player games yet.'}</div>`;
  }
  $('.rp-reset-tally').addEventListener('click', () => {
    const names = settings.players.map((p, i) => p.name || `Player ${i + 1}`);
    const t = roomSave.tally;
    if (!confirm(`Reset the all-time tally?\n\n${names[0]}: ${t.wins[0]}   ${names[1]}: ${t.wins[1]}\n\nThis wipes both to 0 and can't be undone.`)) return;
    if (!confirm('Really? Both players go back to 0.')) return;
    roomSave.resetTally();
  });

  // --- open / close ---------------------------------------------------------------------------
  const isOpen = () => !panel.classList.contains('hidden');
  function setOpen(on) {
    panel.classList.toggle('hidden', !on);
    document.body.classList.toggle('room-open', on);
    if (on) { refreshDecor(); refreshTally(); if (!$('[data-page="photos"]').hidden) refreshPhotos(); }
  }
  $('.rp-close').addEventListener('click', () => setOpen(false));
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.key.toLowerCase() === 'o' && !e.repeat) setOpen(!isOpen());
    if (e.key === 'Escape' && isOpen()) setOpen(false);
  });

  roomSave.onChange(() => { if (isOpen()) { refreshDecor(); refreshTally(); } });
  settings.onChange(() => { if (isOpen()) refreshTally(); });

  return { open: () => setOpen(true), toggle: () => setOpen(!isOpen()), isOpen, showTab };
}
