import { prepareCups, prepareFam, prepareHand } from '../../../src/bridge/stateWatcher.ts'
import { adviseOutOfMatchChoice, type UpgradeOption } from '../../../src/api.ts'
import { adviseDrinkDeckChoice, adviseFamRuleChoice, resolveModifiers, solve } from '../../../src/api.ts'
import type { Action, ActionEvaluation, BridgeSnapshot, ChoiceScreenMeta, GameState, OraclePayload, SolverOptions } from '../../../src/api.ts'
import { drinkActor, famRuleIds, hasRule } from '../../../src/rules/fam.ts'
import { createHash } from 'node:crypto'
import { campaignPick, campaignTable, challengeMode, endingPlan, shelfGoal, skillDraw, wantedCard } from './endings.ts'

export type SolveRequest = {
  state: NonNullable<BridgeSnapshot['state']>
  retreatPolicy?: SolverOptions['retreatPolicy']
  options?: SolverOptions
  mode?: string
  cardThresholds?: boolean
  modifiers?: string[]
  oracle?: OraclePayload
  choiceMeta?: ChoiceScreenMeta
  targetEnding?: number
  progress?: Partial<NonNullable<BridgeSnapshot['outOfMatch']>>
  ownedKeys?: string[]
}

export function upgradeAdvice(state: SolveRequest['state'], mode = 'PUSH_WIN', targetEnding?: number) {
  if (!Array.isArray(state?.hand)) throw new Error('缺少手牌数据')
  const { hand, coins = 0, candles = 0, round } = state
  const options: UpgradeOption[] = []
  const seen = new Set<string>()
  let removedCooling = false
  for (const { id, level = 1 } of hand) {
    if (level < 4 && !seen.has(id)) {
      seen.add(id)
      options.push({ kind: 'UPGRADE_CARD', cardId: id, fromLevel: level, toLevel: level + 1 })
    }
    if (id === 'COOL_OFF' && !removedCooling) {
      options.push({ kind: 'REMOVE_CARD', cardId: id, level })
      removedCooling = true
    }
  }
  options.push({ kind: 'STAT_UPGRADE', stat: 'MAX_DRUNKENNESS', amount: 3 })
  if (candles < 3) options.push({ kind: 'STAT_UPGRADE', stat: 'CANDLES', amount: 1 })
  return adviseOutOfMatchChoice({
    hand, coins, candles, round, mode, targetEnding, maxCandles: 3, maxDrunkenness: state.player?.maxDrunkenness ?? 30,
  }, options)
}

function prepare(request: SolveRequest): GameState {
  const { state, oracle, cardThresholds } = request
  if (!Array.isArray(state?.cups) || !Array.isArray(state.hand) ||
    !['PLAYER', 'GODDESS'].includes(state.turn) ||
    ![state.player, state.goddess].every(d => Number.isFinite(d?.drunkenness) && Number.isFinite(d?.maxDrunkenness) && d.maxDrunkenness > 0) ||
    !Number.isFinite(state.coins) || !Number.isFinite(state.candles ?? 3)) throw new Error('局面数据无效')
  const ids = new Set(request.modifiers ?? state.modifiers ?? [])
  // Some clients label suggested rules as modifiers. They have no active hooks yet.
  const suggested = new Set(state.famRules ?? [])
  if (request.choiceMeta?.screen === 'FAM_RULE' && !state.famRules && !state.activeFamSkillIds) {
    for (const id of ['incoming+2', ...Object.values(famRuleIds)]) {
      if (ids.delete(id)) suggested.add(id)
    }
  }
  if (cardThresholds !== undefined) {
    ids.delete('CARD_THRESHOLDS')
    if (cardThresholds) ids.add('card-thresholds')
    else ids.delete('card-thresholds')
  }
  const candles = state.candles ?? request.progress?.lp ?? (state.challengeActive || challengeMode(request) ? 0 : 3)
  const result = { ...state, candles, ...(suggested.size ? { famRules: [...suggested] } : {}),
    hand: prepareHand(state.hand, request.choiceMeta?.screen), ...prepareCups(state, oracle), modifiers: resolveModifiers(prepareFam(state, [...ids])) }
  Reflect.deleteProperty(result, 'oracle')
  return result
}

// Heaven/Hell's second argument is a face, not a cup.
function blindTargets(state: GameState, action: Action) {
  if (action.type === 'QUIT_TO_TITLE') return false
  const indices = action.type === 'DRINK' ? [action.cupIndex]
    : action.cardId === 'HEAVEN_HELL' ? action.targets.slice(0, 1) : action.targets
  return indices.length > 0 && indices.every(i => {
    const cup = state.cups[i]
    return cup?.knownValue === null && !cup.consumed && (cup.multiplier ?? 1) === 1
  })
}

function pickBlindTie(state: GameState, ranked: readonly ActionEvaluation[], top: ActionEvaluation | undefined, hash: number) {
  if (!top || !blindTargets(state, top.action)) return top
  const first = top.action
  const ties = ranked.filter(row => {
    const a = row.action
    if (a.type !== first.type || !blindTargets(state, a)) return false
    if (a.type === 'PLAY_CARD' && first.type === 'PLAY_CARD'
      && (a.cardId !== first.cardId || a.handIndex !== first.handIndex || a.targets.length !== first.targets.length
        || (a.cardId === 'HEAVEN_HELL' && a.targets[1] !== first.targets[1]))) return false
    return Math.abs(row.expectedValue - top.expectedValue) <= 1e-12
      && Math.abs(row.winProb - top.winProb) <= 1e-12
      && Math.abs(row.overDrunkProb - top.overDrunkProb) <= 1e-12
  })
  return ties.length > 1 ? ties[hash % ties.length] : top
}

function turnHash(state: GameState) {
  const pool = state.remainingPool
  const signature = JSON.stringify([state.round, state.match, state.cups.filter(c => !c.consumed).length,
    state.hand.length, state.player.drunkenness, state.goddess.drunkenness,
    Array.isArray(pool) ? [...pool].sort((a, b) => a - b) : pool])
  return createHash('sha256').update(signature).digest().readUInt32LE()
}


export function solveRequest(request: SolveRequest) {
  // An active challenge takes precedence over a queued story objective.
  const challenge = challengeMode(request)
  if (challenge) request = { ...request, targetEnding: 11 }
  const board = prepare(request)
  const state = campaignTable(request, challenge ? { ...board, challengeActive: true } : board)
  const options = { ...request.options, ...endingPlan(request, state) }
  const limits = { maxDepth: 32, rollouts: 16384, maxBranches: 1024, maxNodesPerAction: 100000 }
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const n = options[key]
    if (n !== undefined && (!Number.isSafeInteger(n) || n < 1 || n > limits[key])) throw new Error('搜索参数超出范围：' + key)
  }
  const mode = options.mode ?? request.mode ?? 'PUSH_WIN'
  const start = performance.now()
  const screen = request.choiceMeta?.screen
  const window = !screen || screen === 'BEFORE_START' || (screen === 'NONE' && state.cardPhaseEnded)
  const retreatPolicy = window ? request.retreatPolicy ?? options.retreatPolicy ?? 'off' : 'off'
  const solved = solve(state, { ...options, mode, retreatPolicy })
  let result = solved
  let drink = solved.rankedActions.find(row => row.action.type === 'DRINK')
  if (options.seed === undefined) {
    const hash = turnHash(state)
    const ranked = solved.rankedActions
    drink = pickBlindTie(state, ranked, drink, hash)
    const best = pickBlindTie(state, ranked, ranked[0], hash)
    if (best && best !== ranked[0]) {
      const rankedActions = [...ranked]
      rankedActions[ranked.indexOf(best)] = rankedActions[0]
      rankedActions[0] = best
      result = { ...solved, rankedActions, bestAction: best.action }
    }
  }
  // An ending may require a card the win-only evaluator would conserve.
  // Use only a legal candidate with the solver's own hand index and targets.
  const hunt = wantedCard(request) === 'COOL_OFF'
  // On the three-room route let SHOWTIME save a scout or a forced
  // drink for a +10 finish instead of unconditionally playing it now.
  const saveCombo = mode === 'SHOWTIME' && request.targetEnding === 2
  const needsScout = request.progress && screen === 'BEFORE_START' && state.hand.some(c => c.id === 'INSPECT')
    && !saveCombo
    && state.cups.every(c => c.knownValue === null) && !hunt && result.bestAction?.type === 'DRINK'
    && (!challenge || state.player.maxDrunkenness - state.player.drunkenness <= 15)
    && (result.rankedActions[0]?.winProb ?? 0) < 1
  // Below 10 the multiplier is locked. A safe opening pair also draws
  // another drink's skill and leaves the strongest glass for Fam.
  const opening = request.progress && mode === 'SHOWTIME' && !saveCombo && state.player.drunkenness < 10
    && state.player.maxDrunkenness >= 35 && state.goddess.maxDrunkenness - state.goddess.drunkenness > 25
    && state.cups.length === 3 && state.cups.every(c => (c.multiplier ?? 1) === 1 && (c.knownValue ?? 0) <= 9)
    && Array.isArray(state.remainingPool) && state.remainingPool.every(v => v <= 9)
  const scoutPair = opening && state.hand.some(c => c.id === 'DOUBLE_DRINK')
    && state.cups.every(c => c.knownValue === null)
  const wanted = [!hunt && wantedCard(request), (needsScout || scoutPair) && 'INSPECT',
    opening && 'DOUBLE_DRINK']
    .find(id => id && result.rankedActions.some(({ action }) => action.type === 'PLAY_CARD' && action.cardId === id))
  // These campaign shortcuts presume that the selector drinks and that
  // leaving the highest proof for Fam helps. Use actual search otherwise.
  const standard = drinkActor(state, 'PLAYER') === 'PLAYER' && !hasRule(state, famRuleIds[13])
    && !hasRule(state, famRuleIds[17]) && !hasRule(state, famRuleIds[14])
  if (standard && wanted && screen === 'BEFORE_START' && result.bestAction?.type !== 'QUIT_TO_TITLE') {
    const rows = result.rankedActions
    const use = rows.find(row => row.action.type === 'PLAY_CARD' && row.action.cardId === wanted)
    if (use) result = { ...result, bestAction: use.action, rankedActions: [use, ...rows.filter(row => row !== use)] }
  }
  if (standard && result.bestAction?.type === 'DRINK' && !state.kiss) {
    const index = skillDraw(request, state)
    const rows = result.rankedActions
    const draw = rows.find(r => r.action.type === 'DRINK' && r.action.cupIndex === index)
    if (draw && draw.winProb > 0 && (!challenge || draw.winProb >= rows[0].winProb)) {
      drink = draw
      result = { ...result, bestAction: draw.action, rankedActions: [draw, ...rows.filter(r => r !== draw)] }
    }
  }
  // A legal cooling cut resolves the capacity event before a forced drink.
  const cooling = hunt && result.rankedActions.some(({action}) => action.type === 'PLAY_CARD' && action.cardId === 'COOL_OFF')
  const pick = standard && window && (cooling || result.bestAction?.type !== 'QUIT_TO_TITLE') && campaignPick(request, state, result.rankedActions)
  if (pick) {
    if (pick.action.type === 'DRINK') drink = pick
    result = { ...result, retreatReason: undefined, bestAction: pick.action, rankedActions: [pick, ...result.rankedActions.filter(r => r !== pick)] }
  }
  const deckAdvice = adviseDrinkDeckChoice(state, mode, request.choiceMeta, shelfGoal(request, state))
  const famAdvice = adviseFamRuleChoice(state, mode, request.choiceMeta)
  const bestDrink = drink?.action
  const bestDrinkCupIndex = bestDrink?.type === 'DRINK' ? bestDrink.cupIndex : 0
  return { result, state, mode, deckAdvice, famAdvice, bestDrinkCupIndex, elapsedMs: performance.now() - start }
}
