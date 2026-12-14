import assert from 'node:assert/strict'
import test from 'node:test'
import {
  adviseOutOfMatchChoice as rank, getUpgradePolicy, registerUpgradePolicy,
  type OutOfMatchContext, type UpgradeOption,
} from '../src/solver/upgrades.ts'

const context: OutOfMatchContext = { coins: 100, candles: 3, maxCandles: 4, maxDrunkenness: 40, hand: [] }
const upgrade = (cardId: string, fromLevel = 1, toLevel = fromLevel + 1): UpgradeOption =>
  ({ kind: 'UPGRADE_CARD', cardId, fromLevel, toLevel })
const bell = upgrade('BELL_OF_CONFUSION', 3)
const devil = upgrade('DEVIL_BLESSING')
const inspect = upgrade('INSPECT')
const capacity = { kind: 'STAT_UPGRADE', stat: 'MAX_DRUNKENNESS', amount: 3 } as const

test('Bell reliability beats reveal and capacity in both offensive modes', () => {
  for (const mode of ['PUSH_WIN', 'SHOWTIME']) {
    const [best] = rank({ ...context, mode }, [capacity, inspect, devil, bell])
    assert.equal(best.option, bell)
    assert.match(best.effect, /90% → Lv4 success 100%/)
    assert.ok(best.score > rank({ ...context, mode: 'FARM_COINS' }, [bell])[0].score)
  }
  for (const [i, percent] of [70, 90, 100].entries()) {
    assert.ok(rank(context, [upgrade('BELL_OF_CONFUSION', i + 1)])[0].effect.endsWith(percent + '%'))
  }
  assert.match(rank(context, [inspect])[0].effect, /0% → .*30%/)
  assert.match(rank(context, [upgrade('HEAVEN_HELL', 1, 3)])[0].effect, /60% → .*88%/)
  assert.match(rank(context, [upgrade('HEAVEN_HELL', 1, 4)])[0].effect, /60% → .*95%/)
})

test('either finisher makes Devil preferable to capacity', () => {
  assert.equal(rank(context, [devil, capacity])[0].option, capacity)
  for (const id of ['DOUBLE_DRINK', 'BELL_OF_CONFUSION']) {
    const [best] = rank({ ...context, hand: [{ id }] }, [capacity, devil])
    assert.equal(best.option, devil)
    assert.match(best.effect, /×2 → Lv2 ×3/)
  }
})

test('purge cooling first, then excess low-impact cards', () => {
  const remove = (cardId: string): UpgradeOption => ({ kind: 'REMOVE_CARD', cardId })
  const options = [remove('INSPECT'), remove('RESET_SHOT'), remove('COOL_OFF')]
  const hand = ['INSPECT', 'RESET_SHOT', 'RESET_SHOT', 'COOL_OFF'].map(id => ({ id }))
  assert.deepEqual(rank({ ...context, hand }, options).map(a => a.option), [...options].reverse())
})

test('emergency candles saturate at the cap and respect the budget', () => {
  const heal = { kind: 'STAT_UPGRADE', stat: 'CANDLES', amount: 5, cost: 100 } as const
  const low = { ...context, candles: 1 }
  assert.equal(rank(low, [bell, heal])[0].effect, 'CANDLES 1 → 4')
  assert.equal(rank({ ...low, coins: 99 }, [bell, heal])[0].option, bell)
  assert.equal(rank({ ...context, candles: 4 }, [heal, capacity])[0].option, capacity)
  assert.deepEqual(rank(low, [{ ...heal, cost: 101 }]), [])
  const pick = { kind: 'ACQUIRE_CARD', cardId: 'DEVIL_BLESSING', cost: 999 } as const
  assert.equal(rank({ ...context, coins: 999 }, [inspect, { ...pick, level: 3 }])[0].option.kind, 'ACQUIRE_CARD')
})

test('plugins override strategy without changing facts or seeing unaffordable choices', () => {
  const id = 'SOUL_TEST'
  const soul = { kind: 'SOUL_TRICK', soulId: 'a', name: 'A' } as const
  const dispose = registerUpgradePolicy({ id, score: (_, option) => {
    assert.equal(option.cost, undefined)
    return option.kind === 'SOUL_TRICK' ? 200 : undefined
  } })
  try {
    assert.equal(getUpgradePolicy(id)?.id, id)
    const result = rank({ ...context, mode: id }, [bell, soul, { ...soul, cost: 101 }])
    assert.deepEqual(result[0], { option: soul, score: 200, effect: 'Acquire → A' })
    assert.equal(result.length, 2)
  } finally {
    dispose()
  }
  assert.equal(getUpgradePolicy(id), undefined)
  assert.equal(rank({ ...context, mode: id }, [bell, soul])[0].option, bell)
})
