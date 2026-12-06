#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
cd "${REPO_ROOT}"

SECRET_REGEX='(^|[^A-Za-z0-9_])(BEGIN (RSA|EC|OPENSSH|PGP|PRIVATE) KEY|sk-(orca|or-v1|proj|ant|svcacct|live|test)-[-A-Za-z0-9_]{16,}|sk-[A-Za-z0-9]{20,}|GOCSPX-[-A-Za-z0-9_]{20,}|gsk_[-A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,})'

# 1. Verify regex parity across pre-push, local Docker CI scripts, and GitHub Actions CI
for target in \
  ".githooks/pre-push" \
  "scripts/ci/run-ci-docker.sh" \
  "scripts/ci/run-ci-docker.ps1" \
  ".github/workflows/ci.yml"; do
  if ! grep -Fq "${SECRET_REGEX}" "${target}"; then
    echo "ERROR: Secret scan regex out of sync in ${target}" >&2
    exit 1
  fi
done
echo "Regex parity OK across pre-push, run-ci-docker.{sh,ps1}, and ci.yml."

# 2. Verify zero false positives on the clean repository
if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  REPO_MATCHES="$(git grep -I -nE "${SECRET_REGEX}" || true)"
  if [[ -n "${REPO_MATCHES}" ]]; then
    echo "ERROR: Unexpected secret pattern match on repository:" >&2
    echo "${REPO_MATCHES}" >&2
    exit 1
  fi
  echo "Repository scan OK: 0 matches."
fi

# 3. Assemble synthetic fake tokens strictly at runtime in /tmp (never stored literally in repo)
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/hust-power-secret-scan.XXXXXX")"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

FIXTURES_DIR="${TMP_DIR}/cases"
mkdir -p "${FIXTURES_DIR}"

# Positive detection cases (tokens assembled from fragments at runtime)
printf 'ORCA_KEY=%s%s%s\n' "sk-" "orca-" "0123456789abcdef_ghij-klmn" > "${FIXTURES_DIR}/01_sk_orca.txt"
printf 'OPENROUTER_KEY=%s%s%s\n' "sk-" "or-v1-" "0123456789abcdef_0123-4567" > "${FIXTURES_DIR}/02_sk_or_v1.txt"
printf 'GOOGLE_SECRET=%s%s%s\n' "GOC" "SPX-" "AbCdEfGhIjKlMnOpQrStUvWx" > "${FIXTURES_DIR}/03_gocspx.txt"
printf 'GROQ_KEY=%s%s%s\n' "gsk" "_" "AbCdEfGhIjKlMnOpQrStUvWx" > "${FIXTURES_DIR}/04_gsk.txt"
printf 'OPENAI_KEY=%s%s%s\n' "sk-" "proj-" "AbCdEfGhIjKlMnOpQrStUvWx" > "${FIXTURES_DIR}/05_sk_proj.txt"
printf 'AWS_KEY=%s%s\n' "AKIA" "IOSFODNN7EXAMPLE" > "${FIXTURES_DIR}/06_akia.txt"
printf 'GH_TOKEN=%s%s%s\n' "ghp" "_" "0123456789abcdefghij012345" > "${FIXTURES_DIR}/07_ghp.txt"

for pos_file in "${FIXTURES_DIR}"/*.txt; do
  if ! grep -qE "${SECRET_REGEX}" "${pos_file}"; then
    echo "ERROR: Hardened secret regex failed to detect synthetic fixture: $(basename "${pos_file}")" >&2
    exit 1
  fi
done
echo "Positive fixture detection OK: all 7 synthetic token classes flagged (sk-orca-, sk-or-v1-, GOCSPX-, gsk_, sk-proj-, AKIA, ghp_)."

# Negative (benign prose / CSS / identifier) cases that MUST NOT false-positive
BENIGN_FILE="${TMP_DIR}/benign.txt"
cat > "${BENIGN_FILE}" <<'EOF'
className="pl-desk-inspector-drawer"
data-testid="desk-inspector-drawer-submit"
https://hustpower.id.vn/problems/validation-error
EOF

if grep -qE "${SECRET_REGEX}" "${BENIGN_FILE}"; then
  echo "ERROR: Hardened secret regex produced a false positive on benign fixture." >&2
  exit 1
fi
echo "Benign negative fixture OK: 0 false positives."
