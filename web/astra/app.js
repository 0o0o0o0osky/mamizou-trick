import { $, applyModifiers, app, t, discarding, flipping, api, notify, registerSkin } from './modules/state.js'
import { modeButtons, appendLog, drawAutoPlay, drawOracle, drawCups, loadStandby } from './modules/render.js'
import { mark } from './modules/decisions.js'
import { calculate, refreshBarAdvice, currentPaceMs, poll, sendCurrentAutoCommand, reloadKey } from './modules/autopilot.js'
import { connectSettings, applySkin } from './modules/settings.js'

connectSettings(calculate, sendCurrentAutoCommand)
for (const event of ['mouseover','focusin']) $('decisions').addEventListener(event, e => mark(e.target.closest('[data-rank]')))
for (const event of ['mouseleave','focusout']) $('decisions').addEventListener(event, () => mark())

$('thresholds').onchange = $('coinControl').onchange = () => {
  applyModifiers()
  calculate()
}

modeButtons.forEach(btn => btn.onclick = () => {
  if (btn.disabled) return
  app.options.mode = btn.dataset.goal === 'campaign' ? app.campaignStyle : btn.dataset.goal ?? btn.dataset.mode
  const mode = app.options.mode
  appendLog('solve', 'strategyTag', () => t('strategyChanged', { mode: app.copy.modeNames[mode] }))
  if (app.state.exploring) return refreshBarAdvice()
  if (app.autoPlay && (discarding() || flipping())) {
    sendCurrentAutoCommand()
  }
  calculate()
})

$('live').onclick = () => poll(true)

$('autoPace').onchange = () => {
  try { localStorage.setItem('mamizou.paceMs', $('autoPace').value) } catch { /* Storage may be disabled. */ }
  if (app.autoPlay) sendCurrentAutoCommand()
}
$('autoPlay').onclick = () => {
  app.autoPlay = !app.autoPlay
  drawAutoPlay()
  if (app.autoPlay) {
    const mode = app.options.mode
    appendLog('exec', 'execTag', () => t('startLog', { mode: app.copy.modeNames[mode] }))
    notify(t('started'))
    sendCurrentAutoCommand()
  } else {
    app.retreatPending = null
    api('command', { enabled: false, mode: app.options.mode, paceMs: currentPaceMs(), oracle: app.oracle, action: null }).catch(() => {})
    appendLog('exec', 'execTag', 'stoppedLog')
    notify(t('stopped'))
  }
}

$('oracleBtn').onclick = () => {
  app.oracle = !app.oracle
  api('command', { enabled: app.autoPlay, outOfMatchMode: app.outOfMatchMode, targetEnding: app.targetEnding,
    mode: app.options.mode, paceMs: currentPaceMs(), oracle: app.oracle, action: null }).catch(() => {})
  drawOracle()
  document.body.classList.toggle('oracle',app.oracle)
  app.truth = []
  app.liveVersion = ''
  poll()
  drawCups()
  calculate()
}

async function init() {
  const packs = api('skins').catch(() => null)
  const meta = api('meta').catch(() => null)
  let saved
  try {
    saved = JSON.parse(sessionStorage.getItem(reloadKey))
    sessionStorage.removeItem(reloadKey)
  } catch (error) {
    console.warn('Cannot restore hot reload settings', error)
  }
  if (saved && Object.hasOwn(app.copy.modeNames, saved.mode)) {
    app.options.mode = saved.mode
    app.autoPlay = saved.autoPlay === true
    drawAutoPlay()
  }
  let pace = saved?.paceMs
  try { pace ||= localStorage.getItem('mamizou.paceMs') } catch { /* Storage may be disabled. */ }
  $('autoPace').value = pace || '1800'
  if (!$('autoPace').value) $('autoPace').value = '1800'
  let preferred = saved?.skinId
  try { preferred ||= localStorage.getItem('mamizou.skin') } catch { /* Storage may be disabled. */ }
  const manifests = await packs
  for (const manifest of manifests ?? []) registerSkin(manifest)
  if (!applySkin(preferred || 'minimal')) applySkin('minimal')
  loadStandby()
  const catalog = await meta
  app.cards = catalog?.cards ?? []
  try {
    if (!app.cards.length) throw Error()
    await poll(true, true)
    setInterval(() => poll(), 900)
    if (manifests?.length && app.skin) document.documentElement.dataset.ready = 'true'
  } catch {
    $('best').textContent = t('catalogError')
  }
}
const webview = window.chrome?.webview
const pin = $('pinWindow')
if (webview || new URLSearchParams(location.search).get('desktop') === '1') pin.hidden = false
pin.onclick = () => webview?.postMessage({ type: 'toggleTopmost' })
webview?.addEventListener('message', event => {
  let msg = event.data
  if (typeof msg === 'string') {
    try { msg = JSON.parse(msg) } catch { return }
  }
  if (msg?.type === 'topmost') {
    pin.setAttribute('aria-pressed', String(Boolean(msg.value)))
    pin.hidden = false
  }
})
webview?.postMessage({ type: 'queryTopmost' })
init()
