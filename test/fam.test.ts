import test from 'node:test'
import assert from 'node:assert/strict'
import {
  adviseFamRuleChoice, applyAction, astaquilaActivation, createGoddessPolicy, drinkAmount,
  evaluateTerminal, famRuleIds, getLegalActions, getOutcomeProbabilities, resolveModifiers, solve,
} from '../src/api.ts'
import type { GameState, BridgeSnapshot, Action } from '../src/api.ts'
import { snapshotToGameState } from '../src/bridge/stateWatcher.ts'
import { solveRequest } from '../web/astra/server/solver.ts'

const drink = (cupIndex = 0) => ({ type: 'DRINK', cupIndex } as const)
function board(values: number[], ...ids: number[]): GameState {
  return {
    turn: 'GODDESS', cups: values.map(knownValue => ({ knownValue })), remainingPool: [], hand: [],
    player: { drunkenness: 12, maxDrunkenness: 30 }, goddess: { drunkenness: 25, maxDrunkenness: 30 },
    coins: 150, candles: 2, modifiers: resolveModifiers(ids.map(n => famRuleIds[n])),
  }
}

test('13 inverts effective proof for Fam only, while 3 simply adds water', () => {
  const s = board([1, 9, -3], 13)
  assert.equal(drinkAmount(s, 'GODDESS', 0, 1), -1)
  assert.equal(drinkAmount(s, 'PLAYER', 1, 9), 9)
  assert.equal(applyAction(s, drink(1)).goddess.drunkenness, 16)
  assert.equal(applyAction(s, drink(2)).goddess.drunkenness, 28)
  assert.equal(applyAction(board([99], 13), drink()).goddess.drunkenness, 0)
  assert.equal(applyAction(board([-3], 3), drink()).goddess.drunkenness, 22)
  assert.equal(applyAction(board([5], 3), drink()).terminal, 'PLAYER_WIN')
  assert.deepEqual(createGoddessPolicy(0)(s, [drink(), drink(1), drink(2)]), [0, 1, 0])
  const hidden = { ...s, cups: [{ knownValue: null, multiplier: 3 }, { knownValue: null }], remainingPool: [1, 9] }
  const outcomes = [...getOutcomeProbabilities(hidden, drink())]
  assert.deepEqual(outcomes.map(o => [o.state.goddess.drunkenness, o.state.remainingPool, o.probability]),
    [[22, [9], 0.5], [0, [1], 0.5]])
  assert.deepEqual(createGoddessPolicy(0)(hidden, [drink(), drink(1)]), [1, 0])
})

test('6 halves once on activation and sets the bottle proof, including odd gauges', () => {
  const s = board([1], 6)
  const { goddess, drink: bottle } = astaquilaActivation(s.goddess)
  assert.equal(goddess.drunkenness, 12)
  assert.deepEqual(bottle, { drinkId: 120, knownValue: 12 })
  const live = { ...s, goddess, cups: [bottle] }
  assert.equal(applyAction(live, drink()).goddess.drunkenness, 24)
  assert.equal(applyAction({ ...live, turn: 'PLAYER' }, drink()).player.drunkenness, 24)
  assert.equal(applyAction({ ...live, cups: [{ knownValue: null }], remainingPool: [12] }, drink()).goddess.drunkenness, 24)
})

test('14 resets ordinary busts to max minus six and allows exactly +10', () => {
  const pair = { ...board([6,9], 14), bellChance: 1 }
  assert.equal(applyAction(pair, drink()).terminal, 'PLAYER_WIN_OVERDRUNK')
  for (const value of [5, 14]) {
    const s = board([value, 15], 14)
    const next = applyAction(s, drink())
    assert.equal(next.goddess.drunkenness, 24)
    assert.equal(next.terminal, undefined)
    assert.equal(next.coins, s.coins)
    assert.equal(evaluateTerminal({ ...s, goddess: { ...s.goddess, drunkenness: 25 + value } }), null)
    assert.deepEqual(createGoddessPolicy(0)(s, [drink(), drink(1)]), [1, 0])
  }
  const s = board([15], 14)
  assert.equal(applyAction(s, drink()).terminal, 'PLAYER_WIN_OVERDRUNK')
  assert.equal(evaluateTerminal({ ...s, player: { drunkenness: 30, maxDrunkenness: 30 } }), 'PLAYER_LOSS')
})

test('native gain multipliers combine once and cooling respects the live override', () => {
  const s = { ...board([5], 2), famParams: { coinGainedMultiplier: 1.5, famCoinGainedMultiplier: 3,
    glassAlcoholApplied: true, coolOffAlcoholOverride: 4 } }
  assert.equal(applyAction(s, drink()).coins, 195)
  const p = { ...s, turn: 'PLAYER' as const, hand: [{ id: 'COOL_OFF' }] }
  assert.equal(applyAction(p, { type:'PLAY_CARD', handIndex:0, cardId:'COOL_OFF', targets:[] }).player.drunkenness, 8)
})

test('reverse swaps the recipient, leaves index/initiative intact and reverses opponent preferences', () => {
  const s: GameState = { ...board([1, 19]), modifiers: resolveModifiers(['reverse-glass-select']), drinksThisRound: 0 }
  const reversed = applyAction({ ...s, turn: 'PLAYER' }, drink(1))
  assert.equal(reversed.terminal, 'PLAYER_WIN_OVERDRUNK')
  assert.equal(reversed.turn, 'GODDESS')
  assert.equal(reversed.drinksThisRound, 0)
  assert.equal(reversed.cups[1].consumed, true)
  assert.deepEqual(solve({ ...s, turn: 'PLAYER' }).bestAction, drink(1))
  assert.deepEqual(createGoddessPolicy(0)(s, [drink(), drink(1)]), [0, 1])
  const next = applyAction(s, drink(1))
  assert.equal(next.turn, 'PLAYER')
  assert.equal(next.terminal, 'PLAYER_LOSS')
  assert.equal(next.drinksThisRound, 1)
})

test('17 compares total drink deltas once, including ties and a double drink', () => {
  const tie = applyAction(applyAction(board([2, 2, 1], 17), drink()), drink(1))
  assert.equal(tie.player.maxDrunkenness, 20)
  assert.equal(applyAction(tie, drink(2)).player.maxDrunkenness, 20)
  const strong = applyAction(applyAction(board([2, 3], 17), drink()), drink(1))
  assert.equal(strong.player.maxDrunkenness, 30)
  const s = { ...board([2, 2, 3], 17), turn: 'PLAYER' as const, hand: [{ id: 'DOUBLE_DRINK' }] }
  assert.equal(applyAction(s, { type: 'PLAY_CARD', cardId: 'DOUBLE_DRINK', handIndex: 0, targets: [0,1] }).player.maxDrunkenness, 30)
  assert.equal(applyAction(applyAction(board([9, 9], 17, 14), drink()), drink(1)).terminal, 'PLAYER_LOSS')
})

test('19 charges the quoted cost on each card and 9/12 retain restrictions through a combo', () => {
  const action: Action = { type: 'PLAY_CARD', handIndex: 0, cardId: 'DEVIL_BLESSING', targets: [0] }
  const s: GameState = { ...board([2, 3, 5], 19), turn: 'PLAYER',
    hand: [{ id: 'DEVIL_BLESSING' }, { id: 'DOUBLE_DRINK' }, { id: 'BREAK_CUP', locked: true }],
    famParams: { trickUseCoinCost: 80, coinUsedMultiplier: 3 } }
  const cards = (s: GameState) => getLegalActions(s).filter(a => a.type === 'PLAY_CARD')
  const next = applyAction(s, action)
  assert.equal(next.coins, 70)
  assert.deepEqual(cards(next), [])
  assert.throws(() => applyAction({ ...s, coins: 79 }, action), /Illegal/)
  const locked = applyAction({ ...s, famParams: { trickUseCoinCost: 5, lockToFirstUsedSkillItemID: true } }, action)
  assert.deepEqual(cards(locked), [])
  assert.ok(cards({ ...next, coins: 80 }).every(a => a.cardId === 'DOUBLE_DRINK'))
  const fog = { ...s, modifiers: resolveModifiers(['brain-fog', 'card-thresholds']),
    hand: [{ id: 'INSPECT', rankThresholds: [1,13,25,37] }], cups: [{knownValue:null}], remainingPool: [1, 5] }
  assert.deepEqual(cards(fog), [])
  assert.ok(cards({ ...fog, player: { ...s.player, drunkenness: 21 } }).length)
  assert.deepEqual(cards({ ...s, famParams: { requirePlayerAlcoholAtLeastBartender: true } }), [])
})

test('snapshot and Astra merge legacy hot reload metadata once, ignoring hidden drink IDs', () => {
  const state = { ...board([1, 2]), turn: 'PLAYER' as const, cups: [{ knownValue: null, drinkId: 120 }, { knownValue: 15, drinkId: 120 }],
    remainingPool: [3], modifiers: ['card-thresholds'], activeFamSkillIds: [2,13],
    famModifiers: ['fam-drink-reduces-alcohol'], famParams: { reverseGlassSelect: true, glassAlcoholApplied: true } }
  const snap: BridgeSnapshot = { state, schemaVersion: 1, timestamp: 0, source: 'fixture', phase: 'SHOWDOWN' }
  for (const s of [snapshotToGameState(snap)!, solveRequest({ state, modifiers: ['heaven-hell-control'] }).state]) {
    assert.equal(s.cups[0].drinkId, undefined)
    assert.equal(s.cups[1].drinkId, 120)
    assert.equal(applyAction(s, drink(1)).goddess.drunkenness, 10)
    assert.equal(s.modifiers?.filter(m => m.id === famRuleIds[13]).length, 1)
  }
  assert.equal(drinkAmount(board([5], 2), 'PLAYER', 0, 5), 15)
  assert.throws(() => snapshotToGameState({ ...snap, state: { ...state, famParams: { trickUseCoinCost: -1 } } }), /trickUseCoinCost/)
})

test('real offers supersede active rules and a harmful partner can outweigh Double', () => {
  const choose = (...suggestedFamSkillIds: number[]) => adviseFamRuleChoice({ ...board([], 13), coins: 700,
    suggestedFamSkillIds }, 'PUSH_WIN', { screen: 'FAM_RULE', rerollCost: 100 }).decision
  assert.equal(choose(1), 'ACCEPT_FAM_RULE')
  assert.equal(choose(3), 'ACCEPT_FAM_RULE')
  for (const id of [6,8,9,12,13,14,15,16,17,18,19]) assert.equal(choose(1,id), 'REROLL_FAM_RULE')
})
