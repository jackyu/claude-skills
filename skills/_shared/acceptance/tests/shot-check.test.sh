#!/usr/bin/env bash
# shot-check.sh 的測試。用法：bash tests/shot-check.test.sh
# TS_DIR：裝好的 typescript 套件目錄，預設拿 rsc-frontend 主 checkout 的
set -uo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
SCRIPT="${SHOT_CHECK_SCRIPT:-$here/shot-check.sh}"
TS_DIR="${TS_DIR:-$HOME/Projects/rsc-frontend/apps/admin/node_modules/typescript}"
[ -d "$TS_DIR" ] || { echo "找不到 typescript：${TS_DIR}，用 TS_DIR 指定" >&2; exit 2; }
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
pass=0
fail=0
ok() { pass=$((pass + 1)); echo "ok: $1"; }
bad() { fail=$((fail + 1)); echo "FAIL: ${1}（輸出：${2}）"; }
has() { case "$2" in *"$3"*) ok "$1" ;; *) bad "$1" "$2" ;; esac; }
hasnt() { case "$2" in *"$3"*) bad "$1" "$2" ;; *) ok "$1" ;; esac; }
eq() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "$2"; }

r="$root/repo"
app="$r/apps/admin"
page='apps/admin/src/app/(auth)/list/[id]/page.tsx'
mkdir -p "$app/src/app/(auth)/list/[id]" "$app/src/app/other" "$app/src/app/api/x" "$app/src/lib" "$app/test" \
  "$app/node_modules/@rsc" "$r/packages/ui/src" "$r/packages/utils/src" "$r/apps/client/src"
ln -s "$TS_DIR" "$app/node_modules/typescript"
ln -s "$r/packages/ui" "$app/node_modules/@rsc/ui"
g() { git -C "$r" -c user.name=t -c user.email=t@t.invalid "$@"; }
g init -q -b main
cat > "$app/tsconfig.json" <<'J'
{"compilerOptions":{"module":"esnext","moduleResolution":"bundler","jsx":"react-jsx","paths":{"@/*":["./src/*"]}}}
J
echo '{"name":"admin"}' > "$app/package.json"
echo '{"name":"@rsc/ui","exports":{".":"./src/index.ts"}}' > "$r/packages/ui/package.json"
echo node_modules > "$r/.gitignore"
echo "export * from './button';" > "$r/packages/ui/src/index.ts"
echo "import { used } from '@/lib/used'; import { B } from '@rsc/ui'; import './a.css'; import type { T } from '../../../../lib/types'; const L = import('@/lib/lazy');" > "$r/$page"
echo "import { P } from './providers';" > "$app/src/app/layout.tsx"
drifted=(
  apps/admin/src/lib/used.ts apps/admin/src/lib/deep.ts apps/admin/src/lib/types.ts apps/admin/src/lib/lazy.ts
  apps/admin/src/app/providers.tsx apps/admin/src/lib/unused.ts apps/admin/src/app/other/page.tsx
  apps/admin/test/used.test.ts packages/ui/src/button.tsx packages/utils/src/date.ts
  apps/admin/tailwind.config.ts apps/admin/src/globals.css apps/admin/src/app/api/x/route.ts
  apps/admin/src/lib/gone.ts apps/client/src/c.ts pnpm-lock.yaml
)
for f in "${drifted[@]}"; do echo "export const v = 1;" > "$r/$f"; done
echo "export { v as used } from './deep';" > "$r/apps/admin/src/lib/used.ts"
g add -A && g commit -q -m base
g checkout -q -b feat
echo "export const own = 1;" > "$app/src/lib/own.ts"
g add -A && g commit -q -m feat
shot="$(g rev-parse HEAD)"
g checkout -q main
for f in "${drifted[@]}"; do echo "// main" >> "$r/$f"; done
rm "$app/src/lib/gone.ts"
g add -A && g commit -q -m drift
g checkout -q feat
g merge -q --no-edit main

run() { (cd "$r" && SHOT_APP=admin bash "$SCRIPT" "$@" 2>&1); }

plain="$(run "$shot" main)"
eq "不帶 --page：exit 0" "$?" 0
has "不帶 --page：沒用到的檔照列" "$plain" "apps/admin/src/lib/unused.ts"
hasnt "不帶 --page：輸出沒有篩選字樣" "$plain" "--page"

out="$(run "$shot" main --page "$page")"
eq "--page：exit code 不變" "$?" 0
for f in lib/used.ts lib/deep.ts lib/types.ts lib/lazy.ts app/providers.tsx; do
  has "這頁會載入的 $f 照列" "$out" "apps/admin/src/$f"
done
has "經 @rsc/ui 載入的元件照列" "$out" "packages/ui/src/button.tsx"
for f in apps/admin/tailwind.config.ts apps/admin/src/globals.css apps/admin/src/app/api/x/route.ts pnpm-lock.yaml apps/admin/src/lib/gone.ts; do
  has "import 看不出來的 $f 保留" "$out" "$f"
done
for f in apps/admin/src/lib/unused.ts apps/admin/src/app/other/page.tsx apps/admin/test/used.test.ts packages/utils/src/date.ts; do
  hasnt "這頁沒載入的 $f 不列" "$out" "$f"
done
has "寫出篩掉幾個" "$out" "篩掉 5 個"
has "第 1 段照舊列分支自己的檔" "$out" "same    apps/admin/src/lib/own.ts"
out="$(run --page "$page" "$shot" main HEAD)"
hasnt "--page 放前面也可以" "$out" "unused.ts"

run "$shot" main --page apps/admin/src/app/nope/page.tsx > /dev/null
eq "頁面不存在：exit 2" "$?" 2
run "$shot" main --page > /dev/null
eq "--page 缺值：exit 2" "$?" 2

out="$(run "$shot" main main --page "$page")"
has "head 不是目前 checkout：不篩並說明" "$out" "沒有篩選"
echo "// wip" >> "$app/src/lib/used.ts"
out="$(run "$shot" main --page "$page")"
has "有未提交改動：不篩並說明" "$out" "沒有篩選"
has "有未提交改動：全部照列" "$out" "apps/admin/src/lib/unused.ts"
g checkout -q -- .
echo "import x from './missing';" > "$app/src/lib/deep.ts"
g commit -q -am broken
out="$(run "$shot" main --page "$page")"
has "import 解析不到：說明是哪一個" "$out" "./missing"
has "import 解析不到：全部照列" "$out" "apps/admin/src/lib/unused.ts"

echo "== summary: $pass passed, $fail failed =="
[ "$fail" -eq 0 ]
