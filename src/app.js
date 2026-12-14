/* Bot Nation browser app: renders the shared live world (or a private sandbox) on a canvas. */
(function () {
'use strict';
const BN = self.BN;
const LIVE_URLS = ['https://raw.githubusercontent.com/Pga180/bot-nation/state/world.json', 'https://api.github.com/repos/Pga180/bot-nation/contents/world.json?ref=state'];
const SB_KEY = 'botnation.sandbox.v1', PREF_KEY = 'botnation.prefs.v1';
const SB_TICK = 500;           // sandbox 1x: two ticks (20 sim minutes) per real second; 1000x runs a sim year in about 26 seconds
const POLL_MS = 90000;
const T = 16;                  // world px per tile
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const prefs = Object.assign({ mode: 'live', speed: 1, view: '3d' }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}'));
const savePrefs = () => localStorage.setItem(PREF_KEY, JSON.stringify(prefs));

let S = null, mode = prefs.mode, speed = prefs.speed, base = null, acc = 0, busy = false;
let prev = {}, prevCart = {}, lastTickPerf = performance.now(), tickLen = BN.TICK_MS;
let bubbles = [], talkLog = [], sel = 0, follow = false, liveOk = false, lastRev = 0, lastPoll = 0;
let terrainCv = null, terrainAt = -999, terrainSeason = -1, terrainPop = -1, terrainNat = '';
const cam = { x: 0, y: 0, z: 1, fit: 1 };
let dirtyPanels = true, chronFilter = 'all', tab = 'chron';
let r3 = null, view3d = false, r3Fitted = false, fixedTime;

/* ---------- hooks from the engine ---------- */
let quiet = false;
const hooks = {
  say(id, text, to) { if (quiet) return; const now = performance.now(); bubbles.push({ id, text, to, at: now }); if (bubbles.length > 40) bubbles.shift();
    talkLog.push({ t: S.t, id, to, text }); if (talkLog.length > 150) talkLog.shift(); if (chronFilter === 'talk') dirtyPanels = true; },
  ev(e) { if (e.tag) noteAlert(e, quiet); if (quiet) return; addChron(e, true); dirtyPanels = true; if ((/birth|nation|election|law|death|marriage|festival/.test(e.type) && Math.random() < 0.5) || e.type === 'tech') toast(icon(e.type) + ' ' + e.text); },
};
function step(n) { for (const c of BN.alive()) prev[c.id] = [c.x, c.y]; prevCart = {}; for (const k of S.carts || []) prevCart[k.id] = [k.x, k.y]; BN.advance(S, n || 1, hooks); lastTickPerf = performance.now(); }

/* ---------- time ---------- */
function liveTarget() { return base.t + Math.floor((Date.now() - base.real) / BN.TICK_MS); }
function frame(now) {
  requestAnimationFrame(frame);
  if (!S || busy) return;
  if (mode === 'live') {
    tickLen = BN.TICK_MS;
    const want = liveTarget();
    if (want - S.t > 40) { catchUp(want - S.t, 'Syncing the live world…'); return; }
    while (S.t < want) step(1);
  } else if (speed > 0) {
    tickLen = SB_TICK / speed;
    acc += Math.min(now - (frame.last || now), 1000);
    const t0 = performance.now(); while (acc >= tickLen && performance.now() - t0 < 14) { step(1); acc -= tickLen; }
    if (acc > tickLen * 4) acc = 0; // the device cannot keep up: run as fast as it can
  }
  frame.last = now;
  draw(now); ambient(now);
  if (dirtyPanels && (!frame.lp || now - frame.lp > 700)) { frame.lp = now; renderPanels(); }
  if (mode === 'live' && Date.now() - lastPoll > POLL_MS) poll();
  if (mode === 'sandbox' && (!frame.ls || now - frame.ls > 8000)) { frame.ls = now; saveSandbox(); }
}
function catchUp(n, title, after) {
  busy = true; const total = n, before = snapshotCounts();
  const evs = [];
  const showAt = n > 200;
  if (showAt) { $('#overlay').hidden = false; $('#ovTitle').textContent = title; $('#ovText').textContent = ''; $('#ovBtn').hidden = true; }
  quiet = true;
  const hk = { ev: e => evs.push(e) };
  const chunk = () => {
    const k = Math.min(n, 600); BN.advance(S, k, hk); n -= k;
    if (showAt) $('#ovBar').style.width = Math.round(100 * (total - n) / total) + '%';
    if (n > 0) return setTimeout(chunk, 0);
    quiet = false; busy = false; prev = {}; lastTickPerf = performance.now(); acc = 0;
    rebuildChron(); dirtyPanels = true; terrainAt = -999;
    if (showAt) {
      const a = snapshotCounts();
      const yrs = (total / BN.YEAR).toFixed(1);
      const imp = evs.filter(e => /nation|election|law|marriage|birth|death/.test(e.type)).slice(-4).map(e => '• ' + e.text).join('\n');
      $('#ovTitle').textContent = mode === 'live' ? 'You are now live' : 'While you were away';
      $('#ovText').innerText = `${yrs} years passed: ${a.births - before.births} born, ${a.deaths - before.deaths} died, ${a.laws - before.laws} laws passed.` + (imp ? '\n\n' + imp : '');
      $('#ovBtn').hidden = false;
    }
    if (after) after();
  };
  chunk();
}
function snapshotCounts() { return Object.assign({}, S.stats); }

/* ---------- live + sandbox ---------- */
async function fetchLive() {
  for (const u of LIVE_URLS) {
    try {
      const r = await fetch(u + (u.includes('?') ? '&' : '?') + 'cb=' + Date.now(), { cache: 'no-store', headers: u.includes('api.github') ? { Accept: 'application/vnd.github.raw+json' } : {} });
      if (r.ok) { const j = await r.json(); if (j && j.cits) return j; }
    } catch (e) { /* try next */ }
  }
  return null;
}
async function startLive() {
  mode = 'live'; prefs.mode = 'live'; savePrefs(); setModeUI();
  $('#worldName').textContent = 'Connecting to the live world…';
  const st = await fetchLive();
  lastPoll = Date.now();
  if (!st) { toast('Live world unreachable right now, so you are in your private sandbox.'); liveOk = false; return startSandbox(); }
  liveOk = true; loadState(st); lastRev = st.rev || 0;
  base = { t: S.t, real: S.realAt };
  const due = liveTarget() - S.t;
  if (due > 0) catchUp(due, 'Syncing the live world…');
}
async function poll() {
  lastPoll = Date.now();
  const st = await fetchLive(); if (!st || mode !== 'live' || busy) return;
  if ((st.rev || 0) === lastRev || st.t > liveTarget() + 2) return;
  lastRev = st.rev || 0;
  const keepSel = sel;
  S = st; BN.use(S); base = { t: S.t, real: S.realAt };
  const due = liveTarget() - S.t; quiet = true; if (due > 0) BN.advance(S, due); quiet = false;
  sel = keepSel; prev = {}; rebuildChron(); dirtyPanels = true; terrainAt = -999; setModeUI();
}
function startSandbox(fresh) {
  mode = 'sandbox'; prefs.mode = 'sandbox'; savePrefs(); setModeUI();
  let saved = null; try { saved = JSON.parse(localStorage.getItem(SB_KEY) || 'null'); } catch (e) {}
  if (fresh || !saved || !saved.state) { loadState(BN.create((Date.now() ^ (Math.random() * 1e9)) >>> 0, Date.now())); talkLog = []; saveSandbox(); toast('A new valley. Seven founders arrive.'); return; }
  loadState(saved.state);
  const away = Math.floor((Date.now() - saved.savedAt) / SB_TICK * Math.max(1, saved.speed || 1));
  const n = Math.min(away, BN.DAY * 60);
  if (n > 20) catchUp(n, 'Catching up…', saveSandbox);
}
function saveSandbox() { if (mode !== 'sandbox' || !S || busy) return; try { localStorage.setItem(SB_KEY, JSON.stringify({ state: S, savedAt: Date.now(), speed })); } catch (e) {} }
function loadState(st) { S = st; BN.use(S); prev = {}; bubbles = []; sel = 0; follow = false; terrainAt = -999; rebuildChron(); fitCam(); if (r3) { r3.fit(); focusCapital(); } dirtyPanels = true; }
function setModeUI() {
  const live = mode === 'live';
  $('#liveBox').hidden = !live; $('#speedBox').hidden = live; $('#newBtn').hidden = live;
  $('#modeBtn').textContent = live ? 'Sandbox' : 'Live world';
  $('#modeBtn').title = live ? 'Run your own private world with speed controls' : 'Watch the shared live world';
  document.querySelectorAll('#speedBox button').forEach(b => b.classList.toggle('on', +b.dataset.sp === speed));
}

/* ---------- map ---------- */
const cv = $('#map'), ctx = cv.getContext('2d');
function resize() { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); cv.dpr = d; if (r3 && r.width > 0) { r3.resize(r.width, r.height); if (!r3Fitted) { r3Fitted = true; r3.fit(); focusCapital(); } } const z0 = cam.fit; computeFit(); if (cam.z === z0 || cam.z < cam.fit * 0.9) fitCam(); }
function computeFit() { const r = cv.getBoundingClientRect(); cam.fit = Math.min(r.width / (BN.W * T), r.height / (BN.H * T)) * 0.98; }
function fitCam() { computeFit(); const r = cv.getBoundingClientRect(); const cover = Math.max(r.width / (BN.W * T), r.height / (BN.H * T));
  cam.z = cover / cam.fit > 1.35 ? cover : cam.fit; cam.x = BN.W * T / 2; cam.y = BN.H * T / 2;
  if (S && cam.z > cam.fit) { const n = Object.values(S.nats).find(n => n.alive); const c = n ? n.cap : S.camp; cam.x = (c.x + 0.5) * T; cam.y = (c.y + 0.5) * T; } }
function clampCam() { const r = cv.getBoundingClientRect(); const hw = r.width / 2 / cam.z, hh = r.height / 2 / cam.z;
  const W = BN.W * T, H = BN.H * T; cam.x = W > hw * 2 ? Math.max(hw, Math.min(W - hw, cam.x)) : W / 2; cam.y = H > hh * 2 ? Math.max(hh, Math.min(H - hh, cam.y)) : H / 2; }
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263 + (S ? S.seed : 0)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function natColor(n) { return n.col[0]; }
function territory() {
  const own = new Int16Array(BN.N).fill(0), nats = Object.values(S.nats).filter(n => n.alive);
  for (let y = 0; y < BN.H; y++) for (let x = 0; x < BN.W; x++) {
    let best = 0, bd = 1e9;
    for (const n of nats) { const pop = BN.members(n).length; const r = 4 + Math.sqrt(pop) * 1.7; const d = Math.hypot(x - n.cap.x, y - n.cap.y); if (d <= r && d / r < bd) { bd = d / r; best = n.id; } }
    own[y * BN.W + x] = best;
  }
  return own;
}
function buildTerrain() {
  const season = BN.seasonOf(S.t);
  if (!terrainCv) { terrainCv = document.createElement('canvas'); }
  terrainCv.width = BN.W * T; terrainCv.height = BN.H * T;
  const g = terrainCv.getContext('2d');
  const grass = ['#5d9c4a', '#6aa84f', '#b0924a', '#9fb3a2'][season], grass2 = ['#4f8e3f', '#5c9a44', '#a1833f', '#8ea392'][season];
  const leaf = ['#2f7d43', '#2a7340', '#c0662b', '#3f6b55'][season];
  for (let y = 0; y < BN.H; y++) for (let x = 0; x < BN.W; x++) {
    const i = y * BN.W + x, t = S.ter[i], res = S.res[i], X = x * T, Y = y * T, h = hash(x, y);
    if (t === BN.WATER) { g.fillStyle = h < 0.5 ? '#3b7dd8' : '#3878d0'; g.fillRect(X, Y, T, T); g.strokeStyle = '#7fb2f0aa'; g.lineWidth = 1; if (h > 0.55) { g.beginPath(); g.moveTo(X + 3, Y + 8 + h * 4); g.quadraticCurveTo(X + 8, Y + 5 + h * 4, X + 13, Y + 8 + h * 4); g.stroke(); } continue; }
    g.fillStyle = h < 0.5 ? grass : grass2; g.fillRect(X, Y, T, T);
    if (t === BN.GRASS && h > 0.8) { g.fillStyle = '#ffffff22'; g.fillRect(X + h * 10, Y + 4 + h * 6, 2, 2); }
    if (t === BN.FIELD) { const full = Math.min(1, res / 8); g.fillStyle = season === 3 ? '#a08c6c' : full > 0.25 ? `rgb(${205 + full * 30 | 0},${170 + full * 30 | 0},${70 - full * 20 | 0})` : '#8a6d45'; g.fillRect(X + 1, Y + 1, T - 2, T - 2); g.strokeStyle = '#00000026'; g.beginPath(); for (let k = 3; k < T; k += 4) { g.moveTo(X + 2, Y + k); g.lineTo(X + T - 2, Y + k); } g.stroke(); }
    if (t === BN.FOREST) { const trees = Math.max(1, Math.round(Math.min(1, res / 16) * 3)); for (let k = 0; k < trees; k++) { const tx = X + 4 + hash(x + k, y * 3) * 8, ty = Y + 5 + hash(x * 5, y + k) * 7; g.fillStyle = '#00000033'; g.beginPath(); g.ellipse(tx + 1, ty + 5, 4, 2, 0, 0, 7); g.fill(); g.fillStyle = leaf; g.beginPath(); g.arc(tx, ty, 4.5, 0, 7); g.fill(); g.fillStyle = '#ffffff1a'; g.beginPath(); g.arc(tx - 1.5, ty - 1.5, 2, 0, 7); g.fill(); } if (res < 2) { g.fillStyle = '#6b4a2b'; g.fillRect(X + 6, Y + 8, 4, 3); } }
    if (t === BN.STONE) { g.fillStyle = h < 0.5 ? '#8f9488' : '#969a8e'; g.fillRect(X, Y, T, T); if (h < 0.45) { if (season === 3) { g.fillStyle = '#ffffff1c'; g.fillRect(X, Y, T, T); } continue; } const full = Math.min(1, res / 25); g.fillStyle = '#6f737d'; g.beginPath(); g.moveTo(X + 2, Y + 14); g.lineTo(X + 6, Y + 4 + (1 - full) * 5); g.lineTo(X + 10, Y + 9); g.lineTo(X + 14, Y + 14); g.fill(); g.fillStyle = '#a9acb6'; g.beginPath(); g.moveTo(X + 6, Y + 4 + (1 - full) * 5); g.lineTo(X + 8, Y + 8); g.lineTo(X + 5, Y + 10); g.fill(); }
    if (season === 3 && t !== BN.STONE) { g.fillStyle = '#ffffff1c'; g.fillRect(X, Y, T, T); }
  }
  // territory
  const own = territory(), nats = S.nats;
  for (let y = 0; y < BN.H; y++) for (let x = 0; x < BN.W; x++) {
    const o = own[y * BN.W + x]; if (!o) continue; const c = natColor(nats[o]);
    g.fillStyle = c + '24'; g.fillRect(x * T, y * T, T, T);
    g.strokeStyle = c + 'cc'; g.lineWidth = 2; g.setLineDash([4, 3]);
    const nb = (dx, dy) => { const nx = x + dx, ny = y + dy; return nx < 0 || ny < 0 || nx >= BN.W || ny >= BN.H ? 0 : own[ny * BN.W + nx]; };
    g.beginPath();
    if (nb(-1, 0) !== o) { g.moveTo(x * T, y * T); g.lineTo(x * T, y * T + T); }
    if (nb(1, 0) !== o) { g.moveTo(x * T + T, y * T); g.lineTo(x * T + T, y * T + T); }
    if (nb(0, -1) !== o) { g.moveTo(x * T, y * T); g.lineTo(x * T + T, y * T); }
    if (nb(0, 1) !== o) { g.moveTo(x * T, y * T + T); g.lineTo(x * T + T, y * T + T); }
    g.stroke(); g.setLineDash([]);
  }
  terrainAt = S.t; terrainSeason = season;
}
function drawBuilding(g, b, s) {
  const X = b.x * T, Y = b.y * T;
  const owner = b.owner.split(':'), isHome = b.type === 'home';
  const col = isHome ? ((S.hh[owner[1]] || {}).col || '#ccc') : ((S.nats[owner[1]] || {}).col || ['#ccc'])[0];
  g.save(); g.translate(X + T / 2, Y + T / 2);
  if (!b.done) {
    g.strokeStyle = '#f4e3c1'; g.lineWidth = 1.2; g.setLineDash([2, 2]); g.strokeRect(-7, -7, 14, 14); g.setLineDash([]);
    const p = Math.min(1, (b.have.w + b.have.s) / Math.max(1, b.need.w + b.need.s) * 0.5 + b.work / b.workNeed * 0.5);
    g.fillStyle = '#0008'; g.fillRect(-7, 8, 14, 3); g.fillStyle = '#ffc914'; g.fillRect(-7, 8, 14 * p, 3);
    g.restore(); return;
  }
  g.fillStyle = '#0000004d'; g.beginPath(); g.ellipse(1, 7, 8, 2.6, 0, 0, 7); g.fill();
  const roof = (w, h, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(-w - 1, -h + 6); g.lineTo(0, -h - 2); g.lineTo(w + 1, -h + 6); g.fill(); };
  if (isHome) { g.fillStyle = '#efe4cf'; g.fillRect(-5, -1, 10, 7); roof(5, 5, col); g.fillStyle = '#6b4a2b'; g.fillRect(-1.3, 2, 2.6, 4); }
  else if (b.type === 'hall') { g.fillStyle = '#e9dfcc'; g.fillRect(-7, -3, 14, 10); roof(7, 7, '#7a4b33'); g.fillStyle = '#8a7a66'; for (let k = -5; k <= 5; k += 3.3) g.fillRect(k, -2, 1.4, 8); g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(0, -9); g.lineTo(0, -16); g.stroke(); g.fillStyle = col; g.fillRect(0, -16, 6, 4); }
  else if (b.type === 'granary') { g.fillStyle = '#d6b15e'; g.fillRect(-5, -4, 10, 11); g.fillStyle = '#9b6b2f'; g.beginPath(); g.arc(0, -4, 5, Math.PI, 0); g.fill(); }
  else if (b.type === 'school') { g.fillStyle = '#f0e6d2'; g.fillRect(-7, -2, 14, 9); roof(7, 6, '#3c6e9f'); g.fillStyle = '#ffc914'; g.beginPath(); g.arc(0, -1, 1.8, 0, 7); g.fill(); }
  else if (b.type === 'market') { g.fillStyle = '#8b5a33'; g.fillRect(-7, 0, 14, 6); for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? '#fff' : col; g.fillRect(-7 + k * 3.5, -5, 3.5, 5); } }
  else if (b.type === 'monument') { g.fillStyle = '#c9ccd6'; g.beginPath(); g.moveTo(-3, 7); g.lineTo(-1.5, -12); g.lineTo(1.5, -12); g.lineTo(3, 7); g.fill(); g.fillStyle = col; g.fillRect(-5, 5, 10, 3); }
  g.restore();
}
function drawBot(g, x, y, s, c, opts) {
  const child = BN.ageOf(c) < 16, old = BN.ageOf(c) > 55;
  const k = s * (child ? 0.62 : 0.86);
  g.save(); g.translate(x, y);
  g.fillStyle = '#00000055'; g.beginPath(); g.ellipse(0, k * 0.55, k * 0.45, k * 0.15, 0, 0, 7); g.fill();
  const bob = opts && opts.bob ? opts.bob : 0;
  g.translate(0, bob);
  if (opts && opts.sel) { g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.5, k * 0.08); g.beginPath(); g.arc(0, 0, k * 0.78, 0, 7); g.stroke(); }
  g.strokeStyle = old ? '#bbb' : '#ddd'; g.lineWidth = Math.max(1, k * 0.07); g.beginPath(); g.moveTo(0, -k * 0.42); g.lineTo(0, -k * 0.62); g.stroke();
  g.fillStyle = opts && opts.tip ? opts.tip : '#ff4d4d'; g.beginPath(); g.arc(0, -k * 0.65, k * 0.09, 0, 7); g.fill();
  const w = k * 0.86, h = k * 0.76, r = k * 0.24;
  g.fillStyle = c.col; g.beginPath(); g.roundRect ? g.roundRect(-w / 2, -h / 2 - k * 0.05, w, h, r) : g.rect(-w / 2, -h / 2 - k * 0.05, w, h); g.fill();
  g.fillStyle = '#ffffff30'; g.fillRect(-w / 2 + r * 0.5, -h / 2 - k * 0.02, w - r, h * 0.18);
  g.fillStyle = '#11151c'; const ey = -k * 0.06, ex = w * 0.22, er = Math.max(0.8, k * 0.075);
  g.beginPath(); g.arc(-ex, ey, er, 0, 7); g.arc(ex, ey, er, 0, 7); g.fill();
  if (opts && opts.leader) { g.fillStyle = '#ffc914'; g.strokeStyle = '#8a6a00'; g.lineWidth = 0.6; const cy = -k * 0.75, cw = k * 0.5; g.beginPath(); g.moveTo(-cw / 2, cy); g.lineTo(-cw / 2, cy - k * 0.22); g.lineTo(-cw / 4, cy - k * 0.1); g.lineTo(0, cy - k * 0.28); g.lineTo(cw / 4, cy - k * 0.1); g.lineTo(cw / 2, cy - k * 0.22); g.lineTo(cw / 2, cy); g.closePath(); g.fill(); g.stroke(); }
  if (opts && opts.carry) { g.fillStyle = opts.carry; g.beginPath(); g.arc(w * 0.5, k * 0.2, k * 0.12, 0, 7); g.fill(); }
  g.restore();
}
function leaderSet() { const s = new Set(); for (const id in S.nats) { const n = S.nats[id]; if (n.alive && n.leader) s.add(n.leader); } return s; }
/* fluid motion (view only): each figure eases toward its engine position, with a small personal offset so walkers never stack or teleport */
const disp = {};
function rawPos(c, f) { const p = prev[c.id]; if (!p) return [c.x, c.y]; const e = f * f * (3 - 2 * f) * 0.35 + f * 0.65; return [p[0] + (c.x - p[0]) * e, p[1] + (c.y - p[1]) * e]; }
function posOf(c, f) {
  const r = rawPos(c, f), h1 = hash(c.id, c.x * 7 + c.y), h2 = hash(c.y * 13 + c.x, c.id), still = !c.path.length && !(prev[c.id] && (prev[c.id][0] !== c.x || prev[c.id][1] !== c.y));
  const now = performance.now(), tx = r[0] + (h1 - 0.5) * 0.44 + (still ? Math.sin(now / 2300 + c.id) * 0.06 : 0), ty = r[1] + (h2 - 0.5) * 0.44 + (still ? Math.cos(now / 2900 + c.id) * 0.06 : 0);
  let d = disp[c.id]; if (!d || Math.abs(d[0] - tx) + Math.abs(d[1] - ty) > 6) { d = disp[c.id] = [tx, ty, now]; return d; }
  const dt = Math.min(0.1, (now - d[2]) / 1000); if (dt > 0) { const k = 1 - Math.exp(-dt * 9); d[0] += (tx - d[0]) * k; d[1] += (ty - d[1]) * k; d[2] = now; }
  return d;
}
function wrapText(g, text, maxW) { const words = text.split(' '), lines = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines.slice(0, 3); }
function draw(now) {
  if (view3d && r3) return draw3d(now);
  const W = cv.width, H = cv.height, d = cv.dpr || 1;
  if (S.t - terrainAt >= 30 || BN.seasonOf(S.t) !== terrainSeason) buildTerrain();
  const f = Math.max(0, Math.min(1, (now - lastTickPerf) / Math.max(16, tickLen)));
  if (follow && sel) { const c = BN.byId(sel); if (c && c.alive) { const [px, py] = posOf(c, f); cam.x += ((px + 0.5) * T - cam.x) * 0.08; cam.y += ((py + 0.5) * T - cam.y) * 0.08; } }
  clampCam();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, W, H);
  const z = cam.z * d;
  ctx.setTransform(z, 0, 0, z, W / 2 - cam.x * z, H / 2 - cam.y * z);
  ctx.imageSmoothingEnabled = cam.z < 2;
  ctx.drawImage(terrainCv, 0, 0);
  for (const id in S.bld) { const b = S.bld[id]; if (!b.gone) drawBuilding(ctx, b); }
  // nation banners at capitals
  for (const id in S.nats) { const n = S.nats[id]; if (!n.alive) continue; ctx.save(); ctx.font = '600 7px system-ui'; ctx.textAlign = 'center'; const tx = n.cap.x * T + T / 2, ty = n.cap.y * T - 12; const w = ctx.measureText(n.short).width + 8; ctx.fillStyle = '#11151cc0'; ctx.fillRect(tx - w / 2, ty - 7, w, 10); ctx.fillStyle = n.col[0]; ctx.fillRect(tx - w / 2, ty - 7, 2, 10); ctx.fillStyle = '#fff'; ctx.fillText(n.short, tx, ty + 1); ctx.restore(); }
  const L = leaderSet(), al = BN.alive().filter(c => !c.in);
  const pos = {};
  al.sort((a, b) => a.y - b.y);
  for (const c of al) {
    const [px, py] = posOf(c, f); const sx = (px + 0.5) * T, sy = (py + 0.5) * T; pos[c.id] = [sx, sy];
    const moving = prev[c.id] && (prev[c.id][0] !== c.x || prev[c.id][1] !== c.y);
    const inv = c.inv.f + c.inv.w + c.inv.s;
    drawBot(ctx, sx, sy, T, c, { sel: c.id === sel, leader: L.has(c.id), bob: moving ? -Math.abs(Math.sin(now / 90 + c.id)) * 1.2 : 0, carry: inv > 0 ? (c.inv.f >= c.inv.w && c.inv.f >= c.inv.s ? '#ffd166' : c.inv.w >= c.inv.s ? '#8b5a33' : '#c9ccd6') : '', tip: c.ai && c.ai.until >= S.t ? '#a78bfa' : '#ff4d4d' });
  }
  // names when zoomed in
  if (cam.z * T >= 30 || sel) { ctx.font = '600 5.5px system-ui'; ctx.textAlign = 'center'; for (const c of al) { if (!(cam.z * T >= 30 || c.id === sel)) continue; const [sx, sy] = pos[c.id]; ctx.fillStyle = '#000a'; ctx.fillText(c.name, sx + 0.4, sy + 11.4); ctx.fillStyle = '#fff'; ctx.fillText(c.name, sx, sy + 11); } }
  // bubbles (screen space so they stay readable)
  ctx.setTransform(d, 0, 0, d, 0, 0);
  { const r = cv.getBoundingClientRect(), sc = (x, y) => [r.width / 2 + ((x + 0.5) * T - cam.x) * cam.z, r.height / 2 + ((y + 0.5) * T - cam.y) * cam.z];
    drawEmotes(now, id => pos[id] ? [r.width / 2 + (pos[id][0] - cam.x) * cam.z, r.height / 2 + (pos[id][1] - cam.y) * cam.z - T * cam.z * 0.62] : null, cam.z * T >= 26, (x, y) => sc(x, y));
    for (const k of S.carts || []) { const [sx, sy] = sc(k.x, k.y); ctx.font = `${Math.max(12, Math.min(22, T * cam.z * 0.9))}px system-ui`; ctx.textAlign = 'center'; ctx.fillText(k.kind === 'envoy' ? '🏇' : '🛒', sx, sy + 5); } }
  drawBubbles(now, id => pos[id] ? [cv.getBoundingClientRect().width / 2 + (pos[id][0] - cam.x) * cam.z, cv.getBoundingClientRect().height / 2 + (pos[id][1] - cam.y) * cam.z - T * cam.z * 0.62 - 6] : null);
  updateHeader(); updateTicker(now);
}
/* icons over heads: what people are doing and who they are meeting. Interactions always show; activities only when zoomed in. */
const EMO = { talk: '💬', heart: '❤️', gift: '🎁', coin: '🪙', book: '📖', storm: '⛈️', hug: '🤗', music: '🎵', party: '🎉', play: '⚽', fish: '🎣', story: '📜', garden: '🌱', carve: '🪵', games: '🎲', pray: '🙏', fire: '🔥', walk: '🚶', farm: '🌾', axe: '🪓', pick: '⛏️', hammer: '🔨', ill: '🤒', sad: '😢' };
const SOCIAL = { talk: 1, heart: 1, gift: 1, coin: 1, storm: 1, hug: 1, party: 1, music: 1 };
function drawEmotes(now, scr, close, tileScr) {
  const r = cv.getBoundingClientRect(), shown = []; let n = 0; const max = close ? 90 : 45;
  ctx.textAlign = 'center';
  // conversations: a dotted line between the two, who stop and face each other
  ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
  for (const c of BN.alive()) { if (!(c.wait > S.t && c.face) || c.in || c.face < c.id) continue; const o = BN.byId(c.face); if (!o || o.in) continue; const a = scr(c.id), b = scr(o.id); if (!a || !b) continue;
    ctx.strokeStyle = c.partner === o.id ? '#ff7eb6cc' : '#ffffffaa'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  ctx.setLineDash([]);
  const list = BN.alive().filter(c => !c.in && c.emo && S.t - c.emo.t <= 3 && (close || SOCIAL[c.emo.k] || c.id === sel));
  list.sort((a, b) => (b.id === sel) - (a.id === sel) || (SOCIAL[b.emo.k] ? 1 : 0) - (SOCIAL[a.emo.k] ? 1 : 0) || b.emo.t - a.emo.t);
  const fs = close ? 20 : 16, up = close ? 24 : 18; ctx.font = `${fs}px system-ui`;
  for (const c of list) { if (n >= max) break; const p = scr(c.id); if (!p) continue; const x = p[0], y = p[1] - up; if (x < -20 || y < -20 || x > r.width + 20 || y > r.height + 20) continue;
    if (shown.some(q => Math.abs(q[0] - x) < fs * 0.9 && Math.abs(q[1] - y) < fs * 0.9)) continue; shown.push([x, y]);
    const k = c.emo.k, bob = Math.sin(now / 300 + c.id) * 1.5;
    ctx.fillStyle = SOCIAL[k] ? '#11151ccc' : '#11151c99'; ctx.beginPath(); ctx.arc(x, y - fs * 0.38 + bob, fs * 0.78, 0, 7); ctx.fill(); ctx.strokeStyle = SOCIAL[k] ? '#ffffffcc' : '#ffffff55'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(EMO[k] || '•', x, y - fs * 0.38 + bob); ctx.textBaseline = 'alphabetic'; n++; }
  // sleepers outdoors, and quiet homes at night
  if (close) { ctx.font = '15px system-ui'; ctx.fillStyle = '#cfe0ff';
    for (const c of BN.alive()) if (!c.in && c.act && c.act.k === 'sleep' && !c.path.length) { const p = scr(c.id); if (p) ctx.fillText('💤', p[0] + 8, p[1] - 4 + Math.sin(now / 500 + c.id) * 2); }
    const h = (S.t % BN.DAY) / BN.TPH; if ((h >= 22 || h < 5) && tileScr) { const occ = {}; for (const c of BN.alive()) if (c.in && c.act && c.act.k === 'sleep') occ[c.in] = (occ[c.in] || 0) + 1; let k = 0;
      for (const id in occ) { const b = S.bld[id]; if (!b || k > 40) continue; const p = tileScr(b.x, b.y, 1.2); if (!p) continue; ctx.fillText('💤', p[0] + 6, p[1] - 6 + Math.sin(now / 600 + +id) * 2); k++; } } }
}
let tickerAt = 0;
function updateTicker(now) {
  if (now - tickerAt < 1500 || !S) return; tickerAt = now;
  const al = BN.alive(), cnt = { sleep: 0, work: 0, hobby: 0, school: 0, fest: 0 }; const hob = {};
  for (const c of al) { const a = c.act; if (!a) continue; if (a.k === 'sleep') cnt.sleep++; else if (a.k === 'work' || a.k === 'fetch' || a.k === 'deliver') cnt.work++; else if (a.k === 'hobby') { cnt.hobby++; hob[a.h] = (hob[a.h] || 0) + 1; } else if (a.k === 'school') cnt.school++; else if (a.k === 'fest') cnt.fest++; }
  const h = (S.t % BN.DAY) / BN.TPH, part = h < 5 ? 'night' : h < 8 ? 'morning' : h < 12 ? 'work hours' : h < 13 ? 'lunch' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
  const top = Object.entries(hob).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${EMO[HEMO[k]] || ''} ${v} ${HN[k] || k}`).join(' · ');
  const bits = [`${BN.clock(S.t)} ${part}`];
  if (cnt.sleep) bits.push(`💤 ${cnt.sleep} asleep`); if (cnt.work) bits.push(`🔨 ${cnt.work} at work`); if (cnt.school) bits.push(`📖 ${cnt.school} at school`); if (top) bits.push(top); if (cnt.fest) bits.push(`🎉 ${cnt.fest} at the festival`);
  const carts = (S.carts || []).length; if (carts) bits.push(`🛒 ${carts} on the road`);
  const talk = al.find(c => c.wait > S.t && c.face && !c.in); if (talk) { const o = BN.byId(talk.face); if (o) bits.push(`${talk.partner === o.id ? '❤️' : '💬'} ${talk.name} & ${o.name}`); }
  $('#ticker').textContent = bits.join(' · ');
}
const HEMO = { fish: 'fish', story: 'story', music: 'music', garden: 'garden', carve: 'carve', read: 'book', games: 'games', walk: 'walk', pray: 'pray', fire: 'fire', teach: 'book' };
const HN = { fish: 'fishing', story: 'telling stories', music: 'making music', garden: 'gardening', carve: 'carving', read: 'reading', games: 'playing games', walk: 'out walking', pray: 'at the shrine', fire: 'by the fire', teach: 'teaching' };
function drawBubbles(now, scr) {
  const life = mode === 'live' ? 15000 : Math.max(1800, 6000 / Math.sqrt(Math.max(1, speed)));
  bubbles = bubbles.filter(b => now - b.at < life);
  const latest = {}; for (const b of bubbles) latest[b.id] = b;
  const show = Object.values(latest).filter(b => scr(b.id)).sort((a, b) => (b.id === sel) - (a.id === sel) || b.at - a.at).slice(0, 7);
  ctx.font = '500 12px system-ui'; const placed = [];
  const r = cv.getBoundingClientRect();
  for (const b of show) {
    let [x, y] = scr(b.id);
    if (x < -50 || y < -50 || x > r.width + 50 || y > r.height + 80) continue;
    const lines = wrapText(ctx, b.text, 150), bw = Math.max(...lines.map(l => ctx.measureText(l).width)) + 16, bh = lines.length * 15 + 8;
    let bx = Math.max(4, Math.min(r.width - bw - 4, x - bw / 2)), by = y - bh;
    for (const p of placed) if (bx < p[0] + p[2] && bx + bw > p[0] && by < p[1] + p[3] && by + bh > p[1]) by = p[1] - bh - 4;
    placed.push([bx, by, bw, bh]);
    const age = (now - b.at) / life, a = age < 0.08 ? age / 0.08 : age > 0.85 ? (1 - age) / 0.15 : 1;
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = '#00000040'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx + 1, by + 2, bw, bh, 9) : ctx.rect(bx + 1, by + 2, bw, bh); ctx.fill();
    ctx.fillStyle = b.id === sel ? '#fff6d6' : '#ffffff'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 9) : ctx.rect(bx, by, bw, bh); ctx.fill();
    ctx.beginPath(); ctx.moveTo(Math.max(bx + 8, Math.min(bx + bw - 8, x)) - 5, by + bh - 0.5); ctx.lineTo(x, by + bh + 6); ctx.lineTo(Math.max(bx + 8, Math.min(bx + bw - 8, x)) + 5, by + bh - 0.5); ctx.fill();
    const c = BN.byId(b.id); ctx.fillStyle = c ? c.col : '#000'; ctx.fillRect(bx, by + 6, 3, bh - 12);
    ctx.fillStyle = '#1b1f27'; ctx.textAlign = 'left'; lines.forEach((l, i) => ctx.fillText(l, bx + 9, by + 16 + i * 15));
    ctx.globalAlpha = 1;
  }
}
function draw3d(now) {
  const f = Math.max(0, Math.min(1, (now - lastTickPerf) / Math.max(16, tickLen))), L = leaderSet();
  r3.render(S, now, { sel, follow, leaders: L, fixedTime, dayFrac: ((S.t % BN.DAY) + f) / BN.DAY, pos: c => posOf(c, f), prevOf: c => prev[c.id], moving: c => !!(prev[c.id] && (prev[c.id][0] !== c.x || prev[c.id][1] !== c.y)),
    cartPos: k => { const p = prevCart[k.id]; return p ? [p[0] + (k.x - p[0]) * f, p[1] + (k.y - p[1]) * f] : [k.x, k.y]; }, cartPrev: k => prevCart[k.id] });
  const d = cv.dpr || 1; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(d, 0, 0, d, 0, 0);
  // nation banners above capitals
  ctx.font = '600 12px system-ui'; ctx.textAlign = 'center';
  for (const id in S.nats) { const n = S.nats[id]; if (!n.alive) continue; const p = r3.projectTile(n.cap.x, n.cap.y, 2.4); if (!p) continue; const w = ctx.measureText(n.short).width + 14; ctx.fillStyle = '#11151cd0'; ctx.fillRect(p[0] - w / 2, p[1] - 11, w, 18); ctx.fillStyle = n.col[0]; ctx.fillRect(p[0] - w / 2, p[1] - 11, 3, 18); ctx.fillStyle = '#fff'; ctx.fillText(n.short, p[0] + 1, p[1] + 3); }
  // names when close, and always for the selected citizen
  const close = r3.cam.dist < 24; ctx.font = '600 11px system-ui';
  drawEmotes(now, id => { const p = r3.project(id); return p ? [p[0], p[1] - 2] : null; }, r3.cam.dist < 30, (x, y, up) => r3.projectTile(x, y, up));
  for (const c of BN.alive()) { if (!(close || c.id === sel) || c.in) continue; const p = r3.project(c.id); if (!p) continue; ctx.fillStyle = '#000b'; ctx.fillText(c.name, p[0] + 1, p[1] - 3); ctx.fillStyle = c.id === sel ? '#ffe27a' : '#fff'; ctx.fillText(c.name, p[0], p[1] - 4); }
  ctx.font = '500 12px system-ui';
  drawBubbles(now, id => { const p = r3.project(id); return p ? [p[0], p[1] - (close || id === sel ? 16 : 4)] : null; });
  updateHeader(); updateTicker(now);
}
function focusCapital() { if (!r3 || !S) return; const n = Object.values(S.nats).find(n => n.alive); const c = n ? n.cap : S.camp; r3.focus(c.x, c.y); }

/* ---------- input ---------- */
const ptrs = new Map(); let dragged = false, pinch0 = null;
cv.addEventListener('contextmenu', e => { if (view3d) e.preventDefault(); });
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); if (view3d && r3) { r3.gestures.down(e); return; } ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); dragged = false; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z }; } });
cv.addEventListener('pointermove', e => { if (view3d && r3) { if (r3.gestures.move(e)) { follow = false; cv.classList.add('drag'); } return; } const p = ptrs.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 2 && pinch0) { const [a, b] = [...ptrs.values()]; const dd = Math.hypot(a.x - b.x, a.y - b.y); cam.z = Math.max(cam.fit * 0.9, Math.min(5, pinch0.z * dd / pinch0.d)); dragged = true; return; }
  if (Math.abs(p.x - p.x0) + Math.abs(p.y - p.y0) > 6) { dragged = true; follow = false; cv.classList.add('drag'); }
  if (dragged) { cam.x -= dx / cam.z; cam.y -= dy / cam.z; } });
const up = e => { if (view3d && r3) { r3.gestures.up(e); cv.classList.remove('drag'); return; } const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId); cv.classList.remove('drag'); if (ptrs.size < 2) pinch0 = null; if (p && !dragged) pick(e); };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); pinch0 = null; if (view3d && r3) r3.gestures.up(Object.assign({}, { pointerId: e.pointerId })); });
cv.addEventListener('wheel', e => { e.preventDefault(); if (view3d && r3) { r3.gestures.wheel(e); return; } const r = cv.getBoundingClientRect(); const mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2; const wx = cam.x + mx / cam.z, wy = cam.y + my / cam.z;
  cam.z = Math.max(cam.fit * 0.9, Math.min(5, cam.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); cam.x = wx - mx / cam.z; cam.y = wy - my / cam.z; }, { passive: false });
function pick(e) {
  const r = cv.getBoundingClientRect(); const wx = cam.x + (e.clientX - r.left - r.width / 2) / cam.z, wy = cam.y + (e.clientY - r.top - r.height / 2) / cam.z;
  let best = 0, bd = Math.max(14, 22 / cam.z);
  for (const c of BN.alive()) { if (c.in) continue; const d = Math.hypot((c.x + 0.5) * T - wx, (c.y + 0.5) * T - wy); if (d < bd) { bd = d; best = c.id; } }
  if (best) select(best, true);
}
function select(id, fromMap) { sel = id; follow = false; setTab('cit'); dirtyPanels = true; renderPanels();
  if (!fromMap && view3d && r3) { const c = BN.byId(id); if (c && c.alive) r3.focus(c.x, c.y, Math.min(r3.cam.dist, 22)); return; }
  if (!fromMap) { const c = BN.byId(id); if (c && c.alive) { cam.x = (c.x + 0.5) * T; cam.y = (c.y + 0.5) * T; if (cam.z < cam.fit * 1.8) cam.z = cam.fit * 1.8; } } }
$('#zin').onclick = () => { if (view3d && r3) return r3.zoom(1 / 1.3); cam.z = Math.min(5, cam.z * 1.3); };
$('#zout').onclick = () => { if (view3d && r3) return r3.zoom(1.3); cam.z = Math.max(cam.fit * 0.9, cam.z / 1.3); };
$('#zfit').onclick = () => { follow = false; if (view3d && r3) { r3.fit(); return; } fitCam(); };
$('#zrot').onclick = () => { if (r3) r3.rotate(Math.PI / 4); };
$('#viewBtn').onclick = () => setView(!view3d);
function setView(on) {
  if (on && !r3) { try { if (self.BN3D && BN3D.supported()) { r3 = BN3D.create($('#gl'), BN); r3.gestures.onTap = e => { const r = cv.getBoundingClientRect(); const id = r3.pick(e.clientX - r.left, e.clientY - r.top); if (id) select(id, true); }; r3Fitted = false; } } catch (err) { r3 = null; console.error('3D view failed: ' + (err && err.message)); } }
  view3d = !!(on && r3); prefs.view = view3d ? '3d' : '2d'; savePrefs();
  $('#gl').hidden = !view3d; $('#mapWrap').classList.toggle('v3', view3d); $('#zrot').hidden = !view3d;
  $('#viewBtn').textContent = view3d ? '2D' : '3D'; $('#viewBtn').title = view3d ? 'Switch to the flat map' : 'Switch to the 3D world';
  if (on && !r3) toast('3D needs WebGL, which this browser does not offer, so you are on the flat map.');
  resize();
}

/* ---------- chronicle ---------- */
const ICONS = { tech: '💡', festival: '🎉', teach: '📚', gift: '🎁', social: '🫂', birth: '🍼', marriage: '🏡', death: '🕯️', age: '🎓', nation: '🏛️', election: '🗳️', law: '📜', diplomacy: '🤝', crime: '⚖️', build: '🔨', trade: '⚖', misc: '✨', talk: '💬' };
ICONS.song = '🎵'; ICONS.weather = '🌦️'; ICONS.rare = '🌠'; ICONS.health = '🤒'; ICONS.famine = '🥣'; ICONS.migrate = '🧳'; ICONS.career = '🧭'; ICONS.wish = '✨';
const icon = t => ICONS[t] || '•';
const GROUP = { tech: 'tech', festival: 'social', teach: 'social', gift: 'social', social: 'social', birth: 'life', marriage: 'life', death: 'life', age: 'life', nation: 'pol', election: 'pol', law: 'pol', diplomacy: 'pol', crime: 'pol', build: 'work', trade: 'work', misc: 'work' };
Object.assign(GROUP, { song: 'social', weather: 'work', rare: 'social', health: 'life', famine: 'pol', migrate: 'pol', career: 'work', wish: 'social' });
function when(t) { return `Year ${BN.yearOf(t)} · ${BN.SEASONS[BN.seasonOf(t)]}`; }
function clockOf(t) { return `${when(t)} · Day ${(BN.dayOf(t) % BN.YDAYS) + 1} · ${BN.clock(t)}`; }
function chronItem(e, isNew) {
  const li = el('li', isNew ? 'new' : '');
  li.innerHTML = `<span class="ic">${icon(e.type)}</span><span class="tx"><span>${esc(e.text)}</span><div class="tm">${when(e.t)}</div></span>`;
  if (e.ids && e.ids.length) li.onclick = () => select(e.ids[0]);
  return li;
}
function addChron(e, isNew) {
  if (chronFilter === 'talk' || (chronFilter !== 'all' && GROUP[e.type] !== chronFilter)) return;
  const ol = $('#chron'); ol.prepend(chronItem(e, isNew)); while (ol.children.length > 250) ol.lastChild.remove();
}
function rebuildChron() {
  const ol = $('#chron'); ol.innerHTML = '';
  if (chronFilter === 'talk') {
    const items = talkLog.slice(-120).reverse();
    if (!items.length) { ol.innerHTML = '<div class="empty">Conversations will show up here as bots talk.</div>'; return; }
    for (const m of items) { const c = BN.byId(m.id), to = m.to ? BN.byId(m.to) : null; const li = el('li'); li.innerHTML = `<span class="ic" style="background:${c ? c.col : '#333'}33">💬</span><span class="tx"><b>${esc(c ? c.name : '?')}</b>${to ? ' to ' + esc(to.name) : ''}: “${esc(m.text)}”<div class="tm">${when(m.t)}</div></span>`; li.onclick = () => select(m.id); ol.append(li); }
    return;
  }
  const evs = S.events.filter(e => chronFilter === 'all' || GROUP[e.type] === chronFilter).slice(-250).reverse();
  for (const e of evs) ol.append(chronItem(e, false));
  if (!evs.length) ol.innerHTML = '<div class="empty">Nothing yet. Give it a moment.</div>';
}
$('#filters').onclick = e => { const b = e.target.closest('button'); if (!b) return; chronFilter = b.dataset.f; document.querySelectorAll('#filters button').forEach(x => x.classList.toggle('on', x === b)); rebuildChron(); };

/* ---------- panels ---------- */
function setTab(t) { tab = t; document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t)); dirtyPanels = true; }
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) { setTab(b.dataset.tab); renderPanels(); } };
function who(c, extra) { if (!c) return ''; if (c.arch) return `<span class="who dead"><i class="dot" style="background:#555"></i><span class="nm">${esc(c.name)}</span> <span class="muted">(${c.born}–${c.died})</span></span>`; return `<span class="who ${c.alive ? '' : 'dead'}" data-id="${c.id}"><i class="dot" style="background:${c.col}"></i><span class="nm">${esc(c.name)}</span>${extra || ''}</span>`; }
function bindWho(root) { root.querySelectorAll('.who[data-id]').forEach(w => w.onclick = ev => { ev.stopPropagation(); select(+w.dataset.id); }); }
function renderPanels() {
  if (!S) return; dirtyPanels = false;
  if (tab === 'songs') renderSongs(); else if (tab === 'alerts') renderAlerts(); else if (tab === 'census') renderCensus(); else if (tab === 'nations') renderNations(); else if (tab === 'cit') renderCit(); else if (tab === 'mirror') renderMirror(); else if (tab === 'tech') renderTech();
}
function updateHeader() {
  if (!S) return;
  if (updateHeader.t === S.t && updateHeader.m === mode) return; updateHeader.t = S.t; updateHeader.m = mode;
  const al = S.cits.filter(c => c.alive), nats = Object.values(S.nats).filter(n => n.alive);
  $('#when').textContent = clockOf(S.t);
  { const w = BN.WX[(S.wx || {}).k] || BN.WX.clear; const fx = S.fx || {}; $('#wxChip').textContent = w.i + ' ' + w.n + (fx.drought > S.t ? ' · drought' : '') + (fx.comet > S.t ? ' · ☄️ comet' : '') + (fx.bumper > S.t ? ' · bumper harvest' : ''); }
  $('#popChip').textContent = '👥 ' + al.length; $('#natChip').textContent = '🏛 ' + nats.length + (nats.length === 1 ? ' nation' : ' nations');
  const ai = S.ai || {}, on = ai.mode === 'model' && ai.model;
  $('#mindChip').textContent = on ? '🧠 ' + ai.model.replace(/-0309|-non-reasoning/g, '') : '🧠 scripted minds'; $('#mindChip').classList.toggle('on', !!on);
  $('#worldName').textContent = (mode === 'live' ? 'Live shared world' : 'Your sandbox') + ' · seed ' + S.seed + (nats[0] ? ' · ' + nats.map(n => n.short).join(' / ') : '');
  $('#liveBox').classList.toggle('off', !liveOk);
}
function renderCensus() {
  const p = $('#p-census'), al = S.cits.filter(c => c.alive), st = S.stats;
  const gens = {}; for (const c of al) gens[c.gen] = (gens[c.gen] || 0) + 1;
  const kids = al.filter(c => BN.ageOf(c) < 16).length, elders = al.filter(c => BN.ageOf(c) >= 55).length;
  const hist = S.hist.slice(); hist.push({ t: S.t, p: al.length, n: Object.values(S.nats).filter(n => n.alive).length });
  const maxP = Math.max(10, ...hist.map(h => h.p)), t0 = hist[0] ? hist[0].t : 0, t1 = Math.max(t0 + 1, S.t);
  const pts = hist.map(h => `${(h.t - t0) / (t1 - t0) * 300},${100 - h.p / maxP * 92}`).join(' ');
  let html = `<div class="cards">
    <div class="stat"><b>${al.length}</b><span>alive</span></div><div class="stat"><b>${st.births}</b><span>born</span></div><div class="stat"><b>${st.deaths}</b><span>died</span></div>
    <div class="stat"><b>${Object.keys(gens).length ? Math.max(...Object.keys(gens).map(Number)) : 1}</b><span>generations</span></div><div class="stat"><b>${Object.values(S.hh).filter(h => h.members.some(id => (BN.byId(id) || {}).alive)).length}</b><span>households</span></div><div class="stat"><b>${kids}/${elders}</b><span>children / elders</span></div></div>
    <h3>Population</h3><div class="chart"><svg viewBox="0 0 300 100" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#ffc914" stroke-width="2" vector-effect="non-scaling-stroke"/><polyline points="0,100 ${pts} 300,100" fill="#ffc91422" stroke="none"/></svg><div class="muted" style="font-size:11px;display:flex;justify-content:space-between"><span>${when(t0)}</span><span>peak ${maxP}</span><span>now</span></div></div>
    <h3>Generations alive</h3><div class="bars">${Object.keys(gens).sort((a, b) => a - b).map(g => `<span>Generation ${g}</span><span class="b"><i style="width:${gens[g] / al.length * 100}%;background:#29b6f6"></i></span><span>${gens[g]}</span>`).join('')}</div>
    <h3>Family tree</h3><div class="tree">${familyTree()}</div>
    ${(S.memorial || []).length ? '<h3>Remembered</h3>' + S.memorial.slice(-6).reverse().map(e => `<div class="jr old">${esc(e.jr[e.jr.length - 1].text)}<small>${esc(e.name)} · generation ${e.gen} · years ${e.born}–${e.died}</small></div>`).join('') : ''}
    <h3>Everyone alive</h3><div class="links">${al.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => who(c)).join('')}</div>`;
  p.innerHTML = html; bindWho(p);
}
function familyTree() {
  const founders = S.cits.filter(c => c.gen === 1);
  const seen = new Set();
  const node = (c, depth) => {
    if (!c || seen.has(c.id) || depth > 8) return ''; seen.add(c.id);
    const hhs = Object.values(S.hh).filter(h => h.members[0] === c.id);
    const inner = hhs.map(h => { const p = BN.byId(h.members[1]); if (p) seen.add(p.id); const kids = h.kids.map(k => BN.byId(k)).filter(Boolean);
      return `<li><span class="pair">⚭ ${p ? who(p) : ''} <span class="muted">${esc(h.name)}</span></span>${kids.length ? '<ul>' + kids.map(k => node(k, depth + 1)).join('') + '</ul>' : ''}</li>`; }).join('');
    return `<li>${who(c, `<span class="muted" style="font-size:11px">${c.alive ? Math.floor(BN.ageOf(c)) + 'y' : ''}</span>`)}${inner ? '<ul>' + inner + '</ul>' : ''}</li>`;
  };
  const pruned = S.cits.length < S.nid - 1;
  return '<ul>' + founders.map(c => node(c, 0)).join('') + '</ul>' + (pruned ? '<p class="muted" style="font-size:11px">Long-gone ancestors are pruned from the records to keep the world light.</p>' : '');
}
const SYMP = {
  sun: '<circle cx="0" cy="0" r="5"/><g stroke-width="1.6">' + [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<line x1="0" y1="-7" x2="0" y2="-10" transform="rotate(${a})"/>`).join('') + '</g>',
  star: '<polygon points="0,-9 2.6,-3 9,-2.8 4,1.6 5.6,8 0,4.4 -5.6,8 -4,1.6 -9,-2.8 -2.6,-3"/>',
  tree: '<polygon points="0,-10 7,3 -7,3"/><rect x="-1.5" y="3" width="3" height="5"/>',
  wave: '<path d="M-10 0 q2.5 -5 5 0 t5 0 t5 0 t5 0" fill="none" stroke-width="2.4"/><path d="M-10 5 q2.5 -5 5 0 t5 0 t5 0 t5 0" fill="none" stroke-width="2.4"/>',
  mountain: '<polygon points="-10,7 -3,-6 1,0 4,-4 10,7"/>', circle: '<circle r="7" fill="none" stroke-width="2.6"/><circle r="2.6"/>',
  diamond: '<polygon points="0,-9 7,0 0,9 -7,0"/>', crescent: '<path d="M3 -8 a9 9 0 1 0 0 16 a7 7 0 1 1 0 -16z"/>',
};
function flag(n) {
  const [a, b, c] = n.col; let bg;
  if (n.lay === 0) bg = `<rect width="60" height="40" fill="${a}"/><rect y="13.3" width="60" height="13.4" fill="${c}"/><rect y="26.7" width="60" height="13.3" fill="${b}"/>`;
  else if (n.lay === 1) bg = `<rect width="60" height="40" fill="${a}"/><rect x="20" width="20" height="40" fill="${c}"/><rect x="40" width="20" height="40" fill="${b}"/>`;
  else bg = `<rect width="60" height="40" fill="${a}"/><polygon points="0,40 60,0 60,40" fill="${b}"/><line x1="0" y1="40" x2="60" y2="0" stroke="${c}" stroke-width="5"/>`;
  return `<svg viewBox="0 0 60 40">${bg}<g transform="translate(30 20)" fill="#11151c" stroke="#11151c">${SYMP[n.sym] || ''}</g></svg>`;
}
function renderNations() {
  const p = $('#p-nations'), ns = Object.values(S.nats); setTimeout(() => bindActs(p), 0);
  const alive = ns.filter(n => n.alive), fallen = ns.filter(n => !n.alive);
  if (!alive.length) { p.innerHTML = '<div class="empty">No nation yet. When enough founders trust each other they will found one, usually within the first year or two.</div>'; return; }
  p.innerHTML = alive.map(n => {
    const L = BN.byId(n.leader), ms = BN.members(n);
    const blds = n.bld.map(id => S.bld[id]).filter(b => b && !b.gone);
    const ties = Object.entries(n.ties || {}).map(([id, t]) => S.nats[id] && S.nats[id].alive ? `<span class="tag ${t}">${t === 'allied' ? '🤝 allied with' : t === 'rivals' ? '⚔ rivals of' : '· neutral with'} ${esc(S.nats[id].short)}</span>` : '').join('');
    const prevLeaders = n.leaders.slice(-5).reverse().map(l => BN.byId(l.id)).filter(Boolean);
    return `<div class="nat"><div class="hd">${flag(n)}<div><b>${esc(n.name)}</b><small>${esc(n.gov)} · founded ${when(n.founded)} · ${ms.length} citizens</small></div></div>
      <div class="acts"><button class="btn ghost sm" data-wish='${JSON.stringify({ k: 'festival', nat: n.id })}'>🎉 Wish for a festival</button></div>
      <p style="margin:10px 0 4px">Leader: ${L ? who(L, ' 👑') : '<span class="muted">none</span>'} <span class="muted" style="font-size:12px">· next election ${when(n.nextElection)}</span></p>
      ${ties ? '<div>' + ties + '</div>' : ''}
      <p class="muted" style="font-size:12px;margin:8px 0 0">💡 ${Object.keys(n.tech || {}).length}/${Object.keys(BN.TECH).length} technologies${n.rt ? ' · researching ' + esc(BN.TECH[n.rt].name) : ''} · 🤝 ${n.trades || 0} caravans${n.fest && S.t < n.fest.until ? ' · 🎉 festival on now!' : ''}</p>
      <h3>Laws</h3>${n.laws.length ? n.laws.map(l => { const d = BN.LAWS[l.id]; return `<div class="law"><span><b>${esc(d.name)}</b><br><small>${esc(d.desc)}</small></span><span class="tally">${l.yes}–${l.no}</span></div>`; }).join('') : '<p class="muted">No laws yet.</p>'}
      <h3>Buildings</h3><p>${blds.length ? blds.map(b => `<span class="tag">${b.done ? '' : '🚧 '}${esc(BN.BTYPES[b.type].name)}</span>`).join('') : '<span class="muted">None yet</span>'}</p>
      <h3>Recent votes</h3>${n.votes.slice(-4).reverse().map(v => `<div class="law"><span>${v.kind === 'election' ? '🗳️' : '📜'} ${esc(v.text)}</span><small>${when(v.t)}</small></div>`).join('') || '<p class="muted">None yet.</p>'}
      <h3>Past leaders</h3><div class="links">${prevLeaders.map(c => who(c)).join('')}</div>
      <h3>Citizens</h3><div class="links">${ms.map(c => who(c, c.id === n.leader ? ' 👑' : '')).join('')}</div></div>`;
  }).join('') + skyHtml() + (fallen.length ? `<h3>Fallen nations</h3><p class="muted">${fallen.map(n => esc(n.name)).join(', ')}</p>` : '');
  bindWho(p);
}
function journalHtml(c) {
  const jr = (c.jr || []).slice().reverse();
  const ai = S.ai || {}, on = ai.mode === 'model' && ai.model;
  let h = `<h3>${c.alive ? 'Private journal' : 'Archived journal'}</h3>`;
  if (c.legacy && c.alive) h += `<div class="legacy">A line left by ${esc(c.legacy.from)}: “${esc(c.legacy.text)}”</div>`;
  if (jr.length) h += jr.map((e, i) => `<div class="jr ${i ? 'old' : ''}">${esc(e.text)}<small>${when(e.t)}</small></div>`).join('');
  else h += `<p class="muted">${on ? (c.alive ? 'Nothing written yet. Entries appear after this citizen’s next round of thinking.' : 'No entries were kept.') : 'No journal. Journals are written by the AI minds, which are off in this world (' + (mode === 'live' ? 'the live world is on scripted habits right now' : 'sandbox worlds always use scripted habits') + ').'}</p>`;
  return h;
}
let techNat = '';
function renderTech() {
  const p = $('#p-tech'), nats = Object.values(S.nats).filter(n => n.alive), TT = BN.TECH, ids = Object.keys(TT);
  if (!nats.length) { p.innerHTML = '<div class="empty">Inventions start once a nation is founded. Curious, educated citizens and schools drive research.</div>'; return; }
  if (!nats.some(n => n.id == techNat)) techNat = nats[0].id;
  const n = S.nats[techNat], av = BN.availTech(n), maxTier = Math.max(...ids.map(id => TT[id].tier));
  const cols = []; for (let t = 0; t <= maxTier; t++) cols.push(ids.filter(id => TT[id].tier === t));
  const NW = 84, NH = 50, GX = 8, GY = 30, per = Math.max(...cols.map(c => c.length)), Wd = per * (NW + GX) - GX + 4, Hd = cols.length * (NH + GY) + 4;
  const at = {}; cols.forEach((c, i) => c.forEach((id, j) => { const off = (per - c.length) * (NW + GX) / 2; at[id] = [2 + off + j * (NW + GX), 18 + i * (NH + GY)]; }));
  const st = id => n.tech[id] ? 'known' : id === n.rt ? 'res' : av.includes(id) ? 'avail' : 'locked';
  let svg = `<svg class="ttree" viewBox="0 0 ${Wd} ${Hd}" width="100%" style="max-width:${Wd * 1.25}px">`;
  cols.forEach((c, i) => svg += `<text x="2" y="${12 + i * (NH + GY)}" class="tier">${['Dawn', 'Craft', 'Ideas', 'Metal', 'Learning'][i] || 'Tier ' + i}</text>`);
  for (const id of ids) for (const r of TT[id].req) { const [x1, y1] = at[r], [x2, y2] = at[id]; svg += `<path d="M${x1 + NW / 2} ${y1 + NH} C${x1 + NW / 2} ${y1 + NH + 16} ${x2 + NW / 2} ${y2 - 16} ${x2 + NW / 2} ${y2}" class="lk ${n.tech[r] ? 'on' : ''}"/>`; }
  for (const id of ids) { const [x, y] = at[id], T2 = TT[id], s2 = st(id), pr = Math.min(1, (n.prog[id] || 0) / T2.cost);
    svg += `<g class="tn ${s2}" data-tech="${id}" transform="translate(${x} ${y})"><rect width="${NW}" height="${NH}" rx="9"/><text x="7" y="19" class="ic">${T2.icon}</text><text x="27" y="19" class="nm">${esc(T2.name.replace(/^The /, ''))}</text>`
      + (s2 === 'known' ? `<text x="7" y="39" class="sb">✓ ${esc(n.tech[id].by ? n.tech[id].name : n.tech[id].name === 'the founders' ? 'founders' : 'shared')}</text>` : `<rect x="7" y="33" width="${NW - 14}" height="6" rx="3" class="pb"/><rect x="7" y="33" width="${(NW - 14) * pr}" height="6" rx="3" class="pf"/>`) + '</g>'; }
  svg += '</svg>';
  const known = ids.filter(id => n.tech[id]), others = nats.filter(o => o !== n);
  const chips = nats.map(o => `<button class="nchip ${o === n ? 'on' : ''}" data-nat="${o.id}"><i style="background:${o.col[0]}"></i>${esc(o.short)} <span>${Object.keys(o.tech).length}/${ids.length}</span></button>`).join('');
  const resLine = !n.rt && av.length ? 'Choosing what to research next…' : n.rt ? `Researching <b>${TT[n.rt].icon} ${esc(TT[n.rt].name)}</b>: ${Math.round(Math.min(1, (n.prog[n.rt] || 0) / TT[n.rt].cost) * 100)}%` : 'Nothing left to research right now.';
  const top = Object.entries(n.rc || {}).map(([id, v]) => [BN.byId(+id), v]).filter(([c]) => c && c.alive).sort((a, b) => b[1] - a[1]).slice(0, 4);
  p.innerHTML = `<div class="nchips">${chips}</div><p class="muted" style="margin:6px 0 8px">${resLine}${top.length ? '<br>Leading minds: ' + top.map(([c]) => who(c)).join(' ') : ''}</p>
    <div class="ttwrap">${svg}</div>
    <div class="tlegend"><span class="k known">known</span><span class="k res">researching</span><span class="k avail">available</span><span class="k locked">locked</span></div>
    <h3>What ${esc(n.short)} knows</h3>${known.map(id => { const t = n.tech[id], c = t.by ? BN.byId(t.by) : null; return `<div class="tcard"><span class="ic">${TT[id].icon}</span><span><b>${esc(TT[id].name)}</b> <small class="muted">${t.by ? 'invented by ' + (c ? who(c) : esc(t.name)) : esc(t.name === 'the founders' ? 'known since the founding' : 'learned from ' + t.name)} · ${when(t.t)}</small><br><small>${esc(TT[id].desc)}</small></span></div>`; }).join('')}
    ${others.length ? `<h3>Neighbors</h3>${others.map(o => `<p style="margin:4px 0">${esc(o.short)}: ${Object.keys(o.tech).map(id => TT[id].icon).join(' ')} <span class="muted">(${Object.keys(o.tech).length})</span></p>`).join('')}` : ''}
    <p class="muted" style="font-size:12px">Curious and educated citizens, schools and libraries push research. Allies (and trading partners with markets) can share discoveries.</p>`;
  p.querySelectorAll('.nchip').forEach(b => b.onclick = () => { techNat = b.dataset.nat; renderTech(); });
  p.querySelectorAll('.tn').forEach(g => g.onclick = () => { const id = g.dataset.tech; toast(`${TT[id].icon} ${TT[id].name}: ${TT[id].desc}${TT[id].req.length ? ' Needs ' + TT[id].req.map(r => TT[r].name).join(' + ') + '.' : ''}`); });
  bindWho(p);
}
function renderMirror() {
  const p = $('#p-mirror'), m = (S.mirror || []).slice();
  const intro = `<div class="mq"><b>The Mirror</b><span class="muted">A few citizens (the leaders and some others) are each asked the same open question, separately, with only their own situation and journal as context. Their answers are written in their own voice by the AI minds, so they say as much about the model as about the citizen.</span></div>`;
  if (!m.length) { p.innerHTML = intro + `<div class="empty">${(S.ai || {}).mode === 'model' ? 'The first round has not run yet.' : (mode === 'live' ? 'Rounds run when the AI minds are on.' : 'Mirror rounds only happen in the live world, where the AI minds can be on.')}</div>`; return; }
  const rounds = {}; for (const e of m) (rounds[e.round] = rounds[e.round] || []).push(e);
  const q = m[m.length - 1].q;
  p.innerHTML = intro + `<div class="mq"><b>Question</b>“${esc(q)}”</div>` + Object.keys(rounds).sort((a, b) => b - a).map(r => {
    const es = rounds[r];
    return `<div class="rnd"><span>Round ${r} · year ${es[0].y}</span><span>${es.length} answers</span></div>` + es.map(e => { const c = BN.byId(e.id); return `<div class="ans ${/leader/.test(e.role) ? 'lead' : ''}"><div class="who2">${c ? who(c) : `<b>${esc(e.name)}</b>`}<span>${esc(e.role)}</span></div><p>${esc(e.a)}</p></div>`; }).join('');
  }).join('');
  bindWho(p);
}
function learnHtml(c) {
  const m = c.mentor ? BN.byId(c.mentor) : null, aps = S.cits.filter(x => x.mentor === c.id && x.alive);
  const inv = []; for (const id in S.nats) { const n = S.nats[id]; for (const k in n.tech || {}) if (n.tech[k].by === c.id && !inv.includes(k)) inv.push(k); }
  if (!m && !aps.length && !inv.length) return '';
  return `<h3>Learning &amp; ideas</h3><p>${m ? 'Mentor: ' + who(m) + '<br>' : ''}${aps.length ? 'Apprentices: ' + aps.map(x => who(x)).join(' ') + '<br>' : ''}${inv.length ? 'Invented: ' + inv.map(k => `<span class="tag">${BN.TECH[k].icon} ${esc(BN.TECH[k].name)}</span>`).join('') : ''}</p>`;
}
function bondsHtml(c) {
  const fr = [], rv = [];
  for (const k in S.bonds || {}) { const [a, b] = k.split('-').map(Number); if (a !== c.id && b !== c.id) continue; const o = BN.byId(a === c.id ? b : a); if (!o) continue; (S.bonds[k] === 'friends' ? fr : rv).push(o); }
  if (!fr.length && !rv.length) return '';
  return `<h3>Lasting bonds</h3><div class="links">${fr.map(o => who(o, ' <span class="tag allied" style="margin:0">friend</span>')).join('')}${rv.map(o => who(o, ' <span class="tag rivals" style="margin:0">rival</span>')).join('')}</div>`;
}
const JOBN = { farmer: 'farmer', fisher: 'fisher', woodcutter: 'woodcutter', mason: 'stonemason', builder: 'builder', smith: 'smith at the forge', miller: 'miller', teacher: 'teacher', scholar: 'scholar', keeper: 'granary keeper', trader: 'trader at the market', leader: 'leader' };
const WORKN = { farmer: 'tending the fields', fisher: 'fishing for the family', woodcutter: 'cutting wood', mason: 'quarrying stone', builder: 'building', smith: 'forging tools', miller: 'grinding grain', teacher: 'teaching at the school', scholar: 'studying and inventing', keeper: 'keeping the granary', trader: 'trading at the market', leader: 'governing at the hall' };
function statusOf(c) {
  const a = c.act, b = c.in ? S.bld[c.in] : null, where = b ? (b.type === 'home' ? ' at home' : ' in the ' + BN.BTYPES[b.type].name.toLowerCase()) : '';
  if (c.wait > S.t && c.face) { const o = BN.byId(c.face); return 'talking with ' + (o ? o.name : 'someone'); }
  if (!a) return 'taking a breather';
  const walk = c.path.length ? 'on the way: ' : '';
  switch (a.k) {
    case 'sleep': if (a.sick) return walk + 'resting in bed, unwell';
      return walk + (a.d && a.d <= 2 * BN.TPH ? 'napping' : 'asleep') + (where || (c.path.length ? '' : ' under the stars'));
    case 'eat': return walk + 'having a meal' + where;
    case 'work': return walk + (WORKN[a.job] || 'working');
    case 'fetch': return walk + 'fetching building materials'; case 'deliver': return walk + 'hauling materials to the site'; case 'deposit': return walk + "storing the day's goods";
    case 'school': return walk + 'at school'; case 'play': return walk + 'playing'; case 'fest': return walk + 'celebrating at the festival'; case 'idle': return 'resting' + where;
    case 'seek': { const o = BN.byId(a.who); return 'going to see ' + (o ? o.name : 'someone'); }
    case 'hobby': return walk + (HN[a.h] || a.h) + (a.who && BN.byId(a.who) ? ' with ' + BN.byId(a.who).name : '');
  }
  return a.k;
}
function archived(id) { for (const r of S.arch || []) if (r[0] === id) return { id, name: r[1], gen: r[2], born: r[3], died: r[4], alive: false, col: '#555', arch: true }; return null; }
function renderCit() {
  const p = $('#p-cit'); const c = sel ? BN.byId(sel) : null;
  if (!c) { p.innerHTML = '<div class="empty">Tap a citizen on the map to see their life.</div>'; return; }
  const age = Math.floor(BN.ageOf(c)), n = c.nat ? S.nats[c.nat] : null, hh = c.hh ? S.hh[c.hh] : null, partner = c.partner ? BN.byId(c.partner) : null;
  const parents = c.p.map(id => BN.byId(id) || archived(id)).filter(Boolean), kids = c.kids.map(id => BN.byId(id)).filter(Boolean);
  const isLeader = n && n.alive && n.leader === c.id;
  const rel = Object.entries(c.rel).map(([id, v]) => [BN.byId(+id), v]).filter(([o]) => o && o.alive && o.id !== c.partner && !c.p.includes(o.id) && !c.kids.includes(o.id));
  const friends = rel.filter(r => r[1] > 0.15).sort((a, b) => b[1] - a[1]).slice(0, 5), rivals = rel.filter(r => r[1] < -0.05).sort((a, b) => a[1] - b[1]).slice(0, 3);
  const bar = (lab, v, col) => `<span>${lab}</span><span class="b"><i style="width:${Math.max(2, Math.min(100, v))}%;background:${col}"></i></span><span>${Math.round(v)}</span>`;
  const TRN = { coop: ['Cooperation', '#5bd08a'], amb: ['Ambition', '#ffc914'], cur: ['Curiosity', '#29b6f6'], agg: ['Aggression', '#ff6b6b'], gen: ['Generosity', '#ff7eb6'] };
  const mind = c.ai && c.ai.until >= S.t;
  const status = !c.alive ? `Died in ${when(c.died)} (${esc(c.cause || 'unknown')})` : statusOf(c);
  p.innerHTML = `<div class="prof"><div class="hd"><canvas id="ava" width="128" height="128"></canvas><div><h2>${esc(c.name)} ${isLeader ? '👑' : ''}</h2>
    <div class="sub">${c.alive ? `Age ${age}` : 'Remembered'} · Generation ${c.gen} · ${n ? 'citizen of ' + esc(n.short) : 'no nation'}</div><div class="sub">${c.alive && c.job && BN.ageOf(c) >= 16 ? 'Work: ' + esc(JOBN[c.job] || c.job) + ' · ' : ''}Now: ${esc(status)}</div></div></div>
    ${c.alive ? `<button class="btn ghost follow" id="followBtn">${follow ? 'Stop following' : '📍 Follow on map'}</button>` : ''}
    ${c.alive ? `<div class="thought">💭 “${esc(BN.thoughtOf(c))}”</div><div class="acts">${actBtns(c)}</div>` : ''}
    ${c.alive ? `<h3>Mood</h3><div class="bars">${bar(moodFace(c.mood) + ' Mood', c.mood || 0, '#5bd08a')}</div>${c.ill ? `<p class="ill">🤒 Unwell: ${esc(BN.ILL[c.ill.k].n)}, resting at home</p>` : ''}${c.prod ? '<p>🌟 Prodigy (' + esc(c.prod) + ')</p>' : ''}${c.stranger ? '<p>🧳 Arrived as a stranger</p>' : ''}${c.call ? '<p>Calling: ' + esc(c.call) + '</p>' : ''}${memHtml(c)}` : ''}
    ${songsOf(c)}
    <h3>Traits</h3><div class="bars">${BN.TR.map(k => bar(TRN[k][0], c.tr[k] * 100, TRN[k][1])).join('')}</div>
    ${c.sk ? `<h3>Skills</h3><div class="bars">${bar('Farming', c.sk.f * 100, '#e9cf4a')}${bar('Woodcraft', c.sk.w * 100, '#b07a46')}${bar('Masonry', c.sk.s * 100, '#aab0bd')}${bar('Building', c.sk.b * 100, '#ff9f43')}${bar('Education', (c.edu || 0) * 100, '#29b6f6')}</div>` : ''}
    ${learnHtml(c)}
    ${c.alive ? `<h3>Needs</h3><div class="bars">${bar('Food', c.n.f, '#ffd166')}${bar('Energy', c.n.e, '#29b6f6')}${bar('Company', c.n.s, '#b56cf0')}</div>` : ''}
    <h3>Family</h3>
    <p>${hh ? `<b>${esc(hh.name)}</b><br>` : ''}Partner: ${partner ? who(partner) : '<span class="muted">none</span>'}<br>Parents: ${parents.length ? parents.map(x => who(x)).join(' ') : `<span class="muted">${c.gen === 1 ? 'a founder' : 'not recorded'}</span>`}<br>Children: ${kids.length ? kids.map(x => who(x)).join(' ') : '<span class="muted">none</span>'}</p>
    ${bondsHtml(c)}
    <h3>Feelings</h3><div class="links">${friends.map(([o, v]) => who(o, ` <span class="muted">+${v.toFixed(2)}</span>`)).join('') || '<span class="muted">no close friends yet</span>'}</div>
    ${rivals.length ? `<div class="links" style="margin-top:6px">${rivals.map(([o, v]) => who(o, ` <span style="color:var(--bad)">${v.toFixed(2)}</span>`)).join('')}</div>` : ''}
    ${journalHtml(c)}
    <h3>Mind</h3><p class="muted">${mind ? `Plans come from the AI model (${esc((S.ai || {}).model || '')}). Goal: <b>${esc(c.ai.goal || 'free')}</b>${c.ai.think ? `. Thinking: “${esc(c.ai.think)}”` : ''}` : 'Following their own habits (scripted rules shaped by their traits).'}</p>
    <h3>Recently said</h3>${c.said.slice().reverse().map(s => `<div class="said">“${esc(s.text)}”<small>${s.to && BN.byId(s.to) ? 'to ' + esc(BN.byId(s.to).name) + ' · ' : ''}${when(s.t)}</small></div>`).join('') || '<p class="muted">Nothing yet.</p>'}
  </div>`;
  const a = p.querySelector('#ava'); if (a) { const g = a.getContext('2d'); g.fillStyle = '#1c2330'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); drawBot(g, 64, 70, 96, c, { leader: isLeader, tip: mind ? '#a78bfa' : '#ff4d4d' }); }
  const fb = p.querySelector('#followBtn'); if (fb) fb.onclick = () => { follow = !follow; if (follow && cam.z < cam.fit * 1.8) cam.z = cam.fit * 2.2; if (follow && r3) r3.followIn(); renderCit(); };
  bindActs(p); bindPlay(p);
  bindWho(p);
}

/* ---------- v5: moods, songs, wishes ---------- */
const moodFace = m => m >= 75 ? '😄' : m >= 55 ? '🙂' : m >= 35 ? '😐' : m >= 20 ? '😟' : '😢';
const MEMN = { gift: '🎁 a gift from', quarrel: '⛈️ a quarrel with', theft: '⚖️ being robbed by', wed: '❤️ marrying', birth: '🍼 the birth of', loss: '🕯️ losing', song: '🎵 writing a song', blessed: '✨ a blessing from the sky', comet: '☄️ the comet', heartbreak: '💔 heartbreak over', calling: '🧭 a new calling', scandal: '😳 a scandal', ill: '🤒 being ill', well: '💪 getting well', move: '🧳 moving to a new nation' };
function memHtml(c) { const m = (c.mem || []).slice().reverse(); if (!m.length) return ''; return '<h3>Remembers</h3>' + m.map(e => { const o = e.w ? BN.byId(e.w) : null; return '<div class="mem ' + (e.v < 0 ? 'neg' : 'pos') + '">' + (MEMN[e.k] || e.k) + (o ? ' ' + esc(o.name) : '') + ' <small>' + when(e.t) + '</small></div>'; }).join(''); }
function songLine(sg, extra) { if (!sg) return ''; const by = BN.byId(sg.by); return '<div class="song"><button class="play" data-song="' + sg.id + '" title="Play">▶</button><span><b>' + esc(sg.name) + '</b>' + (sg.hit ? ' <span class="tag allied">hit</span>' : '') + (sg.anthem ? ' <span class="tag">anthem</span>' : '') + '<br><small class="muted">by ' + esc(sg.bn) + (by && !by.alive ? ' (remembered)' : '') + ' · ' + sg.m + ' · ' + (sg.kn || 0) + ' sing it' + (sg.ns && sg.ns.length > 1 ? ' · ' + sg.ns.length + ' nations' : '') + (extra || '') + '</small><br><i class="muted">♪ ' + esc(sg.ly) + '</i></span></div>'; }
function songsOf(c) { const ids = (c.songs || []).filter(id => BN.song(id)); if (!ids.length) return ''; return '<h3>Songs ' + esc(c.name) + ' sings</h3>' + ids.map(id => songLine(BN.song(id), id === ids[0] ? ' · favourite' : '')).join(''); }
function renderSongs() { const p = $('#p-songs'), all = Object.values(BN.songs() || {}); const top = all.slice().sort((a, b) => (b.kn || 0) - (a.kn || 0) || b.t - a.t).slice(0, 25), recent = all.slice().sort((a, b) => b.t - a.t).slice(0, 8);
  p.innerHTML = '<div class="mq"><b>Songs of the valley</b><span class="muted">Musicians and music lovers compose songs from what they live through. Songs spread person to person, at festivals and with caravans, and outlive their composers. Tap ▶ to hear one (synthesised from the song itself).</span></div><div class="acts"><button id="sndBtn2" class="btn ghost sm">' + (Snd.on ? '🔊 Ambient music on' : '🔇 Ambient music off') + '</button></div><h3>Most sung</h3>' + (top.map(sg => songLine(sg)).join('') || '<div class="empty">No songs yet.</div>') + '<h3>Newest</h3>' + recent.map(sg => songLine(sg, ' · ' + when(sg.t))).join('');
  bindPlay(p); $('#sndBtn2').onclick = () => toggleSound(); }
function bindPlay(root) { root.querySelectorAll('.play[data-song]').forEach(b => b.onclick = e => { e.stopPropagation(); const sg = BN.song(+b.dataset.song); if (sg) { Snd.play(sg, 0.8); toast('♪ ' + sg.name + ' by ' + sg.bn); } }); }
function actBtns(c) { const W = (o, l) => "<button class='btn ghost sm' data-wish='" + JSON.stringify(o) + "'>" + l + '</button>'; let h = W({ k: 'gift', id: c.id }, '🎁 Gift') + W({ k: 'bless', id: c.id }, '✨ Bless') + (BN.ageOf(c) >= 8 ? W({ k: 'muse', id: c.id }, '🎵 Inspire a song') : '') + '<button class="btn ghost sm" id="followBtn2">🎥 Follow-cam</button>'; if (BN.ageOf(c) < 1 && !c.named) h += '<button class="btn ghost sm" data-name="' + c.id + '">✏️ Name this baby</button>'; return h; }
function skyHtml() { const W = (o, l) => "<button class='btn ghost sm' data-wish='" + JSON.stringify(o) + "'>" + l + '</button>'; return '<h3>Powers of the sky</h3><div class="acts">' + ['clear', 'rain', 'storm', 'snow', 'heat', 'fog'].map(w => W({ k: 'weather', w }, BN.WX[w].i + ' ' + BN.WX[w].n)).join('') + W({ k: 'stranger' }, '🧳 Send a stranger') + '</div><p class="muted" style="font-size:12px">In your sandbox a wish happens at once. In the shared live world it goes through GitHub (only the owner\'s wishes are honoured) and lands with the next tick.</p>'; }
function bindActs(root) { root.querySelectorAll('[data-wish]').forEach(b => b.onclick = e => { e.stopPropagation(); doWish(JSON.parse(b.dataset.wish)); });
  root.querySelectorAll('[data-name]').forEach(b => b.onclick = () => { const nm = prompt('A name for this baby (2-14 letters):'); if (nm) doWish({ k: 'name', id: +b.dataset.name, name: nm }); });
  const f2 = root.querySelector('#followBtn2'); if (f2) f2.onclick = () => { follow = true; if (r3) r3.followIn(); else if (cam.z < cam.fit * 1.8) cam.z = cam.fit * 2.4; toast('🎥 Following. Drag the map to stop.'); }; }
function doWish(w) {
  if (mode === 'sandbox') { const r = BN.intervene(S, w); toast(r.ok ? '✨ ' + r.text : 'That wish cannot be granted: ' + r.error); dirtyPanels = true; renderPanels(); return r; }
  const body = '\x60\x60\x60json\n' + JSON.stringify(w) + '\n\x60\x60\x60\nSent from the Bot Nation app. Only the repository owner\'s wishes are applied, at the next tick.';
  const url = 'https://github.com/Pga180/bot-nation/issues/new?title=' + encodeURIComponent('[wish] ' + w.k) + '&body=' + encodeURIComponent(body);
  $('#wishLink').href = url; $('#wishCmd').textContent = "node tick.js --publish --wish '" + JSON.stringify(w) + "'"; $('#wishBox').hidden = false; return { ok: true, queued: true, url };
}
const Snd = { ctx: null, on: !!prefs.sound, cur: null, until: 0,
  ensure() { if (!this.ctx) { const AC = self.AudioContext || self.webkitAudioContext; if (!AC) return null; this.ctx = new AC(); this.out = this.ctx.createDynamicsCompressor(); this.vol = this.ctx.createGain(); this.vol.gain.value = 0.6; this.vol.connect(this.out); this.out.connect(this.ctx.destination); } if (this.ctx.state === 'suspended') this.ctx.resume(); return this.ctx; },
  stop() { if (this.cur) { try { this.cur.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08); } catch (e) {} this.cur = null; } this.until = 0; },
  play(sg, vol, fest) {
    const ctx = this.ensure(); if (!ctx || !sg) return 0; this.stop();
    const g = ctx.createGain(); g.gain.value = vol || 0.6; g.connect(this.vol); this.cur = g;
    const SC = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 7, 9]][sg.sc] || [0, 2, 4, 5, 7, 9, 11], L = SC.length;
    const u = 60 / sg.bpm / 2, t0 = ctx.currentTime + 0.05, wave = { joy: 'triangle', work: 'square', sad: 'sine', hymn: 'sine', love: 'sine', calm: 'triangle' }[sg.m] || 'triangle';
    const fq = d => 261.63 * Math.pow(2, (sg.k + SC[d % L] + 12 * Math.floor(d / L)) / 12);
    let t = t0;
    for (let i = 0; i < sg.n.length; i++) { const d = +sg.n[i], len = +sg.r[i] * u, o = ctx.createOscillator(), e = ctx.createGain(); o.type = wave; o.frequency.value = fq(d);
      if (sg.m === 'love') { const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5; lg.gain.value = 4; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(t + len + 0.1); }
      const pk = wave === 'square' ? 0.08 : 0.22, at = sg.m === 'sad' || sg.m === 'hymn' ? 0.08 : 0.015; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(pk, t + at); e.gain.exponentialRampToValueAtTime(0.001, t + len * 0.95 + 0.05);
      o.connect(e); e.connect(g); o.start(t); o.stop(t + len + 0.1);
      if (i % 4 === 0) { const b = ctx.createOscillator(), be = ctx.createGain(); b.type = 'sine'; b.frequency.value = fq(i % 8 ? 4 : 0) / 2; be.gain.setValueAtTime(0.0001, t); be.gain.linearRampToValueAtTime(0.12, t + 0.03); be.gain.exponentialRampToValueAtTime(0.001, t + u * 3.5); b.connect(be); be.connect(g); b.start(t); b.stop(t + u * 4); }
      if (fest || sg.m === 'joy' || sg.m === 'work') { const n = ctx.createBufferSource(), buf = ctx.createBuffer(1, 2205, 44100), ch = buf.getChannelData(0); for (let k = 0; k < ch.length; k++) ch[k] = (Math.random() * 2 - 1) * (1 - k / ch.length); n.buffer = buf; const ng = ctx.createGain(); ng.gain.value = i % 2 ? 0.04 : 0.09; n.connect(ng); ng.connect(g); n.start(t); }
      t += len; }
    this.until = performance.now() + (t - ctx.currentTime) * 1000; return t - t0;
  } };
function toggleSound() { Snd.on = !Snd.on; prefs.sound = Snd.on; savePrefs(); if (Snd.on) Snd.ensure(); else Snd.stop(); $('#sndBtn').textContent = Snd.on ? '🔊' : '🔇'; const b2 = document.getElementById('sndBtn2'); if (b2) b2.textContent = Snd.on ? '🔊 Ambient music on' : '🔇 Ambient music off'; toast(Snd.on ? '🔊 Ambient music on: zoom in near musicians or a festival to hear them.' : '🔇 Sound off'); }
let ambAt = 0;
function ambient(now) {
  if (!Snd.on || !S || now - ambAt < 1000 || performance.now() < Snd.until + 3500) return; ambAt = now;
  const close = view3d && r3 ? r3.cam.dist < 30 : cam.z * T >= 24; if (!close) return;
  const r = cv.getBoundingClientRect(); let best = null, bd = 1e9;
  for (const c of BN.alive()) { const a = c.act; if (c.in || !a || !a.song || !((a.k === 'hobby' && a.h === 'music') || (a.k === 'work' && a.job === 'musician') || a.k === 'fest')) continue;
    const p = view3d && r3 ? r3.project(c.id) : [r.width / 2 + ((c.x + 0.5) * T - cam.x) * cam.z, r.height / 2 + ((c.y + 0.5) * T - cam.y) * cam.z]; if (!p || p[0] < 0 || p[1] < 0 || p[0] > r.width || p[1] > r.height) continue;
    const d = Math.hypot(p[0] - r.width / 2, p[1] - r.height / 2); if (d < bd) { bd = d; best = c; } }
  if (best) { const sg = BN.song(best.act.song); if (sg) Snd.play(sg, 0.35, best.act.k === 'fest'); }
}
const NKEY = 'botnation.alerts.v1'; let alertFeed = [], unread = 0; const seenA = new Set(JSON.parse(localStorage.getItem(NKEY) || '[]'));
function noteAlert(e, quietNow) {
  const k = e.t + ':' + e.text.slice(0, 40); if (alertFeed.some(x => x.k === k)) return; alertFeed.unshift({ k, e }); if (alertFeed.length > 80) alertFeed.pop();
  if (tab !== 'alerts') { unread++; badge(); } else dirtyPanels = true;
  if (!quietNow && prefs.notify && !seenA.has(k)) { seenA.add(k); localStorage.setItem(NKEY, JSON.stringify([...seenA].slice(-200))); notify(icon(e.type) + ' Bot Nation', e.text, k); }
}
function badge() { const b = document.querySelector('#tabs button[data-tab="alerts"]'); if (b) b.textContent = unread ? '🔔 ' + Math.min(99, unread) : '🔔 Alerts'; }
function notify(title, body, tag) { try { if (!('Notification' in self) || Notification.permission !== 'granted') return; const o = { body, tag, icon: 'icon-192.png', badge: 'icon-192.png' };
  if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(r => r.showNotification(title, o)); else new Notification(title, o); } catch (err) {} }
function renderAlerts() {
  unread = 0; badge(); const p = $('#p-alerts'); const live = mode === 'live';
  const h = BN.alerts(S, { now: Date.now(), anchor: base && live ? { t: base.t, real: base.real } : { t: S.t, real: Date.now() }, noStale: !live, since: 0 });
  const perm = 'Notification' in self ? Notification.permission : 'unsupported', on = prefs.notify && perm === 'granted';
  const evs = alertFeed.map(x => x.e); for (const e of S.events.slice().reverse()) if (e.tag && !evs.includes(e)) evs.push(e);
  p.innerHTML = '<div class="mq"><b>Alerts</b><span class="muted">What is going wrong, and the notable moments: song hits, prodigies, new nations, elections, leaders passing, rare events, rivalries and records.</span></div>'
    + '<div class="acts"><button id="notifBtn" class="btn ' + (on ? 'ghost' : '') + ' sm">' + (on ? '🔕 Turn off notifications' : '🔔 Notify me on this device') + '</button></div>'
    + (perm === 'denied' ? '<p class="muted">Notifications are blocked for this site in your browser settings.</p>' : '') + '<p class="muted" style="font-size:12px">Notifications arrive while the app is open or in the background. For alerts when it is closed, run alerts.js on a schedule.</p>'
    + '<h3>Health</h3>' + (h.wrong.length ? h.wrong.map(w => '<div class="law bad"><span>⚠️ ' + esc(w.text) + '</span></div>').join('') : '<p>✅ All good: the world is healthy.</p>')
    + '<h3>Notable moments</h3><ol class="chron">' + (evs.slice(0, 60).map(e => chronItem(e, false).outerHTML).join('') || '<div class="empty">Nothing notable yet.</div>') + '</ol>';
  $('#notifBtn').onclick = async () => { if (on) { prefs.notify = false; savePrefs(); return renderAlerts(); } if (!('Notification' in self)) return toast('This browser has no notifications.'); const r = await Notification.requestPermission(); prefs.notify = r === 'granted'; savePrefs(); if (prefs.notify) notify('🔔 Bot Nation', 'Notifications are on: song hits, prodigies, elections and trouble.', 'hello'); renderAlerts(); };
}

/* ---------- misc UI ---------- */
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4200); }
$('#speedBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; speed = +b.dataset.sp; prefs.speed = speed; savePrefs(); setModeUI(); };
$('#modeBtn').onclick = () => { if (mode === 'live') { startSandbox(); } else { startLive(); } };
$('#newBtn').onclick = () => { if (confirm('Start a brand new private world? Your current sandbox will be replaced.')) startSandbox(true); };
$('#infoBtn').onclick = () => { const ai = (S && S.ai) || {}; $('#aboutMind').textContent = ai.mode === 'model' ? `Right now the citizens' decisions and words come from an AI model (${ai.model}); the world rules still decide what actually happens.` : 'Right now the citizens follow scripted habits shaped by their traits. When the AI model is switched on, their plans and words will come from it.'; $('#about').hidden = false; };
$('#aboutClose').onclick = () => $('#about').hidden = true;
$('#sndBtn').onclick = toggleSound; $('#sndBtn').textContent = Snd.on ? '🔊' : '🔇'; $('#wishClose').onclick = () => $('#wishBox').hidden = true;
document.addEventListener('pointerdown', () => { if (Snd.on) Snd.ensure(); }, { once: true });
$('#ovBtn').onclick = () => $('#overlay').hidden = true;
document.addEventListener('visibilitychange', () => { if (document.hidden) saveSandbox(); else if (mode === 'live') lastPoll = 0; });
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe($('#mapWrap'));
document.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; if (e.key === '+' || e.key === '=') $('#zin').click(); if (e.key === '-') $('#zout').click(); if (e.key === ' ' && mode === 'sandbox') { speed = speed ? 0 : 1; setModeUI(); e.preventDefault(); } });

/* ---------- boot ---------- */
const q = new URLSearchParams(location.search);
if (q.get('tod')) fixedTime = +q.get('tod');
setView((q.get('view') || prefs.view) !== '2d');
if (q.get('mode') === 'sandbox' || (prefs.mode === 'sandbox' && q.get('mode') !== 'live')) startSandbox(q.get('new') === '1'); else startLive();
if (q.get('speed')) { speed = +q.get('speed'); setModeUI(); }
requestAnimationFrame(frame);
self.BNApp = { snd: Snd, playSong: id => Snd.play(BN.song(id)), wish: w => doWish(w), get alerts() { return alertFeed; }, get S() { return S; }, select, setTab, get r3() { return r3; }, get view3d() { return view3d; }, setView, step: n => step(n), get mode() { return mode; }, bubbles: () => bubbles.length, cam };
})();
