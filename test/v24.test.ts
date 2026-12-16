import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAction, cardThresholds, getLegalActions, solve, adviseDrinkDeckChoice, adviseFamRuleChoice } from '../src/api.ts'
import type { GameState, CardAction } from '../src/api.ts'
import { snapshotToGameState } from '../src/bridge/stateWatcher.ts'
import { rolloutPriority } from '../src/solver/combo.ts'
import { simulate } from './bridge-simulator.ts'
import { start } from './astra-server.ts'

const loss: GameState = {
  player: { drunkenness: 40, maxDrunkenness: 44 }, goddess: { drunkenness: 1, maxDrunkenness: 78 },
  round: 9, candles: 3, coins: 100, turn: 'PLAYER', hand: [], cups: [{ knownValue: 5 }], remainingPool: [],
}

test('Fam never retreats even when the player must lose on the next drink', () => {
  const state: GameState = { ...loss, turn: 'GODDESS', cardPhaseEnded: true, cups: [{ knownValue: 5 }, { knownValue: 5 }] }
  const result = solve(state, { retreatPolicy: 'always' })
  assert.equal(result.bestAction?.type, 'DRINK')
  assert.equal(result.retreatReason, undefined)
  assert.ok(result.rankedActions.every(row => row.action.type !== 'QUIT_TO_TITLE'))
})

test('retreat is opt-in and exact, independent of offensive strategy', () => {
  for (const mode of ['PUSH_WIN','SHOWTIME','ACHIEVEMENT']) {
    for (const candles of [1, 2, 3]) {
      for (const retreatPolicy of ['off','last_candle','always'] as const) {
        const result = solve({ ...loss, candles }, { mode, retreatPolicy })
        const quit = retreatPolicy !== 'off'
        assert.equal(result.bestAction?.type, quit ? 'QUIT_TO_TITLE' : 'DRINK')
        assert.equal(result.rankedActions[0].action, result.bestAction)
        assert.equal(result.rankedActions.some(x => x.action.type === 'QUIT_TO_TITLE'), quit)
      }
    }
  }
  const rescue = { ...loss, hand: [{ id: 'ICE_PICK' }] }
  assert.equal(solve(rescue, { retreatPolicy: 'always' }).bestAction?.type, 'PLAY_CARD')
  const hidden = { ...loss, cups: [{ knownValue: null }], remainingPool: [5, 5, 5, 1] }
  const sampled = solve(hidden, { maxBranches: 1, rollouts: 1, retreatPolicy: 'last_candle' })
  assert.equal(sampled.rankedActions[0].winProb, 0)
  assert.equal(sampled.bestAction?.type, 'DRINK')
  for (const cups of [[], [{ knownValue: 3 }]]) {
    assert.notEqual(solve({ ...loss, cups }, { retreatPolicy: 'always' }).bestAction?.type, 'QUIT_TO_TITLE')
  }
})

const blind: GameState = {
  ...loss, goddess: { drunkenness: 74, maxDrunkenness: 78 },
  cups: [{ knownValue: null }, { knownValue: null }], remainingPool: [1, 5],
}

test('last-life protection distinguishes spare Challenge LP from normal candles', () => {
  const options = { retreatPolicy: 'last_candle' } as const
  for (const challengeActive of [true, false]) {
    const last = { ...blind, challengeActive, candles: challengeActive ? 0 : 1 }
    const spare = { ...last, candles: last.candles + 1 }
    const play = solve(spare, options)
    assert.equal(play.bestAction?.type, 'DRINK')
    assert.equal(play.rankedActions[0].winProb, 0.5)
    assert.equal(solve(last, options).bestAction?.type, 'QUIT_TO_TITLE')
    assert.equal(solve({ ...loss, challengeActive, candles: spare.candles }, options).bestAction?.type, 'QUIT_TO_TITLE')
    const opening = { ...last, round: 1, player: { ...last.player, drunkenness: 0 } }
    assert.equal(solve(opening, options).bestAction?.type, 'DRINK')
  }
})

test('SL checks the top move even at three candles and allows safe card plays', () => {
  const options = { retreatPolicy: 'always' } as const
  assert.equal(solve(blind, options).bestAction?.type, 'QUIT_TO_TITLE')
  assert.equal(solve(blind, { retreatPolicy: 'off' }).bestAction?.type, 'DRINK')
  for (const id of ['INSPECT', 'BREAK_CUP']) {
    const action = solve({ ...blind, hand: [{ id }] }, options).bestAction
    assert.ok(action?.type === 'PLAY_CARD')
    assert.equal(action.cardId, id)
  }
})

test('HTTP defaults to off, preserves opt-in FARM banking and avoids transitions', async t => {
  const { post } = await start(t)
  const state = { ...loss, coins: 999, cups: [{ knownValue: 1 }] }
  const mode = 'FARM_COINS'
  assert.equal(solve(state, { mode }).bestAction?.type, 'QUIT_TO_TITLE')
  for (const retreatPolicy of [undefined, 'off', 'last_candle', 'always']) {
    const { data } = await post('solve', { state, mode, retreatPolicy })
    assert.equal(data.result.bestAction.type, !retreatPolicy || retreatPolicy === 'off' ? 'DRINK' : 'QUIT_TO_TITLE')
  }
  for (const screen of ['NONE', 'DRINK_DECK', 'FAM_RULE', 'DISCARD', 'BEFORE_START']) {
    const { data } = await post('solve', { state: loss, choiceMeta: { screen }, options: { retreatPolicy: 'always' } })
    assert.equal(data.result.bestAction.type, screen === 'BEFORE_START' ? 'QUIT_TO_TITLE' : 'DRINK')
  }
  assert.equal((await post('solve', { state, retreatPolicy: 'typo' })).status, 400)
})

test('API defaults missing candles to three and scopes suggested rules to their choice screen', async t => {
  const { post } = await start(t)
  const state = { ...blind, candles: undefined, coins: 999 }
  const body = { state, retreatPolicy: 'last_candle' }
  assert.equal((await post('solve', body)).data.result.bestAction.type, 'DRINK')
  const challenge = { ...body, progress: { challengeActive: true } }
  assert.equal((await post('solve', challenge)).data.result.bestAction.type, 'QUIT_TO_TITLE')
  const suggested = { ...body, modifiers: ['incoming+2'] }
  const choiceMeta = { screen: 'FAM_RULE', rerollCost: 150 }
  assert.equal((await post('solve', { ...suggested, choiceMeta })).data.famAdvice.decision, 'REROLL_FAM_RULE')
  assert.equal((await post('solve', suggested)).status, 400)
})

test('live rank, threshold, face-down, seal and trick tax use native values only in the hand window', () => {
  const hand = JSON.parse(simulate(`
    local item = object({SkillItemID=7})
    progress.CurrentSkillItems = {ForEach=function(_, f) f(1, {get=function() return item end}) end}
    progress.GetSkillRankByAsset = function() return 3 end
    game.CanUseTrick = yes
    game.GetTrickUseCoinCost = function() return 30 end
    StaticFindObject = function() return object({GetEffectiveTrickRank=function() return 2 end,
      GetEffectiveTrickRequiredAlcohol=function() return 25 end}) end
    local function read(window) return collect_live_hand(progress,nil,false,game,window)[1] end
    local rows = {read(true), read(false)}
    item.bIsSealed=true
    table.insert(rows,read(true))
    item.bIsSealed,item.bIsFaceDown=false,true
    table.insert(rows,read(true))
    item.bIsFaceDown=false
    progress.CurrentCoins=29
    table.insert(rows,read(true))
    progress.GetSkillRankByAsset=nil
    progress.GetSkillRank=function(_,id) assert(id==7) return 0 end
    game.CanUseTrick=function() return false end
    table.insert(rows,read(true))
    return "["..table.concat(rows,",").."]"
  `))
  assert.deepEqual(hand[0], { id:'STIMULANT', level:4, effectiveLevel:3, params:{ threshold:25 }, usable:true })
  assert.equal(hand[1].usable, undefined)
  assert.ok(hand.slice(2).every(c => c.usable === false))
  assert.equal(hand.at(-1).level, 1)
})

test('root usability expires, native thresholds and rank scaling follow simulated alcohol', () => {
  const snapshot = { schemaVersion: 1, source: 'v24', timestamp: 0, phase:'SHOWDOWN', state: {
    ...loss, player: { drunkenness: 8, maxDrunkenness: 40 }, modifiers: ['card-thresholds'],
    cups: [2, 3, 4].map(knownValue => ({ knownValue })),
    hand: [{ id:'DEVIL_BLESSING', level:4, effectiveLevel:1, rankThresholds:[10,22,34,46],
      params: { threshold:10 }, usable:false }],
  }}
  const state = snapshotToGameState(snapshot)!
  const play: CardAction = { type:'PLAY_CARD', cardId:'DEVIL_BLESSING', handIndex:0, targets:[2] }
  assert.throws(() => applyAction({ ...state, player: { ...state.player, drunkenness:25 } }, play))
  const next = applyAction(applyAction(state, { type:'DRINK', cupIndex:0 }), { type:'DRINK', cupIndex:1 })
  assert.equal(applyAction(next, play).cups[2].knownValue, 8)
  assert.equal(applyAction({ ...next, player:{ ...next.player, drunkenness:25 } }, play).cups[2].knownValue, 12)
  assert.equal(snapshotToGameState({ ...snapshot, choiceMeta:{ screen:'DRINK_DECK' } })!.hand[0].usable, undefined)
})

test('overflow curves protect scout, finishers and two blessings, then shed duplicates', () => {
  simulate(`
    local function score(id,count,rank,mode)
        return discard_value({id=id,rank=rank or 1},count,mode)
    end
    for _,id in ipairs({"INSPECT","DOUBLE_DRINK","BELL_OF_CONFUSION"}) do
        assert(score(id,1) > score("DEVIL_BLESSING",3,4))
    end
    assert(score("DEVIL_BLESSING",2)>score("INSPECT",2))
    assert(score("DEVIL_BLESSING",3)>score("DEVIL_BLESSING",4))
    assert(score("INSPECT",2)>score("INSPECT",3))
    assert(score("BELL_OF_CONFUSION",1,4)>score("BELL_OF_CONFUSION",1))
    assert(score("COOL_OFF",1,4)==-1000 and score("COOL_OFF",1,1,"ACHIEVEMENT")>0)
    return "ok"
  `)
})

test('stack on a known high glass, force it at 99, never bless into a lethal pair', () => {
  let state: GameState = { ...loss, hand: ['DEVIL_BLESSING','DEVIL_BLESSING','DOUBLE_DRINK','BELL_OF_CONFUSION']
    .map(id => ({ id, level: 3 })), cups: [1, 2, 8].map(knownValue => ({ knownValue })), modifiers:[cardThresholds] }
  const pick = () => getLegalActions(state).filter((a): a is CardAction => a.type === 'PLAY_CARD')
    .sort((a,b) => rolloutPriority(state,b)! - rolloutPriority(state,a)!)[0]
  for (let i=0;i<2;i++) {
    assert.equal(pick().cardId, 'DEVIL_BLESSING')
    assert.deepEqual(pick().targets, [2])
    state = applyAction(state,pick())
  }
  assert.equal(state.cups[2].knownValue, 99)
  assert.equal(pick().cardId,'DOUBLE_DRINK')
  assert.deepEqual(pick().targets,[0,1])
  assert.equal(solve(state).rankedActions[0].overDrunkProb, 1)
  const dangerous = { ...state, cups:[2,2,40].map(knownValue => ({ knownValue })) }
  assert.ok(rolloutPriority(dangerous,{ type:'PLAY_CARD', handIndex:0, cardId:'DOUBLE_DRINK', targets:[0,1] })! < 0)
})

test('surplus buys protection against expensive rules and fatal or unpairable decks', () => {
  for (const mode of ['PUSH_WIN','SHOWTIME']) {
    for (const coins of [200,400,500,999]) {
      const rich = coins >= 400
      const state = { ...loss, coins, remainingPool:[1,2,5] }
      for (const id of ['blind','incoming+2','seal','trick-cost']) {
        const choice = adviseFamRuleChoice({ ...state, famRules:[id] }, mode, { screen:'FAM_RULE', rerollCost:coins >= 500 ? 200 : 120 })
        assert.equal(choice.decision, rich ? 'REROLL_FAM_RULE' : 'ACCEPT_FAM_RULE')
      }
      const meta = { screen:'DRINK_DECK' as const, rerollCost:65 }
      assert.equal(adviseDrinkDeckChoice(state,mode,meta).decision, rich ? 'REROLL_DRINKS' : 'KEEP_DRINKS')
      const hand = ['DOUBLE_DRINK','DEVIL_BLESSING','INSPECT'].map(id => ({ id }))
      if (rich) {
        assert.equal(adviseDrinkDeckChoice({ ...state, hand, remainingPool:[2,2,8] }, mode, meta).decision,'REROLL_DRINKS')
        assert.equal(adviseDrinkDeckChoice({ ...state, hand, remainingPool:[1,2,8] }, mode, meta).decision,'KEEP_DRINKS')
      }
    }
  }
})
