-- PUKEY_BUILD: dev
-- PukeyStateBridge v26. Only synchronous engine callbacks enter this bridge.
local BUILD = "dev"
local SELF_PATH = ""
if SELF_PATH == "" and debug and debug.getinfo then
    SELF_PATH = debug.getinfo(1, "S").source:match("^@(.+)$") or ""
end
local SCRIPTS_DIR = assert(SELF_PATH:match("^(.*)[/\\]"), "Missing bridge script path")
local bridge = setmetatable({}, {__index = _G})
for _, name in ipairs({"core", "cards", "glasses", "widgets", "state_export", "tricks", "retreat", "actions", "probe",
    "soul_offers", "search_explore", "outside_widgets", "ending_routes", "post_match", "progress"}) do
    dofile(SCRIPTS_DIR .. "/modules/" .. name .. ".lua")(bridge)
end

local hooks = _G.__PUKEY_HOOKED_CLASSES or {}
local shared = "/Game/Bacchus/Art/UI/Common/WB_SharedDialogue.WB_SharedDialogue_C:Tick"
local dialogue = "/Game/Bacchus/Art/UI/MainGame/WB_MainGame_DialogueText.WB_MainGame_DialogueText_C:Tick"
local hand = "/Game/Bacchus/Art/UI/MainGame/BeforeStart/WB_MainGame_BeforeStart_V2.WB_MainGame_BeforeStart_V2_C:Tick"
local restart = "/Script/Engine.PlayerController:ClientRestart"
local player = "/Script/Engine.PlayerController:PlayerTick"

local function check_reload()
    local file = io.open(SELF_PATH, "r")
    if not file then return end
    local header = file:read("*l")
    file:close()
    local id = header and header:match("^%-%- PUKEY_BUILD: (%S+)")
    if id and id ~= BUILD then dofile(SELF_PATH) end
end

local function diagnostics(raw)
    local id = raw and raw:match('"commandId"%s*:%s*(%d+)')
    local runtime = bridge.runtime
    if not id or id == runtime.startup_command or id == runtime.diagnostic_id then return end
    local action = raw:match('"diagnostic"%s*:%s*"([A-Z_]+)"')
    if not action then return end
    runtime.diagnostic_id = id
    if action == "PROBE" then bridge.dump_route_b_probe() end
    if action == "TOGGLE_ORACLE" then runtime.ORACLE_MODE = not runtime.ORACLE_MODE end
    return action == "EXPORT" or action == "TOGGLE_ORACLE"
end

local elapsed, fast, normal, reload = 0, 0, 0, 0
local reports, polls, last_clock = 0, 0, os.clock()
local function game_tick(path, delta)
    local now = os.clock()
    -- Prefer the shared widget. Never accumulate two widgets' frame times.
    if path ~= shared and hooks.last_shared and now - hooks.last_shared < 0.1 then return end
    if path == shared then hooks.last_shared = now end
    local ok, dt = pcall(function() return delta:get() end)
    if not ok or type(dt) ~= "number" or dt <= 0 or (path ~= shared and elapsed > 0) then
        dt = math.max(0, now - last_clock)
    end
    last_clock = now
    if hooks.active ~= path or elapsed == 0 then
        hooks.active = path
        bridge.log_msg("Tick " .. path .. " IsInGameThread=" .. tostring(IsInGameThread()) .. " delta=" .. dt)
    end
    elapsed = elapsed + dt
    if elapsed - reload >= 1.5 then
        reload = elapsed
        bridge.checked("Hot reload", check_reload)
        if _G.__PUKEY_BRIDGE ~= bridge then return end
    end
    if elapsed - normal >= 0.25 then
        normal, fast, polls = elapsed, elapsed, polls + 1
        if polls == 1 or polls % 40 == 0 then
            bridge.log_msg(string.format("Poll #%d elapsed=%.3f clock=%.3f modal=%d", polls, elapsed, now, reports))
        end
        local raw = bridge.read_file(bridge.COMMAND_FILE) or ""
        local glasses, meta = bridge.export_live_state(diagnostics(raw) or false)
        if glasses and not bridge.outside_poll(raw,glasses) then bridge.poll_route_b_command(glasses, meta, raw) end
    elseif elapsed - fast >= 0.08 then
        fast = elapsed
        local result = bridge.visible_widget("WB_CoinFlipResult_C", true)
        local coin = not result and bridge.visible_widget("WB_CoinFlip_C", true)
        if result or coin then
            reports = reports + 1
            bridge.poll_route_b_command({}, {screen = result and "COIN_RESULT" or "COIN_FLIP", widget = coin})
        else
            bridge.runtime.coin_attempt = nil
        end
    end
    bridge.outside_frame()
end

-- These trampolines survive reload. Publish new handlers only after all modules load.
local function dispatch(path, delta)
    if hooks.in_tick then return end
    local ready, game_thread = pcall(IsInGameThread)
    if not ready or not game_thread then return end
    hooks.in_tick = true
    local ok, err = pcall(_G.__PUKEY_TICK, path, delta)
    hooks.in_tick = false
    if not ok then _G.__PUKEY_BRIDGE.log_msg("Tick ok=false err=" .. tostring(err)) end
end

local function hook(path, callback)
    if hooks[path] then return end
    local fn = StaticFindObject(path)
    if not fn or not fn:IsValid() then return end
    local ok, id = pcall(RegisterHook, path, callback)
    if ok then
        hooks[path] = true
        bridge.log_msg("Registered " .. path)
    else
        bridge.log_msg("Hook unavailable " .. tostring(id))
    end
end

local function discover()
    hook(shared, function(_, _, dt) dispatch(shared, dt) end)
    -- The hand overlay can occlude SharedDialogue. Its child uses this same text class.
    hook(dialogue, function(_, _, dt) dispatch(dialogue, dt) end)
    if hooks[shared] then return end
    hook(hand, function(_, _, dt) dispatch(hand, dt) end)
    if not hooks[hand] then hook(player, function(_, dt) dispatch(player, dt) end) end
end

_G.__PUKEY_HOOKED_CLASSES = hooks
_G.__PUKEY_BRIDGE, _G.__PUKEY_RUNTIME = bridge, bridge.runtime
_G.__PUKEY_TICK, _G.__PUKEY_DISCOVER = game_tick, discover
_G.__PUKEY_VERSION = BUILD

-- Before the title there is no shared dialogue tick. The intro has its own
-- start button and a single fade-out listener. Never replay a saved mailbox.
if RegisterCustomEvent and not hooks.boot then
    local function arm_widget(w)
        if hooks.boot_seen or not IsInGameThread() or not w or not w:IsValid() then return end
        if w:GetClass():GetFName():ToString()~="WB_Boot_C" then return end
        hooks.boot_seen=true
        local function enabled(arming)
            local b=_G.__PUKEY_BRIDGE
            return b.outside_settings(b.read_file(b.COMMAND_FILE),arming)
        end
        if not enabled(true) then return end
        local path=w:GetClass():GetFullName():match("(/Game/.*)")..":RequestStart"
        local start=os.clock()
        hook(path,function(obj)
            if not IsInGameThread() or hooks.boot_done or os.clock()-start<3 or not enabled() then return end
            local intro=obj:get()
            if intro:IsInViewport() and #intro.OnFinishFadeOut:GetBindings()==1 then
                hooks.boot_done=true
                intro.OnFinishFadeOut:Broadcast()
            end
        end)
        if hooks[path] then
            local system=StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
            system:K2_SetTimer(w,"RequestStart",6,false,false,0,0)
        end
    end
    local function arm_boot(ctx)
        if not hooks.boot_seen and IsInGameThread() then arm_widget(ctx:get()) end
    end
    RegisterCustomEvent("PreConstruct",arm_boot)
    RegisterCustomEvent("RequestStart",arm_boot)
    RegisterCustomEvent("OnLogoMovieFinished",arm_boot)
    hooks.boot=true
end
hook(restart, function() _G.__PUKEY_DISCOVER() end)
if not hooks.begin_play and RegisterBeginPlayPostHook then
    RegisterBeginPlayPostHook(function()
        if not hooks[shared] or not hooks[dialogue] then _G.__PUKEY_DISCOVER() end
    end)
    hooks.begin_play = true
end
discover()
bridge.log_msg("Loaded v26 build " .. BUILD)
