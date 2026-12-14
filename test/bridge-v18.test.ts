import test from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from './bridge-simulator.ts'

test('v21 tracks manual and automated deck changes before quoting the next click', () => {
  const result = simulate(`
    local coin = object({})
    local box = object({GetText=function() return {ToString=function() return "cost 99" end} end})
    local w = object({UseMoneyCount=0, UseMoney=false, Hand_money_coin=coin,
      TextBox_UseCoin_Left_01=box, GetAddress=function() return 42 end, ChobiChoiceLeft=yes})
    lists.WB_Choise_C = {w}
    coin.IsVisible = function() return false end
    function game:GetRerollCost(n) return ({0,10,20,40})[n+1] end
    local function snapshot(pool, count, cost)
      lists.BP_Drink_C = {}
      for _, v in ipairs(pool) do
        table.insert(lists.BP_Drink_C, object({DrinkData=object({Alcohol=v})}))
      end
      local meta = detect_choice_meta(game)
      local json = build_live_state_json({}, meta)
      assert(runtime.drink_reroll_count == count, json)
      assert(meta.rerollCost == cost, json)
      return json, meta
    end
    local _, meta = snapshot({1,2,3}, 0, 0)
    read_file = function() return '{"enabled":true,"commandId":1,"paceMs":0,"type":"REROLL_DRINKS"}' end
    poll_route_b_command({}, meta)
    assert(runtime.drink_reroll_count == 1)
    snapshot({1,2,3}, 1, 10)
    coin.IsVisible = yes
    box.GetText = function() return {ToString=function() return "cost 15" end} end
    snapshot({2,3,4}, 2, 20)
    os.clock = function() return runtime.choice_cooldown_until end
    snapshot({4,3,2}, 2, 20)
    update_choice({screen="NONE"}, game, 1, 1, true, {}, {})
    box.GetText = function() return "0" end
    snapshot({2,3,5}, 3, 40)
    box.IsVisible = function() return false end
    w.TextBox_UseCoin_Left_00 = object({GetText=function() return "25" end})
    snapshot({2,3,5}, 3, 40)
    game.GetRerollCost, w.TextBox_UseCoin_Left_00 = nil, nil
    local json = snapshot({2,3,6}, 4, 80)
    game.CurrentTurn = 1
    snapshot({2,3,6}, 0, 0)
    game.GetCoinChangeFamRuleCost = function(_, n) return 120 + n * 40 end
    runtime.fam_reroll_count = 1
    assert(read_choice_left_cost(w, game, true) == 160)
    return json
  `)
  const snapshot = JSON.parse(result)
  assert.equal(snapshot.source, 'ue4ss-bacchus-v26')
  assert.deepEqual(snapshot.choiceMeta, { screen: 'DRINK_DECK', rerolledCount: 4, rerollCost: 80, canReroll: true })
})

test('v21 maps shuffled actors by camera or player-to-bartender geometry without revealing proof', () => {
  const result = simulate(`
    local function actor(x,y,name,proof)
      return object({K2_GetActorLocation=function() return {X=x,Y=y,Z=0} end,
        GetFullName=function() return name end, DrinkData=object({Alcohol=proof})})
    end
    lists.BCS_Glass = {actor(-4,8,"right",1), actor(7,-2,"left",6), actor(0,1,"mid",9)}
    local camera = {GetCameraRotation=function() return {Yaw=0} end}
    objects.PlayerController = {PlayerCameraManager=camera}
    local function check()
      local probe = {}
      local g = get_live_glasses(probe)
      assert(g[1].name=="left" and g[2].name=="mid" and g[3].name=="right")
      assert(table.concat(probe):find("X=7 Y=-2 horizontal=", 1, true))
      return g
    end
    check()
    camera.GetCameraRotation = function() return {Yaw=180} end
    assert(get_live_glasses()[1].name == "right")
    camera.GetCameraRotation = nil
    camera.GetActorRightVector = function() return {X=-1,Y=0} end
    check()
    objects.PlayerController = nil
    objects.BP_Drinker_Player_C = actor(0,0)
    objects.BP_BT0000_C = actor(0,10)
    local glasses = check()
    objects.BP_BT0000_C = actor(10,0)
    check()
    return build_live_state_json(glasses, {screen="NONE"})
  `)
  const snapshot = JSON.parse(result)
  assert.deepEqual(snapshot.oracle, { enabled: false })
  assert.deepEqual(snapshot.state.cups, Array(3).fill({ knownValue: null }))
})

test('v21 leaves level-up alone and blocks dispatch across post-match transitions', () => {
  simulate(`
    local calls = 0
    local dlg = object({ReturnToParent=function() calls=calls+1 end})
    dlg.GetIsEnabled = function() return false end
    lists.WB_LevelUpOk_C = {dlg}
    assert(not dismiss_blocking_dialogs() and calls == 0)
    lists.WB_LevelUpOk_C = {}
    lists.WB_SoulTrickHelpDialog_C = {dlg}
    read_file = function() calls=calls+1; return '{"enabled":true}' end
    local function blocked()
      runtime.pending_cmd = {type="DRINK"}
      poll_route_b_command({}, {screen="NONE"})
      assert(not runtime.pending_cmd and calls==0)
    end
    game.bIsGamePhase = false
    blocked()
    game.bIsGamePhase = true
    for _,name in ipairs({"WB_GameOver_C","WB_GameOver_StatusUp_C","WB_LevelUpOk_C"}) do
      lists[name] = {dlg}
      blocked()
      lists[name] = {}
    end
    assert(dismiss_blocking_dialogs() and calls==1)
    return "ok"
  `)
})

test('v21 ends stale hover before drinking and before a second trick selection', () => {
  simulate(`
    local events = ""
    objects.BP_Drinker_Player_C = object({})
    local function cup(i)
      local g = object({IsFocused=true, CanSelect=yes, GetAddress=function() return i end,
        IsSelectedByDrinker=function() return false end,
        ReceiveActorEndCursorOver=function() events=events.."end"..i end,
        Deselect=function() events=events.."cancel" end,
        Select=function() events=events.."select"..i end})
      return {actor=g, name="cup"..i, data=object({})}
    end
    local cups = {cup(1), cup(2), cup(3)}
    cups[2].actor.IsFocused, cups[2].actor.bIsFocusing = false, true
    select_glass(cups,3)
    assert(events=="end1end2select3", events)
    runtime.pace_sec = 0
    game.TrickCancelSkillItem = object({GetFullName=function() return "skill" end})
    for _,selected in ipairs({true, false}) do
      events = ""
      cups[1].actor.IsSelected = selected
      cups[1].actor.IsSelectedByDrinker = function() return not selected end
      play_card({card_id="DOUBLE_DRINK", stage="TARGETING", started=os.time(), step=2,
        instance="skill", last_step_clock=-5, cups={"cup1","cup3"}, targets={1,3},
        status="test"}, cups, {screen="NONE"})
      assert(events=="end2select3",events)
    end
    return "ok"
  `)
})
