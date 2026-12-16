import defaults from '../locales/zh-CN.json' with { type: 'json' }
import english from '../locales/en-US.json' with { type: 'json' }

const locales = { 'zh-CN': defaults, 'en-US': english }
export function languageFor(saved, browserLanguage) {
  if (Object.hasOwn(locales, saved)) return saved
  return !browserLanguage || browserLanguage.startsWith('zh') ? 'zh-CN' : 'en-US'
}
let savedLanguage
if (typeof window !== 'undefined') {
  const url = new URL(location.href)
  const seed = url.searchParams.get('lang')
  if (window.chrome?.webview && Object.hasOwn(locales, seed)) {
    savedLanguage = seed
    try { localStorage.setItem('mamizou.lang', seed) } catch {}
    url.searchParams.delete('lang')
    history.replaceState(history.state, '', url)
  } else {
    try { savedLanguage = localStorage.getItem('mamizou.lang') } catch {}
  }
}
const lang = languageFor(savedLanguage, globalThis.window?.navigator?.language)

export const $ = id => document.getElementById(id)
export const all = selector => [...document.querySelectorAll(selector)]

export const escapeHTML = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')

// Only known text leaves can be overridden. Preserve sibling defaults and ignore
// mismatched types, even for manifests registered directly via the browser API.
function mergeText(base, overrides) {
  if (typeof base === 'string') return typeof overrides === 'string' ? overrides : base
  if (!overrides || typeof overrides !== 'object') return base
  return Object.fromEntries(Object.entries(base).map(([key, value]) =>
    [key, mergeText(value, Object.hasOwn(overrides, key) ? overrides[key] : undefined)]))
}

export function skinCopy(skin, language = app.lang) {
  const base = mergeText(mergeText(locales[language], skin.labels), skin.copy)
  return mergeText(base, skin.locales?.[language])
}

export function skinName(skin) {
  return skin.locales?.[app.lang]?.skinName ?? skin.name
}

export const isIdle = text => text.startsWith(defaults.idlePrefix)
export const isRetreatPaused = text => text?.includes(defaults.bridgeMessages.pause)

// The Lua bridge and older servers send Chinese prose, sometimes with a timestamp.
const bridgePhrases = ['bridgeMessages', 'cardNames'].flatMap(group =>
  Object.entries(defaults[group]).map(([key, source]) => [source, group + '.' + key]))
for (const key of ['missingSave', 'noBackup', 'chooseGame']) bridgePhrases.push([defaults[key], key])
bridgePhrases.sort(([a], [b]) => b.length - a.length)

export function bridgeText(text, fallback = 'failed') {
  if (!text || app.lang === 'zh-CN') return text
  if (!/\p{Script=Han}/u.test(text)) return text
  for (const [source, key] of bridgePhrases) text = text.replaceAll(source, t(key))
  return text.replaceAll('：', ' · ').replaceAll('，', ', ')
    .replace(/\p{Script=Han}+/gu, t(fallback)).replace(/#(\d+) cup/g, 'cup #$1')
}

export function t(key, params = {}, copy = app.copy) {
  const template = key.split('.').reduce((obj, part) => obj?.[part], copy)
  if (typeof template !== 'string') return ''
  return template.replace(/\$\{(\w+)\}/g, (_, name) => params[name] ?? '')
}
export const htmlText = (key, params) => escapeHTML(t(key, params))

export const skins = new Map()

export const app = {
  lang, skin: null, copy: locales[lang], minimal: true, woodland: false,
  state: null, options: { mode: "PUSH_WIN", retreatPolicy: "off", maxDepth: 5, rollouts: 256 },
  cards: [], truth: [], barAdvice: [], lastAnswer: null, standby: true,
  outOfMatchMode: 'off', targetEnding: undefined,
  oracle: false, autoPlay: false, liveVersion: '', revision: 0,
  campaignStyle: 'PUSH_WIN', liveChoiceMeta: { screen: 'NONE' },
}

export const listSkins = () => [...skins.values()]
export function registerSkin(manifest) {
  if (manifest?.schemaVersion !== 1 || typeof manifest.id !== 'string' ||
      !/^[\w-]+$/.test(manifest.id) || !manifest.name) throw Error(t('invalidSkin'))
  skins.set(manifest.id, manifest)
  return manifest
}
app.skin = registerSkin({ schemaVersion: 1, id: 'minimal', baseTheme: 'minimal', name: defaults.skinName, particles: 'vortex' })

// Offline consumers of effectLine have no skin discovery endpoint.
if (import.meta.url.startsWith('file:')) {
  for (const id of ['minimal', 'geidontei', 'hell-bar']) {
    try {
      const { default: manifest } = await import(`../skins/${id}/skin.json`, { with: { type: 'json' } })
      registerSkin(manifest)
    } catch { /* Optional skins may be absent in a public build. */ }
  }
  app.skin = skins.get('minimal')
  app.copy = skinCopy(app.skin)
}

export function retreatLabel(reason) {
  return app.copy.retreat[reason] ?? defaults.retreat[reason] ?? app.copy.retreat.always
}

export function hasCoinFace(action) {
  return action?.type === 'PLAY_CARD' && action.cardId === 'HEAVEN_HELL' && action.targets?.length >= 2
}
export function shouldRerollFamRule(answer) {
  return app.liveChoiceMeta?.screen === 'FAM_RULE' && answer.famAdvice?.decision === 'REROLL_FAM_RULE'
}

export function nameOf(id) {
  const key = id === 'DEAD_DRUNK' ? 'BAD_DRUNK' : id
  const names = app.cards.find(c => c.id === key)?.name.split(' / ')
  return app.skin.locales?.[app.lang]?.cardNames?.[id] ?? app.skin.cardNames?.[id]
    ?? app.copy.cardNames[key] ?? names?.[app.lang === 'en-US' ? 1 : 0] ?? names?.[0] ?? t('unknownCard')
}
export const cardText = id => escapeHTML(nameOf(id))
export const discarding = () => app.liveChoiceMeta?.screen === 'DISCARD'
export const flipping = () => ['COIN_FLIP','COIN_RESULT'].includes(app.liveChoiceMeta?.screen)
export const hidden = c => c.knownValue === null && !c.consumed

let toastTimer
export function notify(message) {
  const drawer = $('drawer')
  if (drawer.open) drawer.append($('toast'))
  else if (drawer.contains($('toast'))) document.body.append($('toast'))
  $('toast').textContent = message
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('toast').hidden = true, 2400)
}
export async function api(path, data) {
  const response = await fetch('/api/' + path, data && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  const json = await response.json()
  if (!response.ok) throw Object.assign(new Error(json.error), { code: json.code })
  return json
}

export const rewardOverrides = {}
export function applyModifiers() {
  app.state.modifiers = app.state.modifiers.filter(id =>
    !['card-thresholds','CARD_THRESHOLDS','heaven-hell-control','HEAVEN_HELL_CONTROL'].includes(id))
  if ($('thresholds').checked) app.state.modifiers.push('card-thresholds')
  if ($('coinControl').value === 'CONTROLLED') app.state.modifiers.push('heaven-hell-control')
}
