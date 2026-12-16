export type RetreatPolicy = 'off' | 'last_candle' | 'always'
export type Actor = 'PLAYER' | 'GODDESS'
export type StrategyMode = 'FARM_COINS' | 'PUSH_WIN' | 'SHOWTIME' | 'ACHIEVEMENT' | (string & {})
export type Terminal = 'PLAYER_WIN' | 'PLAYER_WIN_OVERDRUNK' | 'PLAYER_LOSS' | 'QUIT_TO_TITLE'

export interface Drinker {
  readonly drunkenness: number
  readonly maxDrunkenness: number
  /** Permanent capacity lost during this run. */
  readonly maxDrunkennessLost?: number
}

/** Array indices stay stable for the whole table, including consumed cups. */
export interface CupState {
  readonly drinkId?: number // publicly opened drink, if relevant to a campaign draw
  readonly knownValue: number | null // effective value after any boosts
  readonly consumed?: boolean
  readonly multiplier?: number // pending boost on a hidden cup only
}

export type CardId = 'INSPECT' | 'DEVIL_BLESSING' | 'DOUBLE_DRINK' | 'BELL_OF_CONFUSION'
  | 'COOL_OFF' | 'BREAK_CUP' | 'HEAVEN_HELL' | 'RESET_SHOT' | 'ICE_PICK' | 'VOMIT_KISS'
  | 'STIMULANT' | 'DEMON_LIVER' | 'BAD_DRUNK'
  | (string & {})

export interface CardInstance {
  readonly id: CardId
  /** Saved rank cap. Live effective rank can be lower until enough alcohol is reached. */
  readonly level?: number
  readonly effectiveLevel?: number
  readonly rankThresholds?: readonly number[]
  readonly usable?: boolean
  /** A seal or face-down slot survives simulated card plays. */
  readonly locked?: boolean
  readonly turnsLeft?: number
  readonly params?: Readonly<Record<string, number>>
}

export interface DrinkAction {
  readonly type: 'DRINK'
  readonly cupIndex: number
}

export interface CardAction {
  readonly type: 'PLAY_CARD'
  readonly cardId: CardId
  readonly handIndex: number
  readonly targets: readonly number[]
}

export type Action = DrinkAction | CardAction | { readonly type: 'QUIT_TO_TITLE' }

/** Pure hooks run in array order. afterAction runs before terminal settlement. */
export interface RuleModifier {
  readonly id: string
  readonly allowsAction?: (state: GameState, action: Action) => boolean
  readonly modifyDrink?: (state: GameState, actor: Actor, index: number, amount: number) => number
  readonly afterAction?: (state: GameState, action: Action) => GameState
}

export interface PoolPossibility {
  readonly values: readonly number[]
  readonly probability: number
}

export interface FamParams {
  readonly reverseGlassSelect?: boolean
  readonly coolOffAlcoholOverride?: number
  readonly trickUseCoinCost?: number
  readonly requiredAlcoholAddition?: number
  readonly requiredAlcoholMultiplier?: number
  readonly requirePlayerAlcoholAtLeastBartender?: boolean
  readonly lockToFirstUsedSkillItemID?: boolean
  readonly firstUsedTrick?: CardId
  readonly coinUsedMultiplier?: number
  readonly coinGainedMultiplier?: number
  readonly famCoinGainedMultiplier?: number
  readonly glassAlcoholApplied?: boolean
  readonly overkillAlcoholMargin?: number
  readonly specialDrinkRateMultiplier?: number
  readonly ignoreBaseDrinkMinRate?: boolean
  readonly allowedAlcohols?: readonly number[]
  readonly additionalTransformRules?: number
  readonly temporarilyDrawableDrinks?: number
}

export interface GameState {
  readonly turn: Actor
  readonly player: Drinker
  readonly goddess: Drinker
  readonly cups: readonly CupState[]
  /** Raw multiset for hidden cups, null for an unknown pool. A capped reveal can
   * leave several possible multisets, even though the displayed value is exact. */
  readonly remainingPool: readonly number[] | { readonly possibilities: readonly PoolPossibility[] } | null
  readonly hand: readonly CardInstance[]
  /** Public PlayerDrinksPlayedThisRound count. Older snapshots omit this. */
  readonly drinksThisRound?: number
  /** Public RESET_SHOT draw distribution. Repeated entries increase the weight. */
  readonly cardPool?: readonly CardInstance[]
  /** A finisher has committed the player to cup selection until their next drink. */
  readonly cardPhaseEnded?: boolean
  /** Bell resolves after the player's ordinary drink. */
  readonly bellChance?: number
  /** Live Pukey Kiss redirects the next drink during cheers. */
  readonly kiss?: boolean
  readonly famRules?: readonly string[]
  readonly suggestedFamSkillIds?: readonly number[]
  readonly activeFamSkillIds?: readonly number[]
  readonly famParams?: FamParams
  /** Simulated drink deltas for the current cheers, compared once under rule 17. */
  readonly cheers?: { readonly PLAYER?: number, readonly GODDESS?: number, readonly compared?: boolean }
  readonly coins: number
  readonly candles: number
  readonly challengeActive?: boolean
  readonly round?: number
  readonly match?: number
  readonly modifiers?: readonly RuleModifier[]
  readonly cardUses?: Readonly<Partial<Record<CardId, number>>>
  readonly rewards?: Readonly<{ winCoins?: number, overDrunkBonus?: number, lossPenalty?: number }>
  /** When present, coins already include settlement for this terminal outcome. */
  readonly terminal?: Terminal | null
}

/** Optional hidden-state oracle payload (only honored when user explicitly enables --oracle). */
export interface OraclePayload {
  readonly enabled?: boolean
  readonly cupValues?: readonly (number | null)[]
  readonly rngSeed?: number | string
}

export interface ChoiceScreenMeta {
  /** Public, unordered shelf contents before shuffling. */
  readonly hasBlessingDrink?: boolean
  readonly hasResetDrink?: boolean
  readonly screen?: 'DRINK_DECK' | 'FAM_RULE' | 'BEFORE_START' | 'DISCARD' | 'COIN_FLIP' | 'COIN_RESULT' | 'NONE'
  readonly rerollCost?: number
  readonly rerolledCount?: number
  readonly canReroll?: boolean
}

/** The discovery placeholder has metadata only. Resolve modifier IDs locally. */
export interface BridgeSnapshot {
  readonly schemaVersion: number
  readonly timestamp: number
  readonly source: string
  readonly phase: string
  readonly note?: string
  readonly lastExec?: string
  readonly outOfMatch?: {
    phase: 'TITLE' | 'SEARCH' | 'POST_MATCH' | 'ENDING' | 'SHOWDOWN'
    playerLevel: number
    gameLevel: number
    xp: number
    achievedEndings: number[]
    achievedEndingCount: number
    totalEndings: 11
    rabbitMemo: boolean
    acquiredMemos?: string[]
    readMemos?: string[]
    challengeUnlocked?: boolean
    challengeActive?: boolean
    challengeRound?: number
    lustOwned?: boolean
    kissPlayed?: boolean
    levelWins?: number
    lp?: number
    iceCount?: number
    lustSoul?: boolean
    targetEnding: number | null
    famInRoom: boolean
    oneNightCount: number
    paintingsSeen: number
    ownedKeys: string[]
    searchCount: number
    rabbitSpot: number
    rabbitFound: boolean
    target: string | null
    lastExec: string
  } | null
  readonly choiceMeta?: ChoiceScreenMeta
  readonly oracle?: OraclePayload
  readonly state?: Omit<GameState, 'modifiers'> & {
    readonly modifiers?: readonly string[]
    readonly famModifiers?: readonly string[]
  }
}

export interface AchievementGoal {
  /** A campaign skill to use before taking a SHOWTIME win, if held. */
  readonly playBeforeWin?: CardId
  readonly winWeight?: number
  readonly overDrunkWeight?: number
  readonly cardWeights?: Readonly<Partial<Record<CardId, number>>>
  readonly score?: (state: GameState) => number
}

export interface Evaluation {
  readonly expectedValue: number
  readonly winProb: number
  readonly overDrunkProb: number
  readonly expectedCoins: number
}

export interface ActionEvaluation extends Evaluation {
  readonly action: Action
  readonly reasoning: string
  readonly sampled: boolean
}

export interface SolverResult {
  readonly retreatReason?: 'last_candle' | 'always' | 'bank'
  readonly bestAction: Action | null
  readonly rankedActions: readonly ActionEvaluation[]
}
