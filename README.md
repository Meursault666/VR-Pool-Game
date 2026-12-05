# VR Pool

A VR pool (billiards) game for the Meta Quest 3 browser, built with
Three.js and WebXR. Two players pass one headset back and forth.

**Current state: Phase 3.1 (build 3.3), controls fix.** You get a room, a
regulation 9 ft table, real ball physics with all 16 balls, and ONE simple cue
scheme in VR and on desktop: **point to aim, hold trigger, pull back,
release.** Two player profiles (comfort + readability settings each), teleport
and a comfort vignette, an aim guide (full / short / off), ball in hand after a
scratch, a wrist menu, seated/standing, haptics, and a shot log with replay.
A realistic two-handed cue is still there as an experimental menu option.
There are no rules, sound, scoreboard or decoration yet.

There is no build step and no npm: the files in this folder are the whole site
(Node is only needed to run the physics tests from a terminal, and even that
can be done in a browser instead). Three.js (pinned to **0.187.0**) loads from the jsDelivr CDN through
the import map in `index.html`.

## Files

| File | What it does |
|---|---|
| `index.html` | Page shell, import map, desktop help overlay; the Enter VR button is added by `main.js` |
| `js/main.js` | Renderer, scene graph, render loop, flat ↔ VR switching |
| `js/spec.js` | **Every dimension** (table, ball, room, player), in meters |
| `js/table.js` | The regulation table, built from `SPEC.table` |
| `js/room.js` | Room shell, rug, hanging lamp, fill light |
| `js/locomotion.js` | VR walk or teleport, snap or smooth turn, table placement; desktop mouse + WASD |
| `js/vignette.js` | Comfort vignette (darkens the view's edges while moving with the sticks) |
| `js/ball-in-hand.js` | Placing the cue ball by hand (after a scratch, or any time) |
| `js/placement.js` | Pure rules for where the cue ball may be placed |
| `js/player-panel.js` | Desktop Player panel: switch / rename players, per-player settings |
| `js/physics.js` | **Ball physics.** Pure JS, no Three.js, deterministic. Holds the `TUNING` defaults and documents the events API |
| `js/balls.js` | Draws the 16 balls from physics state, blob shadows, pocket drop animation |
| `js/cue.js` | The cue stick model (one lathe mesh, sized from `SPEC.cue`) |
| `js/cue-control.js` | **All cue input**: simple cue (VR + desktop), realistic two-handed cue, aim view, haptics, the floating spin diagram |
| `js/cue-math.js` | Pure cue math: stroke speed → ball speed, tip contact point, aim prediction, miscue. Holds `CUE_TUNING_DEFAULTS` |
| `js/aim-guide.js` | Aim guide lines and ghost ball |
| `js/wrist-menu.js` | VR wrist menu on the left controller |
| `js/spin-picker.js` | Desktop spin picker and the spin diagram drawing |
| `js/shot-log.js` | Saves the last 50 shots (table layout + strike + tuning) and replays them exactly |
| `js/settings.js` | Saved settings: cue mode + two player profiles (one JSON object in localStorage) |
| `js/debug-panel.js` | Desktop tuning sliders (physics + cue), FPS / speed readout, last-shot summary, replay |
| `js/textures.js` | Procedural canvas textures, including the numbered balls (there are no image files) |
| `test/physics.test.js` | Headless physics tests (`node test/physics.test.js`) |
| `test/cue.test.js` | Cue math, aim guide and replay tests (`node test/cue.test.js`) |
| `test/player.test.js` | Player profiles, settings migration, ball-in-hand spot rules (`node test/player.test.js`) |
| `test/run.html` | Runs all three test files in a browser |
| `test/desktop-smoke.html` | Loads the real game and plays desktop shots and ball in hand with simulated mouse input |
| `js/package.json`, `test/package.json` | Only tell Node these `.js` files are ES modules. No dependencies |

## Controls

**The cue (VR and desktop): point to aim, hold trigger, pull back, release.**

- **VR:** point a controller along the shot, the way you want the cue ball to
  go. The aim is smoothed so a shaky hand doesn't shake the line (tune with
  "VR aim smoothing / response" in the tuning panel). Hold the **trigger**:
  the aim freezes. Pull the
  controller back toward you; the meter on the controller shows power. Release
  to shoot. Bring your hand back to where you started before letting go to
  cancel. While holding, push the **other thumbstick** to set spin (diagram
  over the cue ball).
- **Desktop:** the mouse points. Hold the **left button**, drag the mouse
  **down** (power meter at the bottom), release to shoot. Drag back up to zero
  before releasing to cancel. Spin: click the diagram bottom-left.
- No miscues with this cue: spin stays inside the dashed ring.
- **Realistic cue (experimental)** is in the wrist menu / Player panel: grip
  picks up the cue, your other hand is the bridge, stroke through the ball.

**Quest controllers**

- **Left stick click:** wrist menu. Point with the other controller, pull its
  trigger to choose: switch player, cue (simple / realistic), aim guide
  (full / short / off), move cue ball, seated / standing, and the current
  player's settings page (movement, turning, vignette, guide lines and colors,
  text size).
- **Left stick:** walk, or teleport (push forward to aim the arc, let go to
  jump; red = can't go there). Per player.
- **Right stick:** snap turn (30°) or smooth turn. Per player.
- **A or X:** re-rack. **B or Y:** move the table (grip drags it, twist to
  rotate, stick up/down for height); B or Y again to play. The tag on the left
  controller says which mode you're in.
- **Seated:** sit down first, then pick Seated: it measures how far down your
  head is and lifts the view back to standing height.
- Controllers buzz when the cue hits the ball (stronger for harder shots).

**Desktop keys:** right-drag look, `W A S D` move, `C` aim view (low camera
behind the cue ball; `A`/`D` or arrows turn the aim, `Shift` = fine), `G` aim
guide (full / short / off), `B` move cue ball, `R` re-rack, `P` player panel,
`T` tuning panel, `H` hide help.

## Players

Two players share the headset, so comfort and readability settings are kept
per player: movement (walk / teleport), turning (snap / smooth), comfort
vignette (off / low / medium / high), aim guide (full / short / off), guide
lines (thin / thick), guide colors (normal / high contrast) and text size.
Player 2 starts with the comfort preset (teleport, vignette, thick
high-contrast guide, large text). Switch players in the wrist menu or the
desktop Player panel (Phase 4 will switch on each turn).

Players are called "Player 1" and "Player 2" in the code. To use your names,
type them into the Name box on the Player panel (the 2D page before entering
VR, on the Quest too: settings are saved per browser). Names stay in that
browser only; they never go into the public repo.

## Ball in hand

After a scratch, a ghost cue ball follows where you point (VR) or the mouse
(desktop). White = OK, red = not allowed (off the cloth, in a pocket mouth,
touching a ball). Pull the trigger / click to set it down. You can also pick
the cue ball up any time the balls are still: wrist menu "Move cue ball",
desktop `B` or the Player panel button (Esc or B again puts it back).

## Test on desktop

ES modules don't load from `file://`, so run a tiny local web server
(Python is already on this machine) from this folder:

```powershell
python -m http.server 8000
```

Then open <http://localhost:8000>.

Shots are accepted only when every ball has stopped.

Address options:

- `?autobreak`: breaks automatically one second after loading.
- `?autobreak=settle`: breaks and jumps straight to the end result.
- `?nopanel`: starts with the tuning panel collapsed.
- `?cam=x,z,yaw,pitch`: starts the desktop camera somewhere else (degrees).
- `?debughooks`: exposes the game to `test/desktop-smoke.html` (not for play).

## Shot log and replay

Every shot you take is saved in the browser (the last 50): the full table
layout before the shot, the strike, and the tuning values at the time. In the
tuning panel, **Replay last shot** puts the balls back and replays it exactly.
**Copy shot JSON** copies it, handy for reporting a shot that looked wrong.

## Tuning the physics

The panel on the right (`T`) edits the live physics values, and changes apply
to the very next shot. Cloth speed is the one you'll feel most. Once a set of
values feels right, press **Copy values** and paste them over the matching
lines in `TUNING_DEFAULTS` in `js/physics.js` (physics) or
`CUE_TUNING_DEFAULTS` in `js/cue-math.js` (cue feel: stroke speed for full
power, power curve, one-handed pull) to make them permanent. Every value there
is commented with what it does.

## Tests

With Node.js installed, run from this folder:

```powershell
node test/physics.test.js
```

```powershell
node test/cue.test.js
```

```powershell
node test/player.test.js
```

Without Node, start the local server (above) and open
<http://localhost:8000/test/run.html>. It runs all three test files in the
browser. <http://localhost:8000/test/desktop-smoke.html> loads the real game
and, with simulated mouse input, cancels a shot, takes one, replays it and
places the cue ball by hand.

The physics tests cover a stop shot, follow, draw, english changing a rail
rebound, cut-shot throw, pocketing and a near miss, a full break, determinism,
and clean stopping. The cue tests cover stroke → speed, the tip contact point
(spin), miscue limits, the aim guide matching the real physics, and replay
being exact. The player tests cover default profiles, migrating Phase 3
settings, save/reload, bad saved data, and the ball-in-hand spot rules.

## Deploy: public GitHub repo → GitHub Pages

WebXR only works over HTTPS. GitHub Pages serves a public repo over HTTPS for
free and republishes on every push. The game uses relative paths only, so it
works from the `/<repo-name>/` sub-address GitHub Pages gives it.

`.gitignore` keeps the local `phase*.txt` prompt files out of the repo.

### 1. Publish the folder with GitHub Desktop

1. **File → Add local repository…**, choose this folder, then click
   **create a repository** when it says the folder isn't a repository yet.
2. **Name:** `vr-pool` (or your choice). Leave **Initialize with a README**
   unchecked, and set **Git ignore** and **License** to None. Click
   **Create repository**: this makes the first commit.
3. Click **Publish repository**, **uncheck** "Keep this code private", and
   publish.

### 2. Turn on GitHub Pages

1. On github.com, open the repo, then **Settings → Pages**.
2. **Source:** Deploy from a branch. **Branch:** `main`, folder `/ (root)`.
   Click **Save**.
3. After a minute or two the page shows the address:
   `https://<your-username>.github.io/<repo-name>/`

### Updating

In GitHub Desktop: write a short summary, **Commit to main**, then
**Push origin**. GitHub Pages republishes within a minute or two (check the
repo's **Actions** tab to see the deploy finish).

## Test on Quest 3

1. On the Quest, open the **Meta Quest Browser** and go to
   `https://<your-username>.github.io/<repo-name>/`.
2. Press **ENTER VR** at the bottom of the page and allow the permission prompt.
3. Stand where the table looks right. If the cloth isn't at about waist height,
   switch to PLACE TABLE (B/Y) and adjust it with grip + stick.
4. To leave, press the Meta button and choose to exit, or take off the headset.

GitHub Pages lets browsers cache files for up to about 10 minutes. If the
headset shows an old version after a deploy, add `?v=2` (any new number) to
the end of the URL.

The help panel's last line, **Build: …**, shows which game scripts actually
loaded (also in the title of the VR wrist menu). Every script is loaded with
the build number attached, so a new build never runs with old cached
scripts. When releasing, bump the `?v=` numbers in `index.html` and `BUILD` in
`js/main.js` together.

## Phase 3.1 acceptance checklist (controls fix)

- [ ] Fresh load (cleared storage): simple cue is active, no menu visit
      needed. Point, hold trigger, pull, release = shot. No miscues.
- [ ] Desktop: pull back + release shoots, power meter visible, flick gesture gone
- [ ] Player 1 / Player 2 toggle swaps movement, turn style, vignette, guide
      thickness, text size instantly; survives reload
- [ ] Teleport works; vignette visibly tunnels during stick movement
- [ ] Aim guide full / short / off per player
- [ ] Scratch → place cue ball by hand; invalid spots rejected
- [ ] Help panel describes one simple scheme
- [ ] Realistic cue still selectable in the menu, off by default
- [ ] Tests still pass; 72 Hz in the headset

## Phase 3 acceptance checklist (original; two-handed is now "realistic")

- [ ] Two-handed: grip picks up the cue, other grip locks the bridge, a stroke
      through the ball shoots; soft and hard strokes feel different
- [ ] Hitting off-center gives spin (draw, follow, english); too far off = miscue
- [ ] One-handed: trigger, pull back, release shoots with matching power
- [ ] Wrist menu opens on left stick click; cue mode, aim guide and
      seated/standing all work and are remembered after reload
- [ ] Seated mode: sitting in a chair, the view is at standing height and the
      table is reachable
- [ ] Aim guide line matches where the object ball actually goes
- [ ] Haptic buzz on contact, stronger for harder shots
- [ ] Desktop: mouse stroke shoots, `C` aim view, `G` guide, spin picker
- [ ] Replay last shot reproduces it exactly
- [ ] `node test/cue.test.js` passes
- [ ] Smooth frame rate in the headset with the cue and guide showing

## Phase 2 acceptance checklist

- [ ] Break on desktop: rack spreads like real pool, balls reach rails,
      no tunneling, no balls stuck overlapping
- [ ] Draw shot pulls the cue ball back; follow shot rolls through;
      english visibly changes rebound off a cushion
- [ ] Cut shots show slight throw; straight shots stop dead
- [ ] Balls pocket cleanly; near misses lip out; scratch is possible
- [ ] Balls come to a clean stop; shot-end event fires
- [ ] Debug sliders change feel live (cloth speed especially)
- [ ] `node test/physics.test.js` passes
- [ ] VR: break in the headset, smooth frame rate, balls look right

## Phase 1 acceptance checklist

- [ ] Page loads on desktop; room and table visible; mouse/WASD works
- [ ] Enter VR works in Quest 3 browser; room scale feels right standing at the
      table (table height ~waist, balls correct size)
- [ ] Table placement: grab, move, rotate, height adjust, release
- [ ] Controller walk + snap turn; can't walk through walls
- [ ] Trigger strike rolls the ball; it bounces off cushions and stops
- [ ] Smooth frame rate in headset, no judder when turning head
- [ ] README deploy steps actually work (public repo → GitHub Pages; the
      original spec said private repo → Cloudflare Pages, changed by choice)
