import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { snapshotToGameState } from '../src/bridge/stateWatcher.ts'
import { solve } from '../src/solver/solver.ts'
import { simulate } from './bridge-simulator.ts'

test('DOUBLE_DRINK leaves the selectable 45° cup to Fam when the glass prompt closes', () => {
  const frames = JSON.parse(simulate(`
    local frames = {}
    get_live_glasses = function() return {{actor=object({CanSelect=yes}), data=object({Alcohol=45})}} end
    detect_choice_meta = function() return {screen="NONE"} end
    write_file = function(_, payload) table.insert(frames, payload) return true end
    local function named(name)
      return object({GetFName=function() return {ToString=function() return name end} end})
    end
    local asset = named("CS_Battle_Glass_Wait_Select")
    local cmd = object({GetClass=function() return named("BCS_ChobiCommand_WaitSelectGlass") end,
      GetAddress=function() return 42 end})
    local raw = '{"enabled":true,"commandId":123,"outOfMatchMode":"all_endings"}'
    lists.CBS_ScriptInstance = {object({CurrentCommand=cmd, SourceAsset={Get=function() return asset end}})}
    export_live_state(true, raw)
    runtime.pair_until = os.clock() + 3
    export_live_state(true, raw)
    runtime.pair_until = nil
    lists.CBS_ScriptInstance = {}
    export_live_state(true, raw)
    return "[" .. table.concat(frames, ",") .. "]"
  `))
  assert.deepEqual(frames.map(({ state }) => state.turn), ['PLAYER', 'GODDESS', 'GODDESS'])
})

test('drinking stays active while Fam chooses, then returns control to the player', () => {
  const frames = JSON.parse(simulate(`
    local cups, frames = {}, {}
    for i = 1, 3 do
      cups[i] = {actor=object({CanSelect=function() return false end}), data=object({Alcohol=8})}
    end
    local function take(screen)
      table.insert(frames, build_live_state_json(cups, {screen=screen}))
    end
    take("BEFORE_START")
    take("NONE")
    cups[2].actor.CanSelect = yes
    take("NONE")
    table.remove(cups, 2)
    take("NONE")
    cups[1].hidden, cups[1].actor.CanSelect = true, yes
    take("NONE")
    cups[2].actor.CanSelect = yes
    take("NONE")
    game.CurrentTurn = 1
    cups[2].actor.CanSelect = function() return false end
    take("NONE")
    return "[" .. table.concat(frames, ",") .. "]"
  `))
  assert.deepEqual(frames.map(({ state }) => [state.turn, state.cardPhaseEnded]), [
    ['PLAYER', false], ['PLAYER', false], ['PLAYER', true], ['GODDESS', true],
    ['GODDESS', true], ['PLAYER', true], ['PLAYER', false],
  ])
})

test('v23 keeps the showcase and closed glasses dark, and removes only the inspected draw', () => {
  const snapshots = JSON.parse(simulate(`
    local cups = {}
    for i, raw in ipairs({5,1,1}) do
      cups[i] = {actor=object({bIsKnownToPlayer=true, bIsOpenedToPlayer=true,
        CanSelect=function() return false end}), data=object({Alcohol=raw})}
    end
    lists.BP_Drink_C = {}
    for i = 1, 15 do
      lists.BP_Drink_C[i] = object({DrinkData=object({Alcohol=9})})
    end
    local snapshots = {}
    local function take(screen)
      table.insert(snapshots, build_live_state_json(cups, {screen=screen}))
    end
    take("NONE") -- pre-shuffle showcase, all three open
    cups[3].actor.bIsOpenedToPlayer = false
    take("NONE") -- some glasses may close before the others
    for _, cup in ipairs(cups) do cup.actor.bIsOpenedToPlayer = false end
    take("BEFORE_START") -- bIsKnownToPlayer remains true after the shuffle
    cups[2].actor.bIsOpenedToPlayer = true
    take("NONE") -- inspection remains visible through a period without selectable input
    game.CurrentTurn = 1
    for _, cup in ipairs(cups) do cup.actor.bIsOpenedToPlayer = true end
    take("NONE") -- new deal, before the hand screen
    cups[1].actor.CanSelect = yes
    take("NONE") -- all genuinely open with post-shuffle input available
    cups[2].hidden = true
    cups[3].actor.bIsOpenedToPlayer = false
    take("COIN_FLIP") -- a fading glass does not enter the pool
    return "[" .. table.concat(snapshots, ",") .. "]"
  `))
  for (const index of [0, 1, 2, 4]) {
    const snapshot = snapshots[index]
    assert.equal(snapshot.source, 'ue4ss-bacchus-v26')
    assert.deepEqual(snapshot.oracle, { enabled: false })
    assert.deepEqual(snapshot.state.cups, Array(3).fill({ knownValue: null }))
    assert.deepEqual(snapshot.state.remainingPool, [1, 1, 5])
  }
  assert.deepEqual(snapshots[3].state.cups.map(cup => cup.knownValue), [null, 1, null])
  assert.deepEqual(snapshots[3].state.remainingPool, [1, 5])
  assert.deepEqual(snapshots[5].state.cups.map(cup => cup.knownValue), [5, 1, 1])
  assert.deepEqual(snapshots[5].state.remainingPool, [])
  assert.deepEqual(snapshots[6].state.cups, [{ knownValue: 5 }, { knownValue: null, consumed: true }, { knownValue: null }])
  assert.deepEqual(snapshots[6].state.remainingPool, [1])
})

test('v23 uses only the current deck, or the newest three visible shelf actors', () => {
  const [subsystem, fallback] = JSON.parse(simulate(`
    local function drink(raw, name)
      return object({Alcohol=raw, GetFullName=function() return name end})
    end
    local function tarray(values)
      return {ForEach=function(_, fn)
        for i, value in ipairs(values) do fn(i, {get=function() return value end}) end
      end}
    end
    local w = object({UseMoneyCount=0})
    local function snapshot() return build_live_state_json({}, {screen="DRINK_DECK",widget=w}) end
    local deck = {drink(5, "A"), drink(1, "B"), drink(1, "C")}
    game.DrinkDeck = tarray(deck)
    lists.BP_Drink_C = {}
    for i, raw in ipairs({20,21,22,5,3,2,99,98}) do
      lists.BP_Drink_C[i] = object({DrinkData=drink(raw, "drink" .. i), bHidden=i > 6})
    end
    snapshot()
    lists.BP_Drink_C[1].DrinkData = drink(55, "stale")
    deck[1], deck[3] = deck[3], deck[1]
    snapshot()
    assert(runtime.drink_reroll_count == 0)
    deck[3] = drink(5, "D")
    deck[3].DrinkID = 90
    local subsystem = snapshot()
    game.DrinkDeck, game.CurrentTurn = nil, 1
    snapshot()
    lists.BP_Drink_C[8].DrinkData = drink(100, "hidden")
    lists.BP_Drink_C[2].DrinkData = drink(66, "older")
    return "[" .. subsystem .. "," .. snapshot() .. "]"
  `))
  assert.deepEqual(subsystem.state.remainingPool, [1, 1, 5])
  assert.equal(subsystem.choiceMeta.hasBlessingDrink, true)
  assert.deepEqual(subsystem.state.cups, Array(3).fill({ knownValue: null }))
  assert.equal(fallback.choiceMeta.hasBlessingDrink, undefined)
  assert.equal(subsystem.choiceMeta.rerolledCount, 1)
  assert.deepEqual(fallback.state.remainingPool, [2, 3, 5])
  assert.equal(fallback.choiceMeta.rerolledCount, 0)
  assert.deepEqual(fallback.state.cups, Array(3).fill({ knownValue: null }))
})

test('v23 ignores fading glasses and incomplete reroll frames on the deck screen', () => {
  const snapshot = JSON.parse(simulate(`
    local function take(glasses)
      return build_live_state_json(glasses, {screen="DRINK_DECK", widget=object({})})
    end
    lists.BP_Drink_C = {}
    for i, n in ipairs({7,2,3}) do
      lists.BP_Drink_C[i] = object({DrinkData=object({Alcohol=n})})
    end
    take({})
    lists.BP_Drink_C[2].bHidden = true
    take({})
    lists.BP_Drink_C[2].bHidden = false
    runtime.ORACLE_MODE = true
    return take({{hidden=true, actor=object({}), data=object({Alcohol=42})}})
  `))
  assert.deepEqual(snapshot.state.remainingPool, [2,3,7])
  assert.deepEqual(snapshot.state.cups, Array(3).fill({knownValue:null}))
  assert.deepEqual(snapshot.oracle.cupValues, [null,null,null])
  assert.equal(snapshot.choiceMeta.rerolledCount, 0)
})

test('v23 recovers a pre-applied deck blessing when the asset lacks an applied count', () => {
  const snapshot = JSON.parse(simulate(`
    function game:GetDrinkBlessingCount(id) return 1 end
    function game:GetBlessedAlcohol(data) return data.Alcohol end
    runtime.ORACLE_MODE = true
    local cups = {
      {actor=object({}), data=object({Alcohol=10, DefaultAlcohol=5, DrinkID=1})},
      {actor=object({}), data=object({Alcohol=99, DefaultAlcohol=60, DrinkID=2})}
    }
    return build_live_state_json(cups, {screen="BEFORE_START"})
  `))
  assert.deepEqual(snapshot.state.remainingPool, [5,60])
  assert.deepEqual(snapshot.oracle.cupValues, [5,60])
  assert.deepEqual(snapshot.state.cups.map(cup => cup.multiplier), [2,2])
  assert.deepEqual(snapshotToGameState(snapshot, {allowOracle:true})?.cups.map(cup => cup.knownValue), [10,99])
})

test('v23 exports raw Oracle draws and an effective revealed blessing exactly once', () => {
  const [hidden, revealed] = JSON.parse(simulate(`
    function game:GetDrinkBlessingCount(id) return id == 2 and 1 or 0 end
    function game:GetBlessedAlcohol(data) return ({10,2,99})[data.DrinkID] end
    local cups = {
      {actor=object({}), data=object({Alcohol=5, DefaultAlcohol=5, AppliedBlessingCount=1, DrinkID=1})},
      {actor=object({}), data=object({Alcohol=1, DefaultAlcohol=1, DrinkID=2})},
      {actor=object({}), data=object({Alcohol=99, DefaultAlcohol=30, AppliedBlessingCount=2, DrinkID=3})}
    }
    runtime.ORACLE_MODE = true
    local hidden = build_live_state_json(cups, {screen="BEFORE_START"})
    cups[1].actor.bIsOpenedToPlayer = true
    cups[3].actor.bIsOpenedToPlayer = true
    local revealed = build_live_state_json(cups, {screen="DISCARD"})
    return "[" .. hidden .. "," .. revealed .. "]"
  `))
  assert.deepEqual(hidden.state.remainingPool, [1, 5, 30])
  assert.deepEqual(hidden.oracle.cupValues, [5, 1, 30])
  assert.deepEqual(hidden.state.cups.map(cup => cup.multiplier), [2, 2, 4])
  assert.deepEqual(revealed.state.remainingPool, [1])
  assert.deepEqual(revealed.state.cups, [{ knownValue: 10 }, { knownValue: null, multiplier: 2 }, { knownValue: 99 }])
  for (const snapshot of [hidden, revealed]) {
    const state = snapshotToGameState(snapshot, { allowOracle: true })
    assert.deepEqual(state?.cups.map(cup => cup.knownValue), [10, 2, 99])
    assert.deepEqual(state?.remainingPool, [])
  }
})

test('the solver recommends INSPECT from the bridge snapshot of a risky hidden [1, 1, 5] deal', () => {
  const snapshot = JSON.parse(simulate(`
    local cups = {}
    for i, raw in ipairs({5, 1, 1}) do
      cups[i] = {actor=object({bIsKnownToPlayer=true, bIsOpenedToPlayer=false}), data=object({Alcohol=raw})}
    end
    local inspect = object({SkillItemID=1})
    progress.CurrentCoins = 50
    progress.CurrentSkillItems = {ForEach=function(_, fn) fn(1, {get=function() return inspect end}) end}
    objects.BP_Drinker_Player_C = object({DrinkerStatus=object({AlcoholCurrent=6, AlcoholMax=10})})
    objects.BP_BT0000_C = object({DrinkerStatus=object({AlcoholCurrent=9, AlcoholMax=10})})
    return build_live_state_json(cups, {screen="BEFORE_START"})
  `))
  const state = snapshotToGameState(snapshot)
  assert.ok(state)
  const result = solve(state, { mode: 'PUSH_WIN', maxDepth: 4 })
  assert.equal(result.bestAction?.type === 'PLAY_CARD' && result.bestAction.cardId, 'INSPECT')
  assert.ok(result.rankedActions[0].winProb > result.rankedActions.find(row => row.action.type === 'DRINK')!.winProb)
})

test('double drink handles wrapped items, changing readiness and a replaced second glass', () => {
  simulate(`
    local clock = 1
    os.clock = function() return clock end
    os.time = function() return math.floor(clock) end
    runtime.pace_sec, runtime.screen_entered_at = 0, 0
    objects.BP_Drinker_Player_C = object({})
    local function item(name, id)
      return object({SkillItemID=id, GetFullName=function() return name end})
    end
    for _, waitFlag in ipairs({true, false}) do
      local card = {"DOUBLE_DRINK", 2}
      local clicks = {}
      local function cup(name, position)
        local actor = object({CanSelect=yes, Select=function()
          table.insert(clicks, name)
          game.TrickCancelSkillItem = nil
        end})
        return {actor=actor, data=object({}), name=name, horizontal=position}
      end
      local first, middle, last = cup("A",0), cup("B",10), cup("C",20)
      local hand_item = item("hand", card[2])
      usable_item = function() return hand_item end
      hand_widgets = function() return {hand=object({GetAddress=function() return 7 end})} end
      local w = object({bDiscardMode=false, OnSelected_Event=function()
        game.TrickCancelSkillItem = item("wrapped", card[2])
      end})
      local before, targeting = {screen="BEFORE_START", widget=w}, {screen="NONE"}
      local cmd = {card_id=card[1], cups={}, step=1, targets={1,3}}
      runtime.pending_cmd = cmd
      play_card(cmd, {first,middle,last}, before)
      assert(cmd.stage == "SELECTING")
      if waitFlag then
        first.actor.WaitSelectForSkill = true
        first.actor.CanSelect = function() return false end
      end
      play_card(cmd, {first,middle,last}, targeting)
      clock = clock + 1
      play_card(cmd, {first,middle,last}, targeting)
      assert(cmd.step == 2 and table.concat(clicks) == "A")
      local replacement = cup("C_new", 20)
      clock = clock + 1
      play_card(cmd, {middle,replacement}, targeting)
      assert(cmd.step == 2 and table.concat(clicks) == "A", "a normal selectable glass is unsafe")
      replacement.actor.WaitSelectForSkill = true
      replacement.actor.CanSelect = function() return false end
      play_card(cmd, {middle,replacement}, targeting)
      assert(cmd.step == 3 and not runtime.pending_cmd and table.concat(clicks, ",") == "A,C_new")
    end
    return "ok"
  `)
})

test('drink rerolls distinguish replacement from reordered enumeration and recover on late attach', () => {
  const result = simulate(`
    function game:GetRerollCost(n) return n == 0 and 0 or 10 * 2^(n-1) end
    local w = object({UseMoneyCount=0})
    local function deck(generation)
      local drinks = {}
      for i, proof in ipairs({5,1,1}) do
        local id = generation .. "_" .. i
        local data = object({Alcohol=proof, GetFullName=function() return "BCS_DrinkDataAsset_" .. id end})
        drinks[i] = object({DrinkData=data, GetFullName=function() return "BP_Drink_C_" .. id end})
      end
      lists.BP_Drink_C = drinks
      return drinks
    end
    local function check(count, cost)
      local meta = {screen="DRINK_DECK", widget=w}
      local json = build_live_state_json({}, meta)
      assert(runtime.drink_reroll_count == count and meta.rerollCost == cost, json)
      return json
    end
    local drinks = deck("A")
    check(0, 0)
    drinks[1], drinks[3] = drinks[3], drinks[1]
    check(0, 0)
    deck("B")
    check(1, 10)
    progress.CurrentCoins = 989
    check(2, 20)
    progress.CurrentCoins = 969
    deck("C")
    check(3, 40)
    game.CurrentTurn = 1
    w.TextBox_UseCoin_Left_00 = object({GetText=function() return "20" end})
    check(2, 20)
    w.TextBox_UseCoin_Left_00 = nil
    return check(2, 20)
  `)
  const { choiceMeta } = JSON.parse(result)
  assert.equal(choiceMeta.rerolledCount, 2)
  assert.equal(choiceMeta.rerollCost, 20)
})

const coinFixture = `
  local now, clicks, front, mode, locked, enabled = 0, 0, false, "RANDOM", false, true
  os.clock = function() return now end
  read_file = function()
    return '{"enabled":'..tostring(enabled)..',"commandId":42,"coinFace":"'..mode..'"}'
  end
  objects.BCS_InputLockSubsystem = object({IsInputLocked=function() return locked end})
  local function name(s) return {ToString=function() return s end} end
  local function widget(address)
    return object({GetAddress=function() return address end, Button_24=object({}),
      CallFunction=function(self, fn) return fn(self) end,
      ["IsCurrentFront?"]=function() return front end})
  end
  local w = widget(10)
  local owner = object({["WB CoinFlip"]=w, GetAddress=function() return 77 end,
    GetClass=function() return {GetFName=function()
      return name("GA_SkillEffect_SelectGlass_ChangeDrinkByCoinflip_C")
    end} end})
  local listener = {Object=owner, FunctionName=name("OnNext_10400D394E25648B290DC0BE82B7438F")}
  local task = object({Ability=owner, OnNext={
    GetBindings=function() return {listener} end,
    Broadcast=function() clicks=clicks+1 end
  }})
  lists.BCS_AbilityTask_WaitNextInput = {task}
  lists.WB_CoinFlip_C = {w}
  local function poll(at)
    now = at
    poll_bridge_command({}, detect_choice_meta(game))
  end
`

test('the cooldown runs on the game clock with no delayed callbacks', () => {
  const lua = readFileSync('ue4ss-mod/PukeyStateBridge/scripts/main.lua', 'utf8')
  assert.doesNotMatch(lua, /ExecuteWithDelay|BndEvt__WB_CoinFlip_Button_24/)
  simulate(`
    local now = 5
    os.clock = function() return now end
    start_choice_cooldown()
    now = 5.999
    assert(is_choice_cooling_down())
    now = 6
    assert(not is_choice_cooling_down())
    return "ok"
  `)
})

test('coin dispatch uses only the matching ability, widget and bound OnNext listener', () => {
  simulate(coinFixture + `
    lists.BCS_AbilityTask_WaitNextInput = {}
    poll(0) -- self-resolving main-game flip
    lists.BCS_AbilityTask_WaitNextInput = {task}
    owner["WB CoinFlip"] = widget(11)
    poll(0.1)
    owner["WB CoinFlip"] = w
    listener.Object = widget(12)
    poll(0.2)
    listener.Object = owner
    listener.FunctionName = name("Dialogue")
    poll(0.3)
    assert(clicks==0)
    listener.FunctionName = name("OnNext_10400D394E25648B290DC0BE82B7438F")
    poll(0.4)
    assert(clicks==1 and runtime.LAST_EXEC_MSG:find("抛硬币：自动点击停币"))
    for _,value in pairs(runtime.coin_attempt) do assert(type(value)=="number") end
    local result = object({})
    result.GetIsEnabled = function() return false end
    lists.WB_CoinFlipResult_C = {result}
    poll(1)
    assert(clicks==1 and not runtime.coin_attempt)
    return "ok"
  `)
})

test('a stuck flip gets four attempts at least 450 ms apart and no stale widget access', () => {
  simulate(coinFixture + `
    poll(0); poll(0.449)
    assert(clicks==1)
    poll(0.45); poll(0.899)
    assert(clicks==2)
    poll(0.90); poll(1.35)
    enabled = false
    poll(1.9)
    enabled = true
    for i=2,62 do poll(i) end
    assert(clicks==4 and runtime.coin_attempt.count==4)
    w.IsValid = function() error("stale widget") end
    w = widget(11)
    lists.WB_CoinFlip_C, owner["WB CoinFlip"] = {w}, w
    poll(63)
    assert(clicks==5)
    lists.WB_CoinFlip_C = {}
    poll(64)
    assert(not runtime.coin_attempt and clicks==5)
    return "ok"
  `)
})

test('coin timing waits for the requested face and respects locks and modal removal', () => {
  simulate(coinFixture + `
    mode = "HEAVEN"
    for i=1,20 do poll(i) end
    front = nil
    poll(21)
    front, locked = true, true
    poll(22)
    locked = false
    w.Button_24.GetIsEnabled = function() return false end
    poll(23)
    assert(clicks==0)
    w.Button_24.GetIsEnabled = yes
    poll(24)
    assert(clicks==1 and runtime.LAST_EXEC_MSG:find("天堂地狱：卡时机停币"))
    game.bIsGamePhase = false
    poll(25)
    game.bIsGamePhase, mode = true, "HELL"
    poll(26)
    assert(clicks==1)
    front = false
    poll(27)
    lists.WB_GameOver_C = {object({})}
    poll(28)
    assert(clicks==2)
    return "ok"
  `)
})

test('a refreshed DRINK during the skill animation cannot select another glass or replace the aim', () => {
  simulate(coinFixture + `
    runtime.trick_coin = {face="HEAVEN", expires=os.time()+6}
    read_file = function() return '{"enabled":true,"commandId":49,"type":"DRINK","coinFace":"RANDOM"}' end
    poll_bridge_command({}, {screen="NONE"})
    assert(not runtime.pending_cmd and runtime.LAST_COMMAND_ID == "49")
    poll(0)
    assert(clicks==0)
    front=true
    poll(0.1)
    assert(clicks==1)
    return "ok"
  `)
})

test('v23 refreshes unchanged snapshots after four seconds and retries failed writes', () => {
  const snapshot = simulate(`
    local now, writes, payload = 100, 0, ""
    os.time = function() return now end
    write_file = function(path, content)
      assert(path == STATE_FILE)
      writes, payload = writes + 1, content
      return writes ~= 3
    end
    local function at(second, expected, last, force)
      now = second
      export_live_state(force)
      assert(writes == expected and runtime.last_write_time == last, tostring(writes))
    end
    at(100, 1, 100)
    at(103, 1, 100)
    at(104, 2, 104)
    at(108, 3, 104)
    at(109, 4, 109)
    at(110, 5, 110, true)
    runtime.LAST_EXEC_MSG = "changed"
    at(111, 6, 111)
    return payload
  `)
  assert.equal(JSON.parse(snapshot).source, 'ue4ss-bacchus-v26')
})
