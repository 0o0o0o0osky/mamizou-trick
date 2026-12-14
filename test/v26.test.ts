import assert from 'node:assert/strict'
import test from 'node:test'
import { getLegalActions, solve, type GameState } from '../src/api.ts'
import { rolloutPriority } from '../src/solver/combo.ts'
import { solveRequest } from '../web/astra/server/solver.ts'
import { campaignTable, endingPlan, skillDraw } from '../web/astra/server/endings.ts'
import { prepareCups } from '../src/bridge/stateWatcher.ts'
import { simulate } from './bridge-simulator.ts'

const live: GameState = {
  turn: 'PLAYER', round: 4, player: { drunkenness: 24, maxDrunkenness: 35 },
  goddess: { drunkenness: 12, maxDrunkenness: 36 }, candles: 3, coins: 200,
  hand: Array.from({ length: 3 }, () => ({ id: 'INSPECT' })),
  cups: [{ knownValue: null }, { knownValue: null }], remainingPool: [5, 9],
}

test('three Inspect copies scout the live 5/9 deal but skip identical draws', () => {
  for (const options of [{}, { maxNodesPerAction: 1, rollouts: 128 }]) {
    const a = solve(live, { ...options, maxDepth: 4 }).bestAction
    assert.ok(a?.type === 'PLAY_CARD' && a.cardId === 'INSPECT')
  }
  for (const remainingPool of [[5, 5], { possibilities: [{ values: [5, 5], probability: 1 }] }]) {
    assert.ok(getLegalActions({ ...live, remainingPool }).every(a => a.type === 'DRINK'))
  }
})

test('reset avoids revealed glasses, boosts and live combo pieces', () => {
  const reset = { type: 'PLAY_CARD', cardId: 'RESET_SHOT', targets: [], handIndex: 0 } as const
  const empty = { ...live, hand: [{ id: 'RESET_SHOT' }] }
  for (const id of ['INSPECT', 'DEVIL_BLESSING', 'DOUBLE_DRINK', 'BREAK_CUP']) {
    assert.equal(rolloutPriority({ ...empty, hand: [...empty.hand, { id }] }, reset), -1000)
  }
  for (const cup of [{ knownValue: 0 }, { knownValue: null, multiplier: 2 }]) {
    assert.equal(rolloutPriority({ ...empty, cups: [cup] }, reset), -1000)
    assert.equal(rolloutPriority({ ...empty, cups: [{ ...cup, consumed: true }] }, reset), undefined)
  }
})

test('a campaign opening pair scouts an uncertain deal before committing', () => {
  const choose = (remainingPool: number[]) => solveRequest({
    targetEnding: 4, progress: { gameLevel: 3, iceCount: 3, achievedEndings: [1, 3, 8] },
    choiceMeta: { screen: 'BEFORE_START' }, state: {
      ...live, candles: 0, player: { drunkenness: 5, maxDrunkenness: 54 },
      goddess: { drunkenness: 8, maxDrunkenness: 78 },
      cups: remainingPool.map(() => ({ knownValue: null })), remainingPool,
      hand: [{ id: 'DOUBLE_DRINK' }, { id: 'INSPECT' }],
    },
  }).result.bestAction
  const mixed = choose([1, 5, 5])
  const uniform = choose([5, 5, 5])
  assert.ok(mixed?.type === 'PLAY_CARD' && mixed.cardId === 'INSPECT')
  assert.ok(uniform?.type === 'PLAY_CARD' && uniform.cardId === 'DOUBLE_DRINK')
})

test('ending tactics use nonfatal LP and stop once the objective is met', () => {
  const run = (targetEnding: number, candles: number, iceCount = 0, paintingsSeen = 0) =>
    solveRequest({ targetEnding, progress: { iceCount, paintingsSeen, gameLevel: 3 },
      choiceMeta: { screen: 'BEFORE_START' }, state: { ...live, modifiers: [], hand: [], candles,
        cups: [{ knownValue: 21 }, { knownValue: 1 }], remainingPool: [] } })
  assert.deepEqual(run(5, 1).result.bestAction, { type: 'DRINK', cupIndex: 0 })
  assert.equal(run(5, 0).mode, 'PUSH_WIN')
  assert.equal(run(4, 1, 2).mode, 'ACHIEVEMENT')
  assert.equal(run(4, 1, 3).mode, 'PUSH_WIN')
  assert.equal(run(7, 3).mode, 'SHOWTIME')
  assert.equal(run(7, 3, 0, 1).mode, 'ACHIEVEMENT')
  assert.equal(run(7, 3, 0, 2).mode, 'PUSH_WIN')
})

test('unattended debounce has a floor and cooling protection applies to every copy', () => {
  simulate(`
    assert(outside_delay(2.2)==2.2)
    outside_ending=function() return 6 end
    for i=1,4 do assert(discard_value({id="COOL_OFF",rank=1},i,"PUSH_WIN")==1000) end
    outside_poll('{"enabled":true,"commandId":482,"outOfMatchMode":"growth","paceMs":200}',{})
    assert(outside_delay(0.55)>=0.18 and outside_delay(2.2)<0.3)
    return "ok"
  `)
})

test('room route saves the last triple for a ten-point margin, even while Kiss is locked', () => {
  const hand = [{ id: 'DEVIL_BLESSING', level: 4, effectiveLevel: 2 }, { id: 'DOUBLE_DRINK' }]
  const board = { ...live, hand, cups: [1, 5, 1].map(knownValue => ({ knownValue })), remainingPool: [],
    player: { drunkenness: 22, maxDrunkenness: 44 }, goddess: { drunkenness: 60, maxDrunkenness: 66 } }
  const request = { state: board, progress: { gameLevel: 3, lustSoul: false }, targetEnding: 3 }
  assert.equal(endingPlan(request, board).mode, 'SHOWTIME')
  const bless = (drunkenness: number) => getLegalActions(campaignTable(request, {
    ...board, goddess: { drunkenness, maxDrunkenness: 66 },
  })).some(a => a.type === 'PLAY_CARD' && a.cardId === 'DEVIL_BLESSING')
  assert.equal(bless(60), false)
  assert.equal(bless(61), true)
  assert.equal(endingPlan({ ...request, progress: { achievedEndings: [2, 3] } }, board).mode, undefined)
})

test('ending six collects cooling cards even with other skills in hand', () => {
  const state = { ...live, hand: [{ id: 'RESET_SHOT' }, { id: 'INSPECT' }, { id: 'COOL_OFF' }] }
  const request = { state, progress: { gameLevel: 3 }, targetEnding: 6 }
  assert.equal(endingPlan(request, state).goal?.cardWeights?.COOL_OFF, 50)
  const legal = getLegalActions(campaignTable(request, state))
  assert.ok(!legal.some(a => a.type === 'PLAY_CARD' && a.cardId === 'RESET_SHOT'))
})

test('the last mirror visit protects capacity and returns to the room strategy at zero LP', () => {
  const state = { ...live, match: 18, candles: 1, hand: [{ id: 'COOL_OFF' }] }
  const progress = { achievedEndings: [1, 3, 8], gameLevel: 3, iceCount: 2 }
  const request = { targetEnding: 4, state, progress }
  assert.equal(endingPlan(request, state).mode, 'ACHIEVEMENT')
  assert.ok(getLegalActions(campaignTable(request, state)).every(a => a.type === 'DRINK'))
  assert.equal(endingPlan({ ...request, progress: { ...progress, iceCount: 3 } },
    { ...state, candles: 0 }).mode, 'SHOWTIME')
})

test('the memo readout distinguishes a new painting from an already read rabbit memo', () => {
  simulate(`
    FName=function(s) return s end
    local p={
        HasAcquiredTip=function(_,s) return s=="Memo030" or s=="PaintingMemo01" end,
        HasReadTip=function(_,s) return s=="Memo030" end
    }
    local have,read=memo_progress(p)
    assert(#have==2 and #read==1 and read[1]=="Memo030" and unread_tip(p))
    assert(visit_room(4,3) and not visit_room(4,2))
    return "ok"
  `)
})

test('only revealed skill draws survive preparation and influence route selection', () => {
  for (const [targetEnding, drinkId] of [[2, 90], [6, 100], [9, 70]]) {
    const { cups, remainingPool } = prepareCups({
      cups: [{ knownValue: null, drinkId }, { knownValue: 5, drinkId }], remainingPool: [1],
    })
    assert.equal(cups[0].drinkId, undefined)
    const state = { ...live, cups, remainingPool, player: { drunkenness: 10, maxDrunkenness: 35 } }
    assert.equal(skillDraw({ state, targetEnding, progress: {} }, state), 1)
  }
})

test('a late blessed loss needs the full ten points of excess', () => {
  const state = { ...live, player: { drunkenness: 28, maxDrunkenness: 32 },
    hand: [{ id: 'DEVIL_BLESSING', level: 2 }], cups: [5, 1, 1].map(knownValue => ({ knownValue })),
    remainingPool: [] }
  for (const targetEnding of [4, 5, 7]) {
    const { result } = solveRequest({ state, targetEnding, progress: { achievedEndings: [1, 3, 8], paintingsSeen: 1 },
      choiceMeta: { screen: 'BEFORE_START' } })
    assert.deepEqual(result.bestAction, { type: 'PLAY_CARD', cardId: 'DEVIL_BLESSING', handIndex: 0, targets: [0] })
  }
})
