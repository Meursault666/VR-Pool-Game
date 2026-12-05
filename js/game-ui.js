// game-ui.js
// -----------------------------------------------------------------------------
// Desktop (2D page) side of the game flow in js/game.js:
//   #game-menu    startup menu: 2 PLAYER / vs AI + AI level,
//                 Casual / Regulation + house-rule toggles, player names,
//                 "who's playing first" (starts the game), Practice.
//                 This is also what the Quest shows before Enter VR, so it's
//                 where names get typed.
//   #hud          small scoreboard at the top: names, groups, balls left,
//                 racks won, whose turn, last result. Never takes clicks
//                 except its Menu button.
//   #game-prompt  "Pass to Player 2" + READY, and rack over (REMATCH / BACK
//                 TO MENU). Enter = READY / REMATCH.
// Keys: M opens the menu, Esc closes it (back to the game).
// -----------------------------------------------------------------------------

import { groupName, SOLIDS, STRIPES } from './rules.js';
import { BALL_COLORS } from './textures.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function createGameUI({ game, settings }) {
  // --- menu ---------------------------------------------------------------------------
  const menu = document.createElement('div');
  menu.id = 'game-menu';
  menu.innerHTML = `
    <div class="gm-card">
      <h1>VR Pool</h1>
      <div class="gm-row"><span class="gm-k">Game</span>
        <button type="button" class="gm-sel gm-opp" data-opp="human">2 PLAYER</button>
        <button type="button" class="gm-sel gm-opp" data-opp="ai">vs AI</button>
      </div>
      <div class="gm-row gm-ai-row"><span class="gm-k">AI level</span>
        <button type="button" class="gm-sel gm-ai" data-ai="easy">Easy</button>
        <button type="button" class="gm-sel gm-ai" data-ai="medium">Medium</button>
        <button type="button" class="gm-sel gm-ai" data-ai="hard">Hard</button>
      </div>
      <div class="gm-row"><span class="gm-k">Rules</span>
        <button type="button" class="gm-sel gm-base" data-base="casual">CASUAL</button>
        <button type="button" class="gm-sel gm-base" data-base="regulation">REGULATION</button>
        <span class="gm-custom"></span>
      </div>
      <div class="gm-toggles">
        <label><input type="checkbox" data-t="ballInHand"> Ball in hand on any foul</label>
        <label><input type="checkbox" data-t="callEight"> Call the pocket on the 8</label>
        <label><input type="checkbox" data-t="railRequired"> Rail after contact required</label>
      </div>
      <div class="gm-row"><span class="gm-k">Players</span>
        <input type="text" maxlength="20" class="gm-name" data-p="0">
        <input type="text" maxlength="20" class="gm-name" data-p="1">
        <span class="gm-cpu"></span>
      </div>
      <div class="gm-first">Who&rsquo;s playing first? <small>(they break)</small></div>
      <div class="gm-row gm-start">
        <button type="button" class="gm-go" data-first="0"></button>
        <button type="button" class="gm-go" data-first="1"></button>
      </div>
      <div class="gm-row gm-bottom">
        <button type="button" class="gm-practice">Practice (no rules)</button>
        <button type="button" class="gm-resume">Back to game (Esc)</button>
      </div>
      <div class="gm-rules-help"></div>
    </div>`;
  document.body.appendChild(menu);
  menu.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });

  for (const b of menu.querySelectorAll('.gm-opp')) b.addEventListener('click', () => game.setOpponent(b.dataset.opp));
  for (const b of menu.querySelectorAll('.gm-ai')) b.addEventListener('click', () => game.setAiLevel(b.dataset.ai));
  for (const b of menu.querySelectorAll('.gm-base')) b.addEventListener('click', () => game.setRulesBase(b.dataset.base));
  for (const c of menu.querySelectorAll('[data-t]')) c.addEventListener('change', () => game.setToggle(c.dataset.t, c.checked));
  for (const b of menu.querySelectorAll('[data-first]')) b.addEventListener('click', () => game.startMatch(Number(b.dataset.first)));
  menu.querySelector('.gm-practice').addEventListener('click', () => game.startPractice());
  menu.querySelector('.gm-resume').addEventListener('click', () => game.closeMenu());
  for (const inp of menu.querySelectorAll('.gm-name')) {
    const i = Number(inp.dataset.p);
    inp.addEventListener('input', () => {
      settings.players[i].name = inp.value.slice(0, 20);
      settings.save();
      refreshNames();
    });
    inp.addEventListener('change', () => {
      if (!inp.value.trim()) inp.value = settings.players[i].name = `Player ${i + 1}`;
      settings.changed();
      game.refresh();
    });
  }

  // --- HUD ------------------------------------------------------------------------------
  const hud = document.createElement('div');
  hud.id = 'hud';
  document.body.appendChild(hud);
  hud.addEventListener('click', (e) => { if (e.target.closest('.hud-menu')) game.openMenu(); });

  // --- prompt ---------------------------------------------------------------------------
  const prompt = document.createElement('div');
  prompt.id = 'game-prompt';
  document.body.appendChild(prompt);
  prompt.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'ready') game.ready();
    else if (b.dataset.act === 'rematch') game.rematch();
    else if (b.dataset.act === 'menu') game.backToMenu();
  });

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT')) return;
    const o = game.overlay();
    if (e.key === 'Escape' && o === 'menu') game.closeMenu();
    else if (e.key === 'Enter' && o === 'handoff') game.ready();
    else if (e.key === 'Enter' && o === 'over') game.rematch();
    else if (e.key.toLowerCase() === 'm' && !e.repeat && o !== 'menu') game.openMenu();
  });

  // --- rendering --------------------------------------------------------------------------
  function refreshNames() {
    const v = game.view();
    const n = settings.players.map((p, i) => p.name || `Player ${i + 1}`);
    // vs AI: "You (name)" and the CPU.
    const label = v.menuVsAI ? [`You (${n[0]})`, v.menuCpuName] : n;
    for (const b of menu.querySelectorAll('[data-first]')) b.textContent = label[Number(b.dataset.first)];
  }

  function ballsHTML(p) {
    if (!p.group) return '';
    const list = p.group === 'solid' ? SOLIDS : STRIPES;
    const left = new Set(p.remaining || []);
    const dot = (id, on) => {
      const c = BALL_COLORS[id > 8 ? id - 8 : id];
      const bg = id > 8 ? `linear-gradient(#f6f1e4 28%, ${c} 28%, ${c} 72%, #f6f1e4 72%)` : c;
      return `<i class="ball${on ? '' : ' gone'}" style="background:${bg}">${id}</i>`;
    };
    return list.map((id) => dot(id, left.has(id))).join('') + dot(8, p.onEight);
  }

  function render() {
    const v = game.view();
    document.body.classList.toggle('menu-open', v.menuOpen);

    // Menu
    menu.style.display = v.menuOpen ? '' : 'none';
    if (v.menuOpen) {
      for (const b of menu.querySelectorAll('.gm-opp')) b.classList.toggle('on', b.dataset.opp === v.opponent);
      for (const b of menu.querySelectorAll('.gm-ai')) b.classList.toggle('on', b.dataset.ai === v.aiLevel);
      menu.querySelector('.gm-ai-row').style.display = v.menuVsAI ? '' : 'none';
      // vs AI: only Player 1's name is typed; the CPU has its own.
      menu.querySelector('.gm-name[data-p="1"]').style.display = v.menuVsAI ? 'none' : '';
      menu.querySelector('.gm-cpu').textContent = v.menuVsAI ? `vs ${v.menuCpuName}` : '';
      for (const b of menu.querySelectorAll('.gm-base')) b.classList.toggle('on', b.dataset.base === v.menuRules.base);
      for (const c of menu.querySelectorAll('[data-t]')) c.checked = !!v.menuRules[c.dataset.t];
      menu.querySelector('.gm-custom').textContent = v.rulesText.includes('custom') ? 'Custom' : '';
      for (const inp of menu.querySelectorAll('.gm-name')) {
        if (document.activeElement !== inp) inp.value = settings.players[Number(inp.dataset.p)].name;
      }
      refreshNames();
      menu.querySelector('.gm-resume').style.display = v.canResume ? '' : 'none';
      menu.querySelector('.gm-rules-help').textContent = v.menuRules.base === 'regulation'
        ? 'Regulation: the 8 on the break is re-spotted; any foul while pocketing the 8 loses.'
        : 'Casual: the 8 on the break wins; a foul while pocketing the 8 just re-spots it. After a scratch the cue ball goes behind the head string.';
    }

    // HUD
    if (v.mode === 'match') {
      const rows = v.players.map((p, i) => {
        const turn = v.current === i && v.phase !== 'over';
        const g = v.isBreak && turn ? 'break' : !p.group ? 'open' : p.onEight ? 'on the 8' : `${groupName(p.group)} ${p.remaining.length}`;
        return `<div class="hud-p${turn ? ' turn' : ''}"><b>${turn ? '&#9654; ' : ''}${esc(p.name)}</b>
          <span class="hud-g">${esc(g)}</span><span class="hud-balls">${ballsHTML(p)}</span><span class="hud-s">${p.score}</span></div>`;
      }).join('');
      const line = v.phase === 'call' ? 'Call the 8: click a pocket marker.'
        : v.phase === 'placing' ? (v.placingRegion === 'kitchen' ? 'Place the cue ball behind the head string.' : 'Ball in hand: place the cue ball.')
        : v.cpuTurn ? `${v.line ? `${v.line} ` : ''}${v.cpuName} is thinking…`
        : v.line;
      hud.innerHTML = `<div class="hud-top">8-ball &middot; ${esc(v.rulesText)} <button type="button" class="hud-menu">Menu (M)</button></div>${rows}
        <div class="hud-line">${esc(line || '')}</div>`;
      hud.style.display = '';
    } else if (v.mode === 'practice') {
      hud.innerHTML = '<div class="hud-top">Practice &mdash; free table <button type="button" class="hud-menu">Menu (M)</button></div>';
      hud.style.display = '';
    } else {
      hud.style.display = 'none';
    }

    // Prompt
    if (v.overlay === 'handoff') {
      const p = v.players[v.handoffTo];
      const sub = v.isBreak ? 'Break shot' : !p.group ? 'Open table'
        : p.onEight ? `${cap(groupName(p.group))} — shoot the 8` : `${cap(groupName(p.group))} — ${p.remaining.length} left`;
      const hand = v.pendingHand === 'anywhere' ? ' &middot; ball in hand' : v.pendingHand === 'kitchen' ? ' &middot; cue ball behind the line' : '';
      prompt.innerHTML = `<p class="gp-line">${esc(v.line)}</p><h2>Pass to ${esc(v.names[v.handoffTo])}</h2>
        <p class="gp-sub">${esc(sub)}${hand}</p><button type="button" data-act="ready" class="gp-big">READY</button>`;
      prompt.style.display = '';
    } else if (v.overlay === 'over') {
      prompt.innerHTML = `<p class="gp-line">${esc(v.line)}</p><h2>${esc(v.names[v.winner])} wins the rack!</h2>
        <p class="gp-sub">Racks won &mdash; ${esc(v.names[0])}: ${v.players[0].score} &middot; ${esc(v.names[1])}: ${v.players[1].score}</p>
        <button type="button" data-act="rematch" class="gp-big">REMATCH<small>${esc(v.names[1 - v.breaker])} breaks</small></button>
        <button type="button" data-act="menu" class="gp-big">BACK TO MENU</button>`;
      prompt.style.display = '';
    } else {
      prompt.style.display = 'none';
    }
  }

  game.onChange(render);
  settings.onChange(render);
  render();
  return { render };
}
