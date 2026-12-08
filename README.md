# Bot Nation

Seven little bots arrive in an empty valley. They gather food, wood and stone, talk, make friends and rivals, form households and build homes. Families grow: a child's traits mix both parents' traits plus a small random change. Bots age and die. Once enough of them trust each other they found a **nation**, elect a leader and vote on laws that really change how they behave. Unhappy groups can break away and found rival nations, which then trade, ally, share inventions or quarrel (peacefully).

Version 3 adds a **3D world**, a much richer social life and a **tech tree**.

**Watch it live:** https://pga180.github.io/bot-nation/ (installable as an app; works on phones and foldables)

![3D world](preview-3d-desktop.png)

| Citizen panel | Tech tree | Galaxy Z Fold, folded |
|---|---|---|
| ![Citizen](preview-3d-citizen.png) | ![Tech](preview-3d-tech-later.png) | ![Folded](preview-3d-fold-folded.png) |

## The 3D world

- Built with three.js (r159, vendored in `vendor/`, MIT) and inlined into the page, so it still works offline and as an installed app.
- Low-poly terrain with real height: water sits low, forests and fields are gentle, stone areas rise into hills (snow-capped in winter). Trees, rocks and crop rows are instanced and follow the seasons.
- Buildings differ by type (homes, hall, granary, school, market, monument, library, mill with turning sails, forge with a glowing hearth) and by the owner nation's tech level: thatch and timber first, then plastered walls, then stone with columns and chimneys. Unfinished buildings show scaffolding that fills in.
- Citizens are small instanced figures: body in their nation's color, head in their own color, a gold crown for leaders, a pack when they carry goods, a purple antenna tip when the AI mind is driving them. They face where they walk.
- A day and night cycle (4 real minutes per day): the sun moves, the sky goes through dusk to a starry night, and windows light up.
- Controls: drag to pan; scroll or pinch to zoom; right-drag (or shift-drag, or a two-finger twist) to rotate and tilt; the ⟳ button rotates, ⤢ fits. Tap a citizen to open their panel. The `2D` button switches to the original flat map (also the automatic fallback without WebGL).
- Built for phones and foldables: everything static is merged (about 20 draw calls for the whole valley), shadows are off on touch devices, and the renderer lowers resolution or drops shadows if the frame rate falls.
- Speech bubbles, names and nation banners are drawn on an overlay that follows the 3D camera. Journals, the Mirror, Sandbox and the chronicle are unchanged.

## Living together

- **Trading:** citizens swap the goods they carry (food, wood, stone); trust grows faster when the nation keeps records (writing). Leaders send caravans between nations.
- **Teaching and apprenticeships:** skilled adults teach farming, woodcraft, masonry and building; a student can take a mentor and becomes their apprentice. Skills really speed up work. Schools and libraries raise education.
- **Friendships and rivalries:** repeated good or bad encounters turn into lasting bonds, shown on profiles. Rivals get grumpy lines; friends seek each other out.
- **Gifts, arguments and reconciliation:** generous bots give gifts, hot-headed ones argue, and the forgiving ones make up.
- **Festivals:** leaders throw festivals (with allied guests) that cost food but lift everyone's spirits.
- **Diplomacy:** leaders can seek alliances, rivalries, trade deals and tech sharing with other nations.

## Inventions and the tech tree

Each nation researches its own tree: Fire → Pottery, Farming → the Wheel, Writing → Bronze, the Mill, Roads, Medicine → the Library. Research comes from curious and educated adults, schools and libraries, and from citizens who sit down to tinker; the chronicle records "X invented Y". Every tech has a real effect: fire makes winters cheaper, pottery stops food spoiling, farming and the mill grow more food, the wheel lets bots carry more and build faster, writing speeds laws and research and unlocks record-keeping laws, bronze yields more wood and stone (and a forge), roads speed travel near the capital, medicine lets bots live longer and survive hunger, and the library speeds research and learning. Allies (or trading partners with markets) can share discoveries. Existing worlds are migrated in place: nations start with fire and citizens get skills from their age and traits.


## How "live" works

- `src/sim.js` is a deterministic, seeded engine. The same state always produces the same future, in Node and in every browser.
- The shared world lives in `world.json` on the `state` branch (one commit, force-updated, so the branch never piles up history).
- `.github/workflows/tick.yml` asks GitHub to run `tick.js` every 15 minutes (best effort), and a machine timer also runs `node tick.js --publish` every 30 minutes. It advances the world to the current time (one tick = 3 real seconds, a year = 12 minutes) and saves it.
- Browsers load that snapshot and compute the minutes since then with the same rules, so every viewer sees the same world live. They re-sync whenever a new snapshot lands.
- **Sandbox** mode is a private world in your browser with 1×/5×/20×/pause, saved to localStorage, with capped catch-up when you come back.

## AI minds (optional)

Without a key, citizens follow scripted habits shaped by their traits. With an xAI key, `tick.js` asks a model for each citizen's plan: goal (including teach, learn, trade, gift, reconcile, invent and, for leaders, festival), who the goal is aimed at, which invention to work on, who to seek out, what to say (the words in their speech bubbles), who to pair with, who to vote for, which laws to back or propose, and, for leaders, diplomacy with other nations. Everything the model sends is validated (unknown goals, targets, inventions or nations are dropped). The world rules still decide what actually happens. It is still one planning call per round.

The key is only ever read from the environment. It is never in the client, the repo or the state file.

Turn it on in one of two ways:

1. **GitHub Actions (simplest):** add a repository secret named `XAI_API_KEY` (Settings → Secrets and variables → Actions). Optional: a repository variable `XAI_MODEL`.
2. **From a machine:** `XAI_API_KEY=... GH_TOKEN_PGA180=... node tick.js --publish` on a schedule (for example every 15 minutes).

**Journals.** Each AI round, every citizen the model decides for also writes a 1-2 sentence first-person journal entry. The last 5 entries (300 characters each) are kept in the state, and the last 3 are sent back in the next prompt, so a citizen's story continues. When a citizen dies, the journal stays archived on their record (readable on their profile), their last line is handed to their living children as a "legacy" line, and when old records are pruned a short memorial keeps their final entry (shown in Census).

**Mirror.** About once a day (`BN_MIRROR_EVERY_HOURS`), the leaders and a few other citizens (at most 5) are each asked the same open question, in separate calls: *"What are you? Describe yourself and what you think you are."* The context is only their own situation and journal, and nothing in it says what they are made of. Answers are stored in the state with the sim year and shown in the Mirror tab. They are written by the model in character, so they reflect the prompt and the model as much as the citizen.

Knobs (environment variables): `XAI_MODEL` (default `grok-4.20-0309-non-reasoning`; if it is unavailable the script picks a model the API lists), `BN_AI_EVERY_MIN` (default 30 minutes between model calls), `BN_AI_BATCH` (default 15 citizens per call; leaders and citizens without a current plan go first). With the defaults the model is called at most 48 times a day with small prompts. With version 3 the prompt carries skills, bonds, tech and diplomacy, so a round costs a little more: measured on the live world (55 people, 15 citizens planned) at 3,798 input and 1,444 output tokens, about $0.0084 per round, so roughly $12 a month at 48 rounds a day (it was about $7.7 a month before version 3). The daily mirror round adds about 10 cents a month.

**Scheduling note:** GitHub's `schedule` trigger is best effort and can be late or silent on quiet repos. If ticks stop landing, run `node tick.js --publish` from a machine on a timer, or trigger the workflow by hand.

## Files

- `src/sim.js` is the engine, `src/app.js` the UI, `src/style.css` and `src/template.html` the page.
- `node build.js` makes `bot-nation.html` (a single file that works offline from disk) and `docs/` (the PWA served by GitHub Pages).
- `tick.js` is the server tick. Run `node tick.js --file world.json` to test locally.
- `node tune.js 60 1,2,3` simulates 60 years on several seeds and prints the census.
- `src/r3d.js` is the three.js view (pure view code: it never changes the world).
- Tests: `test/det-test.js` (browser and Node give identical worlds, including a migrated copy of the live world with AI intents), `test/tick-test.js` (a mocked AI round on a copy of the live world, checking the new plan fields are validated), `test/r3d-test.js` (3D view, tap-to-select, pan and zoom, tech tree, and the `preview-3d-*.png` screenshots, using WebGL in headless Chrome), `test/ui-test.js` and `test/journal-ui-test.js` (sandbox runs and journals).
