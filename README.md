# VR Pool

A VR pool (billiards) game for the Meta Quest 3 browser, built with
Three.js and WebXR. Two players pass one headset back and forth.

**Current state: Phase 3 cue.** You get a room, a regulation 9 ft table,
movement, real ball physics with all 16 balls, a real cue stick (two-handed or
one-handed in VR, mouse stroke on desktop), an aim guide, a wrist menu with a
seated/standing option, haptics, and a shot log with replay. There are no
rules, sound, scoreboard or decoration yet.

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
| `js/locomotion.js` | VR walk / snap turn / table placement, and desktop mouse + WASD |
| `js/physics.js` | **Ball physics.** Pure JS, no Three.js, deterministic. Holds the `TUNING` defaults and documents the events API |
| `js/balls.js` | Draws the 16 balls from physics state, blob shadows, pocket drop animation |
| `js/cue.js` | The cue stick model (one lathe mesh, sized from `SPEC.cue`) |
| `js/cue-control.js` | **All cue input**: VR two-handed / one-handed, desktop mouse stroke, aim view, haptics, the floating spin diagram |
| `js/cue-math.js` | Pure cue math: stroke speed → ball speed, tip contact point, aim prediction, miscue. Holds `CUE_TUNING_DEFAULTS` |
| `js/aim-guide.js` | Aim guide lines and ghost ball |
| `js/wrist-menu.js` | VR wrist menu on the left controller |
| `js/spin-picker.js` | Desktop spin picker and the spin diagram drawing |
| `js/shot-log.js` | Saves the last 50 shots (table layout + strike + tuning) and replays them exactly |
| `js/settings.js` | Saved player settings (cue mode, aim guide, seated/standing) |
| `js/debug-panel.js` | Desktop tuning sliders (physics + cue), FPS / speed readout, last-shot summary, replay |
| `js/textures.js` | Procedural canvas textures, including the numbered balls (there are no image files) |
| `test/physics.test.js` | Headless physics tests (`node test/physics.test.js`) |
| `test/cue.test.js` | Cue math, aim guide and replay tests (`node test/cue.test.js`) |
| `test/run.html` | Runs both test files in a browser |
| `test/desktop-smoke.html` | Loads the real game and plays one desktop shot with simulated mouse input |
| `js/package.json`, `test/package.json` | Only tell Node these `.js` files are ES modules. No dependencies |

## Controls

**Desktop**

- **Aim:** move the mouse over the table; the cue follows.
- **Shoot:** hold the left button, pull the mouse *down* (draws the cue back),
  then push it *up* through the ball. The speed of the push sets the power.
- **Right-drag** to look around; `W A S D` to move.
- `C` aim view: a low camera behind the cue ball. `A`/`D` or the arrow keys
  turn the aim; hold `Shift` for fine aim. `C` again to go back.
- `G` toggles the aim guide (white line to the ghost ball, yellow = where the
  object ball goes, blue = where the cue ball goes).
- **Spin:** click or drag on the cue-ball diagram at the bottom-left. Up =
  follow, down = draw, left/right = english. Past the dashed ring is a miscue.
- `R` re-rack, `T` show/hide the tuning panel, `H` hide the help.

**Quest controllers**

- **Two-handed cue (default):** squeeze **grip** on either hand to pick up the
  cue; that hand holds the butt. Point the cue with your other hand; squeeze
  that hand's grip to make a bridge and lock the line. Then stroke the back hand
  forward through the cue ball. Faster stroke = harder shot. Where the tip
  meets the ball sets the spin (shown on a diagram above the ball).
- **One-handed cue:** point at the cue ball, **hold trigger**, pull your hand
  back to set power, **release** to shoot. While holding, the other stick sets
  spin.
- **Left stick click:** wrist menu. Point with the right controller and pull
  the trigger to choose: cue mode, aim guide on/off, and **Seated / Standing**.
  For seated, sit down first, then pick Seated: it measures how far down your
  head is and lifts the view back to standing height. Saved between visits.
- Controllers buzz when the tip hits the ball (stronger for harder shots), and
  on a miscue.
- **A or X:** re-rack.
- **B or Y:** switch between WALK and PLACE TABLE. The current mode shows on a
  tag on the left controller, and the ray color changes with it.
- **WALK:** left stick moves you (relative to where you're looking), right stick
  snap-turns 30°.
- **PLACE TABLE:** hold grip to grab the table. Move your hand to drag it and
  twist your hand left/right to rotate it. While still holding, push the same
  stick up/down to raise or lower it (up to ±20 cm). Release grip to set it.

## Test on desktop

ES modules don't load from `file://`, so run a tiny local web server
(Python is already on this machine) from this folder:

```powershell
python -m http.server 8000
```

Then open <http://localhost:8000>.

Shots are accepted only when every ball has stopped. After a scratch the cue
ball comes back behind the head string by itself (real ball-in-hand is Phase 4).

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

Without Node, start the local server (above) and open
<http://localhost:8000/test/run.html>. It runs both test files in the
browser. <http://localhost:8000/test/desktop-smoke.html> loads the real game
and plays one shot with simulated mouse input.

The physics tests cover a stop shot, follow, draw, english changing a rail
rebound, cut-shot throw, pocketing and a near miss, a full break, determinism,
and clean stopping. The cue tests cover stroke → speed, the tip contact point
(spin), miscue limits, the aim guide matching the real physics, and replay
being exact.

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

## Phase 3 acceptance checklist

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
