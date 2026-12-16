import assert from 'node:assert/strict'
import test from 'node:test'
import type { GameState } from '../rules/types.ts'
import { adviseDrinkDeckChoice } from './choices.ts'
import { solve } from './solver.ts'
import { adviseOutOfMatchChoice, type UpgradeOption } from './upgrades.ts'

const farm = { mode: 'FARM_COINS', maxDepth: 4, rollouts: 64 } as const
const draw: GameState = {
  turn: 'PLAYER', round: 1, coins: 120, candles: 2, hand: [],
  player: { drunkenness: 22, maxDrunkenness: 30 },
  goddess: { drunkenness: 12, maxDrunkenness: 20 },
  cups: [{ knownValue: null }, { knownValue: null }], remainingPool: [2, 10],
  rewards: { winCoins: 53, lossPenalty: 50 },
}

test('a profitable retry justifies a split draw without changing its odds or payout', () => {
  // Both sides have eight points left. Whoever gets the ten loses.
  const [best] = solve(draw, farm).rankedActions
  assert.equal(best.action.type, 'DRINK')
  assert.equal(best.winProb, 0.5)
  assert.equal(best.expectedCoins, (173 + 70) / 2)
  assert.equal(solve({ ...draw, candles: 1 }, farm).bestAction?.type, 'QUIT_TO_TITLE')
  const uphill = { ...draw, goddess: { drunkenness: 62, maxDrunkenness: 70 } }
  assert.equal(solve(uphill, farm).bestAction?.type, 'QUIT_TO_TITLE')
})

test('even a lucrative retry cannot make a certain loss preferable to banking', () => {
  const lethal = { ...draw, remainingPool: [10, 15], rewards: { winCoins: 200, lossPenalty: 50 } }
  const [bank, drink] = solve(lethal, farm).rankedActions
  assert.equal(bank.action.type, 'QUIT_TO_TITLE')
  assert.equal(bank.expectedCoins, draw.coins)
  assert.equal(drink.expectedCoins, draw.coins - 50)
  assert.ok(drink.expectedValue <= bank.expectedValue)
})

test('Showtime can spend the reserve to avoid an ordinary knockout before the first move', () => {
  const shelf: GameState = {
    ...draw, turn: 'GODDESS', coins: 15, cups: Array(3).fill({ knownValue: null }),
    player: { drunkenness: 12, maxDrunkenness: 30 },
    goddess: { drunkenness: 16, maxDrunkenness: 20 },
  }
  const choice = (remainingPool: number[], extra: Partial<GameState> = {}, rerolledCount = 0) =>
    adviseDrinkDeckChoice({ ...shelf, remainingPool, ...extra }, 'SHOWTIME',
      { screen: 'DRINK_DECK', rerollCost: 15, rerolledCount }).decision
  assert.equal(choice([2, 3, 4]), 'REROLL_DRINKS')
  assert.equal(choice([2, 3, 3]), 'KEEP_DRINKS')
  assert.equal(choice([2, 3, 14]), 'KEEP_DRINKS')
  assert.equal(choice([2, 3, 4], { turn: 'PLAYER' }), 'KEEP_DRINKS')
  assert.equal(choice([2, 3, 4], { coins: 14 }), 'KEEP_DRINKS')
  assert.equal(choice([2, 3, 4], {}, 2), 'KEEP_DRINKS')
})

test('Push checks both required drinks even when inspection can find the safest cup', () => {
  const shelf: GameState = {
    ...draw, cups: Array(3).fill({ knownValue: null }), remainingPool: [6, 4, 8],
    hand: [{ id: 'INSPECT' }], player: { drunkenness: 20, maxDrunkenness: 30 },
    goddess: { drunkenness: 0, maxDrunkenness: 20 },
  }
  const choice = (extra: Partial<GameState>, cost = 15) =>
    adviseDrinkDeckChoice({ ...shelf, ...extra }, 'PUSH_WIN',
      { screen: 'DRINK_DECK', rerollCost: cost }).decision
  assert.equal(choice({}), 'REROLL_DRINKS')
  assert.equal(choice({ remainingPool: [5, 4, 8] }), 'KEEP_DRINKS')
  assert.equal(choice({ goddess: draw.goddess }), 'KEEP_DRINKS')
  assert.equal(choice({}, 65), 'KEEP_DRINKS')
  for (const id of ['BREAK_CUP', 'BELL_OF_CONFUSION', 'HEAVEN_HELL', 'STIMULANT']) {
    assert.equal(choice({ hand: [{ id }] }), 'KEEP_DRINKS')
  }
})

test('Push buys capacity early and restores the third candle later if affordable', () => {
  const offers: UpgradeOption[] = [
    { kind: 'STAT_UPGRADE', stat: 'MAX_DRUNKENNESS', amount: 4, cost: 90 },
    { kind: 'STAT_UPGRADE', stat: 'CANDLES', amount: 1, cost: 140 },
  ]
  const best = (round: number, coins = 140, mode = 'PUSH_WIN') =>
    adviseOutOfMatchChoice({ round, totalRounds: 10, coins, candles: 2, maxCandles: 3,
      maxDrunkenness: 54, mode, hand: [] }, offers)[0].option
  assert.equal(best(4), offers[0])
  assert.equal(best(5), offers[1])
  assert.equal(best(8, 139), offers[0])
  assert.equal(best(8, 140, 'SHOWTIME'), offers[0])
})
