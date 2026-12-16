import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { createAstraServer } from '../web/astra/server.ts'
import en from '../web/astra/locales/en-US.json' with { type: 'json' }
import zh from '../web/astra/locales/zh-CN.json' with { type: 'json' }

test('only local JSON POSTs can dispatch the fixed Steam URI', async t => {
  const calls: string[] = []
  const server = createAstraServer(async uri => {
    calls.push(uri)
    if (calls.length > 1) throw new Error('Steam unavailable')
  })
  server.listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  const url = origin + '/api/launch-game'
  const post = (source = origin, type = 'application/json') => fetch(url, {
    method: 'POST', headers: { origin: source, 'content-type': type },
    body: JSON.stringify({ uri: 'steam://ignored' }),
  })
  assert.equal((await fetch(url)).status, 404)
  assert.equal((await post('https://example.org')).status, 403)
  assert.equal((await post(origin, 'text/plain')).status, 415)
  assert.equal(calls.length, 0)
  const uri = 'steam://rungameid/4150720//-NoAsyncLoadingThread'
  const response = await post()
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, uri })
  assert.deepEqual(calls, [uri])
  assert.equal((await post()).status, 500)
})

test('both locales explain anti-freeze launch and confirm dispatch', () => {
  assert.equal(zh.launchGame, '防卡死启动游戏')
  assert.equal(en.launchGame, 'Launch Game (Anti-Freeze)')
  assert.equal(zh.launchGameSent, '已通过 Steam 发送防卡死启动指令')
  assert.equal(en.launchGameSent, 'Sent anti-freeze launch command to Steam')
  for (const locale of [zh, en]) {
    assert.match(locale.launchGameHint, /Steam.*-NoAsyncLoadingThread/)
    assert.match(locale.bridgeHint, /-NoAsyncLoadingThread/)
    assert.ok(locale.launchGameFailed.trim())
  }
})
