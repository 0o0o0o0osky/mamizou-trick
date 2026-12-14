import { mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { game, inspect } from './files.ts'

const digestSave = (data: Buffer) => createHash('sha256').update(data).digest('hex')
type SaveEntry = { slot: string, name: string, hash: string }

export async function saveGuard(action: string) {
  const { USERPROFILE, LOCALAPPDATA } = process.env
  if (!LOCALAPPDATA) throw Error('无法定位 LOCALAPPDATA')
  const roots = new Map([['ue', join(LOCALAPPDATA, game, 'Saved', 'SaveGames')]])
  if (USERPROFILE) roots.set('low', join(USERPROFILE, 'AppData', 'LocalLow', 'AllianceArts', game))
  const base = join(LOCALAPPDATA, 'MamizouTrick', 'SaveBackups')
  const valid = (slot: string, name: string) => slot === 'low' ? name === 'GameData.sav'
    : slot === 'ue' && typeof name === 'string' && /^[^\\/:*?"<>|\x00-\x1f]+\.sav$/i.test(name)
  const saves = []
  for (const [slot, dir] of roots) {
    if (!(await inspect(dir))?.isDirectory()) continue
    for (const name of await readdir(dir)) {
      const path = join(dir, name)
      if (valid(slot, name) && (await inspect(path))?.isFile()) saves.push({ slot, name, path })
    }
  }
  await inspect(dirname(base))
  const exists = await inspect(base)
  if (action === 'backup') {
    if (!saves.length) throw Error('未找到存档')
    const backupTime = new Date().toISOString()
    const id = backupTime.replaceAll(':', '-')
    const stage = join(base, '.pending-' + randomUUID())
    const files: SaveEntry[] = []
    try {
      await mkdir(stage, { recursive: true })
      for (const { slot, name, path } of saves) {
        const data = await readFile(path)
        await mkdir(join(stage, slot), { recursive: true })
        await writeFile(join(stage, slot, name + '.bak'), data, { flag: 'wx' })
        files.push({ slot, name, hash: digestSave(data) })
      }
      await writeFile(join(stage, 'meta.json'), JSON.stringify({ backupTime, files }))
      await rename(stage, join(base, id))
      return { ok: true, backupTime }
    } catch (error) {
      await rm(stage, { recursive: true, force: true })
      throw error
    }
  }

  const latest = exists && (await readdir(base)).filter(id =>
    /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z$/.test(id)).sort().at(-1)
  const snapshot = latest && join(base, latest)
  let backupTime = null
  let files: SaveEntry[] = []
  if (snapshot) {
    await inspect(snapshot)
    const meta = join(snapshot, 'meta.json')
    await inspect(meta)
    const record = JSON.parse(await readFile(meta, 'utf8'))
    if (record.backupTime?.replaceAll(':', '-') !== latest || !Array.isArray(record.files) ||
        !record.files.length) throw Error('备份记录无效')
    backupTime = record.backupTime
    files = record.files
  }
  if (action === 'status') return { foundSave: !!saves.length, savePath: saves[0]?.path ?? null,
    hasBackup: !!snapshot, backupTime }
  if (!snapshot) throw Error('暂无备份')

  // Stage both replacements and rollback copies beside each destination.
  const staged: { temp: string, path: string, original?: string, label: string }[] = []
  const cleanup = new Set<string>()
  const seen = new Set<string>()
  let committed = 0
  try {
    for (const { slot, name, hash } of files) {
      const dir = roots.get(slot)
      if (!dir || !valid(slot, name)) throw Error('备份路径无效')
      const path = join(dir, name)
      if (seen.has(path.toLowerCase())) throw Error('重复存档：' + name)
      seen.add(path.toLowerCase())
      await inspect(join(snapshot, slot))
      const source = join(snapshot, slot, name + '.bak')
      await inspect(source)
      const data = await readFile(source)
      if (digestSave(data) !== hash) throw Error('备份校验失败：' + name)
      await inspect(dir)
      await mkdir(dir, { recursive: true })
      const info = await inspect(path)
      if (info && !info.isFile()) throw Error('存档路径异常')
      const temp = join(dir, randomUUID() + '.tmp')
      cleanup.add(temp)
      await writeFile(temp, data, { flag: 'wx' })
      const original = info ? temp + '.original' : undefined
      if (original) {
        cleanup.add(original)
        await writeFile(original, await readFile(path), { flag: 'wx' })
      }
      staged.push({ temp, path, original, label: slot + '/' + name })
    }
    for (const { temp, path } of staged) {
      await rename(temp, path)
      cleanup.delete(temp)
      committed++
    }
    return { ok: true, backupTime }
  } catch (error) {
    const failures = []
    for (const { original, path, label } of staged.slice(0, committed).reverse()) {
      try {
        if (original) await rename(original, path)
        else await unlink(path)
      } catch {
        // Preserve the last recoverable copy for manual recovery.
        if (original) cleanup.delete(original)
        failures.push(label + (original ? ' 原件：' + original : ''))
      }
    }
    if (failures.length) throw Error('回滚失败：' + failures.join('、'), { cause: error })
    throw error
  } finally {
    for (const file of cleanup) await rm(file, { force: true }).catch(err => console.warn('清理失败', file, err))
  }
}
