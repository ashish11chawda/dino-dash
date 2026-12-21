// Dino Dash — canvas drawing. Logical height is fixed; logical width follows the screen.
(function () {
  'use strict';
  const C = window.DinoCore;
  // A racer's entry in the live standings: crashed out ✕, finished 🏁, knocked down 💫.
  const standing = (p) => (!p.alive ? '✕ ' : p.finishTick >= 0 ? '🏁 ' : p.stunned ? '💫 ' : '') + p.score;
  const VIEW_H = 260;
  const GROUND = 205;

  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
  }
  const shade = (hex, t) => (t < 0 ? mix(hex, '#000000', -t) : mix(hex, '#ffffff', t));
  const hash = (n) => { n = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }
  function tri(ctx, ax, ay, bx, by, cx, cy) {
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill();
  }

  // Origin at the dino's feet (left edge), y grows downward like the canvas.
  function drawDino(ctx, x, groundY, d, color, frame, alpha) {
    const dark = shade(color, -0.35), light = shade(color, 0.55);
    const airborne = d.y > 0.5;
    const ducking = d.duck && !airborne;
    const dead = !d.alive;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(Math.round(x), Math.round(groundY - d.y));
    const step = airborne || dead ? -1 : frame % 2;

    if (ducking) {
      ctx.fillStyle = dark;
      tri(ctx, 4, -20, -9, -13, 4, -9);
      ctx.fillRect(10, step === 0 ? -9 : -8, 6, step === 0 ? 6 : 8);
      ctx.fillRect(25, step === 1 ? -9 : -8, 6, step === 1 ? 6 : 8);
      for (let i = 0; i < 4; i++) tri(ctx, 6 + i * 7, -23, 9 + i * 7, -29, 12 + i * 7, -23);
      ctx.fillStyle = color; rr(ctx, 0, -25, 40, 18, 8);
      ctx.fillStyle = light; rr(ctx, 12, -16, 22, 8, 4);
      ctx.fillStyle = color; rr(ctx, 33, -29, 23, 15, 6);
      eye(ctx, 48, -24, dead);
      ctx.fillStyle = dark; ctx.fillRect(46, -18, 9, 1.5);
    } else {
      ctx.fillStyle = dark;
      tri(ctx, 9, -31, -6, -21, 9, -16);
      const lb = step === 0 ? 4 : 0, lf = step === 1 ? 4 : 0;
      ctx.fillRect(12, -14 - lb, 6, 14); ctx.fillRect(12, -3 - lb, 9, 3);
      ctx.fillRect(23, -14 - lf, 6, 14); ctx.fillRect(23, -3 - lf, 9, 3);
      for (let i = 0; i < 3; i++) tri(ctx, 8 + i * 6, -35 + i * 2, 10 + i * 6, -42 + i * 2, 13 + i * 6, -35 + i * 2);
      tri(ctx, 23, -46, 26, -51, 30, -46);
      ctx.fillStyle = color; rr(ctx, 6, -38, 28, 26, 9);
      ctx.fillStyle = light; rr(ctx, 17, -30, 13, 16, 6);
      ctx.fillStyle = color; rr(ctx, 21, -48, 23, 17, 6);
      ctx.fillRect(30, -25, 8, 3); ctx.fillRect(36, -25, 2, 5);
      eye(ctx, 36, -42, dead);
      ctx.fillStyle = dark;
      if (dead) rr(ctx, 37, -36, 6, 4, 2); else ctx.fillRect(34, -35, 10, 1.5);
    }
    ctx.restore();
  }
  function eye(ctx, x, y, dead) {
    if (dead) {
      ctx.strokeStyle = '#222'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x - 2.5, y - 2.5); ctx.lineTo(x + 2.5, y + 2.5); ctx.moveTo(x + 2.5, y - 2.5); ctx.lineTo(x - 2.5, y + 2.5); ctx.stroke();
      return;
    }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, 7); ctx.fill();
    ctx.fillStyle = '#1b1b1b'; ctx.beginPath(); ctx.arc(x + 1, y, 1.7, 0, 7); ctx.fill();
  }

  // breath: 0..1, how far its (harmless) fire reaches; 0 when it's close to the dinos.
  function drawBird(ctx, sx, groundY, o, frame, night, breath = 0) {
    const body = mix('#6d5a7b', '#b7a6c9', night), wing = shade(body, -0.2);
    ctx.save();
    // Mirrored, so it faces left: it's flying at the dinos.
    ctx.translate(Math.round(sx) + o.w, Math.round(groundY - o.y - o.h));
    ctx.scale(-1, 1);
    ctx.fillStyle = wing;
    if (frame % 2) tri(ctx, 13, 11, 29, 11, 18, -7); else tri(ctx, 13, 13, 29, 13, 21, 27);
    ctx.fillStyle = body;
    tri(ctx, 10, 12, 0, 7, 2, 15);
    ctx.beginPath(); ctx.ellipse(21, 13, 12, 5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(33, 10, 5.5, 0, 7); ctx.fill();
    tri(ctx, 30, 6, 24, 1, 33, 5);
    ctx.fillStyle = '#e8a33d'; tri(ctx, 37, 8, 46, 11, 37, 13);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(34, 9, 1.6, 0, 7); ctx.fill();
    if (breath > 0.05) {
      const L = 34 * breath, flick = (frame % 2) * 2;
      ctx.fillStyle = '#ff5a1f'; tri(ctx, 45, 7 - flick, 45 + L, 10.5, 45, 14 + flick);
      ctx.fillStyle = '#ffb02e'; tri(ctx, 45, 8.5, 45 + L * 0.7, 10.5 + flick * 0.5, 45, 12.5);
      ctx.fillStyle = '#fff3a0'; tri(ctx, 45, 9.5, 45 + L * 0.35, 10.5, 45, 11.5);
    }
    ctx.restore();
  }

  function drawCactus(ctx, sx, groundY, o, night) {
    const base = mix('#3d8b4a', '#6fbf7a', night), dark = shade(base, -0.3);
    const uw = o.large ? 24 : 16;
    for (let i = 0; i < o.n; i++) {
      const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 5 : 0);
      const x = sx + i * (uw + 2), top = groundY - h;
      const sw = Math.round(uw * 0.46), stx = x + (uw - sw) / 2;
      ctx.fillStyle = base;
      rr(ctx, stx, top, sw, h, sw / 2);
      const armW = Math.max(3, Math.round(sw * 0.55));
      const la = top + h * (0.32 + hash(o.v + i * 7) * 0.25);
      const ra = top + h * (0.22 + hash(o.v + i * 13) * 0.3);
      ctx.fillRect(x, la + 6, stx - x + 1, armW); rr(ctx, x, la - 4, armW, 13, armW / 2);
      ctx.fillRect(stx + sw - 1, ra + 6, x + uw - (stx + sw) + 1, armW); rr(ctx, x + uw - armW, ra - 4, armW, 13, armW / 2);
      ctx.fillStyle = dark;
      ctx.fillRect(stx + sw / 2 - 0.5, top + 5, 1, h - 8);
    }
  }


  // ---------------------------------------------------------------- race themes
  // Same hitboxes as the cactus and the bird: a ground obstacle `o.n` units of uw wide and
  // o.h tall, and a flyer in the box (sx, groundY - o.y - o.h, o.w, o.h), facing left.
  function ellipse(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, 7); ctx.fill(); }
  function closedEye(ctx, x, y, r) {
    ctx.strokeStyle = '#2a1d10'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y - r * 0.4, r, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
  }

  // Thar: a camel asleep, folded down, hump up, head on the sand, in a little turban.
  function drawCamel(ctx, sx, g, o, night) {
    const fur = mix('#c99a5b', '#8f7a86', night), dark = shade(fur, -0.25);
    const uw = o.large ? 24 : 16;
    for (let i = 0; i < o.n; i++) {
      const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 5 : 0);
      const x = sx + i * (uw + 2), R = uw * 0.5;
      // A tall rounded body with the hump rising out of it.
      const bh = h * 0.5, hy = g - bh * 0.7;
      ctx.fillStyle = fur;
      rr(ctx, x + 1, g - bh, uw - 1, bh, Math.min(bh, uw) * 0.45);
      ctx.beginPath(); ctx.ellipse(x + uw * 0.55, hy, uw * 0.42, g - h - hy < 0 ? hy - (g - h) : 1, 0, Math.PI, Math.PI * 2); ctx.fill();
      // Saddle blanket draped over the body, with a gold edge.
      ctx.fillStyle = mix('#c62828', '#7a3048', night);
      rr(ctx, x + uw * 0.2, g - bh - 1, uw * 0.72, bh * 0.55, 2);
      ctx.fillStyle = '#f4b400';
      ctx.fillRect(x + uw * 0.2, g - bh * 0.48, uw * 0.72, 1.6);
      for (let k = 0; k < 3; k++) ctx.fillRect(x + uw * 0.26 + k * uw * 0.26, g - bh * 0.48, 1.4, 3);
      // Folded legs and the head resting at the front.
      ctx.fillStyle = dark;
      ctx.fillRect(x + uw * 0.3, g - 2.5, uw * 0.5, 2.5);
      // The head, asleep on the sand in front, in a little turban.
      const hx = x + 2, hr = Math.max(4.5, R * 0.6);
      ctx.fillStyle = dark; ellipse(ctx, hx + 1, g - hr * 0.8, hr * 0.5, hr * 0.7);
      ctx.fillStyle = shade(fur, 0.1); ellipse(ctx, hx - 1, g - hr * 0.55, hr, hr * 0.55);
      closedEye(ctx, hx - 1, g - hr * 0.6, 1.4);
      ctx.fillStyle = dark; ctx.fillRect(hx - hr * 0.95, g - hr * 0.5, 1.2, 1.2);
      ctx.fillStyle = '#ff8f1f'; ellipse(ctx, hx, g - hr * 1.05, hr * 0.6, hr * 0.32);
      ctx.fillStyle = '#e53970'; ellipse(ctx, hx, g - hr * 1.3, hr * 0.38, hr * 0.2);
    }
  }

  // Kutch: hand-piled salt heaps that glint.
  function drawSalt(ctx, sx, g, o, night, tick) {
    const salt = mix('#ffffff', '#c9d8f2', night), side = mix('#d9dfe4', '#8ea2c8', night);
    const uw = o.large ? 24 : 16;
    for (let i = 0; i < o.n; i++) {
      const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 5 : 0);
      const x = sx + i * (uw + 2);
      const heap = (x0, w, hh, c) => {
        ctx.fillStyle = c;
        ctx.beginPath(); ctx.moveTo(x0, g);
        ctx.quadraticCurveTo(x0 + w * 0.18, g - hh * 0.75, x0 + w / 2, g - hh);
        ctx.quadraticCurveTo(x0 + w * 0.82, g - hh * 0.75, x0 + w, g);
        ctx.closePath(); ctx.fill();
      };
      heap(x, uw, h, salt);
      ctx.save();
      ctx.beginPath(); ctx.rect(x + uw / 2, g - h, uw / 2, h); ctx.clip();
      heap(x, uw, h, side);
      ctx.restore();
      heap(x - 1, uw * 0.5, h * 0.32, side);
      // Sparkles
      ctx.fillStyle = night > 0.5 ? '#e8f4ff' : '#ffffff';
      for (let k = 0; k < 3; k++) {
        if ((tick >> 3) % 3 !== (k + i) % 3) continue;
        const t = 0.2 + hash(o.v + k * 7 + i) * 0.55, px = x + uw / 2 + (hash(o.v + k) - 0.5) * uw * (1 - t) * 0.8, py = g - h * t;
        ctx.fillRect(px - 2, py - 0.5, 4, 1); ctx.fillRect(px - 0.5, py - 2, 1, 4);
      }
    }
  }

  // Delhi: striped A-frame barricades with a blinking amber lamp.
  function drawBarricade(ctx, sx, g, o, night, tick) {
    const uw = o.large ? 24 : 16;
    for (let i = 0; i < o.n; i++) {
      const h = o.h - (hash(o.v + i) < 0.4 && o.n > 1 ? 5 : 0);
      const x = sx + i * (uw + 2), cx = x + uw / 2;
      ctx.lineCap = 'butt';
      for (const [col, dash] of [[mix('#f6c216', '#b89540', night), []], ['#1d1d1d', [4, 4]]]) {
        ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.setLineDash(dash);
        ctx.beginPath(); ctx.moveTo(x + 2, g); ctx.lineTo(cx, g - h + 2); ctx.lineTo(x + uw - 2, g); ctx.stroke();
      }
      ctx.setLineDash([]);
      if (o.large) {
        for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? '#ffffff' : '#d63a2f'; ctx.fillRect(x + 3 + k * (uw - 6) / 4, g - h * 0.45, (uw - 6) / 4, 4); }
      }
      ctx.fillStyle = '#5d6166'; ctx.fillRect(x, g - 1.5, uw, 1.5);
      const on = (tick >> 4) % 2 === i % 2;
      ctx.fillStyle = on ? '#ffb000' : '#7a5a1a';
      ctx.beginPath(); ctx.arc(cx, g - h + 1, 2.2, 0, 7); ctx.fill();
      if (on && night > 0.3) { ctx.fillStyle = `rgba(255,190,60,${0.35 * night})`; ctx.beginPath(); ctx.arc(cx, g - h + 1, 7, 0, 7); ctx.fill(); }
    }
  }

  // Thar: a peacock, its train streaming out behind.
  function drawPeacock(ctx, sx, g, o, frame, night) {
    const blue = mix('#1f5fbf', '#6d8fd8', night), green = mix('#2f8f4a', '#5e9a78', night);
    const top = g - o.y - o.h, cy = top + o.h / 2;
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(cy));
    // Train
    ctx.fillStyle = green;
    ctx.beginPath(); ctx.moveTo(30, -3); ctx.quadraticCurveTo(56, -10, 80, -5); ctx.lineTo(82, 4); ctx.quadraticCurveTo(56, 8, 30, 3); ctx.fill();
    for (let k = 0; k < 4; k++) {
      const ex = 46 + k * 10, ey = (k % 2 ? 2 : -2);
      ctx.fillStyle = '#d4b13a'; ellipse(ctx, ex, ey, 3.2, 2.6);
      ctx.fillStyle = '#173e9c'; ellipse(ctx, ex, ey, 1.8, 1.5);
    }
    // Wing, up or down with the beat.
    ctx.fillStyle = mix('#b0743a', '#8a6d7a', night);
    if (frame % 2) tri(ctx, 14, -2, 32, -2, 26, -17); else tri(ctx, 14, 2, 32, 2, 26, 15);
    // Body, neck and head
    ctx.fillStyle = blue;
    ellipse(ctx, 22, 0, 12, 6);
    ctx.beginPath(); ctx.moveTo(14, -3); ctx.quadraticCurveTo(6, -6, 4, -9); ctx.lineTo(8, -10); ctx.quadraticCurveTo(12, -6, 16, 2); ctx.fill();
    ellipse(ctx, 5, -10, 3.6, 3.2);
    ctx.fillStyle = '#d9c7a0'; tri(ctx, 1.8, -10.5, -3, -9.5, 1.8, -8.5);
    ctx.fillStyle = '#fff'; ctx.fillRect(4, -11, 2.5, 1);
    ctx.strokeStyle = blue; ctx.lineWidth = 0.8;
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(6, -13); ctx.lineTo(5 + k * 2, -17); ctx.stroke(); ctx.fillStyle = '#1aa3c9'; ctx.beginPath(); ctx.arc(5 + k * 2, -17.5, 1, 0, 7); ctx.fill(); }
    ctx.restore();
  }

  // Kutch: a flamingo, neck out ahead, legs trailing, pink and black wings.
  function drawFlamingo(ctx, sx, g, o, frame, night) {
    const pink = mix('#ff8fb1', '#c98aa8', night), deep = mix('#f0567f', '#a85a7a', night);
    const top = g - o.y - o.h, cy = top + o.h / 2;
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(cy));
    ctx.strokeStyle = deep; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(32, 1); ctx.lineTo(56, 3); ctx.moveTo(32, 2.5); ctx.lineTo(55, 5); ctx.stroke();
    ctx.fillStyle = pink;
    if (frame % 2) { tri(ctx, 16, -1, 30, -1, 26, -15); ctx.fillStyle = '#1d1d22'; tri(ctx, 23, -10, 28.5, -10, 26, -15); }
    else { tri(ctx, 16, 1, 30, 1, 25, 14); ctx.fillStyle = '#1d1d22'; tri(ctx, 22.5, 9.5, 28, 9.5, 25, 14); }
    ctx.fillStyle = pink;
    ellipse(ctx, 24, 0, 10, 5);
    ctx.strokeStyle = pink; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(15, -1); ctx.quadraticCurveTo(6, -3, -2, -2); ctx.stroke();
    ctx.lineCap = 'butt';
    ellipse(ctx, -3, -2.5, 2.6, 2.3);
    ctx.fillStyle = '#f2e6d8'; tri(ctx, -5, -3.5, -9, -1, -5, -1);
    ctx.fillStyle = '#1d1d22'; tri(ctx, -8, -2, -10, 1, -7.5, -0.6);
    ctx.restore();
  }

  // Delhi: a fighter jet in a flypast, trailing smoke in one colour of the tricolour.
  // `lane` counts from the back (top) lane, so the pack reads saffron, white, green, top down.
  const SMOKE2D = ['255,153,51', '255,255,255', '19,136,8'];
  function drawJet(ctx, sx, g, o, frame, night, tick, lane = 0) {
    const top = g - o.y - o.h, cy = Math.round(top + o.h / 2 + Math.sin(tick / 11 + o.id) * 0.8);
    const smoke = SMOKE2D[lane % 3];
    ctx.save();
    ctx.translate(Math.round(sx), cy);
    const sm = ctx.createLinearGradient(44, 0, 150, 0);
    sm.addColorStop(0, `rgba(${smoke},0.85)`); sm.addColorStop(1, `rgba(${smoke},0)`);
    ctx.fillStyle = sm;
    ctx.beginPath(); ctx.moveTo(44, -2); ctx.quadraticCurveTo(100, -6, 150, -5); ctx.lineTo(150, 7); ctx.quadraticCurveTo(100, 6, 44, 2.5); ctx.fill();
    const body = mix('#8e9aa6', '#5f6b7c', night), dark = shade(body, -0.25);
    ctx.fillStyle = dark;
    tri(ctx, 31, -4, 43, -4, 43, -15); ctx.fillRect(40, -15, 3, 1.5); // tail fin
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(6, -4.5, 14, -4.5); ctx.lineTo(42, -4.5); ctx.lineTo(44, -3); ctx.lineTo(44, 3); ctx.lineTo(14, 4); ctx.quadraticCurveTo(4, 3.5, -4, 0); ctx.fill();
    ctx.fillStyle = dark;
    tri(ctx, 15, 1.5, 40, 1.5, 37, 7); // the wing below
    ctx.fillStyle = mix('#1c3550', '#2b3f66', night); ellipse(ctx, 11, -4.6, 6.5, 2.6);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ellipse(ctx, 9.5, -5.4, 2.6, 0.8);
    ctx.fillStyle = frame % 2 ? '#ffb347' : '#ff7a1a'; tri(ctx, 44, -2.5, 44, 2.5, 50 + (frame % 2) * 2, 0);
    ctx.restore();
  }

  // Backdrops: a far layer of silhouettes, scrolled at a fraction of the speed.
  function hillsBackdrop(ctx, W, top, D, col) {
    ctx.fillStyle = col;
    const hOff = D * 0.35;
    ctx.beginPath(); ctx.moveTo(0, top);
    for (let x = 0; x <= W + 20; x += 20) {
      const wx = (x + hOff) / 90;
      ctx.lineTo(x, top - 22 - Math.sin(wx) * 10 - Math.sin(wx * 0.37 + 1) * 12);
    }
    ctx.lineTo(W + 20, top); ctx.fill();
  }
  function tharBackdrop(ctx, W, top, D, night) {
    // A fort on a far dune now and then, then two layers of smooth dunes.
    const fOff = D * 0.2, seg = 700;
    ctx.fillStyle = mix('#d99a48', '#3a2a48', night);
    for (let k = Math.floor(fOff / seg); k * seg - fOff < W + 200; k++) {
      if (hash(k * 11 + 2) < 0.5) continue;
      const x = k * seg - fOff + hash(k) * 300, y = top - 34;
      ctx.fillRect(x, y - 18, 90, 18);
      for (let t = 0; t < 4; t++) { ctx.fillRect(x - 4 + t * 30, y - 28, 10, 28); for (let c = 0; c < 3; c++) ctx.fillRect(x - 4 + t * 30 + c * 4, y - 31, 2, 3); }
      ctx.beginPath(); ctx.arc(x + 50, y - 22, 6, Math.PI, 0); ctx.fill();
    }
    for (const [k, col, amp, sp] of [[0.25, mix('#e8b25f', '#4a3555', night), 18, 130], [0.4, mix('#f0c070', '#55405f', night), 10, 80]]) {
      ctx.fillStyle = col;
      const off = D * k;
      ctx.beginPath(); ctx.moveTo(0, top);
      for (let x = 0; x <= W + 20; x += 10) {
        const wx = (x + off) / sp;
        ctx.lineTo(x, top - amp * 0.6 - Math.sin(wx) * amp * 0.6 - Math.sin(wx * 0.43 + 2) * amp * 0.5);
      }
      ctx.lineTo(W + 20, top); ctx.fill();
    }
  }
  function kutchBackdrop(ctx, W, top, D, night) {
    // Flat white desert to the horizon: a black hill far off, bhunga huts and festival tents.
    const off = D * 0.3, seg = 200;
    ctx.fillStyle = mix('#8a7767', '#1c2648', night);
    const hx = ((-D * 0.08) % 1600 + 1600) % 1600 - 300;
    ctx.beginPath(); ctx.ellipse(hx, top, 160, 22, 0, Math.PI, 0); ctx.fill();
    for (let k = Math.floor(off / seg); k * seg - off < W + 60; k++) {
      const r = hash(k * 5 + 1);
      if (r < 0.15) continue;
      const x = k * seg - off + hash(k) * 140, y = top;
      if (r > 0.72) {
        ctx.fillStyle = mix('#fbf7ef', '#7d8fb8', night);
        for (let t = 0; t < 3; t++) tri(ctx, x + t * 16, y, x + t * 16 + 7, y - 12, x + t * 16 + 14, y);
        ctx.fillStyle = '#ff6f3c'; ctx.fillRect(x + 7, y - 16, 4, 2.5);
      } else {
        for (let t = 0; t < 1 + (r > 0.45); t++) {
          const bx = x + t * 22;
          ctx.fillStyle = mix('#f1e9da', '#8394bd', night); ctx.fillRect(bx, y - 10, 14, 10);
          ctx.fillStyle = mix('#c0392b', '#5a3a60', night); ctx.fillRect(bx, y - 7, 14, 1.5);
          ctx.fillStyle = mix('#b48a52', '#4a4060', night); tri(ctx, bx - 3, y - 10, bx + 7, y - 20, bx + 17, y - 10);
          ctx.fillStyle = mix('#4a3426', '#2a2340', night); ctx.fillRect(bx + 5, y - 6, 4, 6);
        }
      }
    }
  }
  function delhiBackdrop(ctx, W, top, D, night) {
    // Blocks of flats with water tanks, and the odd monument on the skyline.
    const col = mix('#a99c8c', '#2a2638', night), win = night > 0.5 ? `rgba(255,210,120,${0.7 * night})` : null;
    const off = D * 0.3, seg = 46;
    for (let k = Math.floor(off / seg); k * seg - off < W + 60; k++) {
      const x = k * seg - off, r = hash(k * 7 + 5);
      ctx.fillStyle = col;
      if (k % 23 === 0) { // India Gate
        ctx.fillRect(x, top - 46, 10, 46); ctx.fillRect(x + 24, top - 46, 10, 46);
        ctx.fillRect(x - 3, top - 54, 40, 9); ctx.fillRect(x + 4, top - 60, 26, 6);
        continue;
      }
      if (k % 23 === 11) { // Qutub Minar
        let w = 12, y = top;
        for (const hh of [22, 17, 14, 11, 8]) { ctx.fillRect(x + (12 - w) / 2 + 4, y - hh, w, hh); ctx.fillRect(x + (12 - w) / 2 + 3, y - hh - 1, w + 2, 1.5); y -= hh + 1; w *= 0.82; }
        continue;
      }
      if (r < 0.25) continue;
      const w = 22 + r * 18, h = 14 + hash(k) * 34;
      ctx.fillRect(x, top - h, w, h);
      if (hash(k * 3) > 0.4) { ctx.fillRect(x + w * 0.3, top - h - 5, 6, 5); }
      if (win) {
        ctx.fillStyle = win;
        for (let wy = top - h + 4; wy < top - 4; wy += 7) for (let wx = x + 3; wx < x + w - 4; wx += 6) if (hash(wx * 13 + wy) > 0.55) ctx.fillRect(wx, wy, 2.5, 3);
      }
    }
  }

  const THEMES = {
    desert: {
      sky: ['#cfe8f3', '#fbf6e9', '#0f1530', '#2a2f4f'], ground: ['#e9dcc0', '#353a5c'], line: ['#6b5d4a', '#a9adc9'],
      backdrop: (ctx, W, top, D, night) => hillsBackdrop(ctx, W, top, D, mix('#cfe0c3', '#252a45', night)),
      ground1: (ctx, sx, g, o, night) => drawCactus(ctx, sx, g, o, night),
      flyer: (ctx, sx, g, o, frame, night, tick, breath) => drawBird(ctx, sx, g, o, frame, night, breath),
    },
    thar: {
      sky: ['#f7c486', '#ffe6bf', '#1b1233', '#46305a'], ground: ['#f0c47c', '#5a4562'], line: ['#9c6a2c', '#b9a3c9'],
      backdrop: tharBackdrop,
      ground1: (ctx, sx, g, o, night) => drawCamel(ctx, sx, g, o, night),
      flyer: (ctx, sx, g, o, frame, night) => drawPeacock(ctx, sx, g, o, frame, night),
    },
    kutch: {
      sky: ['#a8d8f4', '#f1f8fc', '#0b1636', '#26386a'], ground: ['#f6f7f7', '#a9bde0'], line: ['#aab3ba', '#e1e9f7'], moon: 22,
      backdrop: kutchBackdrop,
      ground1: (ctx, sx, g, o, night, tick) => drawSalt(ctx, sx, g, o, night, tick),
      flyer: (ctx, sx, g, o, frame, night) => drawFlamingo(ctx, sx, g, o, frame, night),
    },
    delhi: {
      sky: ['#bccbd4', '#ead8b8', '#16152b', '#4b3349'], ground: ['#c9bca6', '#3c3842'], line: ['#5d5852', '#a9a3b5'],
      backdrop: delhiBackdrop,
      ground1: (ctx, sx, g, o, night, tick) => drawBarricade(ctx, sx, g, o, night, tick),
      flyer: (ctx, sx, g, o, frame, night, tick, breath, lane) => drawJet(ctx, sx, g, o, frame, night, tick, lane),
    },
  };

  // Multiplayer lanes: you run in the front lane, everyone else in a lane stepped back
  // (up and a little right), each with the same obstacles. Lanes are only visual: every
  // dino still runs the same course and hitboxes.
  const LANE_SPREAD = 112; // total rise from the front lane to the back lane
  function laneLayout(players, extra) {
    const order = [...players].sort((a, b) => (b.me - a.me) || ((a.slot || 0) - (b.slot || 0)));
    const n = order.length;
    // Taller screens have spare sky above the scene: spread the lanes into it.
    const step = n > 1 ? Math.min(26, (LANE_SPREAD + extra * 0.8) / (n - 1)) : 0;
    const lanes = order.map((p, i) => ({ p, i, g: GROUND - i * step, dx: Math.round(i * step * 0.35) }));
    return { lanes, step, top: GROUND - (n - 1) * step };
  }

  function tag(ctx, text, rightX, y, color, bold) {
    ctx.font = (bold ? 'bold ' : '600 ') + '9px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const w = tw + 8, x = rightX - w;
    ctx.fillStyle = color; rr(ctx, x, y - 6, w, 12, 6);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 4, y + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // A label pinned to the edge of the screen for a racer who is out of sight.
  function edgeTag(ctx, text, x, y, color, right) {
    ctx.font = '600 9px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 8;
    tag(ctx, text, right ? x : x + w, y, color, false);
  }

  // Speed lines trailing a boosting dino.
  function drawStreaks(ctx, x, groundY, y, tick, alpha) {
    ctx.save();
    ctx.globalAlpha = 0.7 * alpha;
    ctx.fillStyle = '#ffc93c';
    for (let i = 0; i < 4; i++) {
      const len = 16 + hash(i * 13 + (tick >> 2)) * 26;
      ctx.fillRect(x - len - 4 + ((tick * 3 + i * 9) % 8), groundY - y - 8 - i * 9, len, 2);
    }
    ctx.restore();
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.w = 800;
      this.resize();
    }
    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
      this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
      // Fit at least MIN_W units of track across and VIEW_H units of scene; any spare height
      // becomes extra sky above and ground below, so the canvas can fill the whole screen.
      // Touch buttons floating over the bottom don't count: the scene fits above them and the
      // ground simply carries on underneath.
      const minW = rect.width < 600 ? 460 : 520;
      const inset = Math.min(this.inset || 0, rect.height * 0.4) * dpr;
      this.scale = Math.min((this.canvas.height - inset) / VIEW_H, this.canvas.width / minW);
      this.w = this.canvas.width / this.scale;
      this.h = this.canvas.height / this.scale;
      this.oy = Math.max(0, ((this.canvas.height - inset) / this.scale - VIEW_H) * 0.6);
    }

    // view: { world, dist, night, players:[{id,name,color,y,duck,alive,score,me,ahead}], countdown, banner, hi, boost }
    // `dist` is where the camera is: your own dino's distance, which runs ahead of
    // world.dist once you've boosted.
    draw(view) {
      const { ctx } = this;
      const world = view.world;
      const D = view.dist ?? world.dist;
      const WD = view.wdist ?? world.dist; // the shared distance, this frame
      const night = view.night ?? world.night;
      const oy = this.oy || 0;
      const TH = THEMES[view.theme] || THEMES.desert;
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, oy * this.scale);
      const W = this.w, bottom = (this.h || VIEW_H) - oy;

      const sky = ctx.createLinearGradient(0, -oy, 0, GROUND);
      sky.addColorStop(0, mix(TH.sky[0], TH.sky[2], night));
      sky.addColorStop(1, mix(TH.sky[1], TH.sky[3], night));
      ctx.fillStyle = sky; ctx.fillRect(0, -oy, W, bottom + oy);

      const multi = view.players.filter((p) => !p.gone).length > 1;
      const sunX = multi ? W - 200 : W - 90;
      if (night > 0.05) {
        ctx.fillStyle = `rgba(255,255,255,${0.85 * night})`;
        const off = D * 0.02;
        for (let i = 0; i < 40; i++) {
          const sx = ((hash(i * 31) * 1400 - off) % 1400 + 1400) % 1400;
          if (sx < W) ctx.fillRect(sx, hash(i * 17) * 120 + 6, 1.5, 1.5);
        }
        ctx.fillStyle = `rgba(245,240,215,${night})`;
        if (TH.moon) { ctx.beginPath(); ctx.arc(sunX, 50, TH.moon, 0, 7); ctx.fill(); } // a full moon over the Rann
        else {
          ctx.beginPath(); ctx.arc(sunX, 44, 15, 0, 7); ctx.fill();
          ctx.fillStyle = mix(TH.sky[0], TH.sky[2], night);
          ctx.beginPath(); ctx.arc(sunX + 7, 39, 13, 0, 7); ctx.fill();
        }
      } else {
        ctx.fillStyle = 'rgba(255,214,102,0.9)';
        ctx.beginPath(); ctx.arc(sunX, 44, 16, 0, 7); ctx.fill();
      }

      // Clouds (parallax)
      ctx.fillStyle = night > 0.5 ? 'rgba(200,205,230,0.18)' : 'rgba(255,255,255,0.85)';
      const cOff = D * 0.18, seg = 260;
      for (let k = Math.floor(cOff / seg); k * seg - cOff < W + seg; k++) {
        if (hash(k * 3 + 1) < 0.45) continue;
        const cx = k * seg - cOff + hash(k) * 120, cy = 30 + hash(k * 5) * 70;
        rr(ctx, cx, cy, 58, 14, 7); rr(ctx, cx + 14, cy - 9, 30, 14, 7);
      }

      const L = laneLayout(view.players.filter((p) => !p.gone), oy);

      // The theme's far backdrop: hills, dunes, huts or a skyline.
      TH.backdrop(ctx, W, L.top, D, night);

      // Ground, with a stripe per lane
      const groundCol = mix(TH.ground[0], TH.ground[1], night), lineCol = mix(TH.line[0], TH.line[1], night);
      ctx.fillStyle = groundCol; ctx.fillRect(0, L.top, W, bottom - L.top);
      for (const ln of L.lanes) {
        if (ln.i % 2 === 1) { ctx.fillStyle = shade(groundCol, night > 0.5 ? 0.06 : -0.035); ctx.fillRect(0, ln.g, W, L.step); }
      }
      for (const ln of L.lanes) {
        ctx.globalAlpha = ln.i === 0 ? 1 : 0.35;
        ctx.fillStyle = lineCol; ctx.fillRect(0, ln.g, W, ln.i === 0 ? 2 : 1);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = lineCol;
      const pOff = D;
      const pebbleDepth = Math.max(30, bottom - GROUND - 14);
      for (let k = Math.floor(pOff / 24); k * 24 - pOff < W; k++) {
        const r = hash(k * 7 + 3);
        if (r < 0.35) continue;
        const px = k * 24 - pOff + r * 18;
        ctx.fillRect(px, GROUND + 6 + Math.floor(hash(k) * pebbleDepth), r > 0.85 ? 4 : 2, 1.5);
      }

      // Back lane to front: each lane's obstacles, then its dino.
      const frame = Math.floor(world.tick / 12);
      const runFrame = Math.floor(world.tick / 5);
      const me = view.players.find((p) => p.me);
      const solo = L.lanes.length === 1;
      const tags = [];
      for (let k = L.lanes.length - 1; k >= 0; k--) {
        const { p, g, dx } = L.lanes[k];
        // Birds fly at each lane's dino, so they're placed by that dino's own distance.
        const laneDist = p.alive ? WD + (p.ahead || 0) : D;
        for (const o of world.course.obstacles) {
          if (o.x - D + dx > W + 10) break; // a bird ahead is never left of its base x
          const sx = C.obstacleX(o, laneDist) - D + dx;
          if (sx > W + 10) continue;
          if (sx + o.w < -10) continue;
          if (o.type === 'bird') {
            // Fire comes in bursts and dies down as it nears this lane's dino.
            const cyc = (world.tick / 100 + hash(o.id)) % 1;
            const near = Math.max(0, Math.min(1, (sx - (C.DINO_X + dx + (laneDist - D)) - 220) / 120));
            TH.flyer(ctx, sx, g, o, frame, night, world.tick, cyc < 0.5 ? Math.min(1, Math.sin(Math.PI * cyc / 0.5) * 1.6) * near : 0, L.lanes.length - 1 - k);
          }
          else TH.ground1(ctx, sx, g, o, night, world.tick);
        }
        // Each dino sits at its own distance; a crashed one stays where it fell and drifts left.
        let x = C.DINO_X + dx + (WD + (p.ahead || 0) - D), alpha = 1;
        if (!p.alive) {
          if (p.deathDist != null) { x = C.DINO_X + dx - (D - p.deathDist); alpha = solo ? Math.max(0.25, 1 - (world.tick - (p.deathTick || 0)) / 60) : 0.55; }
          else alpha = Math.max(0, 0.6 - (world.tick - (p.deathTick || 0)) / 90);
        }
        if (alpha <= 0) continue;
        if (x < -70 || x > W + 10) {
          // Out of sight behind (or ahead of) you: pin a label to that edge of its lane.
          if (p.alive && !solo) tags.push({ p, x, y: g - 30, alpha: 0.85, edge: x < 0 ? 'left' : 'right' });
          continue;
        }
        // Knocked down after a race crash, then blinking back in.
        if (p.ghost && Math.floor(performance.now() / 90) % 2) alpha *= 0.25;
        if (p.alive && C.isBoosting(p, world.tick)) drawStreaks(ctx, x, g, p.y, world.tick, alpha);
        drawDino(ctx, x, g, p.stunned ? { y: p.y, duck: false, alive: false } : p, p.color, runFrame + (p.me ? 0 : (p.slot || 0)), alpha);
        if (!solo) tags.push({ p, x, y: g - p.y - 22, alpha });
      }
      // Name tags left of each dino, drawn last so dinos never hide them.
      for (const t of tags) {
        ctx.globalAlpha = t.alpha;
        if (t.edge) {
          const nm = t.p.name.length > 8 ? t.p.name.slice(0, 7) + '…' : t.p.name;
          if (t.edge === 'left') edgeTag(ctx, '◀ ' + nm, 4, t.y, t.p.color, false);
          else edgeTag(ctx, nm + ' ▶', W - 4, t.y, t.p.color, true);
          continue;
        }
        tag(ctx, t.p.me ? 'You' : (t.p.name.length > 10 ? t.p.name.slice(0, 9) + '…' : t.p.name) + (t.p.alive ? '' : ' ✕'), t.x + 4, t.y, t.p.me ? '#2b2b2b' : t.p.color, t.p.me);
      }
      ctx.globalAlpha = 1;
      if (solo && me && me.alive && view.countdown > 0) {
        ctx.fillStyle = me.color; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('YOU', C.DINO_X + 24, GROUND - me.y - 62);
        tri(ctx, C.DINO_X + 19, GROUND - me.y - 57, C.DINO_X + 29, GROUND - me.y - 57, C.DINO_X + 24, GROUND - me.y - 52);
      }

      this.hud(view, night);
    }

    // Boost charges under the score: a bolt per charge, a draining bar while boosting,
    // and a nudge when night comes and a charge is waiting.
    boostHud(view, ink) {
      const b = view.boost;
      if (!b || view.countdown > 0) return;
      const { ctx } = this;
      const x = this.w - 12, y = 30 + (view.players.length > 1 ? 6 + view.players.filter((p) => !p.gone).length * 13 + 6 : 0);
      ctx.textAlign = 'right';
      ctx.font = 'bold 11px system-ui, sans-serif';
      if (b.left > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; rr(ctx, x - 90, y, 90, 8, 4);
        ctx.fillStyle = '#ff9f1c'; rr(ctx, x - 90, y, Math.max(8, 90 * b.left), 8, 4);
        ctx.fillStyle = ink; ctx.fillText('⚡ BOOST', x, y + 11);
        return;
      }
      ctx.fillStyle = ink;
      ctx.globalAlpha = b.charges ? 1 : 0.5;
      ctx.fillText(b.charges ? '⚡'.repeat(Math.min(b.charges, 5)) + (b.charges > 5 ? ' ×' + b.charges : '') : '⚡ 0', x, y);
      ctx.globalAlpha = 1;
      if (b.ready) {
        ctx.fillStyle = '#ffc93c';
        ctx.fillText(view.hints.boost, x, y + 14);
      } else if (b.charges && !b.night) {
        ctx.globalAlpha = 0.6;
        ctx.fillText('Boost at night', x, y + 14);
        ctx.globalAlpha = 1;
      }
    }

    hud(view, night) {
      const { ctx } = this;
      const W = this.w;
      const ink = night > 0.5 ? '#e8e9f3' : '#3b3326';
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0); // HUD sticks to the top of the screen
      ctx.textBaseline = 'top';

      // Score
      ctx.textAlign = 'right';
      ctx.font = 'bold 15px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = ink;
      const me = view.players.find((p) => p.me);
      const score = me ? me.score : view.world.score;
      const pad = (n) => String(n).padStart(5, '0');
      ctx.fillText(pad(score), W - 12, 10);
      ctx.globalAlpha = 0.55;
      ctx.fillText(view.goal ? 'GOAL ' + pad(view.goal) : 'HI ' + pad(Math.max(view.hi || 0, me && me.alive ? score : 0)), W - 80, 10);
      ctx.globalAlpha = 1;

      // Live standings
      if (view.players.length > 1) {
        const list = [...view.players].filter((p) => !p.gone).sort((a, b) => (b.alive - a.alive) || (b.score - a.score));
        const rowH = 13, boxW = 138, boxH = 6 + list.length * rowH;
        const bx = W - boxW - 8, by = 30;
        ctx.fillStyle = night > 0.5 ? 'rgba(10,12,30,0.5)' : 'rgba(255,255,255,0.7)';
        rr(ctx, bx, by, boxW, boxH, 6);
        ctx.textAlign = 'left';
        ctx.font = '11px system-ui, sans-serif';
        list.forEach((p, i) => {
          const y = by + 4 + i * rowH;
          ctx.globalAlpha = p.alive ? 1 : 0.45;
          ctx.fillStyle = ink;
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.fillText(String(i + 1), bx + 6, y + 1);
          ctx.fillStyle = p.color; rr(ctx, bx + 22, y + 2, 8, 8, 2);
          ctx.fillStyle = ink;
          ctx.font = (p.me ? 'bold ' : '') + '10px system-ui, sans-serif';
          let name = p.me ? 'You' : p.name; if (name.length > 12) name = name.slice(0, 11) + '…';
          ctx.fillText(name, bx + 35, y + 1);
          ctx.textAlign = 'right';
          ctx.fillText(standing(p), bx + boxW - 6, y + 1);
          ctx.textAlign = 'left';
        });
        ctx.globalAlpha = 1;
      }

      this.boostHud(view, ink);

      // Countdown / banners sit in the scene's sky.
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, (this.oy || 0) * this.scale);
      ctx.textAlign = 'center';
      if (view.countdown > 0) {
        const n = Math.ceil(view.countdown / 1000);
        ctx.font = 'bold 56px system-ui, sans-serif';
        ctx.fillStyle = ink;
        ctx.fillText(n > 3 ? 'Ready' : String(n), W / 2, 60);
        ctx.font = '13px system-ui, sans-serif';
        ctx.fillText(view.hints.controls, W / 2, 128);
      } else if (view.countdown > -700) {
        ctx.font = 'bold 56px system-ui, sans-serif';
        ctx.fillStyle = ink;
        ctx.fillText('GO!', W / 2, 60);
      }
      if (view.banner) {
        ctx.font = 'bold 18px system-ui, sans-serif';
        ctx.fillStyle = ink;
        ctx.fillText(view.banner, W / 2, 72);
        if (view.subBanner) {
          ctx.font = '13px system-ui, sans-serif';
          ctx.fillText(view.subBanner, W / 2, 98);
        }
      }
      ctx.textBaseline = 'alphabetic';
    }
  }

  // Classic 2D graphics. DinoRender is kept for scripts/og-src.html.
  window.DinoRender2D = window.DinoRender = { Renderer, drawDino, shade, mix, VIEW_H, themes: THEMES };
})();
