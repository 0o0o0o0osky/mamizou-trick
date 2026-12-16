import test from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from './bridge-simulator.ts'
import { applyAction, cardThresholds, solve } from '../src/api.ts'
import type { GameState } from '../src/api.ts'

test('Bell consumes the item without a trick click and leaves ordinary selection available', () => {
  simulate(`
    assert(trick_cups.BELL_OF_CONFUSION == 0 and trick_cups.DOUBLE_DRINK == 2)
    local selected = 0
    local item = object({SkillItemID=5,GetFullName=function() return "bell" end})
    runtime.screen_entered_at, runtime.pace_sec = -10,0
    usable_item=function() return item end
    hand_widgets=function() return {bell=object({GetAddress=function() return 7 end})} end
    local w=object({bDiscardMode=false,OnSelected_Event=function() selected=selected+1 end})
    local cmd={card_id="BELL_OF_CONFUSION",targets={},step=1,cups={}}
    runtime.pending_cmd=cmd
    local cups={{name="a",actor=object({Select=function() error("no skill clicks") end})}}
    play_card(cmd,cups,{screen="BEFORE_START",widget=w})
    progress.CurrentSkillItems={ForEach=function() end}
    play_card(cmd,cups,{screen="NONE"})
    assert(selected==1 and not runtime.pending_cmd)
    assert(runtime.LAST_EXEC_MSG:find("释放酒诡"))
    return "ok"
  `)
})

test('retreat owns exactly one title prompt and refuses unrelated dialogs', () => {
  for (const scenario of ['normal','mismatch','preexisting','replaced','cancelled','swallowed']) {
    const result = simulate(`
      local scenario="${scenario}"
      objects.BCS_InputLockSubsystem=object({IsInputLocked=function() return false end})
      local now, opens, clicks, submits = 0,0,0,0
      os.clock=function() return now end
      local addr=2
      local dlg=object({
        MessageText={GetText=function() return {ToString=function() return scenario=="mismatch" and "quit" or "title" end} end},
        GetAddress=function() return addr end, IsMenuInputLocked=function() return false end,
        SubmitAnswer=function(_,yes) assert(yes) submits=submits+1 end
      })
      local btn=object({OnButtonHovered=function() end,IsBeingNavigated=yes,
        OnButtonClicked=function() clicks=clicks+1 lists.WB_Setting_Confirm_C={dlg} end})
      local menu=object({TitleButton=btn,ConfirmTitleMessage="title",ConfirmQuitMessage="quit",
        IsMenuInputLocked=function() return false end,GetAddress=function() return 1 end})
      if scenario=="preexisting" then lists.WB_GameMenu_C={menu} end
      lists.WB_GameMenu_OpenButton_C={object({})}
      StaticFindObject=function() return {K2_SetTimer=function(_,_,method)
        assert(method=="OpenGameMenu") opens=opens+1
        if scenario~="swallowed" or opens>1 then lists.WB_GameMenu_C={menu} end
      end} end
      local raw='{"enabled":true,"commandId":88,"action":{"type":"QUIT_TO_TITLE"}}'
      for i=1,9 do
        now=now+1.5
        if i==3 and scenario=="replaced" then addr=4 end
        if i==3 and scenario=="cancelled" then raw='{"enabled":false}' end
        poll_route_b_command({},{screen="BEFORE_START"},raw)
      end
      assert(not runtime.pending_cmd)
      return opens..","..clicks..","..submits
    `)
    const expected = { normal: '1,1,1', preexisting: '0,0,0', swallowed: '2,1,1' }
    assert.equal(result, expected[scenario] ?? '1,1,0', scenario)
  }
})

test('retreat waits for unlock on every attempt and never extends its deadline', () => {
  simulate(`
    local now, locked, opens = 0, true, 0
    os.clock=function() return now end
    objects.BCS_InputLockSubsystem=object({IsInputLocked=function() return locked end})
    lists.WB_GameMenu_OpenButton_C={object({})}
    StaticFindObject=function() return {K2_SetTimer=function() opens=opens+1 end} end
    local function tick(time, expected)
      now=time
      poll_route_b_command({},{screen="BEFORE_START"},'{"enabled":true,"commandId":88,"action":{"type":"QUIT_TO_TITLE"}}')
      assert(opens==expected)
    end
    tick(0,0)
    tick(2,0)
    locked=false
    tick(3,1)
    tick(4.79,1)
    locked=true
    tick(5,1)
    locked=false
    tick(6,2)
    tick(7.81,3)
    tick(9.99,3)
    assert(runtime.pending_cmd)
    tick(10,3)
    assert(not runtime.pending_cmd and runtime.LAST_EXEC_MSG:find("菜单响应超时"))
    return "ok"
  `)
})

test('a rerollable deck cancels a stale retreat even while waiting for unlock', () => {
  simulate(`
    local locked=true
    objects.BCS_InputLockSubsystem=object({IsInputLocked=function() return locked end})
    lists.WB_GameMenu_OpenButton_C={object({})}
    local raw='{"enabled":true,"commandId":88,"action":{"type":"QUIT_TO_TITLE"}}'
    poll_route_b_command({},{screen="BEFORE_START"},raw)
    assert(runtime.pending_cmd)
    locked=false
    poll_route_b_command({},{screen="DRINK_DECK",canReroll=true,rerollCost=0},raw)
    assert(not runtime.pending_cmd and runtime.LAST_EXEC_MSG:find("选择阶段已变更"))
    return "ok"
  `)
})

test('live overflow selections are rescored after each discarded copy', () => {
  const result = simulate(`
    local items, discarded = {}, {}
    for i,id in ipairs({"INSPECT","DOUBLE_DRINK","BELL_OF_CONFUSION","DEVIL_BLESSING",
      "DEVIL_BLESSING","DEVIL_BLESSING","DEVIL_BLESSING","COOL_OFF","RESET_SHOT"}) do
      items[i]={id=id,rank=1,item=object({id=id,GetFullName=function() return tostring(i) end})}
    end
    collect_live_hand=function(_,out) for i,item in ipairs(items) do out[i]=item end end
    hand_widgets=function() return {} end
    local selection=object({
      GetRequiredCount=function() return 4 end,GetSelectedCount=function() return #discarded end,
      IsSelected=function() return false end,CanConfirm=yes,
      Toggle=function(_,item) table.insert(discarded,item.id) end
    })
    runtime.screen_entered_at,runtime.pace_sec=-10,0
    discard_overflow(object({bDiscardMode=true,DiscardSelection=selection,RefreshDiscardVisuals=function() end}),"PUSH_WIN")
    return table.concat(discarded,",")
  `)
  assert.equal(result, 'COOL_OFF,RESET_SHOT,DEVIL_BLESSING,DEVIL_BLESSING')
})

test('exact and bounded search scout before stacking, then force an overkill', () => {
  const start: GameState = {
    player:{ drunkenness:37, maxDrunkenness:44 }, goddess:{ drunkenness:0, maxDrunkenness:78 },
    coins:999, candles:1, round:9, turn:'PLAYER',
    hand:[{id:'INSPECT',level:4},{id:'DEVIL_BLESSING',level:3},{id:'DEVIL_BLESSING',level:3},{id:'DOUBLE_DRINK'}],
    cups:[null,null,null].map(knownValue => ({ knownValue })), remainingPool:[1,2,8], modifiers:[cardThresholds],
  }
  const exact = solve(start)
  assert.ok(exact.rankedActions.every(x => !x.sampled))
  const uncached = solve({ ...start, modifiers:[cardThresholds, { id:'external' }] }, { maxNodesPerAction:50000 })
  for (const row of exact.rankedActions) {
    const other = uncached.rankedActions.find(x => JSON.stringify(x.action) === JSON.stringify(row.action))!
    assert.ok(!other.sampled && Math.abs(row.expectedValue - other.expectedValue) < 1e-10)
  }
  for (const options of [{}, { maxBranches:1, rollouts:64 }]) {
    let s = start
    for (const id of ['INSPECT','DEVIL_BLESSING','DEVIL_BLESSING','DOUBLE_DRINK']) {
      const a = solve(s,options).bestAction
      assert.ok(a?.type==='PLAY_CARD' && a.cardId===id)
      s = applyAction(s,a,{0:8,1:1,2:2},()=>0)
    }
    assert.equal(s.terminal,'PLAYER_WIN_OVERDRUNK')
    assert.equal(s.player.drunkenness,40)
    assert.equal(s.goddess.drunkenness,99)
  }
})
