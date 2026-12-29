# KINAN security review: scan a full tracked-source archive if Defender is usable.
# This script NEVER alters Defender preferences or exclusions.
$ErrorActionPreference = 'Stop'
$report = Get-MpComputerStatus -ErrorAction SilentlyContinue
if (-not $report -or -not $report.AntivirusEnabled) {
  Write-Host 'DEFENDER_RESULT=UNAVAILABLE (hosted-runner Microsoft Defender not enabled)'
  Write-Warning 'Cannot attest Microsoft Defender scan on this CI host; Windows device scan remains required before release.'
  exit 0
}
$zip = Join-Path $env:RUNNER_TEMP 'kinan-reviewed-source.zip'
& git archive HEAD -o $zip
if ($LASTEXITCODE -ne 0) { throw 'Cannot create tracked-source archive for scanning' }
Start-MpScan -ScanType CustomScan -ScanPath $zip -ErrorAction Stop
if (-not (Test-Path -LiteralPath $zip)) { throw 'Candidate ZIP disappeared during Defender scan (possible quarantine)' }
$detect = @(Get-MpThreatDetection -ErrorAction SilentlyContinue | Where-Object {
  ($_.Resources -join ';') -like '*kinan-reviewed-source.zip*'
})
if ($detect.Count -gt 0) {
  $detect | Select-Object ThreatID,InitialDetectionTime,ActionSuccess | Format-List
  throw 'Microsoft Defender detection in reviewed KINAN source ZIP'
}
Write-Host 'DEFENDER_RESULT=NO_DETECTION for CI-generated candidate ZIP (not a Windows release verdict)'
