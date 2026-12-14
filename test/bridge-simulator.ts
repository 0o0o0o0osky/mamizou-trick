import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = createRequire(import.meta.url)('fengari')
const dir = 'ue4ss-mod/PukeyStateBridge/scripts'
const files = ['main.lua', ...readdirSync(dir + '/modules').filter(n => n.endsWith('.lua')).map(n => 'modules/' + n)]
const scripts = files.map(name => {
  const code = readFileSync(dir + '/' + name, 'utf8')
  return `["scripts/${name}"] = [====[${code}]====]`
}).join(',\n')

// Each dofile compiles a fresh chunk, including during hot reload.
export function simulate(body: string) {
  const vm = lauxlib.luaL_newstate()
  lualib.luaL_openlibs(vm)
  const source = `
    local scripts = { ${scripts} }
    local hooks, loaded, registrations = {}, {["/Script/Engine.PlayerController:ClientRestart"]=true}, {}
    local function restart() hooks["/Script/Engine.PlayerController:ClientRestart"]() end
    function StaticFindObject(path) if loaded[path] then return {IsValid=function() return true end} end end
    function RegisterHook(path, cb)
      assert(loaded[path])
      registrations[path] = (registrations[path] or 0) + 1
      hooks[path] = cb
      return 1, 2
    end
    function RegisterBeginPlayPostHook(cb) assert(not hooks.begin_play) hooks.begin_play = cb end
    function IsInGameThread() return true end
    function dofile(path)
      return assert(load(assert(scripts[path],path), "@"..path))()
    end
    os.execute = function() end
    os.getenv = function() return "sandbox" end
    io.open = function() return nil end
    print = function() end
    local function yes() return true end
    local function object(t)
      t.IsValid, t.IsVisible, t.IsInViewport, t.GetIsEnabled = yes, yes, yes, yes
      return t
    end
    local function params(values)
      local out={}
      for i,v in ipairs(values) do out[i]={get=function() return v end} end
      return out
    end
    local game = object({bIsGamePhase=true, CurrentTurn=0})
    local progress = object({CurrentRound=1, CurrentCoins=999})
    local objects = {BCS_MainGameSubsystem=game, BCS_PlayerProgressSubsystem=progress}
    local lists = {}
    function FindFirstOf(name) return objects[name] end
    function FindAllOf(name) return lists[name] or {} end
    dofile("scripts/main.lua")
    local _ENV = __PUKEY_BRIDGE
    ${body}
  `
  try {
    const status = lauxlib.luaL_dostring(vm, to_luastring(source))
    if (status !== lua.LUA_OK) assert.fail(to_jsstring(lua.lua_tostring(vm, -1)))
    return to_jsstring(lua.lua_tostring(vm, -1))
  } finally { lua.lua_close(vm) }
}
