import type { Action, GameState, Terminal } from './types.ts'

export const COIN_CAP = 999

export function evaluateTerminal(state: GameState): Terminal | null {
  if (state.terminal) return state.terminal
  if (state.player.drunkenness >= state.player.maxDrunkenness) return 'PLAYER_LOSS'
  const excess = state.goddess.drunkenness - state.goddess.maxDrunkenness
  if (excess >= 10) return 'PLAYER_WIN_OVERDRUNK'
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
  return Math.min(COIN_CAP, Math.max(0, state.coins + delta))
}

export function allowed(state: GameState, action: Action): boolean {
  // Once the table is exhausted, wait for the next deal before playing cards.
  if (action.type === 'PLAY_CARD' && (state.hand[action.handIndex]?.usable === false || state.cardPhaseEnded || !state.cups.some(cup => !cup.consumed))) return false
  return !state.modifiers?.some(rule => rule.allowsAction?.(state, action) === false)
}

export function canBankCoins(state: GameState): boolean {
  return state.turn === 'PLAYER' && !isTerminal(state) && allowed(state, { type: 'QUIT_TO_TITLE' })
}
