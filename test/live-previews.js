const { chromium } = require(process.env.PW_CORE || '/workspace/bn-testdeps/node_modules/playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];
  const shot = async (file, vp, o) => {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: o.dpr || 1, isMobile: !!o.mobile, hasTouch: !!o.mobile });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(file + ': ' + e.message));
    await p.goto('https://pga180.github.io/bot-nation/?mode=live&cb=' + Date.now());
    await p.waitForFunction(() => self.BNApp && self.BNApp.S && self.BNApp.mode === 'live', null, { timeout: 25000 });
    await p.waitForTimeout(500);
    if (o.who) await p.evaluate(() => { const S = self.BNApp.S; const n = Object.values(S.nats).find(n => n.alive); self.BNApp.select(n.leader); });
    await p.click(`#tabs button[data-tab="${o.tab}"]`);
    if (o.zoom) for (let i = 0; i < o.zoom; i++) await p.click('#zin');
    await p.waitForTimeout(14000);
    const nb = await p.evaluate(() => self.BNApp.bubbles());
    await p.screenshot({ path: '/workspace/bot-nation/' + file });
    console.log(file, 'bubbles', nb, 'ai chip:', await p.textContent('#mindChip'));
    await ctx.close();
  };
  await shot('preview-desktop.png', { width: 1440, height: 900 }, { tab: 'cit', who: 1, zoom: 1 });
  await shot('preview-desktop-mirror.png', { width: 1440, height: 900 }, { tab: 'mirror', zoom: 1 });
  await shot('preview-fold-unfolded.png', { width: 884, height: 1104 }, { tab: 'cit', who: 1, mobile: true, dpr: 2 });
  await shot('preview-fold-folded.png', { width: 344, height: 882 }, { tab: 'mirror', mobile: true, dpr: 2 });
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
