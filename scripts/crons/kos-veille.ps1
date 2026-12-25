$ROOT="C:\Users\essoc\kos-fullstack"; $TS=Get-Date -Format "yyyyMMdd-HHmmss"
$LOG="$ROOT\evidence\kos-veille-$TS.log"; $fail=0
foreach($h in @('khepraexperts.com','app.khepraexperts.com','amen.khepraexperts.com')){
  try{
    $r=Invoke-WebRequest "https://$h/" -Method Head -TimeoutSec 15 -UseBasicParsing
    $hsts=$r.Headers['Strict-Transport-Security']; $xcto=$r.Headers['X-Content-Type-Options']; $xfo=$r.Headers['X-Frame-Options']
    "HEADERS $h status=$($r.StatusCode) hsts=$hsts xcto=$xcto xfo=$xfo" | Add-Content $LOG -Encoding utf8
    if(-not $hsts){ $fail++; "MANQUE HSTS $h" | Add-Content $LOG -Encoding utf8 }
  }catch{ $fail++; "FAIL $h $($_.Exception.Message)" | Add-Content $LOG -Encoding utf8 }
  try{
    $tcp=New-Object Net.Sockets.TcpClient($h,443)
    $ssl=New-Object Net.Security.SslStream($tcp.GetStream(),$false,({$true} -as [Net.Security.RemoteCertificateValidationCallback]))
    $ssl.AuthenticateAsClient($h)
    $cert=New-Object Security.Cryptography.X509Certificates.X509Certificate2($ssl.RemoteCertificate)
    $jours=[math]::Round(($cert.NotAfter-(Get-Date)).TotalDays)
    "SSL $h expire=$($cert.NotAfter) jours_restants=$jours" | Add-Content $LOG -Encoding utf8
    if($jours -lt 21){ $fail++; "SSL_PROCHE_EXPIRATION $h $jours jours" | Add-Content $LOG -Encoding utf8 }
    $ssl.Dispose(); $tcp.Dispose()
  }catch{ $fail++; "SSL_FAIL $h $($_.Exception.Message)" | Add-Content $LOG -Encoding utf8 }
}
"[$(Get-Date -Format o)] exit=$fail log=$LOG" | Set-Content "$ROOT\evidence\veille-heartbeat.txt" -Encoding ascii
exit $fail
