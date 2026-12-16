import { availableCups, drinkOffset, effectiveCard, getCard, isDrinkStatus } from './cards.ts'
import type { Effect } from './cards.ts'
import { allowed, coinsForOutcome, evaluateTerminal, isTerminal, settleFamGauge } from './settlement.ts'
import { bonusFactor, clampProof, drinkActor, famRoom, hasRule, trickCost } from './fam.ts'
import { requireStrategy } from '../solver/strategies.ts'
import type {
  Action, Actor, DrinkAction, GameState, PoolPossibility, StrategyMode,
} from './types.ts'

export { canBankCoins, COIN_CAP, coinsForOutcome, evaluateTerminal, isTerminal } from './settlement.ts'

export function getLegalActions(state: GameState, mode: StrategyMode = 'PUSH_WIN'): readonly Action[] {
  const strategy = requireStrategy(mode)
  if (isTerminal(state)) return []
  const actions: Action[] = availableCups(state).map(cupIndex => ({ type: 'DRINK', cupIndex }))
  if (state.turn === 'PLAYER') {
    actions.unshift({ type: 'QUIT_TO_TITLE' })
    if (!state.cardPhaseEnded) state.hand.forEach((card, handIndex) => {
      for (const targets of getCard(card.id)?.targets(state, card) ?? []) {
        actions.push({ type: 'PLAY_CARD', cardId: card.id, handIndex, targets })
      }
    })
  }
  return actions.filter(action => allowed(state, action)
    && (strategy.allowsAction?.(state, action) ?? action.type !== 'QUIT_TO_TITLE'))
}

export interface CupOutcome {
  readonly value: number
  readonly probability: number
}

// With no published multiset, use an independent uniform prior, never hidden data.
const unknownPool = Array.from({ length: 100 }, (_, i) => i)

function possibilities(state: GameState): readonly PoolPossibility[] {
  const pool = state.remainingPool ?? unknownPool
  return 'possibilities' in pool ? pool.possibilities : [{ values: pool, probability: 1 }]
}

function effective(raw: number, multiplier = 1): number {
  return clampProof(raw * multiplier)
}

export function getCupValueDistribution(state: GameState, cupIndex: number): readonly CupOutcome[] {
  const cup = state.cups[cupIndex]
  if (!cup || cup.consumed) throw new RangeError('Cup is unavailable')
  if (cup.knownValue !== null) return [{ value: cup.knownValue, probability: 1 }]
  const weights = new Map<number, number>()
  for (const { values, probability } of possibilities(state)) {
    if (!values.length) throw new RangeError('Hidden cup with an empty remainingPool')
    for (const raw of values) {
      const value = effective(raw, cup.multiplier)
      weights.set(value, (weights.get(value) ?? 0) + probability / values.length)
    }
  }
  return Array.from(weights, ([value, probability]) => ({ value, probability }))
}

/** Remove one draw without replacement. A blind discard averages over all raw
 * draws, just as a capped reveal averages over every draw consistent with 99. */
function posterior(state: GameState, index: number, observation?: CupOutcome): GameState['remainingPool'] {
  if (state.remainingPool === null) return null
  const next = new Map<string, PoolPossibility>()
  for (const { values, probability } of possibilities(state)) {
    if (!values.length) throw new RangeError('Hidden cup with an empty remainingPool')
    values.forEach((raw, i) => {
      if (observation && effective(raw, state.cups[index].multiplier) !== observation.value) return
      const remaining = values.toSpliced(i, 1).sort((a, b) => a - b)
      const key = remaining.join(',')
      const weight = probability / values.length / (observation?.probability ?? 1)
      next.set(key, { values: remaining, probability: (next.get(key)?.probability ?? 0) + weight })
    })
  }
  const pools = [...next.values()]
  return pools.length === 1 ? pools[0].values : { possibilities: pools }
}

function reveal(state: GameState, index: number, observation: CupOutcome): GameState {
  if (state.cups[index].knownValue !== null) return state
  return {
    ...state,
    cups: state.cups.with(index, { knownValue: observation.value }),
    remainingPool: posterior(state, index, observation),
  }
}

export function drinkAmount(state: GameState, actor: Actor, index: number, value: number): number {
  if (!state.famParams?.glassAlcoholApplied) value = clampProof(value * bonusFactor(state))
  if (actor === 'PLAYER' && value > 0) value = Math.max(0, value + drinkOffset(state.hand))
  for (const rule of state.modifiers ?? []) {
    value = rule.modifyDrink?.(state, actor, index, value) ?? value
  }
  return value
}

function drink(state: GameState, selector: Actor, index: number, scale = 1): GameState {
  const actor = drinkActor(state, selector)
  const cup = state.cups[index]
  const key = actor === 'PLAYER' ? 'player' : 'goddess'
  const amount = drinkAmount(state, actor, index, cup.knownValue! * scale)
  const drunkenness = Math.max(0, state[key].drunkenness + amount)
  const compare = hasRule(state, 'player-max-down-unless-stronger') && !state.cheers?.compared
  return {
    ...state,
    ...(compare ? { cheers: { ...state.cheers, [actor]: (state.cheers?.[actor] ?? 0) + amount } } : {}),
    ...(actor === 'PLAYER' && state.drinksThisRound !== undefined
      ? { drinksThisRound: state.drinksThisRound + 1 } : {}),
    [key]: { ...state[key], drunkenness },
    cups: state.cups.with(index, { ...cup, consumed: true }),
    turn: selector === 'PLAYER' ? 'GODDESS' : 'PLAYER',
    cardPhaseEnded: false,
  }
}

// Native OnUpdatedAlcoholByDrink reports a total for a multi-glass drink.
// Compare once, after the last glass of this selection has resolved.
function compareCheers(s: GameState): GameState {
  const c = s.cheers
  if (!c || c.compared || c.PLAYER === undefined || c.GODDESS === undefined) return s
  const max = s.player.maxDrunkenness
  const loss = c.PLAYER > c.GODDESS ? 0 : Math.min(10, max)
  return { ...s, cheers: { ...c, compared: true }, player: { ...s.player, maxDrunkenness: max - loss,
    maxDrunkennessLost: (s.player.maxDrunkennessLost ?? 0) + loss } }
}

function prepare(state: GameState, action: Action): readonly Effect[] {
  if (isTerminal(state) || !allowed(state, action)) throw new Error('Illegal action')
  if (action.type === 'DRINK') {
    const effects: Effect[] = [{ ...action, actor: state.turn }]
    // Fam chooses her first glass by the normal policy. Success forces the last
    // glass as well. The player never gets to choose their order.
    if (state.turn === 'GODDESS' && state.bellChance) {
      const p = state.bellChance
      effects.push(s => ({ ...s, bellChance: undefined }))
      const last = availableCups(state).find(i => i !== action.cupIndex)
      if (last !== undefined && p === 1) effects.push({ type: 'DRINK', actor: 'GODDESS', cupIndex: last })
      else if (last !== undefined) effects.push({ type: 'CHANCE', branches: [
        { probability: p, effects: [{ type: 'DRINK', actor: 'GODDESS', cupIndex: last }] },
        { probability: 1 - p, effects: [] },
      ] })
    }
    return effects
  }
  if (state.turn !== 'PLAYER') throw new Error('Not the player turn')
  if (action.type === 'QUIT_TO_TITLE') return [s => ({ ...s, terminal: 'QUIT_TO_TITLE' })]

  const { handIndex, cardId, targets } = action
  const card = state.hand[handIndex]
  const definition = getCard(cardId)
  if (!definition || card?.id !== cardId || !definition.targets(state, card).some(
    t => t.length === targets.length && t.every((index, i) => targets[i] === index),
  )) throw new Error('Illegal card or targets')

  const effects = definition.effects(state, effectiveCard(state, card), targets, handIndex)
  return [
    s => ({
      ...s,
      hand: s.hand.toSpliced(handIndex, 1),
      coins: s.coins - trickCost(s),
      ...(s.famParams?.lockToFirstUsedSkillItemID && !s.famParams.firstUsedTrick
        ? { famParams: { ...s.famParams, firstUsedTrick: cardId } } : {}),
      cardUses: { ...s.cardUses, [cardId]: (s.cardUses?.[cardId] ?? 0) + 1 },
    }),
    ...effects,
    s => definition.endsCardPhase && s.turn === 'PLAYER' && availableCups(s).length
      ? { ...s, cardPhaseEnded: true } : s,
  ]
}

export interface Outcome {
  readonly state: GameState
  readonly probability: number
}

/** Samples are displayed values keyed by stable cup index, or a sampler for rollouts. */
export type SampledValues = Readonly<Record<number, number>>
  | ((distribution: readonly CupOutcome[], cupIndex: number) => number)

/** Select a zero-based branch index for each independent card chance node. */
export type ChanceSampler = (probabilities: readonly number[]) => number

/** Lazy enumeration lets search stop before materializing a large joint distribution. */
export function* getOutcomeProbabilities(
  state: GameState, action: Action, samples?: SampledValues, sampleChance?: ChanceSampler,
): Generator<Outcome, void> {
  function* resolve(s: GameState, effects: readonly Effect[], step: number, probability: number): Generator<Outcome, void> {
    if (step === effects.length || isTerminal(s)) {
      if (s.cheers) s = compareCheers(s)
      // A double drink is one player turn. Both cups get the same protection.
      if (state.turn !== s.turn && drinkActor(state, state.turn) === 'PLAYER' && s.hand.some(isDrinkStatus)) {
        const hand = s.hand.flatMap(c => {
          if (!isDrinkStatus(c)) return [c]
          const turnsLeft = (c.turnsLeft ?? 2) - 1
          return turnsLeft > 0 ? [{ ...c, turnsLeft }] : []
        })
        s = { ...s, hand }
      }
      if (s.hand.some(c => c.usable !== undefined || c.effectiveLevel !== undefined)) {
        s = { ...s, hand: s.hand.map(({ usable, effectiveLevel, ...card }) => card) }
      }
      if (action.type !== 'QUIT_TO_TITLE') {
        for (const rule of state.modifiers ?? []) s = rule.afterAction?.(s, action) ?? s
        if (s.goddess !== state.goddess) s = settleFamGauge(s)
      }
      const terminal = evaluateTerminal(s)
      if (terminal) s = { ...s, terminal, coins: coinsForOutcome(s, terminal) }
      yield { state: s, probability }
      return
    }
    const effect = effects[step]
    if (typeof effect === 'function') {
      yield* resolve(effect(s), effects, step + 1, probability)
      return
    }
    if (effect.type === 'CHANCE') {
      const probabilities = effect.branches.map(b => b.probability)
      if (probabilities.some(p => !Number.isFinite(p) || p < 0)
        || Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9) {
        throw new RangeError('Invalid chance probabilities')
      }
      const selected = probabilities.length > 1 ? sampleChance?.(probabilities) : 0
      if (selected !== undefined && !probabilities[selected]) throw new RangeError('Invalid chance sample')
      for (const [index, branch] of effect.branches.entries()) {
        if (!branch.probability || (selected !== undefined && index !== selected)) continue
        const next = branch.effects.concat(effects.slice(step + 1))
        yield* resolve(s, next, 0, probability * branch.probability)
      }
      return
    }
    const i = effect.cupIndex
    if (effect.type === 'DISCARD') {
      const cup = s.cups[i]
      if (!cup || cup.consumed) throw new RangeError('Cup is unavailable')
      const next = {
        ...s,
        remainingPool: cup.knownValue === null ? posterior(s, i) : s.remainingPool,
        cups: s.cups.with(i, effect.replacement === undefined
          ? { knownValue: cup.knownValue, consumed: true } : { knownValue: effect.replacement }),
      }
      yield* resolve(next, effects, step + 1, probability)
      return
    }
    let outcomes = getCupValueDistribution(s, i)
    if (samples && s.cups[i].knownValue === null) {
      const value = typeof samples === 'function' ? samples(outcomes, i) : samples[i]
      if (value !== undefined || outcomes.length > 1) {
        outcomes = outcomes.filter(o => o.value === value)
        if (!outcomes.length) throw new RangeError('Missing or impossible sample for cup ' + i)
      }
    }
    for (const outcome of outcomes) {
      const seen = reveal(s, i, outcome)
      const next = effect.type === 'DRINK' ? drink(seen, effect.actor, i, effect.scale) : seen
      yield* resolve(next, effects, step + 1, probability * outcome.probability)
    }
  }
  yield* resolve(state, prepare(state, action), 0, 1)
}

/** Ambiguous observations require a sample. No randomness enters the rule engine. */
export function applyAction(
  state: GameState, action: Action, sampledValues: SampledValues = {}, sampleChance?: ChanceSampler,
): GameState {
  const requireSample = () => { throw new RangeError('Missing sample for card chance') }
  const result = getOutcomeProbabilities(state, action, sampledValues, sampleChance ?? requireSample).next()
  if (result.done) throw new RangeError('No possible outcome')
  return result.value.state
}

/** Nonnegative relative weights in the same order as the supplied legal actions. */
export type GoddessPolicy = (state: GameState, actions: readonly DrinkAction[]) => readonly number[]

export function createGoddessPolicy(mistakeRate = 0.1): GoddessPolicy {
  if (!(mistakeRate >= 0 && mistakeRate <= 1)) throw new RangeError('Invalid mistake rate')
  return (state, actions) => {
    // Prefer low knockout risk, then low expected intake. Split ties symmetrically.
    const risks = actions.map(({ cupIndex }) => getCupValueDistribution(state, cupIndex)
      .reduce((sum, { value, probability }) => {
        const actor = drinkActor(state, 'GODDESS')
        const amount = drinkAmount(state, actor, cupIndex, value)
        if (actor === 'PLAYER') {
          const ko = state.player.drunkenness + amount >= state.player.maxDrunkenness
          return sum - probability * (amount + (ko ? 200 : 0))
        }
        const room = state.goddess.maxDrunkenness - state.goddess.drunkenness
        const risk = amount >= famRoom(state) ? amount + 100
          : amount >= room ? room - 6 : amount
        return sum + probability * risk
      }, 0))
    const minimum = Math.min(...risks)
    const ties = risks.filter(r => r === minimum).length
    return risks.map(r => mistakeRate / actions.length + (r === minimum ? (1 - mistakeRate) / ties : 0))
  }
}
