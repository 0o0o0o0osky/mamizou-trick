-- Public members belong to the current bridge build only.
return function(_ENV)
local function requested_pace_sec(raw)
    local ms = tonumber(raw:match('"paceMs"%s*:%s*(%d+)')) or 1800
    return math.max(0, math.min(ms, 5000)) / 1000.0
end

function cup_ready(cmd)
    return os.clock() - (cmd.last_step_clock or runtime.screen_entered_at)
        >= math.max(0.2, runtime.pace_sec * 0.65)
end

local function requested_coin_face(raw)
    local face = raw:match('"coinFace"%s*:%s*"([A-Z]+)"')
    if face == "HEAVEN" or face == "HELL" then return face end
    return "RANDOM"
end

local function effective_coin_face(raw)
    return (runtime.trick_coin and os.time() <= runtime.trick_coin.expires and runtime.trick_coin.face)
        or requested_coin_face(raw)
end

-- WB_CoinFlip_C exposes a frame query, not a CurrentFace enum. This is the
-- same query used by GA_SkillEffect_SelectGlass_ChangeDrinkByCoinflip_C.
local function current_coin_face(widget)
    local ok, front = quiet_try(function()
        return widget:CallFunction(widget["IsCurrentFront?"])
    end)
    if ok and type(front) == "boolean" then return front and "HEAVEN" or "HELL" end
end

local function input_locked()
    local lock = FindFirstOf("BCS_InputLockSubsystem")
    return lock and lock:IsValid() and lock:IsInputLocked()
end

local function coin_input_ready(widget)
    if input_locked() then return false end
    local button = widget.Button_24
    return widget:GetIsEnabled() and button and button:IsValid()
        and button:IsVisible() and button:GetIsEnabled()
end

-- Button_24 forwards to an unbound widget delegate. The skill actually waits
-- on an ability task. Never advance another dialogue's input task.
local COIN_SKILL = "GA_SkillEffect_SelectGlass_ChangeDrinkByCoinflip_C"
local MAX_COIN_ATTEMPTS = 4
local COIN_RETRY_SEC = 0.45

local function coin_input_task(address)
    for _, task in ipairs(FindAllOf("BCS_AbilityTask_WaitNextInput") or {}) do
        local owner = task:IsValid() and task.Ability
        if owner and owner:IsValid() and owner:GetClass():GetFName():ToString() == COIN_SKILL then
            local coin = owner["WB CoinFlip"]
            if coin and coin:IsValid() and coin:GetAddress() == address then
                local bindings = task.OnNext:GetBindings() or {}
                local listener = bindings[1]
                if #bindings == 1 and listener.Object and listener.Object:IsValid()
                    and listener.Object:GetAddress() == owner:GetAddress()
                    and listener.FunctionName:ToString():match("^OnNext_") then
                    return task
                end
            end
        end
    end
end

local function time_coin_stop(widget, raw)
    local address, now = widget:GetAddress(), os.clock()
    local attempt = runtime.coin_attempt
    if not attempt or attempt.address ~= address then
        attempt = {address = address, count = 0, next_at = now}
        runtime.coin_attempt = attempt
    end
    if attempt.count >= MAX_COIN_ATTEMPTS or now < attempt.next_at
        or not coin_input_ready(widget) then return end
    local task = coin_input_task(address)
    if not task then return end -- Main-game animation resolves itself.
    local target = effective_coin_face(raw)
    local face = current_coin_face(widget)
    if target ~= "RANDOM" and face ~= target then return end

    -- Count dispatches even on Lua failure. A void return is not an acknowledgement.
    attempt.count = attempt.count + 1
    attempt.next_at = now + COIN_RETRY_SEC
    local ok = route_call("WaitNextInput.OnNext #" .. attempt.count
        .. " target=" .. target .. " face=" .. tostring(face), function()
        return task.OnNext:Broadcast()
    end)
    if ok then
        local msg = target == "RANDOM" and "抛硬币：自动点击停币" or "天堂地狱：卡时机停币"
        set_last_exec(msg .. " (" .. target .. ")")
    end
end

function poll_bridge_command(glasses, choice_meta, raw)
    if not automation_allowed() then
        runtime.pending_cmd, runtime.coin_attempt, runtime.trick_coin = nil, nil, nil
        runtime.screen_key = nil
        return
    end
    local screen = choice_meta and choice_meta.screen or "NONE"
    local widget = choice_meta and choice_meta.widget
    local key = screen .. ":" .. tostring(widget and widget:GetAddress() or 0)
    if runtime.screen_key ~= key then
        runtime.screen_key, runtime.screen_entered_at = key, os.clock()
        runtime.shared_accepted=nil
        runtime.discard_selected_at = nil
        if runtime.pending_cmd then runtime.pending_cmd.focused_card = nil end
    end
    if not choice_meta or choice_meta.screen ~= "COIN_FLIP" then runtime.coin_attempt = nil end
    raw = raw or read_file(COMMAND_FILE)
    if not raw or not raw:find("}%s*$") then return end
    if not raw:find('"enabled"%s*:%s*true') then
        runtime.trick_coin = nil
        runtime.pending_cmd = nil
        return
    end

    runtime.pace_sec = requested_pace_sec(raw)
    local cmd_id = raw:match('"commandId"%s*:%s*(%d+)')
    if runtime.startup_command and cmd_id == runtime.startup_command then return end
    runtime.startup_command = nil
    if runtime.pending_cmd and runtime.pending_cmd.type == "QUIT_TO_TITLE" then
        runtime.LAST_COMMAND_ID = cmd_id
        return retreat(runtime.pending_cmd, choice_meta)
    end
    if raw:find('"QUIT_TO_TITLE"') and cmd_id == runtime.LAST_COMMAND_ID then return end
    if runtime.trick_coin and (os.time() > runtime.trick_coin.expires or
        (choice_meta and choice_meta.screen == "COIN_RESULT")) then runtime.trick_coin = nil end
    -- A modal can open after the triggering command has already been consumed.
    if choice_meta and (choice_meta.screen == "COIN_FLIP" or choice_meta.screen == "COIN_RESULT") then
        runtime.pending_cmd = nil
        runtime.LAST_COMMAND_ID = cmd_id or runtime.LAST_COMMAND_ID
        if choice_meta.screen == "COIN_FLIP" and not is_pause_or_setting_open() then
            time_coin_stop(widget, raw)
        end
        return
    end
    -- The skill starts its flip after the glass selection animation. Discard
    -- recommendations issued in this gap instead of selecting a second glass.
    if runtime.trick_coin and screen == "NONE" and not raw:find('"QUIT_TO_TITLE"') then
        runtime.pending_cmd = nil
        runtime.LAST_COMMAND_ID = cmd_id or runtime.LAST_COMMAND_ID
        return
    end
    -- Select(Player) has already consumed the drink command. Discard is a
    -- mandatory follow-up even with no new action or glasses on the table.
    if choice_meta and choice_meta.screen == "DISCARD" then
        runtime.pending_cmd = nil
        runtime.LAST_COMMAND_ID = cmd_id or runtime.LAST_COMMAND_ID
        if not is_pause_or_setting_open() and not dismiss_blocking_dialogs() then
            discard_overflow(choice_meta.widget, raw:match('"mode"%s*:%s*"([A-Z_]+)"'))
        end
        return
    end
    local raw_action = raw:match('"type"%s*:%s*"([A-Z_]+)"')
    -- A card animation may briefly expose selectable actors. Only a fresh
    -- recommendation from the new window may end a hand or drink a cup.
    if runtime.guard_inputs and not (runtime.pending_cmd and runtime.pending_cmd.stage) then
        -- A long tick gap can skip the trick selection script frame.
        local can_play = screen == "BEFORE_START" and (runtime.waiting_hand or
            (widget and widget:IsValid() and widget:IsVisible() and widget:GetIsEnabled()
                and os.clock() - (runtime.screen_entered_at or 0) >= 1.5 and not input_locked()))
        local can_drink=screen=="NONE" and runtime.waiting_glass and os.clock()>(runtime.pair_until or 0)
        if not can_play and not can_drink then
            runtime.pending_cmd=nil
            runtime.LAST_COMMAND_ID=cmd_id
            raw_action=nil
        elseif runtime.pending_cmd and runtime.pending_cmd.origin~=screen then
            runtime.pending_cmd=nil
        end
    end
    if not cmd_id and screen ~= "FAM_RULE" and screen ~= "DRINK_DECK" then return end

    -- Web refreshes may issue another recommendation while a card is targeting.
    if runtime.pending_cmd and not runtime.pending_cmd.stage and not runtime.pending_cmd.reason
        and (screen ~= "BEFORE_START" or is_choice_cooling_down()) then
        runtime.pending_cmd.started = nil
    end
    if runtime.pending_cmd and (runtime.pending_cmd.stage or runtime.pending_cmd.reason) and raw_action ~= "QUIT_TO_TITLE" then
        runtime.LAST_COMMAND_ID = cmd_id
    elseif cmd_id and cmd_id ~= runtime.LAST_COMMAND_ID and raw_action then
        local action_type = raw_action
        runtime.LAST_COMMAND_ID = cmd_id
        local cup_idx = tonumber(raw:match('"cupIndex"%s*:%s*(%d+)'))
        local fb_idx = tonumber(raw:match('"fallbackCupIndex"%s*:%s*(%d+)'))
        local card_id = raw:match('"cardId"%s*:%s*"([A-Z_]+)"')
        local hand_idx = tonumber(raw:match('"handIndex"%s*:%s*(%d+)'))
        local targets = {}
        local values = raw:match('"targets"%s*:%s*%[([^%]]*)%]') or ""
        local coin_face = requested_coin_face(raw)
        if card_id == "HEAVEN_HELL" then
            local aim = values:match("^%s*%d+%s*,%s*([01])%s*$")
            if aim then coin_face = aim == "0" and "HEAVEN" or "HELL" end
        end
        for value in (values .. ","):gmatch("([^,]*),") do
            if #targets >= (trick_cups[card_id] or 0) then break end
            local index = tonumber(value:match("^%s*(%d+)%s*$"))
            if not index then break end
            table.insert(targets, index + 1)
        end
        local card_name
        for _, entry in pairs(skills) do
            if entry[1] == card_id then card_name = entry[2] end
        end
        runtime.pending_cmd = {
            origin = screen,
            coin_face = coin_face,
            hand_index = hand_idx and hand_idx + 1,
            targets = targets, cups = {}, step = 1,
            card_name = card_name,
            type = action_type,
            cup_index = cup_idx and (cup_idx + 1) or nil,
            fallback_index = fb_idx and (fb_idx + 1) or 1,
            card_id = card_id
        }
        log_msg("[后台直连托管] Command #" .. cmd_id .. " type=" .. tostring(action_type)
            .. " cup=" .. tostring(runtime.pending_cmd.cup_index) .. " fb=" .. tostring(runtime.pending_cmd.fallback_index))
    end

    if not runtime.pending_cmd and screen ~= "FAM_RULE" and screen ~= "DRINK_DECK" then return end

    if runtime.pending_cmd and runtime.pending_cmd.type == "QUIT_TO_TITLE" then
        return retreat(runtime.pending_cmd, choice_meta)
    end

    -- Respect user opening Settings / Game Pause menu
    if is_pause_or_setting_open() then
        return
    end

    -- Auto-close tutorial / FamTrick help popups
    if dismiss_blocking_dialogs() then
        return
    end

    local outside = outside_settings(raw)
    local shared = screen == "FAM_RULE" or screen == "DRINK_DECK"
    if shared and runtime.guard_inputs and runtime.shared_accepted then return end
    local delay = outside and shared and math.max(runtime.pace_sec,0.3) or runtime.pace_sec
    local viewing = os.clock() - runtime.screen_entered_at < delay
    if screen == "FAM_RULE" then
        if viewing or is_choice_cooling_down() then return end
        local cost = choice_meta.rerollCost or 0
        local want_reroll_fam = not outside and raw_action == "REROLL_FAM_RULE"
        if runtime.guard_inputs and choice_meta.rules then
            want_reroll_fam=choice_meta.changeRule and runtime.changed_rule_deal~=runtime.shuffled_key
            log_msg("Fam suggestion "..choice_meta.rules.." cost="..cost.." change="..tostring(want_reroll_fam or false))
        end
        if want_reroll_fam and runtime.fam_reroll_count < 1 and choice_meta.canReroll then
            if trigger_choice_left(choice_meta.widget) then
                if runtime.guard_inputs then runtime.changed_rule_deal=runtime.shuffled_key end
                runtime.screen_entered_at = os.clock()
                runtime.fam_reroll_count = runtime.fam_reroll_count + 1
                runtime.pending_cmd = nil
                set_last_exec(string.format("混沌诡计：花费 %d 硬币点击左侧「更改」换规则", cost))
                return
            end
        end
        runtime.shared_accepted=trigger_choice_right(choice_meta)
        return
    elseif screen == "DRINK_DECK" then
        if viewing or is_choice_cooling_down() then return end
        local id = cmd_id or raw
        local reroll = (runtime.pending_cmd and runtime.pending_cmd.type == "REROLL_DRINKS")
            or (not runtime.pending_cmd and raw_action == "REROLL_DRINKS" and runtime.drink_reroll_id ~= id)
        -- ICE can grant three free changes. Only request another after
        -- the shelf actually changed, within this deal's free allowance.
        local change=runtime.changed_deal
        local first=not change or change.deal~=runtime.shuffled_key
        local cheap=first and runtime.drink_reroll_count==0 and (choice_meta.rerollCost or 999)<=10
        local free=not first and change.count<3 and choice_meta.rerollCost==0
            and change.shelf~=runtime.drink_pool_signature and not is_choice_cooling_down()
        -- Identical replacement bottles can share a signature. A new
        -- quote or a settled payment also acknowledges the prior click.
        local fresh=first or change.shelf~=runtime.drink_pool_signature
            or (change.price and choice_meta.rerollCost>change.price)
            or (change.coins and runtime.drink_last_coins and runtime.drink_last_coins<change.coins)
        local rescue=outside=="all_endings" and choice_meta.rescueShelf and fresh
        local fast=runtime.drink_pool_signature and (rescue or
            runtime.guard_inputs and choice_meta.lightShelf and (cheap or free))
        if runtime.guard_inputs then
            log_msg("Shelf "..tostring(choice_meta.shelf).." deal="..tostring(runtime.shuffled_key)..
                " count="..runtime.drink_reroll_count.." cost="..tostring(choice_meta.rerollCost)..
                " change="..tostring(fast and choice_meta.canReroll or false))
        end
        if (fast or not outside and reroll) and choice_meta.canReroll and trigger_choice_left(choice_meta.widget) then
            if fast then
                runtime.changed_deal={deal=runtime.shuffled_key,shelf=runtime.drink_pool_signature,
                    price=choice_meta.rerollCost,coins=runtime.drink_last_coins,
                    count=first and 1 or change.count+1}
            end
            runtime.screen_entered_at = os.clock()
            runtime.drink_reroll_count = runtime.drink_reroll_count + 1
            runtime.drink_reroll_pending = true
            runtime.drink_reroll_id, runtime.pending_cmd = id, nil
            set_last_exec(string.format("换杯重刷：花费 %d 硬币点击左侧「更改」", choice_meta.rerollCost or 0))
            return
        end
        runtime.shared_accepted=trigger_choice_right(choice_meta)
        return
    end

    -- A zero-target trick can be played even with no live glasses.
    if runtime.pending_cmd.type == "PLAY_CARD" then
        if not runtime.pending_cmd.stage and not runtime.pending_cmd.reason and not is_choice_cooling_down()
            and card_phase_ended(FindFirstOf("BCS_MainGameSubsystem"), glasses, choice_meta) then
            return fallback_drink(runtime.pending_cmd, glasses, "已进入选杯阶段")
        end
        return play_card(runtime.pending_cmd, glasses, choice_meta)
    end

    if screen == "BEFORE_START" then
        if not viewing and trigger_choice_right(choice_meta) and runtime.guard_inputs then
            runtime.pending_cmd=nil
        end
        return
    end

    -- 2. If no live glasses yet, check if any choice/before-start prompt just appeared
    if #glasses == 0 then
        trigger_choice_right(choice_meta)
        return
    end

    -- 3. Live glasses on table: execute DRINK
    if runtime.pending_cmd.type == "DRINK" then
        if not cup_ready(runtime.pending_cmd) then return end
        local idx = runtime.pending_cmd.cup_index or 1
        if not glasses[idx] then idx = 1 end
        if glasses[idx] then
            select_glass(glasses, idx)
        end
    end
end
end
