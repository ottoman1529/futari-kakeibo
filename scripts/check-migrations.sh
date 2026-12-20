#!/usr/bin/env bash
# 適用済みのマイグレーションが変更・削除・改名されていないかを確かめる。
# main にあるファイルは本番に適用済みで、Supabase の GitHub 連携は新しいファイルしか流さない。
# 編集しても本番には反映されず、ローカル・CI と本番がずれるため、変更は新しいファイルで足す。
#   使い方：scripts/check-migrations.sh [比べる相手。既定は origin/main]
set -euo pipefail
cd "$(dirname "$0")/.."
base="${1:-origin/main}"
if ! git rev-parse --verify --quiet "$base" >/dev/null; then
  echo "比べる相手（$base）が見つからないので、確認を飛ばします"
  exit 0
fi
changed="$(git diff --name-status --diff-filter=MDRT "$(git merge-base "$base" HEAD)" -- supabase/migrations/)"
if [ -n "$changed" ]; then
  echo "適用済みのマイグレーションが変わっています（$base と比べて）：" >&2
  echo "$changed" >&2
  echo "適用済みのファイルは編集せず、新しいタイムスタンプのファイルを足してください。" >&2
  exit 1
fi
echo "適用済みのマイグレーションは変わっていません"
