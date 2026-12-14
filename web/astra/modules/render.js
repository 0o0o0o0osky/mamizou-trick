import { $, all, escapeHTML, app, t, htmlText, discarding, flipping, hidden, cardText } from './state.js'
import { glass, icon, failedImages } from './icons.js'
import { drawDecision } from './decisions.js'

let lastLoggedStateSig = '', lastLoggedSolveSig = '', lastLoggedDeckSig = '', lastLoggedExecSig = ''

const messages = new WeakMap()
export function drawLog() {
  for (const row of $('battleLog').children) {
    row.lastElementChild.textContent = messages.get(row)()
  }
}

export function drawEndings() {
  $('endingCount').textContent = t('endingCount', { count: app.progress?.achievedEndingCount ?? '—' })
  $('endingCount').title = app.progress?.achievedEndings?.join(t('separator')) ?? ''
}

export function appendLog(kind, tag, text, sig = '') {
  if (sig) {
    if (kind === 'state' && sig === lastLoggedStateSig) return
    if (kind === 'solve' && sig === lastLoggedSolveSig) return
    if (kind === 'reroll' && sig === lastLoggedDeckSig) return
    if (kind === 'exec' && sig === lastLoggedExecSig) return
    if (kind === 'state') lastLoggedStateSig = sig
    if (kind === 'solve') lastLoggedSolveSig = sig
    if (kind === 'reroll') lastLoggedDeckSig = sig
    if (kind === 'exec') lastLoggedExecSig = sig
  }
  const box = $('battleLog')
  if (!box) return
  const now = new Date()
  const hhmmss = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join(':')
  const row = document.createElement('div')
  row.className = 'log-line'
  row.innerHTML = `<time>${hhmmss}</time><span class="log-tag ${kind}" data-i18n="${tag}">${htmlText(tag)}</span>`
  const span = document.createElement('span')
  const message = typeof text === 'function' ? text : () => t(text)
  messages.set(row, message)
  span.textContent = message()
  row.appendChild(span)
  box.appendChild(row)
  while (box.children.length > 80) box.firstElementChild.remove()
  box.scrollTop = box.scrollHeight
}

if ($('clearLog')) {
  $('clearLog').onclick = () => {
    $('battleLog').replaceChildren()
    lastLoggedStateSig = lastLoggedSolveSig = lastLoggedDeckSig = ''
    appendLog('state', 'stateTag', 'cleared')
  }
}

function drawGauge(key) {
  const { drunkenness: n, maxDrunkenness: max } = app.state[key]
  if (app.state.exploring && (key === 'goddess' || max == null)) {
    $(key).innerHTML = `<h2>${escapeHTML(app.copy[key+'Name'])}</h2><div class="reading"><strong>—</strong></div>`
    return
  }
  const scale = v => 100 * v / (max + 10)
  const value = +n.toFixed(2)
  $(key).innerHTML = `<h2>${escapeHTML(app.copy[key+'Name'])}</h2>
    <div class="reading"><strong class="${String(value).length > 3 ? 'long' : ''}">${value}</strong><span aria-label="${htmlText('limit', { max })}">${max}</span></div>
    <div class="track" style="--ko:${scale(max)}%;--fill:${Math.min(100,scale(n))}%">
      <div></div><b>${escapeHTML(app.copy.overDrunk)}</b>
    </div>`
}

export const modeButtons = all('[data-goal],[data-mode]')
export function drawTurn() {
  const campaign = app.options.mode === 'PUSH_WIN' || app.options.mode === 'SHOWTIME'
  if (campaign) app.campaignStyle = app.options.mode
  const modeLabel = app.copy.modeNames[app.options.mode] ?? app.options.mode
  $('playstyle').setAttribute('aria-disabled', !campaign)
  modeButtons.forEach(b => {
    const style = b.dataset.mode
    const id = style ?? b.dataset.goal
    const selected = style ? campaign && style === app.campaignStyle : id === (campaign ? 'campaign' : app.options.mode)
    b.setAttribute('aria-pressed', selected)
    b.disabled = !!style && !campaign
    b.title = app.copy.modeTips[id]
  })
  if ($('strategyBadge')) $('strategyBadge').textContent = modeLabel
  const roundPart = app.state?.round ? t('round', { round: app.state.round, match: app.state.match ? '·T' + app.state.match : '' }) : ''
  $('turnLabel').classList.toggle('waiting', app.standby && !app.state.exploring)
  $('turnLabel').textContent = app.state.exploring ? app.copy.exploringLabel : app.standby ? app.copy.standbyHint : roundPart +
    (discarding() ? app.copy.screenNames.DISCARD : flipping() ? app.copy.screenNames.COIN_FLIP :
      t('turn', { name: app.state.turn === 'PLAYER' ? app.copy.playerName : app.copy.goddessName }))
}
export function draw() {
  drawGauge('player')
  drawGauge('goddess')
  $('coinTotal').textContent = app.state.coins ?? 0
  $('candleTotal').textContent = app.state.candles ?? 0
  drawTurn()
  drawCups()
  drawHand()
}

export function drawCups() {
  const count = app.state.cups.length
  $('stillLife').hidden = count !== 0
  $('cups').style.setProperty('--count',Math.max(3,count))
  $('cups').innerHTML = app.state.cups.map((cup,i) => {
    const { knownValue, multiplier = 1, consumed } = cup
    const seen = app.oracle && hidden(cup) && app.truth[i] != null
    const label = consumed ? '–' : String(seen ? app.truth[i] : knownValue ?? '?')
    const caption = consumed ? app.copy.consumed : seen ? app.copy.peeked : ''
    const index = htmlText(caption ? 'cupCaption' : 'cup', { cup: i + 1, caption })
    const factor = hidden(cup) && multiplier !== 1 ? ' ×' + multiplier : ''
    return `<div class="cup ${consumed ? 'empty' : seen ? 'seen' : ''}" role="img"
        aria-label="${index} ${escapeHTML(label)}${factor}">
        ${glass(i,label,consumed)}
        <span class="index">${index}${factor}</span>
      </div>`
  }).join('')
}
function levels(level) {
  return '<div class="levels">Lv.' + level + [1,2,3,4].map(n =>
    '<i class="' + (n <= level ? 'lit' : '') + '"></i>').join('') + '</div>'
}
const cardFrame = '<svg class="card-frame" viewBox="0 0 130 176" preserveAspectRatio="none" aria-hidden="true"><use href="#cardPrint"/></svg>'
function drawHand() {
  const count = app.state.hand.length
  $('hand').style.setProperty('--slots', Math.max(count,1))
  $('hand').innerHTML = app.state.hand.map(({id, level = 1, usable, effectiveLevel = level},i) => {
    const tilt = (2*i-count+1) / Math.max(1,count-1)
    return `<article tabindex="0" class="card ${cardColor(id)}" aria-disabled="${usable === false}" title="${htmlText('cardTip', { level, effectiveLevel, status: usable === false ? app.copy.unusable : '' })}" style="--angle:${4*tilt}deg;--drop:${tilt*tilt*.95}vh">
      ${cardFrame}
      <div class="card-face"><span class="seal">${icon(id)}</span><strong>${cardText(id)}</strong></div>
      ${levels(level)}
    </article>`
  }).join('')
}
function cardColor(id) {
  if (['DEVIL_BLESSING','VOMIT_KISS','BREAK_CUP','BAD_DRUNK'].includes(id)) return 'ruby'
  if (['DOUBLE_DRINK','ICE_PICK','COOL_OFF','STIMULANT','DEMON_LIVER'].includes(id)) return 'blue'
  return 'amber'
}

export function drawAutoPlay() {
  const btn = $('autoPlay')
  btn.setAttribute('aria-pressed', app.autoPlay)
  btn.textContent = app.autoPlay ? app.copy.autoPlayActive : app.copy.autoPlayIdle
  btn.title = app.copy.autoPlayTip
}

export function drawOracle() {
  const button = $('oracleBtn')
  $('oracleLabel').textContent = app.copy.oracleLabel
  const { oracleOpen, oracleClosed } = app.skin.assets ?? {}
  const custom = oracleOpen && oracleClosed && !failedImages.has(oracleOpen) && !failedImages.has(oracleClosed)
  const img = $('oracleIcon')
  button.setAttribute('aria-checked', app.oracle)
  button.querySelector('.switch').hidden = !!custom
  img.hidden = !custom
  if (custom) img.src = app.oracle ? oracleOpen : oracleClosed
  else img.removeAttribute('src')
}

export function loadStandby(progress) {
  app.standby = true
  app.state = {
    turn: 'PLAYER',
    player: { drunkenness: 0, maxDrunkenness: 30 },
    goddess: { drunkenness: 0, maxDrunkenness: 30 },
    coins: 0,
    candles: 0,
    cups: [],
    remainingPool: [],
    hand: [],
    modifiers: ['card-thresholds'],
    rewards: { winCoins: 40, overDrunkBonus: 25, lossPenalty: 60 },
  }
  if (progress) {
    Object.assign(app.state, progress, { exploring: true })
    app.state.player = { drunkenness: 0, maxDrunkenness: progress.player?.maxDrunkenness }
  }
  app.truth = []
  app.lastAnswer = null
  draw()
  drawDecision()
  if (!progress) appendLog('state', 'stateTag', 'standbyLog', 'standby-init')
}
