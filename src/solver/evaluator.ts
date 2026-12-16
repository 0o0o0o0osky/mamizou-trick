import { availableCups, bellChance, drinkOffset, effectiveCard } from '../rules/cards.ts'
import { drinkAmount, getCupValueDistribution } from '../rules/engine.ts'
import { allowed } from '../rules/settlement.ts'
import { drinkActor, famRoom, trickCost } from '../rules/fam.ts'
import type { AchievementGoal, Evaluation, GameState, StrategyMode } from '../rules/types.ts'
import { requireStrategy } from './strategies.ts'

export { bankValue, evaluatePosition } from './strategies.ts'

/** Standalone scoring uses the same registered strategy as search. */
export function evaluateState(
  state: GameState, mode: StrategyMode, goal: AchievementGoal = {},
): Evaluation {
  return requireStrategy(mode).evaluate(state, goal)
}

/** Project the unfinished deal in degrees. A multiplier on the table has
 * value only if we can leave that glass for Fam. Never read a hidden index. */
export function burstUtility(state: GameState) {
  const room = state.player.maxDrunkenness - state.player.drunkenness
  const foe = famRoom(state)
  const cups = availableCups(state).map(i => {
    const value = getCupValueDistribution(state, i).reduce((n, o) => n + o.probability * o.value, 0)
    return { i, hit: drinkAmount(state, 'GODDESS', i, value), take: drinkAmount(state, 'PLAYER', i, value) }
  }).sort((a, b) => a.hit - b.hit)
  const player = state.turn === 'PLAYER'
  const [low, mid, high] = cups
  let reserve = 0, boosts = 0, pair = false, bell = state.bellChance ?? 0
  for (const [handIndex, c] of state.hand.entries()) {
    if (c.locked || state.coins < trickCost(state)) continue
    const usable = (targets: number[]) => player && !!high && allowed(state,
      { type: 'PLAY_CARD', handIndex, cardId: c.id, targets })
    switch (c.id) {
      case 'DEVIL_BLESSING': boosts++; break
      case 'DOUBLE_DRINK':
        if (high && usable([low.i, mid.i])) pair = true
        reserve += 2
        break
      case 'BELL_OF_CONFUSION':
        if (usable([])) bell = Math.max(bell, bellChance(effectiveCard(state, c)))
        reserve += 6
        break
      case 'INSPECT': reserve += 3; break
      case 'BREAK_CUP': reserve += 5; break
      case 'STIMULANT': reserve += 6; break
      case 'HEAVEN_HELL': reserve += 4; break
      case 'RESET_SHOT': reserve += 1; break
    }
  }
  reserve += boosts * (boosts > 1 ? 10 : 6)
  // Next deal's first player usually has to take an extra blind drink.
  let swing = player ? -3 : 3
  if (cups.length === 1) swing = player ? 3 - low.take : low.hit - 3
  if (cups.length === 2) swing = player ? mid.hit - low.take - 3
    : low.hit + bell * (mid.hit - 3) + (1 - bell) * (3 - mid.take)
  if (high && player) {
    const ordinary = 3 + mid.hit - (low.take + high.take)
    const forced = pair && low.take + mid.take < room ? high.hit - (low.take + mid.take) - 5 : ordinary
    const double = mid.hit + high.hit - low.take - 3
    swing = Math.max(ordinary, forced, ordinary + bell * (double - ordinary) - (state.bellChance ? 0 : 6))
  }
  if (drinkActor(state, 'PLAYER') === 'GODDESS' && cups.length) {
    const worst = Math.max(...cups.map(c => c.take))
    swing = player ? cups.at(-1)!.hit - (mid ? worst : 0) : -worst
  }
  const safety = Math.min(1, room / 12)
  const margin = room - foe + safety * Math.min(foe, reserve) + swing - Math.max(-9, drinkOffset(state.hand))
  return 0.99 / (1 + Math.exp(-margin / 20))
}
