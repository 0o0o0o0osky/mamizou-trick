# Ending benchmarks

## Ending 11 · Challenge 99

### What the installed game does

This audit used the Steam Windows build installed on 2026-12-16 (SHA-256 prefixes `AAE6CB98BA6A8CC1` for Shipping and `00C693216EA657FA` for the Windows container index).

Finish Search at the bar stool (interaction 13) and talk to Fam. The live log shows `CS_Serach_ConfirmFinishSearch` (the spelling in the game) running `BCS_ChobiCommand_WaitChoiceWithHelp`. Its nested `CS_Search_FamTalk_Normal` uses `WB_ChoiseSimple_C`. The latter script references `ChallengeMode`, `ChallengeCanAdvance5`, `ChallengeCanAdvance10` and `BCS_ChobiCommand_AdvanceChallengeRounds`. The title's Challenge button only enters the mode. The paid rows appear in the Search conversation alongside the normal next battle, exploration and mood options.

| Skip / cost | zh-CN | en-US | ja |
|---|---|---|---|
| 0 / 0 | 挑战下一轮 | Challenge the Next Round | 次のラウンドに挑む |
| 5 / 400 | 挑战5轮后的对局（400硬币） | Challenge 5 Rounds Ahead (400 coins) | 5ラウンド先に挑む (400コイン) |
| 10 / 800 | 挑战10轮后的对局（800硬币） | Challenge 10 Rounds Ahead (800 coins) | 10ラウンド先に挑む (800コイン) |

Captions come from `DA_LocalizeTextData_UI`, keys `SYS_DIALOGUE_99inHELL_CHOICE01` through `03`. The native conditions call `CanAdvanceChallengeRounds(5)` and `(10)`. They require Challenge, the configured price in coins and a destination no later than 99. The command looks up the cost and calls `TryAdvanceChallengeRounds(SkipCount, Cost)`, which checks the price, deducts coins and advances level wins. No early level requirement was found in the game. The live log already showed both paid choices before Lv.20.

**Round arithmetic.** The upcoming battle is `GetCurrentLevelWinCount() + 1`. Skipping five after win 54 plays round 60. Skipping ten after win 88 plays round 99, which still needs a win. In a live round-24 snapshot, level wins were 23, the generic round index was 19, and the save's Challenge battle field was zero. The bridge now exports the level-based round for Challenge.

**Fam's AlcoholMax.** The installed `GetCurrentFamAlcoholMax` reads the round row from `DA_GameLevel_05` and applies the Challenge difficulty multiplier of 1.5. For any round in a band below, add its distance from the first round to the base, multiply by 1.5 and round down. The live battles matched both round 24 (72) and round 25 (73). These numbers describe the starting gauge before temporary effects.

| Rounds | 1–8 | 9–17 | 18–26 | 27–35 | 36–44 | 45–53 | 54–62 | 63–71 | 72–80 | 81–89 | 90–98 | 99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| First base | 6 | 23 | 42 | 62 | 83 | 105 | 128 | 152 | 177 | 203 | 230 | 258 |
| First AlcoholMax | 9 | 34 | 63 | 93 | 124 | 157 | 192 | 228 | 265 | 304 | 345 | 387 |

### Bridge policy

**In active Challenge, buy only GREED05 among the seven frequency offers.** This leaves all permanent upgrades, DRUNKARD and story priorities intact. The skip selector requires Lv.20 or higher, effective capacity ≥64 and ownership of `SOULS_UNIQUE_GREED03`, `SOULS_UNIQUE_SLOTH03` and `SOULS_UNIQUE_DAREKA03`. With at least two spare LP, try ten at 980+ coins, then five at 580+. With zero or one spare LP, stay on the normal route before R54. From R54, require 400 coins left after payment. At the 999 cap that allows only a five-round jump at 800+.

Each paid row must be present, enabled and accepted by the native eligibility check. Otherwise the bridge chooses the ordinary next battle. Chobi handles payment and advancement. A queued Ending 11 alone cannot spend on a story save. The low-LP rule was evaluated with last-candle retreat enabled. A settled defeat at zero LP still ends a run.

### Challenge drink-frequency experiment

**Candidate D won all three starts and averaged 158.0 minutes to clear.** With the original skip gates, B was the only 3/3 arm and averaged 230.3 minutes. The single-soul filter alone did not improve clears over buying all seven. In this sample the combination of selective buying, late skips and a larger reserve mattered.

The last wins are in seed order 1001, 2001, 3001. Remaining numeric columns are means per start. Spend is cumulative, in coins. Standard requires two spare LP throughout. Late waives that gate from R54 and keeps 180 coins. Reserve uses the new low-LP rule above. All tests retain the level, capacity, core, price and destination checks.

| Tier V | Skip rule | R99 | Last win by seed | Skipped | Spent on V | Attempts | Retreats | Steps | Minutes |
|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| Baseline · All seven | Standard | 2/3 | 99, 93, 99 | 0.0 | 10033.3 | 331.3 | 231.3 | 7862.0 | 245.0 |
| A · GREED | Standard | 2/3 | 99, 91, 99 | 0.0 | 1516.7 | 310.7 | 211.3 | 6901.0 | 231.0 |
| B · GREED + SLOTH | Standard | 3/3 | 99, 99, 99 | 0.0 | 3066.7 | 308.7 | 206.7 | 6688.7 | 230.3 |
| C · GREED + SLOTH + PRIDE | Standard | 2/3 | 99, 99, 93 | 0.0 | 4350.0 | 293.0 | 193.0 | 6489.3 | 219.4 |
| None | Standard | 2/3 | 99, 99, 98 | 0.0 | 0.0 | 306.7 | 205.0 | 7035.0 | 228.9 |
| All seven | Late | 2/3 | 99, 97, 99 | 25.0 | 7016.7 | 218.3 | 142.0 | 4911.0 | 163.7 |
| GREED | Late | 2/3 | 93, 99, 99 | 35.0 | 850.0 | 161.0 | 94.3 | 3196.3 | 123.1 |
| GREED + SLOTH | Late | 2/3 | 99, 99, 93 | 35.0 | 1650.0 | 169.7 | 103.0 | 3403.3 | 128.9 |
| GREED + SLOTH + PRIDE | Late | 1/3 | 98, 86, 99 | 31.7 | 2516.7 | 166.0 | 98.7 | 3391.7 | 126.7 |
| **D · GREED** | **Reserve** | **3/3** | **99, 99, 99** | **25.0** | **950.0** | **209.7** | **132.7** | **4594.3** | **158.0** |
| GREED + SLOTH | Reserve | 2/3 | 93, 99, 99 | 21.7 | 2050.0 | 210.7 | 132.3 | 4310.7 | 159.1 |

D first skipped before rounds 61, 66 and 60 and bypassed 25, 20 and 30 battles respectively. Compared with B under Standard it took 99 fewer attempts, 74 fewer retreats and 2,094 fewer steps per clear. Three paired seeds were used to select the rule. They cannot establish a live win probability or a global optimum.

The 33 local run records are in `src/benchmark/challenge99-drinks.jsonl`. Replaying D with the final Lua selector reproduced all three records exactly. Running the local harness without flags selects D. The repository excludes the harness and records from public checkouts.

```powershell
node src/benchmark/challenge99.ts 1 1001 2001 3001 --policy=all,A,B,C,none
node src/benchmark/challenge99.ts 1 1001 2001 3001 --policy=all,A,B,C --late
node src/benchmark/challenge99.ts 1 1001 2001 3001 --policy=A,B --reserve
node --test src/benchmark/challenge99.test.ts
```

#### What a Tier V soul buys

The installed `DA_Soul_Common_*05` assets each reference the matching `SOULS_UNIQUE_*04`, cost 50 before modifiers, and set a 2.0 multiplier on one drink in `NextRoundEffect.SpecialDrinkRateBoosts`. The bridge checks the effective price and acquisition eligibility again at the prompt. The Dec 16 UE4SS log shows PRIDE, WRATH and ENVY accepted for 50 each in one Search at 20:21–20:22. This confirms that different series can coexist.

Acquisition appends to `PendingNextRoundSoulIDs`. Battle setup rebuilds the modifiers from that list, then empties it. They cover the next battle, including fresh deals and rerolls. The game multiplies entries by drink ID, starting at 1. Different IDs get independent boosts. Two entries for the same ID would give ×4, though duplicate offers in a single Search were not observed. Skipping ahead does not itself start a battle.

| Default pool | Drink ID → series → skill |
|---|---|
| Weak (base alcohol <4) | 50 PRIDE → Heaven & Hell, 60 SLOTH → Bell, 70 LUST → Kiss |
| Strong (base alcohol ≥4) | 80 WRATH → Break, 90 GREED → Blessing, 100 ENVY → Reset, 110 GLUTTONY → Stimulant |

The local `route_b_probe.log` records the IDs and `DA_MainGameRule` defaults. The installed draw routine groups eligible bottles by strength. With ordinary bottles available and no other modifiers, the ordinary pool weighs `max(60, 100 − 10n)` for n eligible special kinds. Each special weighs `50 × its multiplier`. Divide by the sum of **all** weights in that pool. Fam effects, temporary unlocks and exclusions can change the inputs. These are conditional odds for a draw of the given strength, before later transformations.

| All seven unlocked | Mammon per strong draw | Bell per weak draw |
|---|---:|---:|
| No boost | 50/260 = 19.23% | 50/220 = 22.73% |
| GREED | 100/310 = 32.26% | 50/220 = 22.73% |
| GREED + SLOTH | 100/310 = 32.26% | 100/270 = 37.04% |
| GREED + SLOTH + PRIDE | 100/310 = 32.26% | 100/320 = 31.25% |
| All seven simultaneously | 100/460 = 21.74% | 100/370 = 27.03% |

Thus SLOTH does not dilute Mammon. PRIDE competes with Bell. The last row illustrates the formula. The all-buy benchmark only buys what the bar offers.

#### Paired design and limitations

The local harness uses the same three opening seeds (1001, 2001, 3001), run 0, 0.5noSL, solver budget, XP, shelf values, prices for paid skips, reward proxy and 50-attempt limit as the historical comparison below. Each round has a separate offer stream. Each round, retry, deal and reroll uses the same random coordinates across arms. The drink selector uses two existing random numbers per cup so it never changes the seeded alcohol values. Only inspected prizes reveal their drink IDs to the solver.

- The ranked pool is fully unlocked for combat. The first 16 purchases still represent setup. After setup we assume the IV prerequisites are met and sample four distinct offers uniformly from seven frequencies and four other commons at each post-win Search. We buy affordable allowed frequencies and DRUNKARD (+6 temporary capacity) in priority order. MISER, REJECTION and BLESSED occupy slots but their purchases and effects are excluded for all arms. The offer distribution, setup schedule and available Search actions are assumptions.
- A skipped destination gets the paid effects. Retreat restores the opening snapshot including those effects. A settled loss consumes them even when a spare LP permits another attempt. No refill is assumed.
- The strength of each slot comes from the simulated shelf (≥4 for strong). A special awards its matching skill when the player drinks it. Ordinary bottles retain a 45% basic-card proxy. The simulated alcohol values, skill payouts, hand management and four Fam rules remain approximations. The old harness used a 45% chance of a uniform prize from **all ten** skills and never bought a frequency soul. Compare policies within the new table only.
- A clear requires winning R99. Steps are player decisions. Estimated minutes to stop equal `(40 × attempts + 15 × searches) / 60`. This omits extra shopping and loading time. A shorter failed campaign is not evidence of a faster clear.

### Historical paired runs without drink-frequency purchases

**No 99-round clears in the three paired 0.5noSL seeds.** All six campaigns passed rounds 10 and 30 and reached Lv.20. None qualified for a paid skip. Both arms ended on the same round for each seed and took the same number of decisions, giving **zero observed minutes saved**. The sample is too small to infer a live clear probability.

Counts are per three starts. The last win is the last battle actually won for seeds 1001, 2001 and 3001, in that order. Other columns are averages per start. All runs stopped at the attempt limit, so the elapsed times measure work until stopping. Time per successful clear is unknown.

| Scenario | Skip | R10 / R30 / R99 | Last win by seed | Skipped | Attempts | Settled | Steps | Retreats | Minutes to stop |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| 0.5noSL | Off | 3/3 · 3/3 · 0/3 | 70, 62, 63 | 0.0 | 327.0 | 68.0 | 4679.7 | 259.0 | 234.3 |
| 0.5noSL | Selective | 3/3 · 3/3 · 0/3 | 70, 62, 63 | 0.0 | 327.0 | 68.0 | 4679.7 | 259.0 | 234.3 |
| SL | Off | 3/3 · 3/3 · 0/3 | 65, 70, 54 | 0.0 | 283.7 | 63.0 | 4009.7 | 220.7 | 204.9 |
| SL | Selective | 3/3 · 3/3 · 0/3 | 62, 68, 68 | 15.0 | 248.3 | 54.3 | 3466.7 | 194.0 | 179.1 |
| 0.5noSL + refill | Off | 3/3 · 3/3 · 0/3 | 53, 54, 54 | 0.0 | 281.0 | 81.3 | 3305.3 | 199.7 | 200.8 |
| 0.5noSL + refill | Selective | 3/3 · 3/3 · 0/3 | 53, 54, 54 | 0.0 | 281.0 | 81.3 | 3305.3 | 199.7 | 200.8 |
| Lv.20 checkpoint | Off | — · — · 0/3 | 68, 54, 64 | 0.0 | 152.0 | 11.0 | 2393.0 | 141.0 | 103.6 |
| Lv.20 checkpoint | Selective | — · — · 0/3 | 54, 54, 54 | 10.0 | 50.0 | 3.0 | 744.7 | 47.0 | 33.6 |

Under SL the first skips came before rounds 51, 50 and 55. The runs skipped 10, 20 and 15 rounds respectively. They used 543 fewer decisions and took 25.7 fewer estimated minutes on average before stopping. The last win fell by three and two rounds on the first two seeds and improved by 14 on the third.

The refill sensitivity also produced no skips. Its final capacities were 57, 57 and 54. To isolate an eligible decision, the checkpoint starts at Search after win 54 with Lv.20, 69 capacity, three spare LP, all core upgrades, 999 coins and three seeded cards. Each paid run spent 800, then exhausted all 50 attempts at round 65 (Fam 231) with no further win. The shorter duration reflects an earlier stop. It provides no evidence of faster clears.

The local run records are in `src/benchmark/challenge99.jsonl`. The checkpoint and refill cases are sensitivity tests and are excluded from the main comparison.

Use the local harness, which the repository excludes from the public checkout. Each command runs one campaign per seed per arm and prints JSON rows.

```powershell
node src/benchmark/challenge99.ts 1 1001 2001 3001 --legacy
node src/benchmark/challenge99.ts 1 1001 2001 3001 --legacy --sl
node src/benchmark/challenge99.ts 1 1001 2001 3001 --legacy --refill
node src/benchmark/challenge99.ts 1 1001 2001 3001 --legacy --ready
```

**Method and limits**

- Both arms use the same seeded deals by round and retry, Astra's adaptive PUSH_WIN, depth 2, 8 rollouts and 96 nodes per action. The paid arm runs the actual Lua selector through Fengari. Each jump deducts the full price and advances the next battle without granting any XP, prizes, purchases or victory rewards for bypassed rounds.
- Both retreat policies back out of proven forced losses. The current 0.5noSL policy also backs out when the chosen action has any immediate death risk at zero spare LP. SL applies that risk check at every LP. A retreat restarts the same battle from opening resources with a new attempt seed. A settled loss spends one spare LP or ends the campaign at zero. Each round has a 50-attempt limit, including retreats. A clear requires winning round 99.
- Start with 300 coins, three random cards, zero spare LP and capacity 15. Model XP as the player's final nonnegative whole intoxication on settled battles. Use the hard XP column of `DT_PlayerLevelStatus` (Lv.20 at 1,934 XP), adding one spare LP at levels 3, 6 and 10. Capacity is 14 + level + 5 per capacity soul, less persistent losses. After each win assume a single 50-coin offer, alternating seven capacity souls and core upgrades until all 16 purchases are complete. Core ownership gates skips. Combat retains the existing ten-card ranked pool throughout.
- The card pool, 45% prize frequency, four simulated Fam rules, XP proxy, available offers and payouts are approximations. Use the simulator's round-10 bottle distribution thereafter to avoid extrapolating its early probability curves. Wins pay twice Fam's starting capacity, plus 30 on overkill, and losses cost 50. The refill sensitivity additionally buys one spare LP up to the level limit for 140 after wins if affordable, before buying souls. This is a hypothetical shop purchase from the earlier harness.
- Attempts include retreats. Steps count player decisions including cards and retreat commands. Time uses 40 seconds per attempt plus 15 per post-win Search, excluding loading, extra menu time and manual intervention. One five-round jump bypasses about 4m35s of first-attempt battles and searches, ten about 9m10s, **if subsequent retries are unchanged**. At 35–45 seconds per attempt those gross ranges are 4m10s–5m and 8m20s–10m. The paired comparisons above include retries.

## Historical benchmarks for 06 and the first ten wins of 11

Run each command with seeds 1001 and 2001. The default budget is depth 3 with 32 rollouts. The challenge policy extends that budget on critical or combo turns.

```powershell
node src/benchmark/endings.ts --endings 6 --campaigns 40 --seed 1001
node src/benchmark/endings.ts --endings 11 --campaigns 40 --seed 1001
```

The 06 control retains the original ten unlocked cards. The fresh route starts with the three basic skills at rank one, declines competing skill unlocks, and assumes ENVY I is offered at a bar after four drinks. It costs 50 coins. Both cases use the same 45% prize rate, three starting cards, three spare LP, 30 initial capacity and 12-win limit. Only a legal cooling play that exhausts raw capacity counts as a clear. The fresh route models the effect of controlling unlocks. The simulator does not measure actual offer frequency.

| Seed | Original full pool, plays / clears | Revised full pool, plays / clears | Fresh ENVY, plays / clears | Fresh ENVY resets |
|---|---|---|---|---|
| 1001 | 93 / 0 | 158 / 0 | 269 / 2 | 125 |
| 2001 | 91 / 0 | 135 / 0 | 285 / 1 | 123 |

Each column covers 40 campaigns per seed. Plays count Cool Off uses. All three capacity-zero triggers occurred in the fresh scenario. With all skills already unlocked, more cooling plays alone did not produce a clear.

The 11 comparison uses the previous noSL default and the new adaptive 0.5noSL default. The benchmark resumes each proven forced retreat on a fresh deal. It excludes retreats from settled matches. The 99-win column extrapolates from the observed rates at LP ≥ 2 and LP ≤ 1 with three initial LP and no refills. The sample at low LP was small, especially on seed 1001. These projections are sensitive to individual losses.

| Seed | Ten wins | Settled match wins | Wins at LP ≤ 1 | Forced retreats | Projected 99 wins |
|---|---|---|---|---|---|
| 1001 | 38/40 → 38/40 | 391/436 → 394/436 | 31/38 → 28/34 | 0 → 2 | 0.149% → 0.258% |
| 2001 | 38/40 → 39/40 | 393/459 → 396/458 | 78/88 → 80/86 | 0 → 1 | 0.061% → 1.505% |

## Earlier benchmark with seeds 1 and 101

Each arrow compares the original strategy with the revised strategy over 40 paired campaigns. One campaign represents 2.5 percentage points. Seed 1 was used for development and seed 101 for the held-out comparison. Match wins include every settled attempt, including intentional losses. The failure columns count campaigns by their final outcome. Row 11 measures ten wins under noSL.

## Reproduction

These commands require the local benchmark harness under `src/benchmark/`, which is excluded from the public checkout.

```powershell
node src/benchmark/endings.ts --campaigns 40 --seed 1
node src/benchmark/endings.ts --campaigns 40 --seed 101
node src/benchmark/cli.ts --campaigns 40 --seed 1
node src/benchmark/cli.ts --campaigns 40 --seed 101
```

The route simulator uses depth 3 and 32 rollouts. The ordinary CLI uses depth 4 and 96 rollouts. The same public game engine drives each pair. The route policy calls the Astra server solver with card thresholds and aimed Heaven/Hell. The solver sees only public pools, revealed glasses, public skills, rules and progress. The match loop keeps the hidden positions and rewards, with separate keyed draws for deals, skill chances, opponent actions, stair rolls and search. The original server and solver were preserved from the pre-build release for baseline replay.

## Conditions and limits

- These are battle simulations. Story choices, key pickup, room visits, available mirror events and painting interactions are assumed successful whenever eligible. The benchmark does not automate a live save.
- Story routes start at Level 3 with 54 vs 78 capacity, five random cards, three spare LP and 600 coins. Level 4 uses opponent capacity 85. Most routes allow six wins across the two levels. A defeat at zero LP ends the run. A defeat at one LP leaves another attempt. Normal post-win purchases can restore LP or add capacity.
- 01 targets the fatal defeat. 02 counts three winning margins of at least ten. 03 and 08 share the three Level 3 wins. 08 assumes both keys and rejects a fragment. 04 adds three nonfatal losses. 07 requires a room painting after a +10 win, a toilet painting after a subsequent nonfatal loss, then a bar painting after another win.
- 05 counts every started match with spare LP as eligible. Each qualifying loss at least ten over capacity gets one independent 50% stair roll. Runs stop at success, no spare LP, or the win limit. Its completion rate includes retries.
- 06 and 11 start at Round 1 with three random cards, 120 coins and capacity 30. 06 keeps permanent capacity losses, skips capacity purchases and allows up to 12 wins. Its event checks the raw rank penalty on a legal Cool Off before combat clamps capacity at one. Ten rank-one uses are necessary. The shared simulator grants random skills on 45% of drinks from a ten-card pool. Cool Off is rank one and other skills have rank four unlocked, subject to alcohol thresholds where defined.
- 09 and 10 run separately with the same battle prerequisites. A Kiss at one to four points of headroom must occur in a win. The run then needs all three Level 4 wins. Final DrinkIDs are 30 and 40 respectively.
- 11 uses PUSH_WIN. The 0.5noSL model resumes only a solver-confirmed forced retreat on at most one spare LP, restarting that match from its opening resources with a new keyed attempt. It excludes retreats from settled match rates and caps retries at 50. Actual automation pauses on retreat.
- For the 99-win projection, start at three spare LP and assume no future refills. Estimate a constant win probability above one LP and a separate probability for each policy at one or zero LP. For each remaining win, weight the previous win count at the same LP by the win probability and the current win count at one fewer LP by the loss probability. A fourth loss fails. The small late-LP samples make these extrapolations highly uncertain.

## Seed 1

| Ending | Completion | Match wins | Failed runs before | Failed runs after |
|---|---:|---:|---|---|
| 01 永劫沉沦 | 30.00% → 97.50% | 65.51% (207/316) → 17.22% (36/209) | run cleared alive ×28 | run cleared alive ×1 |
| 02 为你沉醉 | 30.00% → 32.50% | 68.18% (195/286) → 72.03% (188/261) | 0 LP defeat ×10, 2/3 rooms ×9, 1/3 rooms ×8, 0/3 rooms ×1 | 1/3 rooms ×8, 0 LP defeat ×9, 2/3 rooms ×8, 0/3 rooms ×2 |
| 03 重见繁星 | 90.00% → 95.00% | 64.97% (115/177) → 72.67% (117/161) | 0 LP defeat ×4 | 0 LP defeat ×2 |
| 04 极寒冰狱 | 57.50% → 60.00% | 34.89% (82/235) → 39.59% (97/245) | 0 LP defeat ×15, 1/3 ICE ×1, 2/3 ICE ×1 | 0 LP defeat ×13, 1/3 ICE ×1, 2/3 ICE ×1, 0/3 ICE ×1 |
| 05 甜心已死 | 45.00% → 67.50% | 12.61% (14/111) → 10.10% (10/99) | missed stair roll ×11, no +10 loss ×11 | missed stair roll ×10, no +10 loss ×3 |
| 06 自我亵渎 | 0.00% → 0.00% | 48.88% (153/313) → 51.52% (170/330) | 0 LP defeat ×40 | 0 LP defeat ×40 |
| 07 潘多拉魔盒 | 70.00% → 82.50% | 57.51% (134/233) → 67.82% (137/202) | 0 LP defeat ×9, 1/3 paintings ×2, 0/3 paintings ×1 | 1/3 paintings ×3, 0 LP defeat ×2, 0/3 paintings ×2 |
| 08 心生地狱 | 72.50% → 90.00% | 63.89% (115/180) → 67.06% (114/170) | unwanted fragment ×8, 0 LP defeat ×3 | 0 LP defeat ×4 |
| 09 女神重临 | 65.00% → 60.00% | 69.18% (211/305) → 77.74% (220/283) | 0 LP defeat ×10, no fragment ×4 | no fragment ×10, 0 LP defeat ×6 |
| 10 失乐园 | 65.00% → 60.00% | 69.18% (211/305) → 77.74% (220/283) | 0 LP defeat ×10, no fragment ×4 | no fragment ×10, 0 LP defeat ×6 |
| 11 为地狱干杯 | 97.50% → 100.00% | 90.43% (397/439) → 89.69% (400/446) | 0 LP defeat ×1 | — |

- 02 — 66 L3+ overkills → 74 L3+ overkills.
- 05 — eligible +10 losses 37/111 (33.33%), 50% stairs → eligible +10 losses 53/99 (53.54%), 50% stairs.
- 06 — 103 Cool Off plays → 115 Cool Off plays.
- 09 and 10 — 49 Kiss matches, 32 fragments → 42 Kiss matches, 28 fragments.

| Challenge | 10 wins | Match wins | Retreats | Wins at LP ≤ 1 | Projected 99 wins |
|---|---:|---:|---:|---:|---:|
| noSL | 97.50% → 100.00% | 90.43% (397/439) → 89.69% (400/446) | 0 | 28/33 → 42/44 | 0.30% → 11.29% |
| 0.5noSL | 100.00% → 100.00% | 90.91% (400/440) → 89.89% (400/445) | 2 → 1 | 30/33 → 41/42 | 1.39% → 41.00% |

## Seed 101

| Ending | Completion | Match wins | Failed runs before | Failed runs after |
|---|---:|---:|---|---|
| 01 永劫沉沦 | 35.00% → 97.50% | 65.45% (197/301) → 18.02% (40/222) | run cleared alive ×26 | run cleared alive ×1 |
| 02 为你沉醉 | 20.00% → 27.50% | 58.20% (181/311) → 72.44% (205/283) | 0/3 rooms ×6, 0 LP defeat ×15, 1/3 rooms ×4, 2/3 rooms ×7 | 1/3 rooms ×11, 2/3 rooms ×8, 0 LP defeat ×6, 0/3 rooms ×4 |
| 03 重见繁星 | 90.00% → 82.50% | 65.48% (110/168) → 68.75% (110/160) | 0 LP defeat ×4 | 0 LP defeat ×7 |
| 04 极寒冰狱 | 62.50% → 67.50% | 35.98% (86/239) → 39.36% (98/249) | 0 LP defeat ×15 | 0 LP defeat ×12, 1/3 ICE ×1 |
| 05 甜心已死 | 42.50% → 55.00% | 9.73% (11/113) → 12.28% (14/114) | no +10 loss ×15, missed stair roll ×8 | missed stair roll ×9, no +10 loss ×9 |
| 06 自我亵渎 | 0.00% → 0.00% | 47.54% (145/305) → 53.89% (187/347) | 0 LP defeat ×40 | 0 LP defeat ×40 |
| 07 潘多拉魔盒 | 57.50% → 75.00% | 52.08% (125/240) → 65.58% (141/215) | 0/3 paintings ×6, 0 LP defeat ×11 | 1/3 paintings ×3, 0 LP defeat ×3, 0/3 paintings ×4 |
| 08 心生地狱 | 65.00% → 77.50% | 64.91% (111/171) → 64.81% (105/162) | 0 LP defeat ×5, unwanted fragment ×9 | 0 LP defeat ×9 |
| 09 女神重临 | 65.00% → 47.50% | 66.11% (199/301) → 69.36% (206/297) | no fragment ×3, 0 LP defeat ×11 | 0 LP defeat ×12, no fragment ×9 |
| 10 失乐园 | 65.00% → 47.50% | 66.11% (199/301) → 69.36% (206/297) | no fragment ×3, 0 LP defeat ×11 | 0 LP defeat ×12, no fragment ×9 |
| 11 为地狱干杯 | 95.00% → 97.50% | 87.61% (396/452) → 87.61% (396/452) | 0 LP defeat ×2 | 0 LP defeat ×1 |

- 02 — 49 L3+ overkills → 66 L3+ overkills.
- 05 — eligible +10 losses 30/113 (26.55%), 50% stairs → eligible +10 losses 43/114 (37.72%), 50% stairs.
- 06 — 100 Cool Off plays → 102 Cool Off plays.
- 09 and 10 — 50 Kiss matches, 33 fragments → 46 Kiss matches, 23 fragments.

| Challenge | 10 wins | Match wins | Retreats | Wins at LP ≤ 1 | Projected 99 wins |
|---|---:|---:|---:|---:|---:|
| noSL | 95.00% → 97.50% | 87.61% (396/452) → 87.61% (396/452) | 0 | 75/82 → 56/63 | 0.61% → 0.15% |
| 0.5noSL | 95.00% → 97.50% | 87.61% (396/452) → 88.00% (396/450) | 0 → 2 | 75/82 → 56/60 | 0.61% → 2.40% |

## Regression checks

The standard CLI used 40 campaigns per seed, ten rounds and the default search budget. Clear and match win rates were unchanged in all six pairs.

| Seed | Mode | Clear | Match wins | Other observations |
|---|---|---:|---:|---|
| 1 | PUSH_WIN | 75.00% | 84.34% | 350 wins in 415 matches |
| 1 | SHOWTIME | 75.00% | 83.02% | 357 wins in 430 matches |
| 1 | FARM_COINS | 0% | 68.84% | All 40 banked, mean final coins 271.57 |
| 101 | PUSH_WIN | 82.50% | 86.05% | Mean final coins 167.70 |
| 101 | SHOWTIME | 77.50% | 85.34% | Reroll spend 23.75 → 24.13, mean final coins 171.35 |
| 101 | FARM_COINS | 0% | 69.06% | All 40 banked, mean final coins 275.18 |

The stricter fragment strategy won more individual matches but missed the fragment more often on both seeds. Ending 06 still had zero completions. Ending 03 also lost three held-out clears. With only 40 campaigns per seed, the estimates are sensitive to individual outcomes. Regression tests cover the reported 31/54 versus 47/78 board, the committed drink and fallback index, charged and free lethal rerolls, and the bridge's stale-choice behavior. The live bridge runs its own widget checks. These benchmark rates describe the solver simulation and do not measure live UI timing.
