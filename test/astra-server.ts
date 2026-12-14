import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

export async function start(t: TestContext, ttl?: number, bridgeDir?: string, savedDir?: string) {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'astra-api-'))
  const child = spawn(process.execPath, ['web/astra/server.ts'], {
    windowsHide: true, env: { ...process.env, PORT: '0', MAMIZOU_LAUNCHER: '1',
      MAMIZOU_BRIDGE_DIR: bridgeDir, MAMIZOU_STATE_TTL_MS: ttl?.toString(),
      USERPROFILE: dir.path, LOCALAPPDATA: dir.path, MAMIZOU_GAME_SAVED_DIR: savedDir },
  })
  t.after(async () => {
    if (child.exitCode === null) {
      child.stdin.end()
      await once(child,'exit')
    }
    dir.remove()
  })
  const [data] = await once(child.stdout, 'data')
  const url = String(data).trim().split(' ').at(-1) + '/api/'
  const saved = join(dir.path,'PUKEY_GODDESS_SHOT_TRICK','Saved')
  async function post(route: string, body = {}) {
    const response = await fetch(url + route, { method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify(body) })
    return {status:response.status, data:await response.json() as any}
  }
  return {saved,post,url,base:join(dir.path,'MamizouTrick','SaveBackups')}
}
