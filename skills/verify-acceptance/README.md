# verify-acceptance

> 照驗收清單逐條驗收，把結果和證據寫回清單

## Purpose

驗收階段的入口。讀 `/to-acceptance` 產生的 `.claude/specs/acceptance-<key>.md`，依每條的證據類型截圖（用 verify-admin／verify-client 驅動）、跑測試或跑指令，把 `通過`／`未過`／`受阻` 和證據路徑寫回清單。會改變的行為另在 origin/main 的 baseline worktree（`.claude/worktrees/verify-baseline`）拍 Before、驗測試紅轉綠（改動前也會過的測試判成空包彈）。最後把標了回歸的條目寫進 verify-admin／verify-client，並對 After 跑全部 journey 當整體回歸。mission-band 讀清單顯示進度，fe-mr-generator 照 AC 編號填 MR 的 Evidence。

格式規格在 `skills/_shared/acceptance/format.md`。

## When to Use

- 使用者打 `/verify-acceptance`
- 修完未過的條目後重跑（預設只跑沒過的）
- target 改了同一批檔時會先停下來，請你同步完再驗；確定要先驗就加 `--rebase-ok`
- rebase 或 merge 之後條目不用重驗、只要重記整體回歸的 SHA：`/verify-acceptance <key> --regression-only`（要先 commit，而且條目都已經過、回歸都已入庫，否則會停下來請你用預設模式跑）

會起 dev server、寫清單，所以設成 `disable-model-invocation: true`，只能手打。

## Contents

| File | Description |
|------|-------------|
| `SKILL.md` | 流程：準備、起 After／Before 的 app、逐條跑、寫回、回歸入庫、整體回歸、回報 |

## Language

zh-TW

---

*Part of [claude-skills](../../README.md)*
