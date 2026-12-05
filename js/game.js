// game.js
// -----------------------------------------------------------------------------
// The game flow around the pure rules (js/rules.js): startup menu state,
// pass-and-play turns, ball in hand after fouls, calling the 8, rack end,
// rematch and the session score. No drawing here: js/game-ui.js (desktop),
// js/vr-ui.js (VR panels) and js/scoreboard.js (room board) render whatever
// this module says, and redraw when onChange fires.
//
//   mode       'none'     nothing started yet (startup menu on load)
//              'practice' free table, no rules (the Phase 3 behavior)
//              'match'    8-ball for two players
//   menuOpen   the startup menu is showing (on load, or wrist menu New game)
//   phase      during a match:
//              'handoff'  "Pass to Player 2" + READY
//              'placing'  ball in hand (js/ball-in-hand.js)
//              'call'     shooter on the 8 picks a pocket (Regulation)
//              'play'     shooter may shoot
//              'shot'     balls rolling
//              'settling' shot over; result shown while the drop animation ends
//              'over'     rack finished: REMATCH / BACK TO MENU
//              'ai'       vs AI: the CPU's turn (js/ai-player.js thinks,
//                         places the cue ball, calls and shoots); the
//                         player's cue is put away
//
// Player settings follow the turn: when the turn passes, activePlayer
// switches as the handoff prompt appears, so the READY panel, the
// teleport/vignette/guide and the text size are already the next player's.
// The manual switch in the wrist menu / Player panel still works.
//
// vs AI (Phase 5): the person is always player 0 (Player 1's settings) and
// the CPU is player 1. No handoff prompts: after the CPU's turn the person
// just plays on.
//
// Rematch: the break ALTERNATES (the player who didn't break last rack
// breaks). Session score survives rematches; Back to menu clears it.
// -----------------------------------------------------------------------------

import { CUE } from './physics.js';
import { EightBall, makeRuleOptions, rulesLabel, describeResult, TOGGLES, RULE_PRESETS } from './rules.js';
import { AI_LEVEL_NAMES } from './ai.js';

const SETTLE_MS = 700;      // let pocket drop animations finish before moving on

// onRackWon({ winner, vsAI }): a match rack was just won (js/main.js counts
// 2-player wins on the chalkboard; CPU games never touch it).
export function createGame({ world, ballSet, ballInHand, settings, onRack = () => {}, onRackWon = () => {} }) {
  const st = {
    mode: 'none',
    menuOpen: true,
    phase: 'play',
    game: null,
    score: [0, 0],
    line: '',              // last result line ("Player 2 pocketed the 7 — shoots again.")
    handoffTo: 0,
    pendingHand: null,     // ball in hand waiting for READY: 'anywhere' | 'kitchen'
    pockets: {},           // ballId -> pocketId during the current shot
    token: 0,              // invalidates pending timers when a new rack starts
    lastWinner: null,
    vsAI: false,           // this match is against the CPU (player 1)
    aiLevel: 'medium',
    aiTurn: 0,             // counts CPU turns (js/ai-player.js starts once per turn)
    aiHand: null,          // ball in hand for the CPU's turn
  };
  const listeners = new Set();
  const changed = () => { for (const fn of listeners) fn(); };
  // The CPU's name, during a match or as the menu would start one.
  const isAI = () => (st.mode === 'match' ? st.vsAI : settings.game.opponent === 'ai');
  const levelNow = () => (st.mode === 'match' ? st.aiLevel : settings.game.aiLevel);
  const cpuName = () => `CPU — ${AI_LEVEL_NAMES[levelNow()] || 'Medium'}`;
  const names = () => {
    const n = settings.players.map((p, i) => p.name || `Player ${i + 1}`);
    if (isAI()) n[1] = cpuName();
    return n;
  };

  // --- rules options from the saved menu choices -----------------------------------
  function options() {
    const g = settings.game;
    const over = {};
    for (const k of TOGGLES) if (typeof g[k] === 'boolean') over[k] = g[k];
    return makeRuleOptions(g.rulesBase, over);
  }
  function setRulesBase(base) {
    settings.game.rulesBase = base === 'regulation' ? 'regulation' : 'casual';
    for (const k of TOGGLES) settings.game[k] = null;     // preset sets the toggles
    settings.changed();
    changed();
  }
  function setToggle(k, v) {
    if (!TOGGLES.includes(k)) return;
    const preset = RULE_PRESETS[settings.game.rulesBase][k];
    settings.game[k] = v === preset ? null : !!v;
    settings.changed();
    changed();
  }
  function setAiLevel(level) { settings.game.aiLevel = level; settings.changed(); changed(); }
  function setOpponent(who) {
    settings.game.opponent = who === 'ai' ? 'ai' : 'human';
    settings.changed();
    changed();
  }

  function setActive(player) {
    if (settings.activePlayer !== player) { settings.activePlayer = player; settings.changed(); }
  }

  // --- racks ---------------------------------------------------------------------------
  function freshTable() {
    st.token++;
    ballInHand.abort();
    world.rack();
    ballSet.reset();
    st.pockets = {};
    onRack();
  }

  function startMatch(breaker, { keepScore = false } = {}) {
    freshTable();
    if (!keepScore) {
      st.score = [0, 0];
      // Opponent and level are fixed for the session (rematches keep them).
      st.vsAI = settings.game.opponent === 'ai';
      st.aiLevel = AI_LEVEL_NAMES[settings.game.aiLevel] ? settings.game.aiLevel : 'medium';
    }
    if (st.vsAI) setActive(0);
    st.mode = 'match';
    st.menuOpen = false;
    st.game = new EightBall({ options: options(), breaker });
    st.line = `${names()[breaker]} breaks.`;
    handoff(breaker, null);
  }

  function rematch() {
    if (!st.game) return;
    startMatch(1 - st.game.breaker, { keepScore: true });
  }

  function startPractice() {
    freshTable();
    st.mode = 'practice';
    st.menuOpen = false;
    st.game = null;
    st.line = '';
    changed();
  }

  function openMenu() {
    st.menuOpen = true;
    if (ballInHand.isActive() && ballInHand.isCancelable()) ballInHand.cancel();
    changed();
  }
  // Back to the game from a menu opened mid-game.
  function closeMenu() {
    if (st.mode === 'none') return;
    st.menuOpen = false;
    changed();
  }
  // End-of-rack BACK TO MENU: the session is over.
  function backToMenu() {
    st.mode = 'none';
    st.game = null;
    st.score = [0, 0];
    st.line = '';
    st.menuOpen = true;
    changed();
  }

  // --- turn flow -----------------------------------------------------------------------
  function handoff(player, hand) {
    if (st.vsAI) {
      // No passing the headset: the CPU just takes its turn, and the person
      // plays straight on after it.
      st.handoffTo = player;
      if (player === 1) aiTurn(hand);
      else beginTurn(hand);
      return;
    }
    st.phase = 'handoff';
    st.handoffTo = player;
    st.pendingHand = hand;
    setActive(player);
    changed();
  }

  function ready() {
    if (st.mode !== 'match' || st.phase !== 'handoff' || st.menuOpen) return false;
    setActive(st.handoffTo);
    beginTurn(st.pendingHand);
    return true;
  }

  function beginTurn(hand) {
    st.pendingHand = null;
    if (hand && world.allAsleep()) {
      st.phase = 'placing';
      if (!ballInHand.isActive()) ballInHand.start({ cancelable: false, region: hand });
      changed();
      return;
    }
    afterPlaced();
  }

  function aiTurn(hand) {
    st.pendingHand = null;
    st.phase = 'ai';
    st.aiHand = hand;
    st.aiTurn++;
    changed();
  }
  // What js/ai-player.js needs; null when it is not the CPU's move (or the
  // menu is up: the CPU waits).
  function aiState() {
    if (st.mode !== 'match' || !st.vsAI || st.phase !== 'ai' || st.menuOpen || !st.game) return null;
    return { turn: st.aiTurn, token: st.token, hand: st.aiHand, rules: st.game, level: st.aiLevel };
  }
  function aiCall(id) {
    if (st.phase !== 'ai' || !st.game) return false;
    st.game.callPocket(id);
    changed();
    return true;
  }

  function afterPlaced() {
    st.phase = st.game && st.game.needsCall() ? 'call' : 'play';
    changed();
  }

  function callPocket(id) {
    if (st.phase !== 'call') return false;
    st.game.callPocket(id);
    st.phase = 'play';
    changed();
    return true;
  }

  // ball-in-hand.js tells main.js when placing starts/ends; main forwards here.
  function onBallInHand(active) {
    if (!active && st.mode === 'match' && st.phase === 'placing') afterPlaced();
  }

  // --- physics events ------------------------------------------------------------------
  world.on('shotStart', () => {
    st.pockets = {};
    if (st.mode === 'match' && (st.phase === 'play' || st.phase === 'ai')) { st.phase = 'shot'; changed(); }
  });
  world.on('pocket', (e) => { st.pockets[e.ballId] = e.pocketId; });
  world.on('shotEnd', (ev) => {
    if (st.mode === 'practice' || st.mode === 'none') {
      // Free table: ball in hand anywhere after a scratch (Phase 3 behavior).
      if (st.mode === 'none' || world.balls[CUE].active) return;
      const tok = st.token;
      setTimeout(() => {
        if (tok !== st.token || world.balls[CUE].active || !world.allAsleep()) return;
        ballInHand.start({ cancelable: false });
      }, SETTLE_MS);
      return;
    }
    if (st.phase !== 'shot' || !st.game) return;
    const res = st.game.shot({ ...ev, pockets: { ...st.pockets } });
    st.line = describeResult(res, names());
    st.phase = 'settling';
    // Counted the moment the rack is decided (not after the settle delay,
    // so starting a new game right away can't lose it).
    if (res.gameOver) onRackWon({ winner: res.gameOver.winner, vsAI: st.vsAI });
    changed();
    const tok = st.token;
    setTimeout(() => { if (tok === st.token) resolve(res); }, SETTLE_MS);
  });

  function resolve(res) {
    for (const id of res.respot) world.spotBall(id);
    if (res.respot.length) ballSet.reset();
    if (res.gameOver) {
      st.score[res.gameOver.winner]++;
      st.lastWinner = res.gameOver.winner;
      st.phase = 'over';
      changed();
      return;
    }
    if (res.continues) {
      if (st.vsAI && st.game.current === 1) aiTurn(null);
      else beginTurn(null);
    } else handoff(res.next, res.ballInHand);
  }

  // --- queries for the UI / input -------------------------------------------------------
  // Shooting is blocked while a prompt or the menu is up (the cue is put away).
  function isBlocking() {
    if (st.menuOpen) return true;
    if (st.mode !== 'match') return false;
    return st.phase !== 'play' && st.phase !== 'placing' && st.phase !== 'shot';
  }
  // Which big prompt to show (null = none).
  function overlay() {
    if (st.menuOpen) return 'menu';
    if (st.mode !== 'match') return null;
    if (st.phase === 'handoff') return 'handoff';
    if (st.phase === 'over') return 'over';
    if (st.phase === 'call') return 'call';
    return null;
  }

  function view() {
    const g = st.game;
    const n = names();
    const opts = st.mode === 'match' && g ? g.options : options();
    const players = [0, 1].map((i) => ({
      name: n[i],
      group: g ? g.groups[i] : null,
      remaining: g ? g.remaining(i) : null,
      onEight: g ? g.onEight(i) : false,
      score: st.score[i],
    }));
    return {
      mode: st.mode,
      menuOpen: st.menuOpen,
      phase: st.phase,
      overlay: overlay(),
      current: g ? g.current : settings.activePlayer,
      players,
      open: g ? g.open : true,
      isBreak: g ? g.isBreak : false,
      line: st.line,
      handoffTo: st.handoffTo,
      pendingHand: st.pendingHand,
      placingRegion: ballInHand.isActive() ? ballInHand.getRegion() : null,
      winner: g && g.over ? g.winner : null,
      breaker: g ? g.breaker : null,
      calledPocket: g ? g.calledPocket : null,
      rules: opts,
      rulesText: rulesLabel(opts),
      menuRules: options(),
      aiLevel: settings.game.aiLevel,
      opponent: settings.game.opponent,
      vsAI: isAI(),                      // this match (or the menu's choice) is vs the CPU
      cpuTurn: st.mode === 'match' && st.vsAI && st.phase === 'ai',
      cpuName: cpuName(),
      // The menu shows what a NEW game would be (a match may be running).
      menuVsAI: settings.game.opponent === 'ai',
      menuCpuName: `CPU — ${AI_LEVEL_NAMES[settings.game.aiLevel] || 'Medium'}`,
      menuNames: settings.players.map((p, i) => p.name || `Player ${i + 1}`),
      canResume: st.mode !== 'none',
      names: n,
    };
  }

  return {
    view, isBlocking, overlay,
    startMatch, rematch, startPractice, openMenu, closeMenu, backToMenu,
    ready, callPocket, onBallInHand,
    setRulesBase, setToggle, setAiLevel, setOpponent,
    aiState, aiCall,
    isMenuOpen: () => st.menuOpen,
    isMatch: () => st.mode === 'match',
    isPractice: () => st.mode === 'practice',
    canRerack: () => st.mode === 'practice',
    canMoveCueBall: () => st.mode === 'practice',
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    refresh: changed,
  };
}
