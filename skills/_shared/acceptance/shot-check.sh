#!/usr/bin/env bash
# shot-check.sh — 截圖拍在舊 SHA 時，判斷能不能沿用到現在的 HEAD
#
# 用法（在功能分支的 worktree 跑）：
#   shot-check.sh <拍攝於的 SHA> <現在的 base，例 origin/main 或 MR 的 diff_refs.base_sha> [head，預設 HEAD] [--page <頁面檔>]...
#
# 分兩問印出來：
#   1. 分支自己改的檔：拍攝時與現在，分支自己的 +/- 行是否相同（same／CHANGED）
#      只比 +/- 行，rebase 帶進來的周圍 context 行不算差異
#   2. 截圖後才變、但分支沒改的檔：base 推進帶進來的，要人判斷在不在截圖頁的渲染路徑上
#      設 SHOT_APP=<app>（acceptance meta 的 app）時，只列 apps/<app>/、packages/ 和根目錄的非 .md 檔，
#      其他 app、docs/、.claude/ 與 .md 只印件數
#      加 --page <repo 相對路徑，例 'apps/admin/src/app/(authenticated)/…/page.tsx'>（可重複）時，
#      src／test 裡這幾頁沒有載入的程式檔不列，只印件數。設定、樣式、API route、已刪的檔看不出關聯，照列。
#      算不準時（import 解析不到、head 不是目前 checkout、有未提交改動）不篩，並印原因
# exit：0＝第 1 問全 same；1＝有 CHANGED，要重拍；2＝參數或 git 錯誤
set -uo pipefail

pages=()
args=()
while [ $# -gt 0 ]; do
  if [ "$1" = --page ]; then
    [ $# -ge 2 ] || { echo "--page 缺值" >&2; exit 2; }
    pages+=("$2")
    shift 2
  else
    args+=("$1")
    shift
  fi
done
set -- ${args[@]+"${args[@]}"}
if [ $# -lt 2 ] || [ $# -gt 3 ]; then
  echo "用法：shot-check.sh <拍攝於的 SHA> <現在的 base> [head] [--page <頁面檔>]..." >&2
  exit 2
fi
shot="$1"
nb="$2"
head=$(git rev-parse --verify -q "${3:-HEAD}^{commit}") || { echo "找不到 head：${3:-HEAD}" >&2; exit 2; }
git rev-parse --verify -q "$shot^{commit}" >/dev/null || { echo "找不到 commit：$shot" >&2; exit 2; }
git rev-parse --verify -q "$nb^{commit}" >/dev/null || { echo "找不到 base：$nb" >&2; exit 2; }
for p in ${pages[@]+"${pages[@]}"}; do
  case "$p" in apps/*/src/*) ;; *) echo "--page 要寫 apps/<app>/src/ 開頭的 repo 相對路徑：$p" >&2; exit 2 ;; esac
  git cat-file -e "$head:$p" 2>/dev/null || { echo "找不到頁面：$p" >&2; exit 2; }
done
ob=$(git merge-base "$shot" "$nb") || { echo "算不出 $shot 跟 $nb 的分岔點" >&2; exit 2; }

own_lines() { git diff "$1" "$2" -- "$3" | grep -E '^[+-]' | grep -vE '^(\+\+\+|---) '; }

echo "拍攝於 $(git rev-parse --short "$shot")｜HEAD $(git rev-parse --short "$head")｜拍攝時 base $(git rev-parse --short "$ob")｜現在 base $(git rev-parse --short "$nb")"
branch_files=$( { git diff --name-only "$ob" "$shot"; git diff --name-only "$nb...$head"; } | sort -u)

changed=0
echo "--- 1. 分支自己改的檔"
while IFS= read -r f; do
  [ -n "$f" ] || continue
  if diff -q <(own_lines "$ob" "$shot" "$f") <(own_lines "$nb" "$head" "$f") >/dev/null; then
    echo "same    $f"
  else
    echo "CHANGED $f"
    changed=1
  fi
done <<< "$branch_files"

echo "--- 2. 截圖後才變、但分支沒改的檔"
drift=$(comm -23 <(git diff --name-only "$shot" "$head" | sort) <(printf '%s\n' "$branch_files"))

# 這幾頁沒載入的程式檔，一行一個；算不準就印原因到 stderr、回傳非 0
not_loaded() {
  local top loaded f
  top=$(git rev-parse --show-toplevel)
  [ "$head" = "$(git rev-parse HEAD)" ] || { echo "head 不是目前 checkout 的 commit" >&2; return 1; }
  [ -z "$(git -C "$top" status --porcelain -- apps packages)" ] || { echo "apps 或 packages 有未提交改動" >&2; return 1; }
  loaded=$(node "$(dirname "${BASH_SOURCE[0]}")/page-imports.cjs" "$top" "${pages[@]}") || return 1
  while IFS= read -r f; do
    [[ "$f" =~ ^(apps|packages)/[^/]+/(src|test)/.*\.[cm]?[jt]sx?$ ]] || continue
    [[ "$f" =~ /src/app/(.*/)?route\.[jt]s$ ]] && continue
    [ -e "$top/$f" ] || continue
    grep -qxF -- "$f" <<< "$loaded" || printf '%s\n' "$f"
  done <<< "$drift"
}
if [ ${#pages[@]} -gt 0 ] && [ -n "$drift" ]; then
  reason_file=$(mktemp)
  if skipped=$(not_loaded 2> "$reason_file"); then
    if [ -n "$skipped" ]; then
      echo "--page 篩掉 $(grep -c . <<< "$skipped") 個這幾頁沒有載入的檔"
      drift=$(grep -vxF -f <(printf '%s\n' "$skipped") <<< "$drift")
    fi
  else
    echo "--page 沒有篩選，下面列全部：$(tail -1 "$reason_file")"
  fi
  rm -f "$reason_file"
fi
if [ -z "$drift" ]; then
  echo "（沒有）"
elif [ -z "${SHOT_APP:-}" ]; then
  printf '%s\n' "$drift"
else
  in_scope() { grep -E "^(apps/${SHOT_APP}/|packages/|[^/]+$)" | grep -vE '\.md"?$'; }
  shown=$(printf '%s\n' "$drift" | in_scope)
  total=$(printf '%s\n' "$drift" | grep -c .)
  shown_n=$(printf '%s\n' "$shown" | grep -c .)
  if [ -n "$shown" ]; then printf '%s\n' "$shown"; else echo "（apps/${SHOT_APP}、packages、根目錄設定都沒有）"; fi
  [ "$total" -gt "$shown_n" ] && echo "另有 $((total - shown_n)) 個檔在其他 app、docs、.claude 或是 .md，沒列出"
fi

exit "$changed"
