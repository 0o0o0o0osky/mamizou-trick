// Run from the project root. Control file: ordered ending IDs separated
// by spaces, 'pause' or 'stop'. Only an explicit 4 can authorize ICE.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { solveRequest } from '../web/astra/server/solver.ts'
import type { BridgeSnapshot } from '../src/api.ts'

const control = process.argv[2]
if (!control) throw Error('Pass the path to the campaign control file')
const read = () => readFileSync(control, 'utf8').trim()
const server = spawn(process.execPath, ['web/astra/server.ts'], {
  cwd: resolve(import.meta.dirname, '..'), windowsHide: true,
  env: { ...process.env, PORT: '0', MAMIZOU_LAUNCHER: '1' }, stdio: ['pipe', 'pipe', 'inherit'],
})
let port = ''
let stopped = false
server.on('exit', () => { stopped = true })
process.on('SIGINT', () => { stopped = true })
process.on('SIGTERM', () => { stopped = true })
const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args)

async function api(path: string, body?: object) {
  const res = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
    method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
  })
  const json = await res.json()
  if (!res.ok) throw Error(json.error)
  return json
}

let last = 0, previous = '', observation = '', decision = '', decided = 0, controlValue = ''
const earned = new Set<number>()
let searchGoal: number | undefined
let challengeRecord = ''
async function send(targetEnding: number, extra: object = {}) {
  if (stopped || controlValue !== read()) return
  await api('command', { enabled: true, autoPlay: true, targetEnding, outOfMatchMode: 'all_endings',
    paceMs: 200, mode: 'PUSH_WIN', action: null, ...extra })
  last = Date.now()
}

async function step() {
  const gate = read()
  if (gate === 'stop') { stopped = true; return }
  if (!/^(?:[1-9]|10|11)(?:\s+(?:[1-9]|10|11))*$/.test(gate)) {
    if (previous !== 'pause') await api('command', { enabled: false })
    previous = 'pause'
    return
  }
  const s: BridgeSnapshot & { connected: boolean } = await api('live')
  const { state, choiceMeta, outOfMatch: progress } = s
  const route = gate.split(/\s+/).map(Number)
  controlValue = gate
  if (s.connected && progress) for (const id of progress.achievedEndings) earned.add(id)
  let target = route.find(id => !earned.has(id))
  if (s.connected && progress) {
    // Cash in a room visit while it is available and keep the last spare
    // life for the next win. A subsequent Retry can fund more stair trips.
    if (progress.phase !== 'SEARCH') searchGoal = undefined
    if (target === 5 && route.includes(2) && !earned.has(2)) {
      if (progress.phase === 'SEARCH' && progress.famInRoom) searchGoal = 2
      if (searchGoal === 2 || (progress.lp ?? 3) <= 1) target = 2
    }
    if (progress.challengeActive) {
      const record = [progress.challengeRound, state?.round, progress.levelWins, progress.lp].join(' ')
      if (record !== challengeRecord) { log('Challenge round / battle / wins / LP', record); challengeRecord = record }
    }
  }
  if (!target) {
    // Let the game finish the ending, save it and return to the next
    // checkpoint before disarming the mailbox.
    if (progress && ['TITLE', 'SEARCH', 'SHOWDOWN'].includes(progress.phase) && s.connected) {
      log('Completed', [...earned])
      stopped = true
      return
    }
    target = route.at(-1)!
  }
  if (String(target) !== previous) {
    await send(target)
    previous = String(target)
    decision = ''
    log('Target', target)
  }
  const screen = choiceMeta?.screen
  const now = Date.now()
  const playing = s.connected && state && s.phase === 'SHOWDOWN' && progress?.phase === 'SHOWDOWN'
  const active = playing && (screen === 'BEFORE_START' || (screen === 'NONE' && state.cardPhaseEnded))
  const summary = [progress?.achievedEndings, progress?.phase, progress?.gameLevel, progress?.levelWins,
    progress?.lp, progress?.iceCount, progress?.paintingsSeen, progress?.oneNightCount, state?.round,
    state?.match, state?.player?.drunkenness, state?.goddess?.drunkenness, screen, s.lastExec].join(' ')
  if (s.connected && observation !== summary) { observation = summary; log(summary) }
  if (!active || !state?.cups.length || !progress || !state.player.maxDrunkenness) {
    if (now - last > 1700) await send(target)
    return
  }
  const key = JSON.stringify([state, screen])
  if (decision === key && now - decided < 4500) return
  const solution = solveRequest({ state, choiceMeta, targetEnding: target, progress,
    ownedKeys: progress.ownedKeys, modifiers: [...(state.modifiers ?? []), 'heaven-hell-control'],
    options: { mode: 'PUSH_WIN', maxDepth: 5, rollouts: 128, retreatPolicy: 'off' } })
  const action = solution.result.bestAction
  if (!action || action.type === 'QUIT_TO_TITLE') return
  if (Date.now() - now > 180) {
    const fresh = await api('live')
    if (!fresh.connected || key !== JSON.stringify([fresh.state, fresh.choiceMeta?.screen])) return
  }
  const coinFace = action.type === 'PLAY_CARD' && action.cardId === 'HEAVEN_HELL'
    ? action.targets[1] === 0 ? 'HEAVEN' : 'HELL' : 'RANDOM'
  await send(target, { action, mode: solution.mode, fallbackCupIndex: solution.bestDrinkCupIndex, coinFace })
  log(solution.mode, JSON.stringify(action), JSON.stringify(state.cups), JSON.stringify(state.remainingPool))
  decided = Date.now()
  decision = key
}

try {
  // Address only our own server, even when the desktop app already owns a port.
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(15000) })
  port = String(line).match(/127\.0\.0\.1:(\d+)/)?.[1] ?? ''
  if (!port) throw Error('Campaign server did not publish a loopback address')
  server.stdout.pipe(process.stdout)
  while (!stopped) {
    try { await step() } catch (e) { log(String(e)); await wait(500) }
    await wait(120)
  }
} finally {
  if (server.exitCode === null) {
    try { if (port) await api('command', { enabled: false }) } finally { server.stdin.end() }
  }
}
