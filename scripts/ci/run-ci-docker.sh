#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
cd "${REPO_ROOT}"

export MSYS_NO_PATHCONV=1

# Ensure zero live LLM API keys are exposed to any CI container
while IFS='=' read -r var_name _; do
  case "${var_name}" in
    GROQ_API_KEY*|OPENROUTER_API_KEY*|ORCAROUTER_API_KEY*|NINENOUTER*|*9ROUTER*)
      unset "${var_name}"
      ;;
  esac
done < <(env)

# Set TESTCONTAINERS_HOST_OVERRIDE only on Docker Desktop (Windows/macOS)
UNAME_S="$(uname -s || echo unknown)"
case "${UNAME_S}" in
  MINGW*|MSYS*|CYGWIN*|Darwin*)
    export TESTCONTAINERS_HOST_OVERRIDE="${TESTCONTAINERS_HOST_OVERRIDE:-host.docker.internal}"
    ;;
  Linux*)
    if [[ -e /proc/sys/fs/binfmt_misc/WSLInterop || -n "${WSL_DISTRO_NAME:-}" ]] || grep -qi 'wsl' /proc/version 2>/dev/null; then
      export TESTCONTAINERS_HOST_OVERRIDE="${TESTCONTAINERS_HOST_OVERRIDE:-host.docker.internal}"
    else
      unset TESTCONTAINERS_HOST_OVERRIDE || true
    fi
    ;;
esac

cleanup() {
  echo "==> [9/9] Cleaning up hust-power-ci containers..."
  docker compose -p hust-power-ci -f compose.ci.yaml down --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

echo "==> [1/9] Checking .gemini == .claude parity, forbidden files, and secret patterns..."
mapfile -t GEMINI_FILES < <(find .gemini/rules .gemini/skills -type f | sed 's|^\.gemini/||' | LC_ALL=C sort)
mapfile -t CLAUDE_FILES < <(find .claude/rules .claude/skills -type f | sed 's|^\.claude/||' | LC_ALL=C sort)

if [[ "${#GEMINI_FILES[@]}" -ne 18 || "${#CLAUDE_FILES[@]}" -ne 18 ]]; then
  echo "ERROR: Expected 18 files in .gemini/{rules,skills} and .claude/{rules,skills}, got gemini=${#GEMINI_FILES[@]} claude=${#CLAUDE_FILES[@]}" >&2
  exit 1
fi

for i in "${!GEMINI_FILES[@]}"; do
  rel_g="${GEMINI_FILES[$i]}"
  rel_c="${CLAUDE_FILES[$i]}"
  if [[ "${rel_g}" != "${rel_c}" ]]; then
    echo "ERROR: Parity mismatch in file list: ${rel_g} != ${rel_c}" >&2
    exit 1
  fi
  h_g="$(hash_file ".gemini/${rel_g}")"
  h_c="$(hash_file ".claude/${rel_c}")"
  if [[ "${h_g}" != "${h_c}" ]]; then
    echo "ERROR: SHA-256 mismatch for ${rel_g}: .gemini=${h_g} .claude=${h_c}" >&2
    exit 1
  fi
done
echo "Parity OK: 18/18 files match by SHA-256."

FORBIDDEN_FILES="$(git ls-files | grep -E '(^|/)\.env$|(^|/)\.env\.|\.pem$|\.key$|(^|/)Server(/|$)' | grep -vE '(^|/)\.env\.example$' || true)"
if [[ -n "${FORBIDDEN_FILES}" ]]; then
  echo "ERROR: Forbidden tracked files detected:" >&2
  echo "${FORBIDDEN_FILES}" >&2
  exit 1
fi

STAGED_FORBIDDEN="$(git diff --cached --name-only | grep -E '(^|/)\.env$|(^|/)\.env\.|\.pem$|\.key$|(^|/)Server(/|$)' | grep -vE '(^|/)\.env\.example$' || true)"
if [[ -n "${STAGED_FORBIDDEN}" ]]; then
  echo "ERROR: Forbidden staged files detected:" >&2
  echo "${STAGED_FORBIDDEN}" >&2
  exit 1
fi

SECRET_REGEX='(^|[^A-Za-z0-9_])(BEGIN (RSA|EC|OPENSSH|PGP|PRIVATE) KEY|sk-(orca|or-v1|proj|ant|svcacct|live|test)-[-A-Za-z0-9_]{16,}|sk-[A-Za-z0-9]{20,}|GOCSPX-[-A-Za-z0-9_]{20,}|gsk_[-A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,})'
SECRET_MATCHES="$(git grep -I -nE "${SECRET_REGEX}" || true)"
if [[ -n "${SECRET_MATCHES}" ]]; then
  echo "ERROR: High-confidence secret pattern detected in tracked files:" >&2
  echo "${SECRET_MATCHES}" >&2
  exit 1
fi
bash scripts/ci/test-secret-scan.sh
bash scripts/ci/test-backup-restore.sh
echo "Hygiene & secret scan OK."

echo "==> [2/9] Running packages & frontend gate (ci-node)..."
docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-node \
  sh -c "npm ci && npm run build:packages && npm run typecheck:packages && npm run lint:packages && npm run test:packages && npm run typecheck --workspace=frontend && npm run lint --workspace=frontend && npm run svgo:check --workspace=frontend && npm test --workspace=frontend && npm run build --workspace=frontend"

echo "==> [3/9] Running e2e mock gate (ci-node, headless chromium, zero LLM keys)..."
docker compose -p hust-power-ci -f compose.ci.yaml run --rm -e E2E_MOCK_MODE=1 ci-node \
  sh -c "apk add --no-cache chromium && cd /workspace/e2e && npm ci && npm run typecheck && npm run lint && npm run test:mock"

echo "==> [4/9] Running ai-service gate (ci-python)..."
docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-python

echo "==> [5/9] Running vision-service gate (ci-vision, zero model/video download)..."
docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-vision

echo "==> [6/9] Running backend gate with Testcontainers (ci-maven)..."
docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-maven

echo "==> [7/9] Running docs markdownlint & cspell gate (ci-docs)..."
docker compose -p hust-power-ci -f compose.ci.yaml run --rm ci-docs

echo "==> [8/9] Running production Docker build gate..."
if [[ ! -f .env && -z "${POSTGRES_PASSWORD:-}" ]]; then
  POSTGRES_PASSWORD="ci_build_only_placeholder" docker compose -f compose.yaml -f compose.prod.yaml build
else
  docker compose -f compose.yaml -f compose.prod.yaml build
fi

echo "ALL DOCKER CI GATES PASSED GREEN."
