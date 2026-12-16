import assert from 'node:assert/strict'
import test from 'node:test'
import { getLegalActions, type GameState } from '../src/api.ts'
import { campaignTable, skillDraw, wantedCard } from '../web/astra/server/endings.ts'
import { solveRequest } from '../web/astra/server/solver.ts'

const state: GameState = {
  turn: 'PLAYER', player: { drunkenness: 24, maxDrunkenness: 54 },
  goddess: { drunkenness: 65, maxDrunkenness: 78 }, candles: 2, coins: 999,
  hand: [{ id: 'DEVIL_BLESSING', level: 4, effectiveLevel: 2 }, { id: 'DOUBLE_DRINK' }],
  cups: [1,9,5].map(knownValue => ({knownValue})), remainingPool: [],
}
const progress = { gameLevel: 3, iceCount: 3, lustSoul: true, lustOwned: true }
const choose = (targetEnding: number, board: GameState) => solveRequest({
  targetEnding, state: board, progress, choiceMeta: { screen: 'BEFORE_START' },
  options: { maxDepth: 3, rollouts: 32 },
}).result.bestAction

test('room visit forces the glass that reaches the ten-point margin', () => {
  assert.deepEqual(choose(2,state), {type:'PLAY_CARD', cardId:'DEVIL_BLESSING',handIndex:0,targets:[1]})
  const boosted = {...state, cups:[1,27,5].map(knownValue => ({knownValue})), hand:state.hand.slice(1)}
  assert.deepEqual(choose(2,boosted), {type:'PLAY_CARD', cardId:'DOUBLE_DRINK',handIndex:0,targets:[0,2]})
})

test('the stair route can stack blessings but never spends capacity to lose', () => {
  const board = {...state, hand:[state.hand[0],state.hand[0],{id:'COOL_OFF'}]}
  const trip = {targetEnding:5,state:board,progress}
  assert.ok(!getLegalActions(campaignTable(trip,board)).some(a=>a.type==='PLAY_CARD' && a.cardId==='COOL_OFF'))
  const action = choose(5,board)
  assert.ok(action?.type==='PLAY_CARD' && action.cardId==='DEVIL_BLESSING' && action.targets[0]===1)
  assert.deepEqual(choose(5,{...board,cups:[1,45,5].map(knownValue=>({knownValue}))}),{type:'DRINK',cupIndex:1})
})

test('only missing fragments for 09 and 10 justify seeking a revealed Kiss', () => {
  const board = {...state, hand:[], cups:[{knownValue:5,drinkId:90},{knownValue:1,drinkId:70}]}
  for (let targetEnding=1; targetEnding<=11; targetEnding++) {
    const request = {targetEnding,state:board,progress}
    const fragment = targetEnding === 9 || targetEnding === 10
    assert.equal(wantedCard(request) === 'VOMIT_KISS', fragment)
    assert.equal(skillDraw(request,board) === 1, fragment)
    if (fragment) {
      assert.equal(wantedCard({...request,progress:{...progress,kissPlayed:true}}),undefined)
      assert.equal(wantedCard({...request,ownedKeys:['KEY_GODDESS_FRAGMENT']}),undefined)
      assert.equal(wantedCard({...request,progress:{...progress,ownedKeys:['KEY_GODDESS_FRAGMENT']}}),undefined)
    }
    assert.equal(skillDraw({...request,progress:{...progress,achievedEndings:[targetEnding]}},board),-1)
  }
  assert.equal(skillDraw({targetEnding:2,state:board,progress},board),0)
})

const kiss = {id:'VOMIT_KISS', rankThresholds:[-4,-3,-2,-1], usable:false}

test('reserve Blessing only while waiting for a missing fragment with Kiss in hand', () => {
  const board = {...state, hand:[state.hand[0],kiss]}
  for (const targetEnding of [9,10]) {
    const canBless = (s: GameState, ownedKeys: string[] = [], kissPlayed = false) =>
      getLegalActions(campaignTable({targetEnding,state:s,progress:{...progress,kissPlayed},ownedKeys},s))
        .some(a => a.type === 'PLAY_CARD' && a.cardId === 'DEVIL_BLESSING')
    assert.equal(canBless(board),false)
    assert.equal(canBless({...board,player:{drunkenness:50,maxDrunkenness:54}}),true)
    assert.equal(canBless(state),true)
    assert.equal(canBless(board,['KEY_GODDESS_FRAGMENT']),true)
    assert.equal(canBless(board,[],true),true)
  }
})
test('live 31/54 vs 47/78 never takes the 15 over two fives, including the committed drink and fallback', () => {
  const board = {...state, round:12, match:10, player:{drunkenness:31,maxDrunkenness:54},
    goddess:{drunkenness:47,maxDrunkenness:78}, modifiers:['card-thresholds'],
    cups:[{knownValue:15},{knownValue:null},{knownValue:null}],remainingPool:[5,5],hand:[kiss]}
  for (const targetEnding of [2,9,10]) {
    for (const cardPhaseEnded of [true,false]) {
      const answer = solveRequest({targetEnding, progress, state:{...board,cardPhaseEnded},
        choiceMeta:{screen:cardPhaseEnded?'NONE':'BEFORE_START'}})
      assert.notEqual(answer.bestDrinkCupIndex,0)
      assert.notDeepEqual(answer.result.bestAction,{type:'DRINK',cupIndex:0})
    }
    const before = {...board,cups:Array(3).fill({knownValue:null}),remainingPool:[5,5,5],
      hand:[state.hand[0],kiss]}
    if (targetEnding === 2) assert.equal(choose(2,before)?.type,'DRINK')
    const near = {...board,player:{drunkenness:35,maxDrunkenness:54},goddess:state.goddess}
    assert.notDeepEqual(choose(targetEnding,near),{type:'DRINK',cupIndex:0})
  }
})

test('fragment route uses an unboosted safe setup with backup and activates in band', () => {
  const board = {...state, player:{drunkenness:45,maxDrunkenness:54},
    hand:[{id:'BREAK_CUP'},kiss],cups:[1,5,15].map(knownValue=>({knownValue}))}
  assert.deepEqual(choose(9,board),{type:'DRINK',cupIndex:1})
  for (const drunkenness of [50,51,52,53]) {
    const ready = {...board,player:{drunkenness,maxDrunkenness:54},hand:[{...kiss,usable:true}]}
    assert.deepEqual(choose(10,ready),{type:'PLAY_CARD',cardId:'VOMIT_KISS',handIndex:0,targets:[]})
  }
})
