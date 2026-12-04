import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAssets, describeInteraction } from '../src/assets.js';
import { findRoute, neighbors, screenToWorld, tileToWorld, walkable, worldToScreen, worldToTile, zoomAt } from '../src/geometry.js';
import { approachObject, buildingPoints, createResourceManager, createWorld, habitatAllows, moveVillager, previewPlacement, updateIslandPreview, updateWorld } from '../src/world.js';
import { construction, createFarmPlots, economy } from '../src/progression.js';
import { readStudioModules } from '../tools/studios.js';
import { musicTrack } from '../src/ui.js';
import { butterflyHover } from '../src/render.js';
import { BirdState, birdAnimations, birdTuning, birdVisuals } from '../src/birds.js';
import { FishState, fishTuning, fishVisuals, launchFish, waterAt } from '../src/fish.js';
import { DolphinState, dolphinVisuals } from '../src/dolphin.js';
import { contactVisual, groundPosition, villagerFrame } from '../src/ground.js';
import { LandState, landWildlifeTuning } from '../src/land-wildlife.js';
import { TurtleState, turtleVisuals } from '../src/turtle.js';
import { enableWildlifeDirector } from '../src/world.js';
import { cameraWorldRect, rangeFromView, wildlifeOpacity, wildlifeTuning, wildlifeZone } from '../src/wildlife-director.js';
import { startGameplay } from '../src/gameplay.js';
import { readVillage, restoreVillage, saveVillage } from '../src/save.js';
import { skillProgress, villagerBlink, villagerExpression, villagerPortraitExpression } from '../src/villagers.js';
import { foodSecurity, illnessSeverity, phaseDuration, survival } from '../src/survival.js';
import { CLOCK_CONFIG } from '../src/climate.js';
import { technologyCost } from '../src/technology.js';

const { uiCss, ...modules } = await readStudioModules();
const studios = Object.fromEntries(await Promise.all(Object.entries(modules).map(async ([key, code]) => [
  key, await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')),
])));
const assets = createAssets(studios);
const map = assets.terrain.metadata;

function runUntil(world, condition, limit = 120) {
  for (let elapsed = 0; elapsed < limit && !condition(); elapsed += 0.1) updateWorld(world, 0.1);
  assert.ok(condition(), 'Simulation did not reach its expected result');
}

function completedResearchHut(world, game) {
  for (const [key, cost] of Object.entries(construction.research_hut)) {
    world.resources.add(key, Math.max(0, cost - world.resources.get(key)));
  }
  const tiles = map.buildingZones.filter(zone => zone.allowedBuildingTypes.includes('research_hut')).flatMap(zone => zone.tiles);
  assert.ok(tiles.some(([x, y]) => game.place('research_hut', { x, y }) === null));
  const site = world.state.buildings.at(-1);
  Object.assign(site, { progress: 4, state: 'completed' });
  game.refreshCollision();
  return site;
}

test('dropping villagers on resources starts repeat work, builds skill, and delivers resources', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const luna = world.state.villagers[0];
  const source = map.objects.find(object => object.type === 'berry_bush');
  const start = world.state.objects[source.id].amount;
  assert.equal(game.assign(luna, { kind: 'object', id: source.id }), null);
  runUntil(world, () => luna.activity === 'Carrying supplies');
  runUntil(world, () => world.state.objects[source.id].amount < start);
  runUntil(world, () => luna.skills.gather >= 2);
  assert.equal(luna.preferredJob.job, 'gather');
  game.stop(luna);
  assert.equal(luna.preferredJob, null);
});

test('dropping lands immediately on reachable ground or at a job, with no walking leg', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const luna = world.state.villagers[0];
  const ground = map.villagerSpawns[2];
  assert.equal(game.drop(luna, ground), null);
  assert.deepEqual(luna.position, tileToWorld(ground, map.meta.tileSize));
  assert.deepEqual(luna.route, []);
  const blocked = map.bridge.footprint.find(tile => !walkable(world.collision, tile));
  assert.match(game.drop(luna, blocked), /reachable ground/);
  assert.deepEqual(luna.tile, ground);
  assert.match(game.drop(luna, { x: 0, y: 0 }), /reachable ground/);
  assert.match(game.drop(luna, { x: -1, y: 0 }), /reachable ground/);
  const east = map.unlockableAreas.find(area => area.id === 'eastern_region').tiles
    .map(([x, y]) => ({ x, y })).find(tile => walkable(world.collision, tile));
  assert.match(game.drop(luna, east), /reachable ground/);
  const bush = map.objects.find(object => object.type === 'berry_bush');
  assert.equal(game.drop(luna, bush.tile, { kind: 'object', id: bush.id }), null);
  assert.ok(bush.interactionPoints.some(point => point.x === luna.tile.x && point.y === luna.tile.y));
  assert.deepEqual(luna.route, []);
  assert.equal(luna.work.phase, 'work');
  assert.equal(luna.animation, 'gather');
  const duration = luna.work.remaining;
  world.heldVillager = luna.id;
  updateWorld(world, 1);
  assert.equal(luna.work.remaining, duration);
  world.heldVillager = null;
  runUntil(world, () => luna.work?.phase === 'deliver');
  const amount = world.state.objects[bush.id].amount;
  const camp = map.objects.find(object => object.type === 'campfire_site');
  assert.equal(game.drop(luna, camp.tile, { kind: 'object', id: camp.id }), null);
  assert.ok(world.state.objects[bush.id].amount < amount);
});

test('job drop previews use the same reachable tile and assignment rules as release', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [villager, patient] = world.state.villagers;
  const initial = { ...villager.tile };
  const bush = map.objects.find(object => object.type === 'berry_bush');
  const tree = map.objects.find(object => object.type === 'tree' && describeInteraction(object, assets).type === 'chop');
  assert.match(game.drop(villager, tree.tile), /reachable ground/);
  const fishing = map.fishingSpots.find(spot => spot.requires.length === 1);
  const camp = map.objects.find(object => object.type === 'campfire_site');
  const preview = object => game.inspectDrop(villager, object.tile || object.waterTarget, { kind: 'object', id: object.id });
  assert.equal(preview(tree).label, 'Chop Wood');
  assert.match(preview(fishing).issue, /Learn Fishing/);
  world.state.abilities.fish = true;
  assert.equal(preview(fishing).label, 'Fish');
  assert.deepEqual(preview(fishing).tile, { ...fishing.standPosition, facing: fishing.facing });
  world.state.worldFlags.light_campfire = true;
  assert.match(preview(camp).issue, /Research Hut/);
  patient.needs.health = 60;
  world.state.abilities.heal = true;
  assert.equal(game.inspectDrop(villager, patient.tile, { kind: 'villager', id: patient.id }).label, 'Heal');
  for (const key of ['wood', 'stone']) world.resources.add(key, 100);
  const zone = map.buildingZones.find(entry => entry.allowedBuildingTypes.includes('house'));
  assert.ok(zone.tiles.some(([x, y]) => game.place('house', { x, y }) === null));
  const [site] = world.state.buildings;
  assert.equal(game.inspectDrop(villager, site.tile, { kind: 'building', id: site.id }).label, 'Build');
  assert.deepEqual(villager.tile, initial);
  const drop = preview(bush);
  assert.equal(drop.label, 'Gather Food');
  assert.ok(assets.registry.has(drop.icon));
  assert.equal(game.drop(villager, bush.tile, { kind: 'object', id: bush.id }), null);
  assert.deepEqual(villager.position, tileToWorld(drop.tile, map.meta.tileSize));
  assert.equal(villager.work.job, 'gather');
  assert.ok(world.groundParticles.length >= 3);
  assert.equal(game.drop(villager, initial), null);
  assert.equal(villager.reaction.icon, 'question');
  world.state.objects[bush.id].amount = 0;
  assert.equal(preview(bush).label, undefined);
  assert.match(preview(bush).issue, /empty/);
});

test('walking and dropping agree on job restrictions and use the same fishing stand and facing', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [adult] = world.state.villagers;
  const child = world.state.villagers.find(villager => villager.lifeStage === 'child');
  const fish = map.fishingSpots.find(spot => spot.requires.length === 1);
  const tree = map.objects.find(object => object.type === 'tree');
  for (const [villager, target, tile, reason] of [
    [adult, fish, fish.waterTarget, /Learn Fishing/],
    [child, tree, tree.tile, /too young/],
  ]) {
    const ref = { kind: 'object', id: target.id };
    const issue = game.inspectTarget(villager, ref).issue;
    assert.match(issue, reason);
    assert.equal(game.assign(villager, ref), issue);
    assert.equal(game.inspectDrop(villager, tile, ref).issue, issue);
    assert.equal(game.drop(villager, tile, ref), issue);
    assert.equal(villager.work, null);
  }
  world.state.abilities.fish = true;
  assert.equal(game.drop(adult, map.villagerSpawns[0]), null);
  const ref = { kind: 'object', id: fish.id };
  const start = { ...adult.position };
  assert.equal(game.assign(adult, ref), null);
  assert.deepEqual(adult.position, start);
  assert.equal(adult.work.phase, 'approach');
  assert.match(adult.activity, /Going to fishing spot/);
  runUntil(world, () => adult.work?.phase === 'work');
  const { direction } = adult;
  assert.equal(direction, { left: 'left', right: 'right', up: 'back', down: 'front' }[fish.facing]);
  assert.deepEqual(adult.position, tileToWorld(fish.standPosition, map.meta.tileSize));
  assert.equal(game.drop(adult, fish.waterTarget, ref), null);
  assert.deepEqual(adult.position, tileToWorld(fish.standPosition, map.meta.tileSize));
  assert.equal(adult.direction, direction);
  assert.equal(adult.work.phase, 'work');
});

test('commands reroute around new obstructions, abandon blocked destinations, and clear stale jobs', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const villager = world.state.villagers[0];
  world.state.villagers = [villager];
  const at = { x: 24, y: 40 };
  const goal = { x: 28, y: 40 };
  for (let y = 39; y <= 41; y++) for (let x = 24; x <= 28; x++) world.collision[y][x] = 0;
  assert.equal(game.drop(villager, at), null);
  assert.equal(game.move(villager, goal), null);
  world.collision[40][25] = 1;
  updateWorld(world, 0.1);
  assert.ok(villager.route.length > 0);
  assert.ok(villager.route.every(point => walkable(world.collision, point)));
  runUntil(world, () => !villager.route.length);
  assert.deepEqual(villager.tile, goal);

  assert.equal(game.move(villager, at), null);
  world.collision[at.y][at.x] = 1;
  runUntil(world, () => !villager.route.length);
  assert.match(villager.activity, /Cannot reach/);

  const bush = map.objects.find(object => object.type === 'berry_bush');
  const tree = map.objects.find(object => object.type === 'tree');
  assert.equal(game.assign(villager, { kind: 'object', id: bush.id }), null);
  assert.equal(game.assign(villager, { kind: 'object', id: tree.id }), null);
  assert.equal(villager.work.ref.id, tree.id);
  runUntil(world, () => villager.work?.phase === 'work');
  assert.equal(villager.work.job, 'chop');
  assert.equal(villager.skills.gather ?? 0, 0);
  game.pickUp(villager);
  assert.equal(villager.work, null);
  assert.deepEqual(villager.route, []);
  game.cancelPickup(villager);
  updateWorld(world, 0.25);
  assert.equal(villager.skills.chop ?? 0, 0);

  assert.equal(game.assign(villager, { kind: 'object', id: bush.id }), null);
  world.state.objects[bush.id].amount = 0;
  updateWorld(world, 0.1);
  assert.deepEqual(villager.route, []);
  assert.equal(villager.work, null);
  assert.match(villager.activity, /empty/);

  world.state.worldFlags.light_campfire = true;
  world.resources.add('wood', 24);
  world.resources.add('stone', 12);
  buildForEconomy(world, game, 'collection_hut');
  const [collectible] = world.state.activeCollectibles;
  const ref = { kind: 'collectible', id: collectible.id };
  assert.equal(game.assign(villager, ref), null);
  world.state.activeCollectibles.length = 0;
  updateWorld(world, 0.1);
  assert.equal(villager.work, null);
  assert.match(villager.activity, /no longer available/);
  assert.equal(world.state.collectionProgress[collectible.assetId].discoveryCount, 0);
});

test('sending a carrier to camp delivers the same haul only once', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const villager = world.state.villagers[0];
  world.state.villagers = [villager];
  const bush = map.objects.find(object => object.type === 'berry_bush');
  const camp = map.objects.find(object => object.type === 'campfire_site');
  assert.equal(game.drop(villager, bush.tile, { kind: 'object', id: bush.id }), null);
  runUntil(world, () => villager.work?.phase === 'deliver');
  const food = world.resources.get('food');
  const ref = { kind: 'object', id: camp.id };
  assert.equal(game.inspectTarget(villager, ref).label, 'Deliver Supplies');
  assert.equal(game.assign(villager, ref), null);
  assert.equal(game.assign(villager, ref), null);
  runUntil(world, () => villager.work === null);
  assert.equal(world.resources.get('food'), food + 2);
  assert.equal(villager.skills.gather, 1);
});

test('reassigning a builder keeps site progress and another builder cannot complete it twice', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  world.state.worldFlags.light_campfire = true;
  world.state.villagers = world.state.villagers.slice(0, 2);
  const [a, b] = world.state.villagers;
  world.resources.add('wood', 100);
  world.resources.add('stone', 100);
  const zone = map.buildingZones.find(entry => entry.allowedBuildingTypes.includes('research_hut'));
  assert.ok(zone.tiles.some(([x, y]) => game.place('research_hut', { x, y }) === null));
  const [building] = world.state.buildings;
  const target = { kind: 'building', id: building.id };
  assert.equal(game.drop(a, building.tile, target), null);
  runUntil(world, () => building.progress > 0);
  const progress = building.progress;
  game.pickUp(a);
  game.cancelPickup(a);
  assert.equal(building.progress, progress);
  assert.equal(game.drop(a, building.tile, target), null);
  assert.equal(game.assign(b, target), null);
  runUntil(world, () => building.state === 'completed');
  world.state.villagers.forEach(villager => { villager.retryAt = Infinity; });
  for (let frame = 0; frame < 40; frame++) updateWorld(world, 0.1);
  assert.equal(building.progress, 4);
  assert.equal(world.resources.get('knowledge'), 0);
});

test('saved job experience grants ranks, faster cycles, bigger hauls and different tool art', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const villager = world.state.villagers[0];
  const bush = map.objects.find(object => object.type === 'berry_bush');
  const ref = { kind: 'object', id: bush.id };
  assert.equal(game.drop(villager, bush.tile, ref), null);
  const traineeTime = villager.work.remaining;
  assert.equal(skillProgress(villager, 'gathering').rank.name, 'Trainee');
  villager.skills = { gather: 12, chop: 5, fish: 1 };
  assert.equal(game.drop(villager, bush.tile, ref), null);
  const adeptTime = villager.work.remaining;
  assert.equal(skillProgress(villager, 'gathering').rank.name, 'Adept');
  villager.skills.mine = 36;
  assert.equal(game.drop(villager, bush.tile, ref), null);
  assert.equal(skillProgress(villager, 'gathering').rank.name, 'Master');
  assert.ok(villager.work.remaining < adeptTime && adeptTime < traineeTime);
  runUntil(world, () => villager.work?.phase === 'deliver');
  const amount = world.state.objects[bush.id].amount;
  const camp = map.objects.find(object => object.type === 'campfire_site');
  assert.equal(game.drop(villager, camp.tile, { kind: 'object', id: camp.id }), null);
  assert.equal(world.state.objects[bush.id].amount, amount - 5);
  for (const animation of ['pickup', 'build']) {
    const options = { config: villager.appearance, animation, shadow: false };
    assert.notEqual(assets.villager.svg(options), assets.villager.svg({
      ...options, ...(animation === 'pickup' ? { frame: 1 } : { rank: 2 }),
    }));
  }
});

test('ranked gatherers deliver more over equal time and need fewer trips for the same food', t => {
  const results = [0, 18, 54].map(xp => {
    const world = createWorld(assets);
    const game = startGameplay(world);
    const villager = world.state.villagers[0];
    world.state.villagers = [villager];
    villager.quirks = [];
    villager.skills.gather = xp;
    world.resources.add('food', 35);
    game.setDiagnostics(true);
    const bush = map.objects.find(object => object.type === 'berry_bush');
    assert.equal(game.drop(villager, bush.tile, { kind: 'object', id: bush.id }), null);
    let tripsForTen;
    for (let step = 0; step < 1100; step++) {
      updateWorld(world, 0.1);
      if (tripsForTen === undefined) {
        const sample = game.diagnosticsFor(villager.id);
        if (sample['Delivered · food'] >= 10) tripsForTen = sample['Delivery trips'];
      }
    }
    const sample = game.diagnosticsFor(villager.id);
    assert.equal(sample['XP · gathering'], sample['Delivery trips']);
    return { food: sample['Delivered · food'], tripsForTen };
  });
  assert.deepEqual(results.map(result => result.tripsForTen), [5, 4, 2]);
  assert.ok(results[2].food > results[1].food && results[1].food > results[0].food, JSON.stringify(results));
  t.diagnostic(`Food delivered in 110 simulation seconds, Trainee/Adept/Master: ${results.map(result => result.food).join('/')}`);
});

test('building, research and healing ranks improve completed outcomes in the live simulation', t => {
  const report = [0, 18, 54].map(xp => {
    const world = createWorld(assets);
    const game = startGameplay(world);
    const [worker, patient] = world.state.villagers;
    world.state.villagers = [worker, patient];
    worker.quirks = [];
    worker.skills = { build: xp, research: xp, heal: xp };
    world.state.worldFlags.light_campfire = true;
    assert.ok(game.setWorkPreference(patient, 'rest'));
    const funds = { wood: 100, stone: 100, food: 100 };
    for (const [type, amount] of Object.entries(funds)) world.resources.add(type, amount);
    const zone = map.buildingZones.find(entry => entry.allowedBuildingTypes.includes('house'));
    assert.ok(zone.tiles.some(([x, y]) => game.place('house', { x, y }) === null));
    const [site] = world.state.buildings;
    assert.equal(game.drop(worker, site.tile, { kind: 'building', id: site.id }), null);
    runUntil(world, () => site.state === 'completed');
    const buildingSeconds = world.state.time.seconds;
    assert.equal(worker.skills.build - xp, 4);
    worker.needs.energy = 100;
    const hut = completedResearchHut(world, game);
    assert.equal(game.drop(worker, hut.tile, { kind: 'building', id: hut.id }), null);
    runUntil(world, () => worker.skills.research > xp);
    const knowledge = world.resources.get('knowledge');
    world.state.abilities.heal = true;
    world.state.story.seenEvents.first_illness = true;
    patient.needs.health = 22;
    patient.illness = { tutorialSafe: false, burden: 80, nextExposureAt: Infinity };
    assert.equal(game.drop(worker, patient.tile, { kind: 'villager', id: patient.id }), null);
    runUntil(world, () => worker.skills.heal > xp);
    return { buildingSeconds, knowledge, health: patient.needs.health, burden: patient.illness?.burden };
  });
  assert.ok(report[2].buildingSeconds < report[1].buildingSeconds && report[1].buildingSeconds < report[0].buildingSeconds);
  assert.deepEqual(report.map(result => result.knowledge), [3, 4, 5]);
  assert.ok(report[2].health > report[1].health && report[1].health > report[0].health);
  assert.ok(report[2].burden < report[1].burden && report[1].burden < report[0].burden);
  t.diagnostic(`House completion in simulation seconds: ${report.map(result => result.buildingSeconds.toFixed(1)).join('/')}`);
  t.diagnostic(`Patient Health after first treatment: ${report.map(result => result.health).join('/')}`);
});

test('saved hauls reserve the available supply and award XP once when delivered', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  world.state.villagers = world.state.villagers.slice(0, 2);
  const [a, b] = world.state.villagers;
  const bush = map.objects.find(object => object.type === 'berry_bush');
  const camp = map.objects.find(object => object.type === 'campfire_site');
  world.state.objects[bush.id].amount = 3;
  const ref = { kind: 'object', id: bush.id };
  assert.equal(game.drop(a, bush.tile, ref), null);
  assert.equal(game.drop(b, bush.tile, ref), null);
  runUntil(world, () => [a, b].every(villager => villager.work?.phase === 'deliver'));
  assert.deepEqual([a.work.haul, b.work.haul], [2, 1]);
  assert.equal((a.skills.gather ?? 0) + (b.skills.gather ?? 0), 0);
  assert.equal(world.state.objects[bush.id].amount, 3);

  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  const restored = startGameplay(loaded);
  const food = loaded.resources.get('food');
  const storage = { kind: 'object', id: camp.id };
  for (const villager of loaded.state.villagers) {
    assert.equal(restored.drop(villager, camp.tile, storage), null);
    assert.equal(villager.skills.gather, 1);
    assert.equal(villager.work, null);
  }
  assert.equal(loaded.resources.get('food'), food + 3);
  assert.equal(loaded.state.objects[bush.id].amount, 0);

  const legacy = JSON.parse(JSON.stringify(world.state));
  delete legacy.villagers[0].skillVersion;
  delete legacy.villagers[0].work.haul;
  legacy.villagers[0].skills = { gather: 5, fish: 2 };
  assert.ok(restoreVillage(loaded, { state: legacy }));
  const migrated = startGameplay(loaded);
  const previousRank = skillProgress(loaded.state.villagers[0], 'gathering');
  assert.equal(previousRank.rank.name, 'Adept');
  assert.equal(loaded.state.villagers[0].skills.fish, 2);
  assert.equal(migrated.drop(loaded.state.villagers[0], camp.tile, storage), null);
  assert.equal(skillProgress(loaded.state.villagers[0], 'gathering').xp, previousRank.xp);
});

test('work preferences survive saves, give manual commands precedence, and resume after resting', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [worker, idle] = world.state.villagers;
  world.state.villagers = [worker, idle];
  world.state.worldFlags.light_campfire = true;
  world.state.resources.food = 5;
  completedResearchHut(world, game);
  game.setWorkPreference(worker, 'research');
  game.setWorkPreference(idle, 'rest');
  runUntil(world, () => worker.work?.job === 'research');
  assert.equal(idle.work, null);
  const source = map.objects.find(object => object.type === 'berry_bush');
  assert.equal(game.drop(worker, source.tile, { kind: 'object', id: source.id }), null);
  assert.equal(worker.workPreference, 'research');
  worker.needs.energy = 33;
  runUntil(world, () => worker.resting);
  runUntil(world, () => worker.work?.phase === 'work');
  assert.equal(worker.work.job, 'gather');
  assert.ok(worker.needs.energy >= 76);
  game.stop(worker);
  for (let i = 0; i < 40; i++) updateWorld(world, 0.1);
  assert.equal(worker.work, null);

  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  startGameplay(loaded);
  assert.deepEqual(loaded.state.villagers.map(villager => villager.workPreference), ['research', 'rest']);
  runUntil(loaded, () => loaded.state.villagers[0].work?.job === 'research');
  assert.equal(loaded.state.villagers[1].work, null);
});

test('paused, cancelled and idle simulation grants no XP, while speeds agree at equal simulation time', () => {
  const simulate = speed => {
    const world = createWorld(assets);
    const game = startGameplay(world);
    const villager = world.state.villagers[0];
    world.state.villagers = [villager];
    world.state.worldFlags.light_campfire = true;
    const hut = completedResearchHut(world, game);
    const ref = { kind: 'building', id: hut.id };
    game.setWorkPreference(villager, 'rest');
    assert.equal(game.drop(villager, hut.tile, ref), null);
    world.state.time.paused = true;
    updateWorld(world, 10);
    assert.equal(villager.skills.research, undefined);
    world.state.time.paused = false;
    updateWorld(world, 0.5);
    const remaining = villager.work.remaining;
    game.holdStill(villager);
    updateWorld(world, 0.5);
    assert.equal(villager.work.remaining, remaining);
    game.releaseHold(villager);
    updateWorld(world, 0.1);
    assert.ok(villager.work.remaining < remaining);
    game.stop(villager);
    for (let i = 0; i < 40; i++) updateWorld(world, 0.25);
    assert.equal(villager.skills.research, undefined);

    game.setWorkPreference(villager, 'research');
    assert.equal(game.drop(villager, hut.tile, ref), null);
    world.state.time.speed = speed;
    for (let i = 0; i < 200; i++) updateWorld(world, 0.1 / speed);
    return { xp: villager.skills.research, knowledge: world.resources.get('knowledge') };
  };
  const normal = simulate(1);
  assert.ok(normal.xp > 0 && normal.xp < 18);
  assert.deepEqual(simulate(3), normal);
});

test('snake-shy villagers run away with a brief alert and fast walkers cross ground sooner', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  assert.ok(world.state.villagers.every(villager => villager.quirks.length >= 1 && villager.quirks.length <= 2));
  const [villager] = world.state.villagers;
  world.state.villagers = [villager];
  villager.quirks = ['snakeShy'];
  const origin = { ...villager.position };
  const snake = world.state.wildlife.find(animal => animal.assetId === 'wildlife_snake');
  snake.position = { x: origin.x + 6, y: origin.y };
  world.state.wildlife = [snake];
  updateWorld(world, 0.1);
  assert.equal(villager.activity, 'Running from a snake');
  assert.equal(villager.reaction.icon, 'warn');
  const end = tileToWorld(villager.route.at(-1), map.meta.tileSize);
  assert.ok(Math.hypot(end.x - snake.position.x, end.y - snake.position.y) > 24);
  world.state.wildlife = [];
  const speedSample = quirks => {
    assert.equal(game.drop(villager, map.villagerSpawns[0]), null);
    villager.quirks = quirks;
    assert.equal(game.move(villager, map.villagerSpawns[2]), null);
    updateWorld(world, 0.1);
    return Math.hypot(villager.position.x - origin.x, villager.position.y - origin.y);
  };
  assert.ok(speedSample(['fastWalker']) > speedSample(['curious']));
});

test('villagers walk to useful chores and deliver supplies without player input', () => {
  const world = createWorld(assets);
  startGameplay(world);
  updateWorld(world, 0.1);
  for (const job of ['gather', 'chop', 'mine']) {
    assert.ok(world.state.villagers.some(villager => villager.work?.job === job && villager.route.length));
  }
  runUntil(world, () => world.resources.get('wood') > 0 && world.resources.get('stone') > 0);
  assert.ok(world.state.villagers.every(villager => villager.preferredJob === null));
});

test('a villager rests after delivering and returns to the same job, then switches when the bush is empty', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [villager] = world.state.villagers;
  world.state.villagers = [villager];
  world.resources.remove('food', world.resources.get('food'));
  for (const object of map.objects) {
    if (object.type !== 'berry_bush' && describeInteraction(object, assets).type === 'gather') {
      world.state.objects[object.id].amount = 0;
    }
  }
  villager.needs.energy = 50;
  runUntil(world, () => villager.activity === 'Resting before gathering');
  assert.equal(villager.preferredJob, null);
  const { ref } = villager.routine;
  assert.equal(world.objects.get(ref.id).type, 'berry_bush');
  assert.ok(world.resources.get('food') > 0);
  assert.equal(villager.animation, 'sit');
  updateWorld(world, 0.5);
  assert.equal(villager.activity, 'Resting before gathering');
  runUntil(world, () => villager.activity === 'Returning to the berry bush');
  assert.equal(villager.work.ref.id, ref.id);
  assert.ok(villager.needs.energy >= 76);

  assert.equal(game.assign(villager, ref), null);
  villager.needs.energy = 43;
  runUntil(world, () => villager.activity === 'Resting before gathering');
  world.state.objects[ref.id].amount = 0;
  runUntil(world, () => villager.activity === 'Looking for ripe berries' && villager.work && villager.work.ref.id !== ref.id);
  assert.equal(world.objects.get(villager.work.ref.id).type, 'berry_bush');
  assert.equal(villager.preferredJob.ref.id, villager.work.ref.id);
});

test('villager faces follow their activity and reactions even with a surprised face in an older save', () => {
  const villager = createWorld(assets).state.villagers[0];
  villager.appearance = { ...villager.appearance, seed: 0, expression: 'surprised' };
  assert.equal(villagerPortraitExpression(villager), 'neutral');
  assert.equal(villagerExpression(villager, 0), 'happy');
  assert.equal(villagerExpression(villager, 4), 'neutral');
  assert.equal(villagerBlink(villager, 4.1), true);
  assert.equal(villagerBlink(villager, 4.3), false);

  villager.work = { phase: 'work' };
  assert.equal(villagerExpression(villager, 4), 'focused');
  villager.reaction = { icon: 'question', until: 5 };
  assert.equal(villagerExpression(villager, 4), 'confused');
  assert.equal(villagerExpression(villager, 5), 'focused');
  villager.reaction = { icon: 'warn', until: 6 };
  assert.equal(villagerExpression(villager, 5), 'worried');
  villager.illness = {};
  assert.equal(villagerExpression(villager, 6), 'sad');
  delete villager.illness;
  villager.animation = 'sleep';
  assert.equal(villagerExpression(villager, 6), 'tired');

  const face = (expression, animation = 'idle', frame = 0, blinking = false) =>
    assets.villager.svg({ config: { ...villager.appearance, expression, blinking }, animation, frame })
      .match(/<g class="layer-face">(.*?)<\/g>/)[1];
  const expressions = ['neutral', 'happy', 'sad', 'surprised', 'focused', 'worried', 'tired', 'confused'];
  assert.equal(new Set(expressions.map(expression => face(expression))).size, expressions.length);
  assert.notEqual(face('neutral', 'idle', 0, true), face('neutral'));
  assert.ok(face('neutral', 'pickup').includes('#8e3b3b'));
  assert.ok(face('neutral', 'collectLift').includes('#8e3b3b'));
  assert.ok(!face('neutral', 'collectLift', 3).includes('#8e3b3b'));
});

test('idle villagers face each other and take turns talking until a player redirects one of them', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [a, b] = world.state.villagers;
  world.state.villagers = [a, b];
  for (const key of ['food', 'wood', 'stone', 'knowledge']) world.resources.add(key, 100);
  const adjacent = [{ x: a.tile.x + 1, y: a.tile.y }, { x: a.tile.x - 1, y: a.tile.y }]
    .find(tile => walkable(world.collision, tile));
  assert.ok(adjacent);
  assert.equal(game.drop(b, adjacent), null);
  b.retryAt = 60;
  a.leisureAt = 0;
  a.needs.energy = b.needs.energy = 70;
  runUntil(world, () => a.conversation?.partnerId === b.id, 12);
  const energyAtStart = [a.needs.energy, b.needs.energy];
  assert.equal(b.conversation.partnerId, a.id);
  assert.equal(a.activity, `Talking with ${b.name}`);
  assert.equal(b.activity, `Talking with ${a.name}`);
  assert.deepEqual([a.direction, b.direction], adjacent.x > a.tile.x ? ['right', 'left'] : ['left', 'right']);
  assert.deepEqual([a.animation, b.animation], ['talk', 'idle']);
  runUntil(world, () => b.animation === 'talk', 1);
  assert.equal(a.animation, 'idle');
  assert.ok(a.needs.energy > energyAtStart[0] && b.needs.energy > energyAtStart[1]);
  assert.equal(game.move(a, a.tile), null);
  assert.equal(a.conversation, null);
  assert.equal(b.conversation, null);
  assert.equal(b.animation, 'idle');
  updateWorld(world, 2);
  assert.equal(a.conversation, null);
  assert.equal(b.conversation, null);
});

test('the island journal progression can unlock and complete every landmark', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [luna, kai] = world.state.villagers;
  function complete(id) {
    const puzzle = map.puzzleLocations.find(entry => entry.puzzleId === id);
    assert.equal(game.assign(luna, { kind: 'object', id: puzzle.objectId }), null, id);
    runUntil(world, () => world.state.worldFlags[id]);
  }
  assert.match(game.assign(luna, { kind: 'object', id: 'campfire_site_001' }), /Wood/);
  world.resources.add('wood', 120);
  world.resources.add('stone', 100);
  world.resources.add('food', 100);
  complete('light_campfire');
  const hut = completedResearchHut(world, game);
  assert.equal(game.assign(kai, { kind: 'building', id: hut.id }), null);
  runUntil(world, () => world.resources.get('knowledge') >= 2);
  const spring = map.objects.find(object => object.type === 'spring');
  assert.equal(game.inspectDrop(luna, spring.tile, { kind: 'object', id: spring.id }).label, 'Restore Spring');
  complete('unblock_spring');
  assert.equal(world.state.objects[spring.id].art, 'spring_clear');
  assert.ok(world.state.crops.length);
  world.resources.add('knowledge', 1200);
  assert.equal(game.research('farm'), null);
  const crop = world.state.crops[0];
  assert.match(game.assign(world.state.villagers[2], { kind: 'crop', id: crop.id }), /Restore the garden/);
  complete('restore_garden');
  assert.equal(game.assign(world.state.villagers[2], { kind: 'crop', id: crop.id }), null);
  runUntil(world, () => crop.stage === 3);
  runUntil(world, () => crop.stage === 0);
  assert.equal(game.research('fish'), null);
  const angler = world.state.villagers[4];
  const spot = map.fishingSpots.find(entry => !entry.requires.includes('bridge_repaired')
    && !entry.requires.includes('fishing_level_2')
    && findRoute(world.collision, angler.tile, [entry.standPosition]));
  assert.equal(game.assign(angler, { kind: 'object', id: spot.id }), null);
  runUntil(world, () => angler.activity === 'Carrying supplies');
  const food = world.resources.get('food');
  runUntil(world, () => world.resources.get('food') > food);
  game.stop(angler);
  assert.equal(game.research('advanced_construction'), null);
  complete('repair_bridge');
  assert.ok(map.bridge.footprint.every(tile => walkable(world.collision, tile)));
  complete('light_cave');
  assert.equal(game.research('ancient_knowledge'), null);
  complete('open_waterfall_passage');
  assert.equal(game.research('construction', 3), null);
  assert.equal(game.research('spirituality', 3), null);
  complete('restore_monument');
  assert.equal(world.state.achievements.island_restored, true);
});

test('older islands keep spring progress and bring affected villagers to the new bank', () => {
  const world = createWorld(assets);
  const spring = map.objects.find(object => object.type === 'spring');
  const approach = findRoute(map.collisionGrid, map.villagerSpawns[0], spring.interactionPoints);
  assert.ok(approach?.path.length <= 35);
  const splash = assets.effects.find(effect => effect.id === 'spring_outlet' && effect.requiresFlag === spring.puzzleId);
  const outlet = worldToTile({ x: splash.x + 8, y: splash.y + 8 }, map.meta.tileSize);
  assert.equal(map.waterBodyGrid[outlet.y][outlet.x], 'lake_001');
  for (let y = spring.tile.y - spring.footprint.height + 1; y <= spring.tile.y; y++) {
    for (let x = spring.tile.x; x < spring.tile.x + spring.footprint.width; x++) {
      assert.notEqual(map.regionGrid[y][x], 'path');
      assert.equal(map.buildableGrid[y][x], 0);
      assert.equal(map.farmableGrid[y][x], 0);
    }
  }
  const legacy = structuredClone(world.state);
  legacy.world.springLayout = 3;
  const [nearSpring, worker] = legacy.villagers;
  nearSpring.tile = { ...spring.tile };
  nearSpring.position = tileToWorld(nearSpring.tile, map.meta.tileSize);
  worker.tile = { x: 30, y: 49 };
  worker.position = tileToWorld(worker.tile, map.meta.tileSize);
  worker.work = { ref: { kind: 'object', id: spring.id }, job: 'build', phase: 'work', remaining: 1 };
  assert.ok(restoreVillage(world, { state: structuredClone(legacy) }));
  const game = startGameplay(world);
  const [moved, reassigned] = world.state.villagers;
  assert.ok(walkable(world.collision, moved.tile));
  assert.equal(reassigned.work.phase, 'approach');
  assert.ok(spring.interactionPoints.some(({ x, y }) => reassigned.route.at(-1).x === x && reassigned.route.at(-1).y === y));
  assert.equal(game.inspectDrop(moved, spring.tile, { kind: 'object', id: spring.id }).label, undefined);

  legacy.worldFlags.unblock_spring = true;
  delete legacy.world.springLayout;
  legacy.objects[spring.id] = { state: 'clear', art: 't_w_shallow', amount: null };
  legacy.crops = [{ id: 'crop_0', tile: { x: 32, y: 38 }, cropType: 'carrot', stage: 3 }];
  assert.ok(restoreVillage(world, { state: structuredClone(legacy) }));
  startGameplay(world);
  assert.equal(world.state.objects[spring.id].art, 'spring_clear');
  assert.deepEqual(world.state.crops, legacy.crops.map(crop => ({ ...crop, plannedCrop: crop.cropType })));
});

test('building, families, healing, collectible discovery, and local saves work together', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  world.state.worldFlags.light_campfire = true;
  const [luna, kai] = world.state.villagers;
  world.resources.add('wood', 80);
  world.resources.add('stone', 50);
  world.resources.add('food', 60);
  world.resources.add('knowledge', technologyCost('medicine', 2));
  const zone = map.buildingZones.find(entry => entry.allowedBuildingTypes.includes('family_house'));
  assert.ok(zone.tiles.some(([x, y]) => game.place('family_house', { x, y }) === null));
  const site = world.state.buildings[0];
  assert.equal(game.assign(luna, { kind: 'building', id: site.id }), null);
  runUntil(world, () => site.state === 'completed');
  assert.equal(world.state.world.populationCapacity, 7);
  world.resources.add('wood', 24);
  world.resources.add('stone', 12);
  buildForEconomy(world, game, 'collection_hut');
  const partner = { kind: 'villager', id: kai.id };
  luna.relationships.bonds = { [kai.id]: { points: 3, after: 0 } };
  assert.equal(game.drop(luna, kai.tile, partner), null);
  runUntil(world, () => luna.relationships.partner === kai.id);
  world.resources.add('food', 180);
  assert.equal(game.drop(luna, kai.tile, partner), null);
  runUntil(world, () => luna.pregnancy);
  assert.equal(world.state.villagers.length, 5);
  world.state.time.seconds = luna.pregnancy.dueAt - 0.1;
  runUntil(world, () => world.state.villagers.length === 6);
  assert.equal(world.state.villagers.at(-1).lifeStage, 'baby');
  kai.needs.health = 50;
  const mira = world.state.villagers[2];
  assert.equal(game.research('heal'), null);
  assert.equal(game.assign(mira, { kind: 'villager', id: kai.id }), null);
  runUntil(world, () => kai.needs.health === 100);
  const find = world.state.activeCollectibles[0];
  assert.ok(find);
  assert.equal(game.assign(mira, { kind: 'collectible', id: find.id }), null);
  runUntil(world, () => world.state.collectionProgress[find.assetId].discovered);
  const memory = new Map();
  const storage = { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) };
  assert.equal(saveVillage(world, storage, 1000), true);
  const loaded = createWorld(assets);
  assert.equal(restoreVillage(loaded, readVillage(storage)), true);
  startGameplay(loaded);
  assert.equal(loaded.state.villagers.length, 6);
  assert.equal(loaded.resources.get('food'), world.resources.get('food'));
  assert.deepEqual(loaded.state.time, world.state.time);
});

test('food forecast matches real early consumption and a dedicated gatherer prevents the founder shortage', t => {
  function run(assignFood) {
    const world = createWorld(assets);
    const game = startGameplay(world);
    const [a, b] = world.state.villagers;
    world.state.villagers = [a, b];
    const expected = foodSecurity(world.state);
    assert.equal(expected.daily, 32.64);
    assert.equal(expected.reserve, 28 / expected.daily);
    const bush = map.objects.find(object => object.type === 'berry_bush' && object.interactionPoints.length);
    const initialBerries = world.state.objects[bush.id].amount;
    assert.equal(initialBerries, survival.berryCapacity);
    world.state.worldFlags.light_campfire = true;
    for (const worker of [a, b]) {
      const hut = completedResearchHut(world, game);
      game.setWorkPreference(worker, 'research');
      assert.equal(game.drop(worker, hut.tile, { kind: 'building', id: hut.id }), null);
    }
    if (assignFood) {
      game.setWorkPreference(a, 'gathering');
      assert.equal(game.drop(a, bush.interactionPoints[0], { kind: 'object', id: bush.id }), null);
    }
    for (let i = 0; i < CLOCK_CONFIG.dayLengthSeconds * 2; i++) updateWorld(world, 0.5);
    return { food: world.resources.get('food'), hunger: b.needs.hunger, health: b.needs.health, xp: a.skills.gather ?? 0 };
  }
  const managed = run(true);
  const neglected = run(false);
  t.diagnostic(`After one day, dedicated worker vs two researchers: ${JSON.stringify([managed, neglected])}`);
  assert.ok(managed.food > 0 && managed.hunger >= 55 && managed.health === 100 && managed.xp > 0);
  assert.equal(neglected.food, 0);
  assert.ok(neglected.hunger < managed.hunger);
});

test('fishing adds a reliable bonus and crops grow before paying a larger harvest', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const worker = world.state.villagers[0];
  world.state.villagers = [worker];
  world.state.abilities.hunt = world.state.abilities.fish = world.state.abilities.farm = true;
  game.setWorkPreference(worker, 'rest');
  const fish = map.fishingSpots.find(spot => !spot.requires?.includes('bridge_repaired') && !spot.requires?.includes('fishing_level_2'));
  const fishRef = { kind: 'object', id: fish.id };
  assert.equal(game.drop(worker, fish.standPosition, fishRef), null);
  runUntil(world, () => worker.work?.phase === 'deliver');
  assert.equal(worker.work.haul, 2 + economy.fishing.lake_001.bonus);
  runUntil(world, () => !worker.work);
  assert.equal(worker.skills.fish, 1);
  const crop = { id: 'test_crop', tile: { ...worker.tile }, cropType: map.farmingZones[0].cropTypes[0], stage: 0 };
  world.state.worldFlags.restore_garden = true;
  world.state.crops = [crop];
  const cropRef = { kind: 'crop', id: crop.id };
  assert.equal(game.drop(worker, crop.tile, cropRef), null);
  runUntil(world, () => crop.stage === 1);
  assert.match(game.assign(worker, cropRef), /growing/);
  for (let stage = 2; stage <= 3; stage++) {
    runUntil(world, () => world.state.time.seconds >= crop.growthAt);
    assert.equal(game.drop(worker, crop.tile, cropRef), null);
    runUntil(world, () => crop.stage === stage);
  }
  assert.equal(game.drop(worker, crop.tile, cropRef), null);
  runUntil(world, () => worker.work?.phase === 'deliver');
  assert.equal(worker.work.haul, 2 + economy.crops[crop.cropType].yield);
  runUntil(world, () => !worker.work);
  assert.equal(crop.stage, 0);
  assert.equal(worker.skills.farm, 1);
});

function economyFixture() {
  const world = createWorld(assets);
  const game = startGameplay(world);
  world.state.abilities.hunt = world.state.abilities.fish = world.state.abilities.farm = true;
  Object.assign(world.state.worldFlags, { light_campfire: true, unblock_spring: true, restore_garden: true, repair_bridge: true });
  world.state.crops = createFarmPlots(map);
  for (const [key, value] of Object.entries({ wood: 200, stone: 100, food: 35, knowledge: 120 })) world.resources.add(key, value);
  for (const worker of world.state.villagers) game.setWorkPreference(worker, 'rest');
  game.refreshCollision();
  return { world, game };
}

function buildForEconomy(world, game, type, around = { x: 25, y: 40 }) {
  const branch = { crafting_hut: 'construction', school: 'science', healing_hut: 'medicine' }[type];
  if (branch && world.state.technology.levels[branch] === 1) {
    assert.equal(game.research(branch, 2), null);
  }
  const tiles = Array.from({ length: map.meta.width * map.meta.height }, (_, index) =>
    ({ x: index % map.meta.width, y: Math.floor(index / map.meta.width) }));
  const distance = tile => Math.abs(tile.x - around.x) + Math.abs(tile.y - around.y);
  tiles.sort((a, b) => distance(a) - distance(b));
  assert.ok(tiles.some(tile => game.place(type, tile) === null), type + ' has a valid site');
  const site = world.state.buildings.at(-1);
  const worker = world.state.villagers[0];
  const points = buildingPoints(world, site);
  assert.ok(points.some(point => findRoute(world.collision, worker.tile, [point])), type + ' has reachable access');
  worker.needs.energy = 100;
  assert.equal(game.drop(worker, site.tile, { kind: 'building', id: site.id }), null);
  for (let phase = 1; phase <= 4; phase++) runUntil(world, () => site.progress === phase, 30);
  assert.equal(site.state, 'completed');
  return site;
}

test('buildings use normal placement, materials, construction, and slot restoration', t => {
  for (const [type, costs] of Object.entries(construction)) {
    const { world, game } = economyFixture();
    const definition = assets.buildings.find(item => item.type === type);
    if (type === 'farm_building' || type === 'fishing_dock') {
      const key = type === 'farm_building' ? 'farm' : 'fish';
      world.state.abilities[key] = false;
      assert.match(game.place(type, { x: 24, y: 40 }), /Unlock .* first/);
      world.state.abilities[key] = true;
    }
    const bad = previewPlacement(world, definition, { x: -2, y: -2 });
    assert.equal(bad.allowed, false);
    assert.ok(bad.reason && bad.tiles.some(tile => tile.blocked));
    const before = { ...world.state.resources };
    const capacity = world.state.world.populationCapacity;
    const site = buildForEconomy(world, game, type);
    for (const [resource, cost] of Object.entries(costs)) assert.equal(world.resources.get(resource), before[resource] - cost);
    if (type === 'house' || type === 'family_house') assert.equal(world.state.world.populationCapacity, capacity + (type === 'house' ? 3 : 2));
    if (type === 'fishing_dock') {
      assert.ok(buildingPoints(world, site).some(point => walkable(world.collision, point)
        && map.waterBodyGrid[point.waterTarget.y]?.[point.waterTarget.x] === 'ocean_001'));
    }
    const saved = JSON.parse(JSON.stringify(world.state));
    const loaded = createWorld(assets);
    assert.ok(restoreVillage(loaded, { state: saved }));
    startGameplay(loaded);
    assert.deepEqual(loaded.state.buildings, [site]);
    assert.equal(loaded.resources.get('stone'), before.stone - costs.stone);
    t.diagnostic(type + ' completed at ' + JSON.stringify(site.tile));
  }
});

test('only completed storage raises the separate stockpile limits and capacity survives reload', () => {
  const { world, game } = economyFixture();
  const { resources } = world;
  const capacities = manager => ['food', 'wood', 'stone', 'knowledge'].map(key => manager.limit(key));
  assert.deepEqual(capacities(resources), [120, 80, 60, Infinity]);
  const first = buildForEconomy(world, game, 'food_storage');
  assert.deepEqual(capacities(resources), [320, 80, 60, Infinity]);
  const second = buildForEconomy(world, game, 'food_storage');
  const shed = buildForEconomy(world, game, 'supply_storage');
  const production = assets.registry.get('building:supply_storage_completed').metadata.production;
  const woodMax = 80 + production.woodCapacity;
  const stoneMax = 60 + production.stoneCapacity;
  assert.deepEqual(capacities(resources), [520, woodMax, stoneMax, Infinity]);
  assert.equal(resources.add('food', 900), 520);
  assert.equal(resources.add('wood', 900), woodMax);
  assert.equal(resources.add('stone', 900), stoneMax);
  assert.ok(resources.add('knowledge', 1000) >= 1000);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: structuredClone(world.state) }));
  assert.deepEqual(capacities(loaded.resources), [520, woodMax, stoneMax, Infinity]);
  const restored = startGameplay(loaded);
  assert.equal(restored.destroyBuilding(first.id), null);
  assert.deepEqual(capacities(loaded.resources), [320, woodMax, stoneMax, Infinity]);
  assert.equal(loaded.resources.add('food', 1), 520);
  loaded.resources.remove('food', 201);
  assert.equal(loaded.resources.add('food', 10), 320);
  assert.ok(loaded.state.buildings.some(site => site.id === second.id));
  assert.equal(restored.destroyBuilding(shed.id), null);
  assert.deepEqual(capacities(loaded.resources), [320, 80, 60, Infinity]);
  assert.equal(loaded.resources.get('wood'), woodMax);
  assert.equal(loaded.resources.get('stone'), stoneMax);
});

test('a delivery waits with its original haul at a full stockpile and credits it once after space opens', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [worker, ...others] = world.state.villagers;
  for (const villager of [worker, ...others]) game.setWorkPreference(villager, 'rest');
  const tree = map.objects.find(object => object.type === 'tree' && findRoute(world.collision, worker.tile, object.interactionPoints));
  const camp = map.objects.find(object => object.type === 'campfire_site');
  const ref = { kind: 'object', id: tree.id };
  assert.equal(game.drop(worker, tree.tile, ref), null);
  runUntil(world, () => worker.work?.phase === 'deliver');
  const haul = worker.work.haul;
  const remaining = world.state.objects[tree.id].amount;
  const cap = world.resources.limit('wood');
  world.resources.add('wood', cap);
  game.pickUp(worker);
  assert.equal(game.drop(worker, camp.tile, { kind: 'object', id: camp.id }), null);
  assert.equal(worker.work.haul, haul);
  assert.match(worker.activity, /Waiting for wood storage/);
  assert.equal(world.state.objects[tree.id].amount, remaining);
  assert.equal(worker.skills.chop, undefined);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: structuredClone(world.state) }));
  const restored = startGameplay(loaded);
  const member = loaded.state.villagers[0];
  updateWorld(loaded, 0.5);
  assert.equal(member.work.haul, haul);
  loaded.resources.remove('wood', haul);
  runUntil(loaded, () => !member.work);
  updateWorld(loaded, 0.5);
  assert.equal(loaded.resources.get('wood'), cap);
  assert.equal(loaded.state.objects[tree.id].amount, remaining - haul);
  assert.equal(member.skills.chop, 1);
  assert.match(restored.assign(member, ref), /Wood storage is full/);
});

test('ordinary buildings fit multiple regions and protect landmark and crop access', () => {
  const { world } = economyFixture();
  const house = assets.buildings.find(item => item.type === 'house');
  const reported = new Set();
  for (let y = 0; y < map.meta.height; y++) for (let x = 0; x < map.meta.width; x++) {
    const region = map.regionGrid[y][x];
    if (['village', 'forest', 'meadow'].includes(region) && !reported.has(region)
      && previewPlacement(world, house, { x, y }).allowed) reported.add(region);
  }
  assert.deepEqual([...reported].sort(), ['forest', 'meadow', 'village']);
  assert.match(previewPlacement(world, house, world.state.crops[0].tile).reason, /farmland/);
  assert.match(previewPlacement(world, house, map.bridge.footprint[0]).reason, /paths|landmark/);
});

test('school limits real lessons and collections reward unique discoveries once across saves', () => {
  const { world, game } = economyFixture();
  const [teacher, learner] = world.state.villagers;
  const school = buildForEconomy(world, game, 'school');
  teacher.skills.gather = 54;
  teacher.needs.energy = 100;
  assert.equal(game.startService('school', school.id, teacher.id, learner.id, 'gathering'), null);
  runUntil(world, () => teacher.work?.phase === 'work');
  updateWorld(world, 2);
  game.stop(teacher);
  updateWorld(world, 0.5);
  assert.equal(learner.skills.gather, undefined);
  assert.equal(game.startService('school', school.id, teacher.id, learner.id, 'gathering'), null);
  runUntil(world, () => teacher.work?.phase === 'work');
  const inSession = createWorld(assets);
  assert.ok(restoreVillage(inSession, { state: JSON.parse(JSON.stringify(world.state)) }));
  startGameplay(inSession);
  assert.equal(inSession.state.villagers[0].work.remaining, teacher.work.remaining);
  runUntil(inSession, () => inSession.state.villagers[1].skills.gather === 1);
  updateWorld(inSession, 1);
  assert.equal(inSession.state.villagers[1].skills.gather, 1);
  runUntil(world, () => learner.skills.gather === 1);
  assert.match(game.startService('school', school.id, teacher.id, learner.id, 'gathering'), /break/);

  const shells = assets.collectibles.filter(item => item.category === 'seashell');
  for (const shell of shells.slice(0, -1)) world.state.collectionProgress[shell.id].discovered = true;
  const collection = buildForEconomy(world, game, 'collection_hut');
  const knowledge = world.resources.get('knowledge');
  assert.ok(collection.state === 'completed');
  const last = shells.at(-1);
  function collectLast() {
    const find = { id: 'last_shell', assetId: last.id, tile: teacher.tile, position: teacher.position };
    world.state.activeCollectibles.push(find);
    assert.equal(game.drop(teacher, teacher.tile, { kind: 'collectible', id: find.id }), null);
    runUntil(world, () => !world.state.activeCollectibles.includes(find));
  }
  collectLast();
  assert.equal(world.resources.get('knowledge'), knowledge + economy.collectionReward);
  collectLast();
  assert.equal(world.resources.get('knowledge'), knowledge + economy.collectionReward);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  const restored = startGameplay(loaded);
  assert.ok(restored.collectionMilestones().find(item => item.category === 'seashell').claimed);
  assert.equal(loaded.resources.get('knowledge'), knowledge + economy.collectionReward);
});

test('working farms and better hauling locations raise delivered output', t => {
  function farm(withFarm) {
    const { world, game } = economyFixture();
    const [farmer] = world.state.villagers;
    const central = world.state.crops[2];
    buildForEconomy(world, game, withFarm ? 'farm_building' : 'food_storage', central.tile);
    // Keep the same drop-off geometry in both runs.
    if (!withFarm) {
      world.state.buildings[0].type = 'farm_building';
      world.state.buildings[0].state = 'p75';
      game.refreshCollision();
    }
    world.state.abilities.fish = false;
    for (const plot of world.state.crops) assert.equal(game.configureCrop(plot.id, 'carrot'), true);
    assert.equal(world.state.crops.length, 6);
    farmer.needs.energy = 100;
    game.setWorkPreference(farmer, 'gathering');
    game.setDiagnostics(true);
    assert.equal(game.drop(farmer, central.tile, { kind: 'crop', id: central.id }), null);
    for (let i = 0; i < 720; i++) updateWorld(world, 0.4);
    const report = game.diagnosticsFor(farmer.id);
    return { food: report['Delivered · food'], meals: report['Food consumed'],
      work: report['Seconds working · farm'], travel: report['Seconds traveling'], rest: report['Seconds resting'], trips: report['Delivery trips'] };
  }
  function delivery(near) {
    const { world, game } = economyFixture();
    const bush = map.objects.find(item => item.type === 'berry_bush');
    const depot = buildForEconomy(world, game, 'food_storage', near ? bush.tile : { x: 37, y: 47 });
    const worker = world.state.villagers[0];
    worker.needs.energy = 100;
    assert.equal(game.drop(worker, bush.tile, { kind: 'object', id: bush.id }), null);
    runUntil(world, () => worker.work?.phase === 'deliver');
    const distance = worker.route.length;
    runUntil(world, () => !worker.work);
    return { distance, depot: depot.tile };
  }
  const standard = farm(false), supported = farm(true);
  assert.ok(supported.food > standard.food || supported.work < standard.work, JSON.stringify({ standard, supported }));
  const near = delivery(true), far = delivery(false);
  assert.ok(near.distance < far.distance, JSON.stringify({ near, far }));
  t.diagnostic('Farm output over 1 island day ' + JSON.stringify({ standard, supported }));
  t.diagnostic('Haul routes ' + JSON.stringify({ near, far }));
});

test('fishing location and dock support change real work and delivery', t => {
  const firstSpot = body => map.fishingSpots.find(item =>
    map.waterBodyGrid[item.waterTarget.y][item.waterTarget.x] === body
    && !item.requires?.includes('fishing_level_2'));
  function fish(body, dock = false) {
    const { world, game } = economyFixture();
    const spot = firstSpot(body);
    assert.ok(spot);
    const worker = world.state.villagers[0];
    const pier = dock && buildForEconomy(world, game, 'fishing_dock', spot.standPosition);
    worker.needs.energy = 100;
    game.setWorkPreference(worker, 'gathering');
    game.setDiagnostics(true);
    const start = world.state.time.seconds;
    assert.equal(game.drop(worker, spot.standPosition, { kind: 'object', id: spot.id }), null);
    const cycle = worker.work.duration;
    runUntil(world, () => worker.work?.phase === 'deliver');
    const haul = worker.work.haul;
    const route = worker.route.length;
    runUntil(world, () => !worker.work);
    const first = game.diagnosticsFor(worker.id)['Delivered · food'];
    while (world.state.time.seconds < start + CLOCK_CONFIG.dayLengthSeconds) updateWorld(world, 0.4);
    const food = game.diagnosticsFor(worker.id)['Delivered · food'];
    if (pier) {
      assert.equal(game.drop(worker, pier.tile, { kind: 'building', id: pier.id }), null);
      runUntil(world, () => worker.work?.phase === 'deliver');
      assert.ok(worker.work.haul > 0);
    }
    return { cycle, haul, route, first, food };
  }
  const pond = fish('lake_001'), river = fish('river_001'), coast = fish('ocean_001'), dock = fish('ocean_001', true);
  assert.ok(pond.haul < river.haul && river.haul < coast.haul);
  assert.equal(dock.cycle, coast.cycle * economy.dockTime);
  assert.equal(dock.first, coast.first);
  assert.ok(dock.food >= coast.food, JSON.stringify({ pond, river, coast, dock }));
  t.diagnostic('Equal-rank fishing over one day ' + JSON.stringify({ pond, river, coast, dock }));
});

test('workshops reduce real building time and housing improves local rest', t => {
  function buildHouse(workshop) {
    const { world, game } = economyFixture();
    if (workshop) buildForEconomy(world, game, 'crafting_hut', { x: 29, y: 39 });
    const begin = world.state.time.seconds;
    const home = buildForEconomy(world, game, 'house');
    const seconds = world.state.time.seconds - begin;
    const worker = world.state.villagers[0];
    worker.needs.energy = 50;
    assert.equal(game.drop(worker, home.tile, { kind: 'building', id: home.id }), null);
    updateWorld(world, 0.5);
    assert.equal(worker.needs.energy, 50 + 0.5 * economy.homeRecovery);
    return seconds;
  }
  const ordinary = buildHouse(false), supported = buildHouse(true);
  assert.ok(supported < ordinary, JSON.stringify({ ordinary, supported }));
  t.diagnostic('House construction seconds ' + JSON.stringify({ ordinary, supported }));
});

test('shared resources and progression remain viable with a specialized village and finite stone', t => {
  const { world, game } = economyFixture();
  world.state.worldFlags.repair_bridge = false;
  game.refreshCollision();
  const [forager, lumberjack, miner, child, researcher] = world.state.villagers;
  const assign = (worker, source, pref, kind = 'object') => {
    game.setWorkPreference(worker, pref);
    assert.equal(game.drop(worker, source.tile, { kind, id: source.id }), null);
  };
  const bush = map.objects.find(object => object.type === 'berry_bush');
  const tree = map.objects.find(object => object.type === 'tree'
    && findRoute(world.collision, lumberjack.tile, object.interactionPoints));
  const stone = map.objects.find(object => object.resource?.type === 'stone'
    && findRoute(world.collision, miner.tile, object.interactionPoints));
  const hut = completedResearchHut(world, game);
  world.resources.remove('knowledge', world.resources.get('knowledge'));
  game.setDiagnostics(true);
  assign(forager, bush, 'gathering');
  const otherBush = map.objects.find(object => object.type === 'berry_bush' && object.id !== bush.id
    && findRoute(world.collision, child.tile, object.interactionPoints));
  assign(child, otherBush, 'gathering');
  assign(lumberjack, tree, 'gathering');
  assign(miner, stone, 'gathering');
  assign(researcher, hut, 'research', 'building');
  let firstUnlock;
  for (let step = 0; step < 720; step++) {
    updateWorld(world, 0.4);
    if (firstUnlock === undefined && world.resources.get('knowledge') >= technologyCost('medicine', 2)) {
      assert.equal(game.research('heal'), null);
      firstUnlock = world.state.time.seconds;
    }
  }
  const measured = world.state.villagers.map(worker => game.diagnosticsFor(worker.id));
  assert.ok(measured[0]['Delivered · food'] > 0 && measured[1]['Delivered · wood'] > 0 && measured[2]['Delivered · stone'] > 0);
  assert.ok(firstUnlock > 0 && measured[4]['Knowledge produced'] >= technologyCost('medicine', 2));
  assert.equal(world.state.villagers.length, 5);
  assert.ok(child.needs.hunger > 50);
  const meals = measured.reduce((sum, worker) => sum + (worker['Food consumed'] || 0), 0);
  const food = measured[0]['Delivered · food'] + measured[3]['Delivered · food'];
  assert.ok(food >= meals, JSON.stringify({ food, meals }));
  t.diagnostic(JSON.stringify({
    food, wood: measured[1]['Delivered · wood'], stone: measured[2]['Delivered · stone'],
    knowledge: measured[4]['Knowledge produced'], meals,
    firstUnlock: Number(firstUnlock.toFixed(1)),
  }));
  for (const source of map.objects.filter(object => object.resource?.type === 'stone')) world.state.objects[source.id].amount = 0;
  world.resources.remove('stone', world.resources.get('stone') - 20);
  const house = assets.buildings.find(item => item.type === 'house');
  const tile = map.buildingZones.filter(zone => zone.allowedBuildingTypes.includes('house')).flatMap(zone => zone.tiles)
    .map(([x, y]) => ({ x, y })).find(candidate => {
      const preview = previewPlacement(world, house, candidate);
      return preview.allowed && !preview.tiles.some(point => world.state.villagers.some(member =>
        point.x === member.tile.x && point.y === member.tile.y));
    });
  assert.ok(tile);
  assert.equal(previewPlacement(world, house, tile).allowed, true);
  assert.match(game.place('house', tile), /Keep enough Stone/);
  assert.equal(world.resources.get('stone'), 20);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  startGameplay(loaded);
  const remaining = map.objects.filter(object => object.resource?.type === 'stone')
    .reduce((sum, source) => sum + loaded.state.objects[source.id].amount, 0);
  assert.equal(remaining, 0);
  const depleted = JSON.parse(JSON.stringify(world.state));
  depleted.resources.stone = 0;
  const recoverable = createWorld(assets);
  assert.ok(restoreVillage(recoverable, { state: depleted }));
  startGameplay(recoverable);
  const quarry = map.objects.find(source => source.resource?.type === 'stone' && recoverable.state.objects[source.id].amount > 0);
  assert.ok(quarry && findRoute(recoverable.collision, map.villagerSpawns[0], quarry.interactionPoints));
  assert.equal(recoverable.state.objects[quarry.id].amount, 20);
});

test('the Research Hut produces Tech Points and a saved crop plan persists', () => {
  const { world, game } = economyFixture();
  const worker = world.state.villagers[0];
  const hut = buildForEconomy(world, game, 'research_hut');
  const camp = map.objects.find(object => object.type === 'campfire_site');
  worker.quirks = [];
  function firstCycle(ref, tile) {
    worker.needs.energy = 100;
    const knowledge = world.resources.get('knowledge');
    assert.equal(game.drop(worker, tile, ref), null);
    runUntil(world, () => world.resources.get('knowledge') > knowledge);
    return world.resources.get('knowledge') - knowledge;
  }
  assert.match(game.assign(worker, { kind: 'object', id: camp.id }), /Research Hut/);
  assert.equal(firstCycle({ kind: 'building', id: hut.id }, hut.tile), 3);
  const [plot] = world.state.crops;
  game.configureCrop(plot.id, 'potato');
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  startGameplay(loaded);
  assert.equal(loaded.state.crops[0].plannedCrop, 'potato');
  assert.equal(loaded.state.crops[0].cropType, plot.cropType);
});

test('treatment requires a completed cycle, interruption is safe, and a Healing Hut measurably relieves critical illness', () => {
  function outcome(withHut) {
    const world = createWorld(assets);
    const game = startGameplay(world);
    const [healer, patient] = world.state.villagers;
    world.state.villagers = [healer, patient];
    world.state.abilities.heal = world.state.story.firstCureDone = true;
    game.setWorkPreference(healer, 'rest');
    game.setWorkPreference(patient, 'rest');
    const site = { id: 'test_hut', type: 'healing_hut', state: 'completed', progress: 4, tile: { x: 24, y: 38 } };
    const stations = buildingPoints(world, site);
    if (withHut) world.state.buildings.push(site);
    for (const [member, index] of [[healer, 0], [patient, 1]]) {
      member.tile = stations[index];
      member.position = tileToWorld(member.tile, map.meta.tileSize);
      game.holdStill(member, 30);
    }
    patient.needs.health = 60;
    patient.illness = { burden: 80, nextExposureAt: Infinity };
    assert.equal(illnessSeverity(patient), 'critical');
    const ref = { kind: 'villager', id: patient.id };
    for (let i = 0; i < 8; i++) updateWorld(world, 0.5);
    assert.ok(patient.illness.burden > 80);
    game.releaseHold(healer);
    game.releaseHold(patient);
    const assign = () => withHut
      ? game.startService('healing_hut', site.id, healer.id, patient.id)
      : game.drop(healer, patient.tile, ref);
    assert.equal(assign(), null);
    if (withHut) runUntil(world, () => healer.work?.phase === 'work', 5);
    assert.equal(healer.work.duration, survival.treatmentSeconds);
    updateWorld(world, 2);
    game.stop(healer);
    for (let i = 0; i < 16; i++) updateWorld(world, 0.5);
    assert.equal(healer.skills.heal, undefined);
    assert.equal(assign(), null);
    if (withHut) runUntil(world, () => healer.work?.phase === 'work', 5);
    world.state.time.paused = true;
    updateWorld(world, 20);
    assert.equal(healer.work.remaining, survival.treatmentSeconds);
    world.state.time.paused = false;
    runUntil(world, () => healer.skills.heal > 0, 10);
    assert.ok(patient.illness);
    return { severity: illnessSeverity(patient), health: patient.needs.health, burden: patient.illness.burden };
  }
  const baseline = outcome(false);
  const improved = outcome(true);
  assert.equal(baseline.severity, 'serious');
  assert.equal(improved.severity, 'mild');
  assert.ok(improved.health > baseline.health && improved.burden < baseline.burden);
});

test('family commands build familiarity and reserve a pregnancy that survives a save and reaches a new generation', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  world.state.worldFlags.light_campfire = true;
  const [mother, father] = world.state.villagers;
  world.state.villagers = [mother, father];
  game.setWorkPreference(mother, 'rest');
  game.setWorkPreference(father, 'rest');
  // Model a well-stocked older settlement for this multi-day family scenario.
  world.state.resources.food = 1400;
  world.resources.add('wood', 80);
  world.resources.add('stone', 60);
  const zone = map.buildingZones.find(entry => entry.allowedBuildingTypes.includes('family_house'));
  assert.ok(zone.tiles.some(([x, y]) => game.place('family_house', { x, y }) === null));
  const [home] = world.state.buildings;
  assert.equal(game.drop(mother, home.tile, { kind: 'building', id: home.id }), null);
  runUntil(world, () => home.state === 'completed');
  mother.relationships.bonds = {};
  father.relationships.bonds = {};
  const ref = { kind: 'villager', id: father.id };
  const together = () => {
    assert.equal(game.drop(mother, father.tile, ref), null);
    runUntil(world, () => !mother.work);
  };
  together();
  assert.equal(mother.relationships.bonds[father.id].points, 1);
  together();
  assert.equal(mother.relationships.bonds[father.id].points, 1);
  for (const expected of [2, 3]) {
    mother.relationships.bonds[father.id].after = father.relationships.bonds[mother.id].after = 0;
    together();
    assert.equal(mother.relationships.bonds[father.id].points, expected);
  }
  assert.equal(mother.relationships.partner, undefined);
  together();
  assert.equal(mother.relationships.partner, father.id);
  assert.equal(mother.pregnancy, undefined);
  const food = world.resources.get('food');
  world.resources.remove('food', food);
  assert.match(game.assign(mother, ref), /Store \d+ Food/);
  world.state.resources.food = food;
  together();
  assert.equal(world.state.villagers.length, 2);
  assert.ok(mother.pregnancy.dueAt > world.state.time.seconds + survival.pregnancySeconds - 1);
  assert.match(game.assign(mother, ref), /expecting/);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  const restored = startGameplay(loaded);
  const [a, b] = loaded.state.villagers;
  const birthEvents = [];
  restored.subscribeEvents(event => { if (event.type === 'birth') birthEvents.push(event); });
  loaded.state.time.paused = true;
  updateWorld(loaded, survival.pregnancySeconds);
  assert.equal(loaded.state.villagers.length, 2);
  assert.equal(a.pregnancy.dueAt, mother.pregnancy.dueAt);
  loaded.state.time.paused = false;
  loaded.state.time.speed = 3;
  const advanceTo = target => {
    while (loaded.state.time.seconds < target) {
      const increment = Math.min(6, target - loaded.state.time.seconds);
      if (increment < 0.000001) break;
      updateWorld(loaded, increment / 3);
    }
  };
  advanceTo(a.pregnancy.dueAt + 0.01);
  assert.equal(birthEvents.length, 1);
  const baby = loaded.state.villagers.at(-1);
  assert.deepEqual(baby.relationships.parents, [a.id, b.id]);
  assert.equal(baby.development, 'carried');
  assert.equal(a.carryingBaby, baby.id);
  assert.deepEqual(baby.position, a.position);
  assert.match(restored.drop(baby, a.tile), /nursery/);
  const study = completedResearchHut(loaded, restored);
  const stone = map.objects.find(object => object.type === 'harvestable_rock');
  assert.match(restored.assign(a, { kind: 'object', id: stone.id }), /caregiver/);
  loaded.state.worldFlags.light_campfire = true;
  assert.equal(restored.assign(a, { kind: 'building', id: study.id }), null);
  updateWorld(loaded, 0.1);
  assert.deepEqual(baby.position, a.position);
  advanceTo(baby.stageSince + survival.carriedSeconds + 0.01);
  assert.equal(baby.development, 'crawling');
  assert.equal(a.carryingBaby, undefined);
  for (let i = 0; i < 80; i++) {
    updateWorld(loaded, 0.1);
    assert.ok(walkable(loaded.collision, baby.tile));
    assert.ok(Math.abs(baby.tile.x - baby.nursery.x) + Math.abs(baby.tile.y - baby.nursery.y) <= survival.nurseryRadius);
  }
  advanceTo(baby.stageSince + survival.babySeconds + 0.01);
  assert.equal(baby.lifeStage, 'child');
  advanceTo(baby.stageSince + survival.childSeconds + 0.01);
  assert.equal(baby.lifeStage, 'adult');
  assert.equal(a.lifeStage, 'adult');
  assert.equal(birthEvents.length, 1);
  assert.equal(restored.welcomeSettler(), null);
  assert.match(restored.welcomeSettler(), /settling/);
  const settler = loaded.state.villagers.at(-1);
  assert.notEqual(settler.sex, baby.sex);
  const parent = [a, b].find(person => person.sex !== baby.sex);
  assert.match(restored.familyOptions(baby, parent).issue, /relatives/);
});

test('natural aging preserves elder skills and writes one historical memorial across a save', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const elder = world.state.villagers[0];
  game.setWorkPreference(elder, 'rest');
  elder.skills.research = 60;
  elder.stageSince = world.state.time.seconds - phaseDuration(elder);
  updateWorld(world, 0.1);
  assert.equal(elder.lifeStage, 'elder');
  assert.equal(skillProgress(elder, 'research').rank.name, 'Master');
  elder.stageSince = world.state.time.seconds - phaseDuration(elder) + 0.4;
  updateWorld(world, 0.1);
  assert.equal(world.state.graves.length, 0);
  updateWorld(world, 0.4);
  assert.equal(world.state.graves[0].cause, 'old_age');
  assert.equal(world.state.graves[0].bestSkill.rank, 'Master');
  assert.equal(game.killVillager(elder, 'old_age'), null);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  startGameplay(loaded);
  assert.deepEqual(loaded.state.graves, world.state.graves);
});

test('prolonged close contact can spread illness once while the village retains an eligible healer', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [source, contact, backup] = world.state.villagers;
  world.state.villagers = [source, contact, backup];
  world.state.abilities.heal = world.state.story.firstCureDone = true;
  world.resources.add('food', 400);
  for (const member of world.state.villagers) {
    game.setWorkPreference(member, 'rest');
    assert.equal(game.drop(member, source.tile), null);
    game.holdStill(member, 160);
  }
  assert.ok(game.inflictIllness(source, 'fever', true));
  for (let i = 0; i < 36; i++) updateWorld(world, 1);
  assert.equal(contact.illness, undefined);
  runUntil(world, () => contact.illness?.cause === 'contagion', 60);
  assert.equal(source.illness.spread, true);
  for (let i = 0; i < 40; i++) updateWorld(world, 1);
  assert.equal(backup.illness, undefined);
});

test('a saved carried infant transfers safely after a caregiver death', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [a, b] = world.state.villagers;
  world.state.villagers = [a, b];
  const newborn = game.triggerBirth(a, b);
  assert.equal(a.carryingBaby, newborn.id);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: JSON.parse(JSON.stringify(world.state)) }));
  const restored = startGameplay(loaded);
  const [caregiver, survivor, baby] = loaded.state.villagers;
  assert.equal(baby.caregiverId, caregiver.id);
  restored.killVillager(caregiver, 'old_age');
  assert.equal(baby.caregiverId, survivor.id);
  assert.equal(survivor.carryingBaby, baby.id);
  assert.deepEqual(baby.relationships.parents, [a.id, b.id]);
  assert.equal(loaded.state.graves[0].family.childNames[0], baby.name);
});

test('one shell teases the collection until a completed hut unlocks finds', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const { state } = world;
  const [villager] = state.villagers;
  game.spawnCollectible();
  assert.deepEqual(state.activeCollectibles, []);

  state.worldFlags.light_campfire = true;
  game.spawnCollectible();
  const [shell] = state.activeCollectibles;
  assert.ok(shell);
  assert.equal(shell.assetId, 'shell_white_clam');
  assert.ok(findRoute(world.collision, villager.tile, [shell.tile]));
  game.spawnCollectible();
  assert.deepEqual(state.activeCollectibles, [shell]);
  const ref = { kind: 'collectible', id: shell.id };
  assert.match(game.inspectDrop(villager, shell.tile, ref).issue, /Build a Collection Hut/);
  assert.match(game.assign(villager, ref), /Build a Collection Hut/);

  world.resources.add('wood', 18);
  world.resources.add('stone', 8);
  const tiles = map.buildingZones.filter(zone => zone.allowedBuildingTypes.includes('collection_hut')).flatMap(zone => zone.tiles);
  assert.ok(tiles.some(([x, y]) => game.place('collection_hut', { x, y }) === null));
  const hut = state.buildings.at(-1);
  assert.match(game.drop(villager, shell.tile, ref), /Finish the Collection Hut/);
  assert.equal(state.collectionProgress[shell.assetId].discoveryCount, 0);
  assert.equal(game.drop(villager, hut.tile, { kind: 'building', id: hut.id }), null);
  runUntil(world, () => hut.state === 'completed');
  assert.ok(state.activeCollectibles.some(item => item.id !== shell.id));
  assert.equal(game.drop(villager, shell.tile, ref), null);
  runUntil(world, () => state.collectionProgress[shell.assetId].discovered, 3);

  assert.equal(game.destroyBuilding(hut.id), null);
  assert.ok(state.activeCollectibles.length <= 1);
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: structuredClone(state) }));
  const restored = startGameplay(loaded);
  restored.spawnCollectible();
  assert.equal(loaded.state.activeCollectibles.length, 1);
  assert.equal(loaded.state.collectionProgress[shell.assetId].discoveryCount, 1);
});

test('collecting stages the grab and reveal, including repeat finds', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [villager] = world.state.villagers;
  const asset = assets.collectibles.find(item => item.category === 'seashell' && item.rarity === 'rare');
  const events = [];
  game.subscribeEvents(event => { if (event.type === 'collectible') events.push(event); });
  world.state.worldFlags.light_campfire = true;
  world.resources.add('wood', 18);
  world.resources.add('stone', 8);
  buildForEconomy(world, game, 'collection_hut');
  world.state.time.speed = 3;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const find = { id: 'test-find', assetId: asset.id, tile: villager.tile, position: { ...villager.position } };
    world.state.activeCollectibles.push(find);
    assert.equal(game.drop(villager, villager.tile, { kind: 'collectible', id: find.id }), null);
    assert.equal(villager.animation, 'collectGrab');
    updateWorld(world, 0.2);
    assert.ok(world.state.activeCollectibles.includes(find));
    runUntil(world, () => world.collectibleReveals.has(villager.id), 2);
    assert.ok(!world.state.activeCollectibles.includes(find));
    assert.equal(world.state.collectionProgress[asset.id].discoveryCount, attempt);
    assert.equal(events.at(-1).villagerId, villager.id);
    assert.equal(events.at(-1).firstEver, attempt === 1);
    assert.equal(world.collectibleReveals.get(villager.id).assetId, asset.id);
    updateWorld(world, 0.8);
    assert.equal(villager.activity, `Showing ${asset.name}`);
    runUntil(world, () => !world.collectibleReveals.has(villager.id), 2);
  }
  assert.equal(events.length, 2);
});

test('collectible butterflies flap and glide in a small pixel-snapped area around their spawn', () => {
  const tile = map.villagerSpawns[0];
  const entity = { tile, position: tileToWorld(tile, map.meta.tileSize) };
  const { flap } = assets.collectibles.find(item => item.category === 'butterfly').animations;
  const samples = Array.from({ length: 180 }, (_, i) => butterflyHover(entity, i / 30, flap));
  const horizontal = new Set();
  for (const { position, frame } of samples) {
    assert.ok(Number.isInteger(position.x) && Number.isInteger(position.y));
    assert.ok(Math.abs(position.x - entity.position.x) <= 6);
    assert.ok(Math.abs(position.y - entity.position.y) <= 5);
    assert.ok(frame >= 0 && frame < flap.frameCount);
    horizontal.add(position.x);
  }
  assert.ok(horizontal.size >= 8);
  assert.ok(samples.some(sample => sample.frame === 2));
  assert.ok(samples.filter(sample => sample.frame === 0).length > samples.length / 2);
  assert.deepEqual(entity.position, tileToWorld(tile, map.meta.tileSize));
});

test('music follows the menu, weather and island clock', () => {
  const { state } = createWorld(assets);
  assert.equal(state.settings.musicVolume, 100);
  assert.equal(musicTrack(state), 'daytime');
  state.time.minutes = 1140;
  assert.equal(musicTrack(state), 'nighttime');
  state.weather.current = 'rain';
  assert.equal(musicTrack(state), 'rain');
  state.time.paused = true;
  assert.equal(musicTrack(state), 'menu');
});

test('HUD studio exports reusable renderers, styles, icons, markers and frames', () => {
  assert.match(uiCss, /\.gu-top/);
  assert.ok(assets.registry.has('icon_knowledge'));
  assert.ok(assets.registry.has('marker_selection_ring'));
  assert.ok(assets.registry.has('frame_panel'));
  assert.equal(typeof studios.ui.GameUI.renderGameHUD, 'function');
});

test('map exports preserve grids, object identity, bridge lock and SVG references', () => {
  const { width, height, tileSize } = map.meta;
  assert.deepEqual([width, height, tileSize], [80, 64, 16]);
  assert.ok(assets.validation.every(result => result.ok));
  for (const grid of [map.terrainGrid, map.collisionGrid, map.regionGrid, map.buildableGrid, map.farmableGrid]) {
    assert.equal(grid.length, height);
    assert.ok(grid.every(row => row.length === width));
  }
  assert.equal(new Set(map.objects.map(object => object.id)).size, 250);
  for (const object of map.objects) {
    assert.ok(assets.registry.has(object.assetId), object.id);
    for (const id of Object.values(object.states || {})) assert.ok(assets.registry.has(id), id);
  }
  const mon = map.objects.find(object => object.type === 'monument');
  assert.equal(findRoute(map.collisionGrid, map.villagerSpawns[0], mon.interactionPoints), null);
  assert.notEqual(assets.registry.get('monument_restored'), assets.registry.get('building:monument_restored'));
  const svg = assets.terrain.svg();
  const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  for (const [, id] of svg.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(id), id);
  assert.ok(!svg.includes('data-object-type='));
});

test('collectible, building, resource and wildlife artwork can be generated', () => {
  const categoryCounts = { seashell: 10, mineral: 5, artifact: 5, butterfly: 5 };
  for (const [category, count] of Object.entries(categoryCounts)) {
    assert.equal(assets.collectibles.filter(item => item.category === category).length, count);
  }
  for (const asset of new Set(assets.registry.values())) {
    assert.match(asset.svg(), /^<svg\b/, asset.id);
  }
  for (const asset of assets.collectibles) {
    assert.match(asset.svg({ state: 'undiscovered' }), /class="silhouette"/);
    for (const [animation, meta] of Object.entries(asset.animations)) {
      assert.match(asset.svg({ animation, frame: meta.frameCount - 1 }), /^<svg\b/);
    }
  }
  for (const animal of assets.animals) {
    for (const [animation, meta] of Object.entries(animal.animations)) {
      for (const direction of animal.dirs) {
        assert.match(animal.svg({ animation, direction, frame: meta.frameCount - 1 }), /^<svg\b/);
      }
    }
  }
  assert.equal(assets.buildings.length, 14);
  assert.equal(assets.resourceItems.length, 20);
  assert.equal(assets.animals.length, 10);
});

test('coordinates round-trip through tiles, world, and zoomed camera', () => {
  const tile = { x: 24, y: 43 };
  const world = tileToWorld(tile, 16);
  const camera = { x: -79, y: 42, zoom: 2 };
  const screen = worldToScreen(world, camera);
  assert.deepEqual(worldToTile(world, 16), tile);
  assert.deepEqual(screenToWorld(screen, camera), world);
  zoomAt(camera, screen, 3);
  assert.deepEqual(worldToScreen(world, camera), screen);
  assert.deepEqual(worldToTile({ x: -0.1, y: 0 }, 16), { x: -1, y: 0 });
});

test('villagers initialize deterministically and traverse walkable tiles with directional frames', () => {
  const world = createWorld(assets);
  assert.equal(world.state.villagers.length, 5);
  assert.equal(JSON.stringify(world.state), JSON.stringify(createWorld(assets).state));
  const villager = world.state.villagers[0];
  assert.ok(world.state.villagers.every(v => walkable(world.collision, v.tile)));
  const bush = map.objects.find(object => object.type === 'berry_bush');
  assert.equal(moveVillager(world, villager, [bush.tile]), false);
  assert.ok(approachObject(world, villager, bush));
  assert.ok(villager.route.every(tile => walkable(world.collision, tile)));
  updateWorld(world, 0.1);
  assert.equal(villager.animation, 'walk');
  const config = { ...villager.appearance, lifeStage: villager.lifeStage };
  assert.notEqual(assets.villager.svg({ config, animation: 'walk', frame: 1, direction: 'left' }),
    assets.villager.svg({ config, animation: 'walk', frame: 2, direction: 'right' }));
  const frozen = { ...villager.position };
  world.state.time.paused = true;
  updateWorld(world, 1);
  assert.deepEqual(villager.position, frozen);
  world.state.time.paused = false;
  for (let i = 0; i < 160 && villager.currentTask; i++) updateWorld(world, 0.1);
  assert.equal(villager.animation, 'idle');
  assert.ok(bush.interactionPoints.some(point => point.x === villager.tile.x && point.y === villager.tile.y));
});

test('preview wildlife, collectibles, and building placement use source zones', () => {
  const world = createWorld(assets);
  assert.equal(world.state.wildlife.length, 10);
  for (let i = 0; i < 60; i++) {
    updateWorld(world, 0.1);
    for (const animal of world.state.wildlife) {
      const asset = assets.registry.get(animal.assetId);
      if (animal.bird && animal.bird.state !== BirdState.GROUNDED) continue;
      if (animal.fish && animal.fish.state !== FishState.UNDERWATER) continue;
      assert.ok(habitatAllows(map, asset, worldToTile(animal.position, 16)));
    }
  }
  assert.equal(world.collectiblePreviews.length, 4);
  for (const preview of world.collectiblePreviews) {
    const zone = map.collectibleSpawnZones.find(zone => zone.id === preview.zoneId);
    assert.ok(zone.tiles.some(([x, y]) => x === preview.tile.x && y === preview.tile.y));
  }
  const house = assets.buildings.find(building => building.type === 'house');
  const zone = map.buildingZones.find(entry => entry.allowedBuildingTypes.includes('house'));
  const game = startGameplay(world);
  const [x, y] = zone.tiles[0];
  const [adult] = world.state.villagers;
  const camp = map.objects.find(object => object.type === 'campfire_site');
  world.resources.add('wood', 5);
  assert.match(game.place('house', { x, y }), /Light the campfire/);
  assert.match(game.togglePath(adult.tile), /Light the campfire/);
  assert.equal(world.resources.get('wood'), 5);
  assert.equal(game.drop(adult, camp.tile, { kind: 'object', id: camp.id }), null);
  runUntil(world, () => world.state.worldFlags.light_campfire);
  assert.equal(game.togglePath(map.villagerSpawns[0]), null);
  assert.ok(zone.tiles.some(([x, y]) => previewPlacement(world, house, { x, y }).allowed));
  assert.equal(previewPlacement(world, house, { x: 0, y: 0 }).allowed, false);
  assert.deepEqual(world.state.buildings, []);
});

test('birds take off, flap and coast, then touch down on walkable terrain in their habitat', () => {
  const world = createWorld(assets);
  const birds = world.state.wildlife.filter(animal => animal.bird);
  assert.equal(birds.length, 2);
  const tracks = new Map(birds.map(animal => [animal.id, { states: [], glide: false, flap: false, outsideHabitat: false }]));
  for (let i = 0; i < 1000; i++) {
    updateWorld(world, 1 / 30);
    for (const entity of birds) {
      const asset = assets.registry.get(entity.assetId);
      const art = birdAnimations[asset.key];
      const track = tracks.get(entity.id);
      const { state, altitude, vx, vy } = entity.bird;
      const tile = worldToTile(entity.position, map.meta.tileSize);
      const visual = birdVisuals(entity, asset);
      if (state !== track.states.at(-1)) track.states.push(state);
      assert.ok(map.terrainGrid[tile.y]?.[tile.x]);
      assert.ok(altitude >= 0 && altitude <= birdTuning.maxAltitude);
      assert.ok(Math.abs(visual.angle) <= birdTuning.maxTiltAngle);
      assert.ok(asset.animations[entity.animation]);
      if (state === BirdState.GROUNDED) {
        assert.ok(walkable(world.collision, tile));
        assert.ok(habitatAllows(map, asset, tile));
        assert.deepEqual([altitude, visual.altitude, visual.angle], [0, 0, 0]);
        assert.equal(visual.shadowWidth, art.shadowWidth);
        assert.ok(Math.hypot(vx, vy) <= birdTuning.groundSpeed);
      } else if (state === BirdState.FLYING) {
        if (!habitatAllows(map, asset, tile) && altitude > 0) track.outsideHabitat = true;
        if (entity.animation === art.flap && entity.bird.animationFrame === null) track.flap = true;
        if (entity.animation === art.glide && entity.bird.animationFrame === art.glideFrame) track.glide = true;
        if (altitude > 12) {
          assert.ok(visual.shadowWidth < art.shadowWidth);
          assert.ok(visual.shadowOpacity < birdTuning.shadowMaxOpacity);
        }
      }
    }
  }
  for (const track of tracks.values()) {
    assert.deepEqual(track.states.slice(0, 5), [...Object.values(BirdState), BirdState.GROUNDED]);
    assert.ok(track.flap && track.glide);
  }
  assert.ok([...tracks.values()].some(track => track.outsideHabitat));
});

test('birds avoid a landing tile that becomes obstructed and restore legacy save animations', () => {
  const saved = createWorld(assets);
  const legacy = saved.state.wildlife.find(animal => animal.assetId === 'wildlife_seagull');
  delete legacy.bird;
  legacy.animation = 'fly';
  const world = createWorld(assets);
  assert.equal(restoreVillage(world, { state: saved.state }), true);
  const bird = world.state.wildlife.find(animal => animal.assetId === legacy.assetId);
  assert.equal(bird.animation, 'stand');
  runUntil(world, () => bird.bird.state === BirdState.FLYING && bird.bird.altitude > 12, 10);
  const projected = bird.tile;
  assert.notDeepEqual(projected, bird.bird.target);
  world.collision[projected.y][projected.x] = 1;
  updateWorld(world, 0.1);
  assert.equal(bird.bird.state, BirdState.FLYING);
  assert.ok(bird.bird.altitude > 0);
  world.collision[projected.y][projected.x] = map.collisionGrid[projected.y][projected.x];
  runUntil(world, () => bird.bird.state === BirdState.LANDING, 15);
  const obstruction = bird.bird.target;
  world.collision[obstruction.y][obstruction.x] = 1;
  updateWorld(world, 0.15);
  assert.equal(bird.bird.state, BirdState.FLYING);
  runUntil(world, () => bird.bird.state === BirdState.GROUNDED, 15);
  assert.ok(walkable(world.collision, bird.tile));
  assert.notDeepEqual(bird.tile, obstruction);
});

test('ambient fish use tail strokes, glide under drag, and keep to their own water body', () => {
  const world = createWorld(assets);
  const fish = world.state.wildlife.filter(entity => entity.fish);
  assert.equal(fish.length, 2);
  const trails = new Map(fish.map(entity => [entity.id, { impulse: false, coast: false, air: false, bob: new Set() }]));
  const particles = new Set();
  for (let i = 0; i < 1000; i++) {
    const before = fish.map(entity => ({ ...entity.fish }));
    updateWorld(world, 1 / 60);
    for (const [index, entity] of fish.entries()) {
      const render = fishVisuals(entity);
      const trace = trails.get(entity.id);
      const current = entity.fish;
      const speed = Math.hypot(current.vx, current.vy);
      const priorSpeed = Math.hypot(before[index].vx, before[index].vy);
      assert.ok(Number.isInteger(render.offsetY));
      if (current.state === FishState.AIRBORNE) {
        trace.air = true;
        assert.equal(render.tint, null);
        continue;
      }
      assert.equal(current.state, FishState.UNDERWATER);
      assert.equal(waterAt(map, entity.position), current.water);
      assert.equal(render.tint.color, fishTuning.underwaterTint);
      assert.ok(Math.abs(render.bank) <= fishTuning.maxBank);
      if (entity.animation === 'idle' && speed < 5) trace.bob.add(render.offsetY);
      if (current.strokes > before[index].strokes) {
        assert.equal(render.frame, 0);
        if (speed > priorSpeed + 3) trace.impulse = true;
      } else if (current.goal && speed > 1 && speed < priorSpeed && speed > priorSpeed - 4) trace.coast = true;
    }
    for (const particle of world.fishParticles) particles.add(particle.kind);
  }
  for (const trace of trails.values()) assert.ok(trace.impulse && trace.coast && trace.air && trace.bob.size > 1);
  assert.deepEqual([...particles].sort(), ['bubble', 'splash', 'wake']);
});

test('a fish that lands on a shore flops back to its water, including after restoring a save', () => {
  const world = createWorld(assets);
  const entity = world.state.wildlife.find(wildlife => wildlife.assetId === 'wildlife_fish_coast');
  const { tileSize } = map.meta;
  const directions = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
  let shoreline;
  for (const water of world.habitatTiles.get(entity.assetId)) {
    const direction = directions.find(step => {
      const land = { x: water.x + step.x, y: water.y + step.y };
      return walkable(world.collision, land) && !waterAt(map, tileToWorld(land, tileSize));
    });
    if (direction) {
      shoreline = { water, direction };
      break;
    }
  }
  assert.ok(shoreline);
  const { water, direction } = shoreline;
  const center = tileToWorld(water, tileSize);
  entity.position = { x: center.x + direction.x * 6, y: center.y + direction.y * 6 };
  assert.equal(launchFish(world, entity, { x: direction.x * 22, y: direction.y * 22 }), true);
  assert.equal(entity.fish.state, FishState.AIRBORNE);
  assert.equal(fishVisuals(entity).tint, null);
  assert.ok(world.fishParticles.some(particle => particle.kind === 'splash'));
  runUntil(world, () => entity.fish.state === FishState.BEACHED, 2);
  assert.equal(waterAt(map, entity.position), null);
  const loaded = createWorld(assets);
  const snapshot = JSON.parse(JSON.stringify(world.state));
  const legacy = snapshot.wildlife.find(wildlife => wildlife.assetId === 'wildlife_fish_fresh');
  delete legacy.fish;
  legacy.animation = 'swim';
  assert.equal(restoreVillage(loaded, { state: snapshot }), true);
  assert.equal(legacy.animation, 'idle');
  assert.equal(legacy.fish.state, FishState.UNDERWATER);
  const recovered = loaded.state.wildlife.find(wildlife => wildlife.id === entity.id);
  runUntil(loaded, () => recovered.animation === 'flee' && recovered.fish.height > 0, 2);
  assert.equal(fishVisuals(recovered).tint, null);
  runUntil(loaded, () => recovered.fish.state === FishState.UNDERWATER, 6);
  assert.equal(waterAt(map, recovered.position), entity.fish.water);
  assert.ok(fishVisuals(recovered).tint);
  assert.ok(loaded.fishParticles.some(particle => particle.kind === 'splash'));
});

test('the dolphin swims, surfaces, breaches, and dives only in offshore water', () => {
  const world = createWorld(assets);
  const entity = world.state.wildlife.find(wildlife => wildlife.assetId === 'wildlife_dolphin');
  const asset = assets.registry.get(entity.assetId);
  world.state.wildlife = [entity];
  const states = [];
  const frames = new Set();
  const effects = new Set();
  for (let i = 0; i < 600; i++) {
    updateWorld(world, 0.05);
    const { state, frame } = entity.dolphin;
    const visuals = dolphinVisuals(entity);
    assert.ok(habitatAllows(map, asset, entity.tile));
    assert.equal(map.terrainGrid[entity.tile.y][entity.tile.x], 'deep_water');
    assert.equal(waterAt(map, entity.position), 'ocean_001');
    assert.ok(frame < asset.animations[entity.animation].frameCount);
    if (states.at(-1) !== state) states.push(state);
    if (state === DolphinState.BREACHING) {
      assert.equal(entity.animation, 'jump');
      assert.equal(visuals.tint, null);
      assert.equal(visuals.offsetY, 0);
      frames.add(frame);
    }
    for (const particle of world.fishParticles) effects.add(particle.kind);
  }
  assert.deepEqual(states.slice(0, 8), [
    'SWIMMING', 'SURFACING', 'BREACHING', 'DIVING', 'SWIMMING', 'SURFACING', 'DIVING', 'SWIMMING',
  ]);
  assert.equal(frames.size, asset.animations.jump.frameCount);
  assert.deepEqual([...effects].sort(), ['splash', 'wake']);
  delete entity.dolphin;
  entity.animation = 'jump';
  const loaded = createWorld(assets);
  assert.equal(restoreVillage(loaded, { state: world.state }), true);
  assert.equal(entity.animation, 'swim');
  assert.equal(entity.dolphin.state, DolphinState.SWIMMING);
});

test('wildlife uses species-specific gaits, shore movements, and idle poses', () => {
  const world = createWorld(assets);
  const wildlife = world.state.wildlife.filter(entity => entity.land);
  const observations = new Map(wildlife.map(entity => [entity.id, { clips: new Set(), step: false, pause: false, lift: false }]));
  world.state.wildlife = wildlife;
  world.state.villagers = [];
  let grassDust = false;
  for (let i = 0; i < 600; i++) {
    updateWorld(world, 0.05);
    for (const entity of wildlife) {
      const asset = assets.registry.get(entity.assetId);
      const config = landWildlifeTuning[asset.key];
      const record = observations.get(entity.id);
      const visual = contactVisual(entity, asset.key);
      record.clips.add(entity.animation);
      assert.ok(entity.land.frame < asset.animations[entity.animation].frameCount);
      assert.ok(habitatAllows(map, asset, worldToTile(entity.position, map.meta.tileSize), world.collision));
      assert.ok(Number.isInteger(visual.offsetY) && Number.isInteger(visual.shadowWidth));
      if (entity.land.state === LandState.WANDER) {
        if (entity.ground.vx || entity.ground.vy) record.step = true;
        else if (config.hop) record.pause = true;
      }
      if (visual.offsetY < 0) record.lift = true;
    }
    grassDust ||= world.groundParticles.some(particle => particle.color === '#779757');
  }
  for (const entity of wildlife) {
    const key = assets.registry.get(entity.assetId).key;
    const record = observations.get(entity.id);
    assert.ok(record.step, key);
    assert.ok(record.clips.has(landWildlifeTuning[key].move), key);
    assert.ok(landWildlifeTuning[key].idle.some(clip => record.clips.has(clip)), key);
    if (key === 'rabbit' || key === 'crab') assert.ok(record.pause && record.lift, key);
  }
  assert.ok(grassDust);
});

test('the sea turtle cycles between land lunges and a tinted water glide with both shoreline effects', () => {
  const world = createWorld(assets);
  const entity = world.state.wildlife.find(wildlife => wildlife.assetId === 'wildlife_turtle');
  const asset = assets.registry.get(entity.assetId);
  world.state.wildlife = [entity];
  world.state.villagers = [];
  const crossings = [];
  const record = { pushes: 0, resets: 0, glides: 0, sand: false, bubble: false, faded: false, banked: false };
  let priorState = entity.turtle.state;
  for (let i = 0; i < 2100; i++) {
    const before = { ...entity.position };
    const speed = entity.turtle.speed;
    updateWorld(world, 1 / 60);
    const { state, frame } = entity.turtle;
    const tile = worldToTile(entity.position, map.meta.tileSize);
    const art = turtleVisuals(entity);
    assert.ok(habitatAllows(map, asset, tile));
    assert.equal(art.submerged, waterAt(map, entity.position) === 'ocean_001');
    assert.ok(frame < asset.animations[entity.animation].frameCount);
    assert.ok(Number.isInteger(art.offsetY) && Number.isInteger(art.bank));
    const traveling = Math.hypot(entity.position.x - before.x, entity.position.y - before.y) > 0.002;
    if (state === TurtleState.LAND_CRAWL) {
      assert.ok(walkable(world.collision, tile));
      if (entity.animation === 'crawl') {
        if (traveling) record.pushes++;
        else record.resets++;
      }
    } else if (traveling && entity.turtle.speed < speed) record.glides++;
    if (state !== priorState) {
      crossings.push(state);
      priorState = state;
      assert.ok(world.shoreRipples.length > 0);
      assert.ok(world.fishParticles.some(particle => particle.kind === 'splash'));
    }
    record.faded ||= art.submerged && art.contact < 0.1 && art.tint.alpha > 0.2;
    record.banked ||= art.submerged && art.bank !== 0;
    record.bubble ||= world.fishParticles.some(particle => particle.kind === 'bubble');
    record.sand ||= world.groundParticles.some(particle => particle.color === '#e8d5a4');
  }
  assert.ok(crossings.includes(TurtleState.LAND_CRAWL) && crossings.includes(TurtleState.WATER_SWIM));
  assert.ok(Object.values(record).every(Boolean), JSON.stringify(record));
});

test('a startled turtle tucks briefly, retreats to water, and restores existing saves', () => {
  const world = createWorld(assets);
  const entity = world.state.wildlife.find(wildlife => wildlife.assetId === 'wildlife_turtle');
  const [observer] = world.state.villagers;
  world.state.wildlife = [entity];
  world.state.villagers = [];
  runUntil(world, () => entity.turtle.state === TurtleState.LAND_CRAWL, 20);
  observer.position = { x: entity.position.x + 2, y: entity.position.y };
  world.state.villagers = [observer];
  const start = { ...entity.position };
  updateWorld(world, 0.15);
  assert.equal(entity.animation, 'rest');
  assert.ok(entity.turtle.retreat && entity.turtle.tuck > 0);
  assert.deepEqual(entity.position, start);
  runUntil(world, () => entity.turtle.state === TurtleState.WATER_SWIM, 12);
  const snapshot = JSON.parse(JSON.stringify(world.state));
  const previous = snapshot.wildlife[0];
  delete previous.turtle;
  previous.animation = 'crawl';
  const loaded = createWorld(assets);
  assert.ok(restoreVillage(loaded, { state: snapshot }));
  assert.equal(previous.turtle.state, TurtleState.WATER_SWIM);
  assert.equal(previous.animation, 'float');
});

function directorOptions(allowed, overrides = {}) {
  return {
    turnOverEvery: 0.1,
    ...overrides,
    species: Object.fromEntries(Object.entries(wildlifeTuning.species).map(([key, rule]) => [
      key, { ...rule, cap: allowed[key] ?? 0, ...(overrides.species?.[key] || {}) },
    ])),
  };
}

test('the camera ring spawns deer beyond their visible bounds and removes them only outside the wider ring', () => {
  const world = createWorld(assets);
  world.state.villagers = [];
  world.state.wildlife = [];
  const asset = assets.animals.find(entry => entry.key === 'deer');
  const director = enableWildlifeDirector(world, directorOptions({ deer: 2 }, { populationCap: 2 }));
  const rect = cameraWorldRect({ x: -620, y: -460, zoom: 2 }, 210, 170);
  director.setView(rect);
  runUntil(world, () => world.state.wildlife.length === 1, 4);
  const [animal] = world.state.wildlife;
  assert.equal(animal.assetId, asset.id);
  assert.equal(wildlifeZone(map, animal.tile), 'forest');
  assert.ok(habitatAllows(map, asset, animal.tile));
  assert.ok(rangeFromView(animal.position, rect) > asset.height + wildlifeTuning.spawnDistance[0]);
  runUntil(world, () => world.state.wildlife.length === 2, 5);
  runUntil(world, () => rangeFromView(animal.position, rect) < 25, 15);
  assert.equal(world.state.wildlife.length, 2);
  const far = { left: 1000, top: 860, right: 1200, bottom: 1010 };
  director.setView(far);
  updateWorld(world, 0.1);
  assert.ok(world.state.wildlife.includes(animal));
  runUntil(world, () => !world.state.wildlife.includes(animal), 3);
  assert.ok(rangeFromView(animal.position, far) > wildlifeTuning.despawnDistance);
});

test('visible crabs emerge from sand and finish burrowing before removal', () => {
  const world = createWorld(assets);
  world.state.villagers = [];
  world.state.wildlife = [];
  const director = enableWildlifeDirector(world, directorOptions({ crab: 1 }, {
    populationCap: 1, species: { crab: { lifetime: [1.2, 1.2] } },
  }));
  director.setView({ left: 0, top: 0, right: 1280, bottom: 1024 });
  updateWorld(world, 0.02);
  const [crab] = world.state.wildlife;
  assert.equal(crab.ecology.motion.kind, 'unbury');
  assert.ok(wildlifeOpacity(crab) < 0.1);
  assert.equal(map.terrainGrid[crab.tile.y][crab.tile.x], 'sand');
  assert.ok(world.groundParticles.length);
  runUntil(world, () => wildlifeOpacity(crab) === 1, 2);
  runUntil(world, () => crab.ecology.motion?.kind === 'bury', 3);
  runUntil(world, () => !world.state.wildlife.includes(crab), 2);
  assert.equal(wildlifeOpacity(crab), 0);
});

test('cover visitors fade by tagged props and aquatic visitors use deep-water arrivals and exits', () => {
  for (const key of ['rabbit', 'fish_fresh', 'turtle']) {
    const world = createWorld(assets);
    world.state.villagers = [];
    world.state.wildlife = [];
    const director = enableWildlifeDirector(world, directorOptions({ [key]: 1 }, {
      populationCap: 1, species: { [key]: { lifetime: key === 'turtle' ? [4, 4] : [1.2, 1.2] } },
    }));
    director.setView({ left: 0, top: 0, right: 1280, bottom: 1024 });
    runUntil(world, () => world.state.wildlife.length === 1, 4);
    const [visitor] = world.state.wildlife;
    assert.ok(wildlifeOpacity(visitor) < 0.1);
    if (key === 'rabbit') {
      assert.ok(visitor.ecology.motion.propId);
      runUntil(world, () => visitor.ecology.motion?.kind === 'cover', 12);
      assert.ok(visitor.ecology.motion.propId);
    } else if (key === 'turtle') {
      assert.equal(map.terrainGrid[visitor.tile.y][visitor.tile.x], 'deep_water');
      runUntil(world, () => !visitor.ecology.motion && wildlifeOpacity(visitor) === 1, 20);
      assert.equal(map.terrainGrid[visitor.tile.y][visitor.tile.x], 'shallow_water');
      runUntil(world, () => visitor.ecology.motion?.kind === 'dive', 12);
    } else {
      assert.equal(map.terrainGrid[visitor.tile.y][visitor.tile.x], 'deep_water');
      runUntil(world, () => visitor.ecology.motion?.kind === 'dive', 8);
      assert.equal(map.waterBodyGrid[visitor.tile.y][visitor.tile.x], visitor.fish.water);
    }
    runUntil(world, () => !world.state.wildlife.includes(visitor), 20);
    assert.equal(wildlifeOpacity(visitor), 0);
  }
});

test('same-water fish form a loose school and scatter from a nearby splash', () => {
  const world = createWorld(assets);
  world.state.villagers = [];
  const base = world.state.wildlife.find(entity => entity.assetId === 'wildlife_fish_fresh');
  const water = base.fish.water;
  const sameWater = world.habitatTiles.get(base.assetId).filter(tile => map.waterBodyGrid[tile.y][tile.x] === water);
  world.state.wildlife = [0, 1, 2, 3].map((index) => {
    const tile = sameWater[8 + index * 2];
    return {
      ...structuredClone(base), id: `test-fish-${index}`, tile, position: tileToWorld(tile, 16), route: [],
      fish: { ...base.fish, home: tile, goal: null, breachIn: 50 },
    };
  });
  const fish = world.state.wildlife;
  const director = enableWildlifeDirector(world, directorOptions({}));
  director.setView({ left: 0, top: 0, right: 1280, bottom: 1024 });
  updateWorld(world, 0.05);
  assert.equal(fish.filter(entity => entity.ecology.schoolGoal).length, 3);
  for (const entity of fish.slice(1)) assert.equal(waterAt(map, entity.ecology.schoolGoal), water);
  const target = fish[2];
  world.fishParticles.push({ kind: 'splash', water, x: target.position.x + 12, y: target.position.y,
    age: 0, life: 1, vx: 0, vy: 0 });
  updateWorld(world, 0.05);
  assert.ok(target.ecology.scatterFrom && target.fish.dash > 0);
});

test('bird and deer panic starts locally and spreads to peers after a short delay', () => {
  for (const key of ['songbird', 'deer']) {
    const world = createWorld(assets);
    const animal = world.state.wildlife.find(entity => entity.assetId === `wildlife_${key}`);
    const otherTile = world.habitatTiles.get(animal.assetId).find(tile => {
      const point = tileToWorld(tile, 16);
      const span = Math.hypot(point.x - animal.position.x, point.y - animal.position.y);
      return span > 57 && span < 73;
    });
    const other = { ...structuredClone(animal), id: 'herd-peer', tile: otherTile, position: tileToWorld(otherTile, 16), route: [] };
    if (other.land) other.land.home = otherTile;
    if (other.bird) other.bird.home = otherTile;
    world.state.wildlife = [animal, other];
    const [nearby] = world.state.villagers;
    world.state.villagers = [nearby];
    nearby.position = { x: animal.position.x + 3, y: animal.position.y };
    const director = enableWildlifeDirector(world, directorOptions({}));
    director.setView({ left: 0, top: 0, right: 1280, bottom: 1024 });
    updateWorld(world, 0.1);
    updateWorld(world, 0.1);
    if (key === 'songbird') {
      assert.notEqual(animal.bird.state, BirdState.GROUNDED);
      assert.equal(other.bird.state, BirdState.GROUNDED);
      runUntil(world, () => other.bird.state !== BirdState.GROUNDED, 1.5);
    } else {
      assert.equal(animal.land.state, LandState.FLEE);
      assert.ok(other.ecology.herdAt > world.state.time.seconds);
      assert.notEqual(other.land.state, LandState.FLEE);
      runUntil(world, () => other.land.state === LandState.FLEE, 1.5);
    }
  }
});

test('a deer stops to look around after a scare before returning to its idle behavior', () => {
  const world = createWorld(assets);
  const deer = world.state.wildlife.find(entity => entity.assetId === 'wildlife_deer');
  const [observer] = world.state.villagers;
  world.state.wildlife = [deer];
  world.state.villagers = [observer];
  observer.position = { x: deer.position.x + 8, y: deer.position.y };
  updateWorld(world, 0.1);
  assert.equal(deer.land.state, LandState.FLEE);
  observer.position = { x: 0, y: 0 };
  runUntil(world, () => deer.land.state === LandState.RECOVER, 5);
  assert.equal(deer.animation, 'alert');
  const stopped = { ...deer.position };
  observer.position = { x: stopped.x + 20, y: stopped.y };
  updateWorld(world, 1);
  assert.equal(deer.land.state, LandState.RECOVER);
  assert.deepEqual(deer.position, stopped);
  runUntil(world, () => deer.land.state === LandState.ALERT, 3);
  assert.deepEqual(deer.position, stopped);
  observer.position = { x: 0, y: 0 };
  runUntil(world, () => deer.land.state === LandState.IDLE_ACTIVITY, 2);
  assert.ok(['graze', 'idle'].includes(deer.animation));
});

test('nearby villagers trigger rabbit flight, deer alert then flight, snake warning, and crab hiding', () => {
  for (const key of ['rabbit', 'deer', 'snake', 'crab']) {
    const world = createWorld(assets);
    const animal = world.state.wildlife.find(entity => entity.assetId === `wildlife_${key}`);
    world.state.wildlife = [animal];
    const observer = world.state.villagers[0];
    world.state.villagers = [observer];
    const approach = distance => { observer.position = { x: animal.position.x + distance, y: animal.position.y }; };
    if (key === 'deer') {
      approach(45);
      updateWorld(world, 0.1);
      assert.equal(animal.land.state, LandState.ALERT);
      assert.equal(animal.animation, 'alert');
      assert.deepEqual(animal.route, []);
    }
    approach(8);
    updateWorld(world, 0.1);
    if (key === 'snake') {
      assert.equal(animal.land.state, LandState.ALERT);
      assert.equal(animal.animation, 'warn');
      runUntil(world, () => animal.land.state === LandState.FLEE, 2);
      assert.equal(animal.animation, 'slither');
    } else if (key === 'crab') {
      assert.equal(animal.land.state, LandState.HIDE);
      assert.equal(animal.animation, 'hide');
    } else {
      assert.equal(animal.land.state, LandState.FLEE);
      assert.equal(animal.animation, key === 'rabbit' ? 'flee' : 'run');
    }
  }
});

test('snake warnings, bite damage, and fatal risk scale with difficulty', () => {
  for (const [difficulty, damage, warning] of [['easy', 12, 1.35], ['medium', 28, 0.95], ['hard', 40, 0.65]]) {
    for (const health of [100, 20]) {
      const world = createWorld(assets);
      world.state.world.difficulty = difficulty;
      startGameplay(world);
      const [villager] = world.state.villagers;
      const snake = world.state.wildlife.find(entity => entity.assetId === 'wildlife_snake');
      world.state.villagers = [villager];
      world.state.wildlife = [snake];
      Object.assign(villager, { quirks: [], holdStillUntil: 10 });
      for (const offset of neighbors) world.collision[villager.tile.y + offset.y][villager.tile.x + offset.x] = 1;
      villager.needs.health = health;
      snake.position = { x: villager.position.x + 4, y: villager.position.y };
      updateWorld(world, 0.05);
      assert.equal(snake.animation, 'warn');
      runUntil(world, () => snake.land.state === LandState.STRIKE, 2);
      assert.equal(snake.animation, 'strike');
      assert.ok(world.state.time.seconds >= warning);
      assert.equal(villager.needs.health, health, 'wind-up has no damage');
      updateWorld(world, 0.11);
      const expected = difficulty === 'easy' && health < 35 ? health : Math.max(difficulty === 'medium' ? 12 : 0, health - damage);
      assert.equal(villager.needs.health, expected);
      if (expected === 0) assert.equal(world.state.graves.at(-1).cause, 'snake bite');
      else {
        assert.equal(villager.reaction.icon, 'danger');
        assert.ok(villager.snakeBiteProtection > world.state.time.seconds);
        assert.ok(villager.needs.energy < 100);
      }
    }
  }
});

test('picking up a villager during the strike animation avoids the bite', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [villager] = world.state.villagers;
  const snake = world.state.wildlife.find(entity => entity.assetId === 'wildlife_snake');
  world.state.villagers = [villager];
  world.state.wildlife = [snake];
  villager.holdStillUntil = villager.snakeAfter = 10;
  snake.position = { ...villager.position };
  runUntil(world, () => snake.land.state === LandState.STRIKE, 2);
  game.pickUp(villager);
  world.heldVillager = villager.id;
  updateWorld(world, 0.2);
  assert.equal(villager.needs.health, 100);
});

test('villagers interrupt a gathering job to escape and return once the danger is gone', () => {
  const world = createWorld(assets);
  const game = startGameplay(world);
  const [villager] = world.state.villagers;
  const snake = world.state.wildlife.find(entity => entity.assetId === 'wildlife_snake');
  const bush = map.objects.find(object => object.type === 'berry_bush');
  villager.quirks = [];
  world.state.villagers = [villager];
  world.state.wildlife = [];
  assert.equal(game.assign(villager, { kind: 'object', id: bush.id }), null);
  runUntil(world, () => villager.work?.phase === 'work');
  snake.position = { ...villager.position };
  world.state.wildlife = [snake];
  runUntil(world, () => villager.snakeFlee, 1.5);
  assert.equal(villager.animation, 'run');
  assert.equal(villager.preferredJob.ref.id, bush.id);
  assert.equal(villager.needs.health, 100);
  world.state.wildlife = [];
  runUntil(world, () => !villager.snakeFlee && villager.work?.phase === 'work', 8);
  assert.equal(villager.work.ref.id, bush.id);
});

test('menu previews cannot apply a snake bite', () => {
  const world = createWorld(assets);
  startGameplay(world);
  const [villager] = world.state.villagers;
  const snake = world.state.wildlife.find(entity => entity.assetId === 'wildlife_snake');
  world.state.villagers = [villager];
  world.state.wildlife = [snake];
  villager.holdStillUntil = villager.snakeAfter = 10;
  snake.position = { ...villager.position };
  updateWorld(world, 0.1);
  runUntil(world, () => snake.land.state === LandState.STRIKE, 2);
  updateIslandPreview(world, 0.2);
  assert.equal(villager.needs.health, 100);
});

test('villagers match step frames to travel, give each other space, and visit village points of interest', () => {
  const world = createWorld(assets);
  const [a, b] = world.state.villagers;
  world.state.villagers = [a, b];
  const size = map.meta.tileSize;
  const west = map.villagerSpawns[1];
  const east = map.villagerSpawns[3];
  for (const [villager, tile] of [[a, west], [b, east]]) {
    villager.tile = tile;
    villager.position = tileToWorld(tile, size);
  }
  assert.ok(moveVillager(world, a, [east]));
  assert.ok(moveVillager(world, b, [west]));
  let clearance = Infinity;
  let stepped = false;
  for (let i = 0; i < 100; i++) {
    const lastDistance = a.ground?.distance || 0;
    updateWorld(world, 0.017);
    const left = groundPosition(a);
    const right = groundPosition(b);
    clearance = Math.min(clearance, Math.hypot(left.x - right.x, left.y - right.y));
    assert.ok(walkable(world.collision, worldToTile(left, size)));
    assert.ok(walkable(world.collision, worldToTile(right, size)));
    if (a.animation === 'walk' && a.ground.distance > lastDistance) {
      assert.ok(Number.isInteger(villagerFrame(a, 4)));
      stepped = true;
    }
  }
  assert.ok(stepped && clearance > 3);
  assert.deepEqual(a.tile, east);
  assert.deepEqual(b.tile, west);
  const settledDistance = a.ground.distance;
  updateWorld(world, 1);
  assert.equal(a.ground.distance, settledDistance);
  startGameplay(world);
  for (const key of ['food', 'wood', 'stone', 'knowledge']) world.resources.add(key, 100);
  runUntil(world, () => world.state.villagers.some(villager => ['sit', 'talk'].includes(villager.animation)), 22);
});

test('resource changes publish only successful counter updates and preserve source yields', () => {
  const counters = { food: 1, wood: 0, stone: 0, knowledge: 0 };
  const manager = createResourceManager(counters, { food: 5 });
  const updates = [];
  const unsubscribe = manager.subscribe((...event) => updates.push(event));
  assert.equal(manager.remove('stone', 1), undefined);
  assert.equal(manager.add('food', 8), 5);
  assert.equal(manager.canAfford({ food: 5 }), true);
  assert.equal(manager.remove('food', 3), 2);
  unsubscribe();
  manager.add('wood', 2);
  assert.deepEqual(updates, [['food', 5], ['food', 2]]);
  const river = map.fishingSpots.find(spot => spot.waterBodyId === 'river_001');
  const fish = describeInteraction(river, assets);
  assert.equal(fish.resourceId, 'resource_fish_large');
  assert.deepEqual(fish.positions[0], { ...river.standPosition, facing: river.facing });
  assert.deepEqual(fish.waterTarget, river.waterTarget);
  assert.equal(describeInteraction(map.objects.find(object => object.type === 'tree'), assets).counter, 'wood');
});
