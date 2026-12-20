#!/usr/bin/env bash
# =====================================================================
# Dockerが使えない環境で、行レベルセキュリティのテストを素のPostgreSQLに対して流す。
#   必要なもの：PostgreSQL（15以上）、pgTAP 拡張、pg_prove
#   使い方：PGUSER=postgres ./scripts/test-db-plain-postgres.sh
#   テスト用のデータベース kakeibo_test を作り直してから実行する（ほかのDBには触れない）。
# Dockerが使える場合は、代わりに `npx supabase start` → `npx supabase test db` を使う。
# =====================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

DB="${TEST_DB:-kakeibo_test}"

psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists ${DB}" -c "create database ${DB}"
psql -v ON_ERROR_STOP=1 -q -d "${DB}" -c "alter database ${DB} set search_path = public, extensions"
psql -v ON_ERROR_STOP=1 -q -d "${DB}" -f scripts/supabase_shim.sql
for f in supabase/migrations/*.sql; do
  echo "マイグレーション: $f"
  psql -v ON_ERROR_STOP=1 -q -d "${DB}" -f "$f"
done
pg_prove -d "${DB}" supabase/tests/*.test.sql
