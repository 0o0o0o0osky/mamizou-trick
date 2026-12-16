-- InteractPointID comes from EBCS_SearchModeInteractPointID, never actor suffixes.
return function(_ENV)
local names={"BarEntrance","BackRoomDoor","Gramophone","GramophoneBox","BookPile","WallMirror",
    "PaintingRight","PaintingLeft","Armor","CounterShelf","FamWallet","ToiletMirror","Stool",
    "DoorToToilet","DoorToBar","Silver","Gold","GoddessFragment","ToiletPainting","RabbitBarTable",
    "RabbitBox","RabbitFamRoomSide","RabbitUnderFamTable","RabbitToilet","RabbitTreasureBox",
    "FamRoomDoorInside","FamRoomDocuments","RabbitFamRoomChair","FamRoomMemo","RabbitArmorStool",
    "BarPainting","FamRoomPainting","ToiletPaintingDoorSide"}
local function valid(o) return o and o:IsValid() end
local function distance(x,y) return math.sqrt(x*x+y*y) end
local function room(v)
    if v.Z < -180 then return "toilet" end
    if v.X < -264 and v.Y < -200 then return "fam" end
    return "bar"
end
local function destination(o)
    if o.bInsideFamRoom then return "fam" end
    return room(o:K2_GetActorLocation())
end

-- The stair door on the bar side just runs ShowBlackBelt. Only the return
-- trip is passable. The rear counter has a walkable gap on the positive X side.
function search_waypoint(v,t,id)
    if room(v)~="bar" then return t end
    local back=v.Y < -197
    local behind=t.Y < -200 or id==2 or id==11
    -- Stay in the east aisle until clear of the table beside Armor.
    if not behind and v.X>360 and v.Y < -20 and t.X<350 then return {X=450,Y=35,Z=165} end
    if (behind~=back or (v.X>370 and v.Y < -80 and v.Y > -270)) then
        if v.X<395 then return {X=453,Y=back and -305 or 0,Z=165} end
        return {X=450,Y=behind and -302 or 0,Z=165}
    end
    -- Clear the book pile before turning toward the stool from the east aisle.
    if id==13 and v.X>130 then return {X=55,Y=54,Z=165} end
    return t
end

local function eligible(p,s)
    if not valid(p) or not valid(s) or not s:IsCanSearch() or s.bIsEventScene
        or valid(s.CurrentInteractingObject) then return end
    local c=p.Controller
    if not valid(c) or not valid(c.Pawn) or c.Pawn:GetAddress()~=p:GetAddress()
        or c:IsMoveInputIgnored() or c:IsLookInputIgnored() then return end
    local lock=FindFirstOf("BCS_InputLockSubsystem")
    if not valid(lock) or lock:IsInputLocked() then return end
    return c
end

local function pick(s,h,prog,nav,here)
    if here=="toilet" and nav.target==5 then return 15 end
    local best,score,offer=0,0,nil
    local function prefer(id,weight,soul)
        if not nav.done[id] and weight>score then best,score,offer=id,weight,soul end
    end
    local rabbit=s:GetActiveRabbitSpot()
    local count=s.CurrentCanSearchCount
    local data=prog.SaveData
    local fam=valid(data) and data.bFamInRoom
    local paintings=valid(data) and #data.SeenPaintingIDs or 0
    s.InteractObjects:ForEach(function(_,e)
        local o=e:get()
        -- bIsInteracted is historical: the book and mirrors keep it even
        -- after another battle. nav.done only covers this exploration.
        if not valid(o) or o.bHidden or destination(o)~=here then return end
        local id=o.InteractPointID
        if not names[id] or nav.done[id] then return end
        if id==rabbit and id>0 and not s:IsRabbitFoundInSearch() then prefer(id,1500) end
        if nav.mode=="all_endings" and not prog:IsEndingAchieved(7) and ({[32]=0,[19]=1,[31]=2})[id]==paintings then
            local tip=({[32]="PaintingMemo01",[19]="PaintingMemo02",[31]="PaintingMemo03"})[id]
            if tip and not prog:HasAcquiredTip(FName(tip)) then prefer(id,2100) end
        end
        if id==2 and fam then
            local visit=nav.target==2 or (nav.mode=="all_endings" and paintings==0)
            prefer(id,visit and 2100 or rabbit==28 and 1500 or 10)
        end
        if id==29 or id==27 then prefer(id,1410) end
        if id==5 and unread_tip(prog) then prefer(id,1320) end
        if count>0 then
            local soul=h:GetAssignedSoul(id)
            if valid(soul) then
                local rank=offer_rank(h,prog,soul,nav)
                if rank then
                    prefer(id,rank,safe_text(soul,"SoulID"))
                end
            end
        end
    end)
    if best==0 then
        if here=="toilet" then best=15 elseif here=="fam" then best=26 else best=13 end
    end
    return best,offer
end

function search_poll(s,h,prog,nav)
    local p=FindFirstOf("BP_Player_Search_C")
    if not eligible(p,s) then return end
    local here=room(p:K2_GetActorLocation())
    if nav.pawn~=p:GetAddress() or nav.round~=prog.CurrentRound then
        nav.pawn,nav.done,nav.round=p:GetAddress(),{},prog.CurrentRound
        nav.id,nav.goal,nav.wait=nil,nil,0
        log_msg("Search "..here.." rabbit="..s:GetActiveRabbitSpot().." count="..s.CurrentCanSearchCount)
    end
    if os.clock()<nav.wait then return end
    if not nav.id then
        nav.id,nav.offer=pick(s,h,prog,nav,here)
        nav.goal=names[nav.id]
        nav.started,nav.sample,nav.best,nav.nudges=os.clock(),os.clock(),math.huge,0
        nav.nudge=0
        set_last_exec("探索 · "..nav.goal.." "..(nav.offer or ""))
    end
    local o=s:FindInteractObject(nav.id)
    if not valid(o) or o.bHidden or destination(o)~=here or os.clock()-nav.started>12 then
        nav.done[nav.id],nav.id,nav.wait=true,nil,os.clock()+0.6
        return
    end
    nav.steer=true
end

function search_frame(nav)
    if not nav.id or not nav.steer then return end
    local p=FindFirstOf("BP_Player_Search_C")
    local s=FindFirstOf("BCS_SearchModeSubsystem")
    local c=eligible(p,s)
    if not c or nav.pawn~=p:GetAddress()
        or safe_bool(FindFirstOf("BCS_MainGameSubsystem"),"bIsGamePhase",nil)~=false
        or is_pause_or_setting_open() then nav.steer=nil return end
    local o=s:FindInteractObject(nav.id)
    if not valid(o) or o.bHidden or valid(s.CurrentInteractingObject) then nav.steer=nil return end
    local prog=FindFirstOf("BCS_PlayerProgressSubsystem")
    if not valid(prog) or prog:IsLoading() or prog:IsSaving() then nav.steer=nil return end
    for _,cls in ipairs({"WB_RewardAcceptDialogue_C","WB_SoulResult_C","WB_SoulTrickResult_C",
        "WB_ItemGet_C","WB_ChoiseSimple_C","WB_GameMenu_C","WB_GameOver_C","WB_SoulTrickHelpDialog_C",
        "WB_LevelUpOk_C","WB_TutorialDialog_C","WB_TipsList_C"}) do
        if visible_widget(cls,true) then nav.steer=nil return end
    end
    local now=os.clock()
    local v,t=p:K2_GetActorLocation(),o:K2_GetActorLocation()
    if o.bIsFocused and o:CanAcceptInteractInput() then
        nav.steer=nil
        if search_input("IA_Interact") then
            nav.done[nav.id],nav.lastSpot,nav.id,nav.wait=true,nav.id,nil,now+outside_delay(1.35)
            set_last_exec("交互 · "..nav.goal)
        end
        return
    end
    local waypoint=search_waypoint(v,t,nav.id)
    local x,y=waypoint.X-v.X,waypoint.Y-v.Y
    local r=distance(x,y)
    local pitch=math.deg(math.atan(waypoint.Z-c.PlayerCameraManager:GetCameraLocation().Z,r))
    -- The installed UE4SS build spells the rotator field "pitch".
    c:SetControlRotation({Yaw=math.deg(math.atan(y,x)),pitch=pitch,Pitch=pitch,Roll=0})
    if now-nav.sample>1.5 then
        if r>nav.best-15 and nav.wayX==waypoint.X and nav.wayY==waypoint.Y then
            nav.nudge=now+0.46
            nav.nudges=nav.nudges+1
            log_msg(string.format("Nudge %s %.0f %.0f %.0f range=%.0f",nav.goal,v.X,v.Y,v.Z,r))
        end
        nav.best,nav.sample,nav.wayX,nav.wayY=r,now,waypoint.X,waypoint.Y
    end
    if r<0.01 then return end
    if now<nav.nudge then
        local side=nav.nudges%2==0 and -1 or 1
        x,y=-y*side,x*side
    elseif r<58 and waypoint==t then return end
    p:AddMovementInput({X=x/r,Y=y/r,Z=0},math.min(1,r/100),false)
end
end
