// stadium.js — DAY stadium: striped pitch, two goals with nets, a
// continuous two-tier bowl (striped seats, yellow base accent, white
// membrane roof with open steel truss, dark VIP ring, corner blocks, LED
// screens), ~2,300 seated blocky spectators (head + torso + seated legs),
// bright white day clouds + circling birds, floodlight towers (kept as a
// stadium feature, cones near-invisible by day), bright blue DAY sky, ad
// boards, banners.

import { CFG, TEAMS, clamp, rand, pick } from './core.js';

const P = CFG.pitch;

/* ---------------- pitch texture (stripes + noise + painted lines) ---------------- */
function makePitchTexture() {
  const W = 1024, H = 660;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const mx = (x) => ((x + P.L / 2) / P.L) * W;
  const mz = (z) => ((z + P.W / 2) / P.W) * H;

  g.fillStyle = '#2c7a33';
  g.fillRect(0, 0, W, H);
  // 8 mow stripes along the length
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#2a7430' : '#31863a';
    g.fillRect((i * W) / 8, 0, W / 8, H);
  }
  // grass noise
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.045)';
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  // worn patches in front of both goals
  for (const gx of [-1, 1]) {
    const grad = g.createRadialGradient(mx(gx * 30), H / 2, 8, mx(gx * 30), H / 2, 130);
    grad.addColorStop(0, 'rgba(190,170,110,0.28)');
    grad.addColorStop(1, 'rgba(190,170,110,0)');
    g.fillStyle = grad;
    g.fillRect(mx(gx * 30) - 140, H / 2 - 140, 280, 280);
  }
  // white lines
  g.strokeStyle = 'rgba(255,255,255,0.92)';
  g.fillStyle = 'rgba(255,255,255,0.92)';
  const lw = 3;
  const line = (x1, z1, x2, z2) => {
    g.lineWidth = lw;
    g.beginPath(); g.moveTo(mx(x1), mz(z1)); g.lineTo(mx(x2), mz(z2)); g.stroke();
  };
  const box = (x1, z1, x2, z2) => {
    g.lineWidth = lw;
    g.strokeRect(mx(x1), mz(z1), mx(x2) - mx(x1), mz(z2) - mz(z1));
  };
  // boundary
  g.lineWidth = lw;
  g.strokeRect(mx(-P.L / 2), mz(-P.W / 2), W, H);
  // halfway line + center circle + spot
  line(0, -P.W / 2, 0, P.W / 2);
  g.beginPath(); g.arc(mx(0), mz(0), (6 / P.L) * W, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(mx(0), mz(0), 4, 0, Math.PI * 2); g.fill();
  // penalty boxes (11m deep, 24m wide) + goal areas (4m deep, 14m wide)
  for (const s of [-1, 1]) {
    const gx = s * P.L / 2;
    const x0 = gx - s * 11, x1 = gx;
    box(Math.min(x0, x1), -12, Math.max(x0, x1), 12);
    const g0 = gx - s * 4, g1 = gx;
    box(Math.min(g0, g1), -7, Math.max(g0, g1), 7);
    // penalty spot
    g.beginPath(); g.arc(mx(gx - s * 7.5), mz(0), 4, 0, Math.PI * 2); g.fill();
    // penalty arc
    g.beginPath(); g.arc(mx(gx - s * 7.5), mz(0), (7 / P.L) * W, s > 0 ? Math.PI * 0.6 : -Math.PI * 0.4, s > 0 ? Math.PI * 1.4 : Math.PI * 0.4); g.stroke();
    // corner arcs
    for (const cz of [-1, 1]) {
      g.beginPath(); g.arc(mx(gx), mz(cz * P.W / 2), (1 / P.L) * W, 0, Math.PI * 2); g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 4;
  return tex;
}

function makeNetTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 2;
  for (let i = 0; i <= 128; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 3);
  return t;
}

function makeSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#1e7fe0');   // zenith: deep bright sky blue
  grad.addColorStop(0.45, '#4da9f2'); // bright sky blue
  grad.addColorStop(0.72, '#8ecdf8'); // light blue
  grad.addColorStop(0.86, '#cfe8fb'); // pale blue at horizon
  grad.addColorStop(1, '#eaf6ff');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function textBoardTexture(lines, bg, fg, accent) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = accent;
  g.fillRect(0, 0, 512, 10);
  g.fillRect(0, 118, 512, 10);
  g.fillStyle = fg;
  g.font = '900 64px Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(lines, 256, 66);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/* ---------------- seated blocky crowd (v5 crowd redesign) ---------------- */
// The crowd is 2,340 seated blocky spectators, in the same visual language
// as the players (characters.js): a wide flat torso box, a big round head,
// legs stretched out horizontally toward the pitch. Three instanced meshes
// (torso / head / legs = 3 draw calls), one shared per-instance transform
// with different local offsets. Static — matrices set once, no animation.
// Shirt colours vary per stand: HOME reads red-dominant + neutrals, AWAY
// blue-dominant + neutrals, MIX a blend — never a flat 70% pink/yellow
// field, so the stands read as a crowd of people, not a colour block.
const CROWD_HOME_SHIRTS = [0xc8102e, 0xd43d3d, 0x8f1d2c, 0xe05555, 0xa83232, 0xb01e24];
const CROWD_AWAY_SHIRTS = [0x1d4ed8, 0x2563eb, 0x1e3a8a, 0x3b82f6, 0x0f2a5c, 0x14264d];
const CROWD_NEUTRAL_SHIRTS = [0xf2f2f2, 0xe8e2d4, 0xd8d4c8, 0x2e2e38, 0x3a3f4a, 0x1e212b, 0x8a8f98];
const CROWD_SKINS = [0x6e4530, 0x8a5a3b, 0xc68a5e, 0xe8b98d];
const CROWD_HAIRS = [0x1a1210, 0xd8b25a, 0x14100c, 0xe8e8e8];
const CROWD_TROUSERS = [0x1e212b, 0x2e2e38, 0x3a3f4a, 0x14141a, 0x2c3040, 0x4a3f35];

/* ============================================================================
 * STADIUM MODEL INTEGRATION CONTRACT (DESIGN-REV1 §6) — read before touching
 * anything below this line.
 *
 * The procedural stadium in this file is the BASELINE and the FALLBACK. A
 * 3D stadium model may arrive later from the user; if it does, it is
 * integrated ONLY here, in buildStands(), and ONLY in this file.
 * game.js / ai.js / physics.js must never change because of the stadium.
 *
 * The contract the model must honour:
 *  1. Pitch stays at y=0, 68x44 m; goals at x=±34, goal line centred on
 *     z=0; origin = pitch centre; 1 unit = 1 metre. The model is added as
 *     a THREE.Group under the same stadium group as the procedural stands.
 *  2. The model replaces ONLY: stand geometry + structure + roof + light
 *     masts. What stays from code (do not delete): pitch + lines, goals +
 *     nets, ad boards (unless the model brings its own — then set
 *     USE_MODEL_BOARDS to turn the coded ones off), sky + floodlight cones
 *     (unless the model brings its own lights).
 *  3. Crowd: the instanced crowd ALWAYS comes from code. The model must
 *     supply stand-row coordinates, or the builder measures row positions
 *     from the model file and writes a STAND_ROWS array here. If row
 *     coordinates cannot be had within 30 minutes, the crowd stays on the
 *     old procedural stands behind the model (hybrid stadium) — do not
 *     waste time on it.
 *  4. Gate before any model enters a build: licence/source checked first
 *     (license inspector's job, not the builder's). Without a clean gate,
 *     the model goes in NO build.
 *  5. Fallback deadline: if no model has arrived and passed the gate
 *     before ~20:00 WIB, the submission uses the full procedural stadium.
 *     That decision needs no new approval.
 * ========================================================================== */
/* Step-top height at distance d (metres) from the pitch edge, matching the
 * bowl in buildStands: 1.1 m at the front step, +0.62 m per 1.625 m step,
 * +0.74 m across the tier break at d = 7 m. The crowd stands on these tops,
 * so both use this one function — no floating or buried spectators. */
function standTopY(d) {
  const steps = Math.min(7, Math.max(0, Math.floor((d - 1.31) / 1.625)));
  return 1.1 + steps * 0.62 + (d >= 7 ? 0.74 : 0);
}

function buildStands(group) {
  // Striped seats: pale / dark bands, like a real bowl's seat pattern.
  const seatLight = new THREE.MeshLambertMaterial({ color: 0xd8d4c8 });
  const seatDark = new THREE.MeshLambertMaterial({ color: 0x33373f });
  const accentYellow = new THREE.MeshLambertMaterial({ color: 0xe8a90c });
  const steelDark = new THREE.MeshLambertMaterial({ color: 0x22242c });
  const vipDark = new THREE.MeshLambertMaterial({ color: 0x1e212b });
  const roofM = new THREE.MeshLambertMaterial({ color: 0xe8e2d4 }); // white membrane
  const winWarm = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  function standRun(x, z, w, d, rotY) {
    const s = new THREE.Group();
    // 2 tiers x 4 steps. Local +z always faces the pitch (the four rotY
    // values are chosen so), so the bowl rises AWAY from the pitch: the
    // front step is the lowest (1.1 m), the back step the highest (5.56 m).
    // (v1 had this backwards — a tall wall at the front hiding the crowd.)
    for (let tier = 0; tier < 2; tier++) {
      for (let step = 0; step < 4; step++) {
        const i = tier * 4 + step;
        const ri = 7 - i; // reversed index: height grows away from the pitch
        const h = 1.1 + Math.floor(ri / 4) * 2.6 + (ri % 4) * 0.62;
        const depth = d / 8;
        const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), i % 2 ? seatDark : seatLight);
        box.position.set(0, h / 2, i * depth - d / 2 + depth / 2);
        box.receiveShadow = true;
        s.add(box);
      }
    }
    // Yellow accent strip along the front bottom edge of the stand.
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, 0.12), accentYellow);
    strip.position.set(0, 0.35, d / 2 - 0.06);
    s.add(strip);
    // VIP / skybox band: dark ring on the upper tier's rear, with warm
    // window slits. Sits on the back step (top 5.56 m).
    const vip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.9, 0.5), vipDark);
    vip.position.set(0, 6.0, -d / 2 + 1.1);
    s.add(vip);
    for (let k = 0; k < 10; k++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), winWarm);
      win.position.set(-w * 0.44 + (k * w * 0.88) / 9, 6.0, -d / 2 + 1.37);
      s.add(win);
    }
    // White membrane roof over the back half + open steel truss along its
    // front edge (vertical struts + one horizontal beam).
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.25, d * 0.55), roofM);
    roof.position.set(0, 7.6, -d * 0.18);
    roof.rotation.x = 0.08;
    roof.castShadow = true;
    s.add(roof);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, 0.18), steelDark);
    beam.position.set(0, 7.45, d * 0.095);
    s.add(beam);
    for (let k = 0; k <= 6; k++) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.14), steelDark);
      strut.position.set(-w / 2 + (k * w) / 6, 6.7, d * 0.095);
      s.add(strut);
    }
    // Rear support columns (behind the back rows).
    for (const cx of [-w / 2 + 1, w / 2 - 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.3, 7.4, 0.3), steelDark);
      col.position.set(cx, 3.7, -d * 0.42);
      s.add(col);
    }
    s.position.set(x, 0, z);
    s.rotation.y = rotY;
    group.add(s);
  }
  standRun(0, -(P.W / 2 + 7), P.L + 18, 13, 0);           // north
  standRun(0, P.W / 2 + 7, P.L + 18, 13, Math.PI);        // south
  standRun(-(P.L / 2 + 7), 0, P.W + 10, 11, Math.PI / 2); // west
  standRun(P.L / 2 + 7, 0, P.W + 10, 11, -Math.PI / 2);   // east

  // Corner blocks: dark masses that close the bowl — no open gaps at the
  // four corners between the stand runs.
  const cornerM = new THREE.MeshLambertMaterial({ color: 0x2c3040 });
  for (const [cx, cz] of [[-44, -31], [44, -31], [-44, 31], [44, 31]]) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(10, 6.5, 10), cornerM);
    block.position.set(cx, 3.25, cz);
    block.receiveShadow = true;
    group.add(block);
  }

  // LED screens in two diagonal corners, built from the same ad-board
  // material as the pitch-side boards. Procedural, no model involved.
  const screenTex = (() => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#101018'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#ff5a3c'; g.fillRect(0, 0, 512, 12);
    g.fillRect(0, 244, 512, 12);
    g.fillStyle = '#ffd166';
    g.font = '900 72px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STADIUM', 256, 88);
    g.fillText('ARCADIUM', 256, 172);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    return t;
  })();
  for (const [sx, sz] of [[44, -31], [-44, 31]]) {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(15.6, 8.6, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.6 }),
    );
    frame.position.set(sx, 10.5, sz);
    frame.lookAt(0, 2, 0);
    group.add(frame);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(15, 8),
      new THREE.MeshBasicMaterial({ map: screenTex }),
    );
    screen.position.set(sx, 10.5, sz);
    screen.lookAt(0, 2, 0);
    screen.translateZ(0.28);
    group.add(screen);
    // Support mast: ground-anchored, and its top stays BELOW the screen's
    // bottom edge (~y 6.5). The old mast (centre y 8.2, top 10.3) stood at
    // the screen's centre and poked in front of the lit face, splitting
    // "ARCADIUM" with a dark vertical bar (QC REV1 finding 5).
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.4, 0.9), steelDark);
    mast.position.set(sx, 3.2, sz);
    group.add(mast);
  }
}

export function buildStadium(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // DAY fog (overrides the night fog set in game.js before this call):
  // pale blue, same near/far so depth cueing stays as verified.
  scene.fog = new THREE.Fog(0xaed0f0, 90, 260);

  // ---- sky dome + sun (DAY: no stars, no moon) ----
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(320, 24, 16),
    new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide, fog: false }),
  );
  group.add(sky);
  // Sun: warm bright disc high in the sky + a soft glow halo behind it.
  // Placed (-85, 110, -230) so the full disc + halo sit inside a low
  // sky-framing shot (camera y≈6 looking up ~8°); clouds (y 34–62) and
  // birds (y 16–24) sit far below it, so nothing covers it.
  const sunGlow = new THREE.Mesh(
    new THREE.CircleGeometry(18, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.35, fog: false }),
  );
  sunGlow.position.set(-85, 110, -231);
  sunGlow.lookAt(0, 0, 0);
  group.add(sunGlow);
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(11, 24),
    new THREE.MeshBasicMaterial({ color: 0xffdf6b, fog: false }),
  );
  sunDisc.position.set(-85, 110, -230);
  sunDisc.lookAt(0, 0, 0);
  group.add(sunDisc);

  // ---- bright white DAY clouds + birds (racing-3d pattern, adapted to
  // the day stadium: puff clouds drift +X and wrap; dark bird silhouettes
  // circle above the bowl with flapping wings). DAY mood: clouds are
  // bright white (Lambert white, no emissive, fog:false) so they read as
  // white against the blue sky; birds stay dark silhouettes against the
  // bright gradient. Sun sits above — clouds sit low (y 34–62,
  // radius ≤ 210, inside the 320 m dome) and birds lower still (y 16–24),
  // so nothing covers the sun at (-85, 110, -230).
  const _cq = new THREE.Quaternion(); // identity, reused by clouds/birds
  const _cm = new THREE.Matrix4();
  const _cv = new THREE.Vector3();
  const _cs = new THREE.Vector3();
  const _cc = new THREE.Color();
  // 12 puff clouds: one InstancedMesh, 3 flattened spheres each.
  // Puffs overlap tightly and stay round-ish so each cloud reads as one
  // gembung mass, not three separate discs.
  const puffDefs = [[-2.0, 0.1, 0, 1.0], [0, 0.6, 0.3, 1.3], [2.0, 0.05, -0.2, 0.95]];
  const puffs = [];
  for (let c = 0; c < 12; c++) {
    const near = c < 2; // 2 near clouds: lower, bigger, faster
    const a = rand(0, Math.PI * 2);
    const r = near ? 120 + rand(0, 30) : 140 + rand(0, 70);
    const speed = near ? 1.6 + rand(0, 0.4) : 0.8 + rand(0, 0.7);
    const sc = near ? 1.25 + rand(0, 0.25) : 0.9 + rand(0, 0.5);
    for (const [dx, dy, dz, ps] of puffDefs) {
      puffs.push({
        cx0: Math.cos(a) * r, cy: near ? 34 + rand(0, 6) : 42 + rand(0, 20),
        cz: Math.sin(a) * r, dx, dy, dz, ps, speed, sc,
      });
    }
  }
  const cloudIM = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 12, 8),
    new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x000000, fog: false }),
    puffs.length,
  );
  cloudIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const cloudTints = [0xffffff, 0xf4f8ff, 0xfff8f0, 0xeaf2ff]; // bright white day tints
  for (let i = 0; i < puffs.length; i++) cloudIM.setColorAt(i, _cc.setHex(pick(cloudTints)));
  cloudIM.instanceColor.needsUpdate = true;
  function placeClouds(t) {
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      // drift +X, wrap inside the sky dome (x in [-200, 200] keeps every
      // cloud within radius ~290 < 320, so the dome never occludes one)
      let x = p.cx0 + t * p.speed;
      x = ((x + 200) % 400 + 400) % 400 - 200;
      _cm.compose(
        _cv.set(x + p.dx * p.sc, p.cy + p.dy * p.sc, p.cz + p.dz * p.sc),
        _cq,
        _cs.set(5.5 * p.ps * p.sc, 3.4 * p.ps * p.sc, 3.8 * p.ps * p.sc),
      );
      cloudIM.setMatrixAt(i, _cm);
    }
    cloudIM.instanceMatrix.needsUpdate = true;
  }
  placeClouds(0);
  group.add(cloudIM);

  // 7 birds: dark silhouettes, body + 2 flapping wings + head + tail
  // = 4 draw calls. Circle above the bowl (r 30–45 m, y 16–24 m,
  // alternating with glide (slow-breathing envelope, racing pattern).
  // Deliberately large (wingspan ~6.8 m) and close: at 1280x800 and at
  // 300 px a racing-size bird shrinks to an unreadable speck — these
  // must read as BIRDS, not dots. Dark silhouettes stay readable
  // against the bright blue day sky.
  const birds = [];
  for (let i = 0; i < 7; i++) {
    const r = 30 + rand(0, 15);
    birds.push({
      r, y: 16 + rand(0, 8),
      omega: ((6 + rand(0, 3)) / r) * (Math.random() < 0.5 ? 1 : -1),
      // Even spacing around the circle (not random phases): the flock
      // stays spread out, so a match camera always has a bird in frame
      // instead of all 7 randomly clumping on one side.
      phase: (i / 7) * Math.PI * 2,
      flapFreq: 4.5 + rand(0, 1.5), flapPhase: rand(0, Math.PI * 2),
      glidePhase: rand(0, Math.PI * 2),
    });
  }
  const birdM = new THREE.MeshBasicMaterial({ color: 0x0a0a0a, fog: false });
  const birdBodies = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), birdM, 7);
  const wingGeo = new THREE.SphereGeometry(1, 10, 6);
  wingGeo.scale(0.85, 0.07, 0.38);
  wingGeo.translate(0.85, 0, 0); // pivot at the wing root
  const birdWings = new THREE.InstancedMesh(wingGeo, birdM, 14);
  // Head + tail: from a match camera the birds mostly fly ACROSS the
  // view, so the wings point at/away from the camera and vanish — the
  // side profile then needs a head bump + tail fan to read as a bird
  // (racing has the same parts for the same reason).
  const birdHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), birdM, 7);
  const birdTails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), birdM, 7);
  birdBodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdWings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdHeads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdTails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(birdBodies);
  group.add(birdWings);
  group.add(birdHeads);
  group.add(birdTails);
  const _bq = new THREE.Quaternion();
  const _bq2 = new THREE.Quaternion();
  const _bq3 = new THREE.Quaternion();
  const _bqFlap = new THREE.Quaternion();
  const _bqY180 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const _bUp = new THREE.Vector3(0, 1, 0);
  const _bFwd = new THREE.Vector3(0, 0, 1);
  const _bOff = new THREE.Vector3(); // head/tail local offset -> world
  function placeBirds(t) {
    for (let i = 0; i < 7; i++) {
      const b = birds[i];
      const th = b.phase + b.omega * t;
      const px = Math.cos(th) * b.r;
      const pz = Math.sin(th) * b.r;
      const py = b.y + Math.sin(t * 0.7 + b.glidePhase) * 1.5;
      const dir = Math.sign(b.omega);
      const dx = -Math.sin(th) * dir;
      const dz = Math.cos(th) * dir;
      _bq.setFromAxisAngle(_bUp, Math.atan2(dx, dz));
      _bq2.setFromAxisAngle(_bFwd, 0.3 * dir); // bank into the turn
      _bq.multiply(_bq2);
      _cm.compose(_cv.set(px, py, pz), _bq, _cs.set(0.8, 0.6, 1.8));
      birdBodies.setMatrixAt(i, _cm);
      // head (front-top) + tail fan (rear): the side-profile bird cue
      _bOff.set(0, 0.28, 1.55).applyQuaternion(_bq);
      _cm.compose(_cv.set(px + _bOff.x, py + _bOff.y, pz + _bOff.z), _bq, _cs.set(0.32, 0.32, 0.38));
      birdHeads.setMatrixAt(i, _cm);
      _bOff.set(0, 0.08, -1.95).applyQuaternion(_bq);
      _cm.compose(_cv.set(px + _bOff.x, py + _bOff.y, pz + _bOff.z), _bq, _cs.set(1.0, 0.1, 1.2));
      birdTails.setMatrixAt(i, _cm);
      // flap, alternating with glide: envelope 0.1–1.0 breathing slowly
      const env = 0.55 + 0.45 * Math.sin(t * 0.35 + b.glidePhase);
      const wa = Math.sin(t * b.flapFreq + b.flapPhase) * 0.6 * env + 0.08;
      _bqFlap.setFromAxisAngle(_bFwd, wa);
      // right wing: flap about local Z; left wing: same flap mirrored
      // through a half-turn about Y, so both tips rise together
      _bq3.copy(_bq).multiply(_bqFlap);
      _cm.compose(_cv.set(px, py, pz), _bq3, _cs.set(2.0, 2.0, 2.0));
      birdWings.setMatrixAt(i * 2, _cm);
      _bq3.copy(_bq).multiply(_bqY180).multiply(_bqFlap);
      _cm.compose(_cv.set(px, py, pz), _bq3, _cs.set(2.0, 2.0, 2.0));
      birdWings.setMatrixAt(i * 2 + 1, _cm);
    }
    birdBodies.instanceMatrix.needsUpdate = true;
    birdWings.instanceMatrix.needsUpdate = true;
    birdHeads.instanceMatrix.needsUpdate = true;
    birdTails.instanceMatrix.needsUpdate = true;
  }
  placeBirds(0);

  // ---- lights (DAY) ----
  const hemi = new THREE.HemisphereLight(0x9fd4ff, 0x3a7a3a, 0.95);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d0, 1.4); // daylight sun key light
  sun.position.set(40, 55, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -45; sun.shadow.camera.right = 45;
  sun.shadow.camera.top = 35; sun.shadow.camera.bottom = -35;
  sun.shadow.camera.far = 160;
  sun.shadow.bias = -0.0004;
  group.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd9ff, 0.4);
  fill.position.set(-30, 40, -35);
  group.add(fill);

  // ---- pitch ----
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(P.L + 6, P.W + 6),
    new THREE.MeshStandardMaterial({ map: makePitchTexture(), roughness: 0.9, metalness: 0 }),
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  group.add(pitch);
  // outer apron (dark green surround so no void around the pitch)
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(190, 130),
    new THREE.MeshLambertMaterial({ color: 0x1d4a22 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.05;
  apron.receiveShadow = true;
  group.add(apron);

  // ---- goals + nets ----
  const netTex = makeNetTexture();
  const goals = {};
  for (const [gx, key] of [[-P.L / 2, 'W'], [P.L / 2, 'E']]) {
    // Goal at gx; key is the side (W = -X, E = +X). Sides swap at half-time,
    // so the net is keyed by position, never by team.
    const gg = new THREE.Group();
    const postM = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.35 });
    for (const pz of [-P.goalW / 2, P.goalW / 2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, P.goalH, 10), postM);
      post.position.set(0, P.goalH / 2, pz);
      post.castShadow = true;
      gg.add(post);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, P.goalW + 0.12, 10), postM);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(0, P.goalH, 0);
    bar.castShadow = true;
    gg.add(bar);
    // net: back + top + two sides, alpha grid
    const netM = new THREE.MeshBasicMaterial({
      map: netTex, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false,
    });
    const dir = gx > 0 ? 1 : -1; // net extends outward
    const back = new THREE.Mesh(new THREE.PlaneGeometry(P.goalW, P.goalH), netM);
    back.position.set(dir * 1.1, P.goalH / 2, 0);
    back.rotation.y = dir > 0 ? 0 : Math.PI;
    gg.add(back);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(1.1, P.goalW), netM);
    top.rotation.x = -Math.PI / 2;
    top.rotation.z = Math.PI / 2;
    top.position.set(dir * 0.55, P.goalH, 0);
    gg.add(top);
    for (const pz of [-P.goalW / 2, P.goalW / 2]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(1.1, P.goalH), netM);
      side.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      side.position.set(dir * 0.55, P.goalH / 2, pz);
      gg.add(side);
    }
    gg.position.set(gx, 0, 0);
    group.add(gg);
    goals[key] = { group: gg, netBack: back, wobble: 0 };
  }

  // ---- stands: two tiers, four sides (see buildStands contract above) ----
  buildStands(group);

  // ---- floodlight towers (4 corners) ----
  const towerM = new THREE.MeshLambertMaterial({ color: 0x4a4e57 });
  for (const [tx, tz] of [[-46, -32], [46, -32], [-46, 32], [46, 32]]) {
    const tower = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 22, 8), towerM);
    pole.position.y = 11;
    pole.castShadow = true;
    tower.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 0.6), new THREE.MeshStandardMaterial({ color: 0x22242c, roughness: 0.6 }));
    head.position.y = 22.4;
    head.lookAt(0, 0, 0);
    tower.add(head);
    // lamp panels (emissive)
    const lampM = new THREE.MeshBasicMaterial({ color: 0xfff2cf });
    for (let r = 0; r < 2; r++) {
      for (let cix = 0; cix < 4; cix++) {
        const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.8), lampM);
        lamp.position.set(-1.65 + cix * 1.1, 22.4 + (r ? 0.55 : -0.55), 0.32);
        lamp.lookAt(0, 0, 0);
        tower.add(lamp);
      }
    }
    // volumetric cone toward the pitch — near-invisible by day (the
    // towers stay as a stadium feature; the sun is the light now)
    const coneLen = Math.hypot(tx, tz) + 8;
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(11, coneLen, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.015, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    cone.position.set(-tx * 0.32, 11, -tz * 0.32);
    cone.lookAt(0, 0, 0);
    cone.rotateX(-Math.PI / 2);
    cone.translateY(coneLen / 2 - 4);
    tower.add(cone);
    tower.position.set(tx, 0, tz);
    group.add(tower);
  }

  // ---- ad boards (2 sponsors, big readable text) ----
  const boards = [
    { tex: textBoardTexture('NOVA COLA', '#b01e24', '#ffe9c9', '#ffd166'), label: 'NOVA COLA' },
    { tex: textBoardTexture('PRISM TV', '#14264d', '#ffffff', '#ff5a3c'), label: 'PRISM TV' },
  ];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const b = boards[i % 2];
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(11, 0.95, 0.12),
        new THREE.MeshStandardMaterial({ map: b.tex, roughness: 0.7 }),
      );
      board.position.set(-P.L / 2 + 6 + i * 11.4, 0.5, side * (P.W / 2 + 1.4));
      if (side < 0) board.rotation.y = Math.PI;
      board.castShadow = true;
      group.add(board);
    }
  }

  // ---- touchline dressing (v5): subs bench (red seats), camera tripod,
  // and a big 3D "GOAL" board behind the east goal ----
  const benchM = new THREE.MeshLambertMaterial({ color: 0xc8102e });
  const benchFrameM = new THREE.MeshLambertMaterial({ color: 0x22242c });
  for (const bz of [-1, 1]) {
    const bench = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(9, 0.25, 1.1), benchFrameM);
    base.position.y = 0.45;
    bench.add(base);
    for (let i = 0; i < 5; i++) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.9), benchM);
      seat.position.set(-3.4 + i * 1.7, 0.62, 0);
      bench.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 0.1), benchM);
      back.position.set(-3.4 + i * 1.7, 1.05, -0.45);
      bench.add(back);
    }
    const roofB = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.12, 1.6), benchFrameM);
    roofB.position.y = 1.9;
    bench.add(roofB);
    for (const px of [-4.4, 4.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.9, 0.12), benchFrameM);
      post.position.set(px, 0.95, -0.5);
      bench.add(post);
    }
    bench.position.set(-8, 0, bz * (P.W / 2 + 3.4));
    group.add(bench);
    // camera tripod next to each bench
    const tripod = new THREE.Group();
    const legM = new THREE.MeshLambertMaterial({ color: 0x14141a });
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 6), legM);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.32, 0.8, Math.sin(a) * 0.32);
      leg.rotation.z = Math.cos(a) * 0.35;
      leg.rotation.x = -Math.sin(a) * 0.35;
      tripod.add(leg);
    }
    const cam = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.4),
      new THREE.MeshStandardMaterial({ color: 0x1b1b22, roughness: 0.4 }));
    cam.position.y = 1.75;
    tripod.add(cam);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.3, 10),
      new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.2 }));
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 1.75, 0.32);
    tripod.add(lens);
    tripod.position.set(2, 0, bz * (P.W / 2 + 3.4));
    tripod.rotation.y = bz > 0 ? Math.PI : 0;
    group.add(tripod);
  }
  // Big 3D GOAL board behind the east (+X) goal, facing the pitch.
  const goalBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 2.6, 9),
    new THREE.MeshStandardMaterial({ map: textBoardTexture('GOAL', '#14264d', '#ffd166', '#ff5a3c'), roughness: 0.7 }),
  );
  goalBoard.position.set(P.L / 2 + 4.2, 2.2, 0);
  goalBoard.castShadow = true;
  group.add(goalBoard);

  // ---- banners on the fences (one per team, rebuilt by setTeams) ----
  const bannerTex = (text, bg, fg) => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    for (let x = 0; x < 512; x += 32) g.fillRect(x, 0, 16, 96);
    g.fillStyle = fg;
    g.font = '900 52px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 50);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    return t;
  };
  const hexCss = (hex) => '#' + hex.toString(16).padStart(6, '0');
  // Light jerseys (Ivory Peak) get dark text, dark jerseys get white text.
  const bannerFg = (hex) => {
    const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#14264d' : '#ffffff';
  };
  const bannerMeshes = {};
  function paintBanner(slot, teamKey, z) {
    const team = TEAMS[teamKey];
    const tex = bannerTex(team.name.toUpperCase() + '!', hexCss(team.jersey), bannerFg(team.jersey));
    if (bannerMeshes[slot]) {
      bannerMeshes[slot].material.map.dispose();
      bannerMeshes[slot].material.map = tex;
      bannerMeshes[slot].material.needsUpdate = true;
      return;
    }
    const ban = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 2.4),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, side: THREE.DoubleSide }),
    );
    ban.position.set(0, 1.6, z);
    // Face the pitch: the plane's front (+z) already looks at the pitch
    // from the north fence (z < 0); the south fence (z > 0) needs a half
    // turn. The old code had this backwards, so both banners showed their
    // mirrored back face to the pitch (QC REV1 finding 4).
    if (z > 0) ban.rotation.y = Math.PI;
    group.add(ban);
    bannerMeshes[slot] = ban;
  }
  paintBanner('home', 'CRV', -(P.W / 2 + 2.6));
  paintBanner('away', 'AZC', P.W / 2 + 2.6);

  // ---- crowd: instanced seated people (torso + head + legs) ----
  const spots = [];
  function longSide(zSign, side) {
    for (let r = 0; r < 8; r++) {
      const z = zSign * (P.W / 2 + 3.4 + r * 1.05);
      // Feet rest on the step top at this distance from the pitch edge.
      const y = standTopY(3.4 + r * 1.05) + 0.29;
      const n = Math.floor((P.L + 14) / 0.78);
      for (let i = 0; i < n; i++) {
        const x = -(P.L + 14) / 2 + (i + 0.5) * 0.78 + rand(-0.14, 0.14);
        spots.push({ x, y, z: z + rand(-0.12, 0.12), side, phase: rand(0, Math.PI * 2), facing: zSign > 0 ? Math.PI : 0 });
      }
    }
  }
  function shortSide(xSign, side) {
    for (let r = 0; r < 5; r++) {
      const x = xSign * (P.L / 2 + 3.4 + r * 1.05);
      const y = standTopY(3.4 + r * 1.05) + 0.29;
      const n = Math.floor((P.W + 8) / 0.78);
      for (let i = 0; i < n; i++) {
        const z = -(P.W + 8) / 2 + (i + 0.5) * 0.78 + rand(-0.14, 0.14);
        spots.push({ x: x + rand(-0.12, 0.12), y, z, side, phase: rand(0, Math.PI * 2), facing: xSign > 0 ? -Math.PI / 2 : Math.PI / 2 });
      }
    }
  }
  longSide(-1, 'HOME'); // north stand = home supporters
  longSide(1, 'AWAY');  // south stand = away supporters
  shortSide(-1, 'MIX');
  shortSide(1, 'MIX');

  const N = spots.length;
  // Three instanced meshes, one per body part. Local +z faces the pitch
  // (spots carry facing), so the legs box extends toward the pitch.
  // Seated figure, ~0.9 m tall above the step: legs box 0.36 x 0.13 x
  // 0.44 centred 0.17 up / 0.18 forward; torso box 0.42 x 0.48 x 0.24
  // centred 0.40 up; head sphere r 0.135 centred 0.75 up. Back-row head
  // tops out ~7.37 m, just under the roof underside (7.475 m).
  const torsoIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.48, 0.24), new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
  const headIM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.135, 10, 8), new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
  const legsIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.13, 0.44), new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
  for (const im of [torsoIM, headIM, legsIM]) im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  function shirtFor(side) {
    const r = Math.random();
    if (side === 'HOME') return r < 0.55 ? pick(CROWD_HOME_SHIRTS) : pick(CROWD_NEUTRAL_SHIRTS);
    if (side === 'AWAY') return r < 0.55 ? pick(CROWD_AWAY_SHIRTS) : pick(CROWD_NEUTRAL_SHIRTS);
    return r < 0.3 ? pick(CROWD_HOME_SHIRTS) : r < 0.6 ? pick(CROWD_AWAY_SHIRTS) : pick(CROWD_NEUTRAL_SHIRTS);
  }
  function paintCrowd(/* homeKey, awayKey — kept for the setTeams API; the
    crowd palette is fixed per stand side, not per club */) {
    for (let i = 0; i < N; i++) {
      torsoIM.setColorAt(i, col.setHex(shirtFor(spots[i].side)));
    }
    torsoIM.instanceColor.needsUpdate = true;
  }
  // Per-instance transform: one base rotation/scale per spectator, part
  // offsets applied in local space (forward = local +z, facing the pitch).
  for (let i = 0; i < N; i++) {
    const s = spots[i];
    const jit = rand(-0.06, 0.06); // slight facing jitter, natural crowd
    dummy.rotation.set(0, s.facing + jit, 0);
    dummy.scale.setScalar(0.92 + Math.random() * 0.16); // 0.92–1.08 variety
    // torso: centred on the spot
    dummy.position.set(s.x, s.y + 0.40, s.z);
    dummy.updateMatrix();
    torsoIM.setMatrixAt(i, dummy.matrix);
    // head: same x/z, 0.75 up
    dummy.position.set(s.x, s.y + 0.75, s.z);
    dummy.updateMatrix();
    headIM.setMatrixAt(i, dummy.matrix);
    // legs: 0.17 up, 0.18 forward (local +z -> toward the pitch)
    dummy.position.set(s.x + Math.sin(s.facing + jit) * 0.18, s.y + 0.17, s.z + Math.cos(s.facing + jit) * 0.18);
    dummy.updateMatrix();
    legsIM.setMatrixAt(i, dummy.matrix);
    // head colour: skin tone, or hair colour for ~30% (reads as hair
    // from behind / above at stand distance)
    headIM.setColorAt(i, col.setHex(Math.random() < 0.7 ? pick(CROWD_SKINS) : pick(CROWD_HAIRS)));
    legsIM.setColorAt(i, col.setHex(pick(CROWD_TROUSERS)));
  }
  headIM.instanceColor.needsUpdate = true;
  legsIM.instanceColor.needsUpdate = true;
  paintCrowd();
  group.add(torsoIM);
  group.add(headIM);
  group.add(legsIM);

  let crowdMode = 'idle'; // idle | cheerHome | cheerAway | wave
  let waveT = 0;
  let frame = 0;

  // v5: the seated crowd is a static backdrop — NO per-spectator animation
  // (no cheering/standing/waving individuals). The matrices are set once
  // at build time; crowd mode is still tracked for the HUD/test hooks.
  function updateCrowd(/* dt, t */) { /* static */ }

  function update(dt, t) {
    updateCrowd(dt, t);
    placeClouds(t); // slow +X drift, wrapped (36 matrix composes/frame)
    placeBirds(t);  // 7 circling birds: body+2 wings+head+tail (35 composes/frame)
    // net wobble decay
    for (const k of Object.keys(goals)) {
      const gg = goals[k];
      if (gg.wobble > 0.001) {
        gg.wobble *= Math.pow(0.02, dt);
        gg.netBack.scale.set(1 + Math.sin(t * 22) * gg.wobble * 0.25, 1, 1);
      } else {
        gg.netBack.scale.set(1, 1, 1);
      }
    }
  }

  return {
    group,
    goals,
    crowdCount: N,
    /** Repaint the stands for a new fixture: supporter blocks + fence
     *  banners follow the two clubs' jersey colours and names. */
    setTeams(homeKey, awayKey) {
      paintCrowd(homeKey, awayKey);
      paintBanner('home', homeKey, -(P.W / 2 + 2.6));
      paintBanner('away', awayKey, P.W / 2 + 2.6);
    },
    setCrowdMode(m) { crowdMode = m; if (m === 'wave') waveT = 0; },
    getCrowdMode() { return crowdMode; },
    wobbleNet(key) { goals[key].wobble = 1; },
    update,
  };
}
