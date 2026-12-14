// v5 engine systems (Node only): live-world migration, songs, musicians, weather, illness, moods, rare events, wishes, alerts.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const BN = require('../src/sim.js');
const fails = [], ok = (c, m) => { console.log(c ? 'ok' : 'FAIL', m); if (!c) fails.push(m); };
const liveTxt = fs.readFileSync(path.join(__dirname, 'live-copy-v5.json'), 'utf8'), raw = JSON.parse(liveTxt);
// 1. in-place migration of the live world
const a = JSON.parse(liveTxt); BN.use(a);
ok(a.v === 4 && a.r === raw.r && a.seed === raw.seed && a.t === raw.t, 'live world migrates in place (same seed, RNG state, clock)');
ok(BN.alive().length === raw.cits.filter(c => c.alive).length, 'same people (' + BN.alive().length + ')');
ok(Object.values(a.songs).filter(s => s.anthem).length === Object.values(a.nats).filter(n => n.alive).length, 'each nation got an anthem by its founding leader');
ok(BN.alive().every(c => typeof c.mood === 'number' && Array.isArray(c.mem) && Array.isArray(c.songs)), 'citizens got mood, memories and songs');
const b = JSON.parse(liveTxt); BN.use(b); ok(JSON.stringify(a) === JSON.stringify(b), 'migration is deterministic');
// 2. run the live copy forward 1 sim year twice: identical, and new systems active
const run = () => { const s = JSON.parse(liveTxt); BN.advance(s, BN.YEAR); return s; };
const s1 = run(), s2 = run(); ok(JSON.stringify(s1) === JSON.stringify(s2), 'one sim year on the live copy is deterministic');
BN.use(s1); const evs = s1.events, ty = t => evs.filter(e => e.type === t).length;
ok(Object.keys(s1.songs).length > 4 && s1.stats.songs > 0, 'songs composed (' + s1.stats.songs + ', ' + Object.keys(s1.songs).length + ' kept)');
ok(Object.values(s1.songs).some(s => s.kn > 3), 'songs spread between citizens (top: ' + Math.max(...Object.values(s1.songs).map(s => s.kn)) + ' singers)');
ok(Object.values(s1.songs).some(s => s.ns.length > 1), 'a song reached more than one nation');
ok(s1.stats.illnesses > 0, 'illness happens (' + s1.stats.illnesses + ')');
ok(new Set(s1.hist.length ? [] : []).size === 0 && s1.stats.rare > 0, 'rare events happen (' + s1.stats.rare + ')');
let sawJob = false, wx = new Set(); const s3 = JSON.parse(liveTxt); for (let d = 0; d < 120; d++) { BN.advance(s3, BN.DAY); wx.add(s3.wx.k); if (BN.alive().some(c => c.job === 'musician')) sawJob = true; }
ok(sawJob, 'musicians work as a job'); ok(wx.size >= 3, 'weather changes (' + [...wx].join(',') + ')');
{ const ms = BN.alive().map(c => c.mood); ok(Math.max(...ms) - Math.min(...ms) > 12, 'moods vary (' + Math.round(Math.min(...ms)) + '-' + Math.round(Math.max(...ms)) + ')'); }
// 3. fresh worlds: births of prodigies, strangers, tags
const f = BN.create(77, 0); BN.advance(f, BN.YEAR * 15); const sm = BN.summary(f);
ok(sm.pop > 15, 'fresh world healthy after 15 years (pop ' + sm.pop + ')'); ok(f.stats.strangers > 0, 'strangers arrive (' + f.stats.strangers + ')');
ok(f.events.some(e => e.tag), 'notable events are tagged');
// 4. wishes: validated and deterministic
const w = JSON.parse(liveTxt); BN.use(w); const al = BN.alive(), c = al[0], n = Object.values(w.nats).find(n => n.alive);
ok(BN.intervene(w, { k: 'gift', id: c.id }).ok, 'gift wish'); ok(BN.intervene(w, { k: 'bless', id: c.id }).ok, 'bless wish');
ok(BN.intervene(w, { k: 'weather', w: 'storm' }).ok && w.wx.k === 'storm', 'weather wish'); ok(!BN.intervene(w, { k: 'weather', w: 'lava' }).ok, 'unknown weather refused');
ok(BN.intervene(w, { k: 'muse', id: c.id }).ok, 'muse wish composes a song'); ok(BN.intervene(w, { k: 'stranger' }).ok, 'stranger wish');
ok(!BN.intervene(w, { k: 'name', id: c.id, name: 'Bob' }).ok, 'only babies can be named'); ok(!BN.intervene(w, { k: 'hack' }).ok, 'unknown wish refused');
const fz = BN.intervene(w, { k: 'festival', nat: n.id }); ok(fz.ok || /already/.test(fz.error), 'festival wish');
const w2 = JSON.parse(liveTxt); BN.use(w2); for (const x of [{ k: 'gift', id: c.id }, { k: 'bless', id: c.id }, { k: 'weather', w: 'storm' }, { k: 'muse', id: c.id }, { k: 'stranger' }, { k: 'festival', nat: n.id }]) BN.intervene(w2, x);
BN.advance(w, BN.DAY * 5); BN.advance(w2, BN.DAY * 5); ok(JSON.stringify(w) === JSON.stringify(w2), 'wishes keep the world deterministic');
// 5. alerts.js
const out = JSON.parse(execFileSync('node', [path.join(__dirname, '..', 'alerts.js'), '--file', path.join(__dirname, 'live-copy-v5.json'), '--since', '2000-01-01T00:00:00Z'], { encoding: 'utf8' }));
ok(out.checkedAt && Array.isArray(out.wrong) && Array.isArray(out.interesting), 'alerts.js prints {checkedAt, wrong, interesting}');
const tmp = path.join(__dirname, 'live-copy-v5-adv.json'); const adv = JSON.parse(liveTxt); BN.advance(adv, BN.YEAR); adv.realAt = Date.now(); adv.servedAt = Date.now(); fs.writeFileSync(tmp, JSON.stringify(adv));
const o2 = JSON.parse(execFileSync('node', [path.join(__dirname, '..', 'alerts.js'), '--file', tmp, '--since', new Date(Date.now() - 8 * 86400000).toISOString()], { encoding: 'utf8' }));
ok(o2.interesting.length > 0 && o2.interesting.every(i => i.text && i.date && i.at), 'interesting events since a time (' + o2.interesting.length + '), e.g. ' + (o2.interesting[0] || {}).text);
ok(!o2.wrong.some(x => x.kind === 'stale'), 'fresh world is not stale');
const seenF = path.join(__dirname, 'alerts-seen.tmp.json'); try { fs.unlinkSync(seenF); } catch (e) {}
const A1 = JSON.parse(execFileSync('node', [path.join(__dirname, '..', 'alerts.js'), '--file', tmp, '--seen', seenF, '--since', '2000-01-01T00:00:00Z'], { encoding: 'utf8' }));
const A2 = JSON.parse(execFileSync('node', [path.join(__dirname, '..', 'alerts.js'), '--file', tmp, '--seen', seenF, '--since', '2000-01-01T00:00:00Z'], { encoding: 'utf8' }));
ok(A1.interesting.length > 0 && A2.interesting.length === 0, 'dedupe: the same item is not reported twice');
const bad = JSON.parse(liveTxt); bad.servedAt = Date.now() - 5 * 3600000; for (const c of bad.cits) if (c.alive) c.alive = c.id % 9 === 0; fs.writeFileSync(tmp, JSON.stringify(bad));
const o3 = JSON.parse(execFileSync('node', [path.join(__dirname, '..', 'alerts.js'), '--file', tmp], { encoding: 'utf8' }));
ok(o3.wrong.some(x => x.kind === 'stale') && o3.wrong.some(x => x.kind === 'population'), 'wrong: stale tick and population collapse detected');
fs.unlinkSync(tmp); fs.unlinkSync(seenF);
console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'PASS'); process.exit(fails.length ? 1 : 0);
