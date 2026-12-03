import { BALANCE_CONFIG, difficultyScale, scaleDrop, seededRoll } from './balance.js';
import { findRoute, walkable } from './geometry.js';
import { sourceCapacity } from './survival.js';

const tuning = BALANCE_CONFIG.foraging;
const mushroom = tuning.mushrooms;
const namedFoods = { berry_bush: 'Berry Bush', palm_tree: 'Coconut Palm', coconut: 'Fallen Coconut' };

export function foodSourceInfo(world, object) {
  const source = world.state.objects[object.id];
  if (!source || !(object.type === 'mushroom' || Object.hasOwn(namedFoods, object.type))) return null;
  const now = world.state.time.seconds;
  if (object.type === 'mushroom') {
    return `${source.variant === 'red' ? 'Red' : 'Brown'} Mushroom · ${source.amount} Food · ${Math.max(0, Math.ceil(source.expiresAt - now))}s left`;
  }
  const name = namedFoods[object.type];
  const recovery = source.regrowAt > now ? ` · ${Math.ceil(source.regrowAt - now)}s until more grow` : '';
  return `${name} · ${source.amount}/${sourceCapacity(object)}${source.amount ? ' available' : ' · Depleted'}${recovery}`;
}

function foodSources(world) {
  return world.map.objects.filter(object => object.resource && ['berry_bush', 'palm_tree', 'mushroom'].includes(object.type));
}

export function createWildFood(world, reservedHaul) {
  const { state, map } = world;
  const objects = foodSources(world);
  const spawnSites = objects.filter(object => object.type === 'mushroom');
  const clock = state.simulation;
  if (!clock.wildFoodVersion) {
    for (const object of objects) {
      const source = state.objects[object.id];
      if (object.type === 'mushroom') {
        if (reservedHaul(object.id)) Object.assign(source, { variant: object.assetId === 'mushroom_1' ? 'red' : 'brown',
          expiresAt: state.time.seconds + mushroom.lifetime });
        else Object.assign(source, { state: 'gone', amount: 0 });
        delete source.regrowAt;
      } else if (object.type === 'berry_bush' && (source.state === 'gone' || source.amount === 0)) {
        Object.assign(source, { amount: 0, state: 'empty', seedDropped: true, regrowAt: state.time.seconds + tuning.berries.emptyDelay });
      } else if (object.type === 'palm_tree' && source.amount === 0) {
        source.art = object.assetId + '_bare';
        source.regrowAt ??= state.time.seconds + tuning.coconuts.emptyDelay;
      }
    }
    clock.wildFoodVersion = 1;
  }
  clock.nextMushroom ??= state.time.seconds + mushroom.firstAt;
  clock.mushroomRoll ??= 0;

  function tick(now, rain) {
    let active = 0;
    for (const object of objects) {
      const source = state.objects[object.id];
      if (object.type === 'mushroom') {
        if (source.state === 'gone') continue;
        if (source.expiresAt <= now && !reservedHaul(object.id)) {
          source.amount = 0;
          source.state = 'gone';
        } else active++;
        continue;
      }
      if (!(source.regrowAt <= now)) continue;
      const berry = object.type === 'berry_bush';
      const policy = berry ? tuning.berries : tuning.coconuts;
      const max = sourceCapacity(object);
      source.amount = Math.min(max, source.amount + policy.refill);
      source.state = berry ? source.amount === max ? 'full' : 'regrowing' : object.state;
      delete source.art;
      delete source.depleted;
      if (source.amount === max) delete source.regrowAt;
      else source.regrowAt = now + policy.interval;
    }

    if (now < clock.nextMushroom) return;
    const cycle = ++clock.mushroomRoll;
    clock.nextMushroom = now + mushroom.interval * (rain > 0.12 ? mushroom.rainInterval : 1);
    if (!spawnSites.length || active >= mushroom.cap) return;
    const start = Math.floor(seededRoll(cycle * 29 + 17) * spawnSites.length);
    const blockedByBuilding = tile => state.buildings.some(site => {
      const { width, height } = world.assets.registry.get(`building:${site.type}_${site.state}`).footprint;
      return tile.x >= site.tile.x && tile.x < site.tile.x + width && tile.y >= site.tile.y && tile.y < site.tile.y + height;
    });
    const root = map.villagerSpawns.find(tile => walkable(world.collision, tile));
    if (!root) return;
    const site = [...spawnSites.slice(start), ...spawnSites.slice(0, start)].find(object => {
      const { tile, id } = object;
      return state.objects[id].state === 'gone' && map.terrainGrid[tile.y]?.[tile.x] === 'grass'
        && !map.waterBodyGrid[tile.y]?.[tile.x] && walkable(world.collision, tile) && !blockedByBuilding(tile)
        && findRoute(world.collision, root, [tile]);
    });
    if (!site) return;
    const red = seededRoll(cycle * 97 + 51) < mushroom.redChance;
    const food = red ? mushroom.redFood : mushroom.brownFood;
    Object.assign(state.objects[site.id], { state: 'available', variant: red ? 'red' : 'brown',
      art: red ? 'mushroom_1' : 'mushroom_2', amount: Math.max(1, scaleDrop(food, difficultyScale(state), cycle)),
      appearedAt: now, expiresAt: now + mushroom.lifetime });
  }

  return { tick };
}

export function sampleFoodTrend(state) {
  const now = state.time.seconds;
  const history = state.simulation.foodTrend ??= [];
  if (history.length && now - history.at(-1).at < tuning.trendSample) return;
  history.push({ at: now, amount: state.resources.food });
  while (history.length > 1 && now - history[0].at > tuning.trendWindow) history.shift();
}

export function recentFoodTrend(state) {
  const first = state.simulation?.foodTrend?.[0];
  return first && state.time.seconds - first.at >= tuning.trendSample ? state.resources.food - first.amount : null;
}
