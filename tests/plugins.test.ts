import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as api from '../src/api.ts'
import type { CardAction, GameState, RuleModifier, SolverPlugin, StrategyPlugin } from '../src/api.ts'

function game(cups: readonly (number | null)[], overrides: Partial<GameState> = {}): GameState {
  return {
    turn: 'PLAYER', coins: 100, candles: 1, hand: [],
    player: { drunkenness: 0, maxDrunkenness: 10 },
    goddess: { drunkenness: 0, maxDrunkenness: 10 },
    cups: cups.map(knownValue => ({ knownValue })), remainingPool: [],
    ...overrides,
  }
}

function play(state: GameState, id: string, ...targets: number[]): CardAction {
  const action = api.getLegalActions(state).find(a =>
    a.type === 'PLAY_CARD' && a.cardId === id && a.targets.join() === targets.join())
  assert.ok(action?.type === 'PLAY_CARD', 'Expected legal ' + id)
  return action
}

function near(actual: number, expected: number, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' should be near ' + expected)
}

test('public catalog exposes thresholds and timing, with opt-in enforcement at every level', () => {
  const catalog = api.listCards()
  assert.equal(catalog.length, 13)
  assert.deepEqual(catalog.map(c => c.name.split(' / ')[0]).sort(),
    ['查验','双杯双饮','冷静','恶魔的祝福','错乱之钟','碎杯破局','兴奋剂','天堂地狱','呕吐之吻','重置一饮','恶魔之肝','烂醉','冰锥'].sort())
  assert.deepEqual(JSON.parse(JSON.stringify(catalog)), catalog)
  for (const metadata of catalog) {
    assert.ok(metadata.name && metadata.description)
    assert.equal(metadata.endsCardPhase, ['DOUBLE_DRINK', 'BELL_OF_CONFUSION', 'BREAK_CUP'].includes(metadata.id))
  }
  for (const [id, levels] of Object.entries({
    INSPECT: [1, 13, 25, 37], DEVIL_BLESSING: [10, 22, 34, 46],
    DOUBLE_DRINK: [2, 14, 26, 38], BELL_OF_CONFUSION: [10, 22, 34, 46],
    COOL_OFF: [2, 14, 26, 38], RESET_SHOT: [2],
  })) {
    assert.deepEqual(catalog.find(c => c.id === id)?.levelThresholds, levels)
    for (const [i, minimum] of levels.entries()) {
      const s = game([null, null, 2], {
        hand: [{ id, level: i + 1 }], remainingPool: [5, 9],
        player: { drunkenness: minimum - 1, maxDrunkenness: 60 },
      })
      const action = api.getLegalActions(s).find(a => a.type === 'PLAY_CARD')
      assert.ok(action)
      const gated = { ...s, modifiers: api.resolveModifiers(['card-thresholds']) }
      assert.ok(api.getLegalActions(gated).every(a => a.type !== 'PLAY_CARD'))
      assert.throws(() => api.applyAction(gated, action), /Illegal/)
      const ready = { ...gated, player: { ...s.player, drunkenness: minimum } }
      assert.ok(api.getLegalActions(ready).some(a => a.type === 'PLAY_CARD'))
    }
  }
})

test('solver finds a guaranteed Lv4 blessing and bell over-drunk win and settles once', () => {
  const s = game([1, 2, 9], {
    player: { drunkenness: 46, maxDrunkenness: 60 },
    goddess: { drunkenness: 0, maxDrunkenness: 35 },
    modifiers: api.resolveModifiers(['card-thresholds']),
    hand: [{ id: 'BELL_OF_CONFUSION', level: 4 }, { id: 'DEVIL_BLESSING', level: 4 }],
  })
  const [best] = api.solve(s).rankedActions
  assert.deepEqual(best.action, play(s, 'DEVIL_BLESSING', 2))
  assert.equal(best.sampled, false)
  assert.equal(best.winProb, 1)
  assert.equal(best.overDrunkProb, 1)
  const boosted = api.applyAction(s, best.action)
  assert.equal(boosted.cups[2].knownValue, 45)
  assert.equal(boosted.player.drunkenness, 46)
  const bell = api.solve(boosted).bestAction
  assert.ok(bell?.type === 'PLAY_CARD' && bell.cardId === 'BELL_OF_CONFUSION')
  const used = api.applyAction(boosted, bell)
  const drank = api.applyAction(used, { type: 'DRINK', cupIndex: 0 })
  const end = api.applyAction(drank, { type: 'DRINK', cupIndex: 1 }, {}, () => 0)
  assert.equal(end.terminal, 'PLAYER_WIN_OVERDRUNK')
  assert.equal(end.coins, 115)
  assert.equal(end.coins, best.expectedCoins)
  assert.equal(end.player.drunkenness, 47)
  assert.equal(s.cups[2].knownValue, 9)
})

test('stacked blessings cap a hidden cup at 99 and an early bell KO skips the next cup', () => {
  let s = game([null, null, 1], {
    hand: [{ id: 'DEVIL_BLESSING', level: 4 }, { id: 'DEVIL_BLESSING', level: 4 },
      { id: 'BELL_OF_CONFUSION', level: 4 }],
    remainingPool: [4, 5],
  })
  for (let i = 0; i < 2; i++) s = api.applyAction(s, play(s, 'DEVIL_BLESSING', 0))
  assert.deepEqual(api.getCupValueDistribution(s, 0), [{ value: 99, probability: 1 }])
  const used = api.applyAction(s, play(s, 'BELL_OF_CONFUSION'))
  const drank = api.applyAction(used, { type: 'DRINK', cupIndex: 2 })
  const end = api.applyAction(drank, { type: 'DRINK', cupIndex: 0 })
  assert.equal(end.goddess.drunkenness, 99)
  assert.deepEqual(end.cups[1], { knownValue: null })
  assert.equal(end.cardUses?.DEVIL_BLESSING, 2)
})

test('bell failure and success both close card play until the player drinks', () => {
  for (const [i, failure] of [0.5, 0.3, 0.1, 0].entries()) {
    const s = game([1, 2, 3], { hand: [{ id: 'BELL_OF_CONFUSION', level: i + 1 }, { id: 'VOMIT_KISS' }] })
    const bell = play(s, 'BELL_OF_CONFUSION')
    assert.throws(() => api.applyAction(s, { ...bell, targets: [1, 2] }), /Illegal/)
    const used = api.applyAction(s, bell)
    assert.ok(api.getLegalActions(used).every(a => a.type === 'DRINK'))
    assert.equal(used.goddess.drunkenness, 0)
    const drank = api.applyAction(used, { type: 'DRINK', cupIndex: 0 })
    assert.equal(drank.player.drunkenness, 1)
    const branches = [...api.getOutcomeProbabilities(drank, { type: 'DRINK', cupIndex: 1 })]
    assert.equal(branches.length, failure ? 2 : 1)
    for (const { state, probability } of branches) {
      const success = state.goddess.drunkenness === 5
      near(probability, success ? 1 - failure : failure)
      assert.equal(state.turn, 'PLAYER')
      assert.equal(api.availableCups(state).length, success ? 0 : 1)
      assert.equal(state.bellChance, undefined)
    }
  }
})

test('INSPECT reveals its target exactly, with one uniform bonus reveal and no replacement', () => {
  for (const [i, bonus] of [0, 0.3, 0.6, 0.9].entries()) {
    const s = game([null, null, null], { hand: [{ id: 'INSPECT', level: i + 1 }], remainingPool: [1, 2, 3] })
    const branches = [...api.getOutcomeProbabilities(s, play(s, 'INSPECT', 1))]
    const visible = [0, 0, 0]
    for (const { state, probability } of branches) {
      const seen = state.cups.flatMap(({ knownValue }, index) => {
        if (knownValue === null) return []
        visible[index] += probability
        return [knownValue]
      })
      assert.ok(Array.isArray(state.remainingPool))
      assert.deepEqual([...seen, ...state.remainingPool].sort(), [1, 2, 3])
    }
    near(visible[0], bonus / 2)
    near(visible[1], 1)
    near(visible[2], bonus / 2)
  }
})

test('DOUBLE_DRINK rolls once for both personal cups and never halves the forced cup', () => {
  for (const [i, half] of [0, 0.1, 0.25, 0.5].entries()) {
    const s = game([5, 7, 20], { hand: [{ id: 'DOUBLE_DRINK', level: i + 1 }] })
    const action = play(s, 'DOUBLE_DRINK', 0, 1)
    const outcomes = [...api.getOutcomeProbabilities(s, action)]
    near(outcomes.find(o => o.state.terminal === 'PLAYER_LOSS')!.probability, 1 - half)
    const win = outcomes.find(o => o.state.terminal === 'PLAYER_WIN_OVERDRUNK')
    near(win?.probability ?? 0, half)
    if (win) {
      assert.equal(win.state.player.drunkenness, 6)
      assert.equal(win.state.goddess.drunkenness, 20)
    }
  }
})

test('COOL_OFF lowers current and run maximum, clamps both, and rechecks remaining thresholds', () => {
  for (const [i, loss] of [3, 2, 1, 1].entries()) {
    const s = game([3], {
      hand: [{ id: 'COOL_OFF', level: i + 1 }, { id: 'DEVIL_BLESSING', level: 4 }],
      player: { drunkenness: 46, maxDrunkenness: 50 }, modifiers: [api.cardThresholds],
    })
    const cooled = api.applyAction(s, play(s, 'COOL_OFF'))
    assert.equal(cooled.player.drunkenness, i === 3 ? 36 : 38)
    assert.equal(cooled.player.maxDrunkenness, 50 - loss)
    assert.ok(api.getLegalActions(cooled).every(a => a.type === 'DRINK'))
    assert.equal(api.applyAction(cooled, { type: 'DRINK', cupIndex: 0 }).player.maxDrunkenness, 50 - loss)
  }
  const s = game([0], { player: { drunkenness: 1, maxDrunkenness: 2 }, hand: [{ id: 'COOL_OFF' }] })
  const cooled = api.applyAction(s, play(s, 'COOL_OFF'))
  assert.equal(cooled.player.drunkenness, 0)
  assert.equal(cooled.player.maxDrunkenness, 1)
})

test('solver avoids wasting capacity on a small reduction but cools to survive a lethal drink', () => {
  const s = game([0], { player: { drunkenness: 1, maxDrunkenness: 10 }, hand: [{ id: 'COOL_OFF' }] })
  const [drink, cool] = api.solve(s).rankedActions
  assert.equal(drink.action.type, 'DRINK')
  assert.ok(drink.expectedValue > cool.expectedValue)
  const danger = { ...s, player: { ...s.player, drunkenness: 8 }, cups: [{ knownValue: 6 }] }
  assert.deepEqual(api.solve(danger).bestAction, play(danger, 'COOL_OFF'))
  const guaranteed = game([1, 4, 20], {
    player: danger.player, hand: [{ id: 'COOL_OFF' }, { id: 'BELL_OF_CONFUSION', level: 4 }],
  })
  const best = api.solve(guaranteed).bestAction
  assert.ok(best?.type === 'PLAY_CARD' && best.cardId === 'BELL_OF_CONFUSION')
})

test('reserve both cooling cards for emergencies in exact and sampled play', () => {
  for (const id of ['COOL_OFF','ICE_PICK']) {
    const s = game([null, null], {
      remainingPool: [1, 9], player: { drunkenness: 8, maxDrunkenness: 10 }, hand: [{ id }],
    })
    for (const mode of ['PUSH_WIN','SHOWTIME','FARM_COINS','ACHIEVEMENT']) {
      for (const maxBranches of [1, 48]) {
        const result = api.solve(s, { mode, maxBranches, rollouts: 32 })
        assert.notEqual(result.bestAction?.type, 'PLAY_CARD')
        assert.deepEqual(result.rankedActions.at(-1)?.action, play(s, id))
      }
    }
    const goal = { cardWeights: { [id]: 10 } }
    assert.deepEqual(api.solve(s, { mode: 'ACHIEVEMENT', goal }).bestAction, play(s,id))
    const lethal = { ...s, remainingPool: [4,6] }
    assert.deepEqual(api.solve(lethal, { mode: 'SHOWTIME', maxBranches: 1 }).bestAction, play(lethal,id))
    const doomed = { ...s, remainingPool: [98,99] }
    assert.equal(api.solve(doomed, { maxDepth: 1 }).bestAction?.type, 'DRINK')
    const safe = { ...lethal, hand: [{id}, {id:'BREAK_CUP'}] }
    assert.notDeepEqual(api.solve(safe).bestAction, play(safe,id))
  }
})

test('Doping grants levelled passive stacks for two player turns, never heals or reduces Goddess intake', () => {
  const s = game([6,3,1,3,5], {
    drinksThisRound: 2, hand: [{id:'STIMULANT',level:2}], player: {drunkenness:2,maxDrunkenness:20},
  })
  const protectedState = api.applyAction(s,play(s,'STIMULANT'))
  assert.equal(protectedState.hand.length,2)
  assert.ok(protectedState.hand.every(c => c.id === 'DEMON_LIVER' && c.level === 2))
  assert.ok(api.getLegalActions(protectedState).every(a => a.type === 'DRINK'))
  assert.deepEqual(protectedState.player,s.player)
  let current = protectedState
  for (let cupIndex = 0; cupIndex < 5; cupIndex++) {
    current = api.applyAction(current,{type:'DRINK',cupIndex})
    assert.equal(current.player.drunkenness, [4,4,4,4,9][cupIndex])
  }
  assert.equal(current.drinksThisRound,5)
  assert.equal(current.goddess.drunkenness,6)
  assert.deepEqual(current.hand,[])
  const water = game([-3],{...s, cups:[{knownValue:-3}], hand:protectedState.hand})
  assert.equal(api.applyAction(water,{type:'DRINK',cupIndex:0}).player.drunkenness,0)
  const offset = game([4],{hand:[{id:'DEMON_LIVER',level:1},{id:'BAD_DRUNK',level:3}]})
  assert.equal(api.applyAction(offset,{type:'DRINK',cupIndex:0}).player.drunkenness,6)
})

test('reset returns inspected clues to the public pool and keeps status cards', () => {
  const s = game([null,null,null],{
    remainingPool:[3,6,9], hand:[{id:'INSPECT'},{id:'RESET_SHOT'},{id:'DEMON_LIVER'}],
  })
  const inspected = api.applyAction(s,play(s,'INSPECT',1),{1:6})
  const reset = api.applyAction(inspected,play(inspected,'RESET_SHOT'))
  assert.deepEqual(reset.hand,[{id:'DEMON_LIVER'}])
  assert.deepEqual(reset.cups,s.cups)
  assert.deepEqual(reset.remainingPool,s.remainingPool)
})

test('DOUBLE_DRINK can take water first to avoid a knockout before the forced cup', () => {
  const s = game([10, -3, 20], {
    hand: [{ id: 'DOUBLE_DRINK' }], player: { drunkenness: 2, maxDrunkenness: 12 },
  })
  assert.equal(api.applyAction(s, play(s, 'DOUBLE_DRINK', 0, 1)).terminal, 'PLAYER_LOSS')
  assert.deepEqual(api.solve(s).bestAction, play(s, 'DOUBLE_DRINK', 1, 0))
})

test('BREAK_CUP saves a player facing a lethal cup and passes without drinking', () => {
  const s = game([99], { hand: [{ id: 'BREAK_CUP' }] })
  const best = api.solve(s).bestAction
  assert.deepEqual(best, play(s, 'BREAK_CUP', 0))
  const next = api.applyAction(s, best!)
  assert.equal(next.turn, 'GODDESS')
  assert.equal(next.cups[0].consumed, true)
  assert.equal(next.player.drunkenness, 0)
  assert.equal(api.isTerminal(next), false)
  assert.throws(() => api.applyAction(next, { type: 'DRINK', cupIndex: 0 }), /unavailable/)
})

test('discarding or replacing a hidden cup does not reveal its raw value', () => {
  for (const id of ['BREAK_CUP', 'HEAVEN_HELL']) {
    const s = game([null, null], { remainingPool: [1, 99], hand: [{ id }] })
    const outcomes = [...api.getOutcomeProbabilities(s, play(s, id, 0))]
    assert.equal(outcomes.length, id === 'BREAK_CUP' ? 1 : 2)
    for (const { state } of outcomes) {
      const values = api.getCupValueDistribution(state, 1)
      assert.deepEqual(new Map(values.map(o => [o.value, o.probability])), new Map([[1, 0.5], [99, 0.5]]))
      assert.deepEqual(api.applyAction(state, { type: 'DRINK', cupIndex: 1 }, { 1: 1 }).remainingPool, [])
    }
  }
})

test('HEAVEN_HELL gives equal chances of -3 and +9, with explicit sampling and a zero floor', () => {
  const s = game([99], { player: { drunkenness: 2, maxDrunkenness: 10 }, hand: [{ id: 'HEAVEN_HELL' }] })
  const action = play(s, 'HEAVEN_HELL', 0)
  const outcomes = [...api.getOutcomeProbabilities(s, action)]
  assert.deepEqual(outcomes.map(o => [o.state.cups[0].knownValue, o.probability]), [[-3, 0.5], [9, 0.5]])
  assert.throws(() => api.applyAction(s, action), /sample/)
  assert.throws(() => api.applyAction(s, action, {}, () => 2), /sample/)
  for (const [i, { state }] of outcomes.entries()) {
    assert.deepEqual(api.applyAction(s, action, {}, () => i), state)
    const end = api.applyAction(state, { type: 'DRINK', cupIndex: 0 })
    assert.equal(end.player.drunkenness, i ? 11 : 0)
  }
  const settings = { maxBranches: 1, seed: 19, rollouts: 1024 }
  const sampled = api.solve(s, settings)
  assert.deepEqual(sampled, api.solve(s, settings))
  assert.equal(sampled.rankedActions[0].sampled, true)
  near(sampled.rankedActions[0].winProb, api.solve(s).rankedActions[0].winProb, 0.04)
})

test('RESET_SHOT redraws remaining slots independently and Lv2 adds a 25% bonus INSPECT', () => {
  for (const level of [1, 2]) {
    const s = game([9], {
      hand: [{ id: 'ICE_PICK' }, { id: 'RESET_SHOT', level }, { id: 'VOMIT_KISS' }],
      cardPool: [{ id: 'BREAK_CUP' }, { id: 'COOL_OFF', level: 3 }],
    })
    const outcomes = [...api.getOutcomeProbabilities(s, play(s, 'RESET_SHOT'))]
    assert.equal(outcomes.length, level === 1 ? 4 : 8)
    let bonus = 0
    for (const { state, probability } of outcomes) {
      assert.ok(state.hand.slice(0, 2).every(c => s.cardPool!.includes(c)))
      assert.equal(state.cardUses?.RESET_SHOT, 1)
      if (state.hand.length === 3) {
        assert.equal(state.hand[2].id, 'INSPECT')
        bonus += probability
      }
    }
    near(bonus, level === 2 ? 0.25 : 0)
    near(outcomes.reduce((sum, o) => sum + o.probability, 0), 1)
    assert.equal(s.hand[1].id, 'RESET_SHOT')
  }
})

test('a custom strategy filters actions, ranks them, and explains both exact and sampled scores', t => {
  const strategy: StrategyPlugin = {
    id: 'PREFER_STRONG',
    allowsAction: (_, a) => a.type === 'DRINK' && a.cupIndex !== 2,
    evaluate: state => ({ ...api.evaluatePosition(state), expectedValue: state.player.drunkenness }),
    formatReason: score => 'Intake ' + score.expectedValue,
  }
  const dispose = api.registerStrategy(strategy)
  t.after(dispose)
  assert.equal(api.getStrategy(strategy.id), strategy)
  assert.ok(api.listStrategies().includes(strategy))
  const state = game([1, 4, 8, 2], { hand: [{ id: 'VOMIT_KISS' }] })
  for (const maxBranches of [1, 48]) {
    const result = api.solve(state, { mode: strategy.id, maxBranches, maxDepth: 2 })
    assert.equal(result.rankedActions.length, 3)
    assert.equal(result.rankedActions[0].sampled, maxBranches === 1)
    assert.deepEqual(result.bestAction, { type: 'DRINK', cupIndex: 1 })
    assert.equal(result.rankedActions[0].reasoning, 'Intake 4')
  }
  dispose()
  assert.throws(() => api.solve(state, { mode: strategy.id }), /Unknown strategy/)
})

test('named modifiers resolve in order and restore prior bindings on disposal', t => {
  const double: RuleModifier = { id: 'double', modifyDrink: (_, __, ___, value) => value * 2 }
  const plus: RuleModifier = { id: 'plus', modifyDrink: (_, __, ___, value) => value + 1 }
  t.after(api.registerModifier(double))
  t.after(api.registerModifier(plus))
  assert.ok(api.listModifiers().includes(plus))
  assert.deepEqual(api.resolveModifiers(undefined), [])
  assert.equal(api.getModifier('card-thresholds'), api.cardThresholds)
  assert.throws(() => api.resolveModifiers(['missing']), /Unknown modifier/)
  const state = game([2], { modifiers: api.resolveModifiers(['plus', 'double']) })
  assert.equal(api.applyAction(state, { type: 'DRINK', cupIndex: 0 }).player.drunkenness, 6)
  const undo = api.registerModifier({ id: 'double' })
  assert.notEqual(api.getModifier('double'), double)
  undo()
  assert.equal(api.getModifier('double'), double)
})

test('the public API hosts a plugin with legacy threshold metadata and a custom finisher', t => {
  const plugin: SolverPlugin = {
    id: 'test-bundle',
    cards: { FINISH: { thresholds: [3], endsCardPhase: true, targets: () => [[]], effects: () => [] } },
    register(host) { return host.registerCard('FINISH', this.cards!.FINISH) },
  }
  const dispose = plugin.register(api)
  assert.ok(dispose)
  t.after(dispose)
  const s = game([1], {
    hand: [{ id: 'FINISH' }, { id: 'VOMIT_KISS' }], modifiers: [api.cardThresholds],
    player: { drunkenness: 3, maxDrunkenness: 10 },
  })
  assert.deepEqual(api.getCard('FINISH')?.levelThresholds, [3])
  const next = api.applyAction(s, play(s, 'FINISH'))
  assert.deepEqual(api.getLegalActions(next), [{ type: 'DRINK', cupIndex: 0 }])
})
