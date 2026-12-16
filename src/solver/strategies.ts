import { burstUtility } from './evaluator.ts'
import { burstFight, rolloutPriority, showtimePriority } from './combo.ts'
import { createRegistry } from '../registry.ts'
import { drinkOffset, getCard, isDrinkStatus } from '../rules/cards.ts'
import { drinkAmount } from '../rules/engine.ts'
import { famRoom, trickCost } from '../rules/fam.ts'
import { canBankCoins, coinsForOutcome, evaluateTerminal } from '../rules/settlement.ts'
import type {
  AchievementGoal, Action, ActionEvaluation, Evaluation, GameState, StrategyMode,
} from '../rules/types.ts'

export type ActionScore = Omit<ActionEvaluation, 'reasoning'>

/** All hooks are pure. The solver maximizes expectedValue on player turns. */
export interface StrategyPlugin {
  readonly id: StrategyMode
  readonly name?: string
  /** Further restrict rule-legal actions. By default only quitting is excluded. */
  readonly allowsAction?: (state: GameState, action: Action) => boolean
  /** Score both settled terminals and nonterminal search frontiers. */
  readonly evaluate: (state: GameState, goal?: AchievementGoal, allowBank?: boolean) => Evaluation
  readonly formatReason?: (score: ActionScore, bestContinuationCoins?: number) => string
  /** Higher values rank first among equally scoring player recommendations. */
  readonly tieBreak?: (state: GameState, action: Action) => number
  /** Optional policy overrides for bounded Monte Carlo search. */
  readonly rolloutPriority?: (state: GameState, action: Action, goal?: AchievementGoal) => number | undefined
  readonly stopValue?: (state: GameState) => Evaluation | undefined
}

const registry = createRegistry<StrategyMode, StrategyPlugin>()

export function registerStrategy(strategy: StrategyPlugin): () => void {
  return registry.register(strategy.id, strategy)
}

export const getStrategy = registry.get
export const listStrategies = registry.list

export function requireStrategy(id: StrategyMode): StrategyPlugin {
  const strategy = getStrategy(id)
  if (!strategy) throw new RangeError('Unknown strategy: ' + id)
  return strategy
}

function campaignWinProb(margin: number) {
  return 1 / (1 + Math.exp(-margin / 12))
}

/** Use the original run capacity as the denominator. Cooling by less than the
 * permanent capacity cost must not look like an improvement in survival. */
export function evaluatePosition(state: GameState): Omit<Evaluation, 'expectedValue'> {
  const terminal = evaluateTerminal(state)
  const overDrunkProb = terminal === 'PLAYER_WIN_OVERDRUNK' ? 1 : 0
  const player = state.player
  // Estimate protection on the next two player turns, capped at a typical drink.
  const active = !terminal && state.hand.some(isDrinkStatus)
  const protection = active ? -Math.max(-7, Math.min(7, drinkOffset(state.hand)))
    - Math.max(-7, Math.min(7, drinkOffset(state.hand.filter(c => (c.turnsLeft ?? 2) > 1)))) : 0
  const playerRoom = Math.max(0, player.maxDrunkenness - player.drunkenness + protection)
    / (player.maxDrunkenness + (player.maxDrunkennessLost ?? 0))
  const goddessRoom = 1 - state.goddess.drunkenness / (famRoom(state) + state.goddess.drunkenness)
  const margin = player.maxDrunkenness - player.drunkenness + protection
    - famRoom(state)
  const winProb = !terminal ? state.round === undefined ? playerRoom / (playerRoom + goddessRoom)
    : campaignWinProb(margin)
    : Number(terminal === 'PLAYER_WIN' || terminal === 'PLAYER_WIN_OVERDRUNK')
  // Cap each payoff before taking expectations, especially near 999 coins.
  const expectedCoins = terminal
    ? state.terminal ? state.coins : coinsForOutcome(state, terminal)
    : (winProb - overDrunkProb) * coinsForOutcome(state, 'PLAYER_WIN')
      + overDrunkProb * coinsForOutcome(state, 'PLAYER_WIN_OVERDRUNK')
      + (1 - winProb) * coinsForOutcome(state, 'PLAYER_LOSS')
  return { winProb, overDrunkProb, expectedCoins }
}

export function bankValue(state: GameState): Evaluation {
  const coins = coinsForOutcome(state, 'QUIT_TO_TITLE')
  return { expectedValue: coins, expectedCoins: coins, winProb: 0, overDrunkProb: 0 }
}

export function formatReason(score: ActionScore, metric = 'EV ' + score.expectedValue.toFixed(2)): string {
  const { action, sampled, overDrunkProb } = score
  const label = action.type === 'DRINK' ? '饮用 / Drink ' + (action.cupIndex + 1)
    : action.type === 'QUIT_TO_TITLE' ? 'QUIT_TO_TITLE'
    : (getCard(action.cardId)?.description ?? action.cardId)
      + (action.targets.length ? ' [' + action.targets.map(i => i + 1).join(', ') + ']' : '')
  const bonus = overDrunkProb > 0 ? ' · 超醉 / over-drunk ' + (overDrunkProb * 100).toFixed(1) + '%' : ''
  return label + ' · ' + metric + bonus + (sampled ? ' (采样 / MC)' : '')
}

export function cooling(action: Action) {
  return action.type === 'PLAY_CARD' && (action.cardId === 'COOL_OFF' || action.cardId === 'ICE_PICK')
}

export function reserveCooling(action: Action, mode: StrategyMode, goal?: AchievementGoal) {
  if (action.type !== 'PLAY_CARD' || !cooling(action)) return false
  return mode === 'ACHIEVEMENT' ? !((goal?.cardWeights?.[action.cardId] ?? 0) > 0)
    : mode === 'PUSH_WIN' || mode === 'SHOWTIME' || mode === 'FARM_COINS'
}

// Discount utility only. Keep actual win probabilities and coin payouts intact.
function capacityFactor(state: GameState) {
  const penalty = (state.round ?? 1) >= 8 ? 0.045 : 0.25
  return 1 / (1 + penalty * (state.player.maxDrunkennessLost ?? 0))
}

function shouldOfferBank(state: GameState) {
  return canBankCoins(state) && bankingRisk(state)
}

function bankingRisk(state: GameState) {
  const room = state.player.maxDrunkenness - state.player.drunkenness
  if (state.coins >= 750) return true
  const pool = state.remainingPool
  const available = state.cups.filter(c => !c.consumed)
  const values = pool && 'possibilities' in pool ? pool.possibilities.flatMap(p => p.values) : pool
  const max = values?.length ? Math.max(...values) : Infinity
  const safest = Math.min(...state.cups.map((c,i) => c.consumed ? Infinity :
    drinkAmount(state, 'PLAYER', i, c.knownValue ?? max * (c.multiplier ?? 1))))
  if (state.round !== undefined && available.length && safest >= room) return true
  // A guaranteed nonlethal final drink hands the next deal to the Goddess.
  if (state.coins < 600 && safest < room && available.length === 1) return false
  if (room <= 0.5 * state.player.maxDrunkenness) {
    return safest >= room || state.coins >= 600 || (room - safest < 4 && evaluatePosition(state).winProb < 0.48)
  }
  if (state.coins < 600 && safest < room && (available.length === 3 || safest < room / 2)) return false
  const minimum = values?.length ? Math.min(...values) : -Infinity
  if (!available.length) return !state.cups.length && Number.isFinite(minimum) && minimum >= room / 2
  const threshold = room / 2
  return available.every(c => (c.knownValue ?? (Number.isFinite(minimum) ? minimum * (c.multiplier ?? 1) : -Infinity)) >= threshold)
}

function frontierEdge(state: GameState) {
  if (evaluateTerminal(state)) return 0
  const held = new Set<string>()
  let edge = 0
  for (const { id, locked } of state.hand) {
    if (locked || state.coins < trickCost(state)) continue
    if (!['ICE_PICK', 'BREAK_CUP', 'BELL_OF_CONFUSION', 'HEAVEN_HELL', 'INSPECT',
      'DOUBLE_DRINK', 'DEVIL_BLESSING', 'RESET_SHOT'].includes(id)) continue
    edge += held.has(id) ? 0.002 : 0.014
    held.add(id)
  }
  // The next deal preserves the actor. Avoid taking its first blind drink.
  const nextDeal = state.cups.length > 0 && state.cups.every(c => c.consumed)
  const initiative = nextDeal ? (state.turn === 'GODDESS' ? 0.03 : -0.03) : 0
  return Math.min(0.055, edge) + initiative
}


const coolingPriority = (_: GameState, action: Action) => cooling(action) ? -1000 : 0

registerStrategy({
  id: 'PUSH_WIN',
  rolloutPriority,
  tieBreak: coolingPriority,
  evaluate(state) {
    const metrics = evaluatePosition(state)
    if (!evaluateTerminal(state) && burstFight(state)) {
      return { ...metrics, expectedValue: capacityFactor(state) * burstUtility(state) }
    }
    const score = metrics.winProb + 0.01 * metrics.overDrunkProb + frontierEdge(state)
    return { ...metrics, expectedValue: capacityFactor(state) * (evaluateTerminal(state) ? score : Math.min(0.99, score)) }
  },
  formatReason: score => formatReason(score, '胜率 / win ' + (score.winProb * 100).toFixed(1) + '%'),
})

// A spare candle buys a fresh attempt with both gauges reset. Limit the
// credit to the loss penalty so taking a sure loss cannot beat banking.
function retryValue(state: GameState) {
  if (state.candles <= 1 || state.coins <= 0 || state.terminal === 'QUIT_TO_TITLE') return 0
  const { winCoins = 10, lossPenalty = 10 } = state.rewards ?? {}
  const fresh = campaignWinProb(state.player.maxDrunkenness - state.goddess.maxDrunkenness)
  return Math.max(0, Math.min(lossPenalty, fresh * winCoins - (1 - fresh) * lossPenalty))
}

registerStrategy({
  id: 'FARM_COINS',
  rolloutPriority,
  tieBreak: coolingPriority,
  // Keep manual banking legal, but don't force a quit at a cleared table.
  allowsAction: (state, action) => action.type !== 'QUIT_TO_TITLE'
    || state.cups.some(c => !c.consumed) || shouldOfferBank(state),
  evaluate(state, _goal, allowBank = true) {
    const metrics = evaluatePosition(state)
    // A settled manual quit must rank below even a zero-coin loss when safe.
    if (state.terminal === 'QUIT_TO_TITLE') {
      if (!bankingRisk(state)) return { ...metrics, expectedValue: -111 }
      if (state.round !== undefined && state.coins >= 750) return { ...metrics, expectedValue: 1100 }
    }
    const campaign = state.round !== undefined
    // Keep the existing bank threshold and candle penalty when a retry
    // has no upside. Only utility includes the value of another attempt.
    const future = campaign ? Math.min(85, Math.max(0, (600 - state.coins) / 3)) : 0
    const retry = future > 0 ? retryValue(state) : 0
    const risk = campaign && retry === 0 && evaluateTerminal(state) === 'PLAYER_LOSS' ? 100 : 0
    const continuation = future * metrics.winProb + retry * (1 - metrics.winProb)
    const expectedValue = metrics.expectedCoins + frontierEdge(state) * 100 - 10 * (1 - capacityFactor(state)) - risk + continuation
    if (allowBank && shouldOfferBank(state) && expectedValue <= state.coins) return bankValue(state)
    return { ...metrics, expectedValue }
  },
  stopValue: state => shouldOfferBank(state) ? bankValue(state) : undefined,
  formatReason(score, continuation) {
    if (score.action.type !== 'QUIT_TO_TITLE') {
      return formatReason(score, '期望硬币 / coins ' + score.expectedCoins.toFixed(2))
    }
    const comparison = continuation === undefined ? '' : ' · 继续期望 / continue EV ' + continuation.toFixed(2)
    return '保留硬币 / Bank ' + score.expectedCoins + ' coins' + comparison
  },
})

// A deal boundary ends the search, not the match. Price another shot at
// +10 only if we have room to take a setup drink. Keep these estimates
// out of the reported probabilities and the actual settlement.
function showtimeSetup(state: GameState, roomGoal: boolean) {
  const room = state.player.maxDrunkenness - state.player.drunkenness
  const remaining = state.goddess.maxDrunkenness - state.goddess.drunkenness
  const safety = Math.min(1, Math.max(0, (room - 5) / 14))
  const close = Math.max(0, 1 - remaining / 10)
  let blessings = 0, force = false, inspect = false
  for (const card of state.hand) {
    if (card.locked || state.coins < trickCost(state)) continue
    if (card.id === 'DEVIL_BLESSING') blessings++
    if (card.id === 'DOUBLE_DRINK' || card.id === 'BELL_OF_CONFUSION') force = true
    if (card.id === 'INSPECT') inspect = true
  }
  // Room visits have a short deadline. Take a shot now more readily
  // than in a full run, where saving a complete combo is worth more.
  const combo = (roomGoal ? 0.28 : 0.42) * Math.min(2, blessings) + (force ? 0.04 : 0)
    + (force && blessings ? (roomGoal ? 0.14 : 0.25) : 0) + (inspect ? 0.03 : 0)
  return safety * (0.05 + (roomGoal ? 0.4 : 0.7) * close + combo)
}

registerStrategy({
  id: 'SHOWTIME',
  name: '爽局核弹流 / Overkill Showtime',
  tieBreak: (_, action) => cooling(action) ? -1000 : action.type === 'PLAY_CARD' ? -1 : 0,
  evaluate(state, goal) {
    const metrics = evaluatePosition(state)
    const roomGoal = !!state.modifiers?.some(rule => rule.id === 'campaign-cheers')
    const terminal = evaluateTerminal(state)
    // Raw gauge snapshots can precede settlement. Retain the steady
    // valuation under pressure until the engine confirms the outcome.
    const pressure = state.player.drunkenness > ((state.round ?? 0) >= 7 ? 0.75 : 0.55) * state.player.maxDrunkenness
    const overWeight = !state.terminal && !roomGoal && pressure ? 0.01 : 2
    // A completed +10 is safe even if our own final drink used all
    // but one point. Charge risky lines for actual candle losses.
    const loss = !roomGoal && terminal === 'PLAYER_LOSS' ? 2 : 0
    const waiting = goal?.playBeforeWin
    const premature = terminal && waiting && !state.cardUses?.[waiting] && state.hand.some(c => c.id === waiting)
    const score = !terminal ? metrics.winProb + showtimeSetup(state, roomGoal) + frontierEdge(state)
      : premature ? 0.5 * metrics.winProb - loss
      : metrics.winProb + overWeight * metrics.overDrunkProb - loss
    return { ...metrics, expectedValue: capacityFactor(state) * score }
  },
  rolloutPriority: showtimePriority,
  formatReason: score => formatReason(
    score,
    '爽局胜率 ' + (score.winProb * 100).toFixed(1) + '%',
  ),
})

export { adviseDrinkDeckChoice, adviseFamRuleChoice, type DrinkDeckAdvice } from './choices.ts'

registerStrategy({
  id: 'ACHIEVEMENT',
  evaluate(state, goal = {}) {
    const metrics = evaluatePosition(state)
    let expectedValue = (goal.winWeight ?? 1) * metrics.winProb
      + (goal.overDrunkWeight ?? 1) * metrics.overDrunkProb + (goal.score?.(state) ?? 0)
    for (const [id, weight] of Object.entries(goal.cardWeights ?? {})) {
      expectedValue += (weight ?? 0) * (state.cardUses?.[id] ?? 0)
    }
    return { ...metrics, expectedValue }
  },
  rolloutPriority(_, action, goal) {
    const weight = action.type === 'PLAY_CARD' && goal?.cardWeights?.[action.cardId]
    return weight ? weight * 1000 : undefined
  },
  formatReason: score => formatReason(score, '成就分 / goal ' + score.expectedValue.toFixed(2)),
})
