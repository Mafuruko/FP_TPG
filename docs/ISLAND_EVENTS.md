# Island Events

Open **Island Journal → Island Events** to locate a shoreline find or review the last 30 records. Click a find to inspect it, select and send a villager, or drop a villager onto it. Sending a worker with Gathering or Research experience gives more specific crate clues. Minor events use the notification feed. Choices use Auron's existing dialogue panel and suspend the world while open.

## Timing and saves

The first random event requires Day 3 and full survival progression (Healing and either a first cure or the restored Garden). After a successful draw, the next check waits 2.5–3.9 in-game days. Otherwise the next check is 1.4–2 days away. Each eligible draw has a 78% chance to choose from the weighted pool. Each entry has a cooldown, and the last chosen entry is excluded on the next draw. Shoreline finds remain up to three days of active simulation. Random draws wait while a find, a food decision, or a storm is active.

The save keeps the scheduler seed, variant, generated survivor, cooldowns, timers, and journal. Existing saves initialize the scheduler with a one-day grace period. Pending finds and storm warnings keep their remaining time while the game is hidden or closed. Returning to a pending find gives the player a Locate button.

## Testing events

Type **cheat** while playing with the keyboard focus outside a text field. Dev Mode unlocks in that browser and opens **Actions → Island Events**. Select an event, crate variant, or raft survivor age and click **Trigger Event**. The test uses the current island and skips the day, cooldown, and tutorial requirements. Effects, choices, and journal records use the actual game systems.

**Roll Normally** makes the next check immediately using the regular prerequisites and odds. **Next event and odds** shows the countdown, blockers, and each currently eligible event's chance for that check. For example, a crate with weight 30 in an eligible pool with total weight 60 has a 39% chance per check. That is 78% × 30 ÷ 60.

## Event registry

All dates and cooldowns are in-game days. Weight is relative to the other eligible events. The entry names below correspond to the data in `src/island-events.js`.

| ID and event | Presentation | Earliest day / cooldown / weight | Effect and choices |
| --- | --- | --- | --- |
| `crates` · Mystery Crate | Beach object, Auron choice | 3 / 4 / 30 · Common | Inspect Carefully, Open Crate, or Leave It. One fixed variant from the table below. |
| `raft` · Stranded Survivor | Drifting raft, survivor sprite, Auron choice | 5 / 9 / 12 · Uncommon | Welcome, Help Them Onward, or Decide Later. Housing accounts for pregnancies. Baby acceptance requires a free, healthy caregiver. |
| `storm` · Approaching Thunderstorm | Warning, heavy rain and strikes | 6 / 8 / 9 · Rare | Move villagers to camp or a completed house. An exposed villager can be injured. Crop protection and a complete Food Storage building protect their respective supplies. |
| `debris` · Tide-Washed Timber | Beach object, Auron choice | 3 / 5 / 16 · Common | Salvage up to 14 Wood or leave it. |
| `discovery` · A Stone with Writing | Beach object, Auron choice | 5 / 7 / 10 · Uncommon | Requires a finished Research Hut. Study for 8 Tech Points or leave it. |
| `bees` · Visiting Pollinators | Notification | 3 / 5 / 13 · Uncommon | Ripen up to three berries per bush across up to four bushes with space. |
| `spoilage` · Damp Food Stores | Notification, Auron choice | 5 / 6 / 8 · Rare | Requires over 30 Food. Discard 12% of shared Food, capped at 12, or salvage half of that amount with a 32% risk that a handler becomes ill. |
| `insects` · Crop Insects | Notification | 5 / 6 / 7 · Rare | Requires a developed crop. Delays one growth stage for 22 simulation seconds unless Crop Protection is active. |
| `fever` · A Case of Island Fever | Notification, illness system | 6 / 8 / 6 · Rare | Requires at least three villagers and a healthy adult. Gives one adult ordinary treatable illness. |
| `surge` · A Spring Tide | Beach object, Auron choice | 7 / 8 / 8 · Rare | Salvage up to 20 Wood or leave it. |
| `foragers` · Night Foragers | Notification | 5 / 5 / 8 · Rare | Wild foragers eat three berries from a well-stocked wild bush. |
| `sunshine` · Behind the Clouds | Notification | 4 / 6 / 8 · Rare | Requires cloud or rain. Clears the weather and brings up to three growing plots five seconds closer to their next stage. |
| `showers` · A Welcome Shower | Notification | 4 / 6 / 8 · Rare | Requires clear weather and a growing crop. Begins a light shower and advances up to three growing plots by five seconds. |
| First Harvest Gathering | Notification and social reaction | Once, during an eligible draw check with a ripe crop | Up to four idle villagers show a happy reaction and regain eight Energy. |

Crates, rafts, timber, stone, lightning, and lightning impacts use the pixel art exported from `assets/Island_Events_Studio.html`. Temporary objects use accessible coastal sand and do not block the villager walk grid. Raft arrivals use normal character generation, aging, health, jobs, and genetics. The survivor pool is four adult entries, two child entries, one baby, and one elder. Rescued babies use the carried-newborn state and a guardian link. Elders start with a small amount of Research experience.

### Crate variants

| Variant | Relative weight | Result when opened |
| --- | ---: | --- |
| Preserved supplies | 3 | Up to 14 Food |
| Research instruments | 2 | 9 Tech Points |
| Weathered notes | 2 | 8 Tech Points, up to 5 Food, and potential illness |
| Rotten cargo | 1 | 16 health damage and no reward |
| Rare sealed cargo | 1 | Up to 19 Food and 15 Tech Points |
| Spider crate | 1 | 32 health damage and potential illness |

Health damage from opening a crate has a floor of 8 and never raises existing health. Illness uses the same recovery and treatment actions as other illnesses. Storage limits apply to all physical rewards. Clues depend on the investigator's skills. Leaving a crate grants no resources.

### Storm behavior

Players get 18 simulation seconds of warning, followed by 39 seconds of heavy rain. Up to two strikes can land, starting six seconds into the storm and separated by 14 seconds. Lightning hits exposed villagers for 12/22/35 health on Easy/Medium/Hard. Easy and Medium have a health floor of 14. Hard can kill a villager who is already in poor health. The same villager cannot be struck twice in one storm. Babies, held villagers, sheltered villagers, and villages with Storm Resilience are protected. A completed Food Storage protects the pantry, otherwise at most eight Food spoil, with a minimum reserve of 18. One developed crop can regress a stage. A quiet finish or reduced risk under protection is logged in the journal.

The live island uses depth-varied pixel rain and separate land splashes and water ripples. The studio uses a looping tile for its preview. The game's existing Lightning Flashes option also controls the world strike visuals.

## Feasibility and verification

| Existing system | Adaptation | Verification |
| --- | --- | --- |
| Simulation clock, save slots, story gates | Weighted scheduler, saved journal and pending decisions | Tutorial and cooldown tests, offline timer checks |
| Coast, tile walkability, object picking | Temporary reachable shoreline encounters | All six crate variants, reachable tiles, actual drop assignment, outcomes after reload |
| Villager generator, housing, caregivers | Persistent rescued villagers in all four life stages | Housing gate, acceptance/refusal, guardian links, repeat resolution after reload |
| Weather blends, housing, technology, crops, illness | Warning, shelter, strikes, weather fade and actual losses | Paused warning, offline protection, shelter, lethal Hard strike, weather cleanup |
| Shared inventory, farming, gathering, social animations | Minor economy events and one harvest gathering | Live Food and bush mutations, plus the existing full progression simulation |

Destructive building damage was left out because the game lacks a damaged-building and repair workflow. High tide leaves salvage and storms affect existing health, food, and crop states. Standalone rat combat, permanent age changes, and skill-rank gifts were omitted because they would add systems unrelated to the existing economy and progression.

The adaptation uses the food, research, weathered-cargo, and pest crate patterns described for the original game, with original dialogue and island-scale outcomes. Later series material also distinguishes automatic effects from decisions. [Original crate and encounter examples](https://www.ldwforums.com/attach/3010-VV1_Events.pdf#page=2) · [Last Day of Work's official guide](https://c2989772.cdn.cloudfiles.rackspacecloud.com/VirtualVillagers5_Official_LDW_Guide.pdf#page=43)
