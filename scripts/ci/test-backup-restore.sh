#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
cd "${REPO_ROOT}"

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/hust-power-backup-restore-test.XXXXXX")"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

MOCK_BIN="${TMP_DIR}/bin"
MOCK_LOG="${TMP_DIR}/docker_calls.log"
MOCK_BACKUPS="${TMP_DIR}/backups"
mkdir -p "${MOCK_BIN}" "${MOCK_BACKUPS}"

cat > "${MOCK_BIN}/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

LOG_FILE="${MOCK_DOCKER_LOG:?}"
printf '%s\n' "$*" >> "${LOG_FILE}"

if [[ "${1:-}" != "compose" ]]; then
  echo "Unexpected docker subcommand: ${1:-}" >&2
  exit 1
fi

args_str=" $* "
if [[ "${args_str}" == *" ps -q tls-proxy "* ]]; then
  if [[ "${MOCK_TLS_RUNNING:-0}" == "1" ]]; then
    printf 'mock-tls-proxy-container-id\n'
  fi
  exit 0
fi

if [[ "${args_str}" == *" ps --services --status running "* ]]; then
  printf '%s' "${MOCK_RUNNING_SERVICES:-}"
  exit 0
fi

if [[ "${args_str}" == *" pg_dump "* ]]; then
  printf 'PGDMP_MOCK_BACKUP_PAYLOAD\n'
  exit 0
fi

if [[ "${args_str}" == *" pg_restore "* ]]; then
  cat >/dev/null
  exit 0
fi

if [[ "${args_str}" == *" stop "* || "${args_str}" == *" start "* ]]; then
  exit 0
fi

echo "Unexpected docker compose call: $*" >&2
exit 1
EOF
chmod 0755 "${MOCK_BIN}/docker"

export PATH="${MOCK_BIN}:${PATH}"
export MOCK_DOCKER_LOG="${MOCK_LOG}"

# 1. Test backup-db.sh permissions (0600) and retention pruning (min_keep=7, retention=14d)
for i in $(seq -w 1 10); do
  old_dump="${MOCK_BACKUPS}/hust_power_202611${i}T000000Z.dump"
  printf 'OLD_DUMP_%s\n' "${i}" > "${old_dump}"
  printf 'OLD_SHA_%s\n' "${i}" > "${old_dump}.sha256"
  chmod 0664 "${old_dump}" "${old_dump}.sha256"
  touch -d "20 days ago" "${old_dump}" "${old_dump}.sha256"
done

: > "${MOCK_LOG}"
BACKUP_DIR="${MOCK_BACKUPS}" \
BACKUP_RETENTION_DAYS=14 \
BACKUP_MIN_KEEP=7 \
HUST_POWER_DEPLOY_PROD=true \
POSTGRES_DB=hust_power \
POSTGRES_USER=hust_power \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/backup-db.sh >/dev/null

dump_count="$(find "${MOCK_BACKUPS}" -maxdepth 1 -type f -name 'hust_power_*.dump' | wc -l | tr -d '[:space:]')"
sha_count="$(find "${MOCK_BACKUPS}" -maxdepth 1 -type f -name 'hust_power_*.dump.sha256' | wc -l | tr -d '[:space:]')"
if [[ "${dump_count}" -ne 7 || "${sha_count}" -ne 7 ]]; then
  echo "ERROR: Expected 7 retained dumps and 7 sha256 files, got dumps=${dump_count} sha=${sha_count}" >&2
  exit 1
fi

case "$(uname -s || echo unknown)" in
  MINGW*|MSYS*|CYGWIN*)
    # NTFS under Git Bash does not enforce POSIX 0600 file modes; Linux/CI strictly checks 0600 below.
    ;;
  *)
    while IFS= read -r f; do
      mode="$(stat -c '%a' "${f}")"
      if [[ "${mode}" != "600" ]]; then
        echo "ERROR: Backup artifact ${f} has mode ${mode}, expected 600" >&2
        exit 1
      fi
    done < <(find "${MOCK_BACKUPS}" -maxdepth 1 -type f)
    ;;
esac

LATEST_DUMP="$(find "${MOCK_BACKUPS}" -maxdepth 1 -type f -name 'hust_power_*.dump' | LC_ALL=C sort -r | head -n1)"
echo "Backup retention & 0600 check OK (kept=${dump_count}, latest=$(basename "${LATEST_DUMP}"))."

assert_restore_sequence() {
  local label="$1"
  local expected_stop="$2"
  local expected_start="$3"
  local forbid_pattern="$4"
  local require_pattern="$5"

  local lifecycle_log="${TMP_DIR}/lifecycle_only.log"
  grep -v "ps -q tls-proxy" "${MOCK_LOG}" > "${lifecycle_log}" || true

  if [[ -n "${forbid_pattern}" ]] && grep -Fq -- "${forbid_pattern}" "${lifecycle_log}"; then
    echo "ERROR [${label}]: Forbidden flag '${forbid_pattern}' appeared in lifecycle docker calls:" >&2
    cat "${lifecycle_log}" >&2
    exit 1
  fi
  if [[ -n "${require_pattern}" ]] && ! grep -Fq -- "${require_pattern}" "${lifecycle_log}"; then
    echo "ERROR [${label}]: Required pattern '${require_pattern}' missing in lifecycle docker calls:" >&2
    cat "${lifecycle_log}" >&2
    exit 1
  fi

  local ps_line stop_line restore_line start_line
  ps_line="$(grep -n "ps --services --status running" "${MOCK_LOG}" | head -n1 | cut -d: -f1 || true)"
  stop_line="$(grep -n "${expected_stop}" "${MOCK_LOG}" | head -n1 | cut -d: -f1 || true)"
  restore_line="$(grep -n "pg_restore" "${MOCK_LOG}" | head -n1 | cut -d: -f1 || true)"
  start_line="$(grep -n "${expected_start}" "${MOCK_LOG}" | head -n1 | cut -d: -f1 || true)"

  if [[ -z "${ps_line}" || -z "${stop_line}" || -z "${restore_line}" || -z "${start_line}" ]]; then
    echo "ERROR [${label}]: Missing expected lifecycle call (ps=${ps_line:-none}, stop=${stop_line:-none}, restore=${restore_line:-none}, start=${start_line:-none})" >&2
    cat "${MOCK_LOG}" >&2
    exit 1
  fi

  if ! [[ "${ps_line}" -lt "${stop_line}" && "${stop_line}" -lt "${restore_line}" && "${restore_line}" -lt "${start_line}" ]]; then
    echo "ERROR [${label}]: Invalid lifecycle call order (ps=${ps_line}, stop=${stop_line}, restore=${restore_line}, start=${start_line})" >&2
    cat "${MOCK_LOG}" >&2
    exit 1
  fi

  echo "Restore lifecycle check OK [${label}]: ps(${ps_line}) -> stop(${stop_line}) -> pg_restore(${restore_line}) -> start(${start_line})."
}

# 2. Test restore-db.sh --prod mode (must use compose.prod.yaml, NO --profile dev, stop/start backend ai-service)
: > "${MOCK_LOG}"
MOCK_TLS_RUNNING=0 \
MOCK_RUNNING_SERVICES=$'db\nbackend\nai-service\ntls-proxy\n' \
POSTGRES_DB=hust_power \
POSTGRES_USER=hust_power \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/restore-db.sh "${LATEST_DUMP}" --prod --yes >/dev/null

assert_restore_sequence \
  "prod-flag" \
  "stop backend ai-service" \
  "start backend ai-service" \
  "--profile dev" \
  "compose.prod.yaml"

# 3. Test restore-db.sh auto-detecting prod when tls-proxy is running
: > "${MOCK_LOG}"
MOCK_TLS_RUNNING=1 \
MOCK_RUNNING_SERVICES=$'db\nbackend\nai-service\ntls-proxy\n' \
POSTGRES_DB=hust_power \
POSTGRES_USER=hust_power \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/restore-db.sh "${LATEST_DUMP}" --yes >/dev/null

assert_restore_sequence \
  "prod-autodetect" \
  "stop backend ai-service" \
  "start backend ai-service" \
  "--profile dev" \
  "compose.prod.yaml"

# 4. Test restore-db.sh dev mode (must use --profile dev and stop/start running dev + prod services)
: > "${MOCK_LOG}"
MOCK_TLS_RUNNING=0 \
MOCK_RUNNING_SERVICES=$'db\nbackend\nai-service\nbackend-dev\n' \
POSTGRES_DB=hust_power \
POSTGRES_USER=hust_power \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/restore-db.sh "${LATEST_DUMP}" --yes >/dev/null

assert_restore_sequence \
  "dev-mode" \
  "stop backend ai-service backend-dev" \
  "start backend ai-service backend-dev" \
  "compose.prod.yaml" \
  "--profile dev"

# 5. Test restore-db.sh refuses to run without --yes
: > "${MOCK_LOG}"
set +e
POSTGRES_PASSWORD=mock_ci_password bash scripts/restore-db.sh "${LATEST_DUMP}" --prod >/dev/null 2>&1
no_yes_rc=$?
set -e
if [[ "${no_yes_rc}" -eq 0 ]] || grep -q "pg_restore" "${MOCK_LOG}"; then
  echo "ERROR: restore-db.sh executed without --yes confirmation" >&2
  exit 1
fi
echo "Restore confirmation guard OK (exit=${no_yes_rc})."

# 6. Test default project preservation (-p hust-power) and isolated override support (HUST_POWER_COMPOSE_PROJECT + HUST_POWER_COMPOSE_OVERRIDE_FILE)
: > "${MOCK_LOG}"
BACKUP_DIR="${MOCK_BACKUPS}" \
HUST_POWER_DEPLOY_PROD=false \
POSTGRES_DB=hust_power \
POSTGRES_USER=hust_power \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/backup-db.sh >/dev/null

if ! grep -Fq -- "compose -p hust-power -f " "${MOCK_LOG}"; then
  echo "ERROR: backup-db.sh did not preserve default -p hust-power" >&2
  cat "${MOCK_LOG}" >&2
  exit 1
fi

OVERRIDE_FILE="${TMP_DIR}/compose.override.yaml"
printf 'services:\n  db:\n    ports: !override\n      - "127.0.0.1:15432:5432"\n' > "${OVERRIDE_FILE}"

: > "${MOCK_LOG}"
BACKUP_DIR="${MOCK_BACKUPS}" \
HUST_POWER_DEPLOY_PROD=false \
HUST_POWER_COMPOSE_PROJECT=hust-power-r14 \
HUST_POWER_COMPOSE_OVERRIDE_FILE="${OVERRIDE_FILE}" \
POSTGRES_DB=hust_power \
POSTGRES_USER=hust_power \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/backup-db.sh >/dev/null

if ! grep -Fq -- "compose -p hust-power-r14 -f " "${MOCK_LOG}" || ! grep -Fq -- "-f ${OVERRIDE_FILE}" "${MOCK_LOG}" || grep -Fq -- "-p hust-power " "${MOCK_LOG}"; then
  echo "ERROR: backup-db.sh failed project/override check:" >&2
  cat "${MOCK_LOG}" >&2
  exit 1
fi

: > "${MOCK_LOG}"
MOCK_TLS_RUNNING=0 \
MOCK_RUNNING_SERVICES=$'db\nbackend\n' \
HUST_POWER_COMPOSE_PROJECT=hust-power-r14 \
HUST_POWER_COMPOSE_OVERRIDE_FILE="${OVERRIDE_FILE}" \
POSTGRES_DB=hust_power \
POSTGRES_USER=hust_power \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/restore-db.sh "${LATEST_DUMP}" --yes >/dev/null

assert_restore_sequence \
  "project-override" \
  "stop backend" \
  "start backend" \
  "-p hust-power " \
  "-p hust-power-r14"

if ! grep -Fq -- "-f ${OVERRIDE_FILE}" "${MOCK_LOG}"; then
  echo "ERROR: restore-db.sh omitted override file ${OVERRIDE_FILE}" >&2
  cat "${MOCK_LOG}" >&2
  exit 1
fi

set +e
HUST_POWER_COMPOSE_OVERRIDE_FILE="${TMP_DIR}/missing.override.yaml" \
POSTGRES_PASSWORD=mock_ci_password \
  bash scripts/restore-db.sh "${LATEST_DUMP}" --yes >/dev/null 2>&1
missing_override_rc=$?
set -e
if [[ "${missing_override_rc}" -eq 0 ]]; then
  echo "ERROR: restore-db.sh accepted non-existent HUST_POWER_COMPOSE_OVERRIDE_FILE" >&2
  exit 1
fi
echo "Default project & isolated override checks OK (missing_override_rc=${missing_override_rc})."
