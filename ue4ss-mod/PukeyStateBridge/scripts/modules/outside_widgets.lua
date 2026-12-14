-- Follow the live delegate owner: the same WB_Choise is reused by the deck,
-- reward offers and the end-of-run menu, with different left/right meanings.
return function(_ENV)
local function valid(o) return o and o:IsValid() end
local function ready(o) return valid(o) and o:IsVisible() and o:GetIsEnabled() end

function bound_choice(owner,choice,method)
    if not ready(choice) or not choice:IsInViewport() then return false end
    for _,side in ipairs({"Left","Right"}) do
        local button=choice["NavButton"..side]
        if ready(button) then
            for _,suffix in ipairs({"Fast",""}) do
                for _,binding in ipairs(choice["OnPressed"..side..suffix]:GetBindings() or {}) do
                    if valid(binding.Object) and binding.Object:GetAddress()==owner:GetAddress()
                        and binding.FunctionName:ToString()==method then
                        local index=side=="Left" and 7 or 6
                        local event="BndEvt__WB_Choise_NavButton"..side.."_K2Node_ComponentBoundEvent_"..
                            index.."_OnPressedEvent__DelegateSignature"
                        log_msg("Bound "..event.." -> "..method)
                        return defer_ui(choice,event)
                    end
                end
            end
        end
    end
    return false
end

-- This dialog class is also used to confirm destructive actions. Only the
-- prologue's live WaitConfirm owns the skippable first-match introduction.
function intro_confirm(w,stable)
    if not ready(w) or w:IsMenuInputLocked() or not ready(w.YesButton) then return end
    for _,inst in ipairs(FindAllOf("CBS_ScriptInstance") or {}) do
        local cmd=valid(inst) and inst.CurrentCommand
        if valid(cmd) and cmd:GetClass():GetFName():ToString()=="BCS_ChobiCommand_WaitConfirm"
            and valid(cmd.ActiveDialog) and cmd.ActiveDialog:GetAddress()==w:GetAddress() then
            local asset=inst.SourceAsset:Get()
            if valid(asset) and asset:GetFName():ToString()=="CS_EVENT_000_00"
                and safe_text(cmd,"Message")==w.MessageText:GetText():ToString()
                and stable("intro"..w:GetAddress(),0.7) then
                w:SubmitAnswer(true)
                set_last_exec("跳过首场对决前的过场")
            end
        end
    end
end

function growth_action(w,stable)
    if not ready(w) then return end
    local choice=w["WB Choise"]
    if ready(choice) and choice:IsInViewport() then
        local method=w.bHideRetryButton and "On Title" or "On Retry"
        if stable(method..choice:GetAddress(),0.85) and bound_choice(w,choice,method) then
            set_last_exec("成长 · "..method)
        end
    elseif stable("growth"..w:GetAddress(),1,1.5) then
        search_input("IA_Common_Next")
    end
end

local readEntries={}
local viewer
function tips_action(w,stable)
    if not ready(w) or w:IsMenuInputLocked() then return end
    if viewer~=w:GetAddress() then viewer,readEntries=w:GetAddress(),{} end
    if valid(w.ActiveDialog) then
        if stable("tip"..w.ActiveDialog:GetAddress(),0.6) then defer_ui(w.ActiveDialog,"Confirm") end
        return
    end
    local nextEntry,tip
    w.EntryButtons:ForEach(function(_,entry)
        local b=entry:get()
        if not nextEntry and ready(b) and b:IsAcquired() and b:IsNew() then
            local id=b:GetTipID():ToString()
            if not readEntries[id] then nextEntry,tip=b,id end
        end
    end)
    if nextEntry then
        if stable("entry"..viewer..tip,0.55) then
            readEntries[tip]=true
            local click=outside_delay(0.33)
            defer_ui(nextEntry,"OnButtonHovered")
            defer_ui(nextEntry,"OnButtonPressed",click*0.4)
            defer_ui(nextEntry,"OnButtonReleased",click*0.8)
            if defer_ui(nextEntry,"OnButtonClicked",click) then set_last_exec("打开条目 · "..tip) end
        end
    elseif stable("book"..w:GetAddress(),0.7) then
        if #w.OnCloseRequested:GetBindings()==1 then
            w.OnCloseRequested:Broadcast()
            viewer=nil
            set_last_exec("合上备忘录")
        end
    end
end

function skip_staff_roll(stable)
    for _,w in ipairs(FindAllOf("WB_Common_SkipButton_C") or {}) do
        if ready(w) and w:IsInViewport() and w:IsSkipAvailable() and ready(w.SkipButton)
            and stable("staff"..w:GetAddress(),1.5) then
            if defer_ui(w,"HandleButtonClicked") then
                set_last_exec("跳过制作人员名单")
                return
            end
        end
    end
end

function story_wait(mgs,d,battle,finished,stable)
    local comic=visible_widget("WB_ComicEvent_C",true)
    if not comic and battle~=false and not finished then return end
    if d and d:IsDialogueVisible() and d:IsWaitingForNext() then
        if stable("next"..d:GetDialogueRequestId(),0.35,0.8) then search_input("IA_Common_Next") end
        return true
    end
    -- Wordless @WaitNext panels, including the last frame before a growth screen.
    if comic or finished or (mgs and mgs.bIsEventScene and not battle) then
        if stable("panel",1.8,1.4) then search_input("IA_Common_Next") end
        return true
    end
end
end
