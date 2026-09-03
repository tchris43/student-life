<#
.SYNOPSIS
  Land a finished worktree branch: gate it, merge it --no-ff, delete the branch,
  remove the worktree.

.DESCRIPTION
  The tail end of every Delegated worktree task is the same four steps, and the
  order matters in a way that is easy to get wrong:

    * The merge CANNOT happen inside the worktree. Git refuses to check out a
      branch that another worktree already holds, so `main` is only reachable
      from the main checkout.
    * A worktree CANNOT delete itself. If an agent session is still living in
      that folder, its shell holds the directory open and `git worktree remove`
      fails with "Permission denied" / "Device or resource busy" -- after git has
      already deregistered it, leaving a stranded folder.

  So this script runs from the MAIN CHECKOUT and is told which branch to land.
  It never assumes where the worktree lives: the path is resolved out of
  `git worktree list --porcelain`, because they are not consistently named
  (student-life-billing sits beside the repo, the Claude-created ones sit under
  summit/v1/.claude/worktrees/).

  It is deliberately CONSERVATIVE. It refuses rather than guesses, it never
  rebases anything on your behalf, and it aborts a conflicted merge instead of
  leaving you in a half-merged main.

.PARAMETER Branch
  The branch to land, e.g. auto-report. Its worktree is looked up from git.

.PARAMETER SkipGate
  Skip the deploy gate. Use only when you have just run it yourself -- the gate
  is the backstop, and a gate you can wave through is theatre.

.PARAMETER DryRun
  Print every step and change nothing.

.EXAMPLE
  .\scripts\close-worktree.ps1 auto-report

.EXAMPLE
  .\scripts\close-worktree.ps1 probe-pipeline -DryRun
#>

[CmdletBinding()]
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string] $Branch,

  [switch] $SkipGate,
  [switch] $DryRun
)

$ErrorActionPreference = 'Stop'

# The main checkout is this script's grandparent (scripts\ lives at the repo root).
$Repo = Split-Path -Parent $PSScriptRoot
$GateDir = Join-Path $Repo 'summit\v1'

function Step($msg)  { Write-Host "==> $msg" -ForegroundColor Cyan }
function Ok($msg)    { Write-Host "    $msg" -ForegroundColor Green }
function Warn($msg)  { Write-Host "    $msg" -ForegroundColor Yellow }
function Die($msg)   { Write-Host "!!! $msg" -ForegroundColor Red; exit 1 }

function Run($exe, $argList, $cwd) {
  if ($DryRun) { Write-Host "    [dry-run] $exe $($argList -join ' ')" -ForegroundColor DarkGray; return '' }
  Push-Location $cwd
  try {
    $out = & $exe @argList
    if ($LASTEXITCODE -ne 0) { throw "$exe $($argList -join ' ') failed (exit $LASTEXITCODE)" }
    return $out
  } finally { Pop-Location }
}

# ---------------------------------------------------------------------------
# 1. Resolve the worktree for this branch. Never guessed from the branch name.
# ---------------------------------------------------------------------------
Step "Locating the worktree for '$Branch'"

$porcelain = & git -C $Repo worktree list --porcelain
if ($LASTEXITCODE -ne 0) { Die "not a git repository: $Repo" }

$wtPath = $null
$current = $null
$currentHead = $null
$detached = @{}
foreach ($line in $porcelain) {
  if ($line -like 'worktree *')  { $current = $line.Substring(9).Trim(); $currentHead = $null }
  elseif ($line -like 'HEAD *')  { $currentHead = $line.Substring(5).Trim() }
  elseif ($line -eq 'detached')  { $detached[$current] = $currentHead }
  elseif ($line -eq "branch refs/heads/$Branch") { $wtPath = $current }
}

if (-not $wtPath) {
  # "No worktree holds this branch" has THREE causes that want three different
  # answers, and collapsing them into one message sends you hunting for a
  # problem that isn't there. Diagnose instead of guessing.
  #
  #   a) SOMEBODY ALREADY LANDED IT. The commits are in main; the branch and its
  #      worktree may already be gone. Nothing is wrong and nothing is left to
  #      do -- but the old message read like a setup error.
  #   b) THE WORKTREE IS DETACHED. git prints `detached` in place of
  #      `branch refs/heads/...`, so the loop above never matches even though
  #      the folder is sitting right there on the branch tip. One checkout fixes
  #      it, and you cannot guess that from "no worktree".
  #   c) Genuinely no such branch.
  #
  # Origin: Taylor 2026-09-03 -- (a) and (b) both surfaced as (c) in one sitting.

  $tip = & git -C $Repo rev-parse --verify --quiet "refs/heads/$Branch"

  if ($tip) {
    & git -C $Repo merge-base --is-ancestor $Branch main
    if ($LASTEXITCODE -eq 0) {
      Ok "'$Branch' is ALREADY MERGED into main -- nothing to land."
      Warn "the branch still exists. Delete it with:"
      Warn "    git -C `"$Repo`" branch -d $Branch"
      exit 0
    }

    $stray = $detached.GetEnumerator() | Where-Object { $_.Value -eq $tip.Trim() } | Select-Object -First 1
    if ($stray) {
      Die "'$Branch' has a worktree at $($stray.Key), but it is in DETACHED HEAD -- git does not report it as holding the branch. Reattach it first:`n    git -C `"$($stray.Key)`" checkout $Branch"
    }

    Die "no worktree is checked out on branch '$Branch'. Existing worktrees:`n$($porcelain -join "`n")"
  }

  # The branch itself is gone. If main carries a merge commit naming it, it
  # landed -- almost always another session running this same script.
  $landed = & git -C $Repo log main --merges --oneline "--grep=$Branch" -1
  if ($landed) {
    Ok "'$Branch' was ALREADY LANDED and cleaned up -- nothing to do."
    Ok "  $landed"
    exit 0
  }

  Die "there is no branch '$Branch', and no worktree holding it. Existing worktrees:`n$($porcelain -join "`n")"
}

$wtFull   = [IO.Path]::GetFullPath($wtPath)
$repoFull = [IO.Path]::GetFullPath($Repo)
if ($wtFull -eq $repoFull) { Die "'$Branch' IS the main checkout. This script lands OTHER worktrees into it." }

Ok "worktree: $wtFull"

# ---------------------------------------------------------------------------
# 2. Refuse on uncommitted work. Landing a branch is not the moment to discover
#    the worktree still had unstaged changes -- they would be silently left
#    behind in a folder about to be deleted.
# ---------------------------------------------------------------------------
Step 'Checking the worktree is clean'

$dirty = & git -C $wtFull status --porcelain
if ($dirty) { Die "'$Branch' has uncommitted changes. Commit or discard them first:`n$($dirty -join "`n")" }
Ok 'clean'

# ---------------------------------------------------------------------------
# 3. The deploy gate, run IN THE WORKTREE, before anything is merged.
#    A fresh worktree usually has no node_modules -- the gate cannot run without
#    them, and a missing-module crash reads exactly like a real failure.
# ---------------------------------------------------------------------------
if ($SkipGate) {
  Warn 'gate SKIPPED at your request -- the pre-push hook is now the only backstop'
} else {
  Step 'Running the deploy gate in the worktree'
  $wtGateDir = Join-Path $wtFull 'summit\v1'
  if (-not (Test-Path $wtGateDir)) { Die "expected $wtGateDir -- has the repo layout moved?" }

  if (-not (Test-Path (Join-Path $wtGateDir 'node_modules'))) {
    Warn 'no node_modules in this worktree; running npm ci first'
    Run 'npm' @('ci', '--no-audit', '--no-fund') $wtGateDir | Out-Null
  }

  if ($DryRun) {
    Write-Host '    [dry-run] node tests/run-gate.js' -ForegroundColor DarkGray
  } else {
    Push-Location $wtGateDir
    try {
      & node tests/run-gate.js
      if ($LASTEXITCODE -ne 0) { Die "deploy gate FAILED on '$Branch'. Fix the code or the test -- never the gate." }
    } finally { Pop-Location }
    Ok 'gate green'
  }
}

# ---------------------------------------------------------------------------
# 4. Merge --no-ff into main, from the main checkout.
#    A conflict is ABORTED rather than left for you to find: resolving it here
#    would mean resolving someone else's branch in a tree you were not looking
#    at. The fix is a rebase in the worktree, which is the author's call.
# ---------------------------------------------------------------------------
Step "Merging '$Branch' into main (--no-ff)"

$mainBranch = (& git -C $Repo rev-parse --abbrev-ref HEAD).Trim()
if ($mainBranch -ne 'main') { Die "the main checkout is on '$mainBranch', not main. Switch it before landing anything." }

$behind = (& git -C $Repo rev-list --count "$Branch..main").Trim()
if ($behind -ne '0') { Warn "'$Branch' is $behind commit(s) behind main -- merging anyway; abort here and rebase if you would rather" }

if ($DryRun) {
  Write-Host "    [dry-run] git merge --no-ff $Branch" -ForegroundColor DarkGray
} else {
  & git -C $Repo merge --no-ff $Branch -m "Merge branch '$Branch'"
  if ($LASTEXITCODE -ne 0) {
    & git -C $Repo merge --abort
    Die "merge conflicted and was ABORTED -- main is untouched. Rebase '$Branch' onto main in its own worktree, then run this again."
  }
  Ok "merged: $((& git -C $Repo rev-parse --short HEAD).Trim())"
}

# ---------------------------------------------------------------------------
# 5. Delete the branch, then the worktree. Order matters: git will not delete a
#    branch a worktree still holds, so the worktree goes first.
#
#    The "busy" case is EXPECTED, not an error: it means an agent session is
#    still open in that folder. The merge has already landed, so this exits
#    successfully and tells you the one thing left to do.
# ---------------------------------------------------------------------------
Step 'Removing the worktree and the branch'

if ($DryRun) {
  Write-Host "    [dry-run] git worktree remove $wtFull" -ForegroundColor DarkGray
  Write-Host "    [dry-run] git branch -d $Branch" -ForegroundColor DarkGray
  Step 'Dry run complete -- nothing was changed.'
  exit 0
}

$stranded = $false
& git -C $Repo worktree remove $wtFull 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  $stranded = $true
  & git -C $Repo worktree remove --force $wtFull 2>&1 | Out-Null
}

& git -C $Repo branch -d $Branch 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Warn "could not delete branch '$Branch' -- it may not be fully merged. Check, then: git branch -D $Branch" }
else { Ok "branch '$Branch' deleted" }

Write-Host ''
if ($stranded -or (Test-Path $wtFull)) {
  Warn 'The worktree FOLDER could not be deleted -- an agent session is still open in it.'
  Warn 'Everything else landed. Close that tab, then run:'
  Write-Host ""
  Write-Host "    git -C $Repo worktree prune; Remove-Item -Recurse -Force '$wtFull'" -ForegroundColor White
  Write-Host ""
} else {
  Ok 'worktree removed'
  Write-Host ''
  Write-Host "'$Branch' is landed. Push when you are ready: git -C $Repo push" -ForegroundColor Green
}
