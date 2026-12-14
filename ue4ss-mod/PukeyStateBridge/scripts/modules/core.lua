-- Public members belong to the current bridge build only.
return function(_ENV)
local MOD_NAME = "[PukeyStateBridge]"
local BRIDGE_DIR = os.getenv("LOCALAPPDATA") .. "\\PUKEY_GODDESS_SHOT_TRICK\\Saved\\PukeyBridge"
STATE_FILE = BRIDGE_DIR .. "\\state.json"
COMMAND_FILE = BRIDGE_DIR .. "\\command.json"
PROBE_FILE = BRIDGE_DIR .. "\\route_b_probe.log"

runtime = _G.__PUKEY_RUNTIME or {
    ORACLE_MODE = false, LAST_COMMAND_ID = "", LAST_EXEC_MSG = "待命：等待托管指令",
    fam_reroll_count = 0, choice_cooldown_until = 0
}
-- Hot reload may inherit a pre-v18 runtime.
runtime.drink_reroll_count = runtime.drink_reroll_count or 0
if runtime.coin_attempt and not runtime.coin_attempt.address then runtime.coin_attempt = nil end
runtime.last_write_time = 0

if not _G.__PUKEY_RUNTIME then
    os.execute('mkdir "' .. BRIDGE_DIR .. '" >nul 2>&1')
end

function log_msg(msg)
    print(MOD_NAME .. " " .. tostring(msg) .. "\n")
end

function set_last_exec(msg)
    runtime.LAST_EXEC_MSG = os.date("%H:%M:%S") .. " · " .. tostring(msg)
    log_msg("[Exec] " .. tostring(msg))
end

-- Keep successful background reads quiet. Always report exceptions when report_err ~= false.
function checked(label, fn, trace, report_err)
    local ok, result = pcall(fn)
    if (not ok and report_err ~= false) or trace then
        log_msg(label .. " ok=" .. tostring(ok) .. (ok and " result=" or " err=") .. tostring(result))
    end
    return ok, result
end

function quiet_try(fn)
    return pcall(fn)
end

function route_call(label, fn)
    return checked("[后台直连托管] " .. label, fn, true, true)
end

function json_escape(s)
    local str = tostring(s or "")
    str = string.gsub(str, "\\", "\\\\")
    str = string.gsub(str, '"', '\\"')
    str = string.gsub(str, "[%z\1-\31]", function(c)
        return string.format("\\u%04x", string.byte(c))
    end)
    return str
end

function write_file(path, content)
    local temp = path .. ".tmp"
    local f, err = io.open(temp, "w")
    if not f then
        log_msg("Failed to write " .. path .. ": " .. tostring(err))
        return false
    end
    local wrote, write_err = f:write(content)
    local closed, close_err = f:close()
    if not wrote or not closed then
        log_msg("Failed to publish " .. path .. ": " .. tostring(write_err or close_err))
        return false
    end
    -- Publish only closed files. Windows CRT rename cannot overwrite an existing file.
    if os.rename(temp, path) then return true end
    local previous = path .. ".prev"
    os.remove(previous)
    if not os.rename(path, previous) then return false end
    if not os.rename(temp, path) then
        os.rename(previous, path)
        return false
    end
    os.remove(previous)
    return true
end

function read_file(path)
    local f = io.open(path, "r")
    if not f then return nil end
    local c = f:read("*a")
    f:close()
    return c
end

-- A previous session's enabled mailbox must not act on a new table.
-- Hot reload keeps the current runtime and any in-progress modal.
if not _G.__PUKEY_RUNTIME then
    local previous = read_file(COMMAND_FILE)
    runtime.startup_command = previous and previous:match('"commandId"%s*:%s*(%d+)')
end

function safe_num(obj, prop, fallback)
    if not obj or not obj:IsValid() then return fallback end
    local ok, v = quiet_try(function() return obj[prop] end)
    if ok and type(v) == "number" then return v end
    return fallback
end

function safe_bool(obj, prop, fallback)
    if not obj or not obj:IsValid() then return fallback end
    local ok, v = quiet_try(function() return obj[prop] end)
    if ok and type(v) == "boolean" then return v end
    return fallback
end

function safe_text(obj, prop)
    if not obj or not obj:IsValid() then return "" end
    local ok, v = quiet_try(function() return obj[prop] end)
    if not ok or v == nil then return "" end
    if type(v) == "string" then return v end
    local tok, ts = quiet_try(function() return v:ToString() end)
    return (tok and ts) and tostring(ts) or ""
end

function json_int_array(arr)
    local parts = {}
    for _, v in ipairs(arr) do
        table.insert(parts, tostring(math.floor(v)))
    end
    return "[" .. table.concat(parts, ", ") .. "]"
end
end
