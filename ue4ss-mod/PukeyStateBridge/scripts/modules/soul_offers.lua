return function(_ENV)
-- GetAllSouls: DAREKA upgrades Inspect, Double Drink and Cool Off together.
-- SLOTH is Bell, PRIDE is Heaven & Hell, ENVY is Reset Shot.
local tricks={GREED=1270,SLOTH=1170,PRIDE=1100,GLUTTONY=900,WRATH=860,LUST=700,ENVY=300}
local capacity={CHARITY=true,FAITH=true,JUSTICE=true,COURAGE=true,ORDER=true,PRUDENCE=true,HOPE=true}
local common={MISER=1130,REJECTION=1120,BLESSED=960,DRUNKARD=930}
-- Tier V increases the corresponding drink's frequency for one round only.
local drinks={GREED=990,SLOTH=850,PRIDE=780,GLUTTONY=680,WRATH=640,LUST=510,ENVY=250}
function soul_priority(id,mode,target)
    if target==6 then
        if id:match("^SOULS_UNIQUE_ENVY0[1-4]$") or id=="SOULS_COMMON_ENVY05" then return 2400 end
        if id:match("^SOULS_UNIQUE_DAREKA0[123]$") or id=="SOULS_COMMON_DRUNKARD01"
            or capacity[id:match("^SOULS_UNIQUE_([A-Z]+)01$")] then return end
    end
    if id=="SOULS_SPECIAL_GOLD01" or id=="SOULS_SPECIAL_SILVER01" then return 2200 end
    if id:match("^SOULS_UNIQUE_ICE0[123]$") then
        if mode=="all_endings" and target==4 then return 2150 end
        return
    end
    if id:match("^SOULS_UNIQUE_DAREKA0[123]$") then return 1230 end
    if capacity[id:match("^SOULS_UNIQUE_([A-Z]+)01$")] then return 1190 end
    local series=id:match("^SOULS_UNIQUE_([A-Z]+)0[1-4]$")
    local drink=id:match("^SOULS_COMMON_([A-Z]+)05$")
    if target==6 then
        -- Keep new runs on the three basic skills plus Leviathan.
        if tricks[series] and id:match("01$") then return end
        if id=="SOULS_COMMON_BLESSED01" then return 1700 end -- extra card, lower thresholds
    end
    if target==9 or target==10 then
        if id=="SOULS_UNIQUE_LUST01" then return 2000 end
        if drink=="LUST" then return 1800 end
        if series=="LUST" then return 1300 end
    end
    return tricks[series] or drinks[drink] or common[id:match("^SOULS_COMMON_([A-Z]+)01$")]
end

function offer_rank(h,prog,soul,nav)
    local id=safe_text(soul,"SoulID")
    -- Both Search and the final confirmation use this check. A queued ending
    -- or a late story level alone must leave the story priorities intact.
    local challenge=prog.IsInChallengeMode and prog:IsInChallengeMode()
    if challenge and id:match("^SOULS_COMMON_[A-Z]+05$") and id~="SOULS_COMMON_GREED05" then return end
    local target=nav.target
    if (target==9 or target==10) and id:find("_LUST",1,true)
        and h.HasKeyItem and h:HasKeyItem(FName("KEY_GODDESS_FRAGMENT")) then target=nil end
    local rank=soul_priority(id,nav.mode,target)
    if not rank or not soul.bIsEnabled or not h:CanAcquireSoul(soul.SoulID) then return end
    local cost=h:GetEffectiveRequiredCoin(soul)
    local coins=prog:GetCoin()
    if cost<0 or cost>coins then return end
    local late=challenge or (prog.GetCurrentGameLevel and prog:GetCurrentGameLevel()>=4)
    if id=="SOULS_COMMON_MISER01" then
        -- Double income matters most before the next few purchases, away from the cap.
        rank=coins>=800 and 480 or (not late and coins<300) and 1290 or late and 820 or rank
    elseif late then
        if id=="SOULS_COMMON_REJECTION01" then rank=1260 end
        if id=="SOULS_COMMON_DRUNKARD01" then rank=1150 end
        if id=="SOULS_COMMON_GREED05" then rank=1210 end
        if capacity[id:match("^SOULS_UNIQUE_([A-Z]+)01$")] then rank=1250 end
    end
    return rank,cost
end

function accept_offer(w,s,h,prog,nav)
    if not s or not s:IsValid() then return end
    local o=s.CurrentInteractingObject
    if not o or not o:IsValid() then return end
    local soul=h:GetAssignedSoul(o.InteractPointID)
    local id=safe_text(soul,"SoulID")
    local rank,cost
    if id~="" and nav.lastSpot==o.InteractPointID and id==nav.offer then
        rank,cost=offer_rank(h,prog,soul,nav)
    end
    log_msg("Reward "..id.." price="..tostring(cost).." free changes="..h:GetFreeChangeCount())
    local method=rank and "OnAccept" or "OnReject"
    local linked=o["WB Choise"]
    if not linked or not linked:IsValid() or linked:GetAddress()~=w:GetAddress() then return end
    if bound_choice(o,w,method) then
        set_last_exec((rank and "接受 · " or "拒绝 · ")..id)
    end
end

function memo_progress(prog)
    local owned,read={},{}
    local function check(name)
        local id=FName(name)
        if prog:HasAcquiredTip(id) then
            table.insert(owned,name)
            if prog:HasReadTip(id) then table.insert(read,name) end
        end
    end
    for i=0,14 do if i~=13 then check(string.format("Memo%03d",i*10)) end end
    for i=1,3 do check("PaintingMemo0"..i) end
    return owned,read
end

function unread_tip(prog)
    local owned,read=memo_progress(prog)
    return #owned>#read
end
end
