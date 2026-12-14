import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { start } from './astra-server.ts'
import { languageFor, skinCopy, skins, t } from '../web/astra/modules/state.js'
import { validManifest } from '../web/astra/skins.ts'
import zh from '../web/astra/locales/zh-CN.json' with { type: 'json' }
import en from '../web/astra/locales/en-US.json' with { type: 'json' }

test('both locale routes serve the bundled catalogs and copy.json aliases Chinese', async context => {
  const { url } = await start(context)
  for (const [path, expected] of [['/locales/zh-CN.json', zh], ['/locales/en-US.json', en], ['/copy.json', zh]] as const) {
    const response = await fetch(new URL(path, url))
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type')!, /^application\/json/)
    assert.deepEqual(await response.json(), expected)
  }
  assert.equal((await fetch(new URL('/locales/other.json', url))).status, 404)
})

function leaves(tree: object, prefix = ''): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix + key
    if (typeof value === 'string') {
      assert.ok(value.trim(), path)
      result[path] = (value.match(/\$\{\w+\}/g) ?? []).sort()
    } else Object.assign(result, leaves(value, path + '.'))
  }
  return result
}

test('every locale has the same keys and placeholders, including UI references', () => {
  assert.equal(zh.bridgeLocked, '无法写入桥接文件（可能正被游戏占用或权限不足）。请先完全关闭游戏后再试；如仍失败请以管理员身份运行。')
  assert.equal(en.bridgeLocked, 'Cannot write bridge files (in use by the game or permission denied). Close the game completely and try again, or run as administrator.')
  const keys = leaves(zh)
  assert.deepEqual(leaves(en), keys)
  const read = (path: string) => readFileSync('web/astra/' + path, 'utf8')
  const html = read('index.html')
  const js = [read('app.js'), ...readdirSync('web/astra/modules').filter(f => f.endsWith('.js'))
    .map(f => read('modules/' + f))].join('\n')
  for (const [, key] of [...html.matchAll(/data-(?:i18n|aria|title|placeholder)="([^"]+)"/g),
    ...js.matchAll(/\b(?:t|htmlText)\('([^']+)'[,)]/g)]) assert.ok(Object.hasOwn(keys, key), key)
  assert.doesNotMatch(html + js, /\p{Script=Han}/u)
  for (const skin of skins.values()) {
    for (const locale of ['zh-CN', 'en-US']) {
      const copy = skinCopy(skin, locale)
      assert.deepEqual(leaves(copy), keys)
      if (locale === 'en-US') {
        assert.equal(copy.oracleLabel, skin.id === 'geidontei' ? 'Mind Read' : 'X-Ray')
        const { language, chinese, ...rest } = copy
        assert.doesNotMatch(JSON.stringify(rest), /\p{Script=Han}/u)
      }
    }
  }
})

test('stored language wins, and localized skin overrides preserve legacy siblings', () => {
  assert.equal(languageFor(undefined, undefined), 'zh-CN')
  assert.equal(languageFor('unknown', 'zh-TW'), 'zh-CN')
  assert.equal(languageFor(null, 'de-DE'), 'en-US')
  assert.equal(languageFor('zh-CN', 'en-US'), 'zh-CN')
  const skin = { schemaVersion: 1, id: 'custom', name: 'Custom', labels: { coins: 'Stars' },
    copy: { modeTips: { campaign: 'Legacy' } }, locales: { 'en-US': { modeTips: { campaign: 'New' } } } }
  assert.ok(validManifest(skin, skin.id))
  assert.equal(validManifest({ ...skin, locales: { 'en-US': false } }, skin.id), false)
  assert.equal(skinCopy(skin, 'zh-CN').modeTips.campaign, 'Legacy')
  const copy = skinCopy(skin, 'en-US')
  assert.equal(copy.coins, 'Stars')
  assert.equal(copy.modeTips.campaign, 'New')
  assert.equal(t('modeTips.SHOWTIME', {}, copy), en.modeTips.SHOWTIME)
})
