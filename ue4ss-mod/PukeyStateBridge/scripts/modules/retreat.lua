-- One owned pause menu and one exact title prompt per command.
return function(_ENV)
local function stop(reason)
    runtime.pending_cmd = nil
    set_last_exec("撤退已暂停：" .. reason .. "，请手动检查菜单")
end

local function start(cmd)
    if is_pause_or_setting_open() or visible_widget("WB_Setting_Confirm_C", true)
        or visible_widget("WB_GameMenu_C", true) then return stop("已有菜单打开") end
    local lock = FindFirstOf("BCS_InputLockSubsystem")
    if not lock or not lock:IsValid() or lock:IsInputLocked() then return end
    for _, opener in ipairs(FindAllOf("WB_GameMenu_OpenButton_C") or {}) do
        if opener:IsValid() and opener:IsVisible() and opener:GetIsEnabled() then
            cmd.stage, cmd.at = "OPENING", os.clock()
            cmd.attempts = cmd.attempts + 1
            -- Open outside Slate traversal. The timer calls only the native widget.
            local ok = route_call("QUIT_TO_TITLE OpenGameMenu", function()
                local sys = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
                return sys:K2_SetTimer(opener, "OpenGameMenu", 0.02, false, false, 0, 0)
            end)
            if not ok then stop("无法打开菜单") end
            return
        end
    end
    stop("未找到菜单按钮")
end

function retreat(cmd, meta)
    local now = os.clock()
    if not cmd.deadline then
        cmd.deadline, cmd.attempts = now + 10, 0
    end
    if now >= cmd.deadline then return stop("菜单响应超时") end
    -- A recommendation can outlive the snapshot that produced it.
    if meta and (meta.screen == "DISCARD" or (meta.screen == "DRINK_DECK" and meta.canReroll)) then
        return stop("选择阶段已变更")
    end
    if not cmd.stage then return start(cmd) end
    local elapsed = now - cmd.at
    if cmd.stage == "TITLE" and elapsed > 6 then return stop("菜单响应超时") end
    local menu = visible_widget("WB_GameMenu_C", true)
    local dialog = visible_widget("WB_Setting_Confirm_C", true)
    if cmd.stage == "OPENING" then
        if dialog then return stop("已有确认框") end
        if not menu then
            if cmd.menu then return stop("菜单已关闭") end
            if elapsed >= 1.8 and cmd.attempts < 3 then return start(cmd) end
            return
        end
        if cmd.menu and cmd.menu ~= menu:GetAddress() then return stop("菜单已变更") end
        cmd.menu = menu:GetAddress()
        if elapsed < 1.1 or not menu:GetIsEnabled() or menu:IsMenuInputLocked() then return end
        local btn = menu.TitleButton
        if not btn or not btn:IsValid() or not btn:IsVisible() or not btn:GetIsEnabled() then return end
        cmd.prompt = safe_text(menu, "ConfirmTitleMessage")
        if cmd.prompt == "" or cmd.prompt == safe_text(menu, "ConfirmQuitMessage") then
            return stop("无法区分返回标题与退出游戏")
        end
        cmd.stage, cmd.at = "TITLE", os.clock()
        local ok, sent = route_call("QUIT_TO_TITLE TitleButton", function()
            btn:OnButtonHovered()
            if not btn:IsBeingNavigated() then return false end
            btn:OnButtonClicked()
            return true
        end)
        if not ok or not sent then return stop("无法选择返回标题") end
        local owned = visible_widget("WB_Setting_Confirm_C", true)
        if not owned then return stop("未出现返回标题确认框") end
        cmd.dialog = owned:GetAddress()
        return
    end
    if cmd.stage ~= "TITLE" or elapsed < 0.8 then return end
    if not menu or menu:GetAddress() ~= cmd.menu or not dialog or dialog:GetAddress() ~= cmd.dialog then
        return stop("确认框已变更")
    end
    if not dialog:GetIsEnabled() or dialog:IsMenuInputLocked() then return end
    local ok, message = quiet_try(function() return dialog.MessageText:GetText():ToString() end)
    if not ok or message ~= cmd.prompt then return stop("确认文字不符") end
    runtime.pending_cmd = nil
    if route_call("QUIT_TO_TITLE SubmitAnswer", function() return dialog:SubmitAnswer(true) end) then
        set_last_exec("撤退 · 已确认退回标题，本轮未保存进度将丢弃")
    else
        stop("未能确认")
    end
end
end
