import { skinCopy } from '../web/astra/modules/state.js'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { scanSkins, skinFile, validManifest } from '../web/astra/skins.ts'

test('oracle images are auto-discovered without an explicit assets block', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'oracle-skin-'))
  try {
    const folder = join(dir.path, 'custom')
    mkdirSync(folder)
    const manifest = { schemaVersion: 1, id: 'custom', name: 'Custom' }
    writeFileSync(join(folder, 'skin.json'), JSON.stringify(manifest), 'utf8')
    for (const name of ['oracle-open.png', 'oracle-closed.png']) {
      const asset = await skinFile('/skins/geidontei/' + name)
      assert.ok(asset)
      writeFileSync(join(folder, name), readFileSync(asset.path))
    }
    const [custom] = await scanSkins(dir.path)
    assert.equal(custom.assets.oracleOpen, '/skins/custom/oracle-open.png')
    assert.equal(custom.assets.oracleClosed, '/skins/custom/oracle-closed.png')
    for (const field of ['oracleOpen','oracleClosed'])
      assert.equal(validManifest({ ...manifest, assets: { [field]: 5 } }, 'custom'), false)
    for (const field of ['loading','standbyHint'])
      assert.equal(validManifest({ ...manifest, labels: { [field]: false } }, 'custom'), false)
  } finally { dir.remove() }
})

test('Geidontei loading text and unique pendulum spell stay local to the skin', async () => {
  const [minimal, geidontei, hell] = await scanSkins()
  assert.equal(skinCopy(minimal).standbyHint, '等待对局...')
  assert.equal(skinCopy(minimal).loading, '推演中...')
  for (const skin of [minimal, hell]) {
    if (!skin) continue
    assert.doesNotMatch(JSON.stringify(skinCopy(skin)), /少女祈祷/)
    assert.equal(skin.assets.oracleOpen, null)
    assert.equal(skin.assets.oracleClosed, null)
  }
  assert.equal(skinCopy(geidontei).loading, '少女祈祷中...')
  assert.equal(skinCopy(geidontei).standbyHint, '少女祈祷中...')
  assert.equal(geidontei.cardSpells?.INSPECT, '視符「ナズーリンペンデュラム」')
  const spells = Object.values(geidontei.cardSpells!)
  assert.equal(new Set(spells).size, spells.length)
})
