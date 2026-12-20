// Dino Dash — canvas drawing. Logical height is fixed; logical width follows the screen.
(function () {
  'use strict';
  const C = window.DinoCore;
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

  function drawBird(ctx, sx, groundY, o, frame, night) {
    const body = mix('#6d5a7b', '#b7a6c9', night), wing = shade(body, -0.2);
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(groundY - o.y - o.h));
    ctx.fillStyle = wing;
    if (frame % 2) tri(ctx, 13, 11, 29, 11, 18, -7); else tri(ctx, 13, 13, 29, 13, 21, 27);
    ctx.fillStyle = body;
    tri(ctx, 10, 12, 0, 7, 2, 15);
    ctx.beginPath(); ctx.ellipse(21, 13, 12, 5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(33, 10, 5.5, 0, 7); ctx.fill();
    tri(ctx, 30, 6, 24, 1, 33, 5);
    ctx.fillStyle = '#e8a33d'; tri(ctx, 37, 8, 46, 11, 37, 13);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(34, 9, 1.6, 0, 7); ctx.fill();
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
      this.scale = this.canvas.height / VIEW_H;
      this.w = this.canvas.width / this.scale;
    }

    // view: { world, players:[{id,name,color,y,duck,alive,score,me}], me, countdown, banner, hi }
    draw(view) {
      const { ctx } = this;
      const world = view.world;
      const night = world.night;
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      const W = this.w;

      const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
      sky.addColorStop(0, mix('#cfe8f3', '#0f1530', night));
      sky.addColorStop(1, mix('#fbf6e9', '#2a2f4f', night));
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, VIEW_H);

      if (night > 0.05) {
        ctx.fillStyle = `rgba(255,255,255,${0.85 * night})`;
        const off = world.dist * 0.02;
        for (let i = 0; i < 40; i++) {
          const sx = ((hash(i * 31) * 1400 - off) % 1400 + 1400) % 1400;
          if (sx < W) ctx.fillRect(sx, hash(i * 17) * 120 + 6, 1.5, 1.5);
        }
        ctx.fillStyle = `rgba(245,240,215,${night})`;
        ctx.beginPath(); ctx.arc(W - 90, 44, 15, 0, 7); ctx.fill();
        ctx.fillStyle = mix('#cfe8f3', '#0f1530', night);
        ctx.beginPath(); ctx.arc(W - 83, 39, 13, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255,214,102,0.9)';
        ctx.beginPath(); ctx.arc(W - 90, 44, 16, 0, 7); ctx.fill();
      }

      // Clouds (parallax)
      ctx.fillStyle = night > 0.5 ? 'rgba(200,205,230,0.18)' : 'rgba(255,255,255,0.85)';
      const cOff = world.dist * 0.18, seg = 260;
      for (let k = Math.floor(cOff / seg); k * seg - cOff < W + seg; k++) {
        if (hash(k * 3 + 1) < 0.45) continue;
        const cx = k * seg - cOff + hash(k) * 120, cy = 30 + hash(k * 5) * 70;
        rr(ctx, cx, cy, 58, 14, 7); rr(ctx, cx + 14, cy - 9, 30, 14, 7);
      }

      // Distant hills
      ctx.fillStyle = mix('#cfe0c3', '#252a45', night);
      const hOff = world.dist * 0.35;
      ctx.beginPath(); ctx.moveTo(0, GROUND);
      for (let x = 0; x <= W + 20; x += 20) {
        const wx = (x + hOff) / 90;
        ctx.lineTo(x, GROUND - 22 - Math.sin(wx) * 10 - Math.sin(wx * 0.37 + 1) * 12);
      }
      ctx.lineTo(W + 20, GROUND); ctx.fill();

      // Ground
      const groundCol = mix('#e9dcc0', '#353a5c', night), lineCol = mix('#6b5d4a', '#a9adc9', night);
      ctx.fillStyle = groundCol; ctx.fillRect(0, GROUND, W, VIEW_H - GROUND);
      ctx.fillStyle = lineCol; ctx.fillRect(0, GROUND, W, 2);
      const pOff = world.dist;
      for (let k = Math.floor(pOff / 24); k * 24 - pOff < W; k++) {
        const r = hash(k * 7 + 3);
        if (r < 0.35) continue;
        const px = k * 24 - pOff + r * 18;
        ctx.fillRect(px, GROUND + 6 + Math.floor(hash(k) * 30), r > 0.85 ? 4 : 2, 1.5);
      }

      // Obstacles
      const frame = Math.floor(world.tick / 8);
      for (const o of world.course.obstacles) {
        const sx = o.x - world.dist;
        if (sx > W + 10) break;
        if (sx + o.w < -10) continue;
        if (o.type === 'bird') drawBird(ctx, sx, GROUND, o, Math.floor(world.tick / 12), night);
        else drawCactus(ctx, sx, GROUND, o, night);
      }

      // Opponents behind, you in front.
      const runFrame = Math.floor(world.tick / 5);
      const me = view.players.find((p) => p.me);
      for (const p of view.players) {
        if (p.me || p.gone) continue;
        const fade = p.alive ? (me && !me.alive ? 0.8 : 0.5) : Math.max(0, 0.45 - (world.tick - (p.deathTick || 0)) / 90);
        if (fade <= 0) continue;
        drawDino(ctx, C.DINO_X, GROUND, p, p.color, runFrame + (p.slot || 0), fade);
      }
      if (me) {
        const meAlpha = me.alive ? 1 : Math.max(0.25, 1 - (world.tick - (me.deathTick || 0)) / 60);
        drawDino(ctx, C.DINO_X, GROUND, me, me.color, runFrame, meAlpha);
        if (me.alive && view.countdown > 0) {
          ctx.fillStyle = me.color; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('YOU', C.DINO_X + 24, GROUND - me.y - 62);
          tri(ctx, C.DINO_X + 19, GROUND - me.y - 57, C.DINO_X + 29, GROUND - me.y - 57, C.DINO_X + 24, GROUND - me.y - 52);
        }
      }

      this.hud(view, night);
    }

    hud(view, night) {
      const { ctx } = this;
      const W = this.w;
      const ink = night > 0.5 ? '#e8e9f3' : '#3b3326';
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
      ctx.fillText('HI ' + pad(Math.max(view.hi || 0, me && me.alive ? score : 0)), W - 80, 10);
      ctx.globalAlpha = 1;

      // Live standings
      if (view.players.length > 1) {
        const list = [...view.players].filter((p) => !p.gone).sort((a, b) => (b.alive - a.alive) || (b.score - a.score));
        const rowH = 14, boxW = 132, boxH = 8 + list.length * rowH;
        ctx.fillStyle = night > 0.5 ? 'rgba(10,12,30,0.45)' : 'rgba(255,255,255,0.6)';
        rr(ctx, 8, 8, boxW, boxH, 6);
        ctx.textAlign = 'left';
        ctx.font = '11px system-ui, sans-serif';
        list.forEach((p, i) => {
          const y = 12 + i * rowH;
          ctx.globalAlpha = p.alive ? 1 : 0.45;
          ctx.fillStyle = p.color; rr(ctx, 14, y + 2, 9, 9, 2);
          ctx.fillStyle = ink;
          ctx.font = (p.me ? 'bold ' : '') + '11px system-ui, sans-serif';
          let name = p.name; if (name.length > 12) name = name.slice(0, 11) + '…';
          ctx.fillText(name, 28, y);
          ctx.textAlign = 'right';
          ctx.fillText(p.alive ? String(p.score) : '✕ ' + p.score, 8 + boxW - 6, y);
          ctx.textAlign = 'left';
        });
        ctx.globalAlpha = 1;
      }

      // Countdown / banners
      ctx.textAlign = 'center';
      if (view.countdown > 0) {
        const n = Math.ceil(view.countdown / 1000);
        ctx.font = 'bold 56px system-ui, sans-serif';
        ctx.fillStyle = ink;
        ctx.fillText(n > 3 ? 'Ready' : String(n), W / 2, 60);
        ctx.font = '13px system-ui, sans-serif';
        ctx.fillText('Jump: Space / ↑ / tap   ·   Duck: ↓ / hold DUCK', W / 2, 128);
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
  window.DinoRender2D = window.DinoRender = { Renderer, drawDino, shade, VIEW_H };
})();
