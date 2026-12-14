import test from 'node:test'
import assert from 'node:assert/strict'
import { adviseDrinkDeckChoice, adviseFamRuleChoice, type GameState } from '../src/api.ts'

const state: GameState = {
  round: 1, coins: 317, candles: 3, hand: [], turn: 'PLAYER',
  player: { drunkenness: 0, maxDrunkenness: 10 },
  goddess: { drunkenness: 0, maxDrunkenness: 20 },
  cups: Array(3).fill({ knownValue: null }), remainingPool: null,
}
function change(remainingPool: number[], rerollCost = 10, rerolledCount = 1,
  extra: Partial<GameState> = {}, mode = 'PUSH_WIN') {
  return adviseDrinkDeckChoice({ ...state, remainingPool, ...extra }, mode,
    { screen: 'DRINK_DECK', rerollCost, rerolledCount }).decision === 'REROLL_DRINKS'
}

test('steady opening saves coins with two safe cups and accounts for status effects', () => {
  for (const pool of [[5,1,1], [7,4,2], [10,3,1], [9,9,9], [12,9,9]]) {
    for (const cost of [1,10,15,45,300]) assert.equal(change(pool, cost), false)
  }
  assert.equal(change([10,10,1], 10, 1, { hand: [{ id: 'DEMON_LIVER' }] }), false)
  assert.equal(change([9,9,1], 10, 1, { hand: [{ id: 'BAD_DRUNK' }] }), true)
})

test('partial risk respects reserves, certain lethal shelves use any affordable reroll', () => {
  const two = [10,11,1], three = [10,11,12]
  assert.deepEqual([0,1,2,3].map(i => change(two, [0,15,15,15][i], i)), [true,true,false,false])
  assert.deepEqual([0,1,2,3].map(i => change(three, [0,10,45,45][i], i)), [true,true,true,true])
  assert.equal(change(two, 16), false)
  assert.equal(change(two, 15, 1, { coins: 159 }), false)
  assert.equal(change(three, 46), true)
  assert.equal(change(three, 10, 1, { coins: 9, candles: 1 }), false)
  for (const id of ['INSPECT','BELL_OF_CONFUSION','BREAK_CUP','HEAVEN_HELL','STIMULANT','VOMIT_KISS']) {
    assert.equal(change(two, 10, 1, { hand: [{ id }] }), false)
  }
  for (const id of ['HEAVEN_HELL','STIMULANT','VOMIT_KISS','BREAK_CUP']) {
    assert.equal(change(three, 10, 1, { hand: [{ id }] }), true)
  }
  assert.equal(change([13,14,15], 10, 1, { hand: [{ id: 'STIMULANT' }] }), true)
})

test('free choices use tactical cards and opponent initiative, showtime respects budget', () => {
  assert.equal(change([8,8,8], 0, 0), true)
  assert.equal(change([7,7,7], 0, 0), false)
  assert.equal(change([12,5,4], 0, 0, { hand: [{ id: 'DOUBLE_DRINK' }] }), false)
  assert.equal(change([12,5,4], 0, 0), true)
  assert.equal(change([1,2,3], 0, 0, { turn: 'GODDESS' }), true)
  assert.equal(change([10,11,12], 0, 0, { turn: 'GODDESS' }), false)
  const extra = { goddess: { drunkenness: 15, maxDrunkenness: 20 } }
  for (const [price, count, coins, yes] of [[25,2,317,1],[26,1,317,0],[10,3,317,0],[11,1,100,0]]) {
    assert.equal(change([1,2,3], price, count, { ...extra, coins }, 'SHOWTIME'), !!yes)
  }
})

test('Fam changes require explicit danger for any paid click', () => {
  for (const mode of ['PUSH_WIN', 'SHOWTIME']) {
    const choose = (id: string, rerollCost: number) => adviseFamRuleChoice(
      { ...state, coins: 999, modifiers: [{ id }] }, mode, { screen: 'FAM_RULE', rerollCost }).decision
    assert.equal(choose('card-thresholds', 1), 'ACCEPT_FAM_RULE')
    assert.equal(choose('card-thresholds', 0), 'REROLL_FAM_RULE')
    assert.equal(choose('double-bonus', 0), 'ACCEPT_FAM_RULE')
    assert.equal(choose('seal', 26), 'REROLL_FAM_RULE')
    assert.equal(choose('trick-cost', 25), 'REROLL_FAM_RULE')
  }
})
