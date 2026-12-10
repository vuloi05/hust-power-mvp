#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
cd "${REPO_ROOT}"

# run-ci-docker.sh exports MSYS_NO_PATHCONV=1 for docker; with it Windows git.exe cannot resolve MSYS /tmp paths here.
unset MSYS_NO_PATHCONV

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

# 7. Test scripts/deploy/deploy.sh: SHA-256 tls-proxy sync, recreate failure rollback, and CSP/SSE smoke checks
DEPLOY_TEST_ROOT="${TMP_DIR}/deploy_test"
DEPLOY_MOCK_BIN="${DEPLOY_TEST_ROOT}/bin"
DEPLOY_ORIGIN="${DEPLOY_TEST_ROOT}/origin.git"
DEPLOY_REPO="${DEPLOY_TEST_ROOT}/repo"
DEPLOY_CERTS="${DEPLOY_TEST_ROOT}/certs"
DEPLOY_ACME="${DEPLOY_TEST_ROOT}/certbot"
DEPLOY_STATE="${DEPLOY_TEST_ROOT}/state"
DEPLOY_LOG="${DEPLOY_TEST_ROOT}/deploy_docker_calls.log"
DEPLOY_LOCK="${DEPLOY_TEST_ROOT}/deploy.lock"

mkdir -p "${DEPLOY_MOCK_BIN}" "${DEPLOY_CERTS}" "${DEPLOY_ACME}" "${DEPLOY_STATE}"
printf 'MOCK_FULLCHAIN\n' > "${DEPLOY_CERTS}/fullchain.pem"
printf 'MOCK_PRIVKEY\n' > "${DEPLOY_CERTS}/privkey.pem"

if ! command -v flock >/dev/null 2>&1; then
  # Windows Git Bash lacks util-linux flock; provide a no-op shim inside MOCK_BIN for local test runs.
  cat > "${DEPLOY_MOCK_BIN}/flock" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
  chmod 0755 "${DEPLOY_MOCK_BIN}/flock"
fi

cat > "${DEPLOY_MOCK_BIN}/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

STATE_DIR="${MOCK_DEPLOY_STATE:?}"
LOG_FILE="${MOCK_DEPLOY_LOG:?}"

case "${1:-}" in
  compose)
    shift
    printf 'compose %s\n' "$*" >> "${LOG_FILE}"
    args_str=" $* "
    if [[ "${args_str}" == *" ps -q "* ]]; then
      svc="${@: -1}"
      printf 'mock-%s-cid\n' "${svc}"
      exit 0
    fi
    if [[ "${args_str}" == *" build"* ]]; then
      exit 0
    fi
    if [[ "${args_str}" == *" up -d --no-deps --force-recreate --wait tls-proxy"* ]]; then
      fail_file="${STATE_DIR}/recreate_fail_remaining"
      if [[ -f "${fail_file}" ]]; then
        rem="$(cat "${fail_file}")"
        if [[ "${rem}" -gt 0 ]]; then
          echo "$((rem - 1))" > "${fail_file}"
          echo "Simulated tls-proxy recreate failure" >&2
          exit 1
        fi
      fi
      cp "infra/nginx/vps-tls.conf" "${STATE_DIR}/container_vps_tls.conf"
      cp "frontend/nginx.security-headers.conf" "${STATE_DIR}/container_sec_headers.conf"
      exit 0
    fi
    if [[ "${args_str}" == *" up -d "* ]]; then
      exit 0
    fi
    if [[ "${args_str}" == *" exec -T tls-proxy sha256sum /etc/nginx/conf.d/default.conf"* ]]; then
      sha256sum "${STATE_DIR}/container_vps_tls.conf"
      exit 0
    fi
    if [[ "${args_str}" == *" exec -T tls-proxy sha256sum /etc/nginx/snippets/security-headers.conf"* ]]; then
      sha256sum "${STATE_DIR}/container_sec_headers.conf"
      exit 0
    fi
    if [[ "${args_str}" == *" exec -T tls-proxy nginx -s reload"* ]]; then
      exit 0
    fi
    if [[ "${args_str}" == *" exec -T tls-proxy cat /etc/nginx/conf.d/default.conf"* ]]; then
      cat "${STATE_DIR}/container_vps_tls.conf"
      exit 0
    fi
    echo "Unexpected mock docker compose call: $*" >&2
    exit 1
    ;;
  inspect)
    fmt="${3:-}"
    cid="${4:-}"
    if [[ "${fmt}" == *"State.Running"* ]]; then
      printf 'true\n'
    elif [[ "${fmt}" == *"State.Health"* ]]; then
      printf 'healthy\n'
    elif [[ "${fmt}" == *"{{.Image}}"* ]]; then
      printf 'sha256:mock-img-%s\n' "${cid}"
    fi
    exit 0
    ;;
  image)
    if [[ "${2:-}" == "inspect" ]]; then
      if [[ "${3:-}" == "-f" ]]; then
        printf 'sha256:mock-rollback-img\n'
      fi
      exit 0
    fi
    if [[ "${2:-}" == "prune" ]]; then
      exit 0
    fi
    echo "Unexpected mock docker image call: $*" >&2
    exit 1
    ;;
  tag|rmi)
    exit 0
    ;;
  images)
    exit 0
    ;;
  *)
    echo "Unexpected mock docker subcommand: $*" >&2
    exit 1
    ;;
esac
EOF
chmod 0755 "${DEPLOY_MOCK_BIN}/docker"

cat > "${DEPLOY_MOCK_BIN}/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

STATE_DIR="${MOCK_DEPLOY_STATE:?}"
DOMAIN="${MOCK_DEPLOY_DOMAIN:-hustpower.id.vn}"
headers_out=""
write_fmt=""
url=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    -D)
      headers_out="$2"
      shift 2
      ;;
    -w)
      write_fmt="$2"
      shift 2
      ;;
    -o|--max-time|--resolve)
      shift 2
      ;;
    -*)
      shift
      ;;
    *)
      url="$1"
      shift
      ;;
  esac
done

case "${url}" in
  "http://${DOMAIN}/")
    if [[ "${write_fmt}" == *"%{http_code}"* ]]; then
      printf '301 https://%s/' "${DOMAIN}"
    fi
    ;;
  "https://${DOMAIN}/")
    if [[ -n "${headers_out}" ]]; then
      csp_line="$(grep -E '^add_header[[:space:]]+Content-Security-Policy' "${STATE_DIR}/container_sec_headers.conf" | sed -E 's/^add_header[[:space:]]+Content-Security-Policy[[:space:]]+"([^"]+)".*/\1/')"
      {
        printf 'HTTP/2 200\r\n'
        printf 'Strict-Transport-Security: max-age=31536000; includeSubDomains\r\n'
        printf 'X-Content-Type-Options: nosniff\r\n'
        printf 'X-Frame-Options: DENY\r\n'
        printf 'Content-Security-Policy: %s\r\n' "${csp_line}"
      } > "${headers_out}"
    fi
    ;;
  "https://${DOMAIN}/actuator/health"|"https://${DOMAIN}/api/v1/ai/health")
    printf '{"status":"UP"}\n'
    ;;
  "https://${DOMAIN}/api/v1/topology/buildings")
    printf '[{"code":"D9"}]\n'
    ;;
  *)
    echo "Unexpected mock curl URL: ${url}" >&2
    exit 1
    ;;
esac
EOF
chmod 0755 "${DEPLOY_MOCK_BIN}/curl"

git init --bare "${DEPLOY_ORIGIN}" >/dev/null
git -C "${DEPLOY_ORIGIN}" symbolic-ref HEAD refs/heads/main
git clone "${DEPLOY_ORIGIN}" "${DEPLOY_REPO}" >/dev/null 2>&1
git -C "${DEPLOY_REPO}" symbolic-ref HEAD refs/heads/main
git -C "${DEPLOY_REPO}" config user.name "CI Deploy Test"
git -C "${DEPLOY_REPO}" config user.email "ci-deploy-test@example.invalid"

mkdir -p "${DEPLOY_REPO}/infra/nginx" "${DEPLOY_REPO}/frontend" "${DEPLOY_REPO}/scripts"
cp "${REPO_ROOT}/compose.yaml" "${DEPLOY_REPO}/compose.yaml"
cp "${REPO_ROOT}/compose.prod.yaml" "${DEPLOY_REPO}/compose.prod.yaml"
cp "${REPO_ROOT}/infra/nginx/vps-tls.conf" "${DEPLOY_REPO}/infra/nginx/vps-tls.conf"
cp "${REPO_ROOT}/frontend/nginx.security-headers.conf" "${DEPLOY_REPO}/frontend/nginx.security-headers.conf"
cat > "${DEPLOY_REPO}/scripts/backup-db.sh" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod 0755 "${DEPLOY_REPO}/scripts/backup-db.sh"
printf 'app_v1\n' > "${DEPLOY_REPO}/APP_VERSION"

cat > "${DEPLOY_REPO}/.env" <<'EOF'
POSTGRES_PASSWORD=mock_postgres_password_123456
HUST_POWER_AUTH_SECRET=mock_auth_secret_at_least_32_characters_long
HUST_POWER_ADMIN_PASSWORD=mock_admin_password_123456
HUST_POWER_DOMAIN=hustpower.id.vn
EOF

git -C "${DEPLOY_REPO}" add compose.yaml compose.prod.yaml infra/nginx/vps-tls.conf frontend/nginx.security-headers.conf scripts/backup-db.sh APP_VERSION
git -C "${DEPLOY_REPO}" commit -m "chore: baseline deploy fixture" >/dev/null
git -C "${DEPLOY_REPO}" push -u origin main >/dev/null 2>&1
SHA_1="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

# Seed running container configs matching SHA_1
cp "${DEPLOY_REPO}/infra/nginx/vps-tls.conf" "${DEPLOY_STATE}/container_vps_tls.conf"
cp "${DEPLOY_REPO}/frontend/nginx.security-headers.conf" "${DEPLOY_STATE}/container_sec_headers.conf"

# Create SHA_2 with modified nginx config (preserves Cloudinary CSP and SSE proxy_buffering off)
printf '\n# r26 test nginx config update\n' >> "${DEPLOY_REPO}/infra/nginx/vps-tls.conf"
git -C "${DEPLOY_REPO}" add infra/nginx/vps-tls.conf
git -C "${DEPLOY_REPO}" commit -m "chore: update vps-tls config" >/dev/null
git -C "${DEPLOY_REPO}" push origin main >/dev/null 2>&1
SHA_2="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

# Create SHA_3 with app-only change (nginx configs identical to SHA_2)
printf 'app_v2\n' > "${DEPLOY_REPO}/APP_VERSION"
git -C "${DEPLOY_REPO}" add APP_VERSION
git -C "${DEPLOY_REPO}" commit -m "chore: update app only" >/dev/null
git -C "${DEPLOY_REPO}" push origin main >/dev/null 2>&1
SHA_3="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

# Create SHA_4 with another nginx config change (for recreate failure rollback test)
printf '\n# r26 test recreate failure commit\n' >> "${DEPLOY_REPO}/infra/nginx/vps-tls.conf"
git -C "${DEPLOY_REPO}" add infra/nginx/vps-tls.conf
git -C "${DEPLOY_REPO}" commit -m "chore: update vps-tls config again" >/dev/null
git -C "${DEPLOY_REPO}" push origin main >/dev/null 2>&1
SHA_4="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

# Create SHA_5 removing https://res.cloudinary.com from CSP (for smoke check failure rollback test)
sed -i 's| https://res\.cloudinary\.com||' "${DEPLOY_REPO}/frontend/nginx.security-headers.conf"
git -C "${DEPLOY_REPO}" add frontend/nginx.security-headers.conf
git -C "${DEPLOY_REPO}" commit -m "chore: break csp img-src" >/dev/null
git -C "${DEPLOY_REPO}" push origin main >/dev/null 2>&1
SHA_5="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

# Create SHA_6 restoring CSP and removing proxy_buffering off ONLY from SSE lending events block (keeping /api/v1/ai/ intact)
git -C "${DEPLOY_REPO}" checkout "${SHA_3}" -- frontend/nginx.security-headers.conf infra/nginx/vps-tls.conf
awk '
  /^[[:space:]]*location[[:space:]]*=[[:space:]]*\/api\/v1\/me\/lending\/events[[:space:]]*\{/ { in_sse=1; sse_depth=0 }
  in_sse {
    line=$0
    sse_depth += gsub(/\{/, "{", line) - gsub(/\}/, "}", line)
    if (sse_depth <= 0) in_sse=0
    if ($0 ~ /^[[:space:]]*proxy_buffering[[:space:]]+off[[:space:]]*;/) next
  }
  { print }
' "${DEPLOY_REPO}/infra/nginx/vps-tls.conf" > "${DEPLOY_REPO}/infra/nginx/vps-tls.conf.tmp"
mv -f "${DEPLOY_REPO}/infra/nginx/vps-tls.conf.tmp" "${DEPLOY_REPO}/infra/nginx/vps-tls.conf"
git -C "${DEPLOY_REPO}" add frontend/nginx.security-headers.conf infra/nginx/vps-tls.conf
git -C "${DEPLOY_REPO}" commit -m "chore: break sse proxy_buffering off" >/dev/null
git -C "${DEPLOY_REPO}" push origin main >/dev/null 2>&1
SHA_6="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

# Create SHA_7 with '# comment {', '# }', and '# proxy_buffering off;' inside SSE block while real directive is absent
git -C "${DEPLOY_REPO}" checkout "${SHA_3}" -- frontend/nginx.security-headers.conf infra/nginx/vps-tls.conf
awk '
  /^[[:space:]]*location[[:space:]]*=[[:space:]]*\/api\/v1\/me\/lending\/events[[:space:]]*\{/ {
    in_sse = 1
    sse_depth = 1
    print
    print "        # TODO { keep comment brace from spilling into adjacent blocks"
    next
  }
  in_sse {
    line = $0
    sse_depth += gsub(/\{/, "{", line) - gsub(/\}/, "}", line)
    if ($0 ~ /^[[:space:]]*proxy_buffering[[:space:]]+off[[:space:]]*;/) {
      print "        # } premature comment brace"
      print "        # proxy_buffering off;"
      next
    }
    if (sse_depth <= 0) {
      in_sse = 0
      print
      print "    location = /api/v1/other-sse {"
      print "        proxy_buffering off;"
      print "    }"
      next
    }
  }
  { print }
' "${DEPLOY_REPO}/infra/nginx/vps-tls.conf" > "${DEPLOY_REPO}/infra/nginx/vps-tls.conf.tmp"
mv -f "${DEPLOY_REPO}/infra/nginx/vps-tls.conf.tmp" "${DEPLOY_REPO}/infra/nginx/vps-tls.conf"
git -C "${DEPLOY_REPO}" add frontend/nginx.security-headers.conf infra/nginx/vps-tls.conf
git -C "${DEPLOY_REPO}" commit -m "chore: comment out sse proxy_buffering with brace comments" >/dev/null
git -C "${DEPLOY_REPO}" push origin main >/dev/null 2>&1
SHA_7="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

# Create SHA_8 with next-line '{' plus '# }' and '# TODO {' comments AND valid proxy_buffering off; (must PASS)
git -C "${DEPLOY_REPO}" checkout "${SHA_3}" -- frontend/nginx.security-headers.conf infra/nginx/vps-tls.conf
awk '
  /^[[:space:]]*location[[:space:]]*=[[:space:]]*\/api\/v1\/me\/lending\/events[[:space:]]*\{/ {
    in_sse = 1
    sse_depth = 1
    print "    location = /api/v1/me/lending/events"
    print "    # comment before opening brace"
    print "    {"
    print "        # } stray closing brace in comment"
    print "        # TODO { stray opening brace in comment"
    next
  }
  in_sse {
    line = $0
    sse_depth += gsub(/\{/, "{", line) - gsub(/\}/, "}", line)
    if (sse_depth <= 0) in_sse = 0
  }
  { print }
' "${DEPLOY_REPO}/infra/nginx/vps-tls.conf" > "${DEPLOY_REPO}/infra/nginx/vps-tls.conf.tmp"
mv -f "${DEPLOY_REPO}/infra/nginx/vps-tls.conf.tmp" "${DEPLOY_REPO}/infra/nginx/vps-tls.conf"
git -C "${DEPLOY_REPO}" add frontend/nginx.security-headers.conf infra/nginx/vps-tls.conf
git -C "${DEPLOY_REPO}" commit -m "chore: multiline sse brace with brace comments" >/dev/null
git -C "${DEPLOY_REPO}" push origin main >/dev/null 2>&1
SHA_8="$(git -C "${DEPLOY_REPO}" rev-parse HEAD)"

run_deploy_test() {
  PATH="${DEPLOY_MOCK_BIN}:${PATH}" \
  DEPLOY_DIR="${DEPLOY_REPO}" \
  LOCK_FILE="${DEPLOY_LOCK}" \
  HUST_POWER_TLS_CERT_DIR="${DEPLOY_CERTS}" \
  HUST_POWER_ACME_WEBROOT="${DEPLOY_ACME}" \
  MOCK_DEPLOY_STATE="${DEPLOY_STATE}" \
  MOCK_DEPLOY_LOG="${DEPLOY_LOG}" \
  MOCK_DEPLOY_DOMAIN="hustpower.id.vn" \
    bash "${REPO_ROOT}/scripts/deploy/deploy.sh" "$@"
}

# Case 1: Config changed -> tls-proxy recreated
git -C "${DEPLOY_REPO}" checkout --force "${SHA_1}" >/dev/null 2>&1
cp "${DEPLOY_REPO}/infra/nginx/vps-tls.conf" "${DEPLOY_STATE}/container_vps_tls.conf"
cp "${DEPLOY_REPO}/frontend/nginx.security-headers.conf" "${DEPLOY_STATE}/container_sec_headers.conf"
: > "${DEPLOY_LOG}"
run_deploy_test --sha "${SHA_2}" >/dev/null
if ! grep -Fq -- "up -d --no-deps --force-recreate --wait tls-proxy" "${DEPLOY_LOG}"; then
  echo "ERROR [deploy case 1]: Expected tls-proxy recreate when nginx config changed:" >&2
  cat "${DEPLOY_LOG}" >&2
  exit 1
fi
echo "Deploy test OK [case 1: config changed -> tls-proxy recreated]."

# Case 2: Config unchanged -> no recreate, nginx -s reload used
: > "${DEPLOY_LOG}"
run_deploy_test --sha "${SHA_3}" >/dev/null
if grep -Fq -- "--force-recreate" "${DEPLOY_LOG}"; then
  echo "ERROR [deploy case 2]: Unexpected --force-recreate when nginx configs matched:" >&2
  cat "${DEPLOY_LOG}" >&2
  exit 1
fi
if ! grep -Fq -- "exec -T tls-proxy nginx -s reload" "${DEPLOY_LOG}"; then
  echo "ERROR [deploy case 2]: Expected nginx -s reload when nginx configs matched:" >&2
  cat "${DEPLOY_LOG}" >&2
  exit 1
fi
echo "Deploy test OK [case 2: config unchanged -> nginx -s reload without recreate]."

# Case 3: Recreate failure -> deploy fails loudly and triggers rollback to PREV_SHA (SHA_3)
: > "${DEPLOY_LOG}"
printf '1\n' > "${DEPLOY_STATE}/recreate_fail_remaining"
set +e
case3_out="$(run_deploy_test --sha "${SHA_4}" 2>&1)"
case3_rc=$?
set -e
rm -f "${DEPLOY_STATE}/recreate_fail_remaining"
if [[ "${case3_rc}" -eq 0 ]]; then
  echo "ERROR [deploy case 3]: Expected deploy.sh to fail when tls-proxy recreate failed" >&2
  exit 1
fi
if [[ "$(git -C "${DEPLOY_REPO}" rev-parse HEAD)" != "${SHA_3}" ]]; then
  echo "ERROR [deploy case 3]: Expected rollback to ${SHA_3}, got $(git -C "${DEPLOY_REPO}" rev-parse HEAD)" >&2
  exit 1
fi
if ! grep -Fq -- "up -d --no-build --wait" "${DEPLOY_LOG}"; then
  echo "ERROR [deploy case 3]: Expected rollback compose up -d --no-build --wait:" >&2
  cat "${DEPLOY_LOG}" >&2
  exit 1
fi
echo "Deploy test OK [case 3: recreate failure -> exit=${case3_rc} + rollback to ${SHA_3:0:7}]."

# Case 4: CSP missing https://res.cloudinary.com -> smoke check fails loudly and triggers rollback
: > "${DEPLOY_LOG}"
set +e
case4_out="$(run_deploy_test --sha "${SHA_5}" 2>&1)"
case4_rc=$?
set -e
if [[ "${case4_rc}" -eq 0 ]]; then
  echo "ERROR [deploy case 4]: Expected deploy.sh to fail when CSP omitted https://res.cloudinary.com" >&2
  exit 1
fi
if ! printf '%s' "${case4_out}" | grep -Fq "https://res.cloudinary.com"; then
  echo "ERROR [deploy case 4]: Expected diagnostic message mentioning https://res.cloudinary.com, got:" >&2
  printf '%s\n' "${case4_out}" >&2
  exit 1
fi
if [[ "$(git -C "${DEPLOY_REPO}" rev-parse HEAD)" != "${SHA_3}" ]]; then
  echo "ERROR [deploy case 4]: Expected rollback to ${SHA_3}, got $(git -C "${DEPLOY_REPO}" rev-parse HEAD)" >&2
  exit 1
fi
echo "Deploy test OK [case 4: missing CSP img-src -> exit=${case4_rc} + rollback to ${SHA_3:0:7}]."

# Case 5: SSE lending events block missing proxy_buffering off (even though /api/v1/ai/ still has it) -> fails loudly & rolls back
: > "${DEPLOY_LOG}"
set +e
case5_out="$(run_deploy_test --sha "${SHA_6}" 2>&1)"
case5_rc=$?
set -e
if [[ "${case5_rc}" -eq 0 ]]; then
  echo "ERROR [deploy case 5]: Expected deploy.sh to fail when SSE block omitted proxy_buffering off" >&2
  exit 1
fi
if ! printf '%s' "${case5_out}" | grep -Fq "/api/v1/me/lending/events"; then
  echo "ERROR [deploy case 5]: Expected diagnostic message mentioning /api/v1/me/lending/events, got:" >&2
  printf '%s\n' "${case5_out}" >&2
  exit 1
fi
if [[ "$(git -C "${DEPLOY_REPO}" rev-parse HEAD)" != "${SHA_3}" ]]; then
  echo "ERROR [deploy case 5]: Expected rollback to ${SHA_3}, got $(git -C "${DEPLOY_REPO}" rev-parse HEAD)" >&2
  exit 1
fi
echo "Deploy test OK [case 5: missing SSE proxy_buffering off -> exit=${case5_rc} + rollback to ${SHA_3:0:7}]."

# Case 6: SSE block has '# TODO {', '# }', and '# proxy_buffering off;' while real directive is absent -> must FAIL & rollback
: > "${DEPLOY_LOG}"
set +e
case6_out="$(run_deploy_test --sha "${SHA_7}" 2>&1)"
case6_rc=$?
set -e
if [[ "${case6_rc}" -eq 0 ]]; then
  echo "ERROR [deploy case 6]: Expected deploy.sh to fail when SSE only had commented proxy_buffering off and brace comments" >&2
  exit 1
fi
if ! printf '%s' "${case6_out}" | grep -Fq "/api/v1/me/lending/events"; then
  echo "ERROR [deploy case 6]: Expected diagnostic message mentioning /api/v1/me/lending/events, got:" >&2
  printf '%s\n' "${case6_out}" >&2
  exit 1
fi
if [[ "$(git -C "${DEPLOY_REPO}" rev-parse HEAD)" != "${SHA_3}" ]]; then
  echo "ERROR [deploy case 6]: Expected rollback to ${SHA_3}, got $(git -C "${DEPLOY_REPO}" rev-parse HEAD)" >&2
  exit 1
fi
echo "Deploy test OK [case 6: commented SSE proxy_buffering + brace comments -> exit=${case6_rc} + rollback to ${SHA_3:0:7}]."

# Case 7: SSE block has next-line '{' plus '# }' / '# TODO {' comments and valid proxy_buffering off; -> must PASS
: > "${DEPLOY_LOG}"
run_deploy_test --sha "${SHA_8}" >/dev/null
if ! grep -Fq -- "up -d --no-deps --force-recreate --wait tls-proxy" "${DEPLOY_LOG}"; then
  echo "ERROR [deploy case 7]: Expected tls-proxy recreate for SHA_8:" >&2
  cat "${DEPLOY_LOG}" >&2
  exit 1
fi
echo "Deploy test OK [case 7: next-line brace + brace comments + valid SSE proxy_buffering off -> exit=0]."
