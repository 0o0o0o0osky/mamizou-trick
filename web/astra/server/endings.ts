import type { ActionEvaluation, GameState, SolverOptions } from '../../../src/api.ts'
import { effectiveCard } from '../../../src/rules/cards.ts'
import { drinkAmount, getCupValueDistribution, getOutcomeProbabilities } from '../../../src/rules/engine.ts'
import { rolloutPriority } from '../../../src/solver/combo.ts'
import type { SolveRequest } from './solver.ts'

const fragment = 'KEY_GODDESS_FRAGMENT'

function multiplier(s: GameState, index: number) {
  const card = effectiveCard(s, s.hand[index])
  return Math.max(2, Math.min(5, card.params?.multiplier ?? 1 + (card.level ?? 1)))
}

// Only a public, opened drink can identify a specific skill draw. Never
// choose by ID from the shelf after shuffling or from an unopened glass.
export function skillDraw(request: SolveRequest, state: GameState) {
  const target = request.targetEnding
  if (!request.progress || !target || request.progress.achievedEndings?.includes(target)) return -1
  const room = state.player.maxDrunkenness - state.player.drunkenness
  const kiss = wantedCard(request) === 'VOMIT_KISS' && !state.hand.some(c => c.id === 'VOMIT_KISS')
  const draw = (id: number) => state.cups.findIndex((c, i) => c.drinkId === id && !c.consumed && c.knownValue !== null
    && c.knownValue <= 5 && room - drinkAmount(state, 'PLAYER', i, c.knownValue) >= 12)
  // A safe pickup can carry into the following match, even at the finish.
  if (kiss && draw(70) >= 0) return draw(70)
  if (state.goddess.maxDrunkenness - state.goddess.drunkenness <= 10) return -1
  // Leviathan (100) supplies Reset Shot, a possible redraw for cooling.
  if (target === 6) return state.hand.some(c => c.id === 'COOL_OFF') ? -1 : draw(100)
  if (![2,3,4,5,7,9,10,11].includes(target) || state.hand.filter(c => c.id === 'DEVIL_BLESSING').length >= 2) return -1
  return draw(90)
}

// In live campaign battles, ordinary cheers resolve one cup per actor.
// The leftover glass during the draw animation is not another player turn.
export function campaignTable(request: SolveRequest, state: GameState): GameState {
  if (!request.progress || !request.targetEnding) return state
  const hunt = request.targetEnding === 6 && !request.progress.achievedEndings?.includes(6)
  const plan = endingPlan(request, state)
  const room = plan.mode === 'SHOWTIME'
  const trip = plan.goal?.score === tripScore
  const fragmentHunt = wantedCard(request) === 'VOMIT_KISS'
  const toilet = (request.targetEnding === 1 || request.targetEnding === 4 || request.targetEnding === 7) && plan.mode === 'ACHIEVEMENT'
  return { ...state, modifiers: [...(state.modifiers ?? []), {
    id: 'campaign-cheers',
    allowsAction(s, a) {
      // Opened glasses lose their multiplier metadata in the bridge.
      // A visible high glass (or a pending multiplier) is never a setup
      // drink if a guaranteed smaller safe single is available.
      if (!trip && !toilet && !hunt && !s.kiss && s.turn === 'PLAYER' && a.type === 'DRINK'
        && s.hand.some(c => c.id === 'VOMIT_KISS')) {
        const cup = s.cups[a.cupIndex]
        if ((cup.knownValue ?? 0) > 9 || (cup.multiplier ?? 1) > 1) {
          const roomLeft = s.player.maxDrunkenness - s.player.drunkenness
          const low = Math.min(...getCupValueDistribution(s, a.cupIndex)
            .map(o => drinkAmount(s, 'PLAYER', a.cupIndex, o.value)))
          if (s.cups.some((other, j) => !other.consumed && j !== a.cupIndex
            && getCupValueDistribution(s, j).every(o => drinkAmount(s, 'PLAYER', j, o.value) < Math.min(low, roomLeft)))) return false
        }
      }
      // Do not spend permanent capacity waiting indefinitely for a
      // second objective on the way to the mirror or painting.
      if ((toilet || trip) && a.type === 'PLAY_CARD' && a.cardId === 'COOL_OFF') return false
      // Keep finishers and survival cards for the wins after the mirror.
      if (toilet && !trip && a.type === 'PLAY_CARD' && a.cardId !== 'INSPECT') return false
      // The live predicate reads AlcoholMax <= 0, not the count in the
      // rule asset. At lower rank the permanent penalty is largest.
      if (hunt && a.type === 'PLAY_CARD' && a.cardId === 'DOUBLE_DRINK'
        && s.player.drunkenness >= 10 && s.hand.some(c => c.id === 'COOL_OFF')) return false
      if (a.type === 'PLAY_CARD' && a.cardId === 'VOMIT_KISS') {
        const gap = s.player.maxDrunkenness - s.player.drunkenness
        return gap >= 1 && gap <= 4 && !toilet && !trip && request.targetEnding !== 8
      }
      // A bell is the one way to force both remaining cups. Avoid
      // spending the last copy on a weak early table.
      if (room && a.type === 'PLAY_CARD' && a.cardId === 'BELL_OF_CONFUSION'
        && s.hand.filter(c => c.id === a.cardId).length === 1
        && s.player.maxDrunkenness - s.player.drunkenness > 18) {
        const max = Math.max(...s.cups.flatMap((_, j) => getCupValueDistribution(s, j).map(o => o.value)))
        if (max <= 9 && s.goddess.maxDrunkenness - s.goddess.drunkenness > 18) return false
      }
      // Save the last forced drink for a multiplier. An early double
      // without a payoff transfers two drinks to the weaker side.
      if (room && a.type === 'PLAY_CARD' && a.cardId === 'DOUBLE_DRINK'
        && s.player.drunkenness >= 10 && s.goddess.maxDrunkenness - s.goddess.drunkenness > 18
        && s.hand.some(c => c.id === 'DEVIL_BLESSING') && s.hand.filter(c => c.id === a.cardId).length === 1) {
        const last = s.cups.findIndex((c, i) => !c.consumed && !a.targets.includes(i))
        if (getCupValueDistribution(s, last).every(o => o.value <= 9)) return false
      }
      // One remaining multiplier can turn a late 9 into the room trigger.
      // Spend it early only for a real finish or to keep the player alive.
      if (((room && !fragmentHunt) || trip) && a.type === 'PLAY_CARD' && a.cardId === 'DEVIL_BLESSING'
        && (trip || s.player.maxDrunkenness - s.player.drunkenness > 10)
        && s.hand.filter(c => c.id === a.cardId).length === 1) {
        const cup = s.cups[a.targets[0]]
        const values = Array.isArray(s.remainingPool) ? s.remainingPool : []
        const high = cup.knownValue ?? Math.max(0, ...values) * (cup.multiplier ?? 1)
        const factor = multiplier(s, a.handIndex)
        const gap = trip ? s.player.maxDrunkenness - s.player.drunkenness
          : s.goddess.maxDrunkenness - s.goddess.drunkenness
        if (trip) return high * factor >= gap + 10
        const partner = s.hand.some(c => c.id === 'BELL_OF_CONFUSION' && c.usable !== false)
          ? Math.max(0, ...s.cups.map((other, i) => other.consumed || i === a.targets[0]
            ? 0 : other.knownValue ?? Math.max(0, ...values))) : 0
        if (high > 0 && high * factor + partner < gap + 10 && gap > 0) return false
      }
      if (a.type !== 'PLAY_CARD' || a.cardId !== 'RESET_SHOT') return true
      if (room && !fragmentHunt && s.hand.length >= 3 && !s.hand.some(c => c.id === 'DEVIL_BLESSING')
        && s.cups.every(c => c.knownValue === null && !c.multiplier)) return true
      if (hunt) return s.hand.length >= 2 && !s.hand.some(c => c.id === 'COOL_OFF')
      if (wantedCard(request) === 'VOMIT_KISS' && s.hand.length >= 4
        && !s.hand.some(c => c.id === 'VOMIT_KISS') && s.cups.every(c => c.knownValue === null && !c.multiplier)) return true
      return rolloutPriority(s, a) !== -1000 && !s.hand.some(c => c.id === wantedCard(request))
    },
    modifyDrink(s, actor, _, value) {
      return actor === 'PLAYER' && s.kiss && value > 0 ? 0 : value
    },
    afterAction(s, a) {
      if (a.type === 'PLAY_CARD' && a.cardId === 'VOMIT_KISS') {
        return { ...s, kiss: true, cardPhaseEnded: true }
      }
      if (s.kiss && a.type === 'DRINK' && s.turn === 'GODDESS') {
        const amount = Math.max(0, s.cups[a.cupIndex].knownValue ?? 0)
        return { ...s, kiss: false, goddess: { ...s.goddess, drunkenness: s.goddess.drunkenness + amount } }
      }
      return a.type === 'DRINK' && s.turn === 'PLAYER'
        ? { ...s, cups: [], remainingPool: [] } : s
    },
  }] }
}

// A normal bust spends the same LP as an overdrunk one. Stay just below
// the limit until the final boosted glass can clear the ten-point margin.
function tripScore(s: GameState) {
  const room = s.player.maxDrunkenness - s.player.drunkenness
  if (room <= -10) return 120
  if (room <= 0) return -18
  if (s.goddess.drunkenness >= s.goddess.maxDrunkenness) return -30
  const setup = s.hand.some(c => c.id === 'DEVIL_BLESSING') ? 5 : 0
  return setup - Math.abs(3 - room) - 0.4 * s.goddess.drunkenness
}

function drawScore(s: GameState) {
  const room = s.player.maxDrunkenness - s.player.drunkenness
  if (room <= 0) return -100
  if (s.goddess.drunkenness >= s.goddess.maxDrunkenness) return 0
  return 4 * s.hand.filter(c => c.id === 'COOL_OFF').length
    + 0.3 * Math.min(12, room) - 0.1 * Math.abs(s.player.drunkenness - 5)
    - Math.max(0, Math.min(8,s.player.maxDrunkenness - 2) - room)
}

export function endingPlan(request: SolveRequest, state: GameState): SolverOptions {
  const { targetEnding: target, progress } = request
  if (!target || progress?.achievedEndings?.includes(target)) return {}
  const safeLoss = state.candles > 0
  const ice = progress?.iceCount ?? 0
  const mirror = target === 4 && ice < 3 && state.candles >= 3 - ice && state.coins >= 10
  const painting = target === 7 && progress?.paintingsSeen === 1
  if (target === 1 || safeLoss && (target === 5 || mirror || painting)) {
    const canStillBoost = (state.match ?? 1) <= 12 || state.hand.some(c => c.id === 'DEVIL_BLESSING')
    const trip = target === 5 || ((mirror || painting) && canStillBoost && progress?.achievedEndings?.includes(3)
      && !progress.achievedEndings.includes(5))
    const score = trip ? tripScore : (s: GameState) => {
      const gap = s.player.drunkenness - s.player.maxDrunkenness
      if (gap >= 0) return gap >= 10 ? 60 : 80
      return gap - s.goddess.drunkenness * 0.5
    }
    return { mode: 'ACHIEVEMENT', goal: { winWeight: -10, overDrunkWeight: 0, score } }
  }
  if (target === 6) {
    return { mode: 'ACHIEVEMENT', goal: { cardWeights: { COOL_OFF: 50, RESET_SHOT: 0.5 },
      winWeight: 12, overDrunkWeight: 0, score: drawScore } }
  }
  // A room visit alone cannot earn the fragment. Give a held Kiss a
  // chance to activate before committing to the knockout.
  if (wantedCard(request) === 'VOMIT_KISS' && progress?.gameLevel === 3)
    return { mode: 'SHOWTIME', goal: { playBeforeWin: 'VOMIT_KISS' } }
  const room = target === 2 || (target === 7 && !progress?.paintingsSeen)
    || (target === 4 && ice === 3 && progress?.achievedEndings?.includes(3)
      && !progress.achievedEndings.includes(2))
    || (target === 3 && !progress?.achievedEndings?.includes(2))
  return room && (progress?.gameLevel ?? 3) >= 3 ? { mode: 'SHOWTIME' } : {}
}

export function wantedCard(request: SolveRequest) {
  const id = request.targetEnding
  if (!id || request.progress?.achievedEndings?.includes(id)) return
  if (id === 6) return 'COOL_OFF'
  if ((id === 9 || id === 10) && !request.progress?.kissPlayed
    && !request.ownedKeys?.includes(fragment) && !request.progress?.ownedKeys?.includes(fragment)) return 'VOMIT_KISS'
}

export function shelfGoal(request: SolveRequest, state: GameState) {
  const id = request.targetEnding
  if (!id || !request.progress || request.progress.achievedEndings?.includes(id)) return
  const plan = endingPlan(request, state)
  if (id === 6) return 'COOL_OFF'
  if (wantedCard(request) === 'VOMIT_KISS') return 'FRAGMENT'
  if (plan.goal?.score === tripScore) return 'OVERDRUNK_LOSS'
  if (plan.mode === 'ACHIEVEMENT') return 'LOSS'
  return plan.mode === 'SHOWTIME' ? 'OVERKILL' : 'WIN'
}

// Reorder legal moves only. A boosted glass can be forced on Fam by
// taking both other glasses. For the stair route take the boost ourselves.
export function campaignPick(request: SolveRequest, s: GameState, rows: readonly ActionEvaluation[]) {
  const { progress, targetEnding: id } = request
  if (!progress || !id || progress.achievedEndings?.includes(id) || s.kiss || !rows.length) return
  const trip = id === 5 && s.candles > 0
  const gap = s.player.maxDrunkenness - s.player.drunkenness
  const remaining = s.goddess.maxDrunkenness - s.goddess.drunkenness
  const cards = (name: string) => rows.filter(({action: a}) => a.type === 'PLAY_CARD' && a.cardId === name)
  const drink = (i: number) => rows.find(({action: a}) => a.type === 'DRINK' && a.cupIndex === i)
  const target = (name: string, i: number) => cards(name).find(({action: a}) =>
    a.type === 'PLAY_CARD' && a.targets[0] === i)
  const values = s.cups.map(c => c.consumed ? -Infinity : c.knownValue ??
    (Array.isArray(s.remainingPool) && new Set(s.remainingPool).size === 1
      ? Math.min(99, s.remainingPool[0] * (c.multiplier ?? 1)) : NaN))
  const high = Math.max(...values.filter(Number.isFinite))
  const i = values.indexOf(high)
  const bless = target('DEVIL_BLESSING', i)
  const factor = bless?.action.type === 'PLAY_CARD' ? multiplier(s, bless.action.handIndex) : 0
  const next = factor ? Math.min(99, high * factor) : 0
  if (trip) {
    if (high >= gap + 10) return drink(i)
    if (next >= gap + 10) return bless
    if (high >= 5 && next > 0 && s.hand.filter(c => c.id === 'DEVIL_BLESSING' && c.usable !== false).length > 1
      && next * next / high >= gap + 10) return bless
    const hell = cards('HEAVEN_HELL').find(({action: a}) => a.type === 'PLAY_CARD' && a.targets[1] === 1)
    if (hell && high < 9 && (gap > 9 || cards('DEVIL_BLESSING').length)) return hell
    if (high > 0 && high < gap && gap > 12 && !values.includes(NaN)) return drink(i)
    return
  }
  if (id === 6) {
    const cool = cards('COOL_OFF')[0]
    if (cool) return cool
    // With a tiny remaining capacity, aim for an exact playable gauge.
    if (s.player.maxDrunkenness <= 6) {
      const safe = values.findIndex((v,j) => {
        const amount = drinkAmount(s,'PLAYER',j,v)
        return amount < gap && s.player.drunkenness + amount >= 2
      })
      if (safe >= 0) return drink(safe)
    }
    return
  }
  // Leave amplified glasses for Fam. Time the fragment with ordinary
  // singles, using the worst possible intake for an unopened glass.
  const needFragment = wantedCard(request) === 'VOMIT_KISS'
  const hasKiss = s.hand.some(c => c.id === 'VOMIT_KISS')
  const room = endingPlan(request, s).mode === 'SHOWTIME'
  if (cards('VOMIT_KISS').length && needFragment) {
    // Already in band: an amplified glass is safe only AFTER redirection.
    // Don't spend a trick-cost charge if it would lock the redirect.
    const affordable = !s.modifiers?.some(m => m.id === 'trick-cost') || s.coins >= 60
    if (affordable && high < remaining) {
      if (values.includes(NaN) && cards('INSPECT').length) return cards('INSPECT')[0]
      if (next > high && bless) return bless
      if (i < 0 && cards('DEVIL_BLESSING').length) return cards('DEVIL_BLESSING')[0]
    }
    return cards('VOMIT_KISS')[0]
  }
  if (needFragment && hasKiss && gap > 4 && remaining > 0) {
    const close = remaining <= 18
    const scout = cards('INSPECT')[0]
    if (scout && values.includes(NaN)) return scout
    const backup = cards('BREAK_CUP').length || cards('COOL_OFF').length
    const safe = s.cups.map((cup, j) => {
      if (cup.consumed || (cup.multiplier ?? 1) > 1 || !drink(j)?.winProb) return -Infinity
      const dist = getCupValueDistribution(s, j)
      const worst = Math.max(...dist.map(o => drinkAmount(s, 'PLAYER', j, o.value)))
      const left = gap - worst
      if (left < 1 || (cup.knownValue ?? 0) > 9) return -Infinity
      // The next ordinary glass is safe under Kiss. If Fam is still
      // healthy, require a reserve for the following deal as well.
      if (!close && left < 16 && (!backup || worst > 9)) return -Infinity
      // Use a redirectable drink next turn. Don't overshoot a
      // guaranteed activation in search of a larger draw.
      if (close && dist.every(o => gap - drinkAmount(s,'PLAYER',j,o.value) <= 4)) return 100 + left
      return dist.reduce((sum, o) => sum + o.probability * drinkAmount(s,'PLAYER',j,o.value), 0)
    })
    // Controlled Hell creates a known nine without a self-blessing.
    // Even its positive outcome has to leave a surviving line.
    const hell = cards('HEAVEN_HELL').find(({action:a}) => a.type === 'PLAY_CARD' && a.targets[1] === 1)
    if (hell?.action.type === 'PLAY_CARD' && close && high < 5) {
      const left = gap - drinkAmount(s, 'PLAYER', hell.action.targets[0], 9)
      if (left > 4 || (left >= 1 && backup)) return hell
    }
    const best = Math.max(...safe)
    // A small pair can reach the band without a multiplier. Verify
    // every branch (including half strength, status offsets and the
    // forced reply); a premature ordinary win won't earn a fragment.
    if (close && backup && best < 100 && gap > 9
      && s.cups.every(c => !c.multiplier && (c.knownValue ?? 0) <= 9)
      && Array.isArray(s.remainingPool) && s.remainingPool.every(v => v <= 9)) {
      const pair = cards('DOUBLE_DRINK').find(row => {
        let chance = 0
        for (const { state, probability } of getOutcomeProbabilities(s, row.action)) {
          const left = state.player.maxDrunkenness - state.player.drunkenness
          if (state.terminal || left < 1) return false
          if (left <= 4) chance += probability
        }
        return chance >= 0.5
      })
      if (pair) return pair
    }
    if (best > 0) return drink(safe.indexOf(best))
  } else if (needFragment && !hasKiss && gap > 18 && remaining > 18
    && s.hand.length >= 4 && cards('RESET_SHOT').length && !cards('BELL_OF_CONFUSION').length) {
    return cards('RESET_SHOT')[0]
  }
  if (![2,7,9,10,11].includes(id) || endingPlan(request,s).mode === 'ACHIEVEMENT') return
  if (s.cups.length !== 3 || s.cups.some(c => c.consumed)) return
  const unknown = Array.isArray(s.remainingPool) ? s.remainingPool : []
  const risk = s.cups.reduce((sum, _, j) => j === i ? sum : sum + Math.max(0,
    ...getCupValueDistribution(s, j).map(o => drinkAmount(s, 'PLAYER', j, o.value))), 0)
  const pair = cards('DOUBLE_DRINK').find(({action: a}) => a.type === 'PLAY_CARD' && !a.targets.includes(i))
  const need = remaining + (room ? 10 : 0)
  if (pair && i >= 0 && risk < gap) {
    if (high >= need) return pair
    if (next >= need) return bless
  }
  const draw = drink(skillDraw(request, s))
  if (draw && high <= 5 && Math.max(0,...unknown) <= 5 && draw.winProb > 0) return draw
}
