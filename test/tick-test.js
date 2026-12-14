// Mock AI tick on a copy of the live world: v3 schema in, validation out. No network writes, no real key.
// usage: XAI_API_KEY=test-not-real node test/tick-test.js
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const BN = require('../src/sim.js');
const tmp = path.join(__dirname, 'live-copy-ticktest.json');
const st0 = JSON.parse(fs.readFileSync(path.join(__dirname, fs.existsSync(path.join(__dirname, 'live-copy-v5.json')) ? 'live-copy-v5.json' : 'live-copy.json'), 'utf8'));
st0.realAt = Date.now() - 30 * 60 * 1000; // half an hour behind, like a routine tick
fs.writeFileSync(tmp, JSON.stringify(st0));
const env = Object.assign({}, process.env, { XAI_API_KEY: 'test-not-real', GITHUB_TOKEN: '', GH_TOKEN: '' });
const out = execFileSync('node', ['-r', path.join(__dirname, 'mock-xai.js'), path.join(__dirname, '..', 'tick.js'), '--file', tmp, '--force-ai', '--no-mirror'], { env, encoding: 'utf8' });
console.log(out.trim().split('\n').map(l => '  > ' + l).join('\n'));
const s = JSON.parse(fs.readFileSync(tmp, 'utf8')); BN.use(s);
const fails = [], ok = (c, m) => { if (!c) fails.push(m); else console.log('ok', m); };
ok(s.v === 4, 'state migrated to v4 (v5 engine)'); ok((s.tickLog || []).length >= 1, 'tick log written');
ok(s.ai && s.ai.mode === 'model' && s.ai.applied > 0, 'model plans applied (' + (s.ai && s.ai.applied) + ')');
const planned = s.cits.filter(c => c.alive && c.ai && c.ai.until >= s.t);
ok(planned.some(c => ['teach', 'learn', 'gift', 'invent', 'reconcile', 'trade'].includes(c.ai.goal)), 'new goals accepted: ' + [...new Set(planned.map(c => c.ai.goal))].join(','));
ok(planned.every(c => c.ai.target !== c.id), 'self-targets rejected');
ok(planned.every(c => !c.ai.invent || BN.TECH[c.ai.invent]), 'unknown inventions rejected');
ok(planned.some(c => c.ai.invent) || !Object.values(s.nats).some(n => n.alive && BN.availTech(n).length), 'valid invention picks kept (when anything is left to invent)');
ok(planned.every(c => !c.ai.diplo || (!c.ai.diplo[9999] && !c.ai.diplo[c.nat])), 'diplomacy to missing/own nation rejected');
ok(planned.every(c => c.ai.goal !== 'festival' || s.nats[c.nat].leader === c.id), 'festival only for leaders');
ok(!fs.readFileSync(tmp, 'utf8').includes('test-not-real'), 'no key in state');
ok(planned.some(c => c.ai.hobby) && planned.every(c => !c.ai.hobby || BN.HOBBIES.includes(c.ai.hobby)), 'hobby picks kept, unknown hobbies rejected');
const pr = global.__promptLen; const outTxt = out;
ok(/advanced \d+ ticks/.test(outTxt), 'catch-up ticks reported');
ok(/in \/ \d+ out tokens/.test(outTxt), 'token usage logged');
fs.unlinkSync(tmp);
console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'PASS'); process.exit(fails.length ? 1 : 0);
