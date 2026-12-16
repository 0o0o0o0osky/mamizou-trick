import assert from 'node:assert/strict'
import test from 'node:test'
import { adviseDrinkDeckChoice, solve, type GameState } from '../src/api.ts'
import { burstFight } from '../src/solver/combo.ts'

function table(values: number[], ...ids: string[]): GameState {
  return {
    turn: 'PLAYER', round: 10, coins: 200, candles: 3,
    player: { drunkenness: 20, maxDrunkenness: 54 },
    goddess: { drunkenness: 0, maxDrunkenness: 108 },
    hand: ids.map(id => ({ id, level: id === 'BELL_OF_CONFUSION' || id === 'INSPECT' ? 4 : 1 })),
    cups: values.map(knownValue => ({ knownValue })), remainingPool: [],
  }
}

const tight = { maxDepth: 2, rollouts: 8, seed: 1001 }

test('burst valuation saves a small chip, takes the strong cup and still closes a tiny finish', () => {
  const weak = table([1, 3], 'DEVIL_BLESSING')
  assert.deepEqual(solve(weak, tight).bestAction, { type: 'DRINK', cupIndex: 0 })
  const boost = { type: 'PLAY_CARD', cardId: 'DEVIL_BLESSING', handIndex: 0, targets: [1] }
  for (const maxDrunkenness of [90, 108, 387]) {
    const strong = { ...table([1, 12], 'DEVIL_BLESSING'), goddess: { drunkenness: 0, maxDrunkenness } }
    assert.deepEqual(solve(strong, tight).bestAction, boost)
  }
  const finish = { ...weak, goddess: { drunkenness: 102, maxDrunkenness: 108 } }
  assert.deepEqual(solve(finish).bestAction, boost)
  const opener = { ...weak, goddess: { drunkenness: 0, maxDrunkenness: 78 } }
  assert.ok(burstFight({ ...opener, player: { drunkenness: 0, maxDrunkenness: 30 } }))
  assert.ok(!burstFight(opener))
})

test('adaptive search completes a 99 degree stack, Bell and both draws', () => {
  const board = { ...table([1, 2, 15], 'DEVIL_BLESSING', 'DEVIL_BLESSING', 'DEVIL_BLESSING', 'BELL_OF_CONFUSION'),
    goddess: { drunkenness: 7, maxDrunkenness: 108 } }
  const options = { ...tight, maxDepth: 4 }
  assert.ok(solve(board, options).rankedActions[0].winProb < 1)
  const result = solve(board, { ...options, adaptive: true })
  assert.equal(result.rankedActions[0].winProb, 1)
  assert.deepEqual(result.bestAction, { type: 'PLAY_CARD', cardId: 'DEVIL_BLESSING', handIndex: 0, targets: [2] })
  assert.deepEqual(result, solve(board, { ...options, maxDepth: 6, rollouts: 12 }))
})

test('Inspect sets up a forced finisher and adaptive sampling is reproducible', () => {
  const board = { ...table([], 'INSPECT', 'DEVIL_BLESSING', 'DOUBLE_DRINK'),
    cups: Array(3).fill({ knownValue: null }), remainingPool: [1, 2, 15],
    goddess: { drunkenness: 80, maxDrunkenness: 108 } }
  const result = solve(board, { ...tight, adaptive: true })
  assert.deepEqual(result.bestAction, { type: 'PLAY_CARD', cardId: 'INSPECT', handIndex: 0, targets: [0] })
  assert.ok(result.rankedActions[0].winProb > 0.95)
  const sampled = { ...tight, adaptive: true, maxNodesPerAction: 1 }
  assert.deepEqual(solve(board, sampled), solve(board, { ...sampled, adaptive: false, maxDepth: 4, rollouts: 12 }))
})

test('critical turns extend single-card defense while quiet turns keep explicit limits', () => {
  const board = table([10, 15], 'BREAK_CUP')
  const critical = { ...board, player: { drunkenness: 44, maxDrunkenness: 54 } }
  const options = { ...tight, maxDepth: 1 }
  const result = solve(critical, { ...options, adaptive: true })
  assert.deepEqual(result, solve(critical, { ...options, maxDepth: 3, rollouts: 12 }))
  assert.notDeepEqual(result, solve(critical, options))
  assert.equal(result.bestAction?.type, 'PLAY_CARD')
  assert.deepEqual(solve(board, { ...options, adaptive: true }), solve(board, options))
  assert.throws(() => solve(critical, { maxDepth: 0, adaptive: true }), RangeError)
})

test('reroll weak burst shelves within budget but preserve a possible finish', () => {
  const board = { ...table([], 'DEVIL_BLESSING', 'DOUBLE_DRINK'), remainingPool: [1, 2, 4] }
  const choice = (state: GameState, rerollCost = 15) => adviseDrinkDeckChoice(state, 'PUSH_WIN',
    { screen: 'DRINK_DECK', rerollCost, rerolledCount: 0 }).decision
  assert.equal(choice(board), 'REROLL_DRINKS')
  assert.equal(choice(board, 65), 'KEEP_DRINKS')
  assert.equal(choice({ ...board, goddess: { drunkenness: 100, maxDrunkenness: 108 } }), 'KEEP_DRINKS')
})
