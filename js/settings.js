// settings.js
// -----------------------------------------------------------------------------
// Player preferences that survive reloads (localStorage). Small and flat on
// purpose; anything game-state related does NOT belong here.
// -----------------------------------------------------------------------------

const KEY = 'vrpool.settings.v1';

const DEFAULTS = Object.freeze({
  cueMode: 'two',       // 'two' = two-handed realistic, 'one' = one-handed assist
  aimGuide: true,       // aim guide line on/off
  seated: false,        // seated play: lift the viewpoint
  seatedLift: 0.45,     // meters, measured when the player switches to seated
});

export function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* blocked */ }
  const s = { ...DEFAULTS, ...saved };
  s.save = () => {
    const { save, ...plain } = s;
    try { localStorage.setItem(KEY, JSON.stringify(plain)); } catch { /* blocked */ }
  };
  return s;
}
