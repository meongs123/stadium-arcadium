// actions.js — shared ball actions used by both the player input (game.js)
// and the AI (ai.js): pass, through-ball, shoot. No circular imports.

import { CFG, clamp, rand } from './core.js';

const P = CFG.pitch;

/** +1 if the team attacks +X this half, -1 otherwise. The home team attacks
 *  +X in half 1; sides swap at half-time. `homeKey` is the home team's key
 *  (the player's club), so this works for any of the 8 clubs. */
export function attackDir(team, half, homeKey) {
  const homeFirst = half === 1 ? 1 : -1;
  return team === homeKey ? homeFirst : -homeFirst;
}

/** X of the goal the team is attacking this half. */
export function goalX(team, half, homeKey) {
  return attackDir(team, half, homeKey) * (P.L / 2);
}

/** X of the goal the team is defending this half. */
export function ownGoalX(team, half, homeKey) {
  return -goalX(team, half, homeKey);
}

function kickBall(game, shooter, vx, vy, vz, power) {
  const b = game.ball;
  b.owner = null;
  b.vel.set(vx, vy, vz);
  b.lastTouch = shooter.team;
  b.pos.y = CFG.ballR;
  shooter.kickT = 0;
  shooter.facing = Math.atan2(vx, vz);
  // The kicker must not instantly "block" his own kick: the loose-ball
  // pickup logic ignores him for a short window after the kick.
  game.lastKick = { by: shooter, at: game.time, x: shooter.pos.x, z: shooter.pos.z };
  game.audio.kick(power);
}

/** Expected goals for a shot, from the shooter's position only.
 *  xG = 0.78 * min(theta,45)/45 * exp(-max(d-6,0)/14), clamped [0.01, 0.85],
 *  where d = distance to the goal centre in metres and theta = the angle
 *  (degrees) the 5.0 m goal mouth subtends from the shooter. Both factors
 *  are capped at 1: no shot is worth more than a central 6 m shot, so a
 *  tap-in never exceeds 0.78. A central shot from 6 m scores ~0.78, from
 *  11 m ~0.31, from 18 m ~0.12, from 26 m ~0.05; a wide shot at the same
 *  distance scores less because theta is smaller. (CORRECTED 8 Dec 2026:
 *  11/18/26 m were ~0.55/0.33/0.19 — written without the angle factor.)
 *  RECALIBRATED v5-fix
 *  (8 Des 2026): base 0.45 -> 0.78. The 0.45 base was calibrated for 11v11
 *  orders of magnitude, but this 5v5 game on a 68 m pitch with a 5 m goal
 *  creates closer, more central shots than 11v11 — with 0.45 the model
 *  systematically underrated the chances the engine actually creates
 *  (total xG ran ~0.42x goals in v5 sims). 0.78 restores xG/goals to
 *  ~1.0-1.5x in sims (see FIX-REPORT-V5.md §7). Transparent on purpose:
 *  no hidden keeper/pressure terms. A shot is a BIG CHANCE when xG >= 0.30
 *  (roughly: central, inside ~11 m at the new base). */
export function shotXG(shooter, gx) {
  const dx = gx - shooter.pos.x;
  const dist = Math.hypot(dx, shooter.pos.z);
  const a1 = Math.atan2(-P.goalW / 2 - shooter.pos.z, dx);
  const a2 = Math.atan2(P.goalW / 2 - shooter.pos.z, dx);
  const thetaDeg = (Math.abs(a2 - a1) * 180) / Math.PI;
  const xg = 0.78 * (Math.min(thetaDeg, 45) / 45) * Math.exp(-Math.max(dist - 6, 0) / 14);
  return clamp(xg, 0.01, 0.85);
}
export const BIG_CHANCE_XG = 0.30;

/** Shoot at the goal the shooter's team attacks. aimZ: -1..1 across the mouth. */
export function doShoot(game, shooter, power, aimZ = 0) {
  const gx = goalX(shooter.team, game.half, game.homeKey);
  const dx = gx - shooter.pos.x;
  const dz = aimZ * (P.goalW / 2 - 0.35) - shooter.pos.z;
  const dist = Math.hypot(dx, dz);
  const speed = 12 + 13 * power;
  const err = (1 - power * 0.4) * 4.0; // v5-fix (recalibration): 1.2 made
  // almost every shot land inside the 5 m mouth (on-target ~91% in sim;
  // Monte Carlo: err 1.2 -> 0.2% miss, 3.5 -> ~18% miss, 4.0 -> ~23% miss). Real football
  // misses far more; 4.0 restores a realistic miss share without touching
  // controls or the xG formula itself.
  const tz = aimZ * (P.goalW / 2 - 0.35) + rand(-err, err);
  const dx2 = gx - shooter.pos.x;
  const dz2 = tz - shooter.pos.z;
  const d2 = Math.hypot(dx2, dz2) || 1;
  const vy = 1.2 + 3.2 * power * clamp(dist / 28, 0.15, 1);
  kickBall(game, shooter, (dx2 / d2) * speed, vy, (dz2 / d2) * speed, power);
  game.lastShotBy = shooter;
  game.stats.shots[shooter.team]++;
  // v5 per-player stats (MVP race): goals are added in onGoal, on-target
  // in resolveShot via the pending shot's shooter name.
  game.playerStats = game.playerStats || {};
  const ps = game.playerStats[shooter.name] || (game.playerStats[shooter.name] = { name: shooter.name, team: shooter.team, goals: 0, shots: 0, onTarget: 0 });
  ps.shots++;
  // xG + big chance are decided at the moment of the shot, from position.
  const xg = shotXG(shooter, gx);
  game.stats.xg[shooter.team] += xg;
  if (xg >= BIG_CHANCE_XG) game.stats.bigChances[shooter.team]++;
  // On-target is NOT decided here: a shot only counts as on target when
  // its flight actually reaches the goal (goal, save, or post). A shot
  // blocked by an outfield player, gathered by the keeper, or flying out
  // behind the goal line is off target. The old aim-based count made
  // shotsOn == shots in every match (QC REV1 finding 10); the pending
  // shot below is resolved by the flight in game.js (resolveShot).
  if (game.shot) game.resolveShot(false); // previous shot never reached goal
  game.shot = { t: game.time, team: shooter.team, gx, xg, shooter: shooter.name };
  return dist;
}

/** Best pass target: most open teammate roughly in the given direction. */
export function findPassTarget(game, passer, dirX, dirZ, through) {
  const mates = game.players.filter((p) => p.team === passer.team && p !== passer);
  let best = null, bestScore = -1e9;
  for (const m of mates) {
    const dx = m.pos.x - passer.pos.x, dz = m.pos.z - passer.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > 34) continue;
    const align = (dx * dirX + dz * dirZ) / d; // -1..1
    // openness: distance to nearest opponent
    let opp = 99;
    for (const o of game.players) {
      if (o.team === passer.team) continue;
      opp = Math.min(opp, Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z));
    }
    const forward = (m.pos.x - passer.pos.x) * attackDir(passer.team, game.half, game.homeKey);
    // v5: a teammate holding the raise-hand gesture (E) is the priority
    // pass target — the "pass to me" signal.
    const raised = m.raiseHand ? 3 : 0;
    const score = align * 2 + Math.min(opp, 8) * 0.35 + forward * 0.22 - d * 0.02 + (through && m.role === 'FW' ? 1.2 : 0) + raised;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

export function doPass(game, passer, dirX, dirZ, through) {
  const target = findPassTarget(game, passer, dirX, dirZ, through);
  if (!target) return false;
  const lead = through ? 2.6 : 1.1;
  const tx = target.pos.x + target.vel.x * 0.25 + (through ? attackDir(passer.team, game.half, game.homeKey) * lead : 0);
  const tz = target.pos.z + target.vel.z * 0.25;
  const dx = tx - passer.pos.x, dz = tz - passer.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const speed = through ? 17 : 12.5;
  kickBall(game, passer, (dx / d) * speed, 0.6, (dz / d) * speed, 0.35);
  game.passTarget = target;
  game.passTimer = 0;
  return true;
}

/** Move a player toward a point with acceleration. Returns speed norm 0..1.
 *  v5: near-instant snap applies ONLY to the user-controlled player
 *  (accel 1000); AI keeps the v4 accel 26, or the keeper would snap to
 *  every shot and save ~everything (sim showed saves 9.7/match, on-target
 *  93% vs 64% in v4 with a shared accel of 1000). */
export function moveToward(game, p, tx, tz, speedMul, dt) {
  const dx = tx - p.pos.x, dz = tz - p.pos.z;
  const d = Math.hypot(dx, dz);
  const maxSp = CFG.player.run * speedMul * game.diff.aiSpeed * (p.role === 'GK' ? 0.95 : 1);
  const accel = (p === game.controlled && !game.simAI) ? CFG.player.accel : 26;
  if (d < 0.25) {
    p.vel.multiplyScalar(Math.max(0, 1 - 8 * dt));
  } else {
    const want = Math.min(maxSp, d * 2.2);
    const ax = (dx / d) * want, az = (dz / d) * want;
    p.vel.x += (ax - p.vel.x) * Math.min(1, accel * dt / Math.max(1, want));
    p.vel.z += (az - p.vel.z) * Math.min(1, accel * dt / Math.max(1, want));
    p.facing = Math.atan2(p.vel.x, p.vel.z);
  }
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.pos.x = clamp(p.pos.x, -P.L / 2 - 2, P.L / 2 + 2);
  p.pos.z = clamp(p.pos.z, -P.W / 2 - 2, P.W / 2 + 2);
  const sp = Math.hypot(p.vel.x, p.vel.z);
  // speedNorm may exceed 1 at super-sprint (11.5 / 7.6 = 1.51) — the pose
  // reads it for stride/lean, so keep the headroom (was clamped to 1).
  p.speedNorm = clamp(sp / CFG.player.run, 0, 1.55);
  p.runPhase += sp * dt * 1.55;
  return p.speedNorm;
}
