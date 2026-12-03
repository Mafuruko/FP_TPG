# Island Colony Food Economy

## Audit

The game already had one shared Food counter, physical deliveries, storage capacity, food consumption by age, and construction and research trade-offs. Farming already used six plots, distinct crop timings, player-selected crops, and a real Farm Building bonus. Fishing already had fourteen authored spots and separate capacities for pond, river, and coast. Earlier starting pantries were large enough to delay food decisions for many days. The current Medium pantry stays at 60 Food. In the previous runtime, generic forage cycles made coconuts and mushrooms behave much like berries, depleted berries never returned, and one island-wide fishing attempt count penalized changing spots as much as staying on one spot.

The new loop uses slow wild recovery as a safety net. Farms and fisheries provide the main growth in production as the village invests in research, worker time, and buildings. All sources still deliver into the same Food balance.

## Sources and tuning

Figures use Medium difficulty and healthy Trainee workers at 1×, before walking and rest. One island day equals 288 simulation seconds. Changes to the village or difficulty can alter actual results.

| Food source | Unlock and availability | Yield | Recovery or worker time | Relevant skill or building | Purpose and check |
|---|---|---|---|---|---|
| Berry bush | Immediate, local starter supply with 14 units per bush | 2 Food per Trainee load | 3.2s work. After depletion, wait 240s for the first 2 units. Further batches add 2 every 165s until full | Gathering and Food Storage | Reliable early work and recurring backup. Depletion, regrowth, and one-time seed tests |
| Coconut palm | Immediate, coastal palms with 6 units. Fallen coconuts are one-time finds | 3 Food per Trainee load at a palm | 4.96s work. A bare palm waits 290s for its first unit, then adds 1 every 210s | Gathering and Food Storage | Higher-value backup with a longer trip, cycle, and recovery. Coconut simulation |
| Brown mushroom | Common temporary spawn at existing reachable forest sites | 3 Food per pickup | About 1.76s work and 110s lifespan after appearing | Children or adults, existing Gathering XP and storage delivery | Small opportunistic bonus. Spawn, expiry, and child collection tests |
| Red mushroom | 18% of eligible spawn rolls, sharing the two-mushroom limit | 9 Food per pickup | Same work and lifespan as brown. Rain shortens the interval between spawn checks from 82s to 61.5s | Children or adults, existing Gathering XP and storage delivery | Rare bonus with distinct art, reaction, and delivery feedback. Save/load and exact payout tests |
| Carrots | Farming II, cleared spring, and restored garden | 6 Food | 28s growth plus planting, two tending cycles, and harvest work | Gathering and nearby Farm Building | Quick turnaround. Individual crop simulation |
| Corn | Same crop prerequisites | 9 Food | 42s growth plus crop work | Gathering and nearby Farm Building | Predictable middle option. Individual crop simulation |
| Potatoes | Same crop prerequisites | 12 Food | 61s growth plus crop work | Gathering and nearby Farm Building | Large, slower harvest. Individual crop simulation |
| Cabbage | Same crop prerequisites | 9 Food | 44s growth plus crop work, with no heavy-rain delay | Gathering and nearby Farm Building | Weather-tolerant option. Rain comparison |
| Tomatoes | Same crop prerequisites | 10 Food with timely tending, 8 otherwise | 35s growth plus crop work | Gathering and nearby Farm Building | Rewards checking a ready plot promptly. Individual crop simulation |
| Pond fishing | Farming III and valid shore access | 3 Food per typical successful load | 3.2s cast cycle, stock 14 with 50s recovery | Gathering and storage | Early fishing option. Location and skill comparisons |
| River fishing | Farming III and valid access | 4 Food per typical successful load | 3.52s cast cycle, stock 19 with 60s recovery | Gathering and storage | Intermediate fishing. Location comparison |
| Coastal fishing | Farming III and valid access. Some locations still require the repaired bridge or fishing experience | 5 Food per typical successful load | 4s cast cycle, stock 25 with 65s recovery | Gathering and Fishing Dock, with 25% shorter supported coastal cycles | Larger sustained catches. Dock and coast comparisons |
| Coastal crab | 12% of successful coastal catches | Adds 6 Food to a regular Medium load | Same cast and delivery, with the reward included in the pending haul | Gathering and coastal Fishing Dock | Occasional bonus. Deterministic catch and single delivery test |
| Deer and rabbit | Existing Hunting and Animal Pen progression | Existing yields | Existing finite wild populations and worker tasks | Existing huts and storage | Supplementary source. Hunting and breeding tests |

Farming III adds 1 to regular crop harvests. A nearby Farm Building adds 2 and reduces farm work time by 20%. Farmed berries retain their existing lower yield and automatic regrowth. Players can change the next crop on any of the six plots, and the panel shows time remaining until tending is due. Autonomous workers favor ripe crops when food is short and use reachable forage or fishing while plots grow. Routine foraging weighs travel from the worker, distance back to a delivery point, source yield, and palm work time. Children on a Gathering focus can choose a nearby mushroom. Adult or child manual pickup works with the same task and delivery flow. Coastal wildlife crabs remain visible on the beach. New crab meals come from coastal fishing, and legacy crabs already housed in a pen can still be released.

Fishing casts affect their own spot's stock and pressure. Each 26 seconds away reduces pressure by one attempt, and a new day clears it. Fishing Dock stations share the local stock at their dock. Fish and crab rewards are credited once, after delivery. Storage still expands via Food Storage and keeps waiting loads intact.

## Food security in play

The existing meal system consumes one Food per served meal. Before seasonal effects, a baby, child, adult, and elder use approximately 8.64, 12.48, 16.32, and 14.40 Food per day. Pregnancy and carrying a newborn retain their existing additional consumption. The forecast uses the same dry-season multiplier as meals. It shows days of reserve and recent net stock change from the last roughly half-day of simulation. Low and critical warnings can escalate to starvation, and use a cooldown for repeats. Villagers still run down their personal hunger and get the existing grace period before health declines.

The Medium two-founder simulation built the Research Hut, cleared the spring, and delivered its first crop harvest at 547 seconds (1.90 island days) with the current research prices. One adult foraged during early development and took on crop work once the garden was ready. The pantry held at least 60 Food. It reached monument restoration at 1,771 seconds and completed all technology at 2,193.25 seconds with 113 Food. The established five-villager simulation, with four workers directed to food and completed storage, farm, and dock infrastructure, delivered 265 Food and consumed 74 in one island day. The pantry grew from 60 to 251. These are scripted scenarios, and their worker allocation matters. The dedicated neglect scenario tests depleted reserves, and the Hard late-game budget test remains an estimate.

## Save and limits

Food stays in its original save field. Older depleted berry bushes become empty recovering bushes without printing another seed. Older static mushrooms migrate to the temporary system. Already reserved mushroom hauls remain deliverable, and unpicked mushrooms preserve their original expiry across save/load. Crop choices, existing plots, fish stocks, and unlocks are preserved. After migration, fishing pressure starts local and empty. No new meal currency, bait, trap, or combat system is required. Food storage limits and the ability to spend over-capacity legacy supplies remain in place.

The existing games informed the staged transition into fishing. Island Colony uses its own coast access and stock rules. [Last Day of Work’s fishing guide](https://ldw.zendesk.com/hc/en-us/articles/209712213-Fishing-How-do-I-teach-my-villagers-to-fish-in-Virtual-Villagers-A-New-Home)
