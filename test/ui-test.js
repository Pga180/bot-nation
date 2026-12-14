const { chromium } = require(process.env.PW_CORE || '/workspace/bn-testdeps/node_modules/playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const url = 'file://' + require('path').join(__dirname, '..', 'bot-nation.html') + '?mode=sandbox&new=1';
  const errs = [];
  const run = async (name, vp, opts) => {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: opts.dpr || 1, isMobile: !!opts.mobile, hasTouch: !!opts.mobile });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(name + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(name + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(800);
    const res = await p.evaluate(async (years) => {
      const A = self.BNApp, BN = self.BN, out = [];
      for (let y = 0; y < years; y++) { A.step(BN.YEAR); const s = BN.summary(A.S); out.push(`y${s.year}:p${s.pop}/n${s.nations.length}`); await new Promise(r => setTimeout(r, 30)); }
      return { trace: out.join(' '), sum: BN.summary(A.S) };
    }, opts.years);
    // let it run live for a bit at 5x so bubbles and movement are visible
    await p.click('#speedBox button[data-sp="100"]');
    await p.waitForTimeout(2500);
    if (opts.select) { await p.evaluate(() => { const S = self.BNApp.S; const n = Object.values(S.nats).find(n => n.alive); if (n) self.BNApp.select(n.leader); }); }
    if (opts.tab) await p.click(`#tabs button[data-tab="${opts.tab}"]`);
    if (opts.zoom) { for (let i = 0; i < opts.zoom; i++) await p.click('#zin'); }
    await p.waitForTimeout(1500);
    // force a moment with several fresh bubbles: step a few ticks with hooks live
    await p.evaluate(() => { for (let i = 0; i < 25; i++) self.BNApp.step(1); });
    await p.waitForTimeout(400);
    const nb = await p.evaluate(() => self.BNApp.bubbles());
    await p.screenshot({ path: require('path').join(process.env.OUT || require('path').join(__dirname, '..'), `preview-${name}.png`) });
    console.log(name, res.trace); console.log('  summary', JSON.stringify(res.sum).slice(0, 500)); console.log('  bubbles alive', nb);
    await ctx.close();
  };
  await run('desktop', { width: 1440, height: 900 }, { years: 12, tab: 'nations', zoom: 1 });
  await run('fold-unfolded', { width: 884, height: 1104 }, { years: 10, mobile: true, dpr: 2, select: true });
  await run('fold-folded', { width: 344, height: 882 }, { years: 8, mobile: true, dpr: 2, tab: 'chron' });
  console.log('ERRORS', errs.length ? errs : 'none');
  await b.close();
})();
