import { technologyLevel } from './technology.js';

export const construction = {
  house: { wood: 10, stone: 4 },
  food_storage: { wood: 12, stone: 4 },
  supply_storage: { wood: 14, stone: 6 },
  animal_pen: { wood: 14, stone: 4 },
  crafting_hut: { wood: 14, stone: 6 },
  farm_building: { wood: 16, stone: 6 },
  healing_hut: { wood: 16, stone: 8 },
  fishing_dock: { wood: 18, stone: 6 },
  collection_hut: { wood: 18, stone: 8 },
  research_hut: { wood: 10, stone: 5 },
  family_house: { wood: 24, stone: 10 },
  school: { wood: 26, stone: 12 },
};

export const buildingRules = {
  house: { effect: 'Adds 3 housing spaces and gives villagers a faster place to rest.' },
  family_house: { effect: 'Adds 2 housing spaces, enables family planning, and provides a nursery and sheltered rest.' },
  food_storage: { effect: 'Increases Food capacity and gives workers another drop-off point.', storage: true },
  supply_storage: { effect: 'Increases Wood and Stone capacity and gives workers another drop-off point.', storage: true },
  animal_pen: { ability: 'hunt', effect: 'Safely shelters up to 6 animals at 0 upkeep. Breed animals with Food or release them to hunt.' },
  research_hut: { effect: 'Unlocks village research. Assign an adult here to earn Tech Points.' },
  healing_hut: { technology: ['medicine', 2], effect: 'Treatment here adds 25 power. Essential during Plague seasons.' },
  farm_building: { ability: 'farm', flag: 'restore_garden', effect: 'Nearby plots give 2 more Food per harvest and farm work takes 20% less time.' },
  crafting_hut: { technology: ['construction', 2], effect: 'Construction and landmark repairs within 15 tiles take 20% less work time.' },
  school: { technology: ['science', 2], effect: 'An experienced adult teaches one learner for 1 skill XP per completed lesson.' },
  collection_hut: { effect: 'Unlocks collecting and earns 5 Tech Points for each completed category.' },
  fishing_dock: { ability: 'fish', effect: 'Fish from the dock. Coastal spots within 14 tiles also take 25% less work time.' },
};

export const economy = {
  farmRange: 12, workshopRange: 15, dockRange: 14, homeRecovery: 21,
  farmTime: 0.8, farmYield: 2, workshopTime: 0.8, dockTime: 0.75,
  lessonSeconds: 18, lessonCooldown: 75, lessonLimit: 8, collectionReward: 5,
  crops: {
    berry: { growth: [14, 18], yield: 2, seedRequired: true, regrows: true, label: 'Needs 1 Berry Seed · Low yield, regrows' },
    carrot: { growth: [12, 16], yield: 4, label: 'Fast harvest' },
    corn: { growth: [18, 24], yield: 7, label: 'Steady harvest' },
    potato: { growth: [25, 36], yield: 10, label: 'Largest harvest' },
    cabbage: { growth: [20, 24], yield: 7, rainSafe: true, label: 'Reliable in rain' },
    tomato: { growth: [13, 22], yield: 6, tendingBonus: 2, label: 'More Food when tended promptly' },
  },
  fishing: {
    lake_001: { bonus: 1, time: 1, capacity: 14, recovery: 50 },
    river_001: { bonus: 2, time: 1.1, capacity: 19, recovery: 60 },
    coast: { bonus: 3, time: 1.25, capacity: 25, recovery: 65 },
  },
};

export function buildingRequirement(state, type) {
  const rule = buildingRules[type];
  if (!rule) return 'This is a fixed island landmark.';
  if (!state.worldFlags.light_campfire) return 'Light the campfire before starting construction.';
  if (rule.ability && !state.abilities[rule.ability]) {
    const names = { farm: 'Farming II', fish: 'Farming III', hunt: 'Farming II' };
    return 'Unlock ' + (names[rule.ability] || rule.ability) + ' in Research first.';
  }
  if (rule.technology && technologyLevel(state, rule.technology[0]) < rule.technology[1]) {
    const [branch] = rule.technology;
    return `Unlock ${branch[0].toUpperCase() + branch.slice(1)} II in Research first.`;
  }
  if (rule.flag && !state.worldFlags[rule.flag]) return 'Restore the garden first.';
  return null;
}

export function collectionHutIssue(state) {
  if (state.buildings.some(site => site.type === 'collection_hut' && site.state === 'completed')) return null;
  return state.buildings.some(site => site.type === 'collection_hut')
    ? 'Finish the Collection Hut before collecting finds.'
    : 'Build a Collection Hut before collecting finds.';
}

export const tileDistance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export const campStorage = { food: 120, wood: 80, stone: 60 };

export const isStorage = site => site.state === 'completed' && Boolean(buildingRules[site.type]?.storage);

export function storageBonus(assets, type) {
  const production = assets.registry.get(`building:${type}_completed`)?.metadata.production;
  return Object.fromEntries(Object.keys(campStorage).filter(key => production?.[key + 'Capacity'])
    .map(key => [key, production[key + 'Capacity']]));
}

export function nearbyBuilding(state, type, tile, radius) {
  return state.buildings.some(site => site.type === type && site.state === 'completed' && tileDistance(site.tile, tile) <= radius);
}

export function createFarmPlots(map) {
  const zone = map.farmingZones[0];
  return zone.tiles.filter((_, index) => index % 9 === 0).slice(0, 6)
    .map(([x, y], index) => ({ id: `crop_${index}`, tile: { x, y }, cropType: zone.cropTypes[index % zone.cropTypes.length], stage: 0 }));
}

export const landmarks = {
  light_campfire: {
    label: 'Light the campfire', hint: 'Bring 4 Wood to the stone ring. The fire helps the village rest and opens the way to the spring and cave.',
    cost: { wood: 4 }, state: 'lit', art: 'building:campfire_lit', job: 'build',
  },
  unblock_spring: {
    label: 'Restore the spring', hint: 'Light the campfire, then bring 5 Stone to brace the spring outlet.',
    cost: { stone: 5 }, flags: ['light_campfire'], state: 'clear', art: 'spring_clear', job: 'build', dropLabel: 'Restore Spring',
  },
  restore_garden: {
    label: 'Restore the garden', hint: 'Clear the spring, unlock Farming II, and bring 6 Wood and 4 Food.',
    cost: { wood: 6, food: 4 }, flags: ['unblock_spring'], ability: 'farm', state: 'restored', job: 'farm',
  },
  repair_bridge: {
    label: 'Repair the eastern bridge', hint: 'Unlock Construction II. The repairs use 14 Wood and 8 Stone.',
    cost: { wood: 14, stone: 8 }, ability: 'advanced_construction', state: 'repaired', job: 'build',
  },
  light_cave: {
    label: 'Investigate the cave', hint: 'A lit campfire and 5 Wood will help you explore the cave.',
    cost: { wood: 5 }, flags: ['light_campfire'], state: 'unlocked', job: 'investigate',
  },
  open_waterfall_passage: {
    label: 'Read the marks by the waterfall', hint: 'Investigate the cave, unlock Spirituality II, and bring a villager to study the waterfall.',
    flags: ['light_cave'], ability: 'ancient_knowledge', state: 'unlocked', job: 'investigate',
  },
  restore_monument: {
    label: 'Restore the island monument', hint: 'Unlock Construction III and Spirituality III, read the waterfall marks, restore the garden, and bring 12 Stone and 8 Wood.',
    flags: ['open_waterfall_passage', 'restore_garden'], cost: { stone: 12, wood: 8 },
    technology: [['construction', 3], ['spirituality', 3]], state: 'restored', job: 'build',
  },
};

export function costLabel(cost = {}) {
  return Object.entries(cost).map(([key, value]) => `${value} ${key[0].toUpperCase() + key.slice(1)}`).join(' · ');
}
