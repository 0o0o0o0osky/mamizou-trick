import {
  applyAction, createGoddessPolicy, getLegalActions,
  getOutcomeProbabilities, isTerminal,
} from '../rules/engine.ts'
import type { GoddessPolicy } from '../rules/engine.ts'
import type {
  AchievementGoal, Action, DrinkAction, Evaluation, GameState,
  SolverResult, StrategyMode, RetreatPolicy,
} from '../rules/types.ts'
import { transpositions } from './transpositions.ts'
import { trickCost } from '../rules/fam.ts'
import { rolloutPriority, showtimePriority } from './combo.ts'
import { withRetreat } from './retreat.ts'
import { formatReason, requireStrategy, reserveCooling } from './strategies.ts'
import { hasSurvivableDrink, rolloutChoice } from './rollout.ts'

export interface SolverOptions {
  readonly mode?: StrategyMode
  readonly retreatPolicy?: RetreatPolicy
  readonly goal?: AchievementGoal
  /** Count cards as actions. A reveal and a forced drink are chance steps, not turns. */
  readonly maxDepth?: number
  readonly opponentPolicy?: GoddessPolicy | 'MINIMAX'
  readonly maxBranches?: number
  readonly maxNodesPerAction?: number
  readonly rollouts?: number
  /** Opt in to a bounded extension of the supplied depth and sample counts. */
  readonly adaptive?: boolean
  readonly seed?: number
}

const comboPieces = new Set(['INSPECT', 'DEVIL_BLESSING', 'DOUBLE_DRINK', 'BELL_OF_CONFUSION'])

function searchLimits(state: GameState, { maxDepth = 5, rollouts = 256, adaptive,
  maxBranches = 48, maxNodesPerAction = 3000 }: SolverOptions) {
  for (const limit of [maxDepth, maxBranches, maxNodesPerAction, rollouts]) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Search limits must be positive integers')
  }
  if (adaptive === true && state.turn === 'PLAYER' && !state.cardPhaseEnded) {
    const critical = state.player.maxDrunkenness - state.player.drunkenness <= 10
    const cost = trickCost(state)
    const pieces = Math.min(cost ? Math.floor(state.coins / cost) : Infinity,
      state.hand.filter(c => !c.locked && c.usable !== false && comboPieces.has(c.id)).length)
    if (critical || pieces >= 2) {
      // Inspect, up to three boosts, Bell and both actors' drinks. Keep
      // branch/node limits intact and use fixed counts for seeded replays.
      if (maxDepth < 7) maxDepth = Math.min(7, maxDepth + 2)
      if (rollouts < 384) rollouts = Math.min(384, rollouts + Math.ceil(rollouts / 2))
    }
  }
  return { maxDepth, rollouts, maxBranches, maxNodesPerAction }
}

const baseline = createGoddessPolicy()
const cautious = createGoddessPolicy(0)
const zero: Evaluation = { expectedValue: 0, winProb: 0, overDrunkProb: 0, expectedCoins: 0 }

/** Online weighted means keep identical payoffs exact, including ties at the cap. */
function average() {
  let total = 0
  let mean = zero
  return (value: Evaluation, weight = 1): Evaluation => {
    total += weight
    const share = weight / total
    mean = {
      expectedValue: mean.expectedValue + (value.expectedValue - mean.expectedValue) * share,
      winProb: mean.winProb + (value.winProb - mean.winProb) * share,
      overDrunkProb: mean.overDrunkProb + (value.overDrunkProb - mean.overDrunkProb) * share,
      expectedCoins: mean.expectedCoins + (value.expectedCoins - mean.expectedCoins) * share,
    }
    return mean
  }
}

function policyWeights(policy: GoddessPolicy, state: GameState, actions: readonly Action[]) {
  // Only drink actions are legal on a Goddess turn.
  const weights = policy(state, actions as readonly DrinkAction[])
  const total = weights.reduce((sum, w) => sum + w, 0)
  if (weights.length !== actions.length || weights.some(w => w < 0) || !(total > 0 && Number.isFinite(total))) {
    throw new RangeError('Invalid Goddess policy weights')
  }
  return weights.map(w => w / total)
}

function randomSource(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0
    return x / 4294967296
  }
}

function drawIndex(probabilities: readonly number[], random: () => number): number {
  let p = random()
  for (let i = 0; i < probabilities.length; i++) {
    p -= probabilities[i]
    if (p < 0) return i
  }
  return probabilities.length - 1
}

export function solve(state: GameState, options: SolverOptions = {}): SolverResult {
  const { mode = 'PUSH_WIN', goal, opponentPolicy = baseline, seed = 1 } = options
  const { maxDepth, rollouts, maxBranches, maxNodesPerAction } = searchLimits(state, options)
  const policy = options.retreatPolicy
  if (policy !== undefined && !['off', 'last_candle', 'always'].includes(policy)) throw RangeError('Invalid retreatPolicy')
  const allowBank = policy !== 'off'
  const strategy = requireStrategy(mode)
  const legalMoves = (s: GameState) => {
    const moves = getLegalActions(s, mode)
    return allowBank ? moves : moves.filter(a => a.type !== 'QUIT_TO_TITLE')
  }
  const reserved = (action: Action) => reserveCooling(action, mode, goal)
  const evaluate = (s: GameState) => strategy.evaluate(s, goal, allowBank)
  function frontier(s: GameState, last: Action) {
    // A one-step search sees the lower gauge before the mandatory drink.
    // Credit an emergency save only when it actually opens a surviving draw.
    if (reserved(last) && !isTerminal(s) && !hasSurvivableDrink(s, getLegalActions(s, mode))) {
      return evaluate({ ...s, player: { ...s.player, drunkenness: s.player.maxDrunkenness } })
    }
    return evaluate(s)
  }
  const actions = legalMoves(state)
  if (!actions.length) return { bestAction: null, rankedActions: [] }

  // Bound each root action independently. An incomplete search is discarded
  // in full, never renormalized over just the first few chance branches.
  const cache = opponentPolicy === baseline && (
    mode === 'PUSH_WIN' && strategy.rolloutPriority === rolloutPriority ||
    mode === 'SHOWTIME' && strategy.rolloutPriority === showtimePriority
  ) ? transpositions(state) : undefined
  let nodesLeft: number
  function chance(s: GameState, action: Action, depth: number): Evaluation | undefined {
    const add = average()
    let mean: Evaluation | undefined
    let branches = 0
    for (const outcome of getOutcomeProbabilities(s, action)) {
      if (++branches > maxBranches || --nodesLeft < 0) return undefined
      const value = depth === 1 ? frontier(outcome.state, action) : decision(outcome.state, depth - 1)
      if (!value) return undefined
      mean = add(value, outcome.probability)
    }
    return mean
  }

  function decision(s: GameState, depth: number): Evaluation | undefined {
    if (isTerminal(s)) return evaluate(s)
    if (!cache) return expand(s, depth)
    const key = cache.key(s, depth)
    const hit = cache.values.get(key)
    if (hit) return hit
    const value = expand(s, depth)
    if (value && cache.values.size < maxNodesPerAction) cache.values.set(key, value)
    return value
  }

  function expand(s: GameState, depth: number): Evaluation | undefined {
    let legal = legalMoves(s)
    // Search alternatives first, including defensive cards. Spending capacity
    // is a last resort even when an overkill combo would otherwise score more.
    const rescues = legal.filter(reserved)
    if (rescues.length) legal = legal.filter(a => !reserved(a))
    if (!legal.length && !rescues.length) return evaluate(s)
    if (legal.length > maxBranches) return undefined
    const maximize = s.turn === 'PLAYER'
    const weights = !maximize && opponentPolicy !== 'MINIMAX' ? policyWeights(opponentPolicy, s, legal) : null
    const add = average()
    let best: Evaluation | undefined
    for (const [i, action] of legal.entries()) {
      if (weights?.[i] === 0) continue
      const value = chance(s, action, depth)
      if (!value) return undefined
      if (weights) best = add(value, weights[i])
      else if (!best || (maximize ? value.expectedValue > best.expectedValue : value.expectedValue < best.expectedValue)) {
        best = value
      }
    }
    if (rescues.length && !best?.winProb && !hasSurvivableDrink(s, legal)) {
      for (const action of rescues) {
        const value = chance(s, action, depth)
        if (!value) return undefined
        if (!best || (value.winProb > 0 && value.expectedValue > best.expectedValue)) best = value
      }
    }
    return best
  }

  function simulate(first: Action): Evaluation {
    // Common random numbers keep equivalent root choices comparable.
    const random = randomSource(seed)
    const addTrial = average()
    const addStop = average()
    let mean = zero
    let stopAfterFirst = zero
    for (let trial = 0; trial < rollouts; trial++) {
      let s = state
      let action = first
      let bank: Evaluation | undefined
      for (let depth = 0; depth < maxDepth; depth++) {
        s = applyAction(s, action,
          outcomes => outcomes[drawIndex(outcomes.map(o => o.probability), random)].value,
          probabilities => drawIndex(probabilities, random))
        if (allowBank && depth === 0) bank = strategy.stopValue?.(s)
        if (isTerminal(s) || depth + 1 === maxDepth) break
        const legal = legalMoves(s)
        if (!legal.length) break
        if (s.turn === 'PLAYER') action = rolloutChoice(s, legal, strategy, goal)
        else {
          const weights = policyWeights(opponentPolicy === 'MINIMAX' ? cautious : opponentPolicy, s, legal)
          action = legal[drawIndex(weights, random)]
        }
      }
      const value = frontier(s, action)
      mean = addTrial(value)
      if (strategy.stopValue) stopAfterFirst = addStop(bank ?? value)
    }
    // Compare complete policies, never pick a winner using each trial's future draws.
    if (allowBank && strategy.stopValue && stopAfterFirst.expectedValue > mean.expectedValue) return stopAfterFirst
    return mean
  }

  const scores = actions.map(action => {
    // Only reuse complete evaluations across equivalent root choices.
    // Partial searches must not subsidize later actions' node budgets.
    const key = cache?.rootKey(action)
    const hit = key && cache?.roots.get(key)
    if (hit) return { action, ...hit, sampled: false }
    cache?.values.clear()
    nodesLeft = maxNodesPerAction
    const exact = chance(state, action, maxDepth)
    if (key && exact) cache?.roots.set(key, exact)
    const value = exact ?? simulate(action)
    return { action, ...value, sampled: !exact }
  })
  const player = state.turn === 'PLAYER'
  // Retain legal cooling actions for the UI, but put them below every
  // alternative whenever a non-lethal route exists. Applies to MC scores too.
  if (actions.some(reserved)) {
    const avoid = hasSurvivableDrink(state, actions) ||
      scores.some(s => !reserved(s.action) && s.winProb > 0)
    const floor = Math.min(...scores.map(s => s.expectedValue))
    for (const score of scores) {
      if (reserved(score.action) && (avoid || !score.winProb)) score.expectedValue = floor - 1
    }
  }
  const weights = !player && opponentPolicy !== 'MINIMAX' ? policyWeights(opponentPolicy, state, actions) : null
  scores.sort((a, b) => {
    if (weights) {
      const difference = weights[actions.indexOf(b.action)] - weights[actions.indexOf(a.action)]
      if (difference) return difference
    }
    const difference = (player ? 1 : -1) * (b.expectedValue - a.expectedValue)
    if (Math.abs(difference) >= 1e-10) return difference
    if (player && strategy.tieBreak) return strategy.tieBreak(state, b.action) - strategy.tieBreak(state, a.action)
    return 0
  })
  const continuation = scores.find(s => s.action.type !== 'QUIT_TO_TITLE')?.expectedCoins
  const rankedActions = scores.map(score => ({
    ...score, reasoning: strategy.formatReason?.(score, continuation) ?? formatReason(score),
  }))
  return withRetreat(state, mode, policy, rankedActions, maxDepth, maxNodesPerAction)
}
