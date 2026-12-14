/* Bot Nation simulation engine. Pure, deterministic, seeded. Runs in Node (tick.js) and the browser.
   No Math.pow/exp/sin in world logic so every engine computes the same world from the same state.
   Time (v4): one tick = 10 sim minutes. A sim day is 144 ticks, a sim year 365 days. In the live world a sim year
   lasts one real week, so a tick is about 11.5 real seconds and a sim day about 27.6 real minutes. */
(function (root) {
'use strict';
const W = 56, H = 36, N = W * H;
const TPH = 6, DAY = 144, YDAYS = 365, YEAR = DAY * YDAYS, SEASON = YEAR / 4, OLD_YEAR = 240;
const TICK_MS = 7 * 86400000 / YEAR; // live worlds: a sim year is one real week
const WATER = 0, GRASS = 1, FIELD = 2, FOREST = 3, STONE = 4;
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
let S = null, HK = {};
function R() { let t = (S.r = (S.r + 0x6D2B79F5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
function mkRng(seed) { let s = seed >>> 0; return function () { let t = (s = (s + 0x6D2B79F5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const r3 = v => Math.round(v * 1000) / 1000;
const r2 = v => Math.round(v * 100) / 100;
const pick = a => a[Math.floor(R() * a.length)];
const idx = (x, y) => y * W + x;
const TR = ['coop', 'amb', 'cur', 'agg', 'gen'];

/* ---------- terrain ---------- */
function noiseFn(rng, cell) {
  const gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2, g = [];
  for (let i = 0; i < gw * gh; i++) g.push(rng());
  return (x, y) => { const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = g[iy * gw + ix], b = g[iy * gw + ix + 1], c = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
}
function genTerrain(seed) {
  const rng = mkRng(seed ^ 0x9e3779b9);
  const h1 = noiseFn(rng, 9), h2 = noiseFn(rng, 4), f1 = noiseFn(rng, 6), m1 = noiseFn(rng, 7), s1 = noiseFn(rng, 5);
  const ter = new Array(N), res = new Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let h = 0.62 * h1(x, y) + 0.38 * h2(x, y);
    const e = Math.min(1, Math.min(x, W - 1 - x) / 7, Math.min(y, H - 1 - y) / 6);
    h = h * (0.55 + 0.45 * e) + 0.12 * e;
    let t;
    if (h < 0.34) t = WATER;
    else if (h > 0.66 || s1(x, y) > 0.8) t = STONE;
    else if (f1(x, y) > 0.56) t = FOREST;
    else if (m1(x, y) > 0.55) t = FIELD;
    else t = GRASS;
    ter[idx(x, y)] = t;
  }
  // keep the middle livable
  const cx = W >> 1, cy = H >> 1;
  for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 4; x <= cx + 4; x++) { const i = idx(x, y); if (ter[i] === WATER || ter[i] === STONE) ter[i] = GRASS; }
  // guarantee enough of each resource
  const count = t => ter.filter(v => v === t).length;
  const sprinkle = (t, want, from) => { let tries = 0; while (count(t) < want && tries++ < 4000) { const i = Math.floor(rng() * N); if (ter[i] === from) ter[i] = t; } };
  sprinkle(FIELD, 140, GRASS); sprinkle(FOREST, 220, GRASS); sprinkle(STONE, 70, GRASS); sprinkle(WATER, 120, GRASS);
  for (let i = 0; i < N; i++) res[i] = ter[i] === FIELD ? 8 : ter[i] === FOREST ? 16 : ter[i] === STONE ? 25 : ter[i] === WATER ? 6 : 0;
  return { ter, res };
}

/* ---------- derived caches (rebuilt on load; never saved) ---------- */
let fishAdj = null, byId = {}, curSeed = -1, AL = [], ver = 0, alVer = -1, memo = {}, memoVer = -1;
const pathCache = new Map();
function rebuild() {
  byId = {};
  for (const c of S.cits) byId[c.id] = c;
  if (curSeed !== S.seed || !fishAdj) {
    fishAdj = new Int32Array(N).fill(-1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = idx(x, y); if (S.ter[i] === WATER) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < H && S.ter[idx(nx, ny)] === WATER) { fishAdj[i] = idx(nx, ny); break; } }
    }
    curSeed = S.seed; pathCache.clear();
  }
  ver++; gridT = -1;
}
function use(state) { if (S !== state) { S = state; migrate(); rebuild(); } else if (!byId || Object.keys(byId).length !== S.cits.length) rebuild(); }
const touch = () => { ver++; };
function alive() { if (alVer !== ver) { AL = S.cits.filter(c => c.alive); alVer = ver; } return AL; }
function members(n) { if (memoVer !== ver) { memo = {}; memoVer = ver; } let m = memo[n.id]; if (!m) { m = memo[n.id] = alive().filter(c => c.nat === n.id); } return m; }
function setNat(c, id) { if (c.nat !== id) { c.nat = id; touch(); } }
/* ---------- BFS ---------- */
const prev = new Int32Array(N), seen = new Uint32Array(N), dist = new Int16Array(N), Q = new Int32Array(N);
let stamp = 0;
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function bfs(from, pred, maxD) {
  stamp++; let h = 0, tl = 0; Q[tl++] = from; seen[from] = stamp; prev[from] = -1; dist[from] = 0;
  while (h < tl) {
    const i = Q[h++];
    if (pred(i)) { const p = []; let k = i; while (k !== from) { p.push(k); k = prev[k]; } p.reverse(); return p; }
    if (dist[i] >= maxD) continue;
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of D8) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = idx(nx, ny);
      if (seen[j] === stamp || S.ter[j] === WATER) continue; seen[j] = stamp; prev[j] = i; dist[j] = dist[i] + 1; Q[tl++] = j; }
  }
  return null;
}
/* walking routes depend only on where the water is, so they are cached (cache content never changes results) */
function route(from, to) {
  if (from === to) return [];
  const k = from * N + to; let p = pathCache.get(k);
  if (p === undefined) { p = bfs(from, i => i === to, 90); if (pathCache.size > 40000) pathCache.clear(); pathCache.set(k, p); }
  return p ? p.slice() : null;
}
/* spatial grid for "who is near me" (rebuilt at most once per tick) */
const GC = 4, GW = Math.ceil(W / GC), GH = Math.ceil(H / GC);
let grid = null, gridT = -1;
function nearby(c, r, pred) {
  if (gridT !== S.t || !grid) { grid = []; for (let i = 0; i < GW * GH; i++) grid.push([]); for (const o of alive()) grid[((o.y / GC) | 0) * GW + ((o.x / GC) | 0)].push(o); gridT = S.t; }
  const out = [], x0 = Math.max(0, ((c.x - r) / GC) | 0), x1 = Math.min(GW - 1, ((c.x + r) / GC) | 0), y0 = Math.max(0, ((c.y - r) / GC) | 0), y1 = Math.min(GH - 1, ((c.y + r) / GC) | 0);
  for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) for (const o of grid[gy * GW + gx]) if (o !== c && o.alive && Math.abs(o.x - c.x) <= r && Math.abs(o.y - c.y) <= r && (!pred || pred(o))) out.push(o);
  return out;
}

/* ---------- helpers ---------- */
const ageOf = c => (S.t - c.born) / YEAR;
const tileOf = c => idx(c.x, c.y);
const dist2 = (a, b) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; };
const season = () => Math.floor((S.t % YEAR) / SEASON);
const yearOf = t => Math.floor(t / YEAR) + 1;
const hourOf = t => (t % DAY) / TPH;
const dayOf = t => Math.floor(t / DAY);
const r4 = v => Math.round(v * 10000) / 10000;
function aff(a, b) { return a.rel[b.id] || 0; }
function addAff(a, b, d) { a.rel[b.id] = r3(clamp((a.rel[b.id] || 0) + d, -1, 1)); }
function simil(a, b) { let s = 0; for (const k of TR) s += Math.abs(a.tr[k] - b.tr[k]); return 1 - s / 5; }
function hhOf(c) { return c.hh ? S.hh[c.hh] : null; }
function natOf(c) { const n = c.nat ? S.nats[c.nat] : null; return n && n.alive ? n : null; }
function hasLaw(n, id) { return !!(n && n.laws.some(l => l.id === id)); }
function ev(type, text, ids, tag) { const e = { t: S.t, type, text, ids: ids || [] }; if (tag) e.tag = tag; S.events.push(e); if (S.events.length > 500) S.events.splice(0, S.events.length - 500); if (HK.ev) HK.ev(e); }
function invTot(c) { return c.inv.f + c.inv.w + c.inv.s; }
function centerOf(c) { const n = natOf(c); return n ? n.cap : S.camp; }
function emo(c, k) { c.emo = { k, t: S.t }; }
function natCap(n) { return (natBld(n, 'granary') ? 60 : 15) * members(n).length + 300; }
function homeB(c) { const hh = hhOf(c); const b = hh && hh.home ? S.bld[hh.home] : null; return b && b.done && !b.gone ? b : null; }
function natB(n, type) { if (!n) return null; for (const id of n.bld) { const b = S.bld[id]; if (b && b.done && !b.gone && b.type === type) return b; } return null; }
function storeBySrc(src) { if (src === 'camp') return S.camp.store; const [k, id] = src.split(':'); return k === 'hh' ? (S.hh[id] || {}).store : (S.nats[id] || {}).store; }
/* ---------- names, colors ---------- */
const FOUNDERS = ['Ada', 'Bram', 'Cyra', 'Dax', 'Elin', 'Faro', 'Gale', 'Hana', 'Ivo', 'Juno', 'Kai', 'Lio', 'Mira', 'Nox'];
const SY1 = ['Ka', 'Lo', 'Mi', 'Ra', 'Te', 'Vo', 'Si', 'Na', 'Jo', 'Be', 'Ze', 'Fi', 'Ul', 'Or', 'Ha', 'Ye', 'Du', 'Ki', 'Sa', 'Pe', 'Ta', 'Wren', 'Ash', 'El'];
const SY2 = ['', 'n', 'r', 'l', 's', 'v', 'th', 'm', 'd', 'k'];
const SY3 = ['a', 'o', 'in', 'el', 'ix', 'an', 'ia', 'us', 'en', 'ar', 'is', 'ee', 'on', 'yn'];
function newName() { for (let k = 0; k < 20; k++) { const n = pick(SY1) + pick(SY2) + pick(SY3); if (!S.cits.some(c => c.alive && c.name === n)) return n; } return pick(SY1) + pick(SY3) + (S.nid % 10); }
const PAL = ['#e4572e', '#29b6f6', '#ffc914', '#76b041', '#b56cf0', '#ff7eb6', '#17bebb'];
function hexToRgb(h) { return [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)); }
function mixCol(a, b) { const A = hexToRgb(a), B = hexToRgb(b); return '#' + A.map((v, i) => clamp(Math.round((v + B[i]) / 2 + (R() - 0.5) * 50), 30, 240).toString(16).padStart(2, '0')).join(''); }

/* ---------- creation ---------- */
function newCit(o) {
  const c = { id: S.nid++, name: o.name, col: o.col, tr: o.tr, n: { e: r2(70 + R() * 30), f: r2(65 + R() * 35), s: r2(60 + R() * 40) }, born: o.born, gen: o.gen, p: o.p || [],
    partner: 0, hh: 0, nat: o.nat || 0, x: o.x, y: o.y, path: [], act: null, in: 0, inv: { f: 0, w: 0, s: 0 }, rel: {}, kids: [], said: [], alive: true, died: 0, cause: '', hungry: 0, talks: 0, ai: null,
    job: '', wt: -1, jr: [], sk: { f: 0, w: 0, s: 0, b: 0 }, edu: 0, mentor: 0, tok: 0, mood: 60, mem: [], ill: 0, songs: [], mus: o.mus !== undefined ? o.mus : r3(R() * 0.8), call: '', prod: '' };
  S.cits.push(c); byId[c.id] = c; touch(); return c;
}
function create(seed, realAt) {
  seed = seed >>> 0;
  const { ter, res } = genTerrain(seed);
  S = { v: 4, songs: {}, sid: 1, wx: { k: 'clear', d: 0 }, fx: {}, rec: { pop: 7 }, wishes: [], bonds: {}, seed, r: (seed ^ 0x5bd1e995) >>> 0, t: 0, realAt: realAt || 0, ter, res, cits: [], hh: {}, bld: {}, nats: {}, events: [], hist: [], nid: 1, bid: 1, hid: 1, natid: 1, carts: [], cid: 1, arch: [], tv: 0,
    camp: { x: W >> 1, y: H >> 1, store: { f: 220, w: 0, s: 0 } }, stats: { births: 0, deaths: 0, households: 0, laws: 0, elections: 0, inventions: 0, gifts: 0, lessons: 0, festivals: 0, quarrels: 0, trades: 0, caravans: 0, songs: 0, hits: 0, illnesses: 0, accidents: 0, migrations: 0, strangers: 0, rare: 0, careers: 0, wishes: 0 }, ai: { mode: 'scripted', model: '', at: 0 }, mirror: [], memorial: [] };
  for (let i = 0; i < N; i++) S.res[i] = RES0[S.ter[i]];
  fishAdj = null; curSeed = -1; byId = {}; rebuild();
  S.t = Math.round(DAY * 0.25); // the founders arrive at dawn
  const names = FOUNDERS.slice(); for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
  for (let i = 0; i < 7; i++) {
    const tr = {}; for (const k of TR) tr[k] = r3(0.1 + R() * 0.8);
    const c = newCit({ name: names[i], col: PAL[i], tr, born: -Math.round((18 + R() * 12) * YEAR), gen: 1, x: S.camp.x + Math.floor(R() * 5) - 2, y: S.camp.y + Math.floor(R() * 5) - 2 });
    c.n.f = r2(80 + R() * 20);
    c.sk = seedSkills(c); c.edu = r3(c.tr.cur * 0.3);
  }
  const cs = S.cits;
  for (const a of cs) for (const b of cs) if (a !== b) a.rel[b.id] = r3((simil(a, b) - 0.55) * 0.5 + (R() - 0.5) * 0.2);
  ev('nation', `Seven founders woke on an empty land: ${cs.map(c => c.name).join(', ')}.`, cs.map(c => c.id));
  snapshotHist();
  return S;
}
/* resource caps and regrowth per sim day: fields feed people, forests and quarries build homes */
const RES0 = [20, 0, 60, 40, 60], RESCAP = [20, 0, 60, 40, 60];

/* ---------- speech ---------- */
function natName(n) { return n ? n.name : 'the camp'; }
const CTX = {
  fish: ['Biting well tonight.', 'Shh, you will scare the fish.', 'The river is calm.'], music: ['Sing with me, {name}!', 'Do you know the harvest song?', 'One more tune!'],
  story: ['Long ago, the founders crossed these hills...', 'Gather round, I have a tale.', 'And then the river rose!'], fire: ['Warm fire tonight.', 'Pass me a log, {name}.', 'Look at those stars.'],
  games: ['Your move, {name}.', 'Ha! I win again.', 'Best of three?'], walk: ['Lovely evening for a walk.', 'Hold my hand, {name}.', 'Look how the light falls on the water.'],
  garden: ['My beans are coming up.', 'These herbs smell wonderful.'], read: ['Listen to this passage.', 'The old records say...'], pray: ['Peace be with you, {name}.', 'Let us give thanks.'],
  lunch: ['Good bread today.', 'Half the day done.', 'Sit with me, {name}.', 'How is the work going?'], work: ['Steady hands, {name}.', 'Almost done here.', 'Hand me that, would you?'],
  play: ['Tag, you are it!', 'Race you to the tree!', 'Let us build a fort!'], school: ['What did you learn today?', 'The teacher said the stars are far away.'],
};
function lineFor(a, b, ctx) {
  if (a.ai && a.ai.say && a.ai.say.length && a.ai.until >= S.t && R() < 0.7) { const s = a.ai.say[a.talks % a.ai.say.length]; return s.replace(/\{name\}/g, b.name); }
  if (ctx && CTX[ctx] && R() < 0.45) return pick(CTX[ctx]).replace(/\{name\}/g, b.name);
  const n = natOf(a), L = [], af = aff(a, b);
  const push = (w, s) => { for (let i = 0; i < w; i++) L.push(s); };
  if (a.n.f < 35) push(3, pick(['My stomach is louder than the river.', 'Anyone have spare food?', 'I could eat a whole field.', 'Hungry days, ' + b.name + '.']));
  if (a.ill) push(3, pick(['I feel terrible today.', 'This fever will not leave me.', 'Bed is the only place for me.']));
  if (a.mood < 28) push(2, pick(['Some days are heavy, ' + b.name + '.', 'I cannot shake this gloom.', 'Nothing feels right lately.']));
  if (a.mood > 82) push(1, pick(['What a life we have!', 'I feel I could dance all day.']));
  { const wl = WXL[S.wx && S.wx.k]; if (wl) push(2, pick(wl)); if (S.fx && S.fx.drought > S.t) push(2, 'When will it rain again?'); if (S.fx && S.fx.comet > S.t) push(2, 'Did you see the comet last night?'); }
  if (a.songs && a.songs.length && S.songs[a.songs[0]]) push(2, pick([`Have you heard "${S.songs[a.songs[0]].name}"?`, `I cannot get "${S.songs[a.songs[0]].name}" out of my head.`]));
  if (grudge(a, b)) push(3, pick(['I still remember what you did.', 'Do not think I have forgotten.']));
  if (a.n.e < 30) push(2, pick(['I could sleep for a season.', 'My legs are done for today.']));
  if (a.partner === b.id) push(4, pick(['Our home feels warmer lately.', 'Let us gather together today.', 'I am glad we found each other.']));
  if (a.kids.length) { const k = byId[a.kids[a.kids.length - 1]]; if (k && k.alive) push(2, pick([`${k.name} keeps asking about the stars.`, `${k.name} grows so fast.`, `Have you seen ${k.name} run?`])); }
  if (n && n.leader === a.id) push(3, pick([`${n.name} needs every hand.`, 'Being leader keeps me up at night.', 'Tell me what you need, ' + b.name + '.']));
  if (n && n.leader && n.leader !== a.id) { const L2 = byId[n.leader]; if (L2) push(2, aff(a, L2) > 0.1 ? `${L2.name} leads us well.` : `I did not vote for ${L2.name}.`); }
  if (n && n.laws.length) { const law = pick(n.laws); const def = LAWS[law.id]; push(2, def.sup(a.tr) > 0 ? `"${def.name}" was a good law.` : `I still dislike "${def.name}".`); }
  if (n) { for (const id in n.tech) { const tt = n.tech[id]; if (S.t - tt.t < YEAR && tt.by !== a.id) { push(2, tt.by ? `Did you hear? ${tt.name} invented ${TECH[id].name}!` : `We learned ${TECH[id].name} from our neighbors.`); break; } } if (n.rt && a.tr.cur > 0.5) push(1, `I keep thinking about ${TECH[n.rt].name.toLowerCase()}.`); if (n.fest && S.t < n.fest.until) push(3, pick(['What a festival!', 'Music all night!', 'Have you tried the honey bread?'])); }
  if (a.mentor && a.mentor === b.id) push(3, pick(['You taught me well.', 'Show me that trick again?']));
  if (S.bonds && S.bonds[bondKey(a, b)] === 'rivals') push(3, pick(['Oh. It is you again.', 'I have not forgotten.']));
  if (season() === 2) push(2, 'Winter is coming. Fill the stores.');
  if (season() === 3) push(2, 'Cold days. Stay close to the fire.');
  if (a.tr.cur > 0.6) push(2, pick(['I wonder what lies past the stone hills.', 'I found a new path by the water.', 'What if we tried farming the east?']));
  if (a.tr.amb > 0.65) push(2, pick(['Someday I will lead this place.', 'We should build something grand.']));
  if (n) { for (const oid in n.rel) { const o = S.nats[oid]; if (!o || !o.alive) continue; if (n.rel[oid] < -0.25) push(2, `Those people of ${o.name} are trouble.`); if (n.rel[oid] > 0.35) push(1, `Our friends in ${o.name} trade fairly.`); } }
  if (af > 0.45) push(2, pick([`Good to see you, ${b.name}!`, `You always cheer me up, ${b.name}.`, 'Walk with me a while?']));
  else if (af < -0.2) push(2, pick(['Oh. It is you.', 'Keep your hands off my wood.', 'We are not friends, ' + b.name + '.']));
  if (!L.length) push(1, pick(['Fine weather for gathering.', `How is your day, ${b.name}?`, 'The fields look good.', n ? `Long live ${n.name}!` : 'We should settle down here.']));
  return pick(L);
}
function replyFor(b, a) {
  if (b.ai && b.ai.reply && b.ai.until >= S.t) return b.ai.reply.replace(/\{name\}/g, a.name);
  const af = aff(b, a);
  if (af > 0.4) return pick(['Ha, so true!', `Always, ${a.name}.`, 'Let us work together.', 'I feel the same.']);
  if (af < -0.2) return pick(['If you say so.', 'Hmph.', 'Not now.', 'Leave me be.']);
  return pick(['Hmm, maybe.', 'Sure thing.', 'We will see.', 'True enough.']);
}
const WXL = { rain: ['What a downpour!', 'The fields will drink well.'], storm: ['Hear that thunder? Get inside!', 'This storm will flatten the beans.'], snow: ['Snow again. Keep the fire going.', 'Look, the hills are white.'], heat: ['This heat is unbearable.', 'Water, I need water.'], fog: ['I can barely see the river.'], clear: ['Not a cloud in the sky.'] };
function say(c, text, to) { c.said.push({ t: S.t, text, to: to ? to.id : 0 }); if (c.said.length > 3) c.said.shift(); if (HK.say) HK.say(c.id, text, to ? to.id : 0); }

/* ---------- laws ---------- */
const LAWS = {
  share: { name: 'Share the harvest', desc: 'Surplus food goes to the common store; anyone hungry may take from it.', sup: t => t.coop * 0.6 + t.gen * 0.6 - t.amb * 0.4 - 0.3 },
  nosteal: { name: 'No stealing', desc: 'Taking food from others is forbidden.', sup: t => t.coop * 0.5 + t.gen * 0.3 - t.agg * 0.7 + 0.05 },
  granary: { name: 'Build a granary', desc: 'Raise a granary so the common store can hold far more food.', sup: t => t.coop * 0.4 + t.amb * 0.3 - 0.15, proj: 'granary' },
  duty: { name: 'Community work days', desc: 'Citizens give more of their time to shared buildings.', sup: t => t.coop * 0.5 + t.amb * 0.4 - t.cur * 0.3 - 0.2 },
  school: { name: 'Found a school', desc: 'A school makes children curious and work smarter.', sup: t => t.cur * 0.8 - 0.25, proj: 'school' },
  elders: { name: 'Care for elders', desc: 'Elders are fed from the common store.', sup: t => t.gen * 0.7 - 0.2 },
  terms: { name: 'Term limits', desc: 'Leaders face election every 3 years instead of 5.', sup: t => (1 - t.amb) * 0.6 + t.coop * 0.2 - 0.4 },
  market: { name: 'Open market', desc: 'A market makes trade more common and warms foreign ties.', sup: t => t.amb * 0.4 + t.cur * 0.3 + t.coop * 0.2 - 0.3, proj: 'market', minPop: 10 },
  borders: { name: 'Closed borders', desc: 'No trade with other nations; outsiders are distrusted.', sup: t => t.agg * 0.6 + t.amb * 0.2 - t.coop * 0.5 - 0.1, needOthers: true },
  records: { name: 'Public records', desc: 'Deals and promises are written down, so trades and gifts build more trust.', sup: t => t.coop * 0.4 + t.cur * 0.4 - 0.25, tech: 'writing' },
  apprentice: { name: 'Apprenticeships', desc: 'Young people learn from skilled elders, so teaching happens far more often.', sup: t => t.coop * 0.4 + t.cur * 0.3 + t.gen * 0.2 - 0.3 },
  festival: { name: 'Yearly festival', desc: 'The nation holds a festival every summer and invites friendly nations.', sup: t => t.gen * 0.4 + t.coop * 0.3 + t.amb * 0.1 - 0.25 },
  monument: { name: 'Raise a monument', desc: 'A monument to the nation inspires pride in the leader.', sup: t => t.amb * 0.7 - t.gen * 0.2 - 0.25, proj: 'monument' },
};
/* building costs: wood, stone, and work hours (one builder gives roughly 1-2 work per hour) */
const BTYPES = {
  home: { name: 'Home', w: 36, s: 0, work: 70 }, hall: { name: 'Town hall', w: 75, s: 45, work: 180 }, granary: { name: 'Granary', w: 60, s: 30, work: 130 },
  school: { name: 'School', w: 60, s: 45, work: 130 }, market: { name: 'Market', w: 54, s: 30, work: 110 }, monument: { name: 'Monument', w: 30, s: 90, work: 180 },
  library: { name: 'Library', w: 75, s: 75, work: 200 }, mill: { name: 'Mill', w: 90, s: 30, work: 150 }, forge: { name: 'Forge', w: 45, s: 75, work: 130 }, shrine: { name: 'Shrine', w: 12, s: 45, work: 90 },
};
/* ---------- tech tree ---------- */
const TECH = {
  fire: { name: 'Fire', tier: 0, cost: 140, req: [], icon: '🔥', desc: 'Hearth fires: winters cost less food and sleep restores more energy.' },
  farming: { name: 'Farming', tier: 1, cost: 310, req: ['fire'], icon: '🌾', desc: 'Planted rows: fields give more food and regrow faster.' },
  pottery: { name: 'Pottery', tier: 1, cost: 290, req: ['fire'], icon: '🏺', desc: 'Jars and pots: stored food spoils far less.' },
  wheel: { name: 'The Wheel', tier: 2, cost: 460, req: ['pottery'], icon: '🛞', desc: 'Carts: citizens carry half again as much and build faster.' },
  writing: { name: 'Writing', tier: 2, cost: 500, req: ['pottery'], icon: '📜', desc: 'Records: research is 30% faster, laws come sooner, and the Public records law becomes possible.' },
  bronze: { name: 'Bronze', tier: 3, cost: 600, req: ['fire', 'wheel'], icon: '⚒️', desc: 'Bronze tools: more wood and stone per swing. Unlocks the forge.', bld: 'forge' },
  mill: { name: 'The Mill', tier: 3, cost: 600, req: ['farming', 'wheel'], icon: '⚙️', desc: 'Milling: even more food from every field. Unlocks the mill.', bld: 'mill' },
  roads: { name: 'Roads', tier: 3, cost: 550, req: ['wheel'], icon: '🛣️', desc: 'Paved paths: citizens travel faster near the capital.' },
  medicine: { name: 'Medicine', tier: 3, cost: 700, req: ['writing', 'farming'], icon: '🌿', desc: 'Healers: citizens live about 8 years longer and survive hard seasons.' },
  library: { name: 'The Library', tier: 4, cost: 820, req: ['writing', 'bronze'], icon: '📚', desc: 'A library: research and teaching are much faster. Unlocks the library.', bld: 'library' },
};
const SKN = { f: 'farming', w: 'woodcraft', s: 'stonework', b: 'building' };
function hasTech(n, id) { return !!(n && n.tech && n.tech[id]); }
function availTech(n) { return Object.keys(TECH).filter(id => !n.tech[id] && TECH[id].req.every(r => n.tech[r])); }
function carry(c) { return hasTech(natOf(c), 'wheel') ? 18 : 12; }
function natBld(n, type) { return !!natB(n, type); }
function seedSkills(c) { const a = Math.min(1, Math.max(0, ageOf(c)) / 60); return { f: r3(Math.min(0.8, 0.1 + 0.4 * a)), w: r3(Math.min(0.8, 0.08 + 0.35 * a * (0.5 + c.tr.amb))), s: r3(Math.min(0.8, 0.05 + 0.3 * a * (0.5 + c.tr.amb))), b: r3(Math.min(0.8, 0.05 + 0.35 * a * (0.5 + c.tr.coop))) }; }
function natDefaults(n) { n.tech = n.tech || {}; n.prog = n.prog || {}; n.rt = n.rt || ''; n.rc = n.rc || {}; if (n.lastFest === undefined) n.lastFest = -YEAR; if (n.fest === undefined) n.fest = null; n.trades = n.trades || 0; }
/* bring an older world up to date in place, without touching the random stream */
function migrate() {
  if ((S.v || 1) < 2) {
    S.v = 2; S.bonds = S.bonds || {}; S.mirror = S.mirror || []; S.memorial = S.memorial || [];
    for (const k of ['inventions', 'gifts', 'lessons', 'festivals', 'quarrels', 'trades']) S.stats[k] = S.stats[k] || 0;
    for (const id in S.nats) { const n = S.nats[id]; natDefaults(n); if (!n.tech.fire) n.tech.fire = { t: n.founded, by: 0, name: 'the founders' }; }
    for (const c of S.cits) { if (!c.sk) c.sk = seedSkills(c); if (c.edu === undefined) { const n = c.nat ? S.nats[c.nat] : null; const sch = !!(n && n.bld.some(b => S.bld[b] && S.bld[b].type === 'school' && S.bld[b].done)); c.edu = r3(Math.min(0.6, c.tr.cur * 0.3 + (sch ? 0.15 : 0))); } if (c.mentor === undefined) c.mentor = 0; if (!c.jr) c.jr = []; }
  }
  if (S.v < 3) {
    // v3: a sim year is now one real week. Every stored time is scaled so the year and everyone's age stay the same;
    // stores and resources move to the new units (1 food = about one person-day of meals). Plans in flight are dropped.
    const f = YEAR / OLD_YEAR, T = t => Math.round(t * f);
    S.v = 3; S.t = T(S.t); S.carts = []; S.cid = 1; S.arch = S.arch || []; S.tv = 0; S.stats.caravans = S.stats.caravans || 0;
    for (const e of S.events) e.t = T(e.t);
    for (const h of S.hist) h.t = T(h.t);
    for (const m of S.mirror || []) m.t = T(m.t);
    if (S.ai) { if (S.ai.at) S.ai.at = T(S.ai.at); }
    const FS = 100, MS = 3;
    const st = s => { s.f = r2(s.f * FS); s.w = r2(s.w * MS); s.s = r2(s.s * MS); };
    st(S.camp.store);
    for (const id in S.hh) { const h = S.hh[id]; h.at = T(h.at || 0); st(h.store); if (!h.home && h.plan && S.bld[h.plan] && S.bld[h.plan].done) { h.home = h.plan; h.plan = 0; } } // v2 never recorded finished homes
    for (const id in S.bld) { const b = S.bld[id]; b.at = T(b.at || 0); const B = BTYPES[b.type]; if (B) { b.need = { w: B.w, s: B.s }; b.have = { w: Math.min(B.w, Math.round((b.have.w || 0) * MS)), s: Math.min(B.s, Math.round((b.have.s || 0) * MS)) }; b.work = Math.min(B.work - 1, Math.round(b.work / Math.max(1, b.workNeed) * B.work)); b.workNeed = B.work; } }
    for (const id in S.nats) { const n = S.nats[id]; st(n.store); n.founded = T(n.founded); n.nextElection = T(n.nextElection); n.lastLaw = T(n.lastLaw); n.lastFest = T(n.lastFest); n.fest = null; n.tools = 0; n.jc = {};
      for (const l of n.leaders) l.t = T(l.t); for (const v of n.votes) v.t = T(v.t); for (const l of n.laws) l.t = T(l.t); for (const k in n.tech) n.tech[k].t = T(n.tech[k].t); }
    for (let i = 0; i < N; i++) { const t = S.ter[i]; S.res[i] = r2(Math.min(RESCAP[t], S.res[i] * (t === FIELD ? 6 : t === WATER ? 2.5 : 2))); }
    for (const c of S.cits) {
      c.born = T(c.born); if (c.died) c.died = T(c.died);
      for (const s of c.said || []) s.t = T(s.t); for (const j of c.jr || []) j.t = T(j.t);
      if (c.said && c.said.length > 3) c.said = c.said.slice(-3);
      if (c.ai) { c.ai.until = T(c.ai.until); c.ai.hits = 0; }
      delete c.task; c.job = ''; c.act = null; c.in = 0; c.wt = -1; c.tok = 0; c.path = []; c.hungry = 0; delete c.emo;
      if (c.alive && c.inv) { const hh = hhOf(c), s = hh ? hh.store : (natOf(c) || S.camp).store; s.f = r2(s.f + c.inv.f * FS); s.w = r2(s.w + c.inv.w * MS); s.s = r2(s.s + c.inv.s * MS); c.inv = { f: 0, w: 0, s: 0 }; }
      if (!c.alive) compactDead(c);
    }
    for (const m of S.memorial || []) { /* years are already years */ }
  }
  if (S.v < 4) {
    // v5 engine (state v4): weather, moods and memories, illness, songs and musicians, rare events. No random draws here.
    S.v = 4; S.songs = S.songs || {}; S.sid = S.sid || 1; S.wx = S.wx || { k: 'clear', d: dayOf(S.t) }; S.fx = S.fx || {}; S.wishes = S.wishes || [];
    S.rec = S.rec || { pop: Math.max(alive0().length, ...(S.hist || []).map(h => h.p)) };
    for (const k of ['songs', 'hits', 'illnesses', 'accidents', 'migrations', 'strangers', 'rare', 'careers', 'wishes']) S.stats[k] = S.stats[k] || 0;
    for (const c of S.cits) if (c.alive) { c.mood = r2(clamp(55 + (c.tr.gen + c.tr.coop - c.tr.agg) * 10, 20, 90)); c.mem = []; c.ill = 0; c.songs = []; c.mus = r3(hh01(c.id, S.seed) * 0.9); c.call = ''; c.prod = ''; }
    const rng = mkRng(S.seed ^ 0x51ab7);
    for (const id in S.nats) { const n = S.nats[id]; if (!n.alive) continue; const fl = n.leaders && n.leaders[0] ? n.leaders[0].id : n.leader; const fc = S.cits.find(c => c.id === fl) || S.cits.find(c => c.id === n.leader);
      const sg = makeSong(rng, fc ? fc.id : 0, fc ? fc.name : 'the founders', n.id, 'hymn', 'Anthem of ' + n.short, n.founded); sg.anthem = 1;
      for (const c of S.cits) if (c.alive && c.nat === n.id && rng() < 0.7) c.songs.push(sg.id); }
  }
}
function alive0() { return S.cits.filter(c => c.alive); }
const hh01 = (a, b) => ((Math.imul(a ^ Math.imul(b | 0, 0x9E3779B1), 2654435761) >>> 0) % 10007) / 10007;
function compactDead(c) { for (const k of ['mood', 'mem', 'ill', 'songs', 'call', 'mus', 'path', 'act', 'inv', 'ai', 'job', 'wt', 'tok', 'n', 'sk', 'task', 'emo', 'mentor', 'hungry', 'talks', 'in', 'legacy', 'edu']) delete c[k]; c.rel = {}; c.said = []; }
function learn(c, k, d) { if (!c.sk) return; if (c.prod === 'craft') d *= 2; c.sk[k] = r4(Math.min(1, c.sk[k] + d * (1 - c.sk[k]))); }
function discover(n, id, by) {
  const T = TECH[id]; if (!T || n.tech[id]) return;
  let inv = by && by.alive && by.nat === n.id ? by : null;
  if (!inv) { let bv = 0; for (const k in n.rc) { const c = byId[k]; if (c && c.alive && c.nat === n.id && n.rc[k] > bv) { bv = n.rc[k]; inv = c; } } }
  if (!inv) inv = byId[n.leader] || null;
  n.tech[id] = { t: S.t, by: inv ? inv.id : 0, name: inv ? inv.name : 'the people' };
  delete n.prog[id]; n.rc = {}; if (n.rt === id) n.rt = '';
  S.stats.inventions++;
  ev('tech', `${inv ? inv.name : 'The people of ' + n.short} invented ${T.name}! ${T.desc}`, inv ? [inv.id] : []);
  if (inv) say(inv, pick(['It works! It actually works!', `Everyone, come see! ${T.name}!`, 'I knew it could be done.', 'Years of trying, and finally.']), null);
  if (T.bld) { const b = planBld(T.bld, 'nat:' + n.id, n.cap.x, n.cap.y); if (b) n.bld.push(b.id); }
}
function research(n, pts0) {
  const av = availTech(n); if (!av.length) return;
  const L = byId[n.leader];
  if (L && L.ai && L.ai.until >= S.t && L.ai.invent && av.includes(L.ai.invent)) n.rt = L.ai.invent;
  if (!n.rt || n.tech[n.rt] || !av.includes(n.rt)) {
    let best = -99; for (const id of av) { const sc = -TECH[id].cost / 100 + R() * 0.9 + (L ? (id === 'medicine' || id === 'farming' ? L.tr.gen : id === 'bronze' || id === 'wheel' ? L.tr.amb : id === 'writing' || id === 'library' ? L.tr.cur : L.tr.coop) * 0.4 : 0); if (sc > best) { best = sc; n.rt = id; } }
  }
  if (pts0 === undefined) { // the daily share of everyone's curiosity, plus schools and libraries (same yearly pace as before)
    let pts = (natBld(n, 'school') ? 0.02 : 0) + (natBld(n, 'library') ? 0.04 : 0);
    for (const c of members(n)) { if (ageOf(c) < 16) continue; const p = (c.tr.cur * 0.5 + c.edu * 0.8) * 0.0026; pts += p; n.rc[c.id] = r3((n.rc[c.id] || 0) + p); }
    pts0 = pts;
  }
  const mult = (hasTech(n, 'writing') ? 1.3 : 1) * (natBld(n, 'library') ? 1.5 : 1);
  n.prog[n.rt] = r3((n.prog[n.rt] || 0) + pts0 * mult);
  for (const id in n.prog) if (n.prog[id] >= TECH[id].cost && TECH[id].req.every(r => n.tech[r])) discover(n, id);
}
function educate(n) {
  const sch = natBld(n, 'school'), lib = natBld(n, 'library'), tch = n.tday === dayOf(S.t) - 1 || n.tday === dayOf(S.t);
  for (const c of members(n)) { const a = ageOf(c); if (a >= 5 && a < 20) c.edu = r4(Math.min(1, c.edu + 0.00026 * (sch ? 1 : 0.25) * (lib ? 1.5 : 1) * (tch ? 1.4 : 1))); else if (lib && a >= 20) c.edu = r4(Math.min(1, c.edu + 0.00006)); }
}
const FESTS = ['Harvest', 'Midsummer', 'Founders', 'Lantern', 'River', 'First Light'];
function startFestival(n, why) {
  const ms = members(n); const guests = Object.keys(n.ties || {}).filter(k => n.ties[k] === 'allied' && S.nats[k] && S.nats[k].alive).map(Number);
  const fs0 = topSong(n); n.fest = { until: S.t + 3 * DAY, guests, name: pick(FESTS), song: fs0 ? fs0.id : 0 }; if (fs0) fs0.fest = (fs0.fest || 0) + 1; n.lastFest = S.t; n.store.f = r2(Math.max(0, n.store.f - ms.length * 3)); S.stats.festivals++;
  ev('festival', `${n.short} began the ${n.fest.name} Festival${guests.length ? ' with guests from ' + guests.map(g => S.nats[g].short).join(' and ') : ''}${why ? ', ' + why : ''}: three nights of music by the bonfire${fs0 ? `, featuring "${fs0.name}"` : ''}.`, n.leader ? [n.leader] : []);
}
function festivalFor(c) {
  const n = natOf(c); if (n && n.fest && S.t < n.fest.until) return n;
  if (n) for (const id in S.nats) { const o = S.nats[id]; if (o.alive && o.fest && S.t < o.fest.until && o.fest.guests.includes(n.id)) return o; }
  return null;
}

/* ---------- relationships ---------- */
const bondKey = (a, b) => a.id < b.id ? a.id + '-' + b.id : b.id + '-' + a.id;
function family(a, b) { return a.partner === b.id || a.p.includes(b.id) || b.p.includes(a.id) || (a.p.length && b.p.length && a.p.some(x => b.p.includes(x))); }
function bondCheck(a, b) {
  if (family(a, b) || ageOf(a) < 12 || ageOf(b) < 12) return;
  const k = bondKey(a, b), x = (aff(a, b) + aff(b, a)) / 2, cur = S.bonds[k];
  if (!cur && x > 0.55) { S.bonds[k] = 'friends'; ev('social', `${a.name} and ${b.name} became close friends.`, [a.id, b.id]); }
  else if (!cur && x < -0.12) { S.bonds[k] = 'rivals'; ev('social', `${a.name} and ${b.name} became rivals.`, [a.id, b.id]); }
  else if (cur === 'friends' && x < 0.25) delete S.bonds[k];
  else if (cur === 'rivals' && x > 0.05) { delete S.bonds[k]; ev('social', `${a.name} and ${b.name} are rivals no more.`, [a.id, b.id]); }
}
function teach(t, s, force, q) {
  if (ageOf(t) < 18 || ageOf(s) < 6 || !t.sk || !s.sk) return false;
  let k = 'f', d = -1; for (const qq of ['f', 'w', 's', 'b']) { const x = t.sk[qq] - s.sk[qq]; if (x > d) { d = x; k = qq; } }
  if (d < 0.08) return false;
  const tn = natOf(t), app = hasLaw(tn, 'apprentice');
  if (!force && R() > 0.16 * (app ? 2 : 1) * (t.tr.coop + 0.5) * (q || 1)) return false;
  const g = d * (force ? 0.06 : 0.03) * (natBld(tn, 'library') ? 1.5 : 1) * (app ? 1.3 : 1);
  s.sk[k] = r4(Math.min(1, s.sk[k] + g)); s.edu = r4(Math.min(1, s.edu + 0.004)); addAff(s, t, 0.03); addAff(t, s, 0.02); S.stats.lessons++; emo(t, 'book'); emo(s, 'book');
  if (!s.mentor && ageOf(s) < 28 && !s.p.includes(t.id) && (force || R() < 0.3)) { s.mentor = t.id; ev('teach', `${s.name} became ${t.name}'s apprentice in ${SKN[k]}.`, [s.id, t.id]); say(t, pick([`Watch closely, ${s.name}.`, 'Hold it like this.', 'Slow hands make good work.']), s); }
  else if (R() < 0.03) ev('teach', `${t.name} taught ${s.name} some ${SKN[k]}.`, [t.id, s.id]);
  return true;
}
function gift(a, b, rec) {
  let what = '';
  if (a.tok > 0) { a.tok--; what = pick(['a carved wooden bird', 'a little carved boat', 'a carved comb', 'a whistle they carved']); }
  else if (a.inv.f >= 2) { a.inv.f -= 2; b.inv.f += 2; what = 'some food'; } else if (a.inv.w >= 2) { a.inv.w -= 2; b.inv.w += 2; what = 'a bundle of wood'; } else if (a.inv.s >= 1) { a.inv.s -= 1; b.inv.s += 1; what = 'a polished stone'; } else what = pick(['a song', 'a woven bracelet', 'wildflowers', 'a honey cake']);
  addAff(b, a, 0.08 * rec + 0.03); addAff(a, b, 0.03); remember(b, 'gift', 8, a.id); S.stats.gifts++; emo(a, 'gift'); emo(b, 'gift');
  return what;
}
/* what happens when two people meet. q scales the chance of the bigger moments: 1 for a purposeful visit, lower for a chat in passing */
function interact(a, b, why, q) {
  q = q === undefined ? 1 : q;
  const na = natOf(a), nb = natOf(b), af = aff(a, b), bond = S.bonds[bondKey(a, b)];
  const closed = na && nb && na !== nb && (hasLaw(na, 'borders') || hasLaw(nb, 'borders'));
  const rec = hasLaw(na, 'records') || hasLaw(nb, 'records') ? 1.5 : 1;
  const market = na && natBld(na, 'market');
  if ((why === 'reconcile' && af < 0.3) || ((bond === 'rivals' || af < -0.15) && (a.tr.gen + a.tr.coop) / 2 > 0.5 && R() < 0.12 * q)) {
    forgive(a, b); forgive(b, a); addAff(a, b, 0.22); addAff(b, a, 0.18); say(a, pick([`I'm sorry about before, ${b.name}.`, 'Can we put that behind us?', 'I was wrong. Friends again?']), b);
    emo(a, 'hug'); emo(b, 'hug'); ev('social', `${a.name} and ${b.name} made up after their quarrel.`, [a.id, b.id]);
  } else if (why !== 'gift' && why !== 'walk' && af < 0.35 && Math.max(a.tr.agg, b.tr.agg) > 0.4 && R() < ((Math.max(a.tr.agg, b.tr.agg) - 0.3) * 0.22 + (af < 0 ? 0.06 : 0) + (bond === 'rivals' ? 0.1 : 0)) * q * (a.mood < 30 ? 1.5 : 1)) {
    addAff(a, b, -0.2); addAff(b, a, -0.18); remember(a, 'quarrel', -8, b.id); remember(b, 'quarrel', -8, a.id); S.stats.quarrels++; emo(a, 'storm'); emo(b, 'storm');
    const n = na || nb; const topic = why === 'games' ? 'the rules of the game' : pick(['the harvest', 'who works hardest', 'the forest', 'the river', n && n.laws.length ? `"${LAWS[pick(n.laws).id].name}"` : 'the old days', n && n.leader ? 'the leader' : 'the camp']);
    say(a, pick(['That is not fair!', 'You never listen.', 'I am done talking.']), b);
    if (R() < 0.5) ev('social', `${a.name} and ${b.name} argued about ${topic}.`, [a.id, b.id]);
  }
  if (why === 'gift' || (af > 0.3 && a.tr.gen > 0.5 && R() < 0.1 * a.tr.gen * q)) { const w = gift(a, b, rec); if (why === 'gift' || R() < 0.1) ev('gift', `${a.name} gave ${b.name} ${w}.`, [a.id, b.id]); }
  if (why === 'learn') teach(b, a, true); else if (!teach(a, b, why === 'teach', q)) teach(b, a, false, q);
  if (!closed && (why === 'trade' || q >= 0.5 || R() < q)) {
    const swap = (x, y, g, h, k) => { x.inv[g] -= k; y.inv[g] += k; y.inv[h] -= k; x.inv[h] += k; addAff(x, y, 0.04 * rec); addAff(y, x, 0.04 * rec); S.stats.trades++; emo(x, 'coin'); emo(y, 'coin'); tradeEv(x, y, market, g, h); };
    if (a.inv.w >= 2 && b.inv.f >= 2 && a.n.f < b.n.f) swap(a, b, 'w', 'f', 2);
    else if (b.inv.w >= 2 && a.inv.f >= 2 && b.n.f < a.n.f) swap(b, a, 'w', 'f', 2);
    else if (a.inv.s >= 1 && b.inv.f >= 2 && (why === 'trade' || a.n.f < 60)) swap(a, b, 's', 'f', 1);
    else if (why === 'trade' && a.inv.f >= 2 && b.inv.w >= 2) swap(a, b, 'f', 'w', 2);
    else if (why === 'trade') { addAff(a, b, 0.03); addAff(b, a, 0.03); emo(a, 'coin'); emo(b, 'coin'); S.stats.trades++; tradeEv(a, b, market, 'w', 'f'); }
  }
  bondCheck(a, b);
}
/* a conversation: both stop for half an hour and face each other */
function chat(a, b, why, q, ctx) {
  const until = S.t + 3;
  a.wait = until; a.face = b.id;
  if (!(b.act && b.act.k === 'sleep') && !b.in) { b.wait = until; b.face = a.id; }
  a.n.s = Math.min(100, a.n.s + 18); b.n.s = Math.min(100, b.n.s + 14);
  const na = natOf(a), nb = natOf(b);
  let d = 0.08 * (simil(a, b) - 0.5) * 2 + 0.045 * (a.tr.coop + b.tr.coop) / 2 - 0.05 * Math.max(a.tr.agg, b.tr.agg) * R() + 0.015;
  if (na && nb && na === nb) d += 0.02;
  if (na && nb && na !== nb) { const rl = na.rel[nb.id] || 0; d += rl < -0.25 ? -0.05 : rl > 0.35 ? 0.02 : 0; if (hasLaw(na, 'borders')) d -= 0.03; }
  if (a.ai && a.ai.talk === b.id) d += 0.03;
  if (grudge(a, b)) d -= 0.03;
  d *= q >= 1 ? 1 : 0.35;
  addAff(a, b, d); addAff(b, a, d * 0.9);
  a.talks++; b.talks++;
  emo(a, a.partner === b.id ? 'heart' : 'talk'); emo(b, b.partner === a.id ? 'heart' : 'talk');
  say(a, lineFor(a, b, ctx), b);
  say(b, replyFor(b, a), a);
  interact(a, b, why || '', q === undefined ? 1 : q);
  tryPair(a, b);
}
const GOODS = { f: 'food', w: 'wood', s: 'stone' };
function tradeEv(a, b, market, g, h) {
  const na = natOf(a), nb = natOf(b), G = GOODS[g || 'w'], Hh = GOODS[h || 'f'];
  if (na && nb && na !== nb) { na.rel[nb.id] = r3(clamp((na.rel[nb.id] || 0) + (market ? 0.006 : 0.003), -1, 1)); nb.rel[na.id] = r3(clamp((nb.rel[na.id] || 0) + (market ? 0.006 : 0.003), -1, 1)); if (R() < 0.06) ev('trade', `${a.name} of ${na.short} traded ${G} for ${Hh} with ${b.name} of ${nb.short}.`, [a.id, b.id]); }
  else if (R() < 0.01) ev('trade', `${a.name} traded ${G} for ${Hh} with ${b.name}.`, [a.id, b.id]);
}
function tryPair(a, b) {
  const aa = ageOf(a), ab = ageOf(b);
  if (aa < 17 || ab < 17 || aa > 50 || ab > 50 || a.partner || b.partner) return;
  if (a.p.length && b.p.length && a.p.some(x => b.p.includes(x))) return; // siblings
  if (a.p.includes(b.id) || b.p.includes(a.id)) return;
  const want = (a.ai && a.ai.pair === b.id ? 0.18 : 0) + (b.ai && b.ai.pair === a.id ? 0.18 : 0);
  if (aff(a, b) + want < 0.42 || aff(b, a) + want < 0.42) return;
  const hh = { id: S.hid++, name: 'House of ' + a.name, members: [a.id, b.id], kids: [], home: 0, store: { f: 0, w: 0, s: 0 }, col: mixCol(a.col, b.col), at: S.t };
  // bring along old stores
  for (const c of [a, b]) { const old = hhOf(c); if (old) { old.members = old.members.filter(m => m !== c.id); } }
  S.hh[hh.id] = hh; a.hh = b.hh = hh.id; a.partner = b.id; b.partner = a.id; S.stats.households++;
  if (!b.nat && a.nat) setNat(b, a.nat); else if (!a.nat && b.nat) setNat(a, b.nat);
  remember(a, 'wed', 14, b.id); remember(b, 'wed', 14, a.id); emo(a, 'heart'); emo(b, 'heart'); ev('marriage', `${a.name} and ${b.name} married and founded the ${hh.name}.`, [a.id, b.id]);
}


/* ---------- buildings ---------- */
function freeSite(cx, cy, pref) {
  const occ = {}; for (const id in S.bld) { const b = S.bld[id]; if (!b.gone) occ[idx(b.x, b.y)] = 1; }
  for (const id in S.nats) { const n = S.nats[id]; if (n.alive) occ[idx(n.cap.x, n.cap.y)] = 1; }
  const near = i => { const x = i % W, y = (i / W) | 0; for (const [dx, dy] of D8) { const j = idx(clamp(x + dx, 0, W - 1), clamp(y + dy, 0, H - 1)); if (occ[j]) return true; } return false; };
  const okT = i => (S.ter[i] === GRASS || (pref !== 'strict' && S.ter[i] === FIELD)) && !occ[i];
  let p = bfs(idx(cx, cy), i => okT(i) && S.ter[i] === GRASS && !near(i), 14) || bfs(idx(cx, cy), i => okT(i) && S.ter[i] === GRASS, 20) || bfs(idx(cx, cy), i => okT(i) && !near(i), 22) || bfs(idx(cx, cy), okT, 26);
  if (!p) return null; const i = p.length ? p[p.length - 1] : idx(cx, cy); return { x: i % W, y: (i / W) | 0 };
}
function planBld(type, owner, cx, cy) {
  const s = freeSite(cx, cy); if (!s) return null; const T = BTYPES[type];
  const b = { id: S.bid++, type, owner, x: s.x, y: s.y, need: { w: T.w, s: T.s }, have: { w: 0, s: 0 }, work: 0, workNeed: T.work, done: false, at: S.t };
  S.bld[b.id] = b; return b;
}
function finishBld(b) {
  b.done = true; b.at = S.t;
  if (b.type === 'home') { const hh = S.hh[b.owner.split(':')[1]]; if (hh) { hh.home = b.id; hh.plan = 0; } touch(); ev('build', `${hh ? hh.name : 'A family'} finished building a home.`, hh ? hh.members.slice() : []); }
  else { const n = S.nats[b.owner.split(':')[1]]; ev('build', `${n ? n.name : 'The people'} completed the ${BTYPES[b.type].name.toLowerCase()}.`, n && n.leader ? [n.leader] : []); }
}

/* ---------- the daily round ---------- */
const JOBS = ['farmer', 'fisher', 'woodcutter', 'mason', 'builder', 'smith', 'miller', 'teacher', 'scholar', 'keeper', 'trader', 'leader', 'musician'];
const HOBBIES = ['fish', 'story', 'music', 'garden', 'carve', 'read', 'games', 'walk', 'pray', 'teach', 'fire'];
const tk = h => Math.ceil(h * TPH);
const ticksUntil = h => { const w = tk(h) % DAY, m = S.t % DAY; return ((w - m + DAY) % DAY) || DAY; };
const jit = (c, k) => ((Math.imul(c.id + k * 7919, 2654435761) >>> 0) % 1000) / 1000;
function sched(c, age) {
  const late = festivalFor(c) ? 1.5 : 0;
  if (age < 5) return { wake: 7, bed: 19.5 };
  if (age < 13) return { wake: 6.5 + jit(c, 1) * 0.5, bed: 20.5 + late * 0.5 };
  if (age < 16) return { wake: 6.5 + jit(c, 1) * 0.5, bed: 21 + jit(c, 2) * 0.5 + late };
  if (age >= 65) return { wake: 5 + jit(c, 1), bed: 20.5 + jit(c, 2) + late * 0.5 };
  return { wake: 5.5 + jit(c, 1), bed: Math.min(23.8, 21 + jit(c, 2) * 1.6 + late) };
}
const isNight = (c, s) => { const m = S.t % DAY; return m >= tk(s.bed) || m < tk(s.wake); };
function stepTo(c) { const i = c.path.shift(); c.x = i % W; c.y = (i / W) | 0; }
function walk(c) {
  stepTo(c); if (c.path.length) stepTo(c);
  const n = natOf(c); if (c.path.length && n && hasTech(n, 'roads')) { const dx = c.x - n.cap.x, dy = c.y - n.cap.y; if (dx * dx + dy * dy < 196) stepTo(c); }
}
function go(c, ti, act) { const p = route(tileOf(c), ti); if (p === null) return false; c.path = p; act.until = 0; c.act = act; if (p.length) c.in = 0; return true; }
function here(c, act) { c.path = []; act.until = 0; c.act = act; return true; }
function near(x, y, r) { // a walkable tile near (x, y), chosen at random
  for (let k = 0; k < 8; k++) { const nx = clamp(x + Math.floor(R() * (2 * r + 1)) - r, 0, W - 1), ny = clamp(y + Math.floor(R() * (2 * r + 1)) - r, 0, H - 1); if (S.ter[idx(nx, ny)] !== WATER) return idx(nx, ny); }
  return idx(x, y);
}
/* where a citizen's household keeps its things: the home if there is one, otherwise the town fire */
function storeLoc(c) {
  const hh = hhOf(c), hb = homeB(c), n = natOf(c);
  if (hh) { const p = hb || centerOf(c); return { src: 'hh:' + hh.id, store: hh.store, ti: idx(p.x, p.y), inb: hb ? hb.id : 0 }; }
  if (n) { const b = natB(n, 'granary') || natB(n, 'hall') || n.cap; return { src: 'nat:' + n.id, store: n.store, ti: idx(b.x, b.y), inb: b.id && b.type ? b.id : 0 }; }
  return { src: 'camp', store: S.camp.store, ti: idx(S.camp.x, S.camp.y), inb: 0 };
}
function natStoreLoc(n) { const b = natB(n, 'granary') || natB(n, 'hall'); const p = b || n.cap; return { src: 'nat:' + n.id, store: n.store, ti: idx(p.x, p.y), inb: b ? b.id : 0 }; }

function stepCit(c, age) {
  if ((S.t + c.id) % TPH === 0) { hourly(c, age); if (!c.alive) return; }
  if (c.wait) { if (S.t < c.wait) return; c.wait = 0; c.face = 0; }
  const a = c.act;
  if (a && a.k === 'seek') return seekStep(c, a);
  if (c.path.length) { walk(c); return; }
  if (a) {
    if (!a.until) { startAct(c, a, age); if (c.act !== a || c.wait > S.t) return; }
    if (c.act === a && S.t < a.until) { if ((S.t - a.s0) % TPH === 0 && S.t > a.s0) actHour(c, a, age); return; }
    if (c.act === a) finishAct(c, a);
  }
  plan(c, age);
  const b = c.act; if (b && b.k !== 'seek' && !c.path.length && !b.until) startAct(c, b, age);
}
function hourly(c, age) {
  const a = c.act, asleep = !!(a && a.k === 'sleep' && a.until && !c.path.length), child = age < 14, cn = natOf(c), winter = season() === 3;
  c.n.f = r2(Math.max(0, c.n.f - (asleep ? 1.4 : 4) * (child ? 0.75 : 1) * (winter ? (hasTech(cn, 'fire') ? 1.05 : 1.15) : 1)));
  if (asleep) c.n.e = r2(Math.min(100, c.n.e + (c.in ? 11 : 7) + (hasTech(cn, 'fire') ? 1 : 0)));
  else c.n.e = r2(Math.max(0, c.n.e - (a && a.k === 'work' ? 5.2 : 4.2)));
  c.n.s = r2(Math.max(0, c.n.s - (asleep ? 0.3 : 1.8)));
  c.hungry = c.n.f <= 0 ? c.hungry + 1 : 0;
  if (c.n.f < 25 && c.inv.f >= 0.5 && !asleep) eatFrom(c, 'inv', age);
  if (child && c.n.f < 30) feedChild(c);
  if (age >= 60 && c.n.f < 30 && hasLaw(cn, 'elders') && cn.store.f >= 0.5) eatFrom(c, 'nat:' + cn.id, age);
  if (c.emo && S.t - c.emo.t > TPH * 2) delete c.emo;
  if (((S.t / TPH) | 0) % 24 === c.id % 24) lifeChecks(c, age);
}
function eatFrom(c, src, age) {
  const s = src === 'inv' ? c.inv : storeBySrc(src); if (!s || s.f <= 0) return false;
  const gain = Math.min(45, 100 - c.n.f); if (gain <= 0) return true;
  const use = gain / 80 * (age < 14 ? 0.7 : 1), take = Math.min(use, s.f);
  c.n.f = r2(Math.min(100, c.n.f + gain * take / use)); s.f = r2(s.f - take); return true;
}
/* a meal: at home if there is one, at the town fire otherwise, or from the common store when the law (or real hunger) allows */
function tryEat(c, age) {
  const hh = hhOf(c), hb = homeB(c), n = natOf(c);
  if (hh && hh.store.f >= 0.3) { const p = hb || centerOf(c); return go(c, hb ? idx(p.x, p.y) : near(p.x, p.y, 2), { k: 'eat', d: 3, src: 'hh:' + hh.id, inb: hb ? hb.id : 0 }); }
  if (c.inv.f >= 0.5) return here(c, { k: 'eat', d: 2, src: 'inv' });
  if (n && n.store.f >= 0.3 && (hasLaw(n, 'share') || (age >= 60 && hasLaw(n, 'elders')) || age < 16 || c.n.f < 15)) { const l = natStoreLoc(n); return go(c, l.ti, { k: 'eat', d: 3, src: l.src, inb: l.inb }); }
  if (S.camp.store.f >= 0.3 && (!n || c.n.f < 15)) return go(c, near(S.camp.x, S.camp.y, 2), { k: 'eat', d: 3, src: 'camp' });
  if (c.n.f < 20 && age >= 16 && c.tr.agg > 0.55 && !hasLaw(n, 'nosteal') && R() < c.tr.agg * 0.2) {
    const v = nearby(c, 6, o => o.inv.f >= 1)[0];
    if (v) { const take = Math.min(2, v.inv.f); v.inv.f = r2(v.inv.f - take); c.inv.f = r2(c.inv.f + take); addAff(v, c, -0.35); addAff(c, v, -0.05); emo(v, 'storm');
      remember(v, 'theft', -12, c.id); ev('crime', `${c.name} took food from ${v.name}.`, [c.id, v.id]); bondCheck(c, v); say(v, pick(['Hey! That was mine!', 'Thief!', 'Give that back!']), c); return here(c, { k: 'eat', d: 2, src: 'inv' }); }
  }
  return false;
}
const meal = (c, bit) => { const d = dayOf(S.t); if (c.md !== d) { c.md = d; c.mm = 0; } if (c.mm & bit) return false; c.mm |= bit; return true; };
function goSleep(c, s, nap) {
  const hb = homeB(c) || (c.p.length && ageOf(c) < 18 ? homeB(byId[c.p[0]] || c) : null);
  const act = { k: 'sleep', d: nap ? 2 * TPH : 0, wk: nap ? undefined : s.wake };
  if (hb && go(c, idx(hb.x, hb.y), Object.assign(act, { inb: hb.id }))) return true;
  const n = natOf(c), hall = natB(n, 'hall');
  if (hall && go(c, idx(hall.x, hall.y), Object.assign(act, { inb: hall.id }))) return true;
  const p = centerOf(c); act.inb = 0; if (go(c, near(p.x, p.y, 2), act)) return true;
  return here(c, act);
}
function plan(c, age) {
  const s = sched(c, age), n = natOf(c), h = hourOf(S.t);
  if (c.n.f < 18 && tryEat(c, age)) return;
  if (isNight(c, s)) return goSleep(c, s);
  if (c.n.e < 8) return goSleep(c, s, true);
  if (h < s.wake + 2 && c.n.f < 85 && meal(c, 1) && tryEat(c, age)) {
    const hh = hhOf(c); if (age >= 16 && hh && hh.store.f >= 2 && c.inv.f < 0.5) { hh.store.f = r2(hh.store.f - 0.5); c.inv.f = r2(c.inv.f + 0.5); } // a packed lunch
    return;
  }
  if (h >= 17.5 && h < 20.5 && c.n.f < 85 && meal(c, 4) && tryEat(c, age)) return;
  if (c.ill && S.t < c.ill.until) { const hb = homeB(c) || (c.p.length ? homeB(byId[c.p[0]] || c) : null); emo(c, 'ill');
    if (hb) return go(c, idx(hb.x, hb.y), { k: 'sleep', d: 2 * TPH, inb: hb.id, sick: 1 }); const p = centerOf(c); return go(c, near(p.x, p.y, 1), { k: 'idle', d: 6, sick: 1 }) || here(c, { k: 'idle', d: 6 }); }
  if (age < 5) return toddler(c, h, s);
  if (age < 16) return childDay(c, h, s, age, n);
  return adultDay(c, h, s, age, n);
}
function toddler(c, h, s) {
  const hb = homeB(c) || homeB(byId[c.p[0]] || c) || homeB(byId[c.p[1]] || c);
  if (h >= 13 && h < 15 && hb && R() < 0.6) return go(c, idx(hb.x, hb.y), { k: 'sleep', d: 2 * TPH, inb: hb.id });
  const p = hb || byId[c.p[0]] || centerOf(c);
  return go(c, near(p.x, p.y, 1), { k: 'play', d: 6 + Math.floor(R() * 6) }) || here(c, { k: 'play', d: 6 });
}
function childDay(c, h, s, age, n) {
  const sch = natB(n, 'school');
  if (age >= 6 && sch && h >= 8 && h < 13) return go(c, idx(sch.x, sch.y), { k: 'school', d: ticksUntil(13), inb: sch.id }) || play(c);
  if (h >= 12 && h < 14 && c.n.f < 80 && meal(c, 2) && tryEat(c, age)) return;
  if (age >= 12 && h >= 9 && h < 16 && R() < 0.35) { const par = byId[c.p[0]]; const j = par && par.alive && ['farmer', 'fisher', 'woodcutter', 'mason'].includes(par.job) ? par.job : 'farmer'; if (gather(c, j, Math.min(16, h + 2))) return; }
  return play(c, h, s);
}
function play(c, h, s) {
  const hb = homeB(c) || homeB(byId[c.p[0]] || c), n = natOf(c);
  const p = R() < 0.5 && hb ? hb : n ? n.cap : S.camp;
  const d = Math.min(s ? ticksUntil(s.bed) : 12, 6 + Math.floor(R() * 9));
  return go(c, near(p.x, p.y, 2), { k: 'play', d }) || here(c, { k: 'play', d });
}
function adultDay(c, h, s, age, n) {
  const day = dayOf(S.t);
  if (c.jd !== day) { c.jd = day; chooseJob(c, age, n); }
  const end = age >= 65 ? 12 : 17;
  if (h >= 12 && h < 13) return lunch(c, age);
  if ((h >= 8 && h < 12) || (h >= 13 && h < end)) { if (S.wx.k === 'storm' && OUT[c.job] && R() < 0.6) { const hb = homeB(c) || natB(n, 'hall'); if (hb && go(c, idx(hb.x, hb.y), { k: 'idle', d: 6, inb: hb.id })) return; } if (work(c, age, n, h < 12 ? 12 : end)) return; }
  if (h >= end || h >= 17) return evening(c, h, s, age, n);
  // early morning: chores near home
  const hb = homeB(c), p = hb || centerOf(c);
  return go(c, near(p.x, p.y, 1), { k: 'idle', d: Math.min(ticksUntil(8), 6) }) || here(c, { k: 'idle', d: 3 });
}
function lunch(c, age) {
  if (c.n.f < 75 && meal(c, 2)) {
    if (c.inv.f >= 0.3) return here(c, { k: 'eat', d: 3, src: 'inv', ctx: 'lunch' });
    const hb = homeB(c), hh = hhOf(c);
    if (hb && hh && hh.store.f >= 0.3 && dist2(c, hb) < 100) return go(c, idx(hb.x, hb.y), { k: 'eat', d: 3, src: 'hh:' + hh.id, inb: hb.id });
  }
  return here(c, { k: 'idle', d: Math.min(ticksUntil(13), 6), ctx: 'lunch' });
}
/* jobs: chosen each morning from the citizen's plan, the household's needs, open posts and their own skills */
const SPEC = [
  ['smith', 'forge', m => 1 + ((m / 25) | 0), c => c.sk.s * 0.6 + c.tr.amb * 0.4 + 0.2],
  ['miller', 'mill', m => 1 + ((m / 40) | 0), c => c.sk.f * 0.6 + c.tr.coop * 0.4 + 0.2],
  ['teacher', 'school', m => 1 + ((m / 30) | 0), c => c.edu + c.tr.coop * 0.3 + 0.1],
  ['scholar', 'library', m => 1 + ((m / 20) | 0), c => c.tr.cur * 0.6 + c.edu * 0.8],
  ['keeper', 'granary', m => 1 + ((m / 50) | 0), c => c.tr.coop * 0.5 + c.tr.gen * 0.3 + 0.2],
  ['trader', 'market', m => 1 + ((m / 20) | 0), c => c.tr.amb * 0.5 + c.tr.coop * 0.3 + 0.2],
];
function workplace(job, n) {
  if (!n) return null;
  switch (job) { case 'smith': return natB(n, 'forge'); case 'miller': return natB(n, 'mill'); case 'teacher': return natB(n, 'school'); case 'scholar': return natB(n, 'library') || natB(n, 'school') || natB(n, 'hall');
    case 'keeper': return natB(n, 'granary'); case 'trader': return natB(n, 'market'); case 'leader': return natB(n, 'hall'); }
  return null;
}
function foodJob(c) {
  const hb = homeB(c), from = hb ? idx(hb.x, hb.y) : tileOf(c);
  if (bfs(from, i => S.ter[i] === FIELD && S.res[i] >= 3, 26) || hasTech(natOf(c), 'farming')) return c.sk.f > 0.2 || R() < 0.7 ? 'farmer' : 'fisher';
  return 'fisher';
}
function chooseJob(c, age, n) {
  const g = c.ai && c.ai.until >= S.t ? c.ai.goal : '', hh = hhOf(c);
  const set = j => { if (n && n.jc) { if (c.job) n.jc[c.job] = Math.max(0, (n.jc[c.job] || 1) - 1); n.jc[j] = (n.jc[j] || 0) + 1; } c.job = j; return true; };
  const m = hh ? hh.members.length + hh.kids.length : 1, ms = n ? members(n).length : alive().length;
  if (g === 'food') return set(foodJob(c));
  if (g === 'wood') return set('woodcutter');
  if (g === 'stone') return set('mason');
  if (g === 'invent' && n) return set('scholar');
  if (g === 'trade' && natB(n, 'market')) return set('trader');
  if (g === 'teach' && natB(n, 'school')) return set('teacher');
  if (g === 'music' && musicianOk(n, c)) return set('musician');
  if (hh && hh.store.f < (season() >= 2 ? 25 : 12) * m) return set(foodJob(c));
  if (hh && !hh.home) {
    if (!hh.plan && hh.store.w >= BTYPES.home.w) { const cc = centerOf(c); const b = planBld('home', 'hh:' + hh.id, cc.x, cc.y); if (b) { hh.plan = b.id; hh.store.w = r2(hh.store.w - b.need.w); b.have.w = b.need.w; } }
    if (hh.plan && S.bld[hh.plan] && !S.bld[hh.plan].done) { c.bid = hh.plan; return set('builder'); }
    if (hh.members.length === 2 && hh.store.w < BTYPES.home.w) return set('woodcutter');
  }
  if (g === 'build' && n) { const pr = n.bld.map(i => S.bld[i]).find(b => b && !b.done && !b.gone); if (pr) { c.bid = pr.id; return set('builder'); } }
  if (SPEC.some(x => x[0] === c.job) && workplace(c.job, n) && R() < 0.92) return true;
  if (c.job === 'musician' && musicianOk(n, c, true) && R() < 0.9) return true;
  if (c.call && R() < 0.75 && callOk(c, n)) return set(GPRED[c.call] && c.call === 'farmer' ? foodJob(c) : c.call);
  if (musicianOk(n, c) && c.mus > 0.55 + R() * 0.4 && R() < 0.35) return set('musician');
  if (n) {
    for (const [j, type, slots, fit] of SPEC) { if (!natB(n, type)) continue; if ((n.jc[j] || 0) < slots(ms) && fit(c) > 0.55 + R() * 0.3) return set(j); }
    let pr = null; for (const i of n.bld) { const b = S.bld[i]; if (b && !b.done && !b.gone) { pr = b; break; } }
    if (!pr) for (const id in S.hh) { const h2 = S.hh[id]; const b = h2.plan ? S.bld[h2.plan] : null; if (b && !b.done && b.owner === 'hh:' + id && (byId[h2.members[0]] || {}).nat === n.id) { pr = b; break; } }
    if (pr && (n.jc.builder || 0) < 2 + ((ms / 12) | 0) && R() < 0.3 + c.tr.coop * 0.4 + (hasLaw(n, 'duty') ? 0.3 : 0)) { c.bid = pr.id; return set('builder'); }
    if (n.store.f < 6 * ms + 40 && R() < 0.6) return set(foodJob(c));
    if (n.store.w < 40 + ms * 2 && R() < 0.45) return set('woodcutter');
    if (n.store.s < 20 + ms && R() < 0.35) return set('mason');
  }
  if (c.job && R() < 0.6 && ['farmer', 'fisher', 'woodcutter', 'mason'].includes(c.job)) return true;
  const ws = [['farmer', c.sk.f + 0.35 + R() * 0.3], ['woodcutter', c.sk.w + R() * 0.3], ['mason', c.sk.s - 0.1 + R() * 0.3], ['fisher', c.sk.f * 0.5 + 0.15 + R() * 0.3]];
  ws.sort((a, b) => b[1] - a[1]); return set(ws[0][0] === 'farmer' ? foodJob(c) : ws[0][0]);
}
const GPRED = {
  farmer: i => S.ter[i] === FIELD && S.res[i] >= 2,
  fisher: i => S.ter[i] !== WATER && fishAdj[i] >= 0 && S.res[fishAdj[i]] >= 1,
  woodcutter: i => S.ter[i] === FOREST && S.res[i] >= 1,
  mason: i => S.ter[i] === STONE && S.res[i] >= 1,
};
function workTile(c, job) {
  const pred = GPRED[job]; if (!pred) return -1;
  if (c.wt >= 0 && c.wj === job && pred(c.wt)) return c.wt;
  const hb = homeB(c), from = hb ? idx(hb.x, hb.y) : tileOf(c);
  let p = bfs(from, pred, 30);
  if (!p && job === 'farmer') p = till(c, from);
  if (!p) return -1;
  c.wt = p.length ? p[p.length - 1] : from; c.wj = job; return c.wt;
}
/* with farming, a farmer can turn grassland next to the fields into a new field (one per nation per day) */
function till(c, from) {
  const n = natOf(c); if (!hasTech(n, 'farming') || n.till === dayOf(S.t)) return null;
  const used = new Set(); for (const id in S.bld) { const b = S.bld[id]; if (!b.gone) used.add(idx(b.x, b.y)); } const occ = i => used.has(i);
  const p = bfs(from, i => S.ter[i] === GRASS && !occ(i) && !(n.cap.x === i % W && n.cap.y === ((i / W) | 0)), 16); if (!p || !p.length) return null;
  const i = p[p.length - 1]; S.ter[i] = FIELD; S.res[i] = 8; S.tv = (S.tv || 0) + 1; n.till = dayOf(S.t);
  if (R() < 0.1) ev('build', `${c.name} ploughed a new field for ${n.short}.`, [c.id]);
  return p;
}
function gather(c, job, end) {
  const ti = workTile(c, job); if (ti < 0) return false;
  const ti2 = job === 'fisher' ? ti : ti;
  return go(c, ti2, { k: 'work', job, d: Math.max(1, ticksUntil(end)) });
}
function deposit(c) { const l = storeLoc(c); return go(c, l.ti, { k: 'deposit', d: 1, src: l.src, inb: l.inb }); }
function bldStore(b) {
  const [k, id] = b.owner.split(':');
  if (k === 'nat') { const n = S.nats[id]; return n ? natStoreLoc(n) : null; }
  const hh = S.hh[id]; if (!hh) return null; const m = byId[hh.members[0]]; const p = m ? centerOf(m) : S.camp; return { src: 'hh:' + id, store: hh.store, ti: idx(p.x, p.y), inb: 0 };
}
function work(c, age, n, end) {
  const d = Math.max(1, ticksUntil(end));
  if (n && n.leader === c.id && hourOf(S.t) < 12) { const hall = natB(n, 'hall'); if (hall && go(c, idx(hall.x, hall.y), { k: 'work', job: 'leader', d, inb: hall.id })) return true; }
  if (c.job === 'builder') { const b = S.bld[c.bid]; if (b && !b.done && !b.gone) return buildWork(c, b, end); c.job = ''; c.jd = -1; chooseJob(c, age, n); if (c.job === 'builder') { const b2 = S.bld[c.bid]; if (b2 && !b2.done && !b2.gone) return buildWork(c, b2, end); c.job = 'woodcutter'; } }
  if (c.job === 'musician') { if (invTot(c) >= 2) return deposit(c); const hall = natB(n, 'hall'); const wet = S.wx.k === 'storm' || S.wx.k === 'rain';
    if (wet && hall) return go(c, idx(hall.x, hall.y), { k: 'work', job: 'musician', d, inb: hall.id, song: pickSong(c) }); const p = n ? n.cap : S.camp; return go(c, near(p.x, p.y, 2), { k: 'work', job: 'musician', d, song: pickSong(c) }); }
  if (invTot(c) >= carry(c) - 1) return deposit(c);
  if (GPRED[c.job]) { if (gather(c, c.job, end)) return true; const alt = c.job === 'farmer' ? 'fisher' : c.job === 'fisher' ? 'farmer' : 'woodcutter'; return gather(c, alt, end); }
  const b = workplace(c.job, n);
  if (b) return go(c, c.job === 'trader' ? near(b.x, b.y, 1) : idx(b.x, b.y), { k: 'work', job: c.job, d, b: b.id, inb: c.job === 'trader' ? 0 : b.id });
  c.job = foodJob(c); return gather(c, c.job, end);
}
function buildWork(c, b, end) {
  for (const g of ['w', 's']) {
    if (b.have[g] >= b.need[g]) continue;
    const need = b.need[g] - b.have[g];
    if (c.inv[g] >= Math.min(need, 3) || (c.inv[g] > 0 && invTot(c) >= carry(c) - 1)) return go(c, idx(b.x, b.y), { k: 'deliver', d: 1, b: b.id });
    const st = bldStore(b);
    if (st && st.store[g] >= 1) return go(c, st.ti, { k: 'fetch', d: 1, g, b: b.id, src: st.src, inb: st.inb });
    if (invTot(c) >= carry(c) - 1) return deposit(c);
    const ti = workTile(c, g === 'w' ? 'woodcutter' : 'mason'); if (ti < 0) return false;
    return go(c, ti, { k: 'work', job: g === 'w' ? 'woodcutter' : 'mason', d: Math.max(1, ticksUntil(end)), for: b.id, g });
  }
  return go(c, idx(b.x, b.y), { k: 'work', job: 'builder', b: b.id, d: Math.max(1, ticksUntil(end)) });
}
/* evenings: festivals, the plans the citizen made, friends, and hobbies */
function evening(c, h, s, age, n) {
  const bedIn = ticksUntil(s.bed);
  const fn = festivalFor(c);
  if (fn && R() < 0.85) return go(c, near(fn.cap.x, fn.cap.y, 3), { k: 'fest', d: Math.min(bedIn, 9 + Math.floor(R() * 6)), n: fn.id }) || false;
  const ai = c.ai && c.ai.until >= S.t ? c.ai : null, g = ai ? ai.goal : '';
  if (ai && (ai.hits || 0) < 4 && R() < 0.5) {
    let o = ai.target ? byId[ai.target] : null;
    if (g === 'learn' && !(o && o.alive)) { o = c.mentor ? byId[c.mentor] : null; if (!(o && o.alive)) { let bv = 0; for (const x of nearby(c, 20, x => ageOf(x) >= 20)) { const v = x.sk.f + x.sk.w + x.sk.s + x.sk.b; if (v > bv) { bv = v; o = x; } } } }
    if (g === 'trade' && !(o && o.alive)) { let bd = 900; for (const x of nearby(c, 25, x => ageOf(x) >= 14 && invTot(x) >= 2)) { const d = dist2(c, x) - (x.nat !== c.nat ? 200 : 0); if (d < bd) { bd = d; o = x; } } }
    if (['teach', 'learn', 'gift', 'reconcile', 'trade'].includes(g) && o && o.alive && o !== c && dist2(c, o) < 1600) { ai.hits = (ai.hits || 0) + 1; return seek(c, o, g, 1); }
    if (ai.talk && byId[ai.talk] && byId[ai.talk].alive && ai.talk !== c.id && R() < 0.6) { ai.hits = (ai.hits || 0) + 1; return seek(c, byId[ai.talk], '', 1); }
    if (g === 'explore') { ai.hits = (ai.hits || 0) + 1; return go(c, near(c.x, c.y, 12), { k: 'hobby', h: 'walk', d: Math.min(bedIn, 9) }) || false; }
  }
  if ((c.n.s < 45 && R() < 0.5) || (g === 'social' && R() < 0.4)) {
    let best = null, bs = -9; const court = age >= 17 && age <= 45 && !c.partner;
    for (const o of nearby(c, 14, o => ageOf(o) >= 5 && !o.in)) {
      const a0 = aff(c, o); let sc = (a0 > 0.7 ? 0.7 - (a0 - 0.7) : a0) * 0.6 + (o.id === c.partner ? 0.5 : 0) - Math.sqrt(dist2(c, o)) * 0.02 + R() * 0.5;
      if (court && !o.partner) { const ao = ageOf(o); if (ao >= 17 && ao <= 45 && !(c.p.length && o.p.some(x => c.p.includes(x))) && !c.p.includes(o.id)) sc += 0.45 + a0 * 0.4; }
      if (sc > bs) { bs = sc; best = o; } }
    if (best) return seek(c, best, '', 0.6);
  }
  return hobby(c, age, n, bedIn);
}
function seek(c, o, why, q) { c.path = []; c.in = 0; c.act = { k: 'seek', who: o.id, why, q, ttl: 36, rp: 0 }; return true; }
function seekStep(c, a) {
  const o = byId[a.who];
  if (!o || !o.alive || o.in || --a.ttl <= 0) { c.act = null; return; }
  if (Math.abs(o.x - c.x) <= 1 && Math.abs(o.y - c.y) <= 1) { c.act = null; return chat(c, o, a.why, a.q, a.why === 'trade' ? 'work' : ''); }
  if (!c.path.length || (a.rp++ % 4 === 0)) { const p = route(tileOf(c), tileOf(o)); if (!p) { c.act = null; return; } c.path = p; }
  if (c.path.length > 1) c.path.length = Math.max(1, c.path.length - 1);
  walk(c);
}
function chooseHobby(c, age, n) {
  const t = c.tr, el = age >= 55, hb = homeB(c), w = {};
  const p = byId[c.partner];
  w.fire = 0.35 + t.coop * 0.3; w.fish = 0.15 + (1 - t.agg) * 0.25 + c.sk.f * 0.3; w.story = el ? 0.5 + t.gen * 0.6 : 0.03;
  w.music = 0.12 + t.gen * 0.35 + t.coop * 0.15; w.garden = hb ? 0.12 + t.gen * 0.3 + (el ? 0.3 : 0) : 0; w.carve = hb ? 0.08 + t.amb * 0.25 + c.sk.w * 0.4 : 0;
  w.read = natB(n, 'library') ? 0.1 + t.cur * 0.6 + c.edu * 0.4 : natB(n, 'school') ? t.cur * 0.15 : 0;
  w.games = 0.1 + t.agg * 0.35 + t.amb * 0.2; w.walk = p && p.alive && !p.in ? 0.5 + t.coop * 0.2 : 0.06;
  w.pray = natB(n, 'shrine') ? 0.08 + jit(c, 3) * 0.5 + (el ? 0.2 : 0) : 0;
  w.teach = age >= 25 && (c.sk.f + c.sk.w + c.sk.s + c.sk.b) > 1.6 ? 0.12 + t.coop * 0.2 + (el ? 0.15 : 0) : 0;
  if (S.wx.k === 'rain' || S.wx.k === 'storm' || S.wx.k === 'snow') { w.fish *= 0.2; w.walk *= 0.25; w.garden *= 0.3; w.story += 0.2; }
  if (c.mood < 35) { w.music += 0.25; w.pray += 0.2; w.walk += 0.15; } w.music += c.mus * 0.3 + (c.prod === 'music' ? 0.6 : 0);
  if (c.ai && c.ai.until >= S.t && c.ai.goal === 'music') w.music += 2;
  if (c.ai && c.ai.until >= S.t && c.ai.hobby && w[c.ai.hobby] !== undefined) w[c.ai.hobby] += 3;
  let tot = 0; for (const k of HOBBIES) tot += w[k] || 0; let r = R() * tot;
  for (const k of HOBBIES) { r -= w[k] || 0; if (r <= 0) return k; }
  return 'fire';
}
function hobby(c, age, n, bedIn) {
  const h = chooseHobby(c, age, n), d = Math.max(2, Math.min(bedIn, 6 + Math.floor(R() * 7))), cap = n ? n.cap : S.camp, hb = homeB(c);
  const act = { k: 'hobby', h, d };
  switch (h) {
    case 'fish': { const p = bfs(tileOf(c), GPRED.fisher, 18); if (p) return go(c, p.length ? p[p.length - 1] : tileOf(c), act); break; }
    case 'garden': case 'carve': if (hb) return go(c, near(hb.x, hb.y, 1), act); break;
    case 'read': { const b = natB(n, 'library') || natB(n, 'school'); if (b) return go(c, idx(b.x, b.y), Object.assign(act, { inb: b.id })); break; }
    case 'pray': { const b = natB(n, 'shrine'); if (b) return go(c, near(b.x, b.y, 1), act); break; }
    case 'walk': { const p = byId[c.partner]; const dest = bfs(tileOf(c), i => (S.ter[i] === FOREST || fishAdj[i] >= 0) && R() < 0.15, 14); const ti = dest && dest.length ? dest[dest.length - 1] : near(c.x, c.y, 6);
      if (p && p.alive && !p.in && !p.wait && !(p.act && ['sleep', 'work', 'chat', 'school'].includes(p.act.k)) && ageOf(p) >= 16) { const pp = route(tileOf(p), ti); if (pp) { p.path = pp; p.act = { k: 'hobby', h: 'walk', d, who: c.id, until: 0 }; p.in = 0; act.who = p.id; } }
      return go(c, ti, act); }
    case 'teach': { let o = null; for (const x of nearby(c, 16, x => ageOf(x) >= 8 && ageOf(x) < 30 && !x.in && x.sk)) { const gap = Math.max(c.sk.f - x.sk.f, c.sk.w - x.sk.w, c.sk.s - x.sk.s, c.sk.b - x.sk.b); if (gap > 0.15) { o = x; if (x.mentor === c.id || c.kids.includes(x.id)) break; } }
      if (o) return seek(c, o, 'teach', 1); break; }
  }
  // fire, music, story, games and fallbacks happen around the town fire
  act.h = ['music', 'story', 'games', 'fire'].includes(h) ? h : 'fire'; if (act.h === 'music') act.song = pickSong(c);
  return go(c, near(cap.x, cap.y, 2), act);
}
function startAct(c, a, age) {
  a.s0 = S.t; a.until = S.t + Math.max(1, a.d || 1);
  if (a.k === 'sleep' && a.wk !== undefined) a.until = S.t + ticksUntil(a.wk);
  c.in = a.inb && S.bld[a.inb] && S.bld[a.inb].done && !S.bld[a.inb].gone ? a.inb : 0;
  switch (a.k) {
    case 'eat': eatFrom(c, a.src, age); if (c.in) { const fam = nearby(c, 0, o => o.in === c.in && o.act && o.act.k === 'eat'); for (const o of fam) { c.n.s = Math.min(100, c.n.s + 5); addAff(c, o, 0.004); } }
      else if (R() < 0.3) { const o = nearby(c, 2, o => !o.in && o.act && (o.act.k === 'eat' || o.act.k === 'idle'))[0]; if (o) chat(c, o, '', 0.2, a.ctx || 'lunch'); } break;
    case 'idle': if (a.ctx && R() < 0.4) { const o = nearby(c, 3, o => !o.in && o.act && (o.act.k === 'eat' || o.act.k === 'idle'))[0]; if (o) chat(c, o, '', 0.2, a.ctx); } break;
    case 'deposit': depositTo(c, a.src); a.until = S.t; break;
    case 'fetch': { const s = storeBySrc(a.src), b = S.bld[a.b]; if (s && b) { const k = Math.min(s[a.g], b.need[a.g] - b.have[a.g], carry(c) - invTot(c)); if (k > 0) { s[a.g] = r2(s[a.g] - k); c.inv[a.g] = r2(c.inv[a.g] + k); } } a.until = S.t; break; }
    case 'deliver': { const b = S.bld[a.b]; if (b && !b.done) { for (const g of ['w', 's']) { const k = Math.min(c.inv[g], b.need[g] - b.have[g]); if (k > 0) { b.have[g] = r2(b.have[g] + k); c.inv[g] = r2(c.inv[g] - k); } } } a.until = S.t; break; }
    case 'play': if (R() < 0.5) { const o = nearby(c, 2, o => ageOf(o) < 16 && !o.in)[0]; if (o) chat(c, o, '', 0.15, 'play'); } emo(c, 'play'); break;
    case 'fest': { emo(c, 'music'); c.n.s = Math.min(100, c.n.s + 5); const fn = S.nats[a.n]; a.song = fn && fn.fest && fn.fest.song ? fn.fest.song : pickSong(c); break; }
    case 'hobby': hobbyStart(c, a); break;
    case 'school': emo(c, 'book'); break;
    case 'work': if (a.job === 'trader') emo(c, 'coin'); break;
  }
}
const HEMO = { fish: 'fish', story: 'story', music: 'music', garden: 'garden', carve: 'carve', read: 'book', games: 'games', walk: 'heart', pray: 'pray', fire: 'fire' };
function hobbyStart(c, a) {
  emo(c, a.h === 'walk' && !a.who ? 'walk' : HEMO[a.h] || 'talk');
  if (['music', 'story', 'games', 'fire', 'fish'].includes(a.h) && R() < 0.55) { const o = nearby(c, 2, o => !o.in && o.act && (o.act.k === 'hobby' || o.act.k === 'fest'))[0]; if (o) chat(c, o, a.h === 'games' ? 'games' : '', 0.25, a.h); }
  if (a.h === 'walk' && a.who) { const p = byId[a.who]; if (p && p.alive) { addAff(c, p, 0.01); if (R() < 0.4) say(c, pick(CTX.walk).replace(/\{name\}/g, p.name), p); } }
}
function actHour(c, a, age) {
  const n = natOf(c);
  if (a.k === 'work') return workHour(c, a, n);
  if (a.k === 'school') { c.n.s = Math.min(100, c.n.s + 2); if (R() < 0.1) { const o = nearby(c, 0, o => o.in === c.in && o !== c)[0]; if (o) { addAff(c, o, 0.01); addAff(o, c, 0.01); } } return; }
  if (a.k === 'fest') { if (R() < 0.5) playMusic(c, a, 2, 0.03); c.n.s = Math.min(100, c.n.s + 6); if (R() < 0.3) { const o = nearby(c, 2, o => !o.in && o.act && o.act.k === 'fest')[0]; if (o) chat(c, o, '', 0.3, 'music'); } emo(c, R() < 0.5 ? 'music' : 'party'); return; }
  if (a.k !== 'hobby') return;
  const listeners = () => nearby(c, 2, o => !o.in && o.act && (o.act.k === 'hobby' || o.act.k === 'fest'));
  switch (a.h) {
    case 'fish': { const wi = fishAdj[tileOf(c)]; if (wi >= 0 && S.res[wi] >= 0.3) { const k = Math.min(S.res[wi], 0.3 + c.sk.f * 0.5); S.res[wi] = r2(S.res[wi] - k); c.inv.f = r2(c.inv.f + k); learn(c, 'f', 0.0004); emo(c, 'fish'); } break; }
    case 'garden': { const hh = hhOf(c); if (hh) hh.store.f = r2(hh.store.f + 0.35); emo(c, 'garden'); break; }
    case 'carve': if (c.tok < 3 && R() < 0.4) c.tok++; learn(c, 'w', 0.0003); emo(c, 'carve'); break;
    case 'read': c.edu = r4(Math.min(1, c.edu + 0.0012)); if (n) research(n, 0.001 + c.tr.cur * 0.002); emo(c, 'book'); break;
    case 'pray': c.n.s = Math.min(100, c.n.s + 6); c.n.e = Math.min(100, c.n.e + 1); emo(c, 'pray'); break;
    case 'walk': c.n.s = Math.min(100, c.n.s + 5); if (a.who) { const p = byId[a.who]; if (p) addAff(c, p, 0.006); emo(c, 'heart'); } break;
    default: { c.n.s = Math.min(100, c.n.s + 5); const ls = listeners();
      for (const o of ls) { o.n.s = Math.min(100, o.n.s + 2); if (a.h === 'story' || a.h === 'music') addAff(o, c, 0.003); }
      if (a.h === 'music') { playMusic(c, a, 2, 0.02); if (R() < 0.0008 * (0.3 + c.mus) * (c.prod === 'music' ? 2.5 : 1)) compose(c); }
      if (ls.length && R() < 0.25) chat(c, ls[0], a.h === 'games' ? 'games' : '', 0.2, a.h);
      emo(c, HEMO[a.h] || 'fire'); }
  }
}
function workHour(c, a, n) {
  const tools = (n && n.tools >= 0.05 ? 1.25 : 1) * workMul(c, a.job), use = () => { if (n && n.tools >= 0.05) n.tools = r2(n.tools - 0.05); };
  if (OUT[a.job] && R() < 0.00006 && !c.ill) { accident(c, a.job); a.until = S.t; return; }
  if (OUT[a.job] && S.wx.k === 'storm' && R() < 0.12) { a.until = S.t; }
  const ti = tileOf(c);
  switch (a.job) {
    case 'farmer': { if (S.ter[ti] !== FIELD || S.res[ti] < 0.5) { a.until = S.t; c.wt = -1; break; }
      const take = Math.min(S.res[ti], 1 + c.sk.f * 1.5); S.res[ti] = r2(S.res[ti] - take);
      c.inv.f = r2(c.inv.f + take * (1 + (hasTech(n, 'farming') ? 0.25 : 0) + (natBld(n, 'mill') ? 0.25 : 0)) * tools); use(); learn(c, 'f', 0.0006); emo(c, 'farm'); break; }
    case 'fisher': { const wi = fishAdj[ti]; if (wi < 0 || S.res[wi] < 0.5) { a.until = S.t; c.wt = -1; break; }
      const take = Math.min(S.res[wi], 0.8 + c.sk.f); S.res[wi] = r2(S.res[wi] - take); c.inv.f = r2(c.inv.f + take * (tools > 1 ? 1.1 : 1)); learn(c, 'f', 0.0005); emo(c, 'fish'); break; }
    case 'woodcutter': case 'mason': { const wood = a.job === 'woodcutter', ok = wood ? S.ter[ti] === FOREST : S.ter[ti] === STONE; if (!ok || S.res[ti] < 0.5) { a.until = S.t; c.wt = -1; break; }
      const take = Math.min(S.res[ti], (wood ? 0.6 + c.sk.w * 1.2 : 0.4 + c.sk.s) + (hasTech(n, 'bronze') ? (wood ? 0.5 : 0.4) : 0)); S.res[ti] = r2(S.res[ti] - take);
      const g = wood ? 'w' : 's'; c.inv[g] = r2(c.inv[g] + take * tools); use(); learn(c, g, 0.0006); emo(c, wood ? 'axe' : 'pick');
      if (a.for) { const b = S.bld[a.for]; if (!b || b.done || c.inv[a.g] >= b.need[a.g] - b.have[a.g]) a.until = S.t; } break; }
    case 'builder': { const b = S.bld[a.b]; if (!b || b.done || b.gone) { a.until = S.t; break; }
      b.work = r2(b.work + 1 + c.sk.b * 1.5 + (hasTech(n, 'wheel') ? 0.3 : 0)); learn(c, 'b', 0.0006); emo(c, 'hammer');
      if (b.work >= b.workNeed) { finishBld(b); a.until = S.t; c.jd = -1; } break; }
    case 'smith': if (n) { const st = n.store.s >= 0.2; if (st) n.store.s = r2(n.store.s - 0.2); n.tools = r2(Math.min(80, (n.tools || 0) + (st ? 0.5 : 0.2))); learn(c, 's', 0.0004); emo(c, 'hammer'); } break;
    case 'miller': if (n) { n.store.f = r2(Math.min(natCap(n), n.store.f + 0.6 + c.sk.f * 0.2)); emo(c, 'farm'); } break;
    case 'teacher': if (n) { n.tday = dayOf(S.t); c.edu = r4(Math.min(1, c.edu + 0.0002)); emo(c, 'book'); } break;
    case 'scholar': if (n) { const p = 0.004 + c.edu * 0.004 + c.tr.cur * 0.002; n.rc[c.id] = r3((n.rc[c.id] || 0) + p); research(n, p); c.edu = r4(Math.min(1, c.edu + 0.0003)); emo(c, 'book');
      if (n.rt && R() < 0.04) say(c, pick([`Maybe ${TECH[n.rt].name.toLowerCase()} could work like this...`, 'Hmm. Not quite. Again.', 'I think I am close!']), null); } break;
    case 'keeper': if (n) { n.kday = dayOf(S.t); emo(c, 'coin'); } break;
    case 'trader': { emo(c, 'coin'); if (R() < 0.35) { const o = nearby(c, 3, o => !o.in && ageOf(o) >= 14 && o.act && o.act.k !== 'sleep')[0]; if (o) chat(c, o, 'trade', 0.5, 'work'); } break; }
    case 'leader': if (R() < 0.1) emo(c, 'book'); break;
    case 'musician': { const ls = playMusic(c, a, 3, 0.025); if (ls >= 2 && R() < 0.3) c.inv.f = r2(c.inv.f + 0.3); if (R() < 0.0012 * (0.4 + c.mus) * (c.prod === 'music' ? 2.5 : 1)) compose(c); emo(c, 'music'); break; }
  }
  if (GPRED[a.job] && invTot(c) >= carry(c) - 1) a.until = S.t;
  if (a.until > S.t && R() < 0.04) { const o = nearby(c, 2, o => !o.in && o.act && o.act.k === 'work')[0]; if (o) chat(c, o, '', 0.2, 'work'); }
}
function finishAct(c, a) { c.act = null; c.in = 0; }
function depositTo(c, src) {
  const s = storeBySrc(src); if (!s) return;
  const n = natOf(c), hh = hhOf(c), isHH = src.startsWith('hh');
  if (isHH && n) { const tithe = r2(c.inv.f * 0.1); if (n.store.f < natCap(n)) { n.store.f = r2(n.store.f + tithe); c.inv.f = r2(c.inv.f - tithe); } }
  s.f = r2(s.f + c.inv.f); s.w = r2(s.w + c.inv.w); s.s = r2(s.s + c.inv.s); c.inv = { f: 0, w: 0, s: 0 };
  if (n && isHH) {
    const m = hh ? hh.members.length + hh.kids.length : 1, keep = (hasLaw(n, 'share') ? 25 : 40) * m;
    const ex = s.f - keep; if (ex > 0) { const mv = r2(Math.max(0, Math.min(ex, natCap(n) - n.store.f))); s.f = r2(s.f - mv); n.store.f = r2(n.store.f + mv); }
    if (s.w > 60 && !(hh && !hh.home && s.w < 100)) { const mv = r2(s.w - 60); s.w = 60; n.store.w = r2(n.store.w + mv); }
    if (s.s > 30) { const mv = r2(s.s - 30); s.s = 30; n.store.s = r2(n.store.s + mv); }
  }
  emo(c, 'coin');
}

/* ---------- life ---------- */
function feedChild(c) {
  const own = hhOf(c) || (c.p.length ? S.hh[(byId[c.p[0]] || {}).hh] || null : null);
  const srcs = [];
  if (own) srcs.push(own.store);
  for (const pid of c.p) { const p = byId[pid]; if (p && p.alive) srcs.push(p.inv); }
  const n = natOf(c); if (n) srcs.push(n.store);
  srcs.push(S.camp.store);
  for (const s of srcs) if (s.f >= 0.3) { const take = Math.min(0.4, s.f); s.f = r2(s.f - take); c.n.f = r2(Math.min(100, c.n.f + 35 * take / 0.4)); return; }
}
function die(c, cause) {
  const n = natOf(c), age = Math.floor(ageOf(c));
  c.alive = false; c.died = S.t; c.cause = cause; c.path = []; c.act = null; c.in = 0;
  S.stats.deaths++; touch();
  const p = byId[c.partner]; if (p) { p.partner = 0; }
  const hh = hhOf(c); if (hh) { hh.members = hh.members.filter(m => m !== c.id); hh.kids = hh.kids.filter(m => m !== c.id); }
  const wasL = n && n.leader === c.id;
  ev('death', wasL ? `${c.name}, leader of ${n.short}, ${cause} at ${age}.` : `${c.name} ${cause} at ${age}.`, [c.id], wasL ? 'leader' : '');
  for (const id of [c.partner, ...c.p, ...c.kids]) { const o = byId[id]; if (o && o.alive) remember(o, 'loss', -20, c.id); }
  { let best = null; for (const id in S.songs) { const sg = S.songs[id]; if (sg.by === c.id && (sg.kn || 0) > 1 && (!best || sg.kn > best.kn)) best = sg; }
    if (best) ev('song', `${c.name} is gone, but "${best.name}" is still sung by ${best.kn} people.`, [c.id], 'remembered'); }
  if (n && n.leader === c.id) { n.leader = 0; n.nextElection = S.t + DAY; }
  const last = c.jr && c.jr.length ? c.jr[c.jr.length - 1].text : '';
  if (last) for (const kid of c.kids) { const k = byId[kid]; if (k && k.alive) k.legacy = { from: c.name, text: last.slice(0, 200) }; }
  compactDead(c);
}
function births() {
  for (const id in S.hh) {
    const hh = S.hh[id]; if (hh.members.length !== 2) continue;
    const a = byId[hh.members[0]], b = byId[hh.members[1]]; if (!a || !b || !a.alive || !b.alive) continue;
    const aa = ageOf(a), ab = ageOf(b); if (aa < 18 || ab < 18 || aa > 44 || ab > 44) continue;
    const kids = hh.kids.length; if (kids >= 7) continue;
    const n = natOf(a), m = 2 + kids;
    const food = hh.store.f + (n ? n.store.f / Math.max(1, members(n).length) * m : S.camp.store.f / Math.max(1, alive().length) * m);
    const fed = food >= 10 * m ? 1 : food >= 3 * m ? 0.5 : 0.15;
    const hb = homeB(a);
    const p = 0.5 / YDAYS * fed * (hb ? 1 : 0.3) * (1 - kids * 0.14);
    if (R() < p) {
      const tr = {}; for (const k of TR) { const w = R(); tr[k] = r3(clamp(a.tr[k] * w + b.tr[k] * (1 - w) + (R() + R() + R() - 1.5) * 0.12, 0.02, 0.98)); }
      const at = hb || a;
      const k = newCit({ name: newName(), col: mixCol(a.col, b.col), tr, born: S.t, gen: Math.max(a.gen, b.gen) + 1, p: [a.id, b.id], nat: a.nat || b.nat, x: at.x, y: at.y, mus: r3(clamp(((a.mus || 0) + (b.mus || 0)) / 2 + (R() - 0.5) * 0.4, 0, 1)) });
      const prod = R() < 0.05 ? pick(['music', 'craft', 'mind', 'heart']) : ''; if (prod) { k.prod = prod; if (prod === 'music') k.mus = 0.97; if (prod === 'mind') k.tr.cur = 0.95; if (prod === 'heart') { k.tr.gen = 0.92; k.tr.coop = 0.9; } }
      remember(a, 'birth', 15, k.id); remember(b, 'birth', 15, k.id);
      k.hh = hh.id; hh.kids.push(k.id); a.kids.push(k.id); b.kids.push(k.id); k.n.f = 90; k.n.e = 90; k.n.s = 90;
      if (hb) { k.in = hb.id; k.act = { k: 'sleep', d: 2 * TPH, inb: hb.id, until: S.t + 2 * TPH, s0: S.t }; }
      k.rel[a.id] = 0.6; k.rel[b.id] = 0.6; addAff(a, k, 0.6); addAff(b, k, 0.6);
      for (const o of nearby(k, 6, o => o !== a && o !== b && o.nat === k.nat).slice(0, 24)) { const v = r3((simil(k, o) - 0.55) * 0.3 + (R() - 0.5) * 0.1); k.rel[o.id] = v; o.rel[k.id] = v; }
      S.stats.births++;
      ev('birth', `The ${hh.name} grew: welcome, ${k.name}! (generation ${k.gen})${k.prod ? ` The midwife says ${k.name} is a prodigy: ${PRODN[k.prod]}.` : ''}`, [k.id, a.id, b.id], k.prod ? 'prodigy' : '');
    }
  }
}
/* once a sim day per citizen */
function lifeChecks(c, age) {
  if (c.p.length && age >= 16 && age - 1 / YDAYS < 16) ev('age', `${c.name} came of age.`, [c.id]);
  const med = hasTech(natOf(c), 'medicine') ? 8 : 0;
  if (daily(c, age, med)) return;
  if (age > 52 + med) { const x = (age - 52 - med) / 28; const yearly = 0.03 + x * x * 0.75; if (age >= 88 + med || R() < yearly / YDAYS) return die(c, 'passed away peacefully'); }
  if (c.hungry > (med ? 120 : 72) && R() < 0.3) return die(c, 'did not survive a hard season');
}

/* ---------- nations ---------- */
const NSY = ['Al', 'Bel', 'Cor', 'Dra', 'Eth', 'Fal', 'Gor', 'Hel', 'Ith', 'Kel', 'Lor', 'Mar', 'Nor', 'Ost', 'Pel', 'Quen', 'Ros', 'Sel', 'Tor', 'Ul', 'Ver', 'Wyn', 'Yar', 'Zan'];
const NMID = ['a', 'e', 'i', 'o', 'u', 'an', 'en', 'ar', 'or'];
const NSUF = ['ia', 'or', 'heim', 'land', 'mere', 'vale', 'stead', 'ara', 'wick', 'ford'];
const SYMS = ['sun', 'star', 'tree', 'wave', 'mountain', 'circle', 'diamond', 'crescent'];
function govFor(tr) {
  const m = Math.max(tr.coop, tr.amb, tr.cur, tr.gen, tr.agg);
  if (m === tr.coop) return 'Commonwealth'; if (m === tr.amb) return 'Dominion'; if (m === tr.cur) return 'Free Republic'; if (m === tr.gen) return 'Fellowship'; return 'Clans';
}
function avgTr(list) { const t = {}; for (const k of TR) t[k] = list.reduce((s, c) => s + c.tr[k], 0) / Math.max(1, list.length); return t; }
function foundNation(members, cap) {
  const tr = avgTr(members), gov = govFor(tr);
  const base = pick(NSY) + pick(NMID).replace(/^(.)/, s => s) + pick(NSUF);
  const nm = base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
  const name = (gov === 'Clans' ? 'Clans of ' : gov === 'Fellowship' ? 'Fellowship of ' : 'The ' + gov + ' of ') + nm;
  const n = { id: S.natid++, name, short: nm, gov, col: [members[0].col, (members[1] || members[0]).col, '#f4f1e8'], sym: pick(SYMS), lay: Math.floor(R() * 3),
    cap: { x: cap.x, y: cap.y }, founded: S.t, leader: 0, laws: [], store: { f: 0, w: 0, s: 0 }, bld: [], rel: {}, ties: {}, nextElection: S.t, lastLaw: S.t, leaders: [], alive: true, peak: members.length, votes: [] }; natDefaults(n); n.tools = 0; n.jc = {};
  S.nats[n.id] = n;
  for (const c of members) { setNat(c, n.id); const hh = hhOf(c); if (hh) for (const k of hh.kids) { const kk = byId[k]; if (kk && kk.alive && ageOf(kk) < 16) setNat(kk, n.id); } }
  for (const id in S.nats) { if (+id !== n.id && S.nats[id].alive) { n.rel[id] = 0; S.nats[id].rel[n.id] = 0; } }
  ev('nation', `${members.map(c => c.name).join(', ')} founded ${n.name}.`, members.map(c => c.id), 'nation');
  const b = planBld('hall', 'nat:' + n.id, cap.x, cap.y); if (b) n.bld.push(b.id);
  election(n);
  return n;
}
function adults(n) { return members(n).filter(c => ageOf(c) >= 16); }
function election(n) {
  const ad = adults(n); if (!ad.length) return;
  const pop = c => ad.reduce((s, v) => s + aff(v, c), 0) / ad.length;
  const cands = ad.slice().sort((a, b) => (b.tr.amb * 0.6 + pop(b)) - (a.tr.amb * 0.6 + pop(a)) || a.id - b.id).slice(0, 3);
  const tally = {}; for (const c of cands) tally[c.id] = 0;
  for (const v of ad) {
    let choice = 0;
    if (v.ai && v.ai.until >= S.t && v.ai.vote && tally[v.ai.vote] !== undefined) choice = v.ai.vote;
    else { let bs = -9; for (const c of cands) { const sc = (c === v ? v.tr.amb * 0.6 : aff(v, c)) + 0.4 * simil(v, c) + 0.3 * c.tr.amb + R() * 0.15; if (sc > bs) { bs = sc; choice = c.id; } } }
    tally[choice]++;
  }
  const win = cands.slice().sort((a, b) => tally[b.id] - tally[a.id] || b.tr.amb - a.tr.amb)[0];
  const prevL = n.leader; n.leader = win.id; n.leaders.push({ id: win.id, t: S.t }); if (n.leaders.length > 20) n.leaders.shift();
  n.nextElection = S.t + (hasLaw(n, 'terms') ? 3 : 5) * YEAR; S.stats.elections++;
  const res = cands.map(c => `${c.name} ${tally[c.id]}`).join(', ');
  n.votes.push({ t: S.t, kind: 'election', text: res }); if (n.votes.length > 12) n.votes.shift();
  ev('election', `${n.short} voted: ${win.name} is ${prevL === win.id ? 're-elected' : 'the new'} leader (${res}).`, [win.id], 'election');
  say(win, pick([`Thank you all. ${n.short} will thrive.`, 'I will not let you down.', 'Together we build.']), null);
}
function proposeLaw(n) {
  const L = byId[n.leader]; if (!L || !L.alive) return;
  const pop = members(n).length, others = Object.keys(S.nats).some(id => +id !== n.id && S.nats[id].alive);
  let lawId = '', repeal = false;
  if (L.ai && L.ai.until >= S.t && L.ai.propose && LAWS[L.ai.propose] && (!LAWS[L.ai.propose].tech || hasTech(n, LAWS[L.ai.propose].tech))) { lawId = L.ai.propose; repeal = hasLaw(n, lawId); }
  else {
    let best = -9;
    for (const id in LAWS) { const d = LAWS[id]; if (hasLaw(n, id)) continue; if (d.tech && !hasTech(n, d.tech)) continue; if (d.minPop && pop < d.minPop) continue; if (d.needOthers && !others) continue; const sc = d.sup(L.tr) + R() * 0.15; if (sc > best) { best = sc; lawId = id; } }
    if (best < 0.12) { for (const l of n.laws) if (LAWS[l.id].sup(L.tr) < -0.25) { lawId = l.id; repeal = true; break; } if (!repeal) return; }
  }
  if (!lawId) return;
  const d = LAWS[lawId]; let yes = 0, no = 0;
  for (const v of adults(n)) {
    let s;
    if (v.ai && v.ai.until >= S.t && v.ai.laws && v.ai.laws[lawId] !== undefined) s = v.ai.laws[lawId] * (repeal ? -1 : 1);
    else s = (d.sup(v.tr) * (repeal ? -1 : 1)) + 0.12 * aff(v, L) + (R() - 0.5) * 0.35 - 0.03;
    if (v === L) s = 1; if (s > 0) yes++; else no++;
  }
  n.lastLaw = S.t;
  const pass = yes > no;
  n.votes.push({ t: S.t, kind: 'law', text: `${repeal ? 'Repeal ' : ''}${d.name}: ${yes}-${no} ${pass ? 'passed' : 'failed'}` }); if (n.votes.length > 12) n.votes.shift();
  if (pass) {
    if (repeal) { n.laws = n.laws.filter(l => l.id !== lawId); ev('law', `${n.short} repealed "${d.name}" (${yes}-${no}).`, [L.id]); }
    else { n.laws.push({ id: lawId, t: S.t, yes, no, by: L.id }); S.stats.laws++; ev('law', `${n.short} passed the law "${d.name}" (${yes}-${no}), proposed by ${L.name}.`, [L.id]);
      if (d.proj) { const b = planBld(d.proj, 'nat:' + n.id, n.cap.x, n.cap.y); if (b) n.bld.push(b.id); } }
  } else ev('law', `${n.short} rejected "${repeal ? 'repeal ' : ''}${d.name}" (${yes}-${no}).`, [L.id]);
}
/* daily, at 3 in the morning */
function nationChecks() {
  const al = alive();
  const free = al.filter(c => !natOf(c) && ageOf(c) >= 14);
  if (free.length) {
    for (const c of free) {
      let best = null, bs = 0.05;
      for (const id in S.nats) { const n = S.nats[id]; if (!n.alive) continue; const ms = members(n); if (!ms.length) continue; let s = 0; for (const m of ms) s += aff(c, m); s /= ms.length; if (s > bs) { bs = s; best = n; } }
      if (best && R() < 0.05) { setNat(c, best.id); if (R() < 0.5) ev('nation', `${c.name} joined ${best.name}.`, [c.id]); }
    }
    const still = free.filter(c => !c.nat);
    let homes = 0; for (const id in S.bld) if (S.bld[id].type === 'home' && S.bld[id].done) homes++;
    if (still.length >= 3 && (S.t >= YEAR * 0.6 || homes >= 2) && R() < 0.1) {
      for (const c of still) {
        if (c.nat) continue;
        const grp = [c].concat(still.filter(o => o !== c && !o.nat && aff(c, o) >= 0.12 && aff(o, c) >= 0.12));
        if (grp.length >= 3) {
          const hs = grp.map(m => homeB(m)).filter(Boolean);
          const pts = hs.length ? hs : grp;
          let cx = Math.round(pts.reduce((s, p) => s + p.x, 0) / pts.length), cy = Math.round(pts.reduce((s, p) => s + p.y, 0) / pts.length);
          const p = bfs(idx(clamp(cx, 0, W - 1), clamp(cy, 0, H - 1)), i => S.ter[i] !== WATER, 30); if (p && p.length) { const i = p[p.length - 1]; cx = i % W; cy = (i / W) | 0; }
          if (S.ter[idx(clamp(cx, 0, W - 1), clamp(cy, 0, H - 1))] === WATER) { cx = S.camp.x; cy = S.camp.y; }
          foundNation(grp, { x: cx, y: cy });
        }
      }
    }
  }
  for (const c of free) if (c.stranger && !c.nat && R() < 0.15) { const ns = Object.values(S.nats).filter(n => n.alive); if (ns.length) { let b0 = ns[0]; for (const n of ns) if (dist2(c, n.cap) < dist2(c, b0.cap)) b0 = n; setNat(c, b0.id); ev('nation', `${c.name} the stranger settled in ${b0.short}.`, [c.id]); } }
  rehouse();
  const day = dayOf(S.t);
  { const pop = alive().length; if (pop > ((S.rec && S.rec.pop) || 0)) { S.rec = S.rec || {}; const old = S.rec.pop || 0; S.rec.pop = pop; if (pop >= 10 && Math.floor(pop / 10) > Math.floor(old / 10)) ev('misc', `A new record: ${pop} people now live in the valley.`, [], 'record'); } }
  for (const id in S.nats) {
    const n = S.nats[id]; if (!n.alive) continue;
    const ms = members(n);
    if (!ms.length) { n.alive = false; ev('nation', `${n.name} faded into history.`, []); continue; }
    n.peak = Math.max(n.peak, ms.length);
    if (!n.leader || !byId[n.leader] || !byId[n.leader].alive || byId[n.leader].nat !== n.id || S.t >= n.nextElection) election(n);
    const hall = natBld(n, 'hall');
    if (S.t - n.lastLaw > YEAR * 0.5 * (hall ? 1 : 1.5) * (hasTech(n, 'writing') ? 0.8 : 1) && R() < 0.05) proposeLaw(n);
    research(n); educate(n); famineCheck(n, ms); migrateCheck(n, ms);
    if (n.fest && S.t >= n.fest.until) n.fest = null;
    if (!n.fest && S.t - n.lastFest >= YEAR * 0.75 && n.store.f >= ms.length * 3) {
      const Lf = byId[n.leader], asked = Lf && Lf.ai && Lf.ai.until >= S.t && Lf.ai.goal === 'festival';
      if (asked) startFestival(n, `as ${Lf.name} had planned`);
      else if (season() === 1 && (hasLaw(n, 'festival') ? R() < 0.05 : R() < 0.005 + (Lf ? Lf.tr.gen * 0.005 : 0))) startFestival(n, hasLaw(n, 'festival') ? 'as the law asks' : '');
    }
    // job counts, homes for young couples, a shrine for a growing town
    n.jc = {}; for (const c of ms) if (c.job && ageOf(c) >= 16) n.jc[c.job] = (n.jc[c.job] || 0) + 1;
    let funded = 0;
    for (const hid in S.hh) { const hh = S.hh[hid]; if (hh.home || hh.plan || hh.members.length < 2) continue; const m0 = byId[hh.members[0]]; if (!m0 || m0.nat !== n.id) continue;
      if (n.store.w >= BTYPES.home.w + 20 && funded < 2 && R() < 0.4) { const b = planBld('home', 'hh:' + hh.id, n.cap.x, n.cap.y); if (b) { n.store.w = r2(n.store.w - b.need.w); b.have.w = b.need.w; hh.plan = b.id; funded++; if (R() < 0.3) ev('build', `${n.short} gave the ${hh.name} timber for a home.`, hh.members.slice()); } } }
    if (ms.length >= 14 && !n.bld.some(b => S.bld[b] && S.bld[b].type === 'shrine' && !S.bld[b].gone) && R() < 0.02) { const b = planBld('shrine', 'nat:' + n.id, n.cap.x, n.cap.y); if (b) { n.bld.push(b.id); ev('build', `${n.short} began a shrine for quiet evenings.`, n.leader ? [n.leader] : []); } }
    if (ms.length >= 40 && !n.bld.some(b => S.bld[b] && S.bld[b].type === 'granary' && !S.bld[b].gone) && R() < 0.01) { const b = planBld('granary', 'nat:' + n.id, n.cap.x, n.cap.y); if (b) n.bld.push(b.id); }
    if (n.store.f > natCap(n)) n.store.f = natCap(n);
    const mcap = 400 + ms.length * 20; if (n.store.w > mcap) n.store.w = mcap; if (n.store.s > mcap) n.store.s = mcap;
    n.tools = r2(Math.max(0, (n.tools || 0) * 0.995));
    if (n.dip) n.dip = n.dip.filter(d => S.t - d.t < 3 * DAY);
  }
}
/* empty homes (their family is gone) pass to the nearest household without one */
function rehouse() {
  const vac = [];
  for (const id in S.bld) { const b = S.bld[id]; if (b.type !== 'home' || !b.done || b.gone) continue; const hh = S.hh[b.owner.split(':')[1]]; if (!hh || hh.home !== b.id || (!hh.members.length && !hh.kids.length)) vac.push(b); }
  if (!vac.length) return;
  for (const id in S.hh) { const hh = S.hh[id]; if (hh.home || !hh.members.length || !vac.length) continue;
    const m = byId[hh.members[0]]; if (!m || !m.alive) continue; const p = centerOf(m);
    let bi = 0, bd = 1e9; for (let i = 0; i < vac.length; i++) { const dx = vac[i].x - p.x, dy = vac[i].y - p.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; bi = i; } }
    if (bd > 400) continue;
    const b = vac.splice(bi, 1)[0]; const old = S.hh[b.owner.split(':')[1]]; if (old && old.home === b.id) old.home = 0;
    b.owner = 'hh:' + hh.id; hh.home = b.id; if (hh.plan && S.bld[hh.plan] && !S.bld[hh.plan].done) S.bld[hh.plan].gone = true; hh.plan = 0;
    if (R() < 0.3) ev('build', `The ${hh.name} moved into an empty home.`, hh.members.slice()); }
}
/* weekly: secession and diplomacy */
function politics() {
  for (const id in S.nats) {
    const n = S.nats[id]; if (!n.alive || R() > 0.04) continue;
    const ad = adults(n); const L = byId[n.leader]; if (!L || ad.length < 12 || Object.values(S.nats).filter(x => x.alive).length >= 6) continue;
    const unhappy = ad.filter(c => c !== L && c.partner !== L.id && !L.kids.includes(c.id) && aff(c, L) < 0.1 && simil(c, L) < 0.8 && (c.tr.agg + c.tr.amb + c.tr.cur) / 3 > 0.33);
    for (const c of unhappy) {
      const grp = [c].concat(unhappy.filter(o => o !== c && aff(c, o) > 0.03));
      if (grp.length >= 4 && grp.length <= ad.length - 3) {
        let site = null;
        for (let k = 0; k < 40 && !site; k++) { const x = 4 + Math.floor(R() * (W - 8)), y = 3 + Math.floor(R() * (H - 6)); const dx = x - n.cap.x, dy = y - n.cap.y;
          if (dx * dx + dy * dy < 160 || S.ter[idx(x, y)] === WATER) continue; if (!route(idx(n.cap.x, n.cap.y), idx(x, y))) continue;
          let ok = true; for (const o in S.nats) { const m = S.nats[o]; if (m.alive && m !== n) { const ex = x - m.cap.x, ey = y - m.cap.y; if (ex * ex + ey * ey < 100) ok = false; } } if (ok) site = { x, y }; }
        if (!site) break;
        const fam = new Set(); for (const g of grp) { fam.add(g); const hh = hhOf(g); if (hh) for (const k of hh.kids) { const kk = byId[k]; if (kk && kk.alive && ageOf(kk) < 16) fam.add(kk); } const p = byId[g.partner]; if (p && p.alive && aff(p, L) < 0.2) fam.add(p); }
        const list = [...fam];
        for (const g of list) { const hh = hhOf(g); if (hh && hh.home && S.bld[hh.home]) { const b = S.bld[hh.home]; const dx = b.x - site.x, dy = b.y - site.y; if (dx * dx + dy * dy > 64) { b.gone = true; hh.home = 0; hh.plan = 0; } } }
        for (const g of list) { setNat(g, 0); g.jd = -1; }
        ev('nation', `${grp.length} citizens, unhappy with ${L.name}, left ${n.short} to start anew.`, grp.map(g => g.id));
        const nn = foundNation(grp, site);
        for (const g of list) setNat(g, nn.id);
        nn.tech = JSON.parse(JSON.stringify(n.tech));
        n.rel[nn.id] = -0.2; nn.rel[n.id] = -0.2;
        break;
      }
    }
  }
  const ns = Object.values(S.nats).filter(n => n.alive);
  for (const a of ns) for (const b of ns) {
    if (a.id >= b.id) continue;
    const ma = members(a).slice(0, 40), mb = members(b).slice(0, 40); let s = 0, k = 0;
    for (const x of ma) for (const y of mb) { s += aff(x, y) + aff(y, x); k += 2; }
    const tgt = k ? s / k : 0;
    let rel = (a.rel[b.id] || 0); rel += (tgt * 1.6 - rel) * 0.04;
    if (hasLaw(a, 'borders') || hasLaw(b, 'borders')) rel -= 0.011;
    if (hasLaw(a, 'market') && hasLaw(b, 'market')) rel += 0.007;
    const L1 = byId[a.leader], L2 = byId[b.leader];
    if (L1 && L2) rel += ((aff(L1, L2) + aff(L2, L1)) * 0.05 - (L1.tr.agg + L2.tr.agg) * 0.03 + (L1.tr.coop + L2.tr.coop) * 0.02) * 0.13;
    const dA = dipOf(L1, b), dB = dipOf(L2, a);
    for (const d of [dA, dB]) { if (d === 'ally') rel += 0.012; else if (d === 'rival') rel -= 0.012; else if (d === 'trade' || d === 'share') rel += 0.004; }
    rel = r3(clamp(rel, -1, 1)); a.rel[b.id] = b.rel[a.id] = rel;
    const was = a.ties[b.id] || 'neutral';
    let now = was;
    if (rel > 0.3) now = 'allied'; else if (rel < -0.25) now = 'rivals'; else if ((was === 'allied' && rel < 0.15) || (was === 'rivals' && rel > -0.1)) now = 'neutral';
    if (now !== was) {
      a.ties[b.id] = b.ties[a.id] = now; mark(a, b, now === 'allied' ? 'ally' : now === 'rivals' ? 'rival' : 'talk');
      if (now === 'allied') ev('diplomacy', `${a.short} and ${b.short} signed a pact of friendship.`, [a.leader, b.leader]);
      else if (now === 'rivals') ev('diplomacy', `Rivalry grew between ${a.short} and ${b.short} over land and forests.`, [a.leader, b.leader], 'rivalry');
      else ev('diplomacy', was === 'rivals' ? `${a.short} and ${b.short} held peace talks and calmed their rivalry.` : `The pact between ${a.short} and ${b.short} lapsed.`, [a.leader, b.leader]);
    }
    if (now !== 'rivals' && !hasLaw(a, 'borders') && !hasLaw(b, 'borders')) {
      const share = dA === 'share' || dB === 'share' || (now === 'allied' && R() < 0.014) || (hasLaw(a, 'market') && hasLaw(b, 'market') && R() < 0.004);
      if (share) for (const [x, y] of [[a, b], [b, a]]) { const t = Object.keys(x.tech).find(id => !y.tech[id] && TECH[id].req.every(r => y.tech[r])); if (t) { y.tech[t] = { t: S.t, by: 0, name: 'shared by ' + x.short, from: x.id }; delete y.prog[t]; mark(x, y, 'share'); ev('tech', `${x.short} shared the secret of ${TECH[t].name} with ${y.short}.`, [x.leader, y.leader]); a.rel[b.id] = b.rel[a.id] = r3(clamp(a.rel[b.id] + 0.04, -1, 1)); if (TECH[t].bld) { const bb = planBld(TECH[t].bld, 'nat:' + y.id, y.cap.x, y.cap.y); if (bb) y.bld.push(bb.id); } break; } }
    }
    if (now === 'rivals' && R() < 0.006) ev('diplomacy', `${a.short} and ${b.short} argued over the ${pick(['eastern forest', 'river crossing', 'stone hills', 'northern fields'])}. No one was hurt.`, [a.leader, b.leader]);
  }
}
function dipOf(L, o) { return L && L.ai && L.ai.until >= S.t && L.ai.diplo ? L.ai.diplo[o.id] || '' : ''; }
/* a visible line between two capitals for a few days: envoys, pacts, rivalries, shared knowledge, caravans */
function mark(a, b, k) { a.dip = a.dip || []; a.dip.push({ to: b.id, k, t: S.t }); if (a.dip.length > 6) a.dip.shift(); }
/* ---------- caravans: carts that really travel between capitals ---------- */
function caravans() {
  const ns = Object.values(S.nats).filter(n => n.alive);
  for (const a of ns) for (const b of ns) {
    if (a.id === b.id || (a.ties[b.id] || 'neutral') === 'rivals' || hasLaw(a, 'borders') || hasLaw(b, 'borders')) continue;
    if (S.carts.some(k => k.from === a.id && k.to === b.id)) continue;
    const d = dipOf(byId[a.leader], b), mk = hasLaw(a, 'market') || natBld(a, 'market');
    const pr = d === 'trade' ? 0.5 : (mk ? 0.06 : 0.025) * ((a.ties[b.id] === 'allied') ? 1.5 : 1);
    if (d === 'ally' || d === 'share' || d === 'rival') { if (R() < 0.3) send(a, b, 'envoy', null); continue; }
    if (b.famine && !a.famine && a.store.f > members(a).length * 6 + 40 && R() < 0.4) { a.store.f = r2(a.store.f - 40); send(a, b, 'cart', { f: 40 }); ev('trade', `${a.short} sent a cart of food to hungry ${b.short}.`, [a.leader, b.leader]); continue; }
    if (R() > pr) continue;
    let g = '', best = 0; for (const x of ['f', 'w', 's']) { const sur = a.store[x] - (x === 'f' ? members(a).length * 6 : 40); if (sur >= 40 && sur > best) { best = sur; g = x; } }
    if (!g) continue;
    a.store[g] = r2(a.store[g] - 40); send(a, b, 'cart', { [g]: 40 });
  }
}
function send(a, b, kind, goods) {
  const p = route(idx(a.cap.x, a.cap.y), idx(b.cap.x, b.cap.y)); if (!p) { if (goods) for (const g in goods) a.store[g] = r2(a.store[g] + goods[g]); return; }
  S.carts.push({ id: S.cid++, kind, from: a.id, to: b.id, x: a.cap.x, y: a.cap.y, path: p, goods: goods || {}, back: false, t: S.t });
  mark(a, b, kind === 'cart' ? 'trade' : (dipOf(byId[a.leader], b) || 'talk'));
  if (kind === 'envoy' && R() < 0.3) ev('diplomacy', `An envoy set out from ${a.short} to ${b.short}.`, [a.leader]);
}
function stepCarts() {
  for (const k of S.carts) {
    if (k.path.length) { const i = k.path.shift(); k.x = i % W; k.y = (i / W) | 0; continue; }
    const a = S.nats[k.from], b = S.nats[k.to];
    if (!k.back) {
      if (b && b.alive && a) {
        if (k.kind === 'cart') {
          const g = Object.keys(k.goods)[0], q = k.goods[g] || 0; b.store[g] = r2(b.store[g] + q);
          let h = '', best = -1; for (const x of ['f', 'w', 's']) { if (x === g) continue; const sur = b.store[x] - (x === 'f' ? members(b).length * 6 : 40); if (sur > best) { best = sur; h = x; } }
          const back = Math.max(0, Math.min(40, Math.floor(b.store[h] - (h === 'f' ? members(b).length * 4 : 20)))); b.store[h] = r2(b.store[h] - back);
          carrySong(a, b); k.goods = back ? { [h]: back } : {}; a.trades++; b.trades++; S.stats.trades++; S.stats.caravans++;
          a.rel[b.id] = b.rel[a.id] = r3(clamp((a.rel[b.id] || 0) + 0.01, -1, 1));
          if (R() < 0.2) ev('trade', `A caravan from ${a.short} brought ${q} ${GOODS[g]} to ${b.short}${back ? ` and loaded ${back} ${GOODS[h]} for home` : ''}.`, [a.leader, b.leader]);
        } else { const d = dipOf(byId[a.leader], b); a.rel[b.id] = b.rel[a.id] = r3(clamp((a.rel[b.id] || 0) + (d === 'rival' ? -0.02 : 0.02), -1, 1)); }
      }
      k.back = true; k.path = route(idx(k.x, k.y), a ? idx(a.cap.x, a.cap.y) : idx(k.x, k.y)) || []; k.t = S.t; continue;
    }
    if (a && a.alive) for (const g in k.goods) a.store[g] = r2(a.store[g] + k.goods[g]);
    k.done = true;
  }
  if (S.carts.some(k => k.done)) S.carts = S.carts.filter(k => !k.done);
}

/* ---------- land and stores, once a day ---------- */
function regrow() {
  const s = season();
  const farm = Object.values(S.nats).some(n => n.alive && hasTech(n, 'farming'));
  weather(); const wk = S.wx.k, dr = S.fx.drought > S.t, bu = S.fx.bumper > S.t;
  const fr = (s === 3 ? 0 : s === 2 ? 0.6 : 1.2) * (farm ? 1.4 : 1) * (wk === 'rain' ? 1.5 : wk === 'heat' ? 0.6 : wk === 'snow' ? 0 : 1) * (dr ? 0.25 : 1) * (bu ? 2 : 1), fw = 0.15, fs = 0.03, ff = s === 3 ? 0.15 : 0.35;
  for (let i = 0; i < N; i++) { const t = S.ter[i], cap = RESCAP[t]; if (S.res[i] >= cap) continue;
    S.res[i] = r2(Math.min(cap, S.res[i] + (t === FIELD ? fr : t === FOREST ? fw : t === STONE ? fs : t === WATER ? ff : 0))); }
  const sp = (s === 1 ? 0.992 : 0.996) - (wk === 'heat' ? 0.004 : 0), day = dayOf(S.t);
  const spoil = (st, pot, keep) => { const loss = (1 - sp) * (pot ? 0.4 : 1) * (keep ? 0.5 : 1); st.f = r2(st.f * (1 - loss)); };
  for (const id in S.hh) { const h = S.hh[id], m = byId[h.members[0]] || byId[h.kids[0]]; spoil(h.store, m && hasTech(natOf(m), 'pottery')); const cap = 150 * (h.members.length + h.kids.length) + 100; if (h.store.f > cap) h.store.f = cap; }
  spoil(S.camp.store);
  for (const id in S.nats) { const n = S.nats[id]; if (!n.alive) continue; const gr = natBld(n, 'granary'); const st = n.store, before = st.f; spoil(st, hasTech(n, 'pottery'), n.kday >= day - 1); if (gr) st.f = r2(before - (before - st.f) * 0.25); }
}
function snapshotHist() { const al = alive(); S.hist.push({ t: S.t, p: al.length, n: Object.values(S.nats).filter(n => n.alive).length, g: al.reduce((m, c) => Math.max(m, c.gen), 0) });
  if (S.hist.length > 300) S.hist = S.hist.filter((h, i) => i % 2 === 0 || i > S.hist.length - 40); }
/* weekly: the long-dead move to a compact archive (lineage kept), memories of the living are trimmed to what matters */
function prune() {
  const dead = S.cits.filter(c => !c.alive);
  if (dead.length > 220) { const drop = new Set(dead.slice(0, dead.length - 200).map(c => c.id));
    S.memorial = S.memorial || []; S.arch = S.arch || [];
    for (const c of dead) if (drop.has(c.id)) { S.arch.push([c.id, c.name, c.gen, yearOf(c.born), yearOf(c.died), c.p[0] || 0, c.p[1] || 0, c.partner || 0, c.nat || 0]); if (c.jr && c.jr.length) S.memorial.push({ name: c.name, gen: c.gen, born: yearOf(c.born), died: yearOf(c.died), cause: c.cause, jr: c.jr.slice(-2) }); }
    if (S.arch.length > 4000) S.arch.splice(0, S.arch.length - 4000);
    if (S.memorial.length > 40) S.memorial.splice(0, S.memorial.length - 40); S.cits = S.cits.filter(c => !drop.has(c.id)); for (const id of drop) delete byId[id]; touch(); }
  for (const c of alive()) {
    for (const k in c.rel) if (!byId[k] || !byId[k].alive) delete c.rel[k];
    const ks = Object.keys(c.rel);
    if (ks.length > 40) { const fam = new Set([String(c.partner), ...c.p.map(String), ...c.kids.map(String), String(c.mentor)]);
      const keep = new Set(ks.filter(k => !fam.has(k)).sort((a, b) => Math.abs(c.rel[b]) - Math.abs(c.rel[a]) || a - b).slice(0, 24));
      for (const k of ks) if (!fam.has(k) && !keep.has(k)) delete c.rel[k]; }
  }
  pruneSongs();
  for (const k in S.bonds) { const [x, y] = k.split('-'); if (!byId[x] || !byId[x].alive || !byId[y] || !byId[y].alive) delete S.bonds[k]; }
  for (const id in S.hh) { const h = S.hh[id]; h.kids = h.kids.filter(k => byId[k] && byId[k].alive); if (!h.members.length && !h.kids.length) { if (h.plan && S.bld[h.plan] && !S.bld[h.plan].done) S.bld[h.plan].gone = true; delete S.hh[id]; } }
  for (const id in S.bld) { const b = S.bld[id]; if (b.gone && S.t - b.at > YEAR * 3) delete S.bld[id]; else if (!b.done && S.t - b.at > YEAR * 6 && b.type === 'home') delete S.bld[id]; }
}
function step() {
  S.t++;
  const m = S.t % DAY;
  if (m === 0) regrow();
  const list = alive().slice();
  for (const c of list) if (c.alive) stepCit(c, ageOf(c));
  if (S.carts.length) stepCarts();
  if (m === 12) births();
  if (m === 18) nationChecks();
  if (m === 50) caravans();
  if (m === 30) rare();
  if (m === 40) songsDaily();
  if (S.t % (DAY * 7) === 30) { politics(); prune(); }
  if (S.t % SEASON === 0) snapshotHist();
  if (S.t % YEAR === 0) { const y = yearOf(S.t); if (y % 5 === 0) { const ns = Object.values(S.nats).filter(n => n.alive); ev('misc', `Year ${y}: ${alive().length} people${ns.length ? ' in ' + ns.length + ' nation' + (ns.length > 1 ? 's' : '') : ''}.`, []); } }
  if (!alive().length && !S.extinct) { S.extinct = true; ev('death', 'The last citizen is gone. The land is quiet.', [], 'extinct'); }
  if (S.extinct && alive().length) S.extinct = false;
}
function advance(state, n, hooks) { use(state); HK = hooks || {}; for (let i = 0; i < n; i++) step(); HK = {}; return state; }
/* ---------- v5: memories and moods ---------- */
function remember(c, k, v, w) { if (!c.mem) c.mem = []; c.mem.push({ t: S.t, k, v, w: w || 0 }); if (c.mem.length > 6) c.mem.shift(); }
function forgive(a, b) { if (a.mem) a.mem = a.mem.filter(m => !(m.w === b.id && m.v < 0 && m.k !== 'loss')); }
function grudge(a, b) { return !!(a.mem && a.mem.some(m => m.w === b.id && (m.k === 'quarrel' || m.k === 'theft') && S.t - m.t < 60 * DAY)); }
const OUT = { farmer: 1, fisher: 1, woodcutter: 1, mason: 1, builder: 1 };
function workMul(c, job) { const age = ageOf(c); return (0.85 + (c.mood || 50) / 400) * (age < 18 ? 0.75 : age > 60 ? 0.85 : 1) * (OUT[job] && S.wx.k === 'storm' ? 0.5 : OUT[job] && S.wx.k === 'heat' ? 0.85 : 1); }
const PRODN = { music: 'music pours out of this one', craft: 'clever hands that learn any craft', mind: 'a mind full of questions', heart: 'a heart big enough for the whole valley' };
const ILL = { cold: { n: 'a cold', d: [3, 5], sev: 1 }, fever: { n: 'a fever', d: [4, 8], sev: 1 }, flu: { n: 'the grey flu', d: [6, 12], sev: 2 }, injury: { n: 'an injury', d: [3, 8], sev: 1 } };
function sicken(c, k) { const I = ILL[k], med = hasTech(natOf(c), 'medicine'); c.ill = { k, sev: I.sev, until: S.t + Math.round((I.d[0] + R() * (I.d[1] - I.d[0])) * DAY * (med ? 0.7 : 1)) }; S.stats.illnesses++; remember(c, 'ill', -8); emo(c, 'ill'); }
function accident(c, job) { sicken(c, 'injury'); S.stats.accidents++; const part = pick(['ankle', 'wrist', 'back', 'knee']), where = { farmer: 'in the fields', fisher: 'on the slippery bank', woodcutter: 'in the forest', mason: 'at the quarry', builder: 'on the building site' }[job] || 'at work';
  ev('health', c.name + ' hurt their ' + part + ' ' + where + ' and is resting at home.', [c.id]); for (const o of nearby(c, 3, o => o.act && o.act.k === 'work')) { addAff(o, c, 0.03); addAff(c, o, 0.05); } }
/* once a sim day per citizen: illness, mood, aging, calling. Returns true if the citizen died. */
function daily(c, age, med) {
  if (c.ill) { if (S.t >= c.ill.until) { if (R() < 0.3) ev('health', c.name + ' recovered from ' + ILL[c.ill.k].n + '.', [c.id]); remember(c, 'well', 5); c.ill = 0; }
    else if (c.ill.sev >= 2 && age > 58 && R() < (med ? 0.004 : 0.012)) { die(c, 'passed away after a long illness'); return true; } }
  else { const s = season(); let p = 0.0009 * (s === 3 ? 2.2 : s === 2 ? 1.3 : 1) * (c.n.f < 30 ? 2 : 1) * (age > 65 ? 1.7 : age < 5 ? 1.4 : 1);
    p += Math.min(3, nearby(c, 1, o => o.ill && o.ill.k !== 'injury').length) * 0.004; if (R() < p) { const r = R(); sicken(c, r < 0.6 ? 'cold' : r < 0.9 ? 'fever' : 'flu'); if (c.ill.sev >= 2 || R() < 0.12) ev('health', c.name + ' came down with ' + ILL[c.ill.k].n + '.', [c.id]); } }
  // mood: needs, weather, company, memories, personality
  let m = 50 + (c.n.f - 50) * 0.25 + (c.n.s - 50) * 0.2 + (c.n.e - 50) * 0.1 + (c.tr.gen + c.tr.coop - c.tr.agg) * 6 + (WXM[S.wx.k] || 0);
  for (const e of c.mem || []) { const k = 1 - (S.t - e.t) / (30 * DAY); if (k > 0) m += e.v * k; }
  if (c.ill) m -= 12; const p0 = byId[c.partner]; if (p0 && p0.alive) m += 5; const n = natOf(c); if (n && n.famine) m -= 10; if (festivalFor(c)) m += 8; if (S.fx.comet > S.t) m += c.tr.cur > 0.5 ? 6 : c.tr.agg > 0.6 ? -4 : 2;
  c.mood = r2(clamp((c.mood || 50) * 0.6 + m * 0.4, 0, 100));
  if (c.mood < 22 && R() < 0.2) emo(c, 'sad');
  // aging: skills fade slowly after 55, wisdom grows
  if (age > 55 && c.sk) { const f = 1 - 0.00006 * (age - 55) / 10; for (const k in c.sk) c.sk[k] = r4(c.sk[k] * f); c.edu = r4(Math.min(1, c.edu + 0.00004)); }
  // once a year: a change of calling
  if (age >= 20 && age < 60 && dayOf(S.t) % YDAYS === c.id % YDAYS && R() < 0.3) {
    const fit = { farmer: c.sk.f + 0.1, woodcutter: c.sk.w, mason: c.sk.s - 0.05, musician: c.mus * 0.9 + c.tr.gen * 0.1, scholar: c.tr.cur * 0.5 + c.edu * 0.6, teacher: c.edu * 0.7 + c.tr.coop * 0.3, smith: c.sk.s * 0.6 + c.tr.amb * 0.3, trader: c.tr.amb * 0.5 + c.tr.coop * 0.3 };
    let best = '', bv = -9; for (const k in fit) { const v = fit[k] + R() * 0.25; if (v > bv) { bv = v; best = k; } }
    const old = c.call || c.job; if (best && best !== old && (c.mood < 50 || R() < 0.4) && callOk(c, n, best)) { c.call = best; S.stats.careers++; remember(c, 'calling', 6); if (R() < 0.6) ev('career', c.name + (old ? ' gave up being a ' + old + ' to become a ' + best : ' decided to become a ' + best) + '.', [c.id]); }
  }
  return false;
}
const WXM = { clear: 4, cloud: 0, rain: -2, storm: -8, snow: -3, heat: -5, fog: -1 };
function musicianOk(n, c, keep) { if (!n) return false; const ms = members(n).length; return ms >= 8 && n.store.f > ms * 3 && ((n.jc && n.jc.musician) || 0) - (keep && c.job === 'musician' ? 1 : 0) < 1 + ((ms / 15) | 0); }
function callOk(c, n, j) { j = j || c.call; if (!j) return false; if (GPRED[j]) return true; if (j === 'musician') return musicianOk(n, c, true); return !!workplace(j, n); }
/* ---------- v5: songs ---------- */
const SW1 = ['River', 'Harvest', 'Lantern', 'Stone', 'Morning', 'Ember', 'Willow', 'Starlight', 'Rain', 'Hearth', 'Meadow', 'Moon', 'Wind', 'Honey', 'Winter', 'Golden', 'Hill', 'Swallow'];
const SW2 = { joy: ['Dance', 'Reel', 'Jig'], calm: ['Air', 'Lullaby', 'Waltz'], sad: ['Lament', 'Ballad'], work: ['Work Song', 'Chant'], love: ['Serenade', 'Song'], hymn: ['Hymn', 'Psalm'] };
const MOODS = ['joy', 'calm', 'sad', 'work', 'love', 'hymn'];
function makeSong(rnd, by, byName, nat, mood, name, t, ly) {
  const pk = a => a[Math.floor(rnd() * a.length)];
  const sc = mood === 'sad' ? 1 : mood === 'joy' || mood === 'work' ? (rnd() < 0.5 ? 2 : 0) : rnd() < 0.3 ? 1 : 0;
  let d = pk([0, 2, 4]), n = '', r = '';
  for (let i = 0; i < 16; i++) { if (i >= 8 && i < 12) { n += n[i - 8]; r += r[i - 8]; continue; } if (i === 15) d = 0; else d = clamp(d + pk([-2, -1, -1, 1, 1, 2, 0, 3, -3]), 0, 9); n += d; r += pk(mood === 'sad' || mood === 'hymn' ? ['2', '2', '3', '1'] : ['1', '1', '2', '1', '2']); }
  const bpm = mood === 'joy' ? 120 + Math.floor(rnd() * 30) : mood === 'work' ? 100 + Math.floor(rnd() * 20) : mood === 'sad' || mood === 'hymn' ? 66 + Math.floor(rnd() * 16) : 80 + Math.floor(rnd() * 20);
  const w = pk(SW1).toLowerCase();
  const LY = { joy: 'Dance by the ' + w + ', the harvest is home', calm: 'Sleep now, little one, the ' + w + ' is still', sad: 'The ' + w + ' remembers what we lost', work: 'Swing and sing, the ' + w + ' will give', love: 'Your hand in mine beneath the ' + w, hymn: 'Keep us, ' + w + ', through the dark' };
  const s = { id: S.sid++, name, by, bn: byName, nat, t, m: mood, k: Math.floor(rnd() * 12), bpm, sc, n, r, ly: ly || LY[mood], kn: 0, pk: 0, hit: 0, ns: nat ? [nat] : [] };
  S.songs[s.id] = s; return s;
}
function compose(c, forced) {
  const n = natOf(c), recent = (c.mem || []).filter(e => S.t - e.t < 40 * DAY).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0], fn = festivalFor(c);
  let mood = pick(MOODS), name = '';
  const who = recent && recent.w && byId[recent.w] ? byId[recent.w].name : '';
  if (recent && recent.k === 'loss' && who) { mood = 'sad'; name = 'Lament for ' + who; }
  else if (recent && recent.k === 'birth' && who) { mood = 'calm'; name = 'Lullaby for ' + who; }
  else if (recent && recent.k === 'wed' && who) { mood = 'love'; name = pick(['Song for ', 'Serenade for ', 'Ballad of ']) + who; }
  else if (fn && fn.fest) { mood = 'joy'; name = 'The ' + fn.fest.name + ' Dance'; }
  else if (S.fx.drought > S.t) { mood = 'hymn'; name = 'Prayer for Rain'; }
  else if (S.fx.comet > S.t) { mood = pick(['hymn', 'calm']); name = "The Comet's Tail"; }
  else if (S.wx.k === 'storm') { mood = 'sad'; name = 'After the Storm'; }
  else if (c.stranger && R() < 0.5) { mood = 'calm'; name = 'Song of the Far Hills'; }
  else name = 'The ' + pick(SW1) + ' ' + pick(SW2[mood]);
  if (Object.values(S.songs).some(x => x.name === name)) name = name + ' ' + ['II', 'III', 'IV', 'V', 'VI'][Math.min(4, Object.values(S.songs).filter(x => x.name.startsWith(name)).length - 1)];
  const sg = makeSong(R, c.id, c.name, c.nat, mood, name, S.t);
  learnSong(c, sg.id, true); S.stats.songs++; remember(c, 'song', 6);
  ev('song', c.name + ' composed "' + name + '"' + (forced ? ', inspired by a gift from the sky' : '') + '.', [c.id]); say(c, '\u266a ' + sg.ly + ' \u266a', null); emo(c, 'music');
  return sg;
}
function learnSong(o, id, fav) { if (!o.songs) o.songs = []; const i = o.songs.indexOf(id); if (i >= 0) { if (fav && i) { o.songs.splice(i, 1); o.songs.unshift(id); } return false; } if (fav) o.songs.unshift(id); else o.songs.splice(Math.min(1, o.songs.length), 0, id); if (o.songs.length > 4) o.songs.pop(); return true; }
function pickSong(c) { const ok = (c.songs || []).filter(id => S.songs[id]); if (ok.length) return R() < 0.6 ? ok[0] : pick(ok); const t = topSong(natOf(c)); if (t) { if (R() < 0.1) learnSong(c, t.id); return t.id; } return 0; }
function topSong(n) { let best = null; for (const id in S.songs) { const sg = S.songs[id]; if (n && !(sg.ns || []).includes(n.id)) continue; if (!best || (sg.kn || 0) > (best.kn || 0)) best = sg; } return best; }
function playMusic(c, a, r, p) {
  const sg = S.songs[a.song]; const ls = nearby(c, r, o => !o.in && o.act && o.act.k !== 'sleep');
  for (const o of ls) { o.n.s = Math.min(100, o.n.s + 1.5); o.mood = Math.min(100, (o.mood || 50) + 0.3); if (sg && R() < p * (0.5 + (o.mus || 0))) learnSong(o, sg.id); }
  if (sg && R() < 0.04) say(c, '\u266a ' + sg.ly + ' \u266a', null);
  return ls.length;
}
function carrySong(a, b) { if (R() > 0.5) return; const sg = topSong(a); if (!sg || (sg.ns || []).includes(b.id)) return; const ms = members(b); if (!ms.length) return; for (let i = 0; i < 3; i++) learnSong(pick(ms), sg.id); ev('song', 'A caravan from ' + a.short + ' carried "' + sg.name + '" to ' + b.short + '.', [], 'spread'); }
function songsDaily() {
  const al = alive(), cnt = {}, nn = {};
  for (const c of al) for (const id of c.songs || []) { cnt[id] = (cnt[id] || 0) + 1; if (c.nat) (nn[id] = nn[id] || {})[c.nat] = 1; }
  // a hit is genuinely rare: a majority of the valley knows it, it crossed into a second nation when several exist,
  // and each nation (and the valley as a whole) gets at most about one new hit per sim year
  const need = Math.max(12, Math.floor(al.length / 2) + 1), natsAlive = Object.values(S.nats).filter(n => n.alive).length;
  const recent = {}; let recentAll = 0;
  for (const id in S.songs) { const h = S.songs[id]; if (h.hit && S.t - h.hit < YEAR) { recent[h.nat || 0] = 1; recentAll++; } }
  for (const id in S.songs) { const sg = S.songs[id]; sg.kn = cnt[id] || 0; sg.pk = Math.max(sg.pk || 0, sg.kn);
    const ns = Object.keys(nn[id] || {}).map(Number); for (const x of ns) if (!sg.ns.includes(x)) { sg.ns.push(x); const to = S.nats[x], fr = S.nats[sg.nat]; if (to && fr && sg.ns.length === 2) ev('song', '"' + sg.name + '" spread from ' + fr.short + ' to ' + to.short + '.', [], 'spread'); }
    if (!sg.hit && !sg.anthem && sg.kn >= need && (natsAlive < 2 || ns.length >= 2) && !recent[sg.nat || 0] && recentAll < Math.max(1, natsAlive)) { recent[sg.nat || 0] = 1; recentAll++; sg.hit = S.t; S.stats.hits++; const by = byId[sg.by]; ev('song', '\u266a "' + sg.name + '" by ' + sg.bn + ' is the song everyone is humming' + (by && !by.alive ? ', long after its composer passed' : '') + '.', [sg.by], 'hit'); } }
}
function pruneSongs() {
  for (const id in S.songs) { const sg = S.songs[id]; if (!sg.kn && !sg.hit && !sg.anthem && S.t - sg.t > YEAR / 2) delete S.songs[id]; }
  const ids = Object.keys(S.songs); if (ids.length > 150) { const drop = ids.map(id => S.songs[id]).filter(x => !x.hit && !x.anthem).sort((a, b) => a.kn - b.kn || a.t - b.t).slice(0, ids.length - 150); for (const x of drop) delete S.songs[x.id]; }
  for (const c of alive()) if (c.songs) c.songs = c.songs.filter(id => S.songs[id]);
}
/* ---------- v5: weather ---------- */
const WX = { clear: { n: 'Clear skies', i: '\u2600\ufe0f' }, cloud: { n: 'Cloudy', i: '\u2601\ufe0f' }, rain: { n: 'Rain', i: '\ud83c\udf27\ufe0f' }, storm: { n: 'Storm', i: '\u26c8\ufe0f' }, snow: { n: 'Snow', i: '\u2744\ufe0f' }, heat: { n: 'Heatwave', i: '\ud83e\udd75' }, fog: { n: 'Fog', i: '\ud83c\udf2b\ufe0f' } };
const WXT = [{ clear: 35, cloud: 20, rain: 30, storm: 7, fog: 8 }, { clear: 50, cloud: 15, rain: 15, storm: 8, heat: 12 }, { clear: 30, cloud: 25, rain: 25, storm: 8, fog: 12 }, { clear: 25, cloud: 25, snow: 35, storm: 5, fog: 10 }];
function weather() {
  const d = dayOf(S.t); if (S.wx.force && S.wx.d >= d) return;
  const tb = Object.assign({}, WXT[season()]); if (S.fx.drought > S.t) { tb.rain = 0; tb.storm = 0; tb.heat = (tb.heat || 0) + 25; }
  if (S.wx.k && tb[S.wx.k]) tb[S.wx.k] += 25; // weather tends to last a few days
  let tot = 0; for (const k in tb) tot += tb[k]; let r = R() * tot, k0 = 'clear'; for (const k in tb) { r -= tb[k]; if (r <= 0) { k0 = k; break; } }
  const was = S.wx.k; S.wx = { k: k0, d };
  if (k0 === 'storm' && was !== 'storm' && R() < 0.35) ev('weather', pick(['A storm rolled over the valley; everyone ran for cover.', 'Thunder over the hills: work stopped early and families huddled at home.']), []);
  if (k0 === 'heat' && was !== 'heat' && R() < 0.3) ev('weather', 'A heatwave settled on the valley.', []);
}
/* ---------- v5: rare events (all from the seeded stream) ---------- */
function rare() {
  const s = season(), y = 1 / YDAYS, ns = Object.values(S.nats).filter(n => n.alive), al = alive(), R1 = (tag, text, ids) => { S.stats.rare++; ev('rare', text, ids || [], tag || 'rare'); };
  if (S.fx.drought && S.t >= S.fx.drought) { S.fx.drought = 0; S.wx = { k: 'rain', d: dayOf(S.t) }; ev('weather', 'The drought broke: rain at last!', []); }
  else if (!S.fx.drought && s === 1 && R() < 1.2 * y) { S.fx.drought = S.t + (12 + Math.floor(R() * 14)) * DAY; R1('rare', 'A drought settled over the valley: no rain, and the fields are thirsty.'); }
  if (!(S.fx.bumper > S.t) && s === 2 && R() < 1.1 * y) { S.fx.bumper = S.t + 20 * DAY; for (const n of ns) n.store.f = r2(Math.min(natCap(n), n.store.f + members(n).length * 8)); R1('rare', 'A bumper harvest! The fields are heavy with grain this year.'); }
  if (s === 0 && R() < 0.5 * y) { let k = 0; for (let i = 0; i < N; i++) if (S.ter[i] === FIELD && fishAdj[i] >= 0) { S.res[i] = 0; k++; } if (k) R1('rare', 'The river flooded the low fields. Everyone reached higher ground; the crops will regrow.'); }
  if (R() < (al.length === 0 ? 8 : al.length < 20 ? 1.5 : 0.6) * y) arrive(al.length < 5 ? 2 : 1);
  if (!(S.fx.comet > S.t) && R() < 0.15 * y) { S.fx.comet = S.t + 4 * DAY; for (const c of al) remember(c, 'comet', c.tr.cur > 0.5 ? 8 : c.tr.agg > 0.6 ? -4 : 3); R1('rare', 'A comet blazed across the night sky. The curious stayed up all night; some called it an omen.'); }
  if (ns.length && R() < 0.5 * y) { const n = pick(ns); const ms = adults(n); if (n.rt && !n.tech[n.rt] && ms.length) { const f = pick(ms); n.prog[n.rt] = r3((n.prog[n.rt] || 0) + TECH[n.rt].cost * 0.35); R1('rare', f.name + ' found ' + pick(['an old ruin covered in carvings', 'a vein of bright copper ore', 'a cave full of strange crystals', 'seeds of a hardy wild grain', 'a buried clay tablet']) + '. ' + n.short + ' is closer to ' + TECH[n.rt].name + '.', [f.id]); } }
  if (ns.length && R() < 0.35 * y * ns.length) { const n = pick(ns), L = byId[n.leader]; if (L && L.alive) { for (const m of members(n)) if (m !== L) addAff(m, L, -0.12); remember(L, 'scandal', -12); const early = R() < 0.5; if (early) n.nextElection = Math.min(n.nextElection, S.t + 2 * DAY);
      R1('scandal', 'Scandal in ' + n.short + ': ' + L.name + ' ' + pick(['was caught taking honey cakes from the granary', 'gave the best fields to their own family', 'broke a promise to the elders', 'was overheard mocking the council']) + '.' + (early ? ' The people demand an early vote.' : ''), [L.id]); } }
  if (R() < 0.4 * y) { const single = al.filter(c => !c.partner && ageOf(c) >= 17 && ageOf(c) <= 45);
    for (const C of single) { const su = single.filter(o => o !== C && aff(o, C) > 0.2 && !(o.p.length && o.p.some(x => C.p.includes(x)))); if (su.length < 2) continue; const [A, B] = su.slice(0, 2);
      addAff(A, B, -0.25); addAff(B, A, -0.25); S.bonds[bondKey(A, B)] = 'rivals'; const win = aff(C, A) + R() * 0.3 > aff(C, B) + R() * 0.3 ? A : B, lose = win === A ? B : A;
      C.rel[win.id] = Math.max(aff(C, win), 0.5); win.rel[C.id] = Math.max(aff(win, C), 0.5); remember(lose, 'heartbreak', -15, C.id);
      R1('rare', 'Love triangle: ' + A.name + ' and ' + B.name + ' both fell for ' + C.name + '. ' + C.name + ' chose ' + win.name + '; ' + lose.name + ' took it hard.', [C.id, A.id, B.id]); tryPair(C, win); break; } }
  if (s === 3 && R() < 0.8 * y && al.length > 10) { let k = 0; for (const c of al) if (!c.ill && R() < 0.1) { sicken(c, R() < 0.3 ? 'flu' : 'fever'); k++; } if (k) R1('rare', 'A winter fever went around: ' + k + ' people are in bed.'); }
}
function arrive(k) {
  for (let j = 0; j < k; j++) {
    let x = 0, y = 0; for (let t = 0; t < 30; t++) { const e = Math.floor(R() * 4); x = e === 0 ? 1 : e === 1 ? W - 2 : 1 + Math.floor(R() * (W - 2)); y = e === 2 ? 1 : e === 3 ? H - 2 : 1 + Math.floor(R() * (H - 2)); if (S.ter[idx(x, y)] !== WATER && route(idx(x, y), idx(S.camp.x, S.camp.y))) break; }
    const tr = {}; for (const k2 of TR) tr[k2] = r3(0.1 + R() * 0.8);
    const c = newCit({ name: newName(), col: mixCol(pick(PAL), pick(PAL)), tr, born: S.t - Math.round((18 + R() * 20) * YEAR), gen: 1, x, y });
    c.stranger = 1; c.sk = seedSkills(c); c.edu = r3(c.tr.cur * 0.3); c.n.f = 70; S.stats.strangers++;
    for (const o of nearby(c, 30).slice(0, 12)) { c.rel[o.id] = r3((simil(c, o) - 0.5) * 0.4); }
    const gift = R() < 0.5;
    ev('rare', 'A stranger named ' + c.name + ' wandered in from beyond the hills' + (gift ? ', humming a tune nobody here knows' : ', looking for a new home') + '.', [c.id], 'rare'); S.stats.rare++;
    if (gift) compose(c);
  }
}
/* ---------- v5: hunger and migration ---------- */
function famineCheck(n, ms) {
  if (!ms.length) return; const hungry = ms.filter(c => c.n.f < 20 || c.hungry > 0).length, bad = hungry >= Math.max(3, ms.length * 0.3) && n.store.f < ms.length * 2;
  if (bad && !n.famine) { n.famine = S.t; ev('famine', 'Food is running short in ' + n.short + ': ' + hungry + ' of ' + ms.length + ' people are going hungry.', n.leader ? [n.leader] : [], 'famine'); }
  else if (!bad && n.famine && S.t - n.famine > 3 * DAY) { n.famine = 0; ev('famine', 'The hunger in ' + n.short + ' has eased.', []); }
}
function migrateCheck(n, ms) {
  if (R() > 0.03) return; const others = Object.values(S.nats).filter(o => o.alive && o !== n); if (!others.length) return;
  const cand = ms.filter(c => ageOf(c) >= 18 && ageOf(c) < 60 && c.id !== n.leader); if (!cand.length) return; const c = pick(cand), L = byId[n.leader];
  if (!(c.mood < 40 || n.famine || (L && aff(c, L) < -0.1))) return;
  const score = o => { const m = members(o).slice(0, 20); let s0 = 0; for (const x of m) s0 += aff(c, x); return (m.length ? s0 / m.length : 0) - (o.famine ? 1 : 0) + Math.min(0.2, o.store.f / Math.max(1, members(o).length) * 0.004) - ((n.ties[o.id] === 'rivals') ? 0.1 : 0); };
  let best = null, bs = score(n) + 0.03; for (const o of others) { const v = score(o); if (v > bs) { bs = v; best = o; } } if (!best) return;
  const p = byId[c.partner]; if (p && p.alive && L && aff(p, L) > 0.3 && !n.famine) return;
  const fam = [c]; if (p && p.alive) fam.push(p); const hh = hhOf(c); if (hh) for (const k of hh.kids) { const kk = byId[k]; if (kk && kk.alive && ageOf(kk) < 16) fam.push(kk); }
  if (hh && hh.home && S.bld[hh.home]) { const b = S.bld[hh.home]; if (dist2(b, best.cap) > 64) { b.gone = true; hh.home = 0; hh.plan = 0; } }
  for (const x of fam) { setNat(x, best.id); x.jd = -1; } S.stats.migrations++; remember(c, 'move', 4);
  ev('migrate', fam.map(x => x.name).slice(0, 4).join(', ') + (fam.length > 4 ? ' and family' : '') + ' left ' + n.short + ' for ' + best.short + (n.famine ? ', fleeing hunger.' : c.mood < 40 ? ', hoping for a happier life.' : ', unhappy with ' + (L ? L.name : 'the leader') + '.'), fam.map(x => x.id), 'migrate');
}
/* ---------- v5: wishes (the user acting on the world). Validated; randomness from the seeded stream. ---------- */
const WISH_WX = ['clear', 'rain', 'storm', 'snow', 'heat', 'fog', 'cloud'];
function intervene(state, w) {
  use(state); if (!w || typeof w !== 'object') return { ok: false, error: 'not a wish' };
  const c = byId[+w.id], n = S.nats[+w.nat], live = c && c.alive; let text = '', ids = [];
  switch (w.k) {
    case 'gift': if (!live) return { ok: false, error: 'unknown citizen' }; { const hh = hhOf(c); (hh ? hh.store : c.inv).f = r2((hh ? hh.store : c.inv).f + 20); c.tok = Math.min(3, (c.tok || 0) + 1); remember(c, 'blessed', 14); c.n.s = Math.min(100, c.n.s + 20); emo(c, 'gift');
      text = 'A basket of honey cakes and a carved flute appeared at ' + c.name + "'s door. Nobody saw who left it."; ids = [c.id]; } break;
    case 'bless': if (!live) return { ok: false, error: 'unknown citizen' }; { const was = c.ill; c.ill = 0; c.n.e = 100; c.n.f = Math.max(c.n.f, 80); remember(c, 'blessed', 16); emo(c, 'hug');
      text = c.name + (was ? ' woke up healed, as if by a blessing.' : ' felt a warm blessing settle over them.'); ids = [c.id]; } break;
    case 'muse': if (!live || ageOf(c) < 8) return { ok: false, error: 'unknown or too young' }; { const sg = compose(c, true); return done(state, w, 'The sky inspired ' + c.name + ' to write "' + sg.name + '".', [c.id]); }
    case 'weather': if (!WISH_WX.includes(w.w)) return { ok: false, error: 'unknown weather' }; S.wx = { k: w.w, d: dayOf(S.t), force: 1 }; text = 'The sky turned: ' + WX[w.w].n.toLowerCase() + ' today, by a wish from above.'; break;
    case 'festival': if (!n || !n.alive) return { ok: false, error: 'unknown nation' }; if (n.fest && S.t < n.fest.until) return { ok: false, error: 'already celebrating' }; startFestival(n, 'at a wish from the sky'); return done(state, w, '', []);
    case 'name': { if (!live || ageOf(c) > 1 || c.named) return { ok: false, error: 'only an unnamed baby under one year can be named' }; let nm = String(w.name || '').trim().replace(/\s+/g, ' ');
      if (!/^[A-Za-z][A-Za-z' -]{1,13}$/.test(nm)) return { ok: false, error: 'names are 2-14 letters' }; nm = nm.charAt(0).toUpperCase() + nm.slice(1).toLowerCase(); if (alive().some(o => o.name === nm)) return { ok: false, error: 'name taken' };
      const old = c.name; c.name = nm; c.named = 1; text = 'The sky named a newborn: ' + old + ' will be called ' + nm + '.'; ids = [c.id]; break; }
    case 'stranger': arrive(1); return done(state, w, '', []);
    default: return { ok: false, error: 'unknown wish' };
  }
  return done(state, w, text, ids);
}
function done(state, w, text, ids) { if (text) ev('wish', text, ids, 'wish'); S.stats.wishes = (S.stats.wishes || 0) + 1; S.wishes = S.wishes || []; S.wishes.push({ t: S.t, k: w.k, text: text || (S.events[S.events.length - 1] || {}).text || '' }); if (S.wishes.length > 30) S.wishes.shift(); touch(); return { ok: true, text: text || (S.events[S.events.length - 1] || {}).text }; }
/* ---------- v5: health and notable events, for alerts.js and the in-app feed (read only) ---------- */
const INTERESTING = { hit: 1, spread: 1, remembered: 1, prodigy: 1, nation: 1, election: 1, leader: 1, rare: 1, scandal: 1, rivalry: 1, record: 1, migrate: 1, wish: 1, extinct: 1 };
function simDate(t) { return 'Year ' + yearOf(t) + ', ' + SEASONS[Math.floor((t % YEAR) / SEASON)] + ', day ' + ((dayOf(t) % YDAYS) + 1) + ', ' + clock(t); }
function alerts(state, o) {
  o = o || {}; use(state);
  const now = o.now || Date.now(), anchor = o.anchor || { t: state.t, real: state.realAt || now }, realOf = t => anchor.real + (t - anchor.t) * TICK_MS;
  const wrong = [], interesting = [], Wr = (kind, text) => wrong.push({ kind, text, date: simDate(S.t) });
  try {
    if (!o.noStale) { const last = state.servedAt || state.realAt || 0, h = (now - last) / 3600000; if (h > (o.staleHours || 2)) Wr('stale', 'The live world has not been saved for ' + h.toFixed(1) + ' hours: the server tick is late.'); }
    const tl = state.tickLog || []; if (tl.length >= 3) { const a = tl[tl.length - 3], b = tl[tl.length - 1]; if (b.t === a.t && b.at - a.at > 1800000) Wr('stuck', 'The world clock did not move in the last three ticks.'); }
    const bad = new Set(); if (!Number.isFinite(state.t) || !Number.isFinite(state.r)) bad.add('clock or random state');
    for (const c of S.cits) if (c.alive && (!c.n || ![c.n.f, c.n.e, c.n.s, c.x, c.y].every(Number.isFinite))) bad.add('a citizen with broken numbers');
    for (const id in S.nats) { const n = S.nats[id]; if (n.alive && ![n.store.f, n.store.w, n.store.s].every(v => Number.isFinite(v) && v >= 0)) bad.add('a nation store'); }
    if (bad.size) Wr('state', 'The saved world has errors: ' + [...bad].slice(0, 3).join(', ') + '.');
    const al = alive(), pop = al.length;
    if (!pop) Wr('extinct', 'Nobody is left alive in the valley.');
    else { if (pop < 15) Wr('population', 'Only ' + pop + ' people are left; the population could collapse.');
      const ago = (S.hist || []).filter(h => h.t <= S.t - YEAR).pop(); if (ago && pop < ago.p * 0.75) Wr('population', 'The population fell from ' + ago.p + ' to ' + pop + ' in a year.');
      let fert = 0; for (const id in S.hh) { const h = S.hh[id]; if (h.members.length === 2 && h.members.every(m => byId[m] && byId[m].alive && ageOf(byId[m]) >= 18 && ageOf(byId[m]) <= 44)) fert++; }
      if (!fert && pop < 40) Wr('population', 'No couple can have children right now: extinction risk.'); }
    for (const id in S.nats) { const n = S.nats[id]; if (n.alive && n.famine) { const ms = members(n); Wr('famine', 'Famine in ' + n.short + ': ' + ms.filter(c => c.n.f < 20).length + ' of ' + ms.length + ' people are going hungry.'); } }
    const ai = state.ai || {}; if (ai.error && ai.errAt && now - ai.errAt < 6 * 3600000 && ai.mode !== 'model') Wr('ai', 'AI planning calls are failing: ' + String(ai.error).slice(0, 100));
  } catch (e) { Wr('state', 'Checking the world failed: ' + String(e && e.message || e).slice(0, 100)); }
  const since = o.since !== undefined ? o.since : now - 86400000;
  for (const e of S.events) { if (!e.tag || !INTERESTING[e.tag]) continue; const at = realOf(e.t); if (at <= since || at > now + 60000) continue; interesting.push({ kind: e.tag, text: e.text, date: simDate(e.t), at: new Date(at).toISOString() }); }
  return { checkedAt: new Date(now).toISOString(), world: { year: yearOf(S.t), date: simDate(S.t), population: alive().length, nations: Object.values(S.nats).filter(n => n.alive).length, weather: S.wx.k }, wrong, interesting };
}
function thoughtOf(c) {
  if (c.ai && c.ai.until >= S.t && c.ai.think) return c.ai.think;
  if (c.ill) return 'I just want this ' + (c.ill.k === 'injury' ? 'pain' : 'fever') + ' to pass.';
  const m = (c.mem || []).filter(e => S.t - e.t < 30 * DAY).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0], w = m && byId[m.w] ? byId[m.w].name : '';
  if (m) { const T = { loss: 'I miss ' + w + ' every day.', birth: 'Little ' + w + ' changes everything.', wed: 'Life with ' + w + ' feels right.', gift: w + ' was so kind to me.', quarrel: 'I am still angry at ' + w + '.', theft: w + ' stole from me. I will not forget.', song: 'A new tune keeps playing in my head.', blessed: 'Something wonderful watched over me.', comet: 'That comet... what did it mean?', heartbreak: 'Why did ' + w + ' not choose me?', calling: 'A new path. I hope I chose well.', scandal: 'They all whisper about me now.', ill: 'I hate being sick.', well: 'Good to be on my feet again.', move: 'A new home, a new start.' }; if (T[m.k]) return T[m.k]; }
  if (c.n.f < 30) return 'So hungry.'; if (c.mood < 30) return 'Everything feels grey lately.'; if (c.songs && c.songs[0] && S.songs[c.songs[0]] && R0(c) < 0.4) return 'Humming "' + S.songs[c.songs[0]].name + '".';
  return c.mood > 70 ? 'What a good day.' : 'Just another day in the valley.';
}
const R0 = c => hh01(c.id, Math.floor(S.t / 36));

/* ---------- AI intents ---------- */
const JR_KEEP = 5, JR_CHARS = 300;
const GOALS = ['food', 'wood', 'stone', 'build', 'social', 'explore', 'rest', 'teach', 'learn', 'trade', 'gift', 'reconcile', 'invent', 'festival', 'music'];
const HOBBY_OK = HOBBIES;
const DIPLO = ['ally', 'trade', 'share', 'rival'];
function applyIntents(state, list, untilTicks, meta) {
  use(state);
  let applied = 0;
  for (const a of list || []) {
    const c = byId[a.id]; if (!c || !c.alive) continue;
    const say = (Array.isArray(a.say) ? a.say : a.say ? [a.say] : []).map(s => String(s).replace(/\s+/g, ' ').trim().slice(0, 90)).filter(Boolean).slice(0, 3);
    const laws = {}; if (a.laws && typeof a.laws === 'object') for (const k in a.laws) if (LAWS[k]) laws[k] = a.laws[k] > 0 ? 1 : -1;
    c.ai = { goal: GOALS.includes(a.goal) ? a.goal : '', talk: byId[a.talk] && a.talk !== c.id ? +a.talk : 0, say, reply: a.reply ? String(a.reply).slice(0, 70) : '',
      pair: byId[a.pair] && a.pair !== c.id ? +a.pair : 0, vote: byId[a.vote] ? +a.vote : 0, laws, propose: LAWS[a.propose] ? a.propose : '', until: S.t + untilTicks, think: a.think ? String(a.think).slice(0, 120) : '' };
    const n = natOf(c), tg = +a.target;
    c.ai.target = byId[tg] && byId[tg].alive && tg !== c.id ? tg : 0;
    c.ai.invent = n && typeof a.invent === 'string' && TECH[a.invent] && availTech(n).includes(a.invent) ? a.invent : '';
    c.ai.hits = 0; c.ai.hobby = HOBBIES.includes(a.hobby) ? a.hobby : ''; c.jd = -1;
    if (n && n.leader === c.id && a.diplo && typeof a.diplo === 'object') { const d = {}; for (const k in a.diplo) { const o = S.nats[k]; if (o && o.alive && o.id !== n.id && DIPLO.includes(a.diplo[k])) { d[o.id] = a.diplo[k]; mark(n, o, a.diplo[k]); } } if (Object.keys(d).length) c.ai.diplo = d; }
    if (c.ai.goal === 'festival' && !(n && n.leader === c.id)) c.ai.goal = 'social';
    const jl = (Array.isArray(a.journal) ? a.journal : a.journal ? [a.journal] : []).map(x => String(x).replace(/\s+/g, ' ').trim().replace(/^(Y\d+:\s*)+/, '')).filter(Boolean).slice(0, 2).join(' ').slice(0, JR_CHARS);
    if (jl) { c.jr = c.jr || []; c.jr.push({ t: S.t, text: jl }); if (c.jr.length > JR_KEEP) c.jr.splice(0, c.jr.length - JR_KEEP); }
    applied++;
  }
  S.ai = Object.assign(S.ai || {}, meta || {}, { applied, at: S.t });
  return applied;
}
/* a citizen's last journal entries (oldest first), for prompts */
function journalOf(state, id, n, chars) { use(state); const c = byId[id]; return c && c.jr ? c.jr.slice(-(n || JR_KEEP)).map(e => ({ y: yearOf(e.t), text: chars ? e.text.slice(0, chars) : e.text })) : []; }
/* mirror-test answers: {y, t, id, name, role, q, a, round, model} */
function recordMirror(state, entries, meta) {
  use(state); state.mirror = state.mirror || [];
  const round = ((state.mirror[state.mirror.length - 1] || {}).round || 0) + 1; let n = 0;
  for (const e of entries || []) { const c = byId[e.id]; if (!c || !e.a) continue;
    state.mirror.push({ y: yearOf(S.t), t: S.t, id: c.id, name: c.name, role: e.role || 'citizen', q: String(e.q || '').slice(0, 200), a: String(e.a).replace(/\s+/g, ' ').trim().slice(0, 900), round, model: (meta && meta.model) || '' }); n++; }
  if (state.mirror.length > 60) state.mirror.splice(0, state.mirror.length - 60);
  return n;
}
const ACTN = { sleep: 'asleep', eat: 'eating', work: 'working', fetch: 'fetching materials', deliver: 'delivering materials', deposit: 'storing goods', school: 'at school', play: 'playing', fest: 'at the festival', hobby: '', seek: 'looking for someone', idle: 'resting' };
function doing(c) { const a = c.act; if (c.wait > S.t && c.face) return 'talking with ' + ((byId[c.face] || {}).name || 'someone'); if (!a) return 'idle'; if (a.k === 'hobby') return a.h; if (a.k === 'work') return a.job; return ACTN[a.k] || a.k; }
const clock = t => { const m = Math.floor((t % DAY) * 10), h = Math.floor(m / 60); return `${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
/* compact view of the world for the model; full lines only for the citizens being decided for (opts.ids) */
function brief(state, opts) {
  use(state);
  const al = alive(), ids = opts && opts.ids ? new Set(opts.ids) : null;
  const nats = Object.values(S.nats).filter(n => n.alive).map(n => ({ id: n.id, name: n.name, leader: n.leader, laws: n.laws.map(l => l.id), pop: members(n).length, store: { f: Math.round(n.store.f), w: Math.round(n.store.w), s: Math.round(n.store.s) }, election_in_years: r2((n.nextElection - S.t) / YEAR), ties: n.ties, tech: Object.keys(n.tech).length === Object.keys(TECH).length ? 'all' : Object.keys(n.tech), researching: n.rt ? `${n.rt} ${Math.round(100 * (n.prog[n.rt] || 0) / TECH[n.rt].cost)}%` : '', can_research: availTech(n), festival_ready: !n.fest && S.t - n.lastFest >= YEAR * 0.75 }));
  const line = c => {
    const rel = Object.entries(c.rel).filter(([k]) => byId[k] && byId[k].alive).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4).map(([k, v]) => `${k}:${+v.toFixed(1)}`).join(' ');
    const hh = hhOf(c), bonds = { friends: [], rivals: [] };
    for (const k in S.bonds) { const [x, y] = k.split('-').map(Number); if (x === c.id || y === c.id) bonds[S.bonds[k]].push(x === c.id ? y : x); }
    const extra = `|job ${c.job || '-'}|now ${doing(c)}|skill f${c.sk.f.toFixed(1)} w${c.sk.w.toFixed(1)} s${c.sk.s.toFixed(1)} b${c.sk.b.toFixed(1)}|edu ${c.edu.toFixed(1)}|mood ${Math.round(c.mood || 0)}${c.ill ? '|ill' : ''}${c.songs && c.songs[0] && S.songs[c.songs[0]] ? '|sings "' + S.songs[c.songs[0]].name + '"' : ''}${c.mentor ? '|mentor ' + c.mentor : ''}${bonds.friends.length ? '|friends ' + bonds.friends.slice(0, 4).join(',') : ''}${bonds.rivals.length ? '|rivals ' + bonds.rivals.slice(0, 3).join(',') : ''}`;
    return `${c.id}|${c.name}|age ${Math.floor(ageOf(c))}|tr c${c.tr.coop.toFixed(1)} a${c.tr.amb.toFixed(1)} u${c.tr.cur.toFixed(1)} g${c.tr.agg.toFixed(1)} k${c.tr.gen.toFixed(1)}|needs f${Math.round(c.n.f)} e${Math.round(c.n.e)} s${Math.round(c.n.s)}|nat ${c.nat || '-'}|partner ${c.partner || '-'}|kids ${c.kids.filter(k => byId[k] && byId[k].alive).length}|home ${hh && hh.home ? 'yes' : 'no'}|rel ${rel}${extra}`;
  };
  const adultsL = al.filter(c => ageOf(c) >= 12);
  const cits = ids ? adultsL.filter(c => ids.has(c.id)).map(line) : adultsL.map(line);
  let others = [];
  if (ids) { const ref = new Set(); for (const n of Object.values(S.nats)) if (n.alive && n.leader) ref.add(n.leader);
    for (const id of ids) { const c = byId[id]; if (!c) continue; if (c.partner) ref.add(c.partner); if (c.mentor) ref.add(c.mentor); for (const p of c.p) ref.add(p);
      for (const [k] of Object.entries(c.rel).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4)) ref.add(+k); }
    others = [...ref].filter(k => !ids.has(k) && byId[k] && byId[k].alive).sort((a, b) => a - b).slice(0, 24).map(k => { const o = byId[k]; return `${o.id}|${o.name}|age ${Math.floor(ageOf(o))}|nat ${o.nat || '-'}`; }); }
  return { weather: (WX[S.wx.k] || {}).n, year: yearOf(S.t), season: SEASONS[season()], time: `day ${(dayOf(S.t) % YDAYS) + 1} of 365, ${clock(S.t)}`, population: al.length, nations: nats, laws_available: Object.fromEntries(Object.entries(LAWS).map(([k, v]) => [k, v.name + (v.tech ? ' (needs ' + v.tech + ')' : '')])), techs: Object.fromEntries(Object.entries(TECH).map(([k, v]) => [k, v.name + (v.req.length ? ' (needs ' + v.req.join('+') + ')' : '')])), citizens: cits, others,
    recent: S.events.slice(-8).map(e => e.text) };
}
function summary(state) {
  use(state);
  const al = alive(), ns = Object.values(S.nats);
  return { year: yearOf(S.t), t: S.t, pop: al.length, births: S.stats.births, deaths: S.stats.deaths, households: S.stats.households, gens: al.reduce((m, c) => Math.max(m, c.gen), 0),
    nations: ns.filter(n => n.alive).map(n => ({ name: n.name, leader: (byId[n.leader] || {}).name, laws: n.laws.map(l => LAWS[l.id].name), pop: members(n).length, ties: n.ties, tech: Object.keys(n.tech || {}) })), fallen: ns.filter(n => !n.alive).map(n => n.name), laws: S.stats.laws, elections: S.stats.elections, inventions: S.stats.inventions || 0, gifts: S.stats.gifts || 0, lessons: S.stats.lessons || 0, festivals: S.stats.festivals || 0, quarrels: S.stats.quarrels || 0, trades: S.stats.trades || 0, clock: clock(S.t), day: (dayOf(S.t) % YDAYS) + 1, carts: S.carts.length, archived: (S.arch || []).length, caravans: S.stats.caravans || 0, songs: Object.keys(S.songs || {}).length, hits: S.stats.hits || 0, weather: S.wx ? S.wx.k : '', ill: al.filter(c => c.ill).length, strangers: S.stats.strangers || 0, migrations: S.stats.migrations || 0, rare: S.stats.rare || 0, bonds: Object.values(S.bonds || {}).reduce((o, v) => (o[v] = (o[v] || 0) + 1, o), {}) };
}

const API = { TICK_MS, W, H, N, TPH, DAY, YDAYS, YEAR, SEASON, WATER, GRASS, FIELD, FOREST, STONE, SEASONS, LAWS, BTYPES, GOALS, TR, JOBS, HOBBIES,
  TECH, SKN, DIPLO, hasTech: (n, id) => hasTech(n, id), availTech: n => availTech(n), create, advance, applyIntents, brief, summary, journalOf, recordMirror, JR_KEEP, JR_CHARS, use: s => use(s), ageOf: c => (S.t - c.born) / YEAR, yearOf, seasonOf: t => Math.floor((t % YEAR) / SEASON),
  hourOf, dayOf, clock, doing: c => doing(c), intervene, alerts, simDate, thoughtOf: c => thoughtOf(c), WX, ILL, MOODS, WISH_WX, songs: () => S.songs, song: id => S.songs[id], topSong: n => topSong(n), TICK_MS_: TICK_MS, byId: id => byId[id], members: n => members(n), alive: () => alive(), CAP: Infinity };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.BN = API;
})(typeof self !== 'undefined' ? self : this);
