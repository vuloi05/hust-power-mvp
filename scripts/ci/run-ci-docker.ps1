$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $RepoRoot

# Ensure zero live LLM API keys are exposed to any CI container
Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(GROQ_API_KEY|OPENROUTER_API_KEY|ORCAROUTER_API_KEY|NINENOUTER|.*9ROUTER)'
} | ForEach-Object {
    Remove-Item "Env:$($_.Name)" -ErrorAction SilentlyContinue
}

# Set TESTCONTAINERS_HOST_OVERRIDE on Docker Desktop (Windows/macOS) if unset
$isNativeLinux = $false
if ($IsLinux) {
    $procVersion = if (Test-Path '/proc/version') { Get-Content '/proc/version' -Raw } else { '' }
    $isWsl = (Test-Path '/proc/sys/fs/binfmt_misc/WSLInterop') -or (-not [string]::IsNullOrEmpty($env:WSL_DISTRO_NAME)) -or ($procVersion -match 'wsl')
    if (-not $isWsl) {
        $isNativeLinux = $true
    }
}
if (-not $isNativeLinux) {
    if (-not $env:TESTCONTAINERS_HOST_OVERRIDE) {
        $env:TESTCONTAINERS_HOST_OVERRIDE = 'host.docker.internal'
    }
} else {
    Remove-Item Env:TESTCONTAINERS_HOST_OVERRIDE -ErrorAction SilentlyContinue
}

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)][scriptblock]$Command
    )
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "Step failed with exit code $LASTEXITCODE"
    }
}

try {
    Write-Host '==> [1/9] Checking .gemini == .claude parity, forbidden files, and secret patterns...'
    $geminiRoot = (Resolve-Path '.gemini').Path
    $claudeRoot = (Resolve-Path '.claude').Path
    $geminiFiles = Get-ChildItem -Path '.gemini/rules', '.gemini/skills' -Recurse -File |
        ForEach-Object { $_.FullName.Substring($geminiRoot.Length + 1).Replace('\', '/') } |
        Sort-Object
    $claudeFiles = Get-ChildItem -Path '.claude/rules', '.claude/skills' -Recurse -File |
        ForEach-Object { $_.FullName.Substring($claudeRoot.Length + 1).Replace('\', '/') } |
        Sort-Object

    if ($geminiFiles.Count -ne 18 -or $claudeFiles.Count -ne 18) {
        throw "Expected 18 files in .gemini/{rules,skills} and .claude/{rules,skills}, got gemini=$($geminiFiles.Count) claude=$($claudeFiles.Count)"
    }

    for ($i = 0; $i -lt $geminiFiles.Count; $i++) {
        if ($geminiFiles[$i] -ne $claudeFiles[$i]) {
            throw "Parity mismatch in file list: $($geminiFiles[$i]) != $($claudeFiles[$i])"
        }
        $hG = (Get-FileHash -Path (Join-Path '.gemini' $geminiFiles[$i]) -Algorithm SHA256).Hash
        $hC = (Get-FileHash -Path (Join-Path '.claude' $claudeFiles[$i]) -Algorithm SHA256).Hash
        if ($hG -ne $hC) {
            throw "SHA-256 mismatch for $($geminiFiles[$i]): .gemini=$hG .claude=$hC"
        }
    }
    Write-Host 'Parity OK: 18/18 files match by SHA-256.'

    $trackedFiles = & git ls-files
    if ($LASTEXITCODE -ne 0) { throw 'git ls-files failed' }
    $forbiddenTracked = $trackedFiles | Where-Object {
        ($_ -match '(^|/)\.env$' -or $_ -match '(^|/)\.env\.' -or $_ -match '\.pem$' -or $_ -match '\.key$' -or $_ -match '(^|/)Server(/|$)') -and
        ($_ -notmatch '(^|/)\.env\.example$')
    }
    if ($forbiddenTracked) {
        throw "Forbidden tracked files detected:`n$($forbiddenTracked -join "`n")"
    }

    $stagedFiles = & git diff --cached --name-only
    if ($LASTEXITCODE -ne 0) { throw 'git diff --cached --name-only failed' }
    $forbiddenStaged = $stagedFiles | Where-Object {
        ($_ -match '(^|/)\.env$' -or $_ -match '(^|/)\.env\.' -or $_ -match '\.pem$' -or $_ -match '\.key$' -or $_ -match '(^|/)Server(/|$)') -and
        ($_ -notmatch '(^|/)\.env\.example$')
    }
    if ($forbiddenStaged) {
        throw "Forbidden staged files detected:`n$($forbiddenStaged -join "`n")"
    }

    $secretRegex = '(^|[^A-Za-z0-9_])(BEGIN (RSA|EC|OPENSSH|PGP|PRIVATE) KEY|sk-(orca|or-v1|proj|ant|svcacct|live|test)-[-A-Za-z0-9_]{16,}|sk-[A-Za-z0-9]{20,}|GOCSPX-[-A-Za-z0-9_]{20,}|gsk_[-A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,})'
    $secretMatches = & git grep -I -nE $secretRegex
    if ($LASTEXITCODE -eq 0 -and $secretMatches) {
        throw "High-confidence secret pattern detected in tracked files:`n$($secretMatches -join "`n")"
    }
    if ($LASTEXITCODE -gt 1) {
        throw "git grep failed with exit code $LASTEXITCODE"
    }
    $gitBash = 'C:\Program Files\Git\bin\bash.exe'
    if (Test-Path $gitBash) {
        Invoke-Checked { & $gitBash scripts/ci/test-secret-scan.sh }
        Invoke-Checked { & $gitBash scripts/ci/test-backup-restore.sh }
    } elseif ($IsLinux -or $IsMacOS) {
        Invoke-Checked { bash scripts/ci/test-secret-scan.sh }
        Invoke-Checked { bash scripts/ci/test-backup-restore.sh }
    } else {
        Invoke-Checked {
            docker run --rm -v "${RepoRoot}:/workspace:ro" -w /workspace python:3.12.16-slim-bookworm bash -c "bash scripts/ci/test-secret-scan.sh && bash scripts/ci/test-backup-restore.sh"
        }
    }
    Write-Host 'Hygiene & secret scan OK.'

    Write-Host '==> [2/9] Running packages & frontend gate (ci-node)...'
    Invoke-Checked {
        docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-node sh -c "npm ci && npm run build:packages && npm run typecheck:packages && npm run lint:packages && npm run test:packages && npm run typecheck --workspace=frontend && npm run lint --workspace=frontend && npm run svgo:check --workspace=frontend && npm test --workspace=frontend && npm run build --workspace=frontend"
    }

    Write-Host '==> [3/9] Running e2e mock gate (ci-node, headless chromium, zero LLM keys)...'
    Invoke-Checked {
        docker compose -p hust-power-ci -f compose.ci.yaml run --rm -e E2E_MOCK_MODE=1 ci-node sh -c "apk add --no-cache chromium && cd /workspace/e2e && npm ci && npm run typecheck && npm run lint && npm run test:mock"
    }

    Write-Host '==> [4/9] Running ai-service gate (ci-python)...'
    Invoke-Checked {
        docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-python
    }

    Write-Host '==> [5/9] Running vision-service gate (ci-vision, zero model/video download)...'
    Invoke-Checked {
        docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-vision
    }

    Write-Host '==> [6/9] Running backend gate with Testcontainers (ci-maven)...'
    Invoke-Checked {
        docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-maven
    }

    Write-Host '==> [7/9] Running docs markdownlint & cspell gate (ci-docs)...'
    Invoke-Checked {
        docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-docs
    }

    Write-Host '==> [8/9] Running production Docker build gate...'
    $addedDummyPgPass = $false
    if (-not (Test-Path '.env') -and -not $env:POSTGRES_PASSWORD) {
        $env:POSTGRES_PASSWORD = 'ci_build_only_placeholder'
        $addedDummyPgPass = $true
    }
    try {
        Invoke-Checked {
            docker compose -f compose.yaml -f compose.prod.yaml build
        }
    } finally {
        if ($addedDummyPgPass) {
            Remove-Item Env:POSTGRES_PASSWORD -ErrorAction SilentlyContinue
        }
    }

    Write-Host 'ALL DOCKER CI GATES PASSED GREEN.'
} finally {
    Write-Host '==> [9/9] Cleaning up hust-power-ci containers...'
    docker compose -p hust-power-ci -f compose.ci.yaml down --remove-orphans | Out-Null
}
