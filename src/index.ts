import { join } from 'node:path'
import {
  listCards,
  listModifiers,
  listStrategies,
  resolveModifiers,
  solve,
} from './api.ts'
import type { ActionExecutor, GameState, StrategyMode } from './api.ts'
import {
  createCliHudExecutor,
  createDecisionFileExecutor,
  formatAdvisorReport,
} from './bridge/actionOutput.ts'
import {
  createFileStateAdapter,
  getDefaultBridgeDir,
  getDefaultStatePath,
} from './bridge/stateWatcher.ts'

function normalizeMode(raw: string): StrategyMode {
  const lower = raw.toLowerCase()
  if (lower === 'farm' || lower === 'farm_coins') return 'FARM_COINS'
  if (lower === 'push' || lower === 'push_win') return 'PUSH_WIN'
  if (lower === 'achievement') return 'ACHIEVEMENT'
  return raw as StrategyMode
}

function parseArgs(argv: readonly string[]) {
  let mode: StrategyMode = 'PUSH_WIN'
  let statePath = getDefaultStatePath()
  let demo = false
  let oracle = false
  let showCards = false
  let showStrategies = false
  let showModifiers = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--demo') demo = true
    else if (arg === '--oracle') oracle = true
    else if (arg === '--list-cards') showCards = true
    else if (arg === '--list-strategies') showStrategies = true
    else if (arg === '--list-modifiers') showModifiers = true
    else if (arg === '--mode' && argv[i + 1]) mode = normalizeMode(argv[++i])
    else if (arg === '--state' && argv[i + 1]) statePath = argv[++i]
  }
  return { mode, statePath, demo, oracle, showCards, showStrategies, showModifiers }
}

function runDemo() {
  console.log('\n[Demo 1] PUSH_WIN — 查验 + 恶魔的祝福 + 双杯双饮 核弹强喂连招\n')
  const doubleDrinkCombo: GameState = {
    turn: 'PLAYER',
    player: { drunkenness: 22, maxDrunkenness: 30 },
    goddess: { drunkenness: 10, maxDrunkenness: 30 },
    cups: [{ knownValue: null }, { knownValue: null }, { knownValue: null }],
    remainingPool: [2, 3, 18],
    hand: [
      { id: 'INSPECT', level: 1 },
      { id: 'DEVIL_BLESSING', level: 2 },
      { id: 'DOUBLE_DRINK', level: 1 },
    ],
    coins: 240,
    candles: 2,
    modifiers: resolveModifiers(['card-thresholds']),
    rewards: { winCoins: 40, overDrunkBonus: 25, lossPenalty: 60 },
  }
  console.log(formatAdvisorReport(doubleDrinkCombo, solve(doubleDrinkCombo, { mode: 'PUSH_WIN', maxDepth: 5 }), 'PUSH_WIN'))

  console.log('\n[Demo 2] PUSH_WIN — 恶魔的祝福 ×2 + 错乱之钟 Lv4 必中核弹强灌\n')
  const bellCombo: GameState = {
    turn: 'PLAYER',
    player: { drunkenness: 46, maxDrunkenness: 60 },
    goddess: { drunkenness: 15, maxDrunkenness: 45 },
    cups: [{ knownValue: 18 }, { knownValue: 4 }, { knownValue: 2 }],
    remainingPool: [],
    hand: [
      { id: 'DEVIL_BLESSING', level: 3 },
      { id: 'BELL_OF_CONFUSION', level: 4 },
    ],
    coins: 500,
    candles: 3,
    modifiers: resolveModifiers(['card-thresholds']),
    rewards: { winCoins: 40, overDrunkBonus: 25, lossPenalty: 60 },
  }
  console.log(formatAdvisorReport(bellCombo, solve(bellCombo, { mode: 'PUSH_WIN', maxDepth: 4 }), 'PUSH_WIN'))

  console.log('\n[Demo 3] FARM_COINS — 高风险/近 999 上限时自动止盈退回标题\n')
  const farmState: GameState = {
    turn: 'PLAYER',
    player: { drunkenness: 26, maxDrunkenness: 30 },
    goddess: { drunkenness: 5, maxDrunkenness: 30 },
    cups: [{ knownValue: 8 }, { knownValue: 12 }],
    remainingPool: [],
    hand: [],
    coins: 960,
    candles: 1,
    rewards: { winCoins: 40, overDrunkBonus: 25, lossPenalty: 200 },
  }
  console.log(formatAdvisorReport(farmState, solve(farmState, { mode: 'FARM_COINS', maxDepth: 4 }), 'FARM_COINS'))
}

function main() {
  const args = parseArgs(process.argv.slice(2))

  if (args.showCards) {
    console.log('Registered Cards:')
    for (const c of listCards()) {
      const thresholds = c.levelThresholds ? ` thresholds=[${c.levelThresholds.join('/')}]` : ''
      const ends = c.endsCardPhase ? ' [endsCardPhase]' : ''
      console.log(`  - ${c.id}: ${c.name ?? c.description}${thresholds}${ends}`)
    }
    return
  }

  if (args.showStrategies) {
    console.log('Registered Strategies:')
    for (const s of listStrategies()) {
      console.log(`  - ${s.id}${s.description ? `: ${s.description}` : ''}`)
    }
    return
  }

  if (args.showModifiers) {
    console.log('Registered Rule Modifiers:')
    for (const m of listModifiers()) {
      console.log(`  - ${m.id}`)
    }
    return
  }

  if (args.demo) {
    runDemo()
    return
  }

  const decisionPath = join(getDefaultBridgeDir(), 'decision.json')
  const source = createFileStateAdapter({
    statePath: args.statePath,
    allowOracle: args.oracle,
    onMetaSnapshot(snapshot) {
      console.log(`[Bridge] Snapshot received (source=${snapshot.source}, phase=${snapshot.phase}).`)
      if (snapshot.note) console.log(`  Note: ${snapshot.note}`)
    },
  })
  const executors: readonly ActionExecutor[] = [
    createCliHudExecutor(5),
    createDecisionFileExecutor(decisionPath),
  ]

  console.log(`[mamizou-trick] Listening via adapter "${source.id}":`)
  console.log(`  State file:    ${args.statePath}`)
  console.log(`  Decision file: ${decisionPath}`)
  console.log(`  Strategy mode: ${args.mode}`)
  console.log(`  Oracle (天眼): ${args.oracle ? 'ENABLED (显式开启)' : 'OFF (公平信息模式)'}`)
  console.log(`  Tip: Run "npm run demo" or "--list-cards" / "--list-strategies"\n`)

  source.subscribe(
    (gameState) => {
      const result = solve(gameState, { mode: args.mode })
      for (const executor of executors) {
        void executor.execute(gameState, result, args.mode)
      }
    },
    (err) => {
      console.error('[Bridge] Error reading state:', err instanceof Error ? err.message : err)
    },
  )
}

main()
