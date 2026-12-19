import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { lstat, stat, mkdir, readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { listCards, listStrategies, listModifiers } from '../../src/api.ts'
import { saveGuard } from './server/saveGuard.ts'
import { bridge, bridgeFileError } from './server/gameBridge.ts'
import { publish, localeFiles } from './server/files.ts'
import { type SolveRequest, solveRequest, upgradeAdvice } from './server/solver.ts'
import { scanSkins, skinFile } from './skins.ts'

const brandDir = join(import.meta.dirname, 'brand')
const modules = ['state', 'icons', 'backdrop', 'fx', 'render', 'decisions', 'autopilot', 'settings']
const files = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'],
  ...localeFiles, ['/styles.css', 'styles.css'], ['/app.js', 'app.js'],
  ...modules.map(name => ['/modules/' + name + '.js', 'modules/' + name + '.js'] as const),
])
const types = { json: 'application/json', html: 'text/html', css: 'text/css', js: 'text/javascript' }
const address = '127.0.0.1'
const requestedPort = process.env.PORT !== undefined ? Number(process.env.PORT) : 4176
const gameUri = 'steam://rungameid/4150720//-NoAsyncLoadingThread'
type Launcher = (uri: string) => Promise<void>

async function launchSteam(uri: string) {
  if (process.platform !== 'win32') throw new Error('Steam launch requires Windows')
  await promisify(execFile)('cmd.exe', ['/d', '/c', 'start', uri], { windowsHide: true })
}
const skinsDir = resolve(process.env.MAMIZOU_SKINS_DIR || join(import.meta.dirname, 'skins'))
let changingSave = false
let changingBridge = false
async function uiVersion() {
  const dirs = await readdir(skinsDir, { withFileTypes: true }).catch(() => [])
  const paths = [
    join(brandDir, 'emblem.png'),
    ...[...new Set(files.values())].map(name => join(import.meta.dirname, name)),
    ...dirs.filter(d => d.isDirectory()).map(d => join(skinsDir, d.name, 'skin.json')).sort(),
  ]
  const stamps = await Promise.all(paths.map(async path => {
    const file = await lstat(path).catch(() => null)
    return file?.isFile() ? [path, file.mtimeMs, file.size] : null
  }))
  return createHash('sha256').update(JSON.stringify(stamps.filter(Boolean))).digest('hex')
}

const stateTtlMs = Number(process.env.MAMIZOU_STATE_TTL_MS ?? 15000)

async function live(includeOracle: boolean) {
  if (!process.env.LOCALAPPDATA) return { connected: false }
  const path = join(process.env.LOCALAPPDATA, 'PUKEY_GODDESS_SHOT_TRICK', 'Saved', 'PukeyBridge', 'state.json')
  try {
    const fileStat = await stat(path)
    if (stateTtlMs > 0 && Date.now() - fileStat.mtimeMs > stateTtlMs) return { connected: false, stale: true }
    const snapshot = JSON.parse((await readFile(path, 'utf8')).trim())
    if (!includeOracle) {
      delete snapshot.oracle
      if (snapshot.state) delete snapshot.state.oracle
    }
    return { ...snapshot, connected: true }
  } catch (e) {
    return { connected: false, error: (e as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : '快照读取失败' }
  }
}

async function readBody<T = SolveRequest>(req: IncomingMessage): Promise<T> {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    if (body.length > 128 * 1024) throw new Error('请求过大')
  }
  return JSON.parse(body)
}

let lastCommandId = 0
let commandQueue = Promise.resolve()
async function publishCommand(req: IncomingMessage) {
  const payload = await readBody<Record<string, unknown>>(req)
  if (!process.env.LOCALAPPDATA) throw new Error('未找到 LOCALAPPDATA 目录')
  const cmdPath = join(process.env.LOCALAPPDATA, 'PUKEY_GODDESS_SHOT_TRICK', 'Saved', 'PukeyBridge', 'command.json')
  await mkdir(dirname(cmdPath), { recursive: true })
  const pace = typeof payload.paceMs === 'number' || (typeof payload.paceMs === 'string' && payload.paceMs.trim())
    ? Number(payload.paceMs) : NaN
  lastCommandId = Math.max(Date.now(), lastCommandId + 1)
  const retreat = (payload.action as { type?: string } | undefined)?.type === 'QUIT_TO_TITLE'
  const mode = payload.outOfMatchMode
  const outside = payload.enabled === true && !retreat && (mode === 'growth' || mode === 'all_endings') ? mode : 'off'
  const body = {
    schemaVersion: 1,
    commandId: lastCommandId,
    timestamp: Math.floor(Date.now() / 1000),
    enabled: payload.enabled === true,
    oracle: typeof payload.oracle === 'boolean' ? payload.oracle : undefined,
    outOfMatchMode: outside,
    targetEnding: outside === 'all_endings'
      && typeof payload.targetEnding === 'number' && Number.isInteger(payload.targetEnding)
      && payload.targetEnding >= 1 && payload.targetEnding <= 11 ? payload.targetEnding : undefined,
    paceMs: Number.isFinite(pace) ? Math.max(0, Math.min(5000, Math.round(pace))) : 1800,
    mode: payload.mode ?? 'PUSH_WIN',
    coinFace: payload.coinFace === 'HEAVEN' || payload.coinFace === 'HELL' ? payload.coinFace : 'RANDOM',
    fallbackCupIndex: typeof payload.fallbackCupIndex === 'number' ? payload.fallbackCupIndex : 0,
    diagnostic: ['PROBE', 'EXPORT', 'TOGGLE_ORACLE'].includes(String(payload.diagnostic))
      ? String(payload.diagnostic) : undefined,
    action: payload.action ?? null,
  }
  await publish(cmdPath, JSON.stringify(body))
  return { ok: true, commandId: body.commandId }
}

export function createAstraServer(launch: Launcher) {
  return createServer((req, res) => handleRequest(req, res, launch))
}

async function handleRequest(req: IncomingMessage, res: ServerResponse, launch: Launcher) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'")
  function json(value: unknown, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(value))
  }
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const host = req.headers.host
    const actualPort = req.socket.localPort
    if (![address + ':' + actualPort, 'localhost:' + actualPort].includes(host ?? '') ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)) return json({ error: '来源无效' }, 403)
    if (req.method === 'GET' && url.pathname === '/api/save/status') {
      return json(await saveGuard('status'))
    }
    if (req.method === 'POST' && ['/api/save/backup', '/api/save/restore'].includes(url.pathname)) {
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return json({ error: '请使用 JSON' }, 415)
      if (changingSave) return json({ error: '正在处理存档，请稍候。' }, 409)
      changingSave = true
      try {
        return json(await saveGuard(basename(url.pathname)))
      } finally {
        changingSave = false
      }
    }
    if (req.method === 'GET') {
      if (url.pathname === '/api/bridge/status') return json(await bridge('status', url.searchParams.get('gameDir')))
      // Check the original path before URL normalization can erase '..' segments.
      const rawPath = (req.url ?? '').split(/[?#]/, 1)[0]
      if (rawPath === '/brand/emblem.png' || rawPath === '/brand/mamizou.ico') {
        const data = await readFile(join(brandDir, basename(rawPath))).catch(() => null)
        if (!data) return json({ error: 'Not found' }, 404)
        res.writeHead(200, { 'Content-Type': rawPath.endsWith('.ico') ? 'image/x-icon' : 'image/png' })
        return res.end(data)
      }
      if (rawPath.startsWith('/skins/')) {
        const asset = await skinFile(rawPath, skinsDir)
        if (!asset) return json({ error: 'Not found' }, 404)
        const data = await readFile(asset.path)
        res.writeHead(200, { 'Content-Type': asset.type })
        return res.end(data)
      }
      if (url.pathname === '/api/skins') {
        const skins = await scanSkins(skinsDir)
        // The catalog lists BAD_DRUNK only. Accept artwork named after its legacy alias too.
        await Promise.all(skins.map(async skin => {
          const url = `/skins/${skin.id}/cards/DEAD_DRUNK.png`
          if (await skinFile(url, skinsDir)) skin.assets.cards.DEAD_DRUNK = url
        }))
        return json(skins)
      }
      const file = files.get(rawPath)
      if (file) {
        const data = await readFile(new URL(file, import.meta.url))
        const ext = file.split('.')[1] as keyof typeof types
        res.writeHead(200, { 'Content-Type': types[ext] + '; charset=utf-8' })
        return res.end(data)
      }
      if (url.pathname === '/api/meta') return json({ cards: listCards(), strategies: listStrategies(), modifiers: listModifiers() })
      if (url.pathname === '/api/version') return json({ uiVersion: await uiVersion() })
      if (url.pathname === '/api/live') {
        const [snapshot, version] = await Promise.all([live(url.searchParams.get('oracle') === '1'), uiVersion()])
        if (snapshot.phase === 'EXPLORATION_OR_MENU' && Array.isArray(snapshot.state?.hand)) {
          const progress = snapshot.outOfMatch
          const target = Number(url.searchParams.get('targetEnding')) || progress?.targetEnding || undefined
          snapshot.outOfMatchAdvice = upgradeAdvice(snapshot.state, url.searchParams.get('mode') ?? 'PUSH_WIN',
            progress?.challengeActive ? 11 : target && progress?.achievedEndings?.includes(target) ? undefined : target)
        }
        return json({ ...snapshot, uiVersion: version })
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/launch-game') {
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return json({ error: '请使用 JSON' }, 415)
      await readBody(req)
      try {
        await launch(gameUri)
        return json({ ok: true, uri: gameUri })
      } catch {
        return json({ error: 'Steam launch failed' }, 500)
      }
    }
    if (req.method === 'POST' && ['/api/bridge/install', '/api/bridge/uninstall'].includes(url.pathname)) {
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return json({ error: '请使用 JSON' }, 415)
      const payload = await readBody<Record<string, unknown>>(req)
      if (changingBridge) return json({ error: '正在更新桥接，请稍候。' }, 409)
      changingBridge = true
      try {
        return json(await bridge(basename(url.pathname), payload.gameDir, payload.removeDll === true))
      } catch (error) {
        const failure = bridgeFileError(error)
        if (failure) return json(failure, 409)
        throw error
      } finally {
        changingBridge = false
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/command') {
      // Reserve the commit position before reading a potentially slow request body.
      const commit = commandQueue.then(() => publishCommand(req))
      commandQueue = commit.then(() => {}, () => {})
      return json(await commit)
    }
    if (req.method === 'POST' && url.pathname === '/api/upgrades') {
      const { state, options, mode, targetEnding } = await readBody(req)
      return json({ outOfMatchAdvice: upgradeAdvice(state, options?.mode ?? mode, targetEnding) })
    }
    if (req.method === 'POST' && url.pathname === '/api/solve') {
      return json(solveRequest(await readBody(req)))
    }
    json({ error: 'Not found' }, 404)
  } catch (error) {
    json({ error: error instanceof Error ? error.message : '请求无效' }, 400)
  }
}

if (import.meta.main) {
  const server = createAstraServer(launchSteam)
  let canRetry = requestedPort !== 0 &&
    (process.env.MAMIZOU_AUTO_PORT === '1' || process.env.MAMIZOU_LAUNCHER === '1')
  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE' || !canRetry) throw error
    canRetry = false
    server.listen(0, address)
  })
  server.once('listening', () => {
    const actualPort = (server.address() as { port: number }).port
    console.log(`mamizou-trick · http://${address}:${actualPort}`)
  })
  server.listen(requestedPort, address)

  if (process.env.MAMIZOU_LAUNCHER === '1') {
    process.stdin.resume()
    process.stdin.once('end', () => server.close())
  }
}
