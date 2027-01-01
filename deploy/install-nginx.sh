#!/usr/bin/env bash
set -euo pipefail

APP_ROOT=/var/www/dexbot-backend
ENV_FILE="$APP_ROOT/shared/.env.production"
SITE_CONFIG=/etc/nginx/sites-available/dexbot-backend
ENABLED_SITE=/etc/nginx/sites-enabled/dexbot-backend
PROXY_CONFIG=/etc/nginx/dexbotx-proxy.conf
REAL_IP_CONFIG=/etc/nginx/cloudflare-real-ip.conf
CERT_FILE=/etc/letsencrypt/live/backend.rima.com.np/fullchain.pem
KEY_FILE=/etc/letsencrypt/live/backend.rima.com.np/privkey.pem

if [[ ! -r "$ENV_FILE" ]]; then
  echo "Missing readable env file: $ENV_FILE"
  exit 1
fi

SECRET="$(sed -n 's/^BACKEND_PROXY_SECRET=//p' "$ENV_FILE")"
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
}

trap 'rm -f "$BACKUP_CONFIG" "$BACKUP_PROXY" "$BACKUP_REAL_IP"' EXIT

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

ESCAPED_SECRET="$(printf '%s' "$SECRET" | sed 's/[&|\\]/\\&/g')"
sed "s|__BACKEND_PROXY_SECRET__|$ESCAPED_SECRET|g" deploy/dexbotx-proxy.conf |
  sudo tee "$PROXY_CONFIG" >/dev/null
sudo chown root:root "$PROXY_CONFIG"
sudo chmod 640 "$PROXY_CONFIG"

sudo install -m 644 deploy/backend.nginx.conf "$SITE_CONFIG"
sudo ln -sfn "$SITE_CONFIG" "$ENABLED_SITE"

if ! sudo nginx -t; then
  restore_previous_config
  sudo nginx -t || true
  exit 1
fi

sudo systemctl reload nginx
