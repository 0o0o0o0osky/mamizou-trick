import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { StateSourceAdapter } from '../plugins/interfaces.ts'
import { resolveModifiers as defaultResolveModifiers } from '../rules/modifiers.ts'
import { clampProof, famRuleIds } from '../rules/fam.ts'
import type { BridgeSnapshot, OraclePayload, GameState, RuleModifier } from '../rules/types.ts'

export type ModifierResolver = (ids: readonly string[] | undefined) => readonly RuleModifier[]

export interface SnapshotNormalizeOptions {
  readonly resolveModifiers?: ModifierResolver
  /** Opt-in 天眼/Oracle mode. Defaults to false (fair-information mode). */
  readonly allowOracle?: boolean
}

export interface WatcherOptions extends SnapshotNormalizeOptions {
  readonly statePath?: string
  readonly pollIntervalMs?: number
  readonly onMetaSnapshot?: (snapshot: BridgeSnapshot) => void
}

export function getDefaultBridgeDir(): string {
  const localAppData = process.env.LOCALAPPDATA ?? process.cwd()
  return join(localAppData, 'PUKEY_GODDESS_SHOT_TRICK', 'Saved', 'PukeyBridge')
}

export function getDefaultStatePath(): string {
  return join(getDefaultBridgeDir(), 'state.json')
}

export function parseBridgeSnapshot(raw: string, statePath: string): BridgeSnapshot {
  const parsed = JSON.parse(raw) as BridgeSnapshot
  if (typeof parsed !== 'object' || parsed === null || typeof parsed.schemaVersion !== 'number') {
    throw new Error(`Invalid BridgeSnapshot schema in ${statePath}`)
  }
  return parsed
}

type Pool = GameState['remainingPool']

// Oracle observations are raw draws, unlike the effective value on a revealed cup.
function removeDraw(pool: Pool, raw: number): Pool {
  if (pool === null) return null
  const priors = 'possibilities' in pool ? pool.possibilities : [{ values: pool, probability: 1 }]
  const matches = priors.flatMap(({ values, probability }) => {
    const count = values.filter(v => v === raw).length
    return count && probability > 0
      ? [{ values: values.toSpliced(values.indexOf(raw), 1), probability: probability * count / values.length }]
      : []
  })
  const total = matches.reduce((sum, p) => sum + p.probability, 0)
  if (!total) throw new Error('天眼度数与剩余池矛盾，请重新同步。')
  if (matches.length === 1) return matches[0].values
  return { possibilities: matches.map(p => ({ ...p, probability: p.probability / total })) }
}

export function prepareCups(state: Pick<GameState, 'cups' | 'remainingPool'>, oracle?: OraclePayload) {
  let remainingPool = state.remainingPool ?? null
  const hidden = state.cups.filter(c => !c.consumed && c.knownValue === null).length
  if (remainingPool !== null) {
    const rows = Array.isArray(remainingPool) ? [{ values: remainingPool, probability: 1 }]
      : 'possibilities' in remainingPool ? remainingPool.possibilities : null
    if (!Array.isArray(rows) || !rows.length || rows.some(row => !Number.isFinite(row?.probability)
        || row.probability < 0 || row.probability > 1)
        || Math.abs(rows.reduce((sum, row) => sum + row.probability, 0) - 1) > 1e-8)
      throw new Error('剩余池概率无效')
    if (rows.some(row => !Array.isArray(row.values) || row.values.length < hidden || !row.values.every(Number.isFinite)))
      throw new Error('快照中的剩余池与暗杯数量不符，请重新同步。')
  }
  const values = oracle?.enabled === true && Array.isArray(oracle.cupValues) ? oracle.cupValues : []
  const cups = state.cups.map(({ knownValue, consumed, multiplier, drinkId }, i) => {
    if (knownValue !== null && !Number.isFinite(knownValue)) throw new Error('酒力无效')
    if (multiplier !== undefined && (!Number.isSafeInteger(multiplier) || multiplier < 1)) throw new Error('倍率无效')
    const raw = values[i]
    if (!consumed && knownValue === null && typeof raw === 'number' && Number.isFinite(raw)) {
      remainingPool = removeDraw(remainingPool, raw)
      return { knownValue: clampProof(raw * (multiplier ?? 1)) }
    }
    return { knownValue, consumed, multiplier,
      ...(knownValue !== null && !consumed && Number.isSafeInteger(drinkId) ? { drinkId } : {}) }
  })
  if (values.length && !cups.some(c => !c.consumed && c.knownValue === null)) remainingPool = []
  return { cups, remainingPool }
}

export function prepareHand(hand: GameState['hand'], screen?: string) {
  return hand.map(card => {
    if (card.locked !== undefined && typeof card.locked !== 'boolean') throw Error('手牌锁定状态无效')
    if (card.usable !== undefined && typeof card.usable !== 'boolean') throw Error('手牌可用性无效')
    if (card.rankThresholds && (card.rankThresholds.length !== 4 || !card.rankThresholds.every(Number.isFinite)))
      throw Error('手牌门槛无效')
    if (screen && screen !== 'BEFORE_START' && card.usable !== undefined) {
      const { usable, ...rest } = card
      return rest
    }
    return card
  })
}

/** Merge the additive hot-reload fields even if a client overrides standard
 * modifiers. A paired suggestion does not activate either offered rule. */
export function prepareFam(state: NonNullable<BridgeSnapshot['state']>, ids = state.modifiers) {
  const params = state.famParams
  if (params !== undefined) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw Error('Invalid famParams')
    for (const [key, v] of Object.entries(params)) {
      if (v === undefined) continue
      const valid = key === 'firstUsedTrick' ? typeof v === 'string'
        : key === 'allowedAlcohols' ? Array.isArray(v) && v.every(Number.isSafeInteger)
        : ['reverseGlassSelect', 'glassAlcoholApplied', 'lockToFirstUsedSkillItemID',
          'requirePlayerAlcoholAtLeastBartender', 'ignoreBaseDrinkMinRate'].includes(key)
          ? typeof v === 'boolean'
          : typeof v === 'number' && Number.isFinite(v) && v >= 0 &&
            (key !== 'trickUseCoinCost' || Number.isSafeInteger(v))
      if (!valid) throw Error('Invalid famParams.' + key)
    }
  }
  for (const list of [state.activeFamSkillIds, state.suggestedFamSkillIds]) {
    if (list !== undefined && (!Array.isArray(list) || !list.every(Number.isSafeInteger))) throw Error('Invalid Fam IDs')
  }
  const active = (state.activeFamSkillIds ?? []).map(id => famRuleIds[id]).filter(Boolean)
  if (params?.reverseGlassSelect) active.push('reverse-glass-select')
  if (params?.trickUseCoinCost) active.push('trick-cost')
  if (state.famModifiers) active.push(...state.famModifiers)
  if (!active.length) return ids
  return [...new Set([...(ids ?? []), ...active])]
}

export function snapshotToGameState(
  snapshot: BridgeSnapshot,
  options: SnapshotNormalizeOptions = {},
): GameState | null {
  const state = snapshot.state
  if (snapshot.phase === 'EXPLORATION_OR_MENU' || !state?.player || !state.goddess ||
      !Array.isArray(state.cups) || !Array.isArray(state.hand)) return null
  const modifiers = (options.resolveModifiers ?? defaultResolveModifiers)(prepareFam(state))
  const result = { ...state, hand: prepareHand(state.hand, snapshot.choiceMeta?.screen), ...prepareCups(state, options.allowOracle === true ? snapshot.oracle : undefined), modifiers }
  Reflect.deleteProperty(result, 'oracle')
  return result
}

export function watchBridgeState(
  onUpdate: (snapshot: BridgeSnapshot, gameState: GameState | null) => void,
  onError: (err: unknown) => void,
  options: WatcherOptions = {},
): () => void {
  const statePath = options.statePath ?? getDefaultStatePath()
  const pollIntervalMs = options.pollIntervalMs ?? 500
  let lastMtimeMs = -1
  let lastRaw = ''

  const tick = () => {
    try {
      if (!existsSync(statePath)) return
      const stat = statSync(statePath)
      if (stat.mtimeMs === lastMtimeMs) return
      const raw = readFileSync(statePath, 'utf8').trim()
      if (!raw || raw === lastRaw) {
        lastMtimeMs = stat.mtimeMs
        return
      }
      const snapshot = parseBridgeSnapshot(raw, statePath)
      lastMtimeMs = stat.mtimeMs
      lastRaw = raw
      const gameState = snapshotToGameState(snapshot, options)
      onUpdate(snapshot, gameState)
    } catch (err) {
      onError(err)
    }
  }

  tick()
  const timer = setInterval(tick, pollIntervalMs)
  return () => clearInterval(timer)
}

/** Built-in StateSourceAdapter backed by the UE4SS JSON snapshot file. */
export function createFileStateAdapter(options: WatcherOptions = {}): StateSourceAdapter {
  return {
    id: options.allowOracle ? 'ue4ss-file-watcher(oracle)' : 'ue4ss-file-watcher',
    subscribe(onState, onError) {
      return watchBridgeState(
        (snapshot, gameState) => {
          if (!gameState) {
            options.onMetaSnapshot?.(snapshot)
            return
          }
          onState(gameState)
        },
        onError,
        options,
      )
    },
  }
}
