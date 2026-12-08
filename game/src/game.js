// game.js — STADIUM ARCADIUM state machine, input, camera, HUD, results, test hooks.
// menu -> countdown -> play -> goal -> replay -> kickoffcount -> play ...
// goal/out/keeperball -> halftime -> fulltime -> results.
// The match always ends: 2 x 45 match minutes at ~6x real time (~15 real min).

import { CFG, TEAMS, PRESETS, COUNTER_PRESET, TEAM_KEYS, TAU, clamp, damp, fmtClock, rand, store } from './core.js';
import { ArcadiumAudio } from './audio.js';
import { createBall, buildBallMesh, stepBall, restartSpot } from './physics.js';
import { makeSquad, buildPlayerRig, posePlayer } from './characters.js';
import { buildStadium } from './stadium.js';
import { updateAI, formationHome } from './ai.js';
import { attackDir, goalX, ownGoalX, doShoot, doPass, moveToward } from './actions.js';

const P = CFG.pitch;

const cssHex = (hex) => '#' + hex.toString(16).padStart(6, '0');
/** Readable text on a kit-colour chip: dark text on light kits (Ivory Peak,
 *  Golden Ridge), white text on dark kits. */
function textOn(hex) {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 150 ? '#16161c' : '#ffffff';
}

export class ArcadiumGame {
  constructor(container, opts = {}) {
    this.container = container;
    this.opts = opts;
    this.time = 0;
    this.timeScale = 1;
    this.simAI = false;
    this.simulating = false;
    this.paused = false;
    this.state = 'menu';
    this.stateT = 0;
    this.half = 1;
    this.clockMin = 0;
    // --- match selection (menu): home club, away club, formation, captain ---
    this.homeKey = store.get('team', 'CRV');
    if (!TEAMS[this.homeKey]) this.homeKey = 'CRV';
    this.awayKey = store.get('away', 'AZC');
    if (!TEAMS[this.awayKey] || this.awayKey === this.homeKey) this.awayKey = 'AZC';
    this.presetKey = store.get('formation', TEAMS[this.homeKey].formation);
    if (!PRESETS[this.presetKey]) this.presetKey = TEAMS[this.homeKey].formation;
    this.awayPresetKey = COUNTER_PRESET[this.presetKey];
    this.captainSlot = store.get('captain', -1);
    this.score = { [this.homeKey]: 0, [this.awayKey]: 0 };
    this.scorers = [];
    this.stats = this.freshStats();
    this.possTime = { [this.homeKey]: 0, [this.awayKey]: 0 };
    this.diffKey = opts.diff || store.get('diff', 'classic');
    if (!CFG.diffs[this.diffKey]) this.diffKey = 'classic';
    this.diff = CFG.diffs[this.diffKey];
    this.controlled = null;
    this.passTarget = null;
    this.passTimer = 0;
    this.shot = null;
    this.events = [];
    this.audio = new ArcadiumAudio();
    this.muted = store.get('muted', false);
    this.shotHold = !!opts.shotHold;
    this.shotCam = null; // fixed camera override for screenshot shots
    this.bannerQueue = [];
    this.chargePower = -1; // -1 = not charging
    this.keys = {};
    this.touch = { x: 0, z: 0, sprint: false };
    this.autoSwitchT = 0;
    this.waveT = 26;
    this.confetti = null;
    this.best = store.get('best', null);
    // --- v5: stamina economy (soccer.lat pattern, own numbers) ---
    // 0-100, HUD bar only (no digits). SHIFT sprint drains slow,
    // double-tap SHIFT = super-sprint drains fast. Refills walking/idle.
    // At 0 the player is exhausted until stamina recovers past 30.
    this.stamina = 100;
    this.staminaExhausted = false;
    this.superSprint = false;
    this._shiftLastT = -9;
    this._shiftTapCount = 0;
    // --- v5: goal flow: goal (banner) -> replay -> kickoffcount -> play ---
    this.goalScorer = null;
    this.replaySkipT = 0;
    this.kickoffTeamNext = null;
    // --- v5: keeper's ball: { team, t } while the keeper holds the ball ---
    this.keeperBall = null;
    this.playerStats = {}; // name -> { name, team, goals, shots, onTarget }

    this.setupRenderer();
    this.setupScene();
    this.setupPlayers();
    this.setupHUD();
    this.setupInput();
    this.resetKickoff(this.homeKey);
    this.state = 'menu';
    this.updateHUD();
  }

  freshStats() {
    return {
      shots: { [this.homeKey]: 0, [this.awayKey]: 0 },
      shotsOn: { [this.homeKey]: 0, [this.awayKey]: 0 },
      saves: { [this.homeKey]: 0, [this.awayKey]: 0 },
      // v4 full-time stats: xG accumulates per shot (actions.js shotXG),
      // bigChances counts shots with xG >= 0.30, corners count restarts
      // awarded from a ball out behind the goal line (see onOut).
      xg: { [this.homeKey]: 0, [this.awayKey]: 0 },
      bigChances: { [this.homeKey]: 0, [this.awayKey]: 0 },
      corners: { [this.homeKey]: 0, [this.awayKey]: 0 },
    };
  }

  /** Resolve the pending shot (set by doShoot): it counts as ON TARGET
   *  only if its flight actually reached the goal — a goal, a keeper save,
   *  or the woodwork. Blocked, gathered, or wide shots are off target.
   *  Called exactly once per shot; a second call is a no-op. */
  resolveShot(onTarget) {
    const s = this.shot;
    if (!s) return;
    this.shot = null;
    if (onTarget) {
      this.stats.shotsOn[s.team]++;
      // v5: per-player on-target for the MVP race.
      if (s.shooter && this.playerStats[s.shooter]) this.playerStats[s.shooter].onTarget++;
    }
  }

  /* ---------------- renderer / scene ---------------- */
  setupRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x141033, 90, 260);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
    this.camera.position.set(0, 18, 34);
    window.addEventListener('resize', () => this.onResize());
    this.onResize();
  }

  onResize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setupScene() {
    this.stadium = buildStadium(this.scene);
    this.ball = createBall();
    this.ball.mesh = buildBallMesh();
    this.scene.add(this.ball.mesh);
    // v5 ball markers: a white downward chevron under the ball, plus a
    // small ring on the ground while a player controls the ball.
    const chevGeo = new THREE.ConeGeometry(0.22, 0.3, 4);
    chevGeo.rotateX(Math.PI); // point down
    chevGeo.rotateY(Math.PI / 4);
    this.ballChevron = new THREE.Mesh(chevGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.scene.add(this.ballChevron);
    this.ballRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.035, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    this.ballRing.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballRing);
  }

  /** Keep the ball chevron + possession ring glued to the ball. */
  updateBallMarkers() {
    const b = this.ball.pos;
    this.ballChevron.position.set(b.x, 0.16, b.z);
    this.ballChevron.visible = this.state !== 'menu' && this.state !== 'results';
    this.ballRing.position.set(b.x, 0.03, b.z);
    this.ballRing.visible = !!this.ball.owner && this.state !== 'menu' && this.state !== 'results';
  }

  setupPlayers() {
    this.players = [];
    this.buildSquads();
    this.controlled = this.players.find((p) => p.team === this.homeKey && p.captain)
      || this.players.find((p) => p.team === this.homeKey && p.role === 'FW');
  }

  /** (Re)build both squads from the current selection. Old rigs are removed
   *  from the scene first, so a preset/team change never leaves ghost players. */
  buildSquads() {
    for (const p of this.players) {
      if (p.rig) this.scene.remove(p.rig.root);
    }
    this.players = [
      ...makeSquad(this.homeKey, this.presetKey, this.captainSlot, this.homeKey),
      ...makeSquad(this.awayKey, this.awayPresetKey, -1, this.homeKey),
    ];
    for (const p of this.players) {
      const rig = buildPlayerRig(p);
      this.scene.add(rig);
      formationHome(p, 1, this.homeKey);
      p.pos.copy(p.home);
    }
  }

  /** Apply a menu selection (team / opponent / formation / captain / diff),
   *  persist it, repaint the stands, and rebuild the squads. */
  applySelection(sel = {}) {
    if (sel.homeKey && TEAMS[sel.homeKey]) this.homeKey = sel.homeKey;
    if (sel.awayKey && TEAMS[sel.awayKey] && sel.awayKey !== this.homeKey) this.awayKey = sel.awayKey;
    if (sel.presetKey && PRESETS[sel.presetKey]) this.presetKey = sel.presetKey;
    if (sel.captainSlot !== undefined) this.captainSlot = sel.captainSlot;
    if (sel.diffKey && CFG.diffs[sel.diffKey]) { this.diffKey = sel.diffKey; this.diff = CFG.diffs[sel.diffKey]; }
    this.awayPresetKey = COUNTER_PRESET[this.presetKey];
    store.set('team', this.homeKey);
    store.set('away', this.awayKey);
    store.set('formation', this.presetKey);
    store.set('captain', this.captainSlot);
    store.set('diff', this.diffKey);
    this.stadium.setTeams(this.homeKey, this.awayKey);
    this.buildSquads();
    this.score = { [this.homeKey]: 0, [this.awayKey]: 0 };
    this.stats = this.freshStats();
    this.possTime = { [this.homeKey]: 0, [this.awayKey]: 0 };
    this.playerStats = {};
    this.stamina = 100;
    this.keeperBall = null;
    this.scorers = [];
    this.resetKickoff(this.homeKey);
    this.updateHUD();
  }

  /** Pick a random opponent from the 7 clubs that are not the home team. */
  rollOpponent() {
    const pool = TEAM_KEYS.filter((k) => k !== this.homeKey);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /** Re-tactic one team mid-match (half-time AI adaptation): roles, numbers
   *  and homes come from the new preset; the captain keeps his armband
   *  (captaincy sticks to the slot, not the shirt number). Rigs are rebuilt
   *  because shirt numbers are baked into the rig textures. */
  applyPreset(teamKey, presetKey) {
    if (!PRESETS[presetKey]) return;
    if (teamKey === this.awayKey) this.awayPresetKey = presetKey;
    if (teamKey === this.homeKey) this.presetKey = presetKey;
    for (const p of this.players) {
      if (p.team !== teamKey) continue;
      const slot = PRESETS[presetKey].slots[p.slot];
      p.preset = presetKey;
      p.role = slot.role;
      p.num = slot.num;
      if (p.rig) this.scene.remove(p.rig.root);
      this.scene.add(buildPlayerRig(p));
      formationHome(p, this.half, this.homeKey);
    }
  }

  /** Current selection, for the menu and the test hooks. */
  getSelection() {
    return {
      homeKey: this.homeKey, awayKey: this.awayKey,
      presetKey: this.presetKey, awayPresetKey: this.awayPresetKey,
      captainSlot: this.captainSlot, diffKey: this.diffKey,
      captain: (this.players.find((p) => p.team === this.homeKey && p.captain) || {}).name || null,
    };
  }

  /* ---------------- HUD ---------------- */
  setupHUD() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'), score: $('score'), clock: $('clock'), half: $('half'),
      homeName: $('home-name'), awayName: $('away-name'),
      banner: $('banner'), bannerSub: $('banner-sub'),
      bannerWrap: $('banner-wrap'),
      power: $('power'), powerFill: $('power-fill'),
      hint: $('hint'), menu: $('menu'), results: $('results'),
      pause: $('pause'), muteBtn: $('mute-btn'),
      resTitle: $('res-title'), resScore: $('res-score'),
      resStats: $('res-stats'), resScorers: $('res-scorers'), resBest: $('res-best'),
      resHome: $('res-home'), resAway: $('res-away'),
      resHomeClub: $('res-home-club'), resAwayClub: $('res-away-club'),
      resHomeName: $('res-home-name'), resAwayName: $('res-away-name'),
      resScoreBig: $('res-score-big'),
      stamina: $('stamina'), staminaFill: $('stamina-fill'),
      keeper: $('keeper-state'), keeperText: $('keeper-text'),
      skip: $('skip-prompt'), bannerChip: $('banner-chip'),
      resMvp: $('res-mvp'), resPhoto: $('res-photo'),
      touch: $('touch'),
    };
    if (this.el.muteBtn) {
      this.el.muteBtn.textContent = this.muted ? '🔇' : '🔊';
      this.el.muteBtn.addEventListener('click', () => this.toggleMute());
    }
    this.audio.setMuted(this.muted);
  }

  toggleMute() {
    this.muted = !this.muted;
    store.set('muted', this.muted);
    this.audio.setMuted(this.muted);
    if (this.el.muteBtn) this.el.muteBtn.textContent = this.muted ? '🔇' : '🔊';
  }

  showBanner(text, sub = '', ms = 1600) {
    if (!this.el.banner) return;
    this.el.banner.textContent = text;
    if (this.el.bannerSub) this.el.bannerSub.textContent = sub;
    if (this.el.bannerChip) this.el.bannerChip.classList.add('hidden');
    // v5: the banner's parent is #banner-row (chip row); the element the
    // CSS shows/hides is #banner-wrap — use it, not parentElement.
    this.el.bannerWrap.classList.add('show');
    clearTimeout(this._bannerTO);
    // In screenshot-hold mode the banner stays up for the capture.
    if (this.shotHold) return;
    this._bannerTO = setTimeout(() => this.el.bannerWrap.classList.remove('show'), ms);
  }

  /** Goal banner with the scorer's avatar chip (team-colour disc with
   *  initials) next to the GOAL! text. The banner is hidden by the goal
   *  flow itself, not by the generic timeout. */
  showGoalBanner(scorer, team) {
    if (!this.el.banner) return;
    this.el.banner.textContent = 'GOAL!';
    if (this.el.bannerSub) {
      this.el.bannerSub.textContent = `${scorer.name}${scorer.captain ? ' (C)' : ''} ${Math.max(1, Math.floor(this.clockMin))}' — ${TEAMS[this.homeKey].short} ${this.score[this.homeKey]} : ${this.score[this.awayKey]} ${TEAMS[this.awayKey].short}`;
    }
    if (this.el.bannerChip) {
      const initials = scorer.name.split(' ').map((w) => w[0]).join('').replace('.', '').slice(0, 2).toUpperCase();
      this.el.bannerChip.textContent = initials;
      const kit = team === this.homeKey || team === this.awayKey
        ? (scorer.role === 'GK' ? 0xe91e63 : TEAMS[team].jersey) : 0xffffff;
      this.el.bannerChip.style.background = cssHex(kit);
      this.el.bannerChip.style.color = textOn(kit);
      this.el.bannerChip.classList.remove('hidden');
    }
    this.el.bannerWrap.classList.add('show');
    clearTimeout(this._bannerTO);
  }

  hideBanner() {
    if (this.el.bannerWrap) this.el.bannerWrap.classList.remove('show');
    if (this.el.bannerChip) this.el.bannerChip.classList.add('hidden');
  }

  updateHUD() {
    if (!this.el.score) return;
    this.el.score.textContent = `${this.score[this.homeKey]} – ${this.score[this.awayKey]}`;
    this.el.clock.textContent = fmtClock(this.clockMin);
    this.el.half.textContent = this.half === 1 ? '1ST HALF' : '2ND HALF';
    if (this.el.homeName) this.el.homeName.textContent = TEAMS[this.homeKey].short;
    if (this.el.awayName) this.el.awayName.textContent = TEAMS[this.awayKey].short;
    this.el.hud.classList.toggle('hidden', this.state === 'menu' || this.state === 'results');
    // Stamina bar (v5): long yellow bar, bottom centre; visible in play.
    if (this.el.stamina) {
      this.el.stamina.classList.toggle('hidden', this.state !== 'play' && this.state !== 'keeperball' && this.state !== 'countdown');
      if (this.el.staminaFill) this.el.staminaFill.style.width = `${Math.max(0, Math.min(100, this.stamina))}%`;
    }
    // Keeper's ball countdown under the scoreboard (v5).
    if (this.el.keeper) {
      const kb = this.keeperBall;
      this.el.keeper.classList.toggle('hidden', !kb);
      if (kb && this.el.keeperText) {
        this.el.keeperText.textContent = `${TEAMS[kb.team].name.toUpperCase()} KEEPER'S BALL — ${Math.ceil(kb.t)}`;
      }
    }
    // Replay skip prompt, bottom right (v5).
    if (this.el.skip) this.el.skip.classList.toggle('hidden', this.state !== 'replay');
  }

  /* ---------------- input ---------------- */
  setupInput() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.code === 'KeyM') this.toggleMute();
      if (e.code === 'KeyP' || e.code === 'Escape') this.togglePause();
      if (e.code === 'Tab' || e.code === 'KeyQ') this.cycleControlled();
      if (e.code === 'Space') this.startCharge();
      if (e.code === 'KeyX') this.tryPass(false);
      // v5: C is contextual — through ball with the ball, tackle without
      // it (tap = poke, hold = slide; see keyup + step tackle logic).
      if (e.code === 'KeyC') {
        if (this.state === 'play' && this.controlled && this.ball.owner === this.controlled) this.tryPass(true);
        else { this._tackleDownT = this.time; this._tackleSlid = false; }
      }
      // v5: E = raise hand ("pass to me"), held while the key is down.
      if (e.code === 'KeyE' && this.controlled) this.controlled.raiseHand = true;
      // v5: double-tap SHIFT (within 0.35 s) = super-sprint.
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight')) {
        if (this.time - this._shiftLastT < 0.35) this.superSprint = true;
        this._shiftLastT = this.time;
      }
      this.audio.ensure();
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Space') this.releaseShoot();
      // v5: releasing C quickly = poke tackle; a long hold already slid.
      if (e.code === 'KeyC' && this._tackleDownT !== undefined && !this._tackleSlid) {
        if (this.time - this._tackleDownT < 0.18) this.doPoke();
        this._tackleDownT = undefined;
      }
      if (e.code === 'KeyE' && this.controlled) this.controlled.raiseHand = false;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.superSprint = false;
    });
    window.addEventListener('blur', () => { this.keys = {}; if (this.chargePower >= 0) this.releaseShoot(); });
    this.setupTouch();
  }

  setupTouch() {
    const t = this.el.touch;
    if (!t) return;
    const joy = document.getElementById('joy');
    const knob = document.getElementById('joy-knob');
    let joyId = null;
    const setKnob = (dx, dy) => {
      const len = Math.hypot(dx, dy);
      const cl = len > 34 ? 34 / len : 1;
      knob.style.transform = `translate(${dx * cl}px, ${dy * cl}px)`;
      this.touch.x = (dx * cl) / 34;
      this.touch.z = (dy * cl) / 34;
    };
    joy.addEventListener('pointerdown', (e) => {
      joyId = e.pointerId; joy.setPointerCapture(e.pointerId);
      const r = joy.getBoundingClientRect();
      setKnob(e.clientX - r.left - 52, e.clientY - r.top - 52);
      this.audio.ensure();
    });
    joy.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyId) return;
      const r = joy.getBoundingClientRect();
      setKnob(e.clientX - r.left - 52, e.clientY - r.top - 52);
    });
    const endJoy = () => { joyId = null; setKnob(0, 0); };
    joy.addEventListener('pointerup', endJoy);
    joy.addEventListener('pointercancel', endJoy);
    const bind = (id, down, up) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); down(); this.audio.ensure(); });
      if (up) { b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); }
    };
    bind('btn-pass', () => this.tryPass(false));
    bind('btn-thru', () => this.tryPass(true));
    bind('btn-shoot', () => this.startCharge(), () => this.releaseShoot());
    bind('btn-sprint', () => { this.touch.sprint = true; }, () => { this.touch.sprint = false; });
    bind('btn-swap', () => this.cycleControlled());
  }

  togglePause() {
    if (this.state !== 'play' && this.state !== 'countdown') return;
    this.paused = !this.paused;
    if (this.el.pause) this.el.pause.classList.toggle('hidden', !this.paused);
  }

  cycleControlled() {
    if (this.state !== 'play') return;
    const mates = this.players.filter((p) => p.team === this.homeKey);
    const i = mates.indexOf(this.controlled);
    this.controlled = mates[(i + 1) % mates.length];
  }

  moveInput() {
    let x = 0, z = 0;
    if (this.keys.KeyW || this.keys.ArrowUp) z -= 1;
    if (this.keys.KeyS || this.keys.ArrowDown) z += 1;
    if (this.keys.KeyA || this.keys.ArrowLeft) x -= 1;
    if (this.keys.KeyD || this.keys.ArrowRight) x += 1;
    x += this.touch.x; z += this.touch.z;
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    return { x, z, mag: Math.min(1, l) };
  }

  startCharge() {
    if (this.state !== 'play' || this.chargePower >= 0) return;
    const c = this.controlled;
    if (!c || this.ball.owner !== c) return;
    this.chargePower = 0;
    if (this.el.power) this.el.power.classList.add('show');
  }

  releaseShoot() {
    if (this.chargePower < 0) return;
    const power = clamp(this.chargePower, 0.15, 1);
    this.chargePower = -1;
    if (this.el.power) this.el.power.classList.remove('show');
    if (this.state !== 'play') return;
    const c = this.controlled;
    if (!c || this.ball.owner !== c) return;
    // Aim at the far corner from the keeper, nudged by the player's strafe.
    const gk = this.players.find((p) => p.team !== c.team && p.role === 'GK');
    const mv = this.moveInput();
    let aimZ = gk.pos.z >= 0 ? -0.75 : 0.75;
    aimZ = clamp(aimZ + mv.x * 0.35, -1, 1);
    doShoot(this, c, power, aimZ);
    this.autoSwitchSoon();
  }

  tryPass(through) {
    if (this.state !== 'play' && this.state !== 'keeperball') return;
    const c = this.controlled;
    if (!c || this.ball.owner !== c) return;
    // v5: during keeper's ball, X/pass distributes early and play resumes.
    const wasKeeperBall = this.state === 'keeperball';
    const mv = this.moveInput();
    let dx = mv.x, dz = mv.z;
    if (Math.hypot(dx, dz) < 0.1) { dx = Math.sin(c.facing); dz = Math.cos(c.facing); }
    const l = Math.hypot(dx, dz) || 1;
    if (doPass(this, c, dx / l, dz / l, through)) {
      if (wasKeeperBall) { this.keeperBall = null; this.setState('play'); this.updateHUD(); }
      else this.autoSwitchSoon();
    }
  }

  /** v5 poke tackle (tap C while defending): a short lunge that pokes
   *  the ball loose if the carrier is within reach. */
  doPoke() {
    if (this.state !== 'play') return;
    const c = this.controlled;
    if (!c || this.ball.owner === c || c.slideT >= 0 || c.downT > 0) return;
    const carrier = this.ball.owner;
    if (!carrier) return;
    const d = Math.hypot(carrier.pos.x - c.pos.x, carrier.pos.z - c.pos.z);
    if (d > 1.5) return; // out of reach: the poke whiffs
    c.kickT = 0;
    this.ball.owner = null;
    this.ball.vel.set((this.ball.pos.x - c.pos.x) * 4, 1.5, (this.ball.pos.z - c.pos.z) * 4);
    this.ball.lastTouch = c.team;
    this.events.push({ type: 'poke', by: c });
  }

  /** v5 slide tackle (hold C while defending): feet-first, horizontal,
   *  sliding several metres with a visible recovery cost (downT). */
  doSlide() {
    const c = this.controlled;
    if (!c || this.state !== 'play' || c.slideT >= 0 || c.downT > 0) return;
    if (this.ball.owner === c) return;
    c.slideT = 0;
    // Slide toward the ball (or the player's facing if the ball is loose).
    const tx = this.ball.pos.x - c.pos.x, tz = this.ball.pos.z - c.pos.z;
    const l = Math.hypot(tx, tz) || 1;
    c.facing = Math.atan2(tx / l, tz / l);
    c.slideDir = c.facing;
    c.vel.set(Math.sin(c.facing) * 11, 0, Math.cos(c.facing) * 11);
    this._tackleSlid = true;
    this.events.push({ type: 'slide', by: c });
  }

  autoSwitchSoon() {
    this._switchAt = this.time + 0.12;
  }

  /* ---------------- match flow ---------------- */
  resetKickoff(kickoffTeam) {
    for (const p of this.players) {
      formationHome(p, this.half, this.homeKey);
      p.pos.copy(p.home);
      p.vel.set(0, 0, 0);
      p.celebrate = false;
      p.diveT = -1;
      p.kickT = -1;
      // v5: a reset clears tackle/recovery/gesture state.
      p.slideT = -1;
      p.downT = 0;
      p.raiseHand = false;
      p.facing = attackDir(p.team, this.half, this.homeKey) > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    this.keeperBall = null;
    this.goalScorer = null;
    this.replaySkipT = 0;
    // Kickoff team: the captain takes it, with the most advanced other
    // outfield player beside him on the centre spot.
    const dir = attackDir(kickoffTeam, this.half, this.homeKey);
    const kickers = this.players
      .filter((p) => p.team === kickoffTeam && p.role !== 'GK')
      .sort((a, b) => (b.captain - a.captain)
        || (PRESETS[b.preset].slots[b.slot].x - PRESETS[a.preset].slots[a.slot].x)
        || (a.slot - b.slot));
    const kicker = kickers[0];
    const partner = kickers[1];
    kicker.pos.set(-dir * 0.7, 0, -0.6);
    partner.pos.set(-dir * 0.7, 0, 0.6);
    this.ball.owner = kicker;
    this.ball.pos.set(-dir * 0.7 + Math.sin(kicker.facing) * 0.45, CFG.ballR, -0.6 + Math.cos(kicker.facing) * 0.45);
    this.ball.vel.set(0, 0, 0);
    this.ball.lastTouch = kickoffTeam;
    this.passTarget = null;
    // The user controls the captain when his team kicks off; otherwise the
    // home outfield player nearest the ball.
    if (kickoffTeam === this.homeKey) {
      this.controlled = kicker;
    } else {
      this.controlled = this.players
        .filter((p) => p.team === this.homeKey && p.role !== 'GK')
        .reduce((a, q) => (Math.hypot(q.pos.x - this.ball.pos.x, q.pos.z - this.ball.pos.z)
          < Math.hypot(a.pos.x - this.ball.pos.x, a.pos.z - this.ball.pos.z) ? q : a));
    }
    this.kickoffTeam = kickoffTeam;
    // Any shot still in flight dies at the whistle/reset — it never
    // reached the goal, so it resolves off target.
    this.resolveShot(false);
  }

  startMatch(sel) {
    // sel: a difficulty key string ('classic'), or a selection object
    // { diffKey, homeKey, awayKey, presetKey, captainSlot } from the menu.
    if (typeof sel === 'string') sel = { diffKey: sel };
    if (sel && Object.keys(sel).length) this.applySelection(sel);
    this.audio.ensure();
    this.score = { [this.homeKey]: 0, [this.awayKey]: 0 };
    this.scorers = [];
    this.stats = this.freshStats();
    this.possTime = { [this.homeKey]: 0, [this.awayKey]: 0 };
    this.playerStats = {};
    this.stamina = 100;
    this.staminaExhausted = false;
    this.superSprint = false;
    this.keeperBall = null;
    this.half = 1;
    this.clockMin = 0;
    this.simAI = false;
    this.resetKickoff(this.homeKey);
    this.setState('countdown');
    if (this.el.menu) this.el.menu.classList.add('hidden');
    if (this.el.results) this.el.results.classList.add('hidden');
    this.stadium.setTeams(this.homeKey, this.awayKey);
    this.stadium.setCrowdMode('idle');
    this.audio.whistle('short');
    this.updateHUD();
  }

  toMenu() {
    this.resetKickoff(this.homeKey);
    this.setState('menu');
    this.clearConfetti();
    this.stadium.setCrowdMode('idle');
    if (this.el.menu) this.el.menu.classList.remove('hidden');
    if (this.el.results) this.el.results.classList.add('hidden');
    this.updateHUD();
  }

  setState(s) {
    this.state = s;
    this.stateT = 0;
    this.updateHUD();
  }

  onGoal(team) {
    // Score FIRST, then the banner — the HUD must never lag the moment.
    this.score[team]++;
    const scorer = this.lastShotBy && this.lastShotBy.team === team ? this.lastShotBy : this.players.find((p) => p.team === team && p.role === 'FW');
    // A goal can never be credited to minute 0: the clock starts at 00:00.
    const minute = Math.max(1, Math.floor(this.clockMin));
    this.scorers.push({ name: scorer.name, team, minute, captain: !!scorer.captain });
    // v5: per-player goals for the MVP race.
    this.playerStats = this.playerStats || {};
    const ps = this.playerStats[scorer.name] || (this.playerStats[scorer.name] = { name: scorer.name, team, goals: 0, shots: 0, onTarget: 0 });
    ps.goals++;
    this.updateHUD();
    this.setState('goal');
    this.goalScorer = scorer;
    this.ball.owner = null;
    const gx = goalX(team, this.half, this.homeKey);
    // Celebration framing: if the ball is not already in the net (e.g. a
    // forced goal from a test hook), put it in the net so the goal moment
    // reads — ball in the net, keeper beaten — instead of mid-pitch.
    if (Math.abs(this.ball.pos.x) < P.L / 2 - 2) {
      this.ball.pos.set(gx - Math.sign(gx) * 0.6, CFG.ballR, 0.4);
      this.ball.vel.set(0, 0, 0);
    }
    this.stadium.wobbleNet(gx > 0 ? 'E' : 'W');
    this.stadium.setCrowdMode(team === this.homeKey ? 'cheerHome' : 'cheerAway');
    this.audio.cheer(team === this.homeKey);
    if (team === this.awayKey) this.audio.groan();
    // v5: "GOAL!" + scorer chip; NO confetti, NO flash, NO shake.
    this.showGoalBanner(scorer, team);
    for (const p of this.players) p.celebrate = p.team === team && p.role !== 'GK';
    this.events.push({ type: 'goal', team });
  }

  onOut(kind, x, z) {
    const spot = restartSpot(x, z, this.ball.lastTouch, this.half, this.homeKey, this.awayKey);
    // Corners are tracked from the restart itself: the ball went out
    // behind the goal line off the defending team, so the attackers get
    // the corner (restartSpot decides corner vs goal kick from lastTouch).
    if (spot.kind === 'corner') this.stats.corners[spot.team]++;
    this.setState('out');
    this.outSpot = spot;
    const label = spot.kind === 'corner' ? 'CORNER KICK' : spot.kind === 'goalkick' ? 'GOAL KICK' : 'THROW-IN';
    this.showBanner(label, TEAMS[spot.team].name, 1400);
    this.events.push({ type: 'out', kind: spot.kind, team: spot.team });
  }

  doRestart() {
    const spot = this.outSpot;
    if (!spot) { this.setState('play'); return; }
    const mates = this.players.filter((p) => p.team === spot.team && p.role !== 'GK');
    let taker = mates[0], bd = 1e9;
    for (const m of mates) {
      const d = Math.hypot(m.pos.x - spot.x, m.pos.z - spot.z);
      if (d < bd) { bd = d; taker = m; }
    }
    taker.pos.set(spot.x, 0, spot.z);
    taker.vel.set(0, 0, 0);
    this.ball.owner = taker;
    this.ball.pos.set(spot.x, CFG.ballR, spot.z);
    this.ball.vel.set(0, 0, 0);
    this.ball.lastTouch = spot.team;
    if (spot.team === this.homeKey) this.controlled = taker;
    this.outSpot = null;
    this.setState('play');
  }

  /** v5: after the replay, reset to kickoff positions and count down
   *  from 24 (~2.4 s) under a HOME/AWAY KICK-OFF banner; play resumes
   *  at zero. */
  startKickoffCount() {
    for (const p of this.players) p.celebrate = false;
    this.clearConfetti();
    this.stadium.setCrowdMode('idle');
    const lastScorer = this.scorers.length ? this.scorers[this.scorers.length - 1].team : this.awayKey;
    const conceded = lastScorer === this.homeKey ? this.awayKey : this.homeKey;
    this.kickoffTeamNext = conceded;
    this.resetKickoff(conceded);
    this.setState('kickoffcount');
    this.showBanner(conceded === this.homeKey ? 'HOME KICK-OFF' : 'AWAY KICK-OFF', `${CFG.match.kickoffCountFrom}`, 100000);
    clearTimeout(this._bannerTO); // the flow hides it, not the timer
    this.updateHUD();
  }

  /** v5: the keeper distributes the ball (a pass to a teammate) and
   *  play resumes — called at the end of the countdown, or early by X. */
  distributeKeeperBall() {
    const gk = this.ball.owner;
    this.keeperBall = null;
    if (gk && gk.role === 'GK') {
      const dir = attackDir(gk.team, this.half, this.homeKey);
      // Prefer a forward pass; if none is on, just release the ball.
      if (!doPass(this, gk, dir, 0, false)) {
        this.ball.owner = null;
        this.ball.vel.set(dir * 8, 2, 0);
      }
    }
    this.setState('play');
    this.updateHUD();
  }

  onHalfTime() {
    this.setState('halftime');
    this.audio.whistle('half');
    // v5: the banner stays up for the whole 5 s pause and its sub-text
    // counts down (see step) — so no auto-hide timeout here.
    this.showBanner('HALF-TIME', `HALF-TIME ${CFG.match.halfTimePauseSec}`, 100000);
    clearTimeout(this._bannerTO);
    this.stadium.setCrowdMode('wave');
    // The AI coach reacts at the break: chasing the game it attacks, sitting
    // on a lead it defends. No HUD announcement — the new shape shows at the
    // second-half kickoff.
    const diff = this.score[this.awayKey] - this.score[this.homeKey];
    if (diff <= -2) this.applyPreset(this.awayKey, 'attacking');
    else if (diff >= 2) this.applyPreset(this.awayKey, 'defensive');
  }

  onFullTime() {
    this.setState('fulltime');
    this.resolveShot(false); // a shot in flight at the whistle never counts
    this.audio.whistle('fulltime');
    this.stadium.setCrowdMode(this.score[this.homeKey] > this.score[this.awayKey] ? 'cheerHome' : this.score[this.awayKey] > this.score[this.homeKey] ? 'cheerAway' : 'wave');
    this.showBanner('FULL TIME', `${TEAMS[this.homeKey].short} ${this.score[this.homeKey]} : ${this.score[this.awayKey]} ${TEAMS[this.awayKey].short}`, 2200);
    // Save best result — only for matches actually played. Simulated
    // matches (simMatch) run through onFullTime too; counting them would
    // inflate "Played" with games nobody played (Red Team R1).
    if (!this.simulating) {
      const res = this.score[this.homeKey] > this.score[this.awayKey] ? 'win' : this.score[this.homeKey] < this.score[this.awayKey] ? 'loss' : 'draw';
      const wins = (this.best?.wins || 0) + (res === 'win' ? 1 : 0);
      const bestWin = Math.max(this.best?.bestWin || 0, this.score[this.homeKey] - this.score[this.awayKey]);
      this.best = { wins, bestWin, played: (this.best?.played || 0) + 1 };
      store.set('best', this.best);
      this.finalResult = res;
    } else {
      this.finalResult = this.score[this.homeKey] > this.score[this.awayKey] ? 'win' : this.score[this.homeKey] < this.score[this.awayKey] ? 'loss' : 'draw';
    }
  }

  /** v5 MVP: most goals; ties break on shots on target, then total
   *  shots, then the earliest goal. Transparent formula — see DESIGN §10.
   *  Returns null when nobody shot or scored (a 0-0 with no shots). */
  computeMVP() {
    const list = Object.values(this.playerStats || {});
    if (!list.length) return null;
    const withPlay = list.filter((p) => p.goals > 0 || p.shots > 0);
    if (!withPlay.length) return null;
    const earliestGoal = (name) => {
      const g = this.scorers.filter((s) => s.name === name);
      return g.length ? Math.min(...g.map((s) => s.minute)) : 999;
    };
    return [...withPlay].sort((a, b) =>
      (b.goals - a.goals) || (b.onTarget - a.onTarget) || (b.shots - a.shots)
      || (earliestGoal(a.name) - earliestGoal(b.name)))[0];
  }

  /** v5 team photo (DOM composition — the results overlay covers the 3D
   *  scene, so a 3D pose would be invisible behind the panel). Both teams
   *  pose in two rows in front of their ad board: three standing, two
   *  kneeling, name label under each player. */
  renderTeamPhoto() {
    if (!this.el.resPhoto) return;
    const teamBlock = (teamKey) => {
      const ps = this.players.filter((p) => p.team === teamKey).sort((a, b) => a.slot - b.slot);
      const stand = ps.slice(0, 3), kneel = ps.slice(3);
      const fig = (p, cls) => {
        const kit = p.role === 'GK' ? 0xe91e63 : TEAMS[teamKey].jersey;
        return `<div class="tp-player ${cls}"><div class="tp-fig" style="background:${cssHex(kit)};color:${textOn(kit)}">${p.num}</div><span>${p.name}</span></div>`;
      };
      return `<div class="tp-team"><div class="tp-board" style="background:${cssHex(TEAMS[teamKey].jersey)};color:${textOn(TEAMS[teamKey].jersey)}">${TEAMS[teamKey].name.toUpperCase()}</div>`
        + `<div class="tp-row">${stand.map((p) => fig(p, 'tp-stand')).join('')}</div>`
        + `<div class="tp-row">${kneel.map((p) => fig(p, 'tp-kneel')).join('')}</div></div>`;
    };
    this.el.resPhoto.innerHTML = `<div class="tp-title">TEAM PHOTO</div><div class="tp-photo">${teamBlock(this.homeKey)}${teamBlock(this.awayKey)}</div>`;
  }

  showResults() {
    this.setState('results');
    const r = this.finalResult;
    const title = r === 'win' ? 'YOU WIN!' : r === 'loss' ? 'YOU LOSE' : 'DRAW';
    if (this.el.resTitle) {
      this.el.resTitle.textContent = `${title} ${this.score[this.homeKey]}–${this.score[this.awayKey]}`;
      this.el.resTitle.className = 'res-title ' + r;
    }
    if (this.el.resScore) this.el.resScore.textContent = `${TEAMS[this.homeKey].name} vs ${TEAMS[this.awayKey].name} — Stadium Arcadium`;
    // Scoreboard header (reference style): team-colour chips with the big
    // score between them. Chip text follows kit luminance so light kits
    // (Ivory Peak, Golden Ridge) stay readable.
    const home = TEAMS[this.homeKey], away = TEAMS[this.awayKey];
    if (this.el.resHomeClub) {
      this.el.resHomeClub.style.background = cssHex(home.jersey);
      this.el.resHomeClub.style.color = textOn(home.jersey);
    }
    if (this.el.resAwayClub) {
      this.el.resAwayClub.style.background = cssHex(away.jersey);
      this.el.resAwayClub.style.color = textOn(away.jersey);
    }
    if (this.el.resHome) this.el.resHome.textContent = home.short;
    if (this.el.resAway) this.el.resAway.textContent = away.short;
    if (this.el.resHomeName) this.el.resHomeName.textContent = home.name;
    if (this.el.resAwayName) this.el.resAwayName.textContent = away.name;
    if (this.el.resScoreBig) this.el.resScoreBig.textContent = `${this.score[this.homeKey]} – ${this.score[this.awayKey]}`;
    const s = this.stats;
    const possTot = Math.max(1, this.possTime[this.homeKey] + this.possTime[this.awayKey]);
    // Possession is normalised: the two percentages always sum to 100.
    const possHome = Math.round((this.possTime[this.homeKey] / possTot) * 100);
    // No card rows: this game has no fouls by design, so there are no
    // cards to count — a 0–0 card row would read as tracked stats. The
    // footnote under the table says so instead (see shell.html).
    const rows = [
      ['Possession', `${possHome}%`, `${100 - possHome}%`],
      ['Expected Goals (xG)', s.xg[this.homeKey].toFixed(2), s.xg[this.awayKey].toFixed(2)],
      ['Big Chances', `${s.bigChances[this.homeKey]}`, `${s.bigChances[this.awayKey]}`],
      ['Total Shots', `${s.shots[this.homeKey]}`, `${s.shots[this.awayKey]}`],
      ['Shots on Target', `${s.shotsOn[this.homeKey]}`, `${s.shotsOn[this.awayKey]}`],
      ['Corners', `${s.corners[this.homeKey]}`, `${s.corners[this.awayKey]}`],
    ];
    if (this.el.resStats) {
      this.el.resStats.innerHTML = rows.map(([k, a, b]) =>
        `<div class="mstat-row"><b class="mstat-val home">${a}</b><span class="mstat-label">${k}</span><b class="mstat-val away">${b}</b></div>`).join('');
    }
    if (this.el.resScorers) {
      this.el.resScorers.innerHTML = this.scorers.length
        ? this.scorers.map((sc) => `<div>⚽ ${sc.name}${sc.captain ? ' (C)' : ''} ${sc.minute}' <span class="sc-team">${TEAMS[sc.team].name}</span></div>`).join('')
        : '<div>No goals in this match.</div>';
    }
    if (this.el.resBest && this.best) {
      this.el.resBest.textContent = `Wins: ${this.best.wins} • Biggest win: +${this.best.bestWin} • Played: ${this.best.played}`;
    }
    // v5: MVP card + staged team photo (both teams, two rows each).
    const mvp = this.computeMVP();
    if (this.el.resMvp) {
      this.el.resMvp.innerHTML = mvp
        ? `<div class="mvp-card"><span class="mvp-tag">MVP</span><b>${mvp.name}</b><span>${TEAMS[mvp.team].name} • ${mvp.goals} goal${mvp.goals === 1 ? '' : 's'} • ${mvp.onTarget} on target • ${mvp.shots} shots</span></div>`
        : '';
    }
    this.renderTeamPhoto();
    if (this.el.results) this.el.results.classList.remove('hidden');
    this.updateHUD();
  }

  /* ---------------- confetti ---------------- */
  spawnConfetti(gx, z) {
    this.clearConfetti();
    const n = 320;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const palette = [0xffd166, 0xd9382b, 0xffffff, 0x2266d8, 0xff5a3c];
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      pos[i * 3] = gx - Math.sign(gx) * rand(0, 3);
      pos[i * 3 + 1] = rand(4, 10);
      pos[i * 3 + 2] = z + rand(-4, 4);
      c.setHex(palette[i % palette.length]);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 0.32, vertexColors: true, sizeAttenuation: true });
    this.confetti = { points: new THREE.Points(geo, mat), vel: new Float32Array(n), life: 2.6 };
    for (let i = 0; i < n; i++) this.confetti.vel[i] = rand(1.2, 3.2);
    this.scene.add(this.confetti.points);
  }

  clearConfetti() {
    if (!this.confetti) return;
    this.scene.remove(this.confetti.points);
    this.confetti.points.geometry.dispose();
    this.confetti.points.material.dispose();
    this.confetti = null;
  }

  /* ---------------- per-frame update ---------------- */
  step(dt) {
    this.time += dt;
    this.stateT += dt;
    const inMatch = ['countdown', 'play', 'goal', 'replay', 'kickoffcount', 'keeperball', 'out', 'halftime'].includes(this.state);

    // Clock runs only during play (not celebrations, not pause).
    // v5: 0.10 match-min per real second (~6x real time). In simMatch the
    // clock runs 7.5x faster still, so a sim stays as quick as v4.
    if (this.state === 'play' && !this.paused) {
      this.clockMin += dt * CFG.match.minPerRealSec * (this.simulating ? 7.5 : 1);
      if (this.half === 1 && this.clockMin >= 45) { this.clockMin = 45; this.onHalfTime(); }
      else if (this.clockMin >= 90) { this.clockMin = 90; this.onFullTime(); }
    }

    if (this.state === 'countdown' && this.stateT > 1.8) this.setState('play');
    // --- v5 goal flow: GOAL! banner (frozen play) -> low replay ->
    // kickoff countdown -> play. No confetti/flash/shake. ---
    if (this.state === 'goal' && !this.shotHold && this.stateT > CFG.match.goalBannerSec) {
      this.hideBanner();
      this.setState('replay');
      this.replaySkipT = 0;
      this.updateHUD();
    }
    if (this.state === 'replay' && !this.shotHold) {
      // Hold SPACE to skip the replay (prompt shown bottom-right).
      if (this.keys.Space) this.replaySkipT += dt; else this.replaySkipT = 0;
      if (this.replaySkipT > 0.25 || this.stateT > CFG.match.replaySec) this.startKickoffCount();
    }
    if (this.state === 'kickoffcount') {
      // Countdown number runs 24 -> 0 over ~2.4 s while players reset.
      const remain = Math.max(0, Math.ceil(CFG.match.kickoffCountFrom * (1 - this.stateT / CFG.match.kickoffCountSec)));
      if (this.el.bannerSub) this.el.bannerSub.textContent = `${remain}`;
      if (this.stateT > CFG.match.kickoffCountSec) {
        this.hideBanner();
        this.setState('play');
        this.updateHUD();
      }
    }
    // --- v5 keeper's ball: the keeper holds the ball, ~14 s on the clock
    // under the scoreboard, then distributes. X/pass distributes early. ---
    if (this.state === 'keeperball' && this.keeperBall) {
      this.keeperBall.t -= dt;
      this.updateHUD();
      if (this.keeperBall.t <= 0) this.distributeKeeperBall();
    }
    if (this.state === 'out' && this.stateT > 1.1) this.doRestart();
    if (this.state === 'halftime') {
      // Visible HALF-TIME countdown: 5 -> 0 over the pause.
      const remain = Math.max(0, Math.ceil(CFG.match.halfTimePauseSec - this.stateT));
      if (this.el.bannerSub) this.el.bannerSub.textContent = `HALF-TIME ${remain}`;
      if (this.stateT > CFG.match.halfTimePauseSec) {
        // v5-fix (F1, QC): hide the HALF-TIME banner before the 2nd-half
        // countdown — onHalfTime cancels the auto-hide timeout, so without
        // this the banner lingered into 2nd-half play.
        this.hideBanner();
        this.half = 2;
        this.resetKickoff(this.awayKey);
        this.setState('countdown');
        this.stadium.setCrowdMode('idle');
      }
    }
    if (this.state === 'fulltime' && this.stateT > 2.4) this.showResults();

    if (this.state === 'play' && !this.paused) {
      this.updatePlay(dt);
    } else if (this.state === 'menu') {
      // Gentle idle: players stand at kickoff spots, breathing.
      for (const p of this.players) { p.speedNorm = 0; }
    }

    // Possession clock.
    if (this.state === 'play' && this.ball.owner) {
      this.possTime[this.ball.owner.team] += dt;
    }

    // Charge power bar.
    if (this.chargePower >= 0) {
      this.chargePower = Math.min(1, this.chargePower + dt / 1.2);
      if (this.el.powerFill) this.el.powerFill.style.width = `${this.chargePower * 100}%`;
      if (this.chargePower >= 1) this.releaseShoot();
    }

    // Crowd wave every ~30s during play.
    this.waveT -= dt;
    if (this.waveT <= 0 && this.state === 'play') {
      this.waveT = 28 + Math.random() * 8;
      this.stadium.setCrowdMode('wave');
      setTimeout(() => { if (this.state === 'play') this.stadium.setCrowdMode('idle'); }, 4000);
    }

    // Crowd excitement follows danger.
    const danger = this.ball.owner
      ? (Math.abs(this.ball.pos.x) > 20 ? 0.7 : 0.35)
      : (Math.hypot(this.ball.vel.x, this.ball.vel.z) > 12 ? 0.85 : 0.3);
    this.audio.setExcitement(this.state === 'goal' ? 1 : danger, dt);
    this.audio.update(dt);
  }

  updatePlay(dt) {
    // --- user-controlled player ---
    const c = this.controlled;
    if (c && !this.simAI) {
      // v5: hold C while defending for >0.18 s = full slide tackle.
      if (this.keys.KeyC && this._tackleDownT !== undefined && !this._tackleSlid
        && this.ball.owner !== c && this.time - this._tackleDownT > 0.18) {
        this.doSlide();
      }
      // v5: sliding players keep sliding (no input), then recover on the
      // ground; a slide that reaches the ball knocks it loose. Slide /
      // recovery timing advances HERE (game logic), not in posePlayer, so
      // it also progresses when rendering is slow or paused.
      if (c.slideT >= 0) {
        c.slideT += dt * 1.6; // ~0.6 s of sliding
        if (c.slideT >= 1) { c.slideT = -1; c.downT = 0.55; }
        else {
          c.pos.x += c.vel.x * dt;
          c.pos.z += c.vel.z * dt;
          c.vel.multiplyScalar(Math.max(0, 1 - 2.2 * dt));
          c.pos.x = clamp(c.pos.x, -P.L / 2 - 2, P.L / 2 + 2);
          c.pos.z = clamp(c.pos.z, -P.W / 2 - 2, P.W / 2 + 2);
          c.speedNorm = clamp(Math.hypot(c.vel.x, c.vel.z) / CFG.player.run, 0, 1.55);
          const carrier = this.ball.owner;
          if (carrier && carrier.team !== c.team
            && Math.hypot(carrier.pos.x - c.pos.x, carrier.pos.z - c.pos.z) < 1.1) {
            this.ball.owner = null;
            this.ball.vel.set(Math.sin(c.facing) * 7, 1.5, Math.cos(c.facing) * 7);
            this.ball.lastTouch = c.team;
            this.events.push({ type: 'slideWin', by: c });
          }
        }
      } else if (c.downT > 0) {
        // recovering on the ground: no movement input is honoured.
        c.downT -= dt;
        c.vel.multiplyScalar(Math.max(0, 1 - 9 * dt));
      } else {
        const mv = this.moveInput();
        // --- v5 stamina economy (controlled player only) ---
        const wantSprint = !!(this.keys.ShiftLeft || this.keys.ShiftRight || this.touch.sprint);
        const moving = mv.mag > 0.05;
        const canSprint = !this.staminaExhausted && this.stamina > 0;
        const sprinting = wantSprint && moving && canSprint;
        const superSprinting = sprinting && this.superSprint;
        if (sprinting) {
          // Sprint drains slow (~4/s), super-sprint fast (~12/s).
          this.stamina -= (superSprinting ? 12 : 4) * dt;
          if (this.stamina <= 0) {
            this.stamina = 0;
            this.staminaExhausted = true;
            this.superSprint = false;
          }
        } else if (!wantSprint) {
          // Refill while walking or standing still (~8/s).
          this.stamina = Math.min(100, this.stamina + 8 * dt);
          if (this.staminaExhausted && this.stamina >= 30) this.staminaExhausted = false;
        }
        // Sprint 9.4 m/s (ratio 1.24 of run), super-sprint 11.5 (ratio 1.51).
        const spMul = superSprinting ? CFG.player.superSprint / CFG.player.run
          : sprinting ? CFG.player.sprint / CFG.player.run : 1;
        if (mv.mag > 0.05) {
          // v5: 8 m lookahead — the old 3 m lookahead capped the user's
          // speed at 3*2.2 = 6.6 m/s, so sprint (9.4) and super-sprint
          // (11.5) could never actually happen. With 8 m the cap is the
          // real maxSp.
          const tx = c.pos.x + mv.x * 8, tz = c.pos.z + mv.z * 8;
          moveToward(this, c, tx, tz, spMul * mv.mag, dt);
          c.facing = Math.atan2(mv.x, mv.z);
        } else {
          // v5: near-instant stop — no long slide after releasing keys.
          c.vel.multiplyScalar(Math.max(0, 1 - 30 * dt));
          c.pos.x += c.vel.x * dt;
          c.pos.z += c.vel.z * dt;
          c.speedNorm = clamp(Math.hypot(c.vel.x, c.vel.z) / CFG.player.run, 0, 1.55);
          c.runPhase += Math.hypot(c.vel.x, c.vel.z) * dt * 1.55;
        }
      }
    }

    // --- AI for everyone else ---
    updateAI(this, dt);

    // --- auto-switch ---
    this.autoSwitchT -= dt;
    if (this._switchAt && this.time >= this._switchAt) {
      this._switchAt = 0;
      this.autoSwitch();
    }
    if (this.autoSwitchT <= 0) {
      this.autoSwitchT = 0.3;
      if (!this.ball.owner || this.ball.owner.team !== this.homeKey) this.autoSwitch();
      else if (this.controlled !== this.ball.owner && this.ball.owner.team === this.homeKey && this.passTarget === this.ball.owner) {
        this.controlled = this.ball.owner;
      }
    }

    // --- ball physics + events ---
    const events = [];
    stepBall(this.ball, dt, events, this.half, this.homeKey, this.awayKey);
    for (const ev of events) {
      // Shot resolution: the pending shot counts as on target only if its
      // flight reaches the goal — a goal for its own team, a save, or the
      // woodwork. Anything else (out, deflection into the other goal) is
      // off target. A goal with no pending shot (e.g. a rebound after a
      // post) is not double-counted: the post already resolved the shot.
      if (ev.type === 'goal') { this.resolveShot(this.shot && this.shot.team === ev.team); this.onGoal(ev.team); return; }
      if (ev.type === 'post') { this.resolveShot(true); this.audio.post(); this.events.push(ev); }
      if (ev.type === 'out') { this.resolveShot(false); this.onOut(ev.kind, ev.x, ev.z); return; }
    }
    if (this.shot && this.ball.owner) this.resolveShot(false);

    // --- loose-ball pickups / saves / blocks ---
    if (!this.ball.owner && this.state === 'play') this.handleLooseBall(dt);

    // --- player separation (soft) ---
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i], b = this.players[j];
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5 && d > 0.001) {
          const push = (0.5 - d) / 2;
          const nx = dx / d, nz = dz / d;
          a.pos.x -= nx * push; a.pos.z -= nz * push;
          b.pos.x += nx * push; b.pos.z += nz * push;
        }
      }
    }

    // --- ball mesh follows physics ---
    this.ball.mesh.position.copy(this.ball.pos);
    if (this.ball.owner) {
      this.ball.mesh.rotation.y += dt * 2;
    }
  }

  handleLooseBall(dt) {
    const b = this.ball;
    const speed = Math.hypot(b.vel.x, b.vel.z);
    // Pass receiver gets priority while the pass is fresh.
    if (this.passTarget) {
      this.passTimer += dt;
      const d = Math.hypot(this.passTarget.pos.x - b.pos.x, this.passTarget.pos.z - b.pos.z);
      if (d < 1.0) {
        this.resolveShot(false); // a controlled ball is no longer a live shot
        b.owner = this.passTarget;
        b.lastTouch = this.passTarget.team;
        if (this.passTarget.team === this.homeKey) this.controlled = this.passTarget;
        this.passTarget = null;
        // v5: a keeper receiving the ball also starts keeper's ball.
        if (b.owner.role === 'GK' && this.state === 'play') {
          this.keeperBall = { team: b.owner.team, t: CFG.match.keeperBallSec };
          this.setState('keeperball');
          this.updateHUD();
        }
        return;
      }
      if (this.passTimer > 1.6) this.passTarget = null;
    }
    let best = null, bd = 1e9;
    const lk = this.lastKick;
    for (const p of this.players) {
      // Ignore the kicker for 0.4s after his own kick (else he blocks it).
      if (lk && p === lk.by && this.time - lk.at < 0.4) continue;
      const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best || bd > 0.85) return;
    const defending = best.role === 'GK';
    if (speed >= 13) {
      if (defending) {
        // SAVE: keeper gets a hand to a hard shot.
        const away = Math.sign(b.pos.x - ownGoalX(best.team, this.half)) || 1;
        b.vel.set(away * rand(4, 8), rand(3, 6), rand(-6, 6));
        b.lastTouch = best.team;
        this.stats.saves[best.team]++;
        this.resolveShot(true); // a save means the shot was on target
        this.audio.save();
        this.showBanner('SAVE!', `${best.name} makes the save`, 1300);
        best.diveT = 0;
        best.diveDir = b.pos.z >= best.pos.z ? 1 : -1;
        this.events.push({ type: 'save', by: best });
        return;
      }
      if (bd < 0.45) {
        // Block: ball deflects off an outfield player — but not in the first
        // 2.2 m of flight (that is the kicker's own follow-through and the
        // pressing defender standing on top of him), and at most once per 0.5 s.
        // 2.2 m, not 1.5 m: a presser sprinting up the shooting lane stands
        // ~1.9 m in front of the shooter at release, so 1.5 m made every
        // ~70%-power central shot die on his shins (QC REV1 finding 1).
        const lk2 = this.lastKick;
        const kickDist = lk2 ? Math.hypot(b.pos.x - lk2.x, b.pos.z - lk2.z) : 99;
        if (kickDist > 2.2 && this.time - (b.lastBlockAt || -9) > 0.5) {
          b.vel.multiplyScalar(-0.3);
          b.vel.y = 2.5;
          b.vel.z += rand(-3, 3);
          b.lastTouch = best.team;
          b.lastBlockAt = this.time;
          this.events.push({ type: 'block', by: best });
        }
      }
      return;
    }
    // Soft ball: control it. A controlled ball ends any live shot — the
    // shot never reached the goal (gathered by the keeper or a defender),
    // so it resolves off target.
    this.resolveShot(false);
    b.owner = best;
    b.lastTouch = best.team;
    if (best.team === this.homeKey) this.controlled = best;
    // v5: keeper's ball — when a keeper gathers the ball, play pauses
    // into a timed restart (~14 s, then he distributes). Not in sims
    // that are only measuring balance? No — it runs in sims too, so the
    // sim measures the same game the player plays.
    if (best.role === 'GK' && this.state === 'play') {
      this.keeperBall = { team: best.team, t: CFG.match.keeperBallSec };
      this.setState('keeperball');
      this.updateHUD();
    }
  }

  autoSwitch() {
    if (this.state !== 'play' || this.simAI) return;
    const b = this.ball;
    if (b.owner && b.owner.team === this.homeKey) { this.controlled = b.owner; return; }
    let best = null, bd = 1e9;
    const ogx = ownGoalX(this.homeKey, this.half, this.homeKey);
    for (const p of this.players) {
      if (p.team !== this.homeKey) continue;
      if (p.role === 'GK' && Math.abs(b.pos.x - ogx) > 16) continue; // keeper only when the ball is deep
      const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) this.controlled = best;
  }

  /* ---------------- camera ---------------- */
  updateCamera(dt, t) {
    const cam = this.camera;
    // Fixed camera for screenshot shots (?shot=kickoff): the frame is
    // composed once and must include a goal, so it is set, not damped.
    if (this.shotCam) {
      cam.position.set(...this.shotCam.pos);
      cam.lookAt(...this.shotCam.look);
      return;
    }
    const b = this.ball.pos;
    let tx, ty, tz, lx, ly, lz;
    if (this.state === 'menu' || this.state === 'results') {
      const a = t * 0.045;
      tx = Math.sin(a) * 24; ty = 9; tz = Math.cos(a) * 24 + 8;
      lx = 0; ly = 2.5; lz = 0;
    } else if (this.state === 'replay') {
      // v5-fix (V3, Red Team): side-on replay — the old camera sat 5 m
      // infield of the ball looking back toward midfield, so the ball in
      // the net and the goal were BEHIND it. Now the camera sits 7 m
      // infield of the ball and 14 m to the side, y≈3, looking at the
      // midpoint of ball + scorer, so both stay in frame.
      const sc = this.goalScorer;
      const ax = sc ? sc.pos.x : b.x, az = sc ? sc.pos.z : b.z;
      const gx = Math.sign(b.x || 1);
      tx = b.x - gx * 7; ty = 3; tz = b.z + 14;
      lx = (b.x + ax) / 2; ly = 0.9; lz = (b.z + az) / 2;
    } else if (this.state === 'goal' || this.state === 'fulltime') {
      tx = b.x * 0.25; ty = 13; tz = 26;
      lx = b.x * 0.5; ly = 1; lz = 0;
    } else if (this.state === 'keeperball' || this.state === 'kickoffcount') {
      // Hold the last play framing while the keeper/countdown runs.
      tx = clamp(b.x * 0.82, -26, 26); ty = 10.5; tz = 18;
      lx = clamp(b.x, -30, 30); ly = 0.6; lz = clamp(b.z * 0.55, -8, 8);
    } else {
      // v5 dynamic zoom: third-person behind + slightly above the
      // controlled player. Close when the ball is near the player, pulled
      // high + wide when the ball is far so the whole pitch reads.
      const c = this.controlled;
      const d = c ? Math.hypot(b.x - c.pos.x, b.z - c.pos.z) : 20;
      const f = clamp(d / 26, 0, 1); // 0 = ball at the player's feet
      ty = 7.5 + f * 8.5;            // 7.5 close -> 16 far
      tz = (c ? c.pos.z : 0) + 10 + f * 13;
      tx = clamp((c ? c.pos.x * 0.6 : 0) + b.x * 0.4, -26, 26);
      lx = clamp(b.x * 0.7 + (c ? c.pos.x * 0.3 : 0), -30, 30);
      ly = 0.6;
      lz = clamp(b.z * 0.55, -8, 8);
    }
    const k = 1 - Math.exp(-2.6 * dt);
    cam.position.x += (tx - cam.position.x) * k;
    cam.position.y += (ty - cam.position.y) * k;
    cam.position.z += (tz - cam.position.z) * k;
    cam.lookAt(
      damp(cam.userData.lx ?? lx, lx, 4, dt),
      damp(cam.userData.ly ?? ly, ly, 4, dt),
      damp(cam.userData.lz ?? lz, lz, 4, dt),
    );
    cam.userData.lx = lx; cam.userData.ly = ly; cam.userData.lz = lz;
  }

  /* ---------------- main loop ---------------- */
  start() {
    let last = null;
    const loop = (now) => {
      requestAnimationFrame(loop);
      // rAF timestamps can lag performance.now() by seconds in headless
      // Chrome (stale compositor clock): never let dt go negative, and seed
      // the clock from the first frame's own timestamp.
      if (last === null) { last = now; }
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      if (this.paused) { this.renderer.render(this.scene, this.camera); return; }
      const steps = this.timeScale > 1 ? Math.round(this.timeScale) : 1;
      if (steps === 1) {
        this.step(dt);
      } else {
        // Fast-forward: fixed 1/60 substeps, `steps` of them per frame.
        for (let i = 0; i < steps; i++) this.step(1 / 60);
      }
      if (!this.simulating) {
        const t = this.time;
        for (const p of this.players) posePlayer(p, dt, t);
        this.stadium.update(dt, t);
        this.updateBallMarkers();
        // Stamina bar is live, not just on setState.
        if (this.el.staminaFill) this.el.staminaFill.style.width = `${Math.max(0, Math.min(100, this.stamina))}%`;
        if (this.confetti) {
          this.confetti.life -= dt;
          const pos = this.confetti.points.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            pos.array[i * 3 + 1] -= this.confetti.vel[i] * dt;
            pos.array[i * 3] += Math.sin(t * 3 + i) * dt * 0.5;
          }
          pos.needsUpdate = true;
          if (this.confetti.life <= 0) this.clearConfetti();
        }
        this.ball.mesh.position.copy(this.ball.pos);
        this.updateCamera(dt, t);
        this.renderer.render(this.scene, this.camera);
      }
    };
    requestAnimationFrame(loop);
  }

  /* ---------------- test hooks (?debug=1, designed in from day one) ---------------- */
  testHooks() {
    const g = this;
    return {
      state() {
        return {
          state: g.state, half: g.half, clockMin: +g.clockMin.toFixed(2), clock: fmtClock(g.clockMin),
          score: { ...g.score }, homeKey: g.homeKey, awayKey: g.awayKey,
          selection: g.getSelection(),
          ball: { x: +g.ball.pos.x.toFixed(2), z: +g.ball.pos.z.toFixed(2), owner: g.ball.owner ? g.ball.owner.name : null },
          controlled: g.controlled ? g.controlled.name : null,
          possession: { ...g.possTime }, stats: JSON.parse(JSON.stringify(g.stats)),
          scorers: [...g.scorers], paused: g.paused,
          stamina: +g.stamina.toFixed(1), superSprint: g.superSprint,
          keeperBall: g.keeperBall ? { ...g.keeperBall } : null,
          goalScorer: g.goalScorer ? g.goalScorer.name : null,
          mvp: g.computeMVP(),
          playerStats: JSON.parse(JSON.stringify(g.playerStats || {})),
          crowdMode: g.stadium.getCrowdMode(),
          audio: g.audioState(),
          players: g.players.map((p) => ({ name: p.name, team: p.team, role: p.role, num: p.num, captain: p.captain, x: +p.pos.x.toFixed(1), z: +p.pos.z.toFixed(1), celebrate: p.celebrate })),
        };
      },
      setScore(a, b) { g.score[g.homeKey] = a; g.score[g.awayKey] = b; g.updateHUD(); },
      setClock(min) {
        g.clockMin = min;
        // Keep the half consistent with the clock, or the halftime guard
        // (clock >= 45 in half 1) would yank a late clock back to 45:00.
        g.half = min >= 45 ? 2 : 1;
        g.updateHUD();
      },
      fastForward(on = true) { g.timeScale = on ? 24 : 1; },
      setTimeScale(s) { g.timeScale = s; },
      teleportBall(x, z) {
        g.ball.owner = null;
        g.ball.pos.set(x, CFG.ballR, z);
        g.ball.vel.set(0, 0, 0);
      },
      forceGoal(team) {
        // Accepts a team key ('CRV'), or 'home' / 'away'.
        const key = team === 'home' ? g.homeKey : team === 'away' ? g.awayKey : team;
        g.lastShotBy = null;
        g.onGoal(key);
      },
      startMatch(diff) { g.startMatch(diff); },
      select(sel) { g.applySelection(sel); },
      applyPreset(team, preset) { g.applyPreset(team, preset); },
      rollOpponent() { return g.rollOpponent(); },
      setShotCamera(x, y, z, lx, ly, lz) { g.shotCam = { pos: [x, y, z], look: [lx, ly, lz] }; },
      clearShotCamera() { g.shotCam = null; },
      simMatch(n = 20) { return g.simMatch(n); },
      /** Show the results screen for a real simulated match (no staging). */
      displayResults(match) {
        g.score = { ...match.score };
        g.scorers = match.scorers.map((s) => ({ ...s }));
        g.stats = JSON.parse(JSON.stringify(match.stats));
        g.possTime = { ...match.possTime };
        // v5: per-player stats ride along so the MVP + photo render too.
        g.playerStats = JSON.parse(JSON.stringify(match.playerStats || {}));
        g.half = 2;
        g.clockMin = 90;
        g.finalResult = g.score[g.homeKey] > g.score[g.awayKey] ? 'win'
          : g.score[g.homeKey] < g.score[g.awayKey] ? 'loss' : 'draw';
        if (g.el.menu) g.el.menu.classList.add('hidden');
        g.showResults();
      },
    };
  }

  /** Audio state for the smoke test: is the context running, is the
   *  ambience loop audible, did the last chant/cheer fire without error. */
  audioState() {
    return {
      ready: this.audio.ready,
      ctxState: this.audio.ctx ? this.audio.ctx.state : 'none',
      muted: this.muted,
      excitement: +this.audio.excitement.toFixed(2),
      ambGain: this.audio.ambGain ? +this.audio.ambGain.gain.value.toFixed(3) : 0,
    };
  }

  /** AI-vs-AI balance sim, headless: no rendering, no audio, no posing. */
  simMatch(n = 20) {
    const saved = {
      state: this.state, half: this.half, clockMin: this.clockMin, score: { ...this.score },
      stats: JSON.parse(JSON.stringify(this.stats)), simAI: this.simAI, simulating: this.simulating,
      diffKey: this.diffKey, scorers: [...this.scorers], possTime: { ...this.possTime },
      playerStats: JSON.parse(JSON.stringify(this.playerStats || {})),
      stamina: this.stamina, keeperBall: this.keeperBall,
    };
    const results = [];
    const dt = 1 / 30;
    let totShots = 0, totOn = 0, totSaves = 0;
    let lastMatch = null;
    const evCount = { goal: 0, save: 0, block: 0, post: 0, out: 0, steal: 0, bounce: 0 };
    const byHalf = { h1home: 0, h1away: 0, h2home: 0, h2away: 0 };
    for (let m = 0; m < n; m++) {
      this.events = [];
      this.simAI = true;
      this.simulating = true;
      this.score = { [this.homeKey]: 0, [this.awayKey]: 0 };
      this.scorers = [];
      this.stats = this.freshStats();
      this.possTime = { [this.homeKey]: 0, [this.awayKey]: 0 };
      this.playerStats = {};
      this.stamina = 100;
      this.keeperBall = null;
      this.half = 1;
      this.clockMin = 0;
      this.resetKickoff(m % 2 ? this.awayKey : this.homeKey);
      this.setState('countdown');
      let steps = 0;
      while (this.state !== 'results' && steps < 20000) {
        // Skip the results overlay wait: jump straight through.
        this.step(dt);
        if (this.state === 'fulltime' && this.stateT > 0.05) this.showResults();
        steps++;
      }
      results.push({ home: this.score[this.homeKey], away: this.score[this.awayKey] });
      totShots += this.stats.shots[this.homeKey] + this.stats.shots[this.awayKey];
      totOn += this.stats.shotsOn[this.homeKey] + this.stats.shotsOn[this.awayKey];
      totSaves += this.stats.saves[this.homeKey] + this.stats.saves[this.awayKey];
      for (const ev of this.events) if (evCount[ev.type] !== undefined) evCount[ev.type]++;
      for (const sc of this.scorers) {
        const key = (sc.minute < 45 ? 'h1' : 'h2') + (sc.team === this.homeKey ? 'home' : 'away');
        byHalf[key]++;
      }
      lastMatch = {
        score: { ...this.score },
        scorers: this.scorers.map((s) => ({ ...s })),
        stats: JSON.parse(JSON.stringify(this.stats)),
        possTime: { ...this.possTime },
        playerStats: JSON.parse(JSON.stringify(this.playerStats || {})),
      };
    }
    const avgHome = results.reduce((s, r) => s + r.home, 0) / n;
    const avgAway = results.reduce((s, r) => s + r.away, 0) / n;
    const avgTot = avgHome + avgAway;
    const maxTot = Math.max(...results.map((r) => r.home + r.away));
    // Restore the live game to the menu.
    this.simAI = saved.simAI;
    this.simulating = saved.simulating;
    this.score = saved.score;
    this.stats = saved.stats;
    this.scorers = saved.scorers;
    this.possTime = saved.possTime;
    this.playerStats = saved.playerStats;
    this.stamina = saved.stamina;
    this.keeperBall = saved.keeperBall;
    this.half = saved.half;
    this.clockMin = saved.clockMin;
    this.state = saved.state;
    this.resetKickoff(this.homeKey);
    this.state = 'menu';
    this.updateHUD();
    return {
      matches: n, homeKey: this.homeKey, awayKey: this.awayKey,
      avgHome: +avgHome.toFixed(2), avgAway: +avgAway.toFixed(2),
      avgTotal: +avgTot.toFixed(2), maxTotal: maxTot,
      avgShots: +(totShots / n).toFixed(1), avgOnTarget: +(totOn / n).toFixed(1),
      avgSaves: +(totSaves / n).toFixed(1), events: evCount, byHalf, results,
      lastMatch,
    };
  }
}
