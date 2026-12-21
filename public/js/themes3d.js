// Dino Dash — race themes for the 3D renderer.
// A theme sets the sky and ground colours, the two obstacles (a ground one to jump and a
// flyer), the scenery and the track-side markers. Every obstacle is built to the same
// hitbox as the desert's cactus and dragon, so the look changes and the game doesn't.
//
// Ground obstacles span every lane (like the sleeping saguaro): `o.n` units of `uw` width,
// `o.h` tall, laid across the track along z. Flyers are built around the bird's hitbox
// (x 0..o.w, y 0..o.h, positioned at o.y by the renderer) and face -x, toward the dinos.
import * as T from '/vendor/three-bundle.js';

const hash = (n) => { n = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };
const std = (hex, o = {}) => new T.MeshStandardMaterial({ color: hex, roughness: 0.75, metalness: 0, ...o });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const shadowed = (o) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
const v3 = (x, y, z) => new T.Vector3(x, y, z);
const alongZ = (g, d = 1) => g.rotateX(d * Math.PI / 2);
const hemi = (r, squash = 1, seg = 18) => new T.SphereGeometry(r, seg, 9, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, squash, 1);
// Pinch a round profile into ribs (a temple spire's pleats).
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
// Merge a list of geometries into one mesh (and free the parts).
function merged(parts, mat) {
  if (!parts.length) return null;
  const m = new T.Mesh(T.mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))), mat);
  for (const p of parts) p.dispose();
  return m;
}
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new T.CanvasTexture(cv);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
// The track layout every ground obstacle shares.
function across(lanes, gap) {
  const span = (lanes - 1) * gap + 40;
  const zc = -(lanes - 1) * gap / 2;
  return { span, zc, front: zc + span / 2, back: zc - span / 2 };
}
// A flat, two-sided wing panel from a list of [x, z] corners (a fan from the first).
function panel(pts, y = 0) {
  const pos = [];
  for (let i = 1; i < pts.length - 1; i++) for (const k of [0, i, i + 1]) pos.push(pts[k][0], y, pts[k][1]);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- materials
const M = {
  // Thar
  camel: std('#c99a5b', { roughness: 0.9 }),
  camelDark: std('#94693a', { roughness: 0.9 }),
  cloth: std('#c62828', { roughness: 0.8 }),
  clothTrim: std('#f4b400', { roughness: 0.6 }),
  turban: std('#ff8f1f', { roughness: 0.7 }),
  turban2: std('#e53970', { roughness: 0.7 }),
  peaBlue: std('#1f5fbf', { roughness: 0.35, metalness: 0.25 }),
  peaNeck: std('#1aa3c9', { roughness: 0.3, metalness: 0.3 }),
  peaWing: std('#b0743a', { roughness: 0.7, side: T.DoubleSide }),
  peaWingTip: std('#6b3b1c', { roughness: 0.7, side: T.DoubleSide }),
  beak: std('#d9c7a0', { roughness: 0.5 }),
  white: std('#ffffff', { roughness: 0.5 }),
  ink: std('#151515', { roughness: 0.3 }),
  sand: std('#e9c286', { roughness: 1 }),
  sand2: std('#dcb06f', { roughness: 1 }),
  fort: std('#d6a05a', { roughness: 0.9, flatShading: true }),
  fortDark: std('#b07c3c', { roughness: 0.9, flatShading: true }),
  bark: std('#6e5233', { roughness: 1 }),
  khejri: std('#7d8f3c', { roughness: 1, flatShading: true }),
  // Kutch
  salt: std('#fbfbf7', { roughness: 0.55, flatShading: true }),
  saltBed: std('#eef0ee', { roughness: 0.7, flatShading: true }),
  saltGlow: new T.MeshStandardMaterial({ color: '#ffffff', emissive: '#bfe3ff', emissiveIntensity: 0.3, roughness: 0.1, metalness: 0.1, flatShading: true }),
  wood: std('#8a5a32', { roughness: 0.9 }),
  steel: std('#9aa3a8', { roughness: 0.35, metalness: 0.6 }),
  pink: std('#ff8fb1', { roughness: 0.6 }),
  pinkDeep: std('#f0567f', { roughness: 0.6, side: T.DoubleSide }),
  pinkWing: std('#ff9fbd', { roughness: 0.6, side: T.DoubleSide }),
  blackWing: std('#1d1d22', { roughness: 0.6, side: T.DoubleSide }),
  hutWall: std('#f1e9da', { roughness: 0.95 }),
  hutBand: std('#c0392b', { roughness: 0.8 }),
  hutBand2: std('#1f6fb5', { roughness: 0.8 }),
  thatch: std('#b48a52', { roughness: 1, flatShading: true }),
  door: std('#4a3426', { roughness: 0.9 }),
  hill: std('#9c8b7c', { roughness: 1, flatShading: true }),
  tent: std('#fbf7ef', { roughness: 0.9, flatShading: true }),
  flag: std('#ff6f3c', { roughness: 0.8, side: T.DoubleSide }),
  scrub: std('#7f8a55', { roughness: 1, flatShading: true }),
  // Delhi
  yellow: std('#f6c216', { roughness: 0.6 }),
  black: std('#1d1d1d', { roughness: 0.6 }),
  red: std('#d63a2f', { roughness: 0.6 }),
  amber: new T.MeshStandardMaterial({ color: '#ffb000', emissive: '#ff9900', emissiveIntensity: 1, roughness: 0.3 }),
  gray: std('#5d6166', { roughness: 0.8 }),
  sandstone: std('#c68b5e', { roughness: 0.95, flatShading: true }),
  redstone: std('#b05a3a', { roughness: 0.95, flatShading: true }),
  marble: std('#f1efe8', { roughness: 0.6, flatShading: true }),
  concrete: std('#c9c1b2', { roughness: 1, flatShading: true }),
  concrete2: std('#a9a296', { roughness: 1, flatShading: true }),
  tank: std('#262626', { roughness: 0.7 }),
  neem: std('#4f7a35', { roughness: 1, flatShading: true }),
  autoGreen: std('#2e9b4f', { roughness: 0.5 }),
  autoYellow: std('#f4c20d', { roughness: 0.5 }),
  tyre: std('#1a1a1a', { roughness: 0.9 }),
  jet: std('#a7b2bd', { roughness: 0.45, metalness: 0.15 }),
  jetWing: std('#8f9ba7', { roughness: 0.5, metalness: 0.15, side: T.DoubleSide }),
  canopy: std('#1c3550', { roughness: 0.1, metalness: 0.6 }),
  burner: new T.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.85, depthWrite: false }),
  // Track-side markers
  postWood: std('#8a6a45'),
  postWhite: std('#e6dfcf'),
  postMetal: std('#4e555b', { roughness: 0.5, metalness: 0.4 }),
  topSaffron: std('#ff9933'),
  topBlue: std('#1f7fd1'),
  lamp: new T.MeshStandardMaterial({ color: '#fff2c4', emissive: '#ffcf6b', emissiveIntensity: 0, roughness: 0.4 }),
};

// ================================================================ THAR
// A camel asleep across the whole track: its body lies along z, with one hump in every
// lane to jump (a saddle blanket on every other one). Its neck curls forward and its
// head, in a little turban, rests on a pillow just past the front lane.
function makeSleepingCamel(o, lanes, gap, lib) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const { front, back } = across(lanes, gap);
  const fur = [], dark = [], cloth = [], trim = [];
  let faceZ = front, faceY = 0;
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2, R = uw * 0.5;
    // A tall, rounded body (taller than it is wide), so the humps sit on top of it.
    const ry = Math.max(R, h * 0.36) * 0.95, cy = ry, sy = ry / R;
    const chest = front - 6;
    fur.push(alongZ(new T.CylinderGeometry(R, R, chest - back, 18, 1, true)).scale(1, sy, 1).translate(cx, cy, (chest + back) / 2));
    fur.push(alongZ(hemi(R, 0.9)).scale(1, sy, 1).translate(cx, cy, chest));
    fur.push(alongZ(hemi(R, 0.6), -1).scale(1, sy, 1).translate(cx, cy, back));
    // Humps, one per lane.
    const rz = Math.min(gap * 0.36, 12), hy = h - cy;
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 3;
      fur.push(new T.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(R * 0.92, hy, rz).translate(cx, cy, zl));
      if ((l + i) % 2 === 0) {
        cloth.push(new T.SphereGeometry(1, 18, 6, 0, Math.PI * 2, 0, Math.PI * 0.3).scale(R * 0.97, hy * 1.03, rz * 1.05).translate(cx, cy, zl));
        trim.push(new T.SphereGeometry(1, 18, 2, 0, Math.PI * 2, Math.PI * 0.3, Math.PI * 0.05).scale(R * 0.98, hy * 1.04, rz * 1.06).translate(cx, cy, zl));
        // Tassels round the blanket's edge.
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + 0.3, s = Math.sin(Math.PI * 0.36);
          trim.push(new T.SphereGeometry(0.9, 6, 5).translate(cx + Math.cos(a) * R * 0.98 * s, cy + hy * Math.cos(Math.PI * 0.36), zl + Math.sin(a) * rz * 1.06 * s));
        }
      }
    }
    // Folded knees along the side, a tail at the back.
    for (const z of [chest - R * 0.8, back + R * 1.4]) for (const sx of [-1, 1]) dark.push(new T.SphereGeometry(R * 0.32, 10, 8).translate(cx + sx * R * 0.78, R * 0.3, z));
    dark.push(new T.CapsuleGeometry(R * 0.12, R * 0.9, 4, 8).rotateX(0.5).translate(cx, cy * 0.75, back - R * 0.6));
    // Neck and head, resting on a pillow.
    const hr = Math.max(R, 9) * 1.15; // head scale: big enough to read on a small camel
    const hz = chest + hr * 1.3;
    const neck = new T.CatmullRomCurve3([v3(cx, cy + ry * 0.3, chest - R * 0.4), v3(cx, cy + ry * 0.35, chest + hr * 0.4), v3(cx, hr * 0.75, hz - hr * 0.3)]);
    fur.push(new T.TubeGeometry(neck, 10, hr * 0.36, 10));
    fur.push(alongZ(new T.CapsuleGeometry(hr * 0.42, hr * 0.9, 6, 12)).translate(cx, hr * 0.66, hz + hr * 0.35));
    fur.push(new T.SphereGeometry(hr * 0.3, 10, 8).scale(1, 0.7, 1).translate(cx, hr * 0.55, hz + hr * 1.12)); // soft muzzle
    for (const sx of [-1, 1]) dark.push(new T.ConeGeometry(hr * 0.12, hr * 0.35, 6).rotateZ(sx * -0.6).translate(cx + sx * hr * 0.3, hr * 1.08, hz - hr * 0.1));
    const face = lib.sleepyFace(hr * 0.62);
    face.position.set(cx, hr * 0.8, hz + hr * 0.35 + hr * 0.84);
    face.rotation.x = -0.35;
    g.add(face);
    const pillow = mesh(new T.SphereGeometry(1, 18, 10), lib.MAT.pillow, cx, hr * 0.2, hz + hr * 0.3);
    pillow.scale.set(hr * 1.3, hr * 0.32, hr * 1.3);
    g.add(pillow);
    // A little turban, wrapped twice.
    for (let k = 0; k < 2; k++) {
      const t = mesh(new T.TorusGeometry(hr * 0.32 - k * hr * 0.06, hr * 0.13, 8, 16), k ? M.turban2 : M.turban, cx, hr * 1.0 + k * hr * 0.17, hz + hr * 0.15);
      t.rotation.x = Math.PI / 2 - 0.25;
      g.add(t);
    }
    faceZ = hz + hr * 1.2; faceY = hr * 1.6;
  }
  for (const [parts, mat] of [[fur, M.camel], [dark, M.camelDark], [cloth, M.cloth], [trim, M.clothTrim]]) { const m = merged(parts, mat); if (m) g.add(m); }
  g.userData.faceZ = faceZ;
  g.userData.faceY = faceY;
  return shadowed(g);
}

// The peacock's train: long feathers, each ending in an eye.
let featherTex = null;
const featherMat = () => featherTex || (featherTex = new T.MeshStandardMaterial({
  map: canvasTex(256, 32, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#1d6b3a'); gr.addColorStop(0.7, '#3f9e4d'); gr.addColorStop(1, '#7ac143');
    c.fillStyle = gr;
    c.beginPath(); c.moveTo(0, h * 0.4); c.quadraticCurveTo(w * 0.6, 0, w * 0.93, h * 0.08); c.lineTo(w * 0.93, h * 0.92); c.quadraticCurveTo(w * 0.6, h, 0, h * 0.6); c.fill();
    const ex = w * 0.86, ey = h / 2;
    for (const [r, col] of [[15, '#d4b13a'], [12, '#2fa35a'], [9, '#1aa3c9'], [6, '#173e9c'], [3.5, '#0b1030']]) {
      c.fillStyle = col; c.beginPath(); c.ellipse(ex, ey, r * 1.25, r, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#d4c890'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, ey); c.lineTo(w * 0.8, ey); c.stroke();
  }),
  alphaTest: 0.4, side: T.DoubleSide, roughness: 0.45, metalness: 0.15,
}));

// A giant peacock flying head-first at the pack, wings across every lane, its train behind.
function makePeacock(o, lanes, gap, lib) {
  const g = new T.Group();
  const { span, zc } = across(lanes, gap);
  const half = Math.max(span / 2 + 10, 64);
  const cy = o.h / 2 - 1;
  const body = mesh(new T.SphereGeometry(1, 20, 14), M.peaBlue, 22, cy, zc);
  body.scale.set(15, 7.5, 8.5);
  g.add(body);
  const neckCurve = new T.CatmullRomCurve3([v3(12, cy + 1, zc), v3(4, cy + 4, zc), v3(-5, cy + 7, zc)]);
  g.add(new T.Mesh(new T.TubeGeometry(neckCurve, 10, 3.2, 10), M.peaNeck));
  const head = new T.Group();
  head.position.set(-7, cy + 8, zc);
  head.add(mesh(new T.SphereGeometry(3.8, 14, 12), M.peaBlue));
  const beak = mesh(new T.ConeGeometry(1.2, 4.5, 8), M.beak, -5, -0.6, 0);
  beak.rotation.z = Math.PI / 2;
  head.add(beak);
  for (const s of [-1, 1]) {
    const patch = mesh(new T.SphereGeometry(1.4, 8, 6), M.white, -1.2, 0.8, s * 3.1);
    patch.scale.set(1.5, 0.7, 0.5);
    head.add(patch, mesh(new T.SphereGeometry(0.7, 8, 6), M.ink, -1.6, 0.9, s * 3.5));
  }
  // The crest: a fan of little plumes.
  for (let k = 0; k < 5; k++) {
    const a = (k - 2) * 0.22;
    const stalk = mesh(new T.CylinderGeometry(0.2, 0.2, 5, 4), M.ink, 0.5, 5, a * 6);
    stalk.rotation.set(a * 0.8, 0, 0.35);
    const tip = mesh(new T.SphereGeometry(0.8, 8, 6), M.peaNeck, -0.4, 7.4, a * 7.5);
    head.add(stalk, tip);
  }
  g.add(head);
  // Wings: a rufous inner panel on the shoulder, a dark outer one hinged at its tip.
  const wings = [];
  for (const side of [-1, 1]) {
    const L = half * 0.5;
    const inner = new T.Group();
    inner.position.set(8, cy + 2, zc + side * 5);
    inner.add(new T.Mesh(panel([[0, 0], [26, 0], [24, side * L], [4, side * L]]), M.peaWing));
    const outer = new T.Group();
    outer.position.set(0, 0, side * L);
    outer.add(new T.Mesh(panel([[4, 0], [24, 0], [20, side * L * 0.7], [10, side * L]]), M.peaWingTip));
    inner.add(outer);
    inner.userData = { side, outer };
    wings.push(inner);
    g.add(inner);
  }
  // The train: a long fan of feathers trailing behind, drooping slightly.
  const train = new T.Group();
  train.position.set(34, cy + 1, zc);
  const fm = featherMat();
  const N = 11, fl = 78;
  for (let k = 0; k < N; k++) {
    const a = (k / (N - 1) - 0.5) * 0.9;
    const f = new T.Mesh(new T.PlaneGeometry(fl * (0.85 + hash(o.id + k) * 0.25), 9).rotateX(-Math.PI / 2).translate(fl / 2, k * 0.05, 0), fm);
    f.rotation.y = a;
    train.add(f);
  }
  train.rotation.z = -0.1;
  g.add(train);
  shadowed(g);
  g.userData.animate = (now, sx) => {
    const ph = now / 1000 + o.id * 0.37;
    const flap = Math.sin(ph * 5.6), tip = Math.sin(ph * 5.6 - 0.8);
    for (const w of wings) {
      w.rotation.x = -w.userData.side * flap * 0.14;
      w.userData.outer.rotation.x = -w.userData.side * tip * 0.2;
    }
    head.position.y = cy + 8 + Math.sin(ph * 5.6 + 0.5) * 0.8;
    train.rotation.y = Math.sin(ph * 2.2) * 0.07;
    train.rotation.z = -0.1 + Math.sin(ph * 5.6 - 1.4) * 0.03;
  };
  return g;
}

function dune(v, w, h, d, mat) {
  const m = mesh(new T.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  m.scale.set(w, h, d);
  m.rotation.y = hash(v) * 0.6 - 0.3;
  return m;
}
// Far scenery: rolling dunes, and now and then a hill fort.
function tharFar(v) {
  const g = new T.Group();
  const w = 160 + hash(v + 1) * 200, h = 40 + hash(v + 2) * 70;
  g.add(dune(v, w, h, 90 + hash(v + 3) * 60, v % 2 ? M.sand : M.sand2));
  g.add(dune(v + 9, w * 0.6, h * 0.7, 70, v % 2 ? M.sand2 : M.sand).translateX(w * 0.6));
  if (v % 4 === 1) {
    // A fort on the crest: walls, round bastions with crenellations, a domed pavilion.
    const fort = new T.Group();
    fort.position.y = h * 0.82;
    const fw = 150, fh = 34;
    fort.add(mesh(new T.BoxGeometry(fw, fh, 40), M.fort, 0, fh / 2, 0));
    for (let k = 0; k < 4; k++) {
      const x = -fw / 2 + (k * fw) / 3, th = fh + 12 + hash(v + k) * 14;
      fort.add(mesh(new T.CylinderGeometry(11, 13, th, 10), M.fortDark, x, th / 2, 4));
      for (let c = 0; c < 8; c++) {
        const a = (c / 8) * Math.PI * 2;
        fort.add(mesh(new T.BoxGeometry(4, 5, 4), M.fortDark, x + Math.cos(a) * 10, th + 2.5, 4 + Math.sin(a) * 10));
      }
    }
    for (let c = -fw / 2 + 6; c < fw / 2; c += 10) fort.add(mesh(new T.BoxGeometry(5, 5, 5), M.fort, c, fh + 2.5, 18));
    const ch = new T.Group();
    ch.position.set(20, fh + 8, -6);
    for (const [x, z] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) ch.add(mesh(new T.CylinderGeometry(1.4, 1.4, 14, 6), M.fort, x, 0, z));
    ch.add(mesh(new T.BoxGeometry(22, 2, 22), M.fortDark, 0, 7, 0), mesh(hemi(11, 0.8), M.fort, 0, 8, 0));
    fort.add(ch);
    g.add(fort);
  }
  return g;
}
// Mid scenery: khejri trees with their flat, scraggly crowns.
function tharMid(v) {
  const g = new T.Group();
  const h = 26 + hash(v) * 20;
  const trunk = mesh(new T.CylinderGeometry(1.8, 3, h, 7), M.bark, 0, h / 2, 0);
  trunk.rotation.z = (hash(v + 1) - 0.5) * 0.3;
  g.add(trunk);
  const n = 3 + Math.floor(hash(v + 2) * 3);
  for (let i = 0; i < n; i++) {
    const c = mesh(new T.IcosahedronGeometry(9 + hash(v + i) * 6, 0), M.khejri, (hash(v + i * 3) - 0.5) * 26, h + hash(v + i * 5) * 6, (hash(v + i * 7) - 0.5) * 16);
    c.scale.y = 0.45;
    g.add(c);
  }
  return shadowed(g);
}

// ================================================================ KUTCH
// Salt heaps, hand-piled: a rough cone of salt with sparkling crystals.
function saltMound(rb, h) {
  const pts = [];
  for (let k = 0; k <= 7; k++) { const t = k / 7; pts.push(new T.Vector2(rb * Math.pow(1 - t, 0.55) + 0.01, h * t)); }
  const geo = new T.LatheGeometry(pts, 10);
  const p = geo.attributes.position;
  // Rough it up, by position so the lathe's seam stays closed.
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0.5 || y > h - 0.5) continue;
    const key = Math.round(x * 5) * 73856093 ^ Math.round(y * 5) * 19349663 ^ Math.round(z * 5) * 83492791;
    const k = 1 + (hash(key) - 0.5) * 0.22;
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}
// A row of salt heaps across the track, one per lane on a low bed of salt, with the odd
// shovel left standing in a heap.
function makeSaltHeaps(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const { span, zc } = across(lanes, gap);
  const salt = [], bed = [], glow = [];
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2, R = uw * 0.5;
    bed.push(alongZ(new T.CylinderGeometry(R * 0.85, R * 0.85, span, 10, 1)).scale(1, 0.45, 1).translate(cx, 0, zc));
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 3;
      salt.push(saltMound(R, h).rotateY(hash(o.v + l) * 3).translate(cx, 0, zl));
      // Smaller heaps between the lanes.
      const lz = Math.min(gap * 0.45, 14);
      for (const s of [-1, 1]) salt.push(saltMound(R * 0.8, h * (0.3 + hash(o.v + l * 3 + s) * 0.15)).translate(cx, 0, zl + s * lz));
      for (let k = 0; k < 5; k++) {
        const t = 0.15 + hash(o.v + l * 11 + k) * 0.6, a = hash(o.v + l * 13 + k * 3) * 6.28;
        const r = R * Math.pow(1 - t, 0.55) * 0.95;
        glow.push(new T.OctahedronGeometry(0.9 + hash(k + l) * 0.6, 0).translate(cx + Math.cos(a) * r, h * t, zl + Math.sin(a) * r));
      }
      if (hash(o.v * 7 + l + i) > 0.72) {
        const sh = new T.Group();
        sh.position.set(cx, h * 0.5, zl + R * 0.3);
        sh.rotation.set(0.5, hash(l) * 2, 0.35);
        sh.add(mesh(new T.CylinderGeometry(0.5, 0.5, h * 0.75, 6), M.wood, 0, h * 0.3, 0), mesh(new T.BoxGeometry(5, 6, 0.6), M.steel, 0, -h * 0.08, 0));
        g.add(sh);
      }
    }
  }
  for (const [parts, mat] of [[salt, M.salt], [bed, M.saltBed], [glow, M.saltGlow]]) { const m = merged(parts, mat); if (m) g.add(m); }
  return shadowed(g);
}

// One flamingo, flying with its neck stretched out ahead and its legs trailing behind.
function flamingo(cy, S, seed) {
  const f = new T.Group();
  const body = mesh(new T.SphereGeometry(1, 16, 12), M.pink, 24, cy, 0);
  body.scale.set(12, 6, 6.5);
  f.add(body);
  const neck = new T.CatmullRomCurve3([v3(14, cy + 1, 0), v3(4, cy + 2.5, 0), v3(-6, cy + 2, 0), v3(-11, cy + 2.6, 0)]);
  f.add(new T.Mesh(new T.TubeGeometry(neck, 12, 1.4, 8), M.pink));
  f.add(mesh(new T.SphereGeometry(2.5, 12, 10), M.pink, -13, cy + 3, 0));
  const beak = mesh(new T.ConeGeometry(1.1, 3.4, 8), M.beak, -16, cy + 2.4, 0);
  beak.rotation.z = Math.PI / 2 + 0.35;
  const tip = mesh(new T.ConeGeometry(0.75, 2.4, 8), M.ink, -18.4, cy + 1.4, 0);
  tip.rotation.z = Math.PI / 2 + 0.9;
  f.add(beak, tip);
  for (const s of [-1, 1]) f.add(mesh(new T.SphereGeometry(0.5, 6, 5), M.ink, -14, cy + 3.8, s * 2));
  // Legs straight out behind, with little feet.
  for (const s of [-1, 1]) {
    const leg = new T.Mesh(new T.CylinderGeometry(0.55, 0.55, 28, 6).rotateZ(Math.PI / 2 + 0.05), M.pinkDeep);
    leg.position.set(48, cy - 2.2, s * 1.6);
    const foot = mesh(new T.ConeGeometry(1.2, 2.5, 5), M.pinkDeep, 63, cy - 3, s * 1.6);
    foot.rotation.z = -Math.PI / 2;
    f.add(leg, foot);
  }
  f.add(mesh(new T.ConeGeometry(2.5, 6, 8), M.pinkDeep, 37, cy + 0.5, 0).rotateZ(-Math.PI / 2));
  // Wings: pink, with black flight feathers on the outer half.
  const wings = [];
  for (const side of [-1, 1]) {
    const inner = new T.Group();
    inner.position.set(19, cy + 2, side * 3);
    inner.add(new T.Mesh(panel([[0, 0], [14, 0], [12, side * S * 0.55], [1, side * S * 0.55]]), M.pinkWing));
    const outer = new T.Group();
    outer.position.set(0, 0, side * S * 0.55);
    outer.add(new T.Mesh(panel([[1, 0], [12, 0], [7, side * S * 0.45], [2, side * S * 0.5]]), M.blackWing));
    inner.add(outer);
    inner.userData = { side, outer };
    wings.push(inner);
    f.add(inner);
  }
  f.userData = { wings, ph: hash(seed) * 6.28 };
  return f;
}
// A flock: one flamingo per lane, all at the bird's height.
function makeFlamingos(o, lanes, gap) {
  const g = new T.Group();
  const cy = o.h / 2 - 1;
  const S = Math.min(gap * 0.5, 26);
  const flock = [];
  // A small pack gets a couple of extra birds further out, so it still reads as a flock.
  const n = Math.max(lanes, 3);
  for (let l = 0; l < n; l++) {
    const f = flamingo(cy, S, o.id * 13 + l);
    const extra = l >= lanes;
    f.position.set((hash(o.id * 7 + l) - 0.5) * 8 + (extra ? 30 + l * 14 : 0), extra ? 14 + l * 6 : 0, -l * gap);
    g.add(f);
    flock.push(f);
  }
  shadowed(g);
  g.userData.animate = (now) => {
    const t = now / 1000;
    for (const f of flock) {
      const ph = t * 6.2 + f.userData.ph;
      const flap = Math.sin(ph), tip = Math.sin(ph - 0.9);
      for (const w of f.userData.wings) {
        w.rotation.x = -w.userData.side * flap * 0.35;
        w.userData.outer.rotation.x = -w.userData.side * tip * 0.45;
      }
      f.children[0].position.y = cy + Math.sin(ph + 1.2) * 0.5;
    }
  };
  return g;
}

// The bhunga: a round, whitewashed mud hut with painted bands and a conical thatch roof.
function bhunga(v) {
  const g = new T.Group();
  const r = 11 + hash(v) * 4, h = 13 + hash(v + 1) * 4;
  g.add(mesh(new T.CylinderGeometry(r, r * 1.04, h, 18), M.hutWall, 0, h / 2, 0));
  g.add(mesh(new T.CylinderGeometry(r + 0.25, r + 0.25, 1.6, 18, 1, true), v % 2 ? M.hutBand : M.hutBand2, 0, h * 0.72, 0));
  g.add(mesh(new T.CylinderGeometry(r + 0.3, r * 1.04 + 0.3, 2, 18, 1, true), M.hutBand, 0, 1, 0));
  g.add(mesh(new T.BoxGeometry(6, 10, 1), M.door, 0, 5, r - 0.2));
  const roof = mesh(new T.ConeGeometry(r * 1.35, h * 0.95, 14), M.thatch, 0, h + h * 0.47, 0);
  g.add(roof, mesh(new T.SphereGeometry(1.4, 8, 6), M.hutBand, 0, h * 1.98, 0));
  return g;
}
function kutchFar(v) {
  const g = new T.Group();
  if (v % 3 === 0) {
    // A distant black hill on the salt.
    g.add(dune(v, 120 + hash(v) * 90, 22 + hash(v + 1) * 22, 60, M.hill));
  } else if (v % 3 === 1) {
    // A festival camp: white tents with flags.
    for (let k = 0; k < 5; k++) {
      const t = new T.Group();
      t.position.set(k * 34 + hash(v + k) * 8, 0, hash(v + k * 3) * 30);
      t.add(mesh(new T.ConeGeometry(14, 22, 6), M.tent, 0, 11, 0));
      t.add(mesh(new T.CylinderGeometry(0.4, 0.4, 10, 4), M.wood, 0, 26, 0), mesh(new T.PlaneGeometry(6, 4), M.flag, 3, 29, 0));
      g.add(t);
    }
  }
  return g;
}
function kutchMid(v) {
  const g = new T.Group();
  if (v % 3 === 2) {
    // A thorny scrub bush.
    for (let i = 0; i < 4; i++) {
      const b = mesh(new T.IcosahedronGeometry(5 + hash(v + i) * 4, 0), M.scrub, (hash(v + i * 3) - 0.5) * 16, 4, (hash(v + i * 5) - 0.5) * 10);
      b.scale.y = 0.6;
      g.add(b);
    }
  } else {
    const n = 1 + Math.floor(hash(v + 4) * 2);
    for (let i = 0; i < n; i++) g.add(bhunga(v + i * 17).translateX(i * 34).translateZ(-i * 18));
  }
  return shadowed(g);
}

// ================================================================ DELHI
// Sawhorse police barricades across the whole track, striped yellow and black, with an
// amber lamp blinking over every lane. A tall one gets a red and white board as well.
function makeBarricades(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const { front, back } = across(lanes, gap);
  const yel = [], blk = [], red = [], wht = [], feet = [], lamps = [];
  const STR = 7;
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2, half = uw * 0.42;
    const len = Math.hypot(half, h), ang = Math.atan2(half, h);
    for (const side of [-1, 1]) {
      let k = 0;
      for (let z = back; z < front - 0.01; z += STR, k++) {
        const zz = Math.min(STR, front - z);
        const b = new T.BoxGeometry(1.4, len, zz).rotateZ(side * ang).translate(cx + side * half / 2, h / 2, z + zz / 2);
        (k % 2 ? blk : yel).push(b);
      }
    }
    if (o.large) {
      let k = 0;
      const bw = half * 0.9;
      for (let z = back; z < front - 0.01; z += STR * 1.4, k++) {
        const zz = Math.min(STR * 1.4, front - z);
        (k % 2 ? wht : red).push(new T.BoxGeometry(bw, 5, zz).translate(cx, h * 0.42, z + zz / 2));
      }
    }
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap;
      feet.push(new T.BoxGeometry(uw * 0.95, 1.4, 3).translate(cx, 0.7, zl + 8));
      lamps.push(new T.SphereGeometry(1.7, 10, 8).translate(cx, h + 1.4, zl + (hash(o.v + l) - 0.5) * 6));
    }
    feet.push(new T.BoxGeometry(uw * 0.95, 1.4, 3).translate(cx, 0.7, back + 2));
  }
  for (const [parts, mat] of [[yel, M.yellow], [blk, M.black], [red, M.red], [wht, M.white], [feet, M.gray], [lamps, M.amber]]) { const m = merged(parts, mat); if (m) g.add(m); }
  return shadowed(g);
}

// A fighter-jet flypast: one jet per lane in formation, nose at the dinos, each trailing
// smoke in one colour of the tricolour (saffron, white, green), like a Republic Day flypast.
const SMOKE = ['#ff9933', '#ffffff', '#138808'].map((c) => [0.75, 0.5, 0.28].map((op) =>
  new T.MeshBasicMaterial({ color: c, transparent: true, opacity: op, depthWrite: false })));
const SMOKE_PUFFS = 16, SMOKE_LEN = 150;
function fighterJet(cy, S) {
  const j = new T.Group();
  // Fuselage: a lathed body from the pointed nose (-x) to the exhaust (+x).
  const prof = [[0, 0], [1.4, 3], [2.8, 8], [4, 14], [4.6, 24], [4.6, 36], [4.1, 44], [3.4, 47]].map(([r, y]) => new T.Vector2(r, y));
  const body = new T.LatheGeometry(prof, 16).rotateZ(-Math.PI / 2).translate(-4, cy, 0);
  j.add(new T.Mesh(body, M.jet));
  const canopy = mesh(new T.SphereGeometry(1, 14, 10), M.canopy, 10, cy + 3.4, 0);
  canopy.scale.set(7, 2.6, 2.6);
  j.add(canopy);
  // Delta wings out to the side, small canards up front, and the tail fin.
  for (const side of [-1, 1]) {
    j.add(new T.Mesh(panel([[14, 0], [40, 0], [38, side * S], [33, side * S]]).translate(0, cy - 0.8, side * 2), M.jetWing));
    j.add(new T.Mesh(panel([[8, 0], [14, 0], [13, side * S * 0.3]]).translate(0, cy + 0.5, side * 2), M.jetWing));
  }
  j.add(new T.Mesh(panel([[31, 0], [42, 0], [43, 11], [40, 11]]).rotateX(-Math.PI / 2).translate(0, cy + 3, 0), M.jetWing));
  // Afterburner glow (no shadow, added by the caller after shadowed()).
  const glow = mesh(new T.ConeGeometry(2.6, 7, 10), M.burner, 46.5, cy, 0);
  glow.rotation.z = -Math.PI / 2;
  return { j, glow };
}
function makeJets(o, lanes, gap) {
  const g = new T.Group();
  const cy = o.h / 2;
  const S = Math.min(gap * 0.42, 20);
  const jets = [];
  for (let l = 0; l < lanes; l++) {
    const { j, glow } = fighterJet(cy, S);
    j.position.set((hash(o.id * 3 + l) - 0.5) * 3, 0, -l * gap);
    // Counted from the back lane (highest on screen), so the flag reads saffron, white, green, top down.
    jets.push({ j, glow, smoke: [], col: (lanes - 1 - l) % 3, ph: hash(o.id * 5 + l) * 6.28 });
    g.add(j);
  }
  shadowed(g);
  const puffGeo = new T.IcosahedronGeometry(3.2, 1);
  for (const jt of jets) {
    jt.j.add(jt.glow);
    for (let k = 0; k < SMOKE_PUFFS; k++) {
      const m = new T.Mesh(puffGeo, SMOKE[jt.col][0]);
      m.userData.k = k / SMOKE_PUFFS;
      jt.smoke.push(m);
      jt.j.add(m);
    }
  }
  g.userData.animate = (now) => {
    const t = now / 1000;
    for (const jt of jets) {
      const ph = t * 1.6 + jt.ph;
      jt.j.rotation.x = Math.sin(ph) * 0.06; // a gentle wobble in the formation
      jt.j.position.y = Math.sin(ph * 1.3) * 0.8;
      jt.glow.scale.set(1, 0.8 + Math.random() * 0.5, 1);
      for (const m of jt.smoke) {
        const k = (m.userData.k + now / 420) % 1; // puffs stream back from the tail
        m.position.set(48 + k * SMOKE_LEN, cy + Math.sin(k * 9 + ph) * k * 2, Math.cos(k * 7 + ph) * k * 3);
        m.scale.setScalar(0.5 + k * 2.2);
        m.material = SMOKE[jt.col][Math.min(2, Math.floor(k * 3))];
      }
    }
  };
  return g;
}

// Far scenery: monuments, and blocks of flats with black water tanks on the roofs.
function indiaGate() {
  const g = new T.Group();
  for (const x of [-24, 24]) g.add(mesh(new T.BoxGeometry(18, 74, 20), M.sandstone, x, 37, 0));
  g.add(mesh(new T.BoxGeometry(70, 14, 20), M.sandstone, 0, 81, 0));
  g.add(mesh(new T.BoxGeometry(52, 10, 16), M.sandstone, 0, 93, 0));
  g.add(mesh(hemi(10, 0.5, 14), M.sandstone, 0, 98, 0));
  g.add(mesh(new T.BoxGeometry(32, 5, 22), M.concrete2, 0, 2.5, 0));
  return g;
}
function qutub() {
  const g = new T.Group();
  let y = 0, r = 15;
  const secs = [44, 34, 28, 22, 16];
  secs.forEach((h, i) => {
    const r2 = r * 0.8;
    g.add(mesh(new T.CylinderGeometry(r2, r, h, 14), i >= 3 ? M.marble : M.redstone, 0, y + h / 2, 0));
    y += h;
    g.add(mesh(new T.CylinderGeometry(r2 + 3, r2 + 1, 2.4, 14), M.sandstone, 0, y, 0));
    r = r2;
  });
  g.add(mesh(new T.CylinderGeometry(2.5, r, 8, 10), M.redstone, 0, y + 4, 0));
  return g;
}
function lotus() {
  const g = new T.Group();
  g.add(mesh(new T.CylinderGeometry(60, 64, 6, 24), M.concrete2, 0, 3, 0));
  for (const [n, rr, tilt, sc, y0] of [[9, 30, 0.55, 1, 6], [9, 18, 0.3, 0.85, 8]]) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + (rr < 20 ? Math.PI / n : 0);
      const p = new T.Group();
      p.position.set(Math.cos(a) * rr * 0.6, y0, Math.sin(a) * rr * 0.6);
      p.rotation.y = -a + Math.PI / 2;
      const petal = mesh(new T.SphereGeometry(1, 14, 10, 0, Math.PI), M.marble, 0, 22 * sc, 0);
      petal.scale.set(11 * sc, 24 * sc, 9 * sc);
      p.add(petal);
      p.rotation.x = tilt;
      g.add(p);
    }
  }
  return g;
}
function flats(v) {
  const g = new T.Group();
  const n = 2 + Math.floor(hash(v) * 3);
  let x = 0;
  for (let i = 0; i < n; i++) {
    const w = 34 + hash(v + i) * 30, h = 40 + hash(v + i * 3) * 70, d = 30 + hash(v + i * 5) * 20;
    g.add(mesh(new T.BoxGeometry(w, h, d), i % 2 ? M.concrete : M.concrete2, x, h / 2, 0));
    if (hash(v + i * 7) > 0.35) g.add(mesh(new T.CylinderGeometry(4, 4, 7, 10), M.tank, x + (hash(v + i) - 0.5) * w * 0.5, h + 3.5, 0));
    x += w + 4;
  }
  return g;
}
function delhiFar(v) {
  const k = v % 8;
  const g = k === 0 ? indiaGate() : k === 3 ? qutub() : k === 5 ? lotus() : flats(v);
  g.rotation.y = k === 0 || k === 5 ? 0 : hash(v) * 0.5;
  return g;
}
// Mid scenery: neem trees and parked auto-rickshaws.
function autoRickshaw() {
  const g = new T.Group();
  g.add(mesh(new T.BoxGeometry(26, 9, 16), M.autoGreen, 0, 8, 0));
  g.add(mesh(new T.BoxGeometry(10, 12, 12), M.autoGreen, -12, 12, 0));
  const roof = mesh(new T.CapsuleGeometry(8, 14, 4, 10), M.autoYellow, 1, 21, 0);
  roof.rotation.z = Math.PI / 2;
  roof.scale.set(0.35, 1, 1);
  g.add(roof);
  for (const x of [-8, 10]) for (const z of [-7, 7]) g.add(mesh(new T.CylinderGeometry(0.8, 0.8, 10, 6), M.black, x, 15, z));
  for (const [x, z] of [[-16, 0], [8, -8], [8, 8]]) {
    const w = mesh(new T.CylinderGeometry(3.4, 3.4, 2.4, 12), M.tyre, x, 3.4, z);
    w.rotation.x = Math.PI / 2;
    g.add(w);
  }
  return g;
}
function delhiMid(v) {
  if (v % 3 === 1) return shadowed(autoRickshaw());
  const g = new T.Group();
  const h = 22 + hash(v) * 14;
  g.add(mesh(new T.CylinderGeometry(2, 3, h, 7), M.bark, 0, h / 2, 0));
  for (let i = 0; i < 4; i++) g.add(mesh(new T.IcosahedronGeometry(12 + hash(v + i) * 5, 1), M.neem, (hash(v + i * 3) - 0.5) * 18, h + 6 + hash(v + i * 5) * 8, (hash(v + i * 7) - 0.5) * 12));
  return shadowed(g);
}

// Track-side markers: a post and something on top of it.
function postGeo(h) { return new T.CylinderGeometry(1.4, 1.6, h, 8).translate(0, h / 2, 0); }
function lampPostGeo() {
  return T.mergeGeometries([
    new T.CylinderGeometry(0.9, 1.4, 36, 8).translate(0, 18, 0),
    new T.BoxGeometry(9, 1, 1).translate(-4, 36, 0),
  ].map((g) => g.toNonIndexed()));
}

// Ground textures, scrolled with the track: Kutch's cracked salt crust, Thar's ripples.
function crackTex() {
  const t = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(150,160,170,0.55)'; c.lineWidth = 2;
    // Jittered hexagonal cells, wrapped so the texture tiles.
    const pts = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) pts.push([(i + (j % 2) * 0.5) * 51.2 + (hash(i * 9 + j) - 0.5) * 20, j * 51.2 + (hash(i + j * 7) - 0.5) * 20]);
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      let a = 1e9, b = 1e9;
      for (const [px, py] of pts) for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        const d = (x - px - ox) ** 2 + (y - py - oy) ** 2;
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      const e = Math.sqrt(b) - Math.sqrt(a);
      if (e < 2.5) { c.fillStyle = `rgba(150,160,172,${0.32 * (1 - e / 2.5)})`; c.fillRect(x, y, 2, 2); }
    }
  });
  t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}
function rippleTex() {
  const t = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(170,120,60,0.14)'; c.lineWidth = 3;
    for (let k = 0; k < 10; k++) {
      c.beginPath();
      for (let y = 0; y <= h; y += 8) { const x = k * 25.6 + Math.sin((y / h) * Math.PI * 4 + k) * 5; y ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }
  });
  t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}

// ================================================================ more materials
Object.assign(M, {
  // Kerala
  palmBark: std('#7a5a3a', { roughness: 1 }),
  palmCut: std('#d9b77e', { roughness: 0.9 }),
  coconut: std('#6b8f2a', { roughness: 0.7 }),
  coconutBrown: std('#6e4a2a', { roughness: 0.9 }),
  frond: std('#3f8a3a', { roughness: 0.9, side: T.DoubleSide, flatShading: true }),
  bank: std('#5f9a45', { roughness: 1, flatShading: true }),
  hull: std('#5a3a22', { roughness: 0.8 }),
  boatRoof: std('#c8a46a', { roughness: 1, flatShading: true }),
  net: new T.MeshBasicMaterial({ color: '#2b2b2b', wireframe: true, transparent: true, opacity: 0.6 }),
  kfBlue: std('#1f8fd6', { roughness: 0.35, metalness: 0.2 }),
  kfWing: std('#1478c2', { roughness: 0.4, metalness: 0.2, side: T.DoubleSide }),
  kfTip: std('#0c2f5a', { roughness: 0.5, side: T.DoubleSide }),
  kfBrown: std('#7a3214', { roughness: 0.6 }),
  kfBeak: std('#e2321c', { roughness: 0.35 }),
  // Ladakh
  stone: std('#8d8a84', { roughness: 1, flatShading: true }),
  stone2: std('#a7a196', { roughness: 1, flatShading: true }),
  mani: std('#f2eee6', { roughness: 0.9, flatShading: true }),
  flags: ['#1e5bd8', '#f5f5f5', '#d62828', '#2a9d4b', '#f6c90e'].map((c) => std(c, { roughness: 0.8, side: T.DoubleSide })),
  flagString: new T.LineBasicMaterial({ color: '#3a3a3a' }),
  rockMtn: std('#8f7f72', { roughness: 1, flatShading: true }),
  rockMtn2: std('#7c6e64', { roughness: 1, flatShading: true }),
  snow: std('#ffffff', { roughness: 0.7, flatShading: true }),
  gompa: std('#f4f1ea', { roughness: 0.9, flatShading: true }),
  maroon: std('#7a1f24', { roughness: 0.9, flatShading: true }),
  gold: std('#d4a72c', { roughness: 0.35, metalness: 0.6 }),
  poplar: std('#8aa63e', { roughness: 1, flatShading: true }),
  poplarGold: std('#d9a521', { roughness: 1, flatShading: true }),
  eagle: std('#4a3320', { roughness: 0.8 }),
  eagleWing: std('#3b2a1c', { roughness: 0.8, side: T.DoubleSide }),
  eagleCovert: std('#6b4a2c', { roughness: 0.8, side: T.DoubleSide }),
  eagleGold: std('#c9952f', { roughness: 0.7 }),
  eagleBeak: std('#f2c230', { roughness: 0.4 }),
  // Mumbai
  cart: std('#8a5a32', { roughness: 0.9 }),
  tiffin: std('#e3e7ea', { roughness: 0.3, metalness: 0.3 }),
  tetra: std('#9a9893', { roughness: 1, flatShading: true }),
  tower: ['#e8dcc4', '#d9c9b0', '#c7bfb5', '#f0e6d2', '#d8c3b3'].map((c) => std(c, { roughness: 0.95, flatShading: true })),
  windowLit: new T.MeshStandardMaterial({ color: '#3a3a44', emissive: '#ffd27a', emissiveIntensity: 0, roughness: 0.6 }),
  necklace: new T.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffcf6b', emissiveIntensity: 0.2, roughness: 0.4 }),
  basalt: std('#c9a46a', { roughness: 0.95, flatShading: true }),
  gull: std('#f7f7f5', { roughness: 0.6 }),
  gullWing: std('#a3acb5', { roughness: 0.6, side: T.DoubleSide }),
  gullTip: std('#1d1d22', { roughness: 0.6, side: T.DoubleSide }),
  // Varanasi
  terracotta: std('#b5562b', { roughness: 0.85 }),
  terracotta2: std('#c46a3a', { roughness: 0.85 }),
  potPaint: std('#f4ecd8', { roughness: 0.8 }),
  marigold: std('#ff9f1c', { roughness: 0.7 }),
  marigold2: std('#ffd23f', { roughness: 0.7 }),
  flame: new T.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ff9a1f', emissiveIntensity: 1.2, roughness: 0.3 }),
  ghat: std('#c9a07a', { roughness: 1, flatShading: true }),
  ghat2: std('#b48c66', { roughness: 1, flatShading: true }),
  shikhara: std('#d9772b', { roughness: 0.9, flatShading: true }),
  shikharaWhite: std('#efe6d6', { roughness: 0.9, flatShading: true }),
  oldHouse: ['#d9a066', '#e0b8a0', '#e8c98a', '#c98f6d'].map((c) => std(c, { roughness: 0.95, flatShading: true })),
  umbrella: std('#d8b46a', { roughness: 1, flatShading: true }),
  pigeon: std('#8d939c', { roughness: 0.7 }),
  pigeonNeck: std('#5d7d6e', { roughness: 0.3, metalness: 0.4 }),
  pigeonWing: std('#9aa1aa', { roughness: 0.7, side: T.DoubleSide }),
  pigeonBar: std('#3c4048', { roughness: 0.7, side: T.DoubleSide }),
  topGreen: std('#3fa34d'),
});

// A flock builder: one bird per lane (and a couple of extras for a small pack), each with
// a hinged pair of wings; `bird(cy, S, seed)` returns a group whose userData has wings.
function flock(o, lanes, gap, bird, { flap = 6, amp = 0.35, tipAmp = 0.45, spanK = 0.5, maxS = 26 } = {}) {
  const g = new T.Group();
  const cy = o.h / 2 - 1, S = Math.min(gap * spanK, maxS);
  const birds = [];
  const n = Math.max(lanes, 3);
  for (let l = 0; l < n; l++) {
    const b = bird(cy, S, o.id * 13 + l);
    const extra = l >= lanes;
    b.position.set((hash(o.id * 7 + l) - 0.5) * 8 + (extra ? 30 + l * 14 : 0), extra ? 14 + l * 6 : 0, -l * gap);
    g.add(b);
    birds.push(b);
  }
  shadowed(g);
  g.userData.animate = (now) => {
    const t = now / 1000;
    for (const b of birds) {
      const ph = t * flap + b.userData.ph;
      const f = Math.sin(ph), tip = Math.sin(ph - 0.9);
      for (const w of b.userData.wings) {
        w.rotation.x = -w.userData.side * f * amp;
        w.userData.outer.rotation.x = -w.userData.side * tip * tipAmp;
      }
      b.position.y = (b.userData.y0 ?? (b.userData.y0 = b.position.y)) + Math.sin(ph + 1.2) * 0.5;
    }
  };
  return g;
}
// Hinged wings for a bird: an inner panel and an outer one, each a list of [x, z] corners
// for the +z side (mirrored for -z).
function wingPair(f, x, y, innerPts, innerMat, outerPts, outerMat, hinge) {
  const wings = [];
  for (const side of [-1, 1]) {
    const inner = new T.Group();
    inner.position.set(x, y, side * 3);
    inner.add(new T.Mesh(panel(innerPts.map(([a, b]) => [a, side * b])), innerMat));
    const outer = new T.Group();
    outer.position.set(0, 0, side * hinge);
    outer.add(new T.Mesh(panel(outerPts.map(([a, b]) => [a, side * b])), outerMat));
    inner.add(outer);
    inner.userData = { side, outer };
    wings.push(inner);
    f.add(inner);
  }
  return wings;
}
// One giant bird across every lane (like the peacock): body, head and wings from `build`,
// flapping with the given beat.
function giantFlap(g, wings, o, rate, a1, a2, extra) {
  shadowed(g);
  g.userData.animate = (now) => {
    const ph = now / 1000 * rate + o.id * 0.37;
    const f = Math.sin(ph), tip = Math.sin(ph - 0.8);
    for (const w of wings) {
      w.rotation.x = -w.userData.side * f * a1;
      w.userData.outer.rotation.x = -w.userData.side * tip * a2;
    }
    if (extra) extra(ph);
  };
  return g;
}

// ================================================================ KERALA
// A ringed palm trunk, open at the top (capped by the cut).
function palmTrunk(h, r) {
  const pts = [];
  const rings = Math.max(4, Math.round(h / 3.2));
  for (let k = 0; k <= rings * 2; k++) {
    const t = k / (rings * 2);
    pts.push(new T.Vector2(r * (1 - t * 0.2) * (k % 2 ? 0.86 : 1), t * h));
  }
  return new T.LatheGeometry(pts, 10);
}
// The stump of a felled coconut palm in every lane, with coconuts lying at its feet.
function makePalmStumps(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const bark = [], cut = [], green = [], brown = [];
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2, R = uw * 0.5;
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 3;
      const sr = R * 0.72;
      bark.push(palmTrunk(h - 1.2, sr).translate(cx, 0, zl));
      cut.push(new T.CylinderGeometry(sr * 0.8, sr * 0.82, 1.2, 12).translate(cx, h - 0.6, zl));
      for (let k = 0; k < 3; k++) {
        const a = hash(o.v + l * 3 + k) * 6.28, d = sr + 1.6;
        const nut = new T.SphereGeometry(R * 0.3, 10, 8).scale(1, 0.9, 1).translate(cx + Math.cos(a) * d * 0.6, R * 0.27, zl + Math.sin(a) * d * 1.4);
        (k % 2 ? brown : green).push(nut);
      }
    }
  }
  for (const [parts, mat] of [[bark, M.palmBark], [cut, M.palmCut], [green, M.coconut], [brown, M.coconutBrown]]) { const m = merged(parts, mat); if (m) g.add(m); }
  return shadowed(g);
}

// A white-throated kingfisher: electric blue back and wings, chestnut head, big red beak.
function makeKingfisher(o, lanes, gap) {
  const g = new T.Group();
  const { span, zc } = across(lanes, gap);
  const half = Math.max(span / 2 + 10, 60);
  const cy = o.h / 2 - 1;
  const body = mesh(new T.SphereGeometry(1, 20, 14), M.kfBlue, 22, cy, zc);
  body.scale.set(13, 7.5, 8);
  const belly = mesh(new T.SphereGeometry(1, 16, 12), M.kfBrown, 21, cy - 2.6, zc);
  belly.scale.set(11, 5, 7);
  const head = mesh(new T.SphereGeometry(6.8, 16, 12), M.kfBrown, 5, cy + 3, zc);
  const throat = mesh(new T.SphereGeometry(1, 12, 10), M.white, 3, cy - 0.5, zc);
  throat.scale.set(4.5, 4, 5.5);
  const beak = mesh(new T.ConeGeometry(2.2, 15, 10), M.kfBeak, -8, cy + 2.4, zc);
  beak.rotation.z = Math.PI / 2;
  g.add(body, belly, head, throat, beak);
  for (const s of [-1, 1]) g.add(mesh(new T.SphereGeometry(1.2, 8, 6), M.ink, 1, cy + 5, zc + s * 5.6), mesh(new T.SphereGeometry(0.5, 6, 5), M.white, 0.4, cy + 5.4, zc + s * 6.4));
  g.add(new T.Mesh(panel([[32, -4], [46, -6], [46, 6], [32, 4]]).translate(0, cy + 1, zc), M.kfWing));
  const L = half * 0.5;
  const wings = [];
  for (const side of [-1, 1]) {
    const inner = new T.Group();
    inner.position.set(10, cy + 3, zc + side * 5);
    inner.add(new T.Mesh(panel([[0, 0], [24, 0], [22, side * L], [3, side * L]]), M.kfWing));
    inner.add(new T.Mesh(panel([[8, side * L * 0.5], [16, side * L * 0.5], [15, side * L * 0.8], [9, side * L * 0.8]]).translate(0, 0.2, 0), M.white));
    const outer = new T.Group();
    outer.position.set(0, 0, side * L);
    outer.add(new T.Mesh(panel([[3, 0], [22, 0], [16, side * L * 0.75], [8, side * L]]), M.kfTip));
    inner.add(outer);
    inner.userData = { side, outer };
    wings.push(inner);
    g.add(inner);
  }
  return giantFlap(g, wings, o, 8, 0.16, 0.22, (ph) => { head.position.y = cy + 3 + Math.sin(ph + 0.5) * 0.6; });
}

// A coconut palm: a leaning, ringed trunk and a crown of drooping fronds.
function coconutPalm(v, h) {
  const g = new T.Group();
  const lean = (hash(v) - 0.5) * 0.5;
  const top = v3(Math.sin(lean) * h * 0.4, h, (hash(v + 1) - 0.5) * 10);
  const curve = new T.QuadraticBezierCurve3(v3(0, 0, 0), v3(0, h * 0.5, 0), top);
  g.add(new T.Mesh(new T.TubeGeometry(curve, 8, 1.6, 7), M.palmBark));
  const n = 8;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + hash(v + k);
    const f = new T.Mesh(new T.ConeGeometry(3, 26, 4).scale(1, 1, 0.2).translate(0, 13, 0), M.frond);
    f.position.copy(top);
    f.rotation.set(0, a, 1.2 + hash(v + k * 3) * 0.5, 'YXZ');
    g.add(f);
  }
  for (let k = 0; k < 3; k++) g.add(mesh(new T.SphereGeometry(1.6, 8, 6), M.coconut, top.x + (k - 1) * 1.8, top.y - 2, top.z + 1));
  return g;
}
// Far: palm groves on the far shore of the backwater.
function keralaFar(v) {
  const g = new T.Group();
  const w = 180 + hash(v) * 160;
  const bank = mesh(new T.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.bank);
  bank.scale.set(w, 10, 70);
  g.add(bank);
  const n = 6 + Math.floor(hash(v + 1) * 5);
  for (let i = 0; i < n; i++) g.add(coconutPalm(v * 17 + i, 40 + hash(v + i) * 40).translateX((hash(v + i * 3) - 0.5) * w * 1.6).translateZ((hash(v + i * 5) - 0.5) * 60).translateY(6));
  return g;
}
// Mid, on the water: houseboats, canoes and Chinese fishing nets.
function houseboat(v) {
  const g = new T.Group();
  const hull = mesh(new T.CapsuleGeometry(8, 60, 4, 12), M.hull, 0, 2, 0);
  hull.rotation.z = Math.PI / 2;
  hull.scale.set(0.55, 1, 1);
  g.add(hull);
  // A curved thatched roof: half a cylinder lying along the boat.
  g.add(mesh(new T.CylinderGeometry(9, 9, 46, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), M.boatRoof, 0, 8, 0));
  g.add(mesh(new T.BoxGeometry(44, 5, 13), M.door, 0, 8, 0));
  for (const x of [-34, 34]) { const tip = mesh(new T.ConeGeometry(3, 10, 6), M.hull, x, 6, 0); tip.rotation.z = x > 0 ? -0.6 : 0.6; g.add(tip); }
  return g;
}
function canoe(v) {
  const g = new T.Group();
  const hull = mesh(new T.CapsuleGeometry(3, 28, 4, 10), M.hull, 0, 1.5, 0);
  hull.rotation.z = Math.PI / 2;
  hull.scale.set(0.5, 1, 1);
  const pole = mesh(new T.CylinderGeometry(0.4, 0.4, 30, 5), M.wood, 6, 10, 0);
  pole.rotation.z = 0.5;
  g.add(hull, pole);
  return g;
}
function fishingNet(v) {
  const g = new T.Group();
  g.add(mesh(new T.BoxGeometry(14, 4, 14), M.wood, 0, 2, 0));
  const arm = new T.Group();
  arm.position.set(0, 6, 0);
  arm.rotation.z = -0.55;
  arm.add(mesh(new T.CylinderGeometry(0.8, 0.8, 70, 6), M.wood, 0, 35, 0));
  // The net: a square frame hung from the end of the boom.
  const net = new T.Group();
  net.position.set(0, 70, 0);
  net.rotation.z = 0.55;
  for (const [x, z] of [[-14, -14], [14, -14], [14, 14], [-14, 14]]) {
    net.add(new T.Line(new T.BufferGeometry().setFromPoints([v3(0, 0, 0), v3(x, -30, z)]), M.flagString));
  }
  const mesh2 = mesh(new T.PlaneGeometry(28, 28, 6, 6), M.net, 0, -30, 0);
  mesh2.rotation.x = -Math.PI / 2;
  net.add(mesh2);
  arm.add(net);
  g.add(arm);
  for (let k = 0; k < 4; k++) g.add(mesh(new T.SphereGeometry(2, 6, 5), M.stone, -6 - k * 2, 3 + k * 3, 2));
  return g;
}
function keralaMid(v) {
  const k = v % 3;
  const m = k === 0 ? houseboat(v) : k === 1 ? canoe(v) : fishingNet(v);
  m.rotation.y = k === 2 ? hash(v) * 6 : (hash(v) - 0.5) * 0.4;
  return shadowed(m);
}

// ================================================================ LADAKH
// A mani cairn in every lane (flat stones, some painted white), a low mani wall joining
// them, and strings of prayer flags from cairn to cairn across the whole track.
function makeCairns(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const { span, zc, front, back } = across(lanes, gap);
  const st = [[], [], []];
  const flagParts = M.flags.map(() => []);
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2, R = uw * 0.5;
    st[0].push(alongZ(new T.BoxGeometry(R * 1.3, span, 5)).translate(cx, 2.5, zc));
    for (let z = back + 3; z < front - 2; z += 5.5) st[hash(o.v + z) > 0.5 ? 2 : 1].push(new T.DodecahedronGeometry(2.2, 0).scale(1.2, 0.6, 1.1).translate(cx, 5.4, z));
    const tops = [];
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 3;
      const n = o.large ? 7 : 5, th = h / n;
      const dz = Math.min(gap * 0.38, 13);
      for (let k = 0; k < n; k++) {
        const t = k / n, sc = 1 - t * 0.45;
        const s = new T.DodecahedronGeometry(1, 0).scale(R * 0.95 * sc, th * 0.62, dz * sc).rotateY(hash(o.v + l + k * 7) * 3).translate(cx + (hash(k + l) - 0.5) * 1.5, th * (k + 0.5), zl);
        st[k === n - 1 || hash(o.v * 3 + l * 11 + k) > 0.7 ? 2 : k % 2].push(s);
      }
      tops.push(v3(cx, h, zl));
    }
    // Prayer flags strung from the outer edges, over every cairn.
    const pts = [v3(cx, h * 0.55, front), ...tops, v3(cx, h * 0.55, back)];
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const curve = new T.QuadraticBezierCurve3(a, v3(cx, Math.min(a.y, b.y) - 4, (a.z + b.z) / 2), b);
      g.add(new T.Line(new T.BufferGeometry().setFromPoints(curve.getPoints(10)), M.flagString));
      const nf = Math.max(2, Math.round(Math.abs(a.z - b.z) / 4.5));
      for (let f = 1; f < nf; f++) {
        const p = curve.getPoint(f / nf);
        const flag = new T.PlaneGeometry(3.2, 3.8).translate(0, -1.9, 0).rotateY(0.9 + (hash(f + k * 7) - 0.5) * 0.6).translate(p.x, p.y, p.z);
        flagParts[(f + k) % 5].push(flag);
      }
    }
  }
  for (const [parts, mat] of [[st[0], M.stone], [st[1], M.stone2], [st[2], M.mani]]) { const m = merged(parts, mat); if (m) g.add(m); }
  shadowed(g);
  flagParts.forEach((parts, k) => { const m = merged(parts, M.flags[k]); if (m) g.add(m); });
  return g;
}

// A golden eagle soaring at the pack, broad fingered wings across every lane.
function makeEagle(o, lanes, gap) {
  const g = new T.Group();
  const { span, zc } = across(lanes, gap);
  const half = Math.max(span / 2 + 16, 70);
  const cy = o.h / 2 - 1;
  const body = mesh(new T.SphereGeometry(1, 18, 14), M.eagle, 22, cy, zc);
  body.scale.set(15, 7, 8.5);
  const head = mesh(new T.SphereGeometry(5.8, 14, 12), M.eagleGold, 5, cy + 2.5, zc);
  const beak = mesh(new T.ConeGeometry(2, 6, 8), M.eagleBeak, -1.6, cy + 2, zc);
  beak.rotation.z = Math.PI / 2;
  const hook = mesh(new T.ConeGeometry(1.1, 3.6, 6), M.ink, -4.6, cy + 1, zc);
  hook.rotation.z = Math.PI / 2 + 0.9;
  g.add(body, head, beak, hook);
  for (const s of [-1, 1]) g.add(mesh(new T.SphereGeometry(1, 8, 6), M.eagleBeak, 2.4, cy + 4.4, zc + s * 4.4), mesh(new T.SphereGeometry(0.55, 6, 5), M.ink, 1.9, cy + 4.5, zc + s * 5.1));
  g.add(new T.Mesh(panel([[34, -4], [52, -9], [52, 9], [34, 4]]).translate(0, cy + 0.5, zc), M.eagleWing));
  g.add(new T.Mesh(panel([[44, -7], [48, -8], [48, 8], [44, 7]]).translate(0, cy + 0.7, zc), M.white));
  const L = half * 0.5;
  const wings = [];
  for (const side of [-1, 1]) {
    const inner = new T.Group();
    inner.position.set(12, cy + 2, zc + side * 6);
    inner.add(new T.Mesh(panel([[0, 0], [26, 0], [24, side * L], [2, side * L]]), M.eagleCovert));
    const outer = new T.Group();
    outer.position.set(0, 0, side * L);
    // Primary feathers splayed like fingers at the tip.
    const fingers = [[2, 0], [24, 0], [22, L * 0.55], [19, L * 0.8], [16, L * 0.62], [13, L * 0.9], [10, L * 0.68], [7, L * 0.95], [4, L * 0.6]];
    outer.add(new T.Mesh(panel(fingers.map(([a, b]) => [a, side * b])), M.eagleWing));
    inner.add(outer);
    inner.userData = { side, outer };
    wings.push(inner);
    g.add(inner);
  }
  // Soaring: slow, shallow beats.
  return giantFlap(g, wings, o, 2.6, 0.12, 0.18, (ph) => { g.rotation.x = Math.sin(ph * 0.5) * 0.03; });
}

// Far: snow peaks, and now and then a white monastery climbing a ridge.
function ladakhFar(v) {
  const g = new T.Group();
  const n = 2 + Math.floor(hash(v) * 2);
  for (let i = 0; i < n; i++) {
    const r = 150 + hash(v + i) * 160, h = 200 + hash(v + i * 3) * 240;
    const x = (i - (n - 1) / 2) * r * 1.1 + (hash(v + i * 5) - 0.5) * 60;
    const z = -hash(v + i * 7) * 200;
    const mtn = mesh(new T.ConeGeometry(r, h, 7), i % 2 ? M.rockMtn : M.rockMtn2, x, h / 2, z);
    mtn.rotation.y = hash(v + i) * 3;
    const cap = mesh(new T.ConeGeometry(r * 0.36, h * 0.36, 7), M.snow, x, h - h * 0.18 + 0.5, z);
    cap.rotation.y = mtn.rotation.y;
    cap.scale.set(1.04, 1, 1.04);
    g.add(mtn, cap);
  }
  if (v % 4 === 1) {
    // A monastery on the near ridge: tiers of white buildings with a maroon band on top.
    const m = new T.Group();
    m.position.set(-60, 0, 120);
    m.add(dune(v, 140, 60, 80, M.rockMtn2));
    for (let k = 0; k < 5; k++) {
      const w = 40 + hash(v + k) * 30, hh = 14 + hash(v + k * 3) * 10;
      const x = (k - 2) * 22, y = 40 + k * 7 - Math.abs(k - 2) * 8;
      m.add(mesh(new T.BoxGeometry(w, hh, 26), M.gompa, x, y + hh / 2, 0));
      m.add(mesh(new T.BoxGeometry(w + 0.5, 3, 26.5), M.maroon, x, y + hh - 1.5, 0));
      for (let wi = 0; wi < 3; wi++) m.add(mesh(new T.BoxGeometry(3, 4, 0.5), M.ink, x - w / 3 + wi * w / 3, y + hh / 2, 13.3));
    }
    m.add(mesh(new T.ConeGeometry(3, 10, 8), M.gold, 0, 40 + 14 + 24 + 6, 0));
    g.add(m);
  }
  return g;
}
// A chorten (stupa): stepped white base, a dome, a spire and a golden finial.
function chortenGeo(s = 1) {
  return T.mergeGeometries([
    new T.BoxGeometry(14 * s, 4 * s, 14 * s).translate(0, 2 * s, 0),
    new T.BoxGeometry(11 * s, 3 * s, 11 * s).translate(0, 5.5 * s, 0),
    new T.BoxGeometry(8 * s, 3 * s, 8 * s).translate(0, 8.5 * s, 0),
    new T.SphereGeometry(5 * s, 14, 10).scale(1, 0.9, 1).translate(0, 13 * s, 0),
    new T.BoxGeometry(4 * s, 2 * s, 4 * s).translate(0, 18 * s, 0),
    new T.ConeGeometry(2 * s, 9 * s, 10).translate(0, 23 * s, 0),
  ].map((x) => x.toNonIndexed()));
}
function ladakhMid(v) {
  const g = new T.Group();
  if (v % 3 === 0) {
    g.add(new T.Mesh(chortenGeo(1.4), M.gompa));
    g.add(mesh(new T.SphereGeometry(1.6, 8, 6), M.gold, 0, 27.5 * 1.4, 0));
  } else {
    // A stand of poplars, green or turning gold.
    const n = 2 + Math.floor(hash(v) * 3);
    for (let i = 0; i < n; i++) {
      const h = 40 + hash(v + i) * 24;
      const x = i * 9 + (hash(v + i * 3) - 0.5) * 4;
      g.add(mesh(new T.CylinderGeometry(0.8, 1.2, h * 0.4, 5), M.bark, x, h * 0.2, 0));
      const c = mesh(new T.IcosahedronGeometry(5, 1), hash(v + i * 7) > 0.5 ? M.poplarGold : M.poplar, x, h * 0.62, 0);
      c.scale.set(1, h / 14, 1);
      g.add(c);
    }
  }
  return shadowed(g);
}

// ================================================================ MUMBAI
// A wooden crate texture: planks with dark gaps.
let crateMatC = null;
const crateMat = () => crateMatC || (crateMatC = new T.MeshStandardMaterial({
  map: canvasTex(64, 64, (c, w, h) => {
    c.fillStyle = '#b98a52'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#7a5632';
    for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 2);
    c.fillRect(0, 0, 4, h); c.fillRect(w - 4, 0, 4, h);
    c.fillStyle = 'rgba(0,0,0,0.12)';
    for (let k = 0; k < 30; k++) c.fillRect(hash(k) * w, hash(k + 9) * h, 8, 1);
  }),
  roughness: 0.9,
}));
// A dabbawala's handcart across the whole track, a stack of crates in every lane and the
// steel tiffins (dabbas) on top.
function makeDabbaCart(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const { span, zc, front, back } = across(lanes, gap);
  const wood = [], crates = [], steel = [], tyres = [];
  const bed = 7;
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2, R = uw * 0.5;
    wood.push(new T.BoxGeometry(uw * 0.95, 2, span).translate(cx, bed - 1, zc));
    for (const z of [back + 5, front - 5]) {
      tyres.push(new T.CylinderGeometry(bed - 1, bed - 1, 2, 16).rotateX(Math.PI / 2).translate(cx, bed - 1, z));
      wood.push(new T.CylinderGeometry(1.2, 1.2, 2.6, 8).rotateX(Math.PI / 2).translate(cx, bed - 1, z));
    }
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 3;
      const dz = Math.min(gap * 0.6, 20);
      const top = h - 6, nc = o.large ? 3 : 2, ch = (top - bed) / nc;
      for (let k = 0; k < nc; k++) crates.push(new T.BoxGeometry(uw * 0.86, ch - 0.6, dz * (1 - k * 0.08)).rotateY((hash(o.v + l + k) - 0.5) * 0.15).translate(cx, bed + ch * (k + 0.5), zl));
      // Two stacked tiffins on top, each with a lid knob.
      for (let t = 0; t < 2; t++) {
        const tz = zl + (t - 0.5) * dz * 0.45;
        steel.push(new T.CylinderGeometry(R * 0.38, R * 0.38, 2.4, 12).translate(cx, top + 1.3, tz), new T.CylinderGeometry(R * 0.38, R * 0.38, 2.4, 12).translate(cx, top + 3.9, tz));
        steel.push(new T.SphereGeometry(0.9, 8, 6).translate(cx, top + 5.4, tz));
      }
    }
  }
  for (const [parts, mat] of [[wood, M.cart], [crates, crateMat()], [steel, M.tiffin], [tyres, M.tyre]]) { const m = merged(parts, mat); if (m) g.add(m); }
  return shadowed(g);
}

// A seagull per lane: white body, grey wings with black tips, a yellow beak.
function seagull(cy, S, seed) {
  const f = new T.Group();
  const body = mesh(new T.SphereGeometry(1, 14, 10), M.gull, 22, cy, 0);
  body.scale.set(11, 5, 5.5);
  f.add(body, mesh(new T.SphereGeometry(3.8, 12, 10), M.gull, 9, cy + 2.4, 0));
  const beak = mesh(new T.ConeGeometry(1, 5, 8), M.eagleBeak, 3.6, cy + 1.8, 0);
  beak.rotation.z = Math.PI / 2;
  f.add(beak, mesh(new T.ConeGeometry(2.5, 8, 4), M.gull, 34, cy, 0).rotateZ(-Math.PI / 2));
  for (const s of [-1, 1]) f.add(mesh(new T.SphereGeometry(0.5, 6, 5), M.ink, 7, cy + 3.4, s * 3));
  // Long wings in a shallow "M": the inner part tilted up, the tip down.
  const wings = wingPair(f, 17, cy + 1.5, [[0, 0], [12, 0], [11, S * 0.5], [2, S * 0.5]], M.gullWing,
    [[2, 0], [11, 0], [6, S * 0.5], [3, S * 0.45]], M.gullWing, S * 0.5);
  for (const w of wings) {
    const tip = new T.Mesh(panel([[5, w.userData.side * S * 0.3], [8, w.userData.side * S * 0.36], [6, w.userData.side * S * 0.5], [3.5, w.userData.side * S * 0.45]]).translate(0, 0.1, 0), M.gullTip);
    w.userData.outer.add(tip);
  }
  f.userData = { wings, ph: hash(seed) * 6.28 };
  return f;
}

// Tetrapods along the sea wall.
function tetrapod(s) {
  const parts = [];
  const dirs = [[0, 1, 0], [0.94, -0.33, 0], [-0.47, -0.33, 0.82], [-0.47, -0.33, -0.82]];
  for (const d of dirs) {
    const c = new T.CylinderGeometry(1.6 * s, 3.2 * s, 8 * s, 7).translate(0, 4 * s, 0);
    c.applyQuaternion(new T.Quaternion().setFromUnitVectors(v3(0, 1, 0), v3(...d)));
    parts.push(c.toNonIndexed());
  }
  return T.mergeGeometries(parts);
}
function mumbaiMid(v) {
  const g = new T.Group();
  const n = 3 + Math.floor(hash(v) * 4);
  for (let i = 0; i < n; i++) {
    const m = new T.Mesh(tetrapod(0.9 + hash(v + i) * 0.4), M.tetra);
    m.position.set(i * 11 + (hash(v + i * 3) - 0.5) * 5, 3 + (i % 2) * 3, (hash(v + i * 5) - 0.5) * 8);
    m.rotation.set(hash(v + i) * 6, hash(v + i * 7) * 6, hash(v + i * 9) * 6);
    g.add(m);
  }
  return shadowed(g);
}
// Far: the skyline across the bay, lit windows at night, the Queen's Necklace of street
// lights along the shore, and now and then the Gateway of India.
function gateway() {
  const g = new T.Group();
  for (const x of [-26, 26]) g.add(mesh(new T.BoxGeometry(22, 60, 24), M.basalt, x, 30, 0));
  g.add(mesh(new T.BoxGeometry(76, 18, 26), M.basalt, 0, 69, 0));
  for (const x of [-34, -12, 12, 34]) {
    g.add(mesh(new T.CylinderGeometry(5, 5, 16, 8), M.basalt, x, 86, 0));
    g.add(mesh(hemi(5, 1.1, 10), M.basalt, x, 94, 0));
  }
  g.add(mesh(hemi(14, 0.7, 14), M.basalt, 0, 78, 0));
  return g;
}
function mumbaiFar(v) {
  const g = v % 8 === 0 ? gateway() : new T.Group();
  const win = [];
  if (v % 8 !== 0) {
    const n = 3 + Math.floor(hash(v) * 4);
    let x = 0;
    for (let i = 0; i < n; i++) {
      const w = 26 + hash(v + i) * 26, h = 60 + hash(v + i * 3) * 170, d = 28;
      g.add(mesh(new T.BoxGeometry(w, h, d), M.tower[(v + i) % M.tower.length], x, h / 2, 0));
      if (hash(v + i * 5) > 0.5) g.add(mesh(new T.CylinderGeometry(w * 0.32, w * 0.4, 14, 10), M.tower[(v + i + 1) % M.tower.length], x, h + 7, 0));
      for (let wy = 10; wy < h - 6; wy += 10) for (let wx = -w / 2 + 5; wx < w / 2 - 3; wx += 7) {
        if (hash(v * 31 + i * 7 + wx * 3 + wy) > 0.55) win.push(new T.BoxGeometry(3, 4, 0.6).translate(x + wx, wy, d / 2 + 0.3));
      }
      x += w + 6;
    }
    const m = merged(win, M.windowLit);
    if (m) g.add(m);
  }
  const lamps = [];
  for (let x = -60; x < 220; x += 9) lamps.push(new T.SphereGeometry(1.8, 6, 5).translate(x, 3, 40));
  g.add(merged(lamps, M.necklace));
  return g;
}

// ================================================================ VARANASI
// A clay pot (matka): round body, a narrow neck and a lip, with a painted band.
function potGeo(r, h) {
  const prof = [[0, 0], [0.62, 0.02], [0.92, 0.22], [1, 0.45], [0.86, 0.7], [0.52, 0.85], [0.42, 0.92], [0.52, 0.98], [0.48, 1], [0.36, 1]];
  return new T.LatheGeometry(prof.map(([a, b]) => new T.Vector2(a * r, b * h)), 14);
}
// Matkas stacked in every lane, a row of lit diyas along the ground between them and
// marigold garlands strung across the track.
function makeMatkas(o, lanes, gap) {
  const g = new T.Group();
  const uw = o.large ? 24 : 16;
  const { front, back } = across(lanes, gap);
  const pot1 = [], pot2 = [], band = [], diya = [], flame = [], mari = [[], []];
  for (let i = 0; i < o.n; i++) {
    const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 4 : 0);
    const cx = i * (uw + 2) + uw / 2, R = uw * 0.5;
    const tops = [];
    for (let l = 0; l < lanes; l++) {
      const zl = -l * gap + (hash(o.v + l * 5 + i) - 0.5) * 3;
      const h1 = h * 0.56, h2 = h - h1 + 2;
      pot1.push(potGeo(R * 0.98, h1).translate(cx, 0, zl));
      band.push(new T.CylinderGeometry(R * 0.995, R * 0.995, 1.4, 14, 1, true).translate(cx, h1 * 0.45, zl));
      (hash(o.v + l) > 0.5 ? pot2 : pot1).push(potGeo(R * 0.72, h2).translate(cx, h1 - 2, zl));
      band.push(new T.CylinderGeometry(R * 0.725, R * 0.725, 1.1, 14, 1, true).translate(cx, h1 - 2 + h2 * 0.45, zl));
      tops.push(v3(cx, h1 * 0.92, zl));
    }
    for (let z = back + 3; z < front - 2; z += 7) {
      if (tops.some((t) => Math.abs(t.z - z) < R * 1.1)) continue;
      diya.push(new T.SphereGeometry(2.4, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(cx + (hash(z) - 0.5) * R, 2.4, z));
      flame.push(new T.ConeGeometry(0.8, 2.6, 6).translate(cx + (hash(z) - 0.5) * R, 3.6, z));
    }
    // Garlands of marigolds sagging from pot to pot.
    const pts = [v3(cx, 2, front), ...tops, v3(cx, 2, back)];
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const curve = new T.QuadraticBezierCurve3(a, v3(cx + R * 0.9, Math.min(a.y, b.y) - 5, (a.z + b.z) / 2), b);
      const nf = Math.max(3, Math.round(Math.abs(a.z - b.z) / 2.2));
      for (let f = 0; f <= nf; f++) { const p = curve.getPoint(f / nf); mari[f % 2].push(new T.IcosahedronGeometry(1.1, 0).translate(p.x, p.y, p.z)); }
    }
  }
  for (const [parts, mat] of [[pot1, M.terracotta], [pot2, M.terracotta2], [band, M.potPaint], [diya, M.terracotta2], [mari[0], M.marigold], [mari[1], M.marigold2]]) { const m = merged(parts, mat); if (m) g.add(m); }
  shadowed(g);
  const fl = merged(flame, M.flame);
  if (fl) g.add(fl);
  return g;
}

// A pigeon per lane: plump and grey, an iridescent neck, dark bars on the wings.
function pigeon(cy, S, seed) {
  const f = new T.Group();
  const body = mesh(new T.SphereGeometry(1, 14, 10), M.pigeon, 22, cy, 0);
  body.scale.set(10, 6, 6.5);
  const neck = mesh(new T.SphereGeometry(4.6, 12, 10), M.pigeonNeck, 13, cy + 1.5, 0);
  const head = mesh(new T.SphereGeometry(3.4, 12, 10), M.pigeon, 8.5, cy + 4, 0);
  const beak = mesh(new T.ConeGeometry(0.8, 3, 6), M.ink, 4.6, cy + 3.5, 0);
  beak.rotation.z = Math.PI / 2;
  f.add(body, neck, head, beak);
  for (const s of [-1, 1]) f.add(mesh(new T.SphereGeometry(0.7, 6, 5), M.eagleBeak, 7.6, cy + 5, s * 2.6));
  f.add(new T.Mesh(panel([[30, -3], [40, -5], [40, 5], [30, 3]]).translate(0, cy + 0.5, 0), M.pigeonWing));
  f.add(new T.Mesh(panel([[37, -4.6], [40, -5], [40, 5], [37, 4.6]]).translate(0, cy + 0.6, 0), M.pigeonBar));
  const wings = wingPair(f, 16, cy + 2.5, [[0, 0], [12, 0], [11, S * 0.55], [1, S * 0.55]], M.pigeonWing,
    [[1, 0], [11, 0], [7, S * 0.45], [2, S * 0.5]], M.pigeonWing, S * 0.55);
  for (const w of wings) w.add(new T.Mesh(panel([[6, w.userData.side * S * 0.15], [8, w.userData.side * S * 0.15], [8, w.userData.side * S * 0.5], [6, w.userData.side * S * 0.5]]).translate(0, 0.15, 0), M.pigeonBar));
  f.userData = { wings, ph: hash(seed) * 6.28 };
  return f;
}

// A temple spire (shikhara): a ribbed, bulging spire with a pot finial.
function shikhara(r, h, mat) {
  const pts = [];
  for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(new T.Vector2(r * Math.sin(Math.PI * (0.5 + t * 0.5)) * (1 - t * 0.15) + 0.01, t * h)); }
  const g = new T.Group();
  g.add(new T.Mesh(ribbed(new T.LatheGeometry(pts, 16), 8, 0.12), mat));
  g.add(mesh(new T.SphereGeometry(r * 0.16, 8, 6), M.gold, 0, h + r * 0.1, 0));
  g.add(mesh(new T.ConeGeometry(r * 0.08, r * 0.4, 6), M.gold, 0, h + r * 0.4, 0));
  return g;
}
// Far: the ghats: broad steps up from the river, old houses and temple spires along the top,
// and straw umbrellas on the steps.
function varanasiFar(v) {
  const g = new T.Group();
  const w = 200 + hash(v) * 120;
  for (let k = 0; k < 8; k++) g.add(mesh(new T.BoxGeometry(w, 4, 40 - k * 4), k % 2 ? M.ghat : M.ghat2, 0, k * 4 + 2, -k * 4));
  const n = 3 + Math.floor(hash(v + 1) * 3);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1) - 0.5) * w * 0.85 + (hash(v + i) - 0.5) * 20;
    if (hash(v + i * 7) > 0.55) {
      const s = shikhara(12 + hash(v + i) * 6, 50 + hash(v + i * 3) * 50, hash(v + i * 5) > 0.5 ? M.shikhara : M.shikharaWhite);
      s.position.set(x, 32, -30);
      g.add(s, mesh(new T.BoxGeometry(30, 14, 26), M.ghat2, x, 39, -30));
    } else {
      const hh = 30 + hash(v + i * 3) * 50;
      g.add(mesh(new T.BoxGeometry(34 + hash(v + i) * 14, hh, 26), M.oldHouse[(v + i) % M.oldHouse.length], x, 32 + hh / 2, -30));
    }
  }
  for (let k = 0; k < 5; k++) {
    const u = new T.Group();
    u.position.set((hash(v + k * 11) - 0.5) * w * 0.8, 4 + Math.floor(hash(v + k) * 4) * 4, 10 - Math.floor(hash(v + k) * 4) * 4);
    u.add(mesh(new T.CylinderGeometry(0.5, 0.5, 14, 5), M.wood, 0, 7, 0), mesh(new T.ConeGeometry(11, 4, 12), M.umbrella, 0, 15, 0));
    g.add(u);
  }
  return g;
}
// Mid, on the river: wooden rowboats, and little floating diyas.
function varanasiMid(v) {
  const g = new T.Group();
  if (v % 3 === 2) {
    for (let k = 0; k < 7; k++) {
      const d = new T.Group();
      d.position.set((hash(v + k) - 0.5) * 40, 0.5, (hash(v + k * 3) - 0.5) * 30);
      d.add(mesh(new T.SphereGeometry(2, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.marigold, 0, 1.6, 0), mesh(new T.ConeGeometry(0.7, 2.2, 6), M.flame, 0, 2.6, 0));
      g.add(d);
    }
    return g;
  }
  const hull = mesh(new T.CapsuleGeometry(5, 30, 4, 10), M.hull, 0, 2, 0);
  hull.rotation.z = Math.PI / 2;
  hull.scale.set(0.5, 1, 1);
  g.add(hull);
  for (const x of [-8, 0, 8]) g.add(mesh(new T.BoxGeometry(1.5, 1, 9), M.wood, x, 4.5, 0));
  const oar = mesh(new T.CylinderGeometry(0.35, 0.35, 22, 5), M.wood, 4, 6, 6);
  oar.rotation.set(0.9, 0, 0.3);
  g.add(oar);
  g.rotation.y = (hash(v) - 0.5) * 0.6;
  return shadowed(g);
}
// A brass lamp post for the ghats.
function aartiPostGeo() { return postGeo(18); }

// ================================================================ the themes
export function makeThemes(lib) {
  return {
    desert: {
      day: lib.DAY, night: lib.NIGHT,
      ground: (o, l, g) => lib.makeSleepingCactus(o, l, g),
      flyer: (o, l, g) => lib.makeDragon(o, l, g),
      far: (v) => lib.mesaGroup(v), mid: (v) => lib.uprightCactus(v),
      post: { geo: () => postGeo(16), mat: lib.MAT.post, topY: 17, topMat: lib.MAT.postTop },
      pebble: '#a8875a', clouds: 0.4, cloudCol: '#ffffff', moon: 1,
    },
    thar: {
      day: { sky: '#f1c894', horizon: '#fde4c0', ground: '#efd5aa', track: '#e2c08e', hemi: 1.1, sun: 2.5, sunCol: '#fff0dc' },
      night: { sky: '#1b1233', horizon: '#46305a', ground: '#5a4562', track: '#4d3a57', hemi: 0.45, sun: 0.8, sunCol: '#b9a3ff' },
      ground: (o, l, g) => makeSleepingCamel(o, l, g, lib),
      flyer: (o, l, g) => makePeacock(o, l, g, lib),
      far: tharFar, mid: tharMid,
      post: { geo: () => postGeo(16), mat: M.postWood, topY: 17, topMat: M.topSaffron },
      pebble: '#c3904c', clouds: 0.6, cloudCol: '#fff3e2', moon: 1.2,
      groundTex: rippleTex, groundTile: 220,
    },
    kutch: {
      day: { sky: '#9fd3f2', horizon: '#eef6fb', ground: '#f3f5f6', track: '#e2e7eb', hemi: 1.0, sun: 2.3, sunCol: '#ffffff' },
      night: { sky: '#0b1636', horizon: '#26386a', ground: '#a9bde2', track: '#94a9d2', hemi: 0.8, sun: 1.0, sunCol: '#cfe0ff' },
      ground: (o, l, g) => makeSaltHeaps(o, l, g),
      flyer: (o, l, g) => makeFlamingos(o, l, g),
      far: kutchFar, mid: kutchMid,
      post: { geo: () => postGeo(16), mat: M.postWhite, topY: 17, topMat: M.topBlue },
      pebble: '#ffffff', clouds: 0.78, cloudCol: '#ffffff', moon: 2,
      groundTex: crackTex, groundTile: 150,
      update(now, night) { M.saltGlow.emissiveIntensity = 0.25 + night * 0.9; },
    },
    delhi: {
      day: { sky: '#b8c8d2', horizon: '#e4d2b2', ground: '#d2c4aa', track: '#86807a', hemi: 1.1, sun: 2.3, sunCol: '#ffe2b8' },
      night: { sky: '#16152b', horizon: '#4b3349', ground: '#3c3842', track: '#2b2a30', hemi: 0.45, sun: 0.7, sunCol: '#ffb070' },
      ground: (o, l, g) => makeBarricades(o, l, g),
      flyer: (o, l, g) => makeJets(o, l, g),
      far: delhiFar, mid: delhiMid,
      post: { geo: lampPostGeo, mat: M.postMetal, topY: 34.5, topX: -8, topMat: M.lamp, topR: 2.4 },
      pebble: '#6f6a64', clouds: 0.45, cloudCol: '#e2d9cc', moon: 1,
      update(now, night) {
        M.amber.emissiveIntensity = Math.floor(now / 450) % 2 ? 0.15 : 1.4;
        M.lamp.emissiveIntensity = night * 2.2;
      },
    },
    kerala: {
      day: { sky: '#a3cfdc', horizon: '#e4f0e6', ground: '#86b45f', track: '#b98d5b', hemi: 1.15, sun: 2.2, sunCol: '#fff6e6' },
      night: { sky: '#0f1d2e', horizon: '#22384a', ground: '#2d4a3a', track: '#4a3a3a', hemi: 0.5, sun: 0.7, sunCol: '#a9c3ff' },
      ground: (o, l, g) => makePalmStumps(o, l, g),
      flyer: (o, l, g) => makeKingfisher(o, l, g),
      far: keralaFar, mid: keralaMid,
      water: { day: '#3e8a90', night: '#0f2a33', near: 40, far: 520 },
      post: { geo: () => postGeo(16), mat: M.postWood, topY: 17, topMat: M.topGreen },
      pebble: '#a0522d', clouds: 0.22, cloudCol: '#e9eef2', moon: 1,
    },
    ladakh: {
      day: { sky: '#3f7fd6', horizon: '#c4dcf4', ground: '#cbb999', track: '#b39d7c', hemi: 1.05, sun: 2.8, sunCol: '#ffffff' },
      night: { sky: '#070d26', horizon: '#1d2a55', ground: '#4a4f6a', track: '#3e4260', hemi: 0.5, sun: 0.9, sunCol: '#c9d6ff' },
      ground: (o, l, g) => makeCairns(o, l, g),
      flyer: (o, l, g) => makeEagle(o, l, g),
      far: ladakhFar, mid: ladakhMid,
      post: { geo: () => chortenGeo(0.62), mat: M.gompa, topY: 17.6, topMat: M.gold, topR: 1.2 },
      pebble: '#7d746a', clouds: 0.55, cloudCol: '#ffffff', moon: 1.2,
    },
    mumbai: {
      day: { sky: '#f6b27e', horizon: '#ffe1bf', ground: '#d3c7b4', track: '#9c938a', hemi: 1.1, sun: 2.3, sunCol: '#ffd2a6' },
      night: { sky: '#0d1430', horizon: '#3a2a4a', ground: '#35343e', track: '#2a2a31', hemi: 0.45, sun: 0.7, sunCol: '#ffb070' },
      ground: (o, l, g) => makeDabbaCart(o, l, g),
      flyer: (o, l, g) => flock(o, l, g, seagull, { flap: 4.2, amp: 0.3, tipAmp: 0.4, spanK: 0.55, maxS: 28 }),
      far: mumbaiFar, mid: mumbaiMid, midZ: [34, 12],
      water: { day: '#3d7ea6', night: '#0b1a30', near: 50, far: 520 },
      post: { geo: lampPostGeo, mat: M.postMetal, topY: 34.5, topX: -8, topMat: M.lamp, topR: 2.4 },
      pebble: '#8a8378', clouds: 0.5, cloudCol: '#ffe6d0', moon: 1,
      update(now, night) {
        M.lamp.emissiveIntensity = night * 2.2;
        M.windowLit.emissiveIntensity = night * 1.6;
        M.necklace.emissiveIntensity = 0.2 + night * 2.4;
      },
    },
    varanasi: {
      day: { sky: '#f2a65e', horizon: '#ffdfb0', ground: '#d4ad85', track: '#bb9064', hemi: 1.1, sun: 2.4, sunCol: '#ffc98a' },
      night: { sky: '#120f2b', horizon: '#3d2440', ground: '#3e3446', track: '#342c3c', hemi: 0.45, sun: 0.7, sunCol: '#ffb070' },
      ground: (o, l, g) => makeMatkas(o, l, g),
      flyer: (o, l, g) => flock(o, l, g, pigeon, { flap: 9, amp: 0.45, tipAmp: 0.5, spanK: 0.45, maxS: 20 }),
      far: varanasiFar, mid: varanasiMid, midZ: [80, 200],
      water: { day: '#6f9fa8', night: '#14203a', near: 40, far: 560 },
      post: { geo: aartiPostGeo, mat: M.postWood, topY: 19, topMat: M.flame, topR: 1.8 },
      pebble: '#9c7a58', clouds: 0.55, cloudCol: '#ffe9d2', moon: 1,
      update(now, night) { M.flame.emissiveIntensity = 0.8 + night * 1.8 + Math.sin(now / 90) * 0.15; },
    },
  };
}
