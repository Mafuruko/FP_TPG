import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasInheritedCurls, inheritVillagerGenetics, inheritedAppearance, initializeVillagerGenetics } from '../src/villager-genetics.js';

function founder(appearance) {
  return initializeVillagerGenetics({ appearance });
}

test('founder appearances seed compatible genes without changing the villager sprite', () => {
  for (const [index, hairColor] of ['black', 'dark_brown', 'brown', 'auburn', 'blonde', 'ginger'].entries()) {
    const skinTone = `skin_0${index + 1}`;
    const villager = { appearance: { seed: 500 + index, hairStyle: 'curly', hairColor, skinTone } };
    const savedAppearance = { ...villager.appearance };
    const genetics = initializeVillagerGenetics(villager);
    assert.deepEqual(inheritedAppearance(genetics), { hairColor, skinTone });
    assert.ok(hasInheritedCurls(genetics));
    assert.deepEqual(villager.appearance, savedAppearance);
    assert.deepEqual(initializeVillagerGenetics(JSON.parse(JSON.stringify(villager))), genetics);
  }
});

test('offspring get one allele per parent and can show recessive traits both parents carry', () => {
  const first = founder({ seed: 42, hairColor: 'dark_brown', hairStyle: 'curly', skinTone: 'skin_01' });
  const second = founder({ seed: 43, hairColor: 'dark_brown', hairStyle: 'curly', skinTone: 'skin_06' });
  for (const carrier of [first, second]) {
    carrier.curl = [1, 0];
    carrier.pigment = [0, 3];
    carrier.warmth = [0, 1];
  }
  const counts = { straight: 0, blonde: 0, red: 0 };
  for (let seed = 0; seed < 800; seed++) {
    const child = inheritVillagerGenetics(first, second, seed);
    for (const locus of ['curl', 'pigment', 'warmth']) {
      assert.ok(first[locus].includes(child[locus][0]));
      assert.ok(second[locus].includes(child[locus][1]));
    }
    assert.ok(child.skin.every(pair => pair[0] === 0 && pair[1] === 1));
    const { hairColor, skinTone } = inheritedAppearance(child);
    assert.equal(skinTone, 'skin_04');
    if (!hasInheritedCurls(child)) counts.straight++;
    if (hairColor === 'blonde') counts.blonde++;
    if (['ginger', 'auburn'].includes(hairColor)) counts.red++;
  }
  assert.ok(counts.straight > 165 && counts.straight < 235, JSON.stringify(counts));
  assert.ok(counts.blonde > 0 && counts.red > 0);
  assert.deepEqual(inheritVillagerGenetics(first, second, 42), inheritVillagerGenetics(first, second, 42));
});
