#!/usr/bin/env bash
set -euo pipefail

APP_ROOT=/var/www/dexbot-backend
ENV_FILE="$APP_ROOT/shared/.env.production"
SITE_CONFIG=/etc/nginx/sites-available/dexbot-backend
ENABLED_SITE=/etc/nginx/sites-enabled/dexbot-backend
PROXY_CONFIG=/etc/nginx/dexbotx-proxy.conf
REAL_IP_CONFIG=/etc/nginx/cloudflare-real-ip.conf
DEFAULT_SITE_CONFIG=/etc/nginx/sites-available/default
CERT_FILE=/etc/letsencrypt/live/backend.rima.com.np/fullchain.pem
KEY_FILE=/etc/letsencrypt/live/backend.rima.com.np/privkey.pem

if [[ ! -r "$ENV_FILE" ]]; then
  echo "Missing readable env file: $ENV_FILE"
  exit 1
fi

SECRET="$(awk -F= '$1 == "BACKEND_PROXY_SECRET" { print substr($0, index($0, "=") + 1); exit }' "$ENV_FILE")"
if [[ -z "$SECRET" ]]; then
  echo "BACKEND_PROXY_SECRET is missing from $ENV_FILE"
  exit 1
fi

if [[ ! -r "$CERT_FILE" || ! -r "$KEY_FILE" ]]; then
  echo "Expected Let's Encrypt certificate or key is missing."
  exit 1
fi

BACKUP_CONFIG="$(mktemp /tmp/dexbot-backend.nginx.XXXXXX)"
BACKUP_PROXY="$(mktemp /tmp/dexbot-proxy.nginx.XXXXXX)"
BACKUP_REAL_IP="$(mktemp /tmp/dexbot-cloudflare.XXXXXX)"
BACKUP_DEFAULT="$(mktemp /tmp/dexbot-default.nginx.XXXXXX)"

if [[ -e "$SITE_CONFIG" || -L "$SITE_CONFIG" ]]; then
  cp -a "$SITE_CONFIG" "$BACKUP_CONFIG"
  HAD_SITE_CONFIG=1
else
  HAD_SITE_CONFIG=0
fi
if [[ -e "$PROXY_CONFIG" || -L "$PROXY_CONFIG" ]]; then
  cp -a "$PROXY_CONFIG" "$BACKUP_PROXY"
  HAD_PROXY_CONFIG=1
else
  HAD_PROXY_CONFIG=0
fi
if [[ -e "$REAL_IP_CONFIG" || -L "$REAL_IP_CONFIG" ]]; then
  cp -a "$REAL_IP_CONFIG" "$BACKUP_REAL_IP"
  HAD_REAL_IP_CONFIG=1
else
  HAD_REAL_IP_CONFIG=0
fi
if [[ -e "$ENABLED_SITE" || -L "$ENABLED_SITE" ]]; then
  ENABLED_TARGET="$(readlink "$ENABLED_SITE")"
  HAD_ENABLED_SITE=1
else
  HAD_ENABLED_SITE=0
fi
if [[ -e "$DEFAULT_SITE_CONFIG" || -L "$DEFAULT_SITE_CONFIG" ]]; then
  cp -a "$DEFAULT_SITE_CONFIG" "$BACKUP_DEFAULT"
  HAD_DEFAULT_SITE=1
else
  HAD_DEFAULT_SITE=0
fi

restore_previous_config() {
  if [[ "$HAD_SITE_CONFIG" == 1 ]]; then
    sudo cp -a "$BACKUP_CONFIG" "$SITE_CONFIG"
  else
    sudo rm -f "$SITE_CONFIG"
  fi
  if [[ "$HAD_PROXY_CONFIG" == 1 ]]; then
    sudo cp -a "$BACKUP_PROXY" "$PROXY_CONFIG"
  else
    sudo rm -f "$PROXY_CONFIG"
  fi
  if [[ "$HAD_REAL_IP_CONFIG" == 1 ]]; then
    sudo cp -a "$BACKUP_REAL_IP" "$REAL_IP_CONFIG"
  else
    sudo rm -f "$REAL_IP_CONFIG"
  fi
  if [[ "$HAD_ENABLED_SITE" == 1 ]]; then
    sudo rm -f "$ENABLED_SITE"
    sudo ln -s "$ENABLED_TARGET" "$ENABLED_SITE"
  else
    sudo rm -f "$ENABLED_SITE"
  fi
  if [[ "$HAD_DEFAULT_SITE" == 1 ]]; then
    sudo cp -a "$BACKUP_DEFAULT" "$DEFAULT_SITE_CONFIG"
  fi
}

trap 'rm -f "$BACKUP_CONFIG" "$BACKUP_PROXY" "$BACKUP_REAL_IP" "$BACKUP_DEFAULT"' EXIT

sudo install -d -m 755 /etc/nginx/sites-available /etc/nginx/sites-enabled /var/cache/nginx/dexbotx

curl -fsSL https://www.cloudflare.com/ips-v4 -o /tmp/cloudflare-v4
curl -fsSL https://www.cloudflare.com/ips-v6 -o /tmp/cloudflare-v6
{
  echo '# Generated from Cloudflare current IP ranges.'
  awk '{print "set_real_ip_from "$0";"}' /tmp/cloudflare-v4
  awk '{print "set_real_ip_from "$0";"}' /tmp/cloudflare-v6
} >/tmp/dexbot-cloudflare-real-ip.conf
sudo install -m 644 /tmp/dexbot-cloudflare-real-ip.conf "$REAL_IP_CONFIG"
rm -f /tmp/cloudflare-v4 /tmp/cloudflare-v6 /tmp/dexbot-cloudflare-real-ip.conf

python3 - "$SECRET" deploy/dexbotx-proxy.conf > /tmp/dexbotx-proxy.conf <<'PY'
import pathlib
import sys

secret, template_path = sys.argv[1:]
template = pathlib.Path(template_path).read_text()
sys.stdout.write(template.replace("__BACKEND_PROXY_SECRET__", secret))
PY
sudo install -m 640 -o root -g root /tmp/dexbotx-proxy.conf "$PROXY_CONFIG"
rm -f /tmp/dexbotx-proxy.conf

if [[ "$HAD_DEFAULT_SITE" == 1 ]]; then
  sudo sed -i 's/[[:space:]]default_server;/;/' "$DEFAULT_SITE_CONFIG"
  sudo sed -i 's/server_name[[:space:]]backend\.rima\.com\.np;/server_name _;/g' "$DEFAULT_SITE_CONFIG"
fi

sudo install -m 644 deploy/backend.nginx.conf "$SITE_CONFIG"
sudo ln -sfn "$SITE_CONFIG" "$ENABLED_SITE"

if ! sudo nginx -t; then
  restore_previous_config
  sudo nginx -t || true
  exit 1
fi

sudo systemctl reload nginx
