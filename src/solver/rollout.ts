import { COIN_CAP, drinkAmount, getCupValueDistribution } from '../rules/engine.ts'
import { reserveCooling } from './strategies.ts'
import { drinkActor } from '../rules/fam.ts'
import type { AchievementGoal, Action, GameState } from '../rules/types.ts'
import type { StrategyPlugin } from './strategies.ts'

/** A hidden cup is only certainly lethal if every public outcome knocks us out. */
export function hasSurvivableDrink(state: GameState, actions: readonly Action[]) {
  if (drinkActor(state, 'PLAYER') === 'GODDESS') return actions.some(a => a.type === 'DRINK')
  const room = state.player.maxDrunkenness - state.player.drunkenness
  return actions.some(a => a.type === 'DRINK' && getCupValueDistribution(state, a.cupIndex)
    .some(o => o.probability > 0 && drinkAmount(state, 'PLAYER', a.cupIndex, o.value) < room))
}

/** Cheap rollout policy. Choose before sampling any observation, including when
 * a hidden boosted cup has several possible uncapped values. */
export function rolloutChoice(
  state: GameState, actions: readonly Action[], strategy: StrategyPlugin, goal?: AchievementGoal,
): Action {
  const means = state.cups.map((cup, i) => cup.consumed ? 0 : getCupValueDistribution(state, i)
    .reduce((sum, o) => sum + o.value * o.probability, 0))
  const room = state.player.maxDrunkenness - state.player.drunkenness
  const intake = means.map((v, i) => drinkAmount(state, 'PLAYER', i, v))
  const emergency = actions.some(a => reserveCooling(a, strategy.id, goal)) && !hasSurvivableDrink(state, actions)
  function priority(action: Action): number {
    const override = strategy.rolloutPriority?.(state, action, goal)
    if (override !== undefined) return override
    if (action.type === 'QUIT_TO_TITLE') return state.coins >= COIN_CAP ? Infinity : 0
    if (action.type === 'DRINK') return drinkActor(state, 'PLAYER') === 'GODDESS'
      ? drinkAmount(state, 'GODDESS', action.cupIndex, means[action.cupIndex]) : room - intake[action.cupIndex]
    if (reserveCooling(action, strategy.id, goal)) return emergency ? 1 : -Infinity
    const [a, b] = action.targets
    switch (action.cardId) {
      case 'STIMULANT': return 550
      case 'INSPECT': return 500
      case 'DEVIL_BLESSING': return 300 + means[a]
      case 'BELL_OF_CONFUSION': return 180
      case 'BREAK_CUP': return means[a] >= room ? 120 + means[a] : -1
      case 'DOUBLE_DRINK': {
        const margin = room - intake[a] - intake[b]
        return margin > 0 ? 150 + margin : margin
      }
      default: return 100
    }
  }
  let best = actions[0], score = priority(best)
  for (let i = 1; i < actions.length; i++) {
    const next = priority(actions[i])
    if (next > score) { best = actions[i]; score = next }
  }
  return best
}
