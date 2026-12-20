#!/usr/bin/env bash
# =====================================================================
# Supabase のプロジェクトが一時停止していないかを確かめる
#
# 使い方：scripts/check-supabase-status.sh https://<ref>.supabase.co
#
# APIキーを付けずに /rest/v1/ を呼ぶ。
#   - 動いていれば、APIの入り口が「APIキーが無い」として 401 を返す（データベースまでは届かない）
#   - 一時停止中や障害のときは、それ以外の応答になるか、つながらない
# 401（と念のため 200）以外が続けて返ったら、終了コード 1 で終わる（GitHub Actions を失敗させ、メールで知らせる）。
#
# このスクリプトは一時停止を「避ける」ためのものではない。
# キーを付けないのでデータベースにはアクセスせず、知らせるだけ（docs/運用保守.md 11章）。
# 秘密の値は使わない。
# =====================================================================
set -euo pipefail

url="${1:?SupabaseのURLを指定してください（例：https://xxxxxxxx.supabase.co）}"
url="${url%/}"
attempts="${CHECK_ATTEMPTS:-3}"
wait_seconds="${CHECK_WAIT_SECONDS:-60}"
body_file="$(mktemp)"
trap 'rm -f "$body_file"' EXIT

for i in $(seq 1 "$attempts"); do
  code="$(curl -sS -o "$body_file" -w '%{http_code}' --max-time 30 "$url/rest/v1/" 2>/dev/null)" || code="000"
  case "$code" in
    401|200)
      echo "動いています（HTTP $code）"
      exit 0
      ;;
  esac
  echo "想定外の応答（HTTP $code、$i/$attempts 回目）"
  head -c 500 "$body_file" 2>/dev/null || true
  echo
  if [ "$i" -lt "$attempts" ]; then
    sleep "$wait_seconds"
  fi
done

echo "::error::Supabase が一時停止しているか、つながりません（最後の応答：HTTP $code）。ダッシュボードで状態を確かめ、一時停止なら「Restore project」で再開してください（docs/運用保守.md「Supabaseの一時停止と再開」）。"
exit 1
