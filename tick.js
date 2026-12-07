#!/usr/bin/env node
/* Bot Nation server tick. Advances the shared world and writes it back.
   Usage:
     node tick.js --file world.json            work on a local file
     node tick.js --publish                    read/write world.json on the `state` branch of the GitHub repo
     node tick.js --publish --new [--seed N]   start a fresh world (used once)
   Env:
     GITHUB_TOKEN or GH_TOKEN_PGA180   token with contents:write on the repo (only for --publish)
     BN_REPO                           default Pga180/bot-nation
     XAI_API_KEY                       when set, citizens' intents come from an xAI model; otherwise scripted rules only
     XAI_MODEL                         default grok-4.20-0309-non-reasoning (falls back to a model the API lists)
     BN_AI_EVERY_MIN                   minutes between model calls, default 30
     BN_AI_BATCH                       citizens per model call, default 15
   The key is only read from the environment. It is never written to the state or printed. */
'use strict';
const fs = require('fs');
const path = require('path');
const BN = require('./src/sim.js');

const TICK_MS = BN.TICK_MS;
const MAX_TICKS_PER_RUN = BN.YEAR * 10; // up to 2 hours of missed real time is simulated; beyond that the gap is skipped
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
const SYSTEM = `You are the minds of citizens in "Bot Nation", a peaceful, family-friendly village simulation. Each citizen is a small bot with traits (c=cooperation, a=ambition, u=curiosity, g=aggression, k=generosity, 0-1) and needs (f=food, e=energy, s=social, 0-100; low means urgent).
For EACH listed citizen decide their plan for the next while. Stay in character with their traits, needs, relationships (rel id:affinity -1..1), nation and laws.
Return ONLY JSON: {"a":[{"id":<id>,"goal":"food|wood|stone|build|social|explore|rest","talk":<citizen id to seek out or 0>,"say":["2-3 short lines this citizen says aloud, max 12 words each, plain words, may use {name} for the listener"],"reply":"one short line they say when someone talks to them","pair":<id of an unpartnered adult they wish to form a household with, or 0>,"vote":<id they back for leader in their nation, or 0>,"laws":{"<law_id>":1 or -1 for laws they support or oppose},"propose":"<law_id the citizen wants passed, only if they lead a nation, else empty>","think":"under 15 words"}]}
Rules: keep everything kind and non-graphic; no romance details (households are just partnerships); no violence; never mention being an AI. Use only ids that appear in the data.`;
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
  BN.use(state);
  const al = state.cits.filter(c => c.alive && BN.ageOf(c) >= 12);
  const leaders = new Set(Object.values(state.nats).filter(n => n.alive).map(n => n.leader));
  const score = c => (leaders.has(c.id) ? 100 : 0) + (!c.ai || c.ai.until < state.t ? 50 : 0) + (c.ai ? -c.ai.until / 1e6 : 10);
  return al.sort((a, b) => score(b) - score(a) || a.id - b.id).slice(0, AI_BATCH).map(c => c.id);
}
async function askModel(state, key) {
  const model = await pickModel(key);
  const b = BN.brief(state);
  const ids = new Set(chooseBatch(state));
  const data = { year: b.year, season: b.season, population: b.population, nations: b.nations, laws_available: b.laws_available, recent_events: b.recent,
    decide_for: b.citizens.filter(l => ids.has(+l.split('|')[0])), others: b.citizens.filter(l => !ids.has(+l.split('|')[0])).map(l => l.split('|').slice(0, 3).join('|')) };
  const body = { model, temperature: 0.8, max_tokens: 2400, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(data) }] };
  const r = await fetch('https://api.x.ai/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`xAI ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '{}';
  const out = JSON.parse(txt.replace(/^```(json)?|```$/g, '').trim());
  const acts = (out.a || out.actions || []).filter(a => ids.has(+a.id));
  return { model, acts, usage: j.usage || {} };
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
  // 2. ask the model for new intents
  const key = process.env.XAI_API_KEY;
  const lastAi = (state.ai && state.ai.realAt) || 0;
  if (key && !flag('--no-ai') && (now - lastAi >= AI_EVERY || flag('--force-ai'))) {
    try {
      const { model, acts, usage } = await askModel(state, key);
      const span = Math.round((AI_EVERY * 2.5) / TICK_MS);
      const n = BN.applyIntents(state, acts, span, { mode: 'model', model, realAt: now, tokens: (usage.total_tokens || 0) });
      log(`model ${model}: ${n} citizens got new plans (${usage.prompt_tokens || '?'} in / ${usage.completion_tokens || '?'} out tokens)`);
    } catch (e) {
      state.ai = Object.assign(state.ai || {}, { mode: 'scripted', error: String(e.message || e).slice(0, 160), errAt: now });
      log('model call failed, scripted fallback:', e.message);
    }
  } else if (!key) { state.ai = Object.assign(state.ai || {}, { mode: 'scripted', model: '' }); log('no XAI_API_KEY: scripted rules drive the citizens'); }
  state.rev = (state.rev || 0) + 1;
  state.servedAt = now;
  const sm = BN.summary(state);
  const msg = `tick: year ${sm.year}, ${sm.pop} people, ${sm.nations.length} nation(s), t=${state.t}`;
  if (publish) await saveRemote(state, head, msg);
  if (file) fs.writeFileSync(file, JSON.stringify(state));
  log(msg, '| advanced', due, 'ticks |', JSON.stringify(sm.nations.map(n => n.name + ' led by ' + n.leader)));
}
main().catch(e => { console.error('[tick] failed:', e.message); process.exit(1); });
