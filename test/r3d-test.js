// 3D UI test + previews: serves the local build with a copy of the live world (migrated on load), WebGL via SwiftShader.
// usage: node test/r3d-test.js [outdir]   (no network writes; world.json requests are answered locally)
const { chromium } = require('/workspace/campus-app/test/node_modules/playwright-core');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || path.join(__dirname, '..');
const world = JSON.parse(fs.readFileSync(path.join(__dirname, 'live-copy.json'), 'utf8'));
// a second copy run forward 30 sim-years in Node (deterministic), to preview a world with more tech, festivals and bonds
const BN = require('../src/sim.js'); const adv = JSON.parse(JSON.stringify(world)); BN.advance(adv, BN.YEAR * 30);
const page = 'file://' + path.join(__dirname, '..', 'docs', 'index.html');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errs = [], fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  const run = async (file, vp, o) => {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: o.dpr || 1, isMobile: !!o.mobile, hasTouch: !!o.mobile });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(file + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(file + ' console: ' + m.text()); });
    await p.route(/world\.json/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(Object.assign({}, o.adv ? adv : world, { realAt: Date.now() - 2000 })) }));
    await p.goto(page + '?mode=live&tod=' + (o.tod ?? 0.42));
    await p.waitForFunction(() => self.BNApp && self.BNApp.S && self.BNApp.mode === 'live' && self.BNApp.S.v >= 2, null, { timeout: 30000 });
    const st = await p.evaluate(() => ({ v: self.BNApp.S.v, view3d: self.BNApp.view3d, year: self.BN.yearOf(self.BNApp.S.t), pop: self.BNApp.S.cits.filter(c => c.alive).length, tech: Object.values(self.BNApp.S.nats).filter(n => n.alive).map(n => Object.keys(n.tech).length) }));
    ok(st.view3d, file + ': 3D view active'); ok(st.v === 2, file + ': migrated to v2'); if (!o.adv) ok(st.year === 61 && st.pop === 53, file + ': live copy year/pop');
    if (o.who) await p.evaluate(() => { const S = self.BNApp.S; const n = Object.values(S.nats).find(n => n.alive); self.BNApp.select(n.leader); });
    if (o.tab) await p.click(`#tabs button[data-tab="${o.tab}"]`);
    if (o.zoom) for (let i = 0; i < o.zoom; i++) await p.click('#zin');
    await p.waitForTimeout(o.wait || 2500);
    if (o.tap) { // tap a citizen on the 3D map: project one and click there, expect the citizen panel
      const tgt = await p.evaluate(() => { const A = self.BNApp, r = document.querySelector('#map').getBoundingClientRect(); for (const c of A.S.cits) { if (!c.alive) continue; const s = A.r3.project(c.id); if (s && s[0] > 40 && s[1] > 60 && s[0] < r.width - 60 && s[1] < r.height - 40) return { id: c.id, x: r.left + s[0], y: r.top + s[1] + 6 }; } return null; });
      ok(tgt, file + ': a citizen is on screen');
      if (tgt) { if (o.mobile) await p.touchscreen.tap(tgt.x, tgt.y); else await p.mouse.click(tgt.x, tgt.y); await p.waitForTimeout(400);
        const tab = await p.evaluate(() => document.querySelector('#tabs button.on').dataset.tab); const h = await p.textContent('#p-cit h2').catch(() => ''); ok(tab === 'cit' && h, file + ': tap opened citizen panel (' + h.trim() + ')'); }
    }
    if (o.drag) { const r = await p.evaluate(() => { const r = document.querySelector('#map').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); const before = await p.evaluate(() => ({ ...self.BNApp.r3.cam }));
      await p.mouse.move(r[0], r[1]); await p.mouse.down(); await p.mouse.move(r[0] + 80, r[1] + 30, { steps: 5 }); await p.mouse.up(); await p.mouse.wheel(0, -300); await p.waitForTimeout(200);
      const after = await p.evaluate(() => ({ ...self.BNApp.r3.cam })); ok(after.tx !== before.tx && after.dist < before.dist, file + ': pan + zoom moved the camera'); }
    if (o.tab === 'tech') { const n = await p.evaluate(() => document.querySelectorAll('#p-tech .tn').length); ok(n === 10, file + ': tech tree has 10 nodes (' + n + ')'); }
    const fps = await p.evaluate(() => new Promise(res => { let n = 0; const t0 = performance.now(); const f = () => { if (++n < 30) requestAnimationFrame(f); else res(Math.round(30000 / (performance.now() - t0))); }; requestAnimationFrame(f); }));
    const info = await p.evaluate(() => self.BNApp.r3 && self.BNApp.r3.info());
    await p.screenshot({ path: path.join(OUT, file) });
    console.log(file, JSON.stringify(st), 'swiftshader fps', fps, JSON.stringify(info));
    await ctx.close();
  };
  await run('preview-3d-desktop.png', { width: 1440, height: 900 }, { tab: 'chron', drag: 1, tap: 1 });
  await run('preview-3d-citizen.png', { width: 1440, height: 900 }, { tab: 'cit', who: 1, zoom: 3 });
  await run('preview-3d-tech.png', { width: 1440, height: 900 }, { tab: 'tech' });
  await run('preview-3d-tech-later.png', { width: 1440, height: 900 }, { tab: 'tech', adv: 1, zoom: 1 });
  await run('preview-3d-night.png', { width: 1440, height: 900 }, { tab: 'chron', tod: 0.95, zoom: 2 });
  await run('preview-3d-fold-unfolded.png', { width: 884, height: 736 }, { tab: 'cit', mobile: true, dpr: 2.46, tap: 1 });
  await run('preview-3d-fold-unfolded-tech.png', { width: 884, height: 736 }, { tab: 'tech', mobile: true, dpr: 2.46 });
  await run('preview-3d-fold-folded.png', { width: 344, height: 882 }, { tab: 'cit', mobile: true, dpr: 2, tap: 1 });
  await run('preview-3d-fold-folded-tech.png', { width: 344, height: 882 }, { tab: 'tech', mobile: true, dpr: 2 });
  console.log('errors', errs.length ? errs : 'none'); console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'PASS');
  await b.close(); process.exit(fails.length || errs.length ? 1 : 0);
})();
