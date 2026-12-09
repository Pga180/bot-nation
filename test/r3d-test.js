// 3D UI test + v4 previews: serves the local build with a copy of the live world (migrated on load), WebGL via SwiftShader.
// usage: node test/r3d-test.js [outdir]   (no network writes; world.json requests are answered locally)
// The world is run forward in Node to chosen times of day (deterministic), then shown at that moment in live mode.
const { chromium } = require('/workspace/campus-app/test/node_modules/playwright-core');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || path.join(__dirname, '..');
const BN = require('../src/sim.js');
const src = fs.readFileSync(path.join(__dirname, fs.existsSync(path.join(__dirname, 'live-copy-v4.json')) ? 'live-copy-v4.json' : 'live-copy.json'), 'utf8');
const base = JSON.parse(src); BN.use(base); const Y0 = BN.yearOf(base.t), P0 = BN.alive().length;
// run forward to a given hour of day; with caravans on the road for the evening preview
function at(hour, days, needCart) {
  const s = JSON.parse(JSON.stringify(base)); BN.advance(s, BN.DAY * (days || 3));
  const want = Math.round(hour * BN.TPH); let k = 0;
  while (k < BN.DAY * 40) { BN.advance(s, 1); k++; if (s.t % BN.DAY === want && (!needCart || (s.carts || []).length)) break; }
  return s;
}
const worlds = { night: at(2.5), work: at(10), evening: at(19.5, 4) };
const page = 'file://' + path.join(__dirname, '..', 'docs', 'index.html');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errs = [], fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); else console.log('ok', m); };
  const run = async (file, vp, o) => {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: o.dpr || 1, isMobile: !!o.mobile, hasTouch: !!o.mobile });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(file + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(file + ' console: ' + m.text()); });
    const w = worlds[o.w || 'work'];
    await p.route(/world\.json/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(Object.assign({}, w, { realAt: Date.now() - 500 })) }));
    await p.goto(page + '?mode=live' + (o.tod !== undefined ? '&tod=' + o.tod : ''));
    await p.waitForFunction(() => self.BNApp && self.BNApp.S && self.BNApp.mode === 'live' && self.BNApp.S.v >= 3, null, { timeout: 30000 });
    const st = await p.evaluate(() => { const S = self.BNApp.S, BN = self.BN; const al = BN.alive(); return { v: S.v, view3d: self.BNApp.view3d, year: BN.yearOf(S.t), clock: BN.clock(S.t), pop: al.length, inside: al.filter(c => c.in).length, asleep: al.filter(c => c.act && c.act.k === 'sleep').length, working: al.filter(c => c.act && c.act.k === 'work').length, hobby: al.filter(c => c.act && c.act.k === 'hobby').length, carts: (S.carts || []).length, emo: al.filter(c => c.emo && S.t - c.emo.t <= 3).length }; });
    ok(st.view3d, file + ': 3D view active'); ok(st.v === 3, file + ': world is v3');
    if (o.w === 'night') ok(st.inside > st.pop * 0.6, file + `: most citizens inside at night (${st.inside}/${st.pop})`);
    if (o.w === 'work') ok(st.working > st.pop * 0.25, file + `: daytime work (${st.working}/${st.pop})`);
    if (o.w === 'evening') ok(st.hobby > 3, file + `: evening hobbies (${st.hobby})`);
    if (o.cart) ok(st.carts > 0, file + `: a caravan on the road (${st.carts})`);
    if (o.who) await p.evaluate(sel => { const S = self.BNApp.S, BN = self.BN; let c = null; if (sel === 'hobby') c = BN.alive().find(c => c.act && c.act.k === 'hobby' && !c.in && !c.path.length); if (sel === 'work') c = BN.alive().find(c => c.act && c.act.k === 'work' && !c.in && !c.path.length); if (!c) { const n = Object.values(S.nats).find(n => n.alive); c = BN.byId(n.leader); } self.BNApp.select(c.id); }, o.who);
    if (o.cart) await p.evaluate(() => { const S = self.BNApp.S; const k = S.carts[0]; if (k) self.BNApp.r3.focus(k.x, k.y, 20); });
    if (o.tab) await p.click(`#tabs button[data-tab="${o.tab}"]`);
    if (o.zoom) for (let i = 0; i < o.zoom; i++) await p.click('#zin');
    await p.waitForTimeout(o.wait || 2500);
    if (o.tap) {
      const tgt = await p.evaluate(() => { const A = self.BNApp, r = document.querySelector('#map').getBoundingClientRect(); for (const c of self.BN.alive()) { if (c.in) continue; const s = A.r3.project(c.id); if (s && s[0] > 40 && s[1] > 60 && s[0] < r.width - 60 && s[1] < r.height - 40) return { id: c.id, x: r.left + s[0], y: r.top + s[1] + 6 }; } return null; });
      ok(tgt, file + ': a citizen is on screen');
      if (tgt) { if (o.mobile) await p.touchscreen.tap(tgt.x, tgt.y); else await p.mouse.click(tgt.x, tgt.y); await p.waitForTimeout(400);
        const tab = await p.evaluate(() => document.querySelector('#tabs button.on').dataset.tab); const h = await p.textContent('#p-cit h2').catch(() => ''); ok(tab === 'cit' && h, file + ': tap opened citizen panel (' + h.trim() + ')'); }
    }
    const tick = await p.textContent('#ticker'); ok(tick && tick.length > 10, file + ': ticker shows what is happening (' + tick.slice(0, 90) + ')');
    const hdr = await p.textContent('#when'); ok(/Day \d+ · \d\d:\d\d/.test(hdr), file + ': header clock (' + hdr + ')');
    const info = await p.evaluate(() => self.BNApp.r3 && self.BNApp.r3.info());
    await p.screenshot({ path: path.join(OUT, file) });
    console.log(file, JSON.stringify(st), JSON.stringify(info));
    await ctx.close();
  };
  await run('preview-v4-desktop-night.png', { width: 1440, height: 900 }, { w: 'night', tab: 'chron', zoom: 2 });
  await run('preview-v4-desktop-work.png', { width: 1440, height: 900 }, { w: 'work', tab: 'cit', who: 'work', zoom: 2, tap: 0 });
  await run('preview-v4-desktop-evening.png', { width: 1440, height: 900 }, { w: 'evening', tab: 'cit', who: 'hobby', zoom: 3 });
  await run('preview-v4-desktop-caravan.png', { width: 1440, height: 900 }, { w: 'work', tab: 'nations', cart: 1, zoom: 2 });
  await run('preview-v4-fold-unfolded-night.png', { width: 884, height: 736 }, { w: 'night', mobile: true, dpr: 2.46, zoom: 2 });
  await run('preview-v4-fold-unfolded-work.png', { width: 884, height: 736 }, { w: 'work', mobile: true, dpr: 2.46, tab: 'cit', tap: 1, zoom: 1 });
  await run('preview-v4-fold-unfolded-evening.png', { width: 884, height: 736 }, { w: 'evening', mobile: true, dpr: 2.46, tab: 'cit', who: 'hobby', zoom: 3 });
  await run('preview-v4-fold-unfolded-caravan.png', { width: 884, height: 736 }, { w: 'work', mobile: true, dpr: 2.46, cart: 1, zoom: 2 });
  await run('preview-v4-fold-folded-night.png', { width: 344, height: 882 }, { w: 'night', mobile: true, dpr: 2, zoom: 1 });
  await run('preview-v4-fold-folded-work.png', { width: 344, height: 882 }, { w: 'work', mobile: true, dpr: 2, tab: 'cit', tap: 1 });
  await run('preview-v4-fold-folded-evening.png', { width: 344, height: 882 }, { w: 'evening', mobile: true, dpr: 2, tab: 'cit', who: 'hobby', zoom: 3 });
  await run('preview-v4-fold-folded-caravan.png', { width: 344, height: 882 }, { w: 'work', mobile: true, dpr: 2, cart: 1, zoom: 2 });
  console.log('live copy: year', Y0, 'pop', P0);
  console.log('errors', errs.length ? errs : 'none'); console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'PASS');
  await b.close(); process.exit(fails.length || errs.length ? 1 : 0);
})();
