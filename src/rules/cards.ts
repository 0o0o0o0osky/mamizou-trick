import { createRegistry } from '../registry.ts'
import { clampProof, requiredAlcohol } from './fam.ts'
import type { Actor, CardId, CardInstance, GameState, RuleModifier } from './types.ts'

/** The engine resolves observations between steps and stops immediately on KO. */
export type Effect =
  | { readonly type: 'REVEAL', readonly cupIndex: number }
  | { readonly type: 'DRINK', readonly actor: Actor, readonly cupIndex: number, readonly scale?: number }
  | { readonly type: 'DISCARD', readonly cupIndex: number, readonly replacement?: number }
  | { readonly type: 'CHANCE', readonly branches: readonly ChanceBranch[] }
  | ((state: GameState) => GameState)

export interface ChanceBranch {
  readonly probability: number
  readonly effects: readonly Effect[]
}

export interface CardDefinition {
  readonly name?: string
  readonly description?: string
  readonly levelThresholds?: readonly number[]
  /** Legacy spelling accepted for existing plugins. */
  readonly thresholds?: readonly number[]
  readonly endsCardPhase?: boolean
  readonly targets: (state: GameState, card: CardInstance) => readonly (readonly number[])[]
  readonly effects: (state: GameState, card: CardInstance, targets: readonly number[], handIndex?: number) => readonly Effect[]
}

export interface CardMetadata {
  readonly id: CardId
  readonly name: string
  readonly description: string
  readonly levelThresholds: readonly number[]
  readonly endsCardPhase: boolean
}

const registry = createRegistry<CardId, CardDefinition & CardMetadata>()

export function registerCard(id: CardId, definition: CardDefinition): () => void {
  const levelThresholds = definition.levelThresholds ?? definition.thresholds ?? []
  return registry.register(id, {
    ...definition, id, levelThresholds, thresholds: levelThresholds,
    name: definition.name ?? id, description: definition.description ?? definition.name ?? id,
    endsCardPhase: definition.endsCardPhase ?? false,
  })
}

export const getCard = registry.get

/** Serializable metadata without handlers, suitable for CLIs and plugin discovery. */
export function listCards(): CardMetadata[] {
  return registry.list().map(({ id, name, description, levelThresholds, endsCardPhase }) =>
    ({ id, name, description, levelThresholds, endsCardPhase }))
}

function atLevel<T>(card: CardInstance, levels: readonly T[]): T {
  const level = Math.trunc(card.level ?? 1)
  return levels[Math.max(0, Math.min(levels.length, level) - 1)]
}

export function rankMinimum(state: GameState, value: number) {
  return value < 0 ? state.player.maxDrunkenness + value : value
}

export function effectiveCard(state: GameState, card: CardInstance): CardInstance {
  const thresholds = card.rankThresholds
  let level = card.effectiveLevel
  if (level === undefined && thresholds?.length) {
    level = Math.min(card.level ?? 1, thresholds.length)
    while (level > 1 && state.player.drunkenness < requiredAlcohol(state, rankMinimum(state, thresholds[level - 1]))) level--
  }
  return level === undefined ? card : { ...card, level }
}

/** Recheck after each card. The minimum is never spent. */
export const cardThresholds: RuleModifier = {
  id: 'card-thresholds',
  allowsAction(state, action) {
    if (action.type !== 'PLAY_CARD') return true
    const card = state.hand[action.handIndex]
    if (!card) return false
    const thresholds = getCard(action.cardId)?.levelThresholds
    if (card.rankThresholds?.length) return state.player.drunkenness >= requiredAlcohol(state, rankMinimum(state, card.rankThresholds[0]))
    // A bridge-supplied threshold already includes native restrictions.
    const minimum = card.params?.threshold ?? requiredAlcohol(state, thresholds?.length ? atLevel(card, thresholds) : 0)
    return state.player.drunkenness >= minimum
  },
}

export function availableCups(state: GameState): number[] {
  return state.cups.flatMap((cup, i) => cup.consumed ? [] : [i])
}

const singleCup = (state: GameState) => availableCups(state).map(i => [i])
const hidden = (state: GameState) => availableCups(state).filter(i => state.cups[i].knownValue === null)

function chance(p: number, yes: Effect[], no: Effect[] = []): Effect[] {
  if (p === 0) return no
  if (p === 1) return yes
  return [{ type: 'CHANCE', branches: [
    { probability: p, effects: yes }, { probability: 1 - p, effects: no },
  ] }]
}

registerCard('INSPECT', {
  name: '查验 / Check',
  description: '查验 / Reveal a hidden cup, possibly one more',
  levelThresholds: [1, 13, 25, 37],
  targets: state => {
    const pool = state.remainingPool
    const values = pool && 'possibilities' in pool
      ? pool.possibilities.filter(p => p.probability > 0).flatMap(p => p.values) : pool
    return new Set(values).size === 1 ? [] : hidden(state).map(i => [i])
  },
  effects: (state, card, [cupIndex]) => {
    const others = hidden(state).filter(i => i !== cupIndex)
    const reveal: Effect = { type: 'REVEAL', cupIndex }
    if (!others.length) return [reveal]
    // A bonus reveals one uniformly selected, still-hidden cup.
    return [reveal, ...chance(atLevel(card, [0, 0.3, 0.6, 0.9]), [{
      type: 'CHANCE',
      branches: others.map(i => ({
        probability: 1 / others.length, effects: [{ type: 'REVEAL', cupIndex: i }],
      })),
    }])]
  },
})

export function blessingFactor(card: CardInstance) {
  return Math.min(5, Math.max(2, card.params?.multiplier ?? atLevel(card, [2, 3, 4, 5])))
}

registerCard('DEVIL_BLESSING', {
  name: "恶魔的祝福 / Demon's Blessing",
  description: '恶魔的祝福 / Multiply one cup up to 99',
  levelThresholds: [10, 22, 34, 46],
  targets: state => availableCups(state).filter(i => state.cups[i].knownValue !== 99).map(i => [i]),
  effects: (_, card, [index]) => [state => {
      const factor = blessingFactor(card)
    const cup = state.cups[index]
    const boosted = cup.knownValue === null
      ? { ...cup, multiplier: (cup.multiplier ?? 1) * factor }
      : { ...cup, knownValue: clampProof(cup.knownValue * factor) }
    return { ...state, cups: state.cups.with(index, boosted) }
  }],
})

registerCard('DOUBLE_DRINK', {
  name: '双杯双饮 / Double Fist',
  description: '双杯双饮 / Drink two and force the last cup',
  levelThresholds: [2, 14, 26, 38],
  endsCardPhase: true,
  targets: state => {
    const cups = availableCups(state)
    if (cups.length !== 3) return []
    const pairs = cups.map(left => cups.filter(i => i !== left))
    // With water on the table, drinking it first can prevent an otherwise
    // immediate KO. Keep the original pair ordering for ordinary drinks.
    return pairs.flatMap(pair => pair.some(i => (state.cups[i].knownValue ?? 0) < 0)
      ? [pair, pair.toReversed()] : [pair])
  },
  effects: (state, card, [a, b]) => {
    const self = (scale: number): Effect[] => [
      { type: 'DRINK', actor: 'PLAYER', cupIndex: a, scale },
      { type: 'DRINK', actor: 'PLAYER', cupIndex: b, scale },
    ]
    return [
      ...chance(atLevel(card, [0, 0.1, 0.25, 0.5]), self(0.5), self(1)),
      { type: 'DRINK', actor: 'GODDESS', cupIndex: availableCups(state).find(i => i !== a && i !== b)! },
    ]
  },
})

export function bellChance(card: CardInstance) {
  return atLevel(card, [0.5, 0.7, 0.9, 1])
}

registerCard('BELL_OF_CONFUSION', {
  name: '错乱之钟 / Bell of Confusion',
  description: '错乱之钟 / Drink normally, then Fam may take both remaining cups',
  levelThresholds: [10, 22, 34, 46],
  endsCardPhase: true,
  targets: state => availableCups(state).length === 3 ? [[]] : [],
  effects: (_, card) => [s => ({ ...s, bellChance: bellChance(card) })],
})

registerCard('COOL_OFF', {
  name: '冷静 / Cool Off',
  description: '冷静（冰锥）降低醉意，本次闯关永久降低酒量上限 / Cool Off permanently costs capacity',
  levelThresholds: [2, 14, 26, 38],
  targets: state => state.player.drunkenness > 0 ? [[]] : [],
  effects: (_, card) => [state => {
    const player = state.player
    const maxDrunkenness = Math.max(1, player.maxDrunkenness - atLevel(card, [3, 2, 1, 1]))
    return {
      ...state,
      player: {
        ...player, maxDrunkenness,
        drunkenness: Math.max(0, player.drunkenness - (state.famParams?.coolOffAlcoholOverride || atLevel(card, [8, 8, 8, 10]))),
        maxDrunkennessLost: (player.maxDrunkennessLost ?? 0) + player.maxDrunkenness - maxDrunkenness,
      },
    }
  }],
})

registerCard('BREAK_CUP', {
  name: '碎杯破局 / Break',
  description: '碎杯破局 / Destroy a cup and pass the turn',
  endsCardPhase: true,
  targets: singleCup,
  effects: (_, __, [cupIndex]) => [
    { type: 'DISCARD', cupIndex },
    state => ({ ...state, turn: 'GODDESS' }),
  ],
})

export function isDrinkStatus(card: CardInstance) {
  return card.id === 'DEMON_LIVER' || card.id === 'BAD_DRUNK' || card.id === 'DEAD_DRUNK'
}

export function drinkOffset(hand: readonly CardInstance[]) {
  let offset = 0
  for (const card of hand) {
    if (!isDrinkStatus(card) || (card.turnsLeft ?? 2) <= 0) continue
    offset += (card.id === 'DEMON_LIVER' ? -1 : 1) * atLevel(card, [1, 2, 3, 4])
  }
  return offset
}

registerCard('STIMULANT', {
  name: '兴奋剂 / Doping',
  description: '兴奋剂按本轮已饮杯数获得同等级恶魔之肝 / Gain Demon’s Liver stacks',
  levelThresholds: [1, 13, 25, 37],
  targets: state => state.drinksThisRound === 0 ? [] : [[]],
  effects: (_, card) => [state => {
    // Legacy snapshots and manual boards have no history. Model one stack.
    const count = state.drinksThisRound ?? 1
    if (!Number.isSafeInteger(count) || count < 0 || count > 999) throw RangeError('Invalid drink count')
    const stacks = Array.from({ length: count }, () => ({
      id: 'DEMON_LIVER', level: atLevel(card, [1, 2, 3, 4]), turnsLeft: 2,
    }))
    return { ...state, hand: [...state.hand, ...stacks] }
  }],
})

registerCard('DEMON_LIVER', {
  name: "恶魔之肝 / Demon's Liver",
  description: '恶魔之肝在手时，每杯少增加 1–4 点醉意，持续两回合 / Passive drink reduction',
  targets: () => [],
  effects: () => [],
})

registerCard('BAD_DRUNK', {
  name: '烂醉 / Bad Drunk',
  description: '烂醉在手时，每杯多增加 1–4 点醉意，持续两回合 / Passive drink increase',
  targets: () => [],
  effects: () => [],
})

const hasHeavenHellControl = (state: GameState) =>
  state.modifiers?.some(m => m.id === 'heaven-hell-control')

registerCard('HEAVEN_HELL', {
  name: '天堂地狱 / Heaven & Hell',
  description: '天堂地狱 / Replace a cup with water (-3) or hell water (+9)',
  targets: state => hasHeavenHellControl(state)
    ? availableCups(state).flatMap(i => [[i, 0], [i, 1]])
    : singleCup(state),
  effects: (state, card, [cupIndex, aim]) => {
    const controlled = hasHeavenHellControl(state) && (aim === 0 || aim === 1)
    const p = controlled ? atLevel(card, [0.60, 0.75, 0.88, 0.95]) : 0.5
    const hell = controlled && aim === 1
    return chance(p,
      [{ type: 'DISCARD', cupIndex, replacement: hell ? 9 : -3 }],
      [{ type: 'DISCARD', cupIndex, replacement: hell ? -3 : 9 }])
  },
})

// No deck composition is published. By default draw uniformly from the ordinary
// catalog, excluding the reset itself and the two legacy/special cards.
const defaultPool: readonly CardInstance[] = [
  'INSPECT', 'DEVIL_BLESSING', 'DOUBLE_DRINK', 'BELL_OF_CONFUSION', 'COOL_OFF', 'BREAK_CUP', 'HEAVEN_HELL', 'STIMULANT',
].map(id => ({ id }))

function forgetClues(state: GameState): GameState {
  const values: number[] = []
  const cups = state.cups.map(cup => {
    if (cup.consumed || cup.knownValue === null) return cup
    values.push(cup.knownValue)
    return { knownValue: null }
  })
  if (!values.length) return state
  // Return the revealed values to each public posterior without disclosing positions.
  const pool = state.remainingPool
  const add = (rest: readonly number[]) => [...rest, ...values].sort((a,b) => a-b)
  const remainingPool = !pool ? null : 'possibilities' in pool
    ? { possibilities: pool.possibilities.map(p => ({ ...p, values: add(p.values) })) }
    : add(pool)
  return { ...state, cups, remainingPool }
}

registerCard('RESET_SHOT', {
  name: '重置一饮 / Resetting Shot',
  description: '重置一饮重抽手牌并清除查验线索 / Redraw the hand and clear cup clues',
  levelThresholds: [2],
  targets: () => [[]],
  effects: (state, card, _, index = state.hand.indexOf(card)) => {
    const pool = state.cardPool ?? defaultPool
    const effects: Effect[] = [forgetClues]
    const remaining = state.hand.toSpliced(index, 1)
    // Independent draws with replacement, one per remaining slot. Keep the
    // product lazy so sampling a large hand never constructs all possible hands.
    for (let slot = 0; slot < remaining.length && pool.length; slot++) {
      if (isDrinkStatus(remaining[slot])) continue
      effects.push({ type: 'CHANCE', branches: pool.map(draw => ({
        probability: 1 / pool.length, effects: [s => ({ ...s, hand: s.hand.with(slot, draw) })],
      })) })
    }
    return effects.concat(chance(atLevel(card, [0, 0.25]), [
      s => ({ ...s, hand: [...s.hand, { id: 'INSPECT' }] }),
    ]))
  },
})

registerCard('ICE_PICK', {
  name: '冰锥 / Ice Pick',
  description: '降低醉意 / Sober up',
  targets: state => state.player.drunkenness > 0 ? [[]] : [],
  effects: (_, card) => [state => ({
    ...state,
    player: { ...state.player, drunkenness: Math.max(0, state.player.drunkenness - (card.params?.amount ?? 10)) },
  })],
})

registerCard('VOMIT_KISS', {
  name: '呕吐之吻 / Pukey Kiss',
  description: '记录呕吐之吻 / Count Vomit Kiss',
  targets: () => [[]],
  effects: () => [],
})
const builtins = new Set(registry.list())
export function isBuiltinCard(card: CardInstance) {
  const definition = getCard(card.id)
  return definition !== undefined && builtins.has(definition)
}
