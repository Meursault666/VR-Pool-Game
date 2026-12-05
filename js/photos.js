// photos.js
// -----------------------------------------------------------------------------
// Photos for the picture frames, kept ONLY on this device.
//
// - Stored in IndexedDB (database 'vrpool', store 'photos', key = frame id),
//   as a downscaled JPEG blob (long edge at most MAX_EDGE px) plus its size.
// - Never uploaded anywhere: there is no server. The repo ships the frames
//   empty for everyone.
// - Photo pack: one .json file with every photo as a data URL, so photos can
//   move between the PC and the Quest and survive clearing browser data.
//   Importing replaces the frames that are in the pack and leaves the others.
//
// The module asks the browser to keep the storage persistent
// (navigator.storage.persist) the first time a photo is added; the backup
// file is still the real safety net.
// -----------------------------------------------------------------------------

const DB_NAME = 'vrpool';
const STORE = 'photos';
export const MAX_EDGE = 1024;
const JPEG_QUALITY = 0.88;
const PACK_TYPE = 'vrpool-photo-pack';
const BACKUP_KEY = 'vrpool.photos.backup';   // { changed: ms, exported: ms }

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('This browser has no IndexedDB, so photos can’t be stored.')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Could not open photo storage.'));
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    const req = fn(store);
    if (req) req.onsuccess = () => { result = req.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error || new Error('Photo storage error.'));
    t.onabort = () => reject(t.error || new Error('Photo storage was full or blocked.'));
  }));
}

// { frameId: { blob, w, h, added } } for every stored photo.
export async function loadAllPhotos() {
  const out = {};
  await db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, 'readonly');
    const req = t.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      const v = c.value;
      if (v && v.blob instanceof Blob) out[c.key] = v;
      c.continue();
    };
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  }));
  return out;
}

function markChanged() {
  const b = backupInfo();
  b.changed = Date.now();
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(b)); } catch { /* ignore */ }
}
// { changed, exported } in ms (0 = never).
export function backupInfo() {
  try {
    const b = JSON.parse(localStorage.getItem(BACKUP_KEY) || '{}');
    return { changed: Number(b.changed) || 0, exported: Number(b.exported) || 0 };
  } catch { return { changed: 0, exported: 0 }; }
}

export async function savePhoto(frameId, rec) {
  await tx('readwrite', (s) => s.put(rec, frameId));
  markChanged();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* optional */ }
}

export async function deletePhoto(frameId) {
  await tx('readwrite', (s) => s.delete(frameId));
  markChanged();
}

// --- importing a picked image file ----------------------------------------------------
function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file isn’t an image this browser can read.')); };
    img.src = url;
  });
}

// File from <input type=file> -> { blob (JPEG), w, h, added }.
// The browser applies the photo's EXIF rotation when drawing (modern
// browsers do this for <img> by default), so phone photos stand upright.
export async function prepareImage(file) {
  const img = await loadImage(file);
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  if (!w0 || !h0) throw new Error('That image is empty.');
  const k = Math.min(1, MAX_EDGE / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k));
  const h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';           // transparent PNGs get a dark backing
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise((resolve, reject) => c.toBlob(
    (b) => (b ? resolve(b) : reject(new Error('Could not shrink the image.'))), 'image/jpeg', JPEG_QUALITY));
  return { blob, w, h, added: Date.now() };
}

// Blob -> image element ready for a texture.
export const blobToImage = loadImage;

// --- photo pack (backup file) --------------------------------------------------------------
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
function dataURLToBlob(url) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}

// Downloads every stored photo as one file. Returns how many.
export async function exportPack() {
  const all = await loadAllPhotos();
  const frames = {};
  for (const [id, rec] of Object.entries(all)) {
    frames[id] = { w: rec.w, h: rec.h, added: rec.added, data: await blobToDataURL(rec.blob) };
  }
  const n = Object.keys(frames).length;
  if (!n) return 0;
  const pack = { type: PACK_TYPE, v: 1, exported: new Date().toISOString(), frames };
  const file = new Blob([JSON.stringify(pack)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  const d = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  a.download = `vr-pool-photos-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  const b = backupInfo();
  b.exported = Date.now();
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(b)); } catch { /* ignore */ }
  return n;
}

// Reads a pack file and stores its photos. validIds: the frame ids this
// room has (others are skipped). Returns the frame ids imported.
export async function importPack(file, validIds) {
  let pack;
  try { pack = JSON.parse(await file.text()); } catch { throw new Error('That file isn’t a VR Pool photo pack.'); }
  if (!pack || pack.type !== PACK_TYPE || !pack.frames || typeof pack.frames !== 'object') {
    throw new Error('That file isn’t a VR Pool photo pack.');
  }
  const done = [];
  for (const [id, f] of Object.entries(pack.frames)) {
    if (!validIds.includes(id) || !f || typeof f.data !== 'string') continue;
    const blob = dataURLToBlob(f.data);
    if (!blob) continue;
    const w = Number(f.w) || 0;
    const h = Number(f.h) || 0;
    await tx('readwrite', (s) => s.put({ blob, w, h, added: Number(f.added) || Date.now() }, id));
    done.push(id);
  }
  if (done.length) {
    // If every photo here now came from that file, it counts as backed up.
    const here = Object.keys(await loadAllPhotos());
    const b = backupInfo();
    b.changed = Date.now();
    if (here.every((id) => done.includes(id))) b.exported = b.changed;
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify(b)); } catch { /* ignore */ }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* optional */ }
  }
  return done;
}
