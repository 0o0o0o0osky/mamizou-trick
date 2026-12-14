param(
    [string]$GameRoot = $env:MAMIZOU_GAME_ROOT
)

$ErrorActionPreference = "Stop"

if (-not $GameRoot) {
    $GameRoot = Join-Path ${env:ProgramFiles(x86)} "Steam\steamapps\common\PUKEY_GODDESS_SHOT_TRICK"
}

$Win64Dir = Join-Path $GameRoot "PUKEY_GODDESS_SHOT_TRICK\Binaries\Win64"
$Ue4ssModsDir = Join-Path $Win64Dir "ue4ss\Mods"
$SourceModDir = Join-Path $PSScriptRoot "..\ue4ss-mod\PukeyStateBridge"
$TargetModDir = Join-Path $Ue4ssModsDir "PukeyStateBridge"

if (-not (Test-Path $Win64Dir)) {
    throw "Game Win64 directory not found: $Win64Dir. Pass -GameRoot or set MAMIZOU_GAME_ROOT to the Steam game folder."
}

if (-not (Test-Path $Ue4ssModsDir)) {
    Write-Warning "UE4SS Mods directory not found at: $Ue4ssModsDir"
    Write-Host "Please install UE4SS (zDEV / experimental UE5 build) into:" -ForegroundColor Yellow
    Write-Host "  $Win64Dir" -ForegroundColor Cyan
    Write-Host "Then re-run: npm run deploy:mod" -ForegroundColor Yellow
    exit 1
}

$TargetScript = Join-Path $TargetModDir "scripts\main.lua"
$SourceScript = Join-Path $SourceModDir "scripts\main.lua"
$Build = [Guid]::NewGuid().ToString("N")
$Source = [IO.File]::ReadAllText($SourceScript)
if (-not $Source.StartsWith("-- PUKEY_BUILD: dev")) { throw "Missing PUKEY_BUILD header" }
$Source = $Source.Replace("-- PUKEY_BUILD: dev", "-- PUKEY_BUILD: $Build")
$Source = $Source.Replace('local BUILD = "dev"', ('local BUILD = "' + $Build + '"'))
$LuaPath = [IO.Path]::GetFullPath($TargetScript).Replace('\', '\\')
$Source = $Source.Replace('local SELF_PATH = ""', ('local SELF_PATH = "' + $LuaPath + '"'))
function Publish-BridgeFile([string] $Path, [string] $Content) {
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Path)) | Out-Null
    $Temp = $Path + "." + $Build + ".tmp"
    try {
        [IO.File]::WriteAllText($Temp, $Content, [Text.UTF8Encoding]::new($false))
        for ($Attempt = 0; ; $Attempt++) {
            try {
                if ([IO.File]::Exists($Path)) { [IO.File]::Replace($Temp, $Path, "$Temp.bak") }
                else { [IO.File]::Move($Temp, $Path) }
                break
            } catch [IO.IOException] {
                if ($Attempt -ge 10) { throw }
                Start-Sleep -Milliseconds 50
            }
        }
        if ([IO.File]::ReadAllText($Path) -cne $Content) { throw "Deployment verification failed: $Path" }
    } finally {
        if ([IO.File]::Exists("$Temp.bak")) { [IO.File]::Delete("$Temp.bak") }
        if ([IO.File]::Exists($Temp)) { [IO.File]::Delete($Temp) }
    }
}

$Modules = @(Get-ChildItem -LiteralPath (Join-Path $SourceModDir 'scripts\modules') -Filter '*.lua' -File -ErrorAction Stop)
foreach ($Required in 'post_match.lua','search_explore.lua','soul_offers.lua','progress.lua','ending_routes.lua','outside_widgets.lua') {
    if ($Required -notin $Modules.Name) { throw "Missing v26 module: $Required" }
}
foreach ($Module in $Modules) {
    Publish-BridgeFile (Join-Path $TargetModDir ("scripts\modules\" + $Module.Name)) ([IO.File]::ReadAllText($Module.FullName))
}
# The build header is the commit point for hot reload.
Publish-BridgeFile $TargetScript $Source
Push-Location -LiteralPath $PSScriptRoot
try {
    & node --input-type=module -e "import { enableBridge } from '../web/astra/server/gameBridge.ts'; await enableBridge(process.argv[1])" $Win64Dir
    if ($LASTEXITCODE -ne 0) { throw "Bridge configuration failed." }
} finally {
    Pop-Location
}
Write-Host "Deployed and verified PukeyStateBridge build $Build ($($Modules.Count) modules) at $TargetScript" -ForegroundColor Green
