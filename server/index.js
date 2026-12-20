'use strict';
// Dino Dash server: static files + WebSocket rooms. Bots run here so every client sees the same ones.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const C = require('../public/js/core.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;
const COUNTDOWN_MS = 3500;
const SNAP_EVERY = 3; // ticks → 20 Hz

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200); return res.end('ok'); }
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) {
      // Unknown paths fall back to the app shell (e.g. /r/ABCD style links).
      return fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        if (e2) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(html);
      });
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.png' ? 'public, max-age=86400' : 'no-cache',
    });
    res.end(data);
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

function pickColor(room) {
  const used = new Set(members(room).map((m) => m.color));
  return C.COLORS.find((c) => !used.has(c)) || C.COLORS[room.members.size % C.COLORS.length];
}

function roomView(room) {
  return {
    t: 'room', code: room.code, name: room.name, hostId: room.hostId, phase: room.phase,
    settings: { maxPlayers: room.maxPlayers, isPublic: room.isPublic, botLevel: room.botLevel, fillBots: room.fillBots },
    members: members(room).map((m) => ({ id: m.id, name: m.name, color: m.color, bot: !!m.bot, wins: room.wins.get(m.id) || 0 })),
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
    .map((r) => ({ code: r.code, name: r.name, players: humans(r).length, bots: r.members.size - humans(r).length, max: r.maxPlayers, phase: r.phase }))
    .slice(0, 30);
}

function addBot(room) {
  if (room.members.size >= room.maxPlayers) return false;
  const used = new Set(members(room).map((m) => m.name));
  const name = C.BOT_NAMES.find((n) => !used.has('🤖 ' + n)) || 'Bot';
  const id = 'b' + nextId++;
  room.members.set(id, { id, name: '🤖 ' + name, color: pickColor(room), bot: true });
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
    if (g && g.alive) killHuman(room, client.id, room.game.world.tick, room.game.world.dist);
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
  const world = new C.World(seed);
  const game = { seed, startAt, world, humans: new Map(), bots: new Map(), timer: null, over: false };
  let i = 0;
  for (const m of room.members.values()) {
    if (m.bot) game.bots.set(m.id, { dino: C.newDino(), ai: new C.Bot(room.botLevel, seed + 977 * ++i) });
    else game.humans.set(m.id, { alive: true, y: 0, duck: 0, dist: 0, tick: 0 });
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
    t: 'start', seed: g.seed, startAt: g.startAt, botLevel: room.botLevel,
    entrants: members(room).filter((m) => g.humans.has(m.id) || g.bots.has(m.id))
      .map((m) => ({ id: m.id, name: m.name, color: m.color, bot: !!m.bot })),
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
      if (C.stepDino(b.dino, b.ai.decide(b.dino, g.world), g.world)) {
        broadcast(room, { t: 'died', id, tick: g.world.tick, dist: b.dino.deathDist });
      }
    }
    if (g.world.tick % SNAP_EVERY === 0) sendSnap(room);
    // A human whose updates stopped long ago (tab closed without a clean disconnect) is out.
    for (const [id, h] of g.humans) {
      if (h.alive && g.world.tick - h.tick > C.TICK_RATE * 6) killHuman(room, id, g.world.tick, g.world.dist);
    }
    if (checkEnd(room)) return;
  }
}

function sendSnap(room) {
  const g = room.game;
  const p = [];
  for (const [id, b] of g.bots) p.push([id, Math.round(b.dino.y), C.isDucking(b.dino) ? 1 : 0, b.dino.alive ? 1 : 0]);
  for (const [id, h] of g.humans) p.push([id, Math.round(h.y), h.duck ? 1 : 0, h.alive ? 1 : 0]);
  broadcast(room, { t: 'snap', k: g.world.tick, p });
}

function killHuman(room, id, tick, dist) {
  const h = room.game && room.game.humans.get(id);
  if (!h || !h.alive) return;
  h.alive = false;
  h.deathTick = tick;
  h.dist = dist;
  broadcast(room, { t: 'died', id, tick, dist });
}

function checkEnd(room) {
  const g = room.game;
  if (!g || g.over) return false;
  const anyAlive = [...g.humans.values()].some((h) => h.alive) || [...g.bots.values()].some((b) => b.dino.alive);
  if (anyAlive && humans(room).length) return false;
  g.over = true;
  const byId = new Map(members(room).map((m) => [m.id, m]));
  const ranking = [];
  for (const [id, h] of g.humans) ranking.push({ id, dist: h.dist, tick: h.deathTick ?? g.world.tick });
  for (const [id, b] of g.bots) ranking.push({ id, dist: b.dino.deathDist, tick: b.dino.deathTick });
  ranking.sort((a, b) => b.dist - a.dist);
  const out = ranking.map((r) => {
    const m = byId.get(r.id);
    return { id: r.id, name: m ? m.name : 'left', color: m ? m.color : '#999', bot: r.id[0] === 'b', score: C.scoreOf(r.dist), left: !m };
  });
  const winner = out.find((r) => !r.left);
  if (winner) room.wins.set(winner.id, (room.wins.get(winner.id) || 0) + 1);
  stopGame(room);
  room.phase = 'lobby';
  broadcast(room, { t: 'results', ranking: out });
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
  const client = { id: 'p' + nextId++, ws, name: 'Player', room: null, alive: true };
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
    case 'hello': client.name = clean(m.name, 16) || 'Player'; return;
    case 'rooms': return send(client.ws, { t: 'rooms', rooms: publicRooms() });

    case 'create': {
      leaveRoom(client);
      const r = {
        code: newCode(), name: clean(m.name, 24) || `${client.name}'s room`, hostId: client.id,
        maxPlayers: clamp(m.maxPlayers ?? 4, MIN_PLAYERS, MAX_PLAYERS), isPublic: !!m.isPublic,
        botLevel: C.BOT_LEVELS[m.botLevel] ? m.botLevel : 'normal', fillBots: m.fillBots !== false,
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
      const h = g && g.humans.get(client.id);
      if (!h || !h.alive) return;
      h.y = Math.max(0, Math.min(400, +m.y || 0));
      h.duck = m.d ? 1 : 0;
      h.tick = Math.min(g.world.tick + 30, m.k | 0);
      return;
    }
    case 'dead': {
      const g = room && room.game;
      if (!g) return;
      // Trust the client's own simulation, within what the shared world allows.
      const tick = Math.min(g.world.tick + 30, Math.max(0, m.tick | 0));
      const dist = Math.min(+m.dist || 0, g.world.dist + 2000);
      killHuman(room, client.id, tick, dist);
      checkEnd(room);
      return;
    }
  }
}

function joinRoom(client, r) {
  client.room = r;
  r.members.set(client.id, { id: client.id, name: client.name, color: pickColor(r), bot: false, ws: client.ws });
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
