// main.js — entry point. Wires the menu (club pick, opponent shuffle,
// formation + captain, difficulty), the ?shot= screenshot driver and the
// ARCADIUM_test hooks. Game logic lives in game.js.

import { TEAMS, PRESETS, TEAM_KEYS } from './core.js';
import { ArcadiumGame } from './game.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const shotAway = params.get('away');

const game = new ArcadiumGame(document.getElementById('app'), {
  diff: 'classic',
  shotHold: shot === 'goal',
});
window.ARCADIUM = game;
window.ARCADIUM_test = game.testHooks();

const hexCss = (hex) => '#' + hex.toString(16).padStart(6, '0');
const $ = (id) => document.getElementById(id);

/* ---------------- menu state ---------------- */
// The selection lives on the game (persisted to localStorage there); the
// menu below only renders it and sends changes back via applySelection.
function sel() { return game.getSelection(); }

/* ---------------- team grid ---------------- */
const teamGrid = $('team-grid');
for (const key of TEAM_KEYS) {
  const t = TEAMS[key];
  const card = document.createElement('div');
  card.className = 'team-card';
  card.dataset.team = key;
  card.innerHTML = `<span class="swatch" style="background:${hexCss(t.jersey)}"></span>`
    + `<span class="tc-name">${t.name}</span><span class="tc-short">${t.short}</span>`
    + `<div class="tc-id">${t.identity}</div>`;
  card.addEventListener('click', () => {
    game.audio.ensure();
    game.audio.click();
    const next = { homeKey: key, presetKey: TEAMS[key].formation, captainSlot: -1 };
    if (game.awayKey === key) next.awayKey = game.rollOpponent();
    game.applySelection(next);
    renderMenu();
  });
  teamGrid.appendChild(card);
}

/* ---------------- opponent shuffle ---------------- */
$('shuffle-btn').addEventListener('click', () => {
  game.audio.ensure();
  game.audio.click();
  game.applySelection({ awayKey: game.rollOpponent() });
  renderMenu();
});

/* ---------------- formation presets ---------------- */
const presetRow = $('preset-row');
for (const key of Object.keys(PRESETS)) {
  const b = document.createElement('button');
  b.className = 'diff-btn';
  b.dataset.preset = key;
  b.textContent = PRESETS[key].label;
  b.addEventListener('click', () => {
    game.audio.ensure();
    game.audio.click();
    game.applySelection({ presetKey: key, captainSlot: -1 });
    renderMenu();
  });
  presetRow.appendChild(b);
}

/* ---------------- difficulty ---------------- */
const diffBtns = [...document.querySelectorAll('.diff-btn[data-diff]')];
diffBtns.forEach((b) => b.addEventListener('click', () => {
  game.audio.ensure();
  game.audio.click();
  game.applySelection({ diffKey: b.dataset.diff });
  renderMenu();
}));

/* ---------------- render the whole menu from game state ---------------- */
function renderMenu() {
  const s = sel();
  const home = TEAMS[s.homeKey];
  const away = TEAMS[s.awayKey];
  const preset = PRESETS[s.presetKey];

  // Best line is re-read here (not only at boot): after a real match the
  // menu must show the updated Played count (sim matches never write it).
  const mb = $('menu-best');
  if (mb) {
    mb.textContent = game.best
      ? `Wins: ${game.best.wins} • Biggest win: +${game.best.bestWin} • Played: ${game.best.played}`
      : '';
  }

  document.querySelectorAll('.team-card').forEach((c) =>
    c.classList.toggle('active', c.dataset.team === s.homeKey));
  $('vs-home').textContent = home.name.toUpperCase();
  $('vs-away').textContent = away.name.toUpperCase();
  $('vs-home').style.color = hexCss(home.jersey);
  $('vs-away').style.color = hexCss(away.jersey);

  document.querySelectorAll('.diff-btn[data-preset]').forEach((b) =>
    b.classList.toggle('active', b.dataset.preset === s.presetKey));
  diffBtns.forEach((b) => b.classList.toggle('active', b.dataset.diff === s.diffKey));

  $('preset-shape').textContent = preset.shape;
  $('preset-style').textContent = `${preset.label} — ${preset.style}`;

  // Mini-diagram: dots for the home XI in the current preset. Attack runs
  // upward; the keeper sits at the bottom. Captain gets a gold ring.
  const mp = $('mini-pitch');
  mp.innerHTML = '';
  const homePlayers = game.players.filter((p) => p.team === s.homeKey);
  for (const p of homePlayers) {
    const slot = preset.slots[p.slot];
    const dot = document.createElement('div');
    dot.className = 'mp-dot' + (p.role === 'GK' ? ' gk' : '') + (p.captain ? ' capt' : '');
    dot.style.background = p.role === 'GK' ? '#e91e63' : hexCss(home.jersey);
    dot.style.left = `${((slot.z + 22) / 44) * 100}%`;
    dot.style.top = `${96 - (slot.x / 34) * 88}%`;
    dot.textContent = p.num;
    mp.appendChild(dot);
  }

  // Captain picker: the four outfield players of the home team.
  const cl = $('captain-list');
  cl.innerHTML = '';
  for (const p of homePlayers.filter((q) => q.role !== 'GK')) {
    const b = document.createElement('button');
    b.className = 'captain-btn' + (p.captain ? ' active' : '');
    b.innerHTML = `<span class="cap-num">#${p.num} ${p.role}</span>${p.name}${p.captain ? ' (C)' : ''}`;
    b.addEventListener('click', () => {
      game.audio.ensure();
      game.audio.click();
      game.applySelection({ captainSlot: p.slot });
      renderMenu();
    });
    cl.appendChild(b);
  }
}

const best = game.best;
const menuBest = $('menu-best');
if (menuBest && best) {
  menuBest.textContent = `Wins: ${best.wins} • Biggest win: +${best.bestWin} • Played: ${best.played}`;
}

$('start-btn').addEventListener('click', () => {
  game.audio.ensure();
  game.audio.click();
  game.startMatch(sel().diffKey);
});
$('rematch-btn').addEventListener('click', () => {
  game.audio.ensure();
  game.audio.click();
  game.startMatch(game.diffKey);
});
$('menu-btn').addEventListener('click', () => {
  game.audio.ensure();
  game.audio.click();
  game.toMenu();
  renderMenu();
});

// Touch controls only on touch devices.
if (window.matchMedia('(pointer: coarse)').matches) {
  $('touch').classList.remove('hidden');
}

renderMenu();
game.start();

// ---- deterministic screenshot driver (?shot=...) ----
if (shot === 'kickoff') {
  // Fixed away side for the shot (or ?away=XXX); the frame is composed
  // from behind the home goal so a goal is in shot.
  const awayKey = shotAway && TEAMS[shotAway] ? shotAway : 'AZC';
  game.applySelection({ homeKey: 'CRV', awayKey, presetKey: 'balanced', captainSlot: -1, diffKey: 'classic' });
  game.startMatch('classic');
  game.setState('play');
  // Elevated view from behind the home goal: BOTH goals in frame — the
  // near goal sits in the lower frame, the far goal upper-middle, centre
  // spot mid-frame. Camera picked by NDC projection search (fov 50,
  // 1280x800): near-goal corners y in [-0.83,-0.45], far-goal y in
  // [0.52,0.59], worst |NDC| 0.83, sightline clears the west-stand roof
  // by ~0.7 m. The old (-42,9,8)->(6,1,-2) left the whole near goal below
  // the frame (NDC y -1.07..-1.35, QC REV1 finding 3). Look target y=-1
  // (just under the pitch) tilts the view down enough to lift the near
  // goal clear of the bottom HUD hint bar.
  game.testHooks().setShotCamera(-43, 13, 14, -14, -1, 0);
} else if (shot === 'goal') {
  game.applySelection({ homeKey: 'CRV', awayKey: 'AZC', presetKey: 'balanced', captainSlot: -1, diffKey: 'classic' });
  game.startMatch('classic');
  game.testHooks().setScore(0, 0);
  // Realistic clock for the staged goal: 23' (first half), so the banner
  // reads "L. Vane (C) 23'" instead of a 1' goal at 00:00 (Red Team R4).
  game.testHooks().setClock(23);
  setTimeout(() => game.testHooks().forceGoal('home'), 400);
} else if (shot === 'fulltime') {
  game.applySelection({ homeKey: 'CRV', awayKey: 'AZC', presetKey: 'balanced', captainSlot: -1, diffKey: 'classic' });
  // REAL match, not staged: run AI-vs-AI sims until one has at least two
  // goals, then show the results screen for that exact match — score,
  // scorers, stats and possession all come from the sim, not from hooks.
  let sim = game.testHooks().simMatch(1);
  for (let i = 0; i < 3 && sim.lastMatch.score.CRV + sim.lastMatch.score.AZC < 2; i++) {
    sim = game.testHooks().simMatch(1);
  }
  game.testHooks().displayResults(sim.lastMatch);
}
