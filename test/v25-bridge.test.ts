import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { start } from './astra-server.ts'
import { solveRequest } from '../web/astra/server/solver.ts'
import { simulate } from './bridge-simulator.ts'

test('only an enabled command can opt in to outside actions', async t => {
  const { saved, post } = await start(t)
  for (const [enabled, mode, target, expected] of [
    [true, 'all_endings', 4, 4], [true, 'growth', 4, undefined],
    [true, 'unknown', 4, undefined], [false, 'all_endings', 4, undefined],
    [true, 'all_endings', 12, undefined], [true, 'all_endings', 4.5, undefined],
  ] as const) {
    await post('command', { enabled, outOfMatchMode: mode, targetEnding: target })
    const cmd = JSON.parse(readFileSync(join(saved, 'PukeyBridge', 'command.json'), 'utf8'))
    assert.equal(cmd.outOfMatchMode, !enabled || mode === 'unknown' ? 'off' : mode)
    assert.equal(cmd.targetEnding, expected)
  }
})

test('off, stale, disabled and retreat mailboxes never start navigation', () => {
  simulate(`
    runtime.startup_command="11"
    assert(not outside_settings('{"commandId":11,"enabled":true,"outOfMatchMode":"growth"}'))
    assert(not outside_settings('{"commandId":12,"enabled":true,"outOfMatchMode":"off"}'))
    assert(not outside_settings('{"commandId":12,"enabled":false,"outOfMatchMode":"growth"}'))
    assert(not outside_settings('{"commandId":12,"enabled":true,"outOfMatchMode":"growth","type":"QUIT_TO_TITLE"}'))
    local mode,id=outside_settings('{"commandId":12,"enabled":true,"outOfMatchMode":"growth","targetEnding":4}')
    assert(mode=="growth" and not id)
    return "ok"
  `)
})

test('all three curses require explicit target 4 and normal offers use the effective price', () => {
  simulate(`
    for i=1,3 do
      local ice="SOULS_UNIQUE_ICE0"..i
      assert(not soul_priority(ice,"growth",4))
      assert(not soul_priority(ice,"all_endings",3))
      assert(not soul_priority(ice,"all_endings"))
      assert(soul_priority(ice,"all_endings",4))
    end
    local h=object({CanAcquireSoul=yes,GetEffectiveRequiredCoin=function() return 50 end})
    local cash=49
    progress.GetCoin=function() return cash end
    local o=object({SoulID="SOULS_UNIQUE_GREED02",bIsEnabled=true})
    assert(not offer_rank(h,progress,o,{}))
    cash=50
    local rank,cost=offer_rank(h,progress,o,{})
    assert(rank>soul_priority("SOULS_UNIQUE_LUST01") and cost==50)
    assert(not soul_priority("SOULS_UNIQUE_UNKNOWN"))
    return "ok"
  `)
})

test('Chobi branches check door eligibility, fragments and final choices', () => {
  simulate(`
    local labels={"想继续","想开门","想封闭地狱","继续探索"}
    assert(story_index(labels,3,0)==2 and story_index(labels,3,3)==1)
    assert(story_index(labels,4,2)==1 and story_index(labels,4,3)==2)
    assert(story_index(labels,8,0)==3 and story_index(labels,9,0,false)==1)
    assert(story_index(labels,10,0,true)==3)
    assert(story_index({"准备好了","还没","进入房间"},7,0)==3)
    assert(story_index({"吞下现实的痛苦","畏惧现实的痛苦"},8,0)==2)
    assert(story_index({"封闭地狱","继续干杯"},10,0)==2)
    assert(story_index({"封闭地狱","继续干杯"},9,0)==1)
    return "ok"
  `)
})

test('navigation rounds the east side of the bar and avoids a cross-wall vector', () => {
  simulate(`
    local endPoint={X=-223,Y=-299,Z=117}
    assert(search_waypoint({X=0,Y=0,Z=96},endPoint,2).X>390)
    assert(search_waypoint({X=420,Y=0,Z=96},endPoint,2).Y < -270)
    assert(search_waypoint({X=440,Y=-301,Z=96},endPoint,2)==endPoint)
    local book={X=305,Y=-112,Z=179}
    assert(search_waypoint({X=424,Y=-268,Z=96},book,5).Y==0)
    local stool={X=7,Y=-150,Z=153}
    local clear=search_waypoint({X=454,Y=-79,Z=96},{X=-20,Y=60,Z=165},13)
    assert(clear.X==450 and clear.Y==35 and clear.Z==165)
    assert(search_waypoint({X=448,Y=-17,Z=96},stool,13).X==55)
    assert(search_waypoint({X=118,Y=30,Z=96},stool,13)==stool)
    return "ok"
  `)
})

test('progress reads native returned parameter arrays without leaking objects', () => {
  const p = JSON.parse(simulate(`
    function FName(s) return s end
    local one=function() return 1 end
    progress.GetPlayerLevel,progress.GetCurrentGameLevel,progress.GetTotalXP=one,one,one
    progress.HasAcquiredRabbitMemo,progress.GetAchievedEndingCount=yes,one
    progress.HasReadTip=function(_,id) return id=="Memo030" end
    progress.IsChallengeUnlocked,progress.GetCurrentLevelWinCount,progress.GetLP,progress.HasAcquiredTip=yes,one,one,yes
    progress.GetAchievedEndingIDs=function() return params({3}) end
    objects.BCS_SoulSubsystem=object({IsSoulAcquired=yes,GetOwnedKeyItems=function()
      return params({object({KeyItemID="KEY_GOLD"})})
    end})
    return outside_json(progress,false)
  `))
  assert.deepEqual(p.achievedEndings, [3])
  assert.deepEqual(p.ownedKeys, ['KEY_GOLD'])
  assert.equal(p.iceCount, 3)
  assert.equal(p.challengeUnlocked, true)
  assert.equal(p.rabbitMemo, true)
  assert.ok(p.acquiredMemos.includes('Memo030'))
  assert.deepEqual(p.readMemos, ['Memo030'])
  assert.equal(p.phase, 'POST_MATCH')
})

test('an expired pulse, nested target and another offer cannot authorize a purchase', () => {
  simulate(`
    local raw='{"commandId":17,"enabled":true,"outOfMatchMode":"all_endings",'
    assert(not outside_settings(raw..'"timestamp":1}'))
    local mode,id=outside_settings(raw..'"action":{"targetEnding":4}}')
    assert(mode=="all_endings" and id==nil)
    local w=object({GetAddress=function() return 22 end})
    local spot=object({InteractPointID=8,["WB Choise"]=w})
    local s=object({CurrentInteractingObject=spot})
    local offer=object({SoulID="SOULS_UNIQUE_GREED02",bIsEnabled=true})
    local h=object({GetAssignedSoul=function() return offer end,CanAcquireSoul=yes,
      GetEffectiveRequiredCoin=function() return 10 end,GetFreeChangeCount=function() return 0 end})
    progress.GetCoin=function() return 15 end
    local choice
    bound_choice=function(owner,widget,method) assert(owner==spot and widget==w) choice=method return true end
    local nav={lastSpot=8,mode="growth",offer=offer.SoulID}
    accept_offer(w,s,h,progress,nav)
    assert(choice=="OnAccept")
    offer.SoulID="SOULS_UNIQUE_DAREKA01"
    accept_offer(w,s,h,progress,nav)
    assert(choice=="OnReject")
    nav.offer=offer.SoulID
    progress.GetCoin=function() return 9 end
    accept_offer(w,s,h,progress,nav)
    assert(choice=="OnReject")
    return "ok"
  `)
})

test('walking checks possession, input and modal visibility on each frame and interacts only on focus', () => {
  simulate(`
    local moves,turns,interactions=0,0,0
    local function no() return false end
    local p=object({GetAddress=function() return 10 end,K2_GetActorLocation=function() return {X=0,Y=0,Z=96} end,
      AddMovementInput=function() moves=moves+1 end})
    p.Controller=object({Pawn=p,IsMoveInputIgnored=no,IsLookInputIgnored=no,
      PlayerCameraManager={GetCameraLocation=function() return {Z=186} end},
      SetControlRotation=function() turns=turns+1 end})
    local dest=object({CanAcceptInteractInput=yes,K2_GetActorLocation=function() return {X=7,Y=-150,Z=153} end})
    objects.BCS_InputLockSubsystem=object({IsInputLocked=no})
    objects.BP_Player_Search_C=p
    objects.BCS_SearchModeSubsystem=object({IsCanSearch=yes,FindInteractObject=function() return dest end})
    progress.IsLoading,progress.IsSaving=no,no
    game.bIsGamePhase=false
    is_pause_or_setting_open=no
    search_input=function(id) assert(id=="IA_Interact") interactions=interactions+1 return true end
    local nav={pawn=10,goal="Stool",steer=true,id=13,done={},sample=os.clock(),nudge=0}
    search_frame(nav) search_frame(nav)
    assert(moves==2 and turns==2 and interactions==0)
    lists.WB_ItemGet_C={object({})}
    search_frame(nav)
    assert(moves==2 and not nav.steer)
    lists.WB_ItemGet_C=nil
    objects.BCS_InputLockSubsystem.IsInputLocked=yes
    nav.steer=true
    search_frame(nav)
    assert(moves==2 and not nav.steer)
    objects.BCS_InputLockSubsystem.IsInputLocked=no
    nav.steer=true
    dest.bIsFocused=true
    search_frame(nav) search_frame(nav)
    assert(moves==2 and interactions==1 and nav.done[13])
    return "ok"
  `)
})

test('ending objectives choose a legal skill from the hand and keep its targets', () => {
  const state = { turn: 'PLAYER', player: { drunkenness: 12, maxDrunkenness: 39 },
    goddess: { drunkenness: 16, maxDrunkenness: 78 }, coins: 200, candles: 3,
    hand: [{ id: 'VOMIT_KISS', level: 1 }, { id: 'COOL_OFF', level: 2 }],
    cups: [{ knownValue: 1 }, { knownValue: 5 }], remainingPool: [] } as const
  for (const targetEnding of [6, 9, 10]) {
    const { result } = solveRequest({ state, choiceMeta: { screen: 'BEFORE_START' },
      targetEnding, options: { maxDepth: 2, rollouts: 20 } })
    assert.deepEqual(result.bestAction, { type: 'PLAY_CARD', cardId: targetEnding === 6 ? 'COOL_OFF' : 'VOMIT_KISS',
      handIndex: targetEnding === 6 ? 1 : 0, targets: [] })
    assert.equal(result.rankedActions[0].action, result.bestAction)
  }
})

test('victory can leave one stale glass, but a selectable glass still owns input', () => {
  simulate(`
    objects.BP_BT0000_C=object({DrinkerStatus=object({AlcoholCurrent=86,AlcoholMax=78})})
    local can=true
    glass_can_select=function() return can end
    assert(not match_finished(game,{{actor=object({})}}))
    can=false
    assert(match_finished(game,{{actor=object({})}}))
    objects.BP_BT0000_C.DrinkerStatus.AlcoholCurrent=78
    assert(not match_finished(game,{}))
    return "ok"
  `)
})

test('shared choices are pressed only when the listener and intended owner agree', () => {
  simulate(`
    local owner=object({GetAddress=function() return 12 end})
    local nobody={GetBindings=function() return {} end}
    local left={GetBindings=function() return {{Object=owner,FunctionName={ToString=function() return "OnReject" end}}} end}
    local w=object({NavButtonLeft=object({}),NavButtonRight=object({}),OnPressedLeftFast=left,
      OnPressedLeft=nobody,OnPressedRight=nobody,OnPressedRightFast=nobody})
    local action
    defer_ui=function(_,fn) action=fn return true end
    assert(not bound_choice(owner,w,"OnAccept") and not action)
    assert(not bound_choice(object({GetAddress=function() return 14 end}),w,"OnReject"))
    assert(bound_choice(owner,w,"OnReject") and action:find("NavButtonLeft"))
    return "ok"
  `)
})

test('skip only the first match intro with its own active confirmation dialog', () => {
  simulate(`
    local function named(s) return {GetFName=function() return {ToString=function() return s end} end} end
    local answered=0
    local w=object({GetAddress=function() return 42 end,IsMenuInputLocked=function() return false end,
      YesButton=object({}),MessageText={GetText=function() return {ToString=function() return "skip" end} end},
      SubmitAnswer=function(_,yes) assert(yes) answered=answered+1 end})
    local asset=object(named("CS_EVENT_000_00"))
    local cmd=object({ActiveDialog=w,Message="skip",GetClass=function() return named("BCS_ChobiCommand_WaitConfirm") end})
    lists.CBS_ScriptInstance={object({CurrentCommand=cmd,SourceAsset={Get=function() return asset end}})}
    intro_confirm(w,yes)
    asset=object(named("CS_Another"))
    intro_confirm(w,yes)
    assert(answered==1)
    return "ok"
  `)
})

test('only the active first-win script can end an equal-capacity board', () => {
  simulate(`
    local source=object({GetFName=function() return {ToString=function() return 'CS_EVENT_010_00' end} end})
    local inst=object({SourceAsset={Get=function() return source end}})
    lists.CBS_ScriptInstance={inst}
    assert(not match_finished(game,{}))
    inst.CurrentCommand=object({})
    assert(match_finished(game,{}))
    assert(not match_finished(game,{{actor=object({})}}))
    return "ok"
  `)
})

test('a tip is opened by its entry button only after it has been acquired', () => {
  simulate(`
    local locked=object({IsAcquired=function() return false end})
    local fresh=object({IsAcquired=yes,IsNew=yes,GetTipID=function() return {ToString=function() return "Memo070" end} end})
    local list=object({GetAddress=function() return 27 end,IsMenuInputLocked=function() return false end,
      EntryButtons={ForEach=function(_,cb) for i,v in ipairs(params({locked,fresh})) do cb(i,v) end end}})
    local events={}
    defer_ui=function(entry,event) assert(entry==fresh) table.insert(events,event) return true end
    tips_action(list,yes)
    assert(table.concat(events,",")=="OnButtonHovered,OnButtonPressed,OnButtonReleased,OnButtonClicked")
    return "ok"
  `)
})

test('a visited mirror offers keys and affordable guarded purchases while respecting the curse gate', () => {
  simulate(`
    local no=function() return false end
    local address=function() return 99 end
    local loc=function() return {X=0,Y=0,Z=96} end
    local pawn=object({GetAddress=address,K2_GetActorLocation=loc})
    pawn.Controller=object({Pawn=pawn,IsMoveInputIgnored=no,IsLookInputIgnored=no})
    objects.BP_Player_Search_C=pawn
    objects.BCS_InputLockSubsystem=object({IsInputLocked=no})
    local mirror=object({bIsInteracted=true,InteractPointID=6,K2_GetActorLocation=loc})
    local s=object({IsCanSearch=yes,CurrentCanSearchCount=1,GetActiveRabbitSpot=function() return 0 end,
      InteractObjects={ForEach=function(_,cb) cb(1,params({mirror})[1]) end},
      FindInteractObject=function() return mirror end})
    local soul=object({SoulID="SOULS_SPECIAL_GOLD01",bIsEnabled=true})
    local h=object({GetAssignedSoul=function() return soul end,CanAcquireSoul=yes,
      GetEffectiveRequiredCoin=function() return 0 end})
    progress.GetCoin=function() return 0 end
    local nav={mode="growth"}
    search_poll(s,h,progress,nav)
    assert(nav.goal=="WallMirror" and nav.steer and nav.offer==soul.SoulID)
    runtime.guard_inputs=true
    progress.IsEndingAchieved=no
    progress.GetCoin=function() return 10 end
    h.GetEffectiveRequiredCoin=function() return 10 end
    local function check(id,mode,target,expected)
        soul.SoulID=id
        local route={mode=mode,target=target}
        search_poll(s,h,progress,route)
        if expected then
            assert(route.goal=="WallMirror" and route.offer==id and route.steer)
        else
            assert(route.goal=="Stool" and not route.offer)
        end
    end
    check("SOULS_UNIQUE_WRATH01","growth",nil,true)
    check("SOULS_COMMON_BLESSED01","growth",nil,true)
    check("SOULS_UNIQUE_ICE01","growth",4,false)
    check("SOULS_UNIQUE_ICE01","all_endings",3,false)
    check("SOULS_UNIQUE_ICE01","all_endings",4,true)
    return "ok"
  `)
})

test('the transient final choice uses drink IDs, independent of actor order or asset path', () => {
  simulate(`
    local function cup(id)
      return {data=object({DrinkID=id}),actor=object({CanSelect=yes,GetAddress=function() return id end})}
    end
    local glasses={cup(40),cup(30)}
    lists.BCS_ChobiCommand_WaitSelectGlass={object({SelectionSubsystem=object({IsSelectionEnabled=yes}),
      CandidateGlasses={glasses[1].actor,glasses[2].actor}})}
    local index
    select_glass=function(_,i) index=i end
    assert(ending_glass(glasses,10,yes) and index==1)
    assert(ending_glass(glasses,9,yes) and index==2)
    assert(not ending_glass({cup(30),cup(5)},10,yes))
    return "ok"
  `)
})
