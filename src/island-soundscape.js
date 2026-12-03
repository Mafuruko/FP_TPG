import { sampleWeather, smooth } from './climate.js';
import { screenToWorld, worldToTile } from './geometry.js';

const beats = {
  chop: [[0.22, 'chop_wood', 5], [0.63, 'chop_wood', 5]],
  mine: [[0.24, 'mine_stone', 5], [0.66, 'mine_stone', 5]],
  build: [[0.21, 'build_hammer', 4], [0.65, 'build_hammer', 4]],
  fish: [[0.08, 'fishing_cast'], [0.88, 'fishing_reel']],
  gather: [[0.57, 'gather_berries', 3]],
  farm: [[0.4, 'tend_crop', 3]],
  research: [[0.30, 'research_page', 3], [0.72, 'research_write']],
  heal: [[0.73, 'healing_treatment']],
};

function workBeats(world, work) {
  if (work.job === 'farm' && work.ref.kind === 'crop') {
    const crop = world.state.crops.find(plot => plot.id === work.ref.id);
    if (crop?.stage === 0) return [[0.26, 'soil_dig'], [0.65, 'plant_seed']];
    if (crop?.stage === 3) return [[0.65, 'harvest_crop']];
  }
  if (work.job === 'gather') {
    const source = world.objects.get(work.ref.id)?.type;
    if (source === 'mushroom') return [[0.57, 'gather_mushrooms']];
    if (source === 'palm_tree' || source === 'coconut') return [[0.57, 'gather_coconut']];
  }
  return beats[work.job] || [];
}

function stepSurface(world, tile) {
  const terrain = world.map.terrainGrid[tile.y]?.[tile.x];
  if (world.dockFishingPoints?.some(spot => spot.standPosition.x === tile.x && spot.standPosition.y === tile.y)
    || world.state.worldFlags.repair_bridge && world.map.bridge.footprint.some(point => point.x === tile.x && point.y === tile.y)) return 'wood';
  if (terrain?.includes('water')) return 'water';
  if (terrain === 'sand') return 'sand';
  return terrain === 'rock' ? 'stone' : 'grass';
}

function wildCue(animal, previous) {
  if (!previous) return null;
  if (animal.dolphin?.state === 'BREACHING' && previous.dolphin !== 'BREACHING') return 'dolphin_breach';
  if (animal.bird?.state === 'TAKEOFF' && previous.bird !== 'TAKEOFF') return 'bird_takeoff';
  if (animal.fish?.state === 'AIRBORNE' && previous.fish !== 'AIRBORNE') return 'fish_splash';
  if (animal.turtle?.state && previous.turtle && animal.turtle.state !== previous.turtle) return 'turtle_splash';
  if (animal.assetId === 'wildlife_snake' && animal.land?.state === 'ALERT' && previous.land !== 'ALERT') return 'snake_hiss';
  if (animal.land?.state === 'FLEE' && previous.land !== 'FLEE') return {
    wildlife_rabbit: 'bunny_hop', wildlife_deer: 'deer_bound', wildlife_crab: 'crab_scuttle',
  }[animal.assetId];
  return null;
}

const proximity = (distance, radius) => smooth(1 - distance / radius);

export function islandAmbience(world, listener, mode, speaking) {
  const { map, state } = world;
  const point = screenToWorld({ x: listener.width / 2, y: listener.height / 2 }, listener);
  const tile = worldToTile(point, map.meta.tileSize);
  const distance = { ocean_001: Infinity, lake_001: Infinity, river_001: Infinity };
  for (let y = tile.y - 9; y <= tile.y + 9; y++) {
    for (let x = tile.x - 9; x <= tile.x + 9; x++) {
      const body = map.waterBodyGrid[y]?.[x];
      if (Object.hasOwn(distance, body)) distance[body] = Math.min(distance[body], Math.hypot(x - tile.x, y - tile.y));
    }
  }
  const period = state.time.minutes;
  const day = smooth((period - 292) / 100) * smooth((1260 - period) / 130);
  const rain = sampleWeather(state.weather, state.time.seconds).rain;
  const fall = map.objects.find(object => object.type === 'waterfall');
  const camp = map.objects.find(object => object.type === 'campfire_site');
  const nearProp = (object, radius) => object?.anchor
    ? proximity(Math.hypot(point.x - object.anchor.x, point.y - object.anchor.y), radius) : 0;
  const balance = (mode === 'playing' ? 1 : 0.66) * (speaking ? 0.57 : 1);
  const wildlife = 1 - rain * 0.8;
  return Object.fromEntries(Object.entries({
    ocean_surf_loop: 0.58 * proximity(distance.ocean_001, 10),
    pond_shore_loop: 0.36 * proximity(distance.lake_001, 8),
    river_loop: 0.43 * proximity(distance.river_001, 8),
    waterfall_loop: 0.50 * nearProp(fall, 160),
    campfire_loop: state.worldFlags.light_campfire ? 0.47 * nearProp(camp, 130) : 0,
    island_day_loop: 0.32 * day * wildlife,
    island_night_loop: 0.32 * (1 - day) * wildlife,
    light_rain_loop: 0.52 * smooth(rain / 0.43) * (1 - smooth((rain - 0.48) / 0.38)),
    heavy_rain_loop: 0.64 * smooth((rain - 0.41) / 0.45),
  }).map(([name, value]) => ['ambience/' + name, value * balance]));
}

export function createIslandSoundscape(world, mixer) {
  let workers = new WeakMap(), wildlife = new WeakMap(), ambienceAt = 0, windAt = 0, stormBeat = -1;
  let live = false;

  function update(listener, { mode, paused, speaking }) {
    if (!mixer.enabled) return;
    const at = mixer.time;
    const active = mode === 'playing' && !paused;
    if (live && !active) {
      mixer.stop('world');
      workers = new WeakMap();
      wildlife = new WeakMap();
    }
    if (at >= ambienceAt || live !== active) {
      ambienceAt = at + 0.22;
      mixer.setAmbience(islandAmbience(world, listener, mode, speaking));
    }
    live = active;
    if (!live) return;
    for (const villager of world.state.villagers) {
      const previous = workers.get(villager);
      const distance = villager.ground?.distance || 0;
      const work = villager.work?.phase === 'work' ? villager.work : null;
      const progress = work?.duration ? 1 - work.remaining / work.duration : 0;
      workers.set(villager, { work, progress, distance });
      if (!previous || world.heldVillager === villager.id || villager.holdStillUntil > world.state.time.seconds) continue;
      if (distance > previous.distance && Math.floor(distance / 12) > Math.floor(previous.distance / 12)
        && ['walk', 'run', 'carry', 'carryBaby', 'stickWalk'].includes(villager.animation)) {
        const material = stepSurface(world, villager.tile);
        mixer.play('movement/step_' + material, { position: villager.position, variants: 4, gain: 0.53, cooldown: 0.09 });
      }
      if (!work) continue;
      const before = previous.work === work && progress >= previous.progress ? previous.progress : 0;
      const cue = workBeats(world, work).findLast(([beat]) => before < beat && progress >= beat);
      if (cue) mixer.play('jobs/' + cue[1], { position: villager.position, variants: cue[2], gain: 0.66, cooldown: 0.14 });
    }
    for (const animal of world.state.wildlife) {
      const previous = wildlife.get(animal);
      const cue = wildCue(animal, previous);
      wildlife.set(animal, { bird: animal.bird?.state, fish: animal.fish?.state, dolphin: animal.dolphin?.state,
        turtle: animal.turtle?.state, land: animal.land?.state });
      if (cue) mixer.play('wildlife/' + cue, { position: animal.position, cooldown: 0.65, gain: 0.48 });
    }
    if (at >= windAt) {
      windAt = at + 13;
      const { rain, wind } = sampleWeather(world.state.weather, world.state.time.seconds);
      const cycle = Math.floor(world.state.time.seconds / 52);
      if (rain > 0.89 && cycle !== stormBeat) {
        stormBeat = cycle;
        mixer.play('ambience/thunder_distant', { gain: 0.35 });
      } else if (wind > 0.61 && rain < 0.84) mixer.play('ambience/wind_gust', { gain: 0.32 });
    }
  }

  return { update, reset() {
    mixer.stop('world');
    workers = new WeakMap();
    wildlife = new WeakMap();
    ambienceAt = windAt = 0;
    stormBeat = -1;
  } };
}
