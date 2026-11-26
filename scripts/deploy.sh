#!/usr/bin/env bash
# Deploy de MyPetLive al VPS Valeris (mypetlive.es).
#
# Uso: ./scripts/deploy.sh [api|web|all]
#
#   api  — rsync de src/ a /opt/mypetlive + rebuild y recreate del contenedor API
#   web  — build de CRA (exige frontend/.env.production) + rsync al docroot de Plesk + chown
#   all  — ambos
#
# Requiere el alias SSH "valeris-vps" (~/.ssh/config) con acceso root por clave.
set -euo pipefail

HOST="valeris-vps"
REMOTE_APP="/opt/mypetlive"
DOCROOT="/var/www/vhosts/mypetlive.es/httpdocs"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODE="${1:-all}"

deploy_api() {
  # Mismo motivo que en deploy_web: aquí `set -e` no protege, así que cada paso corta.
  echo "==> Backend: rsync src/ → $HOST:$REMOTE_APP/src/"
  rsync -az --delete "$ROOT/src/" "$HOST:$REMOTE_APP/src/" || exit 1
  echo "==> Backend: rsync legal/ → $HOST:$REMOTE_APP/legal/"
  rsync -az --delete "$ROOT/legal/" "$HOST:$REMOTE_APP/legal/" || exit 1
  # Dockerfile.api hace `npm ci` con el package.json del VPS: sin esto una
  # dependencia nueva (sharp, oct 2026) no entra en la imagen y la API no arranca.
  echo "==> Backend: rsync package.json + package-lock.json"
  rsync -az "$ROOT/package.json" "$ROOT/package-lock.json" "$HOST:$REMOTE_APP/" || exit 1
  # El Dockerfile también: si cambia (p. ej. para copiar src/data, nov 2026) y no
  # se sube, la imagen se construye con el viejo.
  echo "==> Backend: rsync Dockerfile.api"
  rsync -az "$ROOT/Dockerfile.api" "$HOST:$REMOTE_APP/" || exit 1
  echo "==> Backend: rebuild + recreate del contenedor api"
  ssh "$HOST" "cd $REMOTE_APP && docker compose -f docker-compose.deploy.yml build api && docker compose -f docker-compose.deploy.yml up -d --force-recreate api" || exit 1
  echo "==> Backend: health check"
  sleep 5
  # /health/ready devuelve 503 si la API arrancó pero no conecta a Mongo
  ssh "$HOST" "curl -sf -o /dev/null -w 'health interno: %{http_code}\n' http://127.0.0.1:3000/health/ready"
}

deploy_web() {
  # Sin .env.production, CRA hereda REACT_APP_API_URL=http://localhost:3000 del .env
  # de desarrollo y el bundle queda roto en producción (bug "Network Error" de jun-2026).
  if [[ ! -f "$ROOT/frontend/.env.production" ]]; then
    echo "ERROR: falta frontend/.env.production (debe fijar REACT_APP_API_URL= vacío)." >&2
    exit 1
  fi
  echo "==> Frontend: npm run build"
  # `|| exit 1` explícito: deploy_web se llama dentro de `&&` y ahí bash ignora
  # `set -e`. El 29 sep 2026 un build fallido siguió adelante, el rsync --delete
  # subió un build/ sin index.html y la web dio 500 unos minutos.
  (cd "$ROOT/frontend" && npm run build) || { echo "ERROR: el build del frontend ha fallado; no se sube nada." >&2; exit 1; }
  if [[ ! -f "$ROOT/frontend/build/index.html" ]] || ! ls "$ROOT"/frontend/build/static/js/main.*.js >/dev/null 2>&1; then
    echo "ERROR: build/ incompleto (sin index.html o sin main.*.js); no se sube nada." >&2
    exit 1
  fi
  echo "==> Frontend: rsync build/ → $HOST:$DOCROOT/"
  # El APK de Android (android/MyPetLive.apk) vive solo en el servidor: sin el
  # --exclude, el --delete lo borraba (pasó el 26 nov 2026; se restauró de la copia).
  rsync -az --delete --exclude '/android/' "$ROOT/frontend/build/" "$HOST:$DOCROOT/"
  ssh "$HOST" "chown -R mypetlive:psaserv $DOCROOT"
}

smoke() {
  echo "==> Smoke en vivo"
  curl -sf -o /dev/null -w "web:    %{http_code}\n" https://mypetlive.es/
  curl -sf -o /dev/null -w "health: %{http_code}\n" https://mypetlive.es/health
  curl -sf -o /dev/null -w "api:    %{http_code}\n" "https://mypetlive.es/api/animals?limit=1"
}

case "$MODE" in
  api) deploy_api && smoke ;;
  web) deploy_web && smoke ;;
  all) deploy_api && deploy_web && smoke ;;
  *) echo "Uso: $0 [api|web|all]" >&2; exit 1 ;;
esac
echo "==> Deploy '$MODE' completado."
