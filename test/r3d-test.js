// 3D UI test + v5 previews: serves the local build with a copy of the live world (migrated on load), WebGL via SwiftShader.
// usage: node test/r3d-test.js [outdir]   (no network writes; world.json requests are answered locally)
// The world is run forward in Node to chosen times of day (deterministic), then shown at that moment in live mode.
const { chromium } = require(process.env.PW_CORE || '/workspace/bn-testdeps/node_modules/playwright-core');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || path.join(__dirname, '..');
const BN = require('../src/sim.js');
const src = fs.readFileSync(path.join(__dirname, fs.existsSync(path.join(__dirname, 'live-copy-v5.json')) ? 'live-copy-v5.json' : 'live-copy.json'), 'utf8');
const base = JSON.parse(src); BN.use(base); const Y0 = BN.yearOf(base.t), P0 = BN.alive().length;
// run forward to a given hour of day; with caravans on the road for the evening preview
function at(hour, days, needCart) {
  const s = JSON.parse(JSON.stringify(base)); BN.advance(s, BN.DAY * (days || 3));
  const want = Math.round(hour * BN.TPH); let k = 0;
  while (k < BN.DAY * 40) { BN.advance(s, 1); k++; if (s.t % BN.DAY === want && (!needCart || (s.carts || []).length)) break; }
  return s;
}
const worlds = { night: at(2.5), work: at(10), evening: at(19.5, 4) };
worlds.rain = (() => { const s = at(11); BN.use(s); BN.intervene(s, { k: 'weather', w: 'rain' }); BN.advance(s, BN.TPH); return s; })();
worlds.storm = (() => { const s = at(15); BN.use(s); BN.intervene(s, { k: 'weather', w: 'storm' }); BN.advance(s, 4); return s; })();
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
    ok(st.view3d, file + ': 3D view active'); ok(st.v === 4, file + ': world is v4');
    if (o.w === 'night') ok(st.inside > st.pop * 0.6, file + `: most citizens inside at night (${st.inside}/${st.pop})`);
    if (o.w === 'work' && !o.tab2) ok(st.working > st.pop * 0.25, file + `: daytime work (${st.working}/${st.pop})`);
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
    if (o.tab2) { await p.click('#tabs button[data-tab="' + o.tab2 + '"]'); await p.waitForTimeout(500); const txt = await p.textContent('#p-' + o.tab2); ok(txt && txt.length > 40, file + ': ' + o.tab2 + ' tab has content (' + txt.trim().replace(/\s+/g, ' ').slice(0, 70) + ')'); }
    if (o.w === 'rain' || o.w === 'storm') { const wx = await p.textContent('#wxChip'); ok(wx && wx.length > 1, file + ': weather chip (' + wx.trim() + ')'); }
    if (o.snd) { await p.click('#sndBtn'); await p.waitForTimeout(300); const on = await p.evaluate(() => /on|🔊/i.test(document.querySelector('#sndBtn').textContent + document.querySelector('#sndBtn').className + document.querySelector('#sndBtn').title)); ok(on, file + ': sound toggles on'); }
    const tick = await p.textContent('#ticker'); ok(tick && tick.length > 10, file + ': ticker shows what is happening (' + tick.slice(0, 90) + ')');
    const hdr = await p.textContent('#when'); ok(/Day \d+ · \d\d:\d\d/.test(hdr), file + ': header clock (' + hdr + ')');
    const info = await p.evaluate(() => self.BNApp.r3 && self.BNApp.r3.info());
    await p.screenshot({ path: path.join(OUT, file) });
    console.log(file, JSON.stringify(st), JSON.stringify(info));
    await ctx.close();
  };
  await run('preview-v5-desktop-songs.png', { width: 1440, height: 900 }, { w: 'evening', tab2: 'songs', zoom: 2, snd: 1 });
  await run('preview-v5-desktop-citizen.png', { width: 1440, height: 900 }, { w: 'work', tab: 'cit', who: 'work', zoom: 3 });
  await run('preview-v5-desktop-rain.png', { width: 1440, height: 900 }, { w: 'rain', tab2: 'alerts', zoom: 2 });
  await run('preview-v5-desktop-night.png', { width: 1440, height: 900 }, { w: 'night', tab: 'chron', zoom: 2 });
  await run('preview-v5-fold-unfolded-songs.png', { width: 884, height: 736 }, { w: 'evening', mobile: true, dpr: 2.46, tab2: 'songs', zoom: 2 });
  await run('preview-v5-fold-unfolded-storm.png', { width: 884, height: 736 }, { w: 'storm', mobile: true, dpr: 2.46, tab: 'cit', tap: 1, zoom: 1 });
  await run('preview-v5-fold-folded-alerts.png', { width: 344, height: 882 }, { w: 'work', mobile: true, dpr: 2, tab2: 'alerts' });
  await run('preview-v5-fold-folded-citizen.png', { width: 344, height: 882 }, { w: 'rain', mobile: true, dpr: 2, tab: 'cit', tap: 1 });
  console.log('live copy: year', Y0, 'pop', P0);
  console.log('errors', errs.length ? errs : 'none'); console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'PASS');
  await b.close(); process.exit(fails.length || errs.length ? 1 : 0);
})();
