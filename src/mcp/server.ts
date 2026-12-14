import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { adviseOutOfMatchChoice, type OutOfMatchContext, type UpgradeOption } from '../solver/upgrades.ts'
import { parseBridgeSnapshot, snapshotToGameState } from '../bridge/stateWatcher.ts'
import { getCard, listCards } from '../rules/cards.ts'
import { getLegalActions, getOutcomeProbabilities, isTerminal } from '../rules/engine.ts'
import type { Action, BridgeSnapshot, CardInstance, GameState } from '../rules/types.ts'
import { solve } from '../solver/solver.ts'

type Reroll = { type: 'REROLL_DRINKS' } | { type: 'REROLL_FAM_RULE' }
type Move = Action | Reroll
type Params = Record<string, unknown>
interface Environment {
  snapshot?: BridgeSnapshot
  commandId?: number
  PUKEY_ALLOW_ORACLE?: string
}

const live = 'pukey://live/state'
const rules = 'pukey://rules/cards'
const resources = [
  { uri: live, name: 'Live game state', mimeType: 'application/json' },
  { uri: rules, name: 'Card catalog and rules', mimeType: 'application/json' },
]
const summary = 'Zero-based indices. Meet the current drunkenness threshold before each card. It is not spent. Finishers end card play. Cups cap at 99. Reaching your limit loses. Reaching the goddess limit wins, with a bonus at 10 or more above it. Hidden draws use the public multiset without replacement or a uniform 0–99 prior when null.'
const modes = ['PUSH_WIN', 'SHOWTIME', 'FARM_COINS']
const faces = ['RANDOM', 'HEAVEN', 'HELL']
const index = { type: 'integer', minimum: 0 }
function schema(properties: Params, required: string[] = []) {
  return { type: 'object', properties, required, additionalProperties: false }
}
const action = {
  description: 'Copy one legalActions entry exactly. All indices are zero-based.',
  oneOf: [
    schema({ type: { const: 'DRINK' }, cupIndex: index }, ['type', 'cupIndex']),
    schema({ type: { const: 'PLAY_CARD' }, handIndex: index, cardId: { type: 'string' },
      targets: { type: 'array', items: index } }, ['type', 'handIndex', 'cardId', 'targets']),
    schema({ type: { enum: ['REROLL_DRINKS', 'REROLL_FAM_RULE', 'QUIT_TO_TITLE'] } }, ['type']),
  ],
}
const state = { type: 'object', description: 'Optional public state from pukey_get_state or bridge snapshot.' }
const timeoutMs = { type: 'number', default: 25000, description: 'Clamped to 0–60000 ms.' }
const number = { type: 'number' }
const cardId = { type: 'string' }
const upgrade = (kind: string, fields: Params, required: string[]) =>
  schema({ kind: { const: kind }, cost: number, ...fields }, ['kind', ...required])
const tools = [
  { name: 'pukey_get_state', description: 'Read the latest bridge snapshot and legal moves.', inputSchema: schema({}) },
  { name: 'pukey_preview_action', description: 'Enumerate one move without search. Follow nextOffset for more branches.',
    inputSchema: schema({ action, state, offset: index }, ['action']) },
  { name: 'pukey_consult_solver', description: 'Rank table moves by seeded search with Monte Carlo fallback.',
    inputSchema: schema({ mode: { enum: modes }, state }) },
  { name: 'pukey_wait_for_turn', description: 'Wait for a player decision. Pass previous timestamp or signature to require a change.',
    inputSchema: schema({ sinceTimestamp: number, sinceSignature: { type: 'string' }, timeoutMs,
      pollIntervalMs: { type: 'number', default: 250, description: 'Clamped to 50–2000 ms.' },
      allowExploration: { type: 'boolean', default: false } }) },
  { name: 'pukey_advise_upgrade', description: 'Rank affordable between-round options by score without submitting a command.',
    inputSchema: schema({
      context: schema({ coins: number, candles: number, maxCandles: number, maxDrunkenness: number,
        round: number, totalRounds: number, mode: { enum: modes },
        hand: { type: 'array', items: { type: 'object', properties: { id: cardId, level: number }, required: ['id'] } } },
        ['coins', 'candles', 'maxDrunkenness', 'hand']),
      options: { type: 'array', items: { oneOf: [
        upgrade('UPGRADE_CARD', { cardId, fromLevel: number, toLevel: number }, ['cardId', 'fromLevel', 'toLevel']),
        ...['ACQUIRE_CARD', 'REMOVE_CARD'].map(kind => upgrade(kind, { cardId, level: number }, ['cardId'])),
        upgrade('STAT_UPGRADE', { stat: { enum: ['MAX_DRUNKENNESS', 'CANDLES', 'FREE_REROLL', 'HAND_SIZE'] }, amount: number }, ['stat', 'amount']),
        upgrade('SOUL_TRICK', { soulId: cardId, name: cardId, tags: { type: 'array', items: cardId } }, ['soulId']),
      ] } },
    }, ['context', 'options']) },
  { name: 'pukey_act', description: 'Submit a real game command. Set waitNext to receive the next changed decision.',
    inputSchema: schema({ action, coinFace: { enum: faces }, fallbackCupIndex: index,
      waitNext: { type: 'boolean', default: false }, timeoutMs,
      llmReasoning: { type: 'string', description: 'Optional short public decision note.' } }, ['action']) },
]

function object(value: unknown): value is Params {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function describe(card: CardInstance) {
  const def = getCard(card.id)
  const levels = def?.levelThresholds ?? []
  const level = card.level ?? 1
  return { id: card.id, level, turnsLeft: card.turnsLeft, params: card.params,
    name: def?.name ?? card.id, levelThresholds: levels,
    threshold: card.params?.threshold ?? levels[Math.max(0, Math.min(Math.trunc(level), levels.length) - 1)] ?? 0 }
}

// Only project game fields. In particular never spread the bridge envelope into
// a tool result, including hypothetical states returned by the rules engine.
function project(s: GameState) {
  const { turn, player, goddess, coins, candles, round, match, remainingPool, drinksThisRound,
    cardPhaseEnded, cardUses, rewards, terminal, cardPool } = s
  return { turn, player, goddess, coins, candles, round, match, remainingPool, drinksThisRound,
    cardPhaseEnded, cardUses, rewards, terminal, cardPool,
    cups: s.cups?.map(({ knownValue, consumed, multiplier }) => ({ knownValue, consumed, multiplier })),
    hand: s.hand?.map(describe) ?? [], modifiers: s.modifiers?.map(m => m.id) }
}

function position(env: Environment, custom?: unknown) {
  if (custom !== undefined && !object(custom)) throw Error('Expected a state object')
  const snapshot = (object(custom) ? ('state' in custom ? custom : { ...custom, state: custom }) : env.snapshot) as BridgeSnapshot
  if (!snapshot) throw Error('No bridge state available')
  const { phase = 'SHOWDOWN', choiceMeta, lastExec, timestamp } = snapshot
  const raw = snapshot.state
  const table = raw?.cups && phase !== 'EXPLORATION_OR_MENU'
  const ids = raw?.modifiers ?? []
  const modifiers = ids.some(id => id === 'card-thresholds' || id === 'CARD_THRESHOLDS')
    ? ids : [...ids, 'card-thresholds']
  const game = table && raw ? snapshotToGameState({ ...snapshot, state: { ...raw, modifiers } },
    { allowOracle: env.PUKEY_ALLOW_ORACLE === '1' }) : null
  const screen = choiceMeta?.screen ?? 'NONE'
  const legalActions: Move[] = []
  if ((!game || !isTerminal(game)) && (!raw?.turn || raw.turn === 'PLAYER')) {
    if (screen === 'NONE' && game?.turn === 'PLAYER') {
      // FARM_COINS includes the otherwise strategy-filtered bank/quit action.
      legalActions.push(...getLegalActions(game, 'FARM_COINS'))
    } else if (choiceMeta?.canReroll && (raw?.coins ?? Infinity) >= (choiceMeta.rerollCost ?? 0)) {
      if (screen === 'DRINK_DECK') legalActions.push({ type: 'REROLL_DRINKS' })
      if (screen === 'FAM_RULE' && !choiceMeta.rerolledCount) legalActions.push({ type: 'REROLL_FAM_RULE' })
    }
  }
  const fields = game ? project(game) : { player: raw?.player, coins: raw?.coins, candles: raw?.candles,
    round: raw?.round, hand: raw?.hand?.map(describe) ?? [] }
  const view = { phase, choiceMeta: choiceMeta ?? { screen }, timestamp, lastExec: lastExec ?? null, ...fields, legalActions }
  const { timestamp: _, lastExec: __, ...publicState } = view
  const signature = createHash('sha256').update(JSON.stringify(publicState)).digest('base64url').slice(0, 16)
  return { game, view: { ...view, signature }, screen }
}

function observe(env: Environment, args: Params) {
  const pending = { ready: false, timedOut: true, currentState: null }
  if (!env.snapshot) return pending
  try {
    const { game, view, screen } = position(env)
    const changed = (args.sinceTimestamp === undefined && args.sinceSignature === undefined)
      || (args.sinceTimestamp !== undefined && Number.isFinite(view.timestamp) && args.sinceTimestamp !== view.timestamp)
      || (args.sinceSignature !== undefined && args.sinceSignature !== view.signature)
    const actionable = ['DRINK_DECK', 'FAM_RULE', 'DISCARD', 'COIN_FLIP'].includes(screen)
      || (screen !== 'COIN_RESULT' && (
        (view.phase === 'SHOWDOWN' && game?.turn === 'PLAYER' && !isTerminal(game))
        || (args.allowExploration === true && view.phase === 'EXPLORATION_OR_MENU')))
    return { ready: changed && actionable, timedOut: !(changed && actionable), currentState: view }
  } catch { return pending } // Retry incomplete bridge writes.
}

function preview(game: GameState | null, move: Move, cost: number | undefined, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw Error('Invalid offset')
  if (move.type === 'REROLL_DRINKS' || move.type === 'REROLL_FAM_RULE') {
    return { branches: [{ probability: 1, effect: move.type, rerollCost: cost ?? null, newOptions: 'unknown' }] }
  }
  if (!game) throw Error('No table')
  const branches = []
  let i = 0
  for (const outcome of getOutcomeProbabilities(game, move)) {
    if (i++ < offset) continue
    if (branches.length === 128) return { branches, nextOffset: offset + branches.length }
    branches.push({ probability: outcome.probability, state: project(outcome.state) })
  }
  return { branches, nextOffset: null }
}

function call(name: string, args: Params, env: Environment) {
  if (name === 'pukey_advise_upgrade') {
    const { context, options } = args
    if (!object(context) || !Array.isArray(context.hand) || !Array.isArray(options)
      || ![context.coins, context.candles, context.maxDrunkenness].every(Number.isFinite)
      || !options.every(object)) throw Error('Invalid upgrade context or options')
    return { rankedOptions: adviseOutOfMatchChoice(context as unknown as OutOfMatchContext, options as UpgradeOption[]) }
  }
  if (name === 'pukey_wait_for_turn') return observe(env, args)
  const { game, view, screen } = position(env, args.state)
  if (name === 'pukey_get_state') return view
  if (name === 'pukey_consult_solver') {
    const mode = args.mode === undefined ? 'PUSH_WIN' : args.mode
    if (typeof mode !== 'string' || !modes.includes(mode)) throw Error('Invalid strategy')
    if (!game || game.turn !== 'PLAYER' || screen !== 'NONE') throw Error('No player table decision')
    return solve(game, { mode, seed: 1 })
  }
  const move = view.legalActions.find(a => isDeepStrictEqual(a, args.action))
  if (!move) throw Error('Illegal action. Refresh legalActions and check card thresholds.')
  if (name === 'pukey_preview_action') return preview(game, move, view.choiceMeta.rerollCost, args.offset as number)
  const { commandId } = env
  if (!Number.isSafeInteger(commandId)) throw Error('Missing command ID')
  const { llmReasoning } = args
  if (llmReasoning !== undefined && typeof llmReasoning !== 'string') throw Error('Invalid note')
  const aim = move.type === 'PLAY_CARD' && move.cardId === 'HEAVEN_HELL' ? move.targets[1] : undefined
  const coinFace = args.coinFace === undefined ? (aim === undefined ? 'RANDOM' : faces[aim + 1]) : args.coinFace
  if (typeof coinFace !== 'string' || !faces.includes(coinFace)) throw Error('Invalid coinFace')
  const first = game?.cups.findIndex(c => !c.consumed) ?? -1
  const fallbackCupIndex = args.fallbackCupIndex ?? (move.type === 'DRINK' ? move.cupIndex : Math.max(0, first))
  if (args.fallbackCupIndex !== undefined && (args.fallbackCupIndex === null || typeof fallbackCupIndex !== 'number' ||
    !Number.isSafeInteger(fallbackCupIndex) || !game?.cups[fallbackCupIndex] || game.cups[fallbackCupIndex].consumed)) {
    throw Error('Invalid fallback cup')
  }
  const command = { enabled: true, commandId, action: move, coinFace, fallbackCupIndex,
    ...(llmReasoning === undefined ? {} : { llmReasoning }) }
  return { commandId, lastExec: view.lastExec, command,
    ...(args.waitNext ? { sinceTimestamp: view.timestamp, sinceSignature: view.signature } : {}) }
}

function toolSuccess(id: unknown, data: unknown) {
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data } }
}

function failure(id: unknown, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } }
}
function toolError(id: unknown, error: unknown) {
  return { jsonrpc: '2.0', id, result: { isError: true,
    content: [{ type: 'text', text: error instanceof Error ? error.message : 'Tool failed' }] } }
}

/** Pure dispatcher. The transport supplies the observation and unique numeric ID,
 * then commits only a successful act result before acknowledging it. */
export function handleMcpRequest(request: unknown, env: Environment = {}) {
  if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string')
    return failure(null, -32600, 'Invalid Request')
  const { method, id, params = {} } = request
  if (id === undefined) return null
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return failure(null, -32600, 'Invalid ID')
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result })
  const invalid = () => failure(id, -32602, 'Invalid params')
  if (!object(params)) return invalid()
  switch (method) {
    case 'initialize':
      return ok({ protocolVersion: params.protocolVersion === '2024-11-05' ? '2024-11-05' : '2025-03-26',
        capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'mamizou-trick-mcp', version: '0.2.0' } })
    case 'ping': return ok({})
    case 'resources/list': return ok({ resources })
    case 'resources/read': {
      const uri = params.uri
      if (typeof uri !== 'string') return invalid()
      if (uri !== live && uri !== rules) return failure(id, -32002, 'Resource not found')
      try {
        const data = uri === live ? position(env).view : { summary, cards: listCards() }
        return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }] })
      } catch { return failure(id, -32002, 'Bridge state unavailable') }
    }
    case 'tools/list': return ok({ tools })
    case 'tools/call': {
      const tool = tools.find(t => t.name === params.name)
      const args = params.arguments === undefined ? {} : params.arguments
      if (!tool || !object(args) || Object.keys(args).some(k => !Object.hasOwn(tool.inputSchema.properties, k))
        || tool.inputSchema.required.some(k => !Object.hasOwn(args, k))) return invalid()
      try {
        for (const key of ['timeoutMs', 'pollIntervalMs', 'sinceTimestamp'])
          if (key in args && !Number.isFinite(args[key])) return invalid()
        for (const key of ['waitNext', 'allowExploration'])
          if (key in args && typeof args[key] !== 'boolean') return invalid()
        if ('sinceSignature' in args && typeof args.sinceSignature !== 'string') return invalid()
        return toolSuccess(id, call(tool.name, args, env))
      } catch (error) { return toolError(id, error) }
    }
    default: return failure(id, -32601, 'Method not found')
  }
}

async function waitForTurn(id: unknown, args: Params, read: () => Environment, receipt?: Params) {
  const deadline = performance.now() + Math.max(0, Math.min(60000, Number(args.timeoutMs ?? 25000)))
  const interval = Math.max(50, Math.min(2000, Number(args.pollIntervalMs ?? 250)))
  const baseline = receipt ?? args
  while (true) {
    const result = observe(read(), baseline)
    const remaining = deadline - performance.now()
    if (result.ready || remaining <= 0) {
      const { ready, timedOut, currentState } = result
      return toolSuccess(id, receipt ? { ...receipt, ready, timedOut, nextState: currentState } : result)
    }
    await delay(Math.min(interval, remaining))
  }
}

let lastId = 0
export function handleBridgeRequest(request: unknown, env: NodeJS.ProcessEnv = process.env) {
  const path = env.PUKEY_STATE_PATH || join(env.LOCALAPPDATA || process.cwd(),
    'PUKEY_GODDESS_SHOT_TRICK', 'Saved', 'PukeyBridge', 'state.json')
  const params = object(request) && object(request.params) ? request.params : {}
  const tool = object(request) && request.method === 'tools/call'
  const act = tool && params.name === 'pukey_act'
  const read = tool ? !object(params.arguments) || params.arguments.state === undefined
    : object(request) && request.method === 'resources/read' && params.uri === live
  function readEnvironment(): Environment {
    let snapshot: BridgeSnapshot | undefined
    try { snapshot = parseBridgeSnapshot(readFileSync(path, 'utf8').trim(), path) }
    catch { /* A missing or partially written snapshot is unavailable until the next poll. */ }
    return { snapshot, PUKEY_ALLOW_ORACLE: env.PUKEY_ALLOW_ORACLE }
  }
  if (act) lastId = Math.max(lastId + 1, Date.now())
  const commandId = act ? lastId : undefined
  const wait = tool && params.name === 'pukey_wait_for_turn'
  const args = object(params.arguments) ? params.arguments : {}
  const initial = read && !wait && params.name !== 'pukey_advise_upgrade' ? readEnvironment() : {}
  const reply = handleMcpRequest(request, { ...initial, commandId })
  if (wait && reply && 'result' in reply && object(reply.result) && 'structuredContent' in reply.result)
    return waitForTurn(reply.id, args, readEnvironment)
  if (act && reply && 'result' in reply && object(reply.result) &&
      object(reply.result.structuredContent) && object(reply.result.structuredContent.command)) {
    const target = join(dirname(path), 'command.json')
    const tmp = target + '.' + process.pid + '.' + commandId + '.tmp'
    try {
      writeFileSync(tmp, JSON.stringify(reply.result.structuredContent.command), { flag: 'wx' })
      renameSync(tmp, target)
    } catch (error) {
      rmSync(tmp, { force: true })
      return toolError(reply.id, error)
    }
    if (args.waitNext) return waitForTurn(reply.id, args, readEnvironment, reply.result.structuredContent)
  }
  return reply
}

const maxMessage = 1024 * 1024
const maxHeader = 8192

async function serve() {
  let pending = Buffer.alloc(0)
  let length: number | undefined
  let writing = Promise.resolve()
  const running = new Set<Promise<void>>()

  function send(reply: unknown, framed: boolean) {
    if (!reply || (Array.isArray(reply) && !reply.length)) return
    const json = JSON.stringify(reply)
    const output = framed ? 'Content-Length: ' + Buffer.byteLength(json) + '\r\n\r\n' + json : json + '\n'
    writing = writing.then(async () => {
      if (!process.stdout.write(output)) await once(process.stdout, 'drain')
    })
    return writing
  }

  async function dispatch(body: Buffer, framed: boolean) {
    let request
    try { request = JSON.parse(body.toString('utf8')) }
    catch { return send(failure(null, -32700, 'Parse error'), framed) }
    let reply
    try {
      // Each act commits synchronously in arrival order, before its optional wait.
      if (Array.isArray(request) && request.length) {
        if (request.length > 128) return send(failure(null, -32600, 'Batch too large'), framed)
        reply = (await Promise.all(request.map(item => handleBridgeRequest(item)))).filter(Boolean)
      } else {
        reply = handleBridgeRequest(request)
        if (reply instanceof Promise) reply = await reply
      }
    } catch { reply = failure(null, -32603, 'Internal error') }
    return send(reply, framed)
  }

  // After a framing violation we cannot safely interpret remaining body bytes as commands.
  async function framingError(message: string, framed: boolean) {
    await send(failure(null, -32700, message), framed)
  }
  input: for await (const chunk of process.stdin) {
    pending = Buffer.concat([pending, chunk])
    while (pending.length) {
      const framed = length !== undefined
      let body: Buffer
      if (length !== undefined) {
        if (pending.length < length) break
        body = pending.subarray(0, length)
        pending = pending.subarray(length)
        length = undefined
      } else {
        const end = pending.indexOf(10)
        const isHeader = /^content-length\b/i.test(pending.toString('latin1', 0, 32).trimStart())
        if (isHeader) {
          const header = /\r?\n\r?\n/.exec(pending.toString('latin1', 0, maxHeader))
          if (!header && pending.length < maxHeader) break
          const lines = header && pending.toString('latin1', 0, header.index).split(/\r?\n/)
          const match = lines && /^content-length:\s*(\d+)\s*$/i.exec(lines[0].trim())
          if (!match || !header || !lines || lines.slice(1).some(line => /^content-length\b/i.test(line.trim())) ||
              Number(match[1]) < 1 || Number(match[1]) > maxMessage) {
            await framingError('Invalid Content-Length or oversized header', true)
            pending = Buffer.alloc(0)
            break input
          }
          pending = pending.subarray(header.index + header[0].length)
          length = Number(match[1])
          continue
        }
        if ((end < 0 ? pending.length : end) > maxMessage) {
          await framingError('JSON line too large', false)
          pending = Buffer.alloc(0)
          break input
        }
        if (end < 0) break
        body = pending.subarray(0, end)
        pending = pending.subarray(end + 1)
        if (!body.toString('utf8').trim()) continue
      }
      if (running.size >= 64) await Promise.race(running)
      const task = dispatch(body, framed)
      running.add(task)
      task.then(() => running.delete(task), () => running.delete(task))
    }
  }
  if (pending.length || length !== undefined) await framingError('Truncated input', length !== undefined)
  await Promise.all(running)
  await writing
}

if (import.meta.main) await serve()
