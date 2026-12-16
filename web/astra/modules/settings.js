import { $, app, rewardOverrides, api, notify, all, skins, skinCopy, skinName, bridgeText, t, listSkins, registerSkin } from './state.js'
import { sprite, brandTanukiLeafSvg, icon, failedImages } from './icons.js'
import { minimalBackdrop, geidonteiBackdrop, hellBarBackdrop, chains, counterArt, stillLife } from './backdrop.js'
import { leaves, reduced } from './fx.js'
import { drawAutoPlay, drawOracle, draw, drawLog, drawEndings } from './render.js'
import { drawDecision } from './decisions.js'

function setRetreat(value) {
  app.options.retreatPolicy = value
  for (const btn of all('[data-retreat]')) btn.setAttribute('aria-pressed', btn.dataset.retreat === value)
  $('retreatHint').textContent = t(`retreatHints.${value}`)
}
let preference
try { preference = localStorage.getItem('mamizou.retreatPolicy') } catch {}
export function syncRetreat() {
  const challenge = app.progress?.challengeActive || app.targetEnding === 11 ||
    (app.outOfMatchMode === 'all_endings' && !app.targetEnding && app.progress?.targetEnding === 11)
  const value = Object.hasOwn(app.copy.retreatHints, preference) ? preference : challenge ? 'last_candle' : 'off'
  if (value !== app.options.retreatPolicy) setRetreat(value)
}
setRetreat(Object.hasOwn(app.copy.retreatHints, preference) ? preference : 'off')
for (const btn of all('[data-retreat]')) btn.onclick = () => {
  preference = btn.dataset.retreat
  setRetreat(preference)
  try { localStorage.setItem('mamizou.retreatPolicy', app.options.retreatPolicy) } catch {}
  if (!app.standby) onChange()
}

let onChange
export function connectSettings(callback, syncOutside) {
  onChange = callback
  function apply(mode) {
    app.outOfMatchMode = Object.hasOwn(app.copy.outsideHints, mode) ? mode : 'off'
    for (const b of all('[data-outside]')) b.setAttribute('aria-pressed', b.dataset.outside === app.outOfMatchMode)
    $('outsideHint').textContent = app.copy.outsideHints[app.outOfMatchMode]
    $('endingControl').hidden = app.outOfMatchMode !== 'all_endings'
    if ($('endingControl').hidden) $('endingTarget').value = ''
    app.targetEnding = Number($('endingTarget').value) || undefined
    syncRetreat()
    if (app.autoPlay) {
      if (!app.standby) onChange()
      syncOutside()
    }
  }
  let saved
  try { saved = localStorage.getItem('mamizou.outside') } catch {}
  apply(saved)
  for (const b of all('[data-outside]')) b.onclick = () => {
    apply(b.dataset.outside)
    try { localStorage.setItem('mamizou.outside', app.outOfMatchMode) } catch {}
  }
  $('endingTarget').onchange = () => apply(app.outOfMatchMode)
}

function number(input, fallback) {
  if (input.value === '' || !Number.isFinite(input.valueAsNumber)) return fallback
  const value = input.step === 'any' ? input.valueAsNumber : Math.round(input.valueAsNumber)
  return Math.max(Number(input.min || -Infinity), Math.min(Number(input.max || Infinity), value))
}
function bind(input, current, update) {
  input.value = current
  input.onchange = () => {
    const next = number(input, current)
    current = next
    input.value = next
    update(next)
    onChange()
  }
}

export function drawSettings() {
  for (const key of ['maxDepth','rollouts']) bind($(key), app.options[key], v => app.options[key] = v)
  for (const key of ['winCoins','overDrunkBonus','lossPenalty']) {
    if (document.activeElement !== $(key)) bind($(key), app.state.rewards[key], v => {
      rewardOverrides[key] = app.state.rewards[key] = v
    })
  }
}

const gameDirInput = $('gameDirInput')
function setMessage(el, key) {
  el.dataset.i18n = key
  el.textContent = t(key)
}

let bridgeRequest = 0
async function manageBridge(operation = 'status') {
  const gameDir = gameDirInput.value.trim()
  const checking = operation === 'status'
  const ticket = ++bridgeRequest
  const badge = $('bridgeStatus')
  setMessage(badge, checking ? 'checking' : 'processing')
  badge.classList.remove('ready')
  gameDirInput.readOnly = !checking
  $('installBridge').disabled = $('uninstallBridge').disabled = true
  try {
    const result = await (checking
      ? api('bridge/status?gameDir=' + encodeURIComponent(gameDir))
      : api('bridge/' + operation, { gameDir }))
    if (ticket !== bridgeRequest) return
    if (!gameDir && !gameDirInput.value.trim() && document.activeElement !== gameDirInput) gameDirInput.value = result.gameDir ?? ''
    setMessage(badge, !result.gameDir ? 'missingGame' : result.installed ? 'enabled' : 'disabled')
    badge.classList.toggle('ready', result.installed)
    setMessage($('bridgeHint'), !result.gameDir ? 'chooseGame' : result.installed && !result.hasRuntime
      ? 'missingRuntime' : operation === 'install' ? 'installed' : operation === 'uninstall' ? 'uninstalled' : 'bridgeHint')
    $('installBridge').disabled = !result.gameDir
    $('uninstallBridge').disabled = !result.hasBridge
  } catch (error) {
    if (ticket !== bridgeRequest) return
    setMessage(badge, 'failed')
    const locked = error.code === 'BRIDGE_FILE_LOCKED'
    setMessage($('bridgeHint'), locked ? 'bridgeLocked' : 'bridgeHint')
    notify(locked ? t('bridgeLocked') : bridgeText(error.message))
    $('installBridge').disabled = $('uninstallBridge').disabled = false
  } finally {
    if (ticket === bridgeRequest) gameDirInput.readOnly = false
  }
}
gameDirInput.oninput = () => manageBridge()
gameDirInput.onblur = () => {
  if (!gameDirInput.value.trim() && !gameDirInput.readOnly) manageBridge()
}
$('installBridge').onclick = () => manageBridge('install')
$('uninstallBridge').onclick = () => manageBridge('uninstall')
$('launchGame').onclick = async function () {
  this.disabled = true
  try {
    await api('launch-game', {})
    notify(t('launchGameSent'))
  } catch {
    notify(t('launchGameFailed'))
  } finally {
    this.disabled = false
  }
}
let saving = false
let saveInfo
function drawSave() {
  if (!saveInfo) return
  const { message, foundSave, hasBackup, backupTime, error } = saveInfo
  $('saveStatus').textContent = [message && t(message), error ? bridgeText(error) : t(foundSave ? 'foundSave' : 'missingSave'),
    !error && (hasBackup ? t('latestBackup') + new Date(backupTime).toLocaleString(app.lang) : t('noBackup'))]
    .filter(Boolean).join(' · ')
}
async function manageSave(action = 'status') {
  if (saving) return
  if (action === 'restore' && !confirm(t('confirmRestore'))) return
  saving = true
  const status = $('saveStatus')
  $('backupSave').disabled = $('restoreSave').disabled = true
  saveInfo = null
  setMessage(status, 'saving')
  let message = ''
  try {
    if (action !== 'status') {
      try {
        await api('save/' + action, {})
        message = action === 'backup' ? 'backedUp' : 'restored'
      } catch (error) {
        message = 'failed'
        notify(bridgeText(error.message))
      }
      if (message !== 'failed') notify(t(message))
    }
    const { foundSave, savePath, hasBackup, backupTime } = await api('save/status')
    status.title = savePath || ''
    saveInfo = { message, foundSave, hasBackup, backupTime }
    $('backupSave').disabled = !foundSave
    $('restoreSave').disabled = !hasBackup
  } catch (error) {
    saveInfo = { message, error: error.message }
  } finally {
    drawSave()
    saving = false
  }
}
$('backupSave').onclick = () => manageSave('backup')
$('restoreSave').onclick = () => manageSave('restore')
$('settings').onclick = () => {
  manageSave()
  drawSettings()
  $('settings').setAttribute('aria-expanded','true')
  $('drawer').showModal()
  $('drawer').querySelector('.drawer-body').scrollTop = 0
  if (!gameDirInput.readOnly) manageBridge()
}
$('drawer').onclose = () => $('settings').setAttribute('aria-expanded','false')
all('dialog').forEach(d => {
  d.onclick = e => {
    if (e.target.closest('[data-close]')) d.close()
    if (e.target !== d) return
    const rect = d.getBoundingClientRect()
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) d.close()
  }
})

$('language').onchange = () => {
  app.lang = $('language').value
  try { localStorage.setItem('mamizou.lang', app.lang) } catch {}
  window.chrome?.webview?.postMessage({ type: 'language', value: app.lang })
  $('toast').hidden = true
  applySkin(app.skin.id)
}

const customVars = new Set()
function nextSkin() {
  const ids = [...skins.keys()]
  return skins.get(ids[(ids.indexOf(app.skin.id) + 1) % ids.length])
}
export function applySkin(id) {
  if (!skins.has(id)) return false
  app.skin = skins.get(id)
  try { localStorage.setItem('mamizou.skin', id) } catch { /* Storage may be disabled. */ }
  app.copy = skinCopy(app.skin)
  document.documentElement.lang = app.lang
  $('language').value = app.lang
  for (const el of all('[data-i18n]')) el.textContent = t(el.dataset.i18n)
  drawSave()
  drawEndings()
  drawLog()
  for (const el of all('[data-aria]')) el.setAttribute('aria-label', t(el.dataset.aria))
  for (const el of all('[data-title]')) el.title = t(el.dataset.title)
  for (const el of all('[data-placeholder]')) el.placeholder = t(el.dataset.placeholder)
  setRetreat(app.options.retreatPolicy)
  $('outsideHint').textContent = app.copy.outsideHints[app.outOfMatchMode]
  drawAutoPlay()
  const root = document.documentElement
  root.dataset.theme = app.skin.baseTheme ?? 'minimal'
  app.minimal = root.dataset.theme === 'minimal'
  root.dataset.skin = app.skin.id
  app.woodland = root.dataset.theme === 'geidontei'
  customVars.forEach(key => root.style.removeProperty(key))
  customVars.clear()
  for (const [key,value] of Object.entries(app.skin.themeVars ?? {})) {
    if (!/^--[\w-]+$/.test(key)) continue
    root.style.setProperty(key,value)
    customVars.add(key)
  }
  $('themeName').textContent = skinName(app.skin)
  $('theme').title = t('themeTip', { name: skinName(nextSkin()) })
  $('emblem').innerHTML = sprite('/brand/emblem.png', 'skin-img emblem-img') || brandTanukiLeafSvg
  $('backdrop').innerHTML = sprite(app.skin.assets?.backdrop,'skin-backdrop') || (app.minimal ? minimalBackdrop() : app.woodland ? geidonteiBackdrop() : hellBarBackdrop())
  $('chains').innerHTML = root.dataset.theme === 'hell-bar' ? chains() : ''
  document.querySelector('.surface').innerHTML = counterArt()
  $('stillLife').innerHTML = stillLife()
  drawOracle()
  all('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon))
  leaves()
  if (app.state) {
    draw()
    drawDecision()
  }
  return true
}
// Image errors don't bubble. Remember failed URLs so a redraw never retries a bad sprite.
document.addEventListener('error', event => {
  const img = event.target
  if (!(img instanceof HTMLImageElement) || !img.isConnected) return
  const url = img.getAttribute('src')
  if (url && !failedImages.has(url)) {
    failedImages.add(url)
    applySkin(app.skin.id)
  }
}, true)
window.MamizouSkinAPI = { listSkins, getActiveSkin: () => app.skin, registerSkin, applySkin }
$('theme').onclick = () => applySkin(nextSkin().id)
reduced.onchange = leaves
