import { lstat, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

export const localeFiles = [
  ['/locales/zh-CN.json', 'locales/zh-CN.json'],
  ['/locales/en-US.json', 'locales/en-US.json'],
  ['/copy.json', 'locales/zh-CN.json'],
] as const

export const game = 'PUKEY_GODDESS_SHOT_TRICK'

export async function inspect(path: string) {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) throw new Error('请使用实际目录，路径包含链接：' + path)
    return info
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}


export async function publish(path: string, data: string | Buffer) {
  await inspect(path)
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, data, { flag: 'wx' })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}
