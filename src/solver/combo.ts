import { availableCups, blessingFactor, effectiveCard } from '../rules/cards.ts'
import { drinkAmount, getCupValueDistribution } from '../rules/engine.ts'
import { allowed } from '../rules/settlement.ts'
import { drinkActor, famRoom, trickCost } from '../rules/fam.ts'
import type { GameState, Action } from '../rules/types.ts'

// Compare original capacities so a Cool Off cannot switch evaluation scales.
export function burstFight({ player, goddess, challengeActive }: GameState) {
  return goddess.maxDrunkenness >= 90 || (goddess.maxDrunkenness >= 60
    && (challengeActive === true || goddess.maxDrunkenness - player.maxDrunkenness - (player.maxDrunkennessLost ?? 0) >= 40))
}

// Keep the multiplier for a redirected drink instead of ending the match
// before Kiss can activate. The caller determines whether a fragment is needed.
export function reserveForKiss(state: GameState, action: Action) {
  return action.type === 'PLAY_CARD' && action.cardId === 'DEVIL_BLESSING'
    && state.player.maxDrunkenness - state.player.drunkenness > 4
    && state.hand.some(card => card.id === 'VOMIT_KISS')
}

/** Price only the public draws. A mean alone cannot certify a safe pair. */
export function rolloutPriority(state: GameState, action: Action) {
  return comboPriority(state, action, false)
}

export function showtimePriority(state: GameState, action: Action) {
  return comboPriority(state, action, true)
}

function comboPriority(state: GameState, action: Action, showtime: boolean) {
  if (action.type !== 'PLAY_CARD') return undefined
  const room = state.player.maxDrunkenness - state.player.drunkenness
  const foe = famRoom(state)
  const canChain = state.coins >= 2 * trickCost(state) && !state.famParams?.lockToFirstUsedSkillItemID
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
  if (drinkActor(state, 'PLAYER') === 'GODDESS') {
    if (action.cardId === 'DOUBLE_DRINK') {
      const last = cups.find(i => i !== a && i !== b)
      return last !== undefined && take(last) < room ? 1100 + hit(a) + hit(b) : -1000
    }
    if (action.cardId === 'BELL_OF_CONFUSION') return -1000
    if (action.cardId === 'DEVIL_BLESSING') return hit(a) > 0 ? 990 + hit(a) : -1000
  }
  const burst = !showtime && burstFight(state)
  const setup = showtime && room > 10 && cups.some(i => take(i) < room)
  switch (action.cardId) {
    case 'RESET_SHOT':
      if (cups.some(i => state.cups[i].knownValue !== null || (state.cups[i].multiplier ?? 1) > 1)
        || state.hand.some(c => ['DOUBLE_DRINK', 'DEVIL_BLESSING', 'INSPECT', 'BREAK_CUP'].includes(c.id))) return -1000
      return undefined
    case 'INSPECT':
      if (setup && foe > 18 && cups.every(i => hit(i) < 5)) return -1000
      return getCupValueDistribution(state, a).length > 1 ? 1080 : -1000
    case 'STIMULANT': {
      const heavy = cups.some(i => take(i) >= Math.min(9, room * 0.5))
      return (state.drinksThisRound ?? 1) >= 2 || heavy ? 1050 : -1
    }
    case 'DEVIL_BLESSING': {
      const rest = cups.filter(i => i !== a)
      const damage = hit(a)
      if (damage <= 0 || value(a) >= 99 || !rest.length) return -1000
      if (burst) {
        if (damage >= foe) return -1000
        const boost = effectiveCard(state, state.hand[action.handIndex])
        const boosted = Math.min(99, value(a) * blessingFactor(boost))
        if (value(a) < 5 && drinkAmount(state, 'GODDESS', a, boosted) < foe && room > 5) return -1000
        if (canChain && rest.length === 2 && rest.some(i => take(i) < room)
          && state.hand.some((c, handIndex) => c.id === 'BELL_OF_CONFUSION'
            && allowed(state, { type: 'PLAY_CARD', handIndex, cardId: c.id, targets: [] }))
          && getCupValueDistribution(state, a).length === 1) return 1300 + damage
      }
      if (setup) {
        if (damage >= foe + 10) return -1000
        const boost = effectiveCard(state, state.hand[action.handIndex])
        const factor = boost.params?.multiplier ?? 1 + (boost.level ?? 1)
        const bell = canChain && state.hand.some(c => c.id === 'BELL_OF_CONFUSION' && !c.locked && c.usable !== false)
        if (damage * factor + (bell ? Math.max(...rest.map(hit)) : 0) < foe + 10
          && state.hand.filter(c => c.id === action.cardId).length === 1) return -1000
        if (bell && rest.length === 2 && getCupValueDistribution(state, a).length === 1) return 1300 + damage
      }
      if (rest.length === 1) return take(rest[0]) < room ? 990 + damage : -1000
      const canFinish = canChain && rest.length === 2 && safePair(rest[0], rest[1])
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
      if (setup && damage < foe + 10 && damage < intake + 8) return -1000
      if (damage >= foe || damage >= Math.max(12, foe * 0.5, intake + 4)) return 1100 + damage
      return damage > intake + 3 ? 900 + damage : -1000
    }
    case 'BELL_OF_CONFUSION': {
      if (!cups.some(i => take(i) < room)) return -1000
      if (setup && cups.reduce((sum, i) => sum + hit(i), 0) < Math.min(18, foe + 10)) return -1000
      const level = effectiveCard(state, state.hand[action.handIndex]).level ?? 1
      return 800 + 15 * level + Math.min(99, cups.reduce((n,i) => n + hit(i), 0))
    }
    case 'HEAVEN_HELL': return value(a) > 4 ? 740 + value(a) : -1000
    case 'BREAK_CUP': return 680 + value(a)
  }
}
