// Test helper: replaces fetch for api.x.ai with canned answers (no network, no real key).
const real = global.fetch;
global.fetch = async (url, opt) => {
  if (String(url).startsWith('https://api.x.ai/v1/models')) return new Response(JSON.stringify({ data: [{ id: 'grok-4.20-0309-non-reasoning' }] }), { status: 200 });
  if (String(url).startsWith('https://api.x.ai/v1/chat/completions')) {
    const body = JSON.parse(opt.body);
    if (!body.response_format) { global.__mirror = (global.__mirror || []); global.__mirror.push(body.messages.map(m => m.content).join('\n')); return new Response(JSON.stringify({ choices: [{ message: { content: 'I am a farmer who loves this valley.' } }], usage: { total_tokens: 500 } }), { status: 200 }); }
    const data = JSON.parse(body.messages[1].content); global.__prompt = body.messages[1].content;
    global.__seen = data.decide_for.length; global.__data = data;
    const a = data.decide_for.map(l => { const id = +l.person.split('|')[0]; return { id, goal: 'social', talk: 0, say: ['The fields look rich this season, {name}.', 'I could use a hand with the wood.'], reply: 'Sounds good to me!', pair: 0, vote: 0, laws: { share: 1 }, propose: 'share', think: 'Keep everyone fed.', journal: ['Another good day.', 'I worry about winter.'] }; });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ a }) } }], usage: { prompt_tokens: 1800, completion_tokens: 900, total_tokens: 2700 } }), { status: 200 });
  }
  return real(url, opt);
};
