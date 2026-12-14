return function(_ENV)
local weights={GREED=1200,LUST=1150,DAREKA=1100,SLOTH=1050,PRIDE=1000,
    CHARITY=920,FAITH=920,JUSTICE=920,COURAGE=920,ORDER=920,PRUDENCE=920,HOPE=920,
    WRATH=740,ENVY=730,GLUTTONY=720}
function soul_priority(id,mode,target)
    if id=="SOULS_SPECIAL_GOLD01" or id=="SOULS_SPECIAL_SILVER01" then return 2200 end
    if id:match("^SOULS_UNIQUE_ICE0[123]$") then
        if mode=="all_endings" and target==4 then return 2150 end
        return
    end
    if id=="SOULS_UNIQUE_LUST01" then return 1180 end
    local series=id:match("^SOULS_UNIQUE_([A-Z]+)0[1-4]$")
    if series then return weights[series] end
    return ({SOULS_COMMON_BLESSED01=600,SOULS_COMMON_DRUNKARD01=570,
        SOULS_COMMON_MISER01=560,SOULS_COMMON_REJECTION01=540})[id]
end

function offer_rank(h,prog,soul,nav)
    local rank=soul_priority(safe_text(soul,"SoulID"),nav.mode,nav.target)
    if not rank or not soul.bIsEnabled or not h:CanAcquireSoul(soul.SoulID) then return end
    if safe_text(soul,"SoulID")=="SOULS_UNIQUE_LUST01" then
        for _,item in ipairs(FindAllOf("BCS_SkillItemDataAsset") or {}) do
            if item:IsValid() and item.SkillItemID==9 and not prog:IsSkillItemUnlocked(item) then rank=2300 break end
        end
    end
    local cost=h:GetEffectiveRequiredCoin(soul)
    if cost<0 or cost>prog:GetCoin() then return end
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
