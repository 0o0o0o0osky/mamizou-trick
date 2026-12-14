import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { simulate } from './bridge-simulator.ts'

const setup = `
  local shared = "/Game/Bacchus/Art/UI/Common/WB_SharedDialogue.WB_SharedDialogue_C:Tick"
  local hand = "/Game/Bacchus/Art/UI/MainGame/BeforeStart/WB_MainGame_BeforeStart_V2.WB_MainGame_BeforeStart_V2_C:Tick"
  assert(not hooks[shared])
  restart()
  assert(not hooks[shared])
  loaded[hand] = true
  hooks.begin_play()
  assert(hooks[hand])
  loaded[shared] = true
  restart()
  restart()
  hooks.begin_play()
  assert(registrations[hand] == 1 and registrations[shared] == 1)
  local function frame(seconds, path)
    hooks[path or shared](nil, nil, {get = function() return seconds end})
  end
`

test('every bridge chunk is free of asynchronous dispatch and key callbacks', () => {
  const dir = 'ue4ss-mod/PukeyStateBridge/scripts'
  for (const file of ['main.lua', ...readdirSync(dir+'/modules').map(f => 'modules/'+f)]) {
    assert.doesNotMatch(readFileSync(dir+'/'+file, 'utf8'),
      /LoopAsync|ExecuteInGameThread|ExecuteWithDelay|RegisterKeyBind|BndEvt__WB_CoinFlip_Button_24/)
  }
})

test('lazy hooks use frame delta, reject re-entry and recover after an exception', () => {
  simulate(setup + `
    local count, commands = 0, 0
    export_live_state = function()
      count = count + 1
      frame(1)
      if count == 1 then error("synthetic failure") end
      return {}, {screen="NONE"}
    end
    poll_route_b_command = function() commands = commands + 1 end
    _G.IsInGameThread = function() return false end
    frame(1)
    _G.IsInGameThread = yes
    frame(0.125)
    frame(0.25, hand)
    assert(count == 0)
    frame(0.125)
    assert(count == 1 and not __PUKEY_HOOKED_CLASSES.in_tick)
    frame(0.25)
    assert(count == 2 and commands == 1)
    return "ok"
  `)
})

test('modal polling leaves full exports on their independent 250ms schedule', () => {
  simulate(setup + `
    local full, fast = 0, 0
    export_live_state = function() full = full + 1 end
    poll_route_b_command = function(_, meta)
      assert(meta.screen == "COIN_FLIP")
      fast = fast + 1
    end
    lists.WB_CoinFlip_C = {object({})}
    frame(0.079)
    assert(fast == 0)
    frame(0.002)
    frame(0.081)
    assert(fast == 2 and full == 0)
    frame(0.09)
    assert(full == 1)
    return "ok"
  `)
})

test('hot reload replaces all modules once, keeping runtime and original callbacks', () => {
  simulate(setup + `
    local reads, original = 0, __PUKEY_BRIDGE
    io.open = function(path)
      if path == "scripts/main.lua" then
        reads = reads + 1
        return {read=function() return "-- PUKEY_BUILD: new" end, close=yes}
      end
    end
    scripts["scripts/main.lua"] = scripts["scripts/main.lua"]:gsub('BUILD = "dev"', 'BUILD = "new"')
    export_live_state = function() end
    frame(1.49)
    assert(reads == 0)
    frame(0.02)
    assert(reads == 1 and __PUKEY_VERSION == "new")
    assert(__PUKEY_BRIDGE ~= original and __PUKEY_BRIDGE.runtime == runtime)
    for _, key in ipairs({"read_file","collect_live_hand","get_live_glasses","detect_choice_meta",
        "export_live_state","play_card","poll_route_b_command","dump_route_b_probe"}) do
      assert(__PUKEY_BRIDGE[key] ~= original[key], key)
    end
    for _, count in pairs(registrations) do assert(count == 1) end
    local n = 0
    __PUKEY_BRIDGE.export_live_state = function() n = n + 1 end
    frame(0.25)
    assert(n == 1)
    return "ok"
  `)
})

test('invalid frame deltas fall back to clock time and diagnostics run once per id', () => {
  simulate(setup + `
    local now, forced, count = 10, 0, 0
    os.clock = function() return now end
    read_file = function() return '{"commandId":8,"diagnostic":"TOGGLE_ORACLE"}' end
    export_live_state = function(force)
      count = count + 1
      if force then forced = forced + 1 end
    end
    frame(0.25)
    assert(count == 1 and runtime.ORACLE_MODE)
    now = 10.24
    hooks[shared]()
    assert(count == 1)
    now = 10.25
    frame(0)
    assert(count == 2 and forced == 1 and runtime.ORACLE_MODE)
    return "ok"
  `)
})

test('hand transition passes only the game widget and its event to Unreal, once per cooldown', () => {
  simulate(`
    local hand = object({bDiscardMode=false})
    lists.WB_MainGame_BeforeStart_V2_C = {hand}
    local calls = 0
    _G.StaticFindObject = function(path)
      assert(path == "/Script/Engine.Default__KismetSystemLibrary")
      return object({K2_SetTimer=function(_, target, event, delay, loop, ...)
        assert(target == hand and event:find("OnPressedRight") and delay > 0 and not loop)
        for _, arg in ipairs({...}) do assert(type(arg) ~= "function") end
        calls = calls + 1
      end})
    end
    assert(trigger_choice_right({screen="BEFORE_START"}))
    assert(not trigger_choice_right({screen="BEFORE_START"}))
    assert(calls == 1)
    return "ok"
  `)
})
