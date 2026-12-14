import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { request } from 'node:http'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { start } from './astra-server.ts'

test('Astra serves each browser module with JS MIME and rejects raw traversal', async t => {
  const { url } = await start(t)
  for (const name of readdirSync('web/astra/modules')) {
    const response = await fetch(new URL('/modules/' + name, url))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Content-Type'), 'text/javascript; charset=utf-8')
    assert.equal(await response.text(), readFileSync('web/astra/modules/' + name, 'utf8'))
  }
  for (const path of ['/modules/../app.js', '/modules/%2e%2e/app.js', '/modules/extra/../state.js',
    '/modules/state.js%00', '/modules/..\\server.ts', '/modules/nope.js', '/server/saveGuard.ts']) {
    const status = await new Promise(resolve => {
      request(url, { path }, res => { res.resume(); resolve(res.statusCode) }).end()
    })
    assert.equal(status, 404, path)
  }
})

test('install publishes a stamped entrypoint, detects missing modules and repairs updates',
  { skip: process.platform !== 'win32' }, async t => {
    const source = resolve('ue4ss-mod/PukeyStateBridge')
    const { saved, post, url } = await start(t, undefined, source)
    const gameDir = join(saved, 'test-install')
    const bin = join(gameDir, 'PUKEY_GODDESS_SHOT_TRICK/Binaries/Win64')
    const scripts = join(bin, 'ue4ss/Mods/PukeyStateBridge/scripts')
    mkdirSync(bin, { recursive: true })
    const install = async () => {
      const { data } = await post('bridge/install', { gameDir })
      assert.equal(data.installed, true, data.error)
      for (const file of readdirSync(join(source, 'scripts/modules'))) {
        assert.deepEqual(readFileSync(join(scripts,'modules',file)), readFileSync(join(source,'scripts/modules',file)))
      }
      const code = readFileSync(join(scripts, 'main.lua'), 'utf8')
      const build = code.match(/^-- PUKEY_BUILD: ([a-f0-9]{32})/)?.[1]
      assert.ok(build && code.includes('local BUILD = "' + build + '"'))
      assert.ok(code.includes('local SELF_PATH = ' + JSON.stringify(join(scripts,'main.lua'))))
      return build
    }
    const initial = await install()
    const file = join(scripts,'modules/cards.lua')
    renameSync(file, file + '.missing')
    const status = await fetch(url+'bridge/status?gameDir='+encodeURIComponent(gameDir))
    assert.equal((await status.json()).installed, false)
    assert.notEqual(await install(), initial)
  })
