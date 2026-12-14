import test from 'node:test'
import assert from 'node:assert/strict'
import { solveRequest } from '../web/astra/server/solver.ts'
import { simulate } from './bridge-simulator.ts'

const board = {
  turn: 'PLAYER' as const, candles: 1, coins: 999, round: 12,
  player: { drunkenness: 46, maxDrunkenness: 54 },
  goddess: { drunkenness: 52, maxDrunkenness: 78 },
  cups: [15,15,15].map(() => ({knownValue:null})), remainingPool: [15,15,15],
  hand: [{ id:'VOMIT_KISS', usable:false, rankThresholds:[-4,-3,-2,-1] }, { id:'BREAK_CUP' }],
}

test('free and affordable paid changes rescue the lethal shelf after earlier rerolls', () => {
  for (const targetEnding of [2,9,10,11]) {
    const change = (coins: number, cost: number, canReroll = true, drunkenness = 46) =>
      solveRequest({ targetEnding, progress:{gameLevel:3}, state:{...board,coins,player:{drunkenness,maxDrunkenness:54}},
        choiceMeta:{screen:'DRINK_DECK',rerollCost:cost,rerolledCount:5,canReroll} }).deckAdvice.decision
    assert.equal(change(0,0), 'REROLL_DRINKS')
    assert.equal(change(999,200), 'REROLL_DRINKS')
    assert.equal(change(65,65,true,39), 'REROLL_DRINKS')
    assert.equal(change(64,65), 'KEEP_DRINKS')
    assert.equal(change(999,0,false), 'KEEP_DRINKS')
  }
})

test('campaign bridge rerolls a replacement lethal shelf at a paid quote only once', () => {
  simulate(`
    outside_ending=function() return 2 end
    runtime.guard_inputs=true
    objects.BP_Drinker_Player_C=object({DrinkerStatus=object({AlcoholCurrent=46,AlcoholMax=54})})
    local now,clicks=10,0
    os.clock=function() return now end
    local w=object({GetAddress=function() return 42 end, UseMoneyCount=0})
    lists.WB_Choise_C={w}
    function game:GetRerollCost(n) return n==0 and 0 or 65 end
    trigger_choice_left=function() clicks=clicks+1 return true end
    trigger_choice_right=function() return true end
    local raw='{"enabled":true,"commandId":12,"paceMs":200,"outOfMatchMode":"all_endings","targetEnding":2}'
    local function visit(value)
      lists.BP_Drink_C={}
      for i=1,3 do table.insert(lists.BP_Drink_C,object({DrinkData=object({Alcohol=value})})) end
      local meta=detect_choice_meta(game)
      build_live_state_json({},meta)
      poll_route_b_command({},meta,raw)
      now=now+1
      poll_route_b_command({},meta,raw)
    end
    visit(12)
    assert(clicks==1)
    visit(15)
    assert(clicks==2)
    visit(15)
    assert(clicks==2)
    progress.CurrentCoins=64
    visit(18)
    assert(clicks==2)
    return "ok"
  `)
})

test('the ending solver recommends the legal cooling play before the compulsory drink', () => {
  const state = {...board, player:{drunkenness:2,maxDrunkenness:3}, hand:[{id:'COOL_OFF',level:1}]}
  assert.equal(solveRequest({state,targetEnding:6,progress:{},cardThresholds:true,
    choiceMeta:{screen:'BEFORE_START'}}).result.bestAction?.type,'PLAY_CARD')
})

test('intentional loss and fragment routes have distinct shelf and card goals', () => {
  const choiceMeta = {screen:'DRINK_DECK',rerollCost:15,canReroll:true} as const
  const solve = (targetEnding: number, room: number) =>
    solveRequest({targetEnding, progress:{gameLevel:3}, choiceMeta,
      state:{...board, player:{drunkenness:54-room,maxDrunkenness:54}}})
  assert.equal(solve(1,8).deckAdvice.decision,'KEEP_DRINKS')
  assert.equal(solve(5,8).deckAdvice.decision,'REROLL_DRINKS')
  assert.equal(solve(5,5).deckAdvice.decision,'KEEP_DRINKS')
  assert.equal(solve(8,4).result.rankedActions.some(({action}) =>
    action.type === 'PLAY_CARD' && action.cardId === 'VOMIT_KISS'),false)
})

test('a guaranteed setup pair requires a surviving reply and a backup', () => {
  const state = {...board, hand:[...board.hand,{id:'DOUBLE_DRINK'}],
    cups:[5,5,5].map(knownValue => ({knownValue})), remainingPool:[],
    player:{drunkenness:41,maxDrunkenness:54},goddess:{drunkenness:62,maxDrunkenness:78}}
  const result = solveRequest({state,targetEnding:9,progress:{gameLevel:3},
    choiceMeta:{screen:'BEFORE_START'}}).result
  assert.ok(result.bestAction?.type === 'PLAY_CARD' && result.bestAction.cardId === 'DOUBLE_DRINK')
})

