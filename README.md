# Bot Nation

Seven little bots arrive in an empty valley. They gather food, wood and stone, talk, make friends and rivals, form households and build homes. Families grow: a child's traits mix both parents' traits plus a small random change. Bots age and die. Once enough of them trust each other they found a **nation**, elect a leader and vote on laws that really change how they behave. Unhappy groups can break away and found rival nations, which then trade, ally or quarrel (peacefully).

**Watch it live:** https://pga180.github.io/bot-nation/ (installable as an app; works on phones and foldables)

![Desktop](preview-desktop.png)

## How "live" works

- `src/sim.js` is a deterministic, seeded engine. The same state always produces the same future, in Node and in every browser.
- The shared world lives in `world.json` on the `state` branch (one commit, force-updated, so the branch never piles up history).
- `.github/workflows/tick.yml` runs `tick.js` every 15 minutes. It advances the world to the current time (one tick = 3 real seconds, a year = 12 minutes) and saves it.
- Browsers load that snapshot and compute the minutes since then with the same rules, so every viewer sees the same world live. They re-sync whenever a new snapshot lands.
- **Sandbox** mode is a private world in your browser with 1×/5×/20×/pause, saved to localStorage, with capped catch-up when you come back.

## AI minds (optional)

Without a key, citizens follow scripted habits shaped by their traits. With an xAI key, `tick.js` asks a model for each citizen's plan: goal, who to seek out, what to say (the words in their speech bubbles), who to pair with, who to vote for, and which laws to back or propose. The world rules still decide what actually happens.

The key is only ever read from the environment. It is never in the client, the repo or the state file.

Turn it on in one of two ways:

1. **GitHub Actions (simplest):** add a repository secret named `XAI_API_KEY` (Settings → Secrets and variables → Actions). Optional: a repository variable `XAI_MODEL`.
2. **From a machine:** `XAI_API_KEY=... GH_TOKEN_PGA180=... node tick.js --publish` on a schedule (for example every 15 minutes).

Knobs (environment variables): `XAI_MODEL` (default `grok-4.20-0309-non-reasoning`; if it is unavailable the script picks a model the API lists), `BN_AI_EVERY_MIN` (default 30 minutes between model calls), `BN_AI_BATCH` (default 15 citizens per call; leaders and citizens without a current plan go first). With the defaults the model is called about 48 times a day with small prompts, which is a few dollars a month.

## Files

- `src/sim.js` is the engine, `src/app.js` the UI, `src/style.css` and `src/template.html` the page.
- `node build.js` makes `bot-nation.html` (a single file that works offline from disk) and `docs/` (the PWA served by GitHub Pages).
- `tick.js` is the server tick. Run `node tick.js --file world.json` to test locally.
- `node tune.js 60 1,2,3` simulates 60 years on several seeds and prints the census.
- `test/ui-test.js` is a headless browser test that also makes the preview screenshots.
