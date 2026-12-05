# VR Pool

A VR pool (billiards) game for the Meta Quest 3 browser, built with
Three.js and WebXR. Two players pass one headset back and forth.

**Current state: Phase 4 (build 4.0), rules + pass-and-play.** A full game of
8-ball for two people sharing one headset: a startup menu, real rules with
fouls (Casual or Regulation, plus house-rule toggles), a handoff prompt on
every turn change, per-player settings that swap with the turn, and a
scoreboard on the wall. Underneath: a regulation 9 ft table, real ball
physics, ONE simple cue scheme in VR and on desktop (**point to aim, hold
trigger, pull back, release**), teleport and a comfort vignette, an aim guide,
a wrist menu, seated/standing, haptics, and a shot log with replay.
The AI opponent (Phase 5), sound and decoration are not built yet.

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
| `js/rules.js` | **8-ball rules.** Pure JS (no Three.js, no DOM): shot summaries in, fouls / groups / turn / win out, plus the plain-language result lines |
| `js/game.js` | Game flow around the rules: menu state, turns, handoff, ball in hand, calling the 8, rematch, session score |
| `js/game-ui.js` | Desktop startup menu, HUD scoreboard, handoff / rack-over prompts |
| `js/vr-ui.js` | VR menu / handoff / rack-over panels, turn banner, pocket picker for calling the 8 |
| `js/scoreboard.js` | The scoreboard on the wall (canvas texture) |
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
| `test/rules.test.js` | 8-ball rules: scripted shot sequences (`node test/rules.test.js`) |
| `test/run.html` | Runs all four test files in a browser |
| `test/desktop-smoke.html` | Loads the real game and plays desktop shots, ball in hand and the start of an 8-ball game with simulated input |
| `js/package.json`, `test/package.json` | Only tell Node these `.js` files are ES modules. No dependencies |

## Playing a game

The **startup menu** shows when the page loads (on the 2D page, and as a big
panel if you're already in VR):

- **2 PLAYER**, or **vs AI** (greyed out, "coming soon" until Phase 5; its
  Easy / Medium / Hard choice is already there and remembered).
- **Rules: CASUAL or REGULATION**, with three house-rule toggles under them
  (ball in hand on any foul, call the pocket on the 8, rail after contact
  required). Picking a preset sets the toggles; changing a toggle shows
  "Custom".
- **Player names** (default "Player 1" / "Player 2"; type them on the 2D page,
  they stay in that browser only).
- **Who's playing first?** One button per player: that player breaks and the
  game starts.
- **Practice (no rules):** the free table from Phase 3 (re-rack, move the cue
  ball any time).

Open the menu again mid-game with the wrist menu's **New game / menu** row
(desktop: `M` or the HUD's Menu button); **Back to game** returns.

**Turns.** After each shot the result is shown in plain words ("Player 2
pocketed the 7 — shoots again." / "Foul: scratch (cue ball pocketed). Ball in
hand, Player 1."). When the turn passes, a **Pass to Player 2** prompt with a
big **READY** button appears (point + trigger in VR, click or `Enter` on
desktop); no timer. The settings switch to the next player as the prompt
appears, so their teleport / vignette / guide / text size are ready when they
put the headset on. Same player shooting again: no prompt, just the banner.
The Player switch in the wrist menu / Player panel still works as a manual
override.

**In VR** a small banner near the top of your view shows whose turn it is,
their group and balls left, and the last result. The **scoreboard on the far
wall** shows both names, groups, the balls each still needs (pocketed ones
faded), racks won and whose turn it is. On desktop the same is in the small
HUD at the top.

**Calling the 8** (Regulation): when you're on the 8, rings appear over the
pockets. Point at one and pull the trigger (desktop: click it). The called
pocket stays green until the shot.

**After a rack:** REMATCH or BACK TO MENU. Rematch **alternates the break**
(whoever didn't break last rack breaks). Racks won carry over between
rematches and reset on Back to menu.

During a game, re-rack (R / A / X) and "move cue ball" (B) are off; they
work in Practice.

### Rules (js/rules.js)

8-ball: groups are decided on the first legally pocketed ball after the
break (if a solid and a stripe drop on that shot, the first to drop
decides). Balls pocketed on the break never decide groups. On an open table
any ball but the 8 may be hit first. You shoot again after pocketing one of
your own balls without a foul (on the break: any ball).

Fouls, with the reason shown: scratch, cue ball off the table, no ball hit,
wrong ball first (opponent's group, or the 8 before your group is cleared,
or the 8 on an open table), no rail after contact (when required), an object
ball off the table (it is re-spotted), and a weak break.

| | Casual (default) | Regulation |
|---|---|---|
| Foul | turn ends; after a scratch the cue ball goes in hand **behind the head string** | **ball in hand anywhere** |
| Call the pocket on the 8 | no | yes (8 in another pocket loses) |
| Rail after contact | not required | required |
| Weak break (nothing down, under 4 object balls to a rail) | turn passes | foul: ball in hand |
| 8 on the break | **wins** (re-spotted + foul if you also scratch) | re-spotted, breaker keeps shooting (foul if you also scratch) |
| Foul while pocketing the 8 (scratch, wrong ball first...) | 8 re-spotted, foul, turn passes | **loses** |
| 8 pocketed before your group is cleared | loses | loses |

Choices made where the spec left room: rematch alternates the break; a weak
break is a foul in both presets (Casual fouls only end the turn, so it plays
as a plain turn change); after a scratch on the break, Regulation gives ball
in hand anywhere (not just behind the line); a re-spotted ball goes on the
foot spot, or straight behind it if that's taken; balls pocketed on a foul
stay down (except the 8 where the table says otherwise). Shooting out of the
kitchen backwards is allowed (no "must shoot out of the kitchen" rule).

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
  trigger to choose: new game / menu, switch player, cue (simple / realistic), aim guide
  (full / short / off), move cue ball, seated / standing, and the current
  player's settings page (movement, turning, vignette, guide lines and colors,
  text size).
- **Left stick:** walk, or teleport (push forward to aim the arc, let go to
  jump; red = can't go there). Per player.
- **Right stick:** snap turn (30°) or smooth turn. Per player.
- **A or X:** re-rack (Practice only). **B or Y:** move the table (grip drags it, twist to
  rotate, stick up/down for height); B or Y again to play. The tag on the left
  controller says which mode you're in.
- **Seated:** sit down first, then pick Seated: it measures how far down your
  head is and lifts the view back to standing height.
- Controllers buzz when the cue hits the ball (stronger for harder shots).

**Desktop keys:** right-drag look, `W A S D` move, `C` aim view (low camera
behind the cue ball; `A`/`D` or arrows turn the aim, `Shift` = fine), `G` aim
guide (full / short / off), `M` game menu, `Enter` READY / rematch, `P` player
panel, `T` tuning panel, `H` hide help. Practice only: `B` move cue ball, `R`
re-rack.

## Players

Two players share the headset, so comfort and readability settings are kept
per player: movement (walk / teleport), turning (snap / smooth), comfort
vignette (off / low / medium / high), aim guide (full / short / off), guide
lines (thin / thick), guide colors (normal / high contrast) and text size.
Player 2 starts with the comfort preset (teleport, vignette, thick
high-contrast guide, large text). During a game the settings follow the turn
automatically; the wrist menu / desktop Player panel can still switch by hand.

Players are called "Player 1" and "Player 2" in the code. To use your names,
type them into the Name box on the Player panel (the 2D page before entering
VR, on the Quest too: settings are saved per browser). Names stay in that
browser only; they never go into the public repo.

## Ball in hand

When the rules give ball in hand (after READY), a ghost cue ball follows where
you point (VR) or the mouse (desktop). White = OK, red = not allowed (off the
cloth, in a pocket mouth, touching a ball, or past the head string when it
must go behind it: that end of the cloth is lit up). Pull the trigger / click
to set it down. In Practice you can also pick the cue ball up any time the
balls are still: wrist menu "Move cue ball", desktop `B` or the Player panel
button (Esc or B again puts it back).

## Test on desktop

ES modules don't load from `file://`, so run a tiny local web server
(Python is already on this machine) from this folder:

```powershell
python -m http.server 8000
```

Then open <http://localhost:8000>.

Shots are accepted only when every ball has stopped.

Address options:

- `?autobreak`: starts Practice and breaks automatically one second after loading.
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

```powershell
node test/rules.test.js
```

Without Node, start the local server (above) and open
<http://localhost:8000/test/run.html>. It runs all four test files in the
browser. <http://localhost:8000/test/desktop-smoke.html> loads the real game
and, with simulated mouse and key input, checks the startup menu, cancels a
shot, takes one, replays it, places the cue ball by hand, then starts an
8-ball game (handoff, READY, break) and checks the rules took over.

The rules tests feed scripted shot sequences to `js/rules.js`: open table
and group assignment, every foul, ball in hand anywhere vs behind the line,
the early 8, the legal 8, the called pocket, scratching on the 8, break
outcomes (legal, weak, scratch, 8 on the break), Casual vs Regulation and the
house-rule toggles, plus a real physics break fed into the rules.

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

## Phase 4 acceptance checklist (rules + pass-and-play)

- [ ] Startup menu: 2 Player, vs AI (disabled, difficulty visible),
      Casual/Regulation, renamable Player 1/Player 2, who's first
- [ ] Full 8-ball game playable start to finish, two people, one headset
- [ ] Open table -> groups assigned on first legal pocket
- [ ] Scratch in Casual: cue ball behind head string; in Regulation:
      ball in hand anywhere
- [ ] Fouls called correctly with a plain-language reason shown
- [ ] Handoff prompt on every turn change; settings swap with player
      (Player 2's teleport/vignette/guide appear on their turn)
- [ ] Early 8 loses; legal 8 wins; rematch works
- [ ] Scoreboard in room matches the game state
- [ ] Rules tests pass headless; all tests green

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
