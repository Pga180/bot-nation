// Test helper: replaces fetch for api.x.ai with canned answers (no network, no real key).
const real = global.fetch;
global.fetch = async (url, opt) => {
  if (String(url).startsWith('https://api.x.ai/v1/models')) return new Response(JSON.stringify({ data: [{ id: 'grok-4.20-0309-non-reasoning' }] }), { status: 200 });
  if (String(url).startsWith('https://api.x.ai/v1/chat/completions')) {
    const body = JSON.parse(opt.body);
    if (!body.response_format) { global.__mirror = (global.__mirror || []); global.__mirror.push(body.messages.map(m => m.content).join('\n')); return new Response(JSON.stringify({ choices: [{ message: { content: 'I am a farmer who loves this valley.' } }], usage: { total_tokens: 500 } }), { status: 200 }); }
    const data = JSON.parse(body.messages[1].content); global.__prompt = body.messages[1].content;
    global.__seen = data.decide_for.length; global.__data = data;
    // v3 schema: cycle through the new goals with targets, invention picks and leader diplomacy, plus some invalid values that must be rejected
    const G = ['teach', 'learn', 'gift', 'invent', 'reconcile', 'trade', 'festival', 'social'];
    const ids = data.decide_for.map(l => +l.person.split('|')[0]);
    const a = data.decide_for.map((l, i) => { const f = l.person.split('|'), id = +f[0], nat = (f.find(x => x.startsWith('nat ')) || '').slice(4), n = data.nations.find(x => String(x.id) === nat);
      const o = { id, goal: G[i % G.length], target: i === 1 ? id : ids[(i + 1) % ids.length], invent: i === 2 ? 'nuclear_power' : (n && n.can_research[0]) || '', talk: 0, hobby: i === 3 ? 'skydiving' : ['fish', 'music', 'story', 'walk', 'garden'][i % 5], say: ['The fields look rich this season, {name}.', 'I could use a hand with the wood.'], reply: 'Sounds good to me!', pair: 0, vote: 0, laws: { share: 1 }, propose: 'share', think: 'Keep everyone fed.', journal: ['Another good day.', 'I worry about winter.'] };
      if (n && n.leader === id) { o.diplo = { 9999: 'ally' }; for (const m of data.nations) if (m.id !== n.id) o.diplo[m.id] = i % 2 ? 'trade' : 'share'; o.diplo[n.id] = 'ally'; }
      return o; });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ a }) } }], usage: { prompt_tokens: 1800, completion_tokens: 900, total_tokens: 2700 } }), { status: 200 });
  }
  return real(url, opt);
};
