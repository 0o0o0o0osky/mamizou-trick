import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { game, inspect, publish } from './files.ts'

const bridgeDir = resolve(process.env.MAMIZOU_BRIDGE_DIR || join(import.meta.dirname, '../../../ue4ss-mod/PukeyStateBridge'))
const mod = 'PukeyStateBridge'


const required = ['core', 'cards', 'glasses', 'widgets', 'state_export', 'actions', 'tricks', 'retreat', 'probe', 'post_match', 'search_explore', 'soul_offers', 'progress', 'ending_routes', 'outside_widgets']

async function complete(dir: string) {
  const scripts = join(dir, 'scripts')
  const modules = join(scripts, 'modules')
  if (!(await inspect(scripts))?.isDirectory() || !(await inspect(modules))?.isDirectory()) return false
  for (const file of ['main.lua', ...required.map(name => 'modules/' + name + '.lua')]) {
    if (!(await inspect(join(scripts, file)))?.isFile()) return false
  }
  return true
}

async function installScripts(source: string, target: string) {
  const scripts = join(target, 'scripts')
  const modules = join(scripts, 'modules')
  const src = join(source, 'scripts')
  const main = join(scripts, 'main.lua')
  const build = randomUUID().replaceAll('-', '')
  const template = await readFile(join(src, 'main.lua'), 'utf8')
  if (!template.startsWith('-- PUKEY_BUILD: dev')) throw Error('无效的桥接脚本')
  const code = template.replace('-- PUKEY_BUILD: dev', '-- PUKEY_BUILD: ' + build)
    .replace('local BUILD = "dev"', 'local BUILD = "' + build + '"')
    .replace('local SELF_PATH = ""', () => 'local SELF_PATH = ' + JSON.stringify(main))
  for (const dir of [target, scripts, modules]) {
    await inspect(dir)
    await mkdir(dir, { recursive: true })
  }
  for (const file of await readdir(join(src, 'modules'))) {
    if (!/^[a-zA-Z0-9_]+\.lua$/.test(file)) continue
    const path = join(src, 'modules', file)
    await inspect(path)
    await publish(join(modules, file), await readFile(path))
  }
  const flag = join(source, 'enabled.txt')
  if ((await inspect(flag))?.isFile()) await publish(join(target, 'enabled.txt'), await readFile(flag))
  // Only the entrypoint advertises a new build to a running game.
  await publish(main, code)
}

async function detectGame() {
  const roots = new Set<string>()
  for (const path of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
    if (path) roots.add(join(path, 'Steam'))
  }
  for (const drive of 'CDEFG') {
    for (const folder of ['Steam', 'SteamLibrary', 'Program Files\\Steam', 'Program Files (x86)\\Steam']) {
      roots.add(drive + ':\\' + folder)
    }
  }
  const libraries = new Set(roots)
  await Promise.all([...roots].map(async root => {
    const vdf = await readFile(join(root, 'steamapps/libraryfolders.vdf'), 'utf8').catch(() => '')
    for (const [, path] of vdf.matchAll(/"(?:path|\d+)"\s*"([a-z]:[^"]+)"/gi)) {
      libraries.add(path.replaceAll('\\\\', '\\'))
    }
  }))
  for (const root of libraries) {
    const dir = join(root, 'steamapps/common', game)
    if (await validGame(dir).catch(() => false)) return dir
  }
}

async function validGame(dir: string) {
  if (!/^[a-z]:[\\/]/i.test(dir)) return false
  for (const part of ['', game, 'Binaries', 'Win64']) {
    dir = join(dir, part)
    if (!(await inspect(dir))?.isDirectory()) return false
  }
  return true
}

function updateMods(text: string, enable: boolean) {
  const values = new Map([[mod, enable ? 1 : 0]])
  if (enable) {
    for (const name of ['CheatManagerEnablerMod', 'ConsoleEnablerMod', 'SplitScreenMod',
      'LineTraceMod', 'BPModLoaderMod', 'BPML_GenericFunctions', 'Keybinds']) values.set(name, 0)
    // Additional tools shipped with the UE4SS development build.
    for (const name of ['KismetDebuggerMod', 'EventViewerMod', 'ConsoleCommandsMod', 'ActorDumperMod', 'jsbLuaProfilerMod']) {
      if (new RegExp('^\\s*' + name + '\\s*:', 'im').test(text)) values.set(name, 0)
    }
  }
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  for (const [name, value] of values) {
    const pattern = new RegExp('^\\s*' + name + '\\s*:', 'i')
    let found = false
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!pattern.test(lines[i])) continue
      if (found) lines.splice(i, 1)
      else lines[i] = name + ' : ' + value
      found = true
    }
    if (!found) {
      if (name === 'Keybinds') lines.push(name + ' : ' + value)
      else lines.unshift(name + ' : ' + value)
    }
  }
  return lines.join(newline)
}

const streaming = '[/Script/Engine.StreamingSettings]'
const asyncKey = 's.AsyncLoadingThreadEnabled'
const previous = '; MamizouTrick previous setting: '
const consoles = ['ConsoleEnabled', 'GuiConsoleEnabled', 'GuiConsoleVisible']

// Keep comments, unrelated keys, BOM and line endings. A pre-existing
// opt-in to async loading must survive an install/uninstall cycle.
function updateIni(text: string, section: string, enable: boolean) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = text.slice(bom.length).split(/\r?\n/)
  const engine = section === streaming
  const keys = engine ? [asyncKey] : consoles
  const missing = new Set(keys)
  let start = -1
  let inside = false
  for (let i = 0; i < lines.length; i++) {
    const header = lines[i].match(/^\s*(\[[^\]]+\])/)
    if (header) {
      inside = header[1].toLowerCase() === section.toLowerCase()
      if (inside) start = i
      continue
    }
    if (engine && !inside) continue
    const match = lines[i].match(/^(\s*([\w.]+)\s*=\s*)([^\s;#]+)(.*)$/)
    if (!match) continue
    const key = keys.find(k => k.toLowerCase() === match[2].toLowerCase())
    if (!key) continue
    missing.delete(key)
    if (!engine) lines[i] = match[1] + '0' + match[4]
    else if (enable && !/^false$/i.test(match[3])) {
      lines.splice(i, 1, previous + lines[i], asyncKey + '=False')
      i++
    } else if (!enable && /^false$/i.test(match[3])) {
      if (lines[i - 1]?.startsWith(previous)) {
        lines[i - 1] = lines[i - 1].slice(previous.length)
      }
      lines.splice(i--, 1)
    }
  }
  if (enable && missing.size) {
    const entries = [...missing].map(key => key + (engine ? '=False' : ' = 0'))
    if (start >= 0) lines.splice(start + 1, 0, ...entries)
    else {
      if (lines.at(-1) === '') lines.pop()
      lines.push(section, ...entries, '')
    }
  }
  return bom + lines.join(newline)
}

async function configureIni(file: string, section: string, enable: boolean) {
  const exists = await inspect(file)
  if (!exists && (!enable || section !== streaming)) return
  const bytes = exists ? await readFile(file) : Buffer.alloc(0)
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8'
  const text = bytes.toString(encoding)
  const result = updateIni(text, section, enable)
  if (result !== text) await publish(file, Buffer.from(result, encoding))
}

async function configureEngine(enable: boolean) {
  const { MAMIZOU_GAME_SAVED_DIR, LOCALAPPDATA } = process.env
  const saved = MAMIZOU_GAME_SAVED_DIR || (LOCALAPPDATA && join(LOCALAPPDATA, game, 'Saved'))
  if (!saved) throw Error('无法定位游戏 Saved 目录')
  const dir = join(saved, 'Config/Windows')
  for (const path of [saved, join(saved, 'Config'), dir]) await inspect(path)
  if (enable) await mkdir(dir, { recursive: true })
  await configureIni(join(dir, 'Engine.ini'), streaming, enable)
}

// Also used by deploy_mod.ps1, which updates Lua without replacing a live runtime.
export async function enableBridge(bin: string) {
  const ue = join(bin, 'ue4ss')
  const config = join(ue, 'Mods/mods.txt')
  await configureIni(join(ue, 'UE4SS-settings.ini'), '[Debug]', true)
  await configureEngine(true)
  const text = await inspect(config) ? await readFile(config, 'utf8') : ''
  const contents = updateMods(text, true)
  if (contents !== text) await publish(config, contents)
  return contents
}

export function bridgeFileError(error: unknown) {
  if (error instanceof Error && 'code' in error &&
    (error.code === 'EPERM' || error.code === 'EBUSY' || error.code === 'EACCES')) {
    return { code: 'BRIDGE_FILE_LOCKED', error: 'Cannot write bridge files (in use by the game or permission denied). Close the game completely and try again, or run as administrator.' }
  }
}

export async function bridge(operation: string, input: unknown, removeDll = false) {
  const path = typeof input === 'string' ? input.trim().replace(/^"(.*)"$/, '$1') : ''
  const gameDir = path ? (/^[a-z]:[\\/]/i.test(path) ? resolve(path) : undefined) : await detectGame()
  if (!gameDir || !(await validGame(gameDir))) {
    const message = '请选择包含 ' + game + '\\Binaries\\Win64 的 Steam 游戏目录。'
    if (operation !== 'status') throw new Error(message)
    return { gameDir: '', installed: false, hasBridge: false, message }
  }
  const bin = join(gameDir, game, 'Binaries/Win64')
  const ue = join(bin, 'ue4ss')
  const mods = join(ue, 'Mods')
  const target = join(mods, mod)
  const config = join(mods, 'mods.txt')
  const dll = join(bin, 'dwmapi.dll')
  for (const item of [ue, mods, config, target, dll]) await inspect(item)
  let contents = operation !== 'install' && await inspect(config) ? await readFile(config, 'utf8') : ''
  if (operation === 'install') {
    const source = (await inspect(join(bridgeDir, mod))) ? join(bridgeDir, mod) : bridgeDir
    if (!await complete(source)) throw new Error('未找到桥接脚本，请检查安装包。')
    const runtime = process.env.MAMIZOU_BRIDGE_DIR && basename(bridgeDir) !== 'ue4ss-mod'
      ? join(bridgeDir, 'ue4ss-runtime') : resolve(import.meta.dirname, '../../../ue4ss-runtime')
    if ((await inspect(runtime))?.isDirectory()) {
      // Keep existing mod settings and never follow junctions in an existing installation.
      await cp(runtime, bin, { recursive: true, filter: async (src, dest) => {
        if (dest.toLowerCase() === target.toLowerCase()) return false
        if ([config, join(ue, 'UE4SS-settings.ini')].some(file => dest.toLowerCase() === file.toLowerCase())
          && await inspect(dest)) return false
        const sourceInfo = await inspect(src)
        const destInfo = await inspect(dest)
        if (sourceInfo?.isFile() && destInfo?.isFile() && sourceInfo.size === destInfo.size) {
          return !(await readFile(src)).equals(await readFile(dest))
        }
        return true
      } })
    }
    await mkdir(mods, { recursive: true })
    await installScripts(source, target)
    contents = await enableBridge(bin)
  } else if (operation === 'uninstall') {
    if (await inspect(mods)) {
      contents = updateMods(contents, false)
      await publish(config, contents)
      await rm(target, { recursive: true, force: true })
    }
    if (removeDll) await rm(dll, { force: true })
    await configureEngine(false)
  }
  const hasBridge = !!(await inspect(target))
  const installed = hasBridge && await complete(target) &&
    /^\s*PukeyStateBridge\s*:\s*1\b/im.test(contents)
  const hasRuntime = !!(await inspect(dll)) && !!(await inspect(join(ue, 'UE4SS.dll')))
  const message = installed && !hasRuntime ? '桥接已配置，未检测到完整的 UE4SS 运行库。'
    : operation === 'install' ? '桥接已更新，请重新启动游戏。'
    : operation === 'uninstall' ? '桥接已卸载。' : undefined
  return { gameDir, installed, hasBridge, hasRuntime, message }
}
