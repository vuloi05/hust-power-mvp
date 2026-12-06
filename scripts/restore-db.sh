#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: $0 <backup-file.dump> [--prod] [--yes]" >&2
}

if [[ $# -lt 1 ]]; then
  usage
  exit 1
fi

DUMP_FILE=""
CONFIRM_FLAG="false"
PROD_FLAG="${HUST_POWER_DEPLOY_PROD:-false}"

for arg in "$@"; do
  case "${arg}" in
    --yes)
      CONFIRM_FLAG="true"
      ;;
    --prod)
      PROD_FLAG="true"
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "Error: unknown option: ${arg}" >&2
      usage
      exit 2
      ;;
    *)
      if [[ -n "${DUMP_FILE}" ]]; then
        echo "Error: unexpected positional argument: ${arg}" >&2
        usage
        exit 2
      fi
      DUMP_FILE="${arg}"
      ;;
  esac
done

if [[ -z "${DUMP_FILE}" || ! -f "${DUMP_FILE}" || ! -s "${DUMP_FILE}" ]]; then
  echo "Error: backup dump file does not exist or is empty: ${DUMP_FILE}" >&2
  exit 1
fi

if [[ "${CONFIRM_FLAG}" != "true" ]]; then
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
COMPOSE_PROD_FILE="${PROJECT_ROOT}/compose.prod.yaml"
COMPOSE_PROJECT="${HUST_POWER_COMPOSE_PROJECT:-hust-power}"
COMPOSE_OVERRIDE_FILE="${HUST_POWER_COMPOSE_OVERRIDE_FILE:-}"

if [[ -n "${COMPOSE_OVERRIDE_FILE}" && ! -f "${COMPOSE_OVERRIDE_FILE}" ]]; then
  echo "Error: HUST_POWER_COMPOSE_OVERRIDE_FILE does not exist: ${COMPOSE_OVERRIDE_FILE}" >&2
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
if [[ "${PROD_FLAG}" != "true" && -f "${COMPOSE_PROD_FILE}" ]]; then
  COMPOSE_DETECT_ARGS=("${COMPOSE_BASE_ARGS[@]}" -f "${COMPOSE_PROD_FILE}")
  if [[ -n "${COMPOSE_OVERRIDE_FILE}" ]]; then
    COMPOSE_DETECT_ARGS+=(-f "${COMPOSE_OVERRIDE_FILE}")
  fi
  if docker compose "${COMPOSE_DETECT_ARGS[@]}" ps -q tls-proxy 2>/dev/null | grep -q .; then
    PROD_FLAG="true"
  fi
fi

if [[ "${PROD_FLAG}" == "true" ]]; then
  if [[ ! -f "${COMPOSE_PROD_FILE}" ]]; then
    echo "Error: --prod mode requested but ${COMPOSE_PROD_FILE} was not found." >&2
    exit 1
  fi
  COMPOSE_SVC_ARGS=("${COMPOSE_BASE_ARGS[@]}" -f "${COMPOSE_PROD_FILE}")
  if [[ -n "${COMPOSE_OVERRIDE_FILE}" ]]; then
    COMPOSE_SVC_ARGS+=(-f "${COMPOSE_OVERRIDE_FILE}")
  fi
  CANDIDATE_SERVICES=(backend ai-service)
else
  COMPOSE_SVC_ARGS=("${COMPOSE_BASE_ARGS[@]}")
  if [[ -n "${COMPOSE_OVERRIDE_FILE}" ]]; then
    COMPOSE_SVC_ARGS+=(-f "${COMPOSE_OVERRIDE_FILE}")
  fi
  COMPOSE_SVC_ARGS+=(--profile dev)
  CANDIDATE_SERVICES=(backend ai-service backend-dev ai-service-dev)
fi

SERVICES_TO_RESTART=()
RUNNING_SERVICES="$(docker compose "${COMPOSE_SVC_ARGS[@]}" ps --services --status running 2>/dev/null || true)"
for svc in "${CANDIDATE_SERVICES[@]}"; do
  if printf '%s\n' "${RUNNING_SERVICES}" | grep -Fxq "${svc}"; then
    SERVICES_TO_RESTART+=("${svc}")
  fi
done

cleanup() {
  if [[ ${#SERVICES_TO_RESTART[@]} -gt 0 ]]; then
    echo "Restarting stopped services: ${SERVICES_TO_RESTART[*]}..."
    docker compose "${COMPOSE_SVC_ARGS[@]}" start "${SERVICES_TO_RESTART[@]}" || true
  fi
}
trap cleanup EXIT

if [[ ${#SERVICES_TO_RESTART[@]} -gt 0 ]]; then
  echo "Stopping services holding DB pools before restore: ${SERVICES_TO_RESTART[*]}..."
  docker compose "${COMPOSE_SVC_ARGS[@]}" stop "${SERVICES_TO_RESTART[@]}"
fi

echo "Restoring ${DUMP_FILE} into ${DB_NAME} (prod=${PROD_FLAG})..."
PGPASSWORD="${DB_PASSWORD}" docker compose "${COMPOSE_SVC_ARGS[@]}" exec -T -e PGPASSWORD db pg_restore -w -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists --no-owner --no-privileges --single-transaction < "${DUMP_FILE}"

echo "Database restore completed successfully."
