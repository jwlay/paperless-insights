#!/bin/sh
# Writes config.js for the browser and, when PAPERLESS_URL is set, the nginx
# proxy to Paperless. Paths are overridable only so this can be run in tests.
set -eu

: "${PAPERLESS_URL:=}"
: "${PAPERLESS_PUBLIC_URL:=}"
: "${PAPERLESS_API_TOKEN:=}"
: "${PAPERLESS_TLS_VERIFY:=true}"
: "${HTML_DIR:=/usr/share/nginx/html}"
: "${PROXY_DIR:=/etc/nginx/paperless-insights}"
: "${TEMPLATE:=/etc/nginx/paperless-insights.template}"

fail() { echo "paperless-insights: $1" >&2; exit 1; }

# Everything below ends up in nginx config, so accept only plain URLs.
clean_url() {
  url=${2%/}
  case "$url" in http://*|https://*) ;; *) url="https://$url" ;; esac
  printf '%s\n' "$url" | grep -Eqx 'https?://([A-Za-z0-9._-]+|\[[0-9A-Fa-f:]+\])(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?' \
    || fail "$1 is not a valid URL: $2"
  printf '%s' "$url"
}

mkdir -p "$PROXY_DIR"
rm -f "$PROXY_DIR/proxy.conf"

if [ -z "$PAPERLESS_URL" ]; then
  echo 'window.__PAPERLESS_INSIGHTS_CONFIG__ = {}' > "$HTML_DIR/config.js"
  exit 0
fi

upstream=$(clean_url PAPERLESS_URL "$PAPERLESS_URL")
public=$(clean_url PAPERLESS_PUBLIC_URL "${PAPERLESS_PUBLIC_URL:-$upstream}")

authority=${upstream#*://}; authority=${authority%%/*}
upstream_host=$(printf '%s' "$authority" | sed 's/:[0-9]*$//')
public_host=${public#*://}; public_host=${public_host%%/*}

# nginx's resolver ignores /etc/hosts, where docker's extra_hosts end up.
hosts_ip=$(awk -v h="$upstream_host" '!/^#/ { for (i = 2; i <= NF; i++) if ($i == h) { print $1; exit } }' /etc/hosts)
if [ -n "$hosts_ip" ]; then
  case "$hosts_ip" in *:*) hosts_ip="[$hosts_ip]" ;; esac
  upstream=$(printf '%s' "$upstream" | sed "s|://$upstream_host|://$hosts_ip|")
fi
resolvers=$(awk '$1 == "nameserver" { sub(/%.*/, "", $2); print ($2 ~ /:/ ? "[" $2 "]" : $2) }' /etc/resolv.conf | tr '\n' ' ')

auth='Token $session_token'
server_token=false
if [ -n "$PAPERLESS_API_TOKEN" ]; then
  printf '%s\n' "$PAPERLESS_API_TOKEN" | grep -Eqx '[A-Za-z0-9]+' || fail 'PAPERLESS_API_TOKEN contains unexpected characters'
  auth="Token $PAPERLESS_API_TOKEN"
  server_token=true
fi
[ "$PAPERLESS_TLS_VERIFY" = false ] && verify=off || verify=on

(umask 077; sed \
  -e "s|@RESOLVERS@|${resolvers:-127.0.0.11}|" \
  -e "s|@UPSTREAM@|$upstream|" \
  -e "s|@UPSTREAM_HOST@|$upstream_host|" \
  -e "s|@PUBLIC_HOST@|$public_host|" \
  -e "s|@PUBLIC_SCHEME@|${public%%://*}|" \
  -e "s|@AUTH@|$auth|" \
  -e "s|@TLS_VERIFY@|$verify|" \
  "$TEMPLATE" > "$PROXY_DIR/proxy.conf")

cat > "$HTML_DIR/config.js" <<JS
window.__PAPERLESS_INSIGHTS_CONFIG__ = {
  proxied: true,
  serverToken: $server_token,
  publicUrl: "$public",
}
JS
echo "paperless-insights: passing API requests to $upstream"
