// ai.js — keeper + defender + attacker AI for both teams, plus the AI that
// plays the user's team when nobody controls a player (teammates, sim mode).
// Utility-style: pressing, marking, returning home, shooting decisions.

import { CFG, PRESETS, clamp, rand } from './core.js';
import { attackDir, goalX, ownGoalX, doShoot, doPass, findPassTarget, moveToward } from './actions.js';

const P = CFG.pitch;

/** Formation home positions, read from the player's preset slot table
 *  (PRESETS[preset].slots). `p.slot` is the index into that table; the
 *  offsets are metres from the team's own goal line along the attacking
 *  direction, so the same table works for both halves and both teams. */
export function formationHome(p, half, homeKey) {
  const dir = attackDir(p.team, half, homeKey);
  const gx = ownGoalX(p.team, half, homeKey); // own goal line x
  const slot = PRESETS[p.preset].slots[p.slot];
  p.home.set(gx + dir * slot.x, 0, slot.z);
}

function ballThreat(game, team) {
  // Is the ball heading toward `team`'s goal fast (a shot)?
  const b = game.ball;
  if (b.owner) return null;
  const gx = ownGoalX(team, game.half, game.homeKey);
  const toward = (gx > 0 && b.vel.x > 10) || (gx < 0 && b.vel.x < -10);
  if (!toward) return null;
  const t = (gx - b.pos.x) / (b.vel.x || 1);
  if (t < 0 || t > 1.2) return null;
  const zAt = b.pos.z + b.vel.z * t;
  if (Math.abs(zAt) > P.goalW / 2 + 1.2) return null;
  return { t, zAt };
}

function keeperUpdate(game, gk, dt) {
  const b = game.ball;
  const gx = ownGoalX(gk.team, game.half, game.homeKey);
  const dir = attackDir(gk.team, game.half, game.homeKey);
  const threat = ballThreat(game, gk.team);
  const d = game.diff;

  if (threat) {
    // Shot incoming: react after the difficulty delay, then sprint to the
    // predicted crossing point plus an error offset.
    if (!gk.ai.shotAt || game.time - gk.ai.shotAt > d.keeperReact) {
      if (!gk.ai.shotAt) gk.ai.shotAt = game.time;
      const err = rand(-d.keeperErr, d.keeperErr);
      const tz = clamp(threat.zAt + err, -P.goalW / 2 - 0.5, P.goalW / 2 + 0.5);
      moveToward(game, gk, gx + dir * 0.4, tz, 1.0, dt);
      if (Math.abs(gk.pos.z - threat.zAt) > 1.1) {
        gk.diveDir = gk.pos.z < threat.zAt ? 1 : -1;
        if (gk.diveT < 0) gk.diveT = 0;
      }
      return;
    }
    return; // still reacting
  }
  gk.ai.shotAt = 0;
  if (gk.diveT >= 0) gk.diveT = -1;

  // Normal positioning: on the line between ball and goal centre, shaded
  // toward the ball; step out when the ball is slow and close in the box.
  const ballDist = Math.hypot(b.pos.x - gx, b.pos.z);
  const shade = clamp(b.pos.z * 0.25, -2.2, 2.2);
  let tx = gx + dir * 1.2, tz = shade;
  const ballSpeed = Math.hypot(b.vel.x, b.vel.z);
  if (!b.owner && ballDist < 13 && ballSpeed < 6 && Math.abs(b.pos.z) < 12) {
    tx = b.pos.x - dir * 1.6;
    tz = b.pos.z;
  } else if (b.owner && b.owner.team !== gk.team && ballDist < 10) {
    tx = gx + dir * 2.2;
    tz = shade * 1.2;
  }
  moveToward(game, gk, tx, tz, 1.0, dt);
}

function carrierAI(game, p, dt) {
  const b = game.ball;
  const d = game.diff;
  const gx = goalX(p.team, game.half, game.homeKey);
  const distGoal = Math.hypot(gx - p.pos.x, p.pos.z);
  const angleDeg = (Math.atan2(P.goalW / 2, Math.max(4, distGoal)) * 180) / Math.PI * 2;
  p.ai.shootCooldown -= dt;

  // Shoot when close and the angle is open enough (forwards — and
  // box-to-box midfielders on a late run — shoot sooner).
  const shootDist = d.shootDist + (p.role === 'FW' || p.role === 'MF' ? 4 : 0);
  if (distGoal < shootDist && angleDeg > d.shootAngle && p.ai.shootCooldown <= 0) {
    const aim = clamp(rand(-0.8, 0.8), -1, 1);
    doShoot(game, p, 0.5 + rand(0.3), aim);
    p.ai.shootCooldown = 1.6;
    return;
  }
  // Pass when pressured or on a timer (longer timer: carriers drive more).
  p.ai.timer -= dt;
  let nearestOpp = 99;
  for (const o of game.players) {
    if (o.team === p.team) continue;
    nearestOpp = Math.min(nearestOpp, Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z));
  }
  if ((nearestOpp < 1.3 || p.ai.timer <= 0) && distGoal > 6) {
    p.ai.timer = 4 + rand(3);
    const dirx = gx - p.pos.x, dirz = -p.pos.z;
    const dl = Math.hypot(dirx, dirz) || 1;
    if (doPass(game, p, dirx / dl, dirz / dl, nearestOpp < 1.6 && Math.random() < 0.5)) return;
  }
  // Dribble toward goal, steering away from the nearest opponent.
  let tx = gx, tz = clamp(p.pos.z * 0.6, -8, 8);
  let ox = 0, oz = 0;
  for (const o of game.players) {
    if (o.team === p.team) continue;
    const dd = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (dd < 4) { ox += (p.pos.x - o.pos.x) / dd; oz += (p.pos.z - o.pos.z) / dd; }
  }
  tx += ox * 3; tz += oz * 3;
  moveToward(game, p, tx, tz, 0.92, dt);
}

function offBallAI(game, p, dt) {
  const b = game.ball;
  const d = game.diff;
  const myBall = b.owner && b.owner.team === p.team;
  const gx = goalX(p.team, game.half, game.homeKey);
  const dir = attackDir(p.team, game.half, game.homeKey);

  // Shift the formation home toward the ball.
  const shift = 0.35;
  let hx = p.home.x + (b.pos.x - p.home.x) * shift * 0.55;
  let hz = p.home.z + (b.pos.z - p.home.z) * shift * 0.4;

  if (myBall) {
    // MF is box-to-box: a forward when we have the ball (same run logic,
    // from a deeper home), a defender when we lose it (the branch below).
    if (p.role === 'FW' || p.role === 'MF') {
      // Make runs: push up, stay onside of the ball, offer a lane.
      const upX = b.owner.pos.x + dir * 7;
      hx = dir > 0 ? Math.max(hx, upX) : Math.min(hx, upX);
      hz = clamp(p.home.z * 1.2 + (b.pos.z > 0 ? 3 : -3), -16, 16);
    } else if (p.role === 'DF') {
      hx = p.home.x + dir * 4;
    }
  } else if (b.owner) {
    // Defending: nearest outfield presses, others mark / drop.
    const mates = game.players.filter((q) => q.team === p.team && q.role !== 'GK');
    const presser = mates.reduce((a, q) => (Math.hypot(q.pos.x - b.pos.x, q.pos.z - b.pos.z) < Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) ? q : a), mates[0]);
    if (p === presser) {
      moveToward(game, p, b.owner.pos.x, b.owner.pos.z, d.press, dt);
      trySteal(game, p, b.owner, dt);
      return;
    }
    // Second defender cuts the passing lane to the most dangerous forward.
    hx = (p.home.x + b.pos.x) / 2;
    hz = (p.home.z + b.pos.z) / 2;
  } else {
    // Loose ball: nearest two chase it.
    const dd = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    const mates = game.players.filter((q) => q.team === p.team && q.role !== 'GK');
    const sorted = [...mates].sort((a, q) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) - Math.hypot(q.pos.x - b.pos.x, q.pos.z - b.pos.z));
    if (sorted[0] === p || sorted[1] === p) {
      moveToward(game, p, b.pos.x, b.pos.z, 1.0, dt);
      return;
    }
  }
  moveToward(game, p, hx, hz, 0.75, dt);
}

function trySteal(game, def, carrier, dt) {
  const dd = Math.hypot(def.pos.x - carrier.pos.x, def.pos.z - carrier.pos.z);
  // v5-fix (recalibration): radius 0.95 m + 0.35 s glue was unreachable —
  // carriers pass the instant a presser gets within 1.3 m, so sim steals
  // were 0. 1.5 m / 0.15 s lets a presser who closes hard win the ball
  // before the pass leaves.
  if (dd > 1.5) { def.ai.stealT = 0; return; }
  def.ai.stealT = (def.ai.stealT || 0) + dt;
  // Steal chance grows the longer the defender stays glued to the carrier.
  const rate = game.diff.steal * (carrier === game.controlled ? 0.8 : 1.1);
  if (def.ai.stealT > 0.15 && Math.random() < rate * dt * 2.0) {
    const b = game.ball;
    b.owner = def;
    b.lastTouch = def.team;
    def.ai.stealT = 0;
    game.events.push({ type: 'steal', by: def });
  }
}

/** Drive every player the user is not controlling this tick. */
export function updateAI(game, dt) {
  for (const p of game.players) {
    if (p === game.controlled && !game.simAI) continue;
    if (p.role === 'GK') { keeperUpdate(game, p, dt); continue; }
    if (game.ball.owner === p) carrierAI(game, p, dt);
    else offBallAI(game, p, dt);
  }
  // Loose-ball steals by AI defenders against the user carrier are handled
  // in trySteal via offBallAI pressing; also let any nearby AI defender try.
  const b = game.ball;
  if (b.owner && b.owner.team === game.homeKey && !game.simAI) {
    for (const o of game.players) {
      if (o.team === game.awayKey && o.role !== 'GK') trySteal(game, o, b.owner, dt);
    }
  }
}
