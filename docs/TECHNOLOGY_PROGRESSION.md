# Island Colony Technology Progression

## Previous research system

The live code had nine one-time projects. Five covered Farming, Fishing, Healing, Advanced Construction, and Ancient Knowledge. Four more covered Hunting, Crop Protection, Storm Resilience, and Master Logistics. All spent the same `knowledge` balance. A completed cycle awarded 2 points at camp or 3 at the Research Hut, plus 0, 1, or 2 according to personal Research rank. Learning Healing stopped all campfire research. Campfire study remained available through the first six-branch release. The Research Hut now serves as the village's research worksite from the first study cycle.

The current system retains the `knowledge` balance in saves and calls it **Tech Points** in the game. The four personal skills are Gathering, Building, Research, and Healing. Village technologies apply to the whole settlement and retain the locations, animations, and task rules of the systems they unlock.

## Branches and costs

Each branch starts at **I · Basic**. **II · Developed** requires I, and **III · Advanced** requires II in the same branch. The twelve upgrades cost 2,050 Tech Points in total. Early essentials cost 50 to 90, regional and specialist upgrades cost 120 to 175, and late mastery costs 240 to 350. Existing saves keep their balances and purchased levels.

| Branch | Level | Cost | Additional requirement | Implemented effect and player benefit | System | Verification |
|---|---|---:|---|---|---|---|
| Farming | I · Foraging | 0 | — | Gather berries, coconuts, and mushrooms immediately | Gathering | Two-founder run |
| Farming | II · Agriculture | 60 | Spring for garden restoration | Restore the garden and work its six plots. Unlock the Farm Building after garden restoration, plus Hunting and the Animal Pen | Food and construction | Two-founder run, purchase validation, Animal Pen |
| Farming | III · Food Production | 150 | Restored garden | Unlock Fishing and the Fishing Dock. Regular crops yield 1 more Food before difficulty and season modifiers. Crop Protection reduces existing seasonal penalties | Farming, fishing, seasons | Harvest comparison, map fishing tests |
| Medicine | I · Basic Care | 0 | — | Fed, rested villagers may recover from mild illness. The first tutorial illness remains nonfatal | Survival | Tutorial and survival tests |
| Medicine | II · Practical Medicine | 50 | — | Healthy eligible adults can treat sickness and injuries in the field. Unlock the Healing Hut for 25 extra treatment power | Healing and buildings | Treatment comparison, treatment interruption test |
| Medicine | III · Advanced Medicine | 240 | — | Add 12 treatment power and increase the interval between ordinary illness checks by 30%. Storm Resilience also reduces Plague effects and prevents Lightning Storm strikes | Healing and seasons | Treatment comparison, seasonal balance tests |
| Fertility | I · Family Life | 0 | Healthy eligible adults, Family House, space, and food | Families intentionally form partnerships and plan one pregnancy at a time | Families | Family commands and pregnancy save test |
| Fertility | II · Family Development | 90 | — | Two visits build enough familiarity instead of three. Family Houses restore energy 15% faster | Relationships and rest | Fertility comparison |
| Fertility | III · Generational Prosperity | 240 | — | Total Family House energy recovery bonus reaches 30%. The post-birth cooldown drops from 3 days to 2.4 for newly completed pregnancies | Rest and family pacing | Fertility comparison through save/load and birth |
| Construction | I · Basic Building | 0 | Placement and materials | Build housing, storage, or a Research Hut early | Building | Building placement and construction tests |
| Construction | II · Developed Construction | 120 | Bridge repairs still need 14 Wood and 8 Stone | Repair the eastern bridge, build a Crafting Hut, and pave paths | Landmarks, infrastructure, movement | Two-founder run, workshop and paths tests |
| Construction | III · Master Construction | 350 | Monument also needs Spirituality III and its existing landmarks and materials | Villagers carry 2 extra supplies per haul and walk 25% faster. Enables the structural part of monument restoration | Logistics and landmark restoration | Two-founder run, advanced technology gates |
| Science | I · Basic Research | 0 | Completed Research Hut | Build the hut first for 10 Wood and 5 Stone, then assign an adult to earn 3 base points per cycle | Research | Hut production and retired campfire task tests |
| Science | II · Developed Science | 75 | — | Research output rises 20%. Opens School construction and its existing mentorship | Research and teaching | Eight-cycle comparison, School requirement and lessons |
| Science | III · Advanced Science | 175 | — | Total research bonus rises to 40%. Studying waterfall marks takes 25% less work time | Research and exploration | Eight-cycle comparison, waterfall timing |
| Spirituality | I · Remembrance | 0 | — | Existing campfire gatherings, memorials, and paying respects are available | Community | Memorial and aging tests |
| Spirituality | II · Ancient Understanding | 150 | Investigated cave | Read the northern waterfall markings and open the passage through the existing villager interaction | Exploration | Two-founder run, waterfall comparison |
| Spirituality | III · Ancient Restoration | 350 | Monument also needs Construction III, the restored garden, the waterfall passage, 12 Stone, and 8 Wood | Unlock the knowledge required to restore the ancient monument | Restoration | Two-founder run, advanced technology gates |

Existing Fishing access restrictions still apply. The eastern bridge remains a geographical gate to its areas and doesn't directly gate an upgrade in another branch. The progression paths are campfire → spring → Farming II and garden → Farming III, cave → Spirituality II → waterfall, and Construction III plus Spirituality III and the required landmarks → monument. Farming II itself can be purchased before clearing the spring. The initial nonfatal illness can be treated with Medicine II and a healthy adult at a reachable spot.

## Research production and the panel

`base = 3 at a completed Research Hut + personal rank bonus (0 / 1 / 2)`

`credited output = base × Science factor (1.00 / 1.20 / 1.40)`

Whole points enter the shared balance at the end of each productive cycle, and fractional hundredths carry forward on the individual villager. One completed cycle grants the existing Research XP once. Maximum effective output is 7 Tech Points per cycle for a Master at a hut with Science III. Rest, walking, and study conditions still determine how frequently a cycle completes. Starting and cancelling or pausing a task grants no points. Automatic researchers study toward the cheapest eligible upgrade. A manual assignment or Research focus can continue saving for a more expensive upgrade. Research work ends once the twelve upgrades are complete. The campfire continues to serve as a rest and delivery point. Collections retain their existing one-time rewards.

The **Research** panel lists all six branches with earned I–III markers, current effects, expandable next-level details, costs, and live lock explanations. The first journal objective and the Buildings panel guide players to the Research Hut. The HUD uses the existing currency counter. The panel shows recent productive output and the Research Hut panel reports the combined estimated rate of active workers. Currency updates change the balance and button states in place. Purchases use the existing village sound and notifications plus a brief highlight in the panel. Key unlocks retain compact Auron guidance.

## Migration

The island save schema stays at version 1. The `technology` field has its own migration version. Old Farming and Hunting map to Farming II. Fishing or Crop Protection map to Farming III. Healing maps to Medicine II, Storm Resilience to III. Advanced Construction maps to Construction II, Master Logistics to III. Ancient Knowledge maps to Spirituality II. An already restored monument advances Construction and Spirituality to III. A completed garden, bridge, or waterfall passage also establishes its minimum associated branch level. Legacy villages that had Farming and a cleared spring keep access to their crop plots even when their garden is pending. Completed buildings, the resource balance, villagers and XP, construction progress, crop state, and landmark flags carry forward. Migrating an unlock spends and grants zero Tech Points. A campfire study cycle in an older save ends on load without granting a final award.

## Deterministic balance checks

New islands start with 120 Food on Easy, 60 on Medium, and 30 on Hard. The Medium pantry supports about 1.8 island days for two adults without gathering, based on a steady demand of about 33 Food per day. Existing stockpiles are preserved. One in-game day equals 288 seconds at 1×. A dedicated gatherer can support a researcher, as covered by the founder food forecast test.

In the identical eight-cycle trial, each researcher spent 29.5 simulated seconds at a completed hut. A Trainee, Adept, and Master earned 24, 32, and 40 points. A Trainee at Science II and III earned 28 and 33, with fractions retained. A Master at Science III earned 56. Science II costs 75 and pays for itself after about 375 base points of later research. Science III costs another 175 and adds 20 percentage points over Science II, so it earns back that cost after about 875 base points of further research. Its waterfall benefit also applies on shorter routes through the tree.

The Medium two-founder test starts with the normal pantry, zero materials, and zero Tech Points. It gathers and delivers resources to build the hut first, treats illness, grows crops, fishes, repairs the bridge, and restores the monument at 1,771 seconds (6.15 elapsed island days). It completes all twelve upgrades at 2,193.25 seconds (7.62 days), with both founders alive and 113 Food. The scripted run follows a practiced route using regular assignment and drop controls.

| Purchase | Study time in seconds | Island days |
|---|---:|---:|
| Medicine II | 65.50 | 0.227 |
| Farming II | 74.50 | 0.259 |
| Science II | 91.00 | 0.316 |
| Farming III | 99.00 | 0.344 |
| Construction II | 78.75 | 0.273 |
| Spirituality II | 108.50 | 0.377 |
| Construction III | 221.75 | 0.770 |
| Spirituality III | 228.00 | 0.792 |
| Science III | 111.75 | 0.388 |
| Medicine III | 129.25 | 0.449 |
| Fertility II | 49.25 | 0.171 |
| Fertility III | 132.00 | 0.458 |

Study time varies with skill, rest, sickness, and points carried over from the previous purchase. The end-to-end route was measured on Medium. Multiple births and lifespan increases remain outside this implementation. Fertility uses dependable relationship, rest, and cooldown benefits with the existing single-child caregiving model.
