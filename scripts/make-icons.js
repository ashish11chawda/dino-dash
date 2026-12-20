// Rasterises the Dino Dash icon (same shapes as the in-game dino) into PNGs. No dependencies.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BG = [63, 163, 77], BODY = hex('#f6f0e1');
const DARK = mix(BODY, [0, 0, 0], 0.35), LIGHT = mix(BODY, [255, 255, 255], 0.55);
function hex(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(a, b, t) { return a.map((v, i) => Math.round(v * (1 - t) + b[i] * t)); }

const rect = (x, y, w, h, c) => ({ k: 'rr', x, y, w, h, r: 0, c });
const rr = (x, y, w, h, r, c) => ({ k: 'rr', x, y, w, h, r, c });
const tri = (ax, ay, bx, by, cx, cy, c) => ({ k: 'tri', p: [ax, ay, bx, by, cx, cy], c });
const circ = (x, y, r, c) => ({ k: 'c', x, y, r, c });

// Dino in local coords (feet at y=0, y negative upward); painter's order.
const DINO = [
  tri(9, -31, -6, -21, 9, -16, DARK),
  rect(12, -14, 6, 14, DARK), rect(12, -3, 9, 3, DARK), rect(23, -14, 6, 14, DARK), rect(23, -3, 9, 3, DARK),
  ...[0, 1, 2].map((i) => tri(8 + i * 6, -35 + i * 2, 10 + i * 6, -42 + i * 2, 13 + i * 6, -35 + i * 2, DARK)),
  tri(23, -46, 26, -51, 30, -46, DARK),
  rr(6, -38, 28, 26, 9, BODY), rr(17, -30, 13, 16, 6, LIGHT), rr(21, -48, 23, 17, 6, BODY),
  rect(30, -25, 8, 3, BODY), rect(36, -25, 2, 5, BODY),
  circ(36, -42, 3.4, [255, 255, 255]), circ(37, -42, 1.7, [27, 27, 27]),
  rect(34, -35, 10, 1.5, DARK),
];

function inside(s, x, y) {
  if (s.k === 'c') return (x - s.x) ** 2 + (y - s.y) ** 2 <= s.r * s.r;
  if (s.k === 'tri') {
    const [ax, ay, bx, by, cx, cy] = s.p;
    const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
    const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
    const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  }
  if (x < s.x || x > s.x + s.w || y < s.y || y > s.y + s.h) return false;
  const r = s.r;
  if (!r) return true;
  const qx = Math.min(Math.max(x, s.x + r), s.x + s.w - r), qy = Math.min(Math.max(y, s.y + r), s.y + s.h - r);
  return (x - qx) ** 2 + (y - qy) ** 2 <= r * r;
}

function render(size, dinoFrac, groundLine) {
  // Dino bounds: x -6..44, y -51..0
  const scale = (size * dinoFrac) / 51;
  const ox = size / 2 - 19 * scale, oy = size / 2 + 25.5 * scale;
  const shapes = [...DINO];
  if (groundLine) shapes.unshift(rect(-60, 0, 160, 2.2, DARK));
  const px = Buffer.alloc(size * size * 3);
  const S = 4;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const x = (i + (sx + 0.5) / S - ox) / scale, y = (j + (sy + 0.5) / S - oy) / scale;
      let c = BG;
      for (let k = shapes.length - 1; k >= 0; k--) if (inside(shapes[k], x, y)) { c = shapes[k].c; break; }
      r += c[0]; g += c[1]; b += c[2];
    }
    const o = (j * size + i) * 3;
    px[o] = r / (S * S); px[o + 1] = g / (S * S); px[o + 2] = b / (S * S);
  }
  return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgb) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 3 + 1)] = 0; rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const out = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(out, { recursive: true });
const jobs = [['icon-192.png', 192, 0.62, true], ['icon-512.png', 512, 0.62, true], ['maskable-512.png', 512, 0.46, true], ['apple-touch-icon.png', 180, 0.58, true]];
for (const [name, size, frac, ground] of jobs) fs.writeFileSync(path.join(out, name), render(size, frac, ground));
console.log('icons written to', out);
