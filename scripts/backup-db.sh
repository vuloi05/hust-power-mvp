#!/usr/bin/env bash
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${PROJECT_ROOT}/compose.yaml"
COMPOSE_PROD_FILE="${PROJECT_ROOT}/compose.prod.yaml"
COMPOSE_PROJECT="${HUST_POWER_COMPOSE_PROJECT:-hust-power}"
COMPOSE_OVERRIDE_FILE="${HUST_POWER_COMPOSE_OVERRIDE_FILE:-}"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_ROOT}/backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_MIN_KEEP="${BACKUP_MIN_KEEP:-7}"

if [[ -n "${COMPOSE_OVERRIDE_FILE}" && ! -f "${COMPOSE_OVERRIDE_FILE}" ]]; then
  echo "Error: HUST_POWER_COMPOSE_OVERRIDE_FILE does not exist: ${COMPOSE_OVERRIDE_FILE}" >&2
  exit 1
fi

if [[ ! "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ || ! "${BACKUP_MIN_KEEP}" =~ ^[0-9]+$ ]]; then
  echo "Error: BACKUP_RETENTION_DAYS and BACKUP_MIN_KEEP must be non-negative integers." >&2
  exit 1
fi

read_env_var() {
  local key="$1"
  local file="$2"
  local raw=""
  raw="$(grep -E "^${key}=" "${file}" | tail -n1 | cut -d'=' -f2- | tr -d '\r' || true)"
  raw="${raw#"${raw%%[![:space:]]*}"}"
  raw="${raw%"${raw##*[![:space:]]}"}"
  if [[ "${#raw}" -ge 2 && (( "${raw:0:1}" == '"' && "${raw: -1}" == '"' ) || ( "${raw:0:1}" == "'" && "${raw: -1}" == "'" )) ]]; then
    raw="${raw:1:${#raw}-2}"
  fi
  printf '%s' "${raw}"
}

if [[ -f "${PROJECT_ROOT}/.env" ]]; then
  POSTGRES_DB_VAL="$(read_env_var "POSTGRES_DB" "${PROJECT_ROOT}/.env")"
  POSTGRES_USER_VAL="$(read_env_var "POSTGRES_USER" "${PROJECT_ROOT}/.env")"
  POSTGRES_PASSWORD_VAL="$(read_env_var "POSTGRES_PASSWORD" "${PROJECT_ROOT}/.env")"
else
  POSTGRES_DB_VAL=""
  POSTGRES_USER_VAL=""
  POSTGRES_PASSWORD_VAL=""
fi

DB_NAME="${POSTGRES_DB:-${POSTGRES_DB_VAL:-hust_power}}"
DB_USER="${POSTGRES_USER:-${POSTGRES_USER_VAL:-hust_power}}"
DB_PASSWORD="${POSTGRES_PASSWORD:-${POSTGRES_PASSWORD_VAL:-}}"

if [[ -z "${DB_PASSWORD}" ]]; then
  echo "Error: POSTGRES_PASSWORD must be set in environment or .env." >&2
  exit 1
fi

COMPOSE_BASE_ARGS=(-p "${COMPOSE_PROJECT}" -f "${COMPOSE_FILE}")
COMPOSE_ARGS=("${COMPOSE_BASE_ARGS[@]}")
if [[ "${HUST_POWER_DEPLOY_PROD:-false}" == "true" ]]; then
  if [[ -f "${COMPOSE_PROD_FILE}" ]]; then
    COMPOSE_ARGS+=(-f "${COMPOSE_PROD_FILE}")
  fi
elif [[ -f "${COMPOSE_PROD_FILE}" ]]; then
  COMPOSE_DETECT_ARGS=("${COMPOSE_BASE_ARGS[@]}" -f "${COMPOSE_PROD_FILE}")
  if [[ -n "${COMPOSE_OVERRIDE_FILE}" ]]; then
    COMPOSE_DETECT_ARGS+=(-f "${COMPOSE_OVERRIDE_FILE}")
  fi
  if docker compose "${COMPOSE_DETECT_ARGS[@]}" ps -q tls-proxy 2>/dev/null | grep -q .; then
    COMPOSE_ARGS+=(-f "${COMPOSE_PROD_FILE}")
  fi
fi
if [[ -n "${COMPOSE_OVERRIDE_FILE}" ]]; then
  COMPOSE_ARGS+=(-f "${COMPOSE_OVERRIDE_FILE}")
fi

mkdir -p "${BACKUP_DIR}"
chmod 0750 "${BACKUP_DIR}" || true
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/hust_power_${TIMESTAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"

cleanup() {
  rm -f "${TMP_FILE}"
}
trap cleanup EXIT

echo "Creating PostgreSQL backup in ${OUT_FILE}..."
PGPASSWORD="${DB_PASSWORD}" docker compose "${COMPOSE_ARGS[@]}" exec -T -e PGPASSWORD db pg_dump -w -U "${DB_USER}" -d "${DB_NAME}" -Fc --no-owner --no-privileges </dev/null > "${TMP_FILE}"

if [[ ! -s "${TMP_FILE}" ]]; then
  echo "Error: backup file is empty: ${OUT_FILE}" >&2
  exit 1
fi

chmod 0600 "${TMP_FILE}"
mv -f "${TMP_FILE}" "${OUT_FILE}"
chmod 0600 "${OUT_FILE}"

OUT_DIR="$(dirname "${OUT_FILE}")"
OUT_BASE="$(basename "${OUT_FILE}")"
if command -v sha256sum >/dev/null 2>&1; then
  (cd "${OUT_DIR}" && sha256sum "${OUT_BASE}" > "${OUT_BASE}.sha256")
  chmod 0600 "${OUT_DIR}/${OUT_BASE}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  (cd "${OUT_DIR}" && shasum -a 256 "${OUT_BASE}" > "${OUT_BASE}.sha256")
  chmod 0600 "${OUT_DIR}/${OUT_BASE}.sha256"
fi

# Enforce 0600 permissions and prune backups older than BACKUP_RETENTION_DAYS while keeping at least BACKUP_MIN_KEEP newest dumps.
mapfile -t ALL_DUMPS < <(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'hust_power_*.dump' -print | LC_ALL=C sort -r)
kept_count=0
pruned_count=0
for dump_path in "${ALL_DUMPS[@]}"; do
  chmod 0600 "${dump_path}" 2>/dev/null || true
  if [[ -f "${dump_path}.sha256" ]]; then
    chmod 0600 "${dump_path}.sha256" 2>/dev/null || true
  fi
  kept_count=$((kept_count + 1))
  if [[ "${kept_count}" -le "${BACKUP_MIN_KEEP}" ]]; then
    continue
  fi
  if [[ "${BACKUP_RETENTION_DAYS}" -eq 0 ]] || [[ -n "$(find "${dump_path}" -maxdepth 0 -mtime "+${BACKUP_RETENTION_DAYS}" -print -quit 2>/dev/null || true)" ]]; then
    rm -f "${dump_path}" "${dump_path}.sha256"
    pruned_count=$((pruned_count + 1))
  fi
done

echo "Backup completed successfully: ${OUT_FILE} (pruned=${pruned_count}, min_keep=${BACKUP_MIN_KEEP}, retention_days=${BACKUP_RETENTION_DAYS})"
