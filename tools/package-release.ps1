<#
  Builds the distributable bundle: dist/dsh-videobook-reader-<version>.zip

  The script is deliberately strict, because a stale or half-filled zip is the
  one failure a classmate cannot debug on their own:

    1. rebuild plugin/client.js from content/ (so the zip can never ship an old build)
    2. run the same quality gates used during development
    3. stage plugin/ + docs, dropping development leftovers
    4. write SHA256SUMS.txt + BUILD-INFO.json inside the package
    5. zip it, verify every archive entry, and write <zip>.sha256

  Version is read from plugin/package.json (single source of truth).

  Usage:
    powershell -ExecutionPolicy Bypass -File tools/package-release.ps1
    powershell -ExecutionPolicy Bypass -File tools/package-release.ps1 -SkipChecks
    powershell -ExecutionPolicy Bypass -File tools/package-release.ps1 -SkipBuild -SkipChecks
#>
param(
  [string]$Version = '',
  [switch]$SkipBuild,
  [switch]$SkipChecks,
  [switch]$KeepStage
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$pluginDir = Join-Path $root 'plugin'
$distDir = Join-Path $root 'dist'
$manifestPath = Join-Path $pluginDir 'package.json'

function Get-NodeExe {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { throw 'node not found on PATH; install Node.js to build and check the bundle' }
  return $node.Source
}

$script:NodeExe = $null
function Invoke-Node {
  param([string[]]$NodeArgs)
  if (-not $script:NodeExe) { $script:NodeExe = Get-NodeExe }
  Push-Location $root
  try {
    & $script:NodeExe @NodeArgs
    if ($LASTEXITCODE -ne 0) { throw ('node ' + ($NodeArgs -join ' ') + ' failed') }
  } finally {
    Pop-Location
  }
}

function Write-TextNoBom {
  param([string]$Path, [string]$Text)
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path, $Text, $utf8)
}

function Get-RelativeSlashPath {
  param([string]$Base, [string]$FullName)
  return $FullName.Substring($Base.Length + 1).Replace('\', '/')
}

# ---------------------------------------------------------------- version ----
if (-not (Test-Path $manifestPath)) { throw "missing $manifestPath" }
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
$packageVersion = [string]$manifest.version
if (-not $Version) { $Version = $packageVersion }
if ($Version -ne $packageVersion) {
  throw ("plugin/package.json says version $packageVersion but -Version $Version was requested. " +
         "Bump plugin/package.json (single source of truth) instead of overriding here.")
}

$name = "dsh-videobook-reader-$Version"
$stage = Join-Path $distDir $name
$zip = Join-Path $distDir "$name.zip"

Write-Output "repo:    $root"
Write-Output "package: $($manifest.name)@$Version"
Write-Output "stage:   $stage"

# ------------------------------------------------------------------ build ----
if (-not $SkipBuild) {
  Write-Output 'building plugin/client.js from content/ ...'
  Invoke-Node @('tools/build-client.mjs')
} else {
  Write-Warning 'skip build: plugin/client.js is packaged as-is'
}

# ----------------------------------------------------------------- gates ----
if (-not $SkipChecks) {
  Write-Output 'checking syntax ...'
  Invoke-Node @('--check', (Join-Path $pluginDir 'index.js'))
  Invoke-Node @('--check', (Join-Path $pluginDir 'client.js'))

  Write-Output 'checking slices ...'
  Invoke-Node @('tools/validate-slices.mjs')

  Write-Output 'checking mermaid diagrams ...'
  Invoke-Node @('tools/mermaid-test.mjs')

  $smoke = Join-Path $root 'tools\qa-smoke\render-smoke.cjs'
  if (Test-Path $smoke) {
    Write-Output 'running render smoke test ...'
    Invoke-Node @('tools/qa-smoke/render-smoke.cjs')
  } else {
    Write-Warning 'render-smoke.cjs not found; skipping white-screen regression test'
  }
  Write-Output 'gates: ok'
} else {
  Write-Warning 'skip checks: packaging without syntax/slice/mermaid/smoke verification'
}

# ------------------------------------------------------------------ stage ----
if (-not (Test-Path $distDir)) { New-Item -ItemType Directory -Path $distDir -Force | Out-Null }
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage -Force | Out-Null

Copy-Item $pluginDir (Join-Path $stage 'plugin') -Recurse
foreach ($doc in @('INSTALL.md', 'README.md', 'LICENSE', 'NOTICE.md')) {
  $source = Join-Path $root $doc
  if (-not (Test-Path $source)) { throw "missing required doc: $doc" }
  Copy-Item $source (Join-Path $stage $doc)
}

# development leftovers must never reach a classmate's disk
$junkDirs = Get-ChildItem $stage -Recurse -Force -Directory | Where-Object { $_.Name -in @('node_modules', '.git', '__pycache__') }
foreach ($dir in $junkDirs) {
  if (Test-Path $dir.FullName) { Remove-Item $dir.FullName -Recurse -Force -ErrorAction SilentlyContinue }
}
Get-ChildItem $stage -Recurse -Force -File | Where-Object {
  $_.Name -in @('.DS_Store', 'Thumbs.db') -or $_.Extension -in @('.map', '.log', '.bak')
} | Remove-Item -Force -ErrorAction SilentlyContinue

# every file the loader needs must be present
$required = @(
  'plugin/package.json',
  'plugin/index.js',
  'plugin/client.js',
  'plugin/cordis.patch.yml',
  'plugin/icon.svg',
  'plugin/locale/en.json',
  'plugin/locale/zh.json'
)
$missing = @()
foreach ($item in $required) {
  if (-not (Test-Path (Join-Path $stage $item))) { $missing += $item }
}
if ($missing.Count -gt 0) { throw ('package is missing required files: ' + ($missing -join ', ')) }

# ------------------------------------------------------------- build info ----
# Counting lives in Node: Windows PowerShell 5.1 cannot ConvertFrom-Json the
# 1.3 MB content/book.json (it throws an ArgumentException).
Invoke-Node @('tools/build-info.mjs', $stage)
$buildInfo = Get-Content (Join-Path $stage 'BUILD-INFO.json') -Raw | ConvertFrom-Json
$chapters = [int]$buildInfo.chapters
$blocks = [int]$buildInfo.blocks
$images = [int]$buildInfo.images
$mermaid = [int]$buildInfo.mermaidDiagrams
$slices = [int]$buildInfo.slices

# --------------------------------------------------------------- checksums ----
$sumLines = New-Object System.Collections.Generic.List[string]
$stagedFiles = Get-ChildItem $stage -Recurse -Force -File |
  Where-Object { $_.Name -ne 'SHA256SUMS.txt' } |
  Sort-Object FullName
foreach ($file in $stagedFiles) {
  $relative = Get-RelativeSlashPath -Base $stage -FullName $file.FullName
  $hash = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower()
  $sumLines.Add(('{0}  {1}' -f $hash, $relative))
}
Write-TextNoBom (Join-Path $stage 'SHA256SUMS.txt') (($sumLines -join "`n") + "`n")

# --------------------------------------------------------------------- zip ----
# Written entry by entry on purpose: ZipFile.CreateFromDirectory emits entry
# names with backslashes on Windows PowerShell 5.1, which would unpack as flat
# file names on macOS/Linux.
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path $zip) { Remove-Item $zip -Force }
$archive = [System.IO.Compression.ZipFile]::Open($zip, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  $stageFiles = Get-ChildItem $stage -Recurse -Force -File | Sort-Object FullName
  foreach ($file in $stageFiles) {
    $entryName = $name + '/' + (Get-RelativeSlashPath -Base $stage -FullName $file.FullName)
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
      $archive,
      $file.FullName,
      $entryName,
      [System.IO.Compression.CompressionLevel]::Optimal
    )
  }
} finally {
  $archive.Dispose()
}

# verify the archive instead of trusting the packer
$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
try {
  $entryNames = @($archive.Entries | ForEach-Object { $_.FullName })
} finally {
  $archive.Dispose()
}

foreach ($item in $required) {
  $expected = $name + '/' + $item
  if ($entryNames -notcontains $expected) { throw "zip is missing entry: $expected" }
}
foreach ($doc in @('INSTALL.md', 'README.md', 'LICENSE', 'NOTICE.md', 'SHA256SUMS.txt', 'BUILD-INFO.json')) {
  $expected = $name + '/' + $doc
  if ($entryNames -notcontains $expected) { throw "zip is missing entry: $expected" }
}
$badSlashes = @($entryNames | Where-Object { $_.Contains('\') })
if ($badSlashes.Count -gt 0) { throw 'zip entries contain backslashes (not portable): ' + ($badSlashes -join ', ') }
$topLevels = @($entryNames | ForEach-Object { ($_ -split '/')[0] } | Sort-Object -Unique)
if ($topLevels.Count -ne 1 -or $topLevels[0] -ne $name) {
  throw ('zip must contain exactly one top-level folder named ' + $name + '; found: ' + ($topLevels -join ', '))
}

$zipFile = Get-Item $zip
$zipHash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
Write-TextNoBom (Join-Path $distDir "$name.zip.sha256") (('{0}  {1}' -f $zipHash, "$name.zip") + "`n")

# dist/ should contain only what gets handed out; keep the staging copy only on request
if (-not $KeepStage) { Remove-Item $stage -Recurse -Force }

# ----------------------------------------------------------------- report ----
$sizeKb = [math]::Round($zipFile.Length / 1KB, 1)
Write-Output ''
Write-Output ("zip:        {0} ({1} KB)" -f $zipFile.FullName, $sizeKb)
Write-Output ("sha256:     {0}" -f $zipHash)
Write-Output ("entries:    {0} files" -f $entryNames.Count)
Write-Output ("content:    {0} chapters / {1} blocks / {2} images / {3} mermaid / {4} slices" -f $chapters, $blocks, $images, $mermaid, $slices)
Write-Output ''
Write-Output 'install command for a classmate:'
Write-Output ('  plugin_manager install_bundle target=<your path>\{0}\plugin' -f $name)
