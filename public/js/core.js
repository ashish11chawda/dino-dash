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

  // Speed boost: earned by staying alive, usable only at night. Each one adds BOOST_MULT - 1
  // of the current speed for BOOST_TICKS, so a boosted dino pulls ahead of the pack (and
  // meets the course's obstacles sooner). Charges belong to one race and die with it.
  const BOOST_TICKS = 10 * TICK_RATE;      // 10 s
  const BOOST_EARN_TICKS = 20 * TICK_RATE; // one charge per 20 s alive
  const BOOST_MULT = 1.35;

  // Race mode: the first dino to reach the goal score wins. A crash doesn't knock you out:
  // you're stunned (standing still while the pack runs on) for STUN_TICKS, then you blink
  // through obstacles for GHOST_TICKS so you can't crash into the same one twice.
  const STUN_TICKS = Math.round(1.2 * TICK_RATE);
  const GHOST_TICKS = TICK_RATE;
  // Night (and with it boosting) starts at score 2500, so every goal is past it: before
  // night nobody can boost and every dino still running would cross the line together.
  const RACE_GOALS = [3000, 5000, 10000];
  const isGoal = (g) => RACE_GOALS.includes(g);

  // Themes only change the look (and a few sounds): every theme has the same course, the
  // same hitboxes and the same two obstacle kinds, a ground one to jump and a flyer.
  // The host picks one for the room; 'india' picks one of the Indian themes from the race seed,
  // so everyone in the race sees the same one.
  const THEMES = [
    { id: 'desert', name: 'Desert', icon: '🌵', ground: 'sleepy saguaro', flyer: 'dragon' },
    { id: 'thar', name: 'Thar', icon: '🐪', ground: 'sleepy camel', flyer: 'peacock' },
    { id: 'kutch', name: 'Rann of Kutch', icon: '🦩', ground: 'salt heaps', flyer: 'flamingos' },
    { id: 'delhi', name: 'Delhi', icon: '✈️', ground: 'barricades', flyer: 'fighter jets' },
    { id: 'kerala', name: 'Kerala', icon: '🌴', ground: 'palm stumps', flyer: 'kingfisher' },
    { id: 'ladakh', name: 'Ladakh', icon: '🏔️', ground: 'mani cairns', flyer: 'golden eagle' },
    { id: 'mumbai', name: 'Mumbai', icon: '🌊', ground: 'dabba crates', flyer: 'seagulls' },
    { id: 'varanasi', name: 'Varanasi', icon: '🪔', ground: 'matkas and diyas', flyer: 'pigeons' },
    { id: 'india', name: 'India mix', icon: '🇮🇳', mix: ['thar', 'kutch', 'delhi', 'kerala', 'ladakh', 'mumbai', 'varanasi'] },
  ];
  const THEME_BY_ID = Object.fromEntries(THEMES.map((t) => [t.id, t]));
  const isTheme = (id) => Object.prototype.hasOwnProperty.call(THEME_BY_ID, id);
  const themeOf = (id) => THEME_BY_ID[id] || THEMES[0];
  // The theme a race is drawn in: the room's theme, with a mix resolved by the race seed.
  function themeFor(id, seed) {
    const t = themeOf(id);
    if (!t.mix) return t.id;
    return t.mix[Math.floor(mulberry32((seed >>> 0) ^ 0x7e3a91c5)() * t.mix.length)];
  }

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
  // Birds (dragons) fly at the dinos at this fraction of the running speed. A bird's `x` is
  // where it meets a dino; before that it's further ahead, after it further behind. Where it
  // is depends on the distance of the dino looking at it (distOf), so a boosted dino still
  // meets every bird exactly where the course put it, never on top of a cactus.
  const BIRD_FLY = 0.3;
  function obstacleX(o, dist) {
    return o.type === 'bird' ? o.x + BIRD_FLY * (o.x - (dist + DINO_X)) : o.x;
  }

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

  // 0 = day, 1 = night, eased at the edges of each phase
  function nightAt(dist) {
    const phase = dist / NIGHT_EVERY;
    if (phase < 1) return 0;
    const inPhase = phase - Math.floor(phase);
    const isNight = Math.floor(phase) % 2 === 1;
    const edge = 0.08;
    let t = 1;
    if (inPhase < edge) t = inPhase / edge;
    return isNight ? t : 1 - t;
  }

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
    // goal: the race's target score, or 0 for last-dino-standing.
    constructor(seed, goal = 0) {
      this.seed = seed;
      this.goal = isGoal(goal) ? goal : 0;
      this.lag = 0; // how far the furthest-behind dino trails the shared distance (race crashes)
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
      this.course.trim(this.dist - 300 - this.lag);
    }
    get score() { return scoreOf(this.dist); }
    get night() { return nightAt(this.dist); }
  }

  // `ahead` is how far this dino has pulled ahead of the shared world distance by boosting.
  function newDino() {
    return {
      y: 0, vy: 0, duck: false, alive: true, deathTick: -1, deathDist: 0, jumpBuf: 0, ahead: 0, boostEnd: 0, boostsUsed: 0,
      stunEnd: 0, ghostEnd: 0, crashes: 0, finishTick: -1,
    };
  }

  const distOf = (d, world) => world.dist + d.ahead;
  const isBoosting = (d, tick) => tick < d.boostEnd;
  const isStunned = (d, tick) => tick < (d.stunEnd || 0);
  const isGhost = (d, tick) => tick < (d.ghostEnd || 0);
  // Distance lost per stunned tick: the dino stands still while the world rolls on.
  const stunLoss = (speed) => speed * DT;
  // A race crash at tick k: stunned for the next STUN_TICKS ticks, and any boost ends.
  function crash(d, k) {
    d.stunEnd = k + STUN_TICKS + 1;
    d.ghostEnd = d.stunEnd + GHOST_TICKS;
    d.boostEnd = Math.min(d.boostEnd, k);
    d.crashes = (d.crashes || 0) + 1;
    d.crashTick = k;
  }
  // Charges come from time alive in this race: everyone starts at tick 0.
  const boostCharges = (used, tick) => Math.max(0, Math.floor(tick / BOOST_EARN_TICKS) - used);
  const boostExtra = (speed) => speed * (BOOST_MULT - 1) * DT;
  function canBoost(d, world) {
    return d.alive && !isBoosting(d, world.tick) && !isStunned(d, world.tick) && boostCharges(d.boostsUsed, world.tick) > 0 && nightAt(distOf(d, world)) >= 0.5;
  }
  function speedOf(d, world) { return world.speed * (isBoosting(d, world.tick) ? BOOST_MULT : 1); }

  function onGround(d) { return d.y <= 0 && d.vy <= 0; }
  function isDucking(d) { return d.duck && d.y <= 0; }

  function hit(a, ax, ay, o, x) {
    let ox, oy, ow, oh;
    if (o.type === 'bird') { ox = x + 4; ow = o.w - 8; oy = o.y + 4; oh = o.h - 10; }
    else { ox = x + 3; ow = o.w - 6; oy = 0; oh = o.h - 3; }
    const x1 = ax + a.x, y1 = ay + a.y;
    return x1 < ox + ow && x1 + a.w > ox && y1 < oy + oh && y1 + a.h > oy;
  }

  function collides(d, world) {
    const wx = distOf(d, world) + DINO_X;
    const boxes = isDucking(d) ? DUCK_BOXES : STAND_BOXES;
    for (const o of world.course.obstacles) {
      // A bird is never behind its base x while still ahead of the pack, so x orders the scan.
      if (o.x > wx + 60) break;
      const ox = obstacleX(o, wx - DINO_X);
      if (ox + o.w < wx || ox > wx + 60) continue;
      for (const b of boxes) if (hit(b, wx, d.y, o, ox)) return true;
    }
    return false;
  }

  function fall(d) {
    if (d.y > 0 || d.vy > 0) {
      d.vy -= GRAVITY * (d.duck ? FAST_FALL : 1) * DT;
      d.y += d.vy * DT;
      if (d.y <= 0) { d.y = 0; d.vy = 0; }
    }
  }

  // Advance one dino by one tick. Call after world.step(). Returns true on the tick it dies.
  // Sets d.boostStart to world.tick on the tick a boost begins. In a race it never dies:
  // it sets d.crashTick on the tick it crashes and d.finishTick on the tick it reaches the goal.
  function stepDino(d, input, world) {
    if (!d.alive) return false;
    if (isStunned(d, world.tick)) {
      d.ahead -= stunLoss(world.speed);
      if (-d.ahead > world.lag) world.lag = -d.ahead;
      d.duck = false;
      d.jumpBuf = 0;
      fall(d);
      return false;
    }
    if (input.boost && canBoost(d, world)) {
      d.boostEnd = world.tick + BOOST_TICKS;
      d.boostStart = world.tick;
      d.boostsUsed++;
    }
    if (isBoosting(d, world.tick)) {
      d.ahead += boostExtra(world.speed);
      world.course.ensure(distOf(d, world) + 2500);
    }
    if (input.jump) d.jumpBuf = JUMP_BUFFER;
    if (d.jumpBuf > 0 && onGround(d)) { d.vy = JUMP_V; d.jumpBuf = 0; }
    else if (d.jumpBuf > 0) d.jumpBuf--;
    d.duck = !!input.duck;
    fall(d);
    if (world.goal && d.finishTick < 0 && distOf(d, world) >= world.goal * 10) d.finishTick = world.tick;
    if (!isGhost(d, world.tick) && collides(d, world)) {
      if (world.goal) { crash(d, world.tick); return false; }
      d.alive = false;
      d.deathTick = world.tick;
      d.deathDist = distOf(d, world);
      return true;
    }
    return false;
  }

  // Places for a sorted results list: racers level on time (or no finish) and score share one.
  function placeRanking(rows) {
    rows.forEach((r, i) => {
      const p = rows[i - 1];
      r.place = p && (p.time ?? null) === (r.time ?? null) && p.score === r.score ? p.place : i + 1;
    });
    return rows;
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
      // Boost once it's properly night, after a short, random hesitation.
      const boost = canBoost(d, world) && nightAt(distOf(d, world)) > 0.95 && this.rng() < 0.01;
      const act = this.act(d, world);
      if (boost) act.boost = true;
      return act;
    }
    act(d, world) {
      const wx = distOf(d, world) + DINO_X;
      let o = null;
      let ox = 0;
      for (const ob of world.course.obstacles) {
        ox = obstacleX(ob, wx - DINO_X);
        if (ox + ob.w > wx) { o = ob; break; }
      }
      if (!o) return {};
      if (o.id !== this.target) {
        this.target = o.id;
        this.offset = this.gauss() * this.p.err;
        // Mistakes creep up as the game speeds up, so even hard bots eventually fall.
        this.fumble = this.rng() < this.p.miss * (1 + world.dist / 30000);
        this.done = false;
      }
      const rel = ox - wx;
      // Closing speed: a bird flies at the pack while the dino runs at it.
      const sp = speedOf(d, world) * (o.type === 'bird' ? 1 + BIRD_FLY : 1);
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
    TICK_RATE, DT, TICK_MS, DINO_X, GRAVITY, JUMP_V, FAST_FALL, SPEED_START, SPEED_MAX, COLORS, AVATARS, avatarOf, isAvatar,
    BOT_LEVELS, BOT_NAMES, mulberry32, speedAt, scoreOf, nightAt, Course, World, Bot,
    newDino, stepDino, isDucking, onGround, collides, obstacleX, BIRD_FLY,
    BOOST_TICKS, BOOST_EARN_TICKS, BOOST_MULT, distOf, isBoosting, boostCharges, boostExtra, canBoost, speedOf,
    STUN_TICKS, GHOST_TICKS, RACE_GOALS, placeRanking, isGoal, isStunned, isGhost, stunLoss, crash,
    THEMES, isTheme, themeOf, themeFor,
  };
});
