-- Public members belong to the current bridge build only.
return function(_ENV)
local logged_unmapped_skills = {}

-- DA_SkillItemV2_0001..0010 are active cards. The buff/debuff assets
-- 0101..0104 and 0201..0204 encode their own strength, independent of Rank.
skills = {
    [1]  = {"INSPECT", "查验", "Check"},
    [2]  = {"DOUBLE_DRINK", "双杯双饮", "Double Fist"},
    [3]  = {"COOL_OFF", "冷静", "Cool Off", "冰锥", "Ice Pick"},
    [4]  = {"DEVIL_BLESSING", "恶魔的祝福", "Blessing"},
    [5]  = {"BELL_OF_CONFUSION", "错乱之钟", "Bell of Confusion"},
    [6]  = {"BREAK_CUP", "碎杯破局", "Break"},
    [7]  = {"STIMULANT", "兴奋剂", "Doping", "Stimulant"},
    [8]  = {"HEAVEN_HELL", "天堂地狱", "Heaven"},
    [9]  = {"VOMIT_KISS", "呕吐之吻", "Pukey Kiss"},
    [10] = {"RESET_SHOT", "重置一饮", "Resetting Shot"},
    [12] = {"RESTRICTION", "限制", "Restriction"},
    [101] = {"DEMON_LIVER", "恶魔之肝", "Liver"},
    [201] = {"BAD_DRUNK", "烂醉", "Bad Drunk"}
}

function map_skill_to_card_id(item_name, skill_id)
    local name = tostring(item_name or "")
    skill_id = tonumber(skill_id) or -1
    if skill_id >= 101 and skill_id <= 104 then return "DEMON_LIVER", skill_id - 100 end
    if skill_id >= 201 and skill_id <= 204 then return "BAD_DRUNK", skill_id - 200 end
    if skills[skill_id] then return skills[skill_id][1] end
    for _, entry in pairs(skills) do
        for i = 2, #entry do
            if name:find(entry[i], 1, true) then return entry[1] end
        end
    end
    local key = tostring(skill_id) .. ":" .. name
    if not logged_unmapped_skills[key] then
        logged_unmapped_skills[key] = true
        log_msg("[CardMap] Unmapped SkillItemID=" .. tostring(skill_id) .. " ItemName=" .. name)
    end
    return nil
end

-- Both native ranks are zero-based. Progress caps the alcohol-dependent rank.
local function unlocked_level(prog, item, sid)
    local ok, rank = quiet_try(function() return prog:GetSkillRankByAsset(item) end)
    if not ok or type(rank) ~= "number" then
        ok, rank = quiet_try(function() return prog:GetSkillRank(sid) end)
    end
    return ok and type(rank) == "number" and math.max(1, math.min(4, rank + 1)) or 1
end

function trick_usable(prog, mgs, item)
    if safe_bool(item, "bIsSealed", false) or safe_bool(item, "bIsFaceDown", false) then return false end
    local ok, can = quiet_try(function() return mgs:CanUseTrick(item, {}) end)
    if not ok or type(can) ~= "boolean" then return nil end
    local priced, cost = quiet_try(function() return mgs:GetTrickUseCoinCost() end)
    return can and (not priced or type(cost) ~= "number" or safe_num(prog, "CurrentCoins", 0) >= cost)
end

local function live_fields(prog, mgs, item, library, window)
    local fields = ""
    if safe_bool(item,"bIsSealed",false) then fields=', "locked": true' end
    if library and library:IsValid() then
        local ok, rank = quiet_try(function() return library:GetEffectiveTrickRank(mgs, item) end)
        local read, threshold = quiet_try(function() return library:GetEffectiveTrickRequiredAlcohol(mgs, item) end)
        if ok and type(rank) == "number" and rank >= 0 and rank <= 3 then
            fields = fields .. string.format(', "effectiveLevel": %d', rank + 1)
        end
        if read and type(threshold) == "number" then
            fields = fields .. string.format(', "params": {"threshold": %d}', threshold)
        end
    end
    local levels = {}
    quiet_try(function()
        item.RankRequiredAlcohol:ForEach(function(_, elem) table.insert(levels, elem:get()) end)
    end)
    if #levels == 4 then fields = fields .. ', "rankThresholds": ' .. json_int_array(levels) end
    if window then
        local usable = trick_usable(prog, mgs, item)
        if usable ~= nil then fields = fields .. ', "usable": ' .. tostring(usable) end
    end
    return fields
end

function collect_live_hand(prog, items, include_unknown, mgs, window)
    local library = mgs and StaticFindObject("/Script/Bacchus.Default__BCS_SkillDataFunctionLibrary")
    local entries = {}
    if not prog or not prog:IsValid() then return entries end
    checked("CurrentSkillItems", function()
        local arr = prog.CurrentSkillItems
        if not arr then return end
        arr:ForEach(function(_, elem)
            local item = elem:get()
            if item and item:IsValid() then
                local sid = safe_num(item, "SkillItemID", -1)
                local iname = safe_text(item, "ItemName")
                local cid, strength = map_skill_to_card_id(iname, sid)
                if include_unknown and not cid then cid = "unknown:" .. sid end
                local rank = strength or unlocked_level(prog, item, sid)
                if items then
                    table.insert(items, {item = item, id = cid or ("unknown:" .. sid), rank = rank})
                end
                if mgs and safe_bool(item,"bIsFaceDown",false) then
                    table.insert(entries,'{"id":"FACE_DOWN","locked":true,"usable":false}')
                elseif cid then
                    local fields = mgs and not strength and live_fields(prog, mgs, item, library, window) or ""
                    table.insert(entries, string.format('{"id": "%s", "level": %d%s}', cid, rank, fields))
                end
            end
        end)
    end)
    return entries
end

local keep_value = {
    RESET_SHOT = {15}, COOL_OFF = {30}, INSPECT = {92, 55, 14}, ICE_PICK = {30},
    STIMULANT = {55, 34}, DEMON_LIVER = {65, 50}, BAD_DRUNK = {0},
    BREAK_CUP = {53, 34}, HEAVEN_HELL = {46, 31}, VOMIT_KISS = {45, 30},
    DOUBLE_DRINK = {95, 56, 32}, BELL_OF_CONFUSION = {82, 54, 27},
    DEVIL_BLESSING = {96, 88, 52, 28}
}

function discard_value(entry, copies, mode)
    local id, rank = entry.id, entry.rank
    if outside_ending()==6 and id=="COOL_OFF" then return 1000 end
    if outside_ending()==6 and id=="RESET_SHOT" then return 900 end
    if ({[9]=true,[10]=true})[outside_ending()] and id=="VOMIT_KISS" then return 200 end
    if mode ~= "ACHIEVEMENT" and id == "COOL_OFF" then return -1000 end
    local curve = keep_value[id]
    local value = curve and curve[math.min(#curve, copies)] or 60
    if id == "BELL_OF_CONFUSION" and rank >= 3 then value = value + 3 end
    return value + 2 * (rank - 1)
end

-- The switcher chooses a layout by hand size. Inactive layouts also
-- report visible cards, but their SkillData points to placeholder assets.
function hand_widgets(w)
    local cards = {}
    local switcher = w.WidgetSwitcher
    if not switcher or not switcher:IsValid() then return cards end
    local index = switcher:GetActiveWidgetIndex()
    if index < 0 or index >= switcher:GetChildrenCount() then return cards end
    local page = switcher:GetChildAt(index)
    if not page or not page:IsValid() then return cards end
    for i = 0, page:GetChildrenCount() - 1 do
        local card = page:GetChildAt(i)
        if card and card:IsValid() and card:IsVisible()
            and card:GetClass():GetFName():ToString() == "WB_MainGame_SkillCard_C" then
            local item = card.SkillData
            if item and item:IsValid() then cards[item:GetFullName()] = card end
        end
    end
    return cards
end

function discard_overflow(w, mode)
    if os.clock() - runtime.screen_entered_at < math.min(0.45, runtime.pace_sec * 0.3) then return end
    if is_choice_cooling_down() or not w:IsValid() or not w:GetIsEnabled()
        or not in_discard_mode(w) then return end
    local selection = w.DiscardSelection
    if not selection or not selection:IsValid() then return end
    local required = selection:GetRequiredCount()
    local count = selection:GetSelectedCount()
    if required <= 0 or count > required then return end
    if count < required then runtime.discard_selected_at = nil end
    local items, copies = {}, {}
    collect_live_hand(FindFirstOf("BCS_PlayerProgressSubsystem"), items)
    if required > #items then return end
    for _, entry in ipairs(items) do
        -- Preserve any selection already made by the player or a previous tick.
        if not selection:IsSelected(entry.item) then
            copies[entry.id] = (copies[entry.id] or 0) + 1
            entry.available = true
        end
    end
    local cards = hand_widgets(w)
    while count < required do
        local best, score
        for _, entry in ipairs(items) do
            if entry.available then
                local value = discard_value(entry, copies[entry.id], mode)
                if not best or value < score then best, score = entry, value end
            end
        end
        if not best then return end
        local card = cards[best.item:GetFullName()]
        local ok = route_call("Discard select " .. best.id, function()
            if card then return w:HandleDiscardCardSelected(card) end
            -- Paged-out cards have no mounted widget. Use the same selection
            -- model, leaving inventory changes and events to ConfirmDiscard.
            return selection:Toggle(best.item)
        end)
        if not ok or not selection:IsValid() or selection:GetSelectedCount() ~= count + 1 then return end
        if not card then w:RefreshDiscardVisuals() end
        best.available = false
        copies[best.id] = copies[best.id] - 1
        count = count + 1
    end
    if not selection:CanConfirm() or not in_discard_mode(w) then return end
    runtime.discard_selected_at = runtime.discard_selected_at or os.clock()
    if os.clock() - runtime.discard_selected_at < math.max(0.25, runtime.pace_sec * 0.7) then return end
    start_choice_cooldown()
    local ok, confirmed = route_call("HandCardsWidget.ConfirmDiscard()", function() return w:ConfirmDiscard() end)
    if ok and confirmed == true then
        set_last_exec("弃牌阶段：已自动弃置溢出手牌并继续")
    end
end
end
