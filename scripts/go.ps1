# One-command launcher for the course-rag-assistant project.
# Usage:
#   .\scripts\go.ps1          # dev mode: start backend + frontend dev server (skips what is already running)
#   .\scripts\go.ps1 deploy   # package mode: run build.ps1 then start the packaged jar
param(
    [ValidateSet('dev', 'deploy')]
    [string]$Mode = 'dev'
)

$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot

function Test-Url {
    param([string]$Url)
    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
        return ($response.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Start-NewWindow {
    param([string]$Title, [string]$Command)
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-Command', $Command) -WindowStyle Normal | Out-Null
    Write-Host "[go] started new window: $Title"
}

if ($Mode -eq 'deploy') {
    Write-Host '[go] deploy mode: packaging (this may take a few minutes on first run)...'
    & (Join-Path $PSScriptRoot 'build.ps1')
    if ($LASTEXITCODE -ne 0) { Write-Host '[go] build FAILED, aborting.' -ForegroundColor Red; exit $LASTEXITCODE }
    Write-Host '[go] build OK, starting packaged jar...'
    & (Join-Path $PSScriptRoot 'start-packaged.ps1')
    exit $LASTEXITCODE
}

# ---------- dev mode ----------
$backendRunning = Test-Url 'http://127.0.0.1:8000/api/v1/health'
if ($backendRunning) {
    Write-Host '[go] backend already running on :8000, skip.'
} else {
    $backendCmd = "`$env:RAG_APP_HOME='$taskRoot'; Set-Location -LiteralPath '$taskRoot\backend'; .\mvnw.cmd spring-boot:run"
    Start-NewWindow -Title 'backend :8000' -Command $backendCmd
}

$frontendDir = Join-Path $taskRoot 'frontend'
if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) {
    Write-Host '[go] node_modules missing, installing dependencies (one-time, takes a while)...'
    Push-Location $frontendDir
    & npm.cmd install
    Pop-Location
    if ($LASTEXITCODE -ne 0) { Write-Host '[go] npm install FAILED.' -ForegroundColor Red; exit $LASTEXITCODE }
}

$viteRunning = $false
if ($backendRunning) { Start-Sleep -Seconds 1 }
try {
    $viteRunning = (Test-Url 'http://127.0.0.1:5173/')
} catch { $viteRunning = $false }
if ($viteRunning) {
    Write-Host '[go] frontend dev server already running on :5173, skip.'
} else {
    $viteCmd = "Set-Location -LiteralPath '$frontendDir'; npm.cmd run dev"
    Start-NewWindow -Title 'frontend :5173' -Command $viteCmd
}

# ---------- wait and report ----------
Write-Host '[go] waiting for services to come up...'
$backendOk = $false
$viteOk = $false
for ($i = 0; $i -lt 30; $i++) {
    if (-not $backendOk) { $backendOk = Test-Url 'http://127.0.0.1:8000/api/v1/health' }
    if (-not $viteOk) { $viteOk = Test-Url 'http://127.0.0.1:5173/' }
    if ($backendOk -and $viteOk) { break }
    Start-Sleep -Seconds 2
}

Write-Host ''
Write-Host '==================== status ===================='
Write-Host ("backend  http://127.0.0.1:8000   {0}" -f $(if ($backendOk) { 'READY' } else { 'NOT READY YET (first run compiles, keep waiting or check its window)' }))
Write-Host ("frontend http://127.0.0.1:5173   {0}" -f $(if ($viteOk) { 'READY' } else { 'NOT READY YET' }))
Write-Host '================================================'
Write-Host 'Open http://127.0.0.1:5173 in your browser. Frontend hot-reloads on file changes.'
if ($backendOk) {
    try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/v1/health' -TimeoutSec 5
        Write-Host ("health: database_ready={0} model_configured={1}" -f $health.database_ready, $health.model_configured)
    } catch { Write-Host 'health: could not parse response.' }
}
if (-not ($backendOk -and $viteOk)) { exit 1 }
