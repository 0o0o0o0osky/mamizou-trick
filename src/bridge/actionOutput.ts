import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ActionExecutor } from '../plugins/interfaces.ts'
import type { Action, GameState, SolverResult, StrategyMode } from '../rules/types.ts'

interface DecisionPayload {
  readonly schemaVersion: 1
  readonly timestamp: number
  readonly mode: StrategyMode
  readonly bestAction: Action | null
  readonly topActions: SolverResult['rankedActions']
}

function formatActionShort(action: Action): string {
  if (action.type === 'QUIT_TO_TITLE') return 'QUIT_TO_TITLE (退回标题，本轮进度未存盘)'
  if (action.type === 'DRINK') return `DRINK cup #${action.cupIndex + 1}`
  const targets = action.targets.length > 0
    ? ` -> [${action.targets.map(i => `#${i + 1}`).join(', ')}]`
    : ''
  return `PLAY ${action.cardId} (hand #${action.handIndex + 1})${targets}`
}

export function formatAdvisorReport(
  state: GameState,
  result: SolverResult,
  mode: StrategyMode,
  topK = 5,
): string {
  const lines: string[] = []
  const cupsText = state.cups
    .map((c, idx) => {
      if (c.consumed) return `#${idx + 1}:[已喝]`
      const mult = c.multiplier && c.multiplier > 1 ? `×${c.multiplier}` : ''
      return `#${idx + 1}:${c.knownValue === null ? `?${mult}` : `${c.knownValue}`}`
    })
    .join('  ')

  const handText = state.hand.length === 0
    ? '(空)'
    : state.hand.map((c, i) => `[${i + 1}] ${c.id}${c.level ? ` Lv${c.level}` : ''}`).join(', ')

  lines.push('============================================================')
  lines.push(` MAMIZOU-TRICK | Mode: ${mode} | Turn: ${state.turn}`)
  lines.push('------------------------------------------------------------')
  lines.push(` 玩家醉意: ${state.player.drunkenness}/${state.player.maxDrunkenness}  |  女神醉意: ${state.goddess.drunkenness}/${state.goddess.maxDrunkenness}`)
  lines.push(` 硬币: ${state.coins}/999  |  残机(蜡烛): ${state.candles}`)
  lines.push(` 桌面酒杯: ${cupsText}`)
  lines.push(` 当前手牌: ${handText}`)
  lines.push('------------------------------------------------------------')

  if (!result.bestAction) {
    lines.push(' 当前无合法操作（对局已结束或非己方回合）。')
  } else {
    lines.push(` >>> 推荐最优动作: ${formatActionShort(result.bestAction)}`)
    lines.push('')
    lines.push(' 候选排序 (Top ' + Math.min(topK, result.rankedActions.length) + '):')
    for (const [idx, item] of result.rankedActions.slice(0, topK).entries()) {
      const rank = idx + 1
      lines.push(`  ${rank}. ${formatActionShort(item.action)}`)
      lines.push(`     ${item.reasoning} | EV=${item.expectedValue.toFixed(2)}`)
    }
  }
  lines.push('============================================================')
  return lines.join('\n')
}

function writeDecisionFile(
  decisionPath: string,
  mode: StrategyMode,
  result: SolverResult,
): void {
  const payload: DecisionPayload = {
    schemaVersion: 1,
    timestamp: Math.floor(Date.now() / 1000),
    mode,
    bestAction: result.bestAction,
    topActions: result.rankedActions.slice(0, 5),
  }
  mkdirSync(dirname(decisionPath), { recursive: true })
  writeFileSync(decisionPath, JSON.stringify(payload, null, 2), 'utf8')
}

/** Built-in ActionExecutor that prints the bilingual advisor HUD to stdout. */
export function createCliHudExecutor(topK = 5): ActionExecutor {
  return {
    id: 'cli-hud',
    execute(state, result, mode) {
      console.log(formatAdvisorReport(state, result, mode, topK))
    },
  }
}

/** Built-in ActionExecutor that persists ranked decisions to decision.json. */
export function createDecisionFileExecutor(decisionPath: string): ActionExecutor {
  return {
    id: 'decision-json-writer',
    execute(_state, result, mode) {
      writeDecisionFile(decisionPath, mode, result)
    },
  }
}
