#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: deploy.sh [--sha <40-hex-sha>] [--simulate-failure]
EOF
}

log() {
  printf '[deploy] %s\n' "$*"
}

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

verify_stack_health() {
  local svc cid status
  for svc in "${ALL_SERVICES[@]}"; do
    cid="$("${COMPOSE_CMD[@]}" ps -q "${svc}" 2>/dev/null || true)"
    if [[ -z "${cid}" ]]; then
      echo "Error: service '${svc}' has no container." >&2
      return 1
    fi
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${cid}" 2>/dev/null || true)"
    if [[ "${status}" != "healthy" ]]; then
      echo "Error: service '${svc}' is not healthy (status=${status:-unknown})." >&2
      return 1
    fi
  done
  log "All 5 production services reported healthy."
}

run_smoke_checks() {
  local http_meta http_code http_redirect headers_file health_json ai_json buildings_json
  headers_file="$(mktemp)"

  http_meta="$(curl -sS -o /dev/null --max-time 10 --resolve "${DOMAIN}:80:127.0.0.1" -w '%{http_code} %{redirect_url}' "http://${DOMAIN}/")"
  http_code="${http_meta%% *}"
  http_redirect="${http_meta#* }"
  if [[ "${http_code}" != "301" || "${http_redirect}" != "https://${DOMAIN}/"* ]]; then
    rm -f "${headers_file}"
    echo "Error: HTTP->HTTPS redirect check failed (code=${http_code}, location=${http_redirect})." >&2
    return 1
  fi

  curl -fsS --max-time 10 --resolve "${DOMAIN}:443:127.0.0.1" -D "${headers_file}" -o /dev/null "https://${DOMAIN}/"
  for header_regex in \
    '^strict-transport-security:' \
    '^x-content-type-options:[[:space:]]*nosniff' \
    '^x-frame-options:[[:space:]]*DENY' \
    '^content-security-policy:'; do
    if ! tr -d '\r' < "${headers_file}" | grep -qiE "${header_regex}"; then
      rm -f "${headers_file}"
      echo "Error: missing expected OWASP header matching '${header_regex}' on https://${DOMAIN}/." >&2
      return 1
    fi
  done
  rm -f "${headers_file}"

  health_json="$(curl -fsS --max-time 10 --resolve "${DOMAIN}:443:127.0.0.1" "https://${DOMAIN}/actuator/health")"
  if ! printf '%s' "${health_json}" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"UP"'; then
    echo "Error: backend actuator health check did not report UP." >&2
    return 1
  fi

  # Probe only the public AI health endpoint; never send live LLM chat probes in automated checks.
  ai_json="$(curl -fsS --max-time 10 --resolve "${DOMAIN}:443:127.0.0.1" "https://${DOMAIN}/api/v1/ai/health")"
  if ! printf '%s' "${ai_json}" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"UP"'; then
    echo "Error: ai-service health check did not report UP." >&2
    return 1
  fi

  buildings_json="$(curl -fsS --max-time 10 --resolve "${DOMAIN}:443:127.0.0.1" "https://${DOMAIN}/api/v1/topology/buildings")"
  if [[ -z "${buildings_json}" ]]; then
    echo "Error: topology buildings endpoint returned empty response." >&2
    return 1
  fi

  log "All HTTP/HTTPS smoke checks passed for ${DOMAIN}."
}

deploy_and_verify() {
  git checkout --force "${TARGET_SHA}"
  "${COMPOSE_CMD[@]}" build
  "${COMPOSE_CMD[@]}" up -d --wait
  # Reload tls-proxy so static proxy_pass upstreams re-resolve recreated backend/frontend container IPs.
  "${COMPOSE_CMD[@]}" exec -T tls-proxy nginx -s reload >/dev/null 2>&1 || true
  verify_stack_health

  if [[ "${SIMULATE_FAILURE}" == "true" ]]; then
    echo "Error: simulated deployment failure triggered via --simulate-failure." >&2
    return 1
  fi

  run_smoke_checks
}

prune_superseded_images() {
  log "Pruning dangling and superseded hust-power images while preserving :rollback..."
  docker image prune -f >/dev/null

  local running_ids=""
  local cid img repo tag id svc
  for svc in "${ALL_SERVICES[@]}"; do
    cid="$("${COMPOSE_CMD[@]}" ps -q "${svc}" 2>/dev/null || true)"
    if [[ -n "${cid}" ]]; then
      img="$(docker inspect -f '{{.Image}}' "${cid}" 2>/dev/null || true)"
      if [[ -n "${img}" ]]; then
        running_ids+="${img}"$'\n'
      fi
    fi
  done

  while read -r repo tag id; do
    [[ -z "${repo}" || "${tag}" == "<none>" || "${tag}" == "rollback" ]] && continue
    if ! printf '%s' "${running_ids}" | grep -Fqx "${id}"; then
      docker rmi "${repo}:${tag}" >/dev/null 2>&1 || true
    fi
  done < <(docker images --no-trunc --format '{{.Repository}} {{.Tag}} {{.ID}}' 'hust-power-*')
}

rollback_deployment() {
  local any_rollback=false
  local all_rollback=true
  local svc

  for svc in "${BUILT_SERVICES[@]}"; do
    if [[ "${HAS_ROLLBACK[${svc}]}" == "true" ]]; then
      any_rollback=true
    else
      all_rollback=false
    fi
  done

  if [[ "${PREV_SHA}" == "${TARGET_SHA}" && "${any_rollback}" == "false" ]]; then
    echo "Error: initial deploy failed at ${TARGET_SHA} with no prior rollback target; inspect container logs." >&2
    return 1
  fi

  if ! git merge-base --is-ancestor "${PREV_SHA}" origin/main; then
    echo "Error: previous SHA '${PREV_SHA}' is not reachable from origin/main; refusing non-main rollback." >&2
    return 1
  fi

  log "Deployment failed; initiating automatic rollback to ${PREV_SHA}..."
  git checkout --force "${PREV_SHA}"

  for svc in "${BUILT_SERVICES[@]}"; do
    if [[ "${HAS_ROLLBACK[${svc}]}" == "true" ]]; then
      docker tag "hust-power-${svc}:rollback" "hust-power-${svc}:latest"
    fi
  done

  if [[ "${all_rollback}" == "true" ]]; then
    "${COMPOSE_CMD[@]}" up -d --no-build --wait
  else
    "${COMPOSE_CMD[@]}" up -d --wait
  fi

  "${COMPOSE_CMD[@]}" exec -T tls-proxy nginx -s reload >/dev/null 2>&1 || true
  verify_stack_health
  run_smoke_checks
  log "Rollback to ${PREV_SHA} completed and verified healthy."
}

main() {
  # Detach stdin so child commands (docker compose exec, git, etc.) cannot consume streamed script bytes.
  exec </dev/null

  DEPLOY_DIR="${DEPLOY_DIR:-/opt/hust-power}"
  cd "${DEPLOY_DIR}"

  TARGET_SHA=""
  SIMULATE_FAILURE=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --sha)
        if [[ $# -lt 2 || -z "$2" ]]; then
          echo "Error: --sha requires a 40-character hexadecimal commit SHA." >&2
          exit 2
        fi
        TARGET_SHA="$2"
        shift 2
        ;;
      --simulate-failure)
        SIMULATE_FAILURE=true
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        echo "Error: unknown argument: $1" >&2
        usage >&2
        exit 2
        ;;
    esac
  done

  LOCK_FILE="${LOCK_FILE:-/var/lock/hust-power-deploy.lock}"
  mkdir -p "$(dirname "${LOCK_FILE}")"
  exec 9>"${LOCK_FILE}"
  flock -w 60 9 || {
    echo "Error: failed to acquire deploy lock (${LOCK_FILE}) within 60s." >&2
    exit 1
  }

  if [[ ! -f ".env" || ! -f "compose.yaml" || ! -f "compose.prod.yaml" ]]; then
    echo "Error: missing required .env, compose.yaml, or compose.prod.yaml in ${DEPLOY_DIR}." >&2
    exit 1
  fi

  local postgres_password_val auth_secret_val admin_password_val env_domain_val env_cert_dir_val env_acme_webroot_val
  postgres_password_val="$(read_env_var "POSTGRES_PASSWORD" ".env")"
  auth_secret_val="$(read_env_var "HUST_POWER_AUTH_SECRET" ".env")"
  admin_password_val="$(read_env_var "HUST_POWER_ADMIN_PASSWORD" ".env")"
  env_domain_val="$(read_env_var "HUST_POWER_DOMAIN" ".env")"
  env_cert_dir_val="$(read_env_var "HUST_POWER_TLS_CERT_DIR" ".env")"
  env_acme_webroot_val="$(read_env_var "HUST_POWER_ACME_WEBROOT" ".env")"

  if [[ -z "${postgres_password_val}" ]]; then
    echo "Error: POSTGRES_PASSWORD must be non-empty in .env." >&2
    exit 1
  fi
  if [[ "${#auth_secret_val}" -lt 32 ]]; then
    echo "Error: HUST_POWER_AUTH_SECRET must be at least 32 characters in .env." >&2
    exit 1
  fi
  if [[ -z "${admin_password_val}" ]]; then
    echo "Error: HUST_POWER_ADMIN_PASSWORD must be non-empty in .env." >&2
    exit 1
  fi
  if [[ -z "${HUST_POWER_DOMAIN:-${env_domain_val}}" ]]; then
    echo "Error: HUST_POWER_DOMAIN must be non-empty in .env or environment." >&2
    exit 1
  fi

  DOMAIN="${HUST_POWER_DOMAIN:-${env_domain_val:-hustpower.id.vn}}"
  export HUST_POWER_TLS_CERT_DIR="${HUST_POWER_TLS_CERT_DIR:-${env_cert_dir_val:-/etc/hust-power/certs}}"
  export HUST_POWER_ACME_WEBROOT="${HUST_POWER_ACME_WEBROOT:-${env_acme_webroot_val:-/var/www/certbot}}"

  if [[ ! -s "${HUST_POWER_TLS_CERT_DIR}/fullchain.pem" || ! -e "${HUST_POWER_TLS_CERT_DIR}/privkey.pem" ]]; then
    echo "Error: TLS certificate files missing in ${HUST_POWER_TLS_CERT_DIR}." >&2
    exit 1
  fi

  log "Fetching origin/main..."
  git fetch --prune origin +refs/heads/main:refs/remotes/origin/main

  if [[ -z "${TARGET_SHA}" ]]; then
    TARGET_SHA="$(git rev-parse origin/main)"
  fi

  if [[ ! "${TARGET_SHA}" =~ ^[0-9a-f]{40}$ ]]; then
    echo "Error: invalid target SHA '${TARGET_SHA}' (expected 40 lowercase hex chars)." >&2
    exit 1
  fi

  if ! git merge-base --is-ancestor "${TARGET_SHA}" origin/main; then
    echo "Error: target SHA '${TARGET_SHA}' is not reachable from origin/main; refusing non-main deploy." >&2
    exit 1
  fi

  COMPOSE_CMD=(docker compose -p hust-power -f compose.yaml -f compose.prod.yaml)
  BUILT_SERVICES=(backend frontend ai-service)
  ALL_SERVICES=(db backend ai-service frontend tls-proxy)

  PREV_SHA="$(git rev-parse HEAD)"
  log "Previous SHA: ${PREV_SHA}"
  log "Target SHA:   ${TARGET_SHA}"

  declare -A HAS_ROLLBACK
  local svc cid img_id
  for svc in "${BUILT_SERVICES[@]}"; do
    cid="$("${COMPOSE_CMD[@]}" ps -q "${svc}" 2>/dev/null || true)"
    img_id=""
    if [[ -n "${cid}" ]]; then
      img_id="$(docker inspect -f '{{.Image}}' "${cid}" 2>/dev/null || true)"
    fi
    if [[ -z "${img_id}" ]]; then
      img_id="$(docker image inspect -f '{{.Id}}' "hust-power-${svc}:latest" 2>/dev/null || true)"
    fi
    if [[ -n "${img_id}" ]] && docker image inspect "${img_id}" >/dev/null 2>&1; then
      docker tag "${img_id}" "hust-power-${svc}:rollback"
      HAS_ROLLBACK["${svc}"]=true
      log "Tagged ${svc} rollback image (${img_id:0:19})."
    else
      HAS_ROLLBACK["${svc}"]=false
      log "No existing image found for ${svc}; initial deploy mode for this service."
    fi
  done

  local db_cid db_running
  db_cid="$("${COMPOSE_CMD[@]}" ps -q db 2>/dev/null || true)"
  db_running="false"
  if [[ -n "${db_cid}" ]]; then
    db_running="$(docker inspect -f '{{.State.Running}}' "${db_cid}" 2>/dev/null || printf 'false')"
  fi
  if [[ "${db_running}" == "true" ]]; then
    log "Running pre-deploy PostgreSQL backup..."
    ./scripts/backup-db.sh </dev/null
  else
    log "Database container not running yet; skipping pre-deploy backup."
  fi

  local deploy_rc
  set +e
  (
    set -euo pipefail
    deploy_and_verify
  )
  deploy_rc=$?
  set -e

  if [[ "${deploy_rc}" -eq 0 ]]; then
    prune_superseded_images
    log "Deployment of ${TARGET_SHA} succeeded."
    exit 0
  fi

  rollback_deployment
  exit 1
}

main "$@"
