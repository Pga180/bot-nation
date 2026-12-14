#!/usr/bin/env node
/* Bot Nation alerts: is anything wrong with the live world, and what interesting happened since a given time?
   Usage:
     node alerts.js                                  check the live world (state branch), events from the last 24 hours
     node alerts.js --since 2026-12-13T18:00:00Z     only events after that moment (real time)
     node alerts.js --seen ~/.bot-nation-alerts.json remember what was reported; each item is reported once
                                                     (a "wrong" item again only after 6 hours), and --since defaults to the last check
     node alerts.js --file world.json                check a local file instead
     node alerts.js --stale-hours 2                  how late the server tick may be before it counts as wrong (default 2)
   Prints JSON: {checkedAt, world, wrong:[{kind,text,date}], interesting:[{kind,text,date,at}]}. "date" is the sim date.
   Exit code 0 always (2 if the world could not be read). No token needed: the state branch is public. */
'use strict';
const fs = require('fs'), path = require('path');
const BN = require('./src/sim.js');
const args = process.argv.slice(2), opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const URLS = ['https://raw.githubusercontent.com/' + (process.env.BN_REPO || 'Pga180/bot-nation') + '/state/world.json'];
async function load() {
  const f = opt('--file', null); if (f) return JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const u of URLS) { try { const r = await fetch(u + '?cb=' + Date.now(), { cache: 'no-store' }); if (r.ok) return await r.json(); } catch (e) {} }
  throw new Error('could not fetch the live world');
}
(async () => {
  const now = Date.now(), seenF = opt('--seen', null) ? opt('--seen').replace(/^~/, process.env.HOME || '') : null;
  let seen = { last: 0, keys: [], wrong: {} }; if (seenF && fs.existsSync(seenF)) { try { seen = Object.assign(seen, JSON.parse(fs.readFileSync(seenF, 'utf8'))); } catch (e) {} }
  let state; try { state = await load(); } catch (e) { console.log(JSON.stringify({ checkedAt: new Date(now).toISOString(), wrong: [{ kind: 'unreachable', text: 'The live world could not be read: ' + e.message, date: '' }], interesting: [] }, null, 2)); process.exit(2); }
  const sinceArg = opt('--since', null), since = sinceArg ? Date.parse(sinceArg) : seen.last || now - 86400000;
  const out = BN.alerts(state, { now, since, staleHours: +opt('--stale-hours', 2) });
  if (seenF) {
    const keys = new Set(seen.keys), key = i => i.kind + '|' + i.date + '|' + i.text.slice(0, 60);
    out.interesting = out.interesting.filter(i => !keys.has(key(i))); for (const i of out.interesting) keys.add(key(i));
    out.wrong = out.wrong.filter(w => !(seen.wrong[w.kind] && now - seen.wrong[w.kind] < 6 * 3600000)); for (const w of out.wrong) seen.wrong[w.kind] = now;
    seen.keys = [...keys].slice(-500); seen.last = now; fs.mkdirSync(path.dirname(seenF), { recursive: true }); fs.writeFileSync(seenF, JSON.stringify(seen));
  }
  console.log(JSON.stringify(out, null, 2));
})();
