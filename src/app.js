/* Bot Nation browser app: renders the shared live world (or a private sandbox) on a canvas. */
(function () {
'use strict';
const BN = self.BN;
const LIVE_URLS = ['https://raw.githubusercontent.com/Pga180/bot-nation/state/world.json', 'https://api.github.com/repos/Pga180/bot-nation/contents/world.json?ref=state'];
const SB_KEY = 'botnation.sandbox.v1', PREF_KEY = 'botnation.prefs.v1';
const SB_TICK = 500;           // sandbox 1x: one tick every half second
const POLL_MS = 90000;
const T = 16;                  // world px per tile
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const prefs = Object.assign({ mode: 'live', speed: 1 }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}'));
const savePrefs = () => localStorage.setItem(PREF_KEY, JSON.stringify(prefs));

let S = null, mode = prefs.mode, speed = prefs.speed, base = null, acc = 0, busy = false;
let prev = {}, lastTickPerf = performance.now(), tickLen = BN.TICK_MS;
let bubbles = [], talkLog = [], sel = 0, follow = false, liveOk = false, lastRev = 0, lastPoll = 0;
let terrainCv = null, terrainAt = -999, terrainSeason = -1, terrainPop = -1, terrainNat = '';
const cam = { x: 0, y: 0, z: 1, fit: 1 };
let dirtyPanels = true, chronFilter = 'all', tab = 'chron';

/* ---------- hooks from the engine ---------- */
let quiet = false;
const hooks = {
  say(id, text, to) { if (quiet) return; const now = performance.now(); bubbles.push({ id, text, to, at: now }); if (bubbles.length > 40) bubbles.shift();
    talkLog.push({ t: S.t, id, to, text }); if (talkLog.length > 150) talkLog.shift(); if (chronFilter === 'talk') dirtyPanels = true; },
  ev(e) { if (quiet) return; addChron(e, true); dirtyPanels = true; if (/birth|nation|election|law|death|marriage/.test(e.type) && Math.random() < 0.5) toast(icon(e.type) + ' ' + e.text); },
};
function step(n) { for (const c of S.cits) if (c.alive) prev[c.id] = [c.x, c.y]; BN.advance(S, n || 1, hooks); lastTickPerf = performance.now(); }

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
    acc += Math.min(now - (frame.last || now), 1000) ; 
    let k = 0; while (acc >= tickLen && k < 30) { step(1); acc -= tickLen; k++; }
    if (k >= 30) acc = 0;
  }
  frame.last = now;
  draw(now);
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
    const k = Math.min(n, 120); BN.advance(S, k, hk); n -= k;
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
  const n = Math.min(away, BN.YEAR * 2);
  if (n > 20) catchUp(n, 'Catching up…', saveSandbox);
}
function saveSandbox() { if (mode !== 'sandbox' || !S || busy) return; try { localStorage.setItem(SB_KEY, JSON.stringify({ state: S, savedAt: Date.now(), speed })); } catch (e) {} }
function loadState(st) { S = st; BN.use(S); prev = {}; bubbles = []; sel = 0; follow = false; terrainAt = -999; rebuildChron(); fitCam(); dirtyPanels = true; }
function setModeUI() {
  const live = mode === 'live';
  $('#liveBox').hidden = !live; $('#speedBox').hidden = live; $('#newBtn').hidden = live;
  $('#modeBtn').textContent = live ? 'Sandbox' : 'Live world';
  $('#modeBtn').title = live ? 'Run your own private world with speed controls' : 'Watch the shared live world';
  document.querySelectorAll('#speedBox button').forEach(b => b.classList.toggle('on', +b.dataset.sp === speed));
}

/* ---------- map ---------- */
const cv = $('#map'), ctx = cv.getContext('2d');
function resize() { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); cv.dpr = d; const z0 = cam.fit; computeFit(); if (cam.z === z0 || cam.z < cam.fit * 0.9) fitCam(); }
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
function posOf(c, f) { const p = prev[c.id]; if (!p) return [c.x, c.y]; return [p[0] + (c.x - p[0]) * f, p[1] + (c.y - p[1]) * f]; }
function wrapText(g, text, maxW) { const words = text.split(' '), lines = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines.slice(0, 3); }
function draw(now) {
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
  const L = leaderSet(), al = S.cits.filter(c => c.alive);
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
  const life = mode === 'live' ? 15000 : Math.max(1800, 6000 / Math.sqrt(Math.max(1, speed)));
  bubbles = bubbles.filter(b => now - b.at < life);
  const latest = {}; for (const b of bubbles) latest[b.id] = b;
  const show = Object.values(latest).filter(b => pos[b.id]).sort((a, b) => (b.id === sel) - (a.id === sel) || b.at - a.at).slice(0, 7);
  ctx.font = '500 12px system-ui'; const placed = [];
  const r = cv.getBoundingClientRect();
  for (const b of show) {
    const [wx, wy] = pos[b.id]; let x = r.width / 2 + (wx - cam.x) * cam.z, y = r.height / 2 + (wy - cam.y) * cam.z - T * cam.z * 0.62 - 6;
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
  updateHeader();
}

/* ---------- input ---------- */
const ptrs = new Map(); let dragged = false, pinch0 = null;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); dragged = false; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z }; } });
cv.addEventListener('pointermove', e => { const p = ptrs.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 2 && pinch0) { const [a, b] = [...ptrs.values()]; const dd = Math.hypot(a.x - b.x, a.y - b.y); cam.z = Math.max(cam.fit * 0.9, Math.min(5, pinch0.z * dd / pinch0.d)); dragged = true; return; }
  if (Math.abs(p.x - p.x0) + Math.abs(p.y - p.y0) > 6) { dragged = true; follow = false; cv.classList.add('drag'); }
  if (dragged) { cam.x -= dx / cam.z; cam.y -= dy / cam.z; } });
const up = e => { const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId); cv.classList.remove('drag'); if (ptrs.size < 2) pinch0 = null; if (p && !dragged) pick(e); };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); pinch0 = null; });
cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); const mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2; const wx = cam.x + mx / cam.z, wy = cam.y + my / cam.z;
  cam.z = Math.max(cam.fit * 0.9, Math.min(5, cam.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); cam.x = wx - mx / cam.z; cam.y = wy - my / cam.z; }, { passive: false });
function pick(e) {
  const r = cv.getBoundingClientRect(); const wx = cam.x + (e.clientX - r.left - r.width / 2) / cam.z, wy = cam.y + (e.clientY - r.top - r.height / 2) / cam.z;
  let best = 0, bd = Math.max(14, 22 / cam.z);
  for (const c of S.cits) { if (!c.alive) continue; const d = Math.hypot((c.x + 0.5) * T - wx, (c.y + 0.5) * T - wy); if (d < bd) { bd = d; best = c.id; } }
  if (best) select(best, true);
}
function select(id, fromMap) { sel = id; follow = false; setTab('cit'); dirtyPanels = true; renderPanels();
  if (!fromMap) { const c = BN.byId(id); if (c && c.alive) { cam.x = (c.x + 0.5) * T; cam.y = (c.y + 0.5) * T; if (cam.z < cam.fit * 1.8) cam.z = cam.fit * 1.8; } } }
$('#zin').onclick = () => { cam.z = Math.min(5, cam.z * 1.3); };
$('#zout').onclick = () => { cam.z = Math.max(cam.fit * 0.9, cam.z / 1.3); };
$('#zfit').onclick = () => { follow = false; fitCam(); };

/* ---------- chronicle ---------- */
const ICONS = { birth: '🍼', marriage: '🏡', death: '🕯️', age: '🎓', nation: '🏛️', election: '🗳️', law: '📜', diplomacy: '🤝', crime: '⚖️', build: '🔨', trade: '⚖', misc: '✨', talk: '💬' };
const icon = t => ICONS[t] || '•';
const GROUP = { birth: 'life', marriage: 'life', death: 'life', age: 'life', nation: 'pol', election: 'pol', law: 'pol', diplomacy: 'pol', crime: 'pol', build: 'work', trade: 'work', misc: 'work' };
function when(t) { return `Year ${BN.yearOf(t)} · ${BN.SEASONS[BN.seasonOf(t)]}`; }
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
function who(c, extra) { if (!c) return ''; return `<span class="who ${c.alive ? '' : 'dead'}" data-id="${c.id}"><i class="dot" style="background:${c.col}"></i><span class="nm">${esc(c.name)}</span>${extra || ''}</span>`; }
function bindWho(root) { root.querySelectorAll('.who[data-id]').forEach(w => w.onclick = ev => { ev.stopPropagation(); select(+w.dataset.id); }); }
function renderPanels() {
  if (!S) return; dirtyPanels = false;
  if (tab === 'census') renderCensus(); else if (tab === 'nations') renderNations(); else if (tab === 'cit') renderCit(); else if (tab === 'mirror') renderMirror();
}
function updateHeader() {
  if (!S) return;
  if (updateHeader.t === S.t && updateHeader.m === mode) return; updateHeader.t = S.t; updateHeader.m = mode;
  const al = S.cits.filter(c => c.alive), nats = Object.values(S.nats).filter(n => n.alive);
  $('#when').textContent = when(S.t);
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
    <div class="stat"><b>${al.length}</b><span>alive (cap ${BN.CAP})</span></div><div class="stat"><b>${st.births}</b><span>born</span></div><div class="stat"><b>${st.deaths}</b><span>died</span></div>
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
  const p = $('#p-nations'), ns = Object.values(S.nats);
  const alive = ns.filter(n => n.alive), fallen = ns.filter(n => !n.alive);
  if (!alive.length) { p.innerHTML = '<div class="empty">No nation yet. When enough founders trust each other they will found one, usually within the first year or two.</div>'; return; }
  p.innerHTML = alive.map(n => {
    const L = BN.byId(n.leader), ms = BN.members(n);
    const blds = n.bld.map(id => S.bld[id]).filter(b => b && !b.gone);
    const ties = Object.entries(n.ties || {}).map(([id, t]) => S.nats[id] && S.nats[id].alive ? `<span class="tag ${t}">${t === 'allied' ? '🤝 allied with' : t === 'rivals' ? '⚔ rivals of' : '· neutral with'} ${esc(S.nats[id].short)}</span>` : '').join('');
    const prevLeaders = n.leaders.slice(-5).reverse().map(l => BN.byId(l.id)).filter(Boolean);
    return `<div class="nat"><div class="hd">${flag(n)}<div><b>${esc(n.name)}</b><small>${esc(n.gov)} · founded ${when(n.founded)} · ${ms.length} citizens</small></div></div>
      <p style="margin:10px 0 4px">Leader: ${L ? who(L, ' 👑') : '<span class="muted">none</span>'} <span class="muted" style="font-size:12px">· next election ${when(n.nextElection)}</span></p>
      ${ties ? '<div>' + ties + '</div>' : ''}
      <h3>Laws</h3>${n.laws.length ? n.laws.map(l => { const d = BN.LAWS[l.id]; return `<div class="law"><span><b>${esc(d.name)}</b><br><small>${esc(d.desc)}</small></span><span class="tally">${l.yes}–${l.no}</span></div>`; }).join('') : '<p class="muted">No laws yet.</p>'}
      <h3>Buildings</h3><p>${blds.length ? blds.map(b => `<span class="tag">${b.done ? '' : '🚧 '}${esc(BN.BTYPES[b.type].name)}</span>`).join('') : '<span class="muted">None yet</span>'}</p>
      <h3>Recent votes</h3>${n.votes.slice(-4).reverse().map(v => `<div class="law"><span>${v.kind === 'election' ? '🗳️' : '📜'} ${esc(v.text)}</span><small>${when(v.t)}</small></div>`).join('') || '<p class="muted">None yet.</p>'}
      <h3>Past leaders</h3><div class="links">${prevLeaders.map(c => who(c)).join('')}</div>
      <h3>Citizens</h3><div class="links">${ms.map(c => who(c, c.id === n.leader ? ' 👑' : '')).join('')}</div></div>`;
  }).join('') + (fallen.length ? `<h3>Fallen nations</h3><p class="muted">${fallen.map(n => esc(n.name)).join(', ')}</p>` : '');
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
const TASKS = { gather: c => ({ f: 'gathering food', w: 'cutting wood', s: 'quarrying stone' })[c.task.r] || 'gathering', deliver: () => 'hauling supplies', deposit: () => 'storing supplies', build: () => 'building', eat: () => 'eating', sleep: () => 'sleeping', talk: () => 'chatting', seek: () => 'looking for someone to talk to', wander: () => 'wandering', explore: () => 'exploring', idle: () => 'taking a breather', steal: () => 'eyeing someone else’s food' };
function renderCit() {
  const p = $('#p-cit'); const c = sel ? BN.byId(sel) : null;
  if (!c) { p.innerHTML = '<div class="empty">Tap a citizen on the map to see their life.</div>'; return; }
  const age = Math.floor(BN.ageOf(c)), n = c.nat ? S.nats[c.nat] : null, hh = c.hh ? S.hh[c.hh] : null, partner = c.partner ? BN.byId(c.partner) : null;
  const parents = c.p.map(id => BN.byId(id)).filter(Boolean), kids = c.kids.map(id => BN.byId(id)).filter(Boolean);
  const isLeader = n && n.alive && n.leader === c.id;
  const rel = Object.entries(c.rel).map(([id, v]) => [BN.byId(+id), v]).filter(([o]) => o && o.alive && o.id !== c.partner && !c.p.includes(o.id) && !c.kids.includes(o.id));
  const friends = rel.filter(r => r[1] > 0.15).sort((a, b) => b[1] - a[1]).slice(0, 5), rivals = rel.filter(r => r[1] < -0.05).sort((a, b) => a[1] - b[1]).slice(0, 3);
  const bar = (lab, v, col) => `<span>${lab}</span><span class="b"><i style="width:${Math.max(2, Math.min(100, v))}%;background:${col}"></i></span><span>${Math.round(v)}</span>`;
  const TRN = { coop: ['Cooperation', '#5bd08a'], amb: ['Ambition', '#ffc914'], cur: ['Curiosity', '#29b6f6'], agg: ['Aggression', '#ff6b6b'], gen: ['Generosity', '#ff7eb6'] };
  const mind = c.ai && c.ai.until >= S.t;
  const status = !c.alive ? `Died in ${when(c.died)} (${esc(c.cause || 'unknown')})` : c.task && TASKS[c.task.k] ? TASKS[c.task.k](c) : 'resting';
  p.innerHTML = `<div class="prof"><div class="hd"><canvas id="ava" width="128" height="128"></canvas><div><h2>${esc(c.name)} ${isLeader ? '👑' : ''}</h2>
    <div class="sub">${c.alive ? `Age ${age}` : 'Remembered'} · Generation ${c.gen} · ${n ? 'citizen of ' + esc(n.short) : 'no nation'}</div><div class="sub">Now: ${status}</div></div></div>
    ${c.alive ? `<button class="btn ghost follow" id="followBtn">${follow ? 'Stop following' : '📍 Follow on map'}</button>` : ''}
    <h3>Traits</h3><div class="bars">${BN.TR.map(k => bar(TRN[k][0], c.tr[k] * 100, TRN[k][1])).join('')}</div>
    ${c.alive ? `<h3>Needs</h3><div class="bars">${bar('Food', c.n.f, '#ffd166')}${bar('Energy', c.n.e, '#29b6f6')}${bar('Company', c.n.s, '#b56cf0')}</div>` : ''}
    <h3>Family</h3>
    <p>${hh ? `<b>${esc(hh.name)}</b><br>` : ''}Partner: ${partner ? who(partner) : '<span class="muted">none</span>'}<br>Parents: ${parents.length ? parents.map(x => who(x)).join(' ') : `<span class="muted">${c.gen === 1 ? 'a founder' : 'not recorded'}</span>`}<br>Children: ${kids.length ? kids.map(x => who(x)).join(' ') : '<span class="muted">none</span>'}</p>
    <h3>Friends &amp; rivals</h3><div class="links">${friends.map(([o, v]) => who(o, ` <span class="muted">+${v.toFixed(2)}</span>`)).join('') || '<span class="muted">no close friends yet</span>'}</div>
    ${rivals.length ? `<div class="links" style="margin-top:6px">${rivals.map(([o, v]) => who(o, ` <span style="color:var(--bad)">${v.toFixed(2)}</span>`)).join('')}</div>` : ''}
    ${journalHtml(c)}
    <h3>Mind</h3><p class="muted">${mind ? `Plans come from the AI model (${esc((S.ai || {}).model || '')}). Goal: <b>${esc(c.ai.goal || 'free')}</b>${c.ai.think ? `. Thinking: “${esc(c.ai.think)}”` : ''}` : 'Following their own habits (scripted rules shaped by their traits).'}</p>
    <h3>Recently said</h3>${c.said.slice().reverse().map(s => `<div class="said">“${esc(s.text)}”<small>${s.to && BN.byId(s.to) ? 'to ' + esc(BN.byId(s.to).name) + ' · ' : ''}${when(s.t)}</small></div>`).join('') || '<p class="muted">Nothing yet.</p>'}
  </div>`;
  const a = p.querySelector('#ava'); if (a) { const g = a.getContext('2d'); g.fillStyle = '#1c2330'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); drawBot(g, 64, 70, 96, c, { leader: isLeader, tip: mind ? '#a78bfa' : '#ff4d4d' }); }
  const fb = p.querySelector('#followBtn'); if (fb) fb.onclick = () => { follow = !follow; if (follow && cam.z < cam.fit * 1.8) cam.z = cam.fit * 2.2; renderCit(); };
  bindWho(p);
}

/* ---------- misc UI ---------- */
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4200); }
$('#speedBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; speed = +b.dataset.sp; prefs.speed = speed; savePrefs(); setModeUI(); };
$('#modeBtn').onclick = () => { if (mode === 'live') { startSandbox(); } else { startLive(); } };
$('#newBtn').onclick = () => { if (confirm('Start a brand new private world? Your current sandbox will be replaced.')) startSandbox(true); };
$('#infoBtn').onclick = () => { const ai = (S && S.ai) || {}; $('#aboutMind').textContent = ai.mode === 'model' ? `Right now the citizens' decisions and words come from an AI model (${ai.model}); the world rules still decide what actually happens.` : 'Right now the citizens follow scripted habits shaped by their traits. When the AI model is switched on, their plans and words will come from it.'; $('#about').hidden = false; };
$('#aboutClose').onclick = () => $('#about').hidden = true;
$('#ovBtn').onclick = () => $('#overlay').hidden = true;
document.addEventListener('visibilitychange', () => { if (document.hidden) saveSandbox(); else if (mode === 'live') lastPoll = 0; });
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe($('#mapWrap'));
document.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; if (e.key === '+' || e.key === '=') $('#zin').click(); if (e.key === '-') $('#zout').click(); if (e.key === ' ' && mode === 'sandbox') { speed = speed ? 0 : 1; setModeUI(); e.preventDefault(); } });

/* ---------- boot ---------- */
resize();
const q = new URLSearchParams(location.search);
if (q.get('mode') === 'sandbox' || (prefs.mode === 'sandbox' && q.get('mode') !== 'live')) startSandbox(q.get('new') === '1'); else startLive();
if (q.get('speed')) { speed = +q.get('speed'); setModeUI(); }
requestAnimationFrame(frame);
self.BNApp = { get S() { return S; }, select, setTab, step: n => step(n), get mode() { return mode; }, bubbles: () => bubbles.length, cam };
})();
