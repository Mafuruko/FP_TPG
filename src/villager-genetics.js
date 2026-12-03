import { seededRoll } from './balance.js';

const skinLoci = 5;
const naturalHairColors = ['black', 'dark_brown', 'brown', 'auburn', 'blonde', 'ginger'];

function hairColor(pigment, warmth) {
  const dose = pigment[0] + pigment[1];
  if (dose >= 5) return 'black';
  if (warmth[0] && warmth[1]) return dose <= 1 ? 'ginger' : 'auburn';
  if (dose >= 3) return 'dark_brown';
  return dose === 2 ? 'brown' : 'blonde';
}

// Possible pigment pairs that reproduce a founder's chosen hair color.
const founderHair = Object.fromEntries(naturalHairColors.map(color => [color, []]));
for (let a = 0; a <= 3; a++) {
  for (let b = a; b <= 3; b++) {
    for (const warmth of [[0, 0], [0, 1], [1, 1]]) {
      const pigment = [a, b];
      founderHair[hairColor(pigment, warmth)].push({ pigment, warmth });
    }
  }
}

function draw(seed, salt) {
  return seededRoll(seed + Math.imul(salt, 977));
}

function choose(items, seed, salt) {
  return items[Math.floor(draw(seed, salt) * items.length)];
}

export function initializeVillagerGenetics(villager) {
  if (villager.genetics?.version === 1) return villager.genetics;
  const { seed = 0, hairStyle, hairColor: visibleColor, skinTone } = villager.appearance;
  // Older villagers keep their chosen sprite even if their original hair color is unknown.
  const naturalColor = Object.hasOwn(founderHair, visibleColor) ? visibleColor : choose(naturalHairColors, seed, 0);
  const { pigment, warmth } = choose(founderHair[naturalColor], seed, 1);
  const skinIndex = /^skin_0([1-6])$/.exec(skinTone)?.[1] ?? 3;
  const shuffled = Array.from({ length: skinLoci * 2 }, (_, index) => ({
    allele: Number(index < (skinIndex - 1) * 2), order: draw(seed, index + 4),
  })).sort((a, b) => a.order - b.order).map(({ allele }) => allele);
  villager.genetics = {
    version: 1, inherited: false, pigment: [...pigment], warmth: [...warmth],
    curl: hairStyle === 'curly' ? [1, Number(draw(seed, 2) < 0.25)] : [0, 0],
    skin: Array.from({ length: skinLoci }, (_, index) => shuffled.slice(index * 2, index * 2 + 2)),
  };
  return villager.genetics;
}

export function inheritVillagerGenetics(first, second = first, seed = 0) {
  const pair = (a, b, locus) => [choose(a, seed, locus * 2), choose(b, seed, locus * 2 + 1)];
  return {
    version: 1, inherited: true,
    pigment: pair(first.pigment, second.pigment, 0),
    warmth: pair(first.warmth, second.warmth, 1),
    curl: pair(first.curl, second.curl, 2),
    skin: first.skin.map((alleles, index) => pair(alleles, second.skin[index], index + 3)),
  };
}

export function inheritedAppearance(genetics) {
  const tone = 1 + Math.round(genetics.skin.flat().reduce((sum, allele) => sum + allele, 0) / 2);
  return { hairColor: hairColor(genetics.pigment, genetics.warmth), skinTone: `skin_0${tone}` };
}

export const hasInheritedCurls = genetics => genetics.curl.includes(1);
