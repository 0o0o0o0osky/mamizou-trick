import assert from 'node:assert/strict'
import test from 'node:test'
import { adviseDrinkDeckChoice, solve } from '../src/api.ts'
import { snapshotToGameState } from '../src/bridge/stateWatcher.ts'
import type { BridgeSnapshot } from '../src/api.ts'

function sampleSnapshot(): BridgeSnapshot {
  return {
    schemaVersion: 1,
    timestamp: 1700000000,
    source: 'ue4ss-test',
    phase: 'SHOWDOWN',
    oracle: {
      enabled: true,
      cupValues: [2, 3, 25],
      rngSeed: 42,
    },
    state: {
      turn: 'PLAYER',
      player: { drunkenness: 10, maxDrunkenness: 30 },
      goddess: { drunkenness: 10, maxDrunkenness: 30 },
      cups: [
        { knownValue: null },
        { knownValue: null },
        { knownValue: null, multiplier: 5 },
      ],
      remainingPool: [2, 3, 25],
      hand: [{ id: 'DOUBLE_DRINK', level: 1 }],
      coins: 100,
      candles: 2,
      modifiers: ['card-thresholds'],
    },
  }
}

test('bridge strips oracle hidden cup values by default (fair-information mode)', () => {
  const state = snapshotToGameState(sampleSnapshot())
  assert.ok(state)
  assert.deepEqual(state.cups.map(c => c.knownValue), [null, null, null])
  assert.deepEqual(state.remainingPool, [2, 3, 25])
  assert.equal(state.modifiers?.length, 1)
  assert.equal(state.modifiers?.[0].id, 'card-thresholds')
})

test('bridge honors oracle values only when allowOracle is explicitly enabled and respects 99 cap', () => {
  const state = snapshotToGameState(sampleSnapshot(), { allowOracle: true })
  assert.ok(state)
  assert.deepEqual(state.cups.map(c => c.knownValue), [2, 3, 99])
  assert.deepEqual(state.remainingPool, [])

  const result = solve(state, { mode: 'PUSH_WIN', maxDepth: 3 })
  assert.equal(result.bestAction?.type, 'PLAY_CARD')
  if (result.bestAction?.type === 'PLAY_CARD') {
    assert.equal(result.bestAction.cardId, 'DOUBLE_DRINK')
    assert.deepEqual(result.bestAction.targets, [0, 1])
  }
  assert.equal(result.rankedActions[0].winProb, 1)
  assert.equal(result.rankedActions[0].overDrunkProb, 1)
})

test('SHOWTIME strategy prioritizes Over-Drunk blowouts and rerolls weak free pools when holding combo cards', () => {
  const s = {
    turn: 'PLAYER' as const,
    player: { drunkenness: 10, maxDrunkenness: 40 },
    goddess: { drunkenness: 20, maxDrunkenness: 30 },
    cups: [{ knownValue: 12 }, { knownValue: 22 }, { knownValue: 1 }],
    remainingPool: [1, 2, 2],
    hand: [{ id: 'DEVIL_BLESSING', level: 2 }, { id: 'DOUBLE_DRINK', level: 1 }],
    coins: 300,
    candles: 3,
  }
  const advice = adviseDrinkDeckChoice(s, 'SHOWTIME', { screen: 'DRINK_DECK', rerollCost: 0, canReroll: true })
  assert.equal(advice.decision, 'REROLL_DRINKS')

  const safeAdvice = adviseDrinkDeckChoice(s, 'PUSH_WIN', { screen: 'DRINK_DECK', rerollCost: 0, canReroll: true })
  assert.equal(safeAdvice.decision, 'KEEP_DRINKS')

  const lethalPool = { ...s, player: { drunkenness: 35, maxDrunkenness: 40 }, remainingPool: [8, 9, 12] }
  assert.equal(adviseDrinkDeckChoice(lethalPool, 'PUSH_WIN', { rerollCost: 0 }).decision, 'REROLL_DRINKS')

  const showtimeSolve = solve(s, { mode: 'SHOWTIME', maxDepth: 3 })
  assert.ok(showtimeSolve.bestAction)
})

test('exploration and incomplete tables stay on the meta path, legacy showdowns still solve', () => {
  const s = sampleSnapshot()
  assert.equal(snapshotToGameState({ ...s, phase: 'EXPLORATION_OR_MENU' }), null)
  for (const field of ['player','goddess','cups','hand']) {
    const partial = { ...s.state! }
    Reflect.deleteProperty(partial, field)
    assert.equal(snapshotToGameState({ ...s, state: partial }), null)
  }
  Reflect.deleteProperty(s, 'phase')
  assert.ok(solve(snapshotToGameState(s)!).bestAction)
})

test('partial Oracle draws remove one raw copy and condition weighted pools before saturation', () => {
  const s = sampleSnapshot()
  const reveal = (remainingPool: NonNullable<BridgeSnapshot['state']>['remainingPool']) =>
    snapshotToGameState({ ...s, oracle: { enabled: true, cupValues: [null,null,25] },
      state: { ...s.state!, remainingPool } }, { allowOracle: true })!
  assert.deepEqual(reveal([25,25,2]).remainingPool, [25,2])
  const result = reveal({ possibilities: [
    { values: [25,25,2], probability: .5 }, { values: [25,3,2], probability: .5 },
  ] })
  assert.equal(result.cups[2].knownValue,99)
  assert.deepEqual(result.remainingPool, { possibilities: [
    { values: [25,2], probability: 2/3 }, { values: [3,2], probability: 1/3 },
  ] })
  assert.equal(reveal(null).remainingPool, null)
  assert.throws(() => reveal([20,21,23]), /矛盾/)
  for (const probability of [-1,NaN,0,.9,Infinity])
    assert.throws(() => reveal({ possibilities: [{ values: [25,25,2], probability }] }), /概率/)
})
