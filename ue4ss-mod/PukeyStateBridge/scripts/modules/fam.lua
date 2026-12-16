-- Public Fam state. The currently running pre-Fam Node campaign rejects
-- unknown modifiers. Preserve its legacy array across hot reloads only.
return function(_ENV)
if runtime.legacy_fam_reader == nil then runtime.legacy_fam_reader = _G.__PUKEY_RUNTIME ~= nil end
local rules = {
    [1]="double-bonus", [2]="triple-bonus", [3]="water-chaser", [4]="hellspirytus",
    [5]="inferno-seven", [6]="astaquila", [7]="chaos-trick", [8]="sudden-death",
    [9]="brain-fog", [11]="armageddon", [12]="restriction", [13]="fam-drink-reduces-alcohol",
    [14]="overkill-only-finish", [15]="hangover", [16]="blind",
    [17]="player-max-down-unless-stronger", [18]="seal", [19]="trick-cost"
}
local costly = {[6]=true,[8]=true,[9]=true,[12]=true,[13]=true,[14]=true,[15]=true,
    [16]=true,[17]=true,[18]=true,[19]=true}

local function each(array,fn)
    if type(array)=="table" and not array.ForEach then
        for _,v in ipairs(array) do fn(v) end
    elseif array then
        array:ForEach(function(_,v) fn(v:get()) end)
    end
end

local function read(fn)
    local ok,v=quiet_try(fn)
    if ok then return v end
end

local function skill_id(item)
    if type(item)=="number" then return item end
    return safe_num(item,"SkillItemID",0)
end

local function names(ids)
    local result={}
    for _,id in ipairs(ids) do
        if rules[id] then table.insert(result,'"'..rules[id]..'"') end
    end
    return result
end

function fam_state_json(mgs,meta,coins)
    local ids,seen={},{}
    local function active(item)
        local id=skill_id(item)
        if id>0 and not seen[id] then seen[id]=true; table.insert(ids,id) end
    end
    -- The reflected array is stable across UE4SS versions. Some versions
    -- expose the getter's return value as a plain Lua table instead.
    quiet_try(function() each(mgs.CurrentFamSkills,active) end)
    quiet_try(function() each(mgs:GetCurrentFamSkills(),active) end)
    quiet_try(function() active(mgs.CurrentFamSkill) end)
    local mods=names(ids)
    local params={'"glassAlcoholApplied":true'}
    local function param(key,v)
        if type(v)=="number" or type(v)=="boolean" then
            table.insert(params,'"'..key..'":'..tostring(v))
        end
    end
    local reverse=safe_bool(mgs,"bIsReverseGlassSelect",false)
    if reverse then table.insert(mods,'"reverse-glass-select"') end
    param("reverseGlassSelect",reverse)
    param("coolOffAlcoholOverride",safe_num(mgs,"CoolOffAlcoholOverride",0))
    for _,key in ipairs({"CoinUsedMultiplier","CoinGainedMultiplier","FamCoinGainedMultiplier"}) do
        param(key:sub(1,1):lower()..key:sub(2),safe_num(mgs,key,nil))
    end
    param("overkillAlcoholMargin",read(function() return mgs.MainGameRule.OverkillAlcoholMargin end))
    local cost=read(function() return mgs:GetTrickUseCoinCost() end)
    param("trickUseCoinCost",cost)
    if cost and cost>0 and not seen[19] then table.insert(mods,'"trick-cost"') end
    local r=read(function() return mgs.TrickUseRestriction end)
    if r then
        param("requiredAlcoholAddition",read(function() return r.RequiredAlcoholAddition end))
        param("requiredAlcoholMultiplier",read(function() return r.RequiredAlcoholMultiplier end))
        param("requirePlayerAlcoholAtLeastBartender",read(function() return r.bRequirePlayerAlcoholAtLeastBartender end))
        param("lockToFirstUsedSkillItemID",read(function() return r.bLockToFirstUsedSkillItemID end))
        local first=skills[safe_num(mgs,"FirstUsedTrickSkillItemID",-1)]
        if first then table.insert(params,'"firstUsedTrick":"'..first[1]..'"') end
    end
    local d=read(function() return mgs.DrinkDrawModifier end)
    if d then
        param("specialDrinkRateMultiplier",read(function() return d.SpecialDrinkRateMultiplier end))
        param("ignoreBaseDrinkMinRate",read(function() return d.bIgnoreBaseDrinkMinRate end))
        param("additionalTransformRules",read(function() return #d.AdditionalTransformRules end))
        param("temporarilyDrawableDrinks",read(function() return #d.TemporarilyDrawableDrinks end))
        local allowed={}
        quiet_try(function() each(d.AllowedAlcohols,function(n)
            if type(n)=="number" then table.insert(allowed,n) end
        end) end)
        table.insert(params,'"allowedAlcohols":'..json_int_array(allowed))
    end
    local encoded=table.concat(mods,", ")
    local extra='"activeFamSkillIds":'..json_int_array(ids)..', "famModifiers":['..encoded..
        '], "famParams":{'..table.concat(params,",")..'}, '
    if meta.screen=="FAM_RULE" then
        local a=skill_id(mgs.LastSuggestedFamSkill)
        local b=skill_id(mgs.LastSuggestedFamSkillPartner)
        if b<=0 then b=skill_id(read(function() return mgs:GetSuggestedFamSkillPartner() end)) end
        local offers={}
        if a>0 then table.insert(offers,a) end
        if b>0 and b~=a then table.insert(offers,b) end
        extra=extra..'"famRules":['..table.concat(names(offers),", ")..'], "suggestedFamSkillIds":'..
            json_int_array(offers)..', '
        if runtime.guard_inputs then
            meta.rules=a..","..b
            local limit=coins>=700 and 300 or coins>=500 and 200 or coins>=300 and 100 or 0
            meta.changeRule=(costly[a] or costly[b]) and meta.rerollCost<=limit
        end
    end
    local suffix=not runtime.legacy_fam_reader and #mods>0 and ", "..encoded or ""
    return extra,'"card-thresholds"'..suffix
end
end
