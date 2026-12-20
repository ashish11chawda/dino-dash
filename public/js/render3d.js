// Dino Dash — 3D pixel-art renderer.
// The scene is drawn in real 3D (three.js) into a small render target, then posterized,
// outlined and scaled up with nearest-neighbour filtering, so it reads as pixel art.
// Game units map 1:1 to scene units: x runs along the track, y is up, and each racer
// gets their own lane in z. The camera follows your dino, so the perspective shifts
// as it runs, jumps and ducks.
import * as T from '/vendor/three-bundle.js';

const C = window.DinoCore;

const laneGap = (lanes) => (lanes <= 4 ? 40 : lanes <= 6 ? 32 : 26); // gap between racing lanes (z)
const DINO_LEN = 62;          // every model is fitted into this box, so all avatars match the hitboxes
const DINO_H = 54;
const AIR_TIME = (2 * C.JUMP_V) / C.GRAVITY;
const hash = (n) => { n = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
const col = (hex) => new T.Color(hex);

// ---------------------------------------------------------------- pixel pipeline
const POST_FRAG = /* glsl */ `
  #include <packing>
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 res;
  uniform float cNear;
  uniform float cFar;
  uniform float levels;
  uniform float outline;
  varying vec2 vUv;
  float viewDepth(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    return -perspectiveDepthToViewZ(d, cNear, cFar);
  }
  void main() {
    vec2 px = 1.0 / res;
    vec4 c = texture2D(tColor, vUv);
    float d = viewDepth(vUv);
    float far = max(max(viewDepth(vUv - vec2(px.x, 0.0)), viewDepth(vUv + vec2(px.x, 0.0))),
                    max(viewDepth(vUv - vec2(0.0, px.y)), viewDepth(vUv + vec2(0.0, px.y))));
    float edge = outline * step(d * 0.08 + 3.0, far - d);
    vec3 s = pow(max(c.rgb, 0.0), vec3(1.0 / 2.2));
    s = floor(s * levels + 0.5) / levels;
    vec3 rgb = pow(s, vec3(2.2));
    rgb = mix(rgb, rgb * 0.28, edge);
    float a = max(c.a, edge);
    gl_FragColor = linearToOutputTexel(vec4(rgb, a));
  }`;

class PixelPipeline {
  constructor(canvas, { alpha = false } = {}) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha, preserveDrawingBuffer: alpha, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = !alpha;
    this.renderer.shadowMap.type = T.BasicShadowMap;
    if (alpha) this.renderer.setClearColor(0x000000, 0);
    this.rt = new T.WebGLRenderTarget(2, 2, {
      minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthTexture: new T.DepthTexture(2, 2),
    });
    this.post = new T.ShaderMaterial({
      uniforms: {
        tColor: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, res: { value: new T.Vector2(2, 2) },
        cNear: { value: 1 }, cFar: { value: 1000 }, levels: { value: 14 }, outline: { value: 1 },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: POST_FRAG,
      transparent: alpha,
      depthTest: false,
      depthWrite: false,
    });
    this.postScene = new T.Scene();
    this.postScene.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.post));
    this.postCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.w = 2; this.h = 2;
  }
  setSize(w, h) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.rt.setSize(w, h);
    this.post.uniforms.res.value.set(w, h);
  }
  render(scene, camera) {
    this.post.uniforms.cNear.value = camera.near;
    this.post.uniforms.cFar.value = camera.far;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }
}

// ---------------------------------------------------------------- materials
const GRADIENT = (() => {
  const t = new T.DataTexture(new Uint8Array([110, 185, 255]), 3, 1, T.RedFormat);
  t.minFilter = t.magFilter = T.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const toon = (opts) => new T.MeshToonMaterial({ gradientMap: GRADIENT, ...opts });
const VERTEX_TOON = toon({ vertexColors: true });

// A box with one flat vertex color, ready to merge.
function box(w, h, d, x, y, z, hex) {
  const g = new T.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = col(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  return g;
}
const merge = (parts) => { const g = T.mergeGeometries(parts); for (const p of parts) p.dispose(); return g; };

// ---------------------------------------------------------------- props
const cactusCache = new Map();
function cactusGeometry(large, n, v) {
  const key = `${large ? 1 : 0}${n}${v}`;
  if (cactusCache.has(key)) return cactusCache.get(key);
  const uw = large ? 24 : 16, baseH = large ? 48 : 34;
  const green = '#3d9a4b', dark = '#2c7139', light = '#62c26f';
  const parts = [];
  for (let i = 0; i < n; i++) {
    const h = baseH - (hash(v + i) < 0.4 && n > 1 ? 5 : 0);
    const x0 = i * (uw + 2), sw = Math.round(uw * 0.46), cx = x0 + uw / 2, depth = sw;
    parts.push(box(sw, h, depth, cx, h / 2, 0, green));
    parts.push(box(sw * 0.5, h - 6, depth + 0.6, cx, h / 2 - 2, 0, dark)); // ribs
    parts.push(box(sw - 2, 2, depth - 2, cx, h + 1, 0, light));
    const arm = Math.max(3, Math.round(sw * 0.55));
    const la = h * (0.32 + hash(v + i * 7) * 0.25), ra = h * (0.42 + hash(v + i * 13) * 0.3);
    parts.push(box(cx - sw / 2 - x0, arm, arm, x0 + (cx - sw / 2 - x0) / 2, la, 0, green));
    parts.push(box(arm, 13, arm, x0 + arm / 2, la + 6, 0, green));
    parts.push(box(x0 + uw - (cx + sw / 2), arm, arm, (cx + sw / 2 + x0 + uw) / 2, ra, 0, green));
    parts.push(box(arm, 13, arm, x0 + uw - arm / 2, ra + 6, 0, green));
    if (hash(v * 3 + i) > 0.6) parts.push(box(4, 4, 4, cx, h + 3, 0, '#f27ca3')); // flower
  }
  const g = merge(parts);
  cactusCache.set(key, g);
  return g;
}

function makeBird() {
  const g = new T.Group();
  const body = '#7c6a8f', belly = '#b9a7cc', beak = '#e8a33d';
  const core = merge([
    box(22, 8, 10, 20, 12, 0, body), box(14, 4, 8, 22, 8.5, 0, belly),
    box(9, 9, 9, 8, 15, 0, body), box(8, 3, 4, 0, 13, 0, beak), box(8, 3, 6, 34, 14, 0, body),
    box(2, 2, 10.2, 6, 17, 0, '#ffffff'), box(1, 1, 10.4, 5.5, 17, 0, '#151515'),
  ]);
  g.add(new T.Mesh(core, VERTEX_TOON));
  const wingGeo = merge([box(16, 2, 18, 0, 0, 9, '#5f4f72'), box(10, 2, 8, 2, 0, 22, '#5f4f72')]);
  const w1 = new T.Mesh(wingGeo, VERTEX_TOON); w1.position.set(20, 15, 4);
  const w2 = new T.Mesh(wingGeo, VERTEX_TOON); w2.position.set(20, 15, -4); w2.scale.z = -1;
  g.add(w1, w2);
  g.userData.wings = [w1, w2];
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

const mesaCache = [];
function mesaGeometry(v) {
  if (mesaCache[v]) return mesaCache[v];
  const parts = [];
  const tones = ['#c9774f', '#b5643f', '#d98c5f', '#a95a3a'];
  const w = 120 + hash(v + 1) * 160, h = 60 + hash(v + 2) * 140, d = 70 + hash(v + 3) * 80;
  const layers = 3 + Math.floor(hash(v + 4) * 3);
  for (let i = 0; i < layers; i++) {
    const f = 1 - i * 0.16, lh = h / layers;
    parts.push(box(w * f, lh, d * f, (hash(v + i * 9) - 0.5) * 18, lh * (i + 0.5), 0, tones[(i + v) % tones.length]));
  }
  return (mesaCache[v] = merge(parts));
}

const cloudGeo = merge([box(60, 14, 30, 0, 0, 0, '#ffffff'), box(34, 14, 26, 8, 12, 0, '#ffffff'), box(22, 10, 22, -22, 4, 0, '#f1f4fb')]);
const pebbleGeo = new T.BoxGeometry(3, 2, 3);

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
  const keep = /black|eye|teeth|tongue|^red$|white/i.test(src.name || '');
  let out = base;
  if (!keep) {
    const a = col(avatar.color).getHSL({}, T.SRGBColorSpace);
    const h = base.getHSL({}, T.SRGBColorSpace);
    const lightPart = h.l > 0.42 || /light|secondary|yellow/i.test(src.name || '');
    out = new T.Color().setHSL(
      lightPart ? (a.h + 0.08) % 1 : a.h,
      lightPart ? a.s * 0.45 : Math.min(1, a.s * 0.95),
      lightPart ? 0.78 : Math.max(0.3, Math.min(0.58, a.l * 0.95)),
      T.SRGBColorSpace,
    );
  }
  const m = toon({ color: out, name: src.name });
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
  const g = merge([box(30, 26, 18, 20, 25, 0, hex), box(22, 16, 16, 40, 42, 0, hex), box(8, 14, 6, 14, 7, 4, hex), box(8, 14, 6, 26, 7, -4, hex)]);
  const m = new T.Mesh(g, VERTEX_TOON);
  m.castShadow = true;
  return m;
}

// ---------------------------------------------------------------- the race scene
const DAY = { sky: '#9fd4ee', horizon: '#f7e6c4', ground: '#e8cf9c', track: '#dcbd86', hemi: 1.6, sun: 2.4, sunCol: '#fff3d6' };
const NIGHT = { sky: '#141a3a', horizon: '#2f3560', ground: '#4a4a6e', track: '#3f3f62', hemi: 0.7, sun: 0.9, sunCol: '#9fb0ff' };

class Renderer {
  constructor(canvas, hudCanvas) {
    this.canvas = canvas;
    this.hud = hudCanvas;
    this.hctx = hudCanvas.getContext('2d');
    this.px = new PixelPipeline(canvas);
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(34, 2, 10, 4000);
    this.cam = { y: 0, duck: 0, shake: 0, lean: 0, fov: 34 };
    this.actors = new Map();
    this.obs = new Map();
    this.world = null;
    this.lanes = 1;
    this.last = performance.now();
    this.buildWorld();
    this.resize();
  }

  buildWorld() {
    const s = this.scene;
    s.fog = new T.Fog(DAY.horizon, 900, 2600);
    s.background = col(DAY.sky);
    this.hemi = new T.HemisphereLight(DAY.sky, DAY.ground, DAY.hemi);
    this.sun = new T.DirectionalLight(DAY.sunCol, DAY.sun);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -420; sc.right = 420; sc.top = 260; sc.bottom = -260; sc.near = 10; sc.far = 1400;
    this.sun.shadow.bias = -0.002;
    s.add(this.hemi, this.sun, this.sun.target);

    this.ground = new T.Mesh(new T.PlaneGeometry(9000, 4000), toon({ color: DAY.ground }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.set(1000, 0, -1200);
    this.ground.receiveShadow = true;
    s.add(this.ground);
    this.trackMat = toon({ color: DAY.track });
    this.trackGroup = new T.Group();
    s.add(this.trackGroup);

    this.pebbles = new T.InstancedMesh(pebbleGeo, toon({ color: '#a8875a' }), 420);
    this.pebbles.frustumCulled = false;
    this.pebbles.receiveShadow = true;
    s.add(this.pebbles);

    this.posts = new T.InstancedMesh(merge([box(3, 14, 3, 0, 7, 0, '#8a6a45'), box(5, 3, 5, 0, 15, 0, '#e4572e')]), VERTEX_TOON, 24);
    this.posts.frustumCulled = false;
    this.posts.castShadow = true;
    s.add(this.posts);

    this.mesas = [];
    for (let i = 0; i < 16; i++) { const m = new T.Mesh(mesaGeometry(i % 6), VERTEX_TOON); this.mesas.push(m); s.add(m); }
    this.decor = [];
    for (let i = 0; i < 26; i++) { const m = new T.Mesh(cactusGeometry(i % 2 === 0, 1 + (i % 3), i % 5), VERTEX_TOON); m.castShadow = true; this.decor.push(m); s.add(m); }
    this.clouds = [];
    const cloudMat = new T.MeshBasicMaterial({ color: '#ffffff', fog: false, transparent: true, opacity: 0.95 });
    for (let i = 0; i < 12; i++) { const m = new T.Mesh(cloudGeo, cloudMat); this.clouds.push(m); s.add(m); }
    this.cloudMat = cloudMat;

    this.sunDisc = new T.Mesh(new T.BoxGeometry(70, 70, 1), new T.MeshBasicMaterial({ color: '#ffd666', fog: false }));
    this.moonDisc = new T.Mesh(new T.BoxGeometry(56, 56, 1), new T.MeshBasicMaterial({ color: '#f5f0d7', fog: false, transparent: true }));
    s.add(this.sunDisc, this.moonDisc);
    const starPos = new Float32Array(260 * 3);
    for (let i = 0; i < 260; i++) {
      starPos[i * 3] = (hash(i * 7) - 0.5) * 7000;
      starPos[i * 3 + 1] = 250 + hash(i * 11) * 1800;
      starPos[i * 3 + 2] = -2400;
    }
    const sg = new T.BufferGeometry();
    sg.setAttribute('position', new T.BufferAttribute(starPos, 3));
    this.starMat = new T.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 });
    this.stars = new T.Points(sg, this.starMat);
    s.add(this.stars);
    this.tmp = new T.Object3D();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width), cssH = Math.max(1, rect.height);
    // Chunky pixels: about 200 rows of "art pixels" whatever the screen.
    this.pixel = Math.max(2, Math.round(cssH / 200));
    this.px.setSize(cssW / this.pixel, cssH / this.pixel);
    this.camera.aspect = cssW / cssH;
    this.camera.updateProjectionMatrix();
    // The HUD uses its own, finer pixel grid so text stays readable.
    this.hudScale = 2;
    this.hud.width = Math.round(cssW / this.hudScale);
    this.hud.height = Math.round(cssH / this.hudScale);
    this.hud.style.width = cssW + 'px';
    this.hud.style.height = cssH + 'px';
    this.w = this.hud.width;
    this.h = this.hud.height;
  }

  reset(view) {
    for (const a of this.actors.values()) { this.scene.remove(a.root); a.dispose(); }
    this.actors.clear();
    for (const o of this.obs.values()) for (const m of o) this.scene.remove(m);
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
    this.stripGeo = this.stripGeo || new T.BoxGeometry(9000, 0.6, 28);
    for (let i = 0; i < this.lanes; i++) {
      const strip = new T.Mesh(this.stripGeo, this.trackMat);
      strip.position.set(1000, 0.3, -i * this.gap);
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

    // Dinos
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

    // Obstacles, repeated in every lane (everyone races the same course).
    const seen = new Set();
    for (const o of world.course.obstacles) {
      const sx = o.x - W;
      if (sx > 1500) break;
      if (sx + o.w < -500) continue;
      seen.add(o.id);
      let meshes = this.obs.get(o.id);
      if (!meshes) {
        meshes = [];
        for (let i = 0; i < this.lanes; i++) {
          const m = o.type === 'bird' ? makeBird() : new T.Mesh(cactusGeometry(o.large, o.n, o.v % 6), VERTEX_TOON);
          if (o.type !== 'bird') m.castShadow = true;
          m.position.z = -i * this.gap;
          meshes.push(m);
          this.scene.add(m);
        }
        this.obs.set(o.id, meshes);
      }
      const flap = Math.sin(world.tick / 4 + o.id);
      for (const m of meshes) {
        m.position.x = sx;
        m.position.y = o.type === 'bird' ? o.y + 2 : 0;
        if (m.userData.wings) { m.userData.wings[0].rotation.x = flap * 0.9; m.userData.wings[1].rotation.x = -flap * 0.9; }
      }
    }
    for (const [id, meshes] of this.obs) if (!seen.has(id)) { for (const m of meshes) this.scene.remove(m); this.obs.delete(id); }

    this.layoutScenery(W, back);
    this.moveCamera(me, world, dt, back);
    this.px.render(this.scene, this.camera);
    this.drawHud(view, night, me);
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
    this.ground.material.color.set(DAY.ground).lerp(col(NIGHT.ground), night);
    this.trackMat.color.set(DAY.track).lerp(col(NIGHT.track), night);
    this.cloudMat.opacity = lerp(0.95, 0.25, night);
    this.starMat.opacity = night;
    this.sunDisc.visible = night < 0.5;
    this.moonDisc.visible = night >= 0.5;
  }

  layoutScenery(W, back) {
    const t = this.tmp;
    // Pebbles: fixed to the ground, so they scroll at full speed and sell the motion.
    let n = 0;
    const seg = 22, k0 = Math.floor((W - 400) / seg), k1 = Math.floor((W + 1500) / seg);
    for (let k = k0; k <= k1 && n < 420; k++) {
      for (let j = 0; j < 4 && n < 420; j++) {
        const r = hash(k * 13 + j * 101);
        if (r < 0.45) continue;
        t.position.set(k * seg - W + hash(k * 7 + j) * seg, 0.8, 30 - hash(k * 3 + j * 17) * (-back + 140));
        t.rotation.set(0, r * 3, 0);
        const sc = r > 0.92 ? 2.2 : 1;
        t.scale.set(sc, sc, sc);
        t.updateMatrix();
        this.pebbles.setMatrixAt(n++, t.matrix);
      }
    }
    this.pebbles.count = n;
    this.pebbles.instanceMatrix.needsUpdate = true;
    // Distance posts along the front edge, every 100 points of score.
    n = 0;
    const pk0 = Math.floor((W - 300) / 1000), pk1 = Math.floor((W + 1500) / 1000);
    for (let k = pk0; k <= pk1 && n < 24; k++) {
      t.position.set(k * 1000 - W, 0, 22);
      t.rotation.set(0, 0, 0); t.scale.set(1, 1, 1);
      t.updateMatrix();
      this.posts.setMatrixAt(n++, t.matrix);
    }
    this.posts.count = n;
    this.posts.instanceMatrix.needsUpdate = true;
    // Background cacti between the lanes and the mesas.
    this.decor.forEach((m, i) => {
      const segD = 140, k = Math.floor((W - 500) / segD) + i;
      m.visible = hash(k * 5 + 1) > 0.35;
      m.position.set(k * segD - W + hash(k) * 80, 0, back - 50 - hash(k * 9) * 320);
      m.rotation.y = hash(k * 2) > 0.5 ? 0 : Math.PI;
    });
    // Mesas far back: real 3D parallax does the rest.
    this.mesas.forEach((m, i) => {
      const segM = 360, k = Math.floor((W - 1600) / segM) + i;
      m.visible = hash(k * 3 + 7) > 0.3;
      m.position.set(k * segM - W + hash(k * 11) * 160, 0, back - 520 - hash(k * 5) * 700);
    });
    // Clouds drift a little slower than the ground.
    this.clouds.forEach((m, i) => {
      const segC = 420, off = W * 0.6, k = Math.floor((off - 1200) / segC) + i;
      m.visible = hash(k * 7 + 3) > 0.4;
      m.position.set(k * segC - off + hash(k) * 200, 300 + hash(k * 5) * 240, back - 700 - hash(k * 13) * 500);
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
    const pitch = 0.36 + depth * 0.0004 - c.y * 0.0012 - c.duck * 0.05; // tilt shifts as you jump and duck
    const cam = this.camera;
    cam.position.set(
      focus.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      focus.y + Math.sin(pitch) * dist,
      focus.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    if (c.shake > 0) cam.position.x += (Math.random() - 0.5) * 10 * c.shake, cam.position.y += (Math.random() - 0.5) * 8 * c.shake;
    cam.fov = c.fov;
    cam.updateProjectionMatrix();
    cam.lookAt(focus);

    // Keep the shadow box and the sky dressing around the action.
    this.sun.position.set(focus.x - 260, 520, focus.z + 380);
    this.sun.target.position.copy(focus);
    this.sunDisc.position.set(cam.position.x + 900, 900, -2300);
    this.moonDisc.position.set(cam.position.x + 900, 900, -2300);
    this.sunDisc.lookAt(cam.position);
    this.moonDisc.lookAt(cam.position);
    this.stars.position.x = cam.position.x;
  }

  project(x, y, z) {
    const v = new T.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, behind: v.z > 1 };
  }

  drawHud(view, night, me) {
    const ctx = this.hctx, W = this.w, H = this.h;
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    const ink = '#fff8e7', shadow = '#2a1f14';
    const text = (s, x, y, size = 8, color = ink, align = 'left') => {
      ctx.font = `${size}px "Press Start 2P", monospace`;
      ctx.textAlign = align;
      ctx.textBaseline = 'top';
      const o = Math.max(1, size / 8);
      ctx.fillStyle = shadow;
      ctx.fillText(s, Math.round(x + o), Math.round(y + o));
      ctx.fillStyle = color;
      ctx.fillText(s, Math.round(x), Math.round(y));
    };

    // Name tags over each dino, front lanes first; a tag that would cover another is skipped.
    const placed = [];
    const tagged = [...view.players].sort((a, b) => (b.me - a.me) || ((this.actors.get(a.id)?.lane ?? 0) - (this.actors.get(b.id)?.lane ?? 0)));
    for (const p of tagged) {
      const a = this.actors.get(p.id);
      if (!a || !a.root.visible || p.gone) continue;
      const s = this.project(a.root.position.x + a.len * 0.6, a.root.position.y + a.height * a.body.scale.y + 4, a.root.position.z);
      if (s.behind || s.x < 0 || s.x > W) continue;
      const label = p.me ? 'YOU' : p.name.replace(/^🤖 /, '');
      const tw = Math.min(label.length, 10) * 8 + 6;
      const r = { x: s.x - tw / 2, y: s.y - 12, w: tw, h: 12 };
      if (placed.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y)) continue;
      placed.push(r);
      ctx.globalAlpha = p.alive ? 1 : 0.5;
      ctx.fillStyle = shadow;
      ctx.fillRect(Math.round(s.x - tw / 2), Math.round(s.y - 12), tw, 12);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(s.x - tw / 2), Math.round(s.y - 12), tw, 2);
      text(label.slice(0, 10), s.x, s.y - 9, 8, p.me ? '#ffe36e' : ink, 'center');
      if (p.me) { ctx.fillStyle = '#ffe36e'; ctx.fillRect(Math.round(s.x - 2), Math.round(s.y), 4, 3); }
    }
    ctx.globalAlpha = 1;

    // Score
    const score = me && me.me ? me.score : view.world.score;
    const pad = (n) => String(n).padStart(5, '0');
    text(pad(score), W - 8, 8, 16, ink, 'right');
    text('HI ' + pad(Math.max(view.hi || 0, me && me.me && me.alive ? score : 0)), W - 8, 28, 8, '#ffd27a', 'right');

    // Live standings
    if (view.players.length > 1) {
      let list = view.players.filter((p) => !p.gone).sort((a, b) => (b.alive - a.alive) || (b.score - a.score));
      // Short screens: the top three plus you, so the board doesn't cover the pack.
      if (H < 260 && list.length > 4) list = list.filter((p, i) => i < 3 || p.me);
      const rowH = 11, boxW = 120, boxH = 6 + list.length * rowH;
      ctx.fillStyle = night > 0.5 ? 'rgba(10,12,30,0.6)' : 'rgba(42,31,20,0.55)';
      ctx.fillRect(6, 6, boxW, boxH);
      ctx.fillStyle = shadow;
      ctx.fillRect(6, 6 + boxH, boxW, 2);
      list.forEach((p, i) => {
        const y = 10 + i * rowH;
        ctx.globalAlpha = p.alive ? 1 : 0.45;
        ctx.fillStyle = p.color;
        ctx.fillRect(10, y, 7, 7);
        let name = p.name.replace(/^🤖 /, '');
        if (name.length > 8) name = name.slice(0, 7) + '.';
        text(name, 21, y, 8, p.me ? '#ffe36e' : ink);
        text(p.alive ? String(p.score) : 'X' + p.score, 6 + boxW - 4, y, 8, ink, 'right');
      });
      ctx.globalAlpha = 1;
    }

    // Countdown / banners
    if (view.countdown > 0) {
      const n = Math.ceil(view.countdown / 1000);
      text(n > 3 ? 'READY' : String(n), W / 2, H * 0.22, 32, '#ffe36e', 'center');
      text('JUMP: SPACE / UP / TAP', W / 2, H * 0.22 + 44, 8, ink, 'center');
      text('DUCK: DOWN / HOLD DUCK', W / 2, H * 0.22 + 56, 8, ink, 'center');
    } else if (view.countdown > -700) {
      text('GO!', W / 2, H * 0.22, 32, '#7dff8a', 'center');
    }
    if (view.banner) {
      text(view.banner.toUpperCase(), W / 2, H * 0.3, 16, '#ffe36e', 'center');
      if (view.subBanner) text(view.subBanner.toUpperCase(), W / 2, H * 0.3 + 24, 8, ink, 'center');
    }
  }
}

// ---------------------------------------------------------------- avatar previews
// One small offscreen pipeline renders the picker thumbnails and the spinning preview.
const preview = {
  pipe: null, scene: null, camera: null, actors: new Map(), thumbs: new Map(), live: null, liveId: null, liveCtx: null,
  init() {
    const canvas = document.createElement('canvas');
    this.pipe = new PixelPipeline(canvas, { alpha: true });
    this.pipe.post.uniforms.levels.value = 18;
    this.scene = new T.Scene();
    this.scene.add(new T.HemisphereLight('#fff6e0', '#8a6a45', 2.2));
    const d = new T.DirectionalLight('#ffffff', 2.2);
    d.position.set(-60, 120, 140);
    this.scene.add(d);
    this.camera = new T.PerspectiveCamera(30, 1, 10, 1000);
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
      const size = bb.getSize(new T.Vector3());
      a.frame = { c: bb.getCenter(new T.Vector3()), r: Math.max(size.x * 0.95, size.y * 1.25, 30) * 1.9 };
    }
    const { c, r } = a.frame;
    this.camera.position.set(c.x + Math.sin(angle) * r, c.y + r * 0.3, c.z + Math.cos(angle) * r);
    this.camera.lookAt(c);
    this.pipe.setSize(size, size);
    this.pipe.render(this.scene, this.camera);
    this.scene.remove(a.root);
    return this.pipe.renderer.domElement;
  },
  makeThumbs() {
    for (const av of C.AVATARS) this.thumbs.set(av.id, this.shot(av.id, 0.75, 0.4, 64).toDataURL());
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
  const src = preview.shot(preview.liveId, liveAngle, dt, 72);
  const c = target.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, target.width, target.height);
  c.drawImage(src, 0, 0, target.width, target.height);
}

async function loadAssets() {
  const names = [...new Set(C.AVATARS.map((a) => a.model))];
  const results = await Promise.allSettled(names.map(loadModel));
  results.forEach((r, i) => { if (r.status === 'rejected') console.warn('model failed to load', names[i], r.reason); });
  try { await document.fonts.load('8px "Press Start 2P"'); } catch {}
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
