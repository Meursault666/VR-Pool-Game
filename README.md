# VR Pool

A VR pool (billiards) game for the Meta Quest 3 browser, built with
Three.js and WebXR. Two players pass one headset back and forth, or one
plays against the CPU.

**Current state: Phase 6 (build 6.1), a room of your own.** 8-ball for two
people sharing one headset, or **vs AI** at Easy / Medium / Hard: a startup
menu, real rules with fouls (Casual or Regulation, plus house-rule toggles),
a handoff prompt on every turn change (2 player), per-player settings that
swap with the turn, a scoreboard on the wall, and table sounds. Underneath: a
regulation 9 ft table, real ball physics, ONE simple cue scheme in VR and on
desktop (**point to aim, hold trigger, pull back, release**), walking or
teleport and a comfort vignette, an aim guide, a wrist menu,
seated/standing, haptics, and a shot log with replay. The room is decoratable
(wall, floor, cloth, rug, posters, neon sign, lamp, furniture), has picture
frames for your own photos (kept on the device, never uploaded) and a
chalkboard with the all-time 2-player win tally.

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
| `js/room.js` | Room shell, rug, the lamp's light and its shade styles, fill light |
| `js/room-save.js` | **Decoration catalog** (every slot and option) and the room's save object: decor choices + chalkboard tally. Pure JS |
| `js/room-decor.js` | Builds and applies the decoration: recolors the room, posters, neon, chalkboard, photo frames, furniture |
| `js/room-panel.js` | Desktop Room panel (`O`): decorate, photos + backup, chalkboard |
| `js/photos.js` | Photos on this device only (IndexedDB), downscaling, photo-pack backup file |
| `js/decor-textures.js` | Canvas art for the decoration: rugs, tile floor, posters, neon, chalkboard, jukebox |
| `js/locomotion.js` | VR walk or teleport, snap or smooth turn, table placement; desktop mouse + WASD |
| `js/vignette.js` | Comfort vignette (darkens the view's edges while moving with the sticks) |
| `js/ball-in-hand.js` | Placing the cue ball by hand (after a scratch, or any time) |
| `js/placement.js` | Pure rules for where the cue ball may be placed |
| `js/player-panel.js` | Desktop Player panel: switch / rename players, per-player settings |
| `js/physics.js` | **Ball physics.** Pure JS, no Three.js, deterministic. Holds the `TUNING` defaults and documents the events API |
| `js/rules.js` | **8-ball rules.** Pure JS (no Three.js, no DOM): shot summaries in, fouls / groups / turn / win out, plus the plain-language result lines |
| `js/ai.js` | **The CPU opponent's brain.** Pure JS: shot search, make chances, headless look-ahead with the real physics and rules, safeties, ball-in-hand spots. Holds `AI_TUNING_DEFAULTS` |
| `js/ai-player.js` | The CPU at the table: thinks a few ms per frame, places the cue ball, calls the 8, animates its own cue and shoots |
| `js/sounds.js` | Table sounds from the physics events (Web Audio, positioned at the table); files in `Sounds/` |
| `js/game.js` | Game flow around the rules: menu state, turns, handoff, CPU turns, ball in hand, calling the 8, rematch, session score |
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
| `js/debug-panel.js` | Desktop tuning sliders (physics, cue, CPU levels), FPS / speed readout, last-shot summary, replay |
| `js/textures.js` | Procedural canvas textures, including the numbered balls (there are no image files) |
| `Sounds/*.mp3` | The sound files (made in ElevenLabs). A missing file is just silent |
| `test/physics.test.js` | Headless physics tests (`node test/physics.test.js`) |
| `test/cue.test.js` | Cue math, aim guide and replay tests (`node test/cue.test.js`) |
| `test/player.test.js` | Player profiles, settings migration, ball-in-hand spot rules (`node test/player.test.js`) |
| `test/rules.test.js` | 8-ball rules: scripted shot sequences (`node test/rules.test.js`) |
| `test/ai.test.js` | CPU opponent: legal targets, make rates per level, safeties, ball in hand, full AI-vs-AI racks (`node test/ai.test.js`) |
| `test/room.test.js` | Room save: catalog, defaults, Phase 5 / corrupt data, decor + tally persistence (`node test/room.test.js`) |
| `test/run.html` | Runs all six test files in a browser |
| `test/desktop-smoke.html` | Loads the real game and plays desktop shots, ball in hand, the start of an 8-ball game and a CPU break with simulated input |
| `js/package.json`, `test/package.json` | Only tell Node these `.js` files are ES modules. No dependencies |

## Playing a game

The **startup menu** shows when the page loads (on the 2D page, and as a big
panel if you're already in VR):

- **2 PLAYER**, or **vs AI** with its level: **Easy / Medium / Hard**
  (remembered).
- **Rules: CASUAL or REGULATION**, with three house-rule toggles under them
  (ball in hand on any foul, call the pocket on the 8, rail after contact
  required). Picking a preset sets the toggles; changing a toggle shows
  "Custom".
- **Player names** (default "Player 1" / "Player 2"; type them on the 2D page,
  they stay in that browser only).
- **Who's playing first?** One button per player: that player breaks and the
  game starts. vs AI the buttons read "You (Player 1)" and "CPU — Medium".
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

### vs AI (js/ai.js, js/ai-player.js)

You are Player 1 (Player 1's settings the whole match); the CPU is called
"CPU — Easy / Medium / Hard" on the scoreboard, banner and result lines. No
handoff prompts: on the CPU's turn your cue is put away, it "thinks" for
about a second ("CPU — Hard is thinking…"), then its own cue slides in behind
the cue ball, settles on the line, draws back (further for harder shots),
strokes and follows through. It breaks firmly with a little randomness,
calls its pocket on the 8 (Regulation), and takes ball in hand itself.
Rematch alternates the break; racks won vs the CPU carry over the same way.
The menu (wrist menu / `M`) pauses it.

It plays fair: same physics, same rules, and its shot is the same
`{ direction, speed, spin }` a person's cue makes, logged like any shot.
Difficulty is only how well it **chooses** and how much its **execution
wobbles** (gaussian aim / speed / spin error, added after it decides):

| | Easy | Medium | Hard |
|---|---|---|---|
| Aim wobble (sigma) | 2.5° | 0.8° | 0.25° |
| Speed wobble | 35% | 15% | 6% |
| Chooses | randomly among the easier half of its shots | among its 3 best | the best |
| Look-ahead (real physics, judged by the rules) | none | 10 shots | 26 shots + speeds / follow / draw, and it centers its aim in the window that actually drops |
| Position play (where the cue ball stops) | no | some | a lot |
| Safeties when nothing is on | never | yes | yes |
| Banks | no | no | one-rail |

Every level still misses: in the tests Hard makes a 45 cm + 45 cm straight-in
shot about 97% of the time and the same from 1.1 m + 1.1 m about half the
time; Easy makes the short one about a quarter of the time. The sliders for
each level (aim wobble, speed wobble, when to play safe) are in the tuning
panel; **Copy values** includes them, for `AI_TUNING_DEFAULTS` in `js/ai.js`.

Choices made where the spec left room: **no aim guide for the CPU** (you just
watch it shoot); **ball in hand is placed instantly** (the cue ball appears
where it wants it when it finishes thinking). The search runs a few
milliseconds per frame during the thinking pause, so it never hitches the
frame; on desktop Hard decides in about 50 ms of work.

### Sounds (js/sounds.js)

Cue hit (soft / hard by speed), a separate break sound on the first hard
shot of a rack, miscue (realistic cue), ball-on-ball clicks and clacks by
impact speed, cushions, pocket drops (a rattle when a ball comes in fast), a
quiet rolling loop that grows with what's moving, the rack being set up, and
a click on menu buttons. Each table sound comes from where it happened.
**Sound on / off** is in the wrist menu and the Player panel (shared by both
players). Browsers only start audio after a click or Enter VR. The files are
`Sounds/<name>.mp3`; replace one with a new file of the same name to change
it, or delete it to silence it.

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

## The room (Phase 6)

### Decorating

Fixed slots, each with a few options (the first one is the default, so the
room looks finished before anyone decorates):

| Slot | Options |
|---|---|
| Wall color | Terracotta, Oxblood, Forest green, Mustard, Midnight blue, Warm cream |
| Floor | Honey oak, Dark walnut, Light ash, Cherry, Checkered tile |
| Table cloth | Tournament green, Electric blue, Burgundy, Steel grey, Teal (cushions match) |
| Rug | Persian red, Navy border, Warm stripes, Diamond pattern, None |
| Posters (2, left wall) | Eight Ball, Rack 'em, Corner Pocket Club, Chalk Up, Sunset (abstract), None |
| Neon sign (far wall) | Hot pink, Ice blue, Amber, Lime, Red, Warm white, Off; any text up to 24 letters |
| Lamp shade | Long shade, Three domes, Two lanterns |
| Lamp color | Banker green, Burgundy, Black, Brass, Cream |
| Armchairs (near corners) | Brown leather, Oxblood, Bottle green, Navy, Mustard, None |
| Side table | Walnut, Oak, Black, None |
| Plant (far corner) | Fern, Snake plant, Little palm, None |
| Music prop | Jukebox, Old radio (on the side table), None. Visual only |
| Photo frames | Walnut, Black, Gold, White |

- **VR:** wrist menu → **Room: decorate, photos ▸** (two pages). Pull the trigger
  on a row to step to the next option; the room changes as you go. The neon
  text row steps through a few ready-made phrases.
- **Desktop / Quest 2D page:** `O` or the **Room** button on the Player panel
  → **Decorate**: one dropdown per slot, and a text box for the neon sign.
  **More → Reset the room to the defaults** (asks first).

Choices are saved in this browser (one versioned save object,
`vrpool.room.v1`, separate from the settings) and load on start. Missing or
broken saved data just means the defaults.

### Photo frames

Five frames: three on the near wall (behind the spawn point), two on the
right wall. They ship **empty** for everyone (a placeholder that says "Add a
photo"); the repo never contains anyone's photos.

- Room panel → **Photos** → **Add photo** next to a frame (on the Quest,
  open the Room panel on the 2D page before Enter VR, or pick **Photos &
  chalkboard (leaves VR)** in the wrist menu's Room page: it ends VR and opens
  the panel; press ENTER VR to go back in. The file picker can't open inside VR). The photo is shrunk to at most 1024 px on its long side,
  cropped to fill the frame without stretching, and stored in this
  browser's IndexedDB. **Photos stay on this device. They are never uploaded.**
- **Replace** / **Remove** per frame.
- **Save photo backup** downloads one `vr-pool-photos-<date>.json` file with
  every photo. The button turns orange with a warning whenever photos changed
  since the last backup. **Load photo backup…** puts them back: use it to move
  photos between the PC and the Quest, or after clearing browser data.
  Loading replaces the frames that are in the file and leaves the others.

### Chalkboard

On the far wall, left of the scoreboard: both player names, tally marks in
fives, the total, a crown by whoever leads, and the date of the last game.

- +1 the moment a **2 PLAYER** rack is won. **Games vs the CPU never count.**
- The tally belongs to the player slot (Player 1 / Player 2), not the name:
  renaming keeps the wins.
- Reset: Room panel → **Chalkboard** → **More → Reset the all-time tally…**
  (asks twice).

Choices made where the spec left room: the photo backup holds only photos
(not the tally or decoration, so loading a PC backup on the Quest can't
overwrite the Quest's tally); the trophy shelf was skipped (the chalkboard
already shows who leads); decorate mode is "pick from a list" (VR wrist menu
rows / desktop dropdowns) rather than pointing at a slot; there are two
armchairs rather than a couch (a couch doesn't fit the 4.5 × 3.5 m room
without standing where players shoot).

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
  (full / short / off), move cue ball, seated / standing, sound on / off, and the current
  player's settings page (movement, turning, vignette, guide lines and colors,
  text size), and Decorate the room.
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
panel, `O` room panel (decorate, photos, chalkboard), `T` tuning panel, `H` hide help. Practice only: `B` move cue ball, `R`
re-rack.

## Players

Two players share the headset, so comfort and readability settings are kept
per player: movement (walk / teleport), turning (snap / smooth), comfort
vignette (off / low / medium / high), aim guide (full / short / off), guide
lines (thin / thick), guide colors (normal / high contrast) and text size.
Player 2 starts with the comfort preset (vignette, thick high-contrast
guide, large text) and, since Phase 5, **walks with the stick like Player 1**
(teleport is still one switch away in the settings). Saved settings from
before Phase 5 that still had Player 2 on teleport are moved to walk once.
During a game the settings follow the turn automatically; the wrist menu /
desktop Player panel can still switch by hand.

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

```powershell
node test/ai.test.js
```

```powershell
node test/room.test.js
```

Without Node, start the local server (above) and open
<http://localhost:8000/test/run.html>. It runs all six test files in the
browser. <http://localhost:8000/test/desktop-smoke.html> loads the real game
and, with simulated mouse and key input, checks the startup menu, cancels a
shot, takes one, replays it, places the cue ball by hand, then starts an
8-ball game (handoff, READY, break) and checks the rules took over, and
finally starts a game vs the CPU and checks it breaks by itself.

The AI tests use the real physics and rules with a seeded random generator
(same result every run): the CPU only ever aims at a legal ball, Hard pots a
straight-in ball nearly every time and Easy measurably less, Hard still
misses long ones, Medium and Hard find a legal safety when snookered, ball in
hand is always placed legally (anywhere and behind the line), it calls the
pocket it shoots the 8 into, and complete AI-vs-AI racks (every level, both
presets) finish through the rules with the table and the rules agreeing on
every ball.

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

## Phase 6 acceptance checklist (room, photos, chalkboard)

- [ ] Decorate mode changes wall/floor/cloth/rug/posters/neon/lamp;
      choices survive reload
- [ ] Add a photo from the Quest browser; it hangs in the frame,
      correct aspect; survives reload; remove/replace works
- [ ] Export photo pack, clear site data, import — photos back
- [ ] Win a 2-player rack: chalkboard tally +1 immediately, persists
- [ ] Win vs CPU: chalkboard unchanged
- [ ] Room still 72Hz; defaults look finished with zero decorating

## Phase 5 acceptance checklist (AI opponent)

- [ ] Menu: vs AI starts a game at each difficulty
- [ ] Easy is beatable and misses visibly; Hard pots most open balls
      and occasionally runs several in a row
- [ ] AI cue animates; you can follow what it's aiming at
- [ ] AI fouls sometimes (scratch, wrong ball) and rules apply to it
- [ ] Ball in hand: AI places the cue ball itself, legally, with a makeable
      shot (also behind the line in Casual, anywhere in Regulation)
- [ ] No handoff prompts vs AI; Player 1's settings stay all match
- [ ] Hard decides within about a second on the Quest, no hitching; 72 Hz kept
- [ ] Scoreboard and banner show "CPU — Easy/Medium/Hard"; rematch and
      session score work vs the CPU
- [ ] Player 2 walks by default (old saves with teleport moved to walk)
- [ ] Sounds play (cue, balls, cushions, pockets, break, rack, menu) and the
      Sound switch turns them off
- [ ] AI tests pass headless (including full AI-vs-AI racks); all tests green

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
