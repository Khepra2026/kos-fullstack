param([Parameter(Mandatory=$true)][string]$ConfigPath)
chcp 65001 | Out-Null
$ErrorActionPreference = "Continue"
$cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
Set-Location $cfg.root
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
$log = ".\bridge\evidence\agent-$ts.log"
function Log($m){ $l="[$(Get-Date -Format o)] $m"; Write-Host $l; Add-Content $log $l -Encoding utf8 }

Log "START project=$($cfg.project) root=$($cfg.root)"

Get-ChildItem .\bridge\inbox\*.json -ErrorAction SilentlyContinue | ForEach-Object {
  $taskFile = $_
  try {
    $task = Get-Content $taskFile.FullName -Raw | ConvertFrom-Json
    if ($cfg.allowed_actions -notcontains $task.action) { throw "ACTION_FORBIDDEN $($task.action)" }
    Log "TASK id=$($task.id) action=$($task.action)"
    $result = [ordered]@{ id=$task.id; project=$cfg.project; action=$task.action; ts=(Get-Date -Format o); status="OK"; output="" }

    switch ($task.action) {
      "HEALTH_CHECK" { $result.output = (Get-Date -Format o) + " pwsh=" + $PSVersionTable.PSVersion }
      "DOCKER_PS" { $result.output = (docker ps --format "{{.Names}} {{.Status}}" 2>&1 | Out-String) }
      "OLLAMA_TAGS" { $result.output = (Invoke-RestMethod http://localhost:11434/api/tags -TimeoutSec 10 | ConvertTo-Json -Depth 5) }
      "GIT_STATUS" { $result.output = (git status --porcelain 2>&1 | Out-String) }
      "SITE_HTTP_CHECK" {
        $out = @()
        foreach($u in $cfg.sites){ try{ $r=Invoke-WebRequest $u -Method Head -TimeoutSec 15; $out += "$u $($r.StatusCode)" }catch{ $out += "$u ERROR $($_.Exception.Message)" } }
        $result.output = $out -join "`n"
      }
      "RUN_SCRIPT_WHITELIST" {
        if ($cfg.whitelist_scripts -notcontains $task.script) { throw "SCRIPT_NOT_WHITELISTED $($task.script)" }
        if (-not (Test-Path $task.script)) { throw "SCRIPT_NOT_FOUND $($task.script)" }
        $result.output = (python $task.script --help 2>&1 | Out-String)
      }
      "EVIDENCE_TAIL" { $result.output = (Get-Content .\evidence\llm-heartbeat.txt -Tail 50 -ErrorAction SilentlyContinue | Out-String) }
      default { throw "NOT_IMPLEMENTED $($task.action)" }
    }
  } catch {
    $result = [ordered]@{ id=$task.id; project=$cfg.project; action=$task.action; ts=(Get-Date -Format o); status="FAIL"; output=$_.Exception.Message }
    Log "FAIL $($_.Exception.Message)"
  }
  $result | ConvertTo-Json -Depth 5 | Set-Content ".\bridge\outbox\$($result.id).result.json" -Encoding utf8
  Move-Item $taskFile.FullName ".\bridge\evidence\$($taskFile.Name).done" -Force
  Log "DONE id=$($result.id) status=$($result.status)"
}
Log "END"
