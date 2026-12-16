import type { Actor, GameState } from './types.ts'

// DA_MainGameRule references 1–9 and 11–19. Reverse is an independent flag.
export const famRuleIds: Readonly<Record<number, string>> = {
  1: 'double-bonus', 2: 'triple-bonus', 3: 'water-chaser', 4: 'hellspirytus',
  5: 'inferno-seven', 6: 'astaquila', 7: 'chaos-trick', 8: 'sudden-death',
  9: 'brain-fog', 11: 'armageddon', 12: 'restriction', 13: 'fam-drink-reduces-alcohol',
  14: 'overkill-only-finish', 15: 'hangover', 16: 'blind',
  17: 'player-max-down-unless-stronger', 18: 'seal', 19: 'trick-cost',
}

export function hasRule(state: GameState, id: string) {
  return state.modifiers?.some(m => m.id === id) === true
}

/** ID 6 is an activation event, not an on-drink trigger. Only use this
 * projection before accepting an offer. Live DrinkData already has the proof. */
export function astaquilaActivation(goddess: GameState['goddess']) {
  const drunkenness = Math.trunc(goddess.drunkenness / 2)
  return { goddess: { ...goddess, drunkenness }, drink: { drinkId: 120, knownValue: drunkenness } }
}

export function drinkActor(state: GameState, selector: Actor) {
  return (state.famParams?.reverseGlassSelect ?? hasRule(state, 'reverse-glass-select'))
    ? selector === 'PLAYER' ? 'GODDESS' : 'PLAYER' : selector
}

export function bonusFactor(state: GameState) {
  // Existing plugins can supply their own effects under these legacy names.
  const rule = state.modifiers?.find(m => !m.modifyDrink && (m.id === 'double-bonus' || m.id === 'triple-bonus'))
  return rule?.id === 'triple-bonus' ? 3 : rule ? 2 : 1
}

export function clampProof(value: number) {
  return Math.max(-99, Math.min(99, value))
}

export function trickCost(state: GameState) {
  // GetTrickUseCoinCost already includes the difficulty and spend multipliers.
  return state.famParams?.trickUseCoinCost ?? (state.modifiers?.some(m => m.id === 'trick-cost' && !m.afterAction)
    ? Math.round(100 * (state.famParams?.coinUsedMultiplier ?? bonusFactor(state))) : 0)
}

export function requiredAlcohol(state: GameState, base: number) {
  const p = state.famParams
  const extra = p?.requiredAlcoholAddition ?? (hasRule(state, 'brain-fog') ? 20 : 0)
  return Math.ceil(base * (p?.requiredAlcoholMultiplier ?? 1)) + extra
}

export function overkillMargin(state: GameState) {
  return state.famParams?.overkillAlcoholMargin ?? 10
}

export function famRoom(state: GameState) {
  return state.goddess.maxDrunkenness - state.goddess.drunkenness +
    (hasRule(state, 'overkill-only-finish') ? overkillMargin(state) : 0)
}
