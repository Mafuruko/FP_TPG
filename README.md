# Island Colony

A peaceful top-down pixel-art colony simulator set on an 80 × 64-tile tropical island. Name your island and create two starting villagers. Guide them as they gather supplies, construct a village, raise families, unlock new abilities, discover rare collectibles, and restore seven mysterious island landmarks.

Built with vanilla ES modules, Canvas 2D, procedural SVG studio assets, and a zero-dependency Node.js development server.

---

## Features & What the Player Can Do

### 1. Direct & Autonomous Villager Management
- **Drag-and-Drop Control**: Pick up any villager and drop them onto reachable ground to move them immediately, onto a resource/worksite to start working right away, onto a delivery point (campfire or Food Storage) to drop off carried supplies immediately, or onto another villager to heal or start a family.
- **Click-to-Command**: Select a villager by clicking them on the map or in the **Villagers** panel, then click any walkable tile to send them on foot (4-way BFS pathfinding) or click a resource, crop, building, landmark, collectible, or villager to assign them.
- **Autonomous Village AI**: Idle villagers automatically choose useful chores — caring for sick neighbors, gathering/farming/fishing when food runs low, building unfinished foundations, chopping wood, mining stone, or researching Knowledge — and wander casually when nothing is urgent.
- **Repeating Preferred Jobs**: Player-assigned repeating jobs (`gather`, `chop`, `mine`, `research`, `farm`, `fish`) are remembered. When a resource node runs dry, the villager automatically switches to the nearest remaining source of the same type.
- **Stop Work & Profiles**: Open any villager's profile in the **Villagers** panel to inspect their portrait, life stage, age, active task, Health/Fed/Energy percentages, skill XP, and children count, or click **Stop work** to clear their assignment.

### 2. Resource Gathering, Economy & Skills
- **Four Village Counters**: Track **Food**, **Wood**, **Stone**, and **Tech Points** in the top HUD bar. The starting camp holds up to 120 Food, 80 Wood, and 60 Stone. A new Medium island starts with 60 Food.
- **Physical Supply Delivery**: Villagers carry harvested supplies back to the campfire or a completed storage building. A villager with a load waits when storage lacks room to unload.
- **Food Progression**: Start with berries and slower-recovering coconuts, restore the garden to grow crops, then unlock fishing and occasional coastal crab catches. Temporary brown and red mushrooms give children and adults extra foraging opportunities. See the [food economy guide](docs/FOOD_ECONOMY.md) for production, recovery, and food security.
- **Per-Villager Skill Growth**: Completing any job grants `+1` skill XP in that discipline, reducing work time (`max(1s, 3.2s - skill × 0.12s)`) and increasing carry yield (`2 + floor(skill / 4)`, up to 5 items per trip).

### 3. Village Building & Expansion
- **5 Constructible Buildings** (placed via **Build → Place foundation**):
  | Building | Cost | Gameplay Effect |
  |---|---|---|
  | **House** | 10 Wood · 4 Stone | Raises population capacity by **+3**. |
  | **Family House** | 18 Wood · 8 Stone | Raises population capacity by **+2** and unlocks starting families. |
  | **Food Storage** | 12 Wood · 4 Stone | Adds 200 Food capacity and another delivery point. |
  | **Supply Storage** | 14 Wood · 6 Stone | Adds 200 Wood and 200 Stone capacity and another delivery point. |
  | **Research Hut** | 10 Wood · 5 Stone | The first recommended building. Assign an adult to earn Tech Points. |
  | **Healing Hut** | 12 Wood · 6 Stone | Increases Health restored per healing action from **50 → 75**. |
- **Live Placement Validation**: Hovering shows a translucent building ghost with green (valid) or red (blocked) footprint tiles. Placement checks valid build zones, terrain/water rules, villager clearance, and a clear path to the entrance.
- **Multi-Stage Construction**: Assigned builders advance sites through 5 visual stages (`foundation` → `25%` → `50%` → `75%` → `completed`).
- **Building Gallery**: Inspect artwork, footprints, purposes, and construction states for buildings such as the Food Storage, Supply Storage, Research Hut, School, Fishing Dock, and Ancient Monument.

### 4. Villager Needs, Life Cycle, Families & Healing
- **Needs & Routines**: Villagers track **Hunger**, **Energy**, and **Health**. They automatically eat `1 Food` when hungry (`≤ 70%`), lose health if starving (`≤ 20%`), and rest (`sleep` animation) when energy drops below `45%`.
- **Illness & Healing**: Villagers occasionally become **Unwell** (`sick` animation). After learning **Healing**, drop or assign another villager onto a sick villager (Health `< 75%`) to restore their health.
- **Aging & Life Stages**: Villagers age over time through **Baby** (`0–1`), **Child** (`2–17`), **Adult** (`18–64`), and **Elder** (`65–89`), passing away at age `90`. Babies cannot work; children can gather, collect, and fish.
- **Starting Families**: Once a **Family House** is built, housing capacity is available, and the village has at least `12 Food`, drop one eligible adult onto another to welcome a baby. Parents record partner/parent/child links, and one parent spends 30 seconds holding and caring for the newborn.

### 5. Research & Village Technology

- Build a Research Hut first, then assign a villager there to earn Tech Points. Personal Research rank and village Science increase the output of each completed cycle.
- Spend Tech Points in **Research** to advance Farming, Medicine, Fertility, Construction, Science, and Spirituality from I to III. See the [technology guide](docs/TECHNOLOGY_PROGRESSION.md) for costs, benefits, and prerequisites.

### 6. Seven-Landmark Island Progression
Click any landmark without a villager selected to view its clue, or assign a villager to complete it once requirements are met:
1. **Light the campfire** — `4 Wood`. Gives villagers a place to rest and opens the way to the spring and cave.
2. **Clear the spring** — `5 Stone` + lit campfire. Opens the freshwater supply for six crop plots.
3. **Restore the garden** — `6 Wood · 4 Food` + cleared spring + **Farming II**. Enables crop farming, access to Farming III, and Moonlight Butterfly spawns.
4. **Repair the eastern bridge** — `14 Wood · 8 Stone` + **Construction II**. Opens eastern fishing and collectible areas.
5. **Investigate the cave** — `5 Wood` + lit campfire. Makes **Spirituality II** available in Research.
6. **Read the marks by the waterfall** — investigated cave + **Spirituality II**. Opens the hidden waterfall passage.
7. **Restore the island monument** — `12 Stone · 8 Wood` + **Construction III** + **Spirituality III** + waterfall passage + restored garden. Awards the **Island Restoration** achievement.

### 7. Collection Book & Live Island Discoveries
- **25 Collectibles Across 4 Tabs**: 10 seashells, 5 minerals, 5 ancient artifacts, and 5 animated butterflies.
- **Dynamic Spawning**: Up to 5 live collectibles appear on reachable island tiles depending on time of day (`day`/`night`), weather (`clear`/`rain`), number of researched abilities, and unlocked landmarks.
- **Discovery Tracking**: Drop or send an age-eligible villager onto a live collectible to record it in the **Collection Book**, replacing its silhouette and tracking discovery count and first-discovered day.

### 8. Living Island, Weather, Day/Night & Adaptive Music
- **10 Wildlife Species**: Island Songbird, Seagull, Small Freshwater Fish, Coastal Fish, Dolphin, Rabbit, Deer, Forest Snake, Beach Crab, and Sea Turtle roam autonomously within their authentic terrain/water habitats.
- **Environmental Effects**: Animated water ripples, shore waves, waterfall flow, and layered tree canopies rendered over depth-sorted entities.
- **Clock & Weather**: Cycles through in-game days (`5 in-game minutes/sec` at 1× speed), daytime (`06:00–19:00`) / nighttime (`19:00–06:00`), and alternating `clear` / `rain` weather.
- **Adaptive Soundtrack**: Automatically switches between four MP3 tracks (`daytime`, `nighttime`, `rain`, and `menu` when paused). Adjust volume from `1%` to `100%` (plus `Min` / `Max` shortcuts) in **Settings → Audio**; browser remembers volume locally.

### 9. Camera, HUD, Speed Controls & Menus
- **Camera Controls**: Drag empty map space to pan, scroll wheel to zoom (`0.25×`, `0.5×`, `1×`, `2×`, `3×`, `4×`), or use bottom-right buttons for **Zoom in**, **Zoom out**, **Reset camera**, **Focus selected villager**, and **Fit to map**.
- **Simulation Speed**: Switch between **Pause (`0`)**, **1×**, **2×**, and **3×** speed in the top-right HUD, or press `Space` (when page body is focused) to pause/resume.
- **Panels & Accessibility**: Navigation rail for **Build**, **Villagers**, **Research**, **Collection Book**, **Achievements**, and **Settings** (plus **Pause**, **Save & Load**, **Notifications & Events**, and **Main Menu**). Includes toast notifications, submenu **Back** history, tooltips, and `Escape` close/cancel with focus restoration.

### 10. Local Persistence & Offline Catch-Up
- **Auto & Manual Saves**: The active slot saves to browser storage every 5 seconds and whenever you hide or leave the tab. Use **Pause → Save & Load** to save manually or manage the three island slots.
- **Bounded Offline Simulation**: When returning to an unpaused village, simulation catches up in `0.25s` increments for up to **90 real seconds** to prevent unexpected starvation or losses. Pausing before leaving freezes the village completely.

### 11. Developer Debug Mode
- Toggle via the lower-left **Debug** button or launch with `?debug=1`.
- **14 Visual Overlays**: `Tile grid`, `Tile coordinates`, `Walkable`, `Collision`, `Buildable`, `Farmable`, `Fishing stands`, `Fishing water targets`, `Object IDs`, `Interaction points`, `Entity anchors`, `Depth positions`, `Wildlife habitats`, and `Collectible zones`.
- **Live Inspector & Previews**: Click any tile or entity to inspect its JSON record (IDs, coordinates, terrain, walkability, interaction, puzzle, locked region) and view 4 developer collectible previews on the map.

---

## Controls Quick Reference

| Action | Input |
|---|---|
| Pan camera | Drag empty map space |
| Zoom camera | Mouse wheel or bottom-right HUD camera buttons |
| Pick up & drop villager | Left-drag villager onto ground, resource, building, landmark, collectible, or villager |
| Select villager / send on foot | Left-click villager, then left-click target tile or interactable |
| Place building foundation | **Build** → select building → **Place foundation** → left-click green footprint |
| Cancel placement / close panel | `Escape` (or panel close button) |
| Toggle pause | `Space` (when page body has focus) or HUD speed controls |
| Open Debug tools | Lower-left **Debug** button or add `?debug=1` to the URL |

---

## Run Locally & Test

Requires **Node.js 20 or newer**. No `npm install` step is needed.

```bash
# Start the local development server (default: http://localhost:8080)
npm start

# Optional: run on a custom port
ISLAND_PORT=3000 npm start

# Run the automated test suite (13 tests via node:test)
npm test
```

Open [http://localhost:8080](http://localhost:8080) in a modern browser. After pulling changes to `tools/serve.js` or its imports, stop the running server with `Ctrl+C`, run `npm start` again, and reload the game. A server left running from before the sound update returns `404` for WAV files. To check the audio route, open [the button click sample](http://localhost:8080/assets/soundeffects/ui/button_click_01.wav). In the game, click or tap once to enable sound effects and ambience.

### Publish on a static website

Run `npm run build:static` and publish the **contents of `dist/site/`**. Set `dist/site` as the publish directory if your host runs the build. For hosts that accept ZIP uploads, ZIP those contents with `index.html` at the archive root.

The build includes the generated `studio/` scripts and CSS, the game code, and music. Its relative URLs also work inside a website subdirectory.

For GameEduKasi, run `npm ci` and `npm run build:web`. Publish the contents of `dist/gameedukasi/` with `index.html` at the archive root. The page contains the game scripts, generated art modules, and styles. Upload the generated `assets/` folder alongside it so the game can load its music, effects, and dialogue sounds.

For a ZIP upload, include the generated `index.html`, `assets/music/`, and `assets/soundeffects/` from `dist/gameedukasi/`. Zipping the repository root includes development tools such as `node_modules/.bin/esbuild.cmd`, which GameEduKasi rejects.

---

## Project Structure & Documentation

```text
assets/                  Source HTML art studios (7) and MP3 music tracks (4)
docs/
  ARCHITECTURE.md        Runtime design, coordinates, rendering layers, and saves
  ASSET_AUDIT.md         Inventory of studio assets and integration boundaries
  DEVELOPMENT_ROADMAP.md Balance and feature roadmap
  FUNCTIONS_MAP.md       Complete map of every module, export, helper, and call flow
  GAME_DESIGN.md         Core design direction, economy, and progression rules
src/                     Browser ES modules (main, world, gameplay, render, ui, assets, geometry, progression, save)
tests/                   Automated verification suite (foundation.test.js)
tools/                   Studio importer (studios.js) and Node HTTP dev server (serve.js)
```

See [Functions Map](docs/FUNCTIONS_MAP.md), [Architecture](docs/ARCHITECTURE.md), [Game Design](docs/GAME_DESIGN.md), [Asset Audit](docs/ASSET_AUDIT.md), and [Development Roadmap](docs/DEVELOPMENT_ROADMAP.md).
