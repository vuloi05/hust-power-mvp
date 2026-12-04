#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${PROJECT_ROOT}/compose.yaml"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_ROOT}/backups}"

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

mkdir -p "${BACKUP_DIR}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/hust_power_${TIMESTAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"

cleanup() {
  rm -f "${TMP_FILE}"
}
trap cleanup EXIT

echo "Creating PostgreSQL backup in ${OUT_FILE}..."
PGPASSWORD="${DB_PASSWORD}" docker compose -p hust-power -f "${COMPOSE_FILE}" exec -T -e PGPASSWORD db pg_dump -w -U "${DB_USER}" -d "${DB_NAME}" -Fc --no-owner --no-privileges </dev/null > "${TMP_FILE}"

if [[ ! -s "${TMP_FILE}" ]]; then
  echo "Error: backup file is empty: ${OUT_FILE}" >&2
  exit 1
fi

mv -f "${TMP_FILE}" "${OUT_FILE}"

OUT_DIR="$(dirname "${OUT_FILE}")"
OUT_BASE="$(basename "${OUT_FILE}")"
if command -v sha256sum >/dev/null 2>&1; then
  (cd "${OUT_DIR}" && sha256sum "${OUT_BASE}" > "${OUT_BASE}.sha256")
elif command -v shasum >/dev/null 2>&1; then
  (cd "${OUT_DIR}" && shasum -a 256 "${OUT_BASE}" > "${OUT_BASE}.sha256")
fi

echo "Backup completed successfully: ${OUT_FILE}"
