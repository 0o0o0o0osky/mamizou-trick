import { availableCups, effectiveCard } from '../rules/cards.ts'
import { drinkAmount, getCupValueDistribution } from '../rules/engine.ts'
import { allowed } from '../rules/settlement.ts'
import type { GameState, Action } from '../rules/types.ts'

/** Price only the public draws. A mean alone cannot certify a safe pair. */
export function rolloutPriority(state: GameState, action: Action) {
  if (action.type !== 'PLAY_CARD') return undefined
  const room = state.player.maxDrunkenness - state.player.drunkenness
  const foe = state.goddess.maxDrunkenness - state.goddess.drunkenness
  const cups = availableCups(state)
  const value = (i: number) => {
    const cup = state.cups[i]
    if (cup.knownValue !== null) return cup.knownValue
    const pool = state.remainingPool
    if (Array.isArray(pool)) return pool.reduce((n, v) => n + Math.min(99, v * (cup.multiplier ?? 1)), 0) / pool.length
    return getCupValueDistribution(state, i).reduce((n, o) => n + o.value * o.probability, 0)
  }
  const hit = (i: number) => drinkAmount(state, 'GODDESS', i, value(i))
  const take = (i: number, v = value(i)) => drinkAmount(state, 'PLAYER', i, v)
  function safePair(i: number, j: number) {
    const pool = state.remainingPool
    const raw = Array.isArray(pool) ? pool : []
    const worst = (k: number, n: number) => state.cups[k].knownValue ??
      Math.min(99, n * (state.cups[k].multiplier ?? 1))
    const max = raw.length ? Math.max(...raw) : 99
    const x = take(i, worst(i, max))
    const y = take(j, worst(j, max))
    const survives = (first: number, second: number) =>
      first < room && Math.max(-state.player.drunkenness, first) + second < room
    if (survives(x, y)) return true
    if (raw.length !== 2 || state.cups[i].knownValue !== null || state.cups[j].knownValue !== null) return false
    const min = Math.min(...raw)
    return survives(x, take(j, worst(j, min))) && survives(take(i, worst(i, min)), y)
  }
  const [a, b] = action.targets
  switch (action.cardId) {
    case 'RESET_SHOT':
      if (cups.some(i => state.cups[i].knownValue !== null || (state.cups[i].multiplier ?? 1) > 1)
        || state.hand.some(c => ['DOUBLE_DRINK', 'DEVIL_BLESSING', 'INSPECT', 'BREAK_CUP'].includes(c.id))) return -1000
      return undefined
    case 'INSPECT': return getCupValueDistribution(state, a).length > 1 ? 1080 : -1000
    case 'STIMULANT': {
      const heavy = cups.some(i => take(i) >= Math.min(9, room * 0.5))
      return (state.drinksThisRound ?? 1) >= 2 || heavy ? 1050 : -1
    }
    case 'DEVIL_BLESSING': {
      const rest = cups.filter(i => i !== a)
      const damage = hit(a)
      if (damage <= 0 || value(a) >= 99 || !rest.length) return -1000
      if (rest.length === 1) return take(rest[0]) < room ? 990 + damage : -1000
      const canFinish = rest.length === 2 && safePair(rest[0], rest[1])
        && state.hand.some((c, handIndex) => c.id === 'DOUBLE_DRINK'
          && allowed(state, { type: 'PLAY_CARD', cardId: c.id, handIndex, targets: rest }))
      if (canFinish && damage < foe + 10 && (state.cups[a].knownValue !== null
        || getCupValueDistribution(state, a).length === 1)) return 1300 + damage
      return -1000
    }
    case 'DOUBLE_DRINK': {
      const last = cups.find(i => i !== a && i !== b)
      if (last === undefined || !safePair(a, b)) return -1000
      const damage = hit(last)
      const intake = take(a) + take(b)
      if (damage >= foe || damage >= Math.max(12, foe * 0.5, intake + 4)) return 1100 + damage
      return damage > intake + 3 ? 900 + damage : -1000
    }
    case 'BELL_OF_CONFUSION': {
      if (!cups.some(i => take(i) < room)) return -1000
      const level = effectiveCard(state, state.hand[action.handIndex]).level ?? 1
      return 800 + 15 * level + Math.min(99, cups.reduce((n,i) => n + hit(i), 0))
    }
    case 'HEAVEN_HELL': return value(a) > 4 ? 740 + value(a) : -1000
    case 'BREAK_CUP': return 680 + value(a)
  }
}
