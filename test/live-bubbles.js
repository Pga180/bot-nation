const { chromium } = require(process.env.PW_CORE || '/workspace/bn-testdeps/node_modules/playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto('https://pga180.github.io/bot-nation/?mode=live&cb=' + Date.now());
  await p.waitForFunction(() => self.BNApp && self.BNApp.S && self.BNApp.mode === 'live', null, { timeout: 25000 });
  await p.evaluate(() => { const S = self.BNApp.S; const n = Object.values(S.nats).find(n => n.alive); self.BNApp.select(n.leader); });
  await p.click('#zin'); await p.click('#followBtn');
  let nb = 0; for (let i = 0; i < 300 && nb < 1; i++) { await p.waitForTimeout(500); nb = await p.evaluate(() => self.BNApp.bubbles()); }
  await p.waitForTimeout(1800);
  const lines = await p.evaluate(() => { const S = self.BNApp.S; return S.cits.filter(c => c.alive).flatMap(c => c.said.slice(-1).map(s => c.name + ': ' + s.text)).slice(0, 10); });
  await p.screenshot({ path: '/workspace/bot-nation/preview-desktop.png' });
  console.log('bubbles', nb); console.log(lines.join('\n'));
  await b.close();
})();
