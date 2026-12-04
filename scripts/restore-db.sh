#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup-file.dump> [--yes]" >&2
  exit 1
fi

DUMP_FILE="$1"
CONFIRM_FLAG="${2:-}"

if [[ ! -f "${DUMP_FILE}" || ! -s "${DUMP_FILE}" ]]; then
  echo "Error: backup dump file does not exist or is empty: ${DUMP_FILE}" >&2
  exit 1
fi

if [[ "${CONFIRM_FLAG}" != "--yes" ]]; then
  echo "This will overwrite the hust_power database. Re-run with --yes to confirm." >&2
  exit 1
fi

if [[ -f "${DUMP_FILE}.sha256" ]]; then
  DUMP_DIR="$(dirname "${DUMP_FILE}")"
  DUMP_BASE="$(basename "${DUMP_FILE}")"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "${DUMP_DIR}" && sha256sum -c "${DUMP_BASE}.sha256")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "${DUMP_DIR}" && shasum -a 256 -c "${DUMP_BASE}.sha256")
  fi
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${PROJECT_ROOT}/compose.yaml"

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

SERVICES_TO_RESTART=()
RUNNING_SERVICES="$(docker compose -p hust-power -f "${COMPOSE_FILE}" --profile dev ps --services --status running 2>/dev/null || true)"
for svc in backend ai-service backend-dev ai-service-dev; do
  if printf '%s\n' "${RUNNING_SERVICES}" | grep -Fxq "${svc}"; then
    SERVICES_TO_RESTART+=("${svc}")
  fi
done

cleanup() {
  if [[ ${#SERVICES_TO_RESTART[@]} -gt 0 ]]; then
    echo "Restarting stopped services: ${SERVICES_TO_RESTART[*]}..."
    docker compose -p hust-power -f "${COMPOSE_FILE}" --profile dev start "${SERVICES_TO_RESTART[@]}" || true
  fi
}
trap cleanup EXIT

if [[ ${#SERVICES_TO_RESTART[@]} -gt 0 ]]; then
  echo "Stopping services holding DB pools before restore: ${SERVICES_TO_RESTART[*]}..."
  docker compose -p hust-power -f "${COMPOSE_FILE}" --profile dev stop "${SERVICES_TO_RESTART[@]}"
fi

echo "Restoring ${DUMP_FILE} into ${DB_NAME}..."
PGPASSWORD="${DB_PASSWORD}" docker compose -p hust-power -f "${COMPOSE_FILE}" exec -T -e PGPASSWORD db pg_restore -w -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists --no-owner --no-privileges --single-transaction < "${DUMP_FILE}"

echo "Database restore completed successfully."
