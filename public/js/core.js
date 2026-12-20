// Dino Dash — shared deterministic game core.
// Runs unchanged in the browser (window.DinoCore) and in Node (require).
// Every client and the server build the same course from the same seed, and the
// world advances in fixed 60 Hz ticks, so only dino heights need to go over the wire.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DinoCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TICK_RATE = 60;
  const DT = 1 / TICK_RATE;
  const TICK_MS = 1000 / TICK_RATE;

  const DINO_X = 60;            // dino's left edge, in screen units from the left
  const GRAVITY = 2500;         // px / s^2
  const JUMP_V = 780;           // px / s
  const FAST_FALL = 3;          // gravity multiplier while holding duck in the air
  const JUMP_BUFFER = 7;        // ticks a jump press is remembered before landing

  const SPEED_START = 380;      // px / s
  const SPEED_MAX = 1000;
  const SPEED_RAMP_DIST = 60000;
  const BIRD_MIN_DIST = 7000;
  const NIGHT_EVERY = 25000;

  // Ten avatars, one per seat (rooms hold up to 10), so no two players in a room ever share one.
  // `model` is a CC0 Quaternius dinosaur in /models; `color` tints it and marks the player in the UI.
  const AVATARS = [
    { id: 'rex', name: 'Rex', model: 'trex', color: '#3fa34d' },
    { id: 'ember', name: 'Ember', model: 'raptor', color: '#e4572e' },
    { id: 'tank', name: 'Tank', model: 'triceratops', color: '#2e86de' },
    { id: 'spike', name: 'Spike', model: 'stegosaurus', color: '#f4b400' },
    { id: 'honk', name: 'Honk', model: 'parasaurolophus', color: '#9b59b6' },
    { id: 'neck', name: 'Longneck', model: 'apatosaurus', color: '#16a5a5' },
    { id: 'bubbles', name: 'Bubbles', model: 'dino', color: '#e84393' },
    { id: 'ash', name: 'Ash', model: 'trex', color: '#7f8c8d' },
    { id: 'blaze', name: 'Blaze', model: 'raptor', color: '#ff7f11' },
    { id: 'frost', name: 'Frost', model: 'triceratops', color: '#5c6bc0' },
  ];
  const AVATAR_BY_ID = Object.fromEntries(AVATARS.map((a) => [a.id, a]));
  const avatarOf = (id) => AVATAR_BY_ID[id] || AVATARS[0];
  const isAvatar = (id) => Object.prototype.hasOwnProperty.call(AVATAR_BY_ID, id);
  const COLORS = AVATARS.map((a) => a.color);

  // Hitboxes relative to the dino's feet (x from DINO_X, y up from ground).
  const STAND_BOXES = [{ x: 10, y: 0, w: 22, h: 32 }, { x: 22, y: 30, w: 20, h: 15 }];
  const DUCK_BOXES = [{ x: 2, y: 0, w: 38, h: 20 }, { x: 36, y: 10, w: 18, h: 14 }];
  const BIRD_LEVELS = [8, 30, 58]; // low: jump it · mid: duck (or jump) · high: just keep running

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function speedAt(dist) {
    return SPEED_START + (SPEED_MAX - SPEED_START) * Math.min(1, dist / SPEED_RAMP_DIST);
  }

  function scoreOf(dist) { return Math.floor(dist / 10); }

  class Course {
    constructor(seed) {
      this.rng = mulberry32(seed >>> 0);
      this.obstacles = [];
      this.nextX = 900;
      this.count = 0;
    }
    ensure(upTo) { while (this.nextX < upTo) this._spawn(); }
    trim(before) {
      let i = 0;
      while (i < this.obstacles.length && this.obstacles[i].x + this.obstacles[i].w < before) i++;
      if (i) this.obstacles.splice(0, i);
    }
    _spawn() {
      const r = this.rng, x = this.nextX, sp = speedAt(x);
      let o;
      if (x > BIRD_MIN_DIST && r() < 0.22) {
        const lvl = Math.floor(r() * 3);
        o = { type: 'bird', x, y: BIRD_LEVELS[lvl], w: 42, h: 24, lvl };
      } else {
        const large = r() < 0.45;
        const maxN = x > 18000 ? 3 : x > 5000 ? 2 : 1;
        const n = 1 + Math.floor(r() * maxN);
        const uw = large ? 24 : 16;
        o = { type: 'cactus', x, y: 0, w: n * uw + (n - 1) * 2, h: large ? 48 : 34, n, large, v: Math.floor(r() * 1e6) };
      }
      o.id = this.count++;
      this.obstacles.push(o);
      this.nextX = x + o.w + sp * (0.74 + r() * 0.65);
    }
  }

  class World {
    constructor(seed) {
      this.seed = seed;
      this.course = new Course(seed);
      this.tick = 0;
      this.dist = 0;
      this.speed = SPEED_START;
      this.course.ensure(2500);
    }
    step() {
      this.speed = speedAt(this.dist);
      this.dist += this.speed * DT;
      this.tick++;
      this.course.ensure(this.dist + 2500);
      this.course.trim(this.dist - 300);
    }
    get score() { return scoreOf(this.dist); }
    get night() {
      // 0 = day, 1 = night, eased at the edges of each phase
      const phase = this.dist / NIGHT_EVERY;
      if (phase < 1) return 0;
      const inPhase = phase - Math.floor(phase);
      const isNight = Math.floor(phase) % 2 === 1;
      const edge = 0.08;
      let t = 1;
      if (inPhase < edge) t = inPhase / edge;
      return isNight ? t : 1 - t;
    }
  }

  function newDino() {
    return { y: 0, vy: 0, duck: false, alive: true, deathTick: -1, deathDist: 0, jumpBuf: 0 };
  }

  function onGround(d) { return d.y <= 0 && d.vy <= 0; }
  function isDucking(d) { return d.duck && d.y <= 0; }

  function hit(a, ax, ay, o) {
    let ox, oy, ow, oh;
    if (o.type === 'bird') { ox = o.x + 4; ow = o.w - 8; oy = o.y + 4; oh = o.h - 10; }
    else { ox = o.x + 3; ow = o.w - 6; oy = 0; oh = o.h - 3; }
    const x1 = ax + a.x, y1 = ay + a.y;
    return x1 < ox + ow && x1 + a.w > ox && y1 < oy + oh && y1 + a.h > oy;
  }

  function collides(d, world) {
    const wx = world.dist + DINO_X;
    const boxes = isDucking(d) ? DUCK_BOXES : STAND_BOXES;
    for (const o of world.course.obstacles) {
      if (o.x > wx + 60) break;
      if (o.x + o.w < wx) continue;
      for (const b of boxes) if (hit(b, wx, d.y, o)) return true;
    }
    return false;
  }

  // Advance one dino by one tick. Call after world.step(). Returns true on the tick it dies.
  function stepDino(d, input, world) {
    if (!d.alive) return false;
    if (input.jump) d.jumpBuf = JUMP_BUFFER;
    if (d.jumpBuf > 0 && onGround(d)) { d.vy = JUMP_V; d.jumpBuf = 0; }
    else if (d.jumpBuf > 0) d.jumpBuf--;
    d.duck = !!input.duck;
    if (d.y > 0 || d.vy > 0) {
      d.vy -= GRAVITY * (d.duck ? FAST_FALL : 1) * DT;
      d.y += d.vy * DT;
      if (d.y <= 0) { d.y = 0; d.vy = 0; }
    }
    if (collides(d, world)) {
      d.alive = false;
      d.deathTick = world.tick;
      d.deathDist = world.dist;
      return true;
    }
    return false;
  }

  // ---- Computer players ----
  const BOT_LEVELS = {
    easy: { err: 0.07, miss: 0.045 },
    normal: { err: 0.038, miss: 0.016 },
    hard: { err: 0.014, miss: 0.004 },
  };
  const BOT_NAMES = ['Pip', 'Sprout', 'Dot', 'Pebble', 'Comet', 'Fern', 'Bolt', 'Mossy', 'Twig', 'Zippy', 'Cinder', 'Nova'];

  class Bot {
    constructor(level, seed) {
      this.p = BOT_LEVELS[level] || BOT_LEVELS.normal;
      this.rng = mulberry32((seed >>> 0) ^ 0x9e3779b9);
      this.target = -1;
    }
    gauss() {
      const u = 1 - this.rng(), v = this.rng();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
    decide(d, world) {
      if (!d.alive) return {};
      const wx = world.dist + DINO_X;
      let o = null;
      for (const ob of world.course.obstacles) if (ob.x + ob.w > wx) { o = ob; break; }
      if (!o) return {};
      if (o.id !== this.target) {
        this.target = o.id;
        this.offset = this.gauss() * this.p.err;
        // Mistakes creep up as the game speeds up, so even hard bots eventually fall.
        this.fumble = this.rng() < this.p.miss * (1 + world.dist / 30000);
        this.done = false;
      }
      const rel = o.x - wx;
      const sp = world.speed;
      if (o.type === 'bird' && o.lvl === 2) return {};
      if (o.type === 'bird' && o.lvl === 1) {
        return { duck: !this.fumble && rel < sp * (0.28 + this.offset) };
      }
      if (this.done || this.fumble) return {};
      const toApex = sp * (JUMP_V / GRAVITY);
      if (rel + o.w / 2 - 20 <= toApex + sp * this.offset) {
        if (onGround(d)) this.done = true;
        return { jump: true };
      }
      // Falling with the next obstacle close: drop faster, like a person would.
      if (d.y > 0 && d.vy < 0 && rel < sp * 0.45) return { duck: true };
      return {};
    }
  }

  return {
    TICK_RATE, DT, TICK_MS, DINO_X, GRAVITY, JUMP_V, SPEED_START, SPEED_MAX, COLORS, AVATARS, avatarOf, isAvatar,
    BOT_LEVELS, BOT_NAMES, mulberry32, speedAt, scoreOf, Course, World, Bot,
    newDino, stepDino, isDucking, onGround, collides,
  };
});
