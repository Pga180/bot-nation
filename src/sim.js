/* Bot Nation simulation engine. Pure, deterministic, seeded. Runs in Node (tick.js) and the browser.
   No Math.pow/exp/sin in world logic so every engine computes the same world from the same state. */
(function (root) {
'use strict';
const W = 56, H = 36, N = W * H, YEAR = 240, SEASON = 60, CAP = 60;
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

/* ---------- derived caches (rebuilt on load) ---------- */
let fishAdj = null, byId = {}, curSeed = -1;
function rebuild() {
  byId = {};
  for (const c of S.cits) byId[c.id] = c;
  if (curSeed !== S.seed || !fishAdj) {
    fishAdj = new Int32Array(N).fill(-1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = idx(x, y); if (S.ter[i] === WATER) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < H && S.ter[idx(nx, ny)] === WATER) { fishAdj[i] = idx(nx, ny); break; } }
    }
    curSeed = S.seed;
  }
}
function use(state) { if (S !== state) { S = state; migrate(); rebuild(); } else if (!byId || Object.keys(byId).length !== S.cits.length) rebuild(); }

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

/* ---------- helpers ---------- */
const ageOf = c => (S.t - c.born) / YEAR;
const alive = () => S.cits.filter(c => c.alive);
const tileOf = c => idx(c.x, c.y);
const dist2 = (a, b) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; };
const season = () => Math.floor((S.t % YEAR) / SEASON);
const yearOf = t => Math.floor(t / YEAR) + 1;
function aff(a, b) { return a.rel[b.id] || 0; }
function addAff(a, b, d) { a.rel[b.id] = r3(clamp((a.rel[b.id] || 0) + d, -1, 1)); }
function simil(a, b) { let s = 0; for (const k of TR) s += Math.abs(a.tr[k] - b.tr[k]); return 1 - s / 5; }
function hhOf(c) { return c.hh ? S.hh[c.hh] : null; }
function natOf(c) { const n = c.nat ? S.nats[c.nat] : null; return n && n.alive ? n : null; }
function hasLaw(n, id) { return !!(n && n.laws.some(l => l.id === id)); }
function ev(type, text, ids) { const e = { t: S.t, type, text, ids: ids || [] }; S.events.push(e); if (S.events.length > 400) S.events.splice(0, S.events.length - 400); if (HK.ev) HK.ev(e); }
function invTot(c) { return c.inv.f + c.inv.w + c.inv.s; }
function centerOf(c) { const n = natOf(c); return n ? n.cap : S.camp; }
function storeRef(c) {
  const hh = hhOf(c);
  if (hh) { const b = hh.home ? S.bld[hh.home] : null; return { src: 'hh:' + hh.id, store: hh.store, ti: b && b.done ? idx(b.x, b.y) : idx(centerOf(c).x, centerOf(c).y) }; }
  const n = natOf(c); if (n) return { src: 'nat:' + n.id, store: n.store, ti: idx(n.cap.x, n.cap.y) };
  return { src: 'camp', store: S.camp.store, ti: idx(S.camp.x, S.camp.y) };
}
function storeBySrc(src) { if (src === 'camp') return S.camp.store; const [k, id] = src.split(':'); return k === 'hh' ? (S.hh[id] || {}).store : (S.nats[id] || {}).store; }
function natCap(n) { return n.bld.some(b => S.bld[b] && S.bld[b].type === 'granary' && S.bld[b].done) ? 400 : 40; }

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
    partner: 0, hh: 0, nat: o.nat || 0, x: o.x, y: o.y, task: null, path: [], inv: { f: 0, w: 0, s: 0 }, rel: {}, kids: [], said: [], alive: true, died: 0, cause: '', hungry: 0, talks: 0, ai: null, job: null, jr: [], sk: { f: 0, w: 0, s: 0, b: 0 }, edu: 0, mentor: 0 };
  S.cits.push(c); byId[c.id] = c; return c;
}
function create(seed, realAt) {
  seed = seed >>> 0;
  const { ter, res } = genTerrain(seed);
  S = { v: 2, bonds: {}, seed, r: (seed ^ 0x5bd1e995) >>> 0, t: 0, realAt: realAt || 0, ter, res, cits: [], hh: {}, bld: {}, nats: {}, events: [], hist: [], nid: 1, bid: 1, hid: 1, natid: 1,
    camp: { x: W >> 1, y: H >> 1, store: { f: 30, w: 0, s: 0 } }, stats: { births: 0, deaths: 0, households: 0, laws: 0, elections: 0, inventions: 0, gifts: 0, lessons: 0, festivals: 0, quarrels: 0, trades: 0 }, ai: { mode: 'scripted', model: '', at: 0 }, mirror: [], memorial: [] };
  fishAdj = null; curSeed = -1; byId = {}; rebuild();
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

/* ---------- speech ---------- */
function natName(n) { return n ? n.name : 'the camp'; }
function lineFor(a, b) {
  if (a.ai && a.ai.say && a.ai.say.length && a.ai.until >= S.t) { const s = a.ai.say[a.talks % a.ai.say.length]; return s.replace(/\{name\}/g, b.name); }
  const n = natOf(a), L = [], af = aff(a, b);
  const push = (w, s) => { for (let i = 0; i < w; i++) L.push(s); };
  if (a.n.f < 35) push(3, pick(['My stomach is louder than the river.', 'Anyone have spare food?', 'I could eat a whole field.', 'Hungry days, ' + b.name + '.']));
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
function say(c, text, to) { c.said.push({ t: S.t, text, to: to ? to.id : 0 }); if (c.said.length > 6) c.said.shift(); if (HK.say) HK.say(c.id, text, to ? to.id : 0); }

/* ---------- laws ---------- */
const LAWS = {
  share: { name: 'Share the harvest', desc: 'Surplus food goes to the common store; anyone hungry may take from it.', sup: t => t.coop * 0.6 + t.gen * 0.6 - t.amb * 0.4 - 0.3 },
  nosteal: { name: 'No stealing', desc: 'Taking food from others is forbidden.', sup: t => t.coop * 0.5 + t.gen * 0.3 - t.agg * 0.7 + 0.05 },
  granary: { name: 'Build a granary', desc: 'Raise a granary so the common store can hold far more food.', sup: t => t.coop * 0.4 + t.amb * 0.3 - 0.15, proj: 'granary' },
  duty: { name: 'Community work days', desc: 'Citizens give more of their time to shared buildings.', sup: t => t.coop * 0.5 + t.amb * 0.4 - t.cur * 0.3 - 0.2 },
  school: { name: 'Found a school', desc: 'A school makes children curious and work smarter.', sup: t => t.cur * 0.8 - 0.25, proj: 'school' },
  elders: { name: 'Care for elders', desc: 'Elders are fed from the common store.', sup: t => t.gen * 0.7 - 0.2 },
  terms: { name: 'Term limits', desc: 'Leaders face election every 4 years instead of 6.', sup: t => (1 - t.amb) * 0.6 + t.coop * 0.2 - 0.4 },
  market: { name: 'Open market', desc: 'A market makes trade more common and warms foreign ties.', sup: t => t.amb * 0.4 + t.cur * 0.3 + t.coop * 0.2 - 0.3, proj: 'market', minPop: 10 },
  borders: { name: 'Closed borders', desc: 'No trade with other nations; outsiders are distrusted.', sup: t => t.agg * 0.6 + t.amb * 0.2 - t.coop * 0.5 - 0.1, needOthers: true },
  records: { name: 'Public records', desc: 'Deals and promises are written down, so trades and gifts build more trust.', sup: t => t.coop * 0.4 + t.cur * 0.4 - 0.25, tech: 'writing' },
  apprentice: { name: 'Apprenticeships', desc: 'Young people learn from skilled elders, so teaching happens far more often.', sup: t => t.coop * 0.4 + t.cur * 0.3 + t.gen * 0.2 - 0.3 },
  festival: { name: 'Yearly festival', desc: 'The nation holds a festival every summer and invites friendly nations.', sup: t => t.gen * 0.4 + t.coop * 0.3 + t.amb * 0.1 - 0.25 },
  monument: { name: 'Raise a monument', desc: 'A monument to the nation inspires pride in the leader.', sup: t => t.amb * 0.7 - t.gen * 0.2 - 0.25, proj: 'monument' },
};
const BTYPES = {
  home: { name: 'Home', w: 12, s: 0, work: 16 }, hall: { name: 'Town hall', w: 25, s: 15, work: 40 }, granary: { name: 'Granary', w: 20, s: 10, work: 30 },
  school: { name: 'School', w: 20, s: 15, work: 30 }, market: { name: 'Market', w: 18, s: 10, work: 25 }, monument: { name: 'Monument', w: 10, s: 30, work: 40 },
  library: { name: 'Library', w: 25, s: 25, work: 45 }, mill: { name: 'Mill', w: 30, s: 10, work: 35 }, forge: { name: 'Forge', w: 15, s: 25, work: 30 },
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
function carry(c) { return hasTech(natOf(c), 'wheel') ? 9 : 6; }
function natBld(n, type) { return !!(n && n.bld.some(b => S.bld[b] && S.bld[b].type === type && S.bld[b].done)); }
function seedSkills(c) { const a = Math.min(1, Math.max(0, ageOf(c)) / 60); return { f: r3(Math.min(0.8, 0.1 + 0.4 * a)), w: r3(Math.min(0.8, 0.08 + 0.35 * a * (0.5 + c.tr.amb))), s: r3(Math.min(0.8, 0.05 + 0.3 * a * (0.5 + c.tr.amb))), b: r3(Math.min(0.8, 0.05 + 0.35 * a * (0.5 + c.tr.coop))) }; }
function natDefaults(n) { n.tech = n.tech || {}; n.prog = n.prog || {}; n.rt = n.rt || ''; n.rc = n.rc || {}; if (n.lastFest === undefined) n.lastFest = -YEAR; if (n.fest === undefined) n.fest = null; n.trades = n.trades || 0; }
/* bring a v1 world up to date without touching the random stream */
function migrate() {
  if ((S.v || 1) >= 2) return;
  S.v = 2; S.bonds = S.bonds || {}; S.mirror = S.mirror || []; S.memorial = S.memorial || [];
  for (const k of ['inventions', 'gifts', 'lessons', 'festivals', 'quarrels', 'trades']) S.stats[k] = S.stats[k] || 0;
  for (const id in S.nats) { const n = S.nats[id]; natDefaults(n); if (!n.tech.fire) n.tech.fire = { t: n.founded, by: 0, name: 'the founders' }; }
  for (const c of S.cits) { if (!c.sk) c.sk = seedSkills(c); if (c.edu === undefined) { const n = c.nat ? S.nats[c.nat] : null; const sch = !!(n && n.bld.some(b => S.bld[b] && S.bld[b].type === 'school' && S.bld[b].done)); c.edu = r3(Math.min(0.6, c.tr.cur * 0.3 + (sch ? 0.15 : 0))); } if (c.mentor === undefined) c.mentor = 0; if (!c.jr) c.jr = []; }
}
function learn(c, k, d) { if (!c.sk) return; c.sk[k] = r3(Math.min(1, c.sk[k] + d * (1 - c.sk[k]))); }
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
function research(n) {
  const av = availTech(n); if (!av.length) return;
  const L = byId[n.leader];
  if (L && L.ai && L.ai.until >= S.t && L.ai.invent && av.includes(L.ai.invent)) n.rt = L.ai.invent;
  if (!n.rt || n.tech[n.rt] || !av.includes(n.rt)) {
    let best = -99; for (const id of av) { const sc = -TECH[id].cost / 100 + R() * 0.9 + (L ? (id === 'medicine' || id === 'farming' ? L.tr.gen : id === 'bronze' || id === 'wheel' ? L.tr.amb : id === 'writing' || id === 'library' ? L.tr.cur : L.tr.coop) * 0.4 : 0); if (sc > best) { best = sc; n.rt = id; } }
  }
  const mult = (hasTech(n, 'writing') ? 1.3 : 1) * (natBld(n, 'library') ? 1.5 : 1);
  let pts = (natBld(n, 'school') ? 0.6 : 0) + (natBld(n, 'library') ? 1.2 : 0);
  for (const c of members(n)) { if (ageOf(c) < 16) continue; const p = (c.tr.cur * 0.5 + c.edu * 0.8) * 0.08; pts += p; n.rc[c.id] = r2((n.rc[c.id] || 0) + p); }
  n.prog[n.rt] = r2((n.prog[n.rt] || 0) + pts * mult);
  for (const id in n.prog) if (n.prog[id] >= TECH[id].cost && TECH[id].req.every(r => n.tech[r])) discover(n, id);
}
function educate(n) {
  const sch = natBld(n, 'school'), lib = natBld(n, 'library');
  for (const c of members(n)) { const a = ageOf(c); if (a >= 5 && a < 20) c.edu = r3(Math.min(1, c.edu + 0.008 * (sch ? 1 : 0.25) * (lib ? 1.5 : 1))); else if (lib && a >= 20) c.edu = r3(Math.min(1, c.edu + 0.002)); }
}
const FESTS = ['Harvest', 'Midsummer', 'Founders', 'Lantern', 'River', 'First Light'];
function startFestival(n, why) {
  const ms = members(n); const guests = Object.keys(n.ties || {}).filter(k => n.ties[k] === 'allied' && S.nats[k] && S.nats[k].alive).map(Number);
  n.fest = { until: S.t + 24, guests }; n.lastFest = S.t; n.store.f = r2(Math.max(0, n.store.f - ms.length * 1.2)); S.stats.festivals++;
  ev('festival', `${n.short} held the ${pick(FESTS)} Festival${guests.length ? ' with guests from ' + guests.map(g => S.nats[g].short).join(' and ') : ''}${why ? ', ' + why : ''}.`, n.leader ? [n.leader] : []);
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
function teach(t, s, force) {
  if (ageOf(t) < 18 || ageOf(s) < 8 || !t.sk || !s.sk) return false;
  let k = 'f', d = -1; for (const q of ['f', 'w', 's', 'b']) { const x = t.sk[q] - s.sk[q]; if (x > d) { d = x; k = q; } }
  if (d < 0.08) return false;
  const tn = natOf(t), app = hasLaw(tn, 'apprentice');
  if (!force && R() > 0.16 * (app ? 2 : 1) * (t.tr.coop + 0.5)) return false;
  const g = d * 0.14 * (natBld(tn, 'library') ? 1.5 : 1) * (app ? 1.3 : 1);
  s.sk[k] = r3(Math.min(1, s.sk[k] + g)); s.edu = r3(Math.min(1, s.edu + 0.01)); addAff(s, t, 0.05); addAff(t, s, 0.03); S.stats.lessons++;
  if (!s.mentor && ageOf(s) < 28 && !s.p.includes(t.id)) { s.mentor = t.id; ev('teach', `${s.name} became ${t.name}'s apprentice in ${SKN[k]}.`, [s.id, t.id]); say(t, pick([`Watch closely, ${s.name}.`, 'Hold it like this.', 'Slow hands make good work.']), s); }
  else if (R() < 0.08) ev('teach', `${t.name} taught ${s.name} some ${SKN[k]}.`, [t.id, s.id]);
  return true;
}
function gift(a, b, rec) {
  let what = '';
  if (a.inv.f >= 2) { a.inv.f -= 2; b.inv.f += 2; what = 'some food'; } else if (a.inv.w >= 2) { a.inv.w -= 2; b.inv.w += 2; what = 'a bundle of wood'; } else if (a.inv.s >= 1) { a.inv.s -= 1; b.inv.s += 1; what = 'a polished stone'; } else what = pick(['a carved token', 'a song', 'a woven bracelet', 'wildflowers']);
  addAff(b, a, 0.1 * rec + 0.04); addAff(a, b, 0.04); S.stats.gifts++;
  return what;
}
function interact(a, b, why) {
  const na = natOf(a), nb = natOf(b), af = aff(a, b), bond = S.bonds[bondKey(a, b)];
  const closed = na && nb && na !== nb && (hasLaw(na, 'borders') || hasLaw(nb, 'borders'));
  const rec = hasLaw(na, 'records') || hasLaw(nb, 'records') ? 1.5 : 1;
  const market = na && natBld(na, 'market');
  if ((why === 'reconcile' && af < 0.3) || ((bond === 'rivals' || af < -0.15) && (a.tr.gen + a.tr.coop) / 2 > 0.5 && R() < 0.12)) {
    addAff(a, b, 0.22); addAff(b, a, 0.18); say(a, pick([`I'm sorry about before, ${b.name}.`, 'Can we put that behind us?', 'I was wrong. Friends again?']), b);
    ev('social', `${a.name} and ${b.name} made up after their quarrel.`, [a.id, b.id]);
  } else if (why !== 'gift' && af < 0.35 && Math.max(a.tr.agg, b.tr.agg) > 0.4 && R() < (Math.max(a.tr.agg, b.tr.agg) - 0.3) * 0.22 + (af < 0 ? 0.06 : 0) + (bond === 'rivals' ? 0.1 : 0)) {
    addAff(a, b, -0.2); addAff(b, a, -0.18); S.stats.quarrels++;
    const n = na || nb; const topic = pick(['the harvest', 'who works hardest', 'the forest', 'the river', n && n.laws.length ? `"${LAWS[pick(n.laws).id].name}"` : 'the old days', n && n.leader ? 'the leader' : 'the camp']);
    say(a, pick(['That is not fair!', 'You never listen.', 'I am done talking.']), b);
    if (R() < 0.5) ev('social', `${a.name} and ${b.name} argued about ${topic}.`, [a.id, b.id]);
  }
  if (why === 'gift' || (af > 0.3 && a.tr.gen > 0.5 && R() < 0.1 * a.tr.gen)) { const w = gift(a, b, rec); if (why === 'gift' || R() < 0.35) ev('gift', `${a.name} gave ${b.name} ${w}.`, [a.id, b.id]); }
  if (why === 'learn') teach(b, a, true); else if (!teach(a, b, why === 'teach')) teach(b, a, false);
  if (!closed) {
    const swap = (x, y, g, h, n) => { x.inv[g] -= n; y.inv[g] += n; y.inv[h] -= n; x.inv[h] += n; addAff(x, y, 0.04 * rec); addAff(y, x, 0.04 * rec); S.stats.trades++; tradeEv(x, y, market, g, h); };
    if (a.inv.w >= 2 && b.inv.f >= 2 && a.n.f < b.n.f) swap(a, b, 'w', 'f', 2);
    else if (b.inv.w >= 2 && a.inv.f >= 2 && b.n.f < a.n.f) swap(b, a, 'w', 'f', 2);
    else if (a.inv.s >= 1 && b.inv.f >= 2 && (why === 'trade' || a.n.f < 60)) swap(a, b, 's', 'f', 1);
    else if (why === 'trade' && a.inv.f >= 2 && b.inv.w >= 2) swap(a, b, 'f', 'w', 2);
  }
  bondCheck(a, b);
}

/* ---------- buildings ---------- */
function freeSite(cx, cy, pref) {
  const occ = {}; for (const id in S.bld) { const b = S.bld[id]; if (!b.gone) occ[idx(b.x, b.y)] = 1; }
  const near = i => { const x = i % W, y = (i / W) | 0; for (const [dx, dy] of D8) { const j = idx(clamp(x + dx, 0, W - 1), clamp(y + dy, 0, H - 1)); if (occ[j]) return true; } return false; };
  const okT = i => (S.ter[i] === GRASS || (pref !== 'strict' && S.ter[i] === FIELD)) && !occ[i];
  let p = bfs(idx(cx, cy), i => okT(i) && S.ter[i] === GRASS && !near(i), 14) || bfs(idx(cx, cy), i => okT(i) && !near(i), 18) || bfs(idx(cx, cy), okT, 24);
  if (!p) return null; const i = p.length ? p[p.length - 1] : idx(cx, cy); return { x: i % W, y: (i / W) | 0 };
}
function planBld(type, owner, cx, cy) {
  const s = freeSite(cx, cy); if (!s) return null; const T = BTYPES[type];
  const b = { id: S.bid++, type, owner, x: s.x, y: s.y, need: { w: T.w, s: T.s }, have: { w: 0, s: 0 }, work: 0, workNeed: T.work, done: false, at: S.t };
  S.bld[b.id] = b; return b;
}
function finishBld(b) {
  b.done = true; b.at = S.t;
  if (b.type === 'home') { const hh = S.hh[b.owner.split(':')[1]]; ev('build', `${hh ? hh.name : 'A family'} finished building a home.`, hh ? hh.members.slice() : []); }
  else { const n = S.nats[b.owner.split(':')[1]]; ev('build', `${n ? n.name : 'The people'} completed the ${BTYPES[b.type].name.toLowerCase()}.`, n && n.leader ? [n.leader] : []); }
}

/* ---------- tasks ---------- */
function setPath(c, ti, maxD) { if (ti === tileOf(c)) { c.path = []; return true; } const p = bfs(tileOf(c), i => i === ti, maxD || 70); if (!p) return false; c.path = p; return true; }
function moveStep(c) { if (!c.path.length) return false; const i = c.path.shift(); c.x = i % W; c.y = (i / W) | 0; return true; }
function gatherPred(kind) {
  if (kind === 'f') return i => (S.ter[i] === FIELD && S.res[i] >= 1) || (fishAdj[i] >= 0 && S.res[fishAdj[i]] >= 1);
  if (kind === 'w') return i => S.ter[i] === FOREST && S.res[i] >= 1;
  return i => S.ter[i] === STONE && S.res[i] >= 1;
}
function startGather(c, kind) {
  const p = bfs(tileOf(c), gatherPred(kind), 45);
  if (!p) { if (kind !== 'f') return startGather(c, 'f'); return wander(c, 6); }
  c.path = p; c.task = { k: 'gather', r: kind, w: 0 };
}
function wander(c, rad) {
  const cc = centerOf(c);
  for (let k = 0; k < 6; k++) { const x = clamp(cc.x + Math.floor((R() - 0.5) * 2 * rad), 0, W - 1), y = clamp(cc.y + Math.floor((R() - 0.5) * 2 * rad), 0, H - 1);
    if (S.ter[idx(x, y)] !== WATER && setPath(c, idx(x, y), rad * 3)) { c.task = { k: 'wander' }; return; } }
  c.task = { k: 'idle', w: 3 };
}
function explore(c) {
  for (let k = 0; k < 6; k++) { const x = Math.floor(R() * W), y = Math.floor(R() * H); if (S.ter[idx(x, y)] !== WATER && setPath(c, idx(x, y), 80)) { c.task = { k: 'explore' }; return; } }
  wander(c, 8);
}
function goTask(c, ti, task) { if (!setPath(c, ti)) { c.task = null; return false; } c.task = task; return true; }
function startTalk(a, b, why) {
  a.task = { k: 'talk', w: 3, who: b.id }; a.path = [];
  if (!(b.task && b.task.k === 'sleep')) { b.task = { k: 'talk', w: 3, who: a.id }; b.path = []; }
  a.n.s = Math.min(100, a.n.s + 28); b.n.s = Math.min(100, b.n.s + 22);
  const na = natOf(a), nb = natOf(b);
  let d = 0.08 * (simil(a, b) - 0.5) * 2 + 0.045 * (a.tr.coop + b.tr.coop) / 2 - 0.05 * Math.max(a.tr.agg, b.tr.agg) * R() + 0.015;
  if (na && nb && na === nb) d += 0.02;
  if (na && nb && na !== nb) { const rl = na.rel[nb.id] || 0; d += rl < -0.25 ? -0.05 : rl > 0.35 ? 0.02 : 0; if (hasLaw(na, 'borders')) d -= 0.03; }
  if (a.ai && a.ai.talk === b.id) d += 0.03;
  addAff(a, b, d); addAff(b, a, d * 0.9);
  a.talks++; b.talks++;
  say(a, lineFor(a, b), b);
  say(b, replyFor(b, a), a);
  interact(a, b, why || '');
  tryPair(a, b);
}
const GOODS = { f: 'food', w: 'wood', s: 'stone' };
function tradeEv(a, b, market, g, h) {
  const na = natOf(a), nb = natOf(b), G = GOODS[g || 'w'], Hh = GOODS[h || 'f'];
  if (na && nb && na !== nb) { na.rel[nb.id] = r3(clamp((na.rel[nb.id] || 0) + (market ? 0.04 : 0.02), -1, 1)); nb.rel[na.id] = r3(clamp((nb.rel[na.id] || 0) + (market ? 0.04 : 0.02), -1, 1)); if (R() < 0.3) ev('trade', `${a.name} of ${na.short} traded ${G} for ${Hh} with ${b.name} of ${nb.short}.`, [a.id, b.id]); }
  else if (R() < 0.04) ev('trade', `${a.name} traded ${G} for ${Hh} with ${b.name}.`, [a.id, b.id]);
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
  if (!b.nat && a.nat) b.nat = a.nat; else if (!a.nat && b.nat) a.nat = b.nat;
  ev('marriage', `${a.name} and ${b.name} married and founded the ${hh.name}.`, [a.id, b.id]);
}

function decide(c) {
  const age = ageOf(c), adult = age >= 16, teen = age >= 12, n = natOf(c), hh = hhOf(c);
  const goal = c.ai && c.ai.until >= S.t ? c.ai.goal : '';
  // 1. food
  if (c.n.f < 38) {
    if (c.inv.f > 0) { c.inv.f--; c.n.f = Math.min(100, c.n.f + 35); return; }
    const st = storeRef(c);
    if (st.store.f >= 1) return void goTask(c, st.ti, { k: 'eat', src: st.src });
    if (n && (hasLaw(n, 'share') || hasLaw(n, 'elders') && age >= 60) && n.store.f >= 1) return void goTask(c, idx(n.cap.x, n.cap.y), { k: 'eat', src: 'nat:' + n.id });
    if (adult && c.tr.agg > 0.55 && c.n.f < 24 && !hasLaw(n, 'nosteal') && R() < c.tr.agg * 0.25) {
      let best = null, bd = 150; for (const o of S.cits) if (o.alive && o !== c && o.inv.f >= 2) { const d = dist2(c, o); if (d < bd) { bd = d; best = o; } }
      if (best) { c.task = { k: 'steal', who: best.id, ttl: 30 }; return; }
    }
    if (!teen) return void wander(c, 3);
    return startGather(c, 'f');
  }
  // 2. sleep
  if (c.n.e < 25 || goal === 'rest' && c.n.e < 60) { const st = storeRef(c); const hb = hh && hh.home && S.bld[hh.home] && S.bld[hh.home].done; return void goTask(c, hb ? idx(S.bld[hh.home].x, S.bld[hh.home].y) : st.ti, { k: 'sleep', home: !!hb }); }
  // 2b. festival
  const fn = teen ? festivalFor(c) : null;
  if (fn && R() < 0.75) { const x = clamp(fn.cap.x + Math.floor(R() * 7) - 3, 0, W - 1), y = clamp(fn.cap.y + Math.floor(R() * 7) - 3, 0, H - 1); if (S.ter[idx(x, y)] !== WATER && goTask(c, idx(x, y), { k: 'fest', w: 6, n: fn.id })) return; }
  // 2c. AI-chosen interactions
  if (c.ai && c.ai.until >= S.t && (c.ai.hits || 0) < 4 && R() < 0.35) {
    let o = c.ai.target ? byId[c.ai.target] : null;
    if (goal === 'learn' && !(o && o.alive)) { o = c.mentor ? byId[c.mentor] : null; if (!(o && o.alive)) { let bv = 0; for (const x of S.cits) { if (!x.alive || x === c || ageOf(x) < 20 || dist2(c, x) > 900) continue; const v = x.sk.f + x.sk.w + x.sk.s + x.sk.b; if (v > bv) { bv = v; o = x; } } } }
    if (goal === 'trade' && !(o && o.alive)) { let bd = 900; for (const x of S.cits) { if (!x.alive || x === c || ageOf(x) < 14 || invTot(x) < 2) continue; const d = dist2(c, x) - (x.nat !== c.nat ? 200 : 0); if (d < bd) { bd = d; o = x; } } }
    if (['teach', 'learn', 'gift', 'reconcile', 'trade'].includes(goal) && o && o.alive && o !== c && dist2(c, o) < 1600) { c.ai.hits = (c.ai.hits || 0) + 1; c.task = { k: 'seek', who: o.id, ttl: 50, rp: 0, why: goal }; return; }
    if (goal === 'invent' && n && adult) { c.ai.hits = (c.ai.hits || 0) + 1; return void tinker(c, n); }
  }
  // 3. social
  if ((c.n.s < 50 && R() < 0.7) || (goal === 'social' && c.n.s < 80 && R() < 0.3)) {
    let best = null, bs = -9;
    const want = c.ai && c.ai.until >= S.t && c.ai.talk ? byId[c.ai.talk] : null;
    if (want && want.alive && want !== c && dist2(c, want) < 900) best = want;
    else { const court = age >= 17 && age <= 45 && !c.partner;
      for (const o of S.cits) { if (!o.alive || o === c || ageOf(o) < 5) continue; const d = Math.sqrt(dist2(c, o)); if (d > 26) continue; const a0 = aff(c, o);
        let sc = (a0 > 0.7 ? 0.7 - (a0 - 0.7) : a0) * 0.6 + (o.id === c.partner ? 0.5 : 0) - d * 0.012 + R() * 0.5;
        if (court && !o.partner) { const ao = ageOf(o); if (ao >= 17 && ao <= 45 && !(c.p.length && o.p.some(x => c.p.includes(x))) && !c.p.includes(o.id)) sc += 0.45 + a0 * 0.4; }
        if (sc > bs) { bs = sc; best = o; } } }
    if (best) { c.task = { k: 'seek', who: best.id, ttl: 40, rp: 0 }; return; }
  }
  if (!teen) return void wander(c, 4);
  // 4. job: home building or a national project
  if (adult && !c.job) {
    if (hh && !hh.home && (hh.store.w >= 12 || hh.plan)) {
      if (!hh.plan) { const cc = centerOf(c); const b = planBld('home', 'hh:' + hh.id, cc.x, cc.y); if (b) { hh.plan = b.id; hh.store.w -= 12; b.have.w = 12; } }
      if (hh.plan) c.job = { bid: hh.plan };
    } else if (n) {
      const pr = n.bld.map(i => S.bld[i]).find(b => b && !b.done);
      if (pr && R() < 0.2 + c.tr.coop * 0.45 + (hasLaw(n, 'duty') ? 0.3 : 0) + (goal === 'build' ? 0.4 : 0)) c.job = { bid: pr.id, ttl: 160 };
    }
  }
  if (c.job) {
    const b = S.bld[c.job.bid];
    if (!b || b.done || b.gone || (c.job.ttl !== undefined && --c.job.ttl <= 0)) c.job = null;
    else {
      if (b.have.w < b.need.w) { if (c.inv.w >= 3 || (c.inv.w > 0 && invTot(c) >= carry(c))) return void goTask(c, idx(b.x, b.y), { k: 'deliver', bid: b.id }); return startGather(c, 'w'); }
      if (b.have.s < b.need.s) { if (c.inv.s >= 3 || (c.inv.s > 0 && invTot(c) >= carry(c))) return void goTask(c, idx(b.x, b.y), { k: 'deliver', bid: b.id }); return startGather(c, 's'); }
      return void goTask(c, idx(b.x, b.y), { k: 'build', bid: b.id });
    }
  }
  // 4b. curious and educated citizens try to invent
  if (adult && n && (c.tr.cur > 0.55 || c.edu > 0.45) && R() < 0.03 + c.tr.cur * 0.05) return void tinker(c, n);
  // 5. deposit
  if (invTot(c) >= carry(c)) { const st = storeRef(c); return void goTask(c, st.ti, { k: 'deposit', src: st.src }); }
  // 6. choose work
  const st = storeRef(c), m = hh ? hh.members.length + hh.kids.length : 1;
  if (goal === 'food') return startGather(c, 'f');
  if (goal === 'wood') return startGather(c, 'w');
  if (goal === 'stone') return startGather(c, 's');
  if (goal === 'explore' && R() < 0.5) return explore(c);
  if (st.store.f < 7 * m) return startGather(c, 'f');
  if (hh && !hh.home && hh.store.w < 12) return startGather(c, 'w');
  if (R() < c.tr.cur * 0.18) return explore(c);
  if (st.store.w < 14 && R() < 0.5) return startGather(c, 'w');
  if (R() < 0.3 + c.tr.amb * 0.3) return startGather(c, R() < 0.6 ? 'w' : 's');
  if (R() < 0.35) return void wander(c, 5);
  return startGather(c, 'f');
}

function tinker(c, n) {
  const av = availTech(n); if (!av.length) return void wander(c, 4);
  let tech = c.ai && c.ai.until >= S.t && c.ai.invent && av.includes(c.ai.invent) ? c.ai.invent : (n.rt && av.includes(n.rt) ? n.rt : av[0]);
  const site = n.bld.map(b => S.bld[b]).find(b => b && b.done && (b.type === 'library' || b.type === 'school')) || n.bld.map(b => S.bld[b]).find(b => b && b.done && b.type === 'hall') || n.cap;
  if (!goTask(c, idx(site.x, site.y), { k: 'tinker', w: 6, tech, n: n.id })) wander(c, 4);
}
function eatFrom(c, src) { const s = storeBySrc(src); if (!s) return; let k = 0; while (c.n.f < 85 && s.f >= 1 && k < 3) { s.f -= 1; c.n.f = Math.min(100, c.n.f + 32); k++; } s.f = r2(s.f); }
function runTask(c) {
  const t = c.task;
  if (t.k === 'seek' || t.k === 'steal') {
    const o = byId[t.who];
    if (!o || !o.alive || --t.ttl <= 0) { c.task = null; return; }
    const dx = Math.abs(o.x - c.x), dy = Math.abs(o.y - c.y);
    if (dx <= 1 && dy <= 1) {
      if (t.k === 'seek') return startTalk(c, o, t.why);
      const take = Math.min(2, o.inv.f); o.inv.f -= take; c.inv.f += take; addAff(o, c, -0.35); addAff(c, o, -0.05);
      ev('crime', `${c.name} took food from ${o.name}.`, [c.id, o.id]); bondCheck(c, o); say(o, pick(['Hey! That was mine!', 'Thief!', 'Give that back!']), c);
      const n = natOf(c); if (n && n.leader && n.leader !== c.id) addAff(byId[n.leader] || c, c, -0.1);
      c.task = null; return;
    }
    if (!c.path.length || (t.rp++ % 6 === 0)) { if (!setPath(c, tileOf(o), 60)) { c.task = null; return; } }
    if (c.path.length > 1) c.path.length = Math.max(1, c.path.length - 1);
    moveStep(c); return;
  }
  if (c.path.length) { moveStep(c); return; }
  switch (t.k) {
    case 'gather': {
      if (++t.w < 3) return;
      t.w = 0; const i = tileOf(c);
      let ri = i;
      if (t.r === 'f') ri = (S.ter[i] === FIELD && S.res[i] >= 1) ? i : fishAdj[i];
      if (ri < 0 || S.res[ri] < 1) { c.task = null; return; }
      const n = natOf(c); const school = n && n.bld.some(b => S.bld[b] && S.bld[b].type === 'school' && S.bld[b].done);
      let amt = (t.r === 's' ? 1 : 2) + (R() < c.tr.amb * 0.3 ? 1 : 0) + (school && R() < 0.2 ? 1 : 0) + (R() < c.sk[t.r] * 0.5 ? 1 : 0);
      if (t.r === 'f' && S.ter[ri] === FIELD) amt += (hasTech(n, 'farming') ? 1 : 0) + (hasTech(n, 'mill') ? 1 : 0);
      if (t.r !== 'f' && hasTech(n, 'bronze')) amt += 1;
      amt = Math.min(amt, Math.floor(S.res[ri])); S.res[ri] = r2(S.res[ri] - amt); c.inv[t.r] += amt; learn(c, t.r, 0.006);
      if (invTot(c) >= carry(c) || S.res[ri] < 1) c.task = null;
      return;
    }
    case 'eat': eatFrom(c, t.src); c.task = null; return;
    case 'deposit': {
      const s = storeBySrc(t.src); if (s) { s.f += c.inv.f; s.w += c.inv.w; s.s += c.inv.s; c.inv = { f: 0, w: 0, s: 0 };
        const n = natOf(c), hh = hhOf(c);
        if (n && hasLaw(n, 'share') && t.src.startsWith('hh')) { const m = hh ? hh.members.length + hh.kids.length : 1; const ex = s.f - 10 * m; if (ex > 0) { const room = natCap(n) - n.store.f; const mv = Math.max(0, Math.min(ex, room)); s.f -= mv; n.store.f += mv; } }
        if (n && t.src.startsWith('hh') && s.w > 30) { const mv = s.w - 30; s.w -= mv; n.store.w += mv; }
        if (n && t.src.startsWith('hh') && s.s > 15) { const mv = s.s - 15; s.s -= mv; n.store.s += mv; }
      }
      c.task = null; return;
    }
    case 'deliver': { const b = S.bld[t.bid]; if (b && !b.done) { const w = Math.min(c.inv.w, b.need.w - b.have.w), s = Math.min(c.inv.s, b.need.s - b.have.s); b.have.w += w; c.inv.w -= w; b.have.s += s; c.inv.s -= s; } c.task = null; return; }
    case 'build': { const b = S.bld[t.bid]; if (!b || b.done) { c.task = null; c.job = null; return; } b.work += 1 + (hasTech(natOf(c), 'wheel') && R() < 0.3 ? 1 : 0) + (R() < c.sk.b * 0.4 ? 1 : 0); learn(c, 'b', 0.004); t.n = (t.n || 0) + 1; if (b.work >= b.workNeed) { finishBld(b); c.job = null; c.task = null; } else if (t.n >= 8) c.task = null; return; }
    case 'sleep': c.n.e = Math.min(100, c.n.e + (t.home ? 2.8 : 1.7) + (hasTech(natOf(c), 'fire') ? 0.3 : 0)); if (c.n.e >= 96 || c.n.f < 15) c.task = null; return;
    case 'tinker': { if (--t.w > 0) return; const n = S.nats[t.n]; c.task = null; if (!n || !n.alive || n.tech[t.tech] || !TECH[t.tech] || !TECH[t.tech].req.every(r => n.tech[r])) return;
      const p = r2((c.tr.cur + c.edu) * 1.4 * (hasTech(n, 'writing') ? 1.3 : 1) * (natBld(n, 'library') ? 1.5 : 1));
      n.prog[t.tech] = r2((n.prog[t.tech] || 0) + p); n.rc[c.id] = r2((n.rc[c.id] || 0) + p); c.edu = r3(Math.min(1, c.edu + 0.004));
      if (R() < 0.25) say(c, pick([`Maybe ${TECH[t.tech].name.toLowerCase()} could work like this...`, 'Hmm. Not quite. Again.', 'One more try.', 'I think I am close!']), null);
      if (n.prog[t.tech] >= TECH[t.tech].cost) discover(n, t.tech, c); return; }
    case 'fest': { c.n.s = Math.min(100, c.n.s + 3); if (--t.w > 0) return; c.task = null;
      let o = null; for (const x of S.cits) if (x.alive && x !== c && Math.abs(x.x - c.x) <= 2 && Math.abs(x.y - c.y) <= 2) { o = x; break; }
      if (o) { addAff(c, o, 0.03); addAff(o, c, 0.03); if (R() < 0.3) say(c, pick(['What a festival!', `Dance with me, ${o.name}!`, 'Best summer in years.', 'Pass the bread!']), o); bondCheck(c, o); } return; }
    case 'talk': if (--t.w <= 0) c.task = null; return;
    case 'idle': if (--t.w <= 0) c.task = null; return;
    default: c.task = null;
  }
}

/* ---------- life ---------- */
function feedChild(c) {
  const hh = c.p.length ? S.hh[(byId[c.p[0]] || {}).hh] || null : null;
  const own = hhOf(c) || hh;
  const srcs = [];
  if (own) srcs.push(own.store);
  for (const pid of c.p) { const p = byId[pid]; if (p && p.alive) srcs.push(p.inv); }
  const n = natOf(c); if (n) srcs.push(n.store);
  srcs.push(S.camp.store);
  for (const s of srcs) if (s.f >= 1) { s.f -= 1; c.n.f = Math.min(100, c.n.f + 35); return; }
}
function die(c, cause) {
  c.alive = false; c.died = S.t; c.cause = cause; c.task = null; c.path = []; c.job = null; c.ai = null;
  S.stats.deaths++;
  const p = byId[c.partner]; if (p) { p.partner = 0; }
  const hh = hhOf(c); if (hh) { hh.members = hh.members.filter(m => m !== c.id); hh.kids = hh.kids.filter(m => m !== c.id); }
  const n = natOf(c);
  ev('death', `${c.name} ${cause} at ${Math.floor(ageOf(c))}.`, [c.id]);
  if (n && n.leader === c.id) { n.leader = 0; n.nextElection = S.t + 5; }
  c.rel = {}; c.said = [];
  const last = c.jr && c.jr.length ? c.jr[c.jr.length - 1].text : '';
  if (last) for (const kid of c.kids) { const k = byId[kid]; if (k && k.alive) k.legacy = { from: c.name, text: last.slice(0, 200) }; }
}
function births() {
  const pop = alive().length; if (pop >= CAP) return;
  for (const id in S.hh) {
    const hh = S.hh[id]; if (hh.members.length !== 2) continue;
    const a = byId[hh.members[0]], b = byId[hh.members[1]]; if (!a || !b || !a.alive || !b.alive) continue;
    const aa = ageOf(a), ab = ageOf(b); if (aa < 18 || ab < 18 || aa > 44 || ab > 44) continue;
    const kids = hh.kids.length; if (kids >= 5) continue;
    const n = natOf(a), food = hh.store.f + (n ? n.store.f : 0) + S.camp.store.f;
    const crowd = pop > 45 ? 0.5 : 1;
    const p = 0.75 / YEAR * 10 * (food >= 4 ? 1 : 0.35) * (1 - kids * 0.14) * crowd * (hh.home ? 1.15 : 0.85);
    if (R() < p) {
      const tr = {}; for (const k of TR) { const w = R(); tr[k] = r3(clamp(a.tr[k] * w + b.tr[k] * (1 - w) + (R() + R() + R() - 1.5) * 0.12, 0.02, 0.98)); }
      const home = hh.home && S.bld[hh.home] && S.bld[hh.home].done ? S.bld[hh.home] : a;
      const k = newCit({ name: newName(), col: mixCol(a.col, b.col), tr, born: S.t, gen: Math.max(a.gen, b.gen) + 1, p: [a.id, b.id], nat: a.nat || b.nat, x: home.x, y: home.y });
      k.hh = hh.id; hh.kids.push(k.id); a.kids.push(k.id); b.kids.push(k.id); k.n.f = 90; k.n.e = 90; k.n.s = 90;
      k.rel[a.id] = 0.6; k.rel[b.id] = 0.6; addAff(a, k, 0.6); addAff(b, k, 0.6);
      for (const o of S.cits) if (o.alive && o !== k && o !== a && o !== b && o.nat === k.nat) { const v = r3((simil(k, o) - 0.55) * 0.3 + (R() - 0.5) * 0.1); k.rel[o.id] = v; o.rel[k.id] = v; }
      S.stats.births++;
      ev('birth', `The ${hh.name} grew: welcome, ${k.name}! (generation ${k.gen})`, [k.id, a.id, b.id]);
      if (alive().length >= CAP) return;
    }
  }
}
function lifeChecks(c) {
  const age = ageOf(c);
  if (Math.abs(age - 16) < 1 / YEAR / 2 && c.p.length) ev('age', `${c.name} came of age.`, [c.id]);
  const med = hasTech(natOf(c), 'medicine') ? 8 : 0;
  if (age > 52 + med) { const x = (age - 52 - med) / 28; const yearly = 0.03 + x * x * 0.75; if (age >= 88 + med || R() < yearly / YEAR) return die(c, 'passed away peacefully'); }
  if (c.hungry > (med ? 190 : 140) && R() < 0.02) return die(c, 'did not survive a hard season');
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
    cap: { x: cap.x, y: cap.y }, founded: S.t, leader: 0, laws: [], store: { f: 0, w: 0, s: 0 }, bld: [], rel: {}, ties: {}, nextElection: S.t, lastLaw: S.t, leaders: [], alive: true, peak: members.length, votes: [] }; natDefaults(n);
  S.nats[n.id] = n;
  for (const c of members) { c.nat = n.id; const hh = hhOf(c); if (hh) for (const k of hh.kids) { const kk = byId[k]; if (kk && kk.alive && ageOf(kk) < 16) kk.nat = n.id; } }
  for (const id in S.nats) { if (+id !== n.id && S.nats[id].alive) { n.rel[id] = 0; S.nats[id].rel[n.id] = 0; } }
  ev('nation', `${members.map(c => c.name).join(', ')} founded ${n.name}.`, members.map(c => c.id));
  const b = planBld('hall', 'nat:' + n.id, cap.x, cap.y); if (b) n.bld.push(b.id);
  election(n);
  return n;
}
function members(n) { return S.cits.filter(c => c.alive && c.nat === n.id); }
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
  n.nextElection = S.t + (hasLaw(n, 'terms') ? 4 : 6) * YEAR; S.stats.elections++;
  const res = cands.map(c => `${c.name} ${tally[c.id]}`).join(', ');
  n.votes.push({ t: S.t, kind: 'election', text: res }); if (n.votes.length > 12) n.votes.shift();
  ev('election', `${n.short} voted: ${win.name} is ${prevL === win.id ? 're-elected' : 'the new'} leader (${res}).`, [win.id]);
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
function nationChecks() {
  const al = alive();
  // drifters join or found
  const free = al.filter(c => !natOf(c) && ageOf(c) >= 14);
  if (free.length) {
    for (const c of free) {
      let best = null, bs = 0.05;
      for (const id in S.nats) { const n = S.nats[id]; if (!n.alive) continue; const ms = members(n); if (!ms.length) continue; const s = ms.reduce((t, m) => t + aff(c, m), 0) / ms.length; if (s > bs) { bs = s; best = n; } }
      if (best && Object.keys(S.nats).length) { c.nat = best.id; if (R() < 0.5) ev('nation', `${c.name} joined ${best.name}.`, [c.id]); }
    }
    const still = free.filter(c => !c.nat);
    const homes = Object.values(S.bld).filter(b => b.type === 'home' && b.done).length;
    if (still.length >= 3 && (S.t >= YEAR * 0.6 || homes >= 2)) {
      for (const c of still) {
        if (c.nat) continue;
        const grp = [c].concat(still.filter(o => o !== c && !o.nat && aff(c, o) >= 0.12 && aff(o, c) >= 0.12));
        if (grp.length >= 3) {
          const hs = grp.map(m => hhOf(m)).filter(h => h && h.home && S.bld[h.home]).map(h => S.bld[h.home]);
          const pts = hs.length ? hs : grp;
          let cx = Math.round(pts.reduce((s, p) => s + p.x, 0) / pts.length), cy = Math.round(pts.reduce((s, p) => s + p.y, 0) / pts.length);
          const p = bfs(idx(clamp(cx, 0, W - 1), clamp(cy, 0, H - 1)), i => S.ter[i] !== WATER, 30) ; if (p && p.length) { const i = p[p.length - 1]; cx = i % W; cy = (i / W) | 0; }
          if (S.ter[idx(clamp(cx, 0, W - 1), clamp(cy, 0, H - 1))] === WATER) { cx = S.camp.x; cy = S.camp.y; }
          foundNation(grp, { x: cx, y: cy });
        }
      }
    }
  }
  for (const id in S.nats) {
    const n = S.nats[id]; if (!n.alive) continue;
    const ms = members(n);
    if (!ms.length) { n.alive = false; ev('nation', `${n.name} faded into history.`, []); continue; }
    n.peak = Math.max(n.peak, ms.length);
    if (!n.leader || !byId[n.leader] || !byId[n.leader].alive || byId[n.leader].nat !== n.id || S.t >= n.nextElection) election(n);
    const hall = n.bld.some(b => S.bld[b] && S.bld[b].type === 'hall' && S.bld[b].done);
    if (S.t - n.lastLaw > YEAR * (hall ? 1.2 : 1.8) * (hasTech(n, 'writing') ? 0.8 : 1) && R() < 0.1) proposeLaw(n);
    research(n); educate(n);
    if (n.fest && S.t >= n.fest.until) n.fest = null;
    if (!n.fest && S.t - n.lastFest >= YEAR * 0.75 && n.store.f >= ms.length * 2) {
      const Lf = byId[n.leader], asked = Lf && Lf.ai && Lf.ai.until >= S.t && Lf.ai.goal === 'festival';
      if (asked) startFestival(n, `as ${Lf.name} had planned`);
      else if (season() === 1 && (hasLaw(n, 'festival') ? R() < 0.4 : R() < 0.04 + (Lf ? Lf.tr.gen * 0.04 : 0))) startFestival(n, hasLaw(n, 'festival') ? 'as the law asks' : '');
    }
    if (n.store.f > natCap(n)) n.store.f = natCap(n);
  }
}
function politics() {
  // secession
  for (const id in S.nats) {
    const n = S.nats[id]; if (!n.alive) continue;
    const ad = adults(n); const L = byId[n.leader]; if (!L || ad.length < 12 || Object.values(S.nats).filter(x => x.alive).length >= 4) continue;
    const unhappy = ad.filter(c => c !== L && c.partner !== L.id && !L.kids.includes(c.id) && aff(c, L) < 0.1 && simil(c, L) < 0.8 && (c.tr.agg + c.tr.amb + c.tr.cur) / 3 > 0.33);
    for (const c of unhappy) {
      const grp = [c].concat(unhappy.filter(o => o !== c && aff(c, o) > 0.03));
      if (grp.length >= 4 && grp.length <= ad.length - 3) {
        let site = null;
        for (let k = 0; k < 40 && !site; k++) { const x = 4 + Math.floor(R() * (W - 8)), y = 3 + Math.floor(R() * (H - 6)); const dx = x - n.cap.x, dy = y - n.cap.y;
          if (dx * dx + dy * dy < 160 || S.ter[idx(x, y)] === WATER) continue; if (!bfs(idx(n.cap.x, n.cap.y), i => i === idx(x, y), 90)) continue;
          let ok = true; for (const o in S.nats) { const m = S.nats[o]; if (m.alive && m !== n) { const ex = x - m.cap.x, ey = y - m.cap.y; if (ex * ex + ey * ey < 100) ok = false; } } if (ok) site = { x, y }; }
        if (!site) break;
        const fam = new Set(); for (const g of grp) { fam.add(g); const hh = hhOf(g); if (hh) for (const k of hh.kids) { const kk = byId[k]; if (kk && kk.alive && ageOf(kk) < 16) fam.add(kk); } const p = byId[g.partner]; if (p && p.alive && aff(p, L) < 0.2) fam.add(p); }
        const list = [...fam];
        for (const g of list) { const hh = hhOf(g); if (hh && hh.home && S.bld[hh.home]) { const b = S.bld[hh.home]; const dx = b.x - site.x, dy = b.y - site.y; if (dx * dx + dy * dy > 64) { b.gone = true; hh.home = 0; hh.plan = 0; } } }
        for (const g of list) g.nat = 0;
        ev('nation', `${grp.length} citizens, unhappy with ${L.name}, left ${n.short} to start anew.`, grp.map(g => g.id));
        const nn = foundNation(grp, site);
        for (const g of list) g.nat = nn.id;
        nn.tech = JSON.parse(JSON.stringify(n.tech));
        n.rel[nn.id] = -0.2; nn.rel[n.id] = -0.2;
        break;
      }
    }
  }
  // diplomacy
  const ns = Object.values(S.nats).filter(n => n.alive);
  for (const a of ns) for (const b of ns) {
    if (a.id >= b.id) continue;
    const ma = members(a), mb = members(b); let s = 0, k = 0;
    for (const x of ma) for (const y of mb) { s += aff(x, y) + aff(y, x); k += 2; }
    const tgt = k ? s / k : 0;
    let rel = (a.rel[b.id] || 0); rel += (tgt * 1.6 - rel) * 0.3;
    if (hasLaw(a, 'borders') || hasLaw(b, 'borders')) rel -= 0.08;
    if (hasLaw(a, 'market') && hasLaw(b, 'market')) rel += 0.05;
    const L1 = byId[a.leader], L2 = byId[b.leader];
    if (L1 && L2) rel += (aff(L1, L2) + aff(L2, L1)) * 0.05 - (L1.tr.agg + L2.tr.agg) * 0.03 + (L1.tr.coop + L2.tr.coop) * 0.02;
    const dA = L1 && L1.ai && L1.ai.until >= S.t && L1.ai.diplo ? L1.ai.diplo[b.id] || '' : '', dB = L2 && L2.ai && L2.ai.until >= S.t && L2.ai.diplo ? L2.ai.diplo[a.id] || '' : '';
    for (const d of [dA, dB]) { if (d === 'ally') rel += 0.06; else if (d === 'rival') rel -= 0.06; else if (d === 'trade' || d === 'share') rel += 0.02; }
    rel = r3(clamp(rel, -1, 1)); a.rel[b.id] = b.rel[a.id] = rel;
    const was = a.ties[b.id] || 'neutral';
    let now = was;
    if (rel > 0.3) now = 'allied'; else if (rel < -0.25) now = 'rivals'; else if ((was === 'allied' && rel < 0.15) || (was === 'rivals' && rel > -0.1)) now = 'neutral';
    if (now !== was) {
      a.ties[b.id] = b.ties[a.id] = now;
      if (now === 'allied') ev('diplomacy', `${a.short} and ${b.short} signed a pact of friendship.`, [a.leader, b.leader]);
      else if (now === 'rivals') ev('diplomacy', `Rivalry grew between ${a.short} and ${b.short} over land and forests.`, [a.leader, b.leader]);
      else ev('diplomacy', was === 'rivals' ? `${a.short} and ${b.short} held peace talks and calmed their rivalry.` : `The pact between ${a.short} and ${b.short} lapsed.`, [a.leader, b.leader]);
    }
    if (now !== 'rivals' && !hasLaw(a, 'borders') && !hasLaw(b, 'borders')) {
      // caravans: swap surplus goods
      if (dA === 'trade' || dB === 'trade' || R() < (hasLaw(a, 'market') && hasLaw(b, 'market') ? 0.5 : 0.25)) {
        for (const [x, y] of [[a, b], [b, a]]) { let done = false;
          for (const [g, h] of [['f', 'w'], ['f', 's'], ['w', 'f'], ['s', 'f'], ['w', 's'], ['s', 'w']]) { if (x.store[g] >= 20 && y.store[h] >= 20 && x.store[h] < y.store[h] && y.store[g] < x.store[g]) { const k = 8; x.store[g] -= k; y.store[g] += k; y.store[h] -= k; x.store[h] += k; x.trades++; y.trades++; S.stats.trades++;
            a.rel[b.id] = b.rel[a.id] = r3(clamp(a.rel[b.id] + 0.03, -1, 1)); ev('trade', `A caravan from ${x.short} traded ${k} ${GOODS[g]} for ${k} ${GOODS[h]} with ${y.short}.`, [x.leader, y.leader]); done = true; break; } }
          if (done) break; }
      }
      // knowledge flows between friends
      const share = dA === 'share' || dB === 'share' || (now === 'allied' && R() < 0.35) || (hasLaw(a, 'market') && hasLaw(b, 'market') && R() < 0.1);
      if (share) for (const [x, y] of [[a, b], [b, a]]) { const t = Object.keys(x.tech).find(id => !y.tech[id] && TECH[id].req.every(r => y.tech[r])); if (t) { y.tech[t] = { t: S.t, by: 0, name: 'shared by ' + x.short, from: x.id }; delete y.prog[t]; ev('tech', `${x.short} shared the secret of ${TECH[t].name} with ${y.short}.`, [x.leader, y.leader]); a.rel[b.id] = b.rel[a.id] = r3(clamp(a.rel[b.id] + 0.04, -1, 1)); if (TECH[t].bld) { const bb = planBld(TECH[t].bld, 'nat:' + y.id, y.cap.x, y.cap.y); if (bb) y.bld.push(bb.id); } break; } }
    }
    if (now === 'rivals' && R() < 0.15) ev('diplomacy', `${a.short} and ${b.short} argued over the ${pick(['eastern forest', 'river crossing', 'stone hills', 'northern fields'])}. No one was hurt.`, [a.leader, b.leader]);
  }
}

/* ---------- world step ---------- */
function regrow() {
  const s = season();
  const farm = Object.values(S.nats).some(n => n.alive && hasTech(n, 'farming')), fr = (s === 3 ? 0 : s === 0 ? 0.3 : 0.2) * (farm ? 1.4 : 1), fw = 0.08, fs = 0.015, ff = s === 3 ? 0.1 : 0.25;
  for (let i = 0; i < N; i++) { const t = S.ter[i];
    if (t === FIELD && S.res[i] < 10) S.res[i] = r2(Math.min(10, S.res[i] + fr));
    else if (t === FOREST && S.res[i] < 20) S.res[i] = r2(Math.min(20, S.res[i] + fw));
    else if (t === STONE && S.res[i] < 30) S.res[i] = r2(Math.min(30, S.res[i] + fs));
    else if (t === WATER && S.res[i] < 8) S.res[i] = r2(Math.min(8, S.res[i] + ff)); }
  // spoilage
  const sp = s === 1 ? 0.985 : 0.995;
  const spoil = (st, pot) => { st.f = r2(st.f * (pot ? 1 - (1 - sp) * 0.4 : sp)); };
  for (const id in S.hh) { const h = S.hh[id], m = byId[h.members[0]]; spoil(h.store, m && hasTech(natOf(m), 'pottery')); }
  spoil(S.camp.store);
  for (const id in S.nats) { const n = S.nats[id]; if (!n.bld.some(b => S.bld[b] && S.bld[b].type === 'granary' && S.bld[b].done)) spoil(n.store, hasTech(n, 'pottery')); }
}
function snapshotHist() { const al = alive(); S.hist.push({ t: S.t, p: al.length, n: Object.values(S.nats).filter(n => n.alive).length, g: al.reduce((m, c) => Math.max(m, c.gen), 0) });
  if (S.hist.length > 300) S.hist = S.hist.filter((h, i) => i % 2 === 0 || i > S.hist.length - 40); }
function prune() {
  const dead = S.cits.filter(c => !c.alive);
  if (dead.length > 220) { const drop = new Set(dead.slice(0, dead.length - 200).map(c => c.id));
    S.memorial = S.memorial || [];
    for (const c of dead) if (drop.has(c.id) && c.jr && c.jr.length) { S.memorial.push({ name: c.name, gen: c.gen, born: yearOf(c.born), died: yearOf(c.died), cause: c.cause, jr: c.jr.slice(-2) }); }
    if (S.memorial.length > 40) S.memorial.splice(0, S.memorial.length - 40); S.cits = S.cits.filter(c => !drop.has(c.id)); for (const id of drop) delete byId[id]; }
  for (const c of S.cits) if (c.alive) for (const k in c.rel) if (!byId[k] || !byId[k].alive) delete c.rel[k];
  for (const k in S.bonds) { const [x, y] = k.split('-'); if (!byId[x] || !byId[x].alive || !byId[y] || !byId[y].alive) delete S.bonds[k]; }
  for (const id in S.hh) { const h = S.hh[id]; h.kids = h.kids.filter(k => byId[k] && byId[k].alive); if (!h.members.length && !h.kids.length) { if (h.home && S.bld[h.home]) S.bld[h.home].gone = true; delete S.hh[id]; } }
  for (const id in S.bld) { const b = S.bld[id]; if (b.gone && S.t - b.at > YEAR * 3) delete S.bld[id]; if (!b.done && S.t - b.at > YEAR * 6 && b.type === 'home') delete S.bld[id]; }
}
function step() {
  S.t++;
  if (S.t % 10 === 0) regrow();
  const list = S.cits.slice();
  for (const c of list) {
    if (!c.alive) continue;
    const age = ageOf(c), child = age < 14, winter = season() === 3, cn = natOf(c);
    c.n.f = r2(Math.max(0, c.n.f - (child ? 0.33 : 0.42) * (winter ? (hasTech(cn, 'fire') ? 1.05 : 1.15) : 1)));
    if (!(c.task && c.task.k === 'sleep')) c.n.e = r2(Math.max(0, c.n.e - 0.3));
    c.n.s = r2(Math.max(0, c.n.s - 0.27));
    c.hungry = c.n.f <= 0 ? c.hungry + 1 : 0;
    if (c.n.f < 40 && c.inv.f > 0) { c.inv.f--; c.n.f = Math.min(100, c.n.f + 35); }
    if (child && c.n.f < 45) feedChild(c);
    const n = natOf(c); if (age >= 60 && c.n.f < 40 && hasLaw(n, 'elders') && n.store.f >= 1) { n.store.f -= 1; c.n.f = Math.min(100, c.n.f + 32); }
    lifeChecks(c); if (!c.alive) continue;
    if (age < 4) { if (!c.task || !c.path.length) { const p = byId[c.p[0]] && byId[c.p[0]].alive ? byId[c.p[0]] : null; const hh = hhOf(c); const b = hh && hh.home ? S.bld[hh.home] : null; const tgt = b && b.done ? b : p; if (tgt && R() < 0.3) { const x = clamp(tgt.x + Math.floor(R() * 3) - 1, 0, W - 1), y = clamp(tgt.y + Math.floor(R() * 3) - 1, 0, H - 1); if (S.ter[idx(x, y)] !== WATER) setPath(c, idx(x, y), 30); c.task = { k: 'wander' }; } } else moveStep(c); continue; }
    if (c.task) runTask(c); else decide(c);
    if (c.path.length && cn && hasTech(cn, 'roads') && R() < 0.45) { const dx = c.x - cn.cap.x, dy = c.y - cn.cap.y; if (dx * dx + dy * dy < 196) moveStep(c); }
  }
  if (S.t % 10 === 0) births();
  if (S.t % 20 === 0) nationChecks();
  if (S.t % (YEAR / 2) === 0) politics();
  if (S.t % (YEAR / 4) === 0) snapshotHist();
  if (S.t % 120 === 0) prune();
  if (S.t % YEAR === 0) { const y = yearOf(S.t); if (y % 5 === 0) { const ns = Object.values(S.nats).filter(n => n.alive); ev('misc', `Year ${y}: ${alive().length} people${ns.length ? ' in ' + ns.length + ' nation' + (ns.length > 1 ? 's' : '') : ''}.`, []); } }
  if (!alive().length && !S.extinct) { S.extinct = true; ev('death', 'The last citizen is gone. The land is quiet.', []); }
}
function advance(state, n, hooks) { use(state); HK = hooks || {}; for (let i = 0; i < n; i++) step(); HK = {}; return state; }

/* ---------- AI intents ---------- */
const JR_KEEP = 5, JR_CHARS = 300;
const GOALS = ['food', 'wood', 'stone', 'build', 'social', 'explore', 'rest', 'teach', 'learn', 'trade', 'gift', 'reconcile', 'invent', 'festival'];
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
    c.ai.hits = 0;
    if (n && n.leader === c.id && a.diplo && typeof a.diplo === 'object') { const d = {}; for (const k in a.diplo) { const o = S.nats[k]; if (o && o.alive && o.id !== n.id && DIPLO.includes(a.diplo[k])) d[o.id] = a.diplo[k]; } if (Object.keys(d).length) c.ai.diplo = d; }
    if (c.ai.goal === 'festival' && !(n && n.leader === c.id)) c.ai.goal = 'social';
    const jl = (Array.isArray(a.journal) ? a.journal : a.journal ? [a.journal] : []).map(x => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 2).join(' ').slice(0, JR_CHARS);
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
/* compact view of the world for the model */
function brief(state) {
  use(state);
  const al = alive();
  const nats = Object.values(S.nats).filter(n => n.alive).map(n => ({ id: n.id, name: n.name, leader: n.leader, laws: n.laws.map(l => l.id), pop: members(n).length, store: { f: Math.round(n.store.f), w: Math.round(n.store.w), s: Math.round(n.store.s) }, election_in_years: r2((n.nextElection - S.t) / YEAR), ties: n.ties, tech: Object.keys(n.tech), researching: n.rt ? `${n.rt} ${Math.round(100 * (n.prog[n.rt] || 0) / TECH[n.rt].cost)}%` : '', can_research: availTech(n), festival_ready: !n.fest && S.t - n.lastFest >= YEAR * 0.75 }));
  const cits = al.filter(c => ageOf(c) >= 12).map(c => {
    const rel = Object.entries(c.rel).filter(([k]) => byId[k] && byId[k].alive).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4).map(([k, v]) => `${k}:${v.toFixed(2)}`).join(' ');
    const hh = hhOf(c), bonds = { friends: [], rivals: [] };
    for (const k in S.bonds) { const [x, y] = k.split('-').map(Number); if (x === c.id || y === c.id) bonds[S.bonds[k]].push(x === c.id ? y : x); }
    const extra = `|skill f${c.sk.f.toFixed(1)} w${c.sk.w.toFixed(1)} s${c.sk.s.toFixed(1)} b${c.sk.b.toFixed(1)}|edu ${c.edu.toFixed(1)}${c.mentor ? '|mentor ' + c.mentor : ''}${bonds.friends.length ? '|friends ' + bonds.friends.slice(0, 4).join(',') : ''}${bonds.rivals.length ? '|rivals ' + bonds.rivals.slice(0, 3).join(',') : ''}|carry f${c.inv.f} w${c.inv.w} s${c.inv.s}`;
    return `${c.id}|${c.name}|age ${Math.floor(ageOf(c))}|tr c${c.tr.coop.toFixed(1)} a${c.tr.amb.toFixed(1)} u${c.tr.cur.toFixed(1)} g${c.tr.agg.toFixed(1)} k${c.tr.gen.toFixed(1)}|needs f${Math.round(c.n.f)} e${Math.round(c.n.e)} s${Math.round(c.n.s)}|nat ${c.nat || '-'}|partner ${c.partner || '-'}|kids ${c.kids.filter(k => byId[k] && byId[k].alive).length}|home ${hh && hh.home ? 'yes' : 'no'}|rel ${rel}${extra}`;
  });
  return { year: yearOf(S.t), season: SEASONS[season()], population: al.length, nations: nats, laws_available: Object.fromEntries(Object.entries(LAWS).map(([k, v]) => [k, v.name + (v.tech ? ' (needs ' + v.tech + ')' : '')])), techs: Object.fromEntries(Object.entries(TECH).map(([k, v]) => [k, v.name + (v.req.length ? ' (needs ' + v.req.join('+') + ')' : '')])), citizens: cits,
    recent: S.events.slice(-8).map(e => e.text) };
}
function summary(state) {
  use(state);
  const al = alive(), ns = Object.values(S.nats);
  return { year: yearOf(S.t), t: S.t, pop: al.length, births: S.stats.births, deaths: S.stats.deaths, households: S.stats.households, gens: al.reduce((m, c) => Math.max(m, c.gen), 0),
    nations: ns.filter(n => n.alive).map(n => ({ name: n.name, leader: (byId[n.leader] || {}).name, laws: n.laws.map(l => LAWS[l.id].name), pop: members(n).length, ties: n.ties, tech: Object.keys(n.tech || {}) })), fallen: ns.filter(n => !n.alive).map(n => n.name), laws: S.stats.laws, elections: S.stats.elections, inventions: S.stats.inventions || 0, gifts: S.stats.gifts || 0, lessons: S.stats.lessons || 0, festivals: S.stats.festivals || 0, quarrels: S.stats.quarrels || 0, trades: S.stats.trades || 0, bonds: Object.values(S.bonds || {}).reduce((o, v) => (o[v] = (o[v] || 0) + 1, o), {}) };
}

const TICK_MS = 3000; // live worlds: one tick per 3 real seconds (a year is 12 minutes)
const API = { TICK_MS, W, H, N, YEAR, SEASON, CAP, WATER, GRASS, FIELD, FOREST, STONE, SEASONS, LAWS, BTYPES, GOALS, TR,
  TECH, SKN, DIPLO, hasTech: (n, id) => hasTech(n, id), availTech: n => availTech(n), create, advance, applyIntents, brief, summary, journalOf, recordMirror, JR_KEEP, JR_CHARS, use: s => use(s), ageOf: c => (S.t - c.born) / YEAR, yearOf, seasonOf: t => Math.floor((t % YEAR) / SEASON),
  byId: id => byId[id], members: n => members(n) };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.BN = API;
})(typeof self !== 'undefined' ? self : this);
