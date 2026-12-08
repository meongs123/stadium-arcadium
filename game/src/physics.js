// physics.js — ball physics: gravity, rolling friction, post/crossbar bounce,
// goal-line detection, net catch, out-of-bounds. Original code, written for
// a 5v5 match (ball rolls on the ground ~95% of the time).

import { CFG, clamp } from './core.js';

const P = CFG.pitch;
const GRAV = 14; // slightly gamey gravity so lobs come down fast

export function createBall() {
  return {
    pos: new THREE.Vector3(0, CFG.ballR, 0),
    prevPos: new THREE.Vector3(0, CFG.ballR, 0),
    vel: new THREE.Vector3(),
    spin: new THREE.Vector3(),
    owner: null, // player object or null
    lastTouch: null, // home team key | away team key | null
    restTimer: 0,
    mesh: null,
    shadowBlob: null,
  };
}

/** Canvas texture: white ball with black pentagon patches (not a plain white ball). */
export function makeBallTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f1e8';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#17181c';
  const patch = (x, y, r) => {
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); g.fill();
  };
  patch(64, 32, 15); patch(192, 32, 15); patch(128, 96, 15);
  patch(0, 96, 12); patch(256, 96, 12); patch(32, 64, 9); patch(224, 64, 9);
  g.strokeStyle = 'rgba(23,24,28,0.55)'; g.lineWidth = 2;
  for (let x = 0; x <= 256; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

export function buildBallMesh() {
  const geo = new THREE.SphereGeometry(CFG.ballR, 24, 18);
  const mat = new THREE.MeshStandardMaterial({ map: makeBallTexture(), roughness: 0.55, metalness: 0.05 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

/**
 * Step the ball one tick. Returns an array of events:
 *  {type:'goal', team} | {type:'out', kind, side} | {type:'post'} | {type:'net'}
 * Goal: full crossing of the goal line between the posts and under the bar.
 * Out: ball leaves the pitch anywhere else.
 */
export function stepBall(b, dt, events, half = 1, homeKey = 'CRV', awayKey = 'AZC') {
  b.prevPos.copy(b.pos);
  if (b.owner) {
    // Dribble: ball rides just ahead of the carrier's feet.
    const o = b.owner;
    const fx = Math.sin(o.facing), fz = Math.cos(o.facing);
    const touch = 0.42 + Math.sin(o.runPhase * 2) * 0.07;
    b.pos.set(o.pos.x + fx * touch, CFG.ballR, o.pos.z + fz * touch);
    b.vel.set(o.vel.x, 0, o.vel.z);
    b.restTimer = 0;
    return;
  }

  b.vel.y -= GRAV * dt;
  b.pos.addScaledVector(b.vel, dt);

  const onGround = b.pos.y <= CFG.ballR;
  if (onGround) {
    b.pos.y = CFG.ballR;
    if (Math.abs(b.vel.y) > 1.6) {
      b.vel.y = -b.vel.y * 0.45;
      events.push({ type: 'bounce' });
    } else {
      b.vel.y = 0;
      // rolling friction
      const sp = Math.hypot(b.vel.x, b.vel.z);
      const dec = 5.2 * dt;
      if (sp <= dec) { b.vel.x = 0; b.vel.z = 0; }
      else { b.vel.x *= (1 - dec / sp); b.vel.z *= (1 - dec / sp); }
    }
  } else {
    // air drag
    b.vel.multiplyScalar(Math.max(0, 1 - 0.12 * dt));
  }

  // Spin the mesh from rolling velocity.
  const sp = Math.hypot(b.vel.x, b.vel.z);
  if (sp > 0.05 && b.mesh) {
    const axis = new THREE.Vector3(b.vel.z, 0, -b.vel.x).normalize();
    b.mesh.rotateOnWorldAxis(axis, (sp * dt) / CFG.ballR);
  }

  // ---- posts & crossbar (4 posts + 2 bars) ----
  const postR = 0.07;
  for (const gx of [-P.L / 2, P.L / 2]) {
    for (const pz of [-P.goalW / 2, P.goalW / 2]) {
      const dx = b.pos.x - gx, dz = b.pos.z - pz;
      const d = Math.hypot(dx, dz);
      const minD = CFG.ballR + postR;
      if (d < minD && b.pos.y < P.goalH + 0.1) {
        const nx = dx / (d || 1), nz = dz / (d || 1);
        const vn = b.vel.x * nx + b.vel.z * nz;
        if (vn < 0) {
          b.vel.x -= 2 * vn * nx; b.vel.z -= 2 * vn * nz;
          b.vel.multiplyScalar(0.72);
          b.pos.x = gx + nx * minD; b.pos.z = pz + nz * minD;
          events.push({ type: 'post' });
        }
      }
    }
    // crossbar: horizontal cylinder along z at y=goalH
    if (Math.abs(b.pos.x - gx) < CFG.ballR + postR && Math.abs(b.pos.z) < P.goalW / 2 + 0.1) {
      const dy = b.pos.y - P.goalH;
      if (Math.abs(dy) < CFG.ballR + postR) {
        if ((dy > 0 && b.vel.y < 0) || (dy < 0 && b.vel.y > 0)) {
          b.vel.y = -b.vel.y * 0.7;
          b.pos.y = P.goalH + Math.sign(dy) * (CFG.ballR + postR);
          events.push({ type: 'post' });
        }
      }
    }
  }

  // ---- goal-line crossing ----
  // Whoever attacks a goal line this half scores by crossing it: in half 1
  // the home team attacks +X, in half 2 the sides swap. Credit must follow
  // the half.
  for (const gx of [-P.L / 2, P.L / 2]) {
    const scoredTeam = gx > 0 ? (half === 1 ? homeKey : awayKey) : (half === 1 ? awayKey : homeKey);
    const crossed = gx > 0
      ? (b.prevPos.x < gx && b.pos.x >= gx)
      : (b.prevPos.x > gx && b.pos.x <= gx);
    if (crossed && Math.abs(b.pos.z) < P.goalW / 2 - 0.05 && b.pos.y < P.goalH) {
      events.push({ type: 'goal', team: scoredTeam });
      // Net catch: kill the ball inside the net.
      b.vel.multiplyScalar(0.12);
      b.pos.x = clamp(b.pos.x, -P.L / 2 - 1.1, P.L / 2 + 1.1);
      return;
    }
  }

  // ---- out of bounds (not a goal) ----
  if (Math.abs(b.pos.z) > P.W / 2 + 0.6 || Math.abs(b.pos.x) > P.L / 2 + 1.6) {
    const kind = Math.abs(b.pos.x) > P.L / 2 + 0.6 ? 'goalline' : 'touchline';
    events.push({ type: 'out', kind, x: b.pos.x, z: b.pos.z });
  }
}

/** Where a restart puts the ball, and who gets it. Simplified, never stalls. */
export function restartSpot(x, z, lastTouch, half = 1, homeKey = 'CRV', awayKey = 'AZC') {
  const inX = clamp(x, -P.L / 2 + 1.5, P.L / 2 - 1.5);
  const inZ = clamp(z, -P.W / 2 + 1.5, P.W / 2 - 1.5);
  if (Math.abs(x) > P.L / 2) {
    // Behind a goal line: goal kick for the defending team, or corner for attackers.
    // The attacking side swaps at half-time, so this follows the half.
    const attacking = x > 0 ? (half === 1 ? homeKey : awayKey) : (half === 1 ? awayKey : homeKey);
    const defending = attacking === homeKey ? awayKey : homeKey;
    const corner = lastTouch === defending; // defender touched it last -> corner
    if (corner) {
      return { x: Math.sign(x) * (P.L / 2 - 1.2), z: Math.sign(z || 1) * (P.W / 2 - 1.2), team: attacking, kind: 'corner' };
    }
    return { x: Math.sign(x) * (P.L / 2 - 6), z: 0, team: defending, kind: 'goalkick' };
  }
  // Touchline: throw-in to the team that did NOT touch it last.
  const team = lastTouch === homeKey ? awayKey : homeKey;
  return { x: inX, z: Math.sign(z) * (P.W / 2 - 1.2), team, kind: 'throwin' };
}
