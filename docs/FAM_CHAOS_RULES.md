# Fam Chaos Rules

This audit covers the Windows build installed on 15–16 December 2026. The 18 entries in `DA_MainGameRule.FamSkillItemDataAssets` use IDs 1–9 and 11–19. The separate 0010 asset has no entry in that list. Reverse selection is a subsystem flag with no ID in this deck.

## The reported decrease

**恶魔谕令 / Demon's Decree (13)** installs `BCS_FamSkillAbility_FamDrinkReducesAlcohol` on Fam. The sign of the effective drink amount is reversed. A 9-point drink subtracts 9 from Fam, down to zero. It adds 9 to the player before player-specific effects. The rule has no target-proof parameter. The policy therefore prefers large amounts for Fam while it is active. **酒后水 / Water Chaser (3)** uses `GA_FamSkillEffect_Chaser` with `ModifyDrinkDraw` and adds a −3 water bottle. These are separate mechanics.

**阿斯塔龙舌兰 / Astaquila (6)** halves Fam’s current gauge on activation, truncating toward zero. That new value becomes the default proof of drink 120. For example, activation at 25 gives Fam 12 and adds a 12-point bottle. Drinking that unmodified bottle at 12 takes her to 24. The live gauge and shelf already include activation. The solver uses `astaquilaActivation` for pre-acceptance projections and never repeats the halving on a drink or snapshot refresh.

## Rule catalogue

“Observed” means the engine consumes an already realized public result from the game. Future random hands and shelves are not generated from the hidden deck. “Simulated” means the rule also changes predicted actions or outcomes within a deal.

| ID | Chinese / English | Effect | Bridge and solver |
|---:|---|---|---|
| 1 | 双倍 / Double | Proof, coin gains and spending ×2. Fam gauge progress ×2. | Observed proof and rate fields. Simulated coin changes. Gauge timing stays in game. |
| 2 | 三倍 / Triple | Proof, coin gains and spending ×3. Next turn triggers Fam's trick. | Same handling as Double. The game schedules the next offer. |
| 3 | 酒后水 / Water Chaser | Add water, drink 30, default −3. | Observed shelf. Simulated signed intake. |
| 4 | 地狱生命之水 / Hellspirytus | Add Hellspirytus, drink 40, default 9. | Observed shelf. |
| 5 | 炼狱七宗罪 / Inferno Seven | Double the appearance rate of house specials. | Observed draw modifier and shelf. |
| 6 | 阿斯塔龙舌兰 / Astaquila | Halve Fam on activation and add drink 120 with the new gauge as proof. | Projected at offer time. Observed gauge and proof after activation. |
| 7 | 混沌诡计 / Chaos Trick | Randomize the hand except Demon's Liver and Bad Buzz. | Observed post-change hand. |
| 8 | 殊死一搏 / Sudden Death | Only bottle candidates of proof 5 or higher. | Observed allowed values and shelf. |
| 9 | 脑雾 / Brain Fog | Add 20 to required intoxication for tricks. | Native effective rank and usability. Recompute thresholds after simulated plays. |
| 11 | 末日决战 / Armageddon | Limit candidates to water and Hellspirytus, defaults −3 and 9. | Observed shelf. |
| 12 | 限制 / Limit | Allow only one randomly chosen trick type this turn. | Native seals and usability. Keep locked slots blocked in combinations. No guess at the random type before selection. |
| 13 | 恶魔谕令 / Demon's Decree | Invert the proof contribution to Fam’s intoxication. | Simulated intake, policy, search and shelf advice. |
| 14 | 终杯宣告 / Last Call | Only max +10 or more wins. At max through max +9 reset Fam to max −6. | Simulated settlement, multi-glass totals, policy and win evaluation. |
| 15 | 宿醉 / Hangover | Turn a random card into Bad Buzz, increasing the player's intake. | Observed replacement. Simulated passive effect at its actual strength. |
| 16 | 障眼洗牌 / Blind Shuffle | Shuffle usable tricks face down. | Mask as FACE_DOWN and block targeted plays. The solver does not guess a blind card. |
| 17 | 梵的祝福 / Femme's Blessing | Lose 10 player capacity unless the player's drink total is strictly higher than Fam's. | Simulated comparison of both reported drink deltas once per cheers, including ties. |
| 18 | 禁止 / Prohibition | Disable random cards this turn. Reflected seal defaults are 1/3, or 1/4 for Check. | Observed seals. Locked cards remain blocked during search. |
| 19 | 诡计税 / Trick Tax | Pay for each trick. Base 100, subject to the live cost calculation. | Charge the final quote once per play. Recheck funds before follow-ups. |

## Snapshot contract

- `activeFamSkillIds` and `famModifiers` represent the deduplicated active set, including both members of a pair. `famParams` includes the live trick price, first-use constraint, threshold changes, draw information, coin factors, Cool Off override, overkill margin and reverse flag. `famRules` and `suggestedFamSkillIds` describe the offer only on `FAM_RULE`. Reroll advice evaluates both offered IDs, with one reroll and a coin reserve. Its danger ranking is a heuristic.
- Hot reload into an older session preserves the original `modifiers` array for its already-running Node reader, which rejects unknown strings. A fresh bridge session also includes the new IDs in `modifiers`. The watcher and Astra merge both representations without applying rules twice. Lua reload cannot replace TypeScript already loaded into another process.
- Native `PreviewAlcoholDelta` starts with `DrinkData.Alcohol` times `EffectToDrink.Multiplier`, truncates and clamps to [−99, 99], then applies drinker effects. `DefaultAlcohol` is not the current proof. The shelf getter `GetBlessedAlcohol` accounts for unapplied deck blessings. `glassAlcoholApplied` prevents multiplying already adjusted live values again. Only a public glass boost stays positional on closed glasses. Their underlying values form a sorted multiset. Opened glasses carry effective proof. Drink 120 is identified only when open. Oracle use remains opt-in.
- When `bIsReverseGlassSelect` is set, the player selects for Fam and Fam selects for the player. The selector keeps the turn order. The native glass retrieval checks for a non-null selector different from the drinker. Indices remain unchanged.
- Existing search ends at the deal boundary. The game supplies subsequent draws, rule changes and gauge progress. Coin payouts remain estimates when the snapshot supplies no stakes.

## Evidence and verification

The installed game’s `DA_MainGameRule`, individual `DA_FamSkillItem_*` references, ability defaults and `DA_LocalizeTextData_FamRule` keys `SYS_01RUL_nn_00/01` establish the IDs, bilingual names and text. The localized text was cross-checked against the game’s drink preview, selected-glass retrieval, Astaquila activation, coin calculation and per-drink status handling. The older `route_b_probe.log` enumerated only loaded objects and showed only ID 11. The bridge index also lists unused assets and abilities.

A single read-only live diagnostic recorded 18 deck entries, active 13 + 2, spend multiplier 3, reset distance 6, capacity loss 10 and the native restriction fields. A later live `BEFORE_START` snapshot had active 14 + 19, price 100 and a hidden pool of [1, 1, 5]. The watcher and Astra resolved the same modifiers. The audit did not force rule draws or change gameplay. The remaining combinations are covered by asset inspection and targeted simulation, not a live replay of every rule.

Run `npm test` for the full suite. The focused checks are in `test/fam.test.ts` and `test/bridge-hooks.test.ts`.
