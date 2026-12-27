#!/bin/sh
# Checks a running container that has PAPERLESS_API_TOKEN set: reading works,
# nothing can be written. Usage: docker/test-proxy.sh http://localhost:8080
set -eu
base=$1
failed=0
expect() { # method path allowed-status...
  method=$1; path=$2; shift 2
  got=$(curl -s -o /dev/null -w '%{http_code}' -X "$method" -H 'Content-Type: application/json' -d '{}' "$base$path")
  case " $* " in *" $got "*) ;; *) echo "FAIL $method $path: $got, expected $*"; failed=1 ;; esac
}
get() {
  got=$(curl -s -o /dev/null -w '%{http_code}' "$base$1")
  [ "$got" = "$2" ] || { echo "FAIL GET $1: $got, expected $2"; failed=1; }
}

for list in documents correspondents document_types storage_paths tags custom_fields; do
  get "/api/$list/" 200
  for method in POST PUT PATCH DELETE; do
    expect "$method" "/api/$list/" 403 405
    expect "$method" "/api/$list/1/" 404
  done
done
for file in thumb preview download; do
  get "/api/documents/1/$file/" 200
  for method in POST PUT PATCH DELETE; do
    expect "$method" "/api/documents/1/$file/" 403 405
  done
done
for path in documents/1/ documents/1/notes/ documents/1/history/ documents/1/metadata/ documents/bulk_edit/ documents/bulk_download/ documents/post_document/ users/ config/ tasks/ share_links/ saved_views/; do
  get "/api/$path" 404
  expect POST "/api/$path" 404
done
expect DELETE /api/token/ 403 405
get /insights.json "${INSIGHTS_STATUS:-404}"
if curl -s "$base/config.js" | grep -qi 'token: *"'; then echo 'FAIL config.js contains a token'; failed=1; fi

[ "$failed" = 0 ] && echo 'Reading works, writing is refused.'
exit "$failed"
