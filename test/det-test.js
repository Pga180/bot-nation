// Determinism: browser build vs Node over 20 years (fresh world), and over 5 years on the migrated live copy with v3 AI intents.
const { chromium } = require('/workspace/campus-app/test/node_modules/playwright-core');
const fs = require('fs'), path = require('path');
const BN = require('../src/sim.js');
const live = fs.readFileSync(path.join(__dirname, 'live-copy.json'), 'utf8');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext()).newPage();
  await p.goto('file://' + path.join(__dirname, '..', 'bot-nation.html') + '?mode=sandbox&view=2d');
  await p.waitForFunction(() => self.BN);
  const fails = [], ok = (c, m) => { console.log(c ? 'ok' : 'FAIL', m); if (!c) fails.push(m); };
  const sigB = await p.evaluate(() => { const s = self.BN.create(20261207, 0); self.BN.advance(s, 240 * 20); return JSON.stringify(s); });
  const s = BN.create(20261207, 0); BN.advance(s, 240 * 20); const sigN = JSON.stringify(s);
  ok(sigB === sigN, '20-year fresh world: browser == Node | ' + JSON.stringify(BN.summary(s)).slice(0, 240));
  const run = (BN, txt) => { const st = JSON.parse(txt); BN.advance(st, 10); const br = BN.brief(st); const L = br.nations.map(n => n.leader);
    const acts = br.citizens.slice(0, 12).map((l, i) => { const id = +l.split('|')[0]; return { id, goal: ['teach', 'learn', 'gift', 'invent', 'trade', 'reconcile'][i % 6], target: +br.citizens[(i + 3) % br.citizens.length].split('|')[0], invent: (br.nations[0].can_research || [])[0] || '', diplo: L.includes(id) ? Object.fromEntries(br.nations.filter(n => n.leader !== id).map(n => [n.id, 'share'])) : undefined, say: ['Hello {name}.'], journal: 'A day.' }; });
    BN.applyIntents(st, acts, 600, { mode: 'model', model: 'test' }); BN.advance(st, 240 * 5); return JSON.stringify(st); };
  const lB = await p.evaluate(([txt, src]) => { const run = eval('(' + src + ')'); return run(self.BN, txt); }, [live, run.toString()]);
  const lN = run(BN, live);
  ok(lB === lN, 'migrated live copy + v3 intents, 5 years: browser == Node | ' + JSON.stringify(BN.summary(JSON.parse(lN))).slice(0, 240));
  const a = JSON.parse(live), b2 = JSON.parse(live); BN.use(a); BN.use(b2); ok(JSON.stringify(a) === JSON.stringify(b2) && a.v === 2 && a.r === JSON.parse(live).r, 'migration is pure (v2, RNG state untouched)');
  await b.close(); console.log(fails.length ? 'FAIL' : 'PASS'); process.exit(fails.length ? 1 : 0);
})();
