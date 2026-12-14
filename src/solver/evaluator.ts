import type { AchievementGoal, Evaluation, GameState, StrategyMode } from '../rules/types.ts'
import { requireStrategy } from './strategies.ts'

export { bankValue, evaluatePosition } from './strategies.ts'

/** Standalone scoring uses the same registered strategy as search. */
export function evaluateState(
  state: GameState, mode: StrategyMode, goal: AchievementGoal = {},
): Evaluation {
  return requireStrategy(mode).evaluate(state, goal)
}
