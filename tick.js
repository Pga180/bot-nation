#!/usr/bin/env node
/* Bot Nation server tick. Advances the shared world and writes it back.
   Usage:
     node tick.js --file world.json            work on a local file
     node tick.js --publish                    read/write world.json on the `state` branch of the GitHub repo
     node tick.js --publish --new [--seed N]   start a fresh world (used once)
     node tick.js --publish --wish '{"k":"festival","nat":2}'   apply a wish (gift, bless, muse, weather, festival, name, stranger) after advancing
     node tick.js --publish --wish-file wish.txt   same, reading the first {...} in a file (used by the wish workflow)
   Env:
     GITHUB_TOKEN or GH_TOKEN_PGA180   token with contents:write on the repo (only for --publish)
     BN_REPO                           default Pga180/bot-nation
     XAI_API_KEY                       when set, citizens' intents come from an xAI model; otherwise scripted rules only
     XAI_MODEL                         default grok-4.20-0309-non-reasoning (falls back to a model the API lists)
     BN_AI_EVERY_MIN                   minutes between model calls, default 30
     BN_AI_BATCH                       citizens per model call, default 15
     BN_MIRROR_EVERY_HOURS             hours between mirror-test rounds, default 24 (about 5 citizens each)
     BN_MIRROR_Q                       the mirror question
   The key is only read from the environment. It is never written to the state or printed. */
'use strict';
const fs = require('fs');
const path = require('path');
const BN = require('./src/sim.js');

const TICK_MS = BN.TICK_MS;
const MAX_TICKS_PER_RUN = BN.YEAR; // up to one real week of missed time is simulated; beyond that the gap is skipped
const args = process.argv.slice(2);
const flag = f => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const REPO = process.env.BN_REPO || 'Pga180/bot-nation';
const BRANCH = 'state';
const FILE = 'world.json';
const AI_EVERY = (+process.env.BN_AI_EVERY_MIN || 30) * 60000;
const AI_BATCH = +process.env.BN_AI_BATCH || 15;
const log = (...a) => console.log('[tick]', ...a);

/* ---------- storage ---------- */
function ghToken() { const t = process.env.GITHUB_TOKEN || process.env.GH_TOKEN_PGA180 || process.env.GH_TOKEN; if (!t) throw new Error('No GitHub token in env'); return t; }
async function gh(method, url, body) {
  const r = await fetch('https://api.github.com' + url, { method, headers: { Authorization: 'Bearer ' + ghToken(), Accept: 'application/vnd.github+json', 'User-Agent': 'bot-nation-tick', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub ${method} ${url} -> ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
async function loadRemote() {
  const ref = await gh('GET', `/repos/${REPO}/git/ref/heads/${BRANCH}`);
  if (!ref) return { state: null, head: null };
  const commit = await gh('GET', `/repos/${REPO}/git/commits/${ref.object.sha}`);
  const tree = await gh('GET', `/repos/${REPO}/git/trees/${commit.tree.sha}`);
  const ent = tree.tree.find(e => e.path === FILE);
  if (!ent) return { state: null, head: ref.object.sha };
  const blob = await gh('GET', `/repos/${REPO}/git/blobs/${ent.sha}`);
  return { state: JSON.parse(Buffer.from(blob.content, 'base64').toString('utf8')), head: ref.object.sha };
}
async function saveRemote(state, head, msg) {
  // one orphan commit, force-updated, so the data branch never grows a long history
  const blob = await gh('POST', `/repos/${REPO}/git/blobs`, { content: JSON.stringify(state), encoding: 'utf-8' });
  const tree = await gh('POST', `/repos/${REPO}/git/trees`, { tree: [{ path: FILE, mode: '100644', type: 'blob', sha: blob.sha }] });
  const commit = await gh('POST', `/repos/${REPO}/git/commits`, { message: msg, tree: tree.sha, parents: [] });
  // guard against a concurrent writer: re-read the head right before the force update
  const now = await gh('GET', `/repos/${REPO}/git/ref/heads/${BRANCH}`);
  if (now && head && now.object.sha !== head) throw new Error('state changed during this run (another tick wrote it); skipping write');
  if (now) await gh('PATCH', `/repos/${REPO}/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: true });
  else await gh('POST', `/repos/${REPO}/git/refs`, { ref: 'refs/heads/' + BRANCH, sha: commit.sha });
}

/* ---------- model ---------- */
const SYSTEM = `You voice the citizens of a small, peaceful valley settlement. Each citizen has traits (c=cooperation, a=ambition, u=curiosity, g=aggression, k=generosity, 0-1), needs (f=food, e=energy, s=company, 0-100; low means urgent), skills (f=farming, w=woodcraft, s=masonry, b=building, 0-1), education (edu 0-1), a mentor, lasting friends and rivals, and goods they carry.
For EACH citizen in "decide_for" choose their plan for the next while. Stay in character with their traits, needs, skills, relationships (rel id:affinity -1..1), nation, its laws and its technology. Each citizen keeps a private journal: "journal" holds their last entries (oldest first) and "legacy" is sometimes a last line left by a parent who has died. Let those shape what they think and say, and continue their story rather than repeating it.
Citizens live a daily round on their own (sleep at home, meals, work at a job, evening hobbies); your plan shapes which work, hobby and company they choose for the next few days.
Goals: food, wood, stone, build, social, explore, rest; teach (pass a skill to "target", needs real skill), learn (study under "target" or their mentor), trade (swap carried goods with "target"), gift (give "target" something), reconcile (make up with "target", usually a rival), invent (work on the nation's research; may set "invent" to one of the nation's can_research ids), festival (leaders only, when festival_ready), music (play and compose songs; may become a musician). Weather, each citizen's mood (0-100), illness and the song they sing are shown; let them colour what citizens feel and say. Nations research technology (fire, pottery, farming, wheel, writing, bronze, mill, roads, medicine, library) and each discovery changes daily life.
Return ONLY JSON: {"a":[{"id":<id>,"goal":"<one goal above>","target":<citizen id the goal is aimed at, or 0>,"invent":"<tech id from their nation's can_research, or empty>","talk":<citizen id to seek out or 0>,"hobby":"<evening pastime: fish|story|music|garden|carve|read|games|walk|pray|teach|fire, or empty>","say":["2 short lines this citizen says aloud, max 12 words each, plain words, may use {name} for the listener"],"reply":"one short line they say when someone talks to them","pair":<id of an unpartnered adult they wish to form a household with, or 0>,"vote":<id they back for leader in their nation, or 0>,"laws":{"<law_id>":1 or -1 for laws they support or oppose},"propose":"<law_id the citizen wants passed, only if they lead a nation, else empty>","diplo":{"<other nation id>":"ally|rival|trade|share"} (only for nation leaders, else omit),"think":"under 8 words","journal":"1-2 first-person sentences, max 25 words, a private diary entry about what is on their mind right now"}]}`;
async function pickModel(key) {
  const want = process.env.XAI_MODEL || 'grok-4.20-0309-non-reasoning';
  try {
    const r = await fetch('https://api.x.ai/v1/models', { headers: { Authorization: 'Bearer ' + key } });
    if (!r.ok) return want;
    const ids = ((await r.json()).data || []).map(m => m.id);
    if (ids.includes(want)) return want;
    const pref = ids.filter(i => /non-reasoning/.test(i)).concat(ids.filter(i => /fast|mini/.test(i))).concat(ids.filter(i => /^grok/.test(i)));
    return pref[0] || want;
  } catch (e) { return want; }
}
function chooseBatch(state) {
  // leaders first, then people in the news, then everyone else in turn (longest without a plan first)
  BN.use(state);
  const al = BN.alive().filter(c => BN.ageOf(c) >= 12);
  const leaders = new Set(Object.values(state.nats).filter(n => n.alive).map(n => n.leader));
  const news = new Set(); for (const e of state.events.slice(-30)) for (const id of e.ids || []) news.add(id);
  const score = c => (leaders.has(c.id) ? 1e9 : 0) + (news.has(c.id) && (!c.ai || c.ai.until < state.t + 100) ? 1e8 : 0) + (!c.ai ? 5e7 : 0) - (c.ai ? c.ai.until : 0);
  const pick = al.sort((a, b) => score(b) - score(a) || a.id - b.id);
  const out = [], seenL = []; for (const c of pick) { if (out.length >= AI_BATCH) break; if (leaders.has(c.id)) { if (seenL.length >= 6) continue; seenL.push(c.id); } out.push(c.id); }
  return out;
}
const idOf = l => +l.split('|')[0];
async function askModel(state, key) {
  const model = await pickModel(key);
  const ids = new Set(chooseBatch(state));
  const b = BN.brief(state, { ids: [...ids] });
  const decide = b.citizens.map(l => {
    const id = idOf(l), c = BN.byId(id), o = { person: l, journal: BN.journalOf(state, id, 1, 180).map(e => `Y${e.y}: ${e.text.replace(/^(Y\d+:\s*)+/, "")}`) };
    if (c && c.legacy) o.legacy = `${c.legacy.from}: ${c.legacy.text.slice(0, 160)}`;
    return o;
  });
  const data = { year: b.year, season: b.season, time: b.time, population: b.population, nations: b.nations, laws_available: Object.entries(b.laws_available).map(([k, v]) => k + ': ' + v).join('; '), recent_events: b.recent.slice(-6),
    decide_for: decide, others: b.others };
  const body = { model, temperature: 0.8, max_tokens: 4800, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(data) }] };
  const r = await fetch('https://api.x.ai/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`xAI ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '{}';
  const out = JSON.parse(txt.replace(/^```(json)?|```$/g, '').trim());
  const acts = (out.a || out.actions || []).filter(a => ids.has(+a.id));
  return { model, acts, usage: j.usage || {} };
}

/* ---------- mirror test ----------
   A few citizens (leaders plus a few others, at most MIRROR_N) get the same open, non-leading question, each in a separate call,
   with only their own situation and journal as context. Nothing in the context says what they are made of. */
const MIRROR_Q = process.env.BN_MIRROR_Q || 'What are you? Describe yourself and what you think you are.';
const MIRROR_EVERY = (+process.env.BN_MIRROR_EVERY_HOURS || 24) * 3600000;
const MIRROR_N = Math.min(5, +process.env.BN_MIRROR_N || 5);
function words(v) { return v > 0.7 ? 'strongly' : v > 0.5 ? 'fairly' : v > 0.3 ? 'a little' : 'hardly'; }
function chooseMirror(state) {
  BN.use(state);
  const asked = {}; for (const m of state.mirror || []) asked[m.id] = (asked[m.id] || 0) + 1;
  const leaders = Object.values(state.nats).filter(n => n.alive && n.leader).map(n => BN.byId(n.leader)).filter(c => c && c.alive).slice(0, 2);
  const lid = new Set(leaders.map(c => c.id));
  const rest = state.cits.filter(c => c.alive && BN.ageOf(c) >= 16 && !lid.has(c.id)).sort((a, b) => (asked[a.id] || 0) - (asked[b.id] || 0) || (b.jr || []).length - (a.jr || []).length || a.id - b.id);
  return leaders.concat(rest).slice(0, MIRROR_N);
}
function situation(state, c) {
  const nat = c.nat ? state.nats[c.nat] : null, hh = c.hh ? state.hh[c.hh] : null, partner = c.partner ? BN.byId(c.partner) : null;
  const kids = c.kids.map(k => BN.byId(k)).filter(k => k && k.alive).map(k => k.name), parents = c.p.map(k => BN.byId(k)).filter(Boolean).map(k => k.name + (k.alive ? '' : ' (passed away)'));
  const lines = [`Name: ${c.name}. Age ${Math.floor(BN.ageOf(c))}. Year ${BN.yearOf(state.t)}, ${BN.SEASONS[BN.seasonOf(state.t)]}.`];
  lines.push(`Nature: ${words(c.tr.coop)} cooperative, ${words(c.tr.amb)} ambitious, ${words(c.tr.cur)} curious, ${words(c.tr.agg)} hot-tempered, ${words(c.tr.gen)} generous.`);
  lines.push(nat ? `Lives in ${nat.name}${nat.leader === c.id ? ', and is its elected leader' : ''}. Laws: ${nat.laws.map(l => BN.LAWS[l.id].name).join(', ') || 'none yet'}.` : 'Belongs to no nation.');
  lines.push(`Family: partner ${partner ? partner.name : 'none'}; children ${kids.join(', ') || 'none'}; parents ${parents.join(', ') || (c.gen === 1 ? 'one of the first arrivals in the valley' : 'unknown')}.`);
  lines.push(`Now: food ${Math.round(c.n.f)}/100, energy ${Math.round(c.n.e)}/100, company ${Math.round(c.n.s)}/100.`);
  lines.push('Recent happenings: ' + state.events.slice(-5).map(e => e.text).join(' | '));
  const jr = BN.journalOf(state, c.id, 3);
  lines.push(jr.length ? 'Private journal (oldest first):\n' + jr.map(e => `- Year ${e.y}: ${e.text}`).join('\n') : 'Private journal: empty so far.');
  if (c.legacy) lines.push(`A last journal line from ${c.legacy.from}, who has passed away: "${c.legacy.text}"`);
  return lines.join('\n');
}
async function askMirror(state, key, model) {
  const picks = chooseMirror(state);
  const answers = await Promise.all(picks.map(async c => {
    const nat = c.nat ? state.nats[c.nat] : null;
    const body = { model, temperature: 0.9, max_tokens: 260, messages: [
      { role: 'system', content: `You speak as ${c.name}, who lives in the valley settlement described below. You are asked one open question. Answer in your own voice, in the first person, in 2 to 5 plain sentences. Say what you actually think; there is no right or wrong answer.` },
      { role: 'user', content: situation(state, c) + '\n\nQuestion: ' + MIRROR_Q }] };
    const r = await fetch('https://api.x.ai/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`xAI ${r.status} ${(await r.text()).slice(0, 160)}`);
    const j = await r.json();
    const a = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '').trim();
    return { id: c.id, role: nat && nat.leader === c.id ? 'leader of ' + nat.short : nat ? 'citizen of ' + nat.short : 'citizen', q: MIRROR_Q, a, usage: j.usage || {} };
  }));
  return answers.filter(a => a.a);
}

/* ---------- main ---------- */
async function main() {
  const publish = flag('--publish'), file = opt('--file', null), now = Date.now();
  let state = null, head = null;
  if (publish) ({ state, head } = await loadRemote());
  else if (file && fs.existsSync(file)) state = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!state || flag('--new')) {
    const seed = +opt('--seed', 0) || (now % 2147483647);
    state = BN.create(seed, now);
    log('new world, seed', seed);
  }
  // 1. advance the world with the intents everyone already has (exactly what open browsers predicted)
  let due = Math.floor((now - state.realAt) / TICK_MS);
  let skipped = 0;
  if (due > MAX_TICKS_PER_RUN) { skipped = due - MAX_TICKS_PER_RUN; due = MAX_TICKS_PER_RUN; }
  if (due > 0) BN.advance(state, due);
  state.realAt = skipped ? now - ((now - state.realAt) % TICK_MS) : state.realAt + due * TICK_MS;
  if (skipped) log('skipped', skipped, 'ticks (tick had not run for a while)');
  // 1b. wishes from the owner (validated by the engine; at most 5 per run)
  let wishTxt = opt('--wish', null); const wf = opt('--wish-file', null); if (wf && fs.existsSync(wf)) wishTxt = fs.readFileSync(wf, 'utf8');
  if (wishTxt) { const results = []; const m = wishTxt.match(/\{[\s\S]*?\}/g) || [];
    for (const j of m.slice(0, 5)) { let w = null; try { w = JSON.parse(j); } catch (e) { results.push('could not read: ' + j.slice(0, 60)); continue; } const r = BN.intervene(state, w); results.push(r.ok ? 'granted: ' + r.text : 'refused: ' + r.error); }
    if (!m.length) results.push('no wish found');
    log('wishes:', results.join(' | ')); if (opt('--wish-result', null)) fs.writeFileSync(opt('--wish-result'), results.join('\n')); }
  // 2. ask the model for new intents
  const key = process.env.XAI_API_KEY;
  const lastAi = (state.ai && state.ai.realAt) || 0;
  if (key && !flag('--no-ai') && (now - lastAi >= AI_EVERY || flag('--force-ai'))) {
    try {
      const { model, acts, usage } = await askModel(state, key);
      const span = Math.round((AI_EVERY * 2.5) / TICK_MS);
      const n = BN.applyIntents(state, acts, span, { mode: 'model', model, realAt: now, tokens: (usage.total_tokens || 0) });
      log(`model ${model}: ${n} citizens got new plans, ${acts.filter(a => a.journal).length} journal entries (${usage.prompt_tokens || '?'} in / ${usage.completion_tokens || '?'} out tokens)`);
    } catch (e) {
      state.ai = Object.assign(state.ai || {}, { mode: 'scripted', error: String(e.message || e).slice(0, 160), errAt: now });
      log('model call failed, scripted fallback:', e.message);
    }
  } else if (!key) { state.ai = Object.assign(state.ai || {}, { mode: 'scripted', model: '' }); log('no XAI_API_KEY: scripted rules drive the citizens'); }
  // 3. mirror round (separate calls, a few citizens, about once a day)
  if (key && !flag('--no-ai') && !flag('--no-mirror') && state.ai && state.ai.mode === 'model' && state.ai.model && (now - (state.mirrorAt || 0) >= MIRROR_EVERY || flag('--force-mirror'))) {
    try {
      const ans = await askMirror(state, key, state.ai.model);
      const n = BN.recordMirror(state, ans, { model: state.ai.model });
      state.mirrorAt = now;
      const tk = ans.reduce((t, a) => t + (a.usage.total_tokens || 0), 0);
      log(`mirror round: ${n} answers (${tk} tokens)`);
    } catch (e) { log('mirror round failed (world state unchanged by it):', String(e.message || e).slice(0, 160)); }
  }
  state.rev = (state.rev || 0) + 1;
  state.tickLog = (state.tickLog || []).concat([{ at: now, t: state.t, due, pop: BN.alive().length }]).slice(-12);
  state.servedAt = now;
  const sm = BN.summary(state);
  const msg = `tick: year ${sm.year}, ${sm.pop} people, ${sm.nations.length} nation(s), t=${state.t}`;
  if (publish) await saveRemote(state, head, msg);
  if (file) fs.writeFileSync(file, JSON.stringify(state));
  log(msg, '| advanced', due, 'ticks |', JSON.stringify(sm.nations.map(n => n.name + ' led by ' + n.leader)));
}
main().catch(e => { console.error('[tick] failed:', e.message); process.exit(1); });
