#!/usr/bin/env bash
# 型別檢查 + 單元測試，兩個都跑完才回報；任一個失敗整支 exit 1。
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

npx -y -p typescript tsc -p "$dir"
tsc_code=$?

claude plugin test "$dir"
test_code=$?

echo "tsc=$tsc_code test=$test_code"
if [ "$tsc_code" -ne 0 ] || [ "$test_code" -ne 0 ]; then
  exit 1
fi
