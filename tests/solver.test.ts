import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardThresholds, registerCard } from '../src/rules/cards.ts'
import {
  applyAction, createGoddessPolicy, evaluateTerminal, getCupValueDistribution,
  getLegalActions, getOutcomeProbabilities, isTerminal,
} from '../src/rules/engine.ts'
import type { Action, CardAction, GameState, RuleModifier } from '../src/rules/types.ts'
import { evaluateState } from '../src/solver/evaluator.ts'
import { solve } from '../src/solver/solver.ts'

function game(cups: readonly (number | null)[], overrides: Partial<GameState> = {}): GameState {
  return {
    turn: 'PLAYER', coins: 100, candles: 1, hand: [],
    player: { drunkenness: 0, maxDrunkenness: 10 },
    goddess: { drunkenness: 0, maxDrunkenness: 10 },
    cups: cups.map(knownValue => ({ knownValue })), remainingPool: [],
    ...overrides,
  }
}

function card(state: GameState, id: string, ...targets: number[]): CardAction {
  const action = getLegalActions(state, 'PUSH_WIN').find(a =>
    a.type === 'PLAY_CARD' && a.cardId === id && a.targets.join() === targets.join())
  assert.ok(action?.type === 'PLAY_CARD', 'Expected legal ' + id)
  return action
}

const drink = (cupIndex: number): Action => ({ type: 'DRINK', cupIndex })
const quit = { type: 'QUIT_TO_TITLE' } as const

function near(actual: number, expected: number, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' should be near ' + expected)
}

test('INSPECT before DEVIL_BLESSING doubles the chance of forcing an over-drunk win', () => {
  const s = game([null, null, null], {
    remainingPool: [1, 4, 15],
    goddess: { drunkenness: 0, maxDrunkenness: 35 },
    hand: [{ id: 'DEVIL_BLESSING', level: 2 }, { id: 'DOUBLE_DRINK' }, { id: 'INSPECT' }],
  })
  const original = structuredClone(s)
  const result = solve(s, { mode: 'PUSH_WIN' })
  const first = card(s, 'INSPECT', 0)
  assert.deepEqual(result.bestAction, first)
  // Find 15 on the first try, or guess correctly between two remaining cups.
  near(result.rankedActions[0].overDrunkProb, 1 / 3 + 2 / 3 * 0.5)
  const blind = result.rankedActions.find(e => e.action.type === 'PLAY_CARD' && e.action.cardId === 'DEVIL_BLESSING')!
  near(blind.overDrunkProb, 1 / 3)
  assert.equal(blind.sampled, false)

  const seen = applyAction(s, first, { 0: 15 })
  const boost = card(seen, 'DEVIL_BLESSING', 0)
  assert.deepEqual(solve(seen).bestAction, boost)
  const boosted = applyAction(seen, boost)
  const double = card(boosted, 'DOUBLE_DRINK', 1, 2)
  const best = solve(boosted).rankedActions[0]
  assert.deepEqual(best.action, double)
  assert.equal(best.winProb, 1)
  assert.equal(best.overDrunkProb, 1)
  assert.match(best.reasoning, /超醉.*over-drunk/)
  const end = applyAction(boosted, double, { 1: 4 })
  assert.equal(end.terminal, 'PLAYER_WIN_OVERDRUNK')
  assert.equal(end.player.drunkenness, 5)
  assert.equal(end.goddess.drunkenness, 45)
  assert.deepEqual(end.hand, [])
  assert.equal(end.coins, best.expectedCoins)
  assert.deepEqual(s, original)
})

test('DOUBLE_DRINK requires exactly three available cups and stops on the first KO', () => {
  const hand = [{ id: 'DOUBLE_DRINK' }]
  for (const cups of [[1, 2], [1, 2, 3, 4]]) {
    assert.ok(getLegalActions(game(cups, { hand }), 'PUSH_WIN').every(a => a.type === 'DRINK'))
  }
  const s = game([10, null, null], { hand, remainingPool: [0, 99] })
  const end = applyAction(s, card(s, 'DOUBLE_DRINK', 0, 1))
  assert.equal(end.terminal, 'PLAYER_LOSS')
  assert.deepEqual(end.remainingPool, [0, 99])
  assert.equal(end.goddess.drunkenness, 0)
  assert.deepEqual(getLegalActions(end, 'FARM_COINS'), [])
  assert.throws(() => applyAction(end, drink(2)))
  assert.throws(() => applyAction(s, { ...card(s, 'DOUBLE_DRINK', 0, 1), targets: [0, 0] }))
})

test('optional level thresholds are checked on every play and do not consume drunkenness', () => {
  const s = game([0, 1, 10], {
    hand: [{ id: 'DEVIL_BLESSING', level: 2 }, { id: 'DEVIL_BLESSING', level: 3 },
      { id: 'ICE_PICK' }, { id: 'DOUBLE_DRINK' }, { id: 'VOMIT_KISS' }],
    modifiers: [cardThresholds],
    player: { drunkenness: 22, maxDrunkenness: 50 },
    goddess: { drunkenness: 0, maxDrunkenness: 80 },
  })
  const boost = card(s, 'DEVIL_BLESSING', 2)
  assert.throws(() => applyAction(s, { ...boost, handIndex: 1 }), /Illegal/)
  const boosted = applyAction(s, boost)
  assert.equal(boosted.player.drunkenness, 22)
  assert.equal(boosted.cups[2].knownValue, 30)
  const cooled = applyAction(s, card(s, 'ICE_PICK'))
  assert.throws(() => applyAction(cooled, boost), /Illegal/)
  const finished = applyAction(boosted, card(boosted, 'DOUBLE_DRINK', 0, 1))
  assert.equal(isTerminal(finished), false)
  assert.deepEqual(getLegalActions(finished, 'PUSH_WIN'), [])
})

test('thresholds distinguish ordinary wins and over-drunk wins, with a 99 cup cap', () => {
  for (const value of [10, 19, 20]) {
    const end = applyAction(game([value], { turn: 'GODDESS' }), drink(0))
    assert.equal(isTerminal(end), true)
    assert.equal(evaluateTerminal(end), value === 20 ? 'PLAYER_WIN_OVERDRUNK' : 'PLAYER_WIN')
    assert.equal(evaluateState(end, 'PUSH_WIN').expectedCoins, end.coins)
    assert.equal(solve(end).bestAction, null)
  }
  const s = game([30], { hand: [{ id: 'DEVIL_BLESSING', level: 4 }] })
  assert.equal(applyAction(s, card(s, 'DEVIL_BLESSING', 0)).cups[0].knownValue, 99)
})

test('FARM_COINS caps each branch before averaging and banks near 999', () => {
  const s = game([null, null], {
    remainingPool: [0, 20], coins: 998,
    rewards: { winCoins: 30, overDrunkBonus: 10, lossPenalty: 10 },
  })
  const farm = { mode: 'FARM_COINS' } as const
  const result = solve(s, farm)
  assert.deepEqual(result.bestAction, quit)
  assert.equal(result.rankedActions[0].expectedCoins, 998)
  assert.equal(result.rankedActions[1].expectedCoins, (999 + 988) / 2)
  assert.match(result.rankedActions[0].reasoning, /Bank 998.*continue EV 993\.50/)
  const early = solve({ ...s, coins: 100 }, farm)
  assert.equal(early.bestAction?.type, 'DRINK')
  assert.equal(early.rankedActions[0].expectedValue, (140 + 90) / 2)
  assert.equal(early.rankedActions[0].winProb, 0.5)
  assert.deepEqual(solve(game([0, 20], { coins: 999 }), farm).bestAction, quit)
})

test('stopping locks coins against a guaranteed loss and is exclusive to player farming', () => {
  const s = game([10, 11])
  assert.deepEqual(solve(s, { mode: 'FARM_COINS' }).bestAction, quit)
  const end = applyAction(s, quit)
  assert.equal(end.terminal, 'QUIT_TO_TITLE')
  assert.equal(end.coins, s.coins)
  assert.equal(evaluateState(end, 'FARM_COINS').winProb, 0)
  for (const mode of ['PUSH_WIN', 'ACHIEVEMENT'] as const) {
    assert.ok(getLegalActions(s, mode).every(a => a.type !== 'QUIT_TO_TITLE'))
  }
  assert.ok(getLegalActions({ ...s, turn: 'GODDESS' }, 'FARM_COINS').every(a => a.type === 'DRINK'))
})

test('free inspection retains the option to bank at both exact and sampled cutoffs', () => {
  const s = game([null, null, null], {
    coins: 998, hand: [{ id: 'INSPECT' }], remainingPool: [0, 10, 20],
  })
  for (const limits of [{ maxDepth: 1 }, { maxBranches: 1, rollouts: 32 }]) {
    const result = solve(s, { mode: 'FARM_COINS', ...limits })
    const inspect = result.rankedActions.find(e => e.action.type === 'PLAY_CARD')!
    assert.equal(inspect.sampled, 'maxBranches' in limits)
    assert.ok(inspect.expectedCoins >= 998)
  }
  const locked: RuleModifier = { id: 'locked', allowsAction: (_, a) => a.type !== 'QUIT_TO_TITLE' }
  const noQuit = { ...s, modifiers: [locked] }
  assert.ok(evaluateState(noQuit, 'FARM_COINS').expectedCoins < s.coins)
})

test('INSPECT and DRINK condition duplicate values without replacement exactly once', () => {
  const s = game([null, null, null], { remainingPool: [2, 2, 9], hand: [{ id: 'INSPECT' }] })
  const inspect = card(s, 'INSPECT', 1)
  assert.deepEqual(getCupValueDistribution(s, 1), [{ value: 2, probability: 2 / 3 }, { value: 9, probability: 1 / 3 }])
  assert.throws(() => applyAction(s, inspect), /sample/)
  assert.throws(() => applyAction(s, drink(0), { 0: 7 }), /sample/)
  const seen = applyAction(s, inspect, { 1: 2 })
  assert.deepEqual(getCupValueDistribution(seen, 1), [{ value: 2, probability: 1 }])
  assert.deepEqual(getCupValueDistribution(seen, 0), [{ value: 2, probability: 0.5 }, { value: 9, probability: 0.5 }])
  assert.deepEqual(applyAction(seen, drink(1)).remainingPool, [2, 9])
  const drank = applyAction(seen, drink(2), { 2: 9 })
  assert.deepEqual(getCupValueDistribution(drank, 0), [{ value: 2, probability: 1 }])
  assert.equal(drank.turn, 'GODDESS')
  assert.throws(() => applyAction(drank, drink(2)), /unavailable/)
  assert.deepEqual(s.remainingPool, [2, 2, 9])
})

test('a capped hidden boost conditions on visible 99 without disclosing the base value', () => {
  const s = game([null, null, null], {
    hand: [{ id: 'DEVIL_BLESSING', level: 2 }, { id: 'INSPECT' }], remainingPool: [10, 40, 60],
  })
  const boosted = applyAction(s, card(s, 'DEVIL_BLESSING', 0))
  assert.equal(boosted.cups[0].knownValue, null)
  const branches = [...getOutcomeProbabilities(boosted, card(boosted, 'INSPECT', 0))]
  assert.equal(branches.length, 2)
  const capped = branches.find(b => b.state.cups[0].knownValue === 99)!
  near(capped.probability, 2 / 3)
  const posterior = new Map(getCupValueDistribution(capped.state, 1).map(o => [o.value, o.probability]))
  assert.deepEqual(posterior, new Map([[10, 0.5], [40, 0.25], [60, 0.25]]))
  const next = applyAction(capped.state, drink(1), { 1: 40 })
  assert.deepEqual(next.remainingPool, [10])
})

test('joint chance outcomes for DOUBLE_DRINK use the conditional pool at every step', () => {
  const s = game([null, null, null], { hand: [{ id: 'DOUBLE_DRINK' }], remainingPool: [0, 0, 20] })
  const outcomes = [...getOutcomeProbabilities(s, card(s, 'DOUBLE_DRINK', 0, 1))]
  assert.equal(outcomes.length, 3)
  near(outcomes.reduce((sum, o) => sum + o.probability, 0), 1)
  const wins = outcomes.filter(o => o.state.terminal === 'PLAYER_WIN_OVERDRUNK')
  assert.equal(wins.length, 1)
  near(wins[0].probability, 1 / 3)
  assert.deepEqual(wins[0].state.remainingPool, [])
})

test('modifiers can restrict actions, change intake, and retain the turn without mutating state', () => {
  const rule: RuleModifier = {
    id: 'lightweight',
    allowsAction: (_, a) => a.type === 'DRINK' && a.cupIndex !== 0,
    modifyDrink: (_, actor, __, amount) => actor === 'PLAYER' ? amount / 2 : amount,
    afterAction: state => ({ ...state, turn: 'PLAYER' }),
  }
  const s = game([0, 12], { modifiers: [rule] })
  assert.deepEqual(getLegalActions(s, 'FARM_COINS'), [drink(1)])
  assert.throws(() => applyAction(s, drink(0)), /Illegal/)
  assert.deepEqual(solve(s).bestAction, drink(1))
  const next = applyAction(s, drink(1))
  assert.equal(next.player.drunkenness, 6)
  assert.equal(next.turn, 'PLAYER')
  assert.equal(s.player.drunkenness, 0)
  assert.equal(isTerminal(next), false)
})

test('a registered card participates in search with no engine or solver changes', t => {
  const s = game([20], { hand: [{ id: 'PASS_CUP' }] })
  const dispose = registerCard('PASS_CUP', {
    targets: () => [[0]],
    effects: (_, __, [cupIndex]) => [{ type: 'DRINK', actor: 'GODDESS', cupIndex }],
  })
  t.after(dispose)
  assert.deepEqual(solve(s).bestAction, card(s, 'PASS_CUP', 0))
  dispose()
  assert.deepEqual(getLegalActions(s, 'PUSH_WIN'), [drink(0)])
})

test('ACHIEVEMENT scores card uses, safety counters, and custom goals', () => {
  const s = game([0, 20], {
    player: { drunkenness: 7, maxDrunkenness: 10 },
    hand: [{ id: 'ICE_PICK', params: { amount: 4 } }, { id: 'VOMIT_KISS' }],
  })
  const cooled = applyAction(s, card(s, 'ICE_PICK'))
  assert.equal(cooled.player.drunkenness, 3)
  assert.equal(cooled.cardUses?.ICE_PICK, 1)
  const result = solve(s, {
    mode: 'ACHIEVEMENT', goal: {
      cardWeights: { VOMIT_KISS: 5 }, score: state => state.cardUses?.ICE_PICK ? -20 : 0,
    },
  })
  assert.deepEqual(result.bestAction, card(s, 'VOMIT_KISS'))
  assert.equal(result.rankedActions[0].expectedValue, 7)
})

test('Goddess policy weights and minimax give distinct expected outcomes', () => {
  const s = game([0, 1, 20])
  function win(opponentPolicy: ReturnType<typeof createGoddessPolicy> | 'MINIMAX') {
    return solve(s, { opponentPolicy }).rankedActions.find(
      e => e.action.type === 'DRINK' && e.action.cupIndex === 0)!.winProb
  }
  assert.equal(win('MINIMAX'), 0)
  assert.equal(win(createGoddessPolicy(0)), 0)
  assert.equal(win(createGoddessPolicy(1)), 0.5)
  assert.equal(win(() => [1, 3]), 0.75)
  assert.throws(() => win(() => [0, 0]), /policy/)
})

test('large chance nodes fall back to reproducible rollouts without replacement', () => {
  const s = game([null, null], { remainingPool: [0, 20] })
  const options = { maxBranches: 1, rollouts: 1024, seed: 23 }
  const result = solve(s, options)
  assert.deepEqual(result, solve(s, options))
  for (const value of result.rankedActions) {
    assert.equal(value.sampled, true)
    near(value.winProb, 0.5, 0.05)
    assert.equal(value.winProb, value.overDrunkProb)
    near(value.expectedCoins, 90 + 25 * value.winProb)
  }
  assert.equal(solve(s, { maxDepth: 1 }).rankedActions[0].winProb, 0.25)
  assert.equal(solve(s).rankedActions[0].winProb, 0.5)
})

test('an unpublished pool uses independent draws and triggers the default sampling limit', () => {
  const s = game([null, null], { remainingPool: null })
  const seen = applyAction(s, drink(0), { 0: 0 })
  assert.deepEqual(getCupValueDistribution(seen, 1), getCupValueDistribution(s, 0))
  const [first] = solve(s, { seed: 17, rollouts: 1024 }).rankedActions
  assert.equal(first.sampled, true)
  near(first.winProb, 0.1 * 0.9, 0.035)
})
