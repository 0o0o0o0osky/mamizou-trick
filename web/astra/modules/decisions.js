import { retreatLabel, hasCoinFace, nameOf, escapeHTML, $, app, skins, skinCopy, t, htmlText, flipping, discarding, shouldRerollFamRule, all } from './state.js'

export const percent = n => +(n * 100).toFixed(1) + '%'
const amount = n => +n.toFixed(2)
export function describe(action) {
  if (action.type === 'QUIT_TO_TITLE') return ['exit',t('quit'),'']
  if (action.type === 'DRINK') return ['glass',t('drink'),t('cup', { cup: action.cupIndex + 1 })]
  if (hasCoinFace(action)) return [action.cardId, nameOf(action.cardId),
    t('coinTarget', { cup: action.targets[0] + 1, face: action.targets[1] === 0 ? app.copy.heaven : app.copy.hell })]
  return [action.cardId,nameOf(action.cardId),action.targets.length ? t('cup', { cup: action.targets.map(i => i+1).join(t('separator')) }) : '']
}

function actionText(label,target) {
  return escapeHTML(label) + (target ? ` <span>${escapeHTML(target)}</span>` : '')
}
export function clearDecision() {
  const hero = $('best')
  hero.classList.remove('evac')
  hero.removeAttribute('title')
  delete hero.dataset.rank
  $('ranked').replaceChildren()
  mark()
}

function spellName(skin, group, key) {
  const manifest = skins.get(skin.id)
  return skin.locales?.[app.lang]?.[group]?.[key] ?? skin[group]?.[key]
    ?? manifest?.locales?.[app.lang]?.[group]?.[key] ?? manifest?.[group]?.[key]
}

export function effectLine(action, context = app) {
  const { skin, state, lastAnswer } = context
  const copy = context.copy ?? skinCopy(skin)
  const labels = context.labels ?? copy
  const effect = (id, params) => t('effects.' + id, params, copy)
  const key = action.type === 'PLAY_CARD' ? action.cardId : action.type
  const spell = spellName(skin, 'cardSpells', key)
    ?? (key === 'QUIT_TO_TITLE' ? spellName(skin, 'spells', key) : null)
  const line = detail => spell ? spell + (app.lang === 'zh-CN' ? '：' : ' · ') + detail : detail
  const { drunkenness: p, maxDrunkenness: pMax } = state.player
  const card = state.hand[action.handIndex] ?? state.hand.find(item => item.id === key)
  const lvl = card?.effectiveLevel ?? card?.level ?? 1
  const i = Math.min(3, lvl - 1)
  const [c, b] = action.targets ?? []
  const prepared = lastAnswer?.state ?? state
  const cup = prepared.cups[action.cupIndex ?? c]
  switch (key) {
    case 'QUIT_TO_TITLE':
      return line(effect('retreat'))
    case 'DRINK': {
      const actor = prepared.turn === 'GODDESS' ? prepared.goddess : prepared.player
      const delta = prepared.turn === 'GODDESS' ? 0 : prepared.hand.reduce((sum, item) => {
        if ((item.turnsLeft ?? 2) <= 0) return sum
        const level = Math.max(1, Math.min(4, Math.trunc(item.level ?? 1)))
        if (item.id === 'DEMON_LIVER') return sum - level
        if (item.id === 'BAD_DRUNK' || item.id === 'DEAD_DRUNK') return sum + level
        return sum
      }, 0)
      const next = value => Math.max(0, actor.drunkenness + (value > 0 ? Math.max(0, value + delta) : value))
      const pool = prepared.remainingPool
      const raw = Array.isArray(pool) ? pool : pool?.possibilities?.flatMap(row => row.probability > 0 ? row.values : [])
      const values = cup.knownValue != null ? [next(cup.knownValue)]
        : raw?.map(value => next(Math.min(99, value * (cup.multiplier ?? 1))))
      if (!values?.length) return line(effect('unknown', { drunk: actor.drunkenness, max: actor.maxDrunkenness }))
      const min = Math.min(...values)
      const max = Math.max(...values)
      return line(effect('drink', { drunk: actor.drunkenness, next: min === max ? min : min + ' ~ ' + max, max: actor.maxDrunkenness }))
    }
    case 'COOL_OFF': {
      const drop = [8,8,8,10][i]
      const loss = [3,2,1,1][i]
      return line(effect('cool', { p, next: Math.max(0, p - drop), pMax, newMax: Math.max(1, pMax - loss) }))
    }
    case 'ICE_PICK':
      return line(effect('ice', { p, next: Math.max(0, p - 10) }))
    case 'INSPECT': {
      const bonus = [0,30,60,90][i]
      return line(effect('inspect', { cup: c+1 }) + (bonus ? effect('bonus', { bonus }) : ''))
    }
    case 'DEVIL_BLESSING': {
      const factor = [2,3,4,5][i]
      const mult = cup.multiplier ?? 1
      return line(cup.knownValue != null
        ? effect('strength', { cup: c+1, value: cup.knownValue, next: Math.min(99, cup.knownValue * factor) })
        : effect('multiply', { cup: c+1, mult, next: mult * factor }))
    }
    case 'DOUBLE_DRINK': {
      const g = state.cups.findIndex((_, j) => j !== c && j !== b)
      return line(effect('double', { cup: c+1, second: b+1, name: labels.goddessName, last: g+1 }))
    }
    case 'BELL_OF_CONFUSION':
      return line(effect('bell', { chance: [50,70,90,100][i], name: labels.goddessName }))
    case 'BREAK_CUP':
      return line(effect('break', { cup: c+1 }))
    case 'HEAVEN_HELL': {
      const hit = b === 0 || b === 1 ? [60,75,88,95][i] : 50
      const [first, second] = b === 1 ? ['+9', '-3'] : ['-3', '+9']
      return line(effect('coin', { cup: c+1, first, hit, second, miss: 100-hit }))
    }
    case 'STIMULANT':
      return line(effect('liver', { count: state.drinksThisRound ?? 1, lvl }))
    case 'RESET_SHOT':
      return line(effect('reset'))
    case 'VOMIT_KISS':
      return line(effect('kiss'))
    default:
      return spell ?? ''
  }
}
function describeUpgrade({ option, effect }) {
  const { cardId, kind, stat } = option
  if (kind === 'STAT_UPGRADE') {
    const label = stat === 'CANDLES' ? app.copy.candles : t('maxDrunk')
    return [actionText(label, '+' + option.amount), effect.replace(stat, label)]
  }
  const remove = kind === 'REMOVE_CARD'
  const move = actionText((remove ? t('remove') : t('upgrade')) + nameOf(cardId), remove ? '' : '→ Lv.' + option.toLevel)
  const spell = spellName(app.skin, 'cardSpells', cardId)
  let detail = effect.slice(cardId.length + 1)
  if (remove) detail = t('removeDetail')
  else {
    const metrics = app.copy.metrics
    const metric = Object.keys(metrics).find(key => detail.includes(key))
    if (metric) {
      detail = metrics[metric] + ' ' + detail.replaceAll(/Lv\d+ /g, '').replaceAll(metric + ' ', '')
    } else detail = detail.replaceAll('Lv', 'Lv.')
  }
  return [move, spell ? spell + ' · ' + detail : detail]
}

function drawBarAdvice(hero) {
  if (!app.barAdvice.length) {
    hero.innerHTML = `<h2>${htmlText('barTitle')}</h2><div class="move">${htmlText('barWaiting')}</div>`
    return
  }
  const [move, effect] = describeUpgrade(app.barAdvice[0])
  hero.innerHTML = `<h2>#1 ${htmlText('barRank')} · ${escapeHTML(app.copy.modeNames[app.options.mode] ?? app.options.mode)}</h2>
    <div class="move">${move}</div><p class="effect-line">${escapeHTML(effect)}</p>`
  $('ranked').innerHTML = app.barAdvice.slice(1, 4).map((advice, i) => {
    const [move, detail] = describeUpgrade(advice)
    return `<div class="alternative"><b>#${i + 2}</b><div>${move}
      <small> · ${escapeHTML(detail)}</small></div></div>`
  }).join('')
}

export function drawDecision() {
  const hero = $('best')
  if (flipping()) {
    clearDecision()
    const waiting = app.liveChoiceMeta.screen === 'COIN_RESULT' ? t('coinResult') : t('coinWaiting')
    hero.innerHTML = `<h2>${htmlText('screenNames.COIN_FLIP')}</h2><div class="move">${escapeHTML(waiting)}</div>`
    if (app.woodland && app.copy.loading) {
      const note = document.createElement('p')
      note.className = 'waiting'
      note.textContent = app.copy.loading
      hero.append(note)
    }
    return
  }
  if (discarding()) {
    clearDecision()
    hero.innerHTML = `<h2>${htmlText('discardTitle')}</h2><div class="move">${htmlText('screenNames.DISCARD')}</div><p>${htmlText('discardHint')}</p>`
    return
  }
  if (app.standby) {
    clearDecision()
    if (app.state.exploring) return drawBarAdvice(hero)
    hero.innerHTML = `<h2>${htmlText('standbyHeader')}</h2><div class="move">${htmlText('standbyTitle')}</div><p>${htmlText('standbySub')}</p>`
    return
  }
  if (!app.lastAnswer) {
    if ($('decisions').getAttribute('aria-busy') === 'true') {
      clearDecision()
      hero.innerHTML = '<div class="move waiting">' + escapeHTML(app.copy.loading) + '</div>'
    }
    return
  }
  const {result, elapsedMs} = app.lastAnswer
  const [top,...others] = result.rankedActions
  clearDecision()
  if (shouldRerollFamRule(app.lastAnswer)) {
    hero.innerHTML = `<div class="deck-banner">${htmlText('ruleBanner')}</div>`
    if (top) mark()
    return
  }
  if (!top) {
    const lost = app.state.player.drunkenness >= app.state.player.maxDrunkenness
    const won = app.state.goddess.drunkenness >= app.state.goddess.maxDrunkenness
    const outcomes = app.copy.outcomes
    const fallback = lost ? outcomes.PLAYER_LOSS : won ? outcomes.PLAYER_WIN : t('nextRound')
    hero.innerHTML = `<div class="move">${escapeHTML(outcomes[app.state.terminal] ?? fallback)}</div>`
    return
  }
  const [id,label,target] = describe(top.action)
  const exit = id === 'exit'
  hero.classList.toggle('evac',exit)
  const flavor = spellName(app.skin, 'spells', exit ? 'QUIT_TO_TITLE' : app.options.mode)
  const title = exit ? retreatLabel(result.retreatReason) : app.state.turn === 'GODDESS' ? t('prediction', { name: app.copy.goddessName }) : t('bestMove')
  hero.dataset.rank = 0
  hero.title = (flavor ? flavor + ' · ' : '') + (top.sampled ? t('sampled') : t('exact')) + ' · ' + elapsedMs.toFixed(1) + ' ms'
  const modeTag = app.copy.modeNames[app.options.mode] ?? app.options.mode
  const screenNote = app.liveChoiceMeta?.screen === 'DRINK_DECK' && app.lastAnswer.deckAdvice?.decision === 'REROLL_DRINKS'
    ? `<div class="deck-banner">${htmlText('deckBanner')}</div>`
    : ''
  hero.innerHTML = `<h2>#1　${escapeHTML(title)} · ${escapeHTML(modeTag)}</h2>
    <div class="move">${actionText(label,target)}</div>
    <div class="metrics">
      <div><strong>${percent(top.winProb)}</strong>${htmlText('winRate')}</div>
      <div><strong>${percent(top.overDrunkProb)}</strong>${htmlText('overRate')}</div>
      <div><strong>${amount(top.expectedCoins)}</strong>${htmlText('expected', { coins: app.copy.coins })}</div>
    </div>
    <p class="effect-line">${escapeHTML(effectLine(top.action))}</p>
    ${screenNote}`
  $('ranked').innerHTML = others.slice(0,3).map(({action,winProb,expectedCoins},idx) => {
    const [,name,to] = describe(action)
    return `<div tabindex="0" class="alternative" data-rank="${idx+1}">
      <b>#${idx+2}</b><div>${actionText(name,to)}</div>
      <span title="${htmlText('winRate')}">${percent(winProb)}</span><span title="${htmlText('expected', { coins: app.copy.coins })}">${amount(expectedCoins)}</span></div>`
  }).join('')
  mark()
}
export function mark(el) {
  const a = app.lastAnswer?.result.rankedActions[el?.dataset.rank ?? 0]?.action
  const indices = a?.type === 'DRINK' ? [a.cupIndex] : hasCoinFace(a) ? [a.targets[0]] : a?.targets ?? []
  all('#cups .cup').forEach((cup,i) => cup.classList.toggle('target',indices.includes(i)))
  all('#hand .card').forEach((card,i) => card.classList.toggle('target',a?.type === 'PLAY_CARD' && a.handIndex === i))
}
