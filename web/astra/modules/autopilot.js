import { $, app, bridgeText, isIdle, isRetreatPaused, retreatLabel, shouldRerollFamRule, api, hasCoinFace, discarding, flipping, notify, t, rewardOverrides, applyModifiers } from './state.js'
import { drawEndings, drawAutoPlay, drawTurn, appendLog, loadStandby, draw } from './render.js'
import { drawDecision, clearDecision, describe, percent } from './decisions.js'
import { drawSettings, syncRetreat } from './settings.js'

let timer
let lastDispatchAt = 0
let lastDispatchVersion
let lastOutsidePulse = 0

export function currentPaceMs() {
  const pace = Number($('autoPace').value || '1800')
  return Number.isFinite(pace) ? Math.max(300, Math.min(5000, Math.round(pace))) : 1800
}

function sendAutoPulse(targetEnding = app.targetEnding) {
  if (app.retreatPending) return
  lastOutsidePulse = Date.now()
  api('command', { enabled: true, outOfMatchMode: app.outOfMatchMode, targetEnding,
    mode: app.options.mode, paceMs: currentPaceMs(), oracle: app.oracle, action: null }).catch(() => {})
}

function keepModalAlive() {
  if (app.autoPlay && Date.now() - lastOutsidePulse > 4500) sendAutoPulse()
}

function pauseAutoPlay() {
  app.autoPlay = false
  drawAutoPlay()
  notify(t('paused'))
}

function updateRetreat(snapshot) {
  const pending = app.retreatPending
  if (!pending) return
  if (!app.autoPlay || app.outOfMatchMode !== 'all_endings') {
    app.retreatPending = null
  } else if (snapshot.outOfMatch?.phase === 'TITLE') {
    app.retreatPending = null
    sendAutoPulse(app.targetEnding ?? (pending.challenge ? 11 : undefined))
  } else if (isRetreatPaused(snapshot.lastExec)) {
    app.retreatPending = null
    pauseAutoPlay()
  } else if (Date.now() - pending.at > 15000) {
    app.retreatPending = null
    app.liveVersion = ''
  }
}

function dispatchAutoCommand(answer) {
  if (!app.autoPlay || app.retreatPending || !answer?.result) return
  // Avoid rapid replacement and confirmation of the same Slate tree in unattended runs.
  const rerolls = app.outOfMatchMode === 'off'
  const useReroll = rerolls && app.liveChoiceMeta?.screen === 'DRINK_DECK'
    && answer.deckAdvice?.decision === 'REROLL_DRINKS'
  const action = rerolls && shouldRerollFamRule(answer) ? { type: 'REROLL_FAM_RULE' }
    : useReroll ? { type: 'REROLL_DRINKS' } : answer.result.bestAction
  if (!action) return
  // Both fresh solves and watchdog retries must respect the current turn.
  if (app.state?.turn !== 'PLAYER' && ['QUIT_TO_TITLE', 'DRINK', 'PLAY_CARD'].includes(action.type)) return
  const retreat = action.type === 'QUIT_TO_TITLE'
  if (retreat) {
    if (app.options.retreatPolicy === 'off') return
    const screen = app.liveChoiceMeta?.screen
    if (screen !== 'BEFORE_START' && !(screen === 'NONE' && app.state.cardPhaseEnded)) return
    if (app.outOfMatchMode === 'all_endings') {
      app.retreatPending = { at: Date.now(), challenge: !!app.progress?.challengeActive }
    } else {
      pauseAutoPlay()
    }
  }
  lastDispatchAt = Date.now()
  lastDispatchVersion = app.liveVersion
  api('command', {
    enabled: true, outOfMatchMode: retreat ? 'off' : app.outOfMatchMode, targetEnding: app.targetEnding,
    mode: app.options.mode,
    paceMs: currentPaceMs(),
    oracle: app.oracle,
    fallbackCupIndex: answer.bestDrinkCupIndex ?? 0,
    coinFace: hasCoinFace(action) ? (action.targets[1] === 0 ? 'HEAVEN' : 'HELL') : 'RANDOM',
    action,
  }).catch(() => {
    if (retreat) notify(t('retreatFailed'))
  })
  return true
}

export function calculate() {
  drawTurn()
  if (app.standby) return
  const ticket = ++app.revision
  app.lastAnswer = null
  clearTimeout(timer)
  if (discarding() || flipping()) {
    keepModalAlive()
    $('decisions').setAttribute('aria-busy', 'false')
    drawDecision()
    return
  }
  $('decisions').setAttribute('aria-busy', 'true')
  drawDecision()
  timer = setTimeout(async () => {
    try {
      const answer = await api('solve', {
        state: app.state,
        targetEnding: app.autoPlay && app.outOfMatchMode === 'all_endings'
          ? app.targetEnding ?? app.progress?.targetEnding : undefined,
        progress: app.progress?.challengeActive || (app.autoPlay && app.outOfMatchMode === 'all_endings') ? app.progress : undefined,
        ownedKeys: app.progress?.ownedKeys,
        options: app.options,
        retreatPolicy: app.options.retreatPolicy,
        choiceMeta: app.liveChoiceMeta,
        oracle: app.oracle ? { enabled: true, cupValues: app.truth } : { enabled: false },
      })
      if (ticket !== app.revision) return
      app.lastAnswer = answer
      drawDecision()
      logSolveDecision(answer)
      dispatchAutoCommand(answer)
    } catch (err) {
      if (ticket !== app.revision) return
      app.lastAnswer = null
      app.liveVersion = ''
      clearDecision()
      $('best').textContent = bridgeText(err.message, 'solveError')
    } finally {
      if (ticket === app.revision) $('decisions').setAttribute('aria-busy', 'false')
    }
  }, 85)
}

export async function refreshBarAdvice() {
  const ticket = ++app.revision
  drawTurn()
  app.barAdvice = []
  drawDecision()
  try {
    const target = app.targetEnding ?? app.progress?.targetEnding
    const answer = await api('upgrades', { state: app.state, mode: app.options.mode,
      targetEnding: app.progress?.challengeActive ? 11 : app.progress?.achievedEndings?.includes(target) ? undefined : target })
    if (ticket !== app.revision) return
    app.barAdvice = answer.outOfMatchAdvice
    drawDecision()
  } catch (error) {
    if (ticket === app.revision) {
      app.liveVersion = ''
      notify(bridgeText(error.message))
    }
  }
}

function logSolveDecision(answer) {
  if (!answer?.result || app.standby) return
  if (shouldRerollFamRule(answer)) {
    appendLog('reroll', 'ruleTag', () => t('rerollRule', answer.famAdvice), `fam-${app.state.round}-${app.state.match}-${app.options.mode}-${answer.famAdvice.cost}`)
    return
  }
  const mode = app.options.mode
  if (app.liveChoiceMeta?.screen === 'DRINK_DECK' && answer.deckAdvice) {
    const deckSig = `${app.state.round ?? 0}-${app.state.match ?? 0}-${app.options.mode}-${JSON.stringify(app.state.remainingPool)}-${answer.deckAdvice.decision}`
    appendLog('reroll', 'deckTag', () => t(answer.deckAdvice.decision === 'REROLL_DRINKS' ? 'rerollDrinks' : 'keepDrinks', answer.deckAdvice), deckSig)
  }
  const top = answer.result.rankedActions[0]
  if (!top) return
  if (top.action.type === 'QUIT_TO_TITLE') {
    appendLog('solve', 'retreatTag', () => retreatLabel(answer.result.retreatReason) + t('retreatWarning'))
    return
  }
  const solveSig = JSON.stringify([app.state.round, app.state.match, mode, top.action, top.winProb])
  appendLog('solve', 'strategyTag', () => {
    const [, label, target] = describe(top.action)
    return t('solveLog', { mode: app.copy.modeNames[mode], move: [label, target].filter(Boolean).join(' '),
      win: percent(top.winProb), over: percent(top.overDrunkProb) })
  }, solveSig)
}

let polling = false
let manualRefresh = false
let bootUiVersion
export const reloadKey = 'astra.hotReload'
function checkUiVersion(version) {
  if (!version || typeof version !== 'string') return false
  bootUiVersion ??= version
  if (version === bootUiVersion) return false
  try {
    sessionStorage.setItem(reloadKey, JSON.stringify({ autoPlay: app.autoPlay, mode: app.options.mode, skinId: app.skin.id, paceMs: $('autoPace').value }))
  } catch (error) {
    console.warn('Cannot save hot reload settings', error)
  }
  location.reload()
  return true
}

function invalidateLive() {
  ++app.revision
  clearTimeout(timer)
  app.lastAnswer = null
  $('decisions').setAttribute('aria-busy', 'false')
  if (!app.liveVersion && app.standby && !app.state.exploring) return
  app.liveVersion = ''
  app.liveChoiceMeta = { screen: 'NONE' }
  loadStandby()
}
export async function poll(force = false, silent = false) {
  if (polling) {
    // A manual refresh can arrive while the silent heartbeat is in flight.
    if (force && !silent) manualRefresh = true
    return false
  }
  polling = true
  const enabled = app.oracle
  const el = $('live')
  try {
    const mode = app.options.mode
    const snapshot = await api('live?mode=' + encodeURIComponent(mode) + (enabled ? '&oracle=1' : '')
      + (app.targetEnding ? '&targetEnding=' + app.targetEnding : ''))
    if (checkUiVersion(snapshot.uiVersion)) return false
    if (enabled !== app.oracle || mode !== app.options.mode) return false
    app.progress = snapshot.connected ? snapshot.outOfMatch : undefined
    updateRetreat(snapshot)
    syncRetreat()
    drawEndings()
    const exploring = snapshot.connected && (snapshot.phase === 'EXPLORATION_OR_MENU'
      || ['POST_MATCH','TITLE','ENDING','SEARCH'].includes(snapshot.outOfMatch?.phase))
    // Keep the outside lease alive while there are no drink decisions.
    const waitingForDeal = snapshot.choiceMeta?.screen === 'NONE' && snapshot.state?.cups?.length === 0
    if (app.autoPlay && app.outOfMatchMode !== 'off' && (exploring || waitingForDeal || !snapshot.connected)
        && Date.now() - lastOutsidePulse > 5000) {
      sendAutoPulse()
    }
    const ready = exploring || (snapshot.connected && !!snapshot.state)
    el.classList.toggle('ready',ready)
    const phase = snapshot.outOfMatch?.phase
    const status = exploring ? (Object.hasOwn(app.copy.phases, phase) ? 'phases.' + phase : 'preparing')
      : ready ? 'syncing' : snapshot.connected ? 'waiting' : 'offline'
    el.lastElementChild.dataset.i18n = status
    el.lastElementChild.textContent = t(status)
    if (!ready) {
      invalidateLive()
      if (force && !silent) notify(bridgeText(snapshot.error, 'missingSnapshot') || t('missingSnapshot'))
      return false
    }
    // This prefix is part of the bridge protocol, independent of the active skin.
    if (snapshot.lastExec && !isIdle(snapshot.lastExec)) {
      appendLog('exec', 'execTag', () => bridgeText(snapshot.lastExec, 'execution'), snapshot.lastExec)
    }
    // Lua can consume a command during an input lock without changing the snapshot.
    // Retry the cached decision with a fresh command ID, without solving again.
    const version = JSON.stringify({ ...snapshot, timestamp: undefined })
    if (!force && app.liveVersion === version) {
      if (app.autoPlay && !app.standby) {
        if (discarding() || flipping()) keepModalAlive()
        else if (lastDispatchVersion === version && app.lastAnswer
            && app.lastAnswer.result?.bestAction?.type !== 'QUIT_TO_TITLE'
            && Date.now() - lastDispatchAt >= Math.max(4500, currentPaceMs() * 2.5)) {
          dispatchAutoCommand(app.lastAnswer)
        }
      }
      return true
    }
    const s = snapshot.state
    if (exploring) {
      ++app.revision
      clearTimeout(timer)
      $('decisions').setAttribute('aria-busy', 'false')
      app.liveChoiceMeta = { screen: 'NONE', activeWidget: snapshot.choiceMeta?.activeWidget }
      app.barAdvice = snapshot.outOfMatchAdvice ?? []
      loadStandby(s ?? {})
      app.liveVersion = version
      return true
    }
    if (!s.player || !s.goddess || !Array.isArray(s.cups) || !Array.isArray(s.hand)) throw Error()
    app.standby = false
    app.liveVersion = version
    app.liveChoiceMeta = snapshot.choiceMeta ?? { screen: 'NONE', rerollCost: 0, canReroll: false }
    app.state = { ...s, modifiers: s.modifiers ?? [], rewards: { winCoins:10,overDrunkBonus:10,lossPenalty:10,...s.rewards, ...rewardOverrides } }
    applyModifiers()
    if ($('drawer').open) drawSettings()
    app.truth = enabled && snapshot.oracle?.enabled === true ? snapshot.oracle.cupValues ?? [] : []
    const pool = Array.isArray(s.remainingPool) ? s.remainingPool.join(' / ') : ''
    const screen = flipping() ? 'COIN_FLIP' : app.liveChoiceMeta.screen
    const stateSig = `${s.round ?? 0}-${s.match ?? 0}-${s.player.drunkenness}/${s.player.maxDrunkenness}-${s.goddess.drunkenness}/${s.goddess.maxDrunkenness}-${pool}-${app.liveChoiceMeta.screen}`
    appendLog('state', 'matchTag', () => t('matchLog', {
      round: s.round ?? '?', match: s.match ? ' T' + s.match : '',
      playerName: app.copy.playerName, player: s.player.drunkenness + '/' + s.player.maxDrunkenness,
      goddessName: app.copy.goddessName, goddess: s.goddess.drunkenness + '/' + s.goddess.maxDrunkenness,
      poolText: pool ? t('poolText', { pool }) : '',
      screenText: app.copy.screenNames[screen] ? ' · ' + app.copy.screenNames[screen] : '',
    }), stateSig)
    draw()
    calculate()
    return true
  } catch {
    invalidateLive()
    el.classList.remove('ready')
    el.lastElementChild.dataset.i18n = 'offline'
    el.lastElementChild.textContent = t('offline')
    if (force && !silent) notify(t('syncError'))
    return false
  } finally {
    polling = false
    if (manualRefresh) {
      manualRefresh = false
      void poll(true)
    }
  }
}

export function sendCurrentAutoCommand() {
  if (!app.autoPlay) return
  if (!app.standby && !discarding() && !flipping() && dispatchAutoCommand(app.lastAnswer)) return
  sendAutoPulse()
}
