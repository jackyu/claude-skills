#!/usr/bin/env bash
# run-batch.sh — 依序跑一批 drive／jest 指令，遇到失敗就停，只印精簡摘要
# Usage: run-batch.sh <cmds.tsv> <log 目錄> [--from <序號>] [--budget <秒>]
#   cmds.tsv：每行「名稱<TAB>指令」，指令用 bash -c 在目前目錄跑（drive 要在 <wt> 跑，先 cd 再呼叫本腳本）
#   --from：從第幾條開始（1 起算），接續上一次沒跑完的
#   --budget：累計超過幾秒就不再開新的一條（預設 480，留給前景 Bash 600 秒上限的餘裕）
#
# 規則：
#   - 一條失敗、而且 log 看起來是逾時（Timeout／timeout／exceeded）→ 只重跑這一條一次；重跑過就標「重跑過」繼續
#   - 其他失敗、或重跑仍失敗 → 立刻停，後面的不跑
#   - 每條的完整輸出在 <log 目錄>/<序號>-<名稱>.log，摘要只印每條一行
#   - 同一個 <log 目錄> 同時只能有一批在跑：開跑前在 <log 目錄>/.run-batch.lock 記下自己的 pid，結束時刪掉
# exit：0 全部跑完而且都過｜1 有失敗（已停）｜2 參數錯｜3 預算用完、還有沒跑的（照最後一行的 --from 接續）｜4 別的批次正在用這個 <log 目錄>
set -uo pipefail

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <cmds.tsv> <log 目錄> [--from <序號>] [--budget <秒>]" >&2
  exit 2
fi
CMDS="$1"; LOGDIR="$2"; shift 2
FROM=1; BUDGET=480
while [[ $# -gt 0 ]]; do
  case "$1" in
    --from)   FROM="$2"; shift 2 ;;
    --budget) BUDGET="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
[[ -f "$CMDS" ]] || { echo "找不到 $CMDS" >&2; exit 2; }
mkdir -p "$LOGDIR"

LOCK="$LOGDIR/.run-batch.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  holder="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [[ -n "$holder" ]] && kill -0 "$holder" 2>/dev/null; then
    echo "拒絕：pid ${holder} 正在用 ${LOGDIR} 跑另一批（$(ps -o command= -p "$holder" | cut -c1-100)）。等它跑完，或先問使用者" >&2
    exit 4
  fi
  echo "接手：${LOCK} 是已結束的 pid ${holder:-（沒記錄）}留下的"
  rm -rf "$LOCK"
  mkdir "$LOCK" || { echo "拿不到 ${LOCK}" >&2; exit 4; }
fi
echo "$$" >"$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

TIMEOUT_RE='Timeout|timeout|exceeded'
start=$(date +%s)
total=$(grep -c $'\t' "$CMDS" || true)
passed=0; n=0
echo "load: $(uptime | sed 's/.*load averages*: //')"

run_one() {
  local log="$1" cmd="$2" t0 rc
  t0=$(date +%s)
  bash -c "$cmd" < /dev/null > "${log}" 2>&1
  rc=$?
  echo "$rc $(( $(date +%s) - t0 ))"
}

last_error() {
  grep -E 'FAIL|Error|error|expected|Timeout|timeout' "$1" | tail -n1 | cut -c1-160
}

while IFS=$'\t' read -r name cmd; do
  [[ -z "${name}${cmd}" ]] && continue
  n=$((n + 1))
  (( n < FROM )) && continue
  if (( $(date +%s) - start > BUDGET )); then
    echo "預算 ${BUDGET}s 用完：還有 $((total - n + 1)) 條沒跑，接續用 --from ${n}"
    echo "結果：未跑完｜通過 ${passed}｜未跑 $((total - n + 1))"
    exit 3
  fi
  log="$LOGDIR/$(printf '%02d' "${n}")-${name//\//_}.log"
  read -r rc secs < <(run_one "${log}" "$cmd")
  if [[ "$rc" == "0" ]]; then
    passed=$((passed + 1)); echo "PASS  ${n} ${name} ${secs}s"; continue
  fi
  if grep -qE "$TIMEOUT_RE" "${log}"; then
    mv "${log}" "${log%.log}.first.log"
    read -r rc2 secs2 < <(run_one "${log}" "$cmd")
    if [[ "$rc2" == "0" ]]; then
      passed=$((passed + 1)); echo "PASS  ${n} ${name} ${secs2}s（首跑逾時 ${secs}s、重跑過）"; continue
    fi
    echo "FAIL  ${n} ${name} ${secs2}s（首跑逾時、重跑仍失敗）｜$(last_error "${log}")"
  else
    echo "FAIL  ${n} ${name} ${secs}s｜$(last_error "${log}")"
  fi
  echo "log: ${log}"
  echo "結果：未過｜通過 ${passed}｜失敗 1（${name}）｜未跑 $((total - n))（失敗即停）"
  exit 1
done < "$CMDS"

echo "結果：通過｜通過 ${passed}／$((total - FROM + 1))｜共 $(( $(date +%s) - start ))s"
exit 0
