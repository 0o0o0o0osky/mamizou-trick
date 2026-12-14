-- Public members belong to the current bridge build only.
return function(_ENV)
local RIGHT_PRESS = "BndEvt__WB_Choise_NavButtonRight_K2Node_ComponentBoundEvent_6_OnPressedEvent__DelegateSignature"
local LEFT_PRESS = "BndEvt__WB_Choise_NavButtonLeft_K2Node_ComponentBoundEvent_7_OnPressedEvent__DelegateSignature"
local BEFORE_START_RIGHT = "BndEvt__WB_MainGame_BeforeStart_V2_WB_ChoiseHandItem_Right_K2Node_ComponentBoundEvent_1_OnPressedRight__DelegateSignature"
local CHOICE_COOLDOWN_MS = 1000

function visible_widget(class_name, include_disabled)
    for _, widget in ipairs(FindAllOf(class_name) or {}) do
        if widget:IsValid() and widget:IsInViewport() and widget:IsVisible() and (include_disabled or widget:GetIsEnabled()) then
            return widget
        end
    end
    return nil
end

function automation_allowed()
    local mgs = FindFirstOf("BCS_MainGameSubsystem")
    return safe_bool(mgs, "bIsGamePhase", false)
        and not visible_widget("WB_GameOver_C", true)
        and not visible_widget("WB_GameOver_StatusUp_C", true)
        and not visible_widget("WB_LevelUpOk_C", true)
end

local function find_visible_choice_widget()
    return visible_widget("WB_Choise_C")
end

function in_discard_mode(w)
    local active = safe_bool(w, "bDiscardMode", nil)
    if active ~= nil then return active end
    -- Some builds don't expose the flag. Require a live selection model
    -- matching the subsystem's current overflow before treating it as discard.
    local ok, matched = quiet_try(function()
        local selection = w.DiscardSelection
        if not selection or not selection:IsValid() then return false end
        local required = selection:GetRequiredCount()
        local prog = FindFirstOf("BCS_PlayerProgressSubsystem")
        return required > 0 and prog and prog:IsValid() and prog:GetHandOverflowCount() == required
    end)
    return ok and matched == true
end

function find_visible_before_start_widget()
    local first = nil
    for _, w in ipairs(FindAllOf("WB_MainGame_BeforeStart_V2_C") or {}) do
        if w:IsValid() and w:IsInViewport() and w:IsVisible() then
            if in_discard_mode(w) then return w end
            first = first or w
        end
    end
    return first
end

function detect_choice_meta(mgs)
    -- Coin animations can overlap the previous hand screen. Never advance a
    -- stale drink command through a result animation.
    if visible_widget("WB_CoinFlipResult_C", true) then return {screen = "COIN_RESULT"} end
    local coin = visible_widget("WB_CoinFlip_C", true)
    local choice_w = find_visible_choice_widget()
    if coin then return {screen = "COIN_FLIP", widget = coin} end
    local before_w = find_visible_before_start_widget()
    if before_w then
        -- The same HandCardsWidget presents both 对决 and 弃牌. Extra cards alone
        -- can also occur mid-draw, before the director has opened discard mode.
        if in_discard_mode(before_w) then
            return {screen = "DISCARD", widget = before_w}
        end
        return {screen = "BEFORE_START", rerollCost = 0, canReroll = false, widget = before_w}
    end
    if choice_w then
        local fam_full = false
        if mgs and mgs:IsValid() then
            local ok, res = quiet_try(function() return mgs:IsFamRuleGaugeFull() end)
            if ok and type(res) == "boolean" then fam_full = res end
        end
        local left_btn = nil
        quiet_try(function() left_btn = choice_w.NavButtonLeft end)
        local can_left = true
        if left_btn and left_btn:IsValid() then
            can_left = left_btn:IsVisible() and left_btn:GetIsEnabled()
        end
        return {
            screen = fam_full and "FAM_RULE" or "DRINK_DECK",
            canReroll = can_left,
            widget = choice_w
        }
    end
    return {screen = "NONE", rerollCost = 0, canReroll = false, widget = nil}
end

function card_phase_ended(mgs, glasses, meta)
    if not meta or meta.screen ~= "NONE" or not glasses or #glasses == 0 then return false end
    if runtime.pending_cmd and runtime.pending_cmd.type == "PLAY_CARD"
        and runtime.pending_cmd.stage and runtime.pending_cmd.stage ~= "DONE" then return false end
    local tc = nil
    quiet_try(function() tc = mgs.TrickCancelSkillItem end)
    if tc ~= nil and tc:IsValid() then return false end
    for _, cup in ipairs(glasses) do
        if not cup.hidden and glass_can_select(cup.actor) then return true end
    end
    return false
end

function read_choice_left_cost(choice_w, mgs, fam_full)
    local count = fam_full and runtime.fam_reroll_count or runtime.drink_reroll_count
    local visible, shown = quiet_try(function() return choice_w.Hand_money_coin:IsVisible() end)
    local displayed
    if not (visible and shown == false and safe_bool(choice_w, "UseMoney", nil) == false) then
        for _, key in ipairs({"TextBox_UseCoin_Left_01", "TextBox_UseCoin_Left_00"}) do
            local ok, value = quiet_try(function()
                local box = choice_w[key]
                if not box:IsValid() or not box:IsVisible() then return end
                local text = box:GetText()
                if type(text) ~= "string" then text = text:ToString() end
                return tonumber(text:match("(%d+)"))
            end)
            if ok and value and (value > 0 or (visible and shown)) then
                displayed = value
                if value > 0 then break end
            end
        end
    end
    local subsystem
    local function quote(fn)
        local ok, value = quiet_try(fn)
        if ok and type(value) == "number" and value >= 0 then
            subsystem = math.max(subsystem or 0, value)
        end
    end
    if fam_full then
        quote(function() return mgs:GetCoinChangeFamRuleCost(count) end)
        quote(function() return mgs:GetFamRuleChangeCost() end)
    else
        quote(function() return mgs:GetRerollCost(count) end)
        -- A late attach can miss earlier clicks. Only commit a matching quote.
        if displayed and displayed > 0 and subsystem and subsystem < displayed
            and mgs and mgs:IsValid() then
            for k = count + 1, count + 6 do
                local ok, cost = quiet_try(function() return mgs:GetRerollCost(k) end)
                if ok and type(cost) == "number" and cost >= displayed then
                    runtime.drink_reroll_count, count, subsystem = k, k, cost
                    break
                end
            end
        end
    end
    -- Update Use Money Count changes text directly, leaving UseMoneyCount at zero.
    local field = safe_num(choice_w, "UseMoneyCount", -1)
    local cost = displayed or math.max(field, subsystem or 0)
    if count > 0 then
        cost = math.max(cost, subsystem or 0)
        if not fam_full and cost == 0 and not subsystem then
            cost = 10 * 2 ^ math.min(count - 1, 20)
        end
    end
    return math.floor(cost)
end

function start_choice_cooldown()
    runtime.choice_cooldown_until = os.clock() + (CHOICE_COOLDOWN_MS / 1000.0)
end

function is_choice_cooling_down()
    return os.clock() < (runtime.choice_cooldown_until or 0)
end

function update_choice(meta, mgs, round_num, turn_num, in_game, glasses, identities, coins)
    local changed = runtime.choice_round ~= round_num or runtime.choice_turn ~= turn_num
    if changed then runtime.screen_key = nil end
    runtime.choice_round, runtime.choice_turn = round_num, turn_num
    runtime.shuffled_key=tostring(round_num)..":"..tostring(turn_num)
    local screen = meta.screen
    if changed or screen ~= "FAM_RULE" then runtime.fam_reroll_count = 0 end
    -- A disabled choice widget can disappear for one poll during a reroll.
    if changed or not in_game or screen == "BEFORE_START" or screen == "DISCARD"
        or screen == "FAM_RULE" or card_phase_ended(mgs, glasses, meta) then
        runtime.drink_reroll_count = 0
        runtime.drink_pool_signature, runtime.drink_reroll_pending = nil, nil
        runtime.drink_last_coins = nil
    end
    if screen == "DRINK_DECK" and in_game then
        -- Hash the active shelf independently of enumeration order.
        table.sort(identities)
        -- A bottle can disappear for a frame while the shelf is rebuilding.
        local signature = #identities == 3 and table.concat(identities, "|")
        local replaced = signature and runtime.drink_pool_signature
            and signature ~= runtime.drink_pool_signature
        local spent = coins and runtime.drink_last_coins and coins < runtime.drink_last_coins
        if (replaced or spent) and not runtime.drink_reroll_pending then
            runtime.drink_reroll_count = runtime.drink_reroll_count + 1
        end
        if signature then runtime.drink_pool_signature = signature end
        if coins then runtime.drink_last_coins = coins end
        if not is_choice_cooling_down() then runtime.drink_reroll_pending = nil end
    end
    if screen == "DRINK_DECK" or screen == "FAM_RULE" then
        meta.rerollCost = read_choice_left_cost(meta.widget, mgs, screen == "FAM_RULE")
    end
end

function active_nav_widget()
    local visible
    for _, w in ipairs(FindAllOf("UINavWidget") or {}) do
        local ok, name, viewport = quiet_try(function()
            if w:IsValid() and w:IsVisible() then
                return w:GetClass():GetFName():ToString(), w:IsInViewport()
            end
        end)
        if ok and name then
            if viewport then return name end
            visible = visible or name
        end
    end
    return visible
end

-- Blueprint event inputs vary between builds. Preserve nil slots in the argument list.
local function press_widget_event(widget, button, fn_name)
    local fn = widget[fn_name]
    if not fn then error("Missing widget function " .. tostring(fn_name)) end
    local args, count = {}, 0
    fn:ForEachProperty(function(prop)
        local kind = prop:GetClass():GetFName():ToString()
        local name = prop:GetFName():ToString()
        if name == "ReturnValue" then return end
        count = count + 1
        if kind == "ObjectProperty" then
            if button and button:IsValid() and button:IsA(prop:GetPropertyClass()) then
                args[count] = button
            end
        elseif kind == "IntProperty" or kind == "ByteProperty" or kind == "EnumProperty" then
            args[count] = 0
        elseif kind == "BoolProperty" then
            args[count] = false
        else
            error("Unsupported press input " .. kind .. " " .. name)
        end
    end)
    if count==0 and defer_ui(widget,fn_name) then return end
    return widget:CallFunction(fn, table.unpack(args, 1, count))
end

function is_pause_or_setting_open()
    local us = FindFirstOf("BCS_UserSettingsSubsystem")
    if not us or not us:IsValid() then return false end
    local ok1, s_open = quiet_try(function() return us:IsSettingMenuOpen() end)
    if ok1 and s_open == true then return true end
    local ok2, g_open = quiet_try(function() return us:IsGameMenuOpen() end)
    if ok2 and g_open == true then return true end
    return false
end

function dismiss_blocking_dialogs()
    if is_choice_cooling_down() then return false end
    local dialog_classes = {
        "WB_MainGame_FamTrickHelpDialog_C",
        "WB_SoulTrickHelpDialog_C"
    }
    for _, cls_name in ipairs(dialog_classes) do
        for _, dlg in ipairs(FindAllOf(cls_name) or {}) do
            if dlg:IsValid() and dlg:IsInViewport() and dlg:IsVisible() then
                start_choice_cooldown()
                -- Only these two help classes support the old navigation fallback.
                if not defer_ui(dlg,"Confirm") and not defer_ui(dlg,"OnReturn") then
                    dlg:ReturnToParent(false,0)
                end
                set_last_exec("关闭弹窗提示 (" .. cls_name .. ")")
                return true
            end
        end
    end
    return false
end

function trigger_choice_left(widget)
    if is_choice_cooling_down() or not widget or not widget:IsValid() then return false end
    local button = nil
    quiet_try(function() button = widget.NavButtonLeft end)
    if button and button:IsValid() and (not button:IsVisible() or not button:GetIsEnabled()) then
        return false
    end
    start_choice_cooldown()
    local ok = route_call("WB_Choise_C." .. LEFT_PRESS, function()
        return press_widget_event(widget, button, LEFT_PRESS)
    end)
    if not ok and widget:IsValid() and widget:IsInViewport() and widget:IsVisible() then
        local ok2 = route_call("ChobiChoiceLeft()", function() return widget:ChobiChoiceLeft() end)
        if ok2 then return true end
        return route_call("OnPressedLeft:Broadcast()", function() return widget.OnPressedLeft:Broadcast() end)
    end
    return ok
end

function trigger_choice_right(choice_meta)
    if is_choice_cooling_down() then return false end
    local widget = find_visible_choice_widget()
    if widget then
        local button = nil
        quiet_try(function() button = widget.NavButtonRight end)
        if not button or not button:IsValid() or (button:IsVisible() and button:GetIsEnabled()) then
            start_choice_cooldown()
            local ok = route_call("WB_Choise_C." .. RIGHT_PRESS, function()
                return press_widget_event(widget, button, RIGHT_PRESS)
            end)
            if not ok and widget:IsValid() and widget:IsInViewport() and widget:IsVisible() then
                local ok2 = route_call("ChobiChoiceRight()", function() return widget:ChobiChoiceRight() end)
                if not ok2 then
                    route_call("OnPressedRight:Broadcast()", function() return widget.OnPressedRight:Broadcast() end)
                end
            end
            local screen = choice_meta and choice_meta.screen or "DRINK_DECK"
            if screen == "FAM_RULE" then
                set_last_exec("混沌诡计：确认接受女神规则并继续")
            else
                set_last_exec("确认酒单：点击右侧「就是它了」")
            end
            return true
        end
    end

    local w = find_visible_before_start_widget()
    if w and not in_discard_mode(w) then
        start_choice_cooldown()
        -- This zero-argument Blueprint removes the hand overlay. Calling it
        -- during Slate's widget traversal can stall that traversal. Let the
        -- world timer manager invoke the widget itself on the next game frame.
        -- No Lua callback or registry reference is passed to the timer.
        local ok = route_call("WB_MainGame_BeforeStart_V2_C." .. BEFORE_START_RIGHT, function()
            local system = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
            return system:K2_SetTimer(w, BEFORE_START_RIGHT, 0.001, false, false, 0, 0)
        end)
        if not ok then return false end
        set_last_exec("进入选杯：点击右侧「对决」")
        return true
    end
    return false
end
end
