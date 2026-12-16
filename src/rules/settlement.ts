import type { Action, GameState, Terminal } from './types.ts'
import { bonusFactor, hasRule, overkillMargin, trickCost } from './fam.ts'
import { cardThresholds } from './cards.ts'

export const COIN_CAP = 999

/** One drink event may include multiple glasses or a redirected drink. */
export function settleFamGauge(state: GameState): GameState {
  const { drunkenness, maxDrunkenness } = state.goddess
  if (!hasRule(state, 'overkill-only-finish') || drunkenness < maxDrunkenness
    || drunkenness >= maxDrunkenness + overkillMargin(state)) return state
  return { ...state, goddess: { ...state.goddess, drunkenness: Math.max(0, maxDrunkenness - 6) } }
}

export function evaluateTerminal(state: GameState): Terminal | null {
  if (state.terminal) return state.terminal
  if (state.player.drunkenness >= state.player.maxDrunkenness) return 'PLAYER_LOSS'
  const excess = state.goddess.drunkenness - state.goddess.maxDrunkenness
  if (excess >= overkillMargin(state)) return 'PLAYER_WIN_OVERDRUNK'
  if (hasRule(state, 'overkill-only-finish')) return null
  return excess >= 0 ? 'PLAYER_WIN' : null
}

export function isTerminal(state: GameState): boolean {
  return evaluateTerminal(state) !== null
}

/** Provisional per-round payouts until the bridge supplies actual stakes. */
export function coinsForOutcome(state: GameState, outcome: Terminal): number {
  const { winCoins = 10, overDrunkBonus = 5, lossPenalty = 10 } = state.rewards ?? {}
  const delta = outcome === 'QUIT_TO_TITLE' ? 0 : outcome === 'PLAYER_LOSS' ? -lossPenalty
    : winCoins + (outcome === 'PLAYER_WIN_OVERDRUNK' ? overDrunkBonus : 0)
  const p = state.famParams
  const factor = delta < 0 ? p?.coinUsedMultiplier ?? bonusFactor(state)
    : (p?.coinGainedMultiplier ?? 1) * (p?.famCoinGainedMultiplier ?? bonusFactor(state))
  return Math.min(COIN_CAP, Math.max(0, state.coins + Math.floor(delta * factor)))
}

export function allowed(state: GameState, action: Action): boolean {
  // Once the table is exhausted, wait for the next deal before playing cards.
  if (action.type === 'PLAY_CARD') {
    const card = state.hand[action.handIndex]
    const p = state.famParams
    if (!card || card.locked || card.usable === false || state.cardPhaseEnded || !state.cups.some(cup => !cup.consumed)
      || state.coins < trickCost(state)) return false
    if (p?.requirePlayerAlcoholAtLeastBartender && state.player.drunkenness < state.goddess.drunkenness) return false
    if (p?.lockToFirstUsedSkillItemID && p.firstUsedTrick && p.firstUsedTrick !== card.id) return false
    if ((hasRule(state, 'brain-fog') || p?.requiredAlcoholAddition || (p?.requiredAlcoholMultiplier ?? 1) !== 1)
      && !hasRule(state, 'card-thresholds') && !cardThresholds.allowsAction!(state, action)) return false
  }
  return !state.modifiers?.some(rule => rule.allowsAction?.(state, action) === false)
}

export function canBankCoins(state: GameState): boolean {
  return state.turn === 'PLAYER' && !isTerminal(state) && allowed(state, { type: 'QUIT_TO_TITLE' })
}
