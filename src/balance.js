import { CLOCK_CONFIG } from './climate.js';

const daySec = CLOCK_CONFIG.dayLengthSeconds;

export const BALANCE_CONFIG = {
  difficulties: {
    easy: {
      id: 'easy',
      label: 'Easy',
      scale: 2.0,
      destroyRefund: 1.0,
      snake: { warningSeconds: 1.35, reach: 10, damage: 12, energy: 8, rearmSeconds: 32, recoverySeconds: 28, healthFloor: 35 },
      summary: '2.0x drops & chances · 100% destroy refund · Reach Day 60 easily without full setup · Mild snake bites',
    },
    medium: {
      id: 'medium',
      label: 'Medium',
      scale: 1.0,
      destroyRefund: 0.5,
      snake: { warningSeconds: 0.95, reach: 13, damage: 28, energy: 16, rearmSeconds: 22, recoverySeconds: 20, healthFloor: 12 },
      summary: '1.0x drops & chances · 50% destroy refund · Reach Day 30 easily without full setup · Stronger snake bites',
    },
    hard: {
      id: 'hard',
      label: 'Hard',
      scale: 0.5,
      destroyRefund: 0.0,
      snake: { warningSeconds: 0.65, reach: 16, damage: 40, energy: 24, rearmSeconds: 14, recoverySeconds: 14, healthFloor: 0 },
      summary: '0.5x drops & chances · 0% destroy refund · Reach Day 15 unoptimized; Day 100+ with full setup · Snake bites can be fatal',
    },
  },
  defaultDifficulty: 'medium',
  founderFood: 60,
  seasons: {
    restDays: 10,
    eventDays: 10,
    order: ['dry_season', 'plague', 'infested_crops', 'lightning_storm'],
    events: {
      dry_season: {
        id: 'dry_season',
        label: 'Dry Season',
        tint: 'rgba(218, 152, 62, 0.16)',
        cropGrowthMultiplier: 1.45,
        cropYieldMultiplier: 0.72,
        fishingChanceMultiplier: 0.75,
        hungerMultiplier: 1.15,
        summary: 'Harsh heat slows crops, dries fishing waters, and raises hunger.',
      },
      plague: {
        id: 'plague',
        label: 'Plague',
        tint: 'rgba(110, 146, 78, 0.18)',
        illnessCadenceMultiplier: 0.45,
        illnessGrowthMultiplier: 1.45,
        contagionMultiplier: 1.65,
        summary: 'Fever spreads rapidly. Treat patients quickly at a Healing Hut.',
      },
      infested_crops: {
        id: 'infested_crops',
        label: 'Infested Crops',
        tint: 'rgba(148, 118, 56, 0.15)',
        cropYieldMultiplier: 0.52,
        cropGrowthMultiplier: 1.35,
        summary: 'Pests ravage farm plots and farmed berries unless protected.',
      },
      lightning_storm: {
        id: 'lightning_storm',
        label: 'Lightning Storm',
        tint: 'rgba(42, 56, 94, 0.24)',
        workTimeMultiplier: 1.22,
        outdoorEnergyDrain: 1.5,
        stormInjuryIntervalSec: 52,
        stormInjuryDamage: 8,
        summary: 'Violent storms slow outdoor work and drain energy. Shelter and resilience protect villagers.',
      },
    },
  },
  berries: {
    farmedBerryYield: 2,
    farmedBerryGrowth: [14, 18],
  },
  animals: {
    huntable: {
      deer: { label: 'Deer', food: 38, initialWild: 4, breedFood: 10, breedCooldownSec: 0.65 * daySec },
      rabbit: { label: 'Rabbit', food: 18, initialWild: 5, breedFood: 6, breedCooldownSec: 0.45 * daySec },
      crab: { label: 'Crab', food: 14, initialWild: 5, breedFood: 5, breedCooldownSec: 0.4 * daySec },
    },
    penCapacity: 6,
    huntWorkSeconds: 3.4,
  },
  fishing: {
    baseSuccessChance: 0.96,
    dailyDecayPerAttempt: 0.14,
    minSuccessChance: 0.08,
    pressureRecovery: 26,
    coastalCrabChance: 0.12,
    coastalCrabBonus: 6,
  },
  foraging: {
    berries: { refill: 2, interval: 165, emptyDelay: 240 },
    coconuts: { refill: 1, interval: 210, emptyDelay: 290, workTime: 1.55, haulBonus: 1 },
    mushrooms: { firstAt: 65, interval: 82, rainInterval: 0.75, lifetime: 110, cap: 2,
      redChance: 0.18, brownFood: 3, redFood: 9, workTime: 0.55, childRange: 7 },
    trendSample: 24, trendWindow: 144,
  },
  resources: {
    treeRespawnDays: 3,
    stoneRespawnDays: 4,
    dedicatedTreeCount: 4,
    dedicatedStoneCount: 3,
    wildOtherFoodRegrowDays: 2.75,
  },
  paths: {
    cost: { wood: 1 },
    speedBonus: 1.25,
    pavedSpeedBonus: 1.38,
  },
};

export function difficultyConfig(stateOrId) {
  const id = typeof stateOrId === 'string'
    ? stateOrId
    : stateOrId?.world?.difficulty || BALANCE_CONFIG.defaultDifficulty;
  return BALANCE_CONFIG.difficulties[id] || BALANCE_CONFIG.difficulties[BALANCE_CONFIG.defaultDifficulty];
}

export function difficultyScale(stateOrId) {
  return difficultyConfig(stateOrId).scale;
}

export function destroyRefundRate(stateOrId) {
  return difficultyConfig(stateOrId).destroyRefund;
}

export function scaleDrop(baseAmount, scale, seed = 0) {
  const raw = baseAmount * scale;
  const whole = Math.floor(raw);
  const frac = raw - whole;
  if (frac <= 0) return Math.max(0, whole);
  const roll = (((Math.imul((seed | 0) + 17, 1597334677) >>> 0) % 1000) / 1000);
  return whole + (roll < frac ? 1 : 0);
}

export function scaleChance(baseChance, scale, min = 0, max = 1) {
  return Math.max(min, Math.min(max, baseChance * scale));
}

export function computeSeasonState(day = 1, config = BALANCE_CONFIG.seasons) {
  const safeDay = Math.max(1, Math.floor(day));
  const cycleLength = config.restDays + config.eventDays;
  const zeroDay = safeDay - 1;
  const cycleIndex = Math.floor(zeroDay / cycleLength);
  const dayInCycle = zeroDay % cycleLength;
  const inRest = dayInCycle < config.restDays;
  const eventId = inRest ? null : config.order[cycleIndex % config.order.length];
  const daysRemaining = inRest ? (config.restDays - dayInCycle) : (cycleLength - dayInCycle);
  const nextEventId = config.order[(inRest ? cycleIndex : cycleIndex + 1) % config.order.length];
  return {
    day: safeDay,
    cycleIndex,
    phase: inRest ? 'rest' : 'event',
    eventId,
    event: eventId ? config.events[eventId] : null,
    label: eventId ? config.events[eventId].label : 'Calm Season',
    daysRemaining,
    nextEventId,
    nextEventLabel: config.events[nextEventId].label,
  };
}

export function dailyFishingChance(attempts, state) {
  const { baseSuccessChance, dailyDecayPerAttempt, minSuccessChance } = BALANCE_CONFIG.fishing;
  const scale = difficultyScale(state);
  const season = computeSeasonState(state?.time?.day || 1);
  const dryMult = season.eventId === 'dry_season'
    ? (state?.abilities?.crop_protection ? 0.9 : season.event.fishingChanceMultiplier)
    : 1;
  const decayed = Math.max(minSuccessChance, baseSuccessChance - attempts * dailyDecayPerAttempt);
  return scaleChance(decayed * dryMult, scale, minSuccessChance, 0.98);
}

export function seededRoll(seed) {
  let x = (seed | 0) + 0x6d2b79f5;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

export function pickDedicatedRespawnIds(map) {
  const camp = map.objects.find(o => o.type === 'campfire_site');
  const origin = camp?.tile || map.villagerSpawns[0] || { x: 20, y: 20 };
  const dist = obj => Math.abs((obj.tile?.x ?? 0) - origin.x) + Math.abs((obj.tile?.y ?? 0) - origin.y);
  const trees = map.objects
    .filter(o => o.type === 'tree' && o.resource?.type === 'wood')
    .sort((a, b) => dist(a) - dist(b));
  const stones = map.objects
    .filter(o => o.type === 'harvestable_rock' && o.resource?.type === 'stone')
    .sort((a, b) => dist(a) - dist(b));
  // Pick well-spaced accessible trees and stones across the map as dedicated respawn sites.
  const pickSpaced = (list, count) => {
    if (list.length <= count) return list.map(o => o.id);
    const picked = [];
    const step = Math.max(1, Math.floor(list.length / count));
    for (let i = 0; i < list.length && picked.length < count; i += step) picked.push(list[i].id);
    return picked;
  };
  return {
    trees: new Set(pickSpaced(trees, BALANCE_CONFIG.resources.dedicatedTreeCount)),
    stones: new Set(pickSpaced(stones, BALANCE_CONFIG.resources.dedicatedStoneCount)),
  };
}

export function createInitialAnimalEcology(difficulty = BALANCE_CONFIG.defaultDifficulty) {
  const scale = difficultyScale(difficulty);
  const wildPool = {};
  for (const [species, cfg] of Object.entries(BALANCE_CONFIG.animals.huntable)) {
    wildPool[species] = Math.max(2, Math.round(cfg.initialWild * scale));
  }
  return {
    wildPool,
    hunted: { deer: 0, rabbit: 0, crab: 0 },
    bred: 0,
    nextPenAnimalId: 1,
  };
}
