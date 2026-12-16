# Ending route benchmark

## Dedicated routes for 06 and 11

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
