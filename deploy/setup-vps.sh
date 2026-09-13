#!/usr/bin/env bash
# Instala/atualiza o Sonar Caju numa VPS Ubuntu 24.04. Idempotente: pode rodar de novo
# para atualizar o código. Rodar como root:
#   BRANCH=main bash deploy/setup-vps.sh
# Variáveis opcionais: BRANCH (padrão main), REPO_URL, SONAR_DOMAIN (padrão <ip>.sslip.io).
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/bdsromulo/Sonar-AJU.git}"
BRANCH="${BRANCH:-main}"
APP_DIR=/opt/sonar
DATA_DIR=/var/lib/sonar
ENV_FILE=/etc/sonar/sonar.env
export DEBIAN_FRONTEND=noninteractive

log() { printf '\n== %s\n' "$*"; }
[ "$(id -u)" -eq 0 ] || { echo "Rode como root."; exit 1; }

log "fuso horário e swap"
timedatectl set-timezone America/Sao_Paulo
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
fi
grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

log "pacotes base"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates gnupg sqlite3 ufw openssl \
  debian-keyring debian-archive-keyring apt-transport-https >/dev/null

log "Node.js 24"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
node -v

log "Caddy"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
caddy version

log "usuário de serviço e pastas"
id sonar >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/sonar --shell /usr/sbin/nologin sonar
install -d -o sonar -g sonar -m 750 "$DATA_DIR"
install -d -g sonar -m 750 /etc/sonar

log "código em $APP_DIR (branch $BRANCH)"
git config --global --get-all safe.directory 2>/dev/null | grep -qx "$APP_DIR" \
  || git config --global --add safe.directory "$APP_DIR"
[ -d "$APP_DIR/.git" ] || git clone -q "$REPO_URL" "$APP_DIR"
git -C "$APP_DIR" fetch -q origin
git -C "$APP_DIR" checkout -q -B "$BRANCH" "origin/$BRANCH"
git -C "$APP_DIR" reset -q --hard "origin/$BRANCH"
chown -R sonar:sonar "$APP_DIR"
git -C "$APP_DIR" log --oneline -1

log "dependências npm e Chromium"
cd "$APP_DIR"
sudo -u sonar -H npm ci --no-audit --no-fund --loglevel=error
npx --yes playwright install-deps chromium >/dev/null
sudo -u sonar -H npx playwright install chromium

log "segredos ($ENV_FILE)"
if [ ! -f "$ENV_FILE" ]; then
  PUBLIC_IP="$(ip -4 route get 1.1.1.1 | awk '{for (i = 1; i < NF; i++) if ($i == "src") print $(i + 1)}')"
  DOMAIN="${SONAR_DOMAIN:-${PUBLIC_IP//./-}.sslip.io}"
  umask 077
  cat > "$ENV_FILE" <<EOF
# Gerado por deploy/setup-vps.sh — ver deploy/sonar.env.example
SONAR_HOST=127.0.0.1
SONAR_PORT=8787
SONAR_DB=$DATA_DIR/sonar.db
SONAR_API_TOKEN=$(openssl rand -hex 24)
SONAR_WORKER_TOKEN=$(openssl rand -hex 24)
SONAR_CORS_ORIGINS=https://bdsromulo.github.io,http://localhost:5173
SONAR_FRESH_HOURS=12
SONAR_DAILY_LIMIT=400
SONAR_API_URL=http://127.0.0.1:8787
SONAR_WORKER_ID=$(hostname)
SONAR_DOMAIN=$DOMAIN
EOF
  umask 022
  chgrp sonar "$ENV_FILE"
  chmod 640 "$ENV_FILE"
  echo "criado com tokens novos"
else
  echo "mantido (já existia)"
fi
DOMAIN="$(grep '^SONAR_DOMAIN=' "$ENV_FILE" | cut -d= -f2)"

log "serviços systemd"
install -m 644 "$APP_DIR/deploy/sonar-api.service" /etc/systemd/system/sonar-api.service
install -m 644 "$APP_DIR/deploy/sonar-worker.service" /etc/systemd/system/sonar-worker.service
systemctl daemon-reload
systemctl enable -q sonar-api sonar-worker
systemctl restart sonar-api sonar-worker

log "Caddy → https://$DOMAIN"
install -d -o caddy -g caddy /var/log/caddy
sed "s/__SONAR_DOMAIN__/$DOMAIN/" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl reload caddy || systemctl restart caddy

log "SSH só por chave (se houver chave instalada) e firewall"
if [ -s /root/.ssh/authorized_keys ]; then
  cat > /etc/ssh/sshd_config.d/00-sonar-hardening.conf <<'EOF'
# Sonar: somente chave. A senha root continua valendo no console do painel da Hostinger.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
  sshd -t && systemctl reload ssh
fi
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

log "verificação"
for i in 1 2 3 4 5; do curl -fsS http://127.0.0.1:8787/health && break || sleep 2; done
echo
systemctl --no-pager --lines=0 status sonar-api sonar-worker | grep -E '●|Active:'
echo "API pública: https://$DOMAIN/health"
echo "Token do gestor (vai na Configuração do site): grep SONAR_API_TOKEN $ENV_FILE"
