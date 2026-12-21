'use strict';
// Dino Dash server: static files + WebSocket rooms. Bots run here so every client sees the same ones.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const C = require('../public/js/core.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;
const COUNTDOWN_MS = 3500;
const SNAP_EVERY = 3; // ticks → 20 Hz
const BOOST_LATE = 90;  // ticks a boost request may trail the server clock (network delay)
const BOOST_EARLY = 30; // ticks it may lead it (clock drift)
const FINISH_GRACE = 30; // ticks a race stays open after the first finish, for finishes still in flight
const FINISH_SLACK = 1500; // how far short of the goal (by our account) a person may claim to finish

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8',
};
const LONG_CACHE = new Set(['.png', '.glb', '.woff2']);

// The public address goes into the canonical link, social tags, sitemap and robots.txt.
// Render sets RENDER_EXTERNAL_URL; SITE_URL overrides it (e.g. for a custom domain).
const SITE_URL_ENV = (process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const GOOGLE_VERIFY = process.env.GOOGLE_SITE_VERIFICATION || '';
const BUILD_DATE = new Date().toISOString().slice(0, 10);

function siteUrl(req) {
  if (SITE_URL_ENV) return SITE_URL_ENV;
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return `${proto}://${req.headers.host || 'localhost:' + PORT}`;
}

const escAttr = (s) => s.replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);

function fillTemplate(html, req) {
  const verify = GOOGLE_VERIFY ? `<meta name="google-site-verification" content="${escAttr(GOOGLE_VERIFY)}">` : '';
  return html.replaceAll('%SITE_URL%', siteUrl(req)).replace('%GOOGLE_VERIFY%', verify);
}

function reply(req, res, status, type, body, cache) {
  const headers = { 'Content-Type': type, 'Cache-Control': cache, 'Vary': 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff' };
  const compressible = /text|javascript|json|manifest|svg|xml/.test(type) && body.length > 1024;
  if (compressible && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    headers['Content-Encoding'] = 'gzip';
    body = zlib.gzipSync(body);
  }
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

const NOT_FOUND = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Page not found — Dino Dash</title></head>
<body style="font-family:system-ui,sans-serif;text-align:center;padding:4rem 1rem;background:#f6f0e1;color:#2f2a20">
<h1>This page ran into a cactus</h1><p><a href="/">Play Dino Dash, the free multiplayer dino game</a></p></body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200); return res.end('ok'); }

  if (url.pathname === '/robots.txt') {
    return reply(req, res, 200, MIME['.txt'], `User-agent: *\nAllow: /\nDisallow: /ws\n\nSitemap: ${siteUrl(req)}/sitemap.xml\n`, 'public, max-age=3600');
  }
  // A plain summary for AI search and assistants (https://llmstxt.org).
  if (url.pathname === '/llms.txt') {
    const u = siteUrl(req);
    const txt = `# Dino Dash

> Free 3D multiplayer dinosaur runner game that plays in the browser on phones, tablets and PC. No download, account or ads.

Play at ${u}/

## What it is
- Online rooms for 2 to 10 players: share a 4-letter code or invite link, or list the room publicly.
- Computer opponents (easy, normal, hard) fill empty seats; vs-computer and solo runs work offline once loaded.
- Jump cacti and low birds, duck birds at head height. The game speeds up and day turns to night.
- Two modes: last dino standing, or race mode (first to 3,000, 5,000 or 10,000 points wins).
- 3D graphics by default (three.js, animated dinosaurs) or a Classic flat 2D look.
- 10 dinosaur avatars: T-Rex, Velociraptor, Triceratops, Stegosaurus, Parasaurolophus, Apatosaurus and a cartoon dino.
- Installable as an app (PWA) on Android, iPhone and desktop.

## Controls
- Jump: Space, Up arrow or W; on phones tap the screen or JUMP.
- Duck: Down arrow or S; on phones hold DUCK.
`;
    return reply(req, res, 200, MIME['.txt'], txt, 'public, max-age=3600');
  }
  if (url.pathname === '/sitemap.xml') {
    const u = siteUrl(req);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
      `  <url><loc>${u}/</loc><lastmod>${BUILD_DATE}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority>` +
      `<image:image><image:loc>${u}/og-image.png</image:loc></image:image></url>\n</urlset>\n`;
    return reply(req, res, 200, 'application/xml; charset=utf-8', xml, 'public, max-age=3600');
  }

  let p;
  try { p = decodeURIComponent(url.pathname); } catch { p = '/404'; }
  if (p === '/' || p === '/index.html') p = '/index.html';
  if (p === '/favicon.ico') p = '/icons/icon-192.png';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    // A real 404, so search engines don't index endless copies of the home page.
    if (err) return reply(req, res, 404, MIME['.html'], NOT_FOUND, 'no-cache');
    const ext = path.extname(file);
    if (p === '/index.html') return reply(req, res, 200, MIME['.html'], fillTemplate(data.toString('utf8'), req), 'no-cache');
    reply(req, res, 200, MIME[ext] || 'application/octet-stream', data, LONG_CACHE.has(ext) ? 'public, max-age=604800' : 'no-cache');
  });
});

// ---------------- rooms ----------------
const rooms = new Map();
const clients = new Map(); // id -> client
let nextId = 1;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v | 0));

function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

function members(room) { return [...room.members.values()]; }
function humans(room) { return members(room).filter((m) => !m.bot); }

// ---------------- avatars ----------------
// Every member of a room holds a different avatar. There are as many avatars as seats,
// so a free one always exists. People outrank computer players: a person can take a
// computer player's avatar, and that computer player moves to another free one.
function freeAvatar(room, preferred) {
  const used = new Set(members(room).map((m) => m.avatar));
  if (preferred && C.isAvatar(preferred) && !used.has(preferred)) return preferred;
  const free = C.AVATARS.find((a) => !used.has(a.id));
  return free ? free.id : C.AVATARS[0].id;
}

function setAvatar(m, id) {
  m.avatar = id;
  m.color = C.avatarOf(id).color;
}

// Give `m` the avatar `id` if no other person holds it. Returns false if a person does.
function claimAvatar(room, m, id) {
  if (!C.isAvatar(id)) return false;
  const holder = members(room).find((o) => o !== m && o.avatar === id);
  if (holder && !holder.bot) return false;
  const old = m.avatar;
  setAvatar(m, id);
  if (holder) setAvatar(holder, old && old !== id ? old : freeAvatar(room));
  return true;
}

function roomView(room) {
  return {
    t: 'room', code: room.code, name: room.name, hostId: room.hostId, phase: room.phase,
    settings: { maxPlayers: room.maxPlayers, isPublic: room.isPublic, botLevel: room.botLevel, fillBots: room.fillBots, goal: room.goal, theme: room.theme },
    members: members(room).map((m) => ({ id: m.id, name: m.name, avatar: m.avatar, color: m.color, bot: !!m.bot, wins: room.wins.get(m.id) || 0 })),
  };
}

function broadcast(room, msg) {
  const s = JSON.stringify(msg);
  for (const m of room.members.values()) if (!m.bot && m.ws.readyState === 1) m.ws.send(s);
}
const pushRoom = (room) => broadcast(room, roomView(room));

function publicRooms() {
  return [...rooms.values()]
    .filter((r) => r.isPublic)
    .map((r) => ({ code: r.code, name: r.name, players: humans(r).length, bots: r.members.size - humans(r).length, max: r.maxPlayers, phase: r.phase, goal: r.goal, theme: r.theme }))
    .slice(0, 30);
}

function addBot(room) {
  if (room.members.size >= room.maxPlayers) return false;
  const used = new Set(members(room).map((m) => m.name));
  const name = C.BOT_NAMES.find((n) => !used.has('🤖 ' + n)) || 'Bot';
  const id = 'b' + nextId++;
  const bot = { id, name: '🤖 ' + name, bot: true };
  setAvatar(bot, freeAvatar(room));
  room.members.set(id, bot);
  return true;
}

function removeBot(room) {
  const bots = members(room).filter((m) => m.bot);
  if (!bots.length) return false;
  room.members.delete(bots[bots.length - 1].id);
  return true;
}

function leaveRoom(client) {
  const room = client.room;
  if (!room) return;
  client.room = null;
  room.members.delete(client.id);
  if (room.game) {
    const g = room.game.humans.get(client.id);
    if (g && g.alive) killHuman(room, client.id, room.game.world.tick, room.game.world.dist + g.ahead);
  }
  if (!humans(room).length) {
    stopGame(room);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === client.id) room.hostId = humans(room)[0].id;
  pushRoom(room);
  checkEnd(room);
}

// ---------------- game ----------------
function startGame(room) {
  if (room.fillBots) while (room.members.size < room.maxPlayers && addBot(room));
  const seed = (Math.random() * 2 ** 32) >>> 0;
  const startAt = Date.now() + COUNTDOWN_MS;
  const world = new C.World(seed, room.goal);
  // Every race gets its own id, even in the same room. Boost charges and every in-race
  // message are tied to it, so nothing carries over from (or replays into) another race.
  const game = {
    id: crypto.randomUUID(), seed, startAt, world, goal: world.goal, theme: room.theme, firstFinish: null,
    humans: new Map(), bots: new Map(), entrants: new Map(), timer: null, over: false,
  };
  let i = 0;
  for (const m of room.members.values()) {
    game.entrants.set(m.id, { name: m.name, avatar: m.avatar, color: m.color });
    if (m.bot) game.bots.set(m.id, { dino: C.newDino(), ai: new C.Bot(room.botLevel, seed + 977 * ++i) });
    else game.humans.set(m.id, { alive: true, y: 0, duck: 0, dist: 0, tick: 0, ahead: 0, boostEnd: 0, boostsUsed: 0, stunEnd: 0, ghostEnd: 0, finishTick: -1 });
  }
  room.game = game;
  room.phase = 'playing';
  broadcast(room, startMsg(room));
  pushRoom(room);
  game.timer = setInterval(() => tickGame(room), C.TICK_MS / 2);
}

function startMsg(room) {
  const g = room.game;
  return {
    t: 'start', g: g.id, seed: g.seed, startAt: g.startAt, botLevel: room.botLevel, goal: g.goal, theme: g.theme,
    entrants: members(room).filter((m) => g.humans.has(m.id) || g.bots.has(m.id))
      .map((m) => ({ id: m.id, name: m.name, avatar: m.avatar, color: m.color, bot: !!m.bot })),
  };
}

function tickGame(room) {
  const g = room.game;
  if (!g || g.over) return;
  const target = Math.floor((Date.now() - g.startAt) / C.TICK_MS);
  let steps = 0;
  while (g.world.tick < target && steps++ < 600) {
    g.world.step();
    for (const [id, b] of g.bots) {
      const died = C.stepDino(b.dino, b.ai.decide(b.dino, g.world), g.world);
      if (b.dino.boostStart === g.world.tick) broadcast(room, { t: 'boost', g: g.id, id, k: g.world.tick });
      if (died) broadcast(room, { t: 'died', g: g.id, id, tick: g.world.tick, dist: b.dino.deathDist });
      if (b.dino.finishTick === g.world.tick) markFinish(room, id, g.world.tick);
    }
    // The server's own account of how far each person has boosted ahead (or, stunned, fallen behind).
    for (const h of g.humans.values()) {
      if (h.alive && C.isBoosting(h, g.world.tick)) h.ahead += C.boostExtra(g.world.speed);
      if (h.alive && C.isStunned(h, g.world.tick)) h.ahead -= C.stunLoss(g.world.speed);
    }
    if (g.world.tick % SNAP_EVERY === 0) sendSnap(room);
    // A human whose updates stopped long ago (tab closed without a clean disconnect) is out.
    for (const [id, h] of g.humans) {
      if (h.alive && g.world.tick - h.tick > C.TICK_RATE * 6) killHuman(room, id, g.world.tick, g.world.dist + h.ahead);
    }
    if (checkEnd(room)) return;
  }
}

function sendSnap(room) {
  const g = room.game;
  const p = [];
  const k = g.world.tick;
  // Last field: 1 stunned after a race crash, 2 blinking back in, 0 running.
  const st = (d) => (C.isStunned(d, k) ? 1 : C.isGhost(d, k) ? 2 : 0);
  for (const [id, b] of g.bots) p.push([id, Math.round(b.dino.y), C.isDucking(b.dino) ? 1 : 0, b.dino.alive ? 1 : 0, Math.round(b.dino.ahead), st(b.dino)]);
  for (const [id, h] of g.humans) p.push([id, Math.round(h.y), h.duck ? 1 : 0, h.alive ? 1 : 0, Math.round(h.ahead), st(h)]);
  broadcast(room, { t: 'snap', g: g.id, k: g.world.tick, p });
}

function killHuman(room, id, tick, dist) {
  const h = room.game && room.game.humans.get(id);
  if (!h || !h.alive) return;
  h.alive = false;
  h.deathTick = tick;
  h.dist = dist;
  broadcast(room, { t: 'died', g: room.game.id, id, tick, dist });
}

// A person asks to boost at their tick `k`. Every rule is checked here against this race's
// own record, so a modified client can't boost by day, without a charge, or twice at once.
function tryBoost(room, id, k) {
  const g = room.game;
  const h = g.humans.get(id);
  const now = g.world.tick;
  k = k | 0;
  const ok = h && h.alive && k >= now - BOOST_LATE && k <= now + BOOST_EARLY && k >= h.boostEnd && k >= h.stunEnd &&
    C.boostCharges(h.boostsUsed, Math.min(k, now)) > 0 &&
    // The night eases in and out over a few seconds, which covers the request's delay.
    C.nightAt(g.world.dist + h.ahead) > 0;
  if (!ok) return false;
  h.boostsUsed++;
  h.boostEnd = k + C.BOOST_TICKS;
  // Catch up on the ticks that already went by since the client started it.
  const behind = Math.max(0, Math.min(now, h.boostEnd) - k);
  h.ahead += C.boostExtra(g.world.speed) * behind;
  broadcast(room, { t: 'boost', g: g.id, id, k });
  return true;
}

// A person crashed at their tick `k` in a race: stand them still in our account too,
// catching up on the ticks that already went by.
function humanCrash(room, id, k) {
  const g = room.game;
  const h = g.humans.get(id);
  const now = g.world.tick;
  k = k | 0;
  if (!g.goal || !h || !h.alive || k < now - BOOST_LATE || k > now + BOOST_EARLY || k < h.ghostEnd) return;
  // Take back boost distance we credited after the crash.
  if (h.boostEnd > k) h.ahead -= C.boostExtra(g.world.speed) * Math.max(0, Math.min(now, h.boostEnd) - k);
  C.crash(h, k);
  h.ahead -= C.stunLoss(g.world.speed) * Math.max(0, Math.min(now, k + C.STUN_TICKS) - k);
}

// A person says they reached the goal at their tick `k`. Accept it if our own account of
// their distance at that tick is close enough.
function humanFinish(room, id, k) {
  const g = room.game;
  const h = g.humans.get(id);
  const now = g.world.tick;
  k = k | 0;
  if (!g.goal || !h || !h.alive || h.finishTick >= 0 || k < now - BOOST_LATE || k > now + BOOST_EARLY) return;
  const est = g.world.dist + h.ahead - g.world.speed * C.DT * (now - k);
  if (est < g.goal * 10 - FINISH_SLACK) return;
  markFinish(room, id, k);
}

function markFinish(room, id, k) {
  const g = room.game;
  const h = g.humans.get(id);
  if (h) h.finishTick = k;
  if (g.firstFinish == null || k < g.firstFinish) g.firstFinish = k;
  broadcast(room, { t: 'finish', g: g.id, id, k });
}

function checkEnd(room) {
  const g = room.game;
  if (!g || g.over) return false;
  const anyAlive = [...g.humans.values()].some((h) => h.alive) || [...g.bots.values()].some((b) => b.dino.alive);
  // A race ends a moment after the first finish, so finishes still on their way can count.
  const raceDone = g.goal && g.firstFinish != null && g.world.tick >= g.firstFinish + FINISH_GRACE;
  if (anyAlive && humans(room).length && !raceDone) return false;
  g.over = true;
  const byId = new Map(members(room).map((m) => [m.id, m]));
  const ranking = [];
  const fin = (t) => (t != null && t >= 0 ? t : null);
  for (const [id, h] of g.humans) ranking.push({ id, dist: h.alive ? g.world.dist + h.ahead : h.dist, finish: fin(h.finishTick) });
  for (const [id, b] of g.bots) ranking.push({ id, dist: b.dino.alive ? C.distOf(b.dino, g.world) : b.dino.deathDist, finish: fin(b.dino.finishTick) });
  // Finishers in the order they crossed the line, then everyone else by distance.
  ranking.sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.dist - a.dist);
  const out = ranking.map((r) => {
    const m = byId.get(r.id);
    const e = g.entrants.get(r.id);
    return {
      id: r.id, name: m ? m.name : e.name, avatar: e.avatar, color: e.color, bot: r.id[0] === 'b', score: C.scoreOf(r.dist), left: !m,
      time: r.finish != null ? r.finish / C.TICK_RATE : null,
    };
  });
  C.placeRanking(out);
  // Everyone still here who shares first place gets the win (a dead heat is a shared win).
  const top = out.find((r) => !r.left);
  for (const r of out) if (top && !r.left && r.place === top.place) room.wins.set(r.id, (room.wins.get(r.id) || 0) + 1);
  stopGame(room);
  room.phase = 'lobby';
  broadcast(room, { t: 'results', g: g.id, goal: g.goal, ranking: out });
  pushRoom(room);
  return true;
}

function stopGame(room) {
  if (room.game) clearInterval(room.game.timer);
  room.game = null;
}

// ---------------- sockets ----------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

wss.on('connection', (ws) => {
  const client = { id: 'p' + nextId++, ws, name: 'Player', avatar: null, room: null, alive: true };
  clients.set(client.id, client);
  send(ws, { t: 'welcome', id: client.id, now: Date.now() });

  ws.on('pong', () => { client.alive = true; });
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    try { handle(client, m); } catch (e) { console.error('handler error', e); }
  });
  ws.on('close', () => { leaveRoom(client); clients.delete(client.id); });
});

function handle(client, m) {
  const room = client.room;
  const isHost = room && room.hostId === client.id;
  switch (m.t) {
    case 'ping': return send(client.ws, { t: 'pong', c: m.c, s: Date.now() });
    case 'hello':
      client.name = clean(m.name, 16) || 'Player';
      if (C.isAvatar(m.avatar)) client.avatar = m.avatar;
      return;
    case 'avatar': {
      if (!C.isAvatar(m.avatar)) return;
      client.avatar = m.avatar; // remembered as the preference for the next room
      if (!room) return;
      const me = room.members.get(client.id);
      if (me.avatar === m.avatar) return pushRoom(room);
      if (room.phase !== 'lobby') return send(client.ws, { t: 'error', msg: 'You can change dinos between races.' });
      if (!claimAvatar(room, me, m.avatar)) {
        const holder = members(room).find((o) => o.avatar === m.avatar);
        send(client.ws, { t: 'error', msg: `${holder ? holder.name : 'Someone'} already picked ${C.avatarOf(m.avatar).name}.` });
      }
      return pushRoom(room);
    }
    case 'rooms': return send(client.ws, { t: 'rooms', rooms: publicRooms() });

    case 'create': {
      leaveRoom(client);
      const r = {
        code: newCode(), name: clean(m.name, 24) || `${client.name}'s room`, hostId: client.id,
        maxPlayers: clamp(m.maxPlayers ?? 4, MIN_PLAYERS, MAX_PLAYERS), isPublic: !!m.isPublic,
        botLevel: C.BOT_LEVELS[m.botLevel] ? m.botLevel : 'normal', fillBots: m.fillBots !== false,
        goal: C.isGoal(+m.goal) ? +m.goal : 0,
        theme: C.isTheme(m.theme) ? m.theme : 'desert',
        members: new Map(), wins: new Map(), phase: 'lobby', game: null,
      };
      rooms.set(r.code, r);
      joinRoom(client, r);
      return;
    }
    case 'join': {
      const r = rooms.get(clean(m.code, 4).toUpperCase());
      if (!r) return send(client.ws, { t: 'error', msg: 'Room not found. Check the code.' });
      if (r === room) return pushRoom(r);
      if (humans(r).length >= r.maxPlayers) return send(client.ws, { t: 'error', msg: 'That room is full.' });
      leaveRoom(client);
      if (r.members.size >= r.maxPlayers) removeBot(r); // a real player bumps a bot
      joinRoom(client, r);
      return;
    }
    case 'leave': leaveRoom(client); return send(client.ws, { t: 'left' });

    case 'settings': {
      if (!isHost || room.phase !== 'lobby') return;
      if (m.maxPlayers != null) {
        room.maxPlayers = clamp(m.maxPlayers, Math.max(MIN_PLAYERS, humans(room).length), MAX_PLAYERS);
        while (room.members.size > room.maxPlayers && removeBot(room));
      }
      if (m.isPublic != null) room.isPublic = !!m.isPublic;
      if (m.fillBots != null) room.fillBots = !!m.fillBots;
      if (m.botLevel && C.BOT_LEVELS[m.botLevel]) room.botLevel = m.botLevel;
      if (m.goal != null) room.goal = C.isGoal(+m.goal) ? +m.goal : 0;
      if (m.theme != null && C.isTheme(m.theme)) room.theme = m.theme;
      return pushRoom(room);
    }
    case 'addBot': if (isHost && room.phase === 'lobby' && addBot(room)) pushRoom(room); return;
    case 'removeBot': if (isHost && room.phase === 'lobby' && removeBot(room)) pushRoom(room); return;
    case 'kick': {
      if (!isHost || m.id === client.id) return;
      const target = clients.get(m.id);
      if (target && target.room === room) { leaveRoom(target); send(target.ws, { t: 'kicked' }); }
      return;
    }
    case 'start': if (isHost && room.phase === 'lobby') startGame(room); return;

    case 'state': {
      const g = room && room.game;
      if (!g || m.g !== g.id) return; // from another race
      const h = g.humans.get(client.id);
      if (!h || !h.alive) return;
      h.y = Math.max(0, Math.min(400, +m.y || 0));
      h.duck = m.d ? 1 : 0;
      h.tick = Math.min(g.world.tick + 30, m.k | 0);
      return;
    }
    case 'dead': {
      const g = room && room.game;
      if (!g || m.g !== g.id) return;
      const h = g.humans.get(client.id);
      if (!h) return;
      // Trust the client's own simulation, within what the shared world and the
      // boosts this server granted allow.
      const tick = Math.min(g.world.tick + 30, Math.max(0, m.tick | 0));
      const dist = Math.min(+m.dist || 0, g.world.dist + h.ahead + 2000);
      killHuman(room, client.id, tick, dist);
      checkEnd(room);
      return;
    }
    case 'crash': {
      const g = room && room.game;
      if (!g || m.g !== g.id) return;
      humanCrash(room, client.id, m.k);
      return;
    }
    case 'finish': {
      const g = room && room.game;
      if (!g || m.g !== g.id) return;
      humanFinish(room, client.id, m.k);
      return;
    }
    case 'boost': {
      const g = room && room.game;
      if (!g || m.g !== g.id) return;
      if (!tryBoost(room, client.id, m.k)) send(client.ws, { t: 'boostNo', g: g.id, k: m.k | 0 });
      return;
    }
  }
}

function joinRoom(client, r) {
  client.room = r;
  const me = { id: client.id, name: client.name, bot: false, ws: client.ws };
  r.members.set(client.id, me);
  // Take the preferred avatar if no person has it (a computer player holding it moves over).
  if (!client.avatar || !claimAvatar(r, me, client.avatar)) setAvatar(me, freeAvatar(r));
  pushRoom(r);
  // Joining mid-race: watch it, play the next one.
  if (r.game) send(client.ws, { ...startMsg(r), spectate: true });
}

// Drop dead connections.
setInterval(() => {
  for (const c of clients.values()) {
    if (!c.alive) { c.ws.terminate(); continue; }
    c.alive = false;
    try { c.ws.ping(); } catch {}
  }
}, 15000);

server.listen(PORT, () => console.log(`Dino Dash on http://localhost:${PORT}`));
