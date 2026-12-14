const { chromium } = require(process.env.PW_CORE || '/workspace/bn-testdeps/node_modules/playwright-core');
const BN = require('../src/sim.js');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('https://pga180.github.io/bot-nation/?mode=live&cb=' + Date.now());
  await p.waitForFunction(() => self.BNApp && self.BNApp.S && self.BNApp.mode === 'live', null, { timeout: 20000 });
  await p.waitForTimeout(7000);
  const r = await p.evaluate(() => { const S = self.BNApp.S; return { t: S.t, mode: self.BNApp.mode, live: !document.querySelector('#liveBox').classList.contains('off'), sig: JSON.stringify(S.cits.map(c => [c.id, c.x, c.y, c.n, c.rel])) + JSON.stringify(S.nats) + S.r }; });
  // Node: same snapshot, advanced to the same tick, must match exactly
  const raw = await (await fetch('https://raw.githubusercontent.com/Pga180/bot-nation/state/world.json?cb=' + Date.now())).json();
  BN.advance(raw, r.t - raw.t);
  const sig = JSON.stringify(raw.cits.map(c => [c.id, c.x, c.y, c.n, c.rel])) + JSON.stringify(raw.nats) + raw.r;
  console.log('browser t', r.t, 'mode', r.mode, 'live badge on', r.live, '| deterministic match with Node:', sig === r.sig);
  await p.screenshot({ path: '/workspace/bot-nation/test/live-check.png' });
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
