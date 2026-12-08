// core.js — util, config, store. STADIUM ARCADIUM, original code.
// Single source of truth for pitch geometry, match timing and tuning.

export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randi = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const dist2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const angLerp = (a, b, t) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
};

export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Match clock (v5): 1 real second = 0.10 match minutes, i.e. a 45-minute
 *  half runs in 450 real seconds (~6x real time); a full match is ~15
 *  real minutes. The clock still counts UP 00:00 -> 45:00 -> 90:00.
 *  simMatch runs the clock 7.5x faster internally (see game.js step) so
 *  headless sims stay as fast as v4. */
export function fmtClock(matchMin) {
  const m = Math.floor(matchMin);
  const s = Math.floor((matchMin - m) * 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** The eight invented clubs. All names, kits and players are fictional.
 *  `players` is in squad-slot order: index 0 = goalkeeper, 1-4 = outfield.
 *  Names stick to the SLOT, not the shirt number (numbers come from the
 *  formation preset, see PRESETS). `formation` is the club's default preset. */
export const TEAMS = {
  CRV: {
    name: 'Crimson Vale', short: 'CRV', jersey: 0xc8102e, shorts: 0x1b1b22, socks: 0xc8102e, trim: 0xffd166,
    formation: 'balanced', identity: 'High press, vertical and direct — win it high, shoot early.',
    players: ['J. Ashford', 'T. Marlowe', 'K. Renshaw', 'L. Vane', 'D. Cross'],
  },
  AZC: {
    name: 'Azure Coast', short: 'AZC', jersey: 0x1e6fd9, shorts: 0xffffff, socks: 0x1e6fd9, trim: 0x9fd4ff,
    formation: 'diamond', identity: 'Patient possession, triangles through midfield.',
    players: ['M. Calloway', 'S. Hartley', 'P. Wexford', 'E. Moreau', 'R. Anselm'],
  },
  GLD: {
    name: 'Golden Ridge', short: 'GLD', jersey: 0xe8a90c, shorts: 0x16161c, socks: 0xe8a90c, trim: 0xffffff,
    formation: 'attacking', identity: 'Direct and fearless — shoot from anywhere.',
    players: ['A. Fairfax', 'C. Bolden', 'H. Mercer', 'O. Stratton', 'F. Whitlock'],
  },
  EMH: {
    name: 'Emerald Hollow', short: 'EMH', jersey: 0x0e8a4d, shorts: 0xffffff, socks: 0x0e8a4d, trim: 0xc9f2d8,
    formation: 'defensive', identity: 'Compact low block, lightning counters.',
    players: ['B. Kessler', 'G. Lindqvist', 'T. Ashworth', 'J. Corbin', 'L. Bramwell'],
  },
  IVP: {
    name: 'Ivory Peak', short: 'IVP', jersey: 0xf2efe6, shorts: 0x14264d, socks: 0xf2efe6, trim: 0x14264d,
    formation: 'balanced', identity: 'Disciplined shape, set the tempo, punish mistakes.',
    players: ['W. Pemberton', 'D. Ashby', 'R. Castellan', 'S. Novak', 'E. Frost'],
  },
  ONX: {
    name: 'Onyx Harbor', short: 'ONX', jersey: 0x1b1b22, shorts: 0x1b1b22, socks: 0x8a8f98, trim: 0xc0c6ce,
    formation: 'defensive', identity: 'Physical duels, defend deep, strike on the break.',
    players: ['K. Draven', 'M. Slade', 'R. Thorne', 'J. Voss', 'C. Rooker'],
  },
  SCD: {
    name: 'Scarlet Dunes', short: 'SCD', jersey: 0xe4572e, shorts: 0xfff3e0, socks: 0xe4572e, trim: 0xffe08a,
    formation: 'attacking', identity: 'Chaotic wing play, crosses and cutbacks.',
    players: ['F. Delgado', 'A. Serrano', 'P. Quintana', 'L. Ferrante', 'D. Barlow'],
  },
  VLM: {
    name: 'Violet March', short: 'VLM', jersey: 0x7a3fd1, shorts: 0xffffff, socks: 0x7a3fd1, trim: 0xe4d4ff,
    formation: 'diamond', identity: 'Technical short passing, overload one flank.',
    players: ['Y. Petrov', 'E. Laurent', 'K. Marchetti', 'S. Iversen', 'T. Beaumont'],
  },
};
export const TEAM_KEYS = Object.keys(TEAMS);

/** Goalkeeper kit, shared by both teams. Magenta is used by no club, so the
 *  keeper never clashes with any outfield kit (the old yellow clashed with
 *  Golden Ridge). */
export const GK_KIT = { jersey: 0xe91e63, shorts: 0x16161c, socks: 0xe91e63 };

/** Formation presets. A slot is { role, num, x, z }: x = metres from the
 *  team's own goal line along the attacking direction, z = across the pitch.
 *  Slot index 0 is always the keeper (1.4, 0). xOff max 29 keeps every
 *  outfield player at least 5 m from the far goal line (34 - 29). */
export const PRESETS = {
  balanced: {
    label: 'Balanced', shape: '1-2-2', style: 'Even shape; the classic 5v5 set-up.',
    slots: [
      { role: 'GK', num: 1, x: 1.4, z: 0 },
      { role: 'DF', num: 2, x: 15, z: -9 },
      { role: 'DF', num: 3, x: 15, z: 9 },
      { role: 'FW', num: 9, x: 26, z: -7 },
      { role: 'FW', num: 10, x: 26, z: 7 },
    ],
  },
  attacking: {
    label: 'Attacking', shape: '1-1-3', style: 'Three forwards; one lone defender. Space behind you.',
    slots: [
      { role: 'GK', num: 1, x: 1.4, z: 0 },
      { role: 'DF', num: 2, x: 13, z: 0 },
      { role: 'FW', num: 7, x: 24, z: -12 },
      { role: 'FW', num: 9, x: 29, z: 0 },
      { role: 'FW', num: 11, x: 24, z: 12 },
    ],
  },
  defensive: {
    label: 'Defensive', shape: '1-3-1', style: 'Three at the back; one forward waiting on the long ball.',
    slots: [
      { role: 'GK', num: 1, x: 1.4, z: 0 },
      { role: 'DF', num: 2, x: 12, z: 0 },
      { role: 'DF', num: 3, x: 16, z: -11 },
      { role: 'DF', num: 4, x: 16, z: 11 },
      { role: 'FW', num: 9, x: 27, z: 0 },
    ],
  },
  diamond: {
    label: 'Diamond', shape: '1-1-2-1', style: 'One pivot, two box-to-box midfielders, one striker.',
    slots: [
      { role: 'GK', num: 1, x: 1.4, z: 0 },
      { role: 'DF', num: 2, x: 12, z: 0 },
      { role: 'MF', num: 6, x: 20, z: -10 },
      { role: 'MF', num: 8, x: 20, z: 10 },
      { role: 'FW', num: 9, x: 28, z: 0 },
    ],
  },
};
export const PRESET_KEYS = Object.keys(PRESETS);

/** What the AI opponent lines up with against the player's preset — picked
 *  once at kickoff, like a real coach reacting to the other dugout. */
export const COUNTER_PRESET = {
  balanced: 'diamond',
  attacking: 'defensive',
  defensive: 'attacking',
  diamond: 'balanced',
};

export const CFG = {
  pitch: { L: 68, W: 44, goalW: 5.0, goalH: 2.2, lineW: 0.12 },
  ballR: 0.22,
  // v5: near-instant start/stop (soccer.lat feel) — accel 26 gave a visible
  // ramp/slide; 1000 makes moveToward snap velocity in one tick. Sprint
  // 9.4 m/s, super-sprint 11.5 m/s (see game.js stamina; speeds are ratios
  // of run there). halfTimePauseSec 5 = the visible HALF-TIME countdown.
  player: { walk: 5.4, run: 7.6, sprint: 9.4, superSprint: 11.5, accel: 1000, turnRate: 9 },
  match: { halfRealSec: 450, minPerRealSec: 0.10, halfTimePauseSec: 5, goalCelebSec: 2.5, keeperBallSec: 14, goalBannerSec: 1.2, replaySec: 5, kickoffCountSec: 2.4, kickoffCountFrom: 24 },
  diffs: {
    casual: { label: 'Casual', keeperReact: 0.45, keeperErr: 1.1, press: 0.8, steal: 0.30, shootDist: 14, shootAngle: 26, aiSpeed: 0.88 },
    classic: { label: 'Classic', keeperReact: 0.40, keeperErr: 1.1, press: 1.0, steal: 0.42, shootDist: 16, shootAngle: 20, aiSpeed: 1.0 },
    legend: { label: 'Legend', keeperReact: 0.30, keeperErr: 0.6, press: 1.15, steal: 0.55, shootDist: 18, shootAngle: 16, aiSpeed: 1.08 },
  },
};

export class Store {
  constructor(prefix) { this.p = prefix; }
  get(key, fallback) {
    try {
      const v = localStorage.getItem(this.p + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  set(key, val) {
    try { localStorage.setItem(this.p + key, JSON.stringify(val)); } catch (e) { /* private mode */ }
  }
}
export const store = new Store('stadium_arcadium_');
