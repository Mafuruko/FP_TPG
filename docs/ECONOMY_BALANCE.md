# Economy, construction, and village buildings

The four shared resources are Food, Wood, Stone, and Knowledge. Food, Wood, and Stone enter the inventory when a villager reaches a valid drop-off. Knowledge comes from completed research or one-time collection milestones. See [Survival and generations](SURVIVAL_BALANCE.md) for the meal forecast and family requirements.

## Building decisions

| Building | Cost | Unlock and placement | Effect and stacking | Decision and test |
| --- | --- | --- | --- | --- |
| House | 10 Wood, 4 Stone | Available at start. Clear grass or dirt. | +3 housing spaces per House. Rest at a reachable house restores 21 Energy/s, compared with 17 at camp and 13 outdoors. | Build close to work for easier rest. Measured recovery at a finished House. |
| Family House | 18 Wood, 8 Stone | Available at start. Clear grass or dirt. | +2 housing spaces per House. Enables family planning and offers sheltered rest and a reachable nursery. | Invest in a next generation once food is secure. Tested family planning through birth, crawling, and adulthood. |
| Food Storage | 12 Wood, 4 Stone | Available at start. Clear grass or dirt. | Adds a drop-off for all three hauled supplies. Workers compare actual walkable route lengths. Each depot adds a location. | Put it beside long haul routes. The same test haul dropped from 15 tiles to 10. |
| Farm Building | 14 Wood, 5 Stone | Learn Farming. Build on clear grass or dirt within 12 tiles of the plots. | Supported plots take 20% less worker time per action and yield +2 Food. One bonus per plot. The panel sets the next crop. | Trade materials for more reliable food. Six carrot plots delivered 42 vs 72 Food in one day with the same worker. |
| Research Hut | 14 Wood, 6 Stone | Available at start. Clear grass or dirt. | Adds 1 Knowledge per active cycle at this hut, with separate reachable work positions. Additional huts add stations. | Divert a worker and materials toward earlier abilities. A Trainee produced 2 at camp and 3 at the hut. |
| Crafting Hut | 12 Wood, 5 Stone | Light the campfire. Clear grass or dirt. | Construction and productive landmark work within 15 tiles take 20% less work time. One bonus per site. | Build a workshop before a cluster of projects. A House took 13.1 vs 10.7 simulation seconds. |
| Healing Hut | 12 Wood, 6 Stone | Available at start. Clear grass or dirt. Learn Healing before using it. | One timed treatment pair at a time. Adds 25 treatment power while the pair uses the clinic. Additional huts add treatment capacity. | Decide whether scarce worker time warrants a clinic. The same critical patient was serious after field treatment and mild after clinic treatment. |
| School | 16 Wood, 6 Stone | Light the campfire. Clear grass or dirt. | One teacher and learner per School. An Adept or Master with a higher rank can teach a learner for 1 XP per completed 18-second lesson. Each learner can earn up to 8 mentored XP per skill, with a 75-second break between lessons. Children can study Gathering. | Give up a specialist's work time to train someone. Cancelling granted zero XP, a full lesson granted one, and the cooldown blocked a repeat. |
| Collection Hut | 12 Wood, 5 Stone | Light the campfire. Clear grass or dirt. | Shows the existing 25 finds by category and grants 5 Knowledge for each completed category. Rewards are claimed once per village. | Invest in exploration during settlement growth. Completing a category paid once across duplicate finds and a reload. |
| Fishing Dock | 16 Wood, 4 Stone | Learn Fishing. Place at the coast with a reachable land entrance. The preview turns the existing pier artwork to fit. | Adds walkable fishing stations and reduces coastal fishing cycle time by 25% within 14 tiles. One bonus per spot. | Improve coastal fishing where the extra catch justifies the trip. Tested both a supported shore spot and actual work from the pier. |

Campfire and Ancient Monument remain fixed landmarks in the gallery. Each placeable structure uses the existing foundation, 25%, 50%, 75%, and completion sprites. Materials are committed at foundation placement, and up to two workers can contribute to a site.

## Farming and fishing

| Crop | Growth intervals | Food beyond carrying capacity | Advantage |
| --- | --- | ---: | --- |
| Carrot | 12 + 16 seconds | 4 | Short wait |
| Corn | 18 + 24 seconds | 7 | Middle-ground yield and timing |
| Potato | 25 + 36 seconds | 10 | Larger harvest |
| Cabbage | 20 + 24 seconds | 7 | Avoids the 20% heavy-rain growth delay |
| Tomato | 13 + 22 seconds | 6, plus 2 when tended within 18 seconds of readiness | Rewards prompt tending |

Workers use the six existing plots, leave growing plots for available work, and replant the selected crop. A crop choice applies on the next planting. It leaves the current crop and its progress intact.

The existing 14 shoreline spots retain their locations and access requirements. Initial Trainee catches are 3 Food at the pond, 4 in the river, and 5 on the coast. At the tested spots, the routes were 18, 36, and 19 tiles respectively. Over one island day, the same initial Gathering rank delivered 45 pond, 36 river, 70 coast, and 75 dock-supported coast Food. Fish stocks replenish after 50, 60, and 65 simulation seconds respectively. These are route-specific measurements, and unlocked bridges or closer storage can change the outcome.

## Placement, Stone, and saves

The former rule required every footprint tile to belong to one authored building zone. Placement now checks terrain and steps through the live collision map from the starting settlement. It protects paths, crops, landmark approaches, bridge tiles, and fishing access. It rejects footprints that disconnect a route. The ghost shows blocked tiles and entrance access and may snap one tile to a clear site. On touch, the first tap previews and the second confirms.

The map supplies finite Stone. The spring, bridge, and monument require 5, 8, and 12 Stone respectively. Optional construction protects the remaining total and the portion needed from accessible deposits before the bridge. Old saves with a shortfall receive only the missing amount in a reachable deposit. Workers still mine and deliver it. Landmark research prerequisites and restoration costs are unchanged.

Existing structures, unlocked projects, supplies, and growing crops carry over. New fields store crop preferences, fishing replenishment deadlines, dock orientation, active teaching and clinic sessions, and claimed collection milestones. An excess legacy plot in use is preserved. Empty excess plots are retired.

## Controlled simulation results

In the five-villager one-day test, two foragers, a woodcutter, a miner, and a researcher produced 92 Food, 22 Wood, 18 Stone, and 192 Knowledge across actual work and delivery. They consumed 74 Food. With starting research access already prepared, Healing was affordable after 19.2 simulation seconds of uninterrupted research. These fixtures isolate worker allocation and building effects. They use controlled starts and are not speedrun timings.
