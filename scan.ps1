$found = @()
$commits = git -C $PSScriptRoot rev-list --all
if ($LASTEXITCODE -ne 0) {
  throw "git rev-list failed with exit code $LASTEXITCODE"
}
foreach ($c in $commits) {
  $r = git -C $PSScriptRoot grep -I -E 'sk-ant-api03|sk_test_51Sa|whsec_7d8ea|KwqK75m5' $c 2>$null
  $grepExit = $LASTEXITCODE
  if ($grepExit -eq 0) {
    if ($r) { $found += $r }
  }
  elseif ($grepExit -ne 1) {
    Write-Error ("git grep failed for commit " + $c + " with exit code " + $grepExit)
  }
}
Write-Output ("scanned commits: " + $commits.Count)
$found | Sort-Object -Unique | Select-Object -First 60
