// Dino Dash — 3D renderer (three.js).
// Full-resolution, antialiased 3D with soft shadows. Game units map 1:1 to scene units:
// x runs along the track, y is up, and each racer gets their own lane in z. The camera
// follows your dino, so the perspective shifts as it runs, jumps and ducks.
//
// Obstacles are shared by the whole pack: a cactus is one saguaro asleep across every
// lane (with an arm in each lane to jump over), and a bird is one giant dragon flying
// head-first at the pack, its wings spread across every lane at that height.
import * as T from '/vendor/three-bundle.js';
import { makeThemes } from '/js/themes3d.js';

const C = window.DinoCore;

const laneGap = (lanes) => (lanes <= 4 ? 40 : lanes <= 6 ? 32 : 26); // gap between racing lanes (z)
const DINO_LEN = 62;          // every model is fitted into this box, so all avatars match the hitboxes
const DINO_H = 54;
const AIR_TIME = (2 * C.JUMP_V) / C.GRAVITY;
const MAX_DPR = 2;
const hash = (n) => { n = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
const col = (hex) => new T.Color(hex);
const dpr = () => Math.min(window.devicePixelRatio || 1, MAX_DPR);
// A racer's entry in the live standings: crashed out ✕, finished 🏁, knocked down 💫.
const standing = (p) => (!p.alive ? '✕ ' : p.finishTick >= 0 ? '🏁 ' : p.stunned ? '💫 ' : '') + p.score;

function makeRenderer(canvas, alpha = false) {
  const r = new T.WebGLRenderer({ canvas, antialias: true, alpha, preserveDrawingBuffer: alpha, powerPreference: 'high-performance' });
  r.toneMapping = T.NeutralToneMapping; // keeps the avatar colors saturated
  r.toneMappingExposure = 1.0;
  r.shadowMap.enabled = !alpha;
  r.shadowMap.type = T.PCFShadowMap;
  if (alpha) r.setClearColor(0x000000, 0);
  return r;
}

// ---------------------------------------------------------------- materials & geometry
const std = (hex, o = {}) => new T.MeshStandardMaterial({ color: hex, roughness: 0.75, metalness: 0, ...o });
const MAT = {
  cactus: std('#3f9e4d', { roughness: 0.55 }),
  cactusTip: std('#5cbf62', { roughness: 0.55 }),
  spine: std('#f6efd6', { roughness: 0.5 }),
  flower: std('#f27ca3', { roughness: 0.5 }),
  face: std('#173d1e', { roughness: 0.4 }),
  blush: std('#f59aa8', { roughness: 0.6 }),
  cap: std('#3f6fd8', { roughness: 0.7 }),
  capTrim: std('#fff8ec', { roughness: 0.9 }),
  pillow: std('#f4f1ff', { roughness: 0.95 }),
  dirt: std('#9c6b3f', { flatShading: true, roughness: 1 }),
  dragon: std('#b8322b', { roughness: 0.5 }),
  dragonDark: std('#7d1f1b', { roughness: 0.55 }),
  dragonBelly: std('#f0c36a', { roughness: 0.6 }),
  dragonHorn: std('#f6ead0', { roughness: 0.4 }),
  wing: std('#8e2520', { roughness: 0.7, side: T.DoubleSide }),
  // Fire breath: unlit, see-through puffs; hotter (yellow) near the mouth, smoky red at the tip.
  fire: [['#fff3a0', 0.95], ['#ffb02e', 0.85], ['#ff5a1f', 0.7], ['#c8321a', 0.45]].map(([c, o]) =>
    new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })),
  dragonEye: new T.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb000', emissiveIntensity: 0.9, roughness: 0.2 }),
  eye: std('#151515', { roughness: 0.2 }),
  rock: std('#c4774f', { flatShading: true, roughness: 0.95 }),
  rock2: std('#a95f3d', { flatShading: true, roughness: 0.95 }),
  pebble: std('#a8875a', { flatShading: true, roughness: 1 }),
  post: std('#8a6a45'),
  postTop: std('#e4572e'),
};

const shadowed = (o) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); return m; };
// Obstacles build their own geometry; free it when they scroll away (materials are shared).
const disposeTree = (o) => o.traverse((m) => { if (m.geometry) m.geometry.dispose(); });

// Saguaro pleats: pinch a round profile into ribs.
function ribbed(g, ribs = 11, depth = 0.17) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const k = 1 - depth * (0.5 - 0.5 * Math.cos(ribs * Math.atan2(z, x)));
    p.setX(i, x * k);
    p.setZ(i, z * k);
  }
  g.computeVertexNormals();
  return g;
}
// An open ribbed tube along +y, centred on the origin, and a ribbed dome cap pointing +y.
const tube = (r, len) => ribbed(new T.CylinderGeometry(r, r, len, 22, Math.max(2, Math.round(len / 10)), true));
const dome = (r, squash = 0.8) => ribbed(new T.SphereGeometry(r, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2)).scale(1, squash, 1);
// Point a +y-built part along +z (d = 1) or -z (d = -1).
const alongZ = (g, d = 1) => g.rotateX(d * Math.PI / 2);

// Rows of tiny spines along the pleat ridges of a tube lying along z.
function spinesAlongZ(r, z0, z1, cx, cy, seed) {
  const parts = [];
  for (let z = z0 + 3; z < z1 - 2; z += 7) {
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2;
      if (Math.sin(a) < -0.3 || hash(seed + k * 7 + Math.round(z)) < 0.45) continue; // not underneath
      const g = new T.ConeGeometry(0.45, 2.6, 3);
      g.rotateZ(a - Math.PI / 2);
      g.translate(cx + Math.cos(a) * (r + 0.6), cy + Math.sin(a) * (r + 0.6), z);
      parts.push(g);
    }
  }
  if (!parts.length) return null;
  const g = T.mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

// The sleeping face: shut eyes, rosy cheeks and a little open "o" of a snore.
function sleepyFace(r) {
  const g = new T.Group();
  for (const side of [-1, 1]) {
    const lid = mesh(new T.TorusGeometry(r * 0.17, r * 0.045, 5, 12, Math.PI), MAT.face, side * r * 0.34, r * 0.12, 0);
    lid.rotation.z = Math.PI; // a "u" curve: eyes shut
    const cheek = mesh(new T.CircleGeometry(r * 0.12, 12), MAT.blush, side * r * 0.52, -r * 0.14, -0.1);
    g.add(lid, cheek);
  }
  g.add(mesh(new T.TorusGeometry(r * 0.07, r * 0.035, 5, 10), MAT.face, 0, -r * 0.3, 0));
  return g;
}

// A ground obstacle: a saguaro that fell asleep across the whole track. It lies with its
// head on a pillow at the front edge, wearing a nightcap; its arms stick up in the classic
// elbow shape, one per lane, so every player sees exactly what to jump. Several units
// (o.n) means several sleepy cacti side by side.
function makeSleepingCactus(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const span = (lanes - 1) * gap + 40;
  const zc = -(lanes - 1) * gap / 2;
  const front = zc + span / 2, backZ = zc - span / 2;
  const green = [], tips = [];
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2;
    const R = uw * 0.5, cy = R;
    // Trunk along z, a round crown at the front (its head) and a stump at the back.
    green.push(alongZ(tube(R, span - R)).translate(cx, cy, zc - R / 2 + 0.01));
    green.push(alongZ(dome(R, 0.85)).translate(cx, cy, front - R));
    green.push(alongZ(dome(R, 0.25), -1).translate(cx, cy, backZ));
    const dirt = mesh(new T.DodecahedronGeometry(R * 1.1, 0), MAT.dirt, cx, R * 0.35, backZ - 1);
    dirt.scale.set(1.2, 0.5, 0.7);
    g.add(dirt);
    // Arms: up from the trunk, an elbow, then along the track, ending in a rounded tip.
    const a = Math.max(3.2, R * 0.58);
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 4;
      if (zl > front - R * 2.2) continue; // the head is there; it's tall enough on its own
      const d = (l + i) % 2 ? 1 : -1;
      const top = h - a;
      const L = Math.min(gap * 0.38, 13);
      green.push(tube(a, top - cy).translate(cx, (cy + top) / 2, zl));
      green.push(new T.SphereGeometry(a, 22, 10).translate(cx, top, zl));
      green.push(alongZ(tube(a, L), d).translate(cx, top, zl + d * L / 2));
      tips.push(alongZ(dome(a, 0.9), d).translate(cx, top, zl + d * L));
      if (hash(o.v * 3 + l + i) > 0.6) g.add(mesh(new T.SphereGeometry(a * 0.55, 10, 8), MAT.flower, cx, top + a * 0.85, zl + d * L * 0.9));
    }
    const sp = spinesAlongZ(R, backZ + 2, front - R, cx, cy, o.v + i * 31);
    if (sp) g.add(new T.Mesh(sp, MAT.spine));
    // Face on the crown, a pillow under it and a floppy nightcap on top.
    const face = sleepyFace(R);
    face.position.set(cx, cy, front - R + R * 0.86);
    g.add(face);
    const pillow = mesh(new T.SphereGeometry(1, 18, 10), MAT.pillow, cx, R * 0.32, front - R * 0.9);
    pillow.scale.set(R * 1.7, R * 0.42, R * 1.25);
    g.add(pillow);
    const cap = new T.Group();
    cap.position.set(cx, cy + R * 0.8, front - R * 1.15);
    cap.rotation.set(-0.5, 0, (hash(o.v + i) - 0.5) * 0.6);
    const cone = mesh(new T.ConeGeometry(R * 0.72, R * 2.1, 16), MAT.cap, 0, R * 1.05, 0);
    const brim = mesh(new T.TorusGeometry(R * 0.72, R * 0.16, 8, 20), MAT.capTrim);
    brim.rotation.x = Math.PI / 2;
    const pom = mesh(new T.SphereGeometry(R * 0.26, 12, 10), MAT.capTrim, 0, R * 2.15, 0);
    cap.add(cone, brim, pom);
    g.add(cap);
  }
  g.add(new T.Mesh(T.mergeGeometries(green), MAT.cactus));
  if (tips.length) g.add(new T.Mesh(T.mergeGeometries(tips), MAT.cactusTip));
  for (const p of green.concat(tips)) p.dispose();
  g.userData.faceZ = front;
  return shadowed(g);
}

// A "bird" obstacle: one giant dragon flying head-first at the pack along the track, at the
// obstacle's height. Its body fills the hitbox and its wings spread across every lane, so
// everybody jumps or ducks the same dragon.
function wingPiece(len, side, inner) {
  // Chord runs along x (leading edge toward -x, the way it flies), span along z.
  const z = (t) => side * len * t;
  const v = inner
    ? [[2, 0, 0], [40, 0, 0], [6, 1.5, z(1)], [36, 0, z(1)], [44, 0, z(0.55)]]
    : [[6, 0, 0], [36, 0, 0], [22, 2, z(1)], [34, 0, z(0.6)], [30, 0, z(0.3)]];
  const tris = inner ? [[0, 2, 1], [1, 2, 4], [2, 3, 4]] : [[0, 2, 4], [4, 2, 3], [0, 4, 1]];
  const pos = new Float32Array(tris.length * 9);
  tris.forEach((t, i) => t.forEach((k, j) => pos.set(v[k], i * 9 + j * 3)));
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return { g, v };
}
function bone(a, b, r) {
  const va = new T.Vector3(...a), vb = new T.Vector3(...b);
  const len = va.distanceTo(vb);
  const geo = new T.CylinderGeometry(r * 0.6, r, len, 6);
  geo.translate(0, len / 2, 0);
  const m = new T.Mesh(geo, MAT.dragonDark);
  m.position.copy(va);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), vb.sub(va).normalize());
  return m;
}

function makeDragon(o, lanes, gap) {
  const g = new T.Group();
  const trackSpan = (lanes - 1) * gap + 40;
  const zc = -(lanes - 1) * gap / 2;
  const half = Math.max(trackSpan / 2 + 14, 72); // each wing reaches past the outer lane
  const cy = o.h / 2 - 1;
  // Body: head at the front (-x), tapering to a short tail behind.
  const segs = [];
  const N = 14, x0 = 12, len = o.w + 34;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const r = 10 * (1 - 0.82 * Math.pow(t, 1.1)) + 0.8;
    const seg = new T.Group();
    seg.position.set(x0 + t * len, cy, zc);
    const body = mesh(new T.SphereGeometry(r, 16, 12), MAT.dragon);
    body.scale.set(1.3, 0.95, 1.2);
    const belly = mesh(new T.SphereGeometry(r * 0.8, 14, 10), MAT.dragonBelly, 0, -r * 0.32, 0);
    belly.scale.set(1.3, 0.7, 1.15);
    seg.add(body, belly);
    if (i % 2 === 0 && i < N - 1) {
      const spike = mesh(new T.ConeGeometry(r * 0.32, r * 0.95, 6), MAT.dragonHorn, 0, r * 0.95 + r * 0.3, 0);
      spike.rotation.z = -0.35; // swept back
      seg.add(spike);
    }
    segs.push({ seg, t });
    g.add(seg);
  }
  const spade = mesh(new T.ConeGeometry(6, 14, 4), MAT.dragonDark, 6, 0, 0);
  spade.rotation.z = -Math.PI / 2;
  spade.scale.set(1, 0.35, 1.6);
  segs[N - 1].seg.add(spade);
  // Head: built facing +z, then turned to face -x, straight at the dinos.
  const head = new T.Group();
  head.position.set(x0 - 8, cy + 4, zc);
  head.rotation.y = -Math.PI / 2;
  const skull = mesh(new T.SphereGeometry(11, 18, 14), MAT.dragon);
  skull.scale.set(1.15, 1, 1.15);
  const snout = mesh(new T.CapsuleGeometry(6.5, 10, 6, 14), MAT.dragon, 0, -2, 12);
  snout.rotation.x = Math.PI / 2;
  snout.scale.set(1.2, 1, 0.9);
  const jaw = mesh(new T.CapsuleGeometry(5, 9, 6, 12), MAT.dragonBelly, 0, -6.5, 10);
  jaw.rotation.x = Math.PI / 2 + 0.15;
  head.add(skull, snout, jaw);
  for (const side of [-1, 1]) {
    const eye = mesh(new T.SphereGeometry(2.6, 12, 10), MAT.dragonEye, side * 6.5, 4, 7.5);
    const pupil = mesh(new T.BoxGeometry(0.7, 3.4, 0.6), MAT.eye, side * 6.6, 4, 10);
    const horn = mesh(new T.ConeGeometry(2.4, 14, 8), MAT.dragonHorn, side * 6, 11, -6);
    horn.rotation.set(-0.9, 0, side * -0.35);
    const nostril = mesh(new T.SphereGeometry(0.9, 8, 6), MAT.eye, side * 2.5, 1, 21.5);
    const fang = mesh(new T.ConeGeometry(0.9, 3.5, 6), MAT.dragonHorn, side * 3.5, -5.5, 18);
    fang.rotation.x = Math.PI;
    head.add(eye, pupil, horn, nostril, fang);
  }
  g.add(head);
  // Wings across the lanes: an inner panel on the shoulder, an outer one hinged at its tip.
  const wings = [];
  const innerLen = half * 0.5, outerLen = half * 0.5;
  for (const side of [-1, 1]) {
    const inner = new T.Group();
    inner.position.set(0, cy + 2, zc + side * 6);
    const iw = wingPiece(innerLen, side, true);
    inner.add(new T.Mesh(iw.g, MAT.wing), bone(iw.v[0], iw.v[2], 2.4));
    const outer = new T.Group();
    outer.position.set(0, iw.v[2][1], side * innerLen);
    const ow = wingPiece(outerLen, side, false);
    outer.add(new T.Mesh(ow.g, MAT.wing), bone(ow.v[0], ow.v[2], 1.8), bone(ow.v[0], ow.v[3], 1.2), bone(ow.v[0], ow.v[4], 1.2));
    inner.add(outer);
    inner.userData = { side, outer };
    wings.push(inner);
    g.add(inner);
  }
  // Legs tucked back under the belly
  for (const x of [18, 32]) {
    for (const side of [-1, 1]) {
      const leg = mesh(new T.CapsuleGeometry(2.6, 7, 4, 8), MAT.dragonDark, x, cy - 8, zc + side * 7);
      leg.rotation.z = -1.1;
      g.add(leg);
    }
  }
  // Fire breath out of the mouth, toward the dinos. Added after shadowed() so it casts none.
  const fire = new T.Group();
  fire.position.set(x0 - 34, cy + 1, zc);
  const puffGeo = new T.IcosahedronGeometry(6.5, 1);
  const puffs = [];
  for (let i = 0; i < FIRE_PUFFS; i++) {
    const m = new T.Mesh(puffGeo, MAT.fire[0]);
    m.userData.k = i / FIRE_PUFFS;
    m.userData.wob = hash(o.id * 31 + i) * 6.28;
    puffs.push(m);
    fire.add(m);
  }
  g.userData.dragon = { segs, wings, head, jaw, cy, fire, puffs };
  const out = shadowed(g);
  g.add(fire);
  return out;
}

const FIRE_PUFFS = 26;
const FIRE_LEN = 110;

// sx: the dragon's x relative to your dino's distance. Breath comes in bursts and dies down
// as it closes in, so the (harmless) flames never wash over a dino.
function animateDragon(d, now, id, sx) {
  const ph = now / 1000 + id * 0.37;
  const cyc = (ph * 0.55 + hash(id) ) % 1;
  let breath = cyc < 0.5 ? Math.sin(Math.PI * cyc / 0.5) : 0;
  breath = Math.min(1, breath * 1.6) * Math.max(0, Math.min(1, (sx - 340) / 160));
  d.jaw.rotation.x = Math.PI / 2 + 0.15 + breath * 0.45;
  d.fire.visible = breath > 0.02;
  if (d.fire.visible) {
    for (const m of d.puffs) {
      const t = (m.userData.k + now / 380) % 1; // each puff streams out from the mouth
      if (t > breath) { m.visible = false; continue; }
      m.visible = true;
      const w = m.userData.wob + now / 90;
      m.position.set(-t * FIRE_LEN, Math.sin(w) * t * 9 + t * t * 14, Math.cos(w * 1.3) * t * 11);
      m.scale.setScalar((0.45 + t * 1.9) * (0.8 + 0.2 * Math.sin(w * 2)));
      m.rotation.set(w, w * 0.7, 0);
      m.material = MAT.fire[Math.min(3, Math.floor(t * 4))];
    }
  }
  for (const { seg, t } of d.segs) {
    seg.position.y = d.cy + Math.sin(ph * 4 - t * 5) * t * 4; // the tail swishes, the chest stays in the hitbox
  }
  d.head.position.y = d.cy + 4 + Math.sin(ph * 4 + 0.6) * 1.2;
  // Shallow wingbeats, so the wings stay near the hitbox height in every lane.
  const flap = Math.sin(ph * 5.2), tip = Math.sin(ph * 5.2 - 0.8);
  for (const w of d.wings) {
    w.rotation.x = -w.userData.side * flap * 0.1;
    w.userData.outer.rotation.x = -w.userData.side * tip * 0.16;
  }
}

// Background scenery: smooth low-poly rocks, a few upright cacti and puffy clouds.
function mesaGroup(v) {
  const g = new T.Group();
  const w = 120 + hash(v + 1) * 160, h = 60 + hash(v + 2) * 140, d = 70 + hash(v + 3) * 80;
  const layers = 2 + Math.floor(hash(v + 4) * 3);
  for (let i = 0; i < layers; i++) {
    const f = 1 - i * 0.2, lh = h / layers;
    const m = mesh(new T.CylinderGeometry(w * f * 0.42, w * f * 0.5, lh, 7), i % 2 ? MAT.rock2 : MAT.rock, (hash(v + i * 9) - 0.5) * 18, lh * (i + 0.5), 0);
    m.scale.z = d / w;
    m.rotation.y = hash(v + i) * 3;
    g.add(m);
  }
  return g;
}

function uprightCactus(v) {
  const g = new T.Group();
  const h = 30 + hash(v) * 40, r = 5 + hash(v + 1) * 3;
  g.add(mesh(new T.CapsuleGeometry(r, h - r * 2, 5, 10), MAT.cactus, 0, h / 2, 0));
  for (const side of [-1, 1]) {
    if (hash(v + side * 7) < 0.3) continue;
    const ay = h * (0.35 + hash(v + side) * 0.3), al = 8 + hash(v + side * 3) * 8;
    const arm = mesh(new T.CapsuleGeometry(r * 0.6, al, 4, 8), MAT.cactus, side * (r + 4), ay + al / 2, 0);
    const elbow = mesh(new T.CapsuleGeometry(r * 0.6, 4, 4, 8), MAT.cactus, side * (r + 1), ay, 0);
    elbow.rotation.z = Math.PI / 2;
    g.add(arm, elbow);
  }
  return shadowed(g);
}

const cloudMat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, fog: false, transparent: true, opacity: 0.95 });
function cloud(v) {
  const g = new T.Group();
  const n = 3 + Math.floor(hash(v) * 3);
  for (let i = 0; i < n; i++) {
    const r = 14 + hash(v + i) * 14;
    g.add(mesh(new T.IcosahedronGeometry(r, 1), cloudMat, (i - n / 2) * 20, hash(v + i * 3) * 10, hash(v + i * 5) * 10));
  }
  return g;
}

// ---------------------------------------------------------------- avatars
const loader = new T.GLTFLoader();
const models = new Map();          // model name -> { scene, clips, fit }
const avatarMats = new Map();      // avatar id -> Map(material name -> material)
let assetsReady = false;
const readyCallbacks = [];

function findClip(clips, name) {
  const re = new RegExp(`(^|[|_])${name}$`, 'i');
  return clips.find((c) => re.test(c.name)) || null;
}

// The stock clips swing head and tail a lot (a tail tip sweeps up to 40 degrees, and the
// chain adds up), and the run is sped up as the race gets faster, so it reads as twitching.
// Pull every head, neck and tail key halfway to that bone's average pose.
const CALM_BONE = /^(Head|Neck|Tail)/i;
const CALM_KEEP = 0.5; // share of the original swing that stays
function calmClip(clip) {
  const q = new T.Quaternion(), mean = new T.Quaternion();
  for (const track of clip.tracks) {
    const [bone, prop] = track.name.split('.');
    if (prop !== 'quaternion' || !CALM_BONE.test(bone)) continue;
    const v = track.values, n = v.length / 4;
    // Average the keys (flipped onto one hemisphere first), then ease each one toward it.
    let x = 0, y = 0, z = 0, w = 0;
    for (let i = 0; i < n; i++) {
      const sgn = v[i * 4] * v[0] + v[i * 4 + 1] * v[1] + v[i * 4 + 2] * v[2] + v[i * 4 + 3] * v[3] < 0 ? -1 : 1;
      x += v[i * 4] * sgn; y += v[i * 4 + 1] * sgn; z += v[i * 4 + 2] * sgn; w += v[i * 4 + 3] * sgn;
    }
    mean.set(x, y, z, w).normalize();
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4).slerp(mean, 1 - CALM_KEEP);
      q.toArray(v, i * 4);
    }
  }
  return clip;
}

async function loadModel(name) {
  const gltf = await loader.loadAsync(`/models/${name}.glb`);
  const scene = gltf.scene;
  scene.rotation.y = Math.PI / 2; // models face +z; the track runs along +x
  scene.updateMatrixWorld(true);
  const bb = new T.Box3().setFromObject(scene, true);
  const size = bb.getSize(new T.Vector3());
  const s = Math.min(DINO_LEN / size.x, DINO_H / size.y);
  const clips = {};
  for (const k of ['Run', 'Jump', 'Death', 'Idle', 'Duck', 'Walk', 'Attack', 'Wave', 'Yes']) {
    const clip = findClip(gltf.animations, k);
    clips[k.toLowerCase()] = clip && k !== 'Death' ? calmClip(clip) : clip;
  }
  models.set(name, { scene, clips, fit: { s, minX: bb.min.x, minY: bb.min.y, midZ: (bb.min.z + bb.max.z) / 2, h: size.y * s, len: size.x * s } });
}

// Recolor a model to the avatar's color while keeping its light/dark pattern.
function avatarMaterial(avatar, src) {
  let mats = avatarMats.get(avatar.id);
  if (!mats) avatarMats.set(avatar.id, (mats = new Map()));
  const key = src.name || src.uuid;
  if (mats.has(key)) return mats.get(key);
  const base = src.color ? src.color.clone() : col('#888888');
  const name = src.name || '';
  const keep = /black|eye|teeth|tongue|^red$|white/i.test(name);
  let out = base;
  if (!keep) {
    const a = col(avatar.color).getHSL({}, T.SRGBColorSpace);
    const h = base.getHSL({}, T.SRGBColorSpace);
    const lightPart = h.l > 0.42 || /light|secondary|yellow/i.test(name);
    out = new T.Color().setHSL(
      lightPart ? (a.h + 0.08) % 1 : a.h,
      lightPart ? a.s * 0.45 : Math.min(1, a.s * 0.95),
      lightPart ? 0.78 : Math.max(0.3, Math.min(0.55, a.l * 0.92)),
      T.SRGBColorSpace,
    );
  }
  const m = new T.MeshStandardMaterial({ color: out, name, roughness: /eye|black/i.test(name) ? 0.25 : 0.62, metalness: 0 });
  mats.set(key, m);
  return m;
}

// ---------------------------------------------------------------- ducking pose
// Six of the models share one rig but have no duck animation, so ducking is a pose laid
// over the run cycle: the body drops, each leg re-bends (two-bone IK) to keep its foot on
// the ground, the torso tips forward with the neck stretched low and the head up to look
// ahead, and the tail streams out straight behind. Amount k blends it in and out.
const _v1 = new T.Vector3(), _v2 = new T.Vector3(), _v3 = new T.Vector3(), _q1 = new T.Quaternion(), _q2 = new T.Quaternion();
function rotateWorld(bone, axisW, angle) {
  if (!angle) return;
  bone.parent.getWorldQuaternion(_q2);
  _q1.setFromAxisAngle(axisW, angle);
  // local' = P⁻¹ · R · P · local  (R applied in world space)
  bone.quaternion.premultiply(_q2.clone().invert().multiply(_q1).multiply(_q2));
  bone.updateMatrixWorld(true);
}
function aimWorld(bone, endW, targetW) {
  // Turn bone so the point endW (moving with it) swings toward targetW.
  bone.getWorldPosition(_v3);
  const a = _v1.copy(endW).sub(_v3), b = _v2.copy(targetW).sub(_v3);
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return;
  _q1.setFromUnitVectors(a.normalize(), b.normalize());
  bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.premultiply(_q2.clone().invert().multiply(_q1).multiply(_q2));
  bone.updateMatrixWorld(true);
}
const KNEE_R = 1.2; // world units: roughly the knee's half-thickness on the fitted models
// Two-bone IK: put the ankle of up→low at targetW, with the knee bending toward pole
// (a world direction, from the run cycle's own knee), so knees never fold into the ground.
const _h = new T.Vector3(), _k = new T.Vector3(), _a = new T.Vector3(), _u = new T.Vector3(), _w = new T.Vector3();
function twoBoneIK(l, targetW, pole) {
  l.up.getWorldPosition(_h);
  l.low.getWorldPosition(_k);
  l.low.localToWorld(_a.copy(l.ankle));
  const a = _h.distanceTo(_k), b = _k.distanceTo(_a);
  _u.copy(targetW).sub(_h);
  let d = _u.length();
  if (d < 1e-6 || a < 1e-6 || b < 1e-6) return;
  _u.divideScalar(d);
  d = Math.min(Math.max(d, Math.abs(a - b) + 1e-4), a + b - 1e-4);
  _w.copy(pole).addScaledVector(_u, -pole.dot(_u));
  if (_w.lengthSq() < 1e-8) return;
  _w.normalize();
  const cos = (a * a + d * d - b * b) / (2 * a * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const knee = _h.clone().addScaledVector(_u, a * cos).addScaledVector(_w, a * sin);
  aimWorld(l.up, _k.clone(), knee);
  aimWorld(l.low, l.low.localToWorld(_a.copy(l.ankle)).clone(), targetW);
}
// Per model: drop (fraction of standing height), lean/neck/head/tail (radians). Tuned by eye.
const DUCK_POSE = {
  trex: { drop: 0.2, lean: 0.32, neck: 0.1, head: 0.42, tail: 0.04 },
  raptor: { drop: 0.22, lean: 0.32, neck: 0.1, head: 0.42, tail: 0.04 },
  parasaurolophus: { drop: 0.24, lean: 0.28, neck: 0.1, head: 0.35, tail: 0.04 },
  triceratops: { drop: 0.22, lean: 0.04, neck: 0.06, head: 0.15, tail: 0.02 },
  stegosaurus: { drop: 0.08, lean: 0.03, neck: 0.04, head: 0.12, tail: 0.02 },
  apatosaurus: { drop: 0.2, lean: 0, neck: 0.12, head: 0.1, tail: 0 },
  default: { drop: 0.22, lean: 0.1, neck: 0.08, head: 0.15, tail: 0.02 },
};
class DuckRig {
  static make(inner, model) {
    const bones = {};
    inner.traverse((o) => { if (o.isBone) bones[o.name] = o; });
    const need = ['Body', 'Hips', 'Neck', 'Head', 'Tail1'];
    if (!need.every((n) => bones[n])) return null;
    return new DuckRig(inner, bones, model);
  }
  constructor(inner, b, model) {
    this.inner = inner;
    this.b = b;
    this.tune = DUCK_POSE[model] || DUCK_POSE.default;
    inner.updateMatrixWorld(true);
    // Every bone the pose touches is put back where the animation last left it before the
    // mixer runs, so the crouch offsets never pile up frame after frame. (Not the bind pose:
    // the mixer skips writing a bone whose keyed value hasn't changed, and a bone reset to
    // bind on those frames snaps away from the clip, which made head and tail twitch.)
    this.touched = Object.values(b).map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone() }));
    // Legs whose foot is a free IK target (parented outside the leg): keep those planted.
    this.legs = [];
    for (const side of ['Back', 'Front']) for (const lr of ['L', 'R']) {
      const up = b[`${side}UpLeg${lr}`], low = b[`${side}LowLeg${lr}`], foot = b[`${side}Foot${lr}`];
      if (!up || !low || !foot) continue;
      let p = foot.parent, inLeg = false;
      while (p) { if (p === low || p === up) inLeg = true; p = p.parent; }
      if (inLeg) continue;
      this.legs.push({ up, low, foot, ankle: low.worldToLocal(foot.getWorldPosition(new T.Vector3())) });
    }
    const rootBone = b.Body.parent;
    this.dropped = rootBone && rootBone.isBone
      ? rootBone.children.filter((c) => c.isBone && !/Foot|Pole/.test(c.name))
      : [b.Body];
  }
  reset() { for (const t of this.touched) { t.o.position.copy(t.p); t.o.quaternion.copy(t.q); } }
  // Remember the pose the mixer just produced: the next reset() returns to it.
  keep() { for (const t of this.touched) { t.p.copy(t.o.position); t.q.copy(t.o.quaternion); } }
  // Remember / return to the pose the run cycle produced this frame, to re-pose if needed.
  snapshot() { for (const t of this.touched) { (t.sp ||= new T.Vector3()).copy(t.o.position); (t.sq ||= new T.Quaternion()).copy(t.o.quaternion); } }
  restore() { for (const t of this.touched) { t.o.position.copy(t.sp); t.o.quaternion.copy(t.sq); } }
  // k: how far into the duck (0..1); height: the dino's standing height in world units.
  // lift: world units to take off the drop (so nothing sinks into the ground).
  apply(k, height, lift = 0) {
    if (k < 0.002) return;
    const t = this.tune, b = this.b, inner = this.inner;
    inner.updateMatrixWorld(true);
    const side = new T.Vector3(1, 0, 0).applyQuaternion(inner.getWorldQuaternion(new T.Quaternion())).normalize();
    // Where the run cycle puts each ankle this frame (before the body drops): keep it there.
    // And which way each knee points, so the re-bent leg folds the same way.
    const fwd = new T.Vector3(0, 0, 1).applyQuaternion(inner.getWorldQuaternion(new T.Quaternion())).normalize();
    const feet = [], poles = [];
    for (const l of this.legs) {
      const hip = l.up.getWorldPosition(new T.Vector3()), knee = l.low.getWorldPosition(new T.Vector3());
      const ankle = l.low.localToWorld(l.ankle.clone());
      feet.push(ankle);
      const axis = ankle.clone().sub(hip).normalize();
      const off = knee.sub(hip);
      const pole = off.addScaledVector(axis, -off.dot(axis));
      poles.push(pole.lengthSq() > 1e-6 ? pole.normalize() : fwd.clone());
    }
    // Drop the body, and any other chain hanging off the root (some tails do), but not the feet.
    const drop = Math.max(0, height * t.drop * k - lift);
    for (const bone of this.dropped) {
      const wp = bone.getWorldPosition(new T.Vector3());
      wp.y -= drop;
      bone.position.copy(bone.parent.worldToLocal(wp));
      bone.updateMatrixWorld(true);
    }
    // Lean in: nose down at the hips, neck stretched forward, head tipped back up to see.
    const lean = t.lean * k;
    rotateWorld(b.Hips, side, lean);
    rotateWorld(b.Neck, side, t.neck * k);
    rotateWorld(b.Head, side, -(lean + t.neck * k + t.head * k));
    rotateWorld(b.Tail1, side, -t.tail * k);
    // Re-bend each leg so its ankle stays where the run cycle put it: knees bend, feet stride.
    this.legs.forEach((l, i) => twoBoneIK(l, feet[i], poles[i]));
  }
}

class DinoActor {
  constructor(avatarId) {
    this.avatar = C.avatarOf(avatarId);
    const model = models.get(this.avatar.model);
    this.root = new T.Group();
    this.body = new T.Group();
    this.root.add(this.body);
    this.mixer = null;
    this.actions = {};
    this.state = '';
    this.height = model ? model.fit.h : 42;
    this.len = model ? model.fit.len : DINO_LEN;
    if (!model) { this.body.add(placeholderDino(this.avatar.color)); return; }
    const inner = T.cloneSkinned(model.scene);
    const { s, minX, minY, midZ } = model.fit;
    inner.scale.setScalar(s);
    inner.position.set(-minX * s, -minY * s, -midZ * s);
    inner.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.frustumCulled = false; // skinned bounds don't follow the animation
      o.material = Array.isArray(o.material) ? o.material.map((m) => avatarMaterial(this.avatar, m)) : avatarMaterial(this.avatar, o.material);
    });
    this.body.add(inner);
    this.mixer = new T.AnimationMixer(inner);
    for (const [k, clip] of Object.entries(model.clips)) if (clip) this.actions[k] = this.mixer.clipAction(clip);
    this.rig = this.actions.duck ? null : DuckRig.make(inner, this.avatar.model);
    // A sample of body, head, tail and thigh vertices, to find how low the crouch has pushed
    // the model (shins and feet are left out: IK keeps the ankles where the run put them).
    this.samples = [];
    if (this.rig) inner.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
      const step = Math.max(1, Math.floor(pos.count / 400));
      for (let i = 0; i < pos.count; i += step) {
        let best = 0, bw = -1;
        for (let c = 0; c < 4; c++) { const wgt = sw.getComponent(i, c); if (wgt > bw) { bw = wgt; best = si.getComponent(i, c); } }
        const bone = o.skeleton.bones[best];
        // Thighs count (that's where a sunk knee shows); shins and feet are pinned by IK.
        if (bone && !/LowLeg|Foot|Pole/.test(bone.name)) this.samples.push([o, i]);
      }
    });
    this.duckK = 0;
  }

  play(name, { once = false, fade = 0.12, speed = 1 } = {}) {
    const a = this.actions[name] || this.actions.run || this.actions.idle;
    if (!a) return;
    const prev = this.current;
    a.reset();
    a.setLoop(once ? T.LoopOnce : T.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.timeScale = speed;
    a.play();
    if (prev && prev !== a) prev.crossFadeTo(a, fade, false);
    this.current = a;
  }

  // p: the racer (y, duck, alive); ctx: { dt, speed, countdown, pose }
  // pose: the clip to play on the ground in place of the run (the showroom stands or dances).
  update(p, ctx) {
    const airborne = p.y > 0.5;
    let want = ctx.pose && this.actions[ctx.pose] ? ctx.pose : 'run';
    if (!p.alive || p.stunned) want = 'death';
    else if (ctx.countdown > 0) want = 'idle';
    else if (airborne) want = 'jump';
    else if (p.duck && this.actions.duck) want = 'duck';
    if (want !== this.state) {
      this.state = want;
      if (want === 'death') this.play('death', { once: true, fade: 0.08 });
      else if (want === 'jump') {
        const clip = this.actions.jump ? this.actions.jump.getClip().duration : 1;
        this.play('jump', { once: true, fade: 0.06, speed: clip / AIR_TIME });
      } else this.play(want, { fade: want === 'run' ? 0.15 : 0.1 });
    }
    if (this.current && want === 'run') this.current.timeScale = 1.1 + ((ctx.speed - C.SPEED_START) / (C.SPEED_MAX - C.SPEED_START)) * 0.9;
    // Models without a duck animation crouch with the rig pose (or, with no rig, squash).
    const ducking = p.alive && p.duck && !airborne && !this.actions.duck;
    this.duckK = damp(this.duckK, ducking ? 1 : 0, 28, ctx.dt);
    const squash = ducking && !this.rig;
    this.body.scale.y = damp(this.body.scale.y, squash ? 0.58 : 1, 30, ctx.dt);
    this.body.scale.x = damp(this.body.scale.x, squash ? 1.12 : 1, 30, ctx.dt);
    if (this.rig) this.rig.reset();
    if (this.mixer) this.mixer.update(ctx.dt);
    if (this.rig) this.rig.keep();
    if (this.rig && this.duckK > 0.002) {
      // Crouch as low as the pose allows without pushing belly, head or tail below where
      // the plain run cycle already reaches (feet stay put: the legs are re-bent by IK).
      this.rig.snapshot();
      const base = Math.min(this.lowest(), 0.5);
      let lift = 0;
      for (let pass = 0; pass < 3; pass++) {
        if (pass) this.rig.restore();
        this.rig.apply(this.duckK, this.height, lift);
        const sink = base - this.lowest();
        if (sink < 0.3) break;
        lift += sink + 0.4;
      }
    }
  }

  // Lowest sampled point of the skinned model, in world units above the actor's feet line.
  lowest() {
    this.root.updateMatrixWorld(true);
    let min = Infinity;
    for (const [mesh, i] of this.samples) {
      mesh.getVertexPosition(i, _v1).applyMatrix4(mesh.matrixWorld);
      if (_v1.y < min) min = _v1.y;
    }
    // The knee joints too: a knee folded under the ground is exactly what to avoid.
    if (this.rig) for (const l of this.rig.legs) {
      l.low.getWorldPosition(_v1);
      if (_v1.y - KNEE_R < min) min = _v1.y - KNEE_R; // the joint has thickness

    }
    return min === Infinity ? 0 : min - this.root.matrixWorld.elements[13];
  }

  dispose() { if (this.mixer) this.mixer.stopAllAction(); }
}

function placeholderDino(hex) {
  const g = new T.Group();
  const m = std(hex);
  g.add(mesh(new T.CapsuleGeometry(12, 14, 4, 10), m, 22, 24, 0), mesh(new T.SphereGeometry(10, 12, 10), m, 42, 42, 0));
  g.children[0].rotation.z = Math.PI / 2;
  return shadowed(g);
}

// ---------------------------------------------------------------- the race scene
const DAY = { sky: '#8fcdee', horizon: '#f6e3c0', ground: '#e6cb94', track: '#d9b97f', hemi: 1.15, sun: 2.6, sunCol: '#fff1d6' };
const NIGHT = { sky: '#131938', horizon: '#2c3260', ground: '#46476c', track: '#3b3c60', hemi: 0.45, sun: 0.8, sunCol: '#9fb0ff' };
const THEMES = makeThemes({ DAY, NIGHT, MAT, makeSleepingCactus, makeDragon, mesaGroup, uprightCactus, sleepyFace });

class Renderer {
  constructor(canvas, hudCanvas) {
    this.canvas = canvas;
    this.hud = hudCanvas;
    this.hctx = hudCanvas.getContext('2d');
    this.gl = makeRenderer(canvas);
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(34, 2, 5, 5000);
    this.cam = { shake: 0, fov: 34 };
    this.actors = new Map();
    this.obs = new Map();
    this.world = null;
    this.lanes = 1;
    this.gap = laneGap(1);
    this.last = performance.now();
    this.buildWorld();
    this.resize();
  }

  buildWorld() {
    const s = this.scene;
    s.fog = new T.Fog(DAY.horizon, 1100, 3200);
    s.background = col(DAY.sky);
    this.hemi = new T.HemisphereLight(DAY.sky, DAY.ground, DAY.hemi);
    this.sun = new T.DirectionalLight(DAY.sunCol, DAY.sun);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -460; sc.right = 460; sc.top = 300; sc.bottom = -300; sc.near = 10; sc.far = 1600;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.radius = 3;
    s.add(this.hemi, this.sun, this.sun.target);

    this.groundMat = std(DAY.ground, { roughness: 1 });
    this.ground = mesh(new T.PlaneGeometry(10000, 5000), this.groundMat, 1000, 0, -1500);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    s.add(this.ground);
    this.trackMat = std(DAY.track, { roughness: 1 });
    this.trackGroup = new T.Group();
    s.add(this.trackGroup);

    this.pebbles = new T.InstancedMesh(new T.DodecahedronGeometry(1.6, 0), MAT.pebble, 420);
    this.pebbles.frustumCulled = false;
    this.pebbles.receiveShadow = true;
    s.add(this.pebbles);

    this.mesas = [];
    this.decor = [];
    this.clouds = [];
    for (let i = 0; i < 12; i++) { const m = cloud(i * 7 + 1); this.clouds.push(m); s.add(m); }

    this.sunDisc = new T.Mesh(new T.CircleGeometry(48, 32), new T.MeshBasicMaterial({ color: '#ffe08a', fog: false, toneMapped: false }));
    this.moonDisc = new T.Mesh(new T.CircleGeometry(36, 32), new T.MeshBasicMaterial({ color: '#f5f0d7', fog: false, toneMapped: false }));
    s.add(this.sunDisc, this.moonDisc);
    const starPos = new Float32Array(300 * 3);
    for (let i = 0; i < 300; i++) {
      starPos[i * 3] = (hash(i * 7) - 0.5) * 8000;
      starPos[i * 3 + 1] = 250 + hash(i * 11) * 2000;
      starPos[i * 3 + 2] = -2800;
    }
    const sg = new T.BufferGeometry();
    sg.setAttribute('position', new T.BufferAttribute(starPos, 3));
    this.starMat = new T.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 });
    this.stars = new T.Points(sg, this.starMat);
    s.add(this.stars);
    this.tmp = new T.Object3D();
    this.setTheme('desert');
  }

  // Swap the scenery, markers, palette and obstacle builders for a race theme.
  setTheme(id) {
    const th = THEMES[id] || THEMES.desert;
    if (th === this.theme) return;
    this.theme = th;
    this.themeId = THEMES[id] ? id : 'desert';
    const s = this.scene;
    for (const m of this.obs.values()) { s.remove(m); disposeTree(m); }
    this.obs.clear();
    for (const m of [...this.mesas, ...this.decor]) { s.remove(m); disposeTree(m); }
    this.mesas = [];
    for (let i = 0; i < 16; i++) { const m = th.far(i % 8); this.mesas.push(m); s.add(m); }
    this.decor = [];
    for (let i = 0; i < 10; i++) { const m = th.mid(i * 13 + 5); this.decor.push(m); s.add(m); }
    if (this.posts) { s.remove(this.posts, this.postTops); this.posts.geometry.dispose(); this.postTops.geometry.dispose(); }
    const p = th.post;
    this.posts = new T.InstancedMesh(p.geo(), p.mat, 24);
    this.postTops = new T.InstancedMesh(new T.SphereGeometry(p.topR || 2.6, 10, 8).translate(p.topX || 0, p.topY, 0), p.topMat, 24);
    for (const m of [this.posts, this.postTops]) { m.frustumCulled = false; m.castShadow = true; m.count = 0; s.add(m); }
    // A strip of water behind the track (backwaters, the sea, the river), when the theme has one.
    if (this.water) { s.remove(this.water); this.water.geometry.dispose(); this.water = null; }
    if (th.water) {
      this.water = mesh(new T.PlaneGeometry(10000, th.water.far - th.water.near), new T.MeshStandardMaterial({ color: th.water.day, roughness: 0.18, metalness: 0.15 }));
      this.water.rotation.x = -Math.PI / 2;
      this.water.receiveShadow = true;
      s.add(this.water);
    }
    MAT.pebble.color.set(th.pebble);
    cloudMat.color.set(th.cloudCol);
    this.moonDisc.scale.setScalar(th.moon);
    if (this.groundMat.map) { this.groundMat.map.dispose(); this.groundMat.map = null; }
    if (th.groundTex) {
      const t = th.groundTex();
      t.repeat.set(10000 / th.groundTile, 5000 / th.groundTile);
      this.groundMat.map = t;
    }
    this.groundMat.needsUpdate = true;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width), cssH = Math.max(1, rect.height);
    const r = dpr();
    this.gl.setPixelRatio(r);
    this.gl.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / cssH;
    // Lift the picture above touch buttons floating over the bottom (the top of the sky is
    // what gets cut). project() goes through the same matrix, so the HUD tags follow.
    // The camera already keeps the pack in the lower-middle, so half the bar's height is enough.
    const inset = Math.min(this.inset || 0, cssH * 0.4) * 0.5;
    if (inset > 0) this.camera.setViewOffset(cssW, cssH, 0, inset, cssW, cssH);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    // The HUD is drawn at full device resolution, in "HUD units" of ui CSS px each.
    this.ui = cssH > 520 ? 1.5 : cssH > 360 ? 1.2 : 1;
    this.hud.width = Math.round(cssW * r);
    this.hud.height = Math.round(cssH * r);
    this.hud.style.width = cssW + 'px';
    this.hud.style.height = cssH + 'px';
    this.hudK = r * this.ui;
    this.w = cssW / this.ui;
    this.h = cssH / this.ui;
  }

  reset(view) {
    for (const a of this.actors.values()) { this.scene.remove(a.root); a.dispose(); }
    this.actors.clear();
    for (const m of this.obs.values()) { this.scene.remove(m); disposeTree(m); }
    this.obs.clear();
    this.world = view.world;
    // You race in the front lane; everyone else lines up behind.
    const ps = [...view.players].sort((a, b) => (b.me - a.me) || ((a.slot || 0) - (b.slot || 0)));
    this.lanes = Math.max(1, ps.length);
    this.gap = laneGap(this.lanes);
    ps.forEach((p, i) => {
      const a = new DinoActor(p.avatar);
      a.lane = i;
      a.root.position.z = -i * this.gap;
      this.actors.set(p.id, a);
      this.scene.add(a.root);
    });
    this.trackGroup.clear();
    this.stripGeo = this.stripGeo || new T.BoxGeometry(10000, 0.6, 28);
    for (let i = 0; i < this.lanes; i++) {
      const strip = mesh(this.stripGeo, this.trackMat, 1000, 0.3, -i * this.gap);
      strip.receiveShadow = true;
      this.trackGroup.add(strip);
    }
  }

  // view: { world, players:[{id,name,avatar,color,y,duck,alive,score,me,deathDist}], countdown, banner, subBanner, hi }
  draw(view) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (view.theme && view.theme !== this.themeId) this.setTheme(view.theme);
    if (view.world !== this.world || view.players.some((p) => !this.actors.has(p.id))) this.reset(view);
    const world = view.world;
    // The camera sits at your own distance, which runs ahead of world.dist once you've boosted.
    const W = view.dist ?? world.dist;
    const WD = view.wdist ?? world.dist; // the shared distance, this frame
    const night = view.night ?? world.night;
    const back = -(this.lanes - 1) * this.gap;

    this.paintSky(night);
    if (this.theme.update) this.theme.update(now, night);
    if (this.groundMat.map) this.groundMat.map.offset.x = (W / this.theme.groundTile) % 1;

    const me = view.players.find((p) => p.me) || view.players[0];
    for (const p of view.players) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      const boosting = p.alive && C.isBoosting(p, world.tick);
      const x = p.alive ? C.DINO_X + (WD + (p.ahead || 0) - W) : C.DINO_X - (W - (p.deathDist ?? W));
      // Blinking back in after a race crash.
      a.root.visible = !p.gone && x > -400 && x < 2200 && !(p.ghost && Math.floor(now / 90) % 2);
      a.root.position.x = x;
      a.root.position.y = p.alive ? p.y : 0;
      a.boosting = boosting;
      a.update(p, { dt, speed: world.speed * (boosting ? C.BOOST_MULT : 1), countdown: view.countdown });
    }

    // Obstacles: one shared sleeping cactus per obstacle, spanning every lane.
    const seen = new Set();
    this.zzz = [];
    for (const o of world.course.obstacles) {
      if (o.x - W > 1600) break; // a dragon ahead is never left of its base x
      const sx = C.obstacleX(o, W) - W; // one dragon for every lane: it flies at your dino
      if (sx > 1600 || sx + o.w < -500) continue;
      seen.add(o.id);
      let m = this.obs.get(o.id);
      if (!m) {
        m = o.type === 'bird' ? this.theme.flyer(o, this.lanes, this.gap) : this.theme.ground(o, this.lanes, this.gap);
        this.obs.set(o.id, m);
        this.scene.add(m);
      }
      m.position.x = sx;
      m.position.y = o.type === 'bird' ? o.y : 0;
      if (m.userData.dragon) animateDragon(m.userData.dragon, now, o.id, sx);
      else if (m.userData.animate) m.userData.animate(now, sx);
      else if (m.userData.faceZ != null && sx > -60 && sx < 1100) this.zzz.push({ x: sx + o.w / 2, y: m.userData.faceY ?? (o.large ? 24 : 16) * 1.9, z: m.userData.faceZ, id: o.id });
    }
    for (const [id, m] of this.obs) if (!seen.has(id)) { this.scene.remove(m); disposeTree(m); this.obs.delete(id); }

    this.layoutScenery(W, back);
    this.moveCamera(me, { dist: W, speed: view.speed ?? world.speed }, dt, back);
    this.gl.render(this.scene, this.camera);
    this.drawHud(view, night, me, now);
  }

  paintSky(night) {
    const s = this.scene;
    const DAY = this.theme.day, NIGHT = this.theme.night;
    s.background.set(DAY.sky).lerp(col(NIGHT.sky), night);
    s.fog.color.set(DAY.horizon).lerp(col(NIGHT.horizon), night);
    this.hemi.color.set(DAY.sky).lerp(col(NIGHT.sky).offsetHSL(0, 0, 0.25), night);
    this.hemi.groundColor.set(DAY.ground).lerp(col(NIGHT.ground), night);
    this.hemi.intensity = lerp(DAY.hemi, NIGHT.hemi, night);
    this.sun.color.set(DAY.sunCol).lerp(col(NIGHT.sunCol), night);
    this.sun.intensity = lerp(DAY.sun, NIGHT.sun, night);
    this.groundMat.color.set(DAY.ground).lerp(col(NIGHT.ground), night);
    this.trackMat.color.set(DAY.track).lerp(col(NIGHT.track), night);
    if (this.water) this.water.material.color.set(this.theme.water.day).lerp(col(this.theme.water.night), night);
    cloudMat.opacity = lerp(0.95, 0.2, night);
    this.starMat.opacity = night;
    this.sunDisc.visible = night < 0.5;
    this.moonDisc.visible = night >= 0.5;
  }

  layoutScenery(W, back) {
    const t = this.tmp;
    // Pebbles are fixed to the ground, so they scroll at full speed and sell the motion.
    let n = 0;
    const seg = 22, k0 = Math.floor((W - 400) / seg), k1 = Math.floor((W + 1600) / seg);
    for (let k = k0; k <= k1 && n < 420; k++) {
      for (let j = 0; j < 4 && n < 420; j++) {
        const r = hash(k * 13 + j * 101);
        if (r < 0.5) continue;
        t.position.set(k * seg - W + hash(k * 7 + j) * seg, 0.6, 30 - hash(k * 3 + j * 17) * (-back + (this.water ? 50 : 140)));
        t.rotation.set(r * 2, r * 3, 0);
        const sc = r > 0.93 ? 2.2 : 1;
        t.scale.set(sc, sc * 0.6, sc);
        t.updateMatrix();
        this.pebbles.setMatrixAt(n++, t.matrix);
      }
    }
    this.pebbles.count = n;
    this.pebbles.instanceMatrix.needsUpdate = true;
    // Distance posts along the front edge, every 100 points of score.
    n = 0;
    for (let k = Math.floor((W - 300) / 1000); k <= Math.floor((W + 1600) / 1000) && n < 24; k++) {
      t.position.set(k * 1000 - W, 0, 26);
      t.rotation.set(0, 0, 0); t.scale.set(1, 1, 1);
      t.updateMatrix();
      this.posts.setMatrixAt(n, t.matrix);
      this.postTops.setMatrixAt(n++, t.matrix);
    }
    this.posts.count = this.postTops.count = n;
    this.posts.instanceMatrix.needsUpdate = this.postTops.instanceMatrix.needsUpdate = true;
    // A few upright cacti well behind the track.
    const [mz0, mzD] = this.theme.midZ || [90, 380];
    if (this.water) this.water.position.set(1000, 0.25, back - (this.theme.water.near + this.theme.water.far) / 2);
    this.decor.forEach((m, i) => {
      const segD = 260, k = Math.floor((W - 600) / segD) + i;
      m.visible = hash(k * 5 + 1) > 0.4;
      m.position.set(k * segD - W + hash(k) * 120, 0, back - mz0 - hash(k * 9) * mzD);
      m.rotation.y = hash(k * 2) * 6;
    });
    // Rocks far back: real 3D parallax does the rest.
    this.mesas.forEach((m, i) => {
      const segM = 360, k = Math.floor((W - 1600) / segM) + i;
      m.visible = hash(k * 3 + 7) > 0.3;
      m.position.set(k * segM - W + hash(k * 11) * 160, 0, back - 560 - hash(k * 5) * 800);
    });
    // Clouds drift a little slower than the ground.
    this.clouds.forEach((m, i) => {
      const segC = 420, off = W * 0.6, k = Math.floor((off - 1200) / segC) + i;
      m.visible = hash(k * 7 + 3) > this.theme.clouds;
      m.position.set(k * segC - off + hash(k) * 200, 320 + hash(k * 5) * 260, back - 800 - hash(k * 13) * 600);
    });
  }

  moveCamera(me, world, dt, back) {
    const c = this.cam;
    // The camera holds still: it frames the pack and lets the dinos do the moving. (Following
    // jumps, swinging with the course or zooming with speed made the whole view swim.)
    c.fov = 34 + Math.max(0, this.lanes - 4) * 1.3; // wider for big packs
    const down = me && (!me.alive || me.stunned);
    if (down && !c.died) { c.died = true; c.shake = 1; }
    if (me && !down) c.died = false;
    c.shake = Math.max(0, c.shake - dt * 2.5);

    const depth = -back;
    let dist = 400 + depth * 0.5;
    const yaw = -0.1;                        // view slightly from behind the dinos
    const pitch = 0.27 + depth * 0.0004;
    // The framing is tuned for a 2:1 screen. On taller or narrower screens keep enough
    // track in view: widen the lens up to a point, then pull the camera back.
    let fov = c.fov;
    const cam = this.camera;
    // Portrait screens keep a shorter stretch (as if 1.2:1) so the dinos stay a decent size.
    const keep = Math.min(2, Math.max(cam.aspect, 1.2));
    if (cam.aspect < 2) {
      const need = (Math.tan(T.MathUtils.degToRad(c.fov / 2)) * keep) / cam.aspect;
      const capped = Math.min(need, Math.tan(T.MathUtils.degToRad(29)));
      fov = T.MathUtils.radToDeg(2 * Math.atan(capped));
      dist *= need / capped;
    }
    // Aim so your dino sits near the left edge whatever the screen's width.
    const halfW = dist * Math.tan(T.MathUtils.degToRad(fov / 2)) * cam.aspect;
    const focus = new T.Vector3(C.DINO_X - 45 + halfW, 48, -depth * 0.4);
    cam.position.set(
      focus.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      focus.y + Math.sin(pitch) * dist,
      focus.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    if (c.shake > 0) { cam.position.x += (Math.random() - 0.5) * 10 * c.shake; cam.position.y += (Math.random() - 0.5) * 8 * c.shake; }
    cam.fov = fov;
    cam.updateProjectionMatrix();
    cam.lookAt(focus);

    // Keep the shadow box and the sky dressing around the action.
    this.sun.position.set(focus.x - 300, 560, focus.z + 420);
    this.sun.target.position.copy(focus);
    this.sunDisc.position.set(cam.position.x + 1000, 1050, -2700);
    this.moonDisc.position.copy(this.sunDisc.position);
    this.sunDisc.lookAt(cam.position);
    this.moonDisc.lookAt(cam.position);
    this.stars.position.x = cam.position.x;
  }

  project(x, y, z) {
    const v = new T.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, behind: v.z > 1 };
  }

  drawHud(view, night, me, now) {
    const ctx = this.hctx, W = this.w, H = this.h;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.hud.width, this.hud.height);
    ctx.setTransform(this.hudK, 0, 0, this.hudK, 0, 0);
    const ink = '#fffaf0', deep = '#3a2512';
    // Chunky extruded "3D" lettering.
    const text = (s, x, y, size = 12, color = ink, align = 'left', depth = 0) => {
      ctx.font = `800 ${size}px ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'top';
      const d = depth || Math.max(1, size / 12);
      ctx.fillStyle = deep;
      for (let i = d; i > 0; i -= 0.5) ctx.fillText(s, x + i * 0.6, y + i);
      ctx.lineWidth = Math.max(2, size / 7);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = deep;
      ctx.strokeText(s, x, y);
      ctx.fillStyle = color;
      ctx.fillText(s, x, y);
    };
    const pill = (x, y, w, h, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
      ctx.fill();
    };

    // Sleeping cacti snore.
    ctx.globalAlpha = 0.85;
    for (const z of this.zzz || []) {
      const s = this.project(z.x, z.y, z.z);
      if (s.behind || s.x < 0 || s.x > W) continue;
      for (let i = 0; i < 3; i++) {
        const ph = ((now / 1400 + i / 3 + z.id * 0.17) % 1);
        ctx.globalAlpha = 0.9 * Math.sin(ph * Math.PI);
        text('z', s.x + 6 + ph * 16 + i * 2, s.y - 6 - ph * 22, 8 + ph * 7, '#e8f6ff', 'left', 1);
      }
    }
    ctx.globalAlpha = 1;

    // Name tags over each dino, front lanes first; a tag that would cover another is skipped.
    const placed = [];
    const tagged = [...view.players].sort((a, b) => (b.me - a.me) || ((this.actors.get(a.id)?.lane ?? 0) - (this.actors.get(b.id)?.lane ?? 0)));
    for (const p of tagged) {
      const a = this.actors.get(p.id);
      if (!a || !a.root.visible || p.gone) continue;
      const s = this.project(a.root.position.x + a.len * 0.6, a.root.position.y + a.height * a.body.scale.y + 4, a.root.position.z);
      if (s.behind || s.x < 0 || s.x > W) continue;
      const label = p.me ? 'YOU' : p.name.replace(/^🤖 /, '').slice(0, 10);
      ctx.font = '800 10px system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 14;
      const r = { x: s.x - tw / 2, y: s.y - 17, w: tw, h: 15 };
      if (placed.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y)) continue;
      placed.push(r);
      ctx.globalAlpha = p.alive ? 1 : 0.5;
      pill(r.x, r.y + 2, r.w, r.h, 'rgba(0,0,0,.35)');
      pill(r.x, r.y, r.w, r.h, p.me ? '#ffd23f' : p.color);
      ctx.fillStyle = p.me ? deep : '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, s.x, r.y + r.h / 2 + 0.5);
      ctx.beginPath();
      ctx.moveTo(s.x - 4, r.y + r.h); ctx.lineTo(s.x + 4, r.y + r.h); ctx.lineTo(s.x, r.y + r.h + 5);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Speed lines behind boosting dinos; edge labels for racers out of sight behind or ahead
    // of you. They stack down from the top (under the standings on the left, under the boost
    // meter on the right), clear of the touch buttons along the bottom.
    const edgeN = { left: 0, right: 0 };
    let shown = view.players.filter((p) => !p.gone).length;
    if (H < 300 && shown > 4) shown = 4;
    const edgeTop = { left: view.players.length > 1 ? 16 + 8 + shown * 15 : 16, right: 96 };
    for (const p of view.players) {
      const a = this.actors.get(p.id);
      if (!a || p.gone || !p.alive) continue;
      const s = this.project(a.root.position.x + a.len * 0.5, a.root.position.y + a.height * 0.5, a.root.position.z);
      const off = !a.root.visible || s.behind || s.x < 0 || s.x > W;
      if (off && view.players.length > 1) {
        const left = a.root.position.x < C.DINO_X;
        const label = (left ? '◀ ' : '') + p.name.replace(/^🤖 /, '').slice(0, 8) + (left ? '' : ' ▶');
        ctx.font = '800 10px system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 14;
        const y = edgeTop[left ? 'left' : 'right'] + edgeN[left ? 'left' : 'right']++ * 19;
        const x = left ? 8 : W - 8 - tw;
        ctx.globalAlpha = 0.9;
        pill(x, y, tw, 15, p.color);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, x + tw / 2, y + 8);
        ctx.globalAlpha = 1;
        continue;
      }
      if (!a.boosting || off) continue;
      ctx.fillStyle = '#ffd23f';
      for (let i = 0; i < 5; i++) {
        const len = 20 + hash(i * 7 + Math.floor(now / 60)) * 40;
        ctx.globalAlpha = 0.75 - i * 0.1;
        ctx.fillRect(s.x - a.len * 0.4 - len - ((now / 8 + i * 13) % 16), s.y - 14 + i * 7, len, 2.5);
      }
      ctx.globalAlpha = 1;
    }

    // Score
    const score = me && me.me ? me.score : view.world.score;
    const pad = (n) => String(n).padStart(5, '0');
    text(pad(score), W - 12, 10, 24, ink, 'right', 3);
    text(view.goal ? '🏁 ' + pad(view.goal) : 'HI ' + pad(Math.max(view.hi || 0, me && me.me && me.alive ? score : 0)), W - 12, 40, 11, '#ffd27a', 'right');

    // Live standings
    if (view.players.length > 1) {
      let list = view.players.filter((p) => !p.gone).sort((a, b) => (b.alive - a.alive) || (b.score - a.score));
      // Short screens: the top three plus you, so the board doesn't cover the pack.
      if (H < 300 && list.length > 4) list = list.filter((p, i) => i < 3 || p.me);
      const rowH = 15, boxW = 138, boxH = 8 + list.length * rowH;
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.beginPath(); ctx.roundRect(9, 11, boxW, boxH, 10); ctx.fill();
      ctx.fillStyle = night > 0.5 ? 'rgba(20,22,48,.78)' : 'rgba(58,37,18,.62)';
      ctx.beginPath(); ctx.roundRect(8, 8, boxW, boxH, 10); ctx.fill();
      list.forEach((p, i) => {
        const y = 12 + i * rowH;
        ctx.globalAlpha = p.alive ? 1 : 0.45;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(19, y + 6, 4.5, 0, 7); ctx.fill();
        let name = p.name.replace(/^🤖 /, '');
        if (name.length > 11) name = name.slice(0, 10) + '…';
        ctx.font = `${p.me ? 800 : 600} 11px system-ui, sans-serif`;
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillStyle = p.me ? '#ffd23f' : ink;
        ctx.fillText(name, 29, y);
        ctx.textAlign = 'right';
        ctx.fillText(standing(p), 8 + boxW - 8, y);
      });
      ctx.globalAlpha = 1;
    }

    // Boost charges under the score: a bolt per charge, a draining bar while boosting.
    const b = view.boost;
    if (b && view.countdown <= 0) {
      const y = 58;
      if (b.left > 0) {
        pill(W - 12 - 110, y, 110, 10, 'rgba(0,0,0,.35)');
        pill(W - 12 - 110, y, Math.max(10, 110 * b.left), 10, '#ff9f1c');
        text('⚡ BOOST', W - 12, y + 14, 12, '#ffd23f', 'right');
      } else {
        ctx.globalAlpha = b.charges ? 1 : 0.55;
        text(b.charges ? '⚡'.repeat(Math.min(b.charges, 5)) + (b.charges > 5 ? ' ×' + b.charges : '') : '⚡ 0', W - 12, y, 13, '#ffd23f', 'right');
        ctx.globalAlpha = 1;
        if (b.ready) text(view.hints.boost, W - 12, y + 18, 11, '#7dff8a', 'right');
        else if (b.charges && !b.night) text('Boost at night', W - 12, y + 18, 10, ink, 'right');
      }
    }

    // Countdown / banners
    if (view.countdown > 0) {
      const n = Math.ceil(view.countdown / 1000);
      text(n > 3 ? 'Ready' : String(n), W / 2, H * 0.2, 46, '#ffd23f', 'center', 5);
      text(view.hints.controls, W / 2, H * 0.2 + 58, 11, ink, 'center');
    } else if (view.countdown > -700) {
      text('GO!', W / 2, H * 0.2, 46, '#7dff8a', 'center', 5);
    }
    if (view.banner) {
      text(view.banner, W / 2, H * 0.28, 22, '#ffd23f', 'center', 3);
      if (view.subBanner) text(view.subBanner, W / 2, H * 0.28 + 30, 11, ink, 'center');
    }
  }
}

// ---------------------------------------------------------------- avatar previews
// One small offscreen renderer draws the picker thumbnails and the spinning preview.
const preview = {
  gl: null, scene: null, camera: null, actors: new Map(), thumbs: new Map(), live: null, liveId: null,
  init() {
    this.gl = makeRenderer(document.createElement('canvas'), true);
    this.scene = new T.Scene();
    this.scene.add(new T.HemisphereLight('#fff6e0', '#8a6a45', 1.6));
    const d = new T.DirectionalLight('#ffffff', 2.6);
    d.position.set(-60, 120, 140);
    this.scene.add(d);
    const rim = new T.DirectionalLight('#bfe3ff', 1.2);
    rim.position.set(80, 60, -120);
    this.scene.add(rim);
    this.camera = new T.PerspectiveCamera(30, 1, 5, 1000);
  },
  actor(id) {
    if (!this.actors.has(id)) {
      const a = new DinoActor(id);
      a.play('idle');
      this.actors.set(id, a);
    }
    return this.actors.get(id);
  },
  shot(id, angle, dt, size) {
    const a = this.actor(id);
    this.scene.add(a.root);
    a.root.position.set(-DINO_LEN / 2, 0, 0);
    if (a.mixer) a.mixer.update(dt);
    // Frame each species by its own size, so a long-tailed one isn't a speck.
    if (!a.frame) {
      a.root.updateMatrixWorld(true);
      const bb = new T.Box3().setFromObject(a.root, true);
      const s = bb.getSize(new T.Vector3());
      a.frame = { c: bb.getCenter(new T.Vector3()), r: Math.max(s.x * 0.95, s.y * 1.25, 30) * 1.9 };
    }
    const { c, r } = a.frame;
    this.camera.position.set(c.x + Math.sin(angle) * r, c.y + r * 0.3, c.z + Math.cos(angle) * r);
    this.camera.lookAt(c);
    this.gl.setPixelRatio(1);
    this.gl.setSize(size, size, false);
    this.gl.render(this.scene, this.camera);
    this.scene.remove(a.root);
    return this.gl.domElement;
  },
  makeThumbs() {
    for (const av of C.AVATARS) this.thumbs.set(av.id, this.shot(av.id, 0.75, 0.4, 192).toDataURL());
  },
};

let liveLast = 0, liveAngle = 0.75;
function tickPreview(now) {
  requestAnimationFrame(tickPreview);
  const target = preview.live;
  if (!assetsReady || !target || !target.isConnected || target.offsetParent === null) { liveLast = now; return; }
  const dt = Math.min(0.1, (now - liveLast) / 1000 || 0);
  liveLast = now;
  liveAngle += dt * 0.9;
  const size = Math.round(target.clientWidth * dpr()) || 288;
  if (target.width !== size) { target.width = size; target.height = size; }
  const src = preview.shot(preview.liveId, liveAngle, dt, size);
  const c = target.getContext('2d');
  c.clearRect(0, 0, size, size);
  c.drawImage(src, 0, 0, size, size);
}

// ---------------------------------------------------------------- the dino viewer
// A little stage for one dino: drag to turn it around, and make it jump, duck and dance.
// Jumps use the race's own physics (same height and air time), and ducking is the race pose.
const BEAT = 0.5;     // seconds per beat: the dance runs at 120 bpm
const BAR = 16;       // beats per dance routine, then it repeats
const STAGE_R = 70;
// ---------------------------------------------------------------- the dance party
// While the dino dances the stage turns into a club: the daylight dims, coloured spotlights
// sweep the floor with visible beams, a mirror ball spins behind the dino scattering
// sparkles, and confetti pops in random bursts. It all fades back to day when the dance stops.
const PARTY_COLORS = ['#ff3fa4', '#3fd8ff', '#ffe03f', '#7dff5a', '#b067ff', '#ff8a3f'];
const CONFETTI = 360;
const SPOT = 2.2; // spotlight strength at full party
const CLUB = { sky: '#120a26', fog: '#1d1238', hemi: 0.32, sun: 0.45, rim: 0.3 };
const _c1 = new T.Color(), _c2 = new T.Color(), _m4 = new T.Matrix4(), _p = new T.Vector3(), _s = new T.Vector3(), _qc = new T.Quaternion(), _e = new T.Euler();
const disco = {
  k: 0, nextBurst: 0, t: 0,
  build(s, lights) {
    this.scene = s;
    this.lights = lights;
    // Spotlights high around the stage, each with a soft visible beam.
    this.spots = PARTY_COLORS.slice(0, 4).map((hex, i) => {
      const sp = new T.SpotLight(hex, 0, 0, 0.15, 0.45, 0);
      const a = (i / 4) * Math.PI * 2 + 0.4;
      sp.position.set(Math.cos(a) * 170, 300, Math.sin(a) * 170);
      s.add(sp, sp.target);
      const beamGeo = new T.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0); // apex at the origin
      const beam = new T.Mesh(beamGeo, new T.MeshBasicMaterial({
        color: hex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false,
      }));
      beam.visible = false;
      s.add(beam);
      return { sp, beam, phase: i * 1.7, speed: 0.7 + i * 0.23 };
    });
    // The mirror ball: faceted chrome on a cord, with its own little light so it glitters.
    this.ball = new T.Group();
    const facets = new T.Mesh(new T.IcosahedronGeometry(13, 2), new T.MeshStandardMaterial({
      color: '#e6ecf5', metalness: 0.35, roughness: 0.2, flatShading: true, emissive: '#4a5068',
    }));
    const cord = mesh(new T.CylinderGeometry(0.5, 0.5, 300, 6), std('#333344'), 0, 163, 0);
    this.ball.add(facets, cord);
    this.ballLight = new T.PointLight('#ffffff', 0, 0, 0);
    this.ball.add(this.ballLight);
    this.ballFacets = facets;
    this.ball.visible = false;
    s.add(this.ball);
    // Sparkles from the mirror ball: bright dots turning slowly around the whole room.
    const n = 260, pos = new Float32Array(n * 3), cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = hash(i * 3 + 1) * 2 - 1, th = hash(i * 5 + 2) * Math.PI * 2, r = 260 + hash(i * 7) * 380;
      const sq = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(th) * sq * r; pos[i * 3 + 1] = Math.abs(u) * r * 0.7 + 10; pos[i * 3 + 2] = Math.sin(th) * sq * r;
      _c1.set(hash(i) < 0.6 ? '#ffffff' : PARTY_COLORS[i % PARTY_COLORS.length]).toArray(cols, i * 3);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(cols, 3));
    this.sparkles = new T.Points(g, new T.PointsMaterial({
      size: 4, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false,
    }));
    this.sparkles.visible = false;
    s.add(this.sparkles);
    // Confetti: one instanced mesh of little paper rectangles.
    this.conf = new T.InstancedMesh(new T.PlaneGeometry(2.6, 4.4), new T.MeshBasicMaterial({ side: T.DoubleSide }), CONFETTI);
    this.conf.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.conf.frustumCulled = false;
    this.bits = [];
    for (let i = 0; i < CONFETTI; i++) {
      this.conf.setColorAt(i, _c1.set(PARTY_COLORS[i % PARTY_COLORS.length]));
      this.bits.push({ live: false, p: new T.Vector3(), v: new T.Vector3(), r: new T.Vector3(), w: new T.Vector3(), rest: 0, life: 0 });
      this.conf.setMatrixAt(i, _m4.makeScale(0, 0, 0));
    }
    s.add(this.conf);
    this.cursor = 0;
  },

  reset() {
    this.k = 0; this.t = 0; this.nextBurst = 0.2;
    for (const b of this.bits) b.live = false;
    this.apply(0);
  },

  // A burst of confetti from a random spot above the stage (or a given one).
  burst(n = 40 + Math.floor(Math.random() * 40), at = null) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * 70;
    const o = at || _p.set(Math.cos(a) * d, 120 + Math.random() * 70, Math.sin(a) * d);
    const ox = o.x, oy = o.y, oz = o.z;
    for (let j = 0; j < n; j++) {
      const b = this.bits[this.cursor];
      this.cursor = (this.cursor + 1) % CONFETTI;
      const th = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 110;
      b.live = true; b.rest = 0; b.life = 0;
      b.p.set(ox, oy, oz);
      b.v.set(Math.cos(th) * sp, 30 + Math.random() * 90, Math.sin(th) * sp);
      b.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      b.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    }
  },

  // Blend the lighting between day (k = 0) and club (k = 1).
  apply(k) {
    const L = this.lights, s = this.scene;
    const DAY = (showroom.th || THEMES.desert).day; // the stage's theme, by day
    s.background.copy(_c1.set(DAY.sky).lerp(_c2.set(CLUB.sky), k));
    s.fog.color.copy(_c1.set(DAY.horizon).lerp(_c2.set(CLUB.fog), k));
    L.hemi.intensity = lerp(DAY.hemi, CLUB.hemi, k);
    L.sun.intensity = lerp(DAY.sun, CLUB.sun, k);
    L.rim.intensity = lerp(0.9, CLUB.rim, k);
    const on = k > 0.01;
    for (const sp of this.spots) { sp.beam.visible = on; sp.beam.material.opacity = 0.09 * k; sp.sp.intensity = SPOT * k; }
    this.ball.visible = on;
    this.ballLight.intensity = 1.5 * k;
    this.sparkles.visible = on;
    this.sparkles.material.opacity = k;
  },

  update(dt, dancing, cam, beat) {
    this.k = damp(this.k, dancing ? 1 : 0, 3, dt);
    this.t += dt;
    const k = this.k;
    this.apply(k);
    if (k > 0.01) {
      // Spotlights sweep in loops over the stage; brighter on the beat.
      const pulse = 0.75 + 0.25 * Math.pow(1 - (beat % 1), 3);
      for (const s of this.spots) {
        const a = this.t * s.speed + s.phase;
        s.sp.target.position.set(Math.cos(a) * 60 + Math.sin(a * 1.7) * 30, 0, Math.sin(a * 1.3) * 60);
        s.sp.intensity = SPOT * k * pulse;
        const from = s.sp.position, to = s.sp.target.position;
        _p.copy(to).sub(from);
        const len = _p.length();
        const rad = len * Math.tan(s.sp.angle) * 0.8;
        s.beam.position.copy(from);
        s.beam.quaternion.setFromUnitVectors(_s.set(0, -1, 0), _p.normalize());
        s.beam.scale.set(rad, len, rad);
      }
      // The ball hangs just behind the dino, as the camera sees it.
      _p.set(cam.position.x, 0, cam.position.z).normalize();
      this.ball.position.set(-_p.x * 130 + _p.z * 45, lerp(330, 62, k), -_p.z * 130 - _p.x * 45); // behind, a little to the side
      this.ballFacets.rotation.y += dt * 1.4;
      this.ballFacets.material.emissiveIntensity = 0.6 + 0.8 * pulse;
      this.sparkles.rotation.y -= dt * 0.35;
      this.sparkles.material.size = 3 + 2 * pulse;
      // Confetti pops at random moments while the dance is on.
      if (dancing) {
        this.nextBurst -= dt;
        if (this.nextBurst <= 0) { this.burst(); this.nextBurst = 0.5 + Math.random() * 1.6; }
      }
    }
    // Confetti physics: a puff outward, then flutter down; it lies on the floor a moment.
    for (let i = 0; i < CONFETTI; i++) {
      const b = this.bits[i];
      if (!b.live) continue;
      b.life += dt;
      if (b.rest > 0) {
        b.rest += dt;
        if (b.rest > 2.5) { b.live = false; this.conf.setMatrixAt(i, _m4.makeScale(0, 0, 0)); continue; }
      } else {
        b.v.y -= 160 * dt;
        const drag = Math.exp(-2.2 * dt);
        b.v.x *= drag; b.v.z *= drag;
        if (b.v.y < -45) b.v.y = -45; // paper falls slowly
        b.p.addScaledVector(b.v, dt);
        b.p.x += Math.sin(b.life * 5 + i) * 12 * dt; // flutter
        b.r.addScaledVector(b.w, dt);
        const floor = Math.hypot(b.p.x, b.p.z) < STAGE_R + 2 ? 4.3 : 0.3;
        if (b.p.y <= floor) { b.p.y = floor; b.rest = 0.001; b.r.set(-Math.PI / 2, 0, b.r.z); }
      }
      const shrink = b.rest > 1.8 ? Math.max(0, 1 - (b.rest - 1.8) / 0.7) : 1;
      _qc.setFromEuler(_e.set(b.r.x, b.r.y, b.r.z));
      this.conf.setMatrixAt(i, _m4.compose(b.p, _qc, _s.setScalar(shrink)));
    }
    this.conf.instanceMatrix.needsUpdate = true;
  },
};

const showroom = {
  gl: null, scene: null, camera: null, canvas: null, actor: null, holder: null, raf: 0,
  y: 0, vy: 0, duck: false, dancing: false, danceT: 0, amp: 0, yaw: 0.75, spinV: 0, drag: null, look: 0, last: 0,
  build() {
    this.gl = makeRenderer(document.createElement('canvas'));
    const s = (this.scene = new T.Scene());
    s.background = col(DAY.sky);
    s.fog = new T.Fog(DAY.horizon, 700, 2600);
    const hemi = new T.HemisphereLight(DAY.sky, DAY.ground, DAY.hemi);
    s.add(hemi);
    const sun = new T.DirectionalLight(DAY.sunCol, DAY.sun);
    sun.position.set(-120, 260, 160);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -140; sc.right = 140; sc.top = 220; sc.bottom = -140; sc.near = 10; sc.far = 800;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.6;
    s.add(sun, sun.target);
    const rim = new T.DirectionalLight('#bfe3ff', 0.9);
    rim.position.set(140, 90, -160);
    s.add(rim);
    disco.build(s, { hemi, sun, rim });

    const ground = (this.ground = mesh(new T.CircleGeometry(3000, 48), std(DAY.ground, { roughness: 1 })));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    const stage = (this.stage = mesh(new T.CylinderGeometry(STAGE_R, STAGE_R + 4, 4, 48), std(DAY.track, { roughness: 1 }), 0, 2, 0));
    stage.receiveShadow = true;
    const rimRing = mesh(new T.TorusGeometry(STAGE_R + 2, 2.2, 8, 64), MAT.post, 0, 4, 0);
    rimRing.rotation.x = Math.PI / 2;
    s.add(ground, stage, shadowed(rimRing));
    this.lights = { hemi, sun };
    // The theme's scenery, props and flyer live here; setTheme() swaps them.
    this.themed = new T.Group();
    s.add(this.themed);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const m = cloud(i * 7 + 1);
      m.position.set(Math.cos(a) * 1500, 380 + hash(i * 5) * 300, Math.sin(a) * 1500);
      m.lookAt(0, m.position.y, 0);
      s.add(m);
    }
    // holder: jump height and dance moves, turning about the dino's middle.
    this.holder = new T.Group();
    this.holder.position.y = 4;
    s.add(this.holder);
    this.camera = new T.PerspectiveCamera(32, 1, 5, 6000);
    this.setTheme(this.themeId || 'desert');
  },

  // Dress the stage in a race theme: its colours, a ring of its scenery, its ground obstacle
  // napping beside the stage and its flyer circling overhead.
  setTheme(id) {
    this.themeId = THEMES[id] ? id : 'desert';
    if (!this.scene) return; // built on first open, with this theme
    const th = THEMES[this.themeId];
    if (th === this.th) return;
    this.th = th;
    const g = this.themed;
    for (const c of [...g.children]) { g.remove(c); disposeTree(c); }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + hash(i) * 0.4;
      const m = th.far(i);
      const d = 900 + hash(i * 3) * 700;
      m.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
      m.lookAt(0, 0, 0);
      g.add(m);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + hash(i * 5) * 0.5;
      const m = th.mid(i * 13 + 5);
      const d = 200 + hash(i * 7) * 260;
      m.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
      g.add(m);
    }
    // Beyond the camera's orbit, so it never blocks the view of your dino.
    // Two of them, on opposite sides, so one is in view whichever way you turn.
    for (const [x, z, ry] of [[-120, -300, 0.75], [200, 250, -2.2]]) {
      const prop = th.ground({ type: 'cactus', x: 0, y: 0, w: 50, h: 48, n: 2, large: true, v: 4242 + x, id: 1 }, 1, 40);
      prop.position.set(x, 0, z);
      prop.rotation.y = ry;
      prop.scale.setScalar(1.6);
      g.add(prop);
    }
    // Water themes: the stage stands on an island in a ring of water.
    if (th.water) {
      const ring = mesh(new T.RingGeometry(130, 760, 64), new T.MeshStandardMaterial({ color: th.water.day, roughness: 0.18, metalness: 0.15 }), 0, 0.3, 0);
      ring.rotation.x = -Math.PI / 2;
      ring.receiveShadow = true;
      g.add(ring);
    }
    const fly = th.flyer({ type: 'bird', x: 0, y: 0, w: 42, h: 24, lvl: 2, id: 7 }, 1, 40);
    fly.position.set(300, 0, 0);
    fly.rotation.y = -Math.PI / 2; // nose along its path round the stage
    this.flyer = fly;
    this.orbit = new T.Group();
    this.orbit.position.y = 70;
    this.orbit.add(fly);
    g.add(this.orbit);
    // Colours, and the ground's texture where the theme has one.
    this.ground.material.color.set(th.day.ground);
    this.stage.material.color.set(th.day.track);
    if (this.ground.material.map) { this.ground.material.map.dispose(); this.ground.material.map = null; }
    if (th.groundTex) {
      const t = th.groundTex();
      t.repeat.set(6000 / th.groundTile, 6000 / th.groundTile);
      this.ground.material.map = t;
    }
    this.ground.material.needsUpdate = true;
    this.lights.hemi.color.set(th.day.sky);
    this.lights.hemi.groundColor.set(th.day.ground);
    this.lights.sun.color.set(th.day.sunCol);
    disco.apply(disco.k);
  },

  // host: an element the viewer's own canvas is put in (it fills it).
  open(host, avatarId) {
    if (!assetsReady) return false;
    if (!this.gl) this.build();
    this.close();
    const canvas = (this.canvas = this.gl.domElement);
    canvas.className = 'viewer-gl';
    host.append(canvas);
    this.actor = new DinoActor(avatarId);
    this.actor.root.position.set(-this.actor.len / 2, 0, 0);
    this.holder.add(this.actor.root);
    this.actor.update({ y: 0, duck: false, alive: true }, { dt: 0, speed: C.SPEED_START, countdown: 0, pose: 'idle' });
    Object.assign(this, { y: 0, vy: 0, duck: false, dancing: false, danceT: 0, amp: 0, yaw: 0.75, spinV: 0, look: 0 });
    disco.reset();
    this.bindDrag(canvas);
    this.last = performance.now();
    const loop = (now) => { this.raf = requestAnimationFrame(loop); this.frame(now); };
    this.raf = requestAnimationFrame(loop);
    return true;
  },

  close() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.unbind) this.unbind();
    this.unbind = null;
    if (this.actor) { this.holder.remove(this.actor.root); this.actor.dispose(); this.actor = null; }
    if (this.canvas) this.canvas.remove();
    this.canvas = null;
  },

  jump() {
    if (!this.actor || this.y > 0.5) return false;
    this.vy = C.JUMP_V;
    this.y = 0.01;
    return true;
  },
  setDuck(on) { this.duck = !!on; },
  setDance(on) {
    this.dancing = !!on;
    if (on) { this.danceT = 0; disco.burst(80); }
    return this.dancing;
  },

  bindDrag(cv) {
    const down = (e) => { this.drag = { x: e.clientX, t: performance.now() }; this.spinV = 0; cv.setPointerCapture?.(e.pointerId); };
    const move = (e) => {
      if (!this.drag) return;
      const now = performance.now(), dx = e.clientX - this.drag.x;
      this.yaw -= dx * 0.012;
      this.spinV = (-dx * 0.012) / Math.max(0.008, (now - this.drag.t) / 1000);
      this.drag = { x: e.clientX, t: now };
    };
    const up = () => { if (this.drag && performance.now() - this.drag.t > 80) this.spinV = 0; this.drag = null; };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    for (const ev of ['pointerup', 'pointercancel']) cv.addEventListener(ev, up);
    this.unbind = () => {
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      for (const ev of ['pointerup', 'pointercancel']) cv.removeEventListener(ev, up);
    };
  },

  // The dance: 8 beats of grooving (stepping, bouncing, swaying), a hop-spin, a shimmy,
  // then a flourish (a roar, or a wave and a nod from the cartoon dino).
  choreo(dt) {
    const a = this.actor;
    this.amp = damp(this.amp, this.dancing && !this.duck ? 1 : 0, 8, dt);
    if (this.dancing) this.danceT += dt;
    const beat = this.danceT / BEAT, b = Math.floor(beat) % BAR, f = beat % 1;
    // The hop-spin gets a big shower of confetti from right above.
    if (this.dancing && b === 8 && this.lastB !== 8) disco.burst(110, _p.set(0, 170, 0));
    this.lastB = b;
    const m = { bounce: 0, roll: 0, yaw: 0, pitch: 0, pose: 'idle' };
    if (this.amp > 0.01) {
      if (b < 8) {
        m.pose = 'walk';
        m.bounce = Math.abs(Math.sin(beat * Math.PI)) * 7;
        m.roll = Math.sin(beat * Math.PI) * 0.16;
        m.yaw = Math.sin(beat * Math.PI * 0.5) * 0.4;
        m.pitch = Math.sin(beat * Math.PI * 2) * 0.05;
      } else if (b < 10) {
        const t = ((b - 8) + f) / 2; // hop-spin over two beats
        m.pose = 'idle';
        m.yaw = Math.PI * 2 * (t * t * (3 - 2 * t));
        m.bounce = Math.sin(t * Math.PI) * 26;
      } else if (b < 12) {
        m.pose = 'idle';
        m.roll = Math.sin(beat * Math.PI * 4) * 0.13;
        m.bounce = Math.abs(Math.sin(beat * Math.PI * 2)) * 3;
      } else {
        m.pose = a.actions.wave ? (b < 14 ? 'wave' : 'yes') : a.actions.attack ? 'attack' : 'idle';
        m.bounce = Math.abs(Math.sin(beat * Math.PI)) * 4;
        m.pitch = -0.08 * Math.sin(Math.min(1, ((b - 12) + f) / 4) * Math.PI);
      }
    }
    const k = this.amp;
    const h = this.holder;
    h.position.y = 4 + this.y + m.bounce * k;
    h.rotation.set(m.roll * k, m.yaw * k, m.pitch * k, 'YXZ');
    return this.dancing && !this.duck ? m.pose : 'idle';
  },

  frame(now) {
    const cv = this.canvas;
    if (!cv || !this.actor || !cv.isConnected) return;
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0);
    this.last = now;
    // Jump physics: the race's own gravity, and holding duck in the air drops you faster.
    if (this.y > 0) {
      this.vy -= C.GRAVITY * (this.duck ? C.FAST_FALL : 1) * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.vy = 0; }
    }
    const pose = this.choreo(dt);
    this.actor.update({ y: this.y, duck: this.duck, alive: true }, { dt, speed: C.SPEED_START, countdown: 0, pose });

    // Spin with a little momentum after a flick.
    if (!this.drag) { this.yaw += this.spinV * dt; this.spinV = damp(this.spinV, 0, 3, dt); }
    const w = Math.round(cv.clientWidth * dpr()), hgt = Math.round(cv.clientHeight * dpr());
    if (!w || !hgt) return;
    if (cv.width !== w || cv.height !== hgt) { this.gl.setPixelRatio(1); this.gl.setSize(w, hgt, false); }
    const aspect = w / hgt, cam = this.camera;
    cam.aspect = aspect;
    // Fit the dino (and the top of its jump, half-followed) on screen whatever the shape.
    const half = Math.max(this.actor.len * 0.68, this.actor.height * 1.05, 44);
    const vHalf = (cam.fov * Math.PI) / 360, fit = Math.min(Math.tan(vHalf), Math.tan(vHalf) * aspect);
    const r = half / fit + 8;
    this.look = this.y * 0.85; // the jump is a smooth arc already: follow it without lag
    const ty = 4 + this.actor.height * 0.55 + this.look;
    cam.position.set(Math.sin(this.yaw) * r, ty + r * 0.22, Math.cos(this.yaw) * r);
    cam.lookAt(0, ty, 0);
    cam.updateProjectionMatrix();
    // The theme's flyer circles the stage.
    if (this.orbit) {
      this.orbit.rotation.y += dt * 0.5;
      this.orbit.position.y = 70 + Math.sin(now / 1300) * 8;
      const f = this.flyer;
      if (f.userData.dragon) animateDragon(f.userData.dragon, now, 7, 600);
      else if (f.userData.animate) f.userData.animate(now, 600);
    }
    if (this.th && this.th.update) this.th.update(now, 0);
    disco.update(dt, this.dancing, cam, this.danceT / BEAT);
    this.gl.render(this.scene, cam);
  },
};

async function loadAssets() {
  const names = [...new Set(C.AVATARS.map((a) => a.model))];
  const results = await Promise.allSettled(names.map(loadModel));
  results.forEach((r, i) => { if (r.status === 'rejected') console.warn('model failed to load', names[i], r.reason); });
  preview.init();
  preview.makeThumbs();
  assetsReady = true;
  for (const cb of readyCallbacks.splice(0)) cb();
  requestAnimationFrame(tickPreview);
}

window.DinoRender3D = {
  Renderer,
  ready: () => assetsReady,
  onReady(cb) { if (assetsReady) cb(); else readyCallbacks.push(cb); },
  thumb: (id) => preview.thumbs.get(id) || '',
  // Spin the chosen avatar in a 2D canvas (the picker's big preview).
  setLivePreview(canvas, id) { preview.live = canvas; if (id) preview.liveId = C.avatarOf(id).id; },
  // The dino viewer: open it on a canvas, then jump / duck / dance; close when done.
  viewer: {
    open: (host, id) => showroom.open(host, C.avatarOf(id).id),
    close: () => showroom.close(),
    jump: () => showroom.jump(),
    setDuck: (on) => showroom.setDuck(on),
    setDance: (on) => showroom.setDance(on),
    setTheme: (id) => showroom.setTheme(id),
  },
};
loadAssets();
