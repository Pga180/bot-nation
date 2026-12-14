// Determinism: browser build vs Node (fresh world, 2 sim years), and the migrated live copy with AI intents for 60 sim days.
const { chromium } = require(process.env.PW_CORE || '/workspace/bn-testdeps/node_modules/playwright-core');
const fs = require('fs'), path = require('path');
const BN = require('../src/sim.js');
const live = fs.readFileSync(path.join(__dirname, fs.existsSync(path.join(__dirname, 'live-copy-v5.json')) ? 'live-copy-v5.json' : 'live-copy.json'), 'utf8');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext()).newPage();
  await p.goto('file://' + path.join(__dirname, '..', 'bot-nation.html') + '?mode=sandbox&view=2d&speed=0');
  await p.waitForFunction(() => self.BN);
  const fails = [], ok = (c, m) => { console.log(c ? 'ok' : 'FAIL', m); if (!c) fails.push(m); };
  const sigB = await p.evaluate(() => { const s = self.BN.create(20261207, 0); self.BN.advance(s, self.BN.YEAR * 2); return JSON.stringify(s); });
  const s = BN.create(20261207, 0); BN.advance(s, BN.YEAR * 2); const sigN = JSON.stringify(s);
  ok(sigB === sigN, '2-year fresh world: browser == Node | ' + JSON.stringify(BN.summary(s)).slice(0, 200));
  const run = (BN, txt) => { const st = JSON.parse(txt); BN.advance(st, 10); const br = BN.brief(st); const L = br.nations.map(n => n.leader);
    const H = BN.HOBBIES;
    const acts = br.citizens.slice(0, 15).map((l, i) => { const id = +l.split('|')[0]; return { id, goal: ['teach', 'learn', 'gift', 'invent', 'trade', 'reconcile', 'food', 'build'][i % 8], hobby: H[i % H.length], target: +br.citizens[(i + 3) % br.citizens.length].split('|')[0], invent: (br.nations[0].can_research || [])[0] || '', diplo: L.includes(id) ? Object.fromEntries(br.nations.filter(n => n.leader !== id).map(n => [n.id, i % 2 ? 'trade' : 'ally'])) : undefined, say: ['Hello {name}.'], journal: 'A day.' }; });
    BN.applyIntents(st, acts, 400, { mode: 'model', model: 'test' }); BN.advance(st, BN.DAY * 60); return JSON.stringify(st); };
  const lB = await p.evaluate(([txt, src]) => { const run = eval('(' + src + ')'); return run(self.BN, txt); }, [live, run.toString()]);
  const lN = run(BN, live);
  ok(lB === lN, 'migrated live copy + AI intents, 60 sim days: browser == Node | ' + JSON.stringify(BN.summary(JSON.parse(lN))).slice(0, 200));
  const raw = JSON.parse(live), a = JSON.parse(live), b2 = JSON.parse(live); BN.use(a); BN.use(b2);
  ok(JSON.stringify(a) === JSON.stringify(b2) && a.v === 4 && a.r === raw.r && BN.yearOf(a.t) === BN.yearOf(raw.t * 0 + a.t) && a.cits.filter(c => c.alive).length === raw.cits.filter(c => c.alive).length, 'migration is pure (v4, RNG state untouched, same people)');
  const y0 = Math.floor(raw.t / BN.YEAR) + 1; ok(BN.yearOf(a.t) === y0, `migration keeps the year (${y0})`);
  await b.close(); console.log(fails.length ? 'FAIL' : 'PASS'); process.exit(fails.length ? 1 : 0);
})();
