import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handleBridgeRequest, handleMcpRequest } from '../src/mcp/server.ts'
import type { BridgeSnapshot } from '../src/rules/types.ts'

const snapshot: BridgeSnapshot = {
  schemaVersion: 1, timestamp: 1, phase: 'SHOWDOWN', source: 'test', lastExec: '待命',
  choiceMeta: { screen: 'NONE' }, oracle: { enabled: true, cupValues: [71, 83], rngSeed: 'secret' },
  state: {
    player: { drunkenness: 1, maxDrunkenness: 100 }, goddess: { drunkenness: 30, maxDrunkenness: 100 },
    round: 2, turn: 'PLAYER', coins: 35, candles: 2, cups: [{ knownValue: null }, { knownValue: null }],
    remainingPool: [5, 10], hand: [{ id: 'INSPECT' }, { id: 'DEVIL_BLESSING' }],
  },
}
const drink = { type: 'DRINK', cupIndex: 0 }
const request = (method: string, params = {}) => ({ jsonrpc: '2.0', method, params, id: 0 })
const tool = (name: string, args = {}) => request('tools/call', { name: 'pukey_' + name, arguments: args })
function result(req: unknown, env = { snapshot } as Parameters<typeof handleMcpRequest>[1]) {
  const reply = handleMcpRequest(req, env)
  assert.ok(reply && 'result' in reply, JSON.stringify(reply))
  return JSON.parse(JSON.stringify(reply.result))
}

test('protocol negotiation, notifications, discovery and errors', () => {
  for (const protocolVersion of ['2024-11-05', '2025-03-26']) {
    assert.deepEqual(result(request('initialize', { protocolVersion })), {
      protocolVersion, capabilities: { tools: {}, resources: {} },
      serverInfo: { name: 'mamizou-trick-mcp', version: '0.2.0' },
    })
  }
  assert.equal(handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
  assert.deepEqual(result(request('ping')), {})
  assert.deepEqual(result(request('tools/list')).tools.map((t: { name: string }) => t.name),
    ['pukey_get_state', 'pukey_preview_action', 'pukey_consult_solver', 'pukey_wait_for_turn', 'pukey_advise_upgrade', 'pukey_act'])
  assert.equal(result(request('resources/list')).resources.length, 2)
  const catalog = result(request('resources/read', { uri: 'pukey://rules/cards' }))
  assert.equal(JSON.parse(catalog.contents[0].text).cards.length, 13)
  for (const req of [request('unknown'), tool('unknown'), tool('get_state', { allowOracle: true })]) {
    const reply = handleMcpRequest(req)
    assert.ok(reply && 'error' in reply)
  }
})

test('public tool and resource exclude oracle and enforce thresholds', () => {
  const data = result(tool('get_state'))
  const view = JSON.parse(data.content[0].text)
  assert.deepEqual(view, data.structuredContent)
  assert.deepEqual(view, JSON.parse(result(request('resources/read', { uri: 'pukey://live/state' })).contents[0].text))
  assert.doesNotMatch(JSON.stringify({ ...view, signature: undefined }), /oracle|secret|71|83/i)
  assert.equal(view.cups[0].knownValue, null)
  assert.equal(view.hand[0].name, '查验 / Check')
  assert.equal(view.hand[1].threshold, 10)
  assert.ok(view.legalActions.some((a: { cardId: string }) => a.cardId === 'INSPECT'))
  assert.equal(result(tool('get_state'), { snapshot, PUKEY_ALLOW_ORACLE: '1' }).isError, true)
  const matching = { ...snapshot, state: { ...snapshot.state!, remainingPool: [71, 83] } }
  assert.equal(result(tool('get_state'), { snapshot: matching, PUKEY_ALLOW_ORACLE: '1' }).structuredContent.cups[0].knownValue, 71)
  assert.equal(result(tool('get_state'), { snapshot, PUKEY_ALLOW_ORACLE: 'true' }).structuredContent.cups[0].knownValue, null)
})

test('preview is deterministic, uses the public pool and accepts returned states', () => {
  const state = result(tool('get_state')).structuredContent
  const preview = result(tool('preview_action', { action: drink }))
  assert.deepEqual(preview, result(tool('preview_action', { action: drink, state }), {}))
  assert.deepEqual(preview.structuredContent.branches.map((b: any) => [b.probability, b.state.player.drunkenness]),
    [[0.5, 6], [0.5, 11]])
  const action = { type: 'PLAY_CARD', handIndex: 1, cardId: 'DEVIL_BLESSING', targets: [0] }
  assert.equal(result(tool('preview_action', { action })).isError, true)
  assert.equal(result(tool('act', { action }), { snapshot, commandId: 2 }).isError, true)
  assert.ok('error' in handleMcpRequest(tool('act', { action: drink, state }), { snapshot })!)
})

test('choice screens allow only the appropriate reroll', () => {
  for (const screen of ['DRINK_DECK', 'FAM_RULE'] as const) {
    const env = { snapshot: { ...snapshot, state: undefined, choiceMeta: { screen, canReroll: true, rerollCost: 4 } } }
    const action = { type: screen === 'DRINK_DECK' ? 'REROLL_DRINKS' : 'REROLL_FAM_RULE' }
    assert.deepEqual(result(tool('get_state'), env).structuredContent.legalActions, [action])
    assert.equal(result(tool('preview_action', { action }), env).structuredContent.branches[0].rerollCost, 4)
    assert.equal(result(tool('act', { action: drink }), env).isError, true)
  }
})

test('solver returns fair ranked metrics in all three modes', () => {
  for (const mode of ['PUSH_WIN', 'SHOWTIME', 'FARM_COINS']) {
    const req = tool('consult_solver', { mode })
    const data = result(req)
    assert.deepEqual(data, result(req, { snapshot: { ...snapshot, oracle: undefined } }))
    const top = data.structuredContent.rankedActions[0]
    for (const key of ['winProb', 'overDrunkProb', 'expectedCoins']) assert.ok(Number.isFinite(top[key]))
  }
})

test('wait follows file updates and times out cleanly on unchanged or unavailable state', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mamizou-mcp-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = { PUKEY_STATE_PATH: join(dir, 'state.json') }
  const wait = async (args: object) => {
    const reply = await handleBridgeRequest(tool('wait_for_turn', args), env)
    assert.ok(reply && 'result' in reply)
    const data = JSON.parse(JSON.stringify(reply.result))
    assert.deepEqual(JSON.parse(data.content[0].text), data.structuredContent)
    return data.structuredContent
  }
  assert.deepEqual(await wait({ timeoutMs: -1 }), { ready: false, timedOut: true, currentState: null })
  const write = (changes = {}) => writeFileSync(env.PUKEY_STATE_PATH, JSON.stringify({ ...snapshot, ...changes }))
  write()
  const currentState = result(tool('get_state')).structuredContent
  assert.deepEqual(await wait({ sinceSignature: currentState.signature, timeoutMs: 10 }),
    { ready: false, timedOut: true, currentState })
  const pending = wait({ sinceTimestamp: 1, timeoutMs: 1500, pollIntervalMs: 50 })
  write({ timestamp: 2 })
  const next = await pending
  assert.equal(next.ready, true)
  assert.equal(next.currentState.timestamp, 2)
  assert.equal(next.currentState.signature, currentState.signature)
  write({ choiceMeta: { screen: 'COIN_RESULT' } })
  assert.equal((await wait({ timeoutMs: 0 })).timedOut, true)
  write({ phase: 'EXPLORATION_OR_MENU' })
  assert.equal((await wait({ timeoutMs: 0 })).ready, false)
  assert.equal((await wait({ timeoutMs: 0, allowExploration: true })).ready, true)
})

test('waitNext commits first and detects a new choice even with the same timestamp', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mamizou-mcp-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = { PUKEY_STATE_PATH: join(dir, 'state.json') }
  writeFileSync(env.PUKEY_STATE_PATH, JSON.stringify(snapshot))
  const act = async (timeoutMs: number) => {
    const reply = await handleBridgeRequest(tool('act', { action: drink, waitNext: true, timeoutMs }), env)
    assert.ok(reply && 'result' in reply)
    return JSON.parse(JSON.stringify(reply.result)).structuredContent
  }
  const expired = await act(0)
  assert.equal(expired.timedOut, true)
  assert.equal(expired.nextState.signature, expired.sinceSignature)
  const pending = act(1500)
  const command = JSON.parse(readFileSync(join(dir, 'command.json'), 'utf8'))
  assert.ok(command.commandId > expired.commandId)
  writeFileSync(env.PUKEY_STATE_PATH, JSON.stringify({ ...snapshot, state: undefined, choiceMeta: { screen: 'DISCARD' } }))
  const data = await pending
  assert.deepEqual(data.command, command)
  assert.equal(data.ready, true)
  assert.equal(data.nextState.choiceMeta.screen, 'DISCARD')
})

test('upgrade advice ranks affordable card and stat options offline', () => {
  const context = { coins: 10, candles: 2, maxDrunkenness: 100, hand: [{ id: 'INSPECT', level: 1 }] }
  const options = [
    { kind: 'UPGRADE_CARD', cardId: 'INSPECT', fromLevel: 1, toLevel: 2 },
    { kind: 'STAT_UPGRADE', stat: 'MAX_DRUNKENNESS', amount: 10 },
    { kind: 'STAT_UPGRADE', stat: 'HAND_SIZE', amount: 1, cost: 11 },
  ]
  const { rankedOptions } = result(tool('advise_upgrade', { context, options }), {}).structuredContent
  assert.equal(rankedOptions.length, 2)
  assert.ok(rankedOptions[0].score >= rankedOptions[1].score)
  assert.ok(rankedOptions.every((row: any) => row.effect && !row.option.cost))
})

test('act commits a numeric bridge command only for a live legal action', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mamizou-mcp-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = { PUKEY_STATE_PATH: join(dir, 'state.json') }
  writeFileSync(env.PUKEY_STATE_PATH, JSON.stringify(snapshot))
  const args = { action: drink, fallbackCupIndex: 1, coinFace: 'HELL', llmReasoning: '选杯' }
  const reply = handleBridgeRequest(tool('act', args), env)
  assert.ok(reply && 'result' in reply)
  const { commandId, lastExec } = JSON.parse(JSON.stringify(reply.result)).structuredContent
  assert.ok(Number.isSafeInteger(commandId))
  assert.equal(lastExec, '待命')
  const read = () => JSON.parse(readFileSync(join(dir, 'command.json'), 'utf8'))
  assert.deepEqual(read(), { enabled: true, commandId, ...args })
  handleBridgeRequest(tool('act', { action: { ...drink, cupIndex: 99 } }), env)
  assert.equal(read().commandId, commandId)
})

test('stdio matches framing, handles UTF-8 byte lengths and skips notifications', () => {
  const body = JSON.stringify({ ...request('resources/read', { uri: 'pukey://rules/cards' }), id: '酒' })
  const input = 'bad\n{"jsonrpc":"2.0","method":"notifications/initialized"}\nContent-Length: ' +
    Buffer.byteLength(body) + '\r\n\r\n' + body + JSON.stringify(request('ping')) + '\n'
  const proc = spawnSync(process.execPath, ['src/mcp/server.ts'], { input })
  assert.equal(proc.status, 0, proc.stderr.toString())
  const line = proc.stdout.indexOf(10)
  assert.equal(JSON.parse(proc.stdout.subarray(0, line).toString()).error.code, -32700)
  const start = proc.stdout.indexOf('\r\n\r\n') + 4
  const size = Number(proc.stdout.toString('ascii', line + 1, start).split(':')[1])
  assert.equal(JSON.parse(proc.stdout.subarray(start, start + size).toString()).id, '酒')
  assert.deepEqual(JSON.parse(proc.stdout.subarray(start + size).toString()).result, {})
})


test('preview pages preserve joint probability and do not use hidden values', () => {
  const state = { ...snapshot.state, player: { drunkenness: 13, maxDrunkenness: 100 },
    hand: [{ id: 'INSPECT', level: 2 }], remainingPool: Array.from({ length: 13 }, (_, i) => i) }
  const action = { type: 'PLAY_CARD', cardId: 'INSPECT', handIndex: 0, targets: [0] }
  const page = (offset: number) => result(tool('preview_action', { state, action, offset }), {}).structuredContent
  const first = page(0)
  assert.equal(first.nextOffset, 128)
  const second = page(first.nextOffset)
  assert.equal(second.nextOffset, null)
  const total = [...first.branches, ...second.branches].reduce((sum, b) => sum + b.probability, 0)
  assert.ok(Math.abs(total - 1) < 1e-10)
})

test('notifications and goddess turns cannot submit commands', () => {
  const env = { snapshot, commandId: 5 }
  const req = tool('act', { action: drink })
  assert.equal(handleMcpRequest({ ...req, id: undefined }, env), null)
  const other = { ...snapshot, state: { ...snapshot.state!, turn: 'GODDESS' as const } }
  assert.equal(result(req, { ...env, snapshot: other }).isError, true)
  const quit = { type: 'QUIT_TO_TITLE' }
  assert.deepEqual(result(tool('act', { action: quit }), env).structuredContent.command.action, quit)
})

test('stdio ping and state overtake an independent turn wait', () => {
  const messages = [tool('wait_for_turn',{timeoutMs:350,sinceTimestamp:1}), request('ping'), tool('get_state')]
  const input = messages.map((req,id)=>JSON.stringify({...req,id})).join('\n')+'\n'
  const dir = mkdtempSync(join(tmpdir(),'mamizou-stdio-'))
  try {
    const path = join(dir,'state.json')
    writeFileSync(path, '\uFEFF'+JSON.stringify(snapshot))
    const p = spawnSync(process.execPath, ['src/mcp/server.ts'], { input, env: {...process.env,PUKEY_STATE_PATH:path} })
    assert.equal(p.status,0,p.stderr.toString())
    const replies = p.stdout.toString().trim().split('\n').map(line=>JSON.parse(line))
    assert.deepEqual(replies.map(r=>r.id), [1,2,0])
    assert.equal(replies[1].result.structuredContent.phase,'SHOWDOWN')
    assert.equal(replies[2].result.structuredContent.timedOut,true)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

test('stdio rejects malformed lengths and oversized lines, headers and bodies', () => {
  for (const input of ['Content-Length: 1e3\r\n\r\n', 'Content-Length: 1048577\r\n\r\n',
    'Content-Length: 2\r\nX: '+'a'.repeat(8192)+'\r\n\r\n{}', 'a'.repeat(1048577)+'\n']) {
    const p = spawnSync(process.execPath,['src/mcp/server.ts'],{input})
    assert.equal(p.status,0,p.stderr.toString())
    assert.equal(JSON.parse(p.stdout.toString().split('\r\n\r\n').at(-1)!).error.code,-32700)
  }
})
