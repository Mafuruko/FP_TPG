export const technologies = {
  farming: { name: 'Farming', icon: 'hunger', levels: [
    { title: 'Foraging', benefit: 'Gather berries, coconuts, and mushrooms.' },
    { title: 'Agriculture', cost: 60, abilities: ['farm', 'hunt'], benefit: 'Restore the garden after clearing the spring, grow crops, and hunt or raise animals.' },
    { title: 'Food Production', cost: 150, flag: 'restore_garden', requirement: 'Restore the garden.', abilities: ['fish', 'crop_protection'], cropBonus: 1, benefit: 'Fish and build docks. Crop protection reduces seasonal losses, and regular crops yield 1 more Food.' },
  ] },
  medicine: { name: 'Medicine', icon: 'health', levels: [
    { title: 'Basic Care', benefit: 'Rest and food support natural recovery.' },
    { title: 'Practical Medicine', cost: 50, abilities: ['heal'], benefit: 'Adults can treat illness and injuries anywhere. Build a Healing Hut for stronger treatment.' },
    { title: 'Advanced Medicine', cost: 240, abilities: ['storm_resilience'], treatmentPower: 12, illnessCadence: 1.3, benefit: 'Treatment gains 12 power, ordinary illness checks occur less often, and the village gains seasonal protection.' },
  ] },
  fertility: { name: 'Fertility', icon: 'love', levels: [
    { title: 'Family Life', benefit: 'Eligible partners with housing and food can plan a family.' },
    { title: 'Family Development', cost: 90, familiarity: 2, restRate: 1.15, benefit: 'Become partners after two visits instead of three. Family House rest restores energy 15% faster.' },
    { title: 'Generational Prosperity', cost: 240, familiarity: 2, restRate: 1.3, familyCooldown: 0.8, benefit: 'Family House rest restores energy 30% faster. Families can plan again 20% sooner after birth.' },
  ] },
  construction: { name: 'Construction', icon: 'build', levels: [
    { title: 'Basic Building', benefit: 'Build housing and storage from the start.' },
    { title: 'Developed Construction', cost: 120, abilities: ['advanced_construction'], benefit: 'Repair the eastern bridge, build a Crafting Hut, and pave paths.' },
    { title: 'Master Construction', cost: 350, abilities: ['master_logistics'], benefit: 'Restore the monument with Spirituality III. Villagers carry 2 more supplies and walk 25% faster.' },
  ] },
  science: { name: 'Science', icon: 'research', levels: [
    { title: 'Basic Research', benefit: 'Build a Research Hut and assign an adult to earn 3 base Tech Points per cycle.' },
    { title: 'Developed Science', cost: 75, researchPercent: 120, benefit: 'Earn 20% more Tech Points per cycle and unlock the School.' },
    { title: 'Advanced Science', cost: 175, researchPercent: 140, waterfallTime: 0.75, benefit: 'Earn 40% more Tech Points per cycle and study waterfall markings 25% faster.' },
  ] },
  spirituality: { name: 'Spirituality', icon: 'knowledge', levels: [
    { title: 'Remembrance', benefit: 'Gather by the campfire and pay respects at memorials.' },
    { title: 'Ancient Understanding', cost: 150, flag: 'light_cave', requirement: 'Investigate the cave.', abilities: ['ancient_knowledge'], benefit: 'Read the ancient markings by the waterfall and open the passage.' },
    { title: 'Ancient Restoration', cost: 350, benefit: 'Understand the monument and restore it with Construction III after clearing the passage and restoring the garden.' },
  ] },
};

export const technologyNames = ['Basic', 'Developed', 'Advanced'];
export const technologyNumerals = ['I', 'II', 'III'];
export const legacyTechnology = Object.fromEntries(Object.entries(technologies).flatMap(([id, { levels }]) =>
  levels.flatMap(({ abilities = [] }, index) => abilities.map(ability => [ability, { id, level: index + 1 }]))));

export const technologyLevel = (state, id) => state.technology?.levels?.[id] ?? 1;
export const technologyCost = (id, level) => technologies[id].levels[level - 1].cost ?? 0;
export const technologyEffects = (state, id) => technologies[id].levels[technologyLevel(state, id) - 1];
export const technologyPurchases = state => Object.keys(technologies).reduce((total, id) => total + technologyLevel(state, id) - 1, 0);

export function researchGoal(state) {
  let lowest = Infinity;
  for (const [id, branch] of Object.entries(technologies)) {
    const next = branch.levels[technologyLevel(state, id)];
    if (next && (!next.flag || state.worldFlags[next.flag])) lowest = Math.min(lowest, next.cost);
  }
  return Number.isFinite(lowest) ? lowest : 0;
}

export function applyTechnologyLevel(state, id, level) {
  state.technology.levels[id] = level;
  for (const tier of technologies[id].levels.slice(0, level)) {
    for (const ability of tier.abilities || []) state.abilities[ability] = true;
  }
}

export function initializeTechnology(state) {
  if (state.technology?.version === 1) return;
  const levels = Object.fromEntries(Object.keys(technologies).map(id => [id, 1]));
  state.technology = { version: 1, levels };
  if (state.abilities.farm && state.worldFlags.unblock_spring && !state.worldFlags.restore_garden) {
    state.technology.legacyGardenAccess = true;
  }
  for (const [ability, { id, level }] of Object.entries(legacyTechnology)) {
    if (state.abilities[ability]) levels[id] = Math.max(levels[id], level);
  }
  const flags = state.worldFlags;
  if (flags.restore_garden) levels.farming = Math.max(levels.farming, 2);
  if (flags.repair_bridge) levels.construction = Math.max(levels.construction, 2);
  if (flags.open_waterfall_passage) levels.spirituality = Math.max(levels.spirituality, 2);
  if (flags.restore_monument) levels.construction = levels.spirituality = 3;
  for (const [id, level] of Object.entries(levels)) applyTechnologyLevel(state, id, level);
}

export function technologyIssue(state, id, level) {
  if (!Object.hasOwn(technologies, id)) return 'Choose a technology branch.';
  const current = technologyLevel(state, id);
  if (current === 3) return 'This technology is already Advanced.';
  if (level <= current) return 'This level is already unlocked.';
  if (level !== current + 1) return 'Purchase the previous level first.';
  const tier = technologies[id].levels[level - 1];
  if (tier.flag && !state.worldFlags[tier.flag]) return tier.requirement;
  if (state.resources.knowledge < tier.cost) return `You need ${Math.ceil(tier.cost - state.resources.knowledge)} more Tech Points.`;
  return null;
}

export const researchRate = (state, rank) => (3 + rank.knowledge)
  * (technologyEffects(state, 'science').researchPercent ?? 100) / 100;

export const familyReadiness = state => technologyEffects(state, 'fertility').familiarity ?? 3;
export const familyRestRate = state => technologyEffects(state, 'fertility').restRate ?? 1;
export const canWorkGarden = state => state.worldFlags.restore_garden || state.technology?.legacyGardenAccess;
