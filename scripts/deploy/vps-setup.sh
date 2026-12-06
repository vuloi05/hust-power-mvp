#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Error: vps-setup.sh must be run as root (or via sudo)." >&2
  exit 1
fi

DOMAIN="${HUST_POWER_DOMAIN:-hustpower.id.vn}"
WWW_DOMAIN="${HUST_POWER_WWW_DOMAIN:-www.${DOMAIN}}"
REPO_URL="${HUST_POWER_REPO_URL:-https://github.com/vuloi05/hust-power-mvp.git}"
DEPLOY_USER="${DEPLOY_USER:-deploy}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/hust-power}"
CERT_DIR="${HUST_POWER_TLS_CERT_DIR:-/etc/hust-power/certs}"
ACME_WEBROOT="${HUST_POWER_ACME_WEBROOT:-/var/www/certbot}"
ACME_EMAIL="${HUST_POWER_ACME_EMAIL:-}"
SWAP_FILE="/swapfile"
SWAP_SIZE="4G"

export DEBIAN_FRONTEND=noninteractive

log() {
  printf '[vps-setup] %s\n' "$*"
}

upsert_env_var() {
  local key="$1"
  local value="$2"
  local env_file="$3"
  local tmp_file
  tmp_file="$(mktemp)"
  awk -v k="${key}" -v v="${value}" '
    BEGIN { found = 0 }
    $0 ~ "^" k "=" {
      print k "=" v
      found = 1
      next
    }
    { print }
    END {
      if (!found) {
        print k "=" v
      }
    }
  ' "${env_file}" > "${tmp_file}"
  mv -f "${tmp_file}" "${env_file}"
}

log "1/7 Updating OS packages and installing security/bootstrap tools..."
apt-get update
apt-get upgrade -y
apt-get install -y --no-install-recommends \
  unattended-upgrades \
  apt-transport-https \
  ca-certificates \
  curl \
  gnupg \
  ufw \
  fail2ban \
  certbot \
  git \
  dnsutils \
  iproute2 \
  lsb-release

cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
dpkg-reconfigure -f noninteractive unattended-upgrades

log "2/7 Configuring ${SWAP_SIZE} swapfile and swappiness..."
if ! swapon --show=NAME --noheadings | grep -Fxq "${SWAP_FILE}"; then
  if [[ ! -f "${SWAP_FILE}" ]]; then
    fallocate -l "${SWAP_SIZE}" "${SWAP_FILE}" || dd if=/dev/zero of="${SWAP_FILE}" bs=1M count=4096 status=none
  fi
  chmod 0600 "${SWAP_FILE}"
  if ! blkid "${SWAP_FILE}" 2>/dev/null | grep -q 'TYPE="swap"'; then
    mkswap "${SWAP_FILE}" >/dev/null
  fi
  swapon "${SWAP_FILE}"
fi

if ! grep -qE "^[[:space:]]*${SWAP_FILE}[[:space:]]" /etc/fstab; then
  printf '%s none swap sw 0 0\n' "${SWAP_FILE}" >> /etc/fstab
fi

cat >/etc/sysctl.d/99-hust-power-swap.conf <<'EOF'
vm.swappiness=10
EOF
sysctl -w vm.swappiness=10 >/dev/null

log "3/7 Configuring UFW firewall (22/80/443) and fail2ban..."
ufw --force default deny incoming
ufw --force default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
systemctl enable --now fail2ban

log "4/7 Installing official Docker Engine and Compose plugin..."
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg

UBUNTU_CODENAME="$(. /etc/os-release && printf '%s' "${VERSION_CODENAME:-noble}")"
ARCH="$(dpkg --print-architecture)"
DOCKER_LIST="/etc/apt/sources.list.d/docker.list"
DOCKER_REPO_LINE="deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME} stable"
if [[ ! -f "${DOCKER_LIST}" ]] || ! grep -Fxq "${DOCKER_REPO_LINE}" "${DOCKER_LIST}"; then
  printf '%s\n' "${DOCKER_REPO_LINE}" > "${DOCKER_LIST}"
fi

apt-get update
apt-get install -y --no-install-recommends \
  docker-ce \
  docker-ce-cli \
  containerd.io \
  docker-buildx-plugin \
  docker-compose-plugin
systemctl enable --now docker

log "5/7 Configuring Docker daemon log rotation (10m x 5)..."
DAEMON_JSON="/etc/docker/daemon.json"
DAEMON_TMP="$(mktemp)"
cat >"${DAEMON_TMP}" <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "5"
  }
}
EOF
if [[ ! -f "${DAEMON_JSON}" ]] || ! cmp -s "${DAEMON_TMP}" "${DAEMON_JSON}"; then
  install -m 0644 "${DAEMON_TMP}" "${DAEMON_JSON}"
  systemctl restart docker
fi
rm -f "${DAEMON_TMP}"

log "6/7 Provisioning non-root ${DEPLOY_USER} user, SSH keys, and ${DEPLOY_DIR} checkout..."
if ! id -u "${DEPLOY_USER}" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "${DEPLOY_USER}"
fi
usermod -aG docker "${DEPLOY_USER}"

DEPLOY_SSH_DIR="/home/${DEPLOY_USER}/.ssh"
DEPLOY_AUTH_KEYS="${DEPLOY_SSH_DIR}/authorized_keys"
install -d -o "${DEPLOY_USER}" -g "${DEPLOY_USER}" -m 0700 "${DEPLOY_SSH_DIR}"
touch "${DEPLOY_AUTH_KEYS}"

for src_keys in /home/ubuntu/.ssh/authorized_keys /root/.ssh/authorized_keys; do
  if [[ -s "${src_keys}" ]]; then
    while IFS= read -r key_line; do
      [[ -z "${key_line}" || "${key_line}" == \#* ]] && continue
      if ! grep -Fxq "${key_line}" "${DEPLOY_AUTH_KEYS}"; then
        printf '%s\n' "${key_line}" >> "${DEPLOY_AUTH_KEYS}"
      fi
    done < "${src_keys}"
    break
  fi
done
chown "${DEPLOY_USER}:${DEPLOY_USER}" "${DEPLOY_AUTH_KEYS}"
chmod 0600 "${DEPLOY_AUTH_KEYS}"

if [[ ! -d "${DEPLOY_DIR}/.git" ]]; then
  mkdir -p "$(dirname "${DEPLOY_DIR}")"
  if [[ -d "${DEPLOY_DIR}" ]]; then
    rmdir "${DEPLOY_DIR}" 2>/dev/null || {
      echo "Error: ${DEPLOY_DIR} exists and is not a git repository." >&2
      exit 1
    }
  fi
  git clone --branch main --single-branch "${REPO_URL}" "${DEPLOY_DIR}"
else
  git -C "${DEPLOY_DIR}" remote set-url origin "${REPO_URL}"
  git -C "${DEPLOY_DIR}" config remote.origin.fetch "+refs/heads/main:refs/remotes/origin/main"
  git -C "${DEPLOY_DIR}" fetch --prune origin +refs/heads/main:refs/remotes/origin/main
fi
chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "${DEPLOY_DIR}"

install -d -o root -g "${DEPLOY_USER}" -m 0755 "${CERT_DIR}"
install -d -o root -g "${DEPLOY_USER}" -m 0755 "${ACME_WEBROOT}"

if [[ -f "${DEPLOY_DIR}/.env" ]]; then
  upsert_env_var "HUST_POWER_TLS_CERT_DIR" "${CERT_DIR}" "${DEPLOY_DIR}/.env"
  upsert_env_var "HUST_POWER_ACME_WEBROOT" "${ACME_WEBROOT}" "${DEPLOY_DIR}/.env"
  chown "${DEPLOY_USER}:${DEPLOY_USER}" "${DEPLOY_DIR}/.env"
  chmod 0600 "${DEPLOY_DIR}/.env"
  log "Updated TLS mount paths in ${DEPLOY_DIR}/.env."
else
  log "Notice: ${DEPLOY_DIR}/.env not found yet; copy .env (0600, ${DEPLOY_USER}:${DEPLOY_USER}) with HUST_POWER_TLS_CERT_DIR=${CERT_DIR} and HUST_POWER_ACME_WEBROOT=${ACME_WEBROOT} before deploy."
fi

log "7/7 Verifying DNS A records and issuing Let's Encrypt certificate..."
PUBLIC_IP="$(curl -4 -fsS --max-time 10 https://checkip.amazonaws.com || curl -4 -fsS --max-time 10 https://api.ipify.org)"
PUBLIC_IP="$(printf '%s' "${PUBLIC_IP}" | tr -d '[:space:]')"
if [[ -z "${PUBLIC_IP}" ]]; then
  echo "Error: failed to determine VPS public IPv4 address." >&2
  exit 1
fi

for check_domain in "${DOMAIN}" "${WWW_DOMAIN}"; do
  resolved_ips="$(dig +short A "${check_domain}" @1.1.1.1 2>/dev/null | tr -d '\r' || true)"
  if [[ -z "${resolved_ips}" ]]; then
    resolved_ips="$(dig +short A "${check_domain}" 2>/dev/null | tr -d '\r' || true)"
  fi
  if [[ -z "${resolved_ips}" ]]; then
    resolved_ips="$(getent ahostsv4 "${check_domain}" 2>/dev/null | awk '{print $1}' | sort -u || true)"
  fi
  if ! printf '%s\n' "${resolved_ips}" | grep -Fxq "${PUBLIC_IP}"; then
    echo "Error: DNS A record for ${check_domain} does not resolve to host IP ${PUBLIC_IP} (resolved: ${resolved_ips:-<none>})." >&2
    exit 1
  fi
  log "Verified DNS A record: ${check_domain} -> ${PUBLIC_IP}"
done

EMAIL_ARGS=()
if [[ -n "${ACME_EMAIL}" ]]; then
  EMAIL_ARGS=(--email "${ACME_EMAIL}")
else
  EMAIL_ARGS=(--register-unsafely-without-email)
fi

if ss -H -ltn 'sport = :80' | grep -q .; then
  log "Port 80 is currently bound; issuing/renewing via --webroot (${ACME_WEBROOT})..."
  certbot certonly --non-interactive --agree-tos "${EMAIL_ARGS[@]}" \
    --keep-until-expiring --expand \
    --webroot -w "${ACME_WEBROOT}" \
    -d "${DOMAIN}" -d "${WWW_DOMAIN}"
else
  log "Port 80 is free; issuing via --standalone..."
  certbot certonly --non-interactive --agree-tos "${EMAIL_ARGS[@]}" \
    --keep-until-expiring --expand \
    --standalone \
    -d "${DOMAIN}" -d "${WWW_DOMAIN}"
fi

LIVE_DIR="/etc/letsencrypt/live/${DOMAIN}"
if [[ ! -s "${LIVE_DIR}/fullchain.pem" || ! -s "${LIVE_DIR}/privkey.pem" ]]; then
  echo "Error: expected Let's Encrypt files missing in ${LIVE_DIR}." >&2
  exit 1
fi

# Dereference Let's Encrypt archive symlinks so tls-proxy bind mount only needs CERT_DIR.
install -o root -g "${DEPLOY_USER}" -m 0644 "${LIVE_DIR}/fullchain.pem" "${CERT_DIR}/fullchain.pem"
install -o root -g "${DEPLOY_USER}" -m 0640 "${LIVE_DIR}/privkey.pem" "${CERT_DIR}/privkey.pem"

HOOK_DIR="/etc/letsencrypt/renewal-hooks/deploy"
HOOK_FILE="${HOOK_DIR}/hust-power-reload.sh"
install -d -m 0755 "${HOOK_DIR}"
cat >"${HOOK_FILE}" <<EOF
#!/usr/bin/env bash
set -euo pipefail

LIVE_DIR="\${RENEWED_LINEAGE:-/etc/letsencrypt/live/${DOMAIN}}"
CERT_DIR="${CERT_DIR}"
DEPLOY_DIR="${DEPLOY_DIR}"
DEPLOY_USER="${DEPLOY_USER}"

install -o root -g "\${DEPLOY_USER}" -m 0644 "\${LIVE_DIR}/fullchain.pem" "\${CERT_DIR}/fullchain.pem"
install -o root -g "\${DEPLOY_USER}" -m 0640 "\${LIVE_DIR}/privkey.pem" "\${CERT_DIR}/privkey.pem"

if [[ -d "\${DEPLOY_DIR}" ]]; then
  cd "\${DEPLOY_DIR}"
  docker compose -p hust-power -f compose.yaml -f compose.prod.yaml exec -T tls-proxy nginx -s reload || true
fi
EOF
chmod 0755 "${HOOK_FILE}"

systemctl enable --now certbot.timer

chmod 0755 "${DEPLOY_DIR}/scripts/backup-db.sh" "${DEPLOY_DIR}/scripts/restore-db.sh"
if [[ -f "${DEPLOY_DIR}/scripts/deploy/hust-power-backup.service" && -f "${DEPLOY_DIR}/scripts/deploy/hust-power-backup.timer" ]]; then
  install -m 0644 "${DEPLOY_DIR}/scripts/deploy/hust-power-backup.service" /etc/systemd/system/hust-power-backup.service
  install -m 0644 "${DEPLOY_DIR}/scripts/deploy/hust-power-backup.timer" /etc/systemd/system/hust-power-backup.timer
  systemctl daemon-reload
  systemctl enable --now hust-power-backup.timer
  log "Installed and enabled daily hust-power-backup.timer."
fi

log "VPS bootstrap complete."
