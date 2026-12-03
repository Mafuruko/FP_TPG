import { describeInteraction } from './assets.js';
import { birdAnimations, initializeBird, updateBird } from './birds.js';
import { createClimate } from './climate.js';
import { initializeDolphin, updateDolphin } from './dolphin.js';
import { fishAnimations, initializeFish, updateFish, updateFishParticles } from './fish.js';
import { recordGroundTravel, resolveVillagerSpacing, updateGroundParticles, villagerGroundTuning } from './ground.js';
import { initializeLandWildlife, landWildlifeTuning, updateLandWildlife } from './land-wildlife.js';
import { findRoute, neighbors, sameTile, tileToWorld, walkable, worldToTile } from './geometry.js';
import { buildingRequirement, campStorage, economy, isStorage, storageBonus, tileDistance } from './progression.js';
import { villagerWorkTuning } from './villagers.js';
import { sourceCapacity } from './survival.js';
import { initializeTurtle, updateShoreRipples, updateTurtle } from './turtle.js';
import { createWildlifeDirector } from './wildlife-director.js';
import { createInitialChallenges, createInitialStoryState, STORY_CONFIG } from './story.js';
import { BALANCE_CONFIG, computeSeasonState, createInitialAnimalEcology, pickDedicatedRespawnIds } from './balance.js';

export const abilities = [
  ['gather', 'Gathering', 'gather', true], ['chop', 'Woodcutting', 'chop', true],
  ['mine', 'Stone gathering', 'mine', true], ['build', 'Basic construction', 'build', true],
  ['research', 'Research', 'research', true], ['farm', 'Farming', 'farm', false],
  ['fish', 'Fishing', 'fish', false], ['heal', 'Healing', 'heal', false],
  ['hunt', 'Hunting', null, false], ['advanced_construction', 'Advanced construction', 'build', false],
  ['crop_protection', 'Crop protection', null, false], ['storm_resilience', 'Storm resilience', null, false],
  ['master_logistics', 'Master logistics', null, false],
  ['ancient_knowledge', 'Ancient knowledge', 'investigate', false],
].map(([id, name, animation, startsUnlocked]) => ({ id, name, animation, startsUnlocked }));

export const skillDefinitions = abilities
  .filter(ability => ability.animation)
  .map(ability => ({ id: ability.id, name: ability.name, abilityId: ability.id }));

export function createResourceManager(amounts, limits = {}) {
  const listeners = new Set();
  function valid(key, amount) {
    return Object.hasOwn(amounts, key) && Number.isFinite(amount) && amount >= 0;
  }
  function set(key, value) {
    if (amounts[key] !== value) {
      amounts[key] = value;
      listeners.forEach(listener => listener(key, value));
    }
    return value;
  }
  const limit = key => limits[key] ?? Infinity;
  const space = key => Math.max(0, limit(key) - amounts[key]);
  return {
    get: key => amounts[key],
    limit, space,
    setLimits(next) { limits = next; },
    add: (key, amount) => valid(key, amount) ? set(key, amounts[key] + Math.min(space(key), amount)) : undefined,
    remove: (key, amount) => valid(key, amount) && amount <= amounts[key] ? set(key, amounts[key] - amount) : undefined,
    canAfford: costs => Object.entries(costs).every(([key, value]) => valid(key, value) && amounts[key] >= value),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function syncStorageLimits(world) {
  const limits = { ...campStorage };
  for (const site of world.state.buildings) {
    if (!isStorage(site)) continue;
    for (const [key, value] of Object.entries(storageBonus(world.assets, site.type))) limits[key] += value;
  }
  world.resources.setLimits(limits);
}

export function habitatMatches(map, animal, tile, habitat, collision = map.collisionGrid) {
  const { x, y } = tile;
  const terrain = map.terrainGrid[y]?.[x];
  const region = map.regionGrid[y]?.[x];
  const water = map.waterBodyGrid[y]?.[x];
  return habitat.terrain.includes(terrain)
    && (!habitat.regions || habitat.regions.includes(region))
    && (!habitat.waterBodies || habitat.waterBodies.includes(water))
    && (animal.movementType !== 'ground' || walkable(collision, tile));
}

export function habitatAllows(map, animal, tile, collision = map.collisionGrid) {
  const { width, height } = animal.collisionFootprint;
  const firstX = tile.x - Math.floor((width - 1) / 2);
  const habitats = Object.values(animal.metadata.habitatMapping);
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      if (!habitats.some(habitat => habitatMatches(map, animal, { x: firstX + dx, y: tile.y - dy }, habitat, collision))) return false;
    }
  }
  return true;
}

function createWildlife(map, animals) {
  const origin = map.villagerSpawns[0];
  const occupied = [];
  const habitatTiles = new Map();
  const instances = animals.flatMap((animal, index) => {
    const candidates = [];
    map.terrainGrid.forEach((row, y) => row.forEach((_, x) => {
      const tile = { x, y };
      if (habitatAllows(map, animal, tile)) candidates.push(tile);
    }));
    habitatTiles.set(animal.id, candidates);
    const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const score = tile => distance(tile, origin) + occupied.reduce((penalty, other) =>
      penalty + Math.max(0, 7 - distance(tile, other)) * 2, 0);
    const tile = candidates.sort((a, b) => score(a) - score(b))[0];
    if (!tile) return [];
    occupied.push(tile);
    return [{
      id: `animal_${index + 1}`, assetId: animal.id, tile, position: tileToWorld(tile, map.meta.tileSize),
      direction: 'left', animation: animal.idle, route: [], moves: index,
    }];
  });
  return { instances, habitatTiles };
}

function previewCollectibles(map, collectibles) {
  const zones = new Map(map.collectibleSpawnZones.map(zone => [zone.id, zone]));
  const fromEachCategory = ['seashell', 'mineral', 'artifact', 'butterfly'];
  return fromEachCategory.flatMap(category => {
    const asset = collectibles.find(item => item.category === category && item.spawn.mapZoneIds.some(id => zones.get(id)?.tiles.length));
    if (!asset) return [];
    const zone = asset.spawn.mapZoneIds.map(id => zones.get(id)).find(entry => entry?.tiles.length);
    const [x, y] = zone.tiles[Math.floor(zone.tiles.length / 2)];
    return [{ id: `preview_${asset.id}`, assetId: asset.id, zoneId: zone.id, tile: { x, y }, position: tileToWorld({ x, y }, map.meta.tileSize) }];
  });
}

export function createWorld(assets) {
  const map = assets.terrain.metadata;
  const { tileSize } = map.meta;
  const wildlife = createWildlife(map, assets.animals);
  const startingRoster = [
    ['Luna', 4821, 'adult', 23], ['Kai', 127, 'adult', 26], ['Mira', 719, 'adult', 31],
    ['Tavi', 116, 'child', 9], ['Oren', 806, 'elder', 78],
  ];
  const state = {
    version: 1,
    world: {
      mapId: assets.terrain.id, populationCapacity: map.villagerSpawns.length,
      difficulty: BALANCE_CONFIG.defaultDifficulty, berrySeeds: 0,
    },
    resources: { food: 28, wood: 0, stone: 0, knowledge: 0 },
    villagers: map.villagerSpawns.map((tile, index) => {
      const [name, seed, lifeStage, age] = startingRoster[index];
      const { id: _, name: _name, lifeStage: _stage, direction, animation, ...appearance } =
        assets.generateVillager(seed, { stage: lifeStage });
      return {
        id: `villager_${String(index + 1).padStart(3, '0')}`, name, lifeStage, age, appearance,
        position: tileToWorld(tile, tileSize), tile, direction, animation, currentTask: null, route: [],
        preferredJob: null, needs: { hunger: 90, energy: 100, health: 100 }, skills: {}, relationships: {},
      };
    }),
    objects: Object.fromEntries(map.objects.map(object => [object.id, {
      state: object.state, amount: object.resource ? Math.min(sourceCapacity(object), object.resource.initialAmount) : null,
    }])),
    buildings: [],
    paths: [],
    wildlife: wildlife.instances,
    animalEcology: createInitialAnimalEcology(BALANCE_CONFIG.defaultDifficulty),
    fishingDaily: { day: 1, attempts: 0 },
    season: computeSeasonState(1),
    activeCollectibles: [],
    collectionProgress: Object.fromEntries(assets.collectibles.map(({ id }) => [
      id, { collectibleId: id, discovered: false, discoveryCount: 0, firstDiscoveredAt: null },
    ])),
    abilities: Object.fromEntries(abilities.map(ability => [ability.id, ability.startsUnlocked])),
    achievements: {}, worldFlags: {},
    story: createInitialStoryState(),
    challenges: createInitialChallenges(),
    graves: [],
    time: { seconds: 0, minutes: 480, day: 1, speed: 1, paused: false },
    weather: { current: 'clear' },
    settings: { musicVolume: 100 },
  };
  const world = {
    assets, map, state, resources: createResourceManager(state.resources, campStorage), collision: map.collisionGrid.map(row => row.slice()),
    climate: createClimate(state),
    habitatTiles: wildlife.habitatTiles,
    respawnSites: pickDedicatedRespawnIds(map),
    fishParticles: [],
    groundParticles: [],
    shoreRipples: [],
    objects: new Map([...map.objects, ...map.fishingSpots].map(object => [object.id, object])),
    collectiblePreviews: previewCollectibles(map, assets.collectibles),
  };
  initializeWorldWildlife(world);
  return world;
}

function birdCanLand(world, asset, tile) {
  return walkable(world.collision, tile) && !world.map.waterBodyGrid[tile.y][tile.x]
    && habitatAllows(world.map, asset, tile);
}

function turtleCanTravel(world, asset, tile, transit = false) {
  const { width, height } = asset.collisionFootprint;
  const firstX = tile.x - Math.floor((width - 1) / 2);
  const habitats = Object.values(asset.metadata.habitatMapping);
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const point = { x: firstX + dx, y: tile.y - dy };
      const water = world.map.waterBodyGrid[point.y]?.[point.x];
      const deepTransit = transit && water === 'ocean_001' && world.map.terrainGrid[point.y]?.[point.x] === 'deep_water';
      if (!deepTransit && !habitats.some(habitat => habitatMatches(world.map, asset, point, habitat))) return false;
      if (!water && !walkable(world.collision, point)) return false;
    }
  }
  return true;
}

export function initializeWorldWildlife(world) {
  for (const entity of world.state.wildlife) initializeAnimal(world, entity, world.assets.registry.get(entity.assetId));
}

function initializeAnimal(world, entity, asset, transit = false) {
  if (birdAnimations[asset.key]) initializeBird(world, entity, asset, tile => birdCanLand(world, asset, tile));
  if (fishAnimations[asset.key]) initializeFish(world, entity, asset);
  if (asset.key === 'dolphin') initializeDolphin(world, entity, tile => habitatAllows(world.map, asset, tile));
  if (landWildlifeTuning[asset.key]) initializeLandWildlife(entity, asset.key);
  if (asset.key === 'turtle') initializeTurtle(world, entity, tile => turtleCanTravel(world, asset, tile, transit));
}

export function enableWildlifeDirector(world, options) {
  world.wildlifeDirector = createWildlifeDirector(world, {
    canTravel: (asset, tile, transit) => asset.key === 'turtle' ? turtleCanTravel(world, asset, tile, transit)
      : habitatAllows(world.map, asset, tile, world.collision),
    canLand: (asset, tile) => birdCanLand(world, asset, tile),
    initialize: (entity, asset, transit) => initializeAnimal(world, entity, asset, transit),
    advance: advanceEntity,
  }, options);
  return world.wildlifeDirector;
}

const mapFacing = { up: 'back', down: 'front', left: 'left', right: 'right' };

export function villagerNavigationTile(world, villager) {
  const tile = worldToTile(villager.position, world.map.meta.tileSize);
  return walkable(world.collision, tile) ? tile : villager.tile;
}

export function moveVillager(world, villager, destinations, targetId = null) {
  const { tileSize } = world.map.meta;
  const start = villagerNavigationTile(world, villager);
  const route = findRoute(world.collision, start, destinations);
  if (!route) return false;
  villager.route = route.path;
  if (!sameTile(villager.position, tileToWorld(start, tileSize))
    && !sameTile(villager.route[0] || {}, villager.previousStep || {})) villager.route.unshift(start);
  villager.currentTask = {
    type: targetId ? 'approach' : 'move', targetId, destination: route.target,
    facing: mapFacing[route.target.facing] ?? null,
  };
  if (!route.path.length) finishMove(villager, world.state.time.seconds);
  return true;
}

export function approachObject(world, villager, object) {
  const { positions } = describeInteraction(object, world.assets);
  return moveVillager(world, villager, positions || [], object.id);
}

function finishMove(villager, seconds) {
  if (villager.currentTask?.manual && villager.currentTask.type === 'move') villager.retryAt = seconds + 1.5;
  if (villager.currentTask?.facing) villager.direction = villager.currentTask.facing;
  villager.currentTask = null;
  villager.animation = 'idle';
}

function advanceEntity(entity, distance, size, onDirection, canStep) {
  while (entity.route.length && distance > 0) {
    const tile = entity.route[0];
    if (canStep && !canStep(tile)) break;
    const target = tileToWorld(tile, size);
    const dx = target.x - entity.position.x;
    const dy = target.y - entity.position.y;
    const remaining = Math.hypot(dx, dy);
    if (remaining !== 0) onDirection(dx, dy);
    if (distance >= remaining) {
      entity.position = target;
      entity.tile = entity.route.shift();
      distance -= remaining;
    } else {
      entity.position.x += dx / remaining * distance;
      entity.position.y += dy / remaining * distance;
      break;
    }
  }
}

function updateWildlife(world, time, wildlifeHazards) {
  updateFishParticles(world, time);
  updateShoreRipples(world, time);
  world.wildlifeDirector?.update(time);
  for (const entity of world.state.wildlife) {
    if (entity.penId) {
      const pen = world.state.buildings.find(b => b.id === entity.penId && b.type === 'animal_pen');
      if (!pen) { delete entity.penId; continue; }
      const size = world.map.meta.tileSize;
      const cx = (pen.tile.x + 1.5) * size;
      const cy = (pen.tile.y + 1.5) * size;
      const seed = (entity.moves || 1) * 1.7;
      const angle = (world.state.time.seconds * 0.45 + seed) % (Math.PI * 2);
      const tx = cx + Math.cos(angle) * (size * 0.65);
      const ty = cy + Math.sin(angle * 0.8) * (size * 0.55);
      const dx = tx - entity.position.x;
      const dy = ty - entity.position.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        const step = Math.min(dist, time * 10);
        entity.position.x += (dx / dist) * step;
        entity.position.y += (dy / dist) * step;
        entity.direction = dx >= 0 ? 'right' : 'left';
      }
      entity.tile = worldToTile(entity.position, size);
      continue;
    }
    if (entity.ecology?.motion && !world.wildlifeDirector) continue;
    const asset = world.assets.registry.get(entity.assetId);
    if (world.wildlifeDirector?.step(entity, asset, time)) continue;
    if (birdAnimations[asset.key]) {
      updateBird(world, entity, asset, tile => birdCanLand(world, asset, tile), time);
      continue;
    }
    if (fishAnimations[asset.key]) {
      updateFish(world, entity, asset, time);
      continue;
    }
    if (asset.key === 'dolphin') {
      updateDolphin(world, entity, asset, tile => habitatAllows(world.map, asset, tile), time);
      continue;
    }
    if (landWildlifeTuning[asset.key]) {
      updateLandWildlife(world, entity, asset, tile => habitatAllows(world.map, asset, tile, world.collision), advanceEntity, time, wildlifeHazards);
      continue;
    }
    if (asset.key === 'turtle') {
      updateTurtle(world, entity, asset, tile => turtleCanTravel(world, asset, tile), advanceEntity, time);
    }
  }
}

export function updateWorld(world, delta, { online = true } = {}) {
  const { time, villagers } = world.state;
  const elapsed = delta * time.speed;
  if (time.paused || elapsed <= 0) return;
  updateGroundParticles(world, elapsed);
  world.climate.advance(elapsed);
  for (const villager of villagers) {
    if (world.heldVillager === villager.id) continue;
    if (villager.holdStillUntil > time.seconds) {
      villager.route = [];
      villager.currentTask = null;
      villager.animation = 'idle';
      continue;
    }
    const before = { ...villager.position };
    if (villager.route.length) world.gameplay?.prepareMovement(villager);
    if (villager.route.length) {
      const carrying = villager.work?.phase === 'deliver';
      villager.animation = villager.lifeStage === 'baby' ? 'crawl' : villager.snakeFlee ? 'run' : carrying ? 'carry' : 'walk';
      const championMult = villager.special?.champion ? STORY_CONFIG.championSpeedMultiplier : 1;
      const logisticsMult = world.state.abilities?.master_logistics ? 1.25 : 1;
      const onPath = world.state.paths?.some(p => p.x === villager.tile.x && p.y === villager.tile.y);
      const pathMult = onPath ? (world.state.abilities?.advanced_construction ? BALANCE_CONFIG.paths.pavedSpeedBonus : BALANCE_CONFIG.paths.speedBonus) : 1;
      const speed = villagerGroundTuning[`${villager.animation}Speed`]
        * (villager.lifeStage !== 'baby' && villager.quirks?.includes('fastWalker') && villager.animation !== 'run'
          ? villagerWorkTuning.fastWalker : 1)
        * championMult * logisticsMult * pathMult;
      advanceEntity(villager, elapsed * speed, world.map.meta.tileSize, (dx, dy) => {
        villager.direction = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'front' : 'back');
      }, point => walkable(world.collision, point));
      villager.previousStep = villager.route[0] || null;
      if (!villager.route.length) finishMove(villager, time.seconds);
    }
    recordGroundTravel(world, villager, before, elapsed);
  }
  resolveVillagerSpacing(world, elapsed);
  world.gameplay?.advance(elapsed, { online });
  updateWildlife(world, elapsed, online);
}

export function updateIslandPreview(world, elapsed) {
  if (elapsed <= 0) return;
  world.climate.advance(elapsed);
  updateGroundParticles(world, elapsed);
  updateWildlife(world, elapsed, false);
}

const placementCache = new WeakMap();
const tileKey = ({ x, y }) => `${x},${y}`;

export function buildingPoints(world, site, state = site.state) {
  const asset = world.assets.registry.get(`building:${site.type}_${state}`);
  const angles = ['up', 'right', 'down', 'left'];
  return asset.metadata.interactionPoints.map(point => {
    const rotation = site.rotation || 0;
    return {
      ...point, ...buildingTile(site, asset, point.x, point.y),
      facing: angles[(angles.indexOf(point.facing) + rotation) % 4] || point.facing,
      ...(point.waterTarget && { waterTarget: buildingTile(site, asset, point.waterTarget.x, point.waterTarget.y) }),
    };
  });
}

export function buildingTile(site, asset, x, y) {
  const { width, height } = asset.footprint;
  const [dx, dy] = [[x, y], [height - 1 - y, x], [width - 1 - x, height - 1 - y], [y, width - 1 - x]][site.rotation || 0];
  return { x: site.tile.x + dx, y: site.tile.y + dy };
}

export function buildingDimensions(site, asset) {
  const { width, height } = asset.footprint;
  return site.rotation % 2 ? { width: height, height: width } : asset.footprint;
}

function connectedTiles(grid, starts) {
  const points = starts.filter(point => walkable(grid, point));
  const reached = new Set(points.map(tileKey));
  for (let i = 0; i < points.length; i++) {
    const { x, y } = points[i];
    for (const offset of neighbors) {
      const point = { x: x + offset.x, y: y + offset.y };
      const key = tileKey(point);
      if (!walkable(grid, point) || reached.has(key)) continue;
      reached.add(key);
      points.push(point);
    }
  }
  return reached;
}

export function previewPlacement(world, definition, origin, rotation, ignoreBuildingId = null) {
  const asset = definition?.states.ghost;
  if (!asset) return null;
  const dock = definition.type === 'fishing_dock';
  if (dock && rotation === undefined) {
    const options = [0, 1, 2, 3].map(angle => previewPlacement(world, definition, origin, angle, ignoreBuildingId));
    return options.find(option => option.allowed) || options.sort((a, b) =>
      a.tiles.filter(tile => tile.blocked).length - b.tiles.filter(tile => tile.blocked).length)[0];
  }
  const { map, state } = world;
  let baseCollision = world.collision;
  if (ignoreBuildingId) {
    const ignored = state.buildings.find(b => b.id === ignoreBuildingId);
    if (ignored) {
      baseCollision = world.collision.map(row => row.slice());
      const ignoredAsset = world.assets.registry.get(`building:${ignored.type}_${ignored.state}`);
      for (const [x, y] of ignoredAsset.metadata.collisionTiles) {
        const pt = buildingTile(ignored, ignoredAsset, x, y);
        if (baseCollision[pt.y]) baseCollision[pt.y][pt.x] = map.collisionGrid[pt.y]?.[pt.x] ?? 0;
      }
    }
  }
  let cache = placementCache.get(world);
  if (!cache || cache.collision !== world.collision) {
    const protectedTiles = new Set([
      ...map.bridge.footprint, ...map.fishingSpots.map(spot => spot.standPosition),
      ...map.objects.filter(object => object.layer === 'landmarks' || object.resource?.type === 'stone')
        .flatMap(object => object.interactionPoints || []),
      ...map.farmingZones.flatMap(zone => zone.tiles.map(([x, y]) => ({ x, y }))),
    ].map(tileKey));
    cache = { collision: world.collision, protectedTiles, results: new Map() };
    placementCache.set(world, cache);
  }
  const issue = ignoreBuildingId ? null : buildingRequirement(state, definition.type);
  const cacheKey = definition.type + ':' + tileKey(origin) + ':' + (rotation || 0);
  if (!issue && !ignoreBuildingId && cache.results.has(cacheKey)) return cache.results.get(cacheKey);
  const { width, height } = asset.footprint;
  const site = { type: definition.type, tile: origin, state: 'foundation', rotation: rotation || 0 };
  const tiles = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = buildingTile(site, asset, x, y);
      const terrain = map.terrainGrid[tile.y]?.[tile.x];
      const overlap = state.buildings.some(building => {
        if (building.id === ignoreBuildingId) return false;
        const footprint = buildingDimensions(building, world.assets.registry.get(`building:${building.type}_${building.state}`));
        return tile.x >= building.tile.x && tile.y >= building.tile.y
          && tile.x < building.tile.x + footprint.width && tile.y < building.tile.y + footprint.height;
      });
      const used = !dock || y === 0 || x === 2;
      const water = map.waterBodyGrid[tile.y]?.[tile.x];
      const blocked = overlap ? 'Overlaps another building.'
        : used && (cache.protectedTiles.has(tileKey(tile)) || map.tileVisualGrid[tile.y]?.[tile.x] === 'dirt_path')
          ? 'Keep paths, landmarks, fishing access, and farmland clear.'
          : dock && !used ? !terrain || (water !== 'ocean_001' && !walkable(baseCollision, tile)) ? 'The dock needs a clear shoreline.' : null
          : dock && y < 2 ? water === 'ocean_001' ? null : 'The dock must extend over coastal water.'
            : !terrain || !(dock ? ['grass', 'dirt', 'sand'] : ['grass', 'dirt']).includes(terrain)
              ? dock ? 'The dock needs a clear land connection on its south side.' : 'Use clear grass or dirt.'
              : !walkable(baseCollision, tile) ? 'Blocked by terrain or a map object.' : null;
      tiles.push({ ...tile, blocked });
    }
  }
  const entrances = definition.states.foundation ? buildingPoints(world, site) : [];
  let reason = issue || tiles.find(tile => tile.blocked)?.blocked;
  if (!reason && definition.type === 'farm_building'
    && !state.crops?.some(crop => tileDistance(crop.tile, origin) <= economy.farmRange)) reason = 'Build within 12 tiles of the farm plots.';
  if (!reason) {
    const camp = map.objects.find(object => object.type === 'campfire_site');
    const roots = [...map.villagerSpawns, ...(camp?.interactionPoints || [])].filter(point => walkable(baseCollision, point));
    const start = roots[0];
    const baseReached = ignoreBuildingId
      ? connectedTiles(baseCollision, start ? [start] : [])
      : (cache.reached ??= connectedTiles(baseCollision, start ? [start] : []));
    const blocked = new Set(definition.states.foundation.metadata.collisionTiles.map(([x, y]) => tileKey(buildingTile(site, asset, x, y))));
    const trial = baseCollision.map(row => row.slice());
    for (const tile of tiles) if (blocked.has(tileKey(tile))) trial[tile.y][tile.x] = 1;
    const root = roots.find(point => walkable(trial, point) && baseReached.has(tileKey(point)));
    const reachable = connectedTiles(trial, root ? [root] : []);
    for (const door of entrances) door.reachable = reachable.has(tileKey(door));
    if (!entrances.some(point => reachable.has(tileKey(point)))) reason = 'Leave a reachable land entrance.';
    else if ([...baseReached].some(key => !reachable.has(key) && !blocked.has(key))) reason = 'This would cut off an existing route.';
    if (!reason && dock && !buildingPoints(world, site, 'completed').some(point =>
      map.waterBodyGrid[point.waterTarget.y]?.[point.waterTarget.x] === 'ocean_001')) reason = 'Leave open coastal water along the dock edge.';
  }
  const result = { asset, origin, tiles, entrances, rotation: site.rotation, allowed: !reason, reason };
  if (!issue && !ignoreBuildingId) {
    if (cache.results.size >= 128) cache.results.clear();
    cache.results.set(cacheKey, result);
  }
  return result;
}

export function suggestPlacement(world, definition, tile, ignoreBuildingId = null) {
  const exact = previewPlacement(world, definition, tile, undefined, ignoreBuildingId);
  if (!exact || exact.allowed || (!ignoreBuildingId && buildingRequirement(world.state, definition.type))) return exact;
  const alternatives = neighbors.map(offset => previewPlacement(world, definition, { x: tile.x + offset.x, y: tile.y + offset.y }, undefined, ignoreBuildingId));
  const nearby = alternatives.find(preview => preview?.allowed);
  return nearby ? { ...nearby, snapped: true } : exact;
}
