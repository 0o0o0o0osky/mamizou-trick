-- Public members belong to the current bridge build only.
return function(_ENV)
local function actor_xy(actor)
    local ok, x, y = quiet_try(function()
        local loc = actor:K2_GetActorLocation()
        return loc.X, loc.Y
    end)
    if ok and type(x) == "number" and type(y) == "number" then return x, y end
end

local function table_right()
    for _, class in ipairs({"BCS_PlayerController", "PlayerController"}) do
        local ok, camera = quiet_try(function() return FindFirstOf(class).PlayerCameraManager end)
        if ok and camera then
            local rotated, yaw = quiet_try(function() return math.rad(camera:GetCameraRotation().Yaw) end)
            if rotated then return -math.sin(yaw), math.cos(yaw) end
            local valid, rx, ry = quiet_try(function()
                local v = camera:GetActorRightVector()
                return v.X, v.Y
            end)
            if valid and type(rx) == "number" and type(ry) == "number" and rx*rx + ry*ry > 0 then
                return rx, ry
            end
        end
    end
    local px, py = actor_xy(FindFirstOf("BP_Drinker_Player_C"))
    local bx, by = actor_xy(FindFirstOf("BP_BT0000_C"))
    if px and bx then
        local dx, dy = bx - px, by - py
        local length = math.sqrt(dx*dx + dy*dy)
        if length > 0 then return -dy / length, dx / length end
    end
end

function get_live_glasses(probe)
    local visible_live = {}
    local all_live = {}
    local glasses = FindAllOf("BCS_Glass") or {}
    for _, g in ipairs(glasses) do
        local name, reason = "<invalid>", "invalid actor"
        if g and g:IsValid() then
            name = g:GetFullName()
            if name:find("MovieScene", 1, true) or name:find("LS_GlassShuffle", 1, true)
                or name:find("Default__", 1, true) then
                reason = "template"
            else
                local data = g.DrinkData
                if data and data:IsValid() then
                    local hidden = safe_bool(g, "bHidden", false)
                    local entry = {actor = g, data = data, name = name, hidden = hidden}
                    table.insert(all_live, entry)
                    if not hidden then
                        table.insert(visible_live, entry)
                        reason = "DrinkData valid (visible)"
                    else
                        reason = "DrinkData valid (bHidden=true, fading out)"
                    end
                else
                    reason = "invalid DrinkData"
                end
            end
        end
        if probe then table.insert(probe, name .. " | " .. reason) end
    end
    local chosen = (#visible_live > 0) and visible_live or all_live
    -- During round transitions, if >3 visible actors overlap momentarily, keep the newest 3.
    if #chosen > 3 then
        local trimmed = {}
        for i = #chosen - 2, #chosen do
            table.insert(trimmed, chosen[i])
        end
        chosen = trimmed
    end
    if #chosen > 0 then
        local rx, ry = table_right()
        local sortable = true
        for _, cup in ipairs(chosen) do
            cup.x, cup.y = actor_xy(cup.actor)
            if rx and cup.x then cup.horizontal = cup.x * rx + cup.y * ry
            else sortable = false end
        end
        if sortable then
            table.sort(chosen, function(a, b)
                if a.horizontal == b.horizontal then return a.name < b.name end
                return a.horizontal < b.horizontal
            end)
        end
        if probe then
            for i, cup in ipairs(chosen) do
                table.insert(probe, string.format("cup #%d %s X=%s Y=%s horizontal=%s", i,
                    cup.name, tostring(cup.x), tostring(cup.y), tostring(cup.horizontal)))
            end
        end
    end
    return chosen, #glasses
end

function glass_can_select(actor)
    local ok, selectable = quiet_try(function() return actor:CanSelect() end)
    return ok and selectable == true
end

-- SetSelectedActor may broadcast selection changes. End only stale hover,
-- preserving both Blueprint trick selections and native drinker selections.
function sync_glass_focus(glasses, target_actor)
    for _, cup in ipairs(glasses) do
        local g = cup.actor
        if g and g:IsValid() and g ~= target_actor and not cup.hidden
            and (safe_bool(g, "IsFocused", false) or safe_bool(g, "bIsFocusing", false))
            and not safe_bool(g, "IsSelected", false) then
            quiet_try(function()
                if g:GetAddress() ~= target_actor:GetAddress() and not g:IsSelectedByDrinker() then
                    g:ReceiveActorEndCursorOver()
                end
            end)
        end
    end
end

function select_glass(glasses, index, note_prefix)
    local cup = glasses[index]
    local g = cup.actor
    if not g:IsValid() or not cup.data:IsValid() then return end
    if runtime.guard_inputs and os.clock()<(runtime.next_glass or 0) then return end
    local ok, can_select = checked("[后台直连托管] CanSelect() " .. cup.name, function() return g:CanSelect() end)
    if ok and can_select == false then
        if runtime.pending_cmd and not runtime.pending_cmd.waiting then
            log_msg("[后台直连托管] CanSelect()=false, checking choice/before-start screens before cup #" .. tostring(index))
            runtime.pending_cmd.waiting = true
        end
        trigger_choice_right({screen = "BEFORE_START"})
        return
    end

    -- Consume command once before dispatch so a void Select() never double-clicks.
    runtime.pending_cmd, runtime.bell_chance = nil, nil
    runtime.next_glass=os.clock()+1.3
    local player = FindFirstOf("BP_Drinker_Player_C")
    sync_glass_focus(glasses, g)
    local called, result = route_call("Select(Player) cup #" .. tostring(index), function() return g:Select(player) end)
    if (not called or result == false) and g:IsValid() then
        route_call("ReceiveActorOnClicked(LeftMouseButton)", function()
            return g:ReceiveActorOnClicked({KeyName = FName("LeftMouseButton")})
        end)
    end
    local prefix = note_prefix and (note_prefix .. " → ") or ""
    set_last_exec(prefix .. string.format("饮用 #%d 号酒杯", index))
end
end
