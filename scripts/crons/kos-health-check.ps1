$ROOT="C:\Users\essoc\kos-fullstack"; $TS=Get-Date -Format "yyyyMMdd-HHmmss"
$LOG="$ROOT\evidence\kos-health-$TS.log"
$mutex=New-Object System.Threading.Mutex($false,"Global\KOS-Health-Check")
if(-not $mutex.WaitOne(0)){ exit 2 }
$fail=0
try{
  foreach($u in @('https://khepraexperts.com/','https://app.khepraexperts.com/','https://amen.khepraexperts.com/')){
    try{ $r=Invoke-WebRequest $u -Method Head -TimeoutSec 15 -UseBasicParsing; "OK $u $($r.StatusCode)" | Add-Content $LOG -Encoding utf8 }
    catch{ $fail++; "FAIL $u $($_.Exception.Message)" | Add-Content $LOG -Encoding utf8 }
  }
  try{ $r=Invoke-WebRequest 'https://pgfwhahiwqvqeahpirjx.supabase.co/functions/v1/kos-site-health-check' -Method Post -Body '{}' -ContentType 'application/json' -TimeoutSec 20 -UseBasicParsing; "OK edge-health $($r.StatusCode)" | Add-Content $LOG -Encoding utf8 }
  catch{ $fail++; "FAIL edge-health $($_.Exception.Message)" | Add-Content $LOG -Encoding utf8 }
} finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
"[$(Get-Date -Format o)] exit=$fail log=$LOG" | Set-Content "$ROOT\evidence\health-heartbeat.txt" -Encoding ascii
exit $fail
