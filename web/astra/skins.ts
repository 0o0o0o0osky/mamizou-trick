import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { extname, join, relative, isAbsolute, sep } from 'node:path'
import type { SkinManifest } from '../../src/plugins/interfaces.ts'
import { listCards } from '../../src/api.ts'

const root = join(import.meta.dirname, 'skins')
const types = new Map([
  ['.png', 'image/png'], ['.webp', 'image/webp'], ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'], ['.gif', 'image/gif'], ['.svg', 'image/svg+xml'],
  ['.json', 'application/json'],
])
const defaults = {
  emblem: ['emblem'], backdrop: ['backdrop'], vortex: ['vortex'], bottle: ['bottle'],
  oracleOpen: ['oracle-open'], oracleClosed: ['oracle-closed'],
  cupFull: ['cup-full'], cupEmpty: ['cup-empty'], coins: ['coins'], candles: ['candles', 'zanki', 'life'],
}
const idPattern = /^[a-zA-Z0-9_-]+$/
const builtins = ['minimal', 'geidontei', 'hell-bar']

function inside(dir: string, path: string) {
  const rel = relative(dir, path)
  return rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

// Use the same canonical path checks for manifest reads, discovery and HTTP.
// A junction or a symlink can point outside a lexically safe path.
async function resolveFile(base: string, id: string, file: string) {
  const parts = file.split('/')
  const type = types.get(extname(file).toLowerCase())
  if (!type || !idPattern.test(id) || parts.some(p => !p || /[. ]$|[\\:\x00-\x1f]/.test(p))) return null
  try {
    const dir = await realpath(join(base, id))
    if (!inside(base, dir)) return null
    const path = await realpath(join(dir, ...parts))
    if (!inside(dir, path) || !(await stat(path)).isFile()) return null
    return { path, type }
  } catch { return null }
}

export async function skinFile(pathname: string, folder = root) {
  if (!pathname.startsWith('/skins/')) return null
  const [id, ...parts] = decodeURIComponent(pathname.slice(7)).split('/')
  return resolveFile(await realpath(folder), id, parts.join('/'))
}

export function validManifest(value: unknown, id: string): value is SkinManifest {
  const m = value as Partial<SkinManifest> | null
  const strings = (v: unknown, nullable = false) => v === undefined ||
    (v !== null && typeof v === 'object' && !Array.isArray(v) &&
      Object.values(v).every(x => typeof x === 'string' || (nullable && x === null)))
  const copyTree = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v) &&
    Object.values(v).every(item => typeof item === 'string' || copyTree(item))
  if (m?.copy !== undefined && !copyTree(m.copy)) return false
  if (m?.locales !== undefined && (!copyTree(m.locales) || !Object.values(m.locales).every(copyTree))) return false
  if (!m || m.schemaVersion !== 1 || m.id !== id || !idPattern.test(id) ||
    typeof m.name !== 'string' || !m.name.trim() ||
    !builtins.includes(m.baseTheme ?? 'minimal') ||
    !['vortex', 'leaves', 'none'].includes(m.particles ?? 'vortex') ||
    ![m.labels, m.cardNames, m.spells, m.cardSpells, m.themeVars].every(v => strings(v))) return false
  if (m.assets === undefined) return true
  if (!m.assets || typeof m.assets !== 'object' || Array.isArray(m.assets)) return false
  const { cards, ...images } = m.assets
  return strings(cards, true) && strings(images, true)
}

async function loadSkin(base: string, id: string) {
  const manifest = await resolveFile(base, id, 'skin.json')
  if (!manifest) return null
  const skin: unknown = JSON.parse((await readFile(manifest.path, 'utf8')).replace(/^\uFEFF/, ''))
  if (!validManifest(skin, id)) return null

  async function image(path: string | null | undefined, names: string[]) {
    const candidates = new Set([path, ...names.flatMap(n => [n + '.png', n + '.webp'])])
    for (const file of candidates) {
      if (!file) continue
      const found = await resolveFile(base, id, file)
      if (found?.type.startsWith('image/')) return '/skins/' + id + '/' + file.split('/').map(encodeURIComponent).join('/')
    }
    return null
  }
  const images = await Promise.all(Object.entries(defaults).map(async ([key, names]) =>
    [key, await image(skin.assets?.[key as keyof typeof defaults], names)]))
  const cards = await Promise.all(listCards().map(async ({ id }) =>
    [id, await image(skin.assets?.cards?.[id], ['cards/' + id])]))
  return { ...skin, assets: { ...Object.fromEntries(images), cards: Object.fromEntries(cards) } }
}

export async function scanSkins(folder = root) {
  const base = await realpath(folder)
  const dirs = await readdir(base, { withFileTypes: true })
  const order = (id: string) => builtins.includes(id) ? builtins.indexOf(id) : builtins.length
  const ids = dirs.filter(d => d.isDirectory() && idPattern.test(d.name)).map(d => d.name)
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b, 'en'))
  const skins = await Promise.all(ids.map(id => loadSkin(base, id).catch(() => null)))
  return skins.filter(s => s !== null)
}
