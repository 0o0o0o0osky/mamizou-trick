-- Public members belong to the current bridge build only.
return function(_ENV)
-- The probe runs only on demand. Include Blueprint overrides, active widgets, and native parent functions.
local function dump_functions(lines, class, seen, obj)
    while class and class:IsValid() do
        local name = class:GetFName():ToString()
        if name == "Object" or name == "Actor" or seen[name] then break end
        seen[name] = true
        table.insert(lines, "-- " .. class:GetFullName() .. " --")
        checked("Probe properties " .. name, function()
            class:ForEachProperty(function(prop)
                local key = prop:GetFName():ToString()
                local kind = prop:GetClass():GetFName():ToString()
                local ok, value = quiet_try(function()
                    if not obj or not obj:IsValid() then return "" end
                    local v = obj[key]
                    if kind == "ObjectProperty" then return v and v:IsValid() and v:GetFullName() or "null" end
                    if kind == "ArrayProperty" then return "len=" .. #v end
                    if kind == "TextProperty" or kind == "NameProperty" then return v:ToString() end
                    return tostring(v)
                end)
                local has_offset, offset = quiet_try(function() return prop:GetOffset_Internal() end)
                local label = has_offset and type(offset)=="number" and string.format(" +0x%x",offset) or ""
                table.insert(lines, "  " .. kind .. " " .. key .. label .. (ok and " = " .. tostring(value) or ""))
            end)
        end)
        class:ForEachFunction(function(fn)
            local fn_name = fn:GetFName():ToString()
            local params = {}
            local ok, err = checked("Probe " .. fn_name, function()
                fn:ForEachProperty(function(prop)
                    local kind = prop:GetClass():GetFName():ToString()
                    local detail
                    if kind == "ObjectProperty" then detail = prop:GetPropertyClass() end
                    if kind == "StructProperty" then detail = prop:GetStruct() end
                    if detail and detail:IsValid() then kind = kind .. "<" .. detail:GetFName():ToString() .. ">" end
                    table.insert(params, kind .. " " .. prop:GetFName():ToString())
                end)
            end)
            table.insert(lines, "  " .. fn_name .. "(" .. table.concat(params, ", ") .. ")" ..
                (ok and "" or " [error: " .. tostring(err) .. "]"))
        end)
        class = class:GetSuperStruct()
    end
end

-- Only inspect loaded objects. Do not synchronously load soft references,
-- construct native drink arrays, or log a hidden glass's position or ID.
function probe_fam_rules(lines, game)
    local function add(s) table.insert(lines,s) end
    local function fields(name,obj)
        local class=StaticFindObject("/Script/Bacchus.BCS_"..name)
        if not class or not class:IsValid() then return end
        add(name)
        class:ForEachProperty(function(prop)
            local key=prop:GetFName():ToString()
            local kind=prop:GetClass():GetFName():ToString()
            local ok,v=quiet_try(function()
                if kind=="ArrayProperty" then return #obj[key] end
                if kind=="IntProperty" or kind=="BoolProperty" or kind=="FloatProperty"
                    or kind=="EnumProperty" then return obj[key] end
            end)
            add("  "..kind.." "..key..(ok and v~=nil and " = "..tostring(v) or ""))
        end)
    end
    for _,key in ipairs({"TrickUseRestriction","DrinkDrawModifier"}) do
        fields(key,game[key])
    end
    for _,key in ipairs({"bIsReverseGlassSelect","CoolOffAlcoholOverride","CoinUsedMultiplier",
        "CoinGainedMultiplier","FirstUsedTrickSkillItemID"}) do add(key.."="..tostring(game[key])) end
    add("GetTrickUseCoinCost="..game:GetTrickUseCoinCost())
    add("CurrentFamSkill="..safe_num(game.CurrentFamSkill,"SkillItemID",-1))
    game.CurrentFamSkills:ForEach(function(_,v) add("CurrentFamSkills="..safe_num(v:get(),"SkillItemID",-1)) end)
    add("FamSkillItemDataAssets="..#game.MainGameRule.FamSkillItemDataAssets)
    for _,item in ipairs(FindAllOf("BCS_FamSkillItemDataAsset") or {}) do
        if item:IsValid() then add("Rule "..safe_num(item,"SkillItemID",-1).." "..safe_text(item,"ItemName")) end
    end
    for _,name in ipairs({"FamDrinkReducesAlcohol","HalveFamAlcoholAstequila","RestrictTrickUse",
        "MultiplyGlassAlcohol","MultiplyCostCoin","OverkillOnlyFinish","PlayerMaxDownUnlessStronger",
        "LockRandomTrickType","ModifyDrinkDraw","SealRandomTricks"}) do
        local key="FamSkillAbility_"..name
        fields(key,StaticFindObject("/Script/Bacchus.Default__BCS_"..key))
    end
    local opened={}
    for _,cup in ipairs(get_live_glasses()) do
        if not cup.hidden and safe_bool(cup.actor,"bIsOpenedToPlayer",false) then
            local d=cup.data
            table.insert(opened,string.format("opened default=%d alcohol=%d blessed=%d effect=%s final=%d result=%d",
                d.DefaultAlcohol,d.Alcohol,game:GetBlessedAlcohol(d),tostring(cup.actor.EffectToDrink.Multiplier),
                d.FinalAlcohol,d.ResultAlcohol))
        end
    end
    table.sort(opened)
    for _,s in ipairs(opened) do add(s) end
end

function dump_route_b_probe()
    local lines = {"=== PukeyStateBridge 后台直连托管 probe (v26) ===", os.date(), ""}
    local seen = {}
    local function section(title, fn)
        table.insert(lines, "\n=== " .. title .. " ===")
        local ok, err = checked("Probe " .. title, fn)
        if not ok then table.insert(lines, "Error: " .. tostring(err)) end
    end
    section("Ending conditions", function()
        local game = FindFirstOf("BCS_MainGameSubsystem")
        if not game or not game:IsValid() then return end
        local player = game.Player
        local prog = FindFirstOf("BCS_PlayerProgressSubsystem")
        local status = player and player:IsValid() and player.DrinkerStatus
        for _, obj in pairs({game, game.MainGameRule, player, status, prog.SaveData, FindFirstOf("BCS_SearchModeSubsystem")}) do
            if obj and obj:IsValid() then
                dump_functions(lines, obj:GetClass(), seen, obj)
            end
        end
        for _, id in ipairs({3,9}) do
            table.insert(lines, "WasTrickUsedThisRound("..id..") = "..tostring(game:WasTrickUsedThisRound(id)))
        end
        table.insert(lines, "Overuse pending = "..tostring(game:IsTrickOveruseSelfDestructPending(game)))
        table.insert(lines, "Free changes per turn = "..game:GetFreeChangeCountPerTurn())
        table.insert(lines, "Base capacity = "..prog:GetBaseAlcoholMax().." effective = "..prog:GetAlcoholMax())
        table.insert(lines, "Challenge save = "..tostring(prog:DoesChallengeSaveExist()))
    end)
    section("Fam rules", function()
        local game=FindFirstOf("BCS_MainGameSubsystem")
        if game and game:IsValid() and game.bIsGamePhase then probe_fam_rules(lines,game) end
        for _, item in ipairs(FindAllOf("BCS_FamSkillItemDataAsset") or {}) do
            if item:IsValid() then
                dump_functions(lines, item:GetClass(),seen,item)
                local fields={item:GetFName():ToString()}
                local class=item:GetClass()
                while class and class:IsValid() and class:GetFullName():find("/Script/Bacchus") do
                    class:ForEachProperty(function(prop)
                        if prop:GetClass():GetFName():ToString()=="TextProperty" then
                            table.insert(fields,safe_text(item,prop:GetFName():ToString()):gsub("\n"," "):sub(1))
                        end
                    end)
                    class=class:GetSuperStruct()
                end
                table.insert(lines, "Rule "..table.concat(fields," "))
            end
        end
    end)
    section("Drink definitions", function()
        local listed = {}
        for _, item in ipairs(FindAllOf("BCS_DrinkDataAsset") or {}) do
            local id = safe_num(item,"DrinkID",0)
            if id>0 and not listed[id] then
                listed[id]=true
                local skill=item.AdditionalSpecialSkill
                table.insert(lines, "Drink "..id.." "..safe_text(item,"DrinkName").." value="..
                    safe_num(item,"DefaultAlcohol",-1).." skill="..safe_num(skill,"SkillItemID",0))
            end
        end
    end)
    section("Live waits", function()
        for _,task in ipairs(FindAllOf("AbilityTask") or {}) do
            if task:IsValid() then
                local owner=task.Ability
                if owner and owner:IsValid() then
                    table.insert(lines,"Wait "..task:GetFName():ToString().." owner="..owner:GetFName():ToString())
                end
            end
        end
        for _,player in ipairs(FindAllOf("LevelSequencePlayer") or {}) do
            if player:IsValid() then
                table.insert(lines,"Movie "..player:GetFName():ToString().." playing="..tostring(player:IsPlaying())..
                    " paused="..tostring(player:IsPaused()))
            end
        end
    end)
    section("CurrentSkillItems", function()
        local prog = FindFirstOf("BCS_PlayerProgressSubsystem")
        local hand = collect_live_hand(prog)
        table.insert(lines, "Hand: [" .. table.concat(hand, ", ") .. "]")
        if prog and prog:IsValid() and prog.CurrentSkillItems then
            prog.CurrentSkillItems:ForEach(function(_, elem)
                local item = elem:get()
                if item and item:IsValid() then
                    table.insert(lines, item:GetFullName() .. " SkillItemID=" .. safe_num(item, "SkillItemID", -1)
                        .. " ItemName=" .. safe_text(item, "ItemName")
                        .. " Desc=" .. safe_text(item, "ItemDescription"))
                end
            end)
        end
    end)
    section("Loaded skill names", function()
        local names = {}
        for _, item in ipairs(FindAllOf("BCS_SkillItemDataAsset") or {}) do
            local id = safe_num(item, "SkillItemID", -1)
            if id > 0 then
                local name = safe_text(item, "ItemName")
                local card = map_skill_to_card_id(name, id)
                names[id] = name .. " -> " .. (card or "?")
            end
        end
        for id, name in pairs(names) do table.insert(lines, "SkillItemID=" .. id .. " ItemName=" .. name) end
    end)
    section("Hand overflow", function()
        local prog = FindFirstOf("BCS_PlayerProgressSubsystem")
        if prog and prog:IsValid() then
            table.insert(lines, "limit=" .. prog:GetHandLimit() .. " overflow=" .. prog:GetHandOverflowCount())
        end
        local w = find_visible_before_start_widget()
        if not w then return end
        table.insert(lines, "bDiscardMode=" .. tostring(safe_bool(w, "bDiscardMode", nil)))
        local selection = w.DiscardSelection
        if selection and selection:IsValid() then
            table.insert(lines, "selected=" .. selection:GetSelectedCount() .. "/" .. selection:GetRequiredCount()
                .. " CanConfirm=" .. tostring(selection:CanConfirm()))
        end
    end)
    section("UserWidgets (visible or hand-related)", function()
        for _, w in ipairs(FindAllOf("UserWidget") or {}) do
            if w and w:IsValid() then
                local vp = false
                local vis = false
                quiet_try(function() vp = w:IsInViewport() end)
                quiet_try(function() vis = w:IsVisible() end)
                local class = w:GetClass()
                local name = class:GetFName():ToString()
                if vp or vis or name:find("Hand") or name:find("Discard") or name:find("SkillItem") or name:find("SkillCard") then
                    table.insert(lines, w:GetFullName() .. " | inViewport=" .. tostring(vp) .. " visible=" .. tostring(vis))
                    checked("Probe " .. name, function() dump_functions(lines, class, seen, w) end)
                end
            end
        end
    end)
    section("BCS_Glass instances", function()
        local live, total = get_live_glasses(lines)
        table.insert(lines, "Live glasses: " .. #live .. "/" .. total)
    end)
    local function inspect(name, path)
        section("Functions: " .. name, function()
            local obj = FindFirstOf(name)
            local class = obj and obj:IsValid() and obj:GetClass()
            if not class and path then class = StaticFindObject(path) end
            if class and class:IsValid() then
                dump_functions(lines, class, seen, obj)
            else
                table.insert(lines, "Class not loaded")
            end
        end)
    end
    inspect("WB_Choise_C", "/Game/Bacchus/Art/UI/Choice/WB_Choise.WB_Choise_C")
    inspect("WB_CoinFlip_C", "/Game/Bacchus/Art/UI/MainGame/CoinFlip/WB_CoinFlip.WB_CoinFlip_C")
    inspect("WB_CoinFlipResult_C", "/Game/Bacchus/Art/UI/MainGame/CoinFlip/WB_CoinFlipResult.WB_CoinFlipResult_C")
    inspect("BCS_ActorSelectionSubsystem", "/Script/Bacchus.BCS_ActorSelectionSubsystem")
    inspect("BCS_InputLockSubsystem", "/Script/Bacchus.BCS_InputLockSubsystem")
    inspect("WB_MainGame_BeforeStart_V2_C")
    inspect("BCS_HandChoiceWidget")
    for _, name in ipairs({
        "WB_MainGame_SkillCard_C", "WB_MainGame_SkillCard_Draw_C", "WB_MainGame_DrawCard_C",
        "WB_MainGame_SelectSkillCard_C", "WB_MainGame_SelectSkillItem_C", "WB_MainGame_SelectSkillItem_Hover_C",
        "WB_MainGame_HandCheck_C", "WB_MainGame_HandCheckButton_C", "WB_ChoiseHandItem_Right_C",
        "GA_MainGameState_ChoiseSkillItem_C", "GA_MainGameState_DrawCard_C", "GA_MainGameState_SelectTrickCard_C",
        "BP_MainGameDirector_C", "BCS_MainGameSubsystem", "BCS_PlayerProgressSubsystem",
        "BCS_HandCardsWidget", "BCS_HandDiscardSelection", "BCS_SkillItemDataAsset", "BCS_ViewModel_SkillItemCard",
        "BCS_SkillDataFunctionLibrary", "GA_SkillEffect_SelectGlassTwice_Fam_C",
        "WB_GameMenu_C", "WB_GameMenu_QuitDialogue_C", "WB_Setting_Confirm_C", "BCS_DrinkDataAsset"
    }) do
        inspect(name, name:match("^BCS_") and ("/Script/Bacchus." .. name) or nil)
    end
    inspect("BCS_Glass", "/Game/Bacchus/Gameplay/Prop/Glass/BP_Glass.BP_Glass_C")
    if write_file(PROBE_FILE, table.concat(lines, "\n") .. "\n") then
        log_msg("后台直连托管 probe written to " .. PROBE_FILE)
    end
end
end
