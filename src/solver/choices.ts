import { blessingFactor, drinkOffset, effectiveCard } from '../rules/cards.ts'
import { drinkAmount } from '../rules/engine.ts'
import { astaquilaActivation, bonusFactor, famRuleIds, hasRule, trickCost } from '../rules/fam.ts'
import { burstFight } from './combo.ts'
import type { ChoiceScreenMeta, GameState, StrategyMode } from '../rules/types.ts'

const finishers = new Set(['DEVIL_BLESSING', 'DOUBLE_DRINK', 'BELL_OF_CONFUSION', 'HEAVEN_HELL'])

function coinReserve(state: GameState, mode: StrategyMode) {
  if (mode === 'FARM_COINS') return Math.max(120, state.coins - 20)
  const round = state.round ?? 1
  const urgent = round >= 8 || (state.candles ?? 3) <= 1
  if (mode === 'SHOWTIME') return urgent ? 25 : round >= 4 ? 45 : 65
  return urgent ? 40 : round >= 4 ? 75 : 100
}

export function adviseFamRuleChoice(
  state: GameState,
  mode: StrategyMode = 'PUSH_WIN',
  meta?: ChoiceScreenMeta,
): { decision: 'REROLL_FAM_RULE' | 'ACCEPT_FAM_RULE', cost: number, reason: string } {
  const cost = Math.max(0, meta?.rerollCost ?? 0)
  const accept = (reason: string) => ({ decision: 'ACCEPT_FAM_RULE' as const, cost, reason })
  if (meta?.screen !== 'FAM_RULE' || meta.canReroll === false || (meta.rerolledCount ?? 0) >= 1
    || cost > state.coins || (mode !== 'PUSH_WIN' && mode !== 'SHOWTIME')) return accept('接受当前混沌规则')
  const offers = state.suggestedFamSkillIds?.map(id => famRuleIds[id]) ?? state.famRules
  const rules = offers ?? (state.modifiers ?? []).map(m => m.id)
  const danger = new Set(['incoming+2', ...[8,9,12,13,14,15,16,17,18,19].map(id => famRuleIds[id])])
  const dangerous = rules.some(id => danger.has(id)) || (rules.includes('astaquila') &&
    astaquilaActivation(state.goddess).goddess.drunkenness < state.goddess.drunkenness)
  if (!dangerous && rules.some(id => ['double-bonus', 'triple-bonus', 'water-chaser', 'inferno-seven'].includes(id)))
    return accept('保留倍率、低度水或特殊酒加成')
  if (cost === 0) return { decision: 'REROLL_FAM_RULE', cost, reason: '免费更换混沌规则' }
  const limit = state.coins >= 800 ? 300 : state.coins >= 500 ? 200 : state.coins >= 400 ? 120 : 25
  if (dangerous && cost <= Math.min(limit, state.coins - coinReserve(state, mode))) {
    return { decision: 'REROLL_FAM_RULE', cost, reason: `花 ${cost} 币更换不利规则` }
  }
  return accept('省币保留硬币，接受当前规则')
}

export interface DrinkDeckAdvice {
  readonly decision: 'REROLL_DRINKS' | 'KEEP_DRINKS'
  readonly cost: number
  readonly reason: string
}

export type ShelfGoal = 'LOSS' | 'OVERDRUNK_LOSS' | 'COOL_OFF' | 'OVERKILL' | 'FRAGMENT' | 'WIN'

/** Decide whether to click LEFT ("更改" reroll drink deck) or RIGHT ("就是它了" keep deck) on WB_Choise_C. */
export function adviseDrinkDeckChoice(
  state: GameState,
  mode: StrategyMode = 'PUSH_WIN',
  meta?: ChoiceScreenMeta,
  goal?: ShelfGoal,
): DrinkDeckAdvice {
  const canReroll = meta?.canReroll !== false
  const cost = Math.max(0, meta?.rerollCost ?? 0)
  const pool = Array.isArray(state.remainingPool) ? state.remainingPool : []
  if (!canReroll || pool.length === 0 || cost > state.coins) {
    return { decision: 'KEEP_DRINKS', cost, reason: '当前无法换酒，直接开局' }
  }

  const keep = (reason: string): DrinkDeckAdvice => ({ decision: 'KEEP_DRINKS', cost, reason })
  const reroll = (reason: string): DrinkDeckAdvice => ({
    decision: 'REROLL_DRINKS', cost, reason: cost ? `${reason}，花 ${cost} 币换酒` : reason,
  })
  const offset = drinkOffset(state.hand)
  const effectiveRoom = Math.max(1, state.player.maxDrunkenness - state.player.drunkenness - offset)
  const minAlc = Math.min(...pool)
  const maxAlc = Math.max(...pool)
  const avgAlc = pool.reduce((a, b) => a + b, 0) / pool.length
  const lethalCount = pool.filter(v => v >= effectiveRoom).length
  const cards = new Set(state.hand.filter(c => !c.locked && c.usable !== false && state.coins >= trickCost(state)).map(c => c.id))
  const scout = cards.has('INSPECT') || cards.has('BELL_OF_CONFUSION') || cards.has('BREAK_CUP')
  const hasWeaponizeOrScout = scout || cards.has('DEVIL_BLESSING')
    || (cards.has('DOUBLE_DRINK') && minAlc * 2 < effectiveRoom)
  const mitigate = cards.has('HEAVEN_HELL') || cards.has('STIMULANT')
  const hasControlOrMitigate = scout || mitigate || cards.has('VOMIT_KISS')
  const canSurviveAllLethalWithHand = cards.has('BREAK_CUP') || cards.has('VOMIT_KISS')
    || (mitigate && minAlc - 3 < effectiveRoom)
  const count = meta?.rerolledCount ?? 0
  const budget = Math.max(0, state.coins - coinReserve(state, mode))
  const goddessRoom = state.goddess.maxDrunkenness - state.goddess.drunkenness
  const factor = state.famParams?.glassAlcoholApplied ? 1 : hasRule(state, 'double-bonus') ? 2 : bonusFactor(state)
  const goddessFirst = state.turn === 'GODDESS'
  const shelf = meta?.screen === 'DRINK_DECK'
  if (shelf && hasRule(state, famRuleIds[13]) && goal !== 'LOSS' && goal !== 'OVERDRUNK_LOSS') {
    const lethal = pool.every((v, i) => drinkAmount(state, 'PLAYER', i, v) >= state.player.maxDrunkenness - state.player.drunkenness)
    if (lethal || (minAlc > 1 && count < 2 && cost <= Math.min(25, budget)))
      return reroll('恶魔谕令生效，寻找水或低度酒')
    return keep('恶魔谕令下烈酒会降低梵的醉意，保留低度酒或省币')
  }
  if (state.challengeActive && shelf && !goddessFirst && mode === 'PUSH_WIN') {
    // One glass per actor. Spend on lethal shelves, otherwise keep the
    // reserve for capacity and LP, especially in the opening rounds.
    const room = state.player.maxDrunkenness - state.player.drunkenness
    const intake = pool.map((v,i) => drinkAmount(state, 'PLAYER', i, v))
    if (intake.every(n => n >= room)) return reroll('全部酒杯均致死，立即换酒')
    if (intake.some(n => n >= room) && !cards.has('BREAK_CUP') && !cards.has('INSPECT')
      && cost <= (state.candles <= 1 ? 65 : 35)) return reroll('避免挑战模式盲饮致死')
    if (state.coins - cost < 90) return keep('为挑战模式保留酒量升级费用')
  }
  if (mode === 'PUSH_WIN' && shelf && (!goal || goal === 'WIN') && burstFight(state)
    && count < 2 && cost <= 35 && goddessRoom > factor * maxAlc && !meta.hasBlessingDrink) {
    const boost = cards.has('DEVIL_BLESSING') && state.player.drunkenness >= 10
    const control = goddessFirst || cards.has('DOUBLE_DRINK') || cards.has('BELL_OF_CONFUSION')
    const ceiling = state.hand.reduce((v, c) => boost && c.id === 'DEVIL_BLESSING' && c.usable !== false
      ? Math.min(99, v * blessingFactor(effectiveCard(state, c))) : v, maxAlc)
    const canFinish = control && ceiling * factor >= goddessRoom
    // Fam takes two draws when she opens. On our own opener, only chase
    // a stronger shelf with room to take two drinks and unlock the stack.
    if (!canFinish && ((goddessFirst && avgAlc < 7 && effectiveRoom > 5)
      || (!goddessFirst && count === 0 && avgAlc < 5 && effectiveRoom > 16)
      || (boost && control && maxAlc < 5 && effectiveRoom > 9)))
      return reroll('换取可叠加祝福的烈酒')
    if (!goddessFirst && avgAlc > 11 && !mitigate && !(boost && control) && !cards.has('BELL_OF_CONFUSION'))
      return reroll('避开高消耗起手，保留爆发空间')
  }
  if (mode === 'SHOWTIME' && (!meta?.screen || shelf) && (!goal || goal === 'OVERKILL')) {
    const room = state.player.maxDrunkenness - state.player.drunkenness
    const safe = pool.every((v, i) => drinkAmount(state, 'PLAYER', i, v) < room)
    const need = (goddessRoom + 10) / factor
    const finisher = state.hand.some(c => c.usable !== false && finishers.has(c.id))
    const finishing = goddessRoom <= 10 * factor
    const budgetLimit = goal || (finishing && (state.round ?? 0) >= 4)
      ? Math.min(35, budget) : Math.min(25, budget * 0.3)
    if (safe && meta?.hasBlessingDrink) return keep('保留可抽到恶魔祝福的酒单')
    if (shelf && !goal && !goddessFirst && !safe && !cards.has('INSPECT') && !cards.has('BREAK_CUP')
      && count < 2 && cost <= 35) return reroll('避免盲饮致死，保住本轮进度')
    // A normal knockout on the opening draw ends our chance to set up +10.
    // Spend the reserve only if that can happen before we get a turn.
    if (shelf && !goal && goddessFirst && need <= 18 && maxAlc < need && room >= 10 && count < 2 && cost <= 35) {
      const ordinaryFinish = maxAlc * factor >= goddessRoom
      const canSpare = (state.round ?? 1) >= 4 && state.coins - cost >= 15
      if (ordinaryFinish || canSpare) return reroll('女神先饮，换烈酒争取超醉收尾')
    }
    // Without a confirmed shelf (manual advice), require extra headroom
    // and don't count on playing a multiplier before the first draw.
    const canChase = shelf ? goal || cost === 0 || finishing || state.coins >= 150
      : effectiveRoom >= 0.45 * state.player.maxDrunkenness
    if (canChase && (safe && room >= 8 || goddessFirst) && count < 3 && cost <= budgetLimit) {
      if (maxAlc >= need) return keep('保留可打出超醉的烈酒')
      if ((!goddessFirst || shelf) && cards.has('DEVIL_BLESSING') && maxAlc >= 5 && maxAlc * 2 >= need)
        return keep('保留可用祝福超醉收尾的烈酒')
      if (need <= 18 || (finisher && maxAlc < 9 && (goddessRoom <= 25 || maxAlc < 5))
        || (goddessRoom <= 18 * factor && maxAlc < 9)) return reroll('换烈酒争取超醉收尾')
    }
  }
  if (!goddessFirst && meta?.screen === 'DRINK_DECK') {
    const room = state.player.maxDrunkenness - state.player.drunkenness
    const intake = pool.map((v, i) => drinkAmount(state, 'PLAYER', i, v)).sort((a,b) => a-b)
    const low = intake[0], high = intake.at(-1)!
    // Mid-match, an ordinary three-cup deal makes us drink twice. Even a
    // perfect reveal cannot save a pair whose two lowest intakes are lethal.
    if (!goal && mode === 'PUSH_WIN' && state.player.drunkenness > 0 && intake.length === 3
      && low + intake[1] >= room && factor === 1 && goddessRoom > maxAlc
      && !cards.has('BREAK_CUP') && !cards.has('BELL_OF_CONFUSION') && !mitigate
      && count < 2 && cost <= 35)
      return reroll('两杯最低醉意之和仍致死，换酒自救')
    if (goal === 'LOSS') return keep('保留酒单，完成落败路线')
    if (goal === 'COOL_OFF') {
      const cap = state.player.maxDrunkenness
      if (low >= room && !(cards.has('COOL_OFF') && state.player.drunkenness >= 2)
        && !cards.has('BREAK_CUP') && !cards.has('HEAVEN_HELL')) return reroll('避开必败酒单，保留冷静机会')
      // With three capacity only a gauge of two activates rank one.
      // Save paid changes for the final two cuts, including the shelf
      // that will still be on the table after the penultimate Cool Off.
      const needTwo = cap === 3 && state.player.drunkenness < 2 &&
        !intake.some(v => state.player.drunkenness + v === 2)
      if (cap <= 6 && (high >= cap || needTwo) && cost <= 65 && count < 3)
        return reroll('寻找能发动冷静的低度酒')
      if (high >= room && !cards.has('INSPECT') && !cards.has('COOL_OFF') && cost === 0)
        return reroll('免费更换危险酒单')
      if (avgAlc > 9 && cost <= 15 && !meta.hasResetDrink && state.coins >= 100)
        return reroll('避开烈酒，延长冷静抽牌机会')
      return keep('保留利维坦或为最后两次冷静省币')
    }
    if (goal === 'OVERDRUNK_LOSS') {
      if (high >= room + 10) return keep('保留可达超醉线的酒')
      const boost = cards.has('DEVIL_BLESSING') && state.player.drunkenness >= 10
      if (!boost && (low >= room || (room <= 8 && cost <= 35 && count < 3)))
        return reroll('避开普通落败，寻找超醉收尾')
      return keep('保留硬币，等待超醉机会')
    }
    // A locked Kiss, inspection or even a break is no reason to accept
    // certain lethal intake. The quoted available price is authoritative.
    // Ordinary runs still reserve coins on low-proof shelves, where
    // another draw rarely helps a nearly full gauge.
    if (low >= room && mode !== 'FARM_COINS' && (goal || mode !== 'ACHIEVEMENT'
      && (!cost || minAlc >= 10 || state.coins >= 400)))
      return reroll('全部酒杯均致死，立即换酒')
    if (goal === 'FRAGMENT' && cards.has('VOMIT_KISS') && goddessRoom <= 18
      && count < 3 && cost <= Math.min(65, budget)) {
      if (room <= 4) return maxAlc >= goddessRoom || cards.has('DEVIL_BLESSING')
        ? keep('保留可转移的收尾酒') : reroll('寻找可转移的收尾酒')
      if (room <= 18 && (high < room - 4 || low >= room || (high >= room && !cards.has('INSPECT'))))
        return reroll('寻找可安全进入呕吐之吻区间的酒')
    }
    if (goal === 'OVERKILL' && goddessRoom <= 18 * factor && count < 3 && cost <= Math.min(65, budget)) {
      const need = (goddessRoom + 10) / factor
      const combo = cards.has('DEVIL_BLESSING') || cards.has('BELL_OF_CONFUSION')
      if (maxAlc >= need && (high < room || scout)) return keep('保留可达超醉线的酒')
      // Without a multiplier, a strong but sub-margin shelf closes
      // the room. Look for a finisher or a low setup drink.
      if (!combo && (need <= 18 || avgAlc >= goddessRoom / factor))
        return reroll('寻找可超醉收尾的烈酒')
    }
    if (goal && room <= 4 && cards.has('VOMIT_KISS')) return keep('呕吐之吻可转移烈酒')
    if (goal && high >= room && !cards.has('BREAK_CUP') && !cards.has('INSPECT')
      && count < 3 && cost <= Math.min(state.candles <= 1 ? 65 : 35, state.coins))
      return reroll('避免盲饮致死，保住本轮进度')
    // When short on cards, exchange heavy blind openers for more draws.
    // Don't dilute a beneficial rule, a controllable shelf or a finisher.
    if (goal && factor === 1 && goddessRoom > 25 && !scout && !mitigate
      && avgAlc > 7 && count < 2 && cost <= Math.min(35, budget))
      return reroll('换低度酒，保留抽牌机会')
  }
  if (!goddessFirst && (mode === 'PUSH_WIN' || mode === 'SHOWTIME') && state.coins >= 400) {
    const rich = state.coins >= 800
    const limit = rich ? 200 : state.coins >= 500 ? 120 : 65
    const room = state.player.maxDrunkenness - state.player.drunkenness
    const intake = pool.map((v, i) => drinkAmount(state, 'PLAYER', i, v)).sort((a, b) => a - b)
    const combo = cards.has('DEVIL_BLESSING') && cards.has('DOUBLE_DRINK') && state.coins - cost >= 2 * trickCost(state)
    const pair = intake.length === 3 && intake[0] + intake[1] < room
    const scoutable = cards.has('INSPECT') || cards.has('BREAK_CUP')
    const tight = effectiveRoom <= Math.max(6, state.player.maxDrunkenness * 0.2)
    if (cost <= Math.min(limit, budget) && count < (rich ? 5 : 3)) {
      if (intake.some(v => v >= room) && !scoutable) return reroll('暗杯可能致死，缺少查验或碎杯')
      if (combo && (!pair || maxAlc < Math.min(6, goddessRoom))) return reroll('寻找两杯低度酒搭配一杯烈酒')
      if (combo && pair && scoutable) return keep('保留双饮与祝福组合酒单')
      if (intake.filter(v => v >= room).length >= 2 || (tight && intake[1] >= room * 0.65))
        return reroll('醉意余量紧张，换取更安全的酒单')
    }
  }
  if (goddessFirst) {
    if (minAlc * factor >= goddessRoom || avgAlc >= 5) return keep('女神先饮，保留烈酒')
    return cost === 0 && avgAlc < 3.5 ? reroll('女神先饮，免费换掉低度酒') : keep('女神先饮，保留当前酒单')
  }

  const allLethal = minAlc >= effectiveRoom
  if (cost === 0) {
    if (allLethal && !canSurviveAllLethalWithHand) return reroll('这组酒全会超上限，趁免费重刷')
    if (lethalCount >= 2) return cards.has('BREAK_CUP') && pool.length === 3
      ? keep('碎杯破局可控杯，保留酒单') : reroll('两杯以上致死，趁免费换稳妥酒单')
    if (lethalCount === 1) {
      if (hasWeaponizeOrScout) return keep('1 烈 2 稳配合手牌正好做局，不换酒')
      return avgAlc >= effectiveRoom * 0.65 ? reroll('有致死酒且均值偏高，免费重刷') : keep('已有两杯安全酒')
    }
    return !hasWeaponizeOrScout && effectiveRoom >= 8 && avgAlc >= effectiveRoom * 0.72
      ? reroll('均值接近上限且缺少控杯手牌，免费换酒') : keep('三杯均在安全线内，直接开局')
  }

  if (mode === 'FARM_COINS') {
    return lethalCount && effectiveRoom >= 10 && count <= 1 && cost <= Math.min(15, budget)
      ? reroll('换掉致命酒，保留继续刷币的机会') : keep('刷币保留本金')
  }
  if (allLethal) {
    if (canSurviveAllLethalWithHand) return keep('可用手牌化解全烈酒，省币不刷')
    const limit = Math.min(45, Math.max(budget, state.coins - 25))
    return count <= 2 && cost <= limit
      ? reroll('全杯致死且无解牌，紧急自救') : keep('紧急换酒已达次数或费用上限，保留硬币')
  }
  if (lethalCount === 0) return keep('三杯均不致死，稳健省币直接开')
  if (lethalCount === 1) return keep('已有两杯安全酒，省币留着手牌周旋')
  if (hasControlOrMitigate) return keep('手牌可排雷控杯，省下硬币不硬刷')
  return count <= 1 && cost <= Math.min(15, budget * 0.25)
    ? reroll('两杯致死且没有控杯手牌') : keep('换酒费用偏高，保留硬币直接博弈')
}

