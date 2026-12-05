# VR Pool

A VR pool (billiards) game for the Meta Quest 3 browser, built with
Three.js and WebXR. Two players pass one headset back and forth.

**Current state: Phase 2 physics.** You get a room, a regulation 9 ft table,
movement, real ball physics with all 16 balls, temporary shot controls and a
live tuning panel. There are no rules, cue aiming UI, scoreboard or decoration
yet.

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
| `js/shot-input.js` | Temporary shot controls (desktop drag + spin picker, VR power meter). **Replaced in Phase 3** |
| `js/debug-panel.js` | Desktop tuning sliders, FPS / speed readout, last-shot event summary |
| `js/textures.js` | Procedural canvas textures, including the numbered balls (there are no image files) |
| `test/physics.test.js` | Headless physics tests (`node test/physics.test.js`) |
| `test/run.html` | Runs the same tests in a browser |
| `js/package.json`, `test/package.json` | Only tell Node these `.js` files are ES modules. No dependencies |

## Controls

**Desktop**

- Drag on empty space to look around; `W A S D` to move.
- **Shoot:** press on the cue ball, drag *back* (away from where you want it to
  go), release. A line shows direction and power (green = soft, red = hard).
  0.5 m of drag on the cloth = full power (10 m/s).
- **Spin:** click or drag on the cue-ball diagram at the bottom-left. Up =
  follow, down = draw, left/right = english. The dashed ring is the miscue
  limit. "Center" resets it.
- `R` re-rack, `T` show/hide the tuning panel, `H` hide the help.

**Quest controllers**

- **Hold trigger:** a power meter on the controller sweeps up and down.
  **Release** to hit the cue ball along that controller's ray. It uses the
  spin set in the desktop picker (center by default).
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

## Tuning the physics

The panel on the right (`T`) edits the live physics values, and changes apply
to the very next shot. Cloth speed is the one you'll feel most. Once a set of
values feels right, press **Copy values** and paste them over the matching
lines in `TUNING_DEFAULTS` in `js/physics.js` to make them permanent. Every
value there is commented with what it does.

## Physics tests

With Node.js installed, run from this folder:

```powershell
node test/physics.test.js
```

Without Node, start the local server (above) and open
<http://localhost:8000/test/run.html>. It runs the same test file in the
browser.

The tests cover a stop shot, follow, draw, english changing a rail rebound,
cut-shot throw, pocketing and a near miss, a full break (balls reach the rails,
no overlaps or NaNs, the shot ends), determinism, and clean stopping.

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
