import { canBankCoins, evaluateTerminal, getLegalActions, getOutcomeProbabilities } from '../rules/engine.ts'
import type { ActionEvaluation, GameState, RetreatPolicy, SolverResult, StrategyMode } from '../rules/types.ts'

/** A zero estimate, a banking valuation or a cutoff is not a proof of loss.
 * Require terminal losses on every legal line, including both sides' alternatives. */
function forcedLoss(state: GameState, mode: StrategyMode, depth: number, budget: { left: number }): boolean {
  const terminal = evaluateTerminal(state)
  if (terminal) return terminal === 'PLAYER_LOSS'
  if (!depth || budget.left <= 0) return false
  let any = false
  for (const action of getLegalActions(state, mode)) {
    if (action.type === 'QUIT_TO_TITLE') continue
    for (const outcome of getOutcomeProbabilities(state, action)) {
      if (outcome.probability <= 0) continue
      any = true
      if (--budget.left < 0 || !forcedLoss(outcome.state, mode, depth - 1, budget)) return false
    }
  }
  return any
}

export function withRetreat(state: GameState, mode: StrategyMode, policy: RetreatPolicy | undefined,
  ranked: ActionEvaluation[], depth: number, nodes: number): SolverResult {
  const normal = { bestAction: ranked[0]?.action ?? null, rankedActions: ranked }
  if (!policy || policy === 'off' || !canBankCoins(state)) return normal
  if (mode === 'FARM_COINS' && normal.bestAction?.type === 'QUIT_TO_TITLE') {
    return { ...normal, retreatReason: 'bank' }
  }
  if (policy === 'last_candle' && (state.candles ?? 3) > 1) return normal
  const moves = ranked.filter(row => row.action.type !== 'QUIT_TO_TITLE')
  if (!moves.length || moves.some(row => row.winProb !== 0)
    || !forcedLoss(state, mode, depth, { left: nodes })) return normal
  const action = { type: 'QUIT_TO_TITLE' } as const
  const quit = { action, sampled: false, winProb: 0, overDrunkProb: 0, expectedCoins: state.coins,
    expectedValue: moves[0].expectedValue + 1,
    reasoning: policy === 'last_candle' ? '绝境保命 · 退回标题' : '必败撤退 · 退回标题' }
  return { bestAction: action, rankedActions: [quit, ...moves], retreatReason: policy }
}
