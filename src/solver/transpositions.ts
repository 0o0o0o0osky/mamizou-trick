import { cardThresholds, isBuiltinCard } from '../rules/cards.ts'
import type { Action, GameState, Evaluation } from '../rules/types.ts'

/** Within a single solve, different reveal and blessing orders often converge.
 * Only share states for the standard game. Plugins may observe position, history
 * or object identity. Negative drinks also make ordering significant. */
export function transpositions(root: GameState) {
  if (root.hand.length < 3 || root.hand.some(c => !isBuiltinCard(c) || c.id === 'RESET_SHOT')
    || root.modifiers?.some(rule => rule !== cardThresholds &&
      (rule.id !== 'heaven-hell-control' || rule.modifyDrink || rule.afterAction || rule.allowsAction))
    || !Array.isArray(root.remainingPool) || root.remainingPool.some(v => v < 0)
    || root.cups.some(c => (c.knownValue ?? 0) < 0)
    || root.hand.some(c => c.id === 'HEAVEN_HELL')) return
  const values = new Map<string, Evaluation>()
  const ids = new Map<string, number>()
  const cardId = (card: GameState['hand'][number]) => {
    const key = JSON.stringify(card)
    if (!ids.has(key)) ids.set(key, ids.size)
    return ids.get(key)
  }
  const key = (s: GameState, depth: number) => {
    const cups = s.cups.filter(c => !c.consumed).map(c => c.knownValue ?? 'x' + (c.multiplier ?? 1)).sort()
    return [depth, s.turn, s.player.drunkenness, s.player.maxDrunkenness, s.goddess.drunkenness,
      s.cardPhaseEnded, s.bellChance, s.drinksThisRound, s.hand.map(cardId).sort().join(','),
      cups.join(','), JSON.stringify(s.remainingPool)].join('|')
  }
  const roots = new Map<string, Evaluation>()
  const target = (i: number) => root.cups[i].knownValue ?? 'x' + (root.cups[i].multiplier ?? 1)
  function rootKey(action: Action) {
    if (action.type === 'DRINK') return 'd:' + target(action.cupIndex)
    if (action.type === 'QUIT_TO_TITLE') return 'quit'
    return cardId(root.hand[action.handIndex]) + ':' + action.targets.map(target).join(',')
  }
  return { values, key, roots, rootKey }
}
