-- Poll once per bridge sample. Retain only primitives between frames.
return function(_ENV)
local function valid(o) return o and o:IsValid() end
local function ready(o) return valid(o) and o:IsVisible() and o:GetIsEnabled() end
local function first(n) local o=FindFirstOf(n) if valid(o) then return o end end
local function visible(n) return visible_widget(n,true) end
local function address(w) return tostring(w:GetAddress()) end
local nav, current, since, sent, nextAt = {}, nil, 0, false, 0

function outside_settings(raw)
    if not raw or not raw:find("}%s*$") or not raw:find('"enabled"%s*:%s*true')
        or raw:find('"QUIT_TO_TITLE"') then return end
    local id = raw:match('"commandId"%s*:%s*(%d+)')
    if not id or id == runtime.startup_command then return end
    -- Action data must never be able to opt in to a cursed route.
    raw=raw:match('^(.-)"action"%s*:') or raw
    local issued=tonumber(raw:match('"timestamp"%s*:%s*(%d+)'))
    if issued and math.abs(os.time()-issued)>20 then return end
    local mode = raw:match('"outOfMatchMode"%s*:%s*"([a-z_]+)"')
    if mode == "growth" then return mode end
    if mode ~= "all_endings" then return end
    local ending = tonumber(raw:match('"targetEnding"%s*:%s*(%d+)%s*[,}]'))
    return mode, ending and ending >= 1 and ending <= 11 and ending or nil
end

-- Avoid removing a Slate widget while its tree is being traversed.
function defer_ui(w, fn, delay)
    local system = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
    if not valid(system) or not valid(w) then return false end
    local event=w[fn]
    if not event or not event.IsValid or not event:IsValid() then return false end
    system:K2_SetTimer(w,fn,delay or 0.001,false,false,0,0)
    return true
end

function search_input(action)
    local sub=first("EnhancedInputLocalPlayerSubsystem")
    local input=StaticFindObject("/Game/Bacchus/Gameplay/Input/"..action.."."..action)
    if not sub or not valid(input) then return false end
    sub:InjectInputVectorForAction(input,{X=1,Y=0,Z=0},{},{})
    return true
end

local pace=1.8
function outside_delay(seconds)
    return math.min(seconds,math.max(0.18,seconds*pace/1.8))
end

local function stable(key, delay, interval)
    local now=os.clock()
    if key~=current then current,since,sent=key,now,false end
    if now-since<outside_delay(delay) or (sent and not interval) or now<nextAt then return false end
    sent,nextAt=true,now+outside_delay(interval or 0.35)
    return true
end

local lastStep
function observe_scene(mgs,glasses,raw)
    runtime.waiting_glass, runtime.glass_request = nil, nil
    if not valid(mgs) or outside_settings(raw) ~= "all_endings" then return end
    local parts={tostring(mgs.CurrentPhase),tostring(#glasses)}
    runtime.waiting_glass=false
    runtime.staff_roll=false
    runtime.room_choice=false
    for _,inst in ipairs(FindAllOf("CBS_ScriptInstance") or {}) do
        local cmd=valid(inst) and inst.CurrentCommand
        if valid(cmd) then
            local command=cmd:GetClass():GetFName():ToString()
            if command=="BCS_ChobiCommand_PlayStaffRoll" then runtime.staff_roll=true end
            local asset=inst.SourceAsset:Get()
            if valid(asset) then
                local id=asset:GetFName():ToString()
                if id=="CS_Search_FamRoomDoor" then runtime.room_choice=true end
                if id=="CS_Battle_Trick_Wait_Select" then runtime.waiting_hand=true end
                if id=="CS_Battle_Glass_Wait_Select" then
                    runtime.waiting_glass=true
                    if cmd:GetClass():GetFName():ToString()=="BCS_ChobiCommand_WaitSelectGlass" then
                        runtime.glass_request=cmd:GetAddress()
                    end
                end
                if id=="CS_Battle_Cheers" or id=="CS_Battle_Bottle_Wait_Select" then
                    runtime.waiting_hand,runtime.pair_until=false,nil
                end
                table.insert(parts,id.."/"..command)
            else table.insert(parts,command) end
        end
    end
    local step=table.concat(parts," ")
    if step~=lastStep then log_msg("Scene "..step) lastStep=step end
end

-- RequestStart starts the warning sequence. The level listens for its finish.
function boot_poll()
    if not IsInGameThread() then return end
    local w=visible("WB_Boot_C")
    if not w then return end
    if ready(w) and #w.OnFinishFadeOut:GetBindings()>0 and stable("boot"..address(w),4) then
        w.OnFinishFadeOut:Broadcast()
        set_last_exec("Boot OnFinishFadeOut")
    end
    return true
end

local function title(w,prog,target)
    if not ready(w) or w:IsMenuInputLocked() then return end
    local challenge=prog:IsChallengeUnlocked() and (target==11 or (prog.IsInChallengeMode and prog:IsInChallengeMode()))
    local button=challenge and "Button_Challenge" or "Button_Continue"
    local ix=challenge and 4 or 6
    if not challenge then
        local saved=prog:DoesSaveDataExist()
        if saved==false and target then
            button,ix="Button_NewGame",5
        elseif saved~=true then
            return
        end
    end
    if ready(w[button]) and stable("title"..address(w)..button,1.5) then
        local fn="BndEvt__WB_Title_"..button.."_K2Node_ComponentBoundEvent_"..ix.."_OnPressedEvent__DelegateSignature"
        if defer_ui(w,fn) then set_last_exec("标题 · "..button) end
    end
end

local function choose(w,target,soul,prog)
    if not ready(w) or w:IsMenuInputLocked() then return end
    local labels={}
    w.ChoiceButtons:ForEach(function(i,e) labels[i]=safe_text(e:get(),"ComponentText") end)
    if #labels==0 or labels[1]=="" then return end
    local function enabled(i)
        local button=w.ChoiceButtons[i]
        return ready(button) and ready(button.NavButton)
    end
    local ix=challenge_choice(labels,prog,soul,enabled)
    if ix==nil then
        local ice=0
        for i=1,3 do if soul:IsSoulAcquired(FName("SOULS_UNIQUE_ICE0"..i)) then ice=ice+1 end end
        ix=story_index(labels,target,ice,soul:HasKeyItem(FName("KEY_GODDESS_FRAGMENT")))
        -- Some localizations use the same caption for answers one and three.
        if runtime.room_choice and #labels==3 and visit_room(target,ice) then ix=3 end
    end
    if not ix then return end
    local b=w.ChoiceButtons[ix]
    if enabled(ix) and stable("story"..address(w)..table.concat(labels),0.45) then
        log_msg("Choices "..table.concat(labels," / "))
        defer_ui(b,"OnButtonHovered")
        defer_ui(b,"OnButtonPressed",0.08)
        defer_ui(b,"OnButtonReleased",0.18)
        if defer_ui(b,"OnButtonClicked",0.23) then set_last_exec("剧情 · "..labels[ix]) end
    end
end

local results={"WB_SoulResult_C","WB_SoulTrickResult_C","WB_ItemGet_C","WB_TutorialDialog_C","WB_SoulTrickHelpDialog_C"}
local function modal(prog,soul,search,target)
    if runtime.guard_inputs and (runtime.staff_roll or visible("BCS_StaffRollWidget")) then
        skip_staff_roll(stable)
        return true
    end
    local prompt=visible("WB_Setting_Confirm_C")
    if prompt then intro_confirm(prompt,stable) return true end
    for _,n in ipairs(results) do
        local w=visible(n)
        if w then
            if ready(w) and stable(n..address(w),0.52) and defer_ui(w,"Confirm") then
                set_last_exec("确认 · "..n)
            end
            return true
        end
    end
    local ok=visible("WB_LevelUpOk_C")
    if ok then
        if ready(ok) and ready(ok.OkButton) and stable("level"..address(ok),0.55) then
            if defer_ui(ok,"Confirm") then set_last_exec("确认升级") end
        end
        return true
    end
    -- The stool remains the search interaction owner during an ending.
    -- Its shared choice widget now belongs to the growth screen.
    local growth=visible("WB_GameOver_C") or visible("BCS_GrowthScreenWidget")
    if growth then
        growth_action(growth,stable)
        return true
    end
    local reward=visible("WB_RewardAcceptDialogue_C")
    local owner=search and search.CurrentInteractingObject
    local choice=visible("WB_Choise_C")
    if reward or (choice and valid(owner) and owner:GetClass():GetFName():ToString()=="BP_InteractObjectReward_C") then
        if ready(choice) and valid(owner) and stable("reward"..address(choice),0.55) then
            accept_offer(choice,search,soul,prog,nav)
        end
        return true
    end
    local help=visible("WB_TipsList_C")
    if help then
        tips_action(help,stable)
        return true
    end
    local list=visible("WB_ChoiseSimple_C") or visible("BCS_ChoiceListWidget")
    if list then choose(list,target,soul,prog) return true end
    local w=visible("WB_Title_C")
    if w then title(w,prog,target) return true end
    local ending=visible("WB_Ending_C") or visible("WB_Credits_C")
    if ending then
        if stable("end"..address(ending),2.2,1.2) then search_input("IA_Common_Next") end
        return true
    end
end

-- The last unselectable glass can survive the transition into CS_EVENT_110.
-- Only accept a real bust after control of the board has been released.
function match_finished(mgs,glasses)
    if not mgs or not mgs:IsValid() then return false end
    if final_pair(glasses) then return true end
    local inactive=true
    for _,g in ipairs(glasses) do
        if not g.hidden and glass_can_select(g.actor) then inactive=false break end
    end
    if inactive then
        -- The first victory script can start at exactly 6/6. Confirm an
        -- active script instance instead of treating equality as a bust.
        for _,inst in ipairs(FindAllOf("CBS_ScriptInstance") or {}) do
            if valid(inst) and valid(inst.CurrentCommand) then
                local a=inst.SourceAsset:Get()
                local id=valid(a) and a:GetFName():ToString() or ""
                if (#glasses==0 and (id=="CS_EVENT_010_00" or id=="CS_EVENT_020_00"))
                    or id=="CS_Battle_Win" or id=="CS_Battle_Draw"
                    or id=="CS_EVENT_CHALLENGE_100_00" or id=="CS_Battle_Lose"
                    or id=="CS_Battle_GameOver" or id:match("^CS_EVENT_END") then
                    return true
                end
            end
        end
        if visible("WB_GameOver_C") or visible("WB_LevelUpOk_C") then return true end
    end
    if inactive and mgs.IsTrickOveruseSelfDestructPending
        and mgs:IsTrickOveruseSelfDestructPending(mgs) then return true end
    if mgs.IsPlayingFinalLevelClearedScript and mgs:IsPlayingFinalLevelClearedScript() then return true end
    for _,cls in ipairs({"BP_Drinker_Player_C","BP_BT0000_C"}) do
        local actor=first(cls)
        local s=actor and actor.DrinkerStatus
        local cap=safe_num(s,"AlcoholMax",0)
        if cap>0 and safe_num(s,"AlcoholCurrent",0)>cap then
            for _,g in ipairs(glasses) do
                if not g.hidden and glass_can_select(g.actor) then return false end
            end
            return true
        end
    end
    return false
end

function outside_poll(raw,glasses)
    nav.steer=nil
    runtime.guard_inputs=false
    local mode,target=outside_settings(raw)
    if not mode then nav,current={},nil return end
    if boot_poll() then return true end
    pace=(tonumber(raw:match('"paceMs"%s*:%s*(%d+)')) or 1800)/1000
    local mgs=first("BCS_MainGameSubsystem")
    local battle=safe_bool(mgs,"bIsGamePhase",nil)
    local prog,soul=first("BCS_PlayerProgressSubsystem"),first("BCS_SoulSubsystem")
    if not prog or not soul then return end
    if mgs and mode=="all_endings" then
        runtime.guard_inputs=pace<=0.3
    end
    target=ending_goal(mode,target,prog,soul)
    local finished=battle==true and match_finished(mgs,glasses)
    if battle and not finished then
        -- Level transitions (040_01, 070_01 and 220_01) already own
        -- bIsGamePhase, but the deck and player input do not exist yet.
        if #glasses==0 then
            for _,inst in ipairs(FindAllOf("CBS_ScriptInstance") or {}) do
                local asset=valid(inst) and valid(inst.CurrentCommand) and inst.SourceAsset:Get()
                if valid(asset) and asset:GetFName():ToString()=="CS_Battle_Start" then
                    if not is_pause_or_setting_open() and not prog:IsLoading() and not prog:IsSaving() then
                        if not modal(prog,soul,first("BCS_SearchModeSubsystem"),target) then
                            story_wait(mgs,first("BCS_DialogueSubsystem"),false,false,stable)
                        end
                    end
                    return true
                end
            end
        end
        nav,current={mode=mode,target=target},nil
        return
    end
    if prog:IsLoading() or prog:IsSaving() or is_pause_or_setting_open()
        or visible("WB_GameMenu_C") or visible("WB_Setting_C") then return true end
    local search=first("BCS_SearchModeSubsystem")
    if mode~=nav.mode or target~=nav.target then nav,current={mode=mode,target=target},nil end
    if modal(prog,soul,search,target) then return true end
    if ending_glass(glasses,target,stable) or pick_story_keys(stable) then return true end
    if story_wait(mgs,first("BCS_DialogueSubsystem"),battle,finished,stable) then return true end
    if battle~=false then return true end
    current=nil
    if battle==false and search and search:IsCanSearch() and not search.bIsEventScene and os.clock()>=nextAt then
        search_poll(search,soul,prog,nav)
    end
    return true
end

function outside_frame()
    if nav.steer then search_frame(nav) end
end
function outside_target() return nav.goal end
function outside_ending() return nav.target end
end
