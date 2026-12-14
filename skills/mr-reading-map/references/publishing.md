# 發文、組串、寫描述 — 全部交給 mr-reading-map-publish.sh

Phase A（發文）／B（補「接著看」）／C（寫進描述）＋重抓核對，都在這支腳本裡跑完。skill 只要把挑好的行寫成 `data.json`，先 `--dry-run` 看一眼，再正式跑：

```bash
~/.claude/scripts/gitlab/mr-reading-map-publish.sh "<project>" <iid> <data.json 路徑> [--dry-run] [--web-url <url>]
```

- `<project>` 用字面路徑（例：`fugle/brokerage-service-development/r-securities/rsc-frontend`），不要先自己 URL encode
- `--web-url` 通常不用帶，腳本會自己讀 MR 的 `web_url`；MR 還沒有 `web_url`（少見）才需要手動帶
- 腳本內部會檢查 GitLab 寫入白名單、檢查描述有沒有 `<!-- mr:fe-mr-generator -->` 標記；沒有標記會直接中止，不發任何東西

跑完看最後一行摘要，格式固定：

```
發文 <N>/<M>｜補導引 <N>/<M>｜地圖 <已插入|已更新|寫入失敗>｜首行核對 <N>/<M>｜結尾標記 <yes|no>
```

## Exit code

| code | 意思 |
|------|------|
| 0 | 全部成功 |
| 1 | 前置條件不符（沒有 fe-mr-generator 標記、參數錯、`data.json` 是空陣列），沒有發出任何東西 |
| 3 | 發文、補導引或寫描述其中有部分失敗，摘要照印；失敗的項目在 `data.json` 裡 `note_id` 會是 `null` |

exit 3 時，若是**這一次**新發生的發文失敗（上次就失敗、這次重跑又失敗的不算新發生），skill 把這幾則彙整成一則一般留言，讓內容至少留在 MR 上：

```bash
~/.claude/scripts/gitlab/mr-note.sh "<project>" <iid> --body-file <彙整檔>
```

每行 `<file>:<line> — <body>`。這個彙整留言由 skill 自己決定要不要發，腳本不會自動發。

## 重跑是同一支腳本

data.json 裡 `note_id` 不是 `null` 的項目會跳過、不重發；`note_id` 是 `null` 的（上次失敗，或這次新增）才會發。發完不論新舊，只要 `note_id` 有值就會整串重新 PUT 一次補「接著看」，因為任何一則的 note id 換了，前後則的連結都要重算。描述裡的地圖區塊整塊替換，不會疊加。

所以重跑前 skill 只要做兩件事：

1. 把被標成過時、要重發的那幾則的 `note_id`／`discussion_id` 清成 `null`、`line`／`code`／`body` 更新成新內容（判斷規則見 `SKILL.md` 的重跑表）
2. 有人回覆過、不進串的註解留在 data 裡但 `order` 設 `null`、`note_id` 保留原值（腳本會把它們歸進「有討論的註解」，不會重發、不會進串）

剩下的（排序、編號、發文、補導引、整塊替換、重抓核對）腳本全包了。

## data 的格式

```json
[{ "order": "2", "title": "篩選條件組裝", "file": "…", "side": "new", "line": 42,
   "code": "<發文時那一行的原文，沒填腳本會自己用 base_sha/head_sha 補>", "body": "<純內容>",
   "note_id": null, "discussion_id": null }]
```

- `order`、`title` 可以是 `null`：`order` 是 `null` 且 `note_id` 也是 `null` ＝補充項（排最後發、不進串、不進地圖）；`order` 是 `null` 但 `note_id` 有值 ＝有人回覆過、不進串的舊註解（進地圖的「有討論的註解」區）
- `code` 可以先不填，腳本第一次發文時會自己從 diff 補上
- `note_id`／`discussion_id` 第一次都填 `null`；腳本發文成功會立刻寫回 `data.json`（原地覆寫），中途失敗也保留已成功那幾則的結果，可以直接重跑同一份檔案
- 重跑時沒過時那幾則的 `line` 要先更新成目前的位置，腳本不會自己對 diff 重新定位

`body` 只放純內容：不要自己加 `🤖💬`、`[2/5]`、「接著看」尾行或 `<!-- mr:self-annotation -->`，腳本發文、補導引時會組裝。

## 地圖插在哪裡（腳本內部邏輯，由上往下，先成立的採用）

| 描述裡有 | 處理 |
|---------|------|
| `<!-- mr:reading-map:start -->`…`<!-- mr:reading-map:end -->` | 整塊替換 |
| `<!-- 閱讀地圖（選用）由另外的 skill 插在這裡 -->` | 用地圖區塊取代這一行 |
| 標題含 `Summary` 的 `## ` 行 | 往下找下一個 `## ` 標題行（跳過 ``` 圍起來的程式碼區塊），插在它前面；它前面緊鄰一行 `---` 的話，插在那行 `---` 之前。Summary 是最後一段、往下找不到標題時，插在 `<!-- mr:fe-mr-generator -->` 那一行之前 |
| 標題含 `為什麼要這樣做` 的 `## ` 行（舊格式） | 插在該標題行之後 |
| 都沒有 | 插在最上面 |

地圖區塊格式：

```markdown
<!-- mr:reading-map:start -->
**閱讀地圖**

1. [清單頁怎麼接上新篩選](<web_url>#note_101)
2. [篩選條件組裝](<web_url>#note_102)
   - [快取鍵設計](<web_url>#note_103)
3. [錯誤分流](<web_url>#note_104)

**有討論的註解**

- [舊的快取說明](<web_url>#note_099)

<!-- mr:reading-map:data <base64> -->
<!-- mr:reading-map:end -->
```

- 主要點是有序清單，次要點縮排成子清單；補充項不列
- 發文失敗的項目照列，但不帶連結
- 「有討論的註解」區只在有這種註解時才出現
- 清單只有補充項、沒有導引項時，省略「閱讀地圖」標題和清單，只留 data
- `data` 一律 base64 包起來，避免內容裡的 `-->` 提早結束 HTML 註解

寫入失敗（例如角括號標籤檢查擋下）時，腳本不會重試整段流程：印出「地圖 寫入失敗」，並把整塊地圖（含 data）原樣印到 stderr，讓使用者手動貼回描述。
