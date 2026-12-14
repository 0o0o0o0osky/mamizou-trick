import assert from 'node:assert/strict'
import test from 'node:test'
import { getCard } from '../src/rules/cards.ts'
import { resolveModifiers } from '../src/rules/modifiers.ts'

const coin = getCard('HEAVEN_HELL')!
const card = { id: 'HEAVEN_HELL' } as const
type State = Parameters<typeof coin.targets>[0]
const board = {
  cups: [{ knownValue: 3 }, { knownValue: 1, consumed: true }, { knownValue: null }],
} as State
const controlled = { ...board, modifiers: resolveModifiers(['heaven-hell-control']) }

function outcomes(state: State, level: number, target: readonly number[]) {
  const effects = coin.effects(state, { ...card, level }, target)
  assert.equal(effects.length, 1)
  const chance = effects[0]
  assert.ok(typeof chance !== 'function' && chance.type === 'CHANCE')
  return chance.branches.map(({ probability, effects }) => {
    const discard = effects[0]
    assert.ok(typeof discard !== 'function' && discard.type === 'DISCARD')
    assert.deepEqual(effects, [{ type: 'DISCARD', cupIndex: target[0], replacement: discard.replacement }])
    return { value: discard.replacement, probability }
  })
}

test('ordinary Heaven & Hell keeps one target per available cup and fair odds', () => {
  const targets = coin.targets(board, card)
  assert.deepEqual(targets, [[0], [2]])
  for (const target of [...targets, [0, 1]]) {
    assert.deepEqual(outcomes(board, 4, target), [
      { value: -3, probability: 0.5 }, { value: 9, probability: 0.5 },
    ])
  }
})

test('control offers both aims and retains a miss chance at every level', () => {
  const targets = coin.targets(controlled, card)
  assert.deepEqual(targets, [[0, 0], [0, 1], [2, 0], [2, 1]])
  for (const [index, p] of [0.60, 0.75, 0.88, 0.95].entries()) {
    for (const target of targets) {
      const branches = outcomes(controlled, index + 1, target)
      assert.ok(branches[0].probability < 1)
      assert.deepEqual(branches, [
        { value: target[1] === 0 ? -3 : 9, probability: p },
        { value: target[1] === 0 ? 9 : -3, probability: 1 - p },
      ])
    }
  }
})

test('maximizing survival favors Heaven for self and maximizing Goddess KO favors Hell', () => {
  const aims = coin.targets(controlled, card).filter(([i]) => i === 0)
  function bestAim(self: boolean) {
    // The next drinker is at 8 of 10. Evaluate the two actions by expected payoff.
    const scores = aims.map(target => {
      const score = outcomes(controlled, 3, target).reduce((sum, { value, probability }) => {
        assert.ok(value !== undefined)
        const ko = 8 + value >= 10
        return sum + (self !== ko ? probability : 0)
      }, 0)
      return { target, score }
    })
    return scores.sort((a, b) => b.score - a.score)[0]
  }
  assert.deepEqual(bestAim(true), { target: [0, 0], score: 0.88 })
  assert.deepEqual(bestAim(false), { target: [0, 1], score: 0.88 })
})
