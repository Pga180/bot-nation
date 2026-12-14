# Bot Nation

Seven little bots arrive in an empty valley. They gather food, wood and stone, talk, make friends and rivals, form households and build homes. Families grow: a child's traits mix both parents' traits plus a small random change. Bots age and die. Once enough of them trust each other they found a **nation**, elect a leader and vote on laws that really change how they behave. Unhappy groups can break away and found rival nations, which then trade, ally, share inventions or quarrel (peacefully).

Version 3 added a **3D world**, a richer social life and a **tech tree**. Version 4 adds **real daily life**: a year now lasts a real week, every citizen sleeps, eats, works, learns and has hobbies on a daily clock, they go in and out of real buildings, what they do with each other shows on the map, and there is **no population cap**.

**Watch it live:** https://pga180.github.io/bot-nation/ (installable as an app; works on phones and foldables)

![Evening in the valley](preview-v4-desktop-evening.png)

| Night: everyone is home | Work hours | A caravan on the road |
|---|---|---|
| ![Night](preview-v4-desktop-night.png) | ![Work](preview-v4-desktop-work.png) | ![Caravan](preview-v4-desktop-caravan.png) |

| Galaxy Z Fold, unfolded | Galaxy Z Fold, folded |
|---|---|
| ![Unfolded](preview-v4-fold-unfolded-evening.png) | ![Folded](preview-v4-fold-folded-evening.png) |

## Version 4: time, daily life and an open-ended population

**Time.** One sim year is one real week (365 sim days, so a sim day lasts about 27.6 real minutes and one engine step is 10 sim minutes, about 11.5 real seconds). The header shows the sim clock (`Year · Season · Day · HH:MM`), and day and night in the 3D view follow it. Aging, pregnancy, building, research, elections (every 3 to 5 years), laws and festivals were rescaled to the new calendar; lifespans stay human (most citizens die of old age in their late 50s to 70s, a few reach 80). Existing worlds are migrated in place: same seed, same people, same year.

**A day in the valley.**
- *Night:* citizens walk home and go inside; their windows glow in the evening and go dark once the house is asleep, and quiet homes show 💤. People without a home sleep in the hall, or outdoors by the capital.
- *Morning:* they wake at slightly different times, eat breakfast at home (smoke rises from chimneys) and pack a lunch.
- *Work, 8:00 to 17:00, with a lunch break:* each adult picks a job that fits their skills and what the nation needs (farmer, fisher, woodcutter, mason, builder, smith, miller, teacher, scholar, granary keeper, trader, leader). They work in the fields, forests and quarries, on building sites, or inside the workplace that fits the job (forge, mill, school, library, market, granary, hall). Farmers with farming can clear new fields. Older citizens work mornings only.
- *Children* go to school if the nation has one (otherwise they play); toddlers play near home and nap. Elders tell stories.
- *Evening:* dinner, then a hobby that fits the person: fishing, storytelling, music, gardening, carving (carvings become gifts), reading, games, walks, praying at the shrine, teaching, or sitting by the capital's fire pit (lit every evening). Festivals add a bonfire, decorations and a late night.
- The AI's goals shape all of this: what a citizen works on, which hobby they pick and whom they go and find.

**Interactions on the map.** Two people talking stop and face each other, joined by a dotted line, with their words in speech bubbles. Emotes show what happens: 💬 talk, ❤️ love, 🎁 gift, 🪙 trade, 📖 teaching, ⛈️ argument, 🎵 music, 🎉 festival, plus activity icons when you zoom in (🌾 🪓 ⛏️ 🔨 🎣 🎲 …). Caravans (carts with an ox, coloured by their goods) and mounted envoys really travel between capitals, and diplomacy shows as arcs between nations: solid with a moving dot while an envoy or caravan is on the way, dashed for standing alliances or rivalries. A ticker under the map says what is happening right now (for example "19:30 evening · 🔥 5 by the fire · 🎲 3 playing games · 💬 Elrus & Hasix"). Badges are sized for phones and both Galaxy Z Fold screens.

**No population cap.** Growth is limited only by food, homes, land and fertility (couples need a home; families stop at 7 children). Nations build homes for families who need them, granaries and shrines appear as nations grow, and empty homes pass to families without one. Long-dead citizens are moved to a compact archive that keeps names and family lines, so profiles can still show parents and grandparents. The engine handles a few hundred citizens comfortably (a 30-minute catch-up takes well under a second), and the AI prompt stays the same size whatever the population: each round plans for 15 citizens (leaders, people in recent events, then a rotation) plus a short list of the people they know.

**Pace on the live world** (about 60 to 80 people, 4 nations): roughly 4 to 8 births a sim year (about one every one or two real days), a caravan every 30 to 45 real minutes, an election in each nation every 3 to 5 real weeks, and each citizen ages one year per real week.


| Citizen panel | Tech tree | Galaxy Z Fold, folded |
|---|---|---|
| ![Citizen](preview-3d-citizen.png) | ![Tech](preview-3d-tech-later.png) | ![Folded](preview-3d-fold-folded.png) |

## The 3D world

- Built with three.js (r159, vendored in `vendor/`, MIT) and inlined into the page, so it still works offline and as an installed app.
- Low-poly terrain with real height: water sits low, forests and fields are gentle, stone areas rise into hills (snow-capped in winter). Trees, rocks and crop rows are instanced and follow the seasons.
- Buildings differ by type (homes, hall, granary, school, market, monument, library, mill with turning sails, forge with a glowing hearth) and by the owner nation's tech level: thatch and timber first, then plastered walls, then stone with columns and chimneys. Unfinished buildings show scaffolding that fills in.
- Citizens are small instanced figures: body in their nation's color, head in their own color, a gold crown for leaders, a pack when they carry goods, a purple antenna tip when the AI mind is driving them. They face where they walk.
- A day and night cycle that follows the sim clock (a sim day is about 27.6 real minutes): the sun moves, the sky goes through dusk to a starry night, windows light up in occupied buildings, chimneys smoke and fire pits glow.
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
- `.github/workflows/tick.yml` asks GitHub to run `tick.js` every 15 minutes (best effort), and a machine timer also runs `node tick.js --publish` every 30 minutes. It advances the world to the current time (one step = 10 sim minutes = about 11.5 real seconds; a sim year = a real week) and saves it.
- Browsers load that snapshot and compute the minutes since then with the same rules, so every viewer sees the same world live. They re-sync whenever a new snapshot lands.
- **Sandbox** mode is a private world in your browser with pause and 1×, 10×, 100× and 1000× speeds (1× is the live pace; 1000× runs a sim year in about 10 real minutes), saved to localStorage, with catch-up capped at 60 sim days when you come back.

## AI minds (optional)

Without a key, citizens follow scripted habits shaped by their traits. With an xAI key, `tick.js` asks a model for each citizen's plan: goal (including teach, learn, trade, gift, reconcile, invent and, for leaders, festival), who the goal is aimed at, which invention to work on, who to seek out, what to say (the words in their speech bubbles), who to pair with, who to vote for, which laws to back or propose, and, for leaders, diplomacy with other nations. Everything the model sends is validated (unknown goals, targets, inventions or nations are dropped). The world rules still decide what actually happens. It is still one planning call per round.

The key is only ever read from the environment. It is never in the client, the repo or the state file.

Turn it on in one of two ways:

1. **GitHub Actions (simplest):** add a repository secret named `XAI_API_KEY` (Settings → Secrets and variables → Actions). Optional: a repository variable `XAI_MODEL`.
2. **From a machine:** `XAI_API_KEY=... GH_TOKEN_PGA180=... node tick.js --publish` on a schedule (for example every 15 minutes).

**Journals.** Each AI round, every citizen the model decides for also writes a 1-2 sentence first-person journal entry. The last 5 entries (300 characters each) are kept in the state, and the latest one is sent back in the next prompt, so a citizen's story continues. When a citizen dies, the journal stays archived on their record (readable on their profile), their last line is handed to their living children as a "legacy" line, and when old records are pruned a short memorial keeps their final entry (shown in Census).

**Mirror.** About once a day (`BN_MIRROR_EVERY_HOURS`), the leaders and a few other citizens (at most 5) are each asked the same open question, in separate calls: *"What are you? Describe yourself and what you think you are."* The context is only their own situation and journal, and nothing in it says what they are made of. Answers are stored in the state with the sim year and shown in the Mirror tab. They are written by the model in character, so they reflect the prompt and the model as much as the citizen.

Knobs (environment variables): `XAI_MODEL` (default `grok-4.20-0309-non-reasoning`; if it is unavailable the script picks a model the API lists), `BN_AI_EVERY_MIN` (default 30 minutes between model calls), `BN_AI_BATCH` (default 15 citizens per call; leaders, then citizens in recent events, then whoever has waited longest). The model may also pick each citizen's evening hobby. With the defaults the model is called at most 48 times a day with small prompts. Version 4 adds each citizen's job, current activity and the time of day, but trims the rest (one journal entry instead of three, a shorter list of acquaintances, compact nation data), and the prompt no longer grows with the population. Measured on the live world (60 people, 4 nations, 15 citizens planned) on Dec 8, 2026: 4,351 input and 1,324 output tokens, about $0.0087 per round, so roughly $12.60 a month at 48 rounds a day (version 3 measured $12; it was about $7.7 a month before version 3). The daily mirror round adds about 10 cents a month.

**Scheduling note:** GitHub's `schedule` trigger is best effort and can be late or silent on quiet repos. If ticks stop landing, run `node tick.js --publish` from a machine on a timer, or trigger the workflow by hand.

## Files

- `src/sim.js` is the engine, `src/app.js` the UI, `src/style.css` and `src/template.html` the page.
- `node build.js` makes `bot-nation.html` (a single file that works offline from disk) and `docs/` (the PWA served by GitHub Pages).
- `tick.js` is the server tick. Run `node tick.js --file world.json` to test locally.
- `node tune.js 60 1,2,3` simulates 60 years on several seeds and prints the census.
- `src/r3d.js` is the three.js view (pure view code: it never changes the world).
- Tests: `test/det-test.js` (browser and Node give identical worlds, including a migrated copy of the live world with AI intents), `test/tick-test.js` (a mocked AI round on a copy of the live world, checking the new plan fields are validated), `test/r3d-test.js` (3D view at night, work hours and evening on desktop and both Fold screens, tap-to-select, the ticker and clock, and the `preview-v4-*.png` screenshots, using WebGL in headless Chrome), `test/ui-test.js` and `test/journal-ui-test.js` (sandbox runs and journals).

## v5: music, realism, wishes and alerts

The live world was migrated in place: same seed, same people, same year. Everyone kept their RNG state, and each nation got an anthem.

- **Music:** there is a new *musician* job and a *music* goal. Citizens compose named songs out of what they live through: births, losses, storms, comets, festivals. Songs spread from person to person, at festivals and with caravans, and move between nations. A song becomes a hit when 45% of the valley sings it, and it is remembered after its composer dies. Open the **Songs** tab and tap ▶ to hear a song. Each one is synthesised with WebAudio from its own notes, key, scale, tempo and rhythm. The 🔊 button turns on ambient music near on-screen musicians or festivals. Sound is off by default and works on Android Chrome.
- **Realism:** there are seasons and weather (clear, cloud, rain, storm, fog, heat, snow). Storms send outdoor workers inside, heat spoils food, and drought, bumper harvests and floods change the crops. Citizens catch illnesses, some of them contagious, and rest at home until they recover. Rare work accidents happen. Famine leads to food aid from caravans. Citizens have moods, memories and grudges (and forgiveness). They change careers when a calling arrives, migrate between nations, and grow slower as they age.
- **Fluid:** citizens glide smoothly with idle sway and a personal offset within their tile. The camera eases smoothly, and there is a follow-cam.
- **Unpredictable:** seeded rare events include comets, discoveries, scandals, love triangles, winter fever, strangers arriving from beyond the hills, and prodigy births.
- **Interactive:** tap a citizen to see their thoughts, mood, memories and the songs they sing. From there you can Gift, Bless, Inspire a song, Follow-cam, or Name a newborn. The Nations panel adds Festival and Weather wishes. In Sandbox these apply right away. In the live world a wish is an owner-only GitHub issue titled `[wish] {json}`, which `.github/workflows/wish.yml` applies at the next publish so every browser re-syncs deterministically. You can also apply one from the CLI with `node tick.js --publish --wish '{"k":"weather","w":"rain"}'`.
- **Alerts:** the **Alerts** tab shows world health and a feed of notable moments. You can opt in to browser notifications, which also work from the installed PWA.

  ```
  node alerts.js --since 2026-12-13T00:00:00Z --seen ~/.bn-alerts-seen.json
  ```

  This prints `{checkedAt, world, wrong: [...], interesting: [...]}`. *wrong* covers a stale tick (by default, none for 6 hours), a stuck clock, a bad state, extinction, a population collapse, famine, or AI errors. *interesting* covers song hits, prodigies, strangers, comets, record population, new nations, leaders dying, and so on. The `--seen` file keeps items from repeating. It reads the public `state` branch, so it needs no token. Use `--file world.json` to check a local copy.
- **Tests:** `node test/v5-test.js` (engine, migration, wishes, alerts), plus det-test, tick-test, r3d-test (which writes preview-v5-*.png) and ui-test.
