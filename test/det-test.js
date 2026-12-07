const { chromium } = require('/workspace/campus-app/test/node_modules/playwright-core');
const BN = require('../src/sim.js');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext()).newPage();
  await p.goto('file:///workspace/bot-nation/bot-nation.html?mode=sandbox');
  await p.waitForFunction(() => self.BN);
  const sigB = await p.evaluate(() => { const s = self.BN.create(20261207, 0); self.BN.advance(s, 240 * 20); return JSON.stringify(s); });
  const s = BN.create(20261207, 0); BN.advance(s, 240 * 20); const sigN = JSON.stringify(s);
  console.log('20-year browser vs Node identical:', sigB === sigN, '| summary', JSON.stringify(BN.summary(s)).slice(0, 300));
  await b.close();
})();
