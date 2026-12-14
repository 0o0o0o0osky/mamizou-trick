import type { registerCard, CardDefinition } from '../rules/cards.ts'
import type { registerModifier } from '../rules/modifiers.ts'
import type { GameState, RuleModifier, SolverResult, StrategyMode } from '../rules/types.ts'
import type { registerStrategy, StrategyPlugin } from '../solver/strategies.ts'

/** A watcher, socket, OCR reader or replay decoder emits normalized public
 * states. Keep hidden values null and resolve modifier IDs before delivery.
 * The returned function stops the subscription and releases its resources. */
export interface StateSourceAdapter {
  readonly id: string
  subscribe(onState: (state: GameState) => void, onError: (error: unknown) => void): () => void
}

/** A HUD or JSON writer can present the full ranking. An automation adapter
 * should act only on a non-null bestAction for the matching player turn. */
export interface ActionExecutor {
  readonly id: string
  execute(state: GameState, result: SolverResult, mode: StrategyMode): void | Promise<void>
}

/** The public API module itself satisfies this interface. Each registration
 * returns a disposer that restores the previous binding. */
export interface PluginHost {
  readonly registerCard: typeof registerCard
  readonly registerModifier: typeof registerModifier
  readonly registerStrategy: typeof registerStrategy
}

/** A bundle may declare its contributions for discovery. Its register method
 * installs them through the host and may return a single teardown function. */
export interface SolverPlugin {
  readonly id: string
  readonly version?: string
  readonly cards?: Readonly<Record<string, CardDefinition>>
  readonly modifiers?: readonly RuleModifier[]
  readonly strategies?: readonly StrategyPlugin[]
  register(host: PluginHost): void | (() => void)
}

/** UI terminology overrides so fan skins can localize concepts (e.g. 蜡烛 -> 残机). */
export interface SkinCopy { readonly [key: string]: string | SkinCopy }

export interface SkinLabels {
  readonly playerCode?: string
  readonly playerName?: string
  readonly goddessCode?: string
  readonly goddessName?: string
  readonly coins?: string
  readonly candles?: string
  readonly overDrunk?: string
  readonly loading?: string
  readonly standbyHint?: string
}

/** Relative PNG/WebP/SVG asset paths inside `web/astra/skins/<id>/` (or external URLs). */
export interface SkinAssets {
  readonly emblem?: string | null
  readonly backdrop?: string | null
  readonly vortex?: string | null
  readonly oracleOpen?: string | null
  readonly oracleClosed?: string | null
  readonly cupFull?: string | null
  readonly cupEmpty?: string | null
  readonly bottle?: string | null
  readonly coins?: string | null
  readonly candles?: string | null
  readonly cards?: Readonly<Record<string, string | null>>
}

/** Declarative skin pack manifest (`web/astra/skins/<id>/skin.json`). */
export interface SkinManifest {
  readonly schemaVersion: 1
  readonly id: string
  readonly name: string
  readonly author?: string
  readonly description?: string
  readonly baseTheme?: 'minimal' | 'hell-bar' | 'geidontei'
  readonly particles?: 'vortex' | 'leaves' | 'none'
  readonly copy?: SkinCopy
  readonly locales?: Readonly<Record<string, SkinCopy>>
  readonly labels?: SkinLabels
  readonly spells?: Readonly<Record<string, string>>
  readonly cardSpells?: Readonly<Record<string, string>>
  readonly cardNames?: Readonly<Record<string, string>>
  readonly themeVars?: Readonly<Record<string, string>>
  readonly assets?: SkinAssets
}
