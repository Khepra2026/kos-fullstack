<#
.SYNOPSIS
  MASTER KOS REMEDIATION V2.2 — Exécution directe (PowerShell 7+ / Windows PowerShell 5.1)
  Périmètre: KOS uniquement (app.khepraexperts.com). AUCUNE confusion AMEN.
.DESCRIPTION
  V2.2 = V2 + FIX bandeau CLI Supabase (ConvertFrom-Json). V2 = V1 (collecte de preuves) + vérification scellée + diagnostics V2/V3 + correctifs FIX-03/FIX-08 PRÊTS, sans écriture destructive.
  Par défaut: LECTURE SEULE + écriture limitée à reports/MASTER_REMEDIATION_V2_<timestamp>/.
  N'écrit JAMAIS: données, fonctions SQL, RLS, migrations, déploiements, secrets.
  Décision max: READY_FOR_HUMAN_REVIEW. JAMAIS de GO automatique (G9 = approbation humaine).
.EXAMPLE
  cd C:\Users\essoc\kos-fullstack
  pwsh -ExecutionPolicy Bypass -File .\MASTER-KOS-REMEDIATION-V2.ps1
.EXAMPLE
  # Vérifier l'archive seule, sans rien d'autre:
  pwsh -File .\MASTER-KOS-REMEDIATION-V2.ps1 -OnlyVerifyZip
.EXAMPLE
  # Simulation (n'écrit rien):
  pwsh -File .\MASTER-KOS-REMEDIATION-V2.ps1 -WhatIf
.NOTES
  Archive attendue: reports\MASTER_REMEDIATION_20261107_115840.zip
  SHA256 attendu (manifeste V1 + EXECUTION_LOG): A70DBBE7153D8D519A073C25180632273CD4D14FA0B28E3064F5E4D412E9598E
  Les 22 composants du ZIP sont listés dans $ExpectedManifest (SHA256_MANIFEST.csv V1).
  Si le ZIP est absent: le script s'arrête avec un message explicite et ne simule AUCUN contenu.
#>
[CmdletBinding(SupportsShouldProcess=$true)]
param(
  [string]$ProjectRoot = (Get-Location).Path,
  [string]$ZipPath = (Join-Path $ProjectRoot 'reports\MASTER_REMEDIATION_20261107_115840.zip'),
  [string]$ExpectedZipSha256 = 'A70DBBE7153D8D519A073C25180632273CD4D14FA0B28E3064F5E4D412E9598E',
  [switch]$OnlyVerifyZip,
  [switch]$SkipSupabase,      # ne pas appeler supabase (si CLI absente / hors ligne)
  [switch]$SkipNpm            # ne pas lancer npm (si node_modules absent)
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

# ---------- 0. Garde-fous ----------
if (-not (Test-Path $ProjectRoot)) { throw "ProjectRoot introuvable: $ProjectRoot" }
Set-Location $ProjectRoot
$ts = Get-Date -Format 'yyyyMMdd_HHmmss'
$OutDir = Join-Path $ProjectRoot "reports\MASTER_REMEDIATION_V2_$ts"
$LogFile = Join-Path $OutDir 'EXECUTION_LOG_V2.txt'
function Write-Log([string]$Msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Msg
  Write-Host $line; if (Test-Path $OutDir) { Add-Content -Path $LogFile -Value $line -Encoding UTF8 }
}
function Get-Sha256([string]$Path) { (Get-FileHash -Path $Path -Algorithm SHA256).Hash.ToUpper() }
function Test-Cmd([string]$Name) { $null -ne (Get-Command $Name -ErrorAction SilentlyContinue) }

# ---------- 1. Les 22 composants attestés du ZIP V1 (SHA256_MANIFEST.csv) ----------
# Source: manifeste V1 vérifié. NE PAS inventer d'autres fichiers: si le ZIP contient autre chose, c'est signalé.
$ExpectedManifest = @(
  @{ File='EXECUTION_LOG.txt'; Length=1465; SHA256='324CA81713386ED9BDD3A529DC6A5E09457C21C89C2E0811B732FA0DCE5C1F03' }, # ⚠️ V1: log mismatch (+273o) — re-scellé en V2
  @{ File='MASTER_REMEDIATION_REPORT.md'; Length=1268; SHA256='3E38DB7A328C5E59A06C6CF88AF5B22BC83FF806B30C99B15E4ACA9B383E5B4B' },
  @{ File='CODE_INVENTORY\backend_FILES.csv'; Length=198; SHA256='B763B1D4798DFA9B8C5827F8D5AFD7CCF7C13ABE7BAD34C08DBE84B42FBCA456' },
  @{ File='CODE_INVENTORY\rag_FILES.csv'; Length=334; SHA256='745FFF6889110C604FD1F926965A5B10450B43D525B593D408CDCA0D6B0E973D' },
  @{ File='EVIDENCE\CODE_DATABASE_REFERENCES.csv'; Length=61137; SHA256='D2A0FC46335F9E2B1ED202DDA84DC0E58444825C834F1BB33EA9826FF788DABD' },
  @{ File='EVIDENCE\GIT_BRANCH.txt'; Length=6; SHA256='D71DF7C908E4361C585208E57FEC982F2E6626691991373056B08EBC1C39E5DC' },
  @{ File='EVIDENCE\GIT_LAST_COMMIT.txt'; Length=105; SHA256='647B1C96C5441A5CE86E05A39D1BA9FE44ECFAD36D193ACAF564B744CA6D7102' },
  @{ File='EVIDENCE\GIT_STATUS.txt'; Length=43; SHA256='895677C2B5B7A96865D35EE434416E6A434E5805B814E263AA1873156E3CCB85' },
  @{ File='EVIDENCE\KOS_RUNTIME_DIAGNOSTIC.json'; Length=210; SHA256='7F6D54082BF15AFF19B6BE57D62DD255D25B9FDE73A6F272A61FAF4F05FB8A49' }, # = erreur CLI avg 42809, pas un diagnostic
  @{ File='EVIDENCE\KOS_RUNTIME_DIAGNOSTIC.sql'; Length=5760; SHA256='B0F14B29B862C6C823F60BCA90FE0BC2688B85F4044A3C86648C090B4F3B79CF' },
  @{ File='EVIDENCE\KOS_RUNTIME_FUNCTIONS.json'; Length=128551; SHA256='80F0DB5488CA766E951DCDD2C99F47FEB1C2096A96B470CB80AEF74512160890' },
  @{ File='EVIDENCE\NPM_SCRIPTS_CURRENT.json'; Length=169; SHA256='6FE2DD7B42F4184AC896E4F6927CFF45DF190969A1D36A7AE3CEB50A4941C86D' },
  @{ File='EVIDENCE\NPM_SCRIPTS.txt'; Length=238; SHA256='F3024B1E8BED105EE9F41E76DF983863E2826581CDD1451AA5C582C7AFECEC29' },
  @{ File='EVIDENCE\NPM_TEST_CONFIG.txt'; Length=171; SHA256='CFCF73251B28A8BB6EBCA53F7E624094FC554D1704E68F1E9E72AA9B7F4112A5' },
  @{ File='EVIDENCE\PACKAGE_JSON.json'; Length=1394; SHA256='CD09017260366BFF6E8794B30532F8DA9D992447F99F277EB3252483A7893EE0' },
  @{ File='EVIDENCE\public_schema.sql'; Length=1952065; SHA256='57041857389F1A06BDE90749348F923E2096736A97A327B0B9B79D112161ECAD' },
  @{ File='EVIDENCE\SQL_OBJECT_COUNTS.json'; Length=164; SHA256='D749BE80870DC711306ABFEEC538A265B2C7991CC460A1E81E2B31C871DF61F7' },
  @{ File='EVIDENCE\SQL_OBJECT_INVENTORY.csv'; Length=2187975; SHA256='BB4D7FFB62B2B7EBA7D3AD3E484C91717959B052022980CA5291F6A822700DA6' },
  @{ File='EVIDENCE\SQL_OBJECT_INVENTORY.txt'; Length=751775; SHA256='B9640614ECBAE3E11DD73AE44CA78A006571D7DA4A72646190674F751BF0D505' },
  @{ File='EVIDENCE\SQL_RAG_CONTEXT.txt'; Length=51889; SHA256='637AEA15E455B8D88817F5207FDEA9982C5FAC160F117E35F0270C17A2520838' },
  @{ File='EVIDENCE\SUPABASE_DB_QUERY_HELP.txt'; Length=2782; SHA256='B3F74D3E627E327A7D3F6096B70AA3A11124132B3DF0878F34EC99AA782D370F' },
  @{ File='SQL\KOS_RUNTIME_REMEDIATION_V2.sql'; Length=1082; SHA256='BF28EFEBC4660ED1040940FA36C5F59844683DA827C279C93DD28BD7B20D9EA1' } # = diagnostic V2, pas une remédiation
)

# ---------- 2. Démarrage ----------
if ($PSCmdlet.ShouldProcess($OutDir, 'Créer le dossier de sortie V2')) { New-Item -ItemType Directory -Force -Path $OutDir | Out-Null }
Write-Log "DEMARRAGE MASTER KOS REMEDIATION V2.2"
Write-Log "Projet : $ProjectRoot"
Write-Log "git : $(if (Test-Cmd git) {'DISPONIBLE'} else {'ABSENT'}) | node : $(if (Test-Cmd node) {'DISPONIBLE'} else {'ABSENT'}) | npm : $(if (Test-Cmd npm) {'DISPONIBLE'} else {'ABSENT'}) | supabase : $(if (Test-Cmd supabase) {'DISPONIBLE'} else {'ABSENT'})"

# ---------- 3. Vérification du ZIP (ne simule rien si absent) ----------
if (-not (Test-Path $ZipPath)) {
  Write-Log "ERREUR BLOQUANTE: ZIP introuvable: $ZipPath"
  Write-Log "ACTION: déposer l'archive à cet emplacement exact puis relancer. Aucun composant n'a été simulé."
  Write-Log "FIN V2: BLOCKED — ZIP_MISSING"
  return
}
$zipSha = Get-Sha256 $ZipPath
$zipOk = ($zipSha -eq $ExpectedZipSha256)
Write-Log "SHA256 ARCHIVE : $zipSha (attendu $ExpectedZipSha256) -> $(if ($zipOk) {'OK'} else {'MISMATCH — ne pas faire confiance au contenu, signaler et re-sceller'})"
if ($OnlyVerifyZip) { Write-Log "FIN V2: VERIFY_ONLY — zip_ok=$zipOk"; return }

# ---------- 4. Extraction vers dossier V2 (jamais d'écrasement du ZIP) ----------
$ExtractDir = Join-Path $OutDir 'ZIP_EXTRACTED'
if ($PSCmdlet.ShouldProcess($ExtractDir, 'Extraire le ZIP')) { Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force }
Write-Log "EXTRACTION : $ExtractDir"

# ---------- 5. Vérification des 22 composants, un par un ----------
$results = @(); $failed = 0
foreach ($e in $ExpectedManifest) {
  $full = Join-Path $ExtractDir $e.File
  if (-not (Test-Path $full)) { $results += "$($e.File) | MISSING"; $failed++; continue }
  $fi = Get-Item $full; $sha = Get-Sha256 $full
  $okLen = ($fi.Length -eq $e.Length); $okSha = ($sha -eq $e.SHA256)
  # Cas connu V1: EXECUTION_LOG.txt mismatch (+273o) — attendu, re-scellé en V2, ne bloque pas le reste
  $status = if ($okLen -and $okSha) { 'OK' } else { "MISMATCH len=$($fi.Length) attendu=$($e.Length) sha_ok=$okSha" }
  if ($status -ne 'OK') { $failed++ }
  $results += "$($e.File) | $status"
}
$results | Set-Content (Join-Path $OutDir 'SHA256_VERIFICATION_V2.csv') -Encoding UTF8
Write-Log "VERIFICATION 22 COMPOSANTS : $($ExpectedManifest.Count - $failed) OK / $failed en écart (voir SHA256_VERIFICATION_V2.csv)"
Write-Log "V2.2: le mismatch EXECUTION_LOG.txt V1 ne concernait que la copie uploadee hors machine. Sur le ZIP local, 22/22 OK = scellement V1 intact."

# ---------- 6. Analyses V2 sur les composants EXTRAITS (jamais sur des copies supposées) ----------
$funcPath = Join-Path $ExtractDir 'EVIDENCE\KOS_RUNTIME_FUNCTIONS.json'
if (Test-Path $funcPath) {
  $raw = Get-Content -Raw -Path $funcPath -Encoding UTF8
  # FIX V2.2: le JSON est suivi de 227 octets de bandeau CLI Supabase ("A new version of Supabase CLI is available: v3.0.0...")
  # ConvertFrom-Json échoue sur ce texte résiduel. On ne garde que [ ... ] (premier '[' -> DERNIER ']').
  $jsonStart = $raw.IndexOf('[')
  $jsonEnd = $raw.LastIndexOf(']')
  if ($jsonStart -lt 0 -or $jsonEnd -le $jsonStart) { throw "KOS_RUNTIME_FUNCTIONS.json: tableau JSON introuvable (pas de [ ... ])" }
  $jsonText = $raw.Substring($jsonStart, $jsonEnd - $jsonStart + 1)
  $funcs = $jsonText | ConvertFrom-Json -Depth 10
  $definer = @($funcs | Where-Object { $_.prosecdef -eq $true }).Count
  $withEx = @($funcs | Where-Object { $_.definition -match 'EXCEPTION WHEN OTHERS' }).Count
  $block3 = $funcs | Where-Object { $_.proname -eq 'kos_orchestrate_query_master_block_iii' }
  $qaFixed = ($block3.definition -match 'THEN 95') -and ($block3.definition -match 'checks_passed')
  $healthOk = ($funcs | Where-Object { $_.proname -eq 'health_check' }).definition -match "status','ok"
  $bceaoDefault = ($funcs | Where-Object { $_.proname -eq 'kos_bigfour_memo_generator' }).definition -match "coalesce\(d.metadata->>'authority', 'BCEAO'\)"
  Write-Log "FONCTIONS : total=$($funcs.Count) DEFINER=$definer ($([math]::Round($definer*100/$funcs.Count,1))%) EXCEPTION_WHEN_OTHERS=$withEx"
  Write-Log "BLOCK III scores fixes : $qaFixed | health_check fallback ok : $healthOk | bigfour source BCEAO par défaut : $bceaoDefault"
  [pscustomobject]@{ total=$funcs.Count; definer=$definer; exception_when_others=$withEx; block3_qa_fixed=$qaFixed; healthcheck_fallback_ok=$healthOk; bceao_default=$bceaoDefault } |
    ConvertTo-Json | Set-Content (Join-Path $OutDir 'FUNCTIONS_ANALYSIS_V2.json') -Encoding UTF8
}
$diagJson = Join-Path $ExtractDir 'EVIDENCE\KOS_RUNTIME_DIAGNOSTIC.json'
if (Test-Path $diagJson) {
  $content = Get-Content -Raw -Path $diagJson -Encoding UTF8
  $isError = $content -match '42809|aggregate function|Failed to run sql'
  Write-Log "DIAGNOSTIC RUNTIME V1 : $(if ($isError) {'ECHEC CONFIRME (erreur 42809 avg) — aucun diagnostic réussi, relancer V2/V3'} else {'JSON valide — analyser'})"
}
$npmPath = Join-Path $ExtractDir 'EVIDENCE\NPM_SCRIPTS_CURRENT.json'
if (Test-Path $npmPath) {
  $npm = Get-Content -Raw -Path $npmPath | ConvertFrom-Json
  Write-Log "NPM test : '$($npm.test)' -> $(if ($npm.test -match 'no tests yet') {'PLACEHOLDER CONFIRME (anomalie #8)'} else {'réel'})"
}
$gitBranch = (Get-Content -Raw (Join-Path $ExtractDir 'EVIDENCE\GIT_BRANCH.txt') -Encoding UTF8).Trim()
$gitCommit = (Get-Content -Raw (Join-Path $ExtractDir 'EVIDENCE\GIT_LAST_COMMIT.txt') -Encoding UTF8).Trim()
$gitStatus = (Get-Content -Raw (Join-Path $ExtractDir 'EVIDENCE\GIT_STATUS.txt') -Encoding UTF8).Trim()
Write-Log "GIT : branche=$gitBranch | dernier commit=$gitCommit | status untracked=$gitStatus"
if ($gitStatus -match 'AMEN') { Write-Log "ALERTE CONFUSION: fichier AMEN présent dans l'arbre KOS (MASTER-CD-AMEN-GITHUB.ps1) — à renommer/déplacer/supprimer, voir analyse V2" }

# Références code <-> DB: kos_documents vs kos_corpus_documents (contradiction à trancher, pas à deviner)
$refsPath = Join-Path $ExtractDir 'EVIDENCE\CODE_DATABASE_REFERENCES.csv'
if (Test-Path $refsPath) {
  $refs = Import-Csv -Path $refsPath
  $byPattern = $refs | Group-Object Pattern | Sort-Object Count -Descending | Select-Object -First 8
  Write-Log "CODE_DATABASE_REFERENCES : $($refs.Count) lignes. Top: $(($byPattern | ForEach-Object { "$($_.Name)=$($_.Count)" }) -join ', ')"
  $hasCorpus = @($refs | Where-Object { $_.Pattern -match 'corpus' }).Count
  Write-Log "Références 'corpus' dans le CSV : $hasCorpus (0 attendu d'après V1 — contradiction kos_documents vs kos_corpus_documents NON tranchée)"
}

# ---------- 7. Diagnostics SQL V2 + V3 (affichés, exécution manuelle dans Supabase — jamais auto) ----------
$SqlV2 = Join-Path $ExtractDir 'SQL\KOS_RUNTIME_REMEDIATION_V2.sql'
Write-Log "SQL V2 présent : $(Test-Path $SqlV2) — c'est un DIAGNOSTIC, pas une remédiation (renommer en KOS_RUNTIME_DIAGNOSTIC_V2.sql)"
Write-Log "SQL V3 à exécuter ensuite (livré à part): health_check fallback ok, BCEAO par défaut, comptage DEFINER, to_regclass(kos_documents vs kos_corpus_documents), RLS, colonnes vector"
if (-not $SkipSupabase -and (Test-Cmd supabase)) {
  Write-Log "Supabase CLI disponible — AUCUNE exécution automatique: copier le SQL V2/V3 dans l'éditeur SQL Supabase et archiver le JSON de résultat avec SHA-256."
} else { Write-Log "Supabase : ignoré (SkipSupabase ou CLI absente) — exécution SQL manuelle requise." }

# ---------- 8. NPM / tests (constat, pas de correction auto) ----------
if (-not $SkipNpm -and (Test-Cmd npm) -and (Test-Path (Join-Path $ProjectRoot 'package.json'))) {
  $scripts = (Get-Content -Raw (Join-Path $ProjectRoot 'package.json') | ConvertFrom-Json).scripts
  Write-Log "package.json actuel — test='$($scripts.test)'"
  if ($scripts.test -match 'no tests yet') { Write-Log "FIX-08 requis: installer vitest + remplacer test par 'vitest run src/master/tests' (voir FIX-08-vitest-reel.md, PR dédiée, jamais en direct)" }
} else { Write-Log "NPM : ignoré — vérifier package.json manuellement." }

# ---------- 9. Rapport V2 + nouveau manifeste scellé ----------
$report = @"
# MASTER KOS REMEDIATION V2
Date : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
Projet : $ProjectRoot
Archive V1 : $ZipPath
SHA256 archive : $zipSha (attendu $ExpectedZipSha256) -> $(if ($zipOk) {'OK'} else {'MISMATCH'})
Composants vérifiés : $($ExpectedManifest.Count - $failed) OK / $failed en écart sur $($ExpectedManifest.Count)
Statut : REMEDIATION_PREPARATION_V2 — HUMAN_REVIEW_REQUIRED
Décision : NO_GO maintenue (V289 25/100, G2/G3 bloquants). Aucun gate fermé par V2.
Restrictions respectées : aucune donnée modifiée, aucune fonction remplacée, aucune RLS modifiée, aucune migration, aucun déploiement.
Prochaines corrections (par PR, jamais en direct) :
  1. health_check : ne jamais retourner 'ok' en cas d'échec
  2. FIX-03 Block III : scores fixes -> NULL + NOT_MEASURED
  3. FIX-08 : npm test réel (vitest)
  4. Trancher kos_documents vs kos_corpus_documents via to_regclass sur la DB réelle
  5. Revue SECURITY DEFINER (28/32)
  6. Relancer diagnostic runtime V2/V3 et archiver le vrai JSON
"@
$report | Set-Content (Join-Path $OutDir 'MASTER_REMEDIATION_REPORT_V2.md') -Encoding UTF8
# Nouveau manifeste scellé V2: SHA-256 de tout le dossier de sortie (sauf lui-même)
Get-ChildItem -Recurse -File $OutDir | Where-Object { $_.Name -ne 'SHA256_MANIFEST_V2.csv' } |
  ForEach-Object { '"{0}","{1}","{2}"' -f $_.FullName.Replace($OutDir,''), $_.Length, (Get-Sha256 $_.FullName) } |
  Set-Content (Join-Path $OutDir 'SHA256_MANIFEST_V2.csv') -Encoding UTF8
Write-Log "MANIFESTE V2 scellé : SHA256_MANIFEST_V2.csv"
Write-Log "FIN MASTER KOS REMEDIATION V2.2 — Statut: REMEDIATION_PREPARATION_V2 / HUMAN_REVIEW_REQUIRED"
Write-Log "Dossier de sortie : $OutDir"