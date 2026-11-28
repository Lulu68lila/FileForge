# Builds the Windows installer and portable exe. NSIS cannot read paths longer than
# 260 characters, so the build runs from a temporary drive letter mapped with `subst`
# and the mapping is removed afterwards.
#   .\scripts\package-win.ps1                 # build into release\
#   .\scripts\package-win.ps1 -Publish        # build and publish to GitHub Releases (needs GH_TOKEN)
param([switch]$Publish)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path "$PSScriptRoot\..").Path
Push-Location $project
try {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
} finally { Pop-Location }

$used = (Get-PSDrive -PSProvider FileSystem).Name
$letter = @('R', 'Q', 'W', 'Y', 'Z', 'X', 'V') | Where-Object { $used -notcontains $_ } | Select-Object -First 1
if (-not $letter) { throw 'No free drive letter for the temporary build path' }
subst "$($letter):" $project
try {
  Push-Location "$($letter):\"
  $mode = if ($Publish) { 'always' } else { 'never' }
  npx electron-builder --win --x64 --publish $mode
  if ($LASTEXITCODE -ne 0) { throw 'electron-builder failed' }
} finally {
  Pop-Location
  subst "$($letter):" /D
}
