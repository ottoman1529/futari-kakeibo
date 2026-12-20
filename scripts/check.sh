#!/usr/bin/env bash
# PRの前に通っているべき確認をまとめて流す。
# Claude Code の Stop フック（.claude/hooks/on-stop.sh）と CI から呼ぶので、速く保つ。
# 行レベルセキュリティのテスト（pgTAP）は、pg_prove があるときだけ流す（無ければ CI に任せる）。
set -uo pipefail
cd "$(dirname "$0")/.."

failed=()
run() {
  local name="$1"; shift
  echo "== $name"
  if "$@"; then echo "-- $name：OK"; else echo "-- $name：失敗"; failed+=("$name"); fi
}

[ -d node_modules ] || npm ci --no-audit --no-fund

run "型チェック" npm run -s typecheck
run "単体テスト" npm test --silent
run "ビルド" env VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=check-dummy-key npx vite build --logLevel error
run "適用済みのマイグレーション" bash scripts/check-migrations.sh "${CHECK_BASE:-origin/main}"

if [ -n "${CHECK_SKIP_PGTAP:-}" ]; then
  echo "== 行レベルセキュリティ（pgTAP）：CHECK_SKIP_PGTAP が指定されたので飛ばします"
elif command -v pg_prove >/dev/null && command -v psql >/dev/null; then
  if [ "$(id -u)" = 0 ] && command -v service >/dev/null; then service postgresql start >/dev/null 2>&1 || true; fi
  if [ "$(id -u)" = 0 ]; then
    run "行レベルセキュリティ（pgTAP）" sudo -u postgres TEST_DB=kakeibo_check ./scripts/test-db-plain-postgres.sh
  else
    run "行レベルセキュリティ（pgTAP）" env TEST_DB=kakeibo_check ./scripts/test-db-plain-postgres.sh
  fi
else
  echo "== 行レベルセキュリティ（pgTAP）：pg_prove が無いので飛ばします（CI で流れます）"
fi

if [ ${#failed[@]} -gt 0 ]; then
  echo "失敗した確認：${failed[*]}"
  exit 1
fi
echo "すべての確認が通りました"
