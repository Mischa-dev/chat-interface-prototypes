#!/usr/bin/env bash
# Local Postgres for development: a private cluster in .pgdata on port 5433 (no system service needed).
# Usage: scripts/dev-db.sh start|stop|status|reset
set -euo pipefail
cd "$(dirname "$0")/.."
DATA=.pgdata
PORT=${NOOK_DB_PORT:-5433}
case "${1:-start}" in
  start)
    if [ ! -d "$DATA" ]; then
      initdb -D "$DATA" -U nook --auth=trust >/dev/null
      echo "unix_socket_directories = '$(pwd)/$DATA'" >> "$DATA/postgresql.conf"
      echo "listen_addresses = '127.0.0.1'" >> "$DATA/postgresql.conf"
    fi
    pg_ctl -D "$DATA" -o "-p $PORT" -l "$DATA/server.log" status >/dev/null 2>&1 || pg_ctl -D "$DATA" -o "-p $PORT" -l "$DATA/server.log" -w start >/dev/null
    psql -h 127.0.0.1 -p "$PORT" -U nook -d postgres -tAc "select 1 from pg_database where datname='nook'" | grep -q 1 || createdb -h 127.0.0.1 -p "$PORT" -U nook nook
    echo "postgres://nook@127.0.0.1:$PORT/nook"
    ;;
  stop) pg_ctl -D "$DATA" stop ;;
  status) pg_ctl -D "$DATA" status ;;
  reset) pg_ctl -D "$DATA" stop 2>/dev/null || true; rm -rf "$DATA"; "$0" start ;;
esac
