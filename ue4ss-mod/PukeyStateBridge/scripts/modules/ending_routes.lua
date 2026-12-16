-- Chobi event routing. Automatic selection never opts into ICE or a save reset.
return function(_ENV)
local function valid(o) return o and o:IsValid() end
local function has(s,words)
    for word in words:gmatch("[^|]+") do if s:find(word,1,true) then return true end end
end

function ending_goal(mode,target,p,h)
    if mode~="all_endings" then return end
    if p.IsInChallengeMode and p:IsInChallengeMode() then return 11 end
    if target==6 and p.IsEndingAchieved and p:IsEndingAchieved(6) then return end
    if target then return target end
    if not p:IsEndingAchieved(7) and p:HasAcquiredTip(FName("PaintingMemo01")) then return 7 end
    if not p:IsEndingAchieved(3) then return 3 end
    if not p:IsEndingAchieved(8) then return 8 end
    if not p:IsEndingAchieved(9) and h:HasKeyItem(FName("KEY_GODDESS_FRAGMENT")) then return 9 end
    if not p:IsEndingAchieved(10) and not p:IsChallengeUnlocked() then return 10 end
    if not p:IsEndingAchieved(11) and p:IsChallengeUnlocked() then return 11 end
    for _,id in ipairs({9,7,2,6,5,1}) do if not p:IsEndingAchieved(id) then return id end end
end

function visit_room(target,ice)
    return target==2 or target==3 or (target==4 and ice==3) or target==7 or target==9 or target==10
end

function story_index(labels,target,ice,fragment)
    local function find(words)
        for i,label in ipairs(labels) do if has(label,words) then return i end end
    end
    local door=find("打开门|开启门|开门|扉を開|Open the door|open the door")
    local close=find("封闭地狱|关闭地狱|关上地狱|地獄を閉|Close Hell|close Hell")
    local toast=find("继续干杯|乾杯|Keep Toasting")
    local room=find("进入房间|进房间|進入房間|部屋に入|Enter the room")
    if room then
        if visit_room(target,ice) or not target then return room end
        return 1
    end
    if toast and close then return target==10 and toast or close end
    if door and (target==3 and ice<3 or target==4 and ice==3) then return door end
    if close and (target==8 or (target==9 or target==10) and fragment) then return close end
    local fear=find("畏惧现实|Fear the pain|現実の苦しみを恐れる")
    if fear then return target==8 and fear or 1 end
    if door or close then return find("想继续|続きがしたい|keep playing|Keep playing") or 1 end
    return find("一决胜负|对决|胜负|继续比赛|继续对战|戻る|回到吧台|返回酒吧|勝負|Continue|继续游戏|没问题") or 1
end

local function active_glass_choice()
    for _,cmd in ipairs(FindAllOf("BCS_ChobiCommand_WaitSelectGlass") or {}) do
        if valid(cmd) and valid(cmd.SelectionSubsystem) and #cmd.CandidateGlasses==2
            and cmd.SelectionSubsystem:IsSelectionEnabled() then return true end
    end
end

function final_pair(glasses)
    if #glasses~=2 then return end
    local byID={}
    for i,g in ipairs(glasses) do
        if not g.hidden then byID[safe_num(g.data,"DrinkID",-1)]=i end
    end
    if not (byID[30] and byID[40]) then return end
    local cmd=runtime.pending_cmd
    if cmd and cmd.card_id=="DOUBLE_DRINK" then return end
    local prog=FindFirstOf("BCS_PlayerProgressSubsystem")
    if valid(prog) then
        if prog.GetCurrentGameLevel and prog:GetCurrentGameLevel()<4 then return end
        -- CS_Battle_Win offers the final glass before crediting the third win.
        if prog.GetCurrentLevelWinCount and prog:GetCurrentLevelWinCount()<2 then return end
    end
    -- observe() only refreshes waiting_glass in all_endings mode.
    local winning=false
    for _,inst in ipairs(FindAllOf("CBS_ScriptInstance") or {}) do
        if valid(inst) and valid(inst.CurrentCommand) then
            local asset=inst.SourceAsset:Get()
            local name=valid(asset) and asset:GetFName():ToString()
            if name=="CS_Battle_Glass_Wait_Select" then return end
            if name=="CS_Battle_Win" then winning=true end
        end
    end
    if winning or active_glass_choice() then return byID end
end

function ending_glass(glasses,target,stable)
    local byID=final_pair(glasses)
    if not byID or not active_glass_choice() then return end
    local index=byID[target==10 and 40 or 30]
    local actor=glasses[index].actor
    if glass_can_select(actor) and stable("final"..actor:GetAddress(),0.65) then
        select_glass(glasses,index,"最终选择")
    end
    return true
end

local keys={BP_EVE110_Key_Gold_C=true,BP_EVE110_Key_Silver_C=true,BP_EVE_GoddessFragment_C=true}
function pick_story_keys(stable)
    for _,cmd in ipairs(FindAllOf("BCS_ChobiCommand_WaitPickKeyItems") or {}) do
        local sub=valid(cmd) and cmd.SelectionSubsystem
        if valid(sub) and sub:IsSelectionEnabled() then
            local actor=sub.DefaultActor
            if valid(actor) and keys[actor:GetClass():GetFName():ToString()] then
                local receivers=sub.OnSelectedActorConfirmed:GetBindings()
                local binding=receivers and receivers[1]
                if binding and #receivers==1 and valid(binding.Object)
                    and binding.Object:GetAddress()==cmd:GetAddress()
                    and binding.FunctionName:ToString()=="HandleSelectionConfirmed"
                    and stable("key"..actor:GetAddress(),0.7) then
                    local label=actor:GetClass():GetFName():ToString()
                    sub:SetSelectedActor(actor)
                    if valid(sub.SelectedActor) and sub.SelectedActor:GetAddress()==actor:GetAddress() then
                        local click=actor.OnClicked:GetBindings()
                        if #click==1 and valid(click[1].Object) and click[1].Object:GetAddress()==cmd:GetAddress()
                            and click[1].FunctionName:ToString()=="HandleActorClicked" then
                            log_msg("Key click "..label)
                            actor.OnClicked:Broadcast(actor,{KeyName=FName("LeftMouseButton")})
                            set_last_exec("点击拾取 · "..label)
                        end
                    end
                end
                return true
            end
        end
    end
end
end
