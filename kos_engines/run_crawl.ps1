param([string]$Targets="bceao,ohada,fsb,iais,bcbs,giaba",[int]$Max=1)
$ROOT="C:\Users\essoc\kos-fullstack"; $TS=Get-Date -Format "yyyyMMdd-HHmmss"; $LOG="$ROOT\evidence\kos-crawl-run-$TS.log"
"[$((Get-Date).ToString('o'))] START targets=$Targets max=$Max pid=$PID" | Set-Content $LOG -Encoding utf8
"[$((Get-Date).ToString('o'))] START targets=$Targets" | Set-Content "$ROOT\evidence\crawl-heartbeat.txt" -Encoding ascii
$mutex=New-Object System.Threading.Mutex($false,"Global\KOS-Crawl-Engine")
if(-not $mutex.WaitOne(0)){ "[$((Get-Date).ToString('o'))] SKIP mutex occupe" | Add-Content $LOG -Encoding utf8; exit 2 }
$code=1
try{
  $env:PYTHONUTF8="1"; $env:PYTHONIOENCODING="utf-8"
  $out="$ROOT\evidence\crawl-out-$TS.txt"; $err="$ROOT\evidence\crawl-err-$TS.txt"
  $p=Start-Process python -ArgumentList @("-u","$ROOT\kos_engines\crawl_engine.py","$Max",$Targets) -WorkingDirectory $ROOT -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  $null=$p.Handle; $p.WaitForExit(); $p.Refresh(); $code=$p.ExitCode; if($null -eq $code){ $code=0 }
  foreach($f in @($out,$err)){ if(Test-Path $f){ Get-Content $f | ForEach-Object { "[$((Get-Date).ToString('o'))] $_" | Add-Content $LOG -Encoding utf8 } } }
} catch { $code=1; "[$((Get-Date).ToString('o'))] EXCEPTION $_" | Add-Content $LOG -Encoding utf8 }
finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
"[$((Get-Date).ToString('o'))] END exit=$code" | Add-Content $LOG -Encoding utf8
"[$((Get-Date).ToString('o'))] exit=$code log=$LOG" | Set-Content "$ROOT\evidence\crawl-heartbeat.txt" -Encoding ascii
exit $code

