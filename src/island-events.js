import { CLOCK_CONFIG } from './climate.js';
import { difficultyConfig, seededRoll } from './balance.js';
import { findRoute, tileToWorld, walkable } from './geometry.js';
import { getSurvivalStage } from './story.js';

const day = CLOCK_CONFIG.dayLengthSeconds;
const historyLimit = 30;
const encounterDays = 3;
const stormTiming = { warning: 18, duration: 39, firstStrike: 6, strikeInterval: 14, maxStrikes: 2 };
const eventChance = 0.78;
const crateVariants = [0, 0, 0, 1, 1, 2, 2, 3, 4, 5];
const raftStages = ['adult', 'adult', 'adult', 'adult', 'child', 'child', 'elder', 'baby'];

export const islandEventDefinitions = {
  crates: { title: 'Mystery Crate', weight: 30, day: 3, cooldown: 4, asset: 'mystery_crate' },
  raft: { title: 'Stranded Survivor', weight: 12, day: 5, cooldown: 9, asset: 'survivor_raft' },
  storm: { title: 'Approaching Thunderstorm', weight: 9, day: 6, cooldown: 8 },
  debris: { title: 'Tide-Washed Timber', weight: 16, day: 3, cooldown: 5, asset: 'driftwood_pile' },
  discovery: { title: 'A Stone with Writing', weight: 10, day: 5, cooldown: 7, asset: 'carved_stone' },
  bees: { title: 'Visiting Pollinators', weight: 13, day: 3, cooldown: 5 },
  spoilage: { title: 'Damp Food Stores', weight: 8, day: 5, cooldown: 6 },
  insects: { title: 'Crop Insects', weight: 7, day: 5, cooldown: 6 },
  fever: { title: 'A Case of Island Fever', weight: 6, day: 6, cooldown: 8 },
  surge: { title: 'A Spring Tide', weight: 8, day: 7, cooldown: 8, asset: 'driftwood_pile' },
  foragers: { title: 'Night Foragers', weight: 8, day: 5, cooldown: 5 },
  sunshine: { title: 'Behind the Clouds', weight: 8, day: 4, cooldown: 6 },
  showers: { title: 'A Welcome Shower', weight: 8, day: 4, cooldown: 6 },
};

const crates = [
  { art: 'closed', clue: 'It smells faintly of salt and dried fruit.', reward: { food: 14 },
    story: 'Beneath the lid were little bundles of dried fruit, wrapped tight in sailcloth.' },
  { art: 'closed', clue: 'Something glassy clicks inside the packing.', reward: { knowledge: 9 },
    story: 'Inside, brass calipers and a glass lens lay tucked in dry straw. Someone had packed their tools with care.' },
  { art: 'suspicious', clue: 'Damp paper is pressed between the boards.', reward: { knowledge: 8, food: 5 }, fever: true,
    story: 'The lid peeled away in soggy strips. Under the damp packing were a notebook and a few sealed jars.' },
  { art: 'damaged', clue: 'There are fresh gnaw marks around a split plank.', damage: 16,
    story: 'A rat burst through the rotten packing and scurried into the grass. All it left behind were crumbs.' },
  { art: 'closed', clue: 'Wax still seals the seams. The cargo stayed dry.', reward: { food: 19, knowledge: 15 },
    story: 'The wax seal snapped. Below it lay sealed provisions and a bundle of charts, both dry after their journey.' },
  { art: 'suspicious', clue: 'Silk threads run from the hinge into a dark corner.', damage: 32, fever: true,
    story: 'Silk stretched across the hollow crate. A spider dropped from the hinge and vanished into a crack in the driftwood.' },
];

export const islandEventTestOptions = [
  ...Object.entries(islandEventDefinitions).map(([id, { title }]) => ({ id, title })),
  ...['Preserved supplies', 'Research instruments', 'Weathered notes', 'Rotten cargo', 'Rare sealed cargo', 'Spider crate']
    .map((title, variant) => ({ id: `crates:${variant}`, title: `Crate · ${title}` })),
  ...[...new Set(raftStages)].map(stage => ({ id: `raft:${stage}`, title: `Raft · ${stage}` })),
];

export function encounterArt(item) {
  return { key: islandEventDefinitions[item.key].asset,
    animation: item.key === 'crates' ? crates[item.variant].art
      : item.key === 'raft' ? 'beached' : item.key === 'discovery' ? 'glow' : 'default' };
}

export function createIslandEvents(world, hooks) {
  const { state, map, assets, resources } = world;
  const size = map.meta.tileSize;
  const events = state.islandEvents ??= {
    next: state.time.seconds + day, last: null, seed: (state.villagers[0]?.appearance.seed || 1703) >>> 0,
    serial: 0, cooldowns: {}, encounter: null, storm: null, history: [], celebrated: false,
  };
  let shoreline;
  const random = () => {
    events.seed = (Math.imul(events.seed, 1664525) + 1013904223) >>> 0;
    return events.seed / 4294967296;
  };
  const record = (title, detail, options) => {
    events.history.unshift({ day: state.time.day, title, detail });
    events.history.length = Math.min(events.history.length, historyLimit);
    hooks.announce(detail, options);
  };
  function announceEvent(title, detail, { text = detail, expression = 'neutral', ...options } = {}) {
    record(title, detail, { ...options, auron: { text, expression } });
  }

  function shoreSite(seed) {
    shoreline ??= map.terrainGrid.flatMap((row, y) => row.flatMap((terrain, x) => {
      if (terrain !== 'sand') return [];
      const ocean = [[1, 0], [-1, 0], [0, -1], [0, 1]].find(([dx, dy]) => map.waterBodyGrid[y + dy]?.[x + dx] === 'ocean_001');
      return ocean ? [{ tile: { x, y }, ocean }] : [];
    }));
    const start = state.villagers.find(v => v.lifeStage === 'adult' || v.lifeStage === 'elder')?.tile;
    if (!start || !shoreline.length) return null;
    const candidates = shoreline.filter(({ tile }) => walkable(world.collision, tile)
      && !state.paths?.some(path => path.x === tile.x && path.y === tile.y)
      && !state.villagers.some(v => v.tile.x === tile.x && v.tile.y === tile.y)
      && !state.activeCollectibles.some(item => item.tile.x === tile.x && item.tile.y === tile.y)
      && !state.buildings.some(site => Math.abs(site.tile.x - tile.x) <= 3 && Math.abs(site.tile.y - tile.y) <= 3)
      && !map.objects.some(obj => obj.anchor && Math.hypot(obj.anchor.x - (tile.x + 0.5) * size,
        obj.anchor.y - (tile.y + 0.5) * size) < size * 1.6));
    candidates.sort((a, b) => seededRoll(seed + a.tile.x * 37 + a.tile.y * 227) - seededRoll(seed + b.tile.x * 37 + b.tile.y * 227));
    const reachable = findRoute(world.collision, start, candidates.slice(0, 28).map(site => site.tile))
      || findRoute(world.collision, start, candidates.map(site => site.tile));
    return reachable ? shoreline.find(({ tile }) => tile === reachable.target) : null;
  }

  function reward(drops, onlyStored = false) {
    return Object.entries(drops).flatMap(([key, amount]) => {
      const before = resources.get(key);
      resources.add(key, amount);
      const stored = resources.get(key) - before;
      return onlyStored && !stored ? [] : [`${stored} ${key === 'knowledge' ? 'Tech Points' : key.charAt(0).toUpperCase() + key.slice(1)}`];
    }).join(' and ');
  }

  function eventIssue(key, force = false) {
    const definition = islandEventDefinitions[key];
    if (!Object.hasOwn(islandEventDefinitions, key)) return 'Choose an island event.';
    if (!force && (definition.day > state.time.day || events.cooldowns[key] > state.time.seconds)) return 'This event is still on cooldown or too early.';
    if (definition.asset && !assets.eventAssets[definition.asset]) return 'This event’s artwork is unavailable.';
    if (key === 'insects' && !state.crops.some(crop => crop.stage >= 2)) return 'Grow a crop past its first stage.';
    if (key === 'sunshine' && state.weather.current === 'clear') return 'Set cloudy or rainy weather first.';
    if (key === 'showers' && (state.weather.current !== 'clear' || !state.crops.some(plot => plot.growthAt > state.time.seconds))) return 'Use clear weather and plant a growing crop first.';
    if (key === 'foragers' && !map.objects.some(item => item.type === 'berry_bush' && state.objects[item.id].amount > 3)) return 'Refill a wild berry bush first.';
    if (key === 'bees' && !map.objects.some(item => item.type === 'berry_bush' && state.objects[item.id].amount < 14)) return 'Harvest some wild berries first.';
    if (key === 'spoilage' && state.resources.food <= 30) return 'Stock more than 30 Food first.';
    if (key === 'fever' && ((!force && state.villagers.length < 3) || !state.villagers.some(v => v.lifeStage === 'adult' && !v.illness))) return 'A healthy adult is needed.';
    if (key === 'discovery' && !force && !state.buildings.some(site => site.type === 'research_hut' && site.state === 'completed')) return 'Finish a Research Hut first.';
    if (key === 'storm' && state.villagers.length < 2) return 'At least two villagers are needed.';
    return null;
  }

  function begin(key, variant) {
    const definition = islandEventDefinitions[key];
    const now = state.time.seconds;
    const seed = Math.floor(random() * 0x7fffffff);
    if (definition.asset) {
      const site = shoreSite(seed);
      if (!site) return false;
      const encounter = { id: `encounter_${++events.serial}`, key, seed, tile: site.tile,
        position: tileToWorld(site.tile, size), ocean: site.ocean, born: now, expires: now + encounterDays * day };
      if (key === 'crates') {
        encounter.variant = variant === undefined ? crateVariants[Math.floor(random() * crateVariants.length)] : Number(variant);
      }
      if (key === 'raft') {
        encounter.lifeStage = variant ?? raftStages[Math.floor(random() * raftStages.length)];
        encounter.sex = random() < 0.5 ? 'female' : 'male';
        encounter.name = assets.generateVillager(seed, { stage: encounter.lifeStage }).name;
      }
      events.encounter = encounter;
      announceEvent(definition.title, key === 'surge' ? 'A high tide left fresh driftwood on the beach.' : `${definition.title} spotted on the coast.`, {
        encounterId: encounter.id, expression: 'mysterious',
        ...(key === 'crates' ? { text: 'A crate just washed ashore. I wonder who packed it.' }
          : key === 'raft' ? { text: 'A raft is drifting in. Someone’s made it to our shore.' } : {}),
      });
    } else if (key === 'storm') {
      events.storm = { phase: 'warning', until: now + stormTiming.warning, previous: state.weather.current, strikes: 0, seed };
      world.climate.setWeather('cloudy');
      announceEvent(definition.title, 'A storm is coming. Send villagers to camp or a finished house.', { expression: 'worried' });
    } else if (key === 'bees') {
      let added = 0;
      for (const object of map.objects.filter(item => item.type === 'berry_bush' && state.objects[item.id].amount < 14).slice(0, 4)) {
        const patch = state.objects[object.id];
        const amount = Math.max(0, Math.min(3, 14 - patch.amount));
        patch.amount += amount;
        added += amount;
      }
      announceEvent(definition.title, added ? `Wild bees visited the berry bushes. ${added} berries ripened.` : 'Wild bees visited the berry bushes. The bushes are full.');
    } else if (key === 'spoilage') {
      events.decision = { id: `decision_${++events.serial}`, seed,
        amount: Math.min(12, Math.floor(state.resources.food * 0.12)) };
      announceEvent(definition.title, 'Damp food needs sorting. Review it in the Island Journal.', { choiceId: events.decision.id });
    } else if (key === 'insects') {
      const crop = state.crops.find(candidate => candidate.stage >= 2);
      if (state.abilities.crop_protection) announceEvent(definition.title, 'Crop protection kept the insects out.');
      else {
        crop.stage--;
        crop.growthAt = now + 22;
        announceEvent(definition.title, 'Insects set back one crop. The plot can still recover.');
      }
    } else if (key === 'fever') {
      const sick = state.villagers.find(v => v.lifeStage === 'adult' && !v.illness);
      if (sick) hooks.inflictIllness(sick, 'island fever');
      announceEvent(definition.title, `${sick.name} fell ill. A healer can help.`, { expression: 'worried' });
    } else if (key === 'foragers') {
      const bush = map.objects.find(item => item.type === 'berry_bush' && state.objects[item.id].amount > 3);
      state.objects[bush.id].amount -= 3;
      announceEvent(definition.title, 'Wild foragers got to a berry bush first. They ate 3 berries.');
    } else if (key === 'sunshine') {
      world.climate.setWeather('clear');
      for (const crop of state.crops.filter(plot => plot.growthAt > now).slice(0, 3)) {
        crop.growthAt = Math.max(now + 1, crop.growthAt - 5);
      }
      announceEvent(definition.title, 'Sun broke through the clouds. Growing crops got a little extra warmth.');
    } else if (key === 'showers') {
      world.climate.setWeather('light_rain');
      for (const crop of state.crops.filter(plot => plot.growthAt > now).slice(0, 3)) {
        crop.growthAt = Math.max(now + 1, crop.growthAt - 5);
      }
      announceEvent(definition.title, 'A light shower softened the soil and helped growing crops along.');
    }
    events.cooldowns[key] = now + definition.cooldown * day;
    events.last = key;
    return true;
  }

  function stormTick() {
    const storm = events.storm;
    if (!storm) return;
    const now = state.time.seconds;
    if (storm.phase === 'warning' && now >= storm.until) {
      Object.assign(storm, { phase: 'active', activeAt: now, until: now + stormTiming.duration, nextStrike: now + stormTiming.firstStrike });
      world.climate.setWeather('heavy_rain');
      return;
    }
    if (storm.phase === 'active' && now >= storm.until) {
      const crop = state.crops.find(candidate => candidate.stage >= 2);
      if (crop && !state.abilities.crop_protection) {
        crop.stage--;
        crop.growthAt = now + 27;
      }
      const food = !world.state.buildings.some(site => site.type === 'food_storage' && site.state === 'completed')
        ? Math.min(8, Math.max(0, state.resources.food - 18)) : 0;
      if (food) resources.remove('food', food);
      events.storm = null;
      world.climate.setWeather(storm.previous);
      const aftermath = [crop && !state.abilities.crop_protection ? 'One crop was set back.' : '', food ? `${food} Food spoiled.` : ''].filter(Boolean).join(' ');
      announceEvent('Storm Cleared', `The storm has passed. ${aftermath || 'Supplies and crops are intact.'}`);
      return;
    }
    if (storm.phase !== 'active' || now < storm.nextStrike || storm.strikes >= stormTiming.maxStrikes) return;
    storm.nextStrike = now + stormTiming.strikeInterval;
    storm.strikes++;
    const exposed = state.villagers.filter(v => v.lifeStage !== 'baby' && v.id !== world.heldVillager
      && !(v.stormStruckAt >= storm.activeAt) && !hooks.sheltered(v));
    const protectedVillage = state.abilities.storm_resilience;
    const target = !protectedVillage && exposed[Math.floor(seededRoll(storm.seed + storm.strikes * 23) * exposed.length)];
    if (!target) return;
    const difficulty = difficultyConfig(state).id;
    const damage = { easy: 12, medium: 22, hard: 35 }[difficulty];
    target.stormStruckAt = now;
    storm.flash = { position: { ...target.position }, at: now };
    world.onSound?.('ambience/thunder_distant', target.position);
    hooks.injure(target, damage, difficulty === 'hard' ? 0 : 14, 'lightning');
    record('Lightning Strike', `${target.name} was struck by lightning.`);
  }

  function activeEventIssue() {
    if (events.encounter) return 'Resolve the shoreline encounter first.';
    if (events.decision) return 'Resolve the pending decision first.';
    if (events.storm) return 'Wait for the current storm to pass.';
    if (!state.villagers.length) return 'There are no villagers on this island.';
    return null;
  }

  function scheduleIssue() {
    return activeEventIssue() || (state.time.day < 3 ? 'Random events start on Day 3.'
      : getSurvivalStage(world) < 2 ? 'Unlock Healing and either complete the first cure or restore the Garden.' : null);
  }

  function candidateEvents() {
    return Object.entries(islandEventDefinitions).filter(([key]) => key !== events.last && !eventIssue(key));
  }

  function harvestReady() {
    return !events.celebrated && state.crops.some(crop => crop.stage === 3);
  }

  function roll() {
    const now = state.time.seconds;
    events.next = now + day * (1.4 + random() * 0.6);
    const issue = scheduleIssue();
    if (issue) return { ok: false, message: issue };
    if (harvestReady()) {
      events.celebrated = true;
      for (const member of state.villagers.filter(v => !v.work && !v.route.length).slice(0, 4)) {
        member.needs.energy = Math.min(100, member.needs.energy + 8);
        member.reaction = { icon: 'love', expression: 'happy', until: now + 4 };
      }
      announceEvent('First Harvest Gathering', 'The village celebrated its first ripe crop.', { expression: 'happy' });
      return { ok: true };
    }
    if (random() > eventChance) return { ok: false, message: 'The roll passed without an island event.' };
    const choices = candidateEvents();
    let roll = random() * choices.reduce((sum, [, definition]) => sum + definition.weight, 0);
    const choice = choices.find(([, definition]) => (roll -= definition.weight) < 0);
    if (!choice) return { ok: false, message: 'No events are eligible at the moment.' };
    if (!begin(choice[0])) return { ok: false, message: 'The chosen event has no reachable shoreline site.' };
    events.next = now + day * (2.5 + random() * 1.4);
    return { ok: true };
  }

  function tick() {
    const now = state.time.seconds;
    stormTick();
    if (events.openedCrate && now - events.openedCrate.born >= 1.55) delete events.openedCrate;
    if (events.encounter && now >= events.encounter.expires) {
      record('The Tide Turned', `${islandEventDefinitions[events.encounter.key].title} is gone from the beach.`);
      events.encounter = null;
    }
    if (now >= events.next) roll();
  }

  function odds() {
    const issue = scheduleIssue();
    const seconds = Math.max(0, Math.ceil(events.next - state.time.seconds));
    if (issue) return { issue, seconds, baseChance: eventChance, outcomes: [] };
    if (harvestReady()) return { seconds, baseChance: eventChance, outcomes: [{ title: 'First Harvest Gathering', chance: 1 }] };
    const choices = candidateEvents();
    const total = choices.reduce((sum, [, definition]) => sum + definition.weight, 0);
    const outcomes = choices.map(([, { title, weight }]) => ({ title, chance: eventChance * weight / total }))
      .sort((a, b) => b.chance - a.chance);
    return { seconds, baseChance: eventChance, outcomes, issue: total ? '' : 'No events are eligible at the moment.' };
  }

  function testEvent(option) {
    if (!islandEventTestOptions.some(({ id }) => id === option)) return { ok: false, message: 'Choose an island event.' };
    const [key, variant] = option.split(':');
    const issue = activeEventIssue() || eventIssue(key, true);
    if (issue) return { ok: false, message: issue };
    return begin(key, variant) ? { ok: true } : { ok: false, message: 'No reachable shoreline site is available.' };
  }

  function inspect(id, investigator) {
    if (events.decision?.id === id) return {
      title: islandEventDefinitions.spoilage.title,
      body: `Up to ${events.decision.amount} Food may have spoiled. Sorting it could save half, but a handler could get sick.`,
      choices: [['discard', 'Discard Affected Food'], ['salvage_food', 'Sort and Salvage']],
    };
    const item = events.encounter;
    if (!item || item.id !== id) return null;
    const { title } = islandEventDefinitions[item.key];
    const examine = investigator && (investigator.skills.gather >= 12 || investigator.skills.research >= 12 || state.abilities.crop_protection);
    if (item.key === 'crates') return { title,
      body: 'The afternoon tide left a crate. The markings on the lid are hard to make out.',
      clue: examine ? crates[item.variant].clue : ['The wood is still fairly solid.', 'The packing rattles when nudged.', 'The boards are damp and worn.',
        'Something has damaged the crate.', 'The seals have held.', 'The crate has been sitting damp for a while.'][item.variant],
      choices: [['open', 'Open Crate'], ['careful', 'Inspect Carefully'], ['leave', 'Leave It']] };
    if (item.key === 'raft') {
      const reason = hooks.arrivalIssue(item);
      return { title, body: `${item.name}, a stranded ${item.lifeStage}, has reached the beach.${reason ? ' ' + reason : ''}`,
        choices: [...(reason ? [] : [['welcome', 'Welcome to the Island']]), ['help', 'Help Them Onward'], ['leave', 'Decide Later']] };
    }
    const salvage = item.key === 'debris' || item.key === 'surge';
    return { title, body: salvage ? 'The sea left some usable wood among the broken planks.' : 'A scratched pattern peeks through the sand. The Research Hut could make sense of it.',
      choices: [salvage ? ['salvage', 'Salvage Wood'] : ['study', 'Study the Stone'], ['leave', 'Leave It']] };
  }

  function resolve(id, choice, villagerId) {
    const item = events.encounter;
    const visitor = state.villagers.find(v => v.id === villagerId);
    const view = inspect(id, visitor);
    if (!view?.choices.some(([key]) => key === choice)) return null;
    if (events.decision?.id === id) {
      const { amount, seed } = events.decision;
      events.decision = null;
      const loss = Math.min(state.resources.food, choice === 'discard' ? amount : Math.ceil(amount / 2));
      resources.remove('food', loss);
      const handler = visitor ?? state.villagers.find(v => v.lifeStage === 'adult' && !v.illness && v.id !== world.heldVillager);
      const sick = loss > 0 && choice === 'salvage_food' && seededRoll(seed) < 0.32 && handler
        && hooks.inflictIllness(handler, 'spoiled food');
      const detail = `Lost ${loss} Food.${sick ? ' ' + handler.name + ' fell ill while sorting the supplies.' : ''}`;
      record(view.title, detail);
      return { detail };
    }
    if (choice === 'careful') return { detail: view.clue };
    if (choice === 'leave' && item.key === 'raft') return null;
    if (choice === 'welcome') {
      const issue = hooks.arrivalIssue(item);
      if (issue) return { detail: issue };
      hooks.welcome(item);
    }
    events.encounter = null;
    let detail;
    if (choice === 'open') {
      const crate = crates[item.variant];
      events.openedCrate = { position: item.position, born: state.time.seconds };
      const investigator = visitor ?? state.villagers.find(v => v.lifeStage === 'adult' && v.id !== world.heldVillager);
      const health = investigator?.needs.health;
      const energy = investigator?.needs.energy;
      if (investigator && crate.damage) hooks.injure(investigator, crate.damage, 8, 'crate injury');
      const sick = investigator && crate.fever && hooks.inflictIllness(investigator, 'crate exposure');
      const hurt = investigator && crate.damage && (investigator.needs.health < health || investigator.needs.energy < energy);
      const recovered = crate.reward && reward(crate.reward, true);
      const effects = [recovered && `The village recovered ${recovered}.`,
        hurt && `${investigator.name} was bitten.`, sick && `${investigator.name} fell ill after handling the crate.`].filter(Boolean).join(' ');
      detail = effects || 'Nothing useful came of opening the crate.';
      record(view.title, detail, { quiet: true });
      return { detail, story: effects ? { title: 'Inside the Crate', text: `${crate.story} ${effects}`,
        expression: hurt || sick ? 'worried' : 'happy' } : null };
    } else if (choice === 'welcome') detail = `${item.name} joined the village.`;
    else if (choice === 'help') detail = `The villagers helped ${item.name} reach the next safe shore.`;
    else if (choice === 'salvage') detail = `Salvaged ${reward({ wood: item.key === 'surge' ? 20 : 14 })} from the beach.`;
    else if (choice === 'study') detail = `The stone’s markings yielded ${reward({ knowledge: 8 })}.`;
    else detail = 'The villagers left the find for the next tide.';
    record(view.title, detail, { quiet: choice === 'leave' });
    return { detail };
  }

  return { tick, inspect, resolve, odds, testEvent, rollNow() {
    const issue = scheduleIssue();
    return issue ? { ok: false, message: issue } : roll();
  }, start: key => getSurvivalStage(world) >= 2 && !activeEventIssue() && !eventIssue(key) && begin(key) };
}
