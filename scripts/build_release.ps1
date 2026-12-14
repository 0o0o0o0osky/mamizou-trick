# Windows PowerShell 5.1
[CmdletBinding()]
param(
    [string] $RuntimeDir = '',
    [switch] $Public = $true
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $RuntimeDir) { $RuntimeDir = Join-Path $root 'ue4ss-runtime' }
$dist = Join-Path $root 'dist'
if (Test-Path -LiteralPath $dist) {
    if ((Get-Item -LiteralPath $dist -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Unexpected link: $dist"
    }
}
$buildId = [Guid]::NewGuid().ToString('N')
$outDir = Join-Path $dist ".building-$buildId"

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$node = (Get-Command node.exe -CommandType Application).Source
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw "Missing compiler: $compiler" }

foreach ($folder in 'app\web\astra', 'app\scripts', 'runtime', 'bridge', 'skins') {
    New-Item -Path (Join-Path $outDir $folder) -ItemType Directory -Force | Out-Null
}

function Copy-ReleaseTree([string] $Source, [string] $Destination, [string] $PrivateName = '') {
    New-Item -Path $Destination -ItemType Directory -Force | Out-Null
    Get-ChildItem -LiteralPath $Source -Force | Where-Object { !$Public -or $_.Name -ne $PrivateName } | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $Destination -Recurse -Force
    }
}

Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination $outDir -Force
Copy-Item -LiteralPath $node -Destination (Join-Path $outDir 'runtime\node.exe') -Force
Copy-Item -LiteralPath (Join-Path $root 'package.json') -Destination (Join-Path $outDir 'app') -Force
Copy-Item -LiteralPath (Join-Path $root 'scripts\campaign.ts') -Destination (Join-Path $outDir 'app\scripts') -Force
Copy-ReleaseTree (Join-Path $root 'src') (Join-Path $outDir 'app\src') 'benchmark'
foreach ($file in 'app.js', 'index.html', 'styles.css', 'server.ts', 'skins.ts') {
    Copy-Item -LiteralPath (Join-Path $root "web\astra\$file") -Destination (Join-Path $outDir 'app\web\astra') -Force
}
foreach ($folder in 'modules', 'server', 'locales') {
    Copy-ReleaseTree (Join-Path $root "web\astra\$folder") (Join-Path $outDir "app\web\astra\$folder")
}
$outNode = Join-Path $outDir 'runtime\node.exe'
Get-ChildItem -LiteralPath (Join-Path $outDir 'app\web\astra') -File -Recurse |
    Where-Object { $_.Extension -in '.js', '.ts' } | ForEach-Object {
        & $outNode --check $_.FullName
        if ($LASTEXITCODE -ne 0) { throw "Bundled Node.js cannot load $($_.FullName)" }
    }
$skins = Join-Path $root 'web\astra\skins'
if (Test-Path -LiteralPath $skins -PathType Container) {
    Copy-ReleaseTree $skins (Join-Path $outDir 'skins') 'hell-bar'
}
Copy-ReleaseTree (Join-Path $root 'ue4ss-mod\PukeyStateBridge') (Join-Path $outDir 'bridge\PukeyStateBridge')
Get-ChildItem -LiteralPath (Join-Path $root 'ue4ss-mod\PukeyStateBridge\scripts\modules') -File -Filter '*.lua' | ForEach-Object {
    $copy = Join-Path $outDir ('bridge\PukeyStateBridge\scripts\modules\' + $_.Name)
    if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $_.FullName).Hash) { throw "Bad module: $copy" }
}
foreach ($Required in 'post_match.lua','search_explore.lua','soul_offers.lua','progress.lua','ending_routes.lua','outside_widgets.lua') {
    $path = Join-Path $outDir ("bridge\PukeyStateBridge\scripts\modules\" + $Required)
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing v26 module: $Required" }
}
if (Test-Path -LiteralPath $RuntimeDir -PathType Container) {
    Copy-ReleaseTree $RuntimeDir (Join-Path $outDir 'bridge\ue4ss-runtime')
} else {
    Write-Warning 'No UE4SS runtime bundled. Use -RuntimeDir to supply the Win64 runtime files.'
}

$exe = Join-Path $outDir 'MamizouTrick.exe'
$wpf = Join-Path (Split-Path -Parent $compiler) 'WPF'
$brand = Join-Path $root 'web\astra\brand'
$iconArgs = @()
if (Test-Path -LiteralPath $brand -PathType Container) {
    Copy-ReleaseTree $brand (Join-Path $outDir 'app\web\astra\brand')
    Copy-ReleaseTree $brand (Join-Path $outDir 'brand')
    $icoPath = Join-Path $brand 'mamizou.ico'
    if (Test-Path -LiteralPath $icoPath -PathType Leaf) { $iconArgs += "/win32icon:$icoPath" }
}
foreach ($dll in 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.Wpf.dll', 'WebView2Loader.dll') {
    Copy-Item -LiteralPath (Join-Path $root "webview2-runtime\$dll") -Destination $outDir -Force
}
$refs = @(
    'PresentationFramework.dll', 'PresentationCore.dll', 'WindowsBase.dll', 'System.Xaml.dll',
    'System.Web.Extensions.dll', 'System.Drawing.dll', 'Microsoft.Web.WebView2.Core.dll',
    'Microsoft.Web.WebView2.Wpf.dll'
) | ForEach-Object { "/reference:$_" }
& $compiler /nologo /optimize+ /target:winexe /platform:x64 /codepage:65001 "/lib:$wpf" "/lib:$outDir" @iconArgs @refs "/out:$exe" (Join-Path $PSScriptRoot 'launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed.' }
# Test the complete staging tree before touching the installed copy.
$probe = Start-Process -FilePath $exe -ArgumentList '--self-test' -WorkingDirectory $outDir -WindowStyle Hidden -PassThru
try {
    if (-not $probe.WaitForExit(65000)) {
        $probe.Kill()
        throw 'Launcher self-test timed out.'
    }
    if ($probe.ExitCode -ne 0) {
        throw ("Launcher self-test failed: " + (Get-Content -LiteralPath (Join-Path $env:TEMP 'mamizou_wpf_selftest.txt') -Encoding UTF8 -Raw))
    }
} finally { $probe.Dispose() }

function Test-ReleaseAvailable([string] $Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $true }
    try {
        $item = Get-Item -LiteralPath $Path -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
        if ($item.PSIsContainer) {
            foreach ($entry in Get-ChildItem -LiteralPath $Path -Force) {
                if (-not (Test-ReleaseAvailable $entry.FullName)) { return $false }
            }
        } else {
            # Exclusive access catches Explorer icon handles and loaded executables.
            $stream = [IO.File]::Open($Path, 'Open', 'ReadWrite', 'None')
            $stream.Dispose()
        }
        return $true
    } catch { return $false }
}

function Publish-Release([string] $Name) {
    $target = Join-Path $dist $Name
    $previous = Join-Path $dist "previous-$buildId"
    if ($Name -notin 'MamizouTrick','MamizouTrick-next' -or
        (Get-Item -LiteralPath $outDir).Parent.FullName -ne $dist) { throw 'Unexpected release directory.' }
    $running = Get-Process -Name MamizouTrick -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq (Join-Path $target 'MamizouTrick.exe') }
    if ($running -or -not (Test-ReleaseAvailable $target)) { return $false }
    # Unknown top-level files or private skin packs belong to the user.
    if (Test-Path -LiteralPath $target) {
        $managed = @('LICENSE','app','brand','bridge','runtime','skins','MamizouTrick.exe',
            'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.Wpf.dll','WebView2Loader.dll')
        foreach ($entry in Get-ChildItem -LiteralPath $target -Force) {
            if ($entry.Name -notin $managed) { return $false }
        }
        $installedSkins = Join-Path $target 'skins'
        if (Test-Path -LiteralPath $installedSkins) {
            foreach ($pack in Get-ChildItem -LiteralPath $installedSkins -Directory -Force) {
                if ($pack.Name -notin 'minimal','geidontei','hell-bar' -and
                    !(Test-Path -LiteralPath (Join-Path $skins $pack.Name))) { return $false }
            }
        }
    }
    $moved = $false
    try {
        if (Test-Path -LiteralPath $target) {
            $item = Get-Item -LiteralPath $target -Force
            if (!$item.PSIsContainer -or $item.Parent.FullName -ne $dist) { throw 'Unexpected target.' }
            [IO.Directory]::Move($target, $previous)
            $moved = $true
        }
        [IO.Directory]::Move($outDir, $target)
        return $true
    } catch {
        if ($moved) { [IO.Directory]::Move($previous, $target) }
        Write-Warning $_.Exception.Message
        return $false
    }
}

if (Publish-Release 'MamizouTrick') {
    $outDir = Join-Path $dist 'MamizouTrick'
    foreach ($item in Get-ChildItem -LiteralPath $dist -Force) {
        if (!(($item.PSIsContainer -and $item.Name -like 'previous-*') -or
              (!$item.PSIsContainer -and $item.Name -eq 'minimal-preview.png'))) { continue }
        if ((Split-Path -Parent $item.FullName) -ne $dist -or !(Test-ReleaseAvailable $item.FullName)) {
            Write-Warning "Skipped busy or linked item: $($item.FullName)"
            continue
        }
        try { Remove-Item -LiteralPath $item.FullName -Recurse -Force }
        catch { Write-Warning "Cleanup deferred: $($item.FullName)" }
    }
} elseif (Publish-Release 'MamizouTrick-next') {
    $outDir = Join-Path $dist 'MamizouTrick-next'
    Write-Warning 'Current release is busy or contains extra files. It was left intact.'
} else {
    Write-Warning 'Both release folders are in use or contain extra files. Keeping the tested staging folder.'
}
Write-Output "Built and self-tested $outDir"
