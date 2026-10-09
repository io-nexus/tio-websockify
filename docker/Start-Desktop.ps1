param(
    [string]$Distribution = 'Ubuntu',
    [string]$BuildProxy = '',
    [string]$ChromeProxy = ''
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    & build
    if ($LASTEXITCODE -ne 0) {
        throw 'Java build failed.'
    }
    & wsl -d $Distribution -u root -- env "BUILD_PROXY=$BuildProxy" "CHROME_PROXY_SERVER=$ChromeProxy" bash ./docker/wsl-desktop.sh up
    if ($LASTEXITCODE -ne 0) {
        throw 'Desktop container startup failed.'
    }
    Write-Host 'Keep this WSL terminal open while using the desktop. Type exit to close it.'
    & wsl -d $Distribution
} finally {
    Pop-Location
}
