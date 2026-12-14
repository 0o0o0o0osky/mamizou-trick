# Architecture & Rule Engine Specification

## Design Philosophy
1. **Fair-Information Bot (No Cheating / No Hidden-State Peeking)**:
   - The UE4SS Lua bridge only exports **publicly observable** game state (what a human player can see on screen: cups on the table, revealed cup values via "查验"/inspection, current known multiset/distribution of drinks if shown, player & goddess drunkenness / max drunkenness, coins, candles/lives, hand cards, active rule modifiers, turn ownership, round/match number).
   - Unrevealed cups remain hidden (`knownValue: null`) and are modeled via belief state / Bayesian probability over remaining drinks.
2. **Pure Algorithmic Decision Engine (Zero Runtime LLM Dependency)**:
   - Runtime decisions are computed locally in TypeScript (Node.js v26 native TypeScript execution, no external npm dependencies required).
   - Supports four strategies.
     - `FARM_COINS` optimizes expected coins up to 999. With retreat enabled it can recommend stopping when continuing has lower value.
     - `PUSH_WIN`: Maximizes win probability (and over-drunk / 超醉 bonus when safe) to clear matches / 99-match Hell Showdown.
     - `SHOWTIME` favors overkill as the second campaign playstyle.
     - `ACHIEVEMENT`: Accepts pluggable goal weights (e.g., triggering Over-Drunk / 超醉 >= +10 over cap, using specific Shot Trick cards like 呕吐之吻).

## Game Mechanics to Model (Extensible Rule Registry)
Because exact UE5 field names and the full card catalog will be filled in incrementally as we inspect the game via UE4SS, `src/rules/` MUST be **data-driven and extensible**:
- **Core Showdown Loop**:
  - Table has `N` cups (typically 3 or more depending on round/rules). Each cup has an alcohol value (0..99, capped at 99).
  - Players take turns (or follow active rule modifiers) choosing a cup to drink, playing Shot Trick cards (`酒诡卡`), or returning to title when the retreat policy permits it. The UI and HTTP API default to `off`. The library keeps legacy farming behavior when no policy is specified.
  - Drinking increases actor's `drunkenness`. Reaching/exceeding `maxDrunkenness` causes a knockout/vomit loss for that round.
  - **Over-Drunk (`超醉`)**: Pushing the Goddess (`梵·醺儿`) to `drunkenness >= maxDrunkenness + 10` grants bonus coins.
  - **Meta-Progression / Survival**: Player has `candles` (lives/revives) and `coins` (cap `999`). Returning to title preserved the round and candles in testing. Current coins persisted in memory only. See [v24 verification](V24_VERIFICATION.md).
- **Starter Shot Trick Cards (Data-Driven Registry)**:
  - `INSPECT` (`查验`): Reveals the exact alcohol value of a target cup.
  - `DEVIL_BLESSING` (`恶魔的祝福` / 玛门君度): Multiplies a target cup's alcohol value by `2..5` (parameterized by card level, capped at `99`).
  - `DOUBLE_DRINK` (`双杯双饮`): Player drinks 2 chosen cups, forcing the Goddess to drink the remaining cup.
  - `BELL_OF_CONFUSION` (错乱之钟) takes no cup targets. The player drinks normally and Fam takes both remaining cups on success.
  - `COOL_OFF` (冷静, ID 3) lowers drunkenness and permanently cuts run capacity. `ICE_PICK` remains available to legacy plugins.
  - `STIMULANT` (兴奋剂, ID 7) adds passive `DEMON_LIVER` cards. `BAD_DRUNK` applies the opposite offset.
  - `VOMIT_KISS` (`呕吐之吻` / 色欲): Special trick card relevant to Goddess Fragment / achievement tracking.
  - Plus a generic extension hook so new cards and dynamic drunk-rule modifiers (`RuleModifier`) can be registered without rewriting the solver!

## Module Boundaries
- `src/rules/types.ts`: Core immutable state types (`GameState`, `CupState`, `CardInstance`, `RuleModifier`, `Action`, `StrategyMode`, `BridgeSnapshot`).
- `src/rules/cards.ts`: Extensible card registry & effect handlers.
- `src/rules/engine.ts`: Pure state transition functions (`getLegalActions`, `applyAction`, `getOutcomeProbabilities`, `isTerminal`, `evaluateTerminal`).
- `src/solver/evaluator.ts`: Heuristic evaluation for non-terminal states per `StrategyMode` (`FARM_COINS`, `PUSH_WIN`, `ACHIEVEMENT`).
- `src/solver/solver.ts`: Expectiminimax (with depth limit & belief-state chance nodes) + fast Monte Carlo rollout fallback, returning ranked actions with expected value, win probability, over-drunk probability, and human-readable reasoning.
- `src/bridge/stateWatcher.ts`: Reads `state.json` emitted by UE4SS Lua mod and normalizes it into `GameState`.
- `src/bridge/actionOutput.ts`: Formats solver recommendations for terminal HUD and writes `decision.json` for optional automation.
- `src/index.ts`: CLI entry point supporting `--mode farm|push|achievement`, `--state <path>`, and `--demo` (runs a built-in scenario without needing the game open).

## Node.js Native TypeScript Rules
- Node.js v26 runs `.ts` files natively with type-stripping (`node src/index.ts`, `node --test tests/*.test.ts`).
- **IMPORTANT**: Under Node's built-in type-stripping, do NOT use TypeScript `enum`, `namespace`, or parameter properties (`constructor(public x: number)`). Use `as const` union types and explicit class fields or plain interfaces/functions. Always include `.ts` extensions in relative imports (`import { ... } from './types.ts'`).
