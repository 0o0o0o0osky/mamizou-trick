import assert from 'node:assert/strict'
import test from 'node:test'
import { adviseOutOfMatchChoice, type GameState } from '../src/api.ts'
import { burstFight } from '../src/solver/combo.ts'
import { endingPlan } from '../web/astra/server/endings.ts'
import { solveRequest, upgradeAdvice } from '../web/astra/server/solver.ts'
import { simulate } from './bridge-simulator.ts'

const board: GameState = {
  turn: 'PLAYER', coins: 120, candles: 1,
  player: { drunkenness: 12, maxDrunkenness: 30 },
  goddess: { drunkenness: 15, maxDrunkenness: 20 },
  hand: [], cups: [2, 3, 6].map(knownValue => ({ knownValue })), remainingPool: [],
}
const options = { maxDepth: 2, rollouts: 4, seed: 3 }
const hunt = (changes: Partial<GameState>) => solveRequest({
  state: { ...board, ...changes, modifiers: ['card-thresholds'] },
  targetEnding: 6, progress: {}, choiceMeta: { screen: 'BEFORE_START' }, options,
}).result

test('06 takes the safe knockout glass itself and avoids offensive finishers', () => {
  const hand = ['DEVIL_BLESSING','DOUBLE_DRINK','BELL_OF_CONFUSION'].map(id => ({ id }))
  const result = hunt({ hand })
  assert.deepEqual(result.bestAction, { type: 'DRINK', cupIndex: 2 })
  assert.ok(result.rankedActions.every(r => r.action.type === 'DRINK'))
  const achieved = solveRequest({ state: { ...board, hand, modifiers: [] }, options,
    targetEnding: 6, progress: { achievedEndings: [6] } })
  assert.equal(achieved.mode, 'PUSH_WIN')
  assert.ok(achieved.result.rankedActions.some(r => r.action.type === 'PLAY_CARD'))
})

test('06 seeks safe revealed Leviathan even below 12 room, never a lethal one', () => {
  const cups = [{ knownValue: 1 }, { knownValue: 3, drinkId: 100 }, { knownValue: 2 }]
  const hand = [{ id: 'COOL_OFF', usable: false }]
  assert.deepEqual(hunt({ cups, hand, player: { drunkenness: 24, maxDrunkenness: 30 } }).bestAction,
    { type: 'DRINK', cupIndex: 1 })
  assert.deepEqual(hunt({ cups, hand, player: { drunkenness: 27, maxDrunkenness: 30 } }).bestAction,
    { type: 'DRINK', cupIndex: 0 })
})

test('06 spends the lowest legal rank first, never resets a locked copy, and redraws expendable hands', () => {
  const hand = [{ id: 'RESET_SHOT' }, { id: 'COOL_OFF', level: 2 }, { id: 'COOL_OFF', level: 1 }]
  const result = hunt({ hand, player: { drunkenness: 16, maxDrunkenness: 30 } })
  assert.deepEqual(result.bestAction, { type: 'PLAY_CARD', cardId: 'COOL_OFF', handIndex: 2, targets: [] })
  const locked = hunt({ hand: hand.slice(0,2) })
  assert.ok(locked.rankedActions.every(r => r.action.type === 'DRINK'))
  const redraw = hunt({ hand: [hand[0], { id: 'DOUBLE_DRINK' }], player: { drunkenness: 4, maxDrunkenness: 6 } })
  assert.equal(redraw.bestAction?.type === 'PLAY_CARD' && redraw.bestAction.cardId, 'RESET_SHOT')
  const finish = solveRequest({ state: { ...board, modifiers: [], hand: [hand[2]],
    player: { drunkenness: 2, maxDrunkenness: 3 }, cups: [{ knownValue: 12 }] },
    targetEnding: 6, retreatPolicy: 'last_candle', progress: {}, options }).result
  assert.equal(finish.bestAction?.type, 'PLAY_CARD')
  assert.equal(finish.retreatReason, undefined)
})

test('06 protects cooling and refuses capacity and rank upgrades at the bar', () => {
  const hand = [{ id: 'COOL_OFF', level: 1 }]
  const state = { ...board, modifiers: [], hand }
  const advice = upgradeAdvice(state, 'ACHIEVEMENT', 6)
  assert.deepEqual(advice.map(r => r.option), [{ kind: 'STAT_UPGRADE', stat: 'CANDLES', amount: 1 }])
  assert.ok(upgradeAdvice(state).length > advice.length)
  const offers = adviseOutOfMatchChoice({ ...state, maxDrunkenness: 30, targetEnding: 6 }, [
    { kind: 'ACQUIRE_CARD', cardId: 'RESET_SHOT' }, { kind: 'ACQUIRE_CARD', cardId: 'COOL_OFF' },
    { kind: 'SOUL_TRICK', soulId: 'SOULS_UNIQUE_ENVY01' },
    { kind: 'SOUL_TRICK', soulId: 'SOULS_UNIQUE_DAREKA01' },
  ])
  assert.deepEqual(offers.map(r => r.option.kind === 'ACQUIRE_CARD' ? r.option.cardId : r.option.kind),
    ['SOUL_TRICK','COOL_OFF','RESET_SHOT'])
})

test('11 and active Challenge use adaptive push and last-candle protection only in play windows', () => {
  const state = { ...board, modifiers: [], player: { drunkenness: 29, maxDrunkenness: 30 } }
  for (const route of [{ targetEnding: 11 }, { targetEnding: 6, progress: { challengeActive: true } }]) {
    const request = { ...route, state, options }
    assert.equal(endingPlan(request, board).adaptive, true)
    const answer = solveRequest(request)
    assert.equal(answer.mode, 'PUSH_WIN')
    assert.equal(answer.result.retreatReason, 'last_candle')
    assert.equal(answer.result.bestAction?.type, 'QUIT_TO_TITLE')
    assert.equal(solveRequest({ ...request, state: { ...state, candles: undefined },
      progress: { lp: 1, challengeActive: true } }).result.retreatReason, 'last_candle')
    assert.equal(solveRequest({ ...request, retreatPolicy: 'off' }).result.bestAction?.type, 'DRINK')
    assert.equal(solveRequest({ ...request, options: { ...options, retreatPolicy: 'off' } }).result.bestAction?.type, 'DRINK')
    assert.equal(solveRequest({ ...request, state: { ...state, candles: 2 } }).result.bestAction?.type, 'QUIT_TO_TITLE')
    assert.equal(solveRequest({ ...request, choiceMeta: { screen: 'DISCARD' } }).result.bestAction?.type, 'DRINK')
  }
  assert.equal(solveRequest({ state }).result.bestAction?.type, 'DRINK')
})

test('Challenge activates burst on a high-capacity opponent even with comparable player HP', () => {
  const state = { ...board, player: { drunkenness: 12, maxDrunkenness: 70 },
    goddess: { drunkenness: 3, maxDrunkenness: 75 }, modifiers: [] }
  assert.equal(burstFight(state), false)
  assert.equal(burstFight(solveRequest({ state, progress: { challengeActive: true }, options }).state), true)
})

test('Challenge skips require developed souls, spare LP, reserve and room for a real final battle', () => {
  simulate(`
    FName=function(id) return id end
    local active,level,lp,capacity,coins,wins=true,20,2,64,999,23
    local missing,blocked
    local soul=object({IsSoulAcquired=function(_,id) return id~=missing end})
    progress.IsInChallengeMode=function() return active end
    progress.GetCurrentLevelWinCount=function() return wins end
    progress.GetPlayerLevel=function() return level end
    progress.GetLP=function() return lp end
    progress.GetAlcoholMax=function() return capacity end
    progress.GetCoin=function() return coins end
    progress.CanAdvanceChallengeRounds=function(_,n) return n~=blocked end
    local labels={"Challenge 10 Rounds Ahead (800 coins)","Continue Exploring",
      "Challenge the Next Round","Challenge 5 Rounds Ahead (400 coins)"}
    local function pick() return challenge_choice(labels,progress,soul,yes) end
    assert(challenge_round(progress)==24 and pick()==1)
    for n=1,19 do level=n assert(pick()==3) end
    level=20
    active=false assert(pick()==3 and not challenge_round(progress))
    active=true
    for n=0,1 do lp=n assert(pick()==3) end
      for n=0,1 do
        lp=n
        wins=52 coins=999 assert(pick()==3)
        wins=53 coins=799 assert(pick()==3)
        coins=800 assert(pick()==4)
        coins=999 assert(pick()==4)
        blocked=5 assert(pick()==3)
        blocked=nil
        capacity=63 assert(pick()==3)
        capacity=64
        wins=93 assert(pick()==4)
        wins=94 assert(pick()==3)
      end
      wins=23
    lp=2
    capacity=63 assert(pick()==3)
    capacity=64
    for _,id in ipairs({"GREED03","SLOTH03","DAREKA03"}) do
      missing="SOULS_UNIQUE_"..id assert(pick()==3)
    end
    missing=nil
    coins=579 assert(pick()==3)
    coins=580 assert(pick()==4)
    coins=979 assert(pick()==4)
    coins=980 assert(pick()==1)
    blocked=10 assert(pick()==4)
    blocked=nil
    wins=88 assert(pick()==1)
    wins=89 assert(pick()==4)
    wins=93 assert(pick()==4)
    wins=94 assert(pick()==3)
    wins=98 assert(pick()==3)
    wins=23
    assert(challenge_choice({"次のラウンドに挑む","5ラウンド先に挑む (400コイン)"},progress,soul,yes)==2)
    assert(challenge_choice({"次のラウンドに挑む","10ラウンド先に挑む (800コイン)"},progress,soul,yes)==2)
    assert(challenge_choice({labels[1]},progress,soul,yes)==false)
    assert(challenge_choice({labels[3],"Challenge 5 Rounds Ahead (500 coins)"},progress,soul,yes)==1)
    assert(challenge_choice({"Continue","New Game"},progress,soul,yes)==nil)
    return "ok"
  `)
})

test('the documented challenge finale releases the inactive table to post-match routing', () => {
  simulate(`
    local asset=object({GetFName=function() return {ToString=function() return "CS_EVENT_CHALLENGE_100_00" end} end})
    lists.CBS_ScriptInstance={object({CurrentCommand=object({}), SourceAsset={Get=function() return asset end}})}
    assert(match_finished(game,{}))
    progress.IsInChallengeMode=yes
    assert(ending_goal("all_endings",6,progress,{})==11)
    return "ok"
  `)
})
