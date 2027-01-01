#!/usr/bin/env bash
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
NODE_MAJOR=26

apt-get update
apt-get install -y ca-certificates curl gnupg iptables iptables-persistent netfilter-persistent logrotate nginx

if ! command -v node >/dev/null 2>&1; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
installed_major="$(node -p 'process.versions.node.split(".")[0]')"
if [[ "$installed_major" != "$NODE_MAJOR" ]]; then
  echo "Node.js ${NODE_MAJOR}.x is required, but Node.js $(node --version) is installed."
  exit 1
fi

if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi

install -d -m 755 -o ubuntu -g ubuntu \
  /var/www/dexbot-backend \
  /var/www/dexbot-backend/releases \
  /var/www/dexbot-backend/shared \
  /var/www/dexbot-backend/logs

if [[ ! -e /var/www/dexbot-backend/shared/.env.production ]]; then
  touch /var/www/dexbot-backend/shared/.env.production
fi
chown ubuntu:ubuntu /var/www/dexbot-backend/shared/.env.production
chmod 600 /var/www/dexbot-backend/shared/.env.production

if [[ ! -f /swapfile ]]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
fi
if ! swapon --show=NAME --noheadings | grep -q '^/swapfile '; then
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
sysctl -w vm.swappiness=10 >/dev/null
grep -q '^vm.swappiness=' /etc/sysctl.conf &&
  sed -i 's/^vm.swappiness=.*/vm.swappiness=10/' /etc/sysctl.conf ||
  echo 'vm.swappiness=10' >> /etc/sysctl.conf

cat >/etc/logrotate.d/dexbotx-backend <<'EOF'
/var/www/dexbot-backend/logs/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 0640 ubuntu ubuntu
    sharedscripts
    postrotate
        su ubuntu -s /bin/sh -c 'pm2 reloadLogs >/dev/null 2>&1 || true'
    endscript
}
EOF

iptables -C INPUT -p tcp --dport 80 -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null ||
  iptables -I INPUT 1 -p tcp --dport 80 -m conntrack --ctstate NEW -j ACCEPT
iptables -C INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null ||
  iptables -I INPUT 1 -p tcp --dport 443 -m conntrack --ctstate NEW -j ACCEPT

if command -v ip6tables >/dev/null 2>&1; then
  ip6tables -C INPUT -p tcp --dport 80 -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null ||
    ip6tables -I INPUT 1 -p tcp --dport 80 -m conntrack --ctstate NEW -j ACCEPT
  ip6tables -C INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null ||
    ip6tables -I INPUT 1 -p tcp --dport 443 -m conntrack --ctstate NEW -j ACCEPT
fi

netfilter-persistent save
pm2 startup systemd -u ubuntu --hp /home/ubuntu

systemctl enable nginx
systemctl is-active --quiet nginx || systemctl start nginx
systemctl reload nginx
node --version
pm2 --version
swapon --show
