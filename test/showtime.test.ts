import assert from 'node:assert/strict'
import test from 'node:test'
import { adviseDrinkDeckChoice, applyAction, solve, type GameState } from '../src/api.ts'

const board: GameState = {
  turn: 'PLAYER', round: 5, coins: 200, candles: 3,
  player: { drunkenness: 15, maxDrunkenness: 50 },
  goddess: { drunkenness: 40, maxDrunkenness: 50 },
  cups: [1, 1, 11].map(knownValue => ({ knownValue })), remainingPool: [],
  hand: [{ id: 'DEVIL_BLESSING', level: 2 }, { id: 'DOUBLE_DRINK' }],
}
const choose = (state: GameState) => solve(state, { mode: 'SHOWTIME', maxDepth: 4 }).rankedActions

test('SHOWTIME converts an ordinary +1 KO into a forced +10 even after a tight final pair', () => {
  const [best, ...rest] = choose({ ...board, player: { drunkenness: 47, maxDrunkenness: 50 } })
  const ordinary = rest.find(r => r.action.type === 'PLAY_CARD' && r.action.cardId === 'DOUBLE_DRINK'
    && !r.action.targets.includes(2))!
  assert.equal(ordinary.winProb, 1)
  assert.equal(ordinary.overDrunkProb, 0)
  assert.equal(best.overDrunkProb, 1)
  assert.ok(best.expectedValue >= 2 * ordinary.expectedValue)
})

test('SHOWTIME saves the combo on tiny cups and stacks two blessings on a nine', () => {
  const state = { ...board, goddess: { drunkenness: 26, maxDrunkenness: 50 } }
  const small = { ...state, cups: [1, 1, 1].map(knownValue => ({ knownValue })),
    hand: [...state.hand, { id: 'BELL_OF_CONFUSION' }, { id: 'INSPECT' }] }
  assert.equal(choose(small)[0].action.type, 'DRINK')
  let deal: GameState = { ...state, cups: [1, 2, 9].map(knownValue => ({ knownValue })),
    hand: [state.hand[0], ...state.hand] }
  for (const cardId of ['DEVIL_BLESSING', 'DEVIL_BLESSING', 'DOUBLE_DRINK']) {
    const [best] = choose(deal)
    assert.equal(best.overDrunkProb, 1)
    assert.ok(best.action.type === 'PLAY_CARD' && best.action.cardId === cardId)
    deal = applyAction(deal, best.action, {}, () => 1)
  }
  assert.equal(deal.terminal, 'PLAYER_WIN_OVERDRUNK')
})

test('SHOWTIME keeps a safe peak or a public blessing draw and respects reserves and lethal risk', () => {
  const change = (remainingPool: number[], hasBlessingDrink = false, coins = 200) =>
    adviseDrinkDeckChoice({ ...board, coins, cups: remainingPool.map(() => ({ knownValue: null })),
      remainingPool }, 'SHOWTIME', { screen: 'DRINK_DECK', rerollCost: 15, hasBlessingDrink }).decision
  assert.equal(change([1, 1, 1]), 'REROLL_DRINKS')
  assert.equal(change([1, 1, 1], true), 'KEEP_DRINKS')
  assert.equal(change([1, 1, 1], false, 45), 'KEEP_DRINKS')
  assert.equal(change([1, 1, 12]), 'KEEP_DRINKS')
  assert.equal(change([35, 36, 37], true), 'REROLL_DRINKS')
})

test('SHOWTIME uses a guaranteed Bell after boosting the high cup, with a safe single left', () => {
  const deal = { ...board, cups: [1, 2, 9].map(knownValue => ({ knownValue })),
    hand: [board.hand[0], { id: 'BELL_OF_CONFUSION', level: 4 }] }
  const [best] = choose(deal)
  assert.equal(best.overDrunkProb, 1)
  assert.deepEqual(best.action, { type: 'PLAY_CARD', cardId: 'DEVIL_BLESSING', handIndex: 0, targets: [2] })
  const [bell] = choose(applyAction(deal, best.action))
  assert.ok(bell.action.type === 'PLAY_CARD' && bell.action.cardId === 'BELL_OF_CONFUSION')
})
