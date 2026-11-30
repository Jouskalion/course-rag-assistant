$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$env:RAG_APP_HOME = $taskRoot
$java = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/java.exe' } else { 'java.exe' }
Push-Location -LiteralPath (Join-Path $taskRoot 'backend')
try {
    & $java '-Djdk.httpclient.disableRetryConnect=true' '-Djdk.httpclient.enableAllMethodRetry=false' -jar target/course-rag-backend.jar
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
