import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { simulate } from './bridge-simulator.ts'
import { snapshotToGameState } from '../src/bridge/stateWatcher.ts'
import { drinkAmount, famRuleIds } from '../src/api.ts'

test('Fam hot reload keeps legacy readers alive and separates both offers from active skills', () => {
  const [fresh, legacy, offers] = JSON.parse(simulate(`
    local function skill(n) return object({SkillItemID=n}) end
    game.CurrentFamSkill=skill(13)
    game.CurrentFamSkills={ForEach=function(_,fn)
      for i,item in ipairs(params({skill(13),skill(2)})) do fn(i,item) end
    end}
    game.LastSuggestedFamSkill=skill(9)
    game.LastSuggestedFamSkillPartner=skill(19)
    game.TrickUseRestriction={RequiredAlcoholAddition=0,RequiredAlcoholMultiplier=1}
    game.DrinkDrawModifier={AllowedAlcohols={5,9}}
    game.bIsReverseGlassSelect=true
    game.CoolOffAlcoholOverride=6
    game.GetTrickUseCoinCost=function() return 0 end
    local function take(screen) return build_live_state_json({}, {screen=screen,widget=object({})}) end
    local fresh=take("BEFORE_START")
    runtime.legacy_fam_reader=true
    game.CurrentFamSkills=nil
    game.GetCurrentFamSkills=function() return {skill(13),skill(2)} end
    local legacy=take("NONE")
    return "["..fresh..","..legacy..","..take("FAM_RULE").."]"
  `))
  assert.deepEqual(fresh.state.modifiers, ['card-thresholds',famRuleIds[13],famRuleIds[2],'reverse-glass-select'])
  assert.deepEqual(legacy.state.modifiers, ['card-thresholds'])
  assert.deepEqual(legacy.state.famModifiers, fresh.state.famModifiers)
  assert.deepEqual(legacy.state.activeFamSkillIds, [13,2])
  assert.equal(legacy.state.famRules, undefined)
  assert.equal(legacy.state.famParams.coolOffAlcoholOverride, 6)
  assert.deepEqual(legacy.state.famParams.allowedAlcohols, [5,9])
  assert.deepEqual(offers.state.famRules, ['brain-fog','trick-cost'])
  assert.deepEqual(offers.state.suggestedFamSkillIds, [9,19])
  for (const snap of [legacy, fresh, offers]) {
    const s = snapshotToGameState(snap)!
    assert.equal(drinkAmount(s, 'GODDESS', 0, 15), -15)
    assert.equal(s.modifiers?.length, 4)
  }
})

test('all 18 native IDs resolve and a shuffled blessed Astaquila has no positional clue', () => {
  const [hidden, opened] = JSON.parse(simulate(`
    game.CurrentFamSkills={}
    for n=1,19 do
      if n~=10 then table.insert(game.CurrentFamSkills,object({SkillItemID=n})) end
    end
    local cups={
      {actor=object({}),data=object({DrinkID=120,Alcohol=36,FinalAlcohol=0,DefaultAlcohol=6,AppliedBlessingCount=1})},
      {actor=object({EffectToDrink={Multiplier=3}}),data=object({DrinkID=20,Alcohol=15,FinalAlcohol=0,DefaultAlcohol=5})}
    }
    local function take() return build_live_state_json(cups,{screen="BEFORE_START"}) end
    local hidden=take()
    cups[1].actor.bIsOpenedToPlayer=true
    cups[2].actor.bIsOpenedToPlayer=true
    return "["..hidden..","..take().."]"
  `))
  assert.deepEqual(hidden.state.famModifiers, Object.values(famRuleIds))
  assert.equal(snapshotToGameState(hidden)?.modifiers?.length, 19)
  assert.deepEqual(hidden.state.remainingPool, [15,36])
  assert.deepEqual(hidden.state.cups, [{ knownValue:null }, { knownValue:null, multiplier:3 }])
  assert.deepEqual(opened.state.cups, [{ knownValue:36, drinkId:120 }, { knownValue:45 }])
  assert.deepEqual(opened.state.remainingPool, [])
})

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

test('native shelf counts a pre-applied blessing once and sealed or face-down slots stay blocked', () => {
  const snap = JSON.parse(simulate(`
    game.DrinkDeck={ForEach=function(_,fn)
      for i,n in ipairs({30,3,3}) do
        local data=object({Alcohol=n,DefaultAlcohol=i==1 and 5 or 1,AppliedBlessingCount=i==1 and 1 or 0,FinalAlcohol=0})
        fn(i,{get=function() return data end})
      end
    end}
    function game:GetBlessedAlcohol(d) return d.Alcohol end
    progress.CurrentSkillItems={ForEach=function(_,fn)
      for i,v in ipairs(params({object({SkillItemID=2,bIsSealed=true}),object({SkillItemID=4,bIsFaceDown=true})})) do fn(i,v) end
    end}
    return build_live_state_json({},{screen="DRINK_DECK",widget=object({})})
  `))
  assert.deepEqual(snap.state.remainingPool, [3,3,30])
  assert.deepEqual(snap.state.hand.map((c: {id:string, locked:boolean}) => [c.id,c.locked]),
    [['DOUBLE_DRINK',true],['FACE_DOWN',true]])
})

test('every bridge chunk is free of asynchronous dispatch and key callbacks', () => {
  const dir = 'ue4ss-mod/PukeyStateBridge/scripts'
  for (const file of ['main.lua', ...readdirSync(dir+'/modules').map(f => 'modules/'+f)]) {
    assert.doesNotMatch(readFileSync(dir+'/'+file, 'utf8'),
      /LoopAsync|ExecuteInGameThread|ExecuteWithDelay|RegisterKeyBind|BndEvt__WB_CoinFlip_Button_24/)
  }
})

test('startup widgets poll on the game thread before ClientRestart', () => {
  simulate(`
    local pulse="/Script/UMG.Widget:InvalidateLayoutAndVolatility"
    loaded[pulse]=true
    _G.RegisterCustomEvent=function(event,cb) hooks[event]=cb end
    local now,calls,timers=1,0,0
    -- The bridge captures its initial tick timestamp during load.
    os.clock=function() return now end
    dofile("scripts/main.lua")
    local b=_G.__PUKEY_BRIDGE
    b.export_live_state=function() return nil end
    b.outside_settings=yes
    b.boot_poll=function() calls=calls+1 end
    _G.StaticFindObject=function() return {K2_SetTimer=function(_,w,fn)
      assert(fn=="InvalidateLayoutAndVolatility")
      timers=timers+1
    end} end
    local function menu(name,id)
      local c={GetFName=function() return {ToString=function() return name end} end,GetFullName=function() return name end}
      local w=object({GetClass=function() return c end,GetAddress=function() return id end})
      local ctx={get=function() return w end}
      hooks.PreConstruct(ctx)
      return ctx
    end
    local boot=menu("WB_Boot_C",1)
    _G.IsInGameThread=function() return false end
    hooks[pulse](boot)
    assert(calls==0)
    _G.IsInGameThread=yes
    now=now+1
    hooks[pulse](boot)
    assert(calls==1)
    local title=menu("WB_Title_C",2)
    now=now+1
    hooks[pulse](boot)
    assert(calls==1)
    hooks[pulse](title)
    assert(calls==2 and timers==2 and registrations[pulse]==1)
    return "ok"
  `)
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
    poll_bridge_command = function() commands = commands + 1 end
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
    poll_bridge_command = function(_, meta)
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
        "export_live_state","play_card","poll_bridge_command","dump_bridge_probe"}) do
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

test('manual Oracle changes force the next state export and hide values again on disable', () => {
  const [before, on, off] = JSON.parse(simulate(setup + `
    local command, writes, forces = "", {}, {}
    read_file = function(path) if path == COMMAND_FILE then return command end end
    get_live_glasses = function()
      return {{actor=object({}),data=object({Alcohol=7,DefaultAlcohol=7})}}
    end
    detect_choice_meta = function() return {screen="NONE"} end
    write_file = function(path, data)
      if path == STATE_FILE then table.insert(writes, data) end
      return true
    end
    local export = export_live_state
    export_live_state = function(force, raw)
      table.insert(forces, force)
      return export(force, raw)
    end
    frame(0.25)
    assert(not runtime.ORACLE_MODE and #writes == 1)
    command = '{"commandId":1,"enabled":false,"oracle":true,"action":null}'
    frame(0.25)
    assert(runtime.ORACLE_MODE and forces[2] and #writes == 2)
    command = '{"commandId":2,"enabled":false,"oracle":false}'
    frame(0.25)
    assert(not runtime.ORACLE_MODE and forces[3] and #writes == 3)
    return "["..table.concat(writes,",").."]"
  `))
  assert.deepEqual(before.oracle, { enabled: false })
  assert.deepEqual(on.oracle, { enabled: true, cupValues: [7] })
  assert.deepEqual(off.oracle, { enabled: false })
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
