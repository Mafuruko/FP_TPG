import { describeInteraction } from './assets.js';
import { CLOCK_CONFIG, sampleWeather } from './climate.js';
import { findRoute, neighbors, tileToWorld, walkable, worldToTile } from './geometry.js';
import { emitGroundDust, groundContact, groundPosition, villagerGroundTuning } from './ground.js';
import { createWildFood, sampleFoodTrend } from './food-economy.js';
import { buildingRequirement, collectionHutIssue, construction, costLabel, createFarmPlots, economy, isStorage, landmarks, nearbyBuilding } from './progression.js';
import { applyTechnologyLevel, canWorkGarden, familyReadiness, familyRestRate, initializeTechnology, legacyTechnology, researchGoal, researchRate,
  technologies, technologyCost, technologyEffects, technologyIssue, technologyLevel, technologyNumerals, technologyPurchases } from './technology.js';
import { initializeVillagerProgress, initializeVillagerQuirks, jobSkill, promoteToChampion, skillBenefits, skillForJob,
  skillProgress, villagerSkills, villagerWorkTuning as tuning } from './villagers.js';
import { hasInheritedCurls, inheritVillagerGenetics, inheritedAppearance, initializeVillagerGenetics } from './villager-genetics.js';
import { createIslandEvents } from './island-events.js';
import { buildingPoints as worldBuildingPoints, buildingTile, moveVillager, previewPlacement, syncStorageLimits, villagerNavigationTile } from './world.js';
import { ensureStoryState, evaluateAchievementsAndChallenges, getSurvivalStage, STORY_CONFIG } from './story.js';
import { dailyFood, foodDemandMultiplier, foodIsUrgent, foodPerDay, foodSecurity, foodUse, illnessSeverity, initializeSurvival, phaseDuration, sourceCapacity, survival,
  treatmentEffects } from './survival.js';
import { BALANCE_CONFIG, computeSeasonState, createInitialAnimalEcology, dailyFishingChance, destroyRefundRate,
  difficultyScale, scaleDrop, seededRoll } from './balance.js';

const stages = ['foundation', 'p25', 'p50', 'p75', 'completed'];
const springLayout = 4;
const teaserShell = 'shell_white_clam';
const labels = {
  gather: 'Gathering food', chop: 'Cutting wood', mine: 'Gathering stone', build: 'Building',
  research: 'Researching', farm: 'Tending crops', fish: 'Fishing', heal: 'Healing',
  hunt: 'Hunting wildlife',
  inspect_encounter: 'Investigating a shoreline find',
  investigate: 'Investigating', family: 'Spending time together', collect: 'Collecting',
  mourn: 'Paying respects',
};
const reusableJobs = new Set(['gather', 'chop', 'mine', 'research', 'farm', 'fish']);
const jobAnimations = { family: 'talk', collect: 'gather', mourn: 'sit', hunt: 'chop' };
const holding = { food: 'berries', wood: 'log', stone: 'stone' };
const restReasons = { gather: 'gathering', chop: 'woodcutting', mine: 'gathering stone', build: 'building',
  research: 'researching', farm: 'farming', fish: 'fishing', hunt: 'hunting' };
const dropActions = {
  gather: ['Gather Food', 'resource_berries'], chop: ['Chop Wood', 'resource_wood_log'],
  mine: ['Mine Stone', 'resource_stone'], fish: ['Fish', 'resource_fish_small'],
  hunt: ['Hunt Wildlife', 'resource_berries'],
  farm: ['Tend Crops', 'icon_work'], build: ['Build', 'icon_build'], research: ['Research', 'icon_research'],
  heal: ['Heal', 'icon_health'], family: ['Spend Time Together', 'icon_love'],
  investigate: ['Investigate', 'icon_curious'], collect: ['Collect', 'icon_discovery'],
  mourn: ['Pay Respects', 'icon_love'],
};
const travelNames = {
  berry_bush: 'berry bush', palm_tree: 'palm', tree: 'tree', harvestable_rock: 'stone deposit',
  fishing_spot: 'fishing spot', campfire_site: 'campfire', spring: 'spring', cave_entrance: 'cave',
  waterfall: 'waterfall', garden: 'garden', bridge: 'bridge', monument: 'monument',
};

export function startGameplay(world) {
  const { state, map, assets, resources } = world;
  const { tileSize } = map.meta;
  const reveals = world.collectibleReveals = new Map();
  const listeners = new Set();
  const eventListeners = new Set();
  const camp = map.objects.find(object => object.type === 'campfire_site');
  const story = ensureStoryState(state);
  initializeTechnology(state);
  state.simulation ??= {
    nextNeeds: survival.mealInterval,
    nextCollectible: 8,
    nextIllness: survival.illnessCadence,
    nextVillager: 6,
  };
  const clock = state.simulation;
  initializeSurvival(state);
  const wildFood = createWildFood(world, reservedHaul);
  const islandEvents = createIslandEvents(world, { announce: eventNotice, inflictIllness, sheltered: stormSheltered,
    arrivalIssue, welcome: welcomeSurvivor, injure: eventInjury });
  let revision = 0;
  let reachableCollectibleTiles;
  const previewRoutes = new Map();
  let previewOrigin;
  let diagnosticsEnabled = false;
  const diagnostics = new Map();

  function track(villager, measure, amount = 1) {
    if (!diagnosticsEnabled) return;
    if (!diagnostics.has(villager.id)) diagnostics.set(villager.id, {});
    const record = diagnostics.get(villager.id);
    record[measure] = (record[measure] ?? 0) + amount;
  }

  function awardWork(villager, job, xp = 1) {
    const skill = skillForJob(job);
    if (!skill || xp <= 0) return;
    const before = skillProgress(villager, skill);
    villager.skills[job] = (villager.skills[job] || 0) + xp;
    track(villager, `XP · ${skill}`, xp);
    const after = skillProgress(villager, skill);
    if (before.tier === after.tier && before.level === after.level) return;
    track(villager, 'Skill levels gained', before.tier === after.tier ? after.level - before.level : 1);
    const name = villagerSkills[skill].label;
    if (before.tier !== after.tier) {
      announce(`${villager.name} reached ${after.rank.name} ${name}. ${skillBenefits(skill, after.rank)}.`);
      world.onSound?.('village/skill_level_up', villager.position);
      villager.reaction = { icon: 'skillup', expression: 'happy', until: state.time.seconds + 2 };
    } else {
      villager.reaction = { icon: 'skillup', until: state.time.seconds + 0.9 };
    }
  }

  function announce(message, options) {
    revision++;
    for (const listener of listeners) listener(message, options);
  }

  function emitEvent(type, payload = {}) {
    revision++;
    const event = { type, ...payload };
    for (const listener of eventListeners) listener(event);
  }

  function eventNotice(message, options) {
    announce(message, options?.auron ? { ...options, quiet: true } : options);
    emitEvent('island_event_update', { auron: options?.auron, noticeId: options?.encounterId ?? options?.choiceId });
  }

  function eventInjury(villager, damage, floor, cause) {
    villager.needs.health = Math.max(Math.min(floor, villager.needs.health), villager.needs.health - damage);
    villager.needs.energy = Math.max(0, villager.needs.energy - 15);
    if (villager.needs.health <= 0) killVillager(villager, cause);
    else {
      villager.recoveryUntil = Math.max(state.time.seconds + 24, villager.recoveryUntil || 0);
      villager.reaction = { icon: 'danger', until: state.time.seconds + 2 };
    }
  }

  function stormSheltered(villager) {
    if (villager.route.length) return false;
    const nearest = villagerNavigationTile(world, villager);
    const shelters = [
      ...camp.interactionPoints,
      ...state.buildings.filter(site => site.state === 'completed' && ['house', 'family_house'].includes(site.type)).flatMap(buildingPoints),
    ];
    return shelters.some(point => distance(point, nearest) <= 1);
  }

  function checkAchievements() {
    const unlocked = evaluateAchievementsAndChallenges(world);
    for (const item of unlocked) {
      const rewardNote = item.reward ? ` — ${item.reward}!` : '!';
      announce(`${item.isChallenge ? 'Challenge Complete' : 'Achievement Unlocked'}: ${item.title}${rewardNote}`);
      emitEvent('achievement', { achievement: item });
    }
    return unlocked;
  }

  function pay(cost = {}) {
    if (!resources.canAfford(cost)) return false;
    for (const [key, value] of Object.entries(cost)) resources.remove(key, value);
    return true;
  }

  function buildingAsset(building) {
    return assets.registry.get(`building:${building.type}_${building.state}`);
  }

  function buildingPoints(building) {
    return worldBuildingPoints(world, building);
  }

  function completeBuilding(type) {
    return state.buildings.find(building => building.type === type && building.state === 'completed');
  }

  function dockSupported(target) {
    const tile = target.standPosition || target.tile;
    return target.type === 'fishing_dock' || (map.waterBodyGrid[target.waterTarget?.y]?.[target.waterTarget?.x] === 'ocean_001'
      && nearbyBuilding(state, 'fishing_dock', tile, economy.dockRange));
  }

  function refreshCollision() {
    syncStorageLimits(world);
    world.collision = map.collisionGrid.map(row => row.slice());
    if (state.worldFlags.repair_bridge) for (const { x, y } of map.bridge.footprint) world.collision[y][x] = 0;
    if (state.worldFlags.light_cave) world.collision[23][18] = 0;
    if (state.worldFlags.open_waterfall_passage) world.collision[14][37] = 0;
    for (const object of map.objects) {
      if (state.objects[object.id]?.state !== 'gone') continue;
      const fp = object.footprint || { width: 1, height: 1 };
      for (let dy = 0; dy < fp.height; dy++) {
        for (let dx = 0; dx < fp.width; dx++) {
          const tx = object.tile.x + dx;
          const ty = object.tile.y - dy;
          const terrain = map.terrainGrid[ty]?.[tx];
          if (['grass', 'dirt', 'sand'].includes(terrain) && !map.waterBodyGrid[ty]?.[tx] && world.collision[ty]) {
            world.collision[ty][tx] = 0;
          }
        }
      }
    }
    for (const building of state.buildings) {
      const asset = buildingAsset(building);
      const meta = asset.metadata;
      for (const [x, y] of meta.collisionTiles) {
        const tile = buildingTile(building, asset, x, y);
        world.collision[tile.y][tile.x] = 1;
      }
      for (const [x, y] of meta.walkableTiles || []) {
        const tile = buildingTile(building, asset, x, y);
        world.collision[tile.y][tile.x] = 0;
      }
    }
    world.dockFishingPoints = state.buildings.filter(site => site.type === 'fishing_dock' && site.state === 'completed')
      .flatMap(site => buildingPoints(site).filter(point => walkable(world.collision, point)
        && map.waterBodyGrid[point.waterTarget.y]?.[point.waterTarget.x] === 'ocean_001').map(point => ({
        id: site.id, standPosition: point, waterTarget: point.waterTarget, requires: [],
      })));
    reachableCollectibleTiles = null;
    previewRoutes.clear();
  }

  function place(type, tile) {
    const cost = construction[type];
    const requirement = buildingRequirement(state, type);
    if (requirement) return requirement;
    const definition = assets.buildings.find(building => building.type === type);
    const preview = previewPlacement(world, definition, tile);
    if (!preview?.allowed) return preview?.reason || 'Choose a clear building footprint.';
    const key = point => `${point.x},${point.y}`;
    const footprint = new Set(preview.tiles.map(key));
    if (state.villagers.some(villager => footprint.has(key(villagerNavigationTile(world, villager))))) {
      return 'Wait until the villagers have cleared that footprint.';
    }
    const nextSiteId = state.buildings.reduce((largest, site) => Math.max(largest, Number(/^site_(\d+)$/.exec(site.id)?.[1] || 0)), 0) + 1;
    const site = { id: `site_${nextSiteId}`, type, tile, state: 'foundation', progress: 0,
      ...(preview.rotation && { rotation: preview.rotation }) };
    if (!resources.canAfford(cost)) return `You need ${costLabel(cost)}.`;
    if (protectedStone() > stoneSupply() - cost.stone || bridgeReserve() > accessibleStone() - cost.stone) {
      return 'Keep enough Stone in storage or accessible deposits to restore the island landmarks.';
    }
    if (!pay(cost)) return `You need ${costLabel(cost)}.`;
    state.buildings.push(site);
    refreshCollision();
    announce('Foundation placed. Drop a villager on it to start building.');
    world.onSound?.('ui/foundation_place', tileToWorld(tile, tileSize));
    return null;
  }

  function moveBuilding(siteId, tile, rotation) {
    const site = state.buildings.find(b => b.id === siteId);
    if (!site) return 'Fixed landmarks cannot be moved.';
    const definition = assets.buildings.find(b => b.type === site.type);
    const preview = previewPlacement(world, definition, tile, rotation ?? site.rotation, site.id);
    if (!preview?.allowed) return preview?.reason || 'Choose a clear footprint for this building.';
    const key = point => `${point.x},${point.y}`;
    const footprint = new Set(preview.tiles.map(key));
    if (state.villagers.some(villager => footprint.has(key(villagerNavigationTile(world, villager))))) {
      return 'Wait until villagers move clear of the new location.';
    }
    const oldTile = { ...site.tile };
    site.tile = { x: preview.origin.x, y: preview.origin.y };
    if (preview.rotation !== undefined) site.rotation = preview.rotation;
    else delete site.rotation;
    if (site.type === 'animal_pen') {
      const dx = (site.tile.x - oldTile.x) * tileSize;
      const dy = (site.tile.y - oldTile.y) * tileSize;
      for (const animal of state.wildlife) {
        if (animal.penId !== site.id) continue;
        animal.position = { x: animal.position.x + dx, y: animal.position.y + dy };
        animal.tile = worldToTile(animal.position, tileSize);
      }
    }
    for (const villager of state.villagers) {
      if (villager.work?.ref?.id === site.id || villager.work?.serviceId === site.id) {
        clearRoute(villager);
        stop(villager);
      }
    }
    refreshCollision();
    announce(`${definition.name} relocated at no cost.`);
    return null;
  }

  function destroyBuilding(siteId) {
    const index = state.buildings.findIndex(b => b.id === siteId);
    if (index < 0) return 'Fixed landmarks cannot be destroyed.';
    const site = state.buildings[index];
    const definition = assets.buildings.find(b => b.type === site.type);
    const cost = construction[site.type] || {};
    const refundRate = destroyRefundRate(state);
    if (site.state === 'completed') {
      const minCap = Math.max(map.villagerSpawns.length, state.villagers.length);
      if (site.type === 'house') state.world.populationCapacity = Math.max(minCap, state.world.populationCapacity - 3);
      if (site.type === 'family_house') state.world.populationCapacity = Math.max(minCap, state.world.populationCapacity - 2);
    }
    if (site.type === 'animal_pen') {
      for (const animal of state.wildlife.filter(a => a.penId === site.id)) releaseFromPen(site.id, animal.id, true);
    }
    for (const villager of state.villagers) {
      if (villager.work?.ref?.id === site.id || villager.work?.serviceId === site.id) {
        clearRoute(villager);
        stop(villager);
      }
      if (villager.preferredJob?.ref?.id === site.id) villager.preferredJob = null;
    }
    state.buildings.splice(index, 1);
    refreshCollision();
    if (site.type === 'collection_hut' && !completeBuilding('collection_hut')) keepOnlyTeaser();
    const refunded = {};
    for (const [key, amount] of Object.entries(cost)) {
      const back = Math.min(Math.floor(amount * refundRate), resources.space(key));
      if (back <= 0) continue;
      resources.add(key, back);
      refunded[key] = back;
    }
    const refundText = Object.keys(refunded).length ? ` Refunded ${costLabel(refunded)}.`
      : refundRate > 0 ? ' No room for a refund in storage.' : ' No resources refunded on this difficulty.';
    announce(`${definition?.name || site.type} destroyed.${refundText}`);
    return null;
  }

  function togglePath(tile) {
    if (!tile || !Number.isInteger(tile.x) || !Number.isInteger(tile.y)) return 'Choose a valid ground tile.';
    state.paths ??= [];
    const existingIndex = state.paths.findIndex(p => p.x === tile.x && p.y === tile.y);
    if (existingIndex >= 0) {
      state.paths.splice(existingIndex, 1);
      const refund = Math.floor((BALANCE_CONFIG.paths.cost.wood || 0) * destroyRefundRate(state));
      if (refund > 0) resources.add('wood', refund);
      revision++;
      return null;
    }
    if (!state.worldFlags.light_campfire) return 'Light the campfire before placing paths.';
    const terrain = map.terrainGrid[tile.y]?.[tile.x];
    if (!['grass', 'dirt', 'sand'].includes(terrain) || !walkable(world.collision, tile)) {
      return 'Paths can only be placed on clear walkable ground.';
    }
    if (!pay(BALANCE_CONFIG.paths.cost)) return `You need ${costLabel(BALANCE_CONFIG.paths.cost)} per path tile.`;
    state.paths.push({ x: tile.x, y: tile.y, style: state.abilities.advanced_construction ? 'stone' : 'dirt' });
    revision++;
    return null;
  }

  function penAnimals(siteId) {
    return state.wildlife.filter(animal => animal.penId === siteId);
  }

  function captureAnimalToPen(siteId, speciesKey) {
    const pen = state.buildings.find(b => b.id === siteId && b.type === 'animal_pen' && b.state === 'completed');
    if (!pen) return 'Complete the Animal Pen first.';
    if (!state.abilities.hunt) return 'Learn Hunting in Research first.';
    const inside = penAnimals(siteId);
    if (inside.length >= BALANCE_CONFIG.animals.penCapacity) return 'This Animal Pen is full.';
    const cfg = BALANCE_CONFIG.animals.huntable[speciesKey];
    if (!cfg || speciesKey === 'crab') return 'Choose a deer or rabbit to shelter.';
    const assetId = `wildlife_${speciesKey}`;
    const wild = state.wildlife.find(a => !a.penId && a.assetId === assetId);
    if (!wild) {
      if ((state.animalEcology.wildPool[speciesKey] ?? 0) <= 0) {
        return `No wild ${cfg.label.toLowerCase()}s remain on the island.`;
      }
      const id = `pen_animal_${state.animalEcology.nextPenAnimalId++}`;
      const cx = (pen.tile.x + 1.5) * tileSize;
      const cy = (pen.tile.y + 1.5) * tileSize;
      const asset = assets.registry.get(assetId);
      state.wildlife.push({
        id, assetId, penId: pen.id, tile: { x: pen.tile.x + 1, y: pen.tile.y + 1 },
        position: { x: cx, y: cy }, direction: 'left', animation: asset.idle, route: [],
        moves: state.animalEcology.nextPenAnimalId,
      });
    } else {
      wild.penId = pen.id;
      wild.route = [];
      delete wild.ecology;
      const cx = (pen.tile.x + 1.5) * tileSize;
      const cy = (pen.tile.y + 1.5) * tileSize;
      wild.position = { x: cx, y: cy };
      wild.tile = { x: pen.tile.x + 1, y: pen.tile.y + 1 };
    }
    state.animalEcology.wildPool[speciesKey] = Math.max(0, (state.animalEcology.wildPool[speciesKey] ?? 1) - 1);
    announce(`Brought a wild ${cfg.label.toLowerCase()} into the Animal Pen.`);
    return null;
  }

  function breedInPen(siteId, speciesKey) {
    const pen = state.buildings.find(b => b.id === siteId && b.type === 'animal_pen' && b.state === 'completed');
    if (!pen) return 'Animals can only be bred inside a completed Animal Pen.';
    const cfg = BALANCE_CONFIG.animals.huntable[speciesKey];
    if (!cfg || speciesKey === 'crab') return 'Choose a valid livestock species.';
    const inside = penAnimals(siteId);
    if (inside.length >= BALANCE_CONFIG.animals.penCapacity) return 'This Animal Pen is full.';
    const pair = inside.filter(a => a.assetId === `wildlife_${speciesKey}`);
    if (pair.length < 2) return `Keep at least 2 ${cfg.label.toLowerCase()}s in the pen to breed.`;
    if ((pen.breedReadyAt || 0) > state.time.seconds) {
      return 'Animals in this pen need time before breeding again.';
    }
    if (!pay({ food: cfg.breedFood })) return `Breeding ${cfg.label.toLowerCase()}s requires ${cfg.breedFood} Food.`;
    const id = `pen_animal_${state.animalEcology.nextPenAnimalId++}`;
    const assetId = `wildlife_${speciesKey}`;
    const asset = assets.registry.get(assetId);
    const cx = (pen.tile.x + 1.5) * tileSize;
    const cy = (pen.tile.y + 1.5) * tileSize;
    state.wildlife.push({
      id, assetId, penId: pen.id, tile: { x: pen.tile.x + 1, y: pen.tile.y + 1 },
      position: { x: cx, y: cy }, direction: 'right', animation: asset.idle, route: [],
      moves: state.animalEcology.nextPenAnimalId,
    });
    pen.breedReadyAt = state.time.seconds + cfg.breedCooldownSec;
    state.animalEcology.bred = (state.animalEcology.bred || 0) + 1;
    announce(`A new ${cfg.label.toLowerCase()} was bred in the Animal Pen!`);
    return null;
  }

  function releaseFromPen(siteId, animalId, silent = false) {
    const pen = state.buildings.find(b => b.id === siteId && b.type === 'animal_pen');
    const animal = state.wildlife.find(a => a.id === animalId && a.penId === siteId);
    if (!animal) return 'That animal is not in this pen.';
    const asset = assets.registry.get(animal.assetId);
    const gates = pen ? buildingPoints(pen).filter(pt => walkable(world.collision, pt)) : [];
    const exit = gates[0] || map.villagerSpawns.find(pt => walkable(world.collision, pt)) || { x: 20, y: 20 };
    delete animal.penId;
    animal.tile = { x: exit.x, y: exit.y };
    animal.position = tileToWorld(exit, tileSize);
    animal.route = [];
    if (Object.hasOwn(BALANCE_CONFIG.animals.huntable, asset.key)) {
      state.animalEcology.wildPool[asset.key] = (state.animalEcology.wildPool[asset.key] ?? 0) + 1;
    }
    if (!silent) announce(`Released a ${asset.key} outside the Animal Pen.`);
    return null;
  }

  const stoneDeposits = map.objects.filter(object => object.resource?.type === 'stone');
  let stoneAccess;
  function accessibleStone() {
    if (stoneAccess?.collision !== world.collision) {
      const start = map.villagerSpawns.find(tile => walkable(world.collision, tile));
      const root = start || camp.interactionPoints.find(tile => walkable(world.collision, tile));
      stoneAccess = { collision: world.collision, sources: root ? stoneDeposits.filter(source =>
        findRoute(world.collision, root, source.interactionPoints)) : [] };
    }
    return resources.get('stone') + stoneAccess.sources.reduce((total, source) => total + (state.objects[source.id].amount || 0), 0);
  }
  const bridgeReserve = () => ['unblock_spring', 'repair_bridge'].reduce((total, id) =>
    total + (state.worldFlags[id] ? 0 : landmarks[id].cost.stone), 0);
  const protectedStone = () => Object.entries(landmarks).reduce((total, [id, item]) =>
    total + (state.worldFlags[id] ? 0 : item.cost?.stone || 0), 0);
  const stoneSupply = () => resources.get('stone') + stoneDeposits.reduce((total, source) =>
    total + (state.objects[source.id].amount || 0), 0);

  function fishingRules(target) {
    const body = target.waterTarget && map.waterBodyGrid[target.waterTarget.y]?.[target.waterTarget.x];
    return economy.fishing[body] || economy.fishing.coast;
  }

  function fishingStock(target) {
    const stock = state.fishingStocks[target.id];
    return !stock || stock.readyAt <= state.time.seconds ? fishingRules(target).capacity : stock.remaining;
  }

  function fishAvailable(target) {
    return Math.max(0, fishingStock(target) - reservedHaul(target.id));
  }

  function fishPlan(target, points) {
    if (!state.abilities.fish) return { error: 'Unlock Farming III in Research first.' };
    if (!fishAvailable(target)) return { error: 'Fish are returning to this spot. Try another for now.' };
    return { job: 'fish', points, counter: 'food' };
  }

  function research(id, level) {
    const legacy = legacyTechnology[id];
    const branch = legacy?.id || id;
    const next = legacy?.level ?? level;
    const issue = technologyIssue(state, branch, next);
    if (issue) return issue;
    const tier = technologies[branch].levels[next - 1];
    applyTechnologyLevel(state, branch, next);
    pay({ knowledge: tier.cost });
    announce(`${technologies[branch].name} ${technologyNumerals[next - 1]} unlocked · ${tier.title}.`);
    emitEvent('research', { abilityId: tier.abilities?.[0], technologyId: branch, level: next });
    checkAchievements();
    return null;
  }

  function puzzleBlocked(puzzle) {
    return (puzzle.ability && !state.abilities[puzzle.ability])
      || puzzle.technology?.some(([id, level]) => technologyLevel(state, id) < level)
      || puzzle.flags?.some(flag => !state.worldFlags[flag])
      || !resources.canAfford(puzzle.cost || {});
  }

  function memberPoints(target) {
    const facings = ['left', 'right', 'up', 'down'];
    return neighbors.map((offset, i) => ({
      x: target.tile.x + offset.x, y: target.tile.y + offset.y, facing: facings[i],
    })).filter(point => walkable(world.collision, point));
  }

  function familyIssue(a, b) {
    if (a.lifeStage !== 'adult' || b.lifeStage !== 'adult') return 'Only adults can start a family.';
    if (a.sex === b.sex) return 'Starting a family needs a male and female adult.';
    const relatives = member => new Set([member.id, ...(member.relationships.parents || []).flatMap(id =>
      [id, ...(state.villagers.find(person => person.id === id)?.relationships.parents
        || state.graves.find(grave => grave.villagerId === id)?.family?.parents || [])])]);
    const aFamily = relatives(a);
    if ([...relatives(b)].some(id => aFamily.has(id))) return 'Close relatives cannot become partners.';
    if ((a.relationships.partner && a.relationships.partner !== b.id)
      || (b.relationships.partner && b.relationships.partner !== a.id)) return 'One of these villagers already has a partner.';
    if (a.illness || b.illness || a.needs.health < 75 || b.needs.health < 75
      || a.needs.hunger < 40 || b.needs.hunger < 40) return 'Both adults need to be healthy and fed first.';
    return null;
  }

  function familyOptions(a, b) {
    const issue = familyIssue(a, b);
    const familiarity = a.relationships.bonds?.[b.id]?.points || 0;
    if (issue) return { issue, familiarity };
    const partners = a.relationships.partner === b.id && b.relationships.partner === a.id;
    if (!partners && familiarity < familyReadiness(state)) {
      return { label: 'Spend Time Together', familiarity };
    }
    if (!completeBuilding('family_house')) return { issue: 'Build a Family House first.', familiarity, partners };
    const reserved = state.villagers.filter(member => member.pregnancy).length;
    if (a.pregnancy || b.pregnancy) return { issue: 'This family is expecting a baby.', familiarity, partners };
    if (state.villagers.length + reserved >= state.world.populationCapacity) return { issue: 'Build more housing first.', familiarity, partners };
    if (!partners) return { label: 'Become Partners', familiarity, partners };
    if (Math.max(a.familyAfter || 0, b.familyAfter || 0) > state.time.seconds) {
      return { issue: 'Give this family some time after the birth.', familiarity, partners };
    }
    const extra = foodPerDay(survival.hungerUse.baby + survival.pregnancyFood);
    const reserve = Math.ceil((dailyFood(state) + extra) * survival.familyReserve);
    return resources.get('food') >= reserve ? { label: 'Plan a Baby', reserve, familiarity, partners }
      : { issue: `Store ${reserve} Food to prepare for a baby.`, reserve, familiarity, partners };
  }

  function plan(target, villager, continuingJob) {
    const kind = target.kind;
    if (kind === 'encounter') return { job: 'inspect_encounter', points: mapFacingTile(target.tile),
      label: target.key === 'crates' ? 'Inspect Crate' : target.key === 'raft' ? 'Meet Survivor' : 'Investigate Find',
      icon: 'icon_curious', animation: 'investigate' };
    if (target.id === camp.id && state.islandEvents.storm) {
      return { job: 'rest_at_home', points: camp.interactionPoints, label: 'Shelter at Camp', animation: 'sit' };
    }
    if (kind === 'villager') {
      if (target.id === villager.id) return { error: 'Choose another villager.' };
      if (target.id === world.heldVillager) return { error: 'This villager is being carried.' };
      if (target.illness || target.needs.health < (continuingJob === 'heal' ? 100 : 75)) {
        return state.abilities.heal ? { job: 'heal', points: memberPoints(target) } : { error: 'Unlock Medicine II in Research first.' };
      }
      if (target.work?.manual && target.work.job !== 'family' || target.currentTask?.manual) {
        return { error: 'Let this villager finish their current order or give them a break first.' };
      }
      const { issue, label } = familyOptions(villager, target);
      return issue ? { error: issue } : { job: 'family', label, points: memberPoints(target) };
    }
    if (kind === 'grave') {
      return { job: 'mourn', points: mapFacingTile(target.tile), animation: 'sit' };
    }
    if (kind === 'wildlife') {
      const animal = state.wildlife.find(entry => entry.id === target.id);
      if (!animal) return { error: 'That animal is no longer nearby.' };
      if (animal.penId) return { error: 'Animals inside a pen are safe and cannot be hunted.' };
      const asset = assets.registry.get(animal.assetId);
      if (asset?.key === 'crab') return { error: 'Crabs are occasionally caught at coastal fishing spots.' };
      const cfg = BALANCE_CONFIG.animals.huntable[asset?.key];
      if (!cfg) return { error: 'This wildlife cannot be hunted.' };
      if (!state.abilities.hunt) return { error: 'Learn Hunting in Research first.' };
      return { job: 'hunt', points: mapFacingTile(animal.tile), counter: 'food', animation: 'chop', label: `Hunt ${cfg.label}` };
    }
    if (kind === 'collectible') {
      const issue = collectionHutIssue(state);
      if (issue) return { error: issue };
      const asset = assets.registry.get(target.assetId);
      if (!asset.interaction.eligibleLifeStages.includes(villager.lifeStage)) return { error: 'Choose a villager of a different age for this find.' };
      const points = mapFacingTile(target.tile);
      const grab = assets.villager.animations.collectGrab ? 'collectGrab' : 'gather';
      return { job: 'collect', points, animation: asset.category === 'butterfly' ? 'catch' : grab };
    }
    if (kind === 'building') {
      const points = buildingPoints(target);
      if (target.state !== 'completed') {
        const builders = state.villagers.filter(member => member.id !== villager.id && member.work?.job === 'build' && member.work.ref.id === target.id);
        return builders.length >= 2 ? { error: 'Two builders are already assigned here.' } : { job: 'build', points };
      }
      if (target.type === 'research_hut') {
        if (technologyPurchases(state) === 12) return { error: 'The village has completed all technology upgrades.' };
        const coworkers = state.villagers.filter(member => member.id !== villager.id && member.work?.job === 'research' && member.work.ref.id === target.id);
        const available = points.filter(point => !coworkers.some(member => {
          const station = member.route.at(-1) || member.tile;
          return station.x === point.x && station.y === point.y;
        }));
        return available.length ? { job: 'research', points: available } : { error: 'The research stations are occupied.' };
      }
      if (target.type === 'fishing_dock') return fishPlan(target, points.filter(point =>
        map.waterBodyGrid[point.waterTarget.y]?.[point.waterTarget.x] === 'ocean_001'));
      if (['house', 'family_house'].includes(target.type)) return { job: 'rest_at_home', points, animation: 'sleep', label: 'Rest at Home' };
      if (target.type === 'animal_pen') return { error: 'Open the Animal Pen panel to shelter, breed, or release animals.' };
      return { error: 'This building is complete.' };
    }
    if (target.puzzleId) {
      const puzzle = landmarks[target.puzzleId];
      if (!state.worldFlags[target.puzzleId]) {
        return puzzleBlocked(puzzle) ? { error: puzzle.hint }
          : { job: puzzle.job, points: target.interactionPoints, label: puzzle.dropLabel };
      }
      if (target.id === camp.id) {
        return { error: 'Assign an adult to a completed Research Hut to earn Tech Points.' };
      }
      return { error: 'This landmark has been restored.' };
    }
    if (kind === 'crop') {
      if (!state.abilities.farm) return { error: 'Unlock Farming II in Research first.' };
      if (!canWorkGarden(state)) return { error: 'Restore the garden before working the crop plots.' };
      if (reservedHaul(target.id)) return { error: 'This harvest is on its way to storage.' };
      if (target.growthAt > state.time.seconds) return { error: 'This plot is growing. Tend or harvest it when it is ready.' };
      const nextCrop = target.stage === 0 ? (target.plannedCrop || target.cropType) : target.cropType;
      if (target.stage === 0 && nextCrop === 'berry' && !target.berryEstablished && (state.world.berrySeeds || 0) < 1) {
        return { error: 'Gather wild berry bushes to obtain Berry Seeds before planting farmed berries.' };
      }
      return { job: 'farm', points: [target.tile], counter: 'food',
        label: target.stage === 0 ? 'Plant ' + nextCrop
          : target.stage === 3 ? 'Harvest ' + target.cropType : 'Tend ' + target.cropType };
    }
    const interaction = describeInteraction(target, assets);
    if (interaction.ability && !state.abilities[interaction.ability]) return { error: `Learn ${interaction.ability === 'fish' ? 'Fishing' : interaction.ability} in Research first.` };
    if (target.requires?.includes('bridge_repaired') && !state.worldFlags.repair_bridge) return { error: 'Repair the bridge to reach this fishing spot.' };
    if (target.requires?.includes('fishing_level_2') && jobSkill(villager, 'fish').tier === 0 && (villager.skills.fish || 0) < 3) {
      return { error: 'Gain Gathering rank or fish three hauls at a shallower spot first.' };
    }
    if (interaction.type === 'fish') return fishPlan(target, interaction.positions);
    if (interaction.type !== 'inspect') {
      const source = state.objects[target.id];
      if (target.type === 'mushroom' && (source.state === 'gone' || source.expiresAt <= state.time.seconds
        || continuingJob === 'gather' && villager.work?.mushroomAppearedAt !== source.appearedAt)) {
        return { error: 'This mushroom has disappeared.' };
      }
      if (source?.state === 'gone' || source?.amount === 0) return { error: 'This source is empty.' };
      if (interaction.counter && availableSupply(target.id) === 0) return { error: 'The remaining supplies are being hauled.' };
      if (target.type === 'mushroom') return { job: 'gather', points: mapFacingTile(target.tile), counter: 'food',
        label: source.variant === 'red' ? 'Pick Red Mushroom' : 'Pick Brown Mushroom' };
      return { job: interaction.type, points: interaction.positions, counter: interaction.counter };
    }
    return { points: interaction.positions };
  }

  function mapFacingTile(tile) {
    return [tile, ...memberPoints({ tile })];
  }

  function getTarget(ref) {
    const lookup = {
      building: state.buildings, villager: state.villagers, collectible: state.activeCollectibles,
      crop: state.crops, grave: state.graves, wildlife: state.wildlife,
    };
    const found = ref.kind === 'object' ? world.objects.get(ref.id)
      : ref.kind === 'encounter' ? (state.islandEvents.encounter?.id === ref.id ? state.islandEvents.encounter : null)
        : lookup[ref.kind]?.find(target => target.id === ref.id);
    return found && { ...found, kind: ref.kind };
  }

  function assignmentIssue(villager, action) {
    if (action.error) return action.error;
    if (villager.lifeStage === 'baby' || (villager.lifeStage === 'child'
      && action.job && !['gather', 'collect', 'fish', 'mourn', 'rest_at_home', 'inspect_encounter'].includes(action.job))) return 'This villager is too young for that job.';
    if (villager.carryingBaby && action.job && action.job !== 'rest_at_home' && !survival.newbornJobs.has(action.job)) return 'This caregiver can only do light work while carrying a newborn.';
    if (action.job && (villager.needs.health < 30 || illnessSeverity(villager) === 'critical')) return 'This villager needs care before working.';
    if (action.job === 'heal' && (villager.illness || villager.needs.health < 65)) return 'Choose a healthy adult to provide treatment.';
    return null;
  }

  function interaction(villager, ref, continuingJob) {
    const target = getTarget(ref);
    if (!target) return { issue: ref.kind === 'collectible' && ref.id.startsWith('preview_')
      ? 'This find is a developer preview.' : 'That target is no longer available.' };
    const storage = target.kind === 'building' && isStorage(target);
    if (villager.work?.phase === 'deliver' && (target.id === camp.id || storage)) {
      const points = storage ? buildingPoints(target) : camp.interactionPoints;
      return { target, delivery: true, action: { points, label: 'Deliver Supplies', icon: 'icon_done' } };
    }
    const action = plan(target, villager, continuingJob);
    const counter = action.job === 'farm' && target.stage < 3 ? null : action.counter;
    return { target, action, issue: assignmentIssue(villager, action) || (counter && resources.space(counter) === 0
      ? `${counter[0].toUpperCase() + counter.slice(1)} storage is full.` : null) };
  }

  function actionFeedback(action) {
    const [label, icon] = dropActions[action.job] || [];
    return { label: action.label ?? label, icon: action.icon ?? icon };
  }

  function travelLabel(target) {
    const name = target.name || travelNames[target.type]
      || (target.kind === 'building' && buildingAsset(target).metadata.name)
      || (target.kind === 'collectible' && assets.registry.get(target.assetId).name)
      || target.cropType || target.type?.replaceAll('_', ' ') || 'target';
    return `Going to ${name}`;
  }

  function setAssignment(villager, target, ref, action, remember) {
    reveals.delete(villager.id);
    endConversation(villager);
    villager.appearance.heldObject = 'none';
    villager.retryAt = 0;
    villager.leisure = null;
    villager.workBreak = false;
    villager.resting = null;
    villager.snakeFlee = false;
    if (remember || villager.reaction?.icon !== 'skillup' || villager.reaction.until <= state.time.seconds) villager.reaction = null;
    villager.work = action.job ? {
      ref, job: action.job, phase: 'approach', counter: action.counter, animation: action.animation,
      manual: remember, walkLabel: travelLabel(target),
      workLabel: action.job === 'family' || target.type === 'mushroom' ? action.label
        : target.type === 'berry_bush' ? 'Gathering berries' : target.type === 'palm_tree' ? 'Gathering coconuts' : labels[action.job],
    } : null;
    if (target.type === 'mushroom' && villager.work) villager.work.mushroomAppearedAt = state.objects[target.id].appearedAt;
    const repeatable = reusableJobs.has(action.job) && !target.puzzleId && target.type !== 'mushroom';
    const routine = repeatable ? { ref, job: action.job, counter: action.counter } : null;
    if (remember) {
      villager.preferredJob = villager.workPreference === 'rest' ? null : routine;
      villager.routine = null;
    } else if (!villager.preferredJob) villager.routine = routine;
  }

  function assign(villager, ref, remember = true) {
    const { target, action, issue, delivery } = interaction(villager, ref);
    if (issue) return issue;
    if (!moveVillager(world, villager, action.points || [], ref.id)) return 'No reachable interaction point.';
    delete villager.holdStillUntil;
    if (delivery) {
      villager.work.manual = remember;
      villager.activity = 'Carrying supplies';
      if (villager.route.length) villager.animation = 'carry';
      return null;
    }
    setAssignment(villager, target, ref, action, remember);
    track(villager, remember ? 'Manual assignments' : 'Autonomous assignments');
    if (villager.currentTask) villager.currentTask.manual = remember;
    villager.activity = villager.route.length ? travelLabel(target) : 'Idle';
    if (villager.route.length) villager.animation = villager.lifeStage === 'baby' ? 'crawl' : 'walk';
    return null;
  }

  function canReach(villager, point, cached) {
    if (!walkable(world.collision, point)) return false;
    const start = villagerNavigationTile(world, villager);
    if (!cached) return Boolean(findRoute(world.collision, start, [point]));
    const origin = `${start.x},${start.y}`;
    if (origin !== previewOrigin || previewRoutes.size >= 64) {
      previewOrigin = origin;
      previewRoutes.clear();
    }
    const key = `${point.x},${point.y}`;
    if (!previewRoutes.has(key)) previewRoutes.set(key, Boolean(findRoute(world.collision, start, [point])));
    return previewRoutes.get(key);
  }

  function inspectTarget(villager, ref, preview = true) {
    const { target, action, issue } = interaction(villager, ref);
    if (issue) return { issue };
    if (preview && !action.points?.some(point => canReach(villager, point, true))) return { issue: 'No reachable interaction point.' };
    return { target, ...actionFeedback(action) };
  }

  function land(villager, tile) {
    reveals.delete(villager.id);
    endConversation(villager);
    delete villager.holdStillUntil;
    villager.tile = { x: tile.x, y: tile.y };
    villager.position = tileToWorld(tile, tileSize);
    villager.route = [];
    villager.currentTask = null;
    villager.previousStep = null;
    villager.appearance.heldObject = 'none';
    villager.work = null;
    villager.animation = 'idle';
    villager.activity = 'Idle';
    villager.retryAt = state.time.seconds + 2;
    villager.leisure = null;
    villager.workBreak = false;
    villager.resting = null;
    villager.snakeFlee = false;
    villager.reaction = null;
    const ground = groundContact(villager);
    ground.x = ground.y = ground.vx = ground.vy = 0;
    villager.landedAt = state.time.seconds;
    emitGroundDust(world, villager.position, 0, 0, 4);
    const facing = { up: 'back', down: 'front', left: 'left', right: 'right' };
    if (tile.facing) villager.direction = facing[tile.facing];
  }

  function inspectDrop(villager, tile, ref, preview = false) {
    if (villager.lifeStage === 'baby') return { issue: 'Babies stay with their caregiver or in the nursery.' };
    const { target, action, issue, delivery } = ref ? interaction(villager, ref) : {};
    if (!target) {
      if (ref) return { issue };
      return canReach(villager, tile, preview) ? { tile }
        : { issue: 'Choose reachable ground to put this villager down.' };
    }
    const candidates = action.points || target.interactionPoints
      || (target.kind === 'villager' ? memberPoints(target) : target.kind === 'building' ? buildingPoints(target) : [target.tile || target.standPosition].filter(Boolean));
    const closest = [...candidates].sort((a, b) => distance(a, tile) - distance(b, tile))
      .find(point => canReach(villager, point, preview));
    if (!closest) return { issue: issue || 'No reachable interaction point.' };
    return { tile: closest, target, action, issue, delivery, ...(!issue ? actionFeedback(action) : {}) };
  }

  function drop(villager, tile, ref) {
    const { tile: landing, target, action, issue, delivery } = inspectDrop(villager, tile, ref);
    if (!landing) {
      if (villager.work?.phase === 'deliver' && !villager.route.length) cancelPickup(villager);
      villager.reaction = { icon: 'question', until: state.time.seconds + 0.9 };
      return issue;
    }
    const work = villager.work;
    land(villager, landing);
    if (delivery) {
      villager.work = work;
      villager.appearance.heldObject = holding[work.counter];
      deliver(villager);
      return null;
    }
    if (issue || !action?.job) {
      const friendly = !issue && state.villagers.some(member => member !== villager
        && distance(member.tile, villager.tile) <= 1) && villager.appearance.seed % 3 === 0;
      villager.reaction = { icon: friendly ? 'happy' : 'question', until: state.time.seconds + 1.1 };
      return issue ?? null;
    }
    setAssignment(villager, target, ref, action, true);
    track(villager, 'Manual assignments');
    beginWork(villager);
    const curious = villager.quirks.includes('curious');
    const expression = ['chop', 'mine', 'build'].includes(action.job) ? 'focused'
      : curious && ['research', 'investigate'].includes(action.job) ? 'happy'
        : action.job === 'gather' && villager.appearance.seed % 3 !== 0 ? 'happy' : null;
    if (expression) villager.reaction = { expression, until: state.time.seconds + 0.8 };
    return null;
  }

  function stop(villager) {
    reveals.delete(villager.id);
    endConversation(villager);
    villager.work = null;
    villager.preferredJob = null;
    villager.routine = null;
    villager.workBreak = false;
    villager.resting = null;
    villager.snakeFlee = false;
    villager.reaction = null;
    villager.appearance.heldObject = 'none';
    villager.activity = 'Idle';
    villager.leisure = null;
    if (!villager.route.length) villager.animation = 'idle';
  }

  function move(villager, tile) {
    if (villager.lifeStage === 'baby') return 'Babies stay with their caregiver or in the nursery.';
    if (!moveVillager(world, villager, [tile])) return 'That tile is blocked or unreachable.';
    delete villager.holdStillUntil;
    stop(villager);
    if (villager.currentTask) villager.currentTask.manual = true;
    if (villager.route.length) {
      villager.activity = 'Walking';
      villager.animation = villager.lifeStage === 'baby' ? 'crawl' : 'walk';
    }
    return null;
  }

  function clearRoute(villager) {
    const tile = worldToTile(villager.position, tileSize);
    if (walkable(world.collision, tile)) villager.tile = tile;
    villager.route = [];
    villager.currentTask = null;
    villager.previousStep = null;
  }

  function pickUp(villager) {
    const delivery = villager.work?.phase === 'deliver' ? villager.work : null;
    const held = villager.appearance.heldObject;
    const sleepy = villager.animation === 'sleep';
    clearRoute(villager);
    delete villager.holdStillUntil;
    stop(villager);
    if (delivery) {
      villager.work = delivery;
      villager.appearance.heldObject = held;
    }
    return sleepy;
  }

  function cancelPickup(villager) {
    stop(villager);
    villager.retryAt = state.time.seconds + 2;
  }

  function cancelCommand(villager, issue) {
    const manual = villager.currentTask?.manual || villager.work?.manual;
    const repeat = villager.preferredJob && villager.work?.ref.id === villager.preferredJob.ref.id;
    const { preferredJob, routine } = villager;
    clearRoute(villager);
    stop(villager);
    if (repeat) Object.assign(villager, { preferredJob, routine });
    villager.retryAt = state.time.seconds + tuning.retrySeconds;
    track(villager, 'Unavailable commands');
    if (manual) {
      villager.activity = issue;
      announce(`${villager.name}: ${issue}`);
    }
  }

  function prepareMovement(villager) {
    if (villager.snakeFlee) {
      if (!walkable(world.collision, villager.route[0])) clearRoute(villager);
      return;
    }
    const { work, currentTask } = villager;
    const blocked = !walkable(world.collision, villager.route[0]);
    let approach;
    if (!villager.resting && !work?.serviceId && work?.phase === 'approach' && (blocked || !(work.checkAt > state.time.seconds))) {
      work.checkAt = state.time.seconds + 0.25;
      approach = interaction(villager, work.ref, work.job);
      if (approach.issue || approach.action.job !== work.job) {
        cancelCommand(villager, approach.issue || 'That task is no longer available.');
        return;
      }
      const destination = villager.route.at(-1);
      if (approach.action.points.some(point => point.x === destination.x && point.y === destination.y) && !blocked) return;
      if (work.ref.kind === 'villager' && !allowMovingTargetRetry(villager)) return;
    } else if (!blocked) return;
    track(villager, 'Repaths');
    const destinations = work?.serviceId ? [work.station] : approach ? approach.action.points : work?.phase === 'deliver' ? deliveryPoints()
      : [currentTask?.destination || villager.route.at(-1)];
    if (!moveVillager(world, villager, destinations, currentTask?.targetId)) {
      if (villager.resting) {
        clearRoute(villager);
        villager.resting.sheltered = false;
      } else cancelCommand(villager, 'Cannot reach the destination.');
    } else if (villager.currentTask) {
      villager.currentTask.manual = currentTask?.manual;
      if (!approach) villager.currentTask.facing = currentTask?.facing ?? null;
    }
  }

  function allowMovingTargetRetry(villager) {
    villager.work.repaths = (villager.work.repaths ?? 0) + 1;
    if (villager.work.repaths <= 8) return true;
    cancelCommand(villager, 'The villager moved away.');
    return false;
  }

  function holdStill(villager, duration = STORY_CONFIG.holdStillDurationSec) {
    if (!villager) return false;
    clearRoute(villager);
    endConversation(villager);
    villager.leisure = null;
    villager.animation = 'idle';
    villager.activity = `Hold Position (${Math.ceil(duration)}s)`;
    villager.holdStillUntil = state.time.seconds + duration;
    const contact = groundContact(villager);
    contact.x = contact.y = contact.vx = contact.vy = 0;
    revision++;
    return true;
  }

  function releaseHold(villager) {
    delete villager.holdStillUntil;
    villager.retryAt = state.time.seconds;
    if (villager.work?.phase === 'deliver' && !moveVillager(world, villager, deliveryPoints())) {
      cancelCommand(villager, 'Cannot reach storage.');
    }
    if (!villager.route.length) villager.activity = 'Idle';
  }

  function setWorkPreference(villager, preference) {
    if (!['auto', 'rest'].includes(preference) && !Object.hasOwn(villagerSkills, preference)) return false;
    clearRoute(villager);
    stop(villager);
    delete villager.holdStillUntil;
    villager.workPreference = preference;
    villager.retryAt = state.time.seconds;
    villager.activity = preference === 'rest' ? 'Taking it easy' : 'Looking for work';
    revision++;
    return true;
  }

  function promoteChampion(villagerId) {
    if (!state.achievements.challenge_speedrun) return 'Complete the Speedrun Legend challenge (<100 days) first.';
    if (state.challenges?.championVillagerId) return 'A village Champion has already been promoted.';
    const villager = state.villagers.find(v => v.id === villagerId);
    if (!villager) return 'Choose a living villager to promote.';
    promoteToChampion(villager);
    state.challenges.championVillagerId = villager.id;
    announce(`${villager.name} ascended as Island Champion — Max Stats & 10x Speed!`);
    emitEvent('challenge_reward', { challengeId: 'challenge_speedrun', villager });
    return null;
  }

  function applyPuzzle(target, villager) {
    const { puzzleId } = target;
    const puzzle = landmarks[puzzleId];
    if (state.worldFlags[puzzleId] || puzzleBlocked(puzzle) || !pay(puzzle.cost)) return;
    state.worldFlags[puzzleId] = true;
    state.objects[target.id].state = puzzle.state;
    state.objects[target.id].art = puzzle.art;
    if (puzzleId === 'light_campfire') story.campLitAt ??= state.time.seconds;
    if (puzzleId === 'unblock_spring' && !state.crops.length) state.crops = createFarmPlots(map);
    if (puzzleId === 'restore_monument') state.achievements.island_restored = true;
    refreshCollision();
    announce(puzzleId === 'repair_bridge' ? 'The bridge is open. Explore the eastern island.'
      : puzzleId === 'restore_monument' ? 'The ancient monument is restored. Your village can keep growing.'
        : `${villager.name} finished: ${puzzle.label}.`);
    emitEvent('landmark', { puzzleId, villager, object: target });
    checkAchievements();
    return true;
  }

  function updateSpringLayout() {
    if (state.world.springLayout === springLayout) return;
    const spring = map.objects.find(object => object.type === 'spring');
    const restored = state.worldFlags[spring.puzzleId];
    const springState = restored ? 'clear' : 'blocked';
    Object.assign(state.objects[spring.id], { state: springState, art: spring.states[springState] });

    const { tile, footprint } = spring;
    const covers = point => point.x >= tile.x && point.x < tile.x + footprint.width
      && point.y <= tile.y && point.y > tile.y - footprint.height;
    const banks = spring.interactionPoints.filter(point => walkable(world.collision, point));
    function relocate(entity) {
      if (!covers(entity.tile) && (!entity.position || !covers(worldToTile(entity.position, tileSize)))) return false;
      const bank = banks.reduce((nearest, point) =>
        distance(entity.tile, point) < distance(entity.tile, nearest) ? point : nearest);
      entity.tile = { x: bank.x, y: bank.y };
      entity.position = tileToWorld(bank, tileSize);
      return true;
    }

    for (const item of [...(state.activeCollectibles ?? []), ...state.graves]) relocate(item);
    for (const villager of state.villagers) {
      const relocated = relocate(villager);
      if (relocated) {
        villager.previousStep = null;
        const contact = groundContact(villager);
        contact.x = contact.y = contact.vx = contact.vy = 0;
      }
      const springJob = villager.work?.ref?.id === spring.id;
      const destination = villager.route.at(-1);
      if (springJob) {
        if (!restored && moveVillager(world, villager, banks, spring.id)) {
          villager.work.phase = 'approach';
          continue;
        }
      } else {
        if (!destination || (!relocated && !villager.route.some(covers))) continue;
        const task = villager.currentTask;
        if (moveVillager(world, villager, [destination], task?.targetId)) {
          if (villager.currentTask) villager.currentTask.facing = task?.facing ?? null;
          continue;
        }
      }
      villager.route = [];
      villager.currentTask = null;
      villager.work = null;
      villager.appearance.heldObject = 'none';
      villager.animation = 'idle';
      villager.activity = 'Idle';
    }
    state.world.springLayout = springLayout;
  }

  function build(target) {
    const site = state.buildings.find(building => building.id === target.id);
    if (site.state === 'completed') return false;
    site.progress++;
    site.state = stages[site.progress];
    if (site.state !== 'completed') return true;
    if (site.type === 'house') state.world.populationCapacity += 3;
    if (site.type === 'family_house') state.world.populationCapacity += 2;
    refreshCollision();
    const [door] = buildingPoints(site);
    if (door) emitGroundDust(world, tileToWorld(door, tileSize), 0, 0, 5);
    if (site.type === 'collection_hut') {
      awardCollectionMilestones();
      if (state.buildings.filter(building => building.type === 'collection_hut' && building.state === 'completed').length === 1) {
        keepOnlyTeaser();
        spawnCollectible();
        clock.nextCollectible = state.time.seconds + 17;
      }
    }
    announce(`${assets.buildings.find(building => building.type === site.type).name} completed.`);
    emitEvent('building', { building: site });
    checkAchievements();
    return false;
  }

  function childGenetics(villager, partnerGenetics, seed) {
    return inheritVillagerGenetics(initializeVillagerGenetics(villager), partnerGenetics, seed);
  }

  function spawnChild(villager, partner, { planned = false, genetics, rememberedParent, partnerId = partner?.id } = {}) {
    const index = clock.nextVillager++;
    const { name, direction, ...appearance } = assets.generateVillager(8100 + index, { stage: 'baby' });
    genetics ??= childGenetics(villager, partner ? initializeVillagerGenetics(partner) : rememberedParent?.genetics, 8100 + index);
    Object.assign(appearance, inheritedAppearance(genetics));
    const id = `villager_${String(index).padStart(3, '0')}`;
    const homePoints = state.buildings.filter(site => site.type === 'family_house' && site.state === 'completed').flatMap(buildingPoints);
    const nursery = findRoute(world.collision, villagerNavigationTile(world, villager), homePoints)?.target || villager.tile;
    const tile = { ...villagerNavigationTile(world, villager) };
    const parents = [villager.id, partnerId].filter(Boolean);
    const newborn = {
      id, name, age: 0, lifeStage: 'baby', sex: index % 2 ? 'female' : 'male', appearance, genetics, direction, animation: 'idle',
      tile, position: tileToWorld(tile, tileSize), currentTask: null, route: [], preferredJob: null,
      needs: { hunger: 90, energy: 100, health: 100 }, skills: {}, relationships: { parents },
      stageSince: state.time.seconds, stageAge: 0, development: 'carried', caregiverId: villager.id,
      nursery: { ...nursery }, founder: false,
    };
    state.villagers.push(newborn);
    initializeVillagerQuirks(newborn);
    initializeVillagerProgress(newborn);
    for (const parent of [villager, partner].filter(Boolean)) {
      (parent.relationships.children ??= []).push(id);
      if (planned) parent.familyAfter = state.time.seconds + survival.familyCooldown * (technologyEffects(state, 'fertility').familyCooldown ?? 1);
      parent.reaction = { icon: 'love', expression: 'happy', until: state.time.seconds + 3 };
    }
    updateCaregivers();
    story.birthCount = (story.birthCount || 0) + 1;
    announce(partner ? `${villager.name} and ${partner.name} welcomed ${name}.` : `${villager.name} welcomed ${name}.`);
    emitEvent('birth', { baby: newborn, parents: [villager, partner].filter(Boolean) });
    return newborn;
  }

  function deepenBond(a, b) {
    if (familyIssue(a, b) || a.relationships.partner === b.id) return false;
    const saved = a.relationships.bonds?.[b.id];
    if (saved?.after > state.time.seconds || saved?.points >= familyReadiness(state)) return false;
    const bond = { points: (saved?.points || 0) + 1, after: state.time.seconds + survival.familiarityCooldown };
    (a.relationships.bonds ??= {})[b.id] = { ...bond };
    (b.relationships.bonds ??= {})[a.id] = { ...bond };
    revision++;
    return true;
  }

  function planFamily(villager, target, action) {
    const partner = state.villagers.find(member => member.id === target.id);
    if (!partner) return;
    const { issue, label } = familyOptions(villager, partner);
    if (issue || action && action !== label) return;
    if (label === 'Spend Time Together') {
      if (deepenBond(villager, partner)) announce(`${villager.name} and ${partner.name} are getting closer.`);
    } else if (label === 'Become Partners') {
      villager.relationships.partner = partner.id;
      partner.relationships.partner = villager.id;
      for (const parent of [villager, partner]) parent.reaction = { icon: 'love', expression: 'happy', until: state.time.seconds + 3 };
      announce(`${villager.name} and ${partner.name} became partners.`);
      world.onSound?.('village/partner_bond', villager.position);
      revision++;
    } else if (label === 'Plan a Baby') {
      const [mother, otherParent] = villager.sex === 'female' ? [villager, partner] : [partner, villager];
      const startedAt = state.time.seconds;
      const seed = Math.round(startedAt * 1000) + Math.imul(mother.appearance.seed, 31) + Math.imul(otherParent.appearance.seed, 131);
      const genetics = childGenetics(mother, initializeVillagerGenetics(otherParent), seed);
      mother.pregnancy = { partnerId: otherParent.id, startedAt, dueAt: startedAt + survival.pregnancySeconds, genetics };
      announce(`${mother.name} is expecting a baby.`);
      emitEvent('pregnancy', { villager: mother });
    }
  }

  function settlerOptions() {
    const grown = state.villagers.filter(member => member.lifeStage === 'adult' && member.relationships.parents?.length);
    const available = grown.find(member => !member.relationships.partner);
    if (!story.generationalMilestone && !grown.length) return { issue: 'Welcome settlers after an island-born child reaches adulthood.' };
    const capacity = state.world.populationCapacity - state.villagers.length - state.villagers.filter(member => member.pregnancy).length;
    if (!completeBuilding('family_house') || capacity < 1) return { issue: 'A finished Family House and an open space are needed.' };
    if (clock.nextSettlerAt > state.time.seconds) return { issue: 'The last arrival is still settling in.' };
    const reserve = Math.ceil((dailyFood(state) + foodPerDay(survival.hungerUse.adult)) * survival.familyReserve);
    if (state.resources.food < reserve) return { issue: `Store ${reserve} Food before welcoming a settler.`, reserve };
    return { reserve, sex: available?.sex === 'female' ? 'male' : 'female' };
  }

  function welcomeSettler() {
    const { issue, sex } = settlerOptions();
    if (issue) return issue;
    const index = clock.nextVillager++;
    const id = `villager_${String(index).padStart(3, '0')}`;
    const { name, direction, ...appearance } = assets.generateVillager(13400 + index, { stage: 'adult' });
    const tile = map.villagerSpawns.find(point => walkable(world.collision, point))
      || state.villagers.find(member => member.lifeStage === 'adult').tile;
    const settler = {
      id, name, direction, appearance, sex, age: 22, lifeStage: 'adult', animation: 'idle',
      tile: { ...tile }, position: tileToWorld(tile, tileSize), route: [], currentTask: null, preferredJob: null,
      stageSince: state.time.seconds, stageAge: 22, founder: false, relationships: {}, skills: {},
      needs: { hunger: 85, energy: 95, health: 100 },
    };
    initializeVillagerQuirks(settler);
    initializeVillagerProgress(settler);
    initializeVillagerGenetics(settler);
    state.villagers.push(settler);
    clock.nextSettlerAt = state.time.seconds + survival.settlerCooldown;
    announce(name + ' arrived on the beach and joined the village.');
    emitEvent('settler', { villager: settler });
    return null;
  }

  function availableGuardian() {
    return state.villagers.find(member => ['adult', 'elder'].includes(member.lifeStage)
      && member.needs.health >= 65 && !member.illness && !member.carryingBaby && member.id !== world.heldVillager);
  }

  function arrivalIssue(item) {
    const reserved = state.villagers.filter(member => member.pregnancy).length;
    if (state.villagers.length + reserved >= state.world.populationCapacity) return 'Build a home to make room for them.';
    if (item.lifeStage === 'baby' && !availableGuardian()) return 'A healthy adult needs to be free to carry the baby.';
    return null;
  }

  function welcomeSurvivor(item) {
    const { name, direction, ...appearance } = assets.generateVillager(item.seed, { stage: item.lifeStage });
    const stageAge = { baby: 0, child: 8, adult: 23, elder: 66 }[item.lifeStage];
    const guardian = item.lifeStage === 'baby' ? availableGuardian() : null;
    const tile = guardian ? villagerNavigationTile(world, guardian) : item.tile;
    const survivor = {
      id: `villager_${String(clock.nextVillager++).padStart(3, '0')}`, name, direction, appearance, sex: item.sex,
      lifeStage: item.lifeStage, age: stageAge, stageAge, stageSince: state.time.seconds, founder: false,
      tile: { ...tile }, position: tileToWorld(tile, tileSize), route: [], currentTask: null, preferredJob: null,
      animation: 'idle', relationships: guardian ? { guardian: guardian.id } : {}, skills: item.lifeStage === 'elder' ? { research: 5 } : {},
      needs: { hunger: 72, energy: 65, health: 90 },
    };
    if (guardian) Object.assign(survivor, { development: 'carried', caregiverId: guardian.id, nursery: { ...guardian.tile } });
    initializeVillagerQuirks(survivor);
    initializeVillagerProgress(survivor);
    initializeVillagerGenetics(survivor);
    state.villagers.push(survivor);
    updateCaregivers();
    return survivor;
  }

  function collect(villager, target) {
    const index = state.activeCollectibles.findIndex(item => item.id === target.id);
    if (index < 0) return;
    state.activeCollectibles.splice(index, 1);
    const entry = state.collectionProgress[target.assetId];
    entry.discoveryCount++;
    const firstDiscovery = !entry.discovered;
    if (firstDiscovery) {
      entry.discovered = true;
      entry.firstDiscoveredAt = state.time.day;
    }
    const firstEver = firstDiscovery && Object.values(state.collectionProgress).filter(item => item.discovered).length === 1;
    const asset = assets.registry.get(target.assetId);
    villager.activity = `Showing ${asset.name}`;
    villager.animation = 'idle';
    reveals.set(villager.id, { assetId: asset.id, age: 0, duration: 1.9 });
    if (firstDiscovery) announce(`Discovered ${asset.name}.`);
    emitEvent('collectible', { assetId: asset.id, villagerId: villager.id, position: villager.position, firstEver });
    if (firstDiscovery) checkAchievements();
    if (firstDiscovery) awardCollectionMilestones();
  }

  function collectionMilestones() {
    return [...collectionCategories].map(([category, items]) => ({
      category, discoveries: items.filter(item => state.collectionProgress[item.id].discovered).length,
      goal: items.length, claimed: Boolean(state.collectionRewards[category]),
    }));
  }

  const collectionCategories = new Map();
  for (const item of assets.collectibles) {
    if (!collectionCategories.has(item.category)) collectionCategories.set(item.category, []);
    collectionCategories.get(item.category).push(item);
  }

  function awardCollectionMilestones() {
    if (!completeBuilding('collection_hut')) return;
    for (const item of collectionMilestones()) {
      if (item.claimed || item.discoveries < item.goal) continue;
      state.collectionRewards[item.category] = true;
      resources.add('knowledge', economy.collectionReward);
      announce(`Collection complete. Earned ${economy.collectionReward} Tech Points.`);
      world.onSound?.('village/collection_complete');
    }
  }

  function configureCrop(id, type) {
    const crop = state.crops.find(item => item.id === id);
    if (!crop || !Object.hasOwn(economy.crops, type)) return false;
    crop.plannedCrop = type;
    return true;
  }

  function lessonIssue(teacher, learner, skill) {
    if (!Object.hasOwn(villagerSkills, skill)) return 'Choose a skill.';
    if (!teacher || !learner || teacher === learner || !['adult', 'elder'].includes(teacher.lifeStage)
      || learner.lifeStage === 'baby' || learner.lifeStage === 'child' && skill !== 'gathering') return 'Choose an adult or elder teacher and an eligible learner.';
    const rank = skillProgress(teacher, skill).tier;
    if (rank < 1 || skillProgress(learner, skill).tier >= rank) return 'The teacher needs a higher rank, at least Adept.';
    if ((learner.mentoredXp?.[skill] || 0) >= economy.lessonLimit) return 'This learner has used their lessons for this skill.';
    if (learner.lessonAfter > state.time.seconds) return 'This learner needs a break between lessons.';
    return null;
  }

  function startService(kind, siteId, firstId, secondId, skill, manual = true) {
    const school = kind === 'school';
    if (!school && kind !== 'healing_hut') return 'Choose a school or clinic.';
    const site = state.buildings.find(item => item.id === siteId && item.type === kind && item.state === 'completed');
    const first = state.villagers.find(member => member.id === firstId);
    const second = state.villagers.find(member => member.id === secondId);
    if (!site || !first || !second || first === second || second.lifeStage === 'baby') return 'Choose two eligible villagers at a completed building.';
    const prompt = school ? lessonIssue(first, second, skill) : !state.abilities.heal ? 'Unlock Medicine II in Research first.'
      : !second.illness && second.needs.health >= 75 ? 'Choose a sick or injured patient.' : null;
    if (prompt) return prompt;
    if (!['adult', 'elder'].includes(first.lifeStage) || first.illness || first.needs.health < 65 || first.carryingBaby
      || school && (first.needs.energy < 30 || second.illness || second.needs.health < 55 || second.carryingBaby)) {
      return 'Choose villagers who are healthy, rested, and available.';
    }
    if ([first, second].some(member => world.heldVillager === member.id || member.work?.phase === 'deliver'
      || ['teach', 'study', 'clinic_wait'].includes(member.work?.job))) return 'Give the villagers time to finish their current activity.';
    if (state.villagers.some(member => member.work?.serviceId === site.id)) return 'This building is already in use.';
    const points = buildingPoints(site).filter(point => walkable(world.collision, point));
    const stations = [...points, ...points.flatMap(tile => memberPoints({ tile }))];
    const available = points.filter(point => findRoute(world.collision, villagerNavigationTile(world, first), [point]));
    const secondStart = villagerNavigationTile(world, second);
    const options = stations.filter(point => findRoute(world.collision, secondStart, [point]));
    const firstPoint = available.find(point => options.some(other => distance(point, other) === 1));
    const secondPoint = firstPoint && options.find(point => distance(point, firstPoint) === 1);
    if (!firstPoint || !secondPoint) return 'Both villagers need a reachable station.';
    const ref = { kind: 'building', id: site.id };
    for (const [member, point] of [[first, firstPoint], [second, secondPoint]]) {
      stop(member);
      delete member.holdStillUntil;
      moveVillager(world, member, [point], site.id);
    }
    first.work = { job: school ? 'teach' : 'heal', ref: school ? ref : { kind: 'villager', id: second.id }, serviceId: site.id,
      clinicId: school ? undefined : site.id, station: firstPoint, partnerId: second.id, skill, phase: 'approach', manual,
      walkLabel: 'Going to ' + (school ? 'school' : 'the clinic') };
    second.work = { job: school ? 'study' : 'clinic_wait', ref, serviceId: site.id, station: secondPoint, partnerId: first.id, phase: 'approach', manual,
      walkLabel: first.work.walkLabel };
    revision++;
    return null;
  }

  function advanceService(villager, elapsed) {
    const { work } = villager;
    if (!work?.serviceId) return false;
    const partner = state.villagers.find(member => member.id === work.partnerId);
    if (partner?.work?.partnerId !== villager.id || partner.work.serviceId !== work.serviceId
      || world.heldVillager === partner.id) {
      cancelCommand(villager, 'The other villager left.');
      return true;
    }
    if (!villager.route.length && work.station && distance(villager.tile, work.station) > 0) {
      if (!moveVillager(world, villager, [work.station], work.serviceId)) cancelCommand(villager, 'The station is unreachable.');
      else villager.activity = work.walkLabel;
      return true;
    }
    if (villager.route.length || partner.route.length || partner.holdStillUntil > state.time.seconds) {
      if (villager.route.length) villager.activity = work.walkLabel;
      else {
        villager.activity = 'Waiting for ' + partner.name;
        villager.animation = 'sit';
      }
      return true;
    }
    if (work.job === 'heal') return false;
    villager.activity = work.job === 'study' ? 'Learning at school' : work.job === 'teach' ? 'Teaching ' + partner.name : 'Receiving care';
    villager.animation = work.job === 'teach' ? 'talk' : 'sit';
    if (work.job !== 'teach') return true;
    if (lessonIssue(villager, partner, work.skill) || villager.illness || partner.illness) {
      stop(villager);
      stop(partner);
      return true;
    }
    if (work.phase !== 'work') {
      work.phase = 'work';
      work.remaining = work.duration = economy.lessonSeconds;
    }
    work.remaining -= elapsed;
    if (work.remaining <= 0) {
      const job = villagerSkills[work.skill].jobs[0];
      awardWork(partner, job);
      (partner.mentoredXp ??= {})[work.skill] = (partner.mentoredXp[work.skill] || 0) + 1;
      partner.lessonAfter = state.time.seconds + economy.lessonCooldown;
      villager.needs.energy = Math.max(0, villager.needs.energy - tuning.cycleEnergy);
      world.onSound?.('jobs/lesson_complete', villager.position);
      stop(villager);
      stop(partner);
      if (!story.firstLesson) {
        story.firstLesson = true;
        announce(partner.name + ' completed the village’s first lesson.');
      }
    }
    return true;
  }

  function deliveryPoints() {
    return [...camp.interactionPoints, ...state.buildings.filter(isStorage).flatMap(buildingPoints)];
  }

  function reservedHaul(id) {
    return state.villagers.reduce((total, { work }) =>
      total + (work?.phase === 'deliver' && work.ref.id === id ? work.haul ?? 0 : 0), 0);
  }

  function availableSupply(id) {
    const amount = state.objects[id]?.amount;
    return Number.isFinite(amount) ? Math.max(0, amount - reservedHaul(id)) : Infinity;
  }

  function haulSize(villager) {
    const { work } = villager;
    const scale = difficultyScale(state);
    const logisticsBonus = state.abilities.master_logistics ? 2 : 0;
    const capacity = (jobSkill(villager, work.job)?.rank.capacity ?? 2) + logisticsBonus;
    const season = computeSeasonState(state.time.day);
    const seed = Math.floor(state.time.seconds * 10) + (villager.appearance?.seed || 1);
    if (work.job === 'farm') {
      const crop = state.crops.find(item => item.id === work.ref.id);
      if (crop?.stage !== 3 || reservedHaul(work.ref.id)) return 0;
      const isBerry = crop.cropType === 'berry';
      const base = (isBerry ? BALANCE_CONFIG.berries.farmedBerryYield : capacity + economy.crops[crop.cropType].yield)
        + (isBerry ? 0 : technologyEffects(state, 'farming').cropBonus ?? 0)
        + (crop.tendingBonus || 0)
        + (nearbyBuilding(state, 'farm_building', crop.tile, economy.farmRange) ? (isBerry ? 1 : economy.farmYield) : 0);
      let eventMult = 1;
      if (season.eventId === 'infested_crops') {
        eventMult = state.abilities.crop_protection ? 0.85 : season.event.cropYieldMultiplier;
      } else if (season.eventId === 'dry_season') {
        eventMult = state.abilities.crop_protection ? 0.90 : season.event.cropYieldMultiplier;
      }
      const scaled = scale === 1 && eventMult === 1 ? base : Math.max(1, scaleDrop(base * eventMult, scale, seed));
      return scaled;
    }
    if (work.job === 'fish') {
      const target = getTarget(work.ref);
      if (!target) return 0;
      const base = capacity + fishingRules(target).bonus;
      const scaled = scale === 1 ? base : Math.max(1, scaleDrop(base, scale, seed));
      return Math.min(scaled, fishAvailable(target));
    }
    const object = world.objects.get(work.ref.id);
    const supply = availableSupply(work.ref.id);
    if (object?.type === 'mushroom') return supply;
    const bonus = object?.type === 'palm_tree' ? BALANCE_CONFIG.foraging.coconuts.haulBonus : 0;
    const raw = Math.min(capacity + bonus, supply);
    return raw;
  }

  function finishWork(villager, target) {
    const { work } = villager;
    const job = work.job;
    if (job === 'inspect_encounter') {
      villager.work = null;
      emitEvent('island_encounter', { id: target.id, villagerId: villager.id });
      return;
    }
    const extraEffort = Number(Boolean(villager.pregnancy)) + Number(villager.lifeStage === 'elder' && survival.heavyWork.has(job)) * 2;
    villager.needs.energy = Math.max(0, villager.needs.energy - tuning.cycleEnergy - extraEffort);
    track(villager, `Completed cycles · ${job}`);
    if (target.puzzleId && !state.worldFlags[target.puzzleId]) {
      if (applyPuzzle(target, villager)) awardWork(villager, job);
    } else if (target.kind === 'building' && job === 'build') {
      const continues = build(target);
      track(villager, 'Construction stages');
      awardWork(villager, job);
      if (continues) {
        world.onSound?.('jobs/build_stage', villager.position);
        work.phase = 'approach';
        return;
      }
    } else if (job === 'research') {
      const credit = (villager.researchRemainder || 0) + Math.round(researchRate(state, jobSkill(villager, job).rank) * 100);
      const knowledge = Math.floor(credit / 100);
      villager.researchRemainder = credit % 100;
      resources.add('knowledge', knowledge);
      track(villager, 'Knowledge produced', knowledge);
      awardWork(villager, job);
      emitEvent('research_output', { amount: knowledge, villager });
    } else if (job === 'heal') {
      const patient = state.villagers.find(member => member.id === target.id);
      if (patient) {
        const health = patient.needs.health;
        const clinic = state.buildings.find(site => site.id === work.clinicId && site.state === 'completed');
        const treatment = treatmentEffects(jobSkill(villager, job).rank.treatment + (clinic ? survival.healingHutPower : 0)
          + (technologyEffects(state, 'medicine').treatmentPower ?? 0));
        const illness = patient.illness;
        if (illness) illness.burden = Math.max(0, illness.burden - treatment.relief);
        patient.needs.health = Math.min(100, health + treatment.recovery);
        const restored = patient.needs.health - health;
        const cured = illness?.burden === 0;
        if (cured) {
          startRecovery(patient);
          world.onSound?.('village/recovered', patient.position);
          if (clinic) patient.recoveryClinicId = clinic.id;
          story.firstCureDone = true;
          patient.reaction = { icon: 'happy', until: state.time.seconds + 1.8 };
        }
        if (restored > 0 || illness) {
          awardWork(villager, job, Math.ceil(restored / tuning.healXpPerHealth) + (cured ? tuning.healCureXp : 0));
          track(villager, 'Treatments');
          track(villager, 'Health restored', restored);
        }
        if (cured || patient.needs.health === 100) announce(`${villager.name} cared for ${patient.name}.`);
        emitEvent('healed', { villager, patient });
        checkAchievements();
        if (patient.illness || !illness && patient.needs.health < 100) {
          work.phase = 'approach';
          return;
        }
        if (patient.work?.job === 'clinic_wait') stop(patient);
      }
    } else if (job === 'mourn') {
      const grave = state.graves.find(entry => entry.id === target.id);
      if (grave) {
        grave.tendedCount = (grave.tendedCount || 0) + 1;
        if (!(villager.memorialComfortAt > state.time.seconds)) {
          villager.needs.energy = Math.min(100, villager.needs.energy + survival.memorialEnergy);
          villager.memorialComfortAt = state.time.seconds + tuning.memorialComfortCooldown;
        }
        villager.reaction = { icon: 'love', until: state.time.seconds + 1.8 };
        announce(`${villager.name} laid island blossoms at ${grave.name}'s memorial.`);
        world.onSound?.('village/memorial_flowers', villager.position);
      }
    } else if (job === 'family') planFamily(villager, target, work.workLabel);
    else if (job === 'collect') collect(villager, target);
    else if (job === 'hunt') {
      const idx = state.wildlife.findIndex(animal => animal.id === target.id && !animal.penId);
      if (idx >= 0) {
        const animal = state.wildlife[idx];
        const asset = assets.registry.get(animal.assetId);
        const cfg = BALANCE_CONFIG.animals.huntable[asset?.key];
        if (cfg && moveVillager(world, villager, deliveryPoints())) {
          state.wildlife.splice(idx, 1);
          state.animalEcology.wildPool[asset.key] = Math.max(0, (state.animalEcology.wildPool[asset.key] ?? 1) - 1);
          state.animalEcology.hunted[asset.key] = (state.animalEcology.hunted[asset.key] || 0) + 1;
          const foodDrop = Math.max(4, scaleDrop(cfg.food, difficultyScale(state), Math.floor(state.time.seconds) + idx));
          if (state.animalEcology.wildPool[asset.key] === 0) {
            announce(`All wild ${cfg.label.toLowerCase()}s are gone! Breed them inside an Animal Pen to prevent extinction.`);
          }
          work.counter = 'food';
          work.phase = 'deliver';
          work.haul = foodDrop;
          track(villager, 'Supplies loaded', foodDrop);
          villager.appearance.heldObject = holding.food;
          return;
        }
      }
    } else if (job === 'farm' && target.stage < 3) {
      const crop = state.crops.find(crop => crop.id === target.id);
      if (crop.stage === 0) {
        crop.cropType = crop.plannedCrop || crop.cropType;
        if (crop.cropType === 'berry' && !crop.berryEstablished) {
          if ((state.world.berrySeeds || 0) < 1) {
            villager.work = null;
            return;
          }
          state.world.berrySeeds -= 1;
          crop.berryEstablished = true;
        }
        delete crop.tendingBonus;
      } else if (crop.stage === 1 && state.time.seconds <= (crop.growthAt ?? 0) + 18) {
        crop.tendingBonus = economy.crops[crop.cropType].tendingBonus || 0;
      }
      crop.stage++;
      const config = economy.crops[crop.cropType];
      const rain = sampleWeather(state.weather, state.time.seconds).rain;
      const season = computeSeasonState(state.time.day);
      let seasonGrowth = 1;
      if (season.eventId === 'dry_season') seasonGrowth = state.abilities.crop_protection ? 1.15 : season.event.cropGrowthMultiplier;
      if (season.eventId === 'infested_crops') seasonGrowth = state.abilities.crop_protection ? 1.12 : season.event.cropGrowthMultiplier;
      const wait = config.growth[crop.stage - 1] * (rain > 0.55 && !config.rainSafe ? 1.2 : 1) * seasonGrowth;
      if (wait) crop.growthAt = state.time.seconds + wait;
      else delete crop.growthAt;
    } else if (work.counter || job === 'farm') {
      if (job === 'fish') {
        if (state.fishingDaily.day !== state.time.day) {
          state.fishingDaily = { day: state.time.day, attempts: 0 };
        }
        const previous = state.fishingPressure[target.id];
        const attempt = previous?.day === state.time.day ? Math.max(0, previous.attempts
          - Math.floor((state.time.seconds - previous.at) / BALANCE_CONFIG.fishing.pressureRecovery)) : 0;
        const chance = dailyFishingChance(attempt, state);
        state.fishingDaily.attempts++;
        state.fishingPressure[target.id] = { day: state.time.day, at: state.time.seconds, attempts: attempt + 1 };
        const water = target.waterTarget || buildingPoints(target).find(point => point.x === villager.tile.x && point.y === villager.tile.y)?.waterTarget;
        const seed = state.time.day * 977 + state.fishingDaily.attempts * 131 + (water?.x || 0) * 31 + (water?.y || 0);
        const roll = attempt === 0 ? 0 : seededRoll(seed);
        if (roll > chance) {
          villager.reaction = { icon: 'question', until: state.time.seconds + 1.1 };
          villager.activity = 'No fish bit (waters wary today)';
          villager.work = null;
          return;
        }
        if (map.waterBodyGrid[water?.y]?.[water?.x] === 'ocean_001'
          && seededRoll(seed + 911) < BALANCE_CONFIG.fishing.coastalCrabChance) {
          work.catchKind = 'crab';
          work.foodBonus = Math.max(1, scaleDrop(BALANCE_CONFIG.fishing.coastalCrabBonus, difficultyScale(state), seed));
          villager.reaction = { icon: 'happy', expression: 'surprised', until: state.time.seconds + 1.3 };
        }
        world.onSound?.('jobs/fishing_bite', villager.position);
      }
      const counter = work.counter || 'food';
      const haul = haulSize(villager);
      const quantity = job === 'farm' || target.type === 'mushroom' ? haul : Math.min(haul, resources.space(counter));
      if (quantity > 0 && moveVillager(world, villager, deliveryPoints())) {
        if (job === 'fish') world.onSound?.('jobs/fishing_catch', villager.position);
        work.counter = counter;
        work.phase = 'deliver';
        work.haul = quantity;
        track(villager, 'Supplies loaded', quantity);
        villager.appearance.heldObject = holding[counter];
        return;
      }
    }
    villager.work = null;
  }

  function deliver(villager) {
    const { work } = villager;
    const source = state.objects[work.ref.id];
    const crop = work.job === 'farm' ? state.crops.find(item => item.id === work.ref.id) : null;
    const fish = work.job === 'fish' ? getTarget(work.ref) : null;
    const size = work.haul ?? 0;
    const quantity = Math.min(size, source?.amount ?? size,
      work.job === 'farm' && crop?.stage !== 3 ? 0 : size,
      work.job === 'fish' ? (fish ? fishingStock(fish) : 0) : size);
    const object = world.objects.get(work.ref.id);
    const dropScale = difficultyScale(state);
    // Keep a waiting haul's yield stable when the worker retries on a later tick.
    work.deliverySeed ??= Math.floor(state.time.seconds * 11);
    const gathered = quantity > 0 && work.job === 'gather' && object?.type !== 'mushroom' && dropScale !== 1
      ? Math.max(1, scaleDrop(quantity, dropScale, work.deliverySeed + quantity * 7)) : quantity;
    const delivered = gathered > 0 ? gathered + (work.foodBonus || 0) : 0;
    if (delivered > resources.space(work.counter)) {
      villager.activity = `Waiting for ${work.counter} storage`;
      if (work.manual && !work.waitingForSpace) announce(`${villager.name} is holding supplies until there is room in storage.`);
      work.waitingForSpace = true;
      return;
    }
    villager.work = null;
    villager.appearance.heldObject = 'none';
    if (quantity <= 0) return;
    if (crop) {
      if (crop.cropType === 'berry' && (!crop.plannedCrop || crop.plannedCrop === 'berry')) {
        crop.stage = 1;
        crop.berryEstablished = true;
        crop.growthAt = state.time.seconds + economy.crops.berry.growth[0];
      } else {
        crop.stage = 0;
        delete crop.berryEstablished;
      }
    }
    if (fish) {
      const stock = state.fishingStocks[fish.id];
      state.fishingStocks[fish.id] = {
        remaining: fishingStock(fish) - quantity,
        readyAt: stock?.readyAt > state.time.seconds ? stock.readyAt : state.time.seconds + fishingRules(fish).recovery,
      };
    }
    if (Number.isFinite(source?.amount)) {
      source.amount -= quantity;
      const scale = difficultyScale(state);
      const daySec = CLOCK_CONFIG.dayLengthSeconds;
      if (object.type === 'berry_bush') {
        const policy = BALANCE_CONFIG.foraging.berries;
        if (source.amount === 0) {
          source.state = 'empty';
          source.regrowAt = state.time.seconds + policy.emptyDelay;
          if (!source.seedDropped) {
            source.seedDropped = true;
            state.world.berrySeeds = (state.world.berrySeeds || 0) + 1;
            announce('A berry bush is depleted. It will recover slowly and left a Berry Seed.');
          }
        } else {
          source.state = 'partial';
          source.regrowAt ??= state.time.seconds + policy.interval;
        }
      } else if (object.type === 'palm_tree') {
        const policy = BALANCE_CONFIG.foraging.coconuts;
        if (source.amount === 0) {
          source.art = object.assetId + '_bare';
          source.regrowAt = state.time.seconds + policy.emptyDelay;
        } else source.regrowAt ??= state.time.seconds + policy.interval;
      } else if (object.type === 'mushroom' || object.type === 'coconut') {
        source.state = 'gone';
        delete source.regrowAt;
      } else if (object.type === 'tree' || object.type === 'harvestable_rock') {
        if (!source.amount) {
          if (object.type === 'tree') world.onSound?.('jobs/tree_fall', object.anchor);
          source.state = 'gone';
          source.depleted = true;
          const isTreeRespawn = world.respawnSites?.trees?.has(object.id);
          const isStoneRespawn = world.respawnSites?.stones?.has(object.id);
          if (isTreeRespawn) {
            const days = Math.max(1.5, Math.min(6, BALANCE_CONFIG.resources.treeRespawnDays / scale));
            source.regrowAt = state.time.seconds + days * daySec;
          } else if (isStoneRespawn) {
            const days = Math.max(2, Math.min(7, BALANCE_CONFIG.resources.stoneRespawnDays / scale));
            source.regrowAt = state.time.seconds + days * daySec;
          } else {
            delete source.regrowAt;
          }
          refreshCollision();
        }
      } else if (object.resource.renewable) {
        const regrowSec = work.counter === 'food'
          ? BALANCE_CONFIG.resources.wildOtherFoodRegrowDays * daySec
          : 35 / scale;
        source.regrowAt ??= state.time.seconds + regrowSec;
      }
    }
    resources.add(work.counter, delivered);
    if (object?.type === 'mushroom' || work.catchKind === 'crab') {
      villager.reaction = { icon: 'happy', expression: source?.variant === 'red' || work.catchKind === 'crab' ? 'surprised' : 'happy',
        until: state.time.seconds + 2 };
      emitEvent('food_bonus', { amount: delivered, kind: work.catchKind || source.variant, villager });
    }
    world.onSound?.('movement/deliver_' + work.counter, villager.position);
    if (!work.xpAwarded) awardWork(villager, work.job);
    track(villager, 'Delivery trips');
    track(villager, `Delivered · ${work.counter}`, delivered);
    if (['farm', 'fish'].includes(work.job) && !story[`first_${work.job}_delivery`]) {
      story[`first_${work.job}_delivery`] = true;
      announce(work.job === 'farm' ? 'The first harvest reached storage.' : 'The first catch reached storage.');
    }
    if (!(villager.reaction?.until > state.time.seconds) && quantity >= (jobSkill(villager, work.job)?.rank.capacity ?? 2)) {
      villager.reaction = { expression: 'happy', until: state.time.seconds + 0.6 };
    }
    villager.retryAt = state.time.seconds + 0.45;
  }

  function routineNeeded(routine) {
    if (routine.counter === 'food' || ['farm', 'fish'].includes(routine.job)) return foodSecurity(state).reserve < 1;
    if (routine.counter === 'wood') return resources.get('wood') < tuning.woodFloor + 5;
    if (routine.counter === 'stone') return resources.get('stone') < tuning.stoneFloor + 5;
    return routine.job === 'research' && resources.get('knowledge') < researchGoal(state);
  }

  function resumeJob(villager, preference) {
    if (preference.job !== 'farm' && preference.counter && resources.space(preference.counter) === 0) {
      villager.activity = `Waiting for ${preference.counter} storage`;
      villager.retryAt = state.time.seconds + tuning.retrySeconds;
      return;
    }
    const returningToBerries = world.objects.get(preference.ref.id)?.type === 'berry_bush';
    const search = returningToBerries ? 'Looking for ripe berries' : preference.counter === 'food' ? 'Looking for food' : 'Waiting for work';
    if (!assign(villager, preference.ref, false)) {
      villager.work.walkLabel = returningToBerries ? 'Returning to the berry bush' : 'Returning to work';
      return;
    }
    if (preference.counter && preference.ref.kind === 'object' && preference.job !== 'fish') {
      const candidates = (sources.get(preference.job) || []).filter(object => object.type !== 'mushroom' && availableSupply(object.id) > 0
        && state.objects[object.id].amount > 0 && describeInteraction(object, assets).counter === preference.counter);
      const rank = object => distance(villager.tile, object.tile) + (returningToBerries && object.type !== 'berry_bush' ? 8 : 0)
        + (state.villagers.some(member => member !== villager && member.work?.ref.id === object.id) ? 4 : 0);
      candidates.sort((a, b) => rank(a) - rank(b));
      for (const target of candidates) {
        const ref = { kind: 'object', id: target.id };
        if (!assign(villager, ref, false)) {
          preference.ref = ref;
          villager.work.walkLabel = search;
          return;
        }
      }
    }
    const alternatives = preference.job === 'fish' ? [
      ...map.fishingSpots.map(target => ({ kind: 'object', id: target.id })),
      ...state.buildings.filter(site => site.type === 'fishing_dock' && site.state === 'completed').map(site => ({ kind: 'building', id: site.id })),
    ]
      : preference.job === 'farm' ? state.crops.map(target => ({ kind: 'crop', id: target.id }))
        : preference.job === 'research' ? state.buildings.filter(site => site.type === 'research_hut' && site.state === 'completed')
          .map(target => ({ kind: 'building', id: target.id })) : [];
    alternatives.sort((a, b) => distance(villager.tile, getTarget(a).tile || getTarget(a).standPosition)
      - distance(villager.tile, getTarget(b).tile || getTarget(b).standPosition));
    for (const ref of alternatives) {
      if (ref.id !== preference.ref.id && !assign(villager, ref, false)) {
        preference.ref = ref;
        return;
      }
    }
    if (preference.job === 'farm' && chooseChore(villager)) return;
    if (!villager.preferredJob) villager.routine = null;
    villager.activity = returningToBerries ? 'Waiting for a reachable berry bush'
      : preference.counter === 'food' ? 'No reachable food source right now'
        : `No reachable ${restReasons[preference.job] || 'assigned'} work right now`;
    villager.retryAt = state.time.seconds + tuning.retrySeconds;
  }

  const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  function beginWork(villager) {
    const { work } = villager;
    work.phase = 'work';
    work.repaths = 0;
    work.remaining = work.job === 'heal' ? survival.treatmentSeconds : work.job === 'family' ? survival.togetherSeconds
      : ['collect', 'inspect_encounter'].includes(work.job) ? 0.62 : work.job === 'mourn'
      ? STORY_CONFIG.mournWorkSec
      : work.job === 'hunt' ? BALANCE_CONFIG.animals.huntWorkSeconds
      : tuning.cycleSeconds * (jobSkill(villager, work.job)?.rank.workTime ?? 1)
        / (villager.needs.energy < tuning.restBelow || villager.needs.hunger < tuning.lowFed ? tuning.tiredRate : 1)
        / (work.job === 'research' && villager.quirks.includes('curious') ? tuning.curiousResearch : 1);
    const season = computeSeasonState(state.time.day);
    if (season.eventId === 'lightning_storm' && !['heal', 'rest_at_home'].includes(work.job)) {
      work.remaining *= state.abilities.storm_resilience ? 1.06 : season.event.workTimeMultiplier;
    }
    const severity = illnessSeverity(villager);
    const target = getTarget(work.ref);
    const siteTile = target?.tile || target?.standPosition;
    if (target?.type === 'palm_tree') work.remaining *= BALANCE_CONFIG.foraging.coconuts.workTime;
    if (target?.type === 'mushroom') work.remaining *= BALANCE_CONFIG.foraging.mushrooms.workTime;
    if (target?.puzzleId === 'open_waterfall_passage') work.remaining *= technologyEffects(state, 'science').waterfallTime ?? 1;
    if (work.job === 'farm' && target?.kind === 'crop' && nearbyBuilding(state, 'farm_building', siteTile, economy.farmRange)) {
      work.remaining *= economy.farmTime;
    }
    if (siteTile && (work.job === 'build' || target.puzzleId === 'restore_garden')
      && nearbyBuilding(state, 'crafting_hut', siteTile, economy.workshopRange)) {
      work.remaining *= economy.workshopTime;
    }
    if (work.job === 'fish' && target) work.remaining *= fishingRules(target).time * (dockSupported(target) ? economy.dockTime : 1);
    if (severity === 'mild') work.remaining /= 0.88;
    if (severity === 'serious' || villager.recoveryUntil > state.time.seconds) work.remaining /= 0.70;
    work.duration = work.remaining;
    villager.activity = work.workLabel || labels[work.job];
    villager.animation = work.animation || jobAnimations[work.job] || work.job;
    if (work.job === 'collect') {
      const dx = target.position.x - villager.position.x;
      const dy = target.position.y - villager.position.y;
      villager.direction = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'back' : 'front');
      work.grabDuration = work.remaining;
    }
  }

  const sources = new Map();
  for (const object of map.objects) {
    const { type, counter } = describeInteraction(object, assets);
    if (!counter || !object.resource) continue;
    if (!sources.has(type)) sources.set(type, []);
    sources.get(type).push(object);
  }

  function chooseChore(villager) {
    const adults = villager.lifeStage !== 'child';
    const focus = villager.workPreference === 'auto' ? null : villager.workPreference;
    const allows = skill => !focus || focus === skill;
    const { status: foodStatus } = foodSecurity(state);
    const criticalFood = foodIsUrgent(foodStatus);
    const employed = job => state.villagers.filter(member => member.id !== villager.id
      && member.work?.job === job && !(member.holdStillUntil > state.time.seconds)).length;
    const occupied = id => state.villagers.some(member => member.work?.ref.id === id);
    const targetTile = target => target.tile || target.standPosition;
    const depots = deliveryPoints();
    function defersToSpecialist(target, job, skill, rank) {
      if (focus || criticalFood && ['gather', 'farm', 'fish'].includes(job)) return false;
      const tile = targetTile(target);
      const localRange = distance(villager.tile, tile) + 2;
      return state.villagers.some(member => member !== villager && member.workPreference === 'auto'
        && !member.preferredJob && !member.work && !member.route.length && !member.resting
        && member.lifeStage !== 'baby' && (member.lifeStage !== 'child' || ['gather', 'fish'].includes(job))
        && member.needs.health >= 55 && member.needs.hunger >= tuning.lowFed && member.needs.energy >= tuning.restBelow
        && !(member.holdStillUntil > state.time.seconds) && !member.carryingBaby && illnessSeverity(member) !== 'critical'
        && !(member.retryAt > state.time.seconds)
        && distance(member.tile, tile) <= localRange && skillProgress(member, skill).tier > rank);
    }
    function tryTargets(kind, targets, job) {
      const skill = skillForJob(job);
      const rank = skillProgress(villager, skill).tier;
      const score = target => {
        const tile = targetTile(target);
        const travel = distance(villager.tile, tile);
        const returnsFood = ['gather', 'fish'].includes(job) || job === 'farm' && target.stage === 3;
        const depotDistance = returnsFood ? Math.min(...depots.map(point => distance(tile, point))) : 0;
        const workPenalty = target.type === 'palm_tree' ? 2 : 0;
        const yieldBonus = returnsFood ? Math.min(3, job === 'farm' ? economy.crops[target.cropType].yield / 3
          : job === 'fish' ? fishingRules(target).bonus : availableSupply(target.id) / 4) : 0;
        return travel + depotDistance * 0.35 + workPenalty - yieldBonus;
      };
      return targets.filter(target => (job === 'build' && focus) || job === 'research' && kind === 'building' || !occupied(target.id))
        .sort((a, b) => score(a) - score(b))
        .some(target => !defersToSpecialist(target, job, skill, rank)
          && !assign(villager, { kind, id: target.id }, false));
    }
    const resourceTargets = job => (sources.get(job) || []).filter(source => source.type !== 'mushroom'
      && state.objects[source.id]?.state !== 'gone' && availableSupply(source.id) > 0);
    const fishJob = () => state.abilities.fish && (tryTargets('building',
      state.buildings.filter(site => site.type === 'fishing_dock' && site.state === 'completed'), 'fish')
      || tryTargets('object', map.fishingSpots, 'fish'));
    const farmJob = mature => adults && state.abilities.farm && tryTargets('crop',
      state.crops.filter(plot => (plot.stage === 3) === mature && !(plot.growthAt > state.time.seconds)), 'farm');
    const foodJob = () => (resources.space('food') > 0 && (farmJob(true) || (!criticalFood && fishJob())
      || tryTargets('object', resourceTargets('gather'), 'gather') || (criticalFood && fishJob()))) || farmJob(false);
    const foodWorkers = employed('gather') + employed('farm') + employed('fish');
    if (criticalFood && allows('gathering') && foodWorkers < 2 && foodJob()) return true;
    if (adults && allows('healing') && state.abilities.heal) {
      const patients = state.villagers.filter(member => member.id !== villager.id && (member.needs.health < 65
        || illnessSeverity(member) === 'serious' || illnessSeverity(member) === 'critical' || focus && member.illness));
      const clinics = state.buildings.filter(site => site.type === 'healing_hut' && site.state === 'completed');
      if (patients.some(patient => !patient.work && clinics.some(site => distance(patient.tile, site.tile) <= 8
        && !startService('healing_hut', site.id, villager.id, patient.id, undefined, false)))) return true;
      if (tryTargets('villager', patients, 'heal')) return true;
    }
    if (!criticalFood && allows('gathering') && foodWorkers < 1 && foodStatus === 'low' && foodJob()) return true;
    if (!adults) {
      if (focus !== 'gathering' || resources.space('food') <= 0) return false;
      const mushrooms = (sources.get('gather') || []).filter(source => source.type === 'mushroom'
        && state.objects[source.id].amount > 0 && distance(villager.tile, source.tile) <= BALANCE_CONFIG.foraging.mushrooms.childRange);
      return tryTargets('object', mushrooms, 'gather') || foodJob();
    }
    if (allows('building') && tryTargets('building', state.buildings.filter(site => site.state !== 'completed'), 'build')) return true;
    if (allows('gathering')) {
      if ((!employed('chop') || focus) && resources.get('wood') < tuning.woodFloor && tryTargets('object', resourceTargets('chop'), 'chop')) return true;
      if ((!employed('mine') || focus) && resources.get('stone') < tuning.stoneFloor && tryTargets('object', resourceTargets('mine'), 'mine')) return true;
      if (focus && foodJob()) return true;
    }
    if (allows('research') && (!employed('research') || focus) && (focus || resources.get('knowledge') < researchGoal(state))) {
      const huts = state.buildings.filter(site => site.type === 'research_hut' && site.state === 'completed');
      if (tryTargets('building', huts, 'research')) return true;
    }
    return false;
  }

  function endConversation(villager) {
    if (!villager.conversation) return;
    const partner = state.villagers.find(member => member.id === villager.conversation.partnerId);
    const participants = partner?.conversation?.partnerId === villager.id ? [villager, partner] : [villager];
    for (const member of participants) {
      member.conversation = null;
      if (member.activity?.startsWith('Talking with ')) {
        member.activity = 'Idle';
        member.animation = 'idle';
      }
    }
  }

  function canSocialize(villager) {
    return villager && villager.id !== world.heldVillager && villager.lifeStage !== 'baby'
      && villager.needs.energy >= 45 && villager.needs.health >= 55 && illnessSeverity(villager) !== 'critical'
      && !villager.work && !villager.route.length && !villager.preferredJob && !villager.routine && !villager.workBreak;
  }

  function beginConversation(a, b) {
    const now = state.time.seconds;
    if (!canSocialize(a) || !canSocialize(b) || a === b || a.conversation || b.conversation
      || a.socialAfter > now || b.socialAfter > now) return false;
    const pa = groundPosition(a);
    const pb = groundPosition(b);
    if (Math.hypot(pa.x - pb.x, pa.y - pb.y) > villagerGroundTuning.conversationRadius) return false;
    for (const [speaker, partner, leads] of [[a, b, true], [b, a, false]]) {
      speaker.conversation = { partnerId: partner.id, start: now, leads };
      speaker.socialAfter = now + villagerGroundTuning.conversationCooldown;
      speaker.leisure = null;
    }
    conversationActivity(a);
    conversationActivity(b);
    return true;
  }

  function conversationActivity(villager, dt = 0) {
    const conversation = villager.conversation;
    if (!conversation) return false;
    const partner = state.villagers.find(member => member.id === conversation.partnerId);
    const elapsed = state.time.seconds - conversation.start;
    if (!canSocialize(villager) || !canSocialize(partner) || partner.conversation?.partnerId !== villager.id
      || elapsed >= villagerGroundTuning.conversationLength) {
      if (canSocialize(villager) && canSocialize(partner) && partner.conversation?.partnerId === villager.id
        && elapsed >= villagerGroundTuning.conversationLength) deepenBond(villager, partner);
      endConversation(villager);
      return false;
    }
    const from = groundPosition(villager);
    const to = groundPosition(partner);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.hypot(dx, dy) > villagerGroundTuning.conversationRadius + 4) {
      endConversation(villager);
      return false;
    }
    villager.direction = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'front' : 'back');
    villager.activity = `Talking with ${partner.name}`;
    villager.animation = (Math.floor(elapsed / 0.65) % 2 === 0) === conversation.leads ? 'talk' : 'idle';
    villager.needs.energy = Math.min(100, villager.needs.energy + Math.min(dt, elapsed) * tuning.talkRecovery);
    return true;
  }

  function leisureActivity(villager, elapsed) {
    const now = state.time.seconds;
    const current = villager.leisure;
    if (current) {
      if (current.partnerId) {
        const partner = state.villagers.find(member => member.id === current.partnerId);
        villager.leisure = null;
        return beginConversation(villager, partner);
      }
      const [start, end] = villagerGroundTuning.leisurePause;
      current.until ??= now + start + (villager.appearance.seed % 10) / 10 * (end - start);
      if (now < current.until) {
        villager.activity = current.label;
        villager.animation = current.clip;
        if (current.clip === 'sit') villager.needs.energy = Math.min(100, villager.needs.energy + elapsed * tuning.quietAtCamp);
        return true;
      }
      villager.leisure = null;
    }
    return false;
  }

  function chooseLeisure(villager) {
    const now = state.time.seconds;
    const { leisureDelay, leisureRadius } = villagerGroundTuning;
    villager.leisureAt ??= now + leisureDelay[0] + villager.appearance.seed % 5;
    if (villager.leisureAt > now) return;
    const step = (villager.leisureSteps ?? 0) + 1;
    villager.leisureSteps = step;
    const seed = villager.appearance.seed + step;
    villager.leisureAt = now + leisureDelay[0] + seed % (1 + leisureDelay[1] - leisureDelay[0]);
    const close = tile => distance(villager.tile, tile) <= leisureRadius;
    const partners = state.villagers.filter(member => member !== villager && canSocialize(member) && !member.conversation
      && !(member.socialAfter > now) && close(member.tile));
    if (seed % 3 !== 0 && partners.some(partner => beginConversation(villager, partner))) return;
    const destinations = [
      ...partners.map(member => ({ points: memberPoints(member), partnerId: member.id })),
      { points: camp.interactionPoints, clip: 'sit', label: 'Taking a break at the campfire' },
      ...state.buildings.filter(building => building.state === 'completed')
        .map(building => ({ points: buildingPoints(building), clip: 'idle', label: 'Looking around the village' })),
    ].map(destination => ({ ...destination, points: destination.points.filter(close) })).filter(destination => destination.points.length);
    if (villager.quirks.includes('curious') && seed % 3 === 0) {
      const landmark = map.objects.find(object => object.puzzleId && object.id !== camp.id
        && object.interactionPoints.some(close) && moveVillager(world, villager, object.interactionPoints.filter(close)));
      if (landmark) {
        villager.leisure = { clip: 'investigate', label: 'Looking at a landmark' };
        return;
      }
    }
    if (destinations.length && seed % 3 !== 0) {
      const destination = destinations[seed % destinations.length];
      if (moveVillager(world, villager, destination.points)) {
        villager.leisure = { clip: destination.clip, label: destination.label, partnerId: destination.partnerId };
        return;
      }
    }
    const start = seed % neighbors.length;
    const directions = [...neighbors.slice(start), ...neighbors.slice(0, start)];
    const villageRange = Math.max(leisureRadius + 3, distance(villager.tile, camp.tile));
    for (const offset of directions) {
      let destination = villager.tile;
      for (let count = 0; count < 1 + seed % 3; count++) {
        const next = { x: destination.x + offset.x, y: destination.y + offset.y };
        if (!walkable(world.collision, next) || distance(next, camp.tile) > villageRange) break;
        destination = next;
      }
      if (destination !== villager.tile && moveVillager(world, villager, [destination])) return;
    }
  }

  function snakeCanReach(snake, villager) {
    const from = snake.position;
    const to = groundPosition(villager);
    const samples = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (tileSize / 4)));
    for (let i = 0; i <= samples; i++) {
      const point = { x: from.x + (to.x - from.x) * i / samples, y: from.y + (to.y - from.y) * i / samples };
      if (!walkable(world.collision, worldToTile(point, tileSize))) return false;
    }
    return true;
  }

  function snakeBite(snake, villager, profile) {
    const now = state.time.seconds;
    if (villager.lifeStage === 'baby' || world.heldVillager === villager.id
      || villager.snakeBiteProtection > now || !state.villagers.includes(villager)
      || (villager.work?.job === 'rest_at_home' && !villager.route.length)
      || !snakeCanReach(snake, villager)) return false;
    const { needs } = villager;
    needs.health = Math.max(Math.min(needs.health, profile.healthFloor), needs.health - profile.damage);
    needs.energy = Math.max(0, needs.energy - profile.energy);
    villager.snakeBiteProtection = now + profile.rearmSeconds;
    villager.recoveryUntil = Math.max(villager.recoveryUntil || 0, now + profile.recoverySeconds);
    if (needs.health <= 0) {
      killVillager(villager, 'snake bite');
      return true;
    }
    villager.reaction = { icon: 'danger', expression: 'worried', until: now + 2 };
    delete villager.snakeAfter;
    fleeSnake(villager, snake);
    announce(`${villager.name} was bitten by a snake! Move them somewhere safe to recover.`);
    return true;
  }

  function fleeSnake(villager, snake) {
    const now = state.time.seconds;
    const origin = groundPosition(villager);
    const range = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const start = villagerNavigationTile(world, villager);
    const routes = neighbors.map(offset => {
      let tile = start;
      for (let i = 0; i < 3; i++) {
        const next = { x: tile.x + offset.x, y: tile.y + offset.y };
        if (!walkable(world.collision, next)) break;
        tile = next;
      }
      return { tile, distance: range(tileToWorld(tile, tileSize), snake.position) };
    }).sort((a, b) => b.distance - a.distance);
    villager.snakeAfter = now + 4;
    const destination = routes.find(candidate => candidate.distance > range(origin, snake.position) + 8);
    if (!destination || !moveVillager(world, villager, [destination.tile])) return false;
    endConversation(villager);
    villager.leisure = null;
    villager.resting = null;
    if (villager.work?.phase === 'work' && !villager.work.serviceId) villager.work.phase = 'approach';
    delete villager.holdStillUntil;
    villager.snakeFlee = true;
    villager.animation = 'run';
    villager.activity = 'Running from a snake';
    if (villager.reaction?.icon !== 'danger' || villager.reaction.until <= now) {
      villager.reaction = { icon: 'warn', until: now + 1.2 };
    }
    return true;
  }

  function reactToSnake(villager) {
    if (villager.snakeAfter > state.time.seconds || villager.work?.job === 'rest_at_home' && !villager.route.length) return false;
    const origin = groundPosition(villager);
    const shy = villager.quirks.includes('snakeShy');
    const snake = state.wildlife.find(animal => animal.assetId === 'wildlife_snake'
      && !animal.ecology?.motion && !animal.ecology?.remove && (animal.ecology?.opacity ?? 1) >= 0.65
      && Math.hypot(animal.position.x - origin.x, animal.position.y - origin.y) < (shy ? 34 : 25)
      && (shy || animal.land?.state === 'ALERT' && animal.land.age >= 0.42) && snakeCanReach(animal, villager));
    return !!snake && fleeSnake(villager, snake);
  }

  function recoverEnergy(villager, elapsed) {
    if (!villager.resting) {
      endConversation(villager);
      villager.leisure = null;
      const points = [...camp.interactionPoints, ...state.buildings
        .filter(site => site.state === 'completed' && ['house', 'family_house'].includes(site.type))
        .flatMap(buildingPoints)]
        .filter(point => distance(villager.tile, point) <= tuning.restRadius && !state.villagers.some(member =>
          member !== villager && member.resting?.destination?.x === point.x && member.resting?.destination?.y === point.y));
      const nearby = points.length && moveVillager(world, villager, points);
      villager.resting = {
        sheltered: Boolean(nearby), destination: nearby ? villager.route.at(-1) || villager.tile : null,
      };
      villager.workBreak = true;
      if (villager.route.length) {
        villager.activity = 'Going to rest';
        return;
      }
    }
    const pending = villager.preferredJob || villager.work || villager.routine;
    const reason = restReasons[pending?.job];
    villager.activity = reason ? `Resting before ${reason}` : 'Resting';
    villager.animation = pending ? 'sit' : 'sleep';
    const { sheltered, destination } = villager.resting;
    const atRestSpot = sheltered && destination.x === villager.tile.x && destination.y === villager.tile.y;
    const home = atRestSpot && state.buildings.find(site => ['house', 'family_house'].includes(site.type)
      && site.state === 'completed' && buildingPoints(site).some(point => point.x === destination.x && point.y === destination.y));
    const rate = home ? economy.homeRecovery * (home.type === 'family_house' ? familyRestRate(state) : 1)
      : atRestSpot ? tuning.shelteredRecovery : tuning.restRecovery;
    villager.needs.energy = Math.min(100, villager.needs.energy + elapsed * rate);
    track(villager, 'Seconds resting', elapsed);
    if (villager.needs.energy >= tuning.restUntil) {
      villager.workBreak = false;
      villager.resting = null;
      if (pending) villager.activity = 'Ready to resume work';
    }
  }

  function advanceVillager(villager, elapsed, treatments, familyVisits) {
    if (villager.lifeStage === 'baby') return;
    if (world.heldVillager === villager.id) {
      reveals.delete(villager.id);
      delete villager.holdStillUntil;
      endConversation(villager);
      return;
    }
    if (villager.snakeFlee) {
      if (villager.route.length) return;
      villager.snakeFlee = false;
      if (villager.work?.phase === 'deliver') {
        if (!moveVillager(world, villager, deliveryPoints())) cancelCommand(villager, 'Cannot reach storage.');
        return;
      }
    }
    if (reactToSnake(villager)) return;
    if (reveals.has(villager.id)) return;
    if (villager.holdStillUntil !== undefined) {
      if (state.time.seconds < villager.holdStillUntil) {
        villager.route = [];
        villager.currentTask = null;
        villager.animation = 'idle';
        villager.activity = `Hold Position (${Math.ceil(villager.holdStillUntil - state.time.seconds)}s)`;
        return;
      }
      releaseHold(villager);
    }
    if (advanceService(villager, elapsed)) return;
    if (villager.work?.job === 'rest_at_home' && !villager.route.length) {
      if (state.islandEvents.storm) {
        villager.activity = 'Sheltering from the storm';
        villager.animation = 'sit';
        return;
      }
      villager.activity = 'Resting at home';
      villager.animation = 'sleep';
      const home = getTarget(villager.work.ref);
      const rate = economy.homeRecovery * (home?.type === 'family_house' ? familyRestRate(state) : 1);
      villager.needs.energy = Math.min(100, villager.needs.energy + elapsed * rate);
      if (villager.needs.energy === 100) stop(villager);
      return;
    }
    const needsCare = illnessSeverity(villager) === 'critical';
    const receivingCare = (villager.illness || villager.needs.health < 100) && treatments.has(villager.id);
    const familyVisitor = familyVisits.get(villager.id);
    if (familyVisitor?.work?.job === 'family' && villager.work?.phase !== 'deliver' && !villager.work?.manual && !villager.currentTask?.manual) {
      clearRoute(villager);
      endConversation(villager);
      villager.work = null;
      villager.leisure = null;
      const face = memberPoints(familyVisitor).find(point => point.x === villager.tile.x && point.y === villager.tile.y)?.facing;
      if (face) villager.direction = { left: 'left', right: 'right', up: 'back', down: 'front' }[face];
      villager.activity = 'Spending time with ' + familyVisitor.name;
      villager.animation = Math.floor(familyVisitor.work.remaining / 0.7) % 2 ? 'talk' : 'idle';
      return;
    }
    if ((needsCare || receivingCare && villager.illness && villager.work?.phase !== 'deliver') && villager.work) {
      const pending = villager.preferredJob;
      clearRoute(villager);
      stop(villager);
      villager.preferredJob = pending;
    }
    if (villager.route.length) {
      track(villager, 'Seconds traveling', elapsed);
      villager.activity = villager.resting ? 'Going to rest'
        : villager.work?.phase === 'deliver' ? 'Carrying supplies' : villager.work?.walkLabel || 'Walking';
      if (villager.work?.phase === 'deliver') villager.animation = 'carry';
      return;
    }
    const { work } = villager;
    if (work?.phase === 'deliver') {
      deliver(villager);
      villager.animation = 'idle';
      return;
    }
    if (!work && receivingCare) {
      endConversation(villager);
      villager.activity = 'Waiting for care';
      villager.animation = 'sit';
      return;
    }
    if ((!work || work.phase === 'approach') && (villager.resting || villager.workBreak
      || villager.needs.energy < tuning.restBelow + (villager.pregnancy && villager.pregnancy.dueAt - state.time.seconds < survival.pregnancySeconds / 3 ? 7 : 0))) {
      recoverEnergy(villager, elapsed);
      return;
    }
    if (work) {
      if (work.phase === 'work') track(villager, `Seconds working · ${work.job}`, elapsed);
      if (work.phase === 'approach' || work.remaining <= elapsed || work.ref.kind === 'villager') {
        const { target, action, issue } = interaction(villager, work.ref, work.job);
        if (issue || action.job !== work.job) {
          cancelCommand(villager, issue || 'That task is no longer available.');
          return;
        }
        if (!action.points.some(point => point.x === villager.tile.x && point.y === villager.tile.y
          && walkable(world.collision, point))) {
          if (work.ref.kind === 'villager' && !allowMovingTargetRetry(villager)) return;
          if (moveVillager(world, villager, action.points, target.id)) {
            work.phase = 'approach';
            villager.activity = work.walkLabel || 'Returning to work';
          } else cancelCommand(villager, 'No reachable interaction point.');
          return;
        }
        if (work.phase === 'work' && work.remaining <= elapsed) {
          finishWork(villager, target);
          if (!villager.work) {
            if (!reveals.has(villager.id)) villager.activity = 'Idle';
            villager.animation = 'idle';
          }
          return;
        }
      }
      if (work.phase === 'approach') {
        beginWork(villager);
        return;
      }
      villager.activity = work.workLabel || labels[work.job];
      villager.animation = work.animation || jobAnimations[work.job] || work.job;
      work.remaining -= elapsed;
      return;
    }
    if (needsCare || villager.recoveryUntil > state.time.seconds && villager.needs.health < 55) {
      villager.activity = villager.illness ? 'Resting with critical illness' : 'Recovering after treatment';
      villager.animation = 'sick';
      return;
    }
    if (conversationActivity(villager, elapsed)) return;
    if (villager.needs.health >= 55 && leisureActivity(villager, elapsed)) return;
    villager.animation = villager.illness ? 'sick' : villager.carryingBaby ? 'holdBaby' : 'idle';
    if (villager.retryAt > state.time.seconds) return;
    villager.activity = villager.illness ? 'Unwell' : villager.carryingBaby ? 'Caring for a newborn' : 'Idle';
    if (villager.workPreference === 'rest') {
      chooseLeisure(villager);
      return;
    }
    const repeat = villager.preferredJob || villager.routine;
    if (repeat && (villager.preferredJob || villager.needs.health >= 55
      && (villager.workPreference === 'research' || routineNeeded(repeat)))) {
      resumeJob(villager, repeat);
      return;
    }
    villager.routine = null;
    if (villager.lifeStage === 'baby' || villager.needs.health < 55) return;
    villager.retryAt = state.time.seconds + tuning.decisionSeconds;
    if (chooseChore(villager)) return;
    if (villager.workPreference !== 'auto') villager.activity = `Waiting for ${villagerSkills[villager.workPreference].label.toLowerCase()} work`;
    chooseLeisure(villager);
  }

  function availableCollectibleTiles() {
    if (reachableCollectibleTiles) return reachableCollectibleTiles;
    const queue = [{ ...map.villagerSpawns[0] }];
    const seen = new Set();
    const key = ({ x, y }) => y * map.meta.width + x;
    seen.add(key(queue[0]));
    for (let index = 0; index < queue.length; index++) {
      const tile = queue[index];
      for (const offset of neighbors) {
        const next = { x: tile.x + offset.x, y: tile.y + offset.y };
        if (!walkable(world.collision, next) || seen.has(key(next))) continue;
        seen.add(key(next));
        queue.push(next);
      }
    }
    reachableCollectibleTiles = new Map(map.collectibleSpawnZones.map(zone => [zone.id,
      zone.tiles.filter(([x, y]) => seen.has(key({ x, y }))),
    ]));
    if (state.worldFlags.restore_garden) {
      const garden = map.buildingZones.find(zone => zone.id === 'garden_zone_001');
      reachableCollectibleTiles.set(garden.id, garden.tiles.filter(([x, y]) => seen.has(key({ x, y }))));
    }
    return reachableCollectibleTiles;
  }

  function keepOnlyTeaser() {
    const shell = state.worldFlags.light_campfire && state.activeCollectibles.find(item => item.assetId === teaserShell
      && walkable(world.collision, item.tile));
    state.activeCollectibles = shell ? [shell] : [];
  }

  function spawnCollectible() {
    const teaser = !completeBuilding('collection_hut');
    if (teaser) {
      if (!state.worldFlags.light_campfire) return;
      if (state.activeCollectibles.length) {
        if (walkable(world.collision, state.activeCollectibles[0].tile)) return;
        keepOnlyTeaser();
      }
    }
    const tilesByZone = availableCollectibleTiles();
    const replace = state.activeCollectibles.length >= 5
      ? state.activeCollectibles.findIndex(item => !state.villagers.some(member => member.work?.ref.id === item.id))
      : -1;
    if (state.activeCollectibles.length >= 5 && replace < 0) return;
    const active = new Set(state.activeCollectibles.filter((_, index) => index !== replace).map(item => item.assetId));
    const day = state.time.minutes >= 360 && state.time.minutes < 1140 ? 'day' : 'night';
    const weather = sampleWeather(state.weather, state.time.seconds).rain >= 0.12 ? 'rain' : 'clear';
    const learned = technologyPurchases(state);
    const requirements = {
      research_level_1: learned >= 1, research_level_2: learned >= 2, research_level_3: learned >= 3,
      cave_unlocked: state.worldFlags.light_cave, bridge_repaired: state.worldFlags.repair_bridge,
      flower_garden_restored: state.worldFlags.restore_garden,
    };
    const zonesFor = asset => asset.id === 'butterfly_moonlight' ? ['garden_zone_001'] : asset.spawn.mapZoneIds;
    const candidates = assets.collectibles.filter(asset => !active.has(asset.id)
      && (!teaser || asset.id === teaserShell)
      && (asset.spawn.timeOfDay.includes('any') || asset.spawn.timeOfDay.includes(day))
      && (asset.spawn.weather.includes('any') || asset.spawn.weather.includes(weather))
      && asset.spawn.requires.every(requirement => requirements[requirement])
      && zonesFor(asset).some(id => tilesByZone.get(id)?.length));
    if (!candidates.length) return;
    if (replace >= 0) state.activeCollectibles.splice(replace, 1);
    const undiscovered = candidates.filter(asset => !state.collectionProgress[asset.id].discovered);
    const pool = undiscovered.length ? undiscovered : candidates;
    const index = clock.collectIndex ?? 0;
    clock.collectIndex = index + 1;
    const asset = pool[index % pool.length];
    let zoneId = zonesFor(asset).find(id => tilesByZone.get(id)?.length);
    const tiles = tilesByZone.get(zoneId);
    let [x, y] = tiles[((index + 1) * 13) % tiles.length];
    if (teaser) {
      let nearest = Infinity;
      for (const zone of zonesFor(asset)) {
        for (const [tx, ty] of tilesByZone.get(zone) ?? []) {
          const steps = Math.abs(camp.tile.x - tx) + Math.abs(camp.tile.y - ty);
          if (steps >= nearest) continue;
          nearest = steps;
          [x, y, zoneId] = [tx, ty, zone];
        }
      }
    }
    const tile = { x, y };
    state.activeCollectibles.push({ id: `find_${asset.id}`, assetId: asset.id, zoneId, tile, position: tileToWorld(tile, tileSize) });
    if (teaser) emitEvent('collectible_teaser');
  }

  function inflictIllness(villager, cause = 'fever', forced = false, options = {}) {
    if (!villager || !state.villagers.includes(villager) || villager.illness) return false;
    const now = state.time.seconds;
    const tutorialSafe = Boolean(options.tutorialSafe);
    const startHp = tutorialSafe ? survival.tutorialIllnessHealth : forced ? 52 : 84;
    villager.needs.health = Math.min(villager.needs.health, startHp);
    villager.illness = {
      cause,
      tutorialSafe,
      startedAt: now,
      burden: tutorialSafe ? 32 : forced ? 52 : 24,
      nextExposureAt: now + survival.contagionInterval,
    };
    villager.reaction = { icon: 'sick', until: now + 2.4 };
    announce(tutorialSafe
      ? `${villager.name} is unwell! Unlock Medicine II (${technologyCost('medicine', 2)} Tech Points) and drag a healthy adult onto them.`
      : `${villager.name} caught a fever! Drag a healer onto them before their health runs out.`);
    emitEvent('illness', { villager, cause, forced, tutorialSafe });
    return true;
  }

  function startRecovery(villager) {
    delete villager.illness;
    villager.recoveryUntil = state.time.seconds + survival.recoverySeconds;
    villager.immunityUntil = state.time.seconds + survival.immunitySeconds;
  }

  function tickMeals(now, stage) {
    if (now < clock.nextNeeds) return;
    clock.nextNeeds += survival.mealInterval;
    const floor = stage >= 2 ? 0 : survival.tutorialFloor;
    const hungerMult = foodDemandMultiplier(state);
    const hungry = [...state.villagers].sort((a, b) => a.needs.hunger - b.needs.hunger);
    for (const villager of hungry) {
      const needs = villager.needs;
      needs.hunger = Math.max(0, needs.hunger - foodUse(villager) * hungerMult);
      if (needs.hunger <= survival.mealAt && pay({ food: 1 })) {
        needs.hunger += survival.mealValue;
        world.onSound?.('jobs/eat', villager.position);
        track(villager, 'Food consumed');
      }
      if (needs.hunger > survival.starvationAt) {
        delete villager.starvedAt;
        continue;
      }
      villager.starvedAt ??= now;
      if (now - villager.starvedAt < survival.starvationGrace) continue;
      if (needs.health > floor) needs.health = Math.max(floor, needs.health - survival.starvationDamage);
      if (needs.health <= 0) killVillager(villager, 'starvation');
    }
    const { status } = foodSecurity(state);
    const urgency = { steady: 0, low: 1, critical: 2, starving: 3 };
    if (state.villagers.length && status !== 'steady' && (urgency[status] > (urgency[story.lastFoodStatus] ?? 0)
      || now - story.lastLowFoodWarnAt >= survival.warningCooldown)) {
      story.lastLowFoodWarnAt = now;
      announce(status === 'starving' ? 'Villagers are starving. Bring in food now.'
        : status === 'critical' ? 'Food is critically low. Send a worker to berries, crops, or fish now.'
        : 'Less than a day of food remains. Assign a villager to bring in more.');
      emitEvent('low_food', { food: resources.get('food') });
    }
    story.lastFoodStatus = status;
  }

  function tickExposure(villager, rain, now, stage) {
    const { illness } = villager;
    if (stage !== 2 || illness.spread || illness.cause === 'contagion' || now < illness.nextExposureAt) return;
    illness.nextExposureAt = now + survival.contagionInterval;
    const eligible = state.villagers.filter(member => member !== villager && !member.illness
      && member.lifeStage !== 'baby' && !(member.immunityUntil > now) && member.id !== world.heldVillager);
    if (eligible.filter(member => !['baby', 'child'].includes(member.lifeStage) && member.needs.health >= 65).length < 2) return;
    const contact = eligible.find(member => member.work?.job !== 'heal' && distance(member.tile, villager.tile) <= survival.contagionRadius);
    if (!contact) {
      delete illness.exposure;
      return;
    }
    if (illness.exposure?.id !== contact.id) illness.exposure = { id: contact.id, seconds: 0 };
    else {
      const season = computeSeasonState(state.time.day);
      const plagueContagion = season.eventId === 'plague'
        ? (state.abilities.storm_resilience ? 1.15 : season.event.contagionMultiplier) : 1;
      illness.exposure.seconds += survival.contagionInterval * (rain >= 0.12 || contact.needs.hunger < 45 ? 1.5 : 1) * plagueContagion;
    }
    if (illness.exposure.seconds >= survival.contagionExposure) {
      illness.spread = inflictIllness(contact, 'contagion');
      delete illness.exposure;
    }
  }

  function tickIllness(elapsed, now, rain, stage) {
    for (const villager of [...state.villagers]) {
      const { illness, needs } = villager;
      if (!illness) {
        if (villager.recoveryUntil > now && needs.hunger > 35 && needs.health < 85) {
          needs.health = Math.min(85, needs.health + elapsed * (villager.route.length || villager.work ? 0.45 : 0.8));
        }
        continue;
      }
      if (illness.tutorialSafe) {
        needs.health = Math.max(Math.min(needs.health, survival.tutorialFloor), needs.health - survival.tutorialIllnessDrain * elapsed);
        continue;
      }
      illness.burden ??= survival.seriousAt;
      illness.nextExposureAt ??= now + survival.contagionInterval;
      const severity = illnessSeverity(villager);
      const canRecover = severity === 'mild' && needs.hunger >= 60 && needs.health >= 60 && !villager.work && !villager.route.length;
      const risk = (rain >= 0.6 ? survival.illnessRain[1] : rain >= 0.12 ? survival.illnessRain[0] : 0)
        + (needs.hunger <= 25 ? survival.illnessHungry : 0) + (villager.lifeStage === 'elder' ? survival.illnessElder : 0);
      const season = computeSeasonState(state.time.day);
      const plagueGrowth = season.eventId === 'plague'
        ? (state.abilities.storm_resilience ? 1.12 : season.event.illnessGrowthMultiplier) : 1;
      illness.burden = Math.max(0, Math.min(100, illness.burden + (canRecover ? -survival.mildRecovery : (survival.illnessGrowth + risk) * plagueGrowth) * elapsed));
      if (illness.burden === 0) {
        startRecovery(villager);
        continue;
      }
      const current = illnessSeverity(villager);
      if (current !== 'mild' && !illness.majorNotified) {
        illness.majorNotified = true;
        emitEvent('major_illness', { villager });
      }
      const drain = survival.illnessDrain[current] + risk;
      const floor = stage < 2 ? Math.min(needs.health, survival.tutorialFloor) : 0;
      needs.health = Math.max(floor, needs.health - drain * elapsed);
      if (needs.health <= 0) {
        killVillager(villager, 'sickness');
        continue;
      }
      if (current === 'critical' && !illness.criticalWarned) {
        illness.criticalWarned = true;
        villager.reaction = { icon: 'danger', until: now + 3 };
        announce(villager.name + ' is critically ill. Assign a healer now.');
      }
      if (current !== 'mild') tickExposure(villager, rain, now, stage);
    }
    if (stage === 1 && !story.seenEvents.first_illness && !state.villagers.some(member => member.illness)) {
      const victim = pickIllnessCandidate();
      if (victim) inflictIllness(victim, 'fever', true, { tutorialSafe: true });
    } else if (now >= clock.nextIllness) {
      const season = computeSeasonState(state.time.day);
      const plagueCadence = season.eventId === 'plague'
        ? (state.abilities.storm_resilience ? 0.72 : season.event.illnessCadenceMultiplier) : 1;
      const medicineCadence = technologyEffects(state, 'medicine').illnessCadence ?? 1;
      clock.nextIllness = now + (rain >= 0.12 ? survival.rainyIllnessCadence : survival.illnessCadence) * plagueCadence * medicineCadence;
      const victim = pickIllnessCandidate();
      const adults = state.villagers.filter(member => !['child', 'baby'].includes(member.lifeStage));
      const capacity = Math.max(1, Math.floor(adults.length / 4) + (season.eventId === 'plague' ? 1 : 0));
      const active = state.villagers.filter(member => member.illness).length;
      if (stage === 2 && active < capacity && victim && (season.eventId === 'plague' || rain >= 0.12 || victim.needs.energy < 65 || victim.needs.hunger < 60)) {
        inflictIllness(victim, season.eventId === 'plague' ? 'plague' : rain >= 0.12 ? 'storm_chill' : 'fever');
      }
    }
  }

  function killVillager(villager, cause = 'sickness') {
    if (!villager || !state.villagers.includes(villager)) return null;
    const now = state.time.seconds;
    const rememberedName = id => state.villagers.find(member => member.id === id)?.name
      || state.graves.find(grave => grave.villagerId === id)?.name;
    const family = {
      partner: villager.relationships.partner || null,
      parents: [...(villager.relationships.parents || [])],
      children: [...(villager.relationships.children || [])],
      partnerName: rememberedName(villager.relationships.partner) || null,
      parentNames: (villager.relationships.parents || []).map(rememberedName).filter(Boolean),
      childNames: (villager.relationships.children || []).map(rememberedName).filter(Boolean),
    };
    const best = Object.keys(villagerSkills).map(skill => ({ skill, ...skillProgress(villager, skill) }))
      .sort((a, b) => b.xp - a.xp)[0];
    endConversation(villager);
    state.villagers = state.villagers.filter(member => member.id !== villager.id);
    if (world.heldVillager === villager.id) world.heldVillager = null;
    for (const member of state.villagers) {
      if (member.relationships.partner === villager.id) delete member.relationships.partner;
      if (member.relationships.bonds) delete member.relationships.bonds[villager.id];
      if (member.work?.ref?.kind === 'villager' && member.work.ref.id === villager.id) cancelCommand(member, 'The villager has passed away.');
      if (family.partner === member.id || family.parents.includes(member.id) || family.children.includes(member.id)) {
        member.reaction = { expression: 'sad', icon: 'love', until: now + 5 };
      }
    }
    const grave = {
      id: `grave_${story.nextGraveId++}`,
      name: villager.name,
      villagerId: villager.id, founder: villager.founder, lifeStage: villager.lifeStage, family,
      genetics: villager.genetics,
      bestSkill: best.xp ? { name: villagerSkills[best.skill].label, rank: best.rank.name, xp: best.xp } : null,
      age: villager.age,
      cause,
      day: state.time.day,
      tile: { x: villager.tile.x, y: villager.tile.y },
      position: tileToWorld(villager.tile, tileSize),
      tendedCount: 0,
      createdAt: now,
    };
    state.graves.push(grave);
    updateCaregivers();
    story.deathCount = (story.deathCount || 0) + 1;
    if (cause === 'sickness') story.sicknessDeathCount = (story.sicknessDeathCount || 0) + 1;
    else if (cause === 'starvation') story.starvationDeathCount = (story.starvationDeathCount || 0) + 1;
    else if (cause === 'old_age') story.oldAgeDeathCount = (story.oldAgeDeathCount || 0) + 1;

    const msg = cause === 'sickness'
      ? `${villager.name} died of untreated sickness. Drop a villager at their memorial and learn Healing to protect survivors.`
      : cause === 'starvation'
        ? `${villager.name} starved to death! Gather Food immediately.`
          : cause === 'snake bite' ? `${villager.name} died from a snake bite.`
            : cause === 'lightning' ? `${villager.name} died after being struck by lightning.`
          : `${villager.name} passed away peacefully at age ${villager.age}.`;
    announce(msg);
    emitEvent('death', { cause, villager, grave });
    if (state.villagers.length === 0) {
      emitEvent('colony_lost', { gravesCount: state.graves.length });
    }
    return grave;
  }

  function pickIllnessCandidate() {
    const candidates = state.villagers.filter(member => member.lifeStage !== 'baby' && !member.illness
      && !(member.immunityUntil > state.time.seconds));
    if (!candidates.length) return null;
    return candidates.sort((a, b) => {
      const aBusy = a.work || a.preferredJob ? 1 : 0;
      const bBusy = b.work || b.preferredJob ? 1 : 0;
      if (aBusy !== bBusy) return aBusy - bBusy;
      const aScore = a.needs.energy + a.needs.hunger - (a.lifeStage === 'elder' ? 20 : 0);
      const bScore = b.needs.energy + b.needs.hunger - (b.lifeStage === 'elder' ? 20 : 0);
      return aScore - bScore;
    })[0];
  }

  function updateCaregivers() {
    const babies = state.villagers.filter(member => member.lifeStage === 'baby');
    const adults = state.villagers.filter(member => member.lifeStage === 'adult' || member.lifeStage === 'elder');
    for (const adult of adults) delete adult.carryingBaby;
    for (const baby of babies.filter(member => member.development === 'crawling')) {
      if (!adults.some(member => member.id === baby.caregiverId)) {
        const caregiver = adults.find(member => baby.relationships.parents?.includes(member.id)) || adults[0];
        if (caregiver) baby.caregiverId = caregiver.id;
        else delete baby.caregiverId;
      }
    }
    for (const baby of babies.filter(member => member.development === 'carried')) {
      const healthy = adults.filter(member => !member.carryingBaby && illnessSeverity(member) !== 'critical' && member.needs.health >= 30);
      const caregiver = healthy.find(member => member.id === baby.caregiverId)
        || healthy.find(member => baby.relationships.parents?.includes(member.id)) || healthy[0];
      if (!caregiver) {
        delete baby.caregiverId;
        baby.activity = 'Resting in a safe spot';
        continue;
      }
      baby.caregiverId = caregiver.id;
      caregiver.carryingBaby = baby.id;
      baby.tile = { ...villagerNavigationTile(world, caregiver) };
      baby.position = { ...caregiver.position };
      baby.direction = caregiver.direction;
      baby.activity = 'Carried by ' + caregiver.name;
      baby.animation = 'idle';
      baby.route = [];
      if (caregiver.work && caregiver.work.phase !== 'deliver' && !survival.newbornJobs.has(caregiver.work.job)) {
        const pending = caregiver.preferredJob;
        clearRoute(caregiver);
        stop(caregiver);
        caregiver.preferredJob = pending;
      }
    }
  }

  function crawlInNursery(baby, now) {
    if (baby.route.length) {
      baby.activity = 'Crawling';
      return;
    }
    baby.animation = 'sit';
    baby.activity = 'Playing near the nursery';
    if (baby.nextCrawlAt > now) return;
    baby.nextCrawlAt = now + 7 + (baby.appearance.seed >>> 0) % 5;
    const caregiver = state.villagers.find(member => member.id === baby.caregiverId);
    if (caregiver && distance(baby.tile, caregiver.tile) <= survival.nurseryRadius && !(baby.nextCareAt > now)) {
      baby.nextCareAt = now + 40;
      caregiver.needs.energy = Math.max(0, caregiver.needs.energy - 2);
      caregiver.reaction ??= { expression: 'happy', until: now + 1 };
    }
    const offset = (Math.floor(now / 7) + (baby.appearance.seed >>> 0)) % neighbors.length;
    const points = [...neighbors.slice(offset), ...neighbors.slice(0, offset)]
      .map(({ x, y }) => ({ x: baby.tile.x + x, y: baby.tile.y + y }))
      .filter(tile => distance(tile, baby.nursery) <= survival.nurseryRadius && walkable(world.collision, tile));
    if (points.length) moveVillager(world, baby, [points[0]]);
  }

  function advanceFamilies(now) {
    for (const parent of [...state.villagers]) {
      if (!(parent.pregnancy?.dueAt <= now)) continue;
      const { partnerId, genetics } = parent.pregnancy;
      delete parent.pregnancy;
      const partner = state.villagers.find(member => member.id === partnerId);
      const grave = !partner && state.graves.find(entry => entry.villagerId === partnerId);
      const baby = spawnChild(parent, partner, { planned: true, genetics, rememberedParent: grave, partnerId });
      if (grave) {
        (grave.family.children ??= []).push(baby.id);
        (grave.family.childNames ??= []).push(baby.name);
      }
    }
    for (const villager of [...state.villagers]) {
      const duration = phaseDuration(villager);
      const elapsed = now - villager.stageSince;
      if (villager.lifeStage === 'baby' && villager.development === 'carried' && elapsed >= survival.carriedSeconds) {
        villager.development = 'crawling';
        if (!walkable(world.collision, villager.nursery) || distance(villager.tile, villager.nursery) > survival.nurseryRadius) {
          villager.nursery = { ...villager.tile };
        }
        announce(villager.name + ' learned to crawl!');
        emitEvent('first_steps', { villager });
      }
      if (elapsed >= duration) {
        const next = { baby: 'child', child: 'adult', adult: 'elder' }[villager.lifeStage];
        if (!next) {
          killVillager(villager, 'old_age');
          continue;
        }
        if (next === 'child') {
          clearRoute(villager);
          if (villager.genetics?.inherited) villager.appearance.hairStyle = hasInheritedCurls(villager.genetics) ? 'curly' : 'short';
          delete villager.development;
          delete villager.caregiverId;
          delete villager.nursery;
        }
        villager.lifeStage = next;
        villager.stageSince += duration;
        villager.age = villager.stageAge = { child: 2, adult: 18, elder: 65 }[next];
        if (next === 'adult' && villager.relationships.parents?.length) story.generationalMilestone = true;
        villager.reaction = { icon: 'happy', expression: 'happy', until: now + 2 };
        announce(villager.name + (next === 'child' ? ' is now a child.' : ' is now an ' + next + '.'));
        emitEvent('life_stage', { villager, stage: next });
      } else {
        const endAge = { baby: 2, child: 18, adult: 65, elder: 92 }[villager.lifeStage];
        const startAge = villager.stageAge ?? villager.age;
        villager.age = Math.max(villager.age, Math.floor(startAge + Math.max(0, endAge - startAge) * elapsed / duration));
        if (villager.development === 'crawling') crawlInNursery(villager, now);
      }
    }
    if (!story.warnedSuccession && state.villagers.some(member => member.founder
      && (member.lifeStage === 'elder' || now - member.stageSince >= survival.adultSeconds * 0.65))
      && !state.villagers.some(member => member.pregnancy || member.relationships.parents?.length)) {
      story.warnedSuccession = true;
      announce('Your founders are aging. Open the Family House to check the village’s plans for a next generation.');
    }
    updateCaregivers();
  }

  function advance(elapsed) {
    for (const [id, reveal] of reveals) {
      reveal.age += elapsed / (state.time.speed || 1);
      if (reveal.age >= reveal.duration || !state.villagers.some(villager => villager.id === id)) {
        reveals.delete(id);
        const villager = state.villagers.find(member => member.id === id);
        if (villager) villager.activity = 'Idle';
      }
    }
    const now = state.time.seconds;
    const nextSeason = computeSeasonState(state.time.day);
    if (state.season?.phase !== nextSeason.phase || state.season?.eventId !== nextSeason.eventId) {
      state.season = nextSeason;
      if (nextSeason.event) {
        announce(`${nextSeason.label} has begun (${nextSeason.daysRemaining} days). ${nextSeason.event.summary}`);
        if (!state.islandEvents.storm && nextSeason.eventId === 'dry_season') world.climate.setWeather('clear');
        if (!state.islandEvents.storm && nextSeason.eventId === 'lightning_storm') world.climate.setWeather('heavy_rain');
      } else {
        announce(`Calm Season arrived (${nextSeason.daysRemaining} days before ${nextSeason.nextEventLabel}).`);
      }
      emitEvent('season', { season: nextSeason });
    } else {
      state.season = nextSeason;
    }
    if (state.fishingDaily.day !== state.time.day) {
      state.fishingDaily = { day: state.time.day, attempts: 0 };
    }
    const rain = sampleWeather(state.weather, now).rain;
    const stage = getSurvivalStage(world);

    if (nextSeason.eventId === 'lightning_storm' && stage >= 2) {
      if (!state.abilities.storm_resilience) {
        for (const member of state.villagers) {
          if (member.work && member.work.job !== 'rest_at_home' && member.work.job !== 'heal') {
            member.needs.energy = Math.max(0, member.needs.energy - elapsed * 0.25);
          }
        }
        clock.nextStormStrike ??= now + nextSeason.event.stormInjuryIntervalSec;
        if (!state.islandEvents.storm && now >= clock.nextStormStrike) {
          clock.nextStormStrike = now + nextSeason.event.stormInjuryIntervalSec;
          const exposed = state.villagers.find(m => m.lifeStage !== 'baby' && m.id !== world.heldVillager
            && m.work && !stormSheltered(m));
          if (exposed) {
            exposed.needs.health = Math.max(Math.min(15, exposed.needs.health), exposed.needs.health - nextSeason.event.stormInjuryDamage);
            exposed.reaction = { icon: 'warn', until: now + 2 };
            announce(`${exposed.name} was rattled by a lightning strike! Learn Storm resilience or shelter villagers.`);
          }
        }
      }
    } else {
      delete clock.nextStormStrike;
    }

    tickMeals(now, stage);
    tickIllness(elapsed, now, rain, stage);
    advanceFamilies(now);
    wildFood.tick(now, rain);
    sampleFoodTrend(state);
    islandEvents.tick();

    if (now >= clock.nextCollectible) {
      clock.nextCollectible = now + 17;
      spawnCollectible();
    }
    let collisionDirty = false;
    for (const object of map.objects) {
      const resource = state.objects[object.id];
      if (resource.regrowAt && resource.regrowAt <= now) {
        if (['berry_bush', 'palm_tree', 'mushroom'].includes(object.type)) continue;
        const wasGone = resource.state === 'gone';
        const max = sourceCapacity(object);
        resource.amount = max;
        resource.state = object.state;
        delete resource.depleted;
        delete resource.regrowAt;
        if (wasGone) collisionDirty = true;
      }
    }
    if (collisionDirty) refreshCollision();
    const treatments = new Set();
    const familyVisits = new Map();
    for (const member of state.villagers) {
      if (world.heldVillager === member.id || member.holdStillUntil > now || member.snakeFlee) continue;
      if (member.work?.job === 'heal' && illnessSeverity(member) !== 'critical') treatments.add(member.work.ref.id);
      if (member.work?.job === 'family' && member.work.phase === 'work') familyVisits.set(member.work.ref.id, member);
    }
    state.villagers.slice().forEach(villager => advanceVillager(villager, elapsed, treatments, familyVisits));
    checkAchievements();
  }

  state.crops ??= [];
  state.paths ??= [];
  state.world.difficulty ??= BALANCE_CONFIG.defaultDifficulty;
  state.world.berrySeeds ??= 0;
  state.animalEcology ??= createInitialAnimalEcology(state.world.difficulty);
  state.fishingDaily ??= { day: state.time.day, attempts: 0 };
  state.fishingPressure ??= {};
  state.season ??= computeSeasonState(state.time.day);
  state.fishingStocks ??= {};
  state.activeCollectibles ??= [];
  state.collectionRewards ??= {};
  if (state.worldFlags.unblock_spring && !state.crops.length) state.crops = createFarmPlots(map);
  // Preserve active legacy plots. Empty excess plots can safely be retired.
  state.crops = state.crops.filter((crop, index) => index < 6 || crop.stage > 0
    || state.villagers.some(member => member.work?.ref.id === crop.id));
  for (const crop of state.crops) crop.plannedCrop ??= crop.cropType;
  for (const villager of state.villagers) {
    initializeVillagerQuirks(villager);
    initializeVillagerProgress(villager);
    initializeVillagerGenetics(villager);
    if (villager.work?.job === 'research' && villager.work.ref?.id === camp.id) {
      const previousStudy = villager.preferredJob;
      clearRoute(villager);
      stop(villager);
      villager.preferredJob = previousStudy;
    }
    if (villager.work?.phase === 'deliver' && !Number.isFinite(villager.work.haul)) {
      villager.work.haul = haulSize(villager);
      villager.work.xpAwarded = true;
    }
  }
  updateCaregivers();
  const gameplay = {
    advance, islandEvents, snakeBite, inspectDrop, inspectTarget, pickUp, cancelPickup, prepareMovement, assign, move(villager, tile) {
      const result = move(villager, tile);
      if (!result) villager.appearance.heldObject = 'none';
      return result;
    }, drop, place, moveBuilding, destroyBuilding, togglePath, penAnimals, captureAnimalToPen, breedInPen, releaseFromPen, research, stop(villager) {
      delete villager.holdStillUntil;
      clearRoute(villager);
      stop(villager);
      villager.retryAt = state.time.seconds + tuning.stopSeconds;
      villager.activity = 'Taking a break';
    },
    holdStill, releaseHold, setWorkPreference, familyOptions, settlerOptions, welcomeSettler, configureCrop, collectionMilestones, startService,
    setDiagnostics(enabled) { diagnosticsEnabled = enabled; },
    diagnosticsFor(id) { return { ...diagnostics.get(id) }; },
    promoteChampion,
    checkAchievements,
    refreshCollision, spawnCollectible,
    inflictIllness,
    killVillager,
    triggerBirth(a, b) {
      const adults = state.villagers.filter(v => v.lifeStage === 'adult');
      const p1 = a || adults[0] || state.villagers[0];
      const p2 = b || adults.find(v => v !== p1) || state.villagers.find(v => v !== p1);
      if (!p1 || !p2) return null;
      return spawnChild(p1, p2);
    },
    get revision() { return revision; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
  };
  refreshCollision();
  updateSpringLayout();
  if (!completeBuilding('collection_hut')) keepOnlyTeaser();
  const stoneDeficit = Math.max(protectedStone() - stoneSupply(), bridgeReserve() - accessibleStone());
  const recoveryDeposit = stoneAccess.sources[0];
  if (stoneDeficit > 0 && recoveryDeposit) state.objects[recoveryDeposit.id].amount += stoneDeficit;
  world.gameplay = gameplay;
  return gameplay;
}
