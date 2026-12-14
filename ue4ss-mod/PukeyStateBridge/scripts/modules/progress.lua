return function(_ENV)
local function json_string(s) return s and '"'..json_escape(s)..'"' or 'null' end
local last_memos,refreshed="",-5
local function memos(prog,searching)
    if not searching and os.clock()-refreshed<4 then return last_memos end
    local owned,read=memo_progress(prog)
    local function array(names)
        local list={}
        for _,name in ipairs(names) do table.insert(list,json_string(name)) end
        return "["..table.concat(list,",").."]"
    end
    last_memos='"acquiredMemos":'..array(owned)..',"readMemos":'..array(read)
    refreshed=os.clock()
    return last_memos
end

local function read_progress(prog,battle,glasses)
    local soul=FindFirstOf("BCS_SoulSubsystem")
    local search=FindFirstOf("BCS_SearchModeSubsystem")
    local phase=battle and "SHOWDOWN" or "POST_MATCH"
    if battle and not match_finished(FindFirstOf("BCS_MainGameSubsystem"),glasses) then phase="SHOWDOWN"
    elseif visible_widget("WB_Title_C",true) or visible_widget("WB_Boot_C",true) then phase="TITLE"
    elseif visible_widget("WB_Ending_C",true) or visible_widget("WB_Credits_C",true) then phase="ENDING"
    elseif visible_widget("WB_GameOver_C",true) or visible_widget("WB_LevelUpOk_C",true) then phase="POST_MATCH"
    elseif battle then phase="POST_MATCH"
    elseif search and search:IsValid() and search:IsCanSearch() and visible_widget("WB_SearchMode_C",true) then phase="SEARCH" end
    local endings,keys={},{}
    -- UFunction array returns are Lua tables of RemoteUnrealParam, unlike TArray properties.
    for _,elem in ipairs(prog:GetAchievedEndingIDs()) do table.insert(endings,elem:get()) end
    table.sort(endings)
    if soul and soul:IsValid() then
        for _,elem in ipairs(soul:GetOwnedKeyItems()) do
            local id=safe_text(elem:get(),"KeyItemID")
            if id~="" then table.insert(keys,json_string(id)) end
        end
    end
    local ice=0
    for i=1,3 do if soul and soul:IsValid() and soul:IsSoulAcquired(FName("SOULS_UNIQUE_ICE0"..i)) then ice=ice+1 end end
    local searching=phase=="SEARCH"
    local game=FindFirstOf("BCS_MainGameSubsystem")
    local used=battle and game and game:IsValid() and game.WasTrickUsedThisRound and game:WasTrickUsedThisRound(9)
    local lust=soul and soul:IsValid() and soul:IsSoulAcquired(FName("SOULS_UNIQUE_LUST01"))
    return string.format([[{"phase":"%s","playerLevel":%d,"gameLevel":%d,"xp":%d,
    "challengeActive":%s,"challengeRound":%d,"lustOwned":%s,"kissPlayed":%s,
    "achievedEndings":%s,"achievedEndingCount":%d,"totalEndings":11,"rabbitMemo":%s,%s,
    "challengeUnlocked":%s,"levelWins":%d,"lp":%d,"iceCount":%d,"lustSoul":%s,"targetEnding":%s,"famInRoom":%s,"oneNightCount":%d,"paintingsSeen":%d,"ownedKeys":[%s],"searchCount":%d,"rabbitSpot":%d,"rabbitFound":%s,"target":%s,"lastExec":%s}]],
        phase,prog:GetPlayerLevel(),prog:GetCurrentGameLevel(),prog:GetTotalXP(),
        tostring(prog.IsInChallengeMode and prog:IsInChallengeMode() or false),safe_num(prog.SaveData,"ChallengeBattleRound",0),
        tostring(lust or false),tostring(used or false),
        json_int_array(endings),prog:GetAchievedEndingCount(),tostring(prog:HasAcquiredRabbitMemo()),memos(prog,searching),
        tostring(prog:IsChallengeUnlocked()),prog:GetCurrentLevelWinCount(),prog:GetLP(),ice,tostring(prog:HasAcquiredTip(FName("LustSoul"))),
        tostring(outside_ending() or "null"),tostring(safe_bool(prog.SaveData,"bFamInRoom",false)),safe_num(prog.SaveData,"OneNightCount",0),
        prog.SaveData and prog.SaveData:IsValid() and #prog.SaveData.SeenPaintingIDs or 0,
        table.concat(keys,","),searching and search.CurrentCanSearchCount or 0,
        searching and search:GetActiveRabbitSpot() or 0,tostring(searching and search:IsRabbitFoundInSearch()),
        json_string(searching and outside_target() or nil),json_string(runtime.LAST_EXEC_MSG))
end

function outside_json(prog,battle,glasses)
    if not prog or not prog:IsValid() or not prog.GetAchievedEndingIDs then return "null" end
    local ok,json=checked("Read progress",function() return read_progress(prog,battle,glasses) end)
    return ok and json or "null"
end
end
