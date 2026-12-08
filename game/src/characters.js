// characters.js — BLOCKY player rigs (v5, soccer.lat pattern, own code).
// One shared body for every player: ~5.5-6 heads tall, wide flat torso,
// short neck, big round head, thick straight cylinder arms to mid-thigh,
// thick straight cylinder legs. Individuals differ only by HEAD (5 hair
// variants, fixed per squad slot) + skin tone. Flat two-colour kits from
// TEAMS; home = short sleeves, away = long sleeves; GK solid magenta.

import { GK_KIT, PRESETS, TEAMS, clamp, pick } from './core.js';

const SKINS = [0x6e4530, 0x8a5a3b, 0xc68a5e, 0xe8b98d, 0xc68a5e];
// Hair variant per squad slot (deterministic, so the same player always
// looks the same): bald, blonde spiky, black afro, short dark, silver.
const HAIRS = [
  { color: 0x1a1210, style: 'bald' },
  { color: 0xd8b25a, style: 'spiky' },
  { color: 0x14100c, style: 'afro' },
  { color: 0x1a1210, style: 'short' },
  { color: 0xe8e8e8, style: 'silver' },
];

export function makeSquad(teamKey, presetKey, captainSlot = -1, homeKey = teamKey) {
  const preset = PRESETS[presetKey] || PRESETS.balanced;
  const names = TEAMS[teamKey].players;
  // Default captain: the #9 forward, or the first forward if a preset had none.
  if (captainSlot < 0) {
    captainSlot = preset.slots.findIndex((s) => s.num === 9);
    if (captainSlot < 0) captainSlot = preset.slots.findIndex((s) => s.role === 'FW');
    if (captainSlot < 0) captainSlot = 1;
  }
  return preset.slots.map((slot, i) => {
    // Deterministic per slot: slot 0 (GK) bald, then blonde spiky, afro,
    // short dark, silver — the same player keeps the same head every match.
    const hair = HAIRS[i % HAIRS.length];
    return {
      team: teamKey,
      isAway: teamKey !== homeKey, // away kit = long sleeves
      preset: presetKey,
      slot: i,
      role: slot.role,
      num: slot.num,
      name: names[i],
      captain: i === captainSlot,
      skin: SKINS[i % SKINS.length],
      hairColor: hair.color,
      hairStyle: hair.style,
      // One shared body: every player is exactly 1.80 m tall.
      height: 1.8,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      facing: 0,
      runPhase: Math.random() * 6,
      speedNorm: 0,
      kickT: -1,
      celebrate: false,
      diveT: -1,
      diveDir: 1,
      // v5 animation state (driven by game.js, posed in posePlayer):
      // slideT >= 0 while slide-tackling, downT > 0 while recovering on
      // the ground, raiseHand while the E gesture is held.
      slideT: -1,
      slideDir: 0,
      downT: 0,
      raiseHand: false,
      rig: null,
      home: new THREE.Vector3(),
      markTarget: null,
      ai: { state: 'home', timer: 0, shootCooldown: 0, pressTarget: null },
    };
  });
}
const numTexCache = new Map();
export function numberTexture(num, fg = '#ffffff') {
  const key = num + fg;
  if (numTexCache.has(key)) return numTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = fg;
  g.font = '900 84px Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 10;
  g.strokeText(String(num), 64, 68);
  g.fillText(String(num), 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  numTexCache.set(key, t);
  return t;
}

function mat(color, rough = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.02 });
}
function limb(r, len, material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r, len, 10), material);
  m.position.y = -len / 2;
  m.castShadow = true;
  return m;
}

/** Build the visible rig for one player and attach it to p.rig. */
export function buildPlayerRig(p) {
  const isGK = p.role === 'GK';
  const kit = isGK ? GK_KIT : TEAMS[p.team];
  const jersey = mat(kit.jersey, 0.8);
  const shortsM = mat(kit.shorts, 0.85);
  const socksM = mat(kit.socks, 0.85);
  const skinM = mat(p.skin, 0.7);
  const hairM = mat(p.hairColor, 0.95);
  const bootM = mat(0x14141a, 0.5);

  const s = p.height / 1.8; // every player is 1.80 m, so s is always 1
  const root = new THREE.Group();
  root.scale.setScalar(s);

  // ---- legs: thick straight cylinders, hip pivots at y 0.92 ----
  function leg(sideX) {
    const hip = new THREE.Group();
    hip.position.set(sideX, 0.92, 0);
    const thigh = limb(0.095, 0.44, shortsM);
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    const shin = limb(0.082, 0.42, socksM);
    knee.add(shin);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.3), bootM);
    boot.position.set(0, -0.44, 0.06);
    boot.castShadow = true;
    knee.add(boot);
    hip.add(knee);
    root.add(hip);
    return { hip, knee };
  }
  const legL = leg(-0.13);
  const legR = leg(0.13);

  // ---- hips / torso: wide FLAT blocky torso (box, not tapered cone) ----
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.26), shortsM);
  pelvis.castShadow = true;
  hips.add(pelvis);
  root.add(hips);

  const torso = new THREE.Group();
  torso.position.y = 1.0;
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.56, 0.26), jersey);
  chest.position.y = 0.28;
  chest.castShadow = true;
  torso.add(chest);
  // jersey trim: thin collar band
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 8, 16), mat(TEAMS[p.team].trim, 0.6));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.56;
  collar.scale.set(1, 0.7, 1);
  torso.add(collar);
  // numbers: back (big) + chest (small)
  const numBack = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.26),
    new THREE.MeshBasicMaterial({ map: numberTexture(p.num), transparent: true, depthWrite: false }),
  );
  numBack.position.set(0, 0.3, -0.145);
  numBack.rotation.y = Math.PI;
  torso.add(numBack);
  const numFront = new THREE.Mesh(
    new THREE.PlaneGeometry(0.13, 0.13),
    new THREE.MeshBasicMaterial({ map: numberTexture(p.num), transparent: true, depthWrite: false }),
  );
  numFront.position.set(0, 0.38, 0.142);
  torso.add(numFront);
  // shoulders: wide flat bar, same jersey
  const shoulderBar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.26), jersey);
  shoulderBar.position.y = 0.54;
  shoulderBar.castShadow = true;
  torso.add(shoulderBar);
  root.add(torso);

  // ---- arms: thick straight cylinders to mid-thigh. Home = short
  // sleeves (forearm skin), away = long sleeves (forearm jersey). ----
  function arm(sideX) {
    const sh = new THREE.Group();
    sh.position.set(sideX, 1.52, 0);
    const upper = limb(0.07, 0.3, jersey);
    sh.add(upper);
    const el = new THREE.Group();
    el.position.y = -0.3;
    // Long sleeves for the AWAY team, short sleeves for the HOME team.
    // (Home/away is decided by team key vs the match home key, passed in
    // via p.isAway — set in makeSquad's caller; default: short sleeves.)
    const foreM = p.isAway ? jersey : skinM;
    const fore = limb(0.062, 0.28, foreM);
    el.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), skinM);
    hand.position.y = -0.3;
    hand.castShadow = true;
    el.add(hand);
    sh.add(el);
    root.add(sh);
    return { sh, el };
  }
  const armL = arm(-0.29);
  const armR = arm(0.29);

  // Captain's armband: a thin gold band on the left upper arm.
  if (p.captain) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 0.05, 10),
      mat(0xffd166, 0.45),
    );
    band.position.set(-0.29, 1.38, 0);
    band.castShadow = true;
    root.add(band);
  }

  // ---- head: SHORT neck, BIG round head (~5.5-6 heads tall overall) ----
  const neck = new THREE.Group();
  neck.position.y = 1.56;
  const neckM = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8), skinM);
  neckM.position.y = 0.02;
  neck.add(neckM);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 14), skinM);
  head.position.y = 0.16;
  head.castShadow = true;
  neck.add(head);
  // hair (per-slot variant; bald = no hair mesh at all)
  if (p.hairStyle === 'afro') {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.185, 16, 12), hairM);
    hair.position.y = 0.19;
    hair.scale.set(1, 1.05, 1);
    neck.add(hair);
  } else if (p.hairStyle === 'spiky') {
    // blonde spiky: a cap + 5 small spikes
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.168, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM);
    cap.position.y = 0.175;
    cap.rotation.x = -0.25;
    neck.add(cap);
    for (let i = 0; i < 5; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.11, 6), hairM);
      const a = (i / 5) * Math.PI * 2;
      spike.position.set(Math.cos(a) * 0.07, 0.3, Math.sin(a) * 0.07);
      spike.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      neck.add(spike);
    }
  } else if (p.hairStyle !== 'bald') {
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.168, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hairM,
    );
    hair.position.y = 0.175;
    hair.rotation.x = -0.25;
    hair.scale.set(1, 0.95, 1);
    neck.add(hair);
  }
  // eyes: two tiny dark dots, facing +Z of the rig
  const eyeM = new THREE.MeshBasicMaterial({ color: 0x14100c });
  for (const ex of [-0.055, 0.055]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 6), eyeM);
    eye.position.set(ex, 0.17, 0.148);
    neck.add(eye);
  }
  root.add(neck);

  // ---- floating name label (white) + teammate locator triangle (cyan) ----
  // Sprites always face the camera, so labels stay readable at any zoom.
  // Away players are AI: "Name [BOT]"; home players are the local side:
  // plain name. (Decision documented in DESIGN-REV1 §10.)
  p.nameSprite = makeNameSprite(p.isAway ? `${p.name} [BOT]` : p.name);
  p.nameSprite.position.set(0, 2.15, 0);
  root.add(p.nameSprite);
  if (!p.isAway) {
    p.teamMarker = makeTriangleSprite(0x22d3ee);
    p.teamMarker.position.set(0, 2.5, 0);
    root.add(p.teamMarker);
  }

  p.rig = { root, hips, torso, neck, armL, armR, legL, legR };
  return root;
}

/** Canvas sprite with a white name on a dark pill, readable at distance. */
function makeNameSprite(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(8,8,20,0.55)';
  const r = 26;
  g.beginPath();
  g.roundRect ? g.roundRect(6, 14, 500, 68, r) : g.rect(6, 14, 500, 68);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '700 44px Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  sp.scale.set(2.4, 0.45, 1);
  return sp;
}

/** Small downward-pointing triangle sprite (teammate locator). */
function makeTriangleSprite(color) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#' + color.toString(16).padStart(6, '0');
  g.beginPath();
  g.moveTo(32, 56); g.lineTo(6, 12); g.lineTo(58, 12); g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  sp.scale.set(0.34, 0.34, 1);
  return sp;
}

/** Procedural pose for one frame. t = seconds, dt = frame dt.
 *  v5 gait: lean forward grows with sprint (and super-sprint), stride
 *  lengthens + cadence rises with speed — the same run cycle, faster. */
export function posePlayer(p, dt, t) {
  const r = p.rig;
  if (!r) return;
  // speedNorm can exceed 1 at super-sprint (11.5/7.6 = 1.51): let the
  // stride/lean keep growing past the old clamp of 1.
  const speed = clamp(p.speedNorm, 0, 1.55);
  const run = p.runPhase;
  const superBoost = p.speedNorm > 1.25 ? 1 : 0;

  // --- slide tackle (horizontal, feet-first) overrides everything ---
  // (slideT/downT advance in updatePlay — game logic — pose only reads.)
  if (p.slideT >= 0) {
    const k = Math.min(1, p.slideT);
    r.root.rotation.x = -1.25 * Math.min(1, k * 3); // tip horizontal fast
    r.root.position.y = 0.22;
    r.legR.hip.rotation.x = -0.15; // one leg straight at the ball
    r.legR.knee.rotation.x = 0.05;
    r.legL.hip.rotation.x = 0.9;   // other leg tucked
    r.legL.knee.rotation.x = 1.1;
    r.armL.sh.rotation.x = 0.4;    // one arm dragging on the ground
    r.armL.sh.rotation.z = 0.9;
    r.armR.sh.rotation.x = -0.6;
    r.armR.sh.rotation.z = -0.4;
    r.torso.rotation.x = 0;
    r.root.rotation.y = p.facing;
    r.root.position.x = p.pos.x;
    r.root.position.z = p.pos.z;
    return;
  }
  // --- recovery: still on the ground briefly after a slide ---
  if (p.downT > 0) {
    r.root.rotation.x = -1.25 * Math.max(0, p.downT / 0.55);
    r.root.position.y = 0.22 * Math.max(0, p.downT / 0.55);
    r.legL.hip.rotation.x = 0.3; r.legR.hip.rotation.x = 0.1;
    r.root.rotation.y = p.facing;
    r.root.position.x = p.pos.x;
    r.root.position.z = p.pos.z;
    return;
  }
  r.root.rotation.x = 0;

  // --- legs: run cycle or idle ---
  if (speed > 0.05) {
    const swing = Math.sin(run) * (0.55 + speed * 0.5);
    const swing2 = Math.sin(run + Math.PI) * (0.55 + speed * 0.5);
    r.legL.hip.rotation.x = swing;
    r.legR.hip.rotation.x = swing2;
    r.legL.knee.rotation.x = Math.max(0, -Math.sin(run + 0.6)) * (0.9 + speed * 0.5);
    r.legR.knee.rotation.x = Math.max(0, -Math.sin(run + Math.PI + 0.6)) * (0.9 + speed * 0.5);
    r.root.position.y = Math.abs(Math.sin(run)) * 0.05 * speed;
    // Lean forward grows with speed; super-sprint leans further.
    r.torso.rotation.x = 0.12 + speed * 0.13 + superBoost * 0.08;
    r.armL.sh.rotation.x = swing2 * 0.75;
    r.armR.sh.rotation.x = swing * 0.75;
    r.armL.sh.rotation.z = 0.18;
    r.armR.sh.rotation.z = -0.18;
    r.armL.el.rotation.x = -0.5;
    r.armR.el.rotation.x = -0.5;
  } else {
    // idle: breathing + weight shift
    const br = Math.sin(t * 1.6 + p.num) * 0.012;
    r.torso.scale.y = 1 + br;
    r.legL.hip.rotation.x = 0;
    r.legR.hip.rotation.x = 0;
    r.legL.knee.rotation.x = 0.03;
    r.legR.knee.rotation.x = 0.03;
    r.root.position.y = 0;
    r.torso.rotation.x = 0.02;
    r.armL.sh.rotation.x = Math.sin(t * 1.1 + p.num) * 0.05;
    r.armR.sh.rotation.x = -Math.sin(t * 1.1 + p.num) * 0.05;
    r.armL.sh.rotation.z = 0.1;
    r.armR.sh.rotation.z = -0.1;
    r.armL.el.rotation.x = -0.25;
    r.armR.el.rotation.x = -0.25;
  }

  // --- kick swing overrides the kicking leg ---
  if (p.kickT >= 0) {
    p.kickT += dt * 3.2;
    const k = p.kickT;
    if (k >= 1) { p.kickT = -1; }
    else {
      const swing = k < 0.45 ? -0.9 * (k / 0.45) : -0.9 + 1.9 * ((k - 0.45) / 0.55);
      r.legR.hip.rotation.x = swing;
      r.legR.knee.rotation.x = k < 0.45 ? 0.7 : 0.05;
      r.torso.rotation.x = -0.12 + k * 0.25;
      r.armL.sh.rotation.x = -0.9;
    }
  }

  // --- celebration: arms up, little jumps ---
  if (p.celebrate) {
    r.armL.sh.rotation.z = 2.6;
    r.armR.sh.rotation.z = -2.6;
    r.armL.sh.rotation.x = 0;
    r.armR.sh.rotation.x = 0;
    r.root.position.y = Math.abs(Math.sin(t * 6)) * 0.16;
    r.torso.rotation.x = -0.08;
  }

  // --- keeper dive: whole body tips sideways, arms out ---
  if (p.diveT >= 0) {
    p.diveT += dt * 2.2;
    const k = Math.min(1, p.diveT);
    const e = k * k * (3 - 2 * k);
    r.root.rotation.z = p.diveDir * e * 1.35;
    r.root.position.y = 0.15 * e;
    r.armL.sh.rotation.z = 2.4;
    r.armR.sh.rotation.z = -2.4;
    if (p.diveT >= 1.6) { p.diveT = -1; r.root.rotation.z = 0; }
  }

  // --- raise hand (E gesture, "pass to me"): one arm straight up,
  // palm open, held while the key is down ---
  if (p.raiseHand && p.slideT < 0 && p.downT <= 0) {
    r.armR.sh.rotation.z = -2.7;
    r.armR.sh.rotation.x = 0;
    r.armR.el.rotation.x = -0.05;
  }

  // --- facing + position ---
  r.root.rotation.y = p.facing;
  r.root.position.x = p.pos.x;
  r.root.position.z = p.pos.z;
  // head looks toward motion
  r.neck.rotation.y = 0;
}
