// Dino Dash — UI, networking and the per-race session.
(() => {
  'use strict';
  const C = window.DinoCore;
  const R2 = window.DinoRender2D;
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  const store = {
    get(k, d) { try { const v = localStorage.getItem('dd.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('dd.' + k, JSON.stringify(v)); } catch {} },
  };

  // ---------------- sound ----------------
  const Sound = {
    ctx: null,
    muted: store.get('muted', false),
    init() {
      if (!this.ctx) { const A = window.AudioContext || window.webkitAudioContext; if (A) this.ctx = new A(); }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    beep(f1, f2, dur, type = 'square', vol = 0.05) {
      if (this.muted || !this.ctx) return;
      const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f1, t);
      o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    },
    jump() { this.beep(520, 900, 0.09); },
    die() { this.beep(320, 55, 0.4, 'sawtooth', 0.06); },
    point() { this.beep(880, 1320, 0.12, 'triangle', 0.05); },
    count() { this.beep(440, 440, 0.09, 'triangle', 0.05); },
    go() { this.beep(660, 1100, 0.2, 'triangle', 0.06); },
    boost() { this.beep(300, 1400, 0.35, 'sawtooth', 0.05); },
    charge() { this.beep(990, 1480, 0.1, 'triangle', 0.04); },
    // A burst of filtered noise sweeping f1 → f2: wind, wing whooshes.
    noise(f1, f2, dur, vol = 0.08, q = 1.2) {
      if (this.muted || !this.ctx) return;
      const t = this.ctx.currentTime, n = Math.ceil(this.ctx.sampleRate * dur);
      if (!this.noiseBuf || this.noiseBuf.length < n) {
        this.noiseBuf = this.ctx.createBuffer(1, Math.max(n, this.ctx.sampleRate), this.ctx.sampleRate);
        const ch = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
      }
      const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      src.buffer = this.noiseBuf;
      f.type = 'bandpass'; f.Q.value = q;
      f.frequency.setValueAtTime(f1, t);
      f.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(this.ctx.destination);
      src.start(t); src.stop(t + dur + 0.02);
    },
    // Run a sound a moment from now.
    later(sec, fn) { if (this.ctx) setTimeout(fn, sec * 1000); },
    // Each theme's flyer announces itself as it comes on screen.
    flyer(theme) {
      if (theme === 'thar') { // a peacock's "may-awe", twice
        this.beep(700, 1250, 0.16, 'sawtooth', 0.035);
        this.later(0.17, () => this.beep(1250, 620, 0.22, 'sawtooth', 0.035));
        this.later(0.55, () => this.beep(720, 1300, 0.14, 'sawtooth', 0.03));
        this.later(0.7, () => this.beep(1300, 640, 0.2, 'sawtooth', 0.03));
      } else if (theme === 'kutch') { // a flock honking
        for (let i = 0; i < 4; i++) this.later(i * 0.13 + Math.random() * 0.05, () => this.beep(430 + Math.random() * 120, 360, 0.09, 'square', 0.03));
        this.noise(500, 1400, 0.5, 0.05, 0.8);
      } else if (theme === 'delhi') { // a jet roaring past
        this.noise(400, 2600, 0.35, 0.1, 0.6);
        this.later(0.3, () => this.noise(2600, 250, 0.9, 0.11, 0.5));
        this.beep(140, 70, 1.1, 'sawtooth', 0.025);
      } else if (theme === 'kerala') { // a kingfisher's rattling trill
        for (let i = 0; i < 7; i++) this.later(i * 0.06, () => this.beep(2400 - i * 90, 2100 - i * 90, 0.045, 'square', 0.02));
      } else if (theme === 'ladakh') { // an eagle's thin scream on the wind
        this.noise(300, 900, 1.1, 0.05, 0.7);
        this.beep(1900, 1500, 0.5, 'sine', 0.035);
        this.later(0.55, () => this.beep(1800, 1350, 0.35, 'sine', 0.03));
      } else if (theme === 'mumbai') { // gulls crying over the waves
        this.noise(200, 600, 0.9, 0.05, 0.6);
        for (let i = 0; i < 3; i++) this.later(i * 0.2 + Math.random() * 0.05, () => this.beep(1250, 760, 0.16, 'triangle', 0.035));
      } else if (theme === 'varanasi') { // pigeons coo, then a clatter of wings and a temple bell
        this.beep(330, 290, 0.25, 'sine', 0.04);
        this.later(0.27, () => this.beep(300, 260, 0.3, 'sine', 0.04));
        this.later(0.6, () => { for (let i = 0; i < 5; i++) this.noise(900, 1600, 0.07, 0.05, 2); });
        this.later(0.9, () => { this.beep(1320, 1310, 1.2, 'sine', 0.025); this.beep(2010, 2000, 0.9, 'sine', 0.012); });
      } else { // the dragon's growl
        this.beep(110, 70, 0.45, 'sawtooth', 0.05);
        this.noise(300, 120, 0.45, 0.06, 1);
      }
    },
  };

  // ---------------- small UI helpers ----------------
  function show(id) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
    state.screen = id;
    if (id !== 'home') Viewer.close();
    if (id === 'game') requestAnimationFrame(layoutStage);
    else Fullscreen.exit();
  }

  // ---------------- fullscreen ----------------
  // Races go fullscreen (hiding the browser's bars) when started by a tap or click, and on
  // phones ask for landscape. If you leave fullscreen yourself, we stop asking until the
  // next race. iPhone Safari has no fullscreen API; there, installing the app does it.
  const Fullscreen = {
    wanted: true,
    supported() { const d = document.documentElement; return !!(d.requestFullscreen || d.webkitRequestFullscreen); },
    active() { return !!(document.fullscreenElement || document.webkitFullscreenElement); },
    enter() {
      if (!this.wanted || this.active() || this.pending || !this.supported()) return;
      this.pending = true;
      setTimeout(() => { this.pending = false; }, 1000);
      const d = document.documentElement;
      try {
        const p = (d.requestFullscreen || d.webkitRequestFullscreen).call(d, { navigationUI: 'hide' });
        if (p && p.then) p.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => { this.pending = false; });
      } catch {}
    },
    exit() {
      if (!this.active()) return;
      try { (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {}); } catch {}
    },
    toggle() { if (this.active()) { this.wanted = false; this.exit(); } else { this.wanted = true; this.enter(); } },
  };
  // Corner-bracket icons: pointing out to enter fullscreen, pointing in to leave it.
  const FS_ICON = {
    enter: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    exit: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  };
  function paintFs() {
    const b = document.querySelector('#btn-fs');
    if (!b) return;
    const on = Fullscreen.active();
    b.innerHTML = on ? FS_ICON.exit : FS_ICON.enter;
    b.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen');
  }
  for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(ev, () => {
      // Left fullscreen during a race (Esc, back gesture): respect it for this race.
      if (!Fullscreen.active() && state.screen === 'game') Fullscreen.wanted = false;
      paintFs();
      if (state.screen === 'game') requestAnimationFrame(layoutStage);
    });
  }
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function fillSelect(sel, from, to, value, label = (n) => String(n)) {
    sel.innerHTML = '';
    for (let n = from; n <= to; n++) {
      const o = el('option', null, label(n)); o.value = n; if (n === value) o.selected = true; sel.append(o);
    }
  }
  // Race goals: 0 is last dino standing, anything else is first to that score.
  const goalName = (g) => (g ? `Race to ${g.toLocaleString('en-US')}` : 'Last dino standing');
  function fillGoals(sel, value) {
    sel.innerHTML = '';
    for (const g of [0, ...C.RACE_GOALS]) {
      const o = el('option', null, goalName(g)); o.value = g; if (g === value) o.selected = true; sel.append(o);
    }
  }
  // Race themes: the host picks one for the room (or a solo player for their run).
  const themeName = (id) => { const t = C.themeOf(id); return `${t.icon} ${t.name}`; };
  function fillThemes(sel, value) {
    sel.innerHTML = '';
    for (const t of C.THEMES) {
      const o = el('option', null, themeName(t.id)); o.value = t.id; if (t.id === value) o.selected = true; sel.append(o);
    }
  }
  const fmtTime = (t) => t.toFixed(1) + ' s';
  const myName = () => ($('#name').value.trim() || 'Player').slice(0, 16);

  // ---------------- graphics: 3D or classic ----------------
  // Classic is the original 2D look (main's renderer and stylesheet). The 3D engine and its
  // models are only downloaded when 3D is picked. Gameplay is identical in both.
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  const classicThumbs = new Map();
  function classicDino(color, size, bg) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.setTransform(size / 56, 0, 0, size / 56, 0, 0);
    if (bg) { ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(0, 0, 56, 56, 14) : ctx.rect(0, 0, 56, 56); ctx.fill(); }
    R2.drawDino(ctx, 11, 53, { y: 0, duck: false, alive: true }, color, 0, 1);
    return c;
  }
  const Gfx = {
    mode: store.get('gfx', '3d') === 'classic' ? 'classic' : '3d',
    r3: null,
    loading: null,
    get is3d() { return this.mode === '3d'; },
    load3d() {
      if (!this.loading) {
        this.loading = import('/js/render3d.js').then(() => {
          this.r3 = window.DinoRender3D;
          return new Promise((res) => this.r3.onReady(res));
        }).catch((e) => { console.warn('3D graphics failed to load', e); toast('3D graphics could not load — using classic.'); setGfx('classic'); });
      }
      return this.loading;
    },
    thumb(id) {
      if (this.is3d) return (this.r3 && this.r3.ready() && this.r3.thumb(id)) || '';
      if (!classicThumbs.has(id)) classicThumbs.set(id, classicDino(C.avatarOf(id).color, 128).toDataURL());
      return classicThumbs.get(id);
    },
  };

  // ---------------- avatars ----------------
  function avatarImg(id, cls = 'ava-img') {
    const img = el('img', cls);
    img.alt = '';
    img.dataset.avatar = id;
    img.src = Gfx.thumb(id) || BLANK;
    img.style.setProperty('--ava', C.avatarOf(id).color);
    return img;
  }
  function refreshThumbs() { for (const img of document.querySelectorAll('img[data-avatar]')) img.src = Gfx.thumb(img.dataset.avatar) || img.src; }

  // The big "your dino" preview: a spinning 3D model, or the classic dino drawn large.
  function paintPreview() {
    const cv = $('#avatar-live');
    if (Gfx.is3d && Gfx.r3) { Gfx.r3.setLivePreview(cv, state.avatar); return; }
    if (Gfx.r3) Gfx.r3.setLivePreview(null);
    if (Gfx.is3d) return; // still loading
    const size = Math.round(cv.clientWidth * Math.min(devicePixelRatio || 1, 2)) || 288;
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(classicDino(C.avatarOf(state.avatar).color, size), 0, 0);
  }
  function paintLogo() {
    const logo = $('#logo-dino');
    if (Gfx.is3d) { if (Gfx.r3) logo.src = Gfx.r3.thumb('rex'); else return; }
    else logo.src = classicDino('#f6f0e1', 112, '#3fa34d').toDataURL();
    document.body.classList.add('assets-ready');
  }

  // Resolves once a stylesheet <link> has finished loading (or failed), so it can be
  // switched on without a flash of unstyled page.
  function cssReady(link) {
    if (link.sheet) return Promise.resolve();
    return new Promise((res) => {
      link.addEventListener('load', res, { once: true });
      link.addEventListener('error', res, { once: true });
    });
  }
  const gfxLoading = {
    show(mode) {
      const o = $('#gfx-loading');
      o.querySelector('.gl-text').textContent = mode === 'classic' ? 'Loading classic…' : 'Loading 3D…';
      o.setAttribute('aria-hidden', 'false');
      o.classList.add('on');
    },
    hide() {
      const o = $('#gfx-loading');
      o.classList.remove('on');
      o.setAttribute('aria-hidden', 'true');
    },
  };
  let gfxSwitch = 0;

  async function setGfx(mode) {
    const next = mode === 'classic' ? 'classic' : '3d';
    const switching = next !== document.documentElement.dataset.gfx;
    const token = ++gfxSwitch;
    Gfx.mode = next;
    store.set('gfx', Gfx.mode);
    for (const b of document.querySelectorAll('.gfx-switch button')) b.setAttribute('aria-pressed', String(b.dataset.gfx === Gfx.mode));
    const on = $(Gfx.is3d ? '#css-3d' : '#css-classic');
    const off = $(Gfx.is3d ? '#css-classic' : '#css-3d');
    if (switching) {
      gfxLoading.show(next);
      // Never leave the cover up for good, whatever happens below.
      const bail = setTimeout(() => { if (token === gfxSwitch) gfxLoading.hide(); }, 10000);
      await cssReady(on);
      if (token !== gfxSwitch) { clearTimeout(bail); return; }
      on.media = 'all';
      off.media = 'not all';
      document.documentElement.dataset.gfx = Gfx.mode;
      const done = () => { clearTimeout(bail); if (token === gfxSwitch) requestAnimationFrame(() => requestAnimationFrame(() => gfxLoading.hide())); };
      if (Gfx.is3d) Gfx.load3d().then(done, done);
      else done();
    } else {
      on.media = 'all';
      off.media = 'not all';
      document.documentElement.dataset.gfx = Gfx.mode;
    }
    const paint = () => {
      refreshThumbs();
      paintPreview();
      paintLogo();
      if (state.screen === 'game') layoutStage();
    };
    paint();
    if (Gfx.is3d) Gfx.load3d().then(() => { if (Gfx.is3d && token === gfxSwitch) paint(); });
  }

  // The avatar picker. In a room, an avatar another person holds is locked; one a computer
  // player holds can still be taken (that computer player moves to a free one).
  function renderPicker(box, room) {
    box.innerHTML = '';
    const holders = new Map(room ? room.members.map((m) => [m.avatar, m]) : []);
    const meM = room && room.members.find((m) => m.id === Net.id);
    const mine = meM ? meM.avatar : state.avatar;
    const locked = room && room.phase !== 'lobby';
    for (const a of C.AVATARS) {
      const h = holders.get(a.id);
      const other = h && h.id !== Net.id ? h : null;
      const byPerson = other && !other.bot;
      const b = el('button', 'ava-tile');
      b.type = 'button';
      b.style.setProperty('--ava', a.color);
      b.classList.toggle('sel', a.id === mine);
      b.classList.toggle('taken', !!byPerson);
      b.disabled = !!byPerson || (locked && a.id !== mine);
      b.setAttribute('aria-pressed', String(a.id === mine));
      b.title = byPerson ? `${other.name} picked ${a.name}` : other ? `${a.name} (a computer player has it — pick it and they move)` : a.name;
      b.append(avatarImg(a.id), el('span', 'ava-name', a.name));
      if (other) b.append(el('span', 'ava-owner', byPerson ? other.name : 'CPU'));
      b.onclick = () => chooseAvatar(a.id);
      box.append(b);
    }
  }
  function chooseAvatar(id) {
    if (!C.isAvatar(id)) return;
    state.avatar = id;
    store.set('avatar', id);
    Net.send({ t: 'avatar', avatar: id });
    paintPreview();
    $('#avatar-live-name').textContent = C.avatarOf(id).name;
    renderPicker($('#avatar-grid'), null);
  }

  const state = {
    screen: 'home',
    room: null,
    roomCode: null,
    session: null,
    pendingJoin: (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4) || null,
    avatar: C.isAvatar(store.get('avatar', '')) ? store.get('avatar', '') : C.AVATARS[0].id,
  };

  // ---------------- networking ----------------
  const Net = {
    ws: null, id: null, offset: 0, bestRtt: Infinity, retry: 0, pingTimer: null, connected: false,
    url() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'; },
    connect() {
      if (location.protocol === 'file:') return setStatus('off');
      let ws;
      try { ws = new WebSocket(this.url()); } catch { return this.later(); }
      this.ws = ws;
      setStatus('connecting');
      ws.onopen = () => { this.retry = 0; };
      ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } (handlers[m.t] || (() => {}))(m); };
      ws.onclose = () => {
        const was = this.connected;
        this.connected = false; this.id = null;
        clearInterval(this.pingTimer);
        setStatus('off');
        if (was && state.session && state.session.mode === 'net' && !state.session.over) {
          state.session.over = true;
          toast('Connection lost — trying to get you back in…');
        }
        if (was && (state.screen === 'lobby' || (state.screen === 'game' && state.session?.mode === 'net'))) show('home');
        this.later();
      };
    },
    later() { setTimeout(() => this.connect(), Math.min(10000, 800 * 2 ** this.retry++)); },
    send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); },
    now() { return Date.now() + this.offset; },
    ping() { this.send({ t: 'ping', c: Date.now() }); },
  };

  function setStatus(s) {
    const p = $('#net-status');
    p.className = 'pill ' + (s === 'on' ? 'on' : s === 'off' ? 'off' : '');
    p.textContent = s === 'on' ? 'online' : s === 'off' ? (navigator.onLine ? 'server unreachable' : 'offline') : 'connecting…';
    document.body.classList.toggle('offline', s !== 'on');
  }

  const handlers = {
    welcome(m) {
      Net.id = m.id;
      Net.connected = true;
      Net.offset = m.now - Date.now();
      Net.bestRtt = Infinity;
      setStatus('on');
      Net.send({ t: 'hello', name: myName(), avatar: state.avatar });
      // Quick burst of pings to settle the clock, then a slow trickle.
      for (let i = 0; i < 6; i++) setTimeout(() => Net.ping(), 150 * i);
      clearInterval(Net.pingTimer);
      Net.pingTimer = setInterval(() => Net.ping(), 4000);
      const code = state.pendingJoin || state.roomCode;
      state.pendingJoin = null;
      if (code) Net.send({ t: 'join', code });
      Net.send({ t: 'rooms' });
    },
    pong(m) {
      const rtt = Date.now() - m.c;
      Net.bestRtt *= 1.05; // let it drift so a changing network can win again
      if (rtt <= Net.bestRtt) { Net.bestRtt = rtt; Net.offset = m.s + rtt / 2 - Date.now(); }
    },
    rooms(m) { renderRoomList(m.rooms); },
    room(m) {
      const first = !state.room || state.room.code !== m.code;
      state.room = m;
      state.roomCode = m.code;
      const meM = m.members.find((x) => x.id === Net.id);
      if (first && meM && meM.avatar !== state.avatar) {
        toast(`${C.avatarOf(state.avatar).name} is taken here, so you're ${C.avatarOf(meM.avatar).name}. Pick another below.`);
      }
      history.replaceState(null, '', '/?room=' + m.code);
      renderLobby();
      if (first || state.screen === 'home') show('lobby');
    },
    start(m) {
      $('#results').hidden = true;
      startSession({
        mode: 'net', gameId: m.g, seed: m.seed, startAt: m.startAt, entrants: m.entrants, meId: Net.id,
        spectate: !!m.spectate, botLevel: m.botLevel, goal: m.goal, theme: m.theme,
      });
    },
    // In-race messages carry their race's id; anything from another race is ignored.
    snap(m) { const s = raceOf(m); if (s) s.onSnap(m); },
    died(m) { const s = raceOf(m); if (s) s.onDied(m); },
    boost(m) { const s = raceOf(m); if (s) s.onBoost(m); },
    boostNo(m) { const s = raceOf(m); if (s) s.onBoostDenied(m); },
    finish(m) { const s = raceOf(m); if (s) s.onFinish(m.id, m.k); },
    results(m) { const s = raceOf(m); if (s) s.finish(m.ranking); },
    error(m) {
      toast(m.msg);
      if (!state.room) history.replaceState(null, '', '/');
    },
    left() { leftRoom(); },
    kicked() { leftRoom(); toast('The host removed you from the room.'); },
  };

  // Control hints in the words of the device: keys on a keyboard, buttons on a touch screen.
  function controlHints() {
    return document.body.classList.contains('touch')
      ? { controls: 'Jump: tap   ·   Duck: hold DUCK   ·   Boost at night: tap ⚡', boost: 'Tap ⚡ to boost!' }
      : { controls: 'Jump: Space / ↑ / tap   ·   Duck: ↓ / hold DUCK   ·   Boost at night: B / →', boost: 'Press B to boost!' };
  }

  function raceOf(m) {
    const s = state.session;
    return s && s.mode === 'net' && s.gameId === m.g ? s : null;
  }

  function newGameId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function leftRoom() {
    state.room = null;
    state.roomCode = null;
    history.replaceState(null, '', '/');
    if (state.session && state.session.mode === 'net') endSession();
    show('home');
    Net.send({ t: 'rooms' });
  }

  // ---------------- home ----------------
  function renderRoomList(list) {
    const ul = $('#room-list');
    ul.innerHTML = '';
    if (!list.length) { ul.append(el('li', 'muted', 'No public rooms right now. Create one!')); return; }
    for (const r of list) {
      const li = el('li');
      const info = el('div', 'info');
      info.append(el('b', null, r.name));
      const bots = r.bots ? ` · ${r.bots} computer` : '';
      const goal = (r.goal ? ` · to ${r.goal.toLocaleString('en-US')}` : '') + (r.theme && r.theme !== 'desert' ? ' · ' + themeName(r.theme) : '');
      info.append(el('span', 'muted small', `${r.code} · ${r.players}/${r.max} players${bots}${goal}${r.phase === 'playing' ? ' · racing' : ''}`));
      const btn = el('button', 'btn small', r.players >= r.max ? 'Full' : 'Join');
      btn.disabled = r.players >= r.max;
      btn.onclick = () => joinCode(r.code);
      li.append(info, btn);
      ul.append(li);
    }
  }

  function joinCode(code) {
    code = (code || '').trim().toUpperCase();
    if (code.length !== 4) return toast('Room codes are 4 letters.');
    saveName();
    Net.send({ t: 'join', code });
  }

  function saveName() {
    store.set('name', myName());
    Net.send({ t: 'hello', name: myName(), avatar: state.avatar });
  }

  // ---------------- lobby ----------------
  function renderLobby() {
    const r = state.room;
    if (!r) return;
    const isHost = r.hostId === Net.id;
    $('#l-name').textContent = r.name;
    $('#l-code').textContent = r.code;
    const ul = $('#l-members');
    ul.innerHTML = '';
    for (const m of r.members) {
      const li = el('li');
      li.append(avatarImg(m.avatar, 'ava-mini'), el('span', 'nm', m.name));
      if (m.wins) li.append(el('span', 'badge', `🏆 ${m.wins}`));
      if (m.id === r.hostId) li.append(el('span', 'badge host', 'host'));
      if (m.id === Net.id) li.append(el('span', 'badge you', 'you'));
      if (m.bot) li.append(el('span', 'badge', r.settings.botLevel));
      if (isHost && !m.bot && m.id !== Net.id) {
        const k = el('button', 'kick', 'remove');
        k.onclick = () => Net.send({ t: 'kick', id: m.id });
        li.append(k);
      }
      ul.append(li);
    }
    const empty = r.settings.maxPlayers - r.members.length;
    for (let i = 0; i < empty; i++) {
      const li = el('li', 'empty');
      li.append(el('span', 'ava-mini empty-slot'), el('span', 'nm', r.settings.fillBots ? 'Open seat — a computer player takes it at the start' : 'Open seat'));
      ul.append(li);
    }
    const humans = r.members.filter((m) => !m.bot).length;
    $('#l-count').textContent = `${r.members.length}/${r.settings.maxPlayers}`;
    renderPicker($('#l-picker'), r);
    $('#l-picker-note').textContent = r.phase === 'lobby'
      ? 'One player per dino. Taken dinos show who has them; a computer player swaps if you take theirs.'
      : 'You can change dinos when this race ends.';

    $('#host-controls').hidden = !isHost;
    $('#guest-note').hidden = isHost;
    if (isHost) {
      fillSelect($('#h-max'), Math.max(2, humans), 10, r.settings.maxPlayers);
      $('#h-level').value = r.settings.botLevel;
      fillGoals($('#h-goal'), r.settings.goal || 0);
      fillThemes($('#h-theme'), r.settings.theme || 'desert');
      $('#h-fill').checked = r.settings.fillBots;
      $('#h-public').checked = r.settings.isPublic;
      $('#btn-addbot').disabled = r.members.length >= r.settings.maxPlayers;
      $('#btn-rmbot').disabled = !r.members.some((m) => m.bot);
      $('#btn-start').disabled = r.phase !== 'lobby';
      $('#btn-start').textContent = r.phase === 'lobby' ? 'Start race' : 'Race in progress…';
    }
    const bots = r.members.length - humans + (r.settings.fillBots ? empty : 0);
    $('#l-summary').textContent =
      `${humans} ${humans === 1 ? 'person' : 'people'}` + (bots ? ` + ${bots} computer ${bots === 1 ? 'dino' : 'dinos'}` : '') +
      ` · ${goalName(r.settings.goal || 0).toLowerCase()} · ${themeName(r.settings.theme)} · ${r.settings.botLevel} computer skill` + (r.settings.isPublic ? ' · public' : ' · private — share the code');
  }

  // ---------------- race session ----------------
  class Session {
    constructor(o) {
      this.mode = o.mode;
      this.gameId = o.gameId;
      this.world = new C.World(o.seed, o.goal || 0);
      this.goal = this.world.goal;
      this.theme = C.themeFor(o.theme, o.seed);
      this.called = new Set(); // flyers that have already made their sound
      this.firstFinish = null;
      this.clock = o.mode === 'net' ? () => Net.now() : () => Date.now();
      this.startAt = o.startAt;
      this.meId = o.spectate ? null : o.meId;
      this.players = new Map();
      o.entrants.forEach((e, i) => this.players.set(e.id, {
        id: e.id, name: e.name, avatar: e.avatar, color: e.color || C.avatarOf(e.avatar).color, bot: e.bot, slot: i,
        y: 0, ty: 0, duck: false, alive: true, score: 0, deathTick: 0, deathDist: null, me: e.id === this.meId,
        ahead: 0, tahead: 0, boostEnd: 0, stunned: false, ghost: false, finishTick: -1,
      }));
      if (!this.players.has(this.meId)) this.meId = null;
      this.dino = this.meId ? C.newDino() : null;
      this.bots = new Map();
      if (o.mode === 'local') {
        let i = 0;
        for (const e of o.entrants) if (e.bot) this.bots.set(e.id, { dino: C.newDino(), ai: new C.Bot(o.botLevel, o.seed + 977 * ++i) });
      }
      this.input = { jump: false, duck: false, boost: false };
      this.viewAhead = 0; // how far ahead of the shared distance the camera sits
      this.charges = 0;
      this.over = false;
      this.lastCount = null;
      this.lastMilestone = 0;
      this.hi = store.get('hi', 0);
    }

    alive() { let n = 0; for (const p of this.players.values()) if (p.alive && !p.gone) n++; return n; }

    update() {
      if (this.over) return;
      const now = this.clock();
      const left = this.startAt - now;
      if (left > 0) {
        const n = Math.ceil(left / 1000);
        if (n !== this.lastCount && n <= 3) { this.lastCount = n; Sound.count(); }
        this.input.jump = this.input.boost = false;
        return;
      }
      if (this.lastCount !== 0) { this.lastCount = 0; Sound.go(); }
      const target = Math.floor((now - this.startAt) / C.TICK_MS);
      let steps = 0;
      while (this.world.tick < target && steps++ < 3600) {
        this.world.step();
        const d = this.dino;
        if (d && d.alive) {
          const wasGround = C.onGround(d);
          const died = C.stepDino(d, this.input, this.world);
          this.input.jump = this.input.boost = false;
          if (wasGround && d.vy > 0) Sound.jump();
          if (d.boostStart === this.world.tick) {
            Sound.boost();
            if (navigator.vibrate) navigator.vibrate(40);
            if (this.mode === 'net') Net.send({ t: 'boost', g: this.gameId, k: this.world.tick });
          }
          if (died) this.onMyDeath();
          if (d.crashTick === this.world.tick) this.onMyCrash();
          if (d.finishTick === this.world.tick) {
            this.onFinish(this.meId, d.finishTick);
            if (this.mode === 'net') Net.send({ t: 'finish', g: this.gameId, k: d.finishTick });
          }
          else if (this.mode === 'net' && this.world.tick % 3 === 0) {
            Net.send({ t: 'state', g: this.gameId, k: this.world.tick, y: Math.round(d.y), d: C.isDucking(d) ? 1 : 0 });
          }
        }
        for (const [id, b] of this.bots) {
          if (C.stepDino(b.dino, b.ai.decide(b.dino, this.world), this.world)) this.markDead(id, b.dino.deathTick, b.dino.deathDist);
          if (b.dino.boostStart === this.world.tick) this.players.get(id).boostEnd = b.dino.boostEnd;
          if (b.dino.finishTick === this.world.tick) this.onFinish(id, b.dino.finishTick);
        }
        if (this.mode === 'local' && !this.alive()) { this.finishLocal(); break; }
        // A race ends half a second after the first finish (the server does the same online).
        if (this.mode === 'local' && this.firstFinish != null && this.world.tick >= this.firstFinish + 30) { this.finishLocal(); break; }
      }
      // How far this frame sits into the next tick: drawing there instead of at the last whole
      // tick keeps motion smooth on screens that don't refresh at exactly the tick rate.
      this.frac = Math.min(1, Math.max(0, (now - this.startAt) / C.TICK_MS - this.world.tick));
      this.sync();
    }

    sync() {
      const w = this.world;
      // A stunned dino stands still: hold it back by the part of a tick drawn past the last one.
      const held = (d) => d.ahead - (C.isStunned(d, w.tick + 1) && !this.over ? w.speed * C.DT * (this.frac || 0) : 0);
      for (const p of this.players.values()) {
        if (p.me) {
          const d = this.dino;
          p.y = predictY(d, this.frac); p.duck = C.isDucking(d); p.alive = d.alive;
          p.ahead = held(d); p.boostEnd = d.boostEnd;
          p.stunned = C.isStunned(d, w.tick); p.ghost = !p.stunned && C.isGhost(d, w.tick);
          p.score = d.alive ? C.scoreOf(C.distOf(d, w)) : C.scoreOf(d.deathDist);
        } else if (this.bots.has(p.id)) {
          const d = this.bots.get(p.id).dino;
          p.y = predictY(d, this.frac); p.duck = C.isDucking(d); p.ahead = held(d);
          p.stunned = C.isStunned(d, w.tick); p.ghost = !p.stunned && C.isGhost(d, w.tick);
          if (p.alive) p.score = C.scoreOf(C.distOf(d, w));
        } else {
          p.y += (p.ty - p.y) * 0.5;
          p.ahead += (p.tahead - p.ahead) * 0.3;
          if (p.alive) p.score = C.scoreOf(w.dist + p.ahead);
        }
      }
      // The camera rides with your dino. Once you're out it eases over to the leader.
      const me = this.meId && this.players.get(this.meId);
      if (me && me.alive) this.viewAhead = me.ahead;
      else {
        let lead = null;
        for (const p of this.players.values()) if (p.alive && !p.gone && (!lead || p.ahead > lead.ahead)) lead = p;
        const target = lead ? lead.ahead : this.viewAhead;
        this.viewAhead += (target - this.viewAhead) * 0.04;
      }
      const d = this.dino;
      if (d && d.alive) {
        const m = Math.floor(me.score / 100);
        if (m > this.lastMilestone) { this.lastMilestone = m; Sound.point(); }
        const c = C.boostCharges(d.boostsUsed, w.tick);
        if (c > this.charges) Sound.charge();
        this.charges = c;
        // The theme's flyer calls out once as it comes into view ahead of you.
        const my = C.distOf(d, w);
        for (const o of w.course.obstacles) {
          if (o.x - my > 1400) break;
          if (o.type !== 'bird' || this.called.has(o.id)) continue;
          const ahead = C.obstacleX(o, my) - my;
          if (ahead < 900 && ahead > 0) { this.called.add(o.id); Sound.flyer(this.theme); }
        }
      }
    }

    onMyDeath() {
      const d = this.dino;
      Sound.die();
      if (navigator.vibrate) navigator.vibrate(120);
      const s = C.scoreOf(d.deathDist);
      if (s > this.hi) { this.hi = s; store.set('hi', s); this.newHi = true; }
      this.players.get(this.meId).deathTick = d.deathTick;
      this.players.get(this.meId).deathDist = d.deathDist;
      if (this.mode === 'net') Net.send({ t: 'dead', g: this.gameId, tick: d.deathTick, dist: d.deathDist });
    }

    // A race crash: knocked down for a moment, then back up. Not out.
    onMyCrash() {
      Sound.die();
      if (navigator.vibrate) navigator.vibrate(120);
      if (this.mode === 'net') Net.send({ t: 'crash', g: this.gameId, k: this.dino.crashTick });
    }

    onFinish(id, k) {
      const p = this.players.get(id);
      if (!p || p.finishTick >= 0) return;
      p.finishTick = k;
      if (this.firstFinish == null || k < this.firstFinish) this.firstFinish = k;
      if (p.me || this.firstFinish === k) Sound.go();
    }

    markDead(id, tick, dist) {
      const p = this.players.get(id);
      if (!p || !p.alive) return;
      p.alive = false;
      p.deathTick = tick;
      p.deathDist = dist;
      p.score = C.scoreOf(dist);
    }

    onSnap(m) {
      for (const [id, y, duck, alive, ahead, st] of m.p) {
        const p = this.players.get(id);
        if (!p || p.me) continue;
        p.ty = y; p.duck = !!duck;
        p.stunned = st === 1; p.ghost = st === 2;
        if (ahead != null) p.tahead = ahead;
        if (!alive && p.alive) { p.alive = false; p.deathTick = this.world.tick; p.deathDist = this.world.dist + p.ahead; }
      }
    }
    onDied(m) { if (m.id !== this.meId) this.markDead(m.id, this.world.tick, m.dist); }
    onBoost(m) {
      const p = this.players.get(m.id);
      if (p && !p.me) p.boostEnd = m.k + C.BOOST_TICKS;
    }
    // The server turned down a boost this client started (it disagreed about the rules,
    // e.g. a clock far out of step). Take back the distance it gave.
    onBoostDenied(m) {
      const d = this.dino;
      if (!d || !d.alive || d.boostEnd !== m.k + C.BOOST_TICKS) return;
      const ran = Math.max(0, Math.min(this.world.tick, d.boostEnd) - m.k + 1);
      d.ahead -= C.boostExtra(this.world.speed) * ran;
      d.boostEnd = 0;
      toast('Boost not allowed by the server.');
    }

    boostInfo() {
      const d = this.dino;
      if (!d || !d.alive) return null;
      const w = this.world;
      return {
        charges: C.boostCharges(d.boostsUsed, w.tick),
        left: d.alive && C.isBoosting(d, w.tick) ? (d.boostEnd - w.tick) / C.BOOST_TICKS : 0,
        ready: C.canBoost(d, w),
        night: C.nightAt(C.distOf(d, w)) >= 0.5,
      };
    }

    finishLocal() {
      const fin = (p) => (p.finishTick >= 0 ? p.finishTick : Infinity);
      const ranking = [...this.players.values()]
        .sort((a, b) => fin(a) - fin(b) || b.score - a.score)
        .map((p) => ({
          id: p.id, name: p.name, avatar: p.avatar, color: p.color, bot: p.bot, score: p.score,
          time: p.finishTick >= 0 ? p.finishTick / C.TICK_RATE : null,
        }));
      this.finish(C.placeRanking(ranking));
    }

    finish(ranking) {
      this.sync();
      this.over = true;
      this.ranking = ranking;
      setTimeout(() => showResults(this), 900);
    }

    view() {
      const me = this.meId && this.players.get(this.meId);
      const others = this.players.size - 1;
      let banner = '', sub = '';
      const countdown = this.startAt - this.clock();
      const winner = this.firstFinish != null && [...this.players.values()].find((p) => p.finishTick === this.firstFinish);
      if (winner) {
        banner = winner.me ? `🏁 You reached ${this.goal.toLocaleString('en-US')}!` : `🏁 ${winner.name.replace(/^🤖 /, '')} reached ${this.goal.toLocaleString('en-US')}!`;
        if (me && me.finishTick >= 0) sub = `Finished in ${fmtTime(me.finishTick / C.TICK_RATE)}`;
      } else if (!this.meId) { banner = 'Spectating'; sub = 'You will race in the next round'; }
      else if (me && me.stunned) { banner = '💫 Crashed!'; sub = 'Back on your feet in a moment'; }
      else if (me && !me.alive) {
        banner = (this.newHi ? 'New best! ' : 'Crashed at ') + me.score;
        const n = this.alive();
        if (n && !this.over) sub = `Watching — ${n} still running`;
      } else if (!this.goal && me && others > 0 && this.alive() === 1 && countdown < 0) {
        banner = '🏆 Last dino standing!'; sub = 'Keep running for a high score';
      }
      // Where the shared world is this frame, part way into the next tick.
      const wdist = this.world.dist + (this.over || countdown > 0 ? 0 : this.world.speed * C.DT * (this.frac || 0));
      const dist = wdist + this.viewAhead;
      const myDino = this.dino && this.dino.alive ? this.dino : null;
      return {
        world: this.world, players: [...this.players.values()], countdown, banner, subBanner: sub, hi: this.hi, goal: this.goal, theme: this.theme,
        dist, wdist, night: C.nightAt(dist), speed: myDino ? C.speedOf(myDino, this.world) : this.world.speed,
        boost: this.boostInfo(), hints: controlHints(),
      };
    }
  }

  // A dino's height part way into the next tick (t: fraction of a tick).
  function predictY(d, t) {
    if (!d.alive || (d.y <= 0 && d.vy <= 0) || !t) return d.y;
    const s = t * C.DT;
    return Math.max(0, d.y + d.vy * s - 0.5 * C.GRAVITY * (d.duck ? 3 : 1) * s * s);
  }

  // One renderer per look, each on its own canvas (a canvas can't switch WebGL ↔ 2D).
  let renderer2d = null, renderer3d = null;
  function activeRenderer() {
    if (Gfx.is3d && Gfx.r3 && Gfx.r3.ready()) return renderer3d || (renderer3d = new Gfx.r3.Renderer($('#canvas'), $('#hud')));
    return renderer2d || (renderer2d = new R2.Renderer($('#canvas2d')));
  }
  function startSession(opts) {
    Sound.init();
    state.session = new Session(opts);
    show('game');
    keepAwake(true);
  }
  function endSession() {
    state.session = null;
    $('#results').hidden = true;
    keepAwake(false);
  }

  function showResults(s) {
    if (state.session !== s) return;
    const list = $('#r-list');
    list.innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    s.ranking.forEach((r, i) => {
      const li = el('li', r.id === s.meId ? 'me' : '');
      const sc = r.time != null ? '🏁 ' + fmtTime(r.time) : String(r.score);
      const place = r.place || i + 1;
      li.append(el('span', 'pos', medals[place - 1] || String(place)), avatarImg(r.avatar, 'ava-mini'), el('span', 'nm', r.name + (r.left ? ' (left)' : '')), el('span', 'sc', sc));
      list.append(li);
    });
    const mine = s.ranking.find((r) => r.id === s.meId);
    const myPos = mine ? (mine.place || s.ranking.indexOf(mine) + 1) - 1 : -1;
    const shared = mine && s.ranking.filter((r) => r.place && r.place === mine.place).length > 1;
    const solo = s.ranking[0];
    $('#r-title').textContent = s.ranking.length === 1 ? (solo.time != null ? `${s.goal.toLocaleString('en-US')} in ${fmtTime(solo.time)}` : `Score ${solo.score}`)
      : myPos === 0 ? (shared ? 'Dead heat — you share the win! 🎉' : 'You win! 🎉') : myPos > 0 ? `You placed #${myPos + 1}` : 'Race over';
    const net = s.mode === 'net';
    const isHost = net && state.room && state.room.hostId === Net.id;
    $('#btn-again').hidden = net && !isHost;
    $('#btn-back').textContent = net ? 'Back to lobby' : 'Menu';
    $('#r-note').textContent = net && !isHost ? 'The host can start the next race.' : '';
    $('#results').hidden = false;
  }

  // ---------------- game loop + input ----------------
  let lastRenderer = null;
  function frame() {
    requestAnimationFrame(frame);
    if (state.screen !== 'game' || !state.session) return;
    state.session.update();
    const r = activeRenderer();
    if (r !== lastRenderer) { lastRenderer = r; layoutStage(); }
    const view = state.session.view();
    r.draw(view);
    paintBoostButton(view.boost);
  }

  // The touch ⚡ button shows how many charges you hold and lights up when one can be used.
  let boostBtnKey = '';
  function paintBoostButton(b) {
    const key = b ? `${b.charges}|${b.ready}|${b.left > 0}` : '';
    if (key === boostBtnKey) return;
    boostBtnKey = key;
    const bb = $('#btn-boost');
    bb.hidden = !b;
    if (!b) return;
    bb.classList.toggle('ready', b.ready);
    bb.classList.toggle('on', b.left > 0);
    bb.querySelector('span').textContent = b.left > 0 ? 'BOOST!' : `BOOST ×${b.charges}`;
  }

  function layoutStage() {
    const stage = $('#stage');
    const W = stage.clientWidth, H = stage.clientHeight;
    const r = activeRenderer();
    const three = r === renderer3d;
    $('#canvas').hidden = $('#hud').hidden = !three;
    $('#canvas2d').hidden = three;
    if (three) {
      // Fill the whole stage; the 3D camera adapts to its shape.
      for (const c of [$('#canvas'), $('#hud')]) { c.style.width = W + 'px'; c.style.height = H + 'px'; }
    } else {
      // Classic fills the stage too; the renderer adds sky and ground to fit the shape.
      const c = $('#canvas2d');
      c.style.width = W + 'px';
      c.style.height = H + 'px';
    }
    r.inset = controlsInset(stage);
    r.resize();
  }

  // On phones held sideways the touch buttons float over the bottom of the stage. Return how
  // many CSS px they cover, so the renderer can keep the dinos above them (0 otherwise).
  function controlsInset(stage) {
    const tc = $('#touch-controls');
    if (getComputedStyle(tc).position !== 'absolute' || !tc.offsetHeight) return 0;
    const top = Math.min(...[...tc.querySelectorAll('.touch-btn')].filter((b) => !b.hidden && b.offsetHeight).map((b) => b.getBoundingClientRect().top));
    return Number.isFinite(top) ? Math.max(0, stage.getBoundingClientRect().bottom - top + 6) : 0;
  }

  function press() { if (state.session) { Sound.init(); state.session.input.jump = true; } }
  function duck(on) { if (state.session) state.session.input.duck = on; $('#btn-duck').classList.toggle('on', on); }
  function boost() { if (state.session) { Sound.init(); state.session.input.boost = true; } }

  function bindInput() {
    window.addEventListener('keydown', (e) => {
      if (state.screen !== 'game') return;
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!e.repeat) { press(); Fullscreen.enter(); } // retry if the start didn't get fullscreen
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault(); duck(true);
      } else if (e.code === 'KeyB' || e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        if (!e.repeat) boost();
      } else if (e.code === 'Enter' && !$('#results').hidden) {
        $('#btn-again').hidden ? $('#btn-back').click() : $('#btn-again').click();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') duck(false);
    });
    $('#stage').addEventListener('pointerdown', (e) => {
      if (!e.target.closest('button')) Fullscreen.enter(); // e.g. a guest whose race the host started
      if (e.target.closest('button') || !$('#results').hidden) return;
      e.preventDefault(); press();
    });
    const jb = $('#btn-jump'), db = $('#btn-duck'), bb = $('#btn-boost');
    bb.addEventListener('pointerdown', (e) => { e.preventDefault(); boost(); });
    jb.addEventListener('pointerdown', (e) => { e.preventDefault(); jb.classList.add('on'); press(); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) jb.addEventListener(ev, () => jb.classList.remove('on'));
    db.addEventListener('pointerdown', (e) => { e.preventDefault(); db.setPointerCapture?.(e.pointerId); duck(true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) db.addEventListener(ev, () => duck(false));
    for (const b of [jb, db, bb]) b.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => duck(false));
  }

  let wakeLock = null;
  async function keepAwake(on) {
    try {
      if (on && 'wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.session && !state.session.over) keepAwake(true);
  });


  // ---------------- dino viewer ----------------
  // A full-screen look at your dino: turn it around (3D) and make it jump, duck and dance.
  // 3D uses the renderer's stage; Classic draws the flat dino big, with the same moves.
  const PARTY = ['#ff3fa4', '#3fd8ff', '#ffe03f', '#7dff5a', '#b067ff', '#ff8a3f'];
  const lerpN = (a, b, t) => a + (b - a) * t;
  const hexA = (a) => Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');
  const hash01 = (n) => { n = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };
  const mixHex = (a, b, t) => {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  };
  const Classic2D = {
    cv: null, raf: 0, y: 0, vy: 0, duck: false, dancing: false, t: 0, last: 0, color: '#3fa34d',
    party: 0, bits: [], nextBurst: 0, lastB: -1, clock: 0, theme: 'desert',
    setTheme(id) { this.theme = id; },
    open(host, id) {
      this.cv = el('canvas', 'viewer-2d');
      host.append(this.cv);
      Object.assign(this, { y: 0, vy: 0, duck: false, dancing: false, t: 0, color: C.avatarOf(id).color, last: performance.now(), party: 0, bits: [], nextBurst: 0.3, lastB: -1 });
      const loop = (now) => { this.raf = requestAnimationFrame(loop); this.draw(now); };
      this.raf = requestAnimationFrame(loop);
      return true;
    },
    close() { cancelAnimationFrame(this.raf); if (this.cv) this.cv.remove(); this.cv = null; },
    jump() { if (this.y > 0.5) return false; this.vy = C.JUMP_V; this.y = 0.01; return true; },
    setDuck(on) { this.duck = !!on; },
    setDance(on) { this.dancing = !!on; this.t = 0; if (on) this.burst(70); return this.dancing; },
    // Confetti, in the race's logical units (x from the dino's middle, y up from the ground).
    burst(n = 35 + Math.floor(Math.random() * 35), x = (Math.random() - 0.5) * 160, y = 150 + Math.random() * 50) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = 30 + Math.random() * 110;
        this.bits.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.abs(Math.sin(a)) * sp * 0.8 + 20, r: Math.random() * 6, w: (Math.random() - 0.5) * 14,
          flip: Math.random() * 6, c: PARTY[i % PARTY.length], rest: 0, life: 0,
        });
      }
      if (this.bits.length > 500) this.bits.splice(0, this.bits.length - 500);
    },
    draw(now) {
      const cv = this.cv;
      const dt = Math.min(0.05, (now - this.last) / 1000 || 0);
      this.last = now;
      if (this.y > 0) {
        this.vy -= C.GRAVITY * (this.duck ? C.FAST_FALL : 1) * dt;
        this.y += this.vy * dt;
        if (this.y <= 0) { this.y = 0; this.vy = 0; }
      }
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const ctx = cv.getContext('2d');
      // Same look as the classic race: sky, ground line, at a scale that fits the jump.
      const s = Math.min(h / 230, w / 120), ground = h * 0.78;
      // Dancing turns the lights down and the club on; it fades back to day after.
      this.party += ((this.dancing ? 1 : 0) - this.party) * (1 - Math.exp(-3 * dt));
      this.clock += dt;
      const k = this.party;
      // The theme's sky, backdrop and ground, with its ground obstacle napping to one side
      // and its flyer passing overhead now and then.
      const TH = R2.themes[this.theme] || R2.themes.desert;
      const sky = ctx.createLinearGradient(0, 0, 0, ground);
      sky.addColorStop(0, TH.sky[0]); sky.addColorStop(1, TH.sky[1]);
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, ground);
      const W = w / s, tick = Math.floor(this.clock * 60);
      ctx.save();
      ctx.setTransform(s, 0, 0, s, 0, 0);
      TH.backdrop(ctx, W, ground / s, this.clock * 30, 0);
      ctx.restore();
      ctx.fillStyle = TH.ground[0]; ctx.fillRect(0, ground, w, h - ground);
      ctx.fillStyle = TH.line[0]; ctx.fillRect(0, ground, w, Math.max(2, s * 1.5));
      ctx.save();
      ctx.setTransform(s, 0, 0, s, w / 2, 0);
      TH.ground1(ctx, 58, ground / s, { n: 1, large: true, w: 24, h: 48, v: 4242, id: 1, y: 0 }, 0, tick);
      const lap = W + 260, fx = W / 2 + 60 - ((this.clock * 70) % lap);
      TH.flyer(ctx, fx, ground / s, { y: 118, w: 42, h: 24, lvl: 2, id: 3 }, Math.floor(this.clock * 8), 0, tick, 0.5 + 0.5 * Math.sin(this.clock * 3), 0);
      ctx.restore();
      // The club: the lights go down.
      if (k > 0.01) { ctx.fillStyle = '#140c28' + hexA(0.82 * k); ctx.fillRect(0, 0, w, h); }
      // The dance (120 bpm, 16 beats): groove, flip-flip, shimmy, then a big cheer hop.
      if (this.dancing) this.t += dt;
      const beat = this.t / 0.5, b = Math.floor(beat) % 16;
      if (this.dancing && b === 8 && this.lastB !== 8) this.burst(90, 0, 190);
      this.lastB = b;
      if (k > 0.01) this.club(ctx, w, h, ground, s, k, beat, dt);
      let bounce = 0, tilt = 0, flip = 1, frame = 0;
      if (this.dancing && !this.duck) {
        if (b < 8) { bounce = Math.abs(Math.sin(beat * Math.PI)) * 6; tilt = Math.sin(beat * Math.PI) * 0.14; frame = Math.floor(beat * 2); }
        else if (b < 10) { flip = Math.cos((beat - 8) * Math.PI); bounce = Math.abs(Math.sin(beat * Math.PI)) * 10; }
        else if (b < 12) { tilt = Math.sin(beat * Math.PI * 4) * 0.12; frame = Math.floor(beat * 4); }
        else { bounce = Math.abs(Math.sin(beat * Math.PI * 0.5)) * 18; tilt = -0.1; }
      } else if (this.duck) frame = Math.floor(now / 120);
      ctx.save();
      ctx.translate(w / 2, ground);
      ctx.scale(s * flip, s);
      // shadow
      ctx.fillStyle = 'rgba(0,0,0,.12)';
      const sh = Math.max(0.35, 1 - (this.y + bounce) / 160);
      ctx.beginPath(); ctx.ellipse(0, 0, 26 * sh, 3 * sh, 0, 0, 7); ctx.fill();
      ctx.translate(0, -(bounce));
      ctx.rotate(tilt);
      R2.drawDino(ctx, -25, 0, { y: this.y, duck: this.duck, alive: true }, this.color, frame, 1);
      ctx.restore();
      this.confetti(ctx, w, ground, s, dt);
    },
    // Spotlight beams sweeping from above, coloured pools on the floor, and a mirror ball
    // that sprinkles light dots around the room.
    club(ctx, w, h, ground, s, k, beat, dt) {
      const pulse = 0.75 + 0.25 * Math.pow(1 - (beat % 1), 3), t = this.clock;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const sx = w * (0.12 + i * 0.25), aim = w / 2 + Math.sin(t * (0.8 + i * 0.27) + i * 1.9) * w * 0.32;
        const spread = w * 0.07;
        const g = ctx.createLinearGradient(0, 0, 0, ground);
        g.addColorStop(0, PARTY[i] + '00');
        g.addColorStop(1, PARTY[i] + hexA(0.32 * k * pulse));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(sx - 3, 0); ctx.lineTo(sx + 3, 0); ctx.lineTo(aim + spread, ground); ctx.lineTo(aim - spread, ground); ctx.closePath(); ctx.fill();
        ctx.fillStyle = PARTY[i] + hexA(0.35 * k * pulse);
        ctx.beginPath(); ctx.ellipse(aim, ground + 4 * s, spread * 1.05, 6 * s, 0, 0, 7); ctx.fill();
      }
      // Mirror ball, lowered on a cord.
      const br = 13 * s, bx = w / 2, by = lerpN(-br * 2, Math.max(br + 14, ground - 182 * s), k); // lowered on its cord
      for (let i = 0; i < 70; i++) {
        const a = hash01(i) * Math.PI * 2 + t * 0.35, rr = (0.25 + hash01(i + 99)) * Math.max(w, h) * 0.6;
        const px = bx + Math.cos(a) * rr, py = by + Math.abs(Math.sin(a * 1.3 + i)) * rr * 0.9;
        ctx.fillStyle = (i % 3 ? '#ffffff' : PARTY[i % PARTY.length]) + hexA(0.7 * k * pulse);
        ctx.fillRect(px, py, 2.5 * s * 0.6, 2.5 * s * 0.6);
      }
      ctx.restore();
      ctx.fillStyle = '#555'; ctx.fillRect(bx - 1, 0, 2, Math.max(0, by - br));
      ctx.save();
      ctx.beginPath(); ctx.arc(bx, by, br, 0, 7); ctx.clip();
      ctx.fillStyle = '#9aa3b5'; ctx.fillRect(bx - br, by - br, br * 2, br * 2);
      const cell = br / 3, off = (t * 18 * s) % (cell * 2);
      for (let gy = -3; gy < 3; gy++) for (let gx = -4; gx < 4; gx++) {
        const lit = hash01(gx * 7 + gy * 13 + Math.floor((t * 6 + gx) % 9)) > 0.55;
        ctx.fillStyle = lit ? '#ffffff' : (gx + gy) & 1 ? '#c7cfdd' : '#7d8699';
        ctx.fillRect(bx + gx * cell + off - cell, by + gy * cell, cell - 1, cell - 1);
      }
      ctx.restore();
    },
    confetti(ctx, w, ground, s, dt) {
      if (this.dancing) {
        this.nextBurst -= dt;
        if (this.nextBurst <= 0) { this.burst(); this.nextBurst = 0.5 + Math.random() * 1.6; }
      }
      const keep = [];
      for (const p of this.bits) {
        p.life += dt;
        if (p.rest) { p.rest += dt; if (p.rest > 2.5) continue; }
        else {
          p.vy -= 160 * dt;
          if (p.vy < -45) p.vy = -45;
          p.vx *= Math.exp(-2.2 * dt);
          p.x += (p.vx + Math.sin(p.life * 5 + p.flip) * 14) * dt;
          p.y += p.vy * dt;
          p.r += p.w * dt;
          if (p.y <= 0) { p.y = 0; p.rest = 0.001; }
        }
        keep.push(p);
        const a = p.rest > 1.8 ? Math.max(0, 1 - (p.rest - 1.8) / 0.7) : 1;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(w / 2 + p.x * s, ground - p.y * s - (p.rest ? 1 : 0));
        ctx.rotate(p.rest ? 0 : p.r);
        ctx.scale(1, p.rest ? 0.35 : Math.cos(p.life * 8 + p.flip));
        ctx.fillStyle = p.c;
        ctx.fillRect(-2 * s, -3.3 * s, 4 * s, 6.6 * s);
        ctx.restore();
      }
      this.bits = keep;
    },
  };

  // The viewer's stage theme: any race theme but the mix, saved per device. It starts on the
  // theme you last raced in.
  const viewerThemes = () => C.THEMES.filter((t) => !t.mix);
  const Viewer = {
    isOpen: false, impl: null, beatTimer: 0, beatN: 0, lastFocus: null,
    theme() {
      const id = store.get('viewTheme', null) || store.get('theme', 'desert');
      return viewerThemes().some((t) => t.id === id) ? id : 'desert';
    },
    setTheme(id) {
      store.set('viewTheme', id);
      for (const b of $('#viewer-themes').children) b.setAttribute('aria-pressed', String(b.dataset.theme === id));
      if (this.impl && this.impl.setTheme) this.impl.setTheme(id);
    },
    open() {
      if (this.isOpen) return;
      const id = state.avatar;
      const host = $('#viewer-stage');
      host.innerHTML = '';
      if (Gfx.is3d) {
        if (!Gfx.r3 || !Gfx.r3.ready()) { toast('The dinos are still loading, one moment…'); return; }
        this.impl = Gfx.r3.viewer;
      } else this.impl = Classic2D;
      Sound.init();
      this.lastFocus = document.activeElement;
      $('#viewer').hidden = false;
      $('#viewer-name').textContent = C.avatarOf(id).name;
      $('#viewer-hint').hidden = !Gfx.is3d;
      document.body.classList.add('viewing');
      if (Gfx.r3) Gfx.r3.setLivePreview(null); // the small preview rests while the viewer is open
      if (this.impl.setTheme) this.impl.setTheme(this.theme());
      this.impl.open(host, id);
      this.setTheme(this.theme());
      this.isOpen = true;
      this.setDance(false);
      $('#viewer-close').focus();
    },
    close() {
      if (!this.isOpen) return;
      this.setDance(false);
      this.impl.close();
      this.isOpen = false;
      $('#viewer').hidden = true;
      document.body.classList.remove('viewing');
      paintPreview();
      if (this.lastFocus && this.lastFocus.focus) this.lastFocus.focus();
    },
    jump() { if (this.isOpen && this.impl.jump()) Sound.jump(); },
    duck(on) {
      if (!this.isOpen) return;
      this.impl.setDuck(on);
      $('#v-duck').classList.toggle('on', !!on);
    },
    setDance(on) {
      const dancing = this.isOpen ? !!this.impl.setDance(on) : false;
      const b = $('#v-dance');
      b.setAttribute('aria-pressed', String(dancing));
      b.textContent = dancing ? '■ Stop' : '♪ Dance';
      clearInterval(this.beatTimer);
      this.beatTimer = 0;
      if (dancing) {
        this.beatN = 0;
        this.beat();
        this.beatTimer = setInterval(() => this.beat(), 250); // eighth notes at 120 bpm
      }
    },
    // A tiny backing beat: kick on the beat, a hat between, and a looping 16-note riff.
    beat() {
      const n = this.beatN++;
      const riff = [392, 0, 523, 392, 0, 440, 523, 0, 587, 0, 523, 440, 392, 0, 330, 392];
      if (n % 2 === 0) Sound.beep(140, 45, 0.16, 'sine', 0.18);
      else Sound.beep(5200, 4200, 0.03, 'square', 0.012);
      const f = riff[n % 16];
      if (f) Sound.beep(f, f, 0.14, 'triangle', 0.04);
    },
    bind() {
      for (const t of viewerThemes()) {
        const b = el('button', null, `${t.icon} ${t.name}`);
        b.type = 'button';
        b.dataset.theme = t.id;
        b.onclick = () => this.setTheme(t.id);
        $('#viewer-themes').append(b);
      }
      $('#btn-view').onclick = () => this.open();
      $('#avatar-live').addEventListener('click', () => this.open());
      $('#viewer-close').onclick = () => this.close();
      $('#v-dance').onclick = () => this.setDance($('#v-dance').getAttribute('aria-pressed') !== 'true');
      const jb = $('#v-jump'), db = $('#v-duck');
      jb.addEventListener('pointerdown', (e) => { e.preventDefault(); this.jump(); });
      jb.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.jump(); } });
      db.addEventListener('pointerdown', (e) => { e.preventDefault(); db.setPointerCapture?.(e.pointerId); this.duck(true); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) db.addEventListener(ev, () => this.duck(false));
      for (const b of [jb, db]) b.addEventListener('contextmenu', (e) => e.preventDefault());
      window.addEventListener('keydown', (e) => {
        if (!this.isOpen) return;
        const c = e.code;
        if (c === 'Escape') { e.preventDefault(); this.close(); }
        else if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') { e.preventDefault(); if (!e.repeat) this.jump(); }
        else if (c === 'ArrowDown' || c === 'KeyS') { e.preventDefault(); this.duck(true); }
        else if (c === 'KeyD') { e.preventDefault(); if (!e.repeat) $('#v-dance').click(); }
        else if (c === 'Tab') {
          // keep focus inside the dialog
          const f = [...$('#viewer').querySelectorAll('button')];
          const i = f.indexOf(document.activeElement);
          e.preventDefault();
          f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        }
      });
      window.addEventListener('keyup', (e) => { if (this.isOpen && (e.code === 'ArrowDown' || e.code === 'KeyS')) this.duck(false); });
      window.addEventListener('blur', () => this.duck(false));
    },
  };

  // ---------------- wiring ----------------
  function init() {
    document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);
    renderPicker($('#avatar-grid'), null);
    $('#avatar-live-name').textContent = C.avatarOf(state.avatar).name;
    for (const b of document.querySelectorAll('.gfx-switch button')) b.onclick = () => setGfx(b.dataset.gfx);
    setGfx(Gfx.mode);

    $('#name').value = store.get('name', '');
    $('#name').addEventListener('change', saveName);
    fillSelect($('#c-max'), 2, 10, 4);
    fillSelect($('#s-bots'), 1, 9, 3);
    $('#c-level').value = store.get('level', 'normal');
    $('#s-level').value = store.get('level', 'normal');
    fillGoals($('#c-goal'), store.get('goal', 0));
    fillGoals($('#s-goal'), store.get('goal', 0));
    fillThemes($('#c-theme'), store.get('theme', 'desert'));
    fillThemes($('#s-theme'), store.get('theme', 'desert'));

    $('#btn-create').onclick = () => {
      saveName();
      store.set('level', $('#c-level').value);
      store.set('goal', +$('#c-goal').value);
      store.set('theme', $('#c-theme').value);
      Net.send({
        t: 'create', name: $('#c-name').value, maxPlayers: +$('#c-max').value, botLevel: $('#c-level').value, goal: +$('#c-goal').value,
        theme: $('#c-theme').value,
        fillBots: $('#c-fill').checked, isPublic: $('#c-public').checked,
      });
    };
    $('#btn-join').onclick = () => joinCode($('#j-code').value);
    $('#j-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinCode(e.target.value); });
    $('#j-code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });

    const solo = (bots) => {
      store.set('name', myName());
      store.set('level', $('#s-level').value);
      store.set('goal', +$('#s-goal').value);
      store.set('theme', $('#s-theme').value);
      const entrants = [{ id: 'me', name: myName(), avatar: state.avatar, bot: false }];
      const names = [...C.BOT_NAMES].sort(() => Math.random() - 0.5);
      // Computer players take the other avatars, so nobody shares one.
      const free = C.AVATARS.filter((a) => a.id !== state.avatar).sort(() => Math.random() - 0.5);
      for (let i = 0; i < bots; i++) entrants.push({ id: 'b' + i, name: '🤖 ' + names[i], avatar: free[i].id, bot: true });
      startSession({ mode: 'local', gameId: newGameId(), seed: (Math.random() * 2 ** 32) >>> 0, startAt: Date.now() + 3200, entrants, meId: 'me', botLevel: $('#s-level').value, goal: +$('#s-goal').value, theme: $('#s-theme').value });
      state.lastSolo = bots;
    };
    $('#btn-solo').onclick = () => { Fullscreen.wanted = true; Fullscreen.enter(); solo(+$('#s-bots').value); };
    $('#btn-practice').onclick = () => { Fullscreen.wanted = true; Fullscreen.enter(); solo(0); };

    $('#btn-leave').onclick = () => Net.send({ t: 'leave' });
    $('#btn-copy').onclick = async () => {
      const link = `${location.origin}/?room=${state.roomCode}`;
      try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch { toast(link); }
    };
    if (navigator.share) {
      $('#btn-share').hidden = false;
      $('#btn-share').onclick = () => navigator.share({
        title: 'Dino Dash', text: `Race me in Dino Dash! Room ${state.roomCode}`, url: `${location.origin}/?room=${state.roomCode}`,
      }).catch(() => {});
    }
    $('#h-max').onchange = (e) => Net.send({ t: 'settings', maxPlayers: +e.target.value });
    $('#h-level').onchange = (e) => Net.send({ t: 'settings', botLevel: e.target.value });
    $('#h-fill').onchange = (e) => Net.send({ t: 'settings', fillBots: e.target.checked });
    $('#h-goal').onchange = (e) => Net.send({ t: 'settings', goal: +e.target.value });
    $('#h-theme').onchange = (e) => Net.send({ t: 'settings', theme: e.target.value });
    $('#h-public').onchange = (e) => Net.send({ t: 'settings', isPublic: e.target.checked });
    $('#btn-addbot').onclick = () => Net.send({ t: 'addBot' });
    $('#btn-rmbot').onclick = () => Net.send({ t: 'removeBot' });
    $('#btn-start').onclick = () => { Sound.init(); Fullscreen.wanted = true; Fullscreen.enter(); Net.send({ t: 'start' }); };

    $('#btn-again').onclick = () => {
      Fullscreen.wanted = true;
      Fullscreen.enter();
      const s = state.session;
      if (s && s.mode === 'net') { Net.send({ t: 'start' }); return; }
      $('#results').hidden = true;
      solo(state.lastSolo || 0);
    };
    $('#btn-back').onclick = () => {
      const net = state.session && state.session.mode === 'net';
      endSession();
      if (net && state.room) { renderLobby(); show('lobby'); }
      else { show('home'); Net.send({ t: 'rooms' }); }
    };
    $('#btn-exit').onclick = () => {
      const s = state.session;
      if (s && !s.over && s.dino && s.dino.alive && !confirm('Leave this race?')) return;
      const net = s && s.mode === 'net';
      endSession();
      if (net) Net.send({ t: 'leave' }); else show('home');
    };
    $('#btn-fs').hidden = !Fullscreen.supported();
    $('#btn-fs').onclick = () => Fullscreen.toggle();
    paintFs();
    const muteBtn = $('#btn-mute');
    const paintMute = () => { muteBtn.textContent = Sound.muted ? '🔇' : '🔊'; };
    paintMute();
    muteBtn.onclick = () => { Sound.muted = !Sound.muted; store.set('muted', Sound.muted); paintMute(); };

    bindInput();
    Viewer.bind();
    window.addEventListener('resize', () => state.screen === 'game' && layoutStage());
    window.addEventListener('online', () => setStatus(Net.connected ? 'on' : 'connecting'));
    window.addEventListener('offline', () => setStatus('off'));
    setInterval(() => { if (state.screen === 'home' && Net.connected) Net.send({ t: 'rooms' }); }, 5000);

    // PWA install
    let deferred = null;
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#btn-install').hidden = false; });
    $('#btn-install').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#btn-install').hidden = true; };
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone) $('#ios-hint').hidden = false;
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('/sw.js').catch(() => {});

    show('home');
    Net.connect();
    requestAnimationFrame(frame);
  }

  init();
})();
