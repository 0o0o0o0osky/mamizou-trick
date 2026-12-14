-- Public members belong to the current bridge build only.
return function(_ENV)
-- Count cups by skill, never by #targets. Heaven/Hell may carry a coin face.
trick_cups = {
    STIMULANT = 0, COOL_OFF = 0, RESET_SHOT = 0, VOMIT_KISS = 0,
    INSPECT = 1, DEVIL_BLESSING = 1, BREAK_CUP = 1, HEAVEN_HELL = 1,
    DOUBLE_DRINK = 2, BELL_OF_CONFUSION = 0
}

function usable_item(cmd, mgs)
    local items = {}
    collect_live_hand(FindFirstOf("BCS_PlayerProgressSubsystem"), items)
    local matches, preferred = {}, nil
    local hand_index = 0
    for _, entry in ipairs(items) do
        -- Only mapped entries appear in the web hand.
        if not entry.id:match("^unknown:") then
            hand_index = hand_index + 1
            if entry.id == cmd.card_id then
                if hand_index == cmd.hand_index then preferred = entry.item
                else table.insert(matches, entry.item) end
            end
        end
    end
    if preferred then table.insert(matches, 1, preferred) end
    local prog = FindFirstOf("BCS_PlayerProgressSubsystem")
    for _, item in ipairs(matches) do
        if trick_usable(prog, mgs, item) then return item end
    end
    return nil, #matches == 0 and "手牌中未找到" or "当前不可用"
end

local function active_trick(mgs)
    local item = mgs.TrickCancelSkillItem
    if item and item:IsValid() then return item end
end

local function matches_trick(item, cmd)
    return item and (item:GetFullName() == cmd.instance
        or (cmd.skill_id and safe_num(item, "SkillItemID", nil) == cmd.skill_id))
end

function fallback_drink(cmd, glasses, reason)
    if reason then
        cmd.fallback_started = os.time()
        cmd.reason = "酒诡「" .. (cmd.card_name or "未知") .. "」" .. reason .. "，回退安全杯"
        set_last_exec(cmd.reason)
        if cmd.stage then
            local mgs = FindFirstOf("BCS_MainGameSubsystem")
            if mgs and mgs:IsValid() and matches_trick(active_trick(mgs), cmd) then
                route_call("CancelCurrentTrickUse", function() return mgs:CancelCurrentTrickUse(FName("PukeyStateBridge")) end)
            end
            -- Let the game leave targeting before attempting a normal drink.
            return
        end
    end
    if os.time() - cmd.fallback_started >= 6 then
        runtime.pending_cmd = nil
        set_last_exec("回退选杯超时，等待新指令")
        return
    end
    -- Wait for cancellation before treating any selectable glass as a drink.
    local mgs = FindFirstOf("BCS_MainGameSubsystem")
    if not mgs or not mgs:IsValid() or active_trick(mgs) then return end
    for _, cup in ipairs(glasses) do
        if safe_bool(cup.actor, "WaitSelectForSkill", false) then return end
    end
    local idx = glasses[cmd.fallback_index] and cmd.fallback_index or 1
    if glasses[idx] then select_glass(glasses, idx, cmd.reason) end
end

local function left_hand(instance)
    local prog = FindFirstOf("BCS_PlayerProgressSubsystem")
    if not prog or not prog:IsValid() or not prog.CurrentSkillItems then return false end
    local present = false
    prog.CurrentSkillItems:ForEach(function(_, elem)
        local item = elem:get()
        if item and item:IsValid() and item:GetFullName() == instance then present = true end
    end)
    return not present
end

local function resolve_trick_target(cmd, glasses)
    local step = cmd.step
    for _, cup in ipairs(glasses) do
        if cup.name == cmd.cups[step] and not cup.hidden then return cup end
    end

    local index = cmd.targets[step]
    local slots = cmd.slots
    local slot = slots and slots[index]
    if not slot then return end
    local candidate
    for i, cup in ipairs(glasses) do
        if not cup.hidden then
            local original, closest, distance
            for j, prior in ipairs(slots) do
                if prior.name == cup.name then original = j end
                if prior.horizontal and cup.horizontal then
                    local gap = math.abs(prior.horizontal - cup.horizontal)
                    if not distance or gap < distance then
                        closest, distance = j, gap
                    elseif gap == distance then
                        closest = nil
                    end
                end
            end
            local same_slot = closest == index or (not distance and #glasses == #slots and i == index)
            local already_selected = step > 1 and cup.name == cmd.cups[1]
            if not original and same_slot and not already_selected then
                if candidate then return end
                candidate = cup
            end
        end
    end
    return candidate
end

function play_card(cmd, glasses, meta)
    if cmd.reason then return fallback_drink(cmd, glasses) end
    local now = os.time()
    local count = trick_cups[cmd.card_id]
    local mgs = FindFirstOf("BCS_MainGameSubsystem")
    if not mgs or not mgs:IsValid() then return end
    local active = active_trick(mgs)
    if not cmd.stage then
        if not meta or meta.screen ~= "BEFORE_START" then return end
        local w = meta.widget
        if not w or not w:IsValid() or not w:GetIsEnabled() or in_discard_mode(w) or active then return end
        local elapsed = os.clock() - runtime.screen_entered_at
        if elapsed < math.min(0.25, runtime.pace_sec) then return end
        local item, reason = usable_item(cmd, mgs)
        local instance = item and item:GetFullName()
        local card = instance and hand_widgets(w)[instance]
        if elapsed >= 0.25 and card and cmd.focused_card ~= card:GetAddress() then
            cmd.focused_card = card:GetAddress()
            quiet_try(function() w:OnFocused_Event(card) end)
        end
        if elapsed < runtime.pace_sec or is_choice_cooling_down() then return end
        cmd.started = cmd.started or now
        if now - cmd.started >= 6 then return fallback_drink(cmd, glasses, "等待手牌超时") end
        if not count or #cmd.targets < count or (count == 2 and cmd.targets[1] == cmd.targets[2]) then
            return fallback_drink(cmd, glasses, "目标无效")
        end
        if not item then return fallback_drink(cmd, glasses, reason) end
        for i = 1, count do
            local cup = glasses[cmd.targets[i]]
            if not cup or cup.hidden then return end
            cmd.cups[i] = cup.name
        end
        if not card or not card:GetIsEnabled() then return end
        -- Dispatch once. A void Blueprint return only confirms delivery.
        cmd.skill_id = safe_num(item, "SkillItemID", nil)
        if cmd.card_id == "BELL_OF_CONFUSION" then
            local lib = StaticFindObject("/Script/Bacchus.Default__BCS_SkillDataFunctionLibrary")
            local read, rank = quiet_try(function() return lib:GetEffectiveTrickRank(mgs, item) end)
            cmd.bell_chance = read and ({[0]=0.5, 0.7, 0.9, 1})[rank] or nil
        end
        cmd.slots = {}
        for i, cup in ipairs(glasses) do
            cmd.slots[i] = {name = cup.name, horizontal = cup.horizontal}
        end
        cmd.instance, cmd.stage, cmd.started = instance, "SELECTING", now
        local ok, result = route_call("选牌 " .. cmd.card_id, function()
            -- Keep the skill widget's own press handler for story-sensitive
            -- cards. It dispatches OnSelected through the live hand page.
            if runtime.guard_inputs and (cmd.card_id=="COOL_OFF" or cmd.card_id=="VOMIT_KISS")
                and safe_bool(card,"CanSelect",false) and defer_ui(card,"Pressed") then return end
            return w:OnSelected_Event(card)
        end)
        if not ok or result == false then return fallback_drink(cmd, glasses, "选牌失败") end
        cmd.status = "释放酒诡：" .. (cmd.card_name or cmd.card_id)
        return
    end

    local owns_trick = matches_trick(active, cmd)
    if active and not owns_trick then
        runtime.pending_cmd = nil
        set_last_exec("当前酒诡与指令不符，停止选杯")
        return
    end
    if count == 0 and left_hand(cmd.instance) then
        runtime.bell_chance = cmd.bell_chance
        runtime.kiss = cmd.card_id == "VOMIT_KISS"
        runtime.pending_cmd = nil
        set_last_exec(cmd.status)
        return
    end
    local closed = meta and meta.screen == "NONE"
    local target = count > 0 and resolve_trick_target(cmd, glasses) or nil
    local waiting_for_skill = target and safe_bool(target.actor, "WaitSelectForSkill", false)
    -- Two Hand plays a movie, then opens two normal glass selectors. Its
    -- early selectable flags during card animation do not accept the pair.
    local double=cmd.card_id=="DOUBLE_DRINK" and runtime.guard_inputs
    local pair=double and runtime.glass_request and runtime.glass_request~=cmd.last_glass_request
    if cmd.stage == "SELECTING" then
        if owns_trick or pair or (closed and (count == 0 or waiting_for_skill)) then
            cmd.started = now
            cmd.last_step_clock = os.clock()
            cmd.stage = count == 0 and "AWAITING_USE" or "TARGETING"
            if count > 0 then set_last_exec(cmd.status) end
        end
    end
    if now - cmd.started >= (double and 16 or 6) then
        return fallback_drink(cmd, glasses, "执行超时")
    end
    if cmd.stage ~= "TARGETING" or not cup_ready(cmd) then return end
    if double and (not pair or not target or not glass_can_select(target.actor)) then return end

    -- The skill flag can precede CanSelect(), and the cancel item can clear
    -- between picks. Require either a skill target or a selectable owned target.
    if not target or not target.actor:IsValid() or not target.data:IsValid()
        or not ((waiting_for_skill and (closed or owns_trick))
            or ((owns_trick or pair) and glass_can_select(target.actor))) then return end
    local step = cmd.step
    local player = FindFirstOf("BP_Drinker_Player_C")
    if not player or not player:IsValid() then return end
    local idx = cmd.targets[step]
    sync_glass_focus(glasses, target.actor)
    local ok, result = route_call("Trick Select #" .. idx, function()
        return target.actor:Select(player)
    end)
    if not ok then return fallback_drink(cmd, glasses, "选杯失败") end
    if result == false then return end
    if double then
        cmd.last_glass_request=runtime.glass_request
        if step==count then runtime.pair_until=os.clock()+3 end
    end
    cmd.status = cmd.status .. " → #" .. idx .. " 号酒杯"
    cmd.cups[step] = target.name
    cmd.step = step + 1
    cmd.last_step_clock, cmd.started = os.clock(), os.time()
    if step == count then
        if cmd.card_id == "HEAVEN_HELL" then
            runtime.trick_coin = {face = cmd.coin_face, expires = os.time() + 6}
        end
        runtime.pending_cmd = nil
    end
    set_last_exec(cmd.status)
end
end
