# Mise à jour de Carnet sur PC, sans l'installeur NSIS (il plante sur certaines versions de Windows).
# Lancé par Carnet juste avant de se fermer : attend la fermeture, copie la nouvelle version, relance.
$cfg = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot "carnet-updater.json") | ConvertFrom-Json
$WaitPid = [int]$cfg.pid
$Source = [string]$cfg.source
$Dest = [string]$cfg.dest
$Version = [string]$cfg.version
$log = Join-Path $env:TEMP "carnet-update.log"
function Write-Log($m) { Add-Content -Path $log -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $m) -Encoding UTF8 }
Set-Content -Path $log -Value "Mise à jour Carnet vers $Version" -Encoding UTF8
Write-Log "Source $Source -> $Dest"

# 1. Attendre que Carnet soit complètement fermé (processus principal + sous-processus)
try { Wait-Process -Id $WaitPid -Timeout 30 -ErrorAction Stop } catch {}
for ($i = 0; $i -lt 40; $i++) {
  $left = Get-Process -Name Carnet -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($Dest, [StringComparison]::OrdinalIgnoreCase) }
  if (-not $left) { break }
  Start-Sleep -Milliseconds 500
}
Start-Sleep -Milliseconds 500

# 2. Copie des nouveaux fichiers (robocopy réessaie si un fichier est encore verrouillé)
& robocopy $Source $Dest /E /R:10 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
$code = $LASTEXITCODE
Write-Log "robocopy code $code"

# 3. Version affichée dans « Applications installées » de Windows
if ($code -lt 8) {
  Get-ChildItem "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall" -ErrorAction SilentlyContinue | ForEach-Object {
    $p = Get-ItemProperty $_.PSPath
    if ($p.DisplayName -like "Carnet*") {
      Set-ItemProperty $_.PSPath -Name DisplayVersion -Value $Version
      Set-ItemProperty $_.PSPath -Name DisplayName -Value "Carnet $Version"
    }
  }
}

# 4. Relance
$exe = Join-Path $Dest "Carnet.exe"
if (Test-Path $exe) { Start-Process -FilePath $exe; Write-Log "Relancé" } else { Write-Log "Carnet.exe introuvable !" }
