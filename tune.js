const BN = require('./src/sim.js');
const years = +process.argv[2] || 30, seeds = (process.argv[3] || '1,2,3,42,777').split(',').map(Number);
for (const seed of seeds) {
  const s = BN.create(seed, 0); const t0 = Date.now(); const line = [];
  for (let y = 1; y <= years; y++) { BN.advance(s, BN.YEAR); if (y % 5 === 0 || y === 2) { const m = BN.summary(s); line.push(`y${y}:p${m.pop}/n${m.nations.length}`); } }
  const m = BN.summary(s);
  console.log(`seed ${seed} ${Date.now() - t0}ms | ${line.join(' ')} | births ${m.births} deaths ${m.deaths} hh ${m.households} gens ${m.gens} laws ${m.laws} elections ${m.elections} | size ${(JSON.stringify(s).length / 1024).toFixed(0)}KB`);
  for (const n of m.nations) console.log('   ', n.name, '| leader', n.leader, '| pop', n.pop, '| laws:', n.laws.join('; '), '| ties', JSON.stringify(n.ties));
  if (m.fallen.length) console.log('    fallen:', m.fallen.join(', '));
}
