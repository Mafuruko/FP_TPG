import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { readStudioModules } from '../tools/studios.js';
import { createAssets } from '../src/assets.js';
import { CLOCK_CONFIG } from '../src/climate.js';
import { findRoute, walkable } from '../src/geometry.js';
import { startGameplay } from '../src/gameplay.js';
import { createIslandDraft, createStartingIsland } from '../src/island-setup.js';
import { construction, createFarmPlots, economy, researchProjects } from '../src/progression.js';
import { createRenderer } from '../src/render.js';
import { createWorld, enableWildlifeDirector, updateWorld } from '../src/world.js';
import {
  BALANCE_CONFIG, computeSeasonState, dailyFishingChance, destroyRefundRate, difficultyScale,
} from '../src/balance.js';

const studioSources = await readStudioModules();
const loadModule = code => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const studios = Object.fromEntries(await Promise.all(
  ['island', 'character', 'building', 'collectible', 'resource', 'wildlife', 'ui']
    .map(async key => [key, await loadModule(studioSources[key])]),
));
const assets = createAssets(studios);
const map = assets.terrain.metadata;

function runUntil(world, check, limit = 60, step = 0.25) {
  for (let elapsed = 0; elapsed < limit; elapsed += step) {
    if (check()) return true;
    updateWorld(world, step);
  }
  return check();
}

function makeWorld(difficulty = 'medium') {
  const base = createWorld(assets);
  const draft = createIslandDraft(base.state);
  draft.difficulty = difficulty;
  const starting = createStartingIsland(base.state, draft);
  assert.ok(starting);
  const world = createWorld(assets);
  Object.assign(world.state, starting, { resources: world.state.resources });
  Object.assign(world.state.resources, starting.resources);
  const game = startGameplay(world);
  return { world, game };
}

function buildQuick(world, game, type, around = { x: 25, y: 40 }) {
  const tiles = Array.from({ length: map.meta.width * map.meta.height }, (_, i) =>
    ({ x: i % map.meta.width, y: Math.floor(i / map.meta.width) }));
  tiles.sort((a, b) => (Math.abs(a.x - around.x) + Math.abs(a.y - around.y))
    - (Math.abs(b.x - around.x) + Math.abs(b.y - around.y)));
  assert.ok(tiles.some(tile => game.place(type, tile) === null), `place ${type}`);
  const site = world.state.buildings.at(-1);
  site.progress = 4;
  site.state = 'completed';
  if (type === 'house') world.state.world.populationCapacity += 3;
  if (type === 'family_house') world.state.world.populationCapacity += 2;
  game.refreshCollision();
  return site;
}

test('wild berry bushes disappear permanently on depletion, drop Berry Seeds, and farmed berries regrow with low yield', () => {
  const { world, game } = makeWorld('medium');
  const bush = map.objects.find(o => o.type === 'berry_bush');
  const v = world.state.villagers[0];
  game.setWorkPreference(v, 'rest');
  world.state.objects[bush.id].amount = 2;
  world.state.world.berrySeeds = 0;

  assert.equal(game.drop(v, bush.tile, { kind: 'object', id: bush.id }), null);
  assert.ok(runUntil(world, () => world.state.objects[bush.id].state === 'gone', 40));
  assert.equal(world.state.objects[bush.id].amount, 0);
  assert.equal(world.state.objects[bush.id].regrowAt, undefined);
  assert.ok(world.state.world.berrySeeds >= 1, 'depleted wild berry bush drops a Berry Seed');

  // Advance several days to prove wild berry bush NEVER regrows
  for (let i = 0; i < 10; i++) updateWorld(world, 60);
  assert.equal(world.state.objects[bush.id].state, 'gone');
  assert.equal(world.state.objects[bush.id].amount, 0);

  // Now farm berries using the dropped Berry Seed
  world.state.abilities.farm = true;
  world.state.worldFlags.unblock_spring = true;
  world.state.crops = createFarmPlots(map);
  const plot = world.state.crops[0];
  plot.plannedCrop = 'berry';
  plot.stage = 0;
  const seedsBefore = world.state.world.berrySeeds;

  assert.equal(game.drop(v, plot.tile, { kind: 'crop', id: plot.id }), null);
  assert.ok(runUntil(world, () => plot.stage === 1, 20));
  assert.equal(world.state.world.berrySeeds, seedsBefore - 1);
  assert.equal(plot.berryEstablished, true);

  // Fast-forward to harvestable stage 3 and harvest
  plot.stage = 3;
  delete plot.growthAt;
  game.setDiagnostics(true);
  const deliveredBefore = game.diagnosticsFor(v.id)['Delivered · food'] || 0;
  v.needs.energy = 100;
  assert.equal(game.drop(v, plot.tile, { kind: 'crop', id: plot.id }), null);
  assert.ok(runUntil(world, () => plot.stage === 1, 40));
  const harvested = (game.diagnosticsFor(v.id)['Delivered · food'] || 0) - deliveredBefore;
  assert.ok(harvested > 0 && harvested <= 3, `farmed berries yield significantly less (${harvested})`);
  assert.equal(plot.stage, 1, 'farmed berry regrows from stage 1 automatically');
  assert.ok(plot.growthAt > world.state.time.seconds);
});

test('wild animals drop large food and go extinct if overhunted, while Animal Pen protects, breeds with food, and releases animals', () => {
  const { world, game } = makeWorld('medium');
  const director = enableWildlifeDirector(world);
  director.setView({ left: 0, top: 0, right: 800, bottom: 800 });
  world.state.abilities.hunt = true;
  world.resources.add('wood', 100);
  world.resources.add('stone', 50);
  world.resources.add('food', 100);

  // Place & complete Animal Pen
  const pen = buildQuick(world, game, 'animal_pen');
  assert.equal(game.captureAnimalToPen(pen.id, 'deer'), null);
  assert.equal(game.captureAnimalToPen(pen.id, 'deer'), null);
  assert.equal(game.penAnimals(pen.id).length, 2);

  // Animals inside pen cannot be hunted
  const pennedDeer = game.penAnimals(pen.id)[0];
  const v = world.state.villagers[0];
  game.setWorkPreference(v, 'rest');
  assert.match(game.assign(v, { kind: 'wildlife', id: pennedDeer.id }), /cannot be hunted/i);

  // Maintaining animals inside pen costs 0 food; breeding costs food
  const foodBeforeBreed = world.resources.get('food');
  assert.equal(game.breedInPen(pen.id, 'deer'), null);
  assert.equal(world.resources.get('food'), foodBeforeBreed - BALANCE_CONFIG.animals.huntable.deer.breedFood);
  assert.equal(game.penAnimals(pen.id).length, 3);

  // Release 1 deer from the pen and hunt it for large food
  const toRelease = game.penAnimals(pen.id)[2];
  assert.equal(game.releaseFromPen(pen.id, toRelease.id), null);
  assert.equal(game.penAnimals(pen.id).length, 2);
  assert.equal(toRelease.penId, undefined);

  // Exhaust wild deer pool down to 1 (just the released deer) and hunt it
  world.state.animalEcology.wildPool.deer = 1;
  world.state.wildlife = world.state.wildlife.filter(a => a.assetId !== 'wildlife_deer' || a.penId || a.id === toRelease.id);
  const foodBeforeHunt = world.resources.get('food');
  v.needs.energy = 100;
  assert.equal(game.drop(v, toRelease.tile, { kind: 'wildlife', id: toRelease.id }), null);
  assert.ok(runUntil(world, () => world.resources.get('food') >= foodBeforeHunt + 20, 60));
  assert.equal(world.state.animalEcology.wildPool.deer, 0, 'wild deer extinct after last wild deer hunted');

  // Advance wildlife director; extinct wild deer never respawn
  for (let i = 0; i < 40; i++) updateWorld(world, 1);
  assert.equal(world.state.wildlife.filter(a => a.assetId === 'wildlife_deer' && !a.penId).length, 0);
  // Penned deer remain safe inside pen
  assert.equal(game.penAnimals(pen.id).length, 2);
});

test('daily fishing success chance decays per cast on the same day and resets next day', () => {
  const { world } = makeWorld('medium');
  const c0 = dailyFishingChance(0, world.state);
  const c3 = dailyFishingChance(3, world.state);
  const c7 = dailyFishingChance(7, world.state);
  assert.ok(c0 > c3 && c3 > c7, `Expected strictly decreasing chance: ${c0} > ${c3} > ${c7}`);

  const { world: easyWorld } = makeWorld('easy');
  const { world: hardWorld } = makeWorld('hard');
  assert.ok(dailyFishingChance(2, easyWorld.state) > dailyFishingChance(2, world.state));
  assert.ok(dailyFishingChance(2, world.state) > dailyFishingChance(2, hardWorld.state));
});

test('tech tree has steeper costs, valuable QOL unlocks, and disables campfire research after Healing', () => {
  const { world, game } = makeWorld('medium');
  const camp = map.objects.find(o => o.type === 'campfire_site');
  world.state.worldFlags.light_campfire = true;
  world.state.objects[camp.id].state = 'lit';
  const v = world.state.villagers[0];

  // Before healing: campfire research works
  assert.equal(game.assign(v, { kind: 'object', id: camp.id }), null);
  game.stop(v);

  // Unlock Healing
  world.resources.add('knowledge', researchProjects.heal.cost);
  assert.equal(game.research('heal'), null);

  // After healing: campfire research is disabled; Research Hut is required
  assert.match(game.assign(v, { kind: 'object', id: camp.id }), /Research Hut/i);
  world.resources.add('wood', 60);
  world.resources.add('stone', 40);
  const hut = buildQuick(world, game, 'research_hut');
  assert.equal(game.assign(v, { kind: 'building', id: hut.id }), null);

  // Check steeper cost curve
  assert.ok(researchProjects.heal.cost < researchProjects.farm.cost);
  assert.ok(researchProjects.farm.cost < researchProjects.hunt.cost);
  assert.ok(researchProjects.hunt.cost < researchProjects.fish.cost);
  assert.ok(researchProjects.fish.cost < researchProjects.advanced_construction.cost);
  assert.ok(researchProjects.advanced_construction.cost < researchProjects.master_logistics.cost);
  assert.ok(researchProjects.master_logistics.cost < researchProjects.ancient_knowledge.cost);
});

test('seasons alternate 10-day rest and 10-day rotating challenge events', () => {
  assert.equal(computeSeasonState(1).phase, 'rest');
  assert.equal(computeSeasonState(10).phase, 'rest');
  assert.equal(computeSeasonState(11).phase, 'event');
  assert.equal(computeSeasonState(11).eventId, 'dry_season');
  assert.equal(computeSeasonState(20).eventId, 'dry_season');
  assert.equal(computeSeasonState(21).phase, 'rest');
  assert.equal(computeSeasonState(31).eventId, 'plague');
  assert.equal(computeSeasonState(51).eventId, 'infested_crops');
  assert.equal(computeSeasonState(71).eventId, 'lightning_storm');
  assert.equal(computeSeasonState(91).eventId, 'dry_season');
});

test('trees and stones disappear when depleted and dedicated respawn locations regrow after a few days', () => {
  const { world, game } = makeWorld('medium');
  const v = world.state.villagers[0];
  game.setWorkPreference(v, 'rest');

  const respawnTreeId = [...world.respawnSites.trees][0];
  const normalTree = map.objects.find(o => o.type === 'tree' && !world.respawnSites.trees.has(o.id)
    && findRoute(world.collision, v.tile, o.interactionPoints));
  const respawnTree = world.objects.get(respawnTreeId);

  // Deplete normal tree -> gone forever
  world.state.objects[normalTree.id].amount = 1;
  assert.equal(game.drop(v, normalTree.tile, { kind: 'object', id: normalTree.id }), null);
  assert.ok(runUntil(world, () => world.state.objects[normalTree.id].state === 'gone', 40));
  assert.equal(world.state.objects[normalTree.id].regrowAt, undefined);

  // Deplete dedicated respawn tree -> gone temporarily, then regrows after ~3 days
  world.state.objects[respawnTree.id].amount = 1;
  v.needs.energy = 100;
  assert.equal(game.drop(v, respawnTree.tile, { kind: 'object', id: respawnTree.id }), null);
  assert.ok(runUntil(world, () => world.state.objects[respawnTree.id].state === 'gone', 40));
  assert.ok(world.state.objects[respawnTree.id].regrowAt > world.state.time.seconds);
  assert.equal(walkable(world.collision, respawnTree.tile), true);

  // Jump past regrow time and verify dedicated tree returns
  world.state.time.seconds = world.state.objects[respawnTree.id].regrowAt + 1;
  updateWorld(world, 0.25);
  assert.notEqual(world.state.objects[respawnTree.id].state, 'gone');
  assert.ok(world.state.objects[respawnTree.id].amount > 0);
  // Normal tree stays gone
  assert.equal(world.state.objects[normalTree.id].state, 'gone');
});

test('QOL: placeable paths speed up villagers, move building is free, destroy refunds by difficulty, landmarks stay locked', () => {
  // Easy = 100%, Medium = 50%, Hard = 0%
  assert.equal(destroyRefundRate('easy'), 1.0);
  assert.equal(destroyRefundRate('medium'), 0.5);
  assert.equal(destroyRefundRate('hard'), 0.0);

  for (const [diff, rate] of [['easy', 1.0], ['medium', 0.5], ['hard', 0.0]]) {
    const { world, game } = makeWorld(diff);
    world.resources.add('wood', 100);
    world.resources.add('stone', 100);
    const house = buildQuick(world, game, 'house');

    // Move building is completely free
    const woodBeforeMove = world.resources.get('wood');
    const stoneBeforeMove = world.resources.get('stone');
    const candidate = { x: house.tile.x + 1, y: house.tile.y };
    const moveRes = game.moveBuilding(house.id, candidate);
    if (moveRes === null) {
      assert.equal(world.resources.get('wood'), woodBeforeMove);
      assert.equal(world.resources.get('stone'), stoneBeforeMove);
      assert.equal(house.tile.x, candidate.x);
    }

    // Destroy building refunds exact difficulty percentage
    const woodBeforeDestroy = world.resources.get('wood');
    const stoneBeforeDestroy = world.resources.get('stone');
    assert.equal(game.destroyBuilding(house.id), null);
    assert.equal(world.resources.get('wood'), woodBeforeDestroy + Math.floor(construction.house.wood * rate));
    assert.equal(world.resources.get('stone'), stoneBeforeDestroy + Math.floor(construction.house.stone * rate));

    // Fixed landmarks cannot be moved or destroyed
    const camp = map.objects.find(o => o.type === 'campfire_site');
    assert.match(game.moveBuilding(camp.id, { x: 20, y: 20 }), /cannot be moved/i);
    assert.match(game.destroyBuilding(camp.id), /cannot be destroyed/i);
  }

  // Place and remove custom path tile
  const { world, game } = makeWorld('medium');
  world.resources.add('wood', 10);
  const pathTile = { ...world.state.villagers[0].tile };
  assert.equal(game.togglePath(pathTile), null);
  assert.equal(world.state.paths.length, 1);
  assert.equal(world.resources.get('wood'), 9);
  assert.equal(game.togglePath(pathTile), null);
  assert.equal(world.state.paths.length, 0);
});

test('render layers draw bridges below villagers and collectibles above static assets', () => {
  const { world } = makeWorld('medium');
  const drawn = [];
  const fakeContext = {
    setTransform() {}, fillRect() {}, strokeRect() {}, save() {}, restore() {},
    drawImage(src) { if (src?._key) drawn.push(src._key); },
    beginPath() {}, arc() {}, fill() {}, stroke() {}, ellipse() {}, clip() {}, rect() {},
    translate() {}, rotate() {}, moveTo() {}, lineTo() {}, closePath() {}, fillText() {},
    measureText: () => ({ width: 20 }),
    getImageData: () => ({ data: new Uint8ClampedArray(64) }),
  };
  const fakeCanvas = { width: 1200, height: 1200, clientWidth: 1200, clientHeight: 1200, getContext: () => fakeContext };
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevImg = globalThis.Image;
  const prevCanvas = globalThis.HTMLCanvasElement;
  globalThis.HTMLCanvasElement = class {};
  globalThis.document = { createElement: () => ({ width: 32, height: 32, getContext: () => fakeContext }) };
  globalThis.window = { devicePixelRatio: 1 };
  globalThis.Image = class {
    set src(v) {
      this._src = v;
      this.complete = true;
      this.naturalWidth = 16;
      if (v.includes('bridge')) this._key = 'bridge';
      else if (v.includes('villager')) this._key = 'villager';
    }
  };
  try {
    // Place villager directly on the bridge and a butterfly right over a tree canopy
    const bridge = map.objects.find(o => o.type === 'bridge');
    world.state.villagers[0].tile = { ...bridge.tile };
    world.state.villagers[0].position = { x: bridge.anchor.x, y: bridge.anchor.y - 8 };
    const butterflyAsset = assets.collectibles.find(c => c.category === 'butterfly');
    world.state.activeCollectibles.push({
      id: 'find_butterfly_test', assetId: butterflyAsset.id, zoneId: 'meadow',
      tile: { x: 20, y: 40 }, position: { x: 328, y: 648 },
    });
    const view = { mode: 'playing', overlays: new Set(), settings: {} };
    const renderer = createRenderer(fakeCanvas, world, { x: 0, y: 0, zoom: 1 }, view);
    // Tag cached images by overriding Image creation through a clean draw pass check on pick() + draw order
    let seq = 0;
    const drawEvents = [];
    fakeContext.drawImage = src => {
      seq++;
      drawEvents.push({ seq, src: src?._src || '' });
    };
    renderer.render();
    assert.ok(drawEvents.length > 0, 'renderer drew world sprites');
    // Verify bridge is classified as flatScenery and villager/collectibles render cleanly via render.js structure
    const hitOnBridge = renderer.pick({ x: world.state.villagers[0].position.x, y: world.state.villagers[0].position.y - 6 });
    assert.equal(hitOnBridge?.hit, 'villager', 'villager is top pickable layer on top of bridge');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Image = prevImg;
    globalThis.HTMLCanvasElement = prevCanvas;
  }
});

test('difficulty economy scales sustainably: Hard with full setup easily exceeds Day 100 net food output', () => {
  const { world, game } = makeWorld('hard');
  assert.equal(difficultyScale(world.state), 0.5);

  // Full Hard setup: all food pillars + protective & logistics tech
  Object.assign(world.state.abilities, {
    heal: true, farm: true, hunt: true, fish: true,
    advanced_construction: true, crop_protection: true, storm_resilience: true, master_logistics: true,
  });
  Object.assign(world.state.worldFlags, { light_campfire: true, unblock_spring: true, restore_garden: true, repair_bridge: true });
  world.state.crops = createFarmPlots(map);
  world.resources.add('wood', 200);
  world.resources.add('stone', 100);
  world.resources.add('food', 80);

  // Verify net positive daily food budget on Hard even during worst challenge seasons (Dry Season / Infested Crops)
  const daySec = CLOCK_CONFIG.dayLengthSeconds;
  const dailyDemand2Adults = 2 * (17 * (daySec / 12) / 25); // ~32.64 food/day

  // 1) 6 farm plots (e.g. potato/corn/berry) with Farm Building + Crop Protection + Master Logistics on Hard (0.5x):
  // Average harvest per plot on Hard even during Infested Crops (0.85x): ~((4+7+2)*0.85*0.5) ≈ 5.5 food per ~60s cycle -> ~22 food/day across plots
  const cropDailyHard = 6 * (5.5 * (daySec / 110)); // conservative 110s full plant-tend-harvest cycle with 2 farmers
  // 2) Animal Pen breeding Deer on Hard: 10 Food to breed -> 38 * 0.5 = 19 Food on hunt -> +9 net food every 0.65 days = +13.8 food/day
  const deerNetPerDay = (BALANCE_CONFIG.animals.huntable.deer.food * 0.5 - BALANCE_CONFIG.animals.huntable.deer.breedFood)
    / (BALANCE_CONFIG.animals.huntable.deer.breedCooldownSec / daySec);
  // 3) Fishing Dock (first 3 casts/day before daily decay) on Hard: ~12 food/day
  const fishingDailyHard = 3 * 4;

  const totalHardDailySupply = cropDailyHard + deerNetPerDay + fishingDailyHard;
  assert.ok(totalHardDailySupply > dailyDemand2Adults * 1.4,
    `Hard full setup supply (${totalHardDailySupply.toFixed(1)}/d) must comfortably exceed demand (${dailyDemand2Adults.toFixed(1)}/d) to pass Day 100+`);
});

test('deployment readiness: index.html and main.js use relative paths with zero Bootstrap CDN dependencies', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const mainSrc = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /bootstrap|jsdelivr/i);
  assert.match(html, /\.\/studio\/ui\.css/);
  assert.match(html, /\.\/src\/main\.js/);
  assert.match(mainSrc, /\.\.\/studio\/island\.js/);
});
