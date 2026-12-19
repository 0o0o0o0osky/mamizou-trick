import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { start } from '../test/astra-server.ts'
import { join } from 'node:path'
import test from 'node:test'


test('blind ties stay stable for each turn and spread across spatial cups', async t => {
  const { post } = await start(t)
  const actor = { drunkenness: 0, maxDrunkenness: 30 }
  const base = { player: actor, goddess: actor, turn: 'PLAYER', hand: [], coins: 317, candles: 3,
    cups: Array(3).fill({ knownValue: null }), remainingPool: [1, 4, 7] }
  const counts = [0, 0, 0]
  for (let round = 1; round <= 10; round++) {
    for (let match = 1; match <= 90; match++) {
      const state = { ...base, round, match }
      const { data } = await post('solve', { state })
      const { bestAction, rankedActions } = data.result
      assert.deepEqual(bestAction, rankedActions[0].action)
      assert.equal(bestAction.type, 'DRINK')
      assert.equal(data.bestDrinkCupIndex, bestAction.cupIndex)
      counts[bestAction.cupIndex]++
      if (match <= 3) {
        assert.deepEqual((await post('solve', { state })).data.result, data.result)
        const seeded = await post('solve', { state, options: { seed: 0 } })
        assert.equal(seeded.data.bestDrinkCupIndex, 0)
      }
    }
  }
  t.diagnostic('blind counts ' + counts.join('/'))
  assert.ok(counts.every(n => Math.abs(n - 300) < 50))
  for (let match = 1; match <= 12; match++) {
    const state = { ...base, match, cups: Array(3).fill({ knownValue: 2 }), remainingPool: [] }
    assert.equal((await post('solve', { state })).data.bestDrinkCupIndex, 0)
  }
})
test('manual Oracle commands publish only explicit booleans', async t => {
  const { saved, post } = await start(t)
  for (const oracle of [true, false, 'true', undefined]) {
    await post('command', { enabled: false, oracle })
    const command = JSON.parse(readFileSync(join(saved, 'PukeyBridge', 'command.json'), 'utf8'))
    assert.equal(command.enabled, false)
    assert.equal(command.oracle, typeof oracle === 'boolean' ? oracle : undefined)
  }
})

test('Astra publishes whole commands in arrival order even when Stop finishes reading first', async t => {
  const {saved,post,url} = await start(t)
  const dir = join(saved,'PukeyBridge')
  mkdirSync(dir,{recursive:true})
  const commands = await Promise.all(Array.from({length:16},(_,i)=>post('command',{enabled:true,paceMs:i})))
  const ids = commands.map(c=>c.data.commandId)
  assert.ok(ids.every(Number.isSafeInteger))
  assert.equal(new Set(ids).size,ids.length)
  assert.equal(JSON.parse(readFileSync(join(dir,'command.json'),'utf8')).commandId,Math.max(...ids))
  const slow = request(url+'command',{method:'POST'})
  const first = once(slow,'response')
  slow.write('{"enabled":true,')
  await new Promise(done=>setTimeout(done,50))
  const stop = post('command',{enabled:false})
  await new Promise(done=>setTimeout(done,50))
  slow.end('"action":{"type":"DRINK","cupIndex":0}}')
  const [response] = await first
  assert.equal(response.statusCode,200)
  response.resume()
  const receipt = await stop
  const last = JSON.parse(readFileSync(join(dir,'command.json'),'utf8'))
  assert.ok(last.commandId > Math.max(...ids))
  assert.equal(last.commandId,receipt.data.commandId)
  assert.equal(last.enabled,false)
  assert.deepEqual(readdirSync(dir),['command.json'])
})

test('solve validates all search limits and conditions Oracle cups on raw draws', async t => {
  const {post} = await start(t)
  const actor={drunkenness:2,maxDrunkenness:30}
  const state={player:actor,goddess:actor,turn:'PLAYER',hand:[],coins:10,candles:2,
    cups:[{knownValue:null,multiplier:5},{knownValue:null}],remainingPool:[25,3]}
  for (const key of ['maxDepth','rollouts','maxBranches','maxNodesPerAction'])
    assert.equal((await post('solve',{state,options:{[key]:1e9}})).status,400)
  const solve = (value:number)=>post('solve',{state,oracle:{enabled:true,cupValues:[value,null]}})
  assert.equal((await solve(22)).status,400)
  const {data} = await solve(25)
  assert.deepEqual(data.state.remainingPool,[3])
  assert.equal(data.state.cups[0].knownValue,99)
})

test('Windows restore rolls back a committed slot if the next is locked and cleans failed stages',
  {skip:process.platform!=='win32'},async t=>{
    const {saved,post,base} = await start(t)
    const dir=join(saved,'SaveGames')
    mkdirSync(dir,{recursive:true})
    const files=['a.sav','b.sav']
    const save=(value:string)=>files.forEach(name=>writeFileSync(join(dir,name),value+name))
    save('backup')
    assert.equal((await post('save/backup')).status,200)
    save('current')
    async function locked(share:string,route:string) {
      const lock=spawn('powershell.exe',['-NoProfile','-Command',
        "$s=[IO.File]::Open($env:SLOT,'Open','Read','"+share+"'); try { [Console]::WriteLine('locked'); [Console]::ReadLine() } finally { $s.Dispose() }"],
        {windowsHide:true,env:{...process.env,SLOT:join(dir,files[1])}})
      try {
        const [ready]=await once(lock.stdout,'data')
        assert.match(String(ready),/locked/)
        assert.equal((await post(route)).status,400)
      } finally {
        lock.stdin.end('\n')
        await once(lock,'exit')
      }
    }
    await locked('Read','save/restore')
    assert.deepEqual(readdirSync(dir),files)
    for (const name of files) assert.equal(readFileSync(join(dir,name),'utf8'),'current'+name)
    await locked('None','save/backup')
    assert.equal(readdirSync(base).length,1)
    assert.equal((await post('save/restore')).status,200)
    for (const name of files) assert.equal(readFileSync(join(dir,name),'utf8'),'backup'+name)
  })
