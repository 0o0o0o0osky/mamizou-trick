-- Public members belong to the current bridge build only.
return function(_ENV)
local LAST_PAYLOAD = ""
local drinking_deal

local function proof(n)
    return math.max(-99,math.min(99,(math.modf(n))))
end

local function drink_alcohol(mgs, data)
    local raw = safe_num(data, "Alcohol", nil)
    if raw == nil then return end
    local read, blessed = quiet_try(function() return mgs:GetBlessedAlcohol(data) end)
    -- The native shelf getter adds only unapplied blessings. In particular,
    -- an already tripled, blessed draw must not be multiplied again.
    if safe_num(data,"FinalAlcohol",nil)~=nil and read and type(blessed)=="number" then
        return raw,1,proof(blessed)
    end
    local applied = safe_num(data, "AppliedBlessingCount", 0)
    local applied_multiplier = 2 ^ math.min(52, math.max(0, applied))
    local base = safe_num(data, "DefaultAlcohol", nil)
    local id = safe_num(data, "DrinkID", nil)
    local ok, count = quiet_try(function() if id then return mgs:GetDrinkBlessingCount(id) end end)
    local deck_multiplier = 2 ^ math.min(52, ok and type(count) == "number" and math.max(0, count) or 0)
    local multiplier = math.max(applied_multiplier, deck_multiplier)
    -- A runtime copy may already hold the effective value even when only the
    -- deck exposes the count. Recover capped draws from the base, never by division.
    if base and applied > 0 and (raw == base * applied_multiplier
        or raw == math.min(99, base * applied_multiplier)) then
        raw = base
    elseif base and deck_multiplier > 1 and read and blessed == raw
        and raw == math.min(99, base * deck_multiplier) then
        raw = base
    end
    if read and type(blessed) == "number" and blessed ~= math.min(99, raw * multiplier)
        and blessed == math.min(99, raw * applied_multiplier) then
        multiplier = applied_multiplier
    end
    return raw, multiplier, proof(raw * multiplier)
end

local function read_drink_shelf(mgs, pool, identities)
    local entries = {}
    local function add(data, actor)
        local raw, _, effective = drink_alcohol(mgs, data)
        if raw == nil then return end
        local ok, name = quiet_try(function()
            return (actor and actor:GetFullName() .. ":" or "") .. data:GetFullName()
        end)
        table.insert(entries, {alcohol = effective, identity = (ok and name or "") .. ":" .. effective,
            drink = safe_num(data,"DrinkID",0)})
    end
    local ok = quiet_try(function()
        mgs.DrinkDeck:ForEach(function(_, elem) add(elem:get()) end)
    end)
    if not ok or #entries ~= 3 then
        entries = {}
        for _, actor in ipairs(FindAllOf("BP_Drink_C") or {}) do
            if actor and actor:IsValid() and not safe_bool(actor, "bHidden", false) then
                add(actor.DrinkData, actor)
            end
        end
    end
    local drinks={}
    for i = math.max(1, #entries - 2), #entries do
        local entry = entries[i]
        drinks[entry.drink]=true
        table.insert(pool, entry.alcohol)
        table.insert(identities, entry.identity)
    end
    return drinks
end

function build_live_state_json(glasses, choice_meta)
    local mgs = FindFirstOf("BCS_MainGameSubsystem")
    local prog = FindFirstOf("BCS_PlayerProgressSubsystem")
    local player = FindFirstOf("BP_Drinker_Player_C")
    local goddess = FindFirstOf("BP_BT0000_C")

    local in_game_phase = safe_bool(mgs, "bIsGamePhase", false)
    local phase = in_game_phase and "SHOWDOWN" or "EXPLORATION_OR_MENU"

    local live_coins = safe_num(prog, "CurrentCoins", nil)
    local coins = live_coins or 0
    local candles = safe_num(prog, "CurrentLP", 0)
    local round_num = challenge_round(prog) or safe_num(prog, "CurrentRound", 1)
    local turn_num = safe_num(mgs, "CurrentTurn", 0) + 1

    local p_status = (player and player:IsValid()) and player.DrinkerStatus or nil
    local g_status = (goddess and goddess:IsValid()) and goddess.DrinkerStatus or nil

    local p_drunk = safe_num(p_status, "AlcoholCurrent", 0)
    local p_max = safe_num(p_status, "AlcoholMax", 26)
    local g_drunk = safe_num(g_status, "AlcoholCurrent", 0)
    local g_max = safe_num(g_status, "AlcoholMax", 30)

    local meta = choice_meta or {screen = "NONE", rerollCost = 0, canReroll = false}
    local screen = meta.screen
    local ended = card_phase_ended(mgs, glasses, meta)
    local deal = tostring(round_num) .. ":" .. tostring(turn_num)
    -- card_phase_ended detects the input window. The card phase stays over
    -- when that window closes for the drink animation and Fam's selection.
    if not in_game_phase or screen ~= "NONE" or drinking_deal ~= deal then
        drinking_deal = nil
    end
    local turn = "PLAYER"
    local pair_resolving = os.clock() < (runtime.pair_until or 0)
    if screen == "NONE" and (ended or drinking_deal == deal or pair_resolving) then
        drinking_deal = deal
        ended = true
        turn = "GODDESS"
        -- A cup can remain selectable while Fam takes over after DOUBLE_DRINK.
        -- Outside all_endings the scene is unobserved, so retain actor detection.
        if not pair_resolving and (runtime.waiting_glass == nil
            or (runtime.waiting_glass and runtime.glass_request)) then
            for _, cup in ipairs(glasses) do
                if not cup.hidden and glass_can_select(cup.actor) then
                    turn = "PLAYER"
                    break
                end
            end
        end
    end
    if not in_game_phase or screen == "DRINK_DECK" or screen == "FAM_RULE" then
        runtime.shuffled_deal, runtime.bell_chance, runtime.kiss = nil, nil, nil
    elseif screen == "BEFORE_START" or screen == "DISCARD" or screen == "COIN_FLIP" or ended then
        runtime.shuffled_deal = deal
    elseif screen == "NONE" and runtime.shuffled_deal ~= deal then
        for _, cup in ipairs(glasses) do
            if not cup.hidden and glass_can_select(cup.actor) then
                runtime.shuffled_deal = deal
                break
            end
        end
    end
    local reveal_allowed = screen ~= "DRINK_DECK" and runtime.shuffled_deal == deal

    local pool, identities, cup_entries, oracle_vals = {}, {}, {}, {}
    local active_glasses = in_game_phase and glasses or {}
    local shelf
    if in_game_phase and (#glasses == 0 or screen == "DRINK_DECK") then
        shelf=read_drink_shelf(mgs, pool, identities)
        -- During deck selection a complete shelf supersedes the previous deal's
        -- fading actors. Never mix bottle values with positional glass values.
        if #pool == 3 then active_glasses = {}
        elseif #glasses > 0 then pool = {} end
    end
    for _, cup in ipairs(active_glasses) do
        if cup.hidden then
            table.insert(cup_entries, '{"knownValue": null, "consumed": true}')
            table.insert(oracle_vals, "null")
        else
            -- PreviewAlcoholDelta starts with runtime Alcohol (including draw
            -- effects), then applies the glass multiplier before actor effects.
            -- Older assets lacking the result fields need blessing recovery.
            local raw, multiplier, effective
            if safe_num(cup.data,"FinalAlcohol",nil)~=nil then
                raw=safe_num(cup.data,"Alcohol",nil)
                multiplier,effective=1,proof(raw)
            else
                raw,multiplier,effective=drink_alcohol(mgs,cup.data)
                if not runtime.ORACLE_MODE then raw,multiplier=effective,1 end
            end
            assert(raw ~= nil, "Live DrinkData has no Alcohol")
            -- A player's blessing belongs to the glass, independent of
            -- Fam's deck blessing. Never disclose a hidden base by position.
            local ok,factor=quiet_try(function() return cup.actor.EffectToDrink.Multiplier end)
            if ok and type(factor)=="number" and factor>1 then
                multiplier=multiplier*factor
                effective=proof(effective*factor)
            end
            -- OpenToPlayer runs during the showcase too. Wait for post-shuffle input.
            local known = reveal_allowed and safe_bool(cup.actor, "bIsOpenedToPlayer", false)
            if known then
                local id=safe_num(cup.data,"DrinkID",0)
                local extra=(id==70 or id==90 or id==100 or id==120) and (', "drinkId": '..id) or ""
                table.insert(cup_entries, string.format('{"knownValue": %d%s}', math.floor(effective),extra))
            else
                table.insert(pool, raw)
                table.insert(cup_entries, multiplier > 1
                    and string.format('{"knownValue": null, "multiplier": %d}', math.floor(multiplier))
                    or '{"knownValue": null}')
            end
            table.insert(oracle_vals, tostring(math.floor(raw)))
        end
    end
    table.sort(pool)
    -- Only use the visible shelf, never the position of a shuffled drink.
    if screen=="DRINK_DECK" and #identities==3 and #pool==3 then
        local target=outside_ending()
        local seek=target==2 or target==3 or target==4 or target==5 or target==7 or target==9 or target==10 or target==11
        local ids={}
        for id in pairs(shelf) do table.insert(ids,id) end
        table.sort(ids)
        meta.shelf=table.concat(ids,",")
        -- 70 and 90 are public skill draws. 100 grants Reset, not Cool Off.
        -- Base drinks can draw cooling cards, including on low-value shelves.
        local needKiss=target==9 or target==10
        if needKiss and runtime.guard_inputs and prog.CurrentSkillItems then
            local soul=FindFirstOf("BCS_SoulSubsystem")
            if (soul and soul:IsValid() and soul:HasKeyItem(FName("KEY_GODDESS_FRAGMENT")))
                or mgs:WasTrickUsedThisRound(9) then needKiss=false end
            if needKiss then
                prog.CurrentSkillItems:ForEach(function(_,elem)
                    if safe_num(elem:get(),"SkillItemID",0)==9 then needKiss=false end
                end)
            end
        end
        local useful=shelf[90] or (shelf[70] and needKiss) or (shelf[50] and not seek)
        -- Campaign mode owns this widget even when the web client has
        -- no outstanding command. Check every complete public shelf.
        meta.lethalShelf=target and target~=1 and target~=5 and p_max>p_drunk
            and pool[1]>=p_max-p_drunk
        if target==5 and candles>0 and p_max>p_drunk then
            local boost=false
            if p_drunk>=10 and prog.CurrentSkillItems then
                prog.CurrentSkillItems:ForEach(function(_,elem)
                    if safe_num(elem:get(),"SkillItemID",0)==4 then boost=true end
                end)
            end
            meta.stairMiss=not boost and p_max-p_drunk<=8 and pool[3]<p_max-p_drunk+10
        end
        meta.lightShelf=target~=6 and not useful and pool[3]<9
            and (pool[2]<=1 and pool[3]<=5 or seek and p_max-p_drunk>10)
        if target==6 and p_max>p_drunk then
            local need=2-p_drunk
            local missed=p_max==3 and need>0 and pool[1]~=need and pool[2]~=need and pool[3]~=need
            meta.coolingMiss=p_max<=6 and (missed or pool[3]>=p_max)
            meta.heavyShelf=not shelf[100] and pool[1]+pool[2]+pool[3]>27
        end
        if seek and target~=5 and p_max-p_drunk<=10 then
            meta.lightShelf=pool[1]>=p_max-p_drunk or (pool[2]>=p_max-p_drunk and pool[1]>0)
        end
    end

    if #cup_entries == 0 and #pool > 0 then
        for _ = 1, #pool do
            table.insert(cup_entries, '{"knownValue": null}')
            table.insert(oracle_vals, "null")
        end
    end

    local hand_entries = collect_live_hand(prog, nil, not in_game_phase, in_game_phase and mgs, screen == "BEFORE_START")
    local count_ok, count = quiet_try(function() return #mgs.PlayerDrinksPlayedThisRound end)
    local history = count_ok and string.format('"drinksThisRound": %d, ', count) or ""

    if runtime.bell_chance and ended and #glasses == 3 then
        history = history .. '"bellChance": ' .. runtime.bell_chance .. ', '
    end
    if runtime.kiss and ended then history=history..'"kiss": true, ' end

    local oracle_json = runtime.ORACLE_MODE
        and ('{"enabled": true, "cupValues": [' .. table.concat(oracle_vals, ", ") .. ']}')
        or '{"enabled": false}'

    update_choice(meta, mgs, round_num, turn_num, in_game_phase, glasses, identities, live_coins)
    meta.rescueShelf=(meta.lethalShelf or meta.stairMiss and meta.rerollCost<=35 and runtime.drink_reroll_count<3
        or meta.coolingMiss and meta.rerollCost<=65 and runtime.drink_reroll_count<3
        or meta.heavyShelf and coins>=100 and meta.rerollCost<=15 and runtime.drink_reroll_count==0)
        and meta.rerollCost<=coins
    if meta.lightShelf and meta.rerollCost~=0 and coins<500 then meta.lightShelf=false end
    local fam, modifiers
    if in_game_phase then fam,modifiers=fam_state_json(mgs,meta,coins) end
    local meta_json = string.format(
        '{"screen": "%s", "rerollCost": %d, "canReroll": %s, "rerolledCount": %d}',
        meta.screen or "NONE", math.floor(meta.rerollCost or 0),
        meta.canReroll and "true" or "false",
        meta.screen == "FAM_RULE" and runtime.fam_reroll_count or runtime.drink_reroll_count
    )
    if screen=="DRINK_DECK" and #identities==3 and shelf and shelf[90] then
        meta_json = meta_json:sub(1, -2) .. ', "hasBlessingDrink": true}'
    end
    if screen=="DRINK_DECK" and #identities==3 and shelf and shelf[100] then
        meta_json = meta_json:sub(1, -2) .. ', "hasResetDrink": true}'
    end
    local exec_json = '"' .. json_escape(runtime.LAST_EXEC_MSG) .. '"'

    if not in_game_phase then
        local level = safe_num(prog, "CurrentPlayerLevel", nil)
        local maximum = safe_num(player, "MaxAlcohol", nil) or safe_num(player, "PlayerAlcoholMax", nil)
            or safe_num(prog, "MaxAlcohol", nil) or safe_num(prog, "PlayerAlcoholMax", nil)
            or safe_num(p_status, "AlcoholMax", nil)
        local ok, widget = quiet_try(active_nav_widget)
        local widget_json = ok and widget and ('"' .. json_escape(widget) .. '"') or "null"
        meta_json = meta_json:sub(1, -2) .. ', "activeWidget": ' .. widget_json .. '}'
        return string.format([[{
  "schemaVersion": 1,
  "timestamp": %d,
  "source": "ue4ss-bacchus-v26",
  "phase": "%s",
  "lastExec": %s,
  "outOfMatch": %s,
  "choiceMeta": %s,
  "oracle": %s,
  "state": {
    "hand": [%s],
    "coins": %d,
    "candles": %d,
    "round": %d,
    "playerLevel": %s,
    "player": { "maxDrunkenness": %s }
  }
}]], os.time(), phase, exec_json, outside_json(prog,in_game_phase,glasses), meta_json, oracle_json, table.concat(hand_entries, ", "),
            math.floor(coins), math.floor(candles), math.floor(round_num),
            level and tostring(math.floor(level)) or "null",
            maximum and tostring(math.floor(maximum)) or "null")
    end

    return string.format([[{
  "schemaVersion": 1,
  "timestamp": %d,
  "source": "ue4ss-bacchus-v26",
  "phase": "%s",
  "lastExec": %s,
  "outOfMatch": %s,
  "choiceMeta": %s,
  "oracle": %s,
  "state": {
    "turn": "%s",
    "cardPhaseEnded": %s,
    "player": { "drunkenness": %d, "maxDrunkenness": %d },
    "goddess": { "drunkenness": %d, "maxDrunkenness": %d },
    "cups": [%s],
    "remainingPool": %s,
    %s"hand": [%s],
    "coins": %d,
    "candles": %d,
    "round": %d,
    "match": %d,
    "modifiers": [%s]
  }
}]],
        os.time(), phase, exec_json, outside_json(prog,in_game_phase,glasses), meta_json, oracle_json,
        turn, tostring(ended),
        math.floor(p_drunk), math.floor(p_max),
        math.floor(g_drunk), math.floor(g_max),
        table.concat(cup_entries, ", "),
        json_int_array(pool),
        fam .. history, table.concat(hand_entries, ", "),
        math.floor(coins), math.floor(candles), math.floor(round_num), math.floor(turn_num), modifiers
    )
end

function export_live_state(force, raw)
    local glasses, choice_meta
    local ok, payload = checked("Build live state", function()
        local mgs = FindFirstOf("BCS_MainGameSubsystem")
        glasses = get_live_glasses()
        observe_scene(mgs, glasses, raw)
        choice_meta = detect_choice_meta(mgs)
        return build_live_state_json(glasses, choice_meta)
    end)
    if not ok then return end
    local sig = string.gsub(payload, '"timestamp": %d+,', '"timestamp": 0,')
    if force or sig ~= LAST_PAYLOAD or os.time() - (runtime.last_write_time or 0) >= 4 then
        if write_file(STATE_FILE, payload) then
            LAST_PAYLOAD = sig
            runtime.last_write_time = os.time()
            if force then log_msg("Exported live state.json v26 (oracle=" .. tostring(runtime.ORACLE_MODE) .. ")") end
        end
    end
    return glasses, choice_meta
end
end
