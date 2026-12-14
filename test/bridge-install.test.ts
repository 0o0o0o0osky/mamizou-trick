import assert from 'node:assert/strict'
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempDisposableSync, readdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { request } from 'node:http'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { bridgeFileError } from '../web/astra/server/gameBridge.ts'
import { start } from './astra-server.ts'

test('bridge file errors hide filesystem details and identify locks and permission failures', () => {
  for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
    const failure = bridgeFileError(Object.assign(new Error('private path'), { code }))
    assert.equal(failure?.code, 'BRIDGE_FILE_LOCKED')
    assert.equal(failure.error, 'Cannot write bridge files (in use by the game or permission denied). Close the game completely and try again, or run as administrator.')
  }
  assert.equal(bridgeFileError(Object.assign(new Error(), { code: 'ENOENT' })), undefined)
})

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
    const engine = join(saved, 'Config/Windows/Engine.ini')
    assert.match(readFileSync(engine, 'utf8'), /\[\/Script\/Engine\.StreamingSettings\]\r?\ns\.AsyncLoadingThreadEnabled=False/)
    const file = join(scripts,'modules/cards.lua')
    renameSync(file, file + '.missing')
    const status = await fetch(url+'bridge/status?gameDir='+encodeURIComponent(gameDir))
    assert.equal((await status.json()).installed, false)
    assert.notEqual(await install(), initial)
    assert.equal((await post('bridge/uninstall', { gameDir })).status, 200)
    assert.doesNotMatch(readFileSync(engine, 'utf8'), /AsyncLoadingThreadEnabled/)
  })

test('bridge keeps only the bridge active among stock mods and preserves user INI settings',
  { skip: process.platform !== 'win32' }, async t => {
    const sandbox = mkdtempDisposableSync(join(tmpdir(), 'bridge-saved-'))
    t.after(() => sandbox.remove())
    const source = join(sandbox.path, 'bundle')
    cpSync('ue4ss-mod/PukeyStateBridge', join(source, 'PukeyStateBridge'), { recursive: true })
    const runtime = join(source, 'ue4ss-runtime/ue4ss')
    mkdirSync(runtime, { recursive: true })
    writeFileSync(join(runtime, 'UE4SS-settings.ini'), '[Debug]\nConsoleEnabled = 0\n')
    const { saved, post } = await start(t, undefined, source, sandbox.path)
    const gameDir = join(saved, 'game')
    const ue = join(gameDir, 'PUKEY_GODDESS_SHOT_TRICK/Binaries/Win64/ue4ss')
    const mods = join(ue, 'Mods/mods.txt')
    const settings = join(ue, 'UE4SS-settings.ini')
    const config = join(sandbox.path, 'Config/Windows')
    const engine = join(config, 'Engine.ini')
    mkdirSync(config, { recursive: true })
    mkdirSync(join(ue, 'Mods'), { recursive: true })
    const dlls = ['../dwmapi.dll', 'UE4SS.dll']
    const timestamp = new Date('2000-01-01T00:00:00Z')
    for (const dll of dlls) {
      writeFileSync(join(runtime, dll), 'original')
      const dest = join(ue, dll)
      writeFileSync(dest, 'original')
      utimesSync(dest, timestamp, timestamp)
      linkSync(dest, dest + '.link')
    }
    const stock = ['CheatManagerEnablerMod', 'ConsoleEnablerMod', 'SplitScreenMod', 'LineTraceMod',
      'BPModLoaderMod', 'BPML_GenericFunctions', 'Keybinds', 'EventViewerMod', 'ConsoleCommandsMod', 'KismetDebuggerMod']
    writeFileSync(mods, ['; keep', 'ThirdParty : 0', 'PukeyStateBridge:0', 'pukeystatebridge:1',
      ...stock.map(name => name + ' : 1')].join('\r\n'))
    const debug = '\uFEFF[Debug]\r\n; ConsoleEnabled = 1\r\nConsoleEnabled = 1\r\nGuiConsoleEnabled=1 ; gui\r\nGuiConsoleVisible = 1\r\nGuiConsoleFontScaling = 2\r\n'
    writeFileSync(settings, debug)
    const original = '[Other]\r\ns.AsyncLoadingThreadEnabled=False\r\n[/Script/Engine.StreamingSettings]\r\n; keep\r\ns.Other=2\r\n'
    writeFileSync(engine, original)
    const read = (path: string) => readFileSync(path, 'utf8')
    for (let i = 0; i < 2; i++) {
      assert.equal((await post('bridge/install', { gameDir })).data.installed, true)
      for (const dll of dlls) {
        const dest = join(ue, dll)
        const info = statSync(dest, { bigint: true })
        assert.equal(info.ino, statSync(dest + '.link', { bigint: true }).ino)
        assert.equal(Number(info.mtimeMs), timestamp.getTime())
      }
      assert.deepEqual(read(mods).match(/^.+:\s*1$/gm), ['PukeyStateBridge : 1'])
      for (const name of stock) assert.ok(read(mods).includes(name + ' : 0'))
      assert.ok(read(mods).includes('; keep\r\nThirdParty : 0'))
      assert.equal(read(settings), '\uFEFF[Debug]\r\n; ConsoleEnabled = 1\r\nConsoleEnabled = 0\r\nGuiConsoleEnabled=0 ; gui\r\nGuiConsoleVisible = 0\r\nGuiConsoleFontScaling = 2\r\n')
      assert.equal(read(engine), original.replace('; keep', 's.AsyncLoadingThreadEnabled=False\r\n; keep'))
      assert.equal(existsSync(join(saved, 'Config/Windows/Engine.ini')), false)
    }
    assert.equal((await post('bridge/uninstall', { gameDir })).data.installed, false)
    assert.equal(read(engine), original)
    writeFileSync(join(runtime, 'UE4SS.dll'), 'modified')
    const optIn = '\uFEFF' + original + 's.AsyncLoadingThreadEnabled=True ; personal preference\r\n'
    writeFileSync(engine, optIn, 'utf16le')
    await post('bridge/install', { gameDir })
    assert.equal(read(join(ue, 'UE4SS.dll')), 'modified')
    assert.doesNotMatch(readFileSync(engine, 'utf16le'), /^s\.AsyncLoadingThreadEnabled=True/m)
    await post('bridge/uninstall', { gameDir })
    assert.equal(readFileSync(engine, 'utf16le'), optIn)
  })
