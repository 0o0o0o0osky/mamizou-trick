import { skinCopy } from '../web/astra/modules/state.js'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright-core'
import { start } from './astra-server.ts'

function bridge(saved: string) {
  const folder = join(saved, 'PukeyBridge')
  mkdirSync(folder, { recursive: true })
  const path = join(folder, 'state.json')
  return (snapshot: object, ageMs = 0) => {
    writeFileSync(path, JSON.stringify(snapshot), 'utf8')
    const time = new Date(Date.now() - ageMs)
    utimesSync(path, time, time)
  }
}

test('live checks file age before returning any old game or Oracle data', async t => {
  for (const ttl of [undefined, 3000, 0]) {
    const { saved, url } = await start(t, ttl)
    const write = bridge(saved)
    const live = async () => (await fetch(url + 'live?oracle=1')).json() as Promise<any>
    const snapshot = { timestamp: 1, state: { round: 8 }, lastExec: 'old', oracle: { enabled: true } }
    write(snapshot, ttl === 3000 ? 6000 : 18000)
    const { uiVersion, ...old } = await live()
    assert.ok(uiVersion)
    assert.deepEqual(old, ttl === 0 ? { ...snapshot, connected: true } : { connected: false, stale: true })
    write(snapshot)
    assert.deepEqual(await live(), { ...snapshot, connected: true, uiVersion })
  }
})

const match = {
  phase: 'SHOWDOWN', choiceMeta: { screen: 'NONE' },
  oracle: { enabled: true, cupValues: [3, 7, 5] },
  state: {
    round: 3, match: 2, turn: 'PLAYER', coins: 268, candles: 3,
    player: { drunkenness: 12, maxDrunkenness: 36 },
    goddess: { drunkenness: 21, maxDrunkenness: 35 },
    cups: Array(3).fill({ knownValue: null }), remainingPool: [3, 7, 5],
    hand: ['INSPECT', 'DEVIL_BLESSING', 'BREAK_CUP', 'HEAVEN_HELL', 'COOL_OFF'].map(
      (id, i) => ({ id, level: [3, 2, 1, 3, 2][i] })),
  },
}

async function autopilot(t: TestContext, browser: Browser) {
  const { saved, url } = await start(t, 60000)
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  t.after(() => page.close())
  page.setDefaultTimeout(10000)
  // Freeze the background interval and drive each poll and solve debounce explicitly.
  const now = Date.now()
  await page.clock.install({ time: now })
  await page.clock.pauseAt(now + 1000)
  await page.goto(new URL('/', url).href)
  await page.waitForSelector('html[data-ready=true]')
  const commands: any[] = []
  page.on('request', request => {
    if (request.url() === url + 'command') commands.push(request.postDataJSON())
  })
  async function pollAfter(ms: number) {
    await page.clock.setSystemTime(await page.evaluate(() => Date.now()) + ms)
    assert.equal(await page.evaluate(async path => (await import(path)).poll(), '/modules/autopilot.js'), true)
  }
  const nextCommand = () => page.waitForResponse(url + 'command').then(response => response.json())
  return { page, write: bridge(saved), pollAfter, commands, nextCommand }
}

test.describe('desktop autopilot', () => {
  let browser: Browser
  test.before(async () => {
    browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined })
  })
  test.after(() => browser.close())

  async function retreat(t: TestContext, mode = 'all_endings') {
    const pilot = await autopilot(t, browser)
    const { page, commands, nextCommand } = pilot
    await page.evaluate(async ([path, mode]) => {
      const { app } = await import(path)
      app.outOfMatchMode = mode
      app.progress = { challengeActive: true }
      app.standby = false
      app.options.retreatPolicy = 'always'
      app.liveChoiceMeta = { screen: 'BEFORE_START' }
      app.lastAnswer = { result: { bestAction: { type: 'QUIT_TO_TITLE' } } }
    }, ['/modules/state.js', mode])
    const sent = nextCommand()
    await page.dispatchEvent('#autoPlay', 'click')
    await sent
    assert.equal(commands[0].action.type, 'QUIT_TO_TITLE')
    assert.equal(commands[0].outOfMatchMode, 'off')
    assert.equal(await page.getAttribute('#autoPlay', 'aria-pressed'), String(mode === 'all_endings'))
    return pilot
  }

  test('auto-clear waits through retreat confirmation and immediately resumes Challenge at title', async t => {
    const { page, commands, write, pollAfter, nextCommand } = await retreat(t)
    write({ phase: 'EXPLORATION_OR_MENU' })
    await pollAfter(6000)
    assert.equal(commands.length, 1)
    write({ outOfMatch: { phase: 'TITLE' } })
    const resumed = nextCommand()
    await pollAfter(1)
    await resumed
    assert.equal(commands.length, 2)
    assert.equal(commands[1].enabled, true)
    assert.equal(commands[1].outOfMatchMode, 'all_endings')
    assert.equal(commands[1].targetEnding, 11)
    assert.equal(commands[1].action, null)
    assert.equal(await page.getAttribute('#autoPlay', 'aria-pressed'), 'true')
  })

  test('retreat with outside actions off pauses autoplay', async t => {
    await retreat(t, 'off')
  })

  test('retreat blocks moves until the safety timeout', async t => {
    const { page, commands, write, pollAfter, nextCommand } = await retreat(t)
    const sendMove = () => page.evaluate(async ([state, pilot]) => {
      const { app } = await import(state)
      app.lastAnswer = { result: { bestAction: { type: 'DRINK', cupIndex: 0 } } }
      ;(await import(pilot)).sendCurrentAutoCommand()
    }, ['/modules/state.js', '/modules/autopilot.js'])
    write(match)
    await pollAfter(15000)
    await sendMove()
    assert.equal(commands.length, 1)
    await pollAfter(1)
    const sent = nextCommand()
    await sendMove()
    await sent
    assert.equal(commands.length, 2)
    assert.equal(commands[1].action.type, 'DRINK')
  })

  test('manual stop cancels the pending Challenge resume', async t => {
    const { page, commands, write, pollAfter, nextCommand } = await retreat(t)
    const stopped = nextCommand()
    await page.dispatchEvent('#autoPlay', 'click')
    await stopped
    assert.equal(commands[1].enabled, false)
    write({ outOfMatch: { phase: 'TITLE' } })
    await pollAfter(6000)
    assert.equal(commands.length, 2)
    assert.equal(await page.getAttribute('#autoPlay', 'aria-pressed'), 'false')
  })

  test('a paused retreat stops auto-clear before it can navigate', async t => {
    const { page, commands, write, pollAfter } = await retreat(t)
    write({ phase: 'EXPLORATION_OR_MENU', lastExec: '撤退已暂停：超时，请手动检查菜单' })
    await pollAfter(6000)
    assert.equal(await page.getAttribute('#autoPlay', 'aria-pressed'), 'false')
    assert.equal(commands.length, 1)
  })

  test('retries an unchanged decision with a fresh ID, but never retries retreat', async t => {
    const { page, write, pollAfter, commands, nextCommand } = await autopilot(t, browser)
    let solves = 0
    page.on('request', request => { if (request.url().endsWith('/api/solve')) solves++ })
    await page.dispatchEvent('[data-retreat=always]', 'click')
    write(match)
    await pollAfter(0)
    await page.clock.runFor(85)
    await page.waitForSelector('.metrics')
    const initial = nextCommand()
    await page.dispatchEvent('#autoPlay', 'click')
    const first = await initial
    assert.ok(commands[0].action)
    write({ ...match, timestamp: 123 })
    await pollAfter(4499)
    assert.equal(commands.length, 1)
    const retry = nextCommand()
    await pollAfter(1)
    assert.ok((await retry).commandId > first.commandId)
    assert.deepEqual(commands[1], commands[0])
    await pollAfter(4499)
    assert.equal(commands.length, 2)
    assert.equal(solves, 1)

    // Keep autoplay armed so the retreat guard is exercised independently of auto-pause.
    await page.evaluate(async path => {
      const { app } = await import(path)
      app.lastAnswer.result.bestAction = { type: 'QUIT_TO_TITLE' }
    }, '/modules/state.js')
    await pollAfter(1)
    assert.equal(commands.length, 2)
    assert.equal(await page.getAttribute('#autoPlay', 'aria-pressed'), 'true')
  })

  test('stale player actions during Fam’s drink only send a heartbeat', async t => {
    const { page, commands, nextCommand } = await autopilot(t, browser)
    for (const type of ['QUIT_TO_TITLE', 'DRINK', 'PLAY_CARD']) {
      const pulse = nextCommand()
      const armed = await page.evaluate(async ([state, pilot, type]) => {
        const { app } = await import(state)
        const { sendCurrentAutoCommand } = await import(pilot)
        app.autoPlay = true
        app.standby = false
        app.options.retreatPolicy = 'always'
        app.state = { ...app.state, turn: 'GODDESS', cardPhaseEnded: true }
        app.liveChoiceMeta = { screen: 'NONE' }
        app.lastAnswer = { result: { bestAction: { type } } }
        sendCurrentAutoCommand()
        return app.autoPlay && !app.retreatPending
      }, ['/modules/state.js', '/modules/autopilot.js', type])
      await pulse
      assert.equal(armed, true)
      assert.equal(commands.at(-1).action, null)
    }
  })

  test('a stale retreat cannot pause autoplay or bypass a free or affordable deck reroll', async t => {
    const { page, commands, nextCommand } = await autopilot(t, browser)
    for (const cost of [0, 10]) {
      const pulse = nextCommand()
      const armed = await page.evaluate(async ([state, pilot, rerollCost]) => {
        const { app } = await import(state)
        const { sendCurrentAutoCommand } = await import(pilot)
        app.autoPlay = true
        app.standby = false
        app.options.retreatPolicy = 'always'
        app.state.coins = 100
        app.liveChoiceMeta = { screen: 'DRINK_DECK', canReroll: true, rerollCost }
        app.lastAnswer = { result: { bestAction: { type: 'QUIT_TO_TITLE' } } }
        sendCurrentAutoCommand()
        return app.autoPlay
      }, ['/modules/state.js', '/modules/autopilot.js', cost] as const)
      await pulse
      assert.equal(armed, true)
      assert.equal(commands.at(-1).action, null)
    }
  })

  test('retries a failed solve on the next identical snapshot', async t => {
    const { page, write, pollAfter, commands, nextCommand } = await autopilot(t, browser)
    await page.route('**/api/solve', route => route.fulfill({ status: 503, json: { error: 'busy' } }), { times: 1 })
    write(match)
    await pollAfter(0)
    const pulse = nextCommand()
    await page.dispatchEvent('#autoPlay', 'click')
    await pulse
    await page.clock.runFor(85)
    await page.getByText('busy', { exact: true }).waitFor()
    assert.equal(await page.evaluate(async path => (await import(path)).app.liveVersion, '/modules/state.js'), '')
    await pollAfter(900)
    const recovered = nextCommand()
    await page.clock.runFor(85)
    await recovered
    assert.ok(commands[1].action)
  })

  test('renews discard and coin modals without replaying a move', async t => {
    const { page, write, pollAfter, commands, nextCommand } = await autopilot(t, browser)
    await page.dispatchEvent('[data-outside=all_endings]', 'click')
    await page.selectOption('#endingTarget', '6', { force: true })
    write({ ...match, choiceMeta: { screen: 'DISCARD' } })
    await pollAfter(0)
    const initial = nextCommand()
    await page.dispatchEvent('#autoPlay', 'click')
    await initial
    for (const screen of ['DISCARD', 'COIN_FLIP']) {
      write({ ...match, choiceMeta: { screen } })
      const before = commands.length
      await pollAfter(4500)
      assert.equal(commands.length, before)
      const pulse = nextCommand()
      await pollAfter(1)
      await pulse
      assert.deepEqual(commands[before], { enabled: true, outOfMatchMode: 'all_endings',
        targetEnding: 6, mode: 'PUSH_WIN', paceMs: 1800, oracle: false, action: null })
    }
  })
})

async function checkLayout(page: Page, active: boolean) {
  for (const id of ['minimal', 'geidontei', 'hell-bar']) {
    if (id === 'hell-bar' && !existsSync('web/astra/skins/hell-bar/skin.json')) continue
    await page.evaluate(id => (window as any).MamizouSkinAPI.applySkin(id), id)
    await page.evaluate(() => Promise.all(Array.from(document.images).filter(img => img.src).map(img => img.decode())))
    assert.equal(await page.locator('html').getAttribute('data-skin'), id)
    assert.equal(await page.locator('#emblem img').getAttribute('src'), '/brand/emblem.png')
    assert.equal(await page.locator('header #oracleBtn').count(), 0)
    const uiFont = await page.locator('html').evaluate(el => getComputedStyle(el).fontFamily)
    const buttonFonts = (selector: string) => page.locator(selector).evaluateAll(
      buttons => [...new Set(buttons.map(button => getComputedStyle(button).fontFamily))],
    )
    assert.deepEqual(await buttonFonts('header button:visible, .battle-log button:visible'), [uiFont], id)
    await page.locator('#settings').click()
    assert.deepEqual(await buttonFonts('#drawer button:visible'), [uiFont], id)
    assert.equal(await page.locator('#oracleBtn .switch').isVisible(), id !== 'geidontei')
    assert.equal(await page.locator('#oracleIcon').getAttribute('src'), id !== 'geidontei' ? null :
      '/skins/geidontei/oracle-' + (active ? 'open' : 'closed') + '.png')
    const manifest = await page.evaluate(() => (window as any).MamizouSkinAPI.getActiveSkin())
    const oracle = page.locator('#drawer .drawer-body #oracleBtn')
    assert.equal(await page.locator('#themeName').innerText(), manifest.name)
    assert.equal(await oracle.innerText(), skinCopy(manifest).oracleLabel)
    assert.equal(await oracle.getAttribute('aria-checked'), String(active))
    assert.equal(await oracle.getAttribute('aria-describedby'), 'oracleHint')
    assert.equal(await page.locator('#oracleHint').innerText(), skinCopy(manifest).oracleTip)
    assert.deepEqual(await page.locator('[data-outside]').allTextContents(), ['关闭','自动养成','自动通关'])
    assert.deepEqual(await page.locator('[data-retreat]').allTextContents(), ['noSL','0.5noSL','SL'])
    await page.locator('#drawer [data-close]').first().click()
    assert.equal(await page.locator('#autoPlay').innerText(), skinCopy(manifest).autoPlayIdle)
    assert.equal(await page.locator('#unfair').count(), 0)
    assert.doesNotMatch(await page.locator('main').innerText(), /非公平/)
    if (active) assert.ok((await page.locator('.seen .index').first().innerText()).includes(skinCopy(manifest).peeked))
    if (!active) assert.equal(await page.locator('#turnLabel').textContent(),
      id === 'geidontei' ? '少女祈祷中...' : '等待对局...')
    for (const [width, height] of [[500,400], [860,580], [1280,720]]) {
      await page.setViewportSize({ width, height })
      const overflow = await page.evaluate(() => {
        const failures = []
        for (const el of [document.documentElement, document.body, document.querySelector('header')!]) {
          if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)
            failures.push([el.tagName, el.scrollWidth, el.clientWidth, el.scrollHeight, el.clientHeight])
        }
        for (const el of document.querySelectorAll('header button,.score,#logPanel,#best,.alternative,.turn,.card,.cup,.index,#stillLife')) {
          const r = el.getBoundingClientRect()
          if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
            failures.push([el.id || el.className, r.toJSON()])
        }
        return failures
      })
      const label = id + ' ' + width + 'x' + height + (active ? ' match' : ' standby')
      assert.deepEqual(overflow, [], label + JSON.stringify(overflow))
      if (id === 'geidontei') {
        const tray = await page.locator('.surface').boundingBox()
        const turn = await page.locator('.turn').boundingBox()
        assert.ok(tray && turn && tray.y + tray.height <= turn.y, label)
        for (const cup of await page.locator('.cup .cup-sprite').all()) {
          const r = (await cup.boundingBox())!
          // The visible lacquer occupies rows 12..51 of each 64-cell sprite.
          const size = Math.min(r.height, r.width)
          assert.ok(r.x >= tray.x && r.x + r.width <= tray.x + tray.width, label)
          assert.ok(r.y + r.height - size * 52/64 >= tray.y && r.y + r.height <= tray.y + tray.height, label)
        }
        if (active) {
          const hand = (await page.locator('#hand').boundingBox())!
          assert.ok(turn.y + turn.height < hand.y, label)
          assert.equal(await page.locator('#hand img').first().getAttribute('src'), '/skins/geidontei/cards/INSPECT.png')
        }
        if (active && width === 860 && process.env.MAMIZOU_PREVIEW_DIR) {
          const file = 'v29_geidontei_header.png'
          await page.mouse.move(0, 0)
          await page.locator('#toast').waitFor({ state: 'hidden' })
          await page.screenshot({ path: join(process.env.MAMIZOU_PREVIEW_DIR, file), animations: 'disabled' })
          await page.locator('#settings').click()
          await page.mouse.move(0, 0)
          await page.locator('#bridgeStatus').getByText('检测中').waitFor({ state: 'hidden' })
          await page.screenshot({ path: join(process.env.MAMIZOU_PREVIEW_DIR, 'v29_settings_drawer.png'), animations: 'disabled' })
          await page.locator('#drawer [data-close]').first().click()
        }
      }
    }
  }
}

test('desktop skins fit all three viewports in standby and live play, with Oracle fallback', async t => {
  const { saved, url } = await start(t, 60000)
  const write = bridge(saved)
  write({ ...match, lastExec: '?????????' }, 90000)
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined })
  t.after(() => browser.close())
  const page = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  const errors: string[] = []
  page.on('pageerror', e => { errors.push(e.message); t.diagnostic(e.stack ?? e.message) })
  await page.goto(new URL('/?desktop=1', url).href)
  await page.waitForSelector('html[data-ready=true]')
  assert.doesNotMatch(await page.locator('#battleLog').innerText(), /\?{4}/)
  await page.locator('#best').getByText('进入对局后自动同步', { exact: true }).waitFor()
  await page.locator('#live').click()
  await page.locator('#toast').getByText('未找到可用对局快照，请进入对局并检查桥接状态。', { exact: true }).waitFor()
  await checkLayout(page, false)
  await page.evaluate(() => (window as any).MamizouSkinAPI.applySkin('geidontei'))
  const gate = Promise.withResolvers<void>()
  let solves = 0
  await page.route('**/api/solve', async route => {
    solves++
    await gate.promise
    await route.continue()
  })
  write(match)
  await page.locator('#settings').click()
  const oracleRequest = page.waitForRequest('**/api/command')
  await page.locator('#oracleBtn').click()
  const command = (await oracleRequest).postDataJSON()
  assert.equal(command.enabled, false)
  assert.equal(command.oracle, true)
  assert.equal(command.action, null)
  await page.locator('#drawer [data-close]').first().click()
  await page.waitForSelector('.cup.seen')
  await page.locator('#decisions[aria-busy=true]').getByText('少女祈祷中...').waitFor()
  gate.resolve()
  await page.waitForSelector('#decisions[aria-busy=false] .metrics')
  await page.mouse.move(0, 0)
  await checkLayout(page, true)
  await page.evaluate(() => (window as any).MamizouSkinAPI.applySkin('geidontei'))
  const before = solves
  write({ ...match, timestamp: 123 })
  await page.waitForResponse(async response => response.url().includes('/api/live') &&
    (await response.json()).timestamp === 123)
  write({ ...match, choiceMeta: { screen: 'COIN_FLIP' } })
  await page.getByText('等待选面').waitFor()
  assert.equal(solves, before, 'heartbeats should not trigger a solve')
  assert.match(await page.locator('#best').innerText(), /少女祈祷中/)
  write({ ...match, phase: 'EXPLORATION_OR_MENU', state: { ...match.state, cups: [] } })
  await page.locator('#turnLabel').getByText('酒吧整备').waitFor()
  assert.doesNotMatch(await page.locator('main').innerText(), /少女祈祷中/)
  write(match, 90000)
  await page.locator('#turnLabel').getByText('少女祈祷中...').waitFor()
  assert.equal(await page.locator('.cup,.card').count(), 0)
  assert.deepEqual(errors, [])
})

test('language follows the browser, switches live and persists across reloads', async t => {
  const { saved, url } = await start(t, 60000)
  const write = bridge(saved)
  write(match)
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined })
  t.after(() => browser.close())
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 860, height: 580 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  await page.goto(new URL('/?desktop=1', url).href)
  await page.waitForSelector('html[data-ready=true] .metrics')
  await page.route('**/api/bridge/status*', route => route.fulfill({
    json: { gameDir: 'D:\\SteamLibrary\\steamapps\\common\\Shot Trick', installed: true, hasBridge: true, hasRuntime: true },
  }))
  assert.equal(await page.locator('html').getAttribute('lang'), 'en-US')
  assert.equal(await page.locator('#autoPlay').innerText(), '▶ Auto Play')
  assert.equal(await page.locator('#oracleLabel').textContent(), 'X-Ray')
  assert.equal(await page.locator('#oracleHint').textContent(), 'View cup values ahead of time.')
  await page.locator('#theme').click()
  await page.mouse.move(0, 0)
  await page.evaluate(() => Promise.all(Array.from(document.images).filter(img => img.src).map(img => img.decode())))
  if (process.env.MAMIZOU_PREVIEW_DIR) {
    await page.screenshot({ path: join(process.env.MAMIZOU_PREVIEW_DIR, 'v32_en_main.png'), animations: 'disabled' })
  }
  await page.locator('#settings').click()
  const language = page.locator('#language')
  await language.selectOption('zh-CN')
  assert.equal(await page.locator('#oracleLabel').innerText(), '读心')
  assert.match(await page.locator('#battleLog').innerText(), /对局/)
  assert.match(await page.locator('#hand').innerText(), /查验/)
  await language.selectOption('en-US')
  assert.equal(await page.locator('#oracleLabel').innerText(), 'Mind Read')
  assert.equal(await page.locator('#oracleHint').innerText(), 'Read cup values ahead of time.')
  assert.deepEqual(await page.locator('[data-outside]').allTextContents(), ['Off','Auto-Farm','Auto-Clear'])
  assert.deepEqual(await page.locator('[data-retreat]').allTextContents(), ['noSL','0.5noSL','SL'])
  assert.match(await page.locator('#hand').innerText(), /Check/)
  assert.doesNotMatch(await page.locator('main').innerText(), /\p{Script=Han}/u)
  await page.waitForFunction(() => document.querySelector('#bridgeStatus')?.textContent !== 'Checking…')
  await page.mouse.move(0, 0)
  if (process.env.MAMIZOU_PREVIEW_DIR) {
    await page.screenshot({ path: join(process.env.MAMIZOU_PREVIEW_DIR, 'v32_en_settings.png'), animations: 'disabled' })
  }
  await page.locator('[data-outside=all_endings]').click()
  const target = page.locator('#endingTarget')
  const retreat = page.locator('[data-retreat][aria-pressed=true]')
  await target.selectOption('11')
  assert.equal(await retreat.getAttribute('data-retreat'), 'last_candle')
  await target.selectOption('6')
  assert.equal(await retreat.getAttribute('data-retreat'), 'off')
  await page.locator('[data-retreat=off]').click()
  await target.selectOption('11')
  assert.equal(await retreat.getAttribute('data-retreat'), 'off')
  await target.selectOption('')
  await page.locator('details summary').click()
  assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll(
    'header, header button, .log-head, .drawer-body, #drawer button, #drawer label, #drawer h3, .card strong'
  )).filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.textContent)), [])
  write({ ...match, lastExec: '饮用 #2 号酒杯' })
  await page.locator('#battleLog').getByText('Drink cup #2').waitFor()
  await language.selectOption('zh-CN')
  assert.match(await page.locator('#battleLog').innerText(), /饮用 #2 号酒杯/)
  assert.equal(await page.evaluate(() => localStorage.getItem('mamizou.lang')), 'zh-CN')
  await page.reload()
  await page.waitForSelector('html[data-ready=true]')
  assert.equal(await language.inputValue(), 'zh-CN')
})
