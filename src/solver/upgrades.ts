import { createRegistry } from '../registry.ts'
import { getCard } from '../rules/cards.ts'
import type { CardId, CardInstance, RuleModifier, StrategyMode } from '../rules/types.ts'

export type UpgradeOption = { readonly cost?: number } & (
  | { readonly kind: 'UPGRADE_CARD', readonly cardId: CardId, readonly fromLevel: number, readonly toLevel: number }
  | { readonly kind: 'ACQUIRE_CARD', readonly cardId: CardId, readonly level?: number }
  | { readonly kind: 'REMOVE_CARD', readonly cardId: CardId, readonly level?: number }
  | { readonly kind: 'STAT_UPGRADE', readonly stat: 'MAX_DRUNKENNESS' | 'CANDLES' | 'FREE_REROLL' | 'HAND_SIZE', readonly amount: number }
  | { readonly kind: 'SOUL_TRICK', readonly soulId: string, readonly name?: string, readonly tags?: readonly string[] }
)

export interface OutOfMatchContext {
  readonly targetEnding?: number
  readonly coins: number
  readonly candles: number
  readonly maxCandles?: number
  readonly maxDrunkenness: number
  readonly modifiers?: readonly RuleModifier[]
  readonly player?: { readonly maxDrunkenness: number }
  readonly round?: number
  readonly totalRounds?: number
  readonly hand: readonly CardInstance[]
  readonly mode?: StrategyMode
}

export interface UpgradeAdvice {
  readonly option: UpgradeOption
  readonly effect: string
  readonly score: number
}

export interface UpgradePolicyPlugin {
  readonly id: StrategyMode
  /** Pure score override. Return undefined to keep the default score. */
  readonly score: (context: OutOfMatchContext, option: UpgradeOption, baseScore: number) => number | undefined
}

const policies = createRegistry<StrategyMode, UpgradePolicyPlugin>()
export const getUpgradePolicy = policies.get
export function registerUpgradePolicy(policy: UpgradePolicyPlugin): () => void {
  return policies.register(policy.id, policy)
}

// Standard card parameters from rules/cards.ts. Spin control requires the aim modifier.
function cardEffect(id: CardId, level: number) {
  const label = 'Lv' + level
  if (!Number.isInteger(level) || level < 1 || level > 4) return label
  switch (id) {
    case 'STIMULANT': return label + ' −' + level + ' per stack for 2 turns'
    case 'BELL_OF_CONFUSION': return label + ' success ' + [50, 70, 90, 100][level - 1] + '%'
    case 'DEVIL_BLESSING': return label + ' ×' + (level + 1)
    case 'INSPECT': return label + ' double reveal ' + [0, 30, 60, 90][level - 1] + '%'
    case 'HEAVEN_HELL': return label + ' spin control (aimed) ' + [60, 75, 88, 95][level - 1] + '%'
    default: return label
  }
}

function cardValue(c: OutOfMatchContext, id: CardId) {
  const has = (card: CardId) => c.hand.some(item => item.id === card)
  switch (id) {
    case 'BELL_OF_CONFUSION': return c.mode === 'SHOWTIME' || (c.mode ?? 'PUSH_WIN') === 'PUSH_WIN' ? 98 : 80
    case 'DEVIL_BLESSING': return c.mode === 'SHOWTIME' ? 100 : has('DOUBLE_DRINK') || has('BELL_OF_CONFUSION') ? 90 : 64
    case 'STIMULANT': return has('DOUBLE_DRINK') ? 88 : 78
    case 'DOUBLE_DRINK': return has('DEVIL_BLESSING') ? 78 : 52
    case 'INSPECT': return 60
    case 'HEAVEN_HELL': return 48
    case 'COOL_OFF': return 5
    default: return 30
  }
}

function evaluate(c: OutOfMatchContext, o: UpgradeOption): UpgradeAdvice {
  const advice = (effect: string, score: number) => ({ option: o, effect, score })
  const pressure = Math.min(1, Math.max(0, ((c.round ?? 1) - 3) / 3))
  switch (o.kind) {
    case 'STAT_UPGRADE': {
      const { stat, amount } = o
      if (stat === 'CANDLES') {
        const gain = Math.max(0, Math.min(amount, (c.maxCandles ?? Infinity) - c.candles))
        // Capacity pays off over many rounds. In the second half of a push,
        // restore the spare retry while a win still funds the purchase.
        const restore = c.mode === 'PUSH_WIN' && c.candles === 2 && c.round !== undefined
          && c.totalRounds !== undefined && c.round >= c.totalRounds / 2 && c.round < c.totalRounds
        return advice(stat + ' ' + c.candles + ' → ' + (c.candles + gain),
          gain === 0 ? 0 : c.candles <= 1 || restore ? 150 : 35 + 5 * Math.min(gain, 4) + (c.candles === 2 ? 65 : 20) * pressure)
      }
      if (stat === 'MAX_DRUNKENNESS') {
        // Once capacity is healthy, retain one drink reroll for the next finish.
        const saveForFinish = c.mode === 'SHOWTIME' && c.maxDrunkenness >= 54 && c.coins - (o.cost ?? 0) < 15
        return advice(stat + ' ' + c.maxDrunkenness + ' → ' + (c.maxDrunkenness + amount),
          amount <= 0 || saveForFinish ? 0 : 60 + ((c.mode === 'SHOWTIME' || c.mode === 'PUSH_WIN') && amount >= 4 ? 30 : 0)
            + Math.min(25, 200 * amount / Math.max(1, c.maxDrunkenness))
            + pressure * Math.min(32, amount * 8))
      }
      return advice(stat + ' +' + amount, (stat === 'HAND_SIZE' ? 54 : 36) + Math.min(12, amount * 3))
    }
    case 'SOUL_TRICK': return advice('Acquire → ' + (o.name ?? o.soulId), 45)
    case 'UPGRADE_CARD': {
      const { cardId, fromLevel, toLevel } = o
      // Some campaign callers supply the full match state instead of a flat stat.
      const capacity = c.maxDrunkenness ?? c.player?.maxDrunkenness
      const threshold = c.modifiers?.some(m => m.id === 'card-thresholds')
        ? getCard(cardId)?.levelThresholds[toLevel - 1] : undefined
      const locked = threshold !== undefined && capacity !== undefined && threshold >= capacity
      const bonus = cardId === 'BELL_OF_CONFUSION' && toLevel === 4 ? 10
        : cardId === 'INSPECT' && fromLevel === 1 ? 8
        : cardId === 'RESET_SHOT' && fromLevel === 1 ? 70
        : cardId === 'COOL_OFF' && toLevel <= 3 ? 68
        : cardId === 'DOUBLE_DRINK' ? -35 : 0
      // Farmers need tricks before the first dangerous draw.
      const delayed = c.mode === 'FARM_COINS' && threshold !== undefined && threshold > 10
      return advice(cardId + ' ' + cardEffect(cardId, fromLevel) + ' → ' + cardEffect(cardId, toLevel),
        cardValue(c, cardId) + bonus + Math.min(20, 10 * (toLevel - fromLevel - 1))
          - (locked || delayed ? 150 : threshold && threshold >= 25 ? 45 : 0))
    }
    case 'ACQUIRE_CARD':
    case 'REMOVE_CARD': {
      const copies = c.hand.filter(card => card.id === o.cardId).length
      const value = cardValue(c, o.cardId)
      const label = o.cardId + (o.level === undefined ? '' : ' ' + cardEffect(o.cardId, o.level))
      if (o.kind === 'REMOVE_CARD') {
        // Cooling permanently reduces capacity on use. Removing a card cannot restore lost capacity.
        return advice(label + ' → removed', o.cardId === 'COOL_OFF' ? (o.cost && c.hand.length < 6 ? 55 : 95)
          : copies > 1 && value <= 40 && (o.level ?? 1) === 1 ? 72 : -value)
      }
      return advice('Acquire → ' + label, value + 5 * ((o.level ?? 1) - 1) - 10 * copies)
    }
  }
}

/** Affordable offers only, highest score first. Equal scores preserve UI order. */
export function adviseOutOfMatchChoice(c: OutOfMatchContext, options: readonly UpgradeOption[]): UpgradeAdvice[] {
  const policy = getUpgradePolicy(c.mode ?? 'PUSH_WIN')
  const ranked: UpgradeAdvice[] = []
  for (const option of options) {
    if (c.targetEnding === 6 && (
      (option.kind === 'UPGRADE_CARD' || option.kind === 'REMOVE_CARD') && option.cardId === 'COOL_OFF'
      || option.kind === 'STAT_UPGRADE' && option.stat === 'MAX_DRUNKENNESS' && option.amount > 0
    )) continue
    // Save for permanent capacity instead of spending the next purchase
    // on deleting a potential emergency save.
    if (c.targetEnding === 11 && option.kind === 'REMOVE_CARD' && option.cardId === 'COOL_OFF') continue
    const cost = option.cost ?? 0
    if (!Number.isFinite(cost) || cost < 0 || !(cost <= c.coins)) continue
    const advice = evaluate(c, option)
    if (c.targetEnding === 6 && option.kind === 'ACQUIRE_CARD') {
      if (option.cardId === 'COOL_OFF') advice.score = 300 - (option.level ?? 1)
      if (option.cardId === 'RESET_SHOT') advice.score = 200
    }
    if (c.targetEnding === 6 && option.kind === 'SOUL_TRICK') {
      if (/^SOULS_(UNIQUE_ENVY0[1-4]|COMMON_ENVY05)$/.test(option.soulId)) advice.score = 400
      if (/^SOULS_UNIQUE_(DAREKA|ICE)0[1-3]$/.test(option.soulId) || option.soulId === 'SOULS_COMMON_DRUNKARD01') continue
      if (/^SOULS_UNIQUE_(CHARITY|FAITH|JUSTICE|COURAGE|ORDER|PRUDENCE|HOPE)01$/.test(option.soulId)) continue
    }
    // At the coin cap, saving for another offer carries no extra weight.
    const base = advice.score - (c.coins >= 999 ? 0 : c.mode === 'FARM_COINS' ? 1.5 * cost : 10 * cost / Math.max(1, c.coins))
    const score = policy?.score(c, option, base) ?? base
    ranked.push({ ...advice, score })
  }
  return ranked.sort((a, b) => b.score - a.score)
}
