// Dino Dash — 3D renderer (three.js).
// Full-resolution, antialiased 3D with soft shadows. Game units map 1:1 to scene units:
// x runs along the track, y is up, and each racer gets their own lane in z. The camera
// follows your dino, so the perspective shifts as it runs, jumps and ducks.
//
// Obstacles are shared by the whole pack: a cactus is one sleeping cactus lying across
// every lane (with a raised arm in each lane to jump over), and a bird is a pair of
// birds carrying a sleeping cactus across the track at that height.
import * as T from '/vendor/three-bundle.js';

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
  cactus: std('#3f9e4d', { roughness: 0.6 }),
  cactusDark: std('#2e7a3b', { roughness: 0.6 }),
  spine: std('#f3ecd2', { roughness: 0.5 }),
  flower: std('#f27ca3', { roughness: 0.5 }),
  face: std('#173d1e', { roughness: 0.4 }),
  blush: std('#f59aa8', { roughness: 0.6 }),
  bird: std('#7c6a8f'),
  birdWing: std('#5f4f72'),
  belly: std('#c9b8dc'),
  beak: std('#e8a33d', { roughness: 0.5 }),
  eye: std('#151515', { roughness: 0.2 }),
  rope: std('#9a7a4f'),
  rock: std('#c4774f', { flatShading: true, roughness: 0.95 }),
  rock2: std('#a95f3d', { flatShading: true, roughness: 0.95 }),
  pebble: std('#a8875a', { flatShading: true, roughness: 1 }),
  post: std('#8a6a45'),
  postTop: std('#e4572e'),
};

const shadowed = (o) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); return m; };

// A capsule lying along z (the track's width).
function logGeo(radius, length) {
  const g = new T.CapsuleGeometry(radius, Math.max(0.1, length - radius * 2), 6, 16);
  g.rotateX(Math.PI / 2);
  return g;
}

// Little spines scattered over a log, merged into one mesh.
function spinesGeo(radius, length, sx, sy, seed) {
  const parts = [];
  const n = Math.round(length / 9);
  for (let i = 0; i < n; i++) {
    const a = hash(seed + i * 7) * Math.PI * 1.1 - 0.05; // mostly on the top half
    const z = -length / 2 + radius + hash(seed + i * 13) * (length - radius * 2);
    const g = new T.ConeGeometry(0.7, 3.2, 4);
    const nx = Math.cos(a), ny = Math.sin(a);
    g.rotateZ(Math.atan2(ny, nx) - Math.PI / 2);
    g.translate(nx * radius * sx, ny * radius * sy, z);
    parts.push(g);
  }
  return parts.length ? T.mergeGeometries(parts) : null;
}

// The sleeping cactus face: closed eyes and rosy cheeks on the front end of a log.
function sleepyFace(radius, sx, sy, frontZ) {
  const g = new T.Group();
  for (const side of [-1, 1]) {
    const lid = new T.Mesh(new T.TorusGeometry(radius * 0.18, radius * 0.045, 4, 10, Math.PI), MAT.face);
    lid.rotation.z = Math.PI; // a "u" curve: eyes shut
    lid.position.set(side * radius * 0.32 * sx, radius * 0.2 * sy, frontZ);
    const cheek = new T.Mesh(new T.CircleGeometry(radius * 0.12, 10), MAT.blush);
    cheek.position.set(side * radius * 0.48 * sx, -radius * 0.08 * sy, frontZ + 0.05);
    g.add(lid, cheek);
  }
  const mouth = new T.Mesh(new T.TorusGeometry(radius * 0.08, radius * 0.035, 4, 10), MAT.face);
  mouth.position.set(0, -radius * 0.22 * sy, frontZ);
  g.add(mouth);
  return g;
}

// A ground obstacle: n sleeping cacti lying side by side across every lane, each with an
// arm raised in every lane, so each player sees exactly what they have to jump.
function makeSleepingCactus(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const span = (lanes - 1) * gap + 40;
  const zc = -(lanes - 1) * gap / 2;
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2;
    const r = uw * 0.5;
    const logH = Math.min(h * 0.45, uw * 0.9);
    const sy = logH / (2 * r);
    const log = mesh(logGeo(r, span), MAT.cactus, cx, logH / 2, zc);
    log.scale.y = sy;
    g.add(log);
    const sp = spinesGeo(r, span, 1, sy, o.v + i * 31);
    if (sp) g.add(mesh(sp, MAT.spine, cx, logH / 2, zc));
    const face = sleepyFace(r, 1, sy, span / 2 + 0.2);
    face.position.set(cx, logH / 2, zc);
    g.add(face);
    // A raised arm in each lane reaches the full obstacle height.
    const armR = uw * 0.26;
    for (let l = 0; l < lanes; l++) {
      const z = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 6;
      const armLen = h - logH / 2;
      const arm = mesh(new T.CapsuleGeometry(armR, Math.max(0.1, armLen - armR * 2), 5, 10), MAT.cactus, cx, logH / 2 + armLen / 2, z);
      g.add(arm);
      if (hash(o.v * 3 + l + i) > 0.55) g.add(mesh(new T.SphereGeometry(armR * 0.8, 10, 8), MAT.flower, cx, h - armR * 0.2, z));
    }
  }
  g.userData.faceZ = span / 2 + zc;
  return shadowed(g);
}

// A "bird" obstacle: two birds, one at each edge of the track, carry a sleeping cactus
// between them at the obstacle's height. It's one shared thing for the whole pack.
function makeBird() {
  const g = new T.Group();
  const body = mesh(new T.SphereGeometry(7, 14, 10), MAT.bird, 18, 12, 0);
  body.scale.set(1.6, 0.75, 0.9);
  const belly = mesh(new T.SphereGeometry(5.5, 12, 8), MAT.belly, 18, 9.5, 0);
  belly.scale.set(1.5, 0.6, 0.8);
  const head = mesh(new T.SphereGeometry(5, 14, 10), MAT.bird, 6, 16, 0);
  const beak = mesh(new T.ConeGeometry(2, 7, 8), MAT.beak, 0, 15, 0);
  beak.rotation.z = Math.PI / 2;
  const e1 = mesh(new T.SphereGeometry(1.1, 8, 6), MAT.eye, 4, 17.5, 3.6);
  const e2 = mesh(new T.SphereGeometry(1.1, 8, 6), MAT.eye, 4, 17.5, -3.6);
  const tail = mesh(new T.ConeGeometry(3.5, 9, 4), MAT.birdWing, 31, 13, 0);
  tail.rotation.z = -Math.PI / 2;
  g.add(body, belly, head, beak, e1, e2, tail);
  const wingGeo = new T.BoxGeometry(14, 1.4, 20);
  wingGeo.translate(0, 0, 10);
  const w1 = mesh(wingGeo, MAT.birdWing, 19, 15, 3);
  const w2 = mesh(wingGeo, MAT.birdWing, 19, 15, -3);
  w2.scale.z = -1;
  g.add(w1, w2);
  g.userData.wings = [w1, w2];
  return shadowed(g);
}

function makeCarriedCactus(o, lanes, gap) {
  const g = new T.Group();
  const span = (lanes - 1) * gap + 40;
  const zc = -(lanes - 1) * gap / 2;
  const r = o.h / 2, sx = o.w / o.h;
  const log = mesh(logGeo(r, span), MAT.cactus, o.w / 2, r, zc);
  log.scale.x = sx;
  g.add(log);
  const sp = spinesGeo(r, span, sx, 1, o.id * 17);
  if (sp) g.add(mesh(sp, MAT.spine, o.w / 2, r, zc));
  const face = sleepyFace(r, sx, 1, span / 2 + 0.2);
  face.position.set(o.w / 2, r, zc);
  g.add(face);
  g.add(mesh(new T.SphereGeometry(3, 10, 8), MAT.flower, o.w / 2, o.h + 1, zc));
  const birds = [];
  for (const end of [1, -1]) {
    const bz = zc + end * (span / 2 + 8);
    const b = makeBird();
    b.position.set(o.w / 2 - 18, o.h + 18, bz);
    const rope = mesh(new T.CylinderGeometry(0.5, 0.5, 18, 5), MAT.rope, o.w / 2, o.h + 9, zc + end * (span / 2 - 2));
    rope.rotation.x = end * 0.5;
    g.add(b, rope);
    birds.push(b);
  }
  g.userData.birds = birds;
  g.userData.faceZ = span / 2 + zc;
  return shadowed(g);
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

async function loadModel(name) {
  const gltf = await loader.loadAsync(`/models/${name}.glb`);
  const scene = gltf.scene;
  scene.rotation.y = Math.PI / 2; // models face +z; the track runs along +x
  scene.updateMatrixWorld(true);
  const bb = new T.Box3().setFromObject(scene, true);
  const size = bb.getSize(new T.Vector3());
  const s = Math.min(DINO_LEN / size.x, DINO_H / size.y);
  const clips = {};
  for (const k of ['Run', 'Jump', 'Death', 'Idle', 'Duck', 'Walk']) clips[k.toLowerCase()] = findClip(gltf.animations, k);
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

  // p: the racer (y, duck, alive); ctx: { dt, speed, countdown }
  update(p, ctx) {
    const airborne = p.y > 0.5;
    let want = 'run';
    if (!p.alive) want = 'death';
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
    // Models without a duck animation squash down and lean in instead.
    const squash = p.alive && p.duck && !airborne && !this.actions.duck;
    this.body.scale.y = damp(this.body.scale.y, squash ? 0.58 : 1, 30, ctx.dt);
    this.body.scale.x = damp(this.body.scale.x, squash ? 1.12 : 1, 30, ctx.dt);
    if (this.mixer) this.mixer.update(ctx.dt);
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

class Renderer {
  constructor(canvas, hudCanvas) {
    this.canvas = canvas;
    this.hud = hudCanvas;
    this.hctx = hudCanvas.getContext('2d');
    this.gl = makeRenderer(canvas);
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(34, 2, 5, 5000);
    this.cam = { y: 0, duck: 0, shake: 0, lean: 0, fov: 34 };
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

    const postGeo = T.mergeGeometries([new T.CylinderGeometry(1.4, 1.6, 16, 8).translate(0, 8, 0)]);
    this.posts = new T.InstancedMesh(postGeo, MAT.post, 24);
    this.postTops = new T.InstancedMesh(new T.SphereGeometry(2.6, 10, 8).translate(0, 17, 0), MAT.postTop, 24);
    for (const m of [this.posts, this.postTops]) { m.frustumCulled = false; m.castShadow = true; s.add(m); }

    this.mesas = [];
    for (let i = 0; i < 16; i++) { const m = mesaGroup(i % 8); this.mesas.push(m); s.add(m); }
    this.decor = [];
    for (let i = 0; i < 10; i++) { const m = uprightCactus(i * 13 + 5); this.decor.push(m); s.add(m); }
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
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width), cssH = Math.max(1, rect.height);
    const r = dpr();
    this.gl.setPixelRatio(r);
    this.gl.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / cssH;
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
    for (const m of this.obs.values()) this.scene.remove(m);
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
    this.cam.y = 0;
  }

  // view: { world, players:[{id,name,avatar,color,y,duck,alive,score,me,deathDist}], countdown, banner, subBanner, hi }
  draw(view) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (view.world !== this.world || view.players.some((p) => !this.actors.has(p.id))) this.reset(view);
    const world = view.world;
    const night = world.night;
    const W = world.dist;
    const back = -(this.lanes - 1) * this.gap;

    this.paintSky(night);

    const ctx = { dt, speed: world.speed, countdown: view.countdown };
    const me = view.players.find((p) => p.me) || view.players[0];
    for (const p of view.players) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      const x = p.alive ? C.DINO_X : C.DINO_X - (W - (p.deathDist ?? W));
      a.root.visible = !p.gone && x > -400;
      a.root.position.x = x;
      a.root.position.y = p.alive ? p.y : 0;
      a.update(p, ctx);
    }

    // Obstacles: one shared sleeping cactus per obstacle, spanning every lane.
    const seen = new Set();
    this.zzz = [];
    for (const o of world.course.obstacles) {
      const sx = o.x - W;
      if (sx > 1600) break;
      if (sx + o.w < -500) continue;
      seen.add(o.id);
      let m = this.obs.get(o.id);
      if (!m) {
        m = o.type === 'bird' ? makeCarriedCactus(o, this.lanes, this.gap) : makeSleepingCactus(o, this.lanes, this.gap);
        this.obs.set(o.id, m);
        this.scene.add(m);
      }
      m.position.x = sx;
      m.position.y = o.type === 'bird' ? o.y : 0;
      if (m.userData.birds) {
        const flap = Math.sin(now / 90 + o.id);
        for (const b of m.userData.birds) {
          b.userData.wings[0].rotation.x = flap * 0.8;
          b.userData.wings[1].rotation.x = -flap * 0.8;
          b.position.y = o.h + 18 + flap * 1.5;
        }
      }
      if (sx > -60 && sx < 1100) this.zzz.push({ x: sx + o.w / 2, y: m.position.y + (o.type === 'bird' ? o.h : o.h * 0.45) + 4, z: m.userData.faceZ, id: o.id });
    }
    for (const [id, m] of this.obs) if (!seen.has(id)) { this.scene.remove(m); this.obs.delete(id); }

    this.layoutScenery(W, back);
    this.moveCamera(me, world, dt, back);
    this.gl.render(this.scene, this.camera);
    this.drawHud(view, night, me, now);
  }

  paintSky(night) {
    const s = this.scene;
    s.background.set(DAY.sky).lerp(col(NIGHT.sky), night);
    s.fog.color.set(DAY.horizon).lerp(col(NIGHT.horizon), night);
    this.hemi.color.set(DAY.sky).lerp(col(NIGHT.sky).offsetHSL(0, 0, 0.25), night);
    this.hemi.groundColor.set(DAY.ground).lerp(col(NIGHT.ground), night);
    this.hemi.intensity = lerp(DAY.hemi, NIGHT.hemi, night);
    this.sun.color.set(DAY.sunCol).lerp(col(NIGHT.sunCol), night);
    this.sun.intensity = lerp(DAY.sun, NIGHT.sun, night);
    this.groundMat.color.set(DAY.ground).lerp(col(NIGHT.ground), night);
    this.trackMat.color.set(DAY.track).lerp(col(NIGHT.track), night);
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
        t.position.set(k * seg - W + hash(k * 7 + j) * seg, 0.6, 30 - hash(k * 3 + j * 17) * (-back + 140));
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
    this.decor.forEach((m, i) => {
      const segD = 260, k = Math.floor((W - 600) / segD) + i;
      m.visible = hash(k * 5 + 1) > 0.4;
      m.position.set(k * segD - W + hash(k) * 120, 0, back - 90 - hash(k * 9) * 380);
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
      m.visible = hash(k * 7 + 3) > 0.4;
      m.position.set(k * segC - off + hash(k) * 200, 320 + hash(k * 5) * 260, back - 800 - hash(k * 13) * 600);
    });
  }

  moveCamera(me, world, dt, back) {
    const c = this.cam;
    const y = me ? (me.alive ? me.y : 0) : 0;
    const ducking = me && me.alive && me.duck && me.y < 1;
    c.y = damp(c.y, y, 6, dt);
    c.duck = damp(c.duck, ducking ? 1 : 0, 10, dt);
    const fast = (world.speed - C.SPEED_START) / (C.SPEED_MAX - C.SPEED_START);
    c.fov = damp(c.fov, 34 + Math.max(0, this.lanes - 4) * 1.3 + fast * 6, 2, dt); // wider for big packs, and as the speed climbs
    if (me && !me.alive && !c.died) { c.died = true; c.shake = 1; }
    if (me && me.alive) c.died = false;
    c.shake = Math.max(0, c.shake - dt * 2.5);
    // Lean into the run: the camera swings slowly around the pack as the course goes by.
    c.lean = damp(c.lean, Math.sin(world.dist / 2600) * 0.16, 1.5, dt);

    const depth = -back;
    const focus = new T.Vector3(C.DINO_X + 230, 48 + c.y * 0.5 - c.duck * 6, -depth * 0.4);
    const dist = 400 + depth * 0.5 - fast * 30;
    const yaw = -0.1 + c.lean - c.y * 0.0012;                           // view slightly from behind the dinos
    const pitch = 0.27 + depth * 0.0004 - c.y * 0.0012 - c.duck * 0.05; // tilt shifts as you jump and duck
    const cam = this.camera;
    cam.position.set(
      focus.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      focus.y + Math.sin(pitch) * dist,
      focus.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    if (c.shake > 0) { cam.position.x += (Math.random() - 0.5) * 10 * c.shake; cam.position.y += (Math.random() - 0.5) * 8 * c.shake; }
    cam.fov = c.fov;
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

    // Score
    const score = me && me.me ? me.score : view.world.score;
    const pad = (n) => String(n).padStart(5, '0');
    text(pad(score), W - 12, 10, 24, ink, 'right', 3);
    text('HI ' + pad(Math.max(view.hi || 0, me && me.me && me.alive ? score : 0)), W - 12, 40, 11, '#ffd27a', 'right');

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
        ctx.fillText(p.alive ? String(p.score) : '✕ ' + p.score, 8 + boxW - 8, y);
      });
      ctx.globalAlpha = 1;
    }

    // Countdown / banners
    if (view.countdown > 0) {
      const n = Math.ceil(view.countdown / 1000);
      text(n > 3 ? 'Ready' : String(n), W / 2, H * 0.2, 46, '#ffd23f', 'center', 5);
      text('Jump: Space / ↑ / tap   ·   Duck: ↓ / hold DUCK', W / 2, H * 0.2 + 58, 11, ink, 'center');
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

window.DinoRender = {
  Renderer,
  ready: () => assetsReady,
  onReady(cb) { if (assetsReady) cb(); else readyCallbacks.push(cb); },
  thumb: (id) => preview.thumbs.get(id) || '',
  // Spin the chosen avatar in a 2D canvas (the picker's big preview).
  setLivePreview(canvas, id) { preview.live = canvas; preview.liveId = C.avatarOf(id).id; },
};
loadAssets();
