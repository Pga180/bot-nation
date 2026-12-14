const { chromium } = require(process.env.PW_CORE || '/workspace/bn-testdeps/node_modules/playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + require('path').join(__dirname, '..', 'bot-nation.html') + '?mode=sandbox&new=1'); await p.waitForTimeout(500);
  const r = await p.evaluate(() => { const A = self.BNApp, BN = self.BN; A.step(BN.YEAR * 6); const S = A.S; const al = S.cits.filter(c => c.alive);
    BN.applyIntents(S, al.map(c => ({ id: c.id, goal: 'food', journal: ['Test entry for ' + c.name + '.'] })), 50, { mode: 'model', model: 'm' });
    BN.recordMirror(S, al.slice(0, 3).map(c => ({ id: c.id, a: 'I am ' + c.name + ' and this is my answer.', q: 'What are you?', role: 'citizen' })), { model: 'm' });
    A.select(al[0].id); return al[0].name; });
  await p.waitForTimeout(500);
  const jr = await p.$$eval('#p-cit .jr', n => n.length);
  await p.click('#tabs button[data-tab="mirror"]'); await p.waitForTimeout(300);
  const ans = await p.$$eval('#p-mirror .ans', n => n.length);
  await p.click('#tabs button[data-tab="census"]'); await p.waitForTimeout(300);
  console.log('journal cards', jr, 'mirror answers', ans, 'errors', errs.length ? errs : 'none');
  await b.close();
})();
