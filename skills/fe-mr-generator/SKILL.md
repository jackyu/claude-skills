---
name: fe-mr-generator
description: 生成 Git Merge Request 的 Title 與 Description。使用時機：(1) 用戶要求產生 MR 描述, (2) 用戶要求整理 branch 變更內容, (3) 用戶提到 merge request、MR、pull request、PR 內容撰寫, (4) 用戶開發完成要推 MR, (5) 用戶提到要開 MR 或發 PR。即使用戶只是說「幫我產 MR 描述」也應觸發此 skill。
---

# MR Content Generator

GitLab 版的 Pocock `pr`：Summary 圖、Evidence、Merge Danger 照 `pr` 的規則寫，再套上這個 skill 自己的 GitLab 規則（標題、關聯、為什麼要這樣做、fe-arch 注意事項、驗證標記）。

MR 描述只放 reviewer 從 diff 讀不出來的東西：為什麼做、改動的形狀、證據、合併風險。逐項功能、解題過程不寫。

## 先分流：重產，還是只改幾句

- 新 MR，或改動的形狀、範圍變了 → 走下面的 Workflow
- 既有描述只有幾句過期（上線順序、後端狀態、已解決的風險），其他段落仍然成立 → 走「只改既有描述的幾句」，不讀 diff、不載入 pr 規則
- 只差「整體回歸」「品質關卡」兩行 → 用 `~/.claude/scripts/gitlab/mr-evidence-sync.sh`

### 只改既有描述的幾句

1. 抓目前的描述存成備份：`glab api "projects/<編碼路徑>/merge_requests/<iid>" | jq -r '.description' > <scratchpad>/mr-<iid>-before.md`。最後一行不是 `<!-- mr:fe-mr-generator -->` 就改走 Workflow 重產
2. 用腳本逐句替換，另存 `mr-<iid>-after.md`：每個原句先確認剛好出現一次。新句子照「語氣與表達規範」寫，每個事實都要有查得到的出處；已解決的風險改寫成「已處理」並附 MR，不直接刪掉
3. `diff` 兩份，只能差預期的那幾句；再跑 `python3 -I ~/.claude/scripts/gitlab/_html_tag_guard.py <after 檔>`，沒有輸出才算過
4. 把 diff 給使用者看；使用者同意改這幾句後，用 `~/.claude/scripts/gitlab/mr-update.sh "<專案字面路徑>" <iid> --description "$(cat <after 檔>)"` 寫回，不帶 title、label、draft
5. 重抓描述跟 after 檔比對，內容相同才算完成

## Workflow

### Step 1: 收集 Context

對話中已提供的跳過：

1. **關聯 Issue**：這個 MR 對應哪張 Issue？
2. **Subtask 對應**：對應 Issue 中的哪個 Subtask？（選填）
3. **PM Issue**：上游的 PM Issue 編號（選填）
4. **驗收素材**：
   - **驗收清單**：主 checkout 的 `.claude/specs/acceptance-<key>.md`（主 checkout＝`dirname "$(git rev-parse --path-format=absolute --git-common-dir)"`，key 通常是 issue 號；格式見 `~/.claude/skills/_shared/acceptance/format.md`）。有清單就以它為 Evidence 的唯一依據
   - 沒有清單時：對話裡的截圖、測試由紅轉綠的紀錄
   - blast-radius 的結論
   - 有就拿來用，沒有不用另外補做
5. **規格檔對 MR 描述的要求**：`~/.claude/scripts/find-spec.sh <主 checkout 路徑> <issue>` 找規格檔（依序找 `.claude/specs/spec-<issue>-*.md`、`archive/` 下同名規格）；exit 0 取 stdout 那一行，exit 3 好幾份就問清楚要用哪一份，exit 1 當沒有規格檔。找到的話 `grep -nE 'MR 描述|MR description' <規格檔>`，命中的每一句都是描述必須寫進去的內容

### Step 2: 確認分支資訊

```bash
git branch --show-current
git log --oneline origin/<target>..HEAD   # target 預設 main，使用者指定則以其為準
```

沒有差異就告知使用者後結束。

### Step 3: 蒐集變更資訊

```bash
git log --format="%h %s%n%b" origin/<target>..HEAD
git diff --stat origin/<target>...HEAD
git diff origin/<target>...HEAD
```

### Step 4: 載入 Pocock 的 pr 規則

用 Skill 工具載入 `mattpocock-skills:pr`，Summary、Evidence、Merge Danger 三段照它的規則寫。Skill 工具載不到時，改用 Read 讀 plugin cache 裡 `mattpocock-skills/<版本>/skills/engineering/pr/SKILL.md`（取最新版本號）。

pr 的段落順序是 Summary → Evidence → Merge Danger；這個 skill 刻意把 Evidence 移到最後，順序以 Step 6 為準。

### Step 5: 產生 MR Title

依照 `references/mr-title-rules.md`。格式 `[#id][前後台] 中文說明`；issue 標題是英文 conventional commit 格式時，改寫成中文說明。

### Step 6: 產生 MR Description

依照 `references/mr-description-template.md`，五段依序是：

1. **關聯**：決定 `Closes` 還是 `Related to`，判準見模板「段落規則」的關聯那列：有驗收清單時先讀清單，AC 全部 `通過` 才寫 `Closes`。後端票、追蹤票這類其他關聯可以另列一行
2. **為什麼要這樣做**：2–3 句背景與動機
3. **Summary**：照 pr 的規則挑最小的圖
4. **Merge Danger**：Door（one-way／two-way）與 Blast Radius
5. **Evidence**：Before／After，放最後、不收合

段落標題保留這五個詞（`Summary`、`Merge Danger`、`Evidence` 用英文），mission-band 用它們檢查 MR 格式。

**素材規則**

- **規格點名要寫的內容**：Step 1 第 5 項命中的每一句，都要在描述裡找得到對應文字，放進最貼近的段落（通常是「為什麼要這樣做」或 Summary）。輸出時另外列「規格要求對照」：每句規格原文對到描述的哪一句；對不上的寫「缺」並說明原因
- **Merge Danger**：有 blast-radius 的結論就直接引用、註明出處，不重新推論。沒有就從 diff 推，句首標「推測：」
- **Evidence**：只列實際存在的證據，不准編造或補寫成已驗證
  - **截圖一律用表格呈現**：有清單時欄位是 AC、Before、After、測試；沒清單時是項目、Before、After。同一條有好幾個寬度就每個寬度一列，在第一欄標寬度；沒有的格子寫 `—`。格式見模板
  - **有驗收清單**：每個沒刪除的 AC 至少一列，第一欄用 AC 編號開頭（mission-band 會檢查每個編號都有出現）。照該條的 `結果` 填：
    - `通過`：寫 AC 標題，接 Before／After 截圖（`改動前` 是 `無（新功能）`，或 `同預期`、`不拍 Before` 開頭的只有 After）和測試名稱加 `（紅→綠）` 或 `（通過）`；這條的 `驗不了時` 是 `只驗前端` 時，在後面補一句只驗了前端那一半、後端行為不在這次驗證範圍
    - `受阻` 且這條的 `驗不了時` 是 `可後補｜<X>`：寫 `AC-n 後補（不擋合併）：<X>`（取「驗不了時」欄裡等什麼那段，不是結果欄的受阻原因）；已經拿到的證據（例：After 截圖、紅→綠的測試）照樣列在下面。「後補」跟「待補」不一樣：待補會擋合併，後補不擋
    - `未過`、`待驗`、`待重驗`，或 `受阻` 且 `驗不了時` 是 `必須驗過`／缺漏：寫 `AC-n 待補：<原因>`，不要寫成通過。原因改寫成白話的功能描述（不貼函式名、路徑、指令）；已經拿到的證據照樣列在下面
    - 結果裡的 `拍攝於 <SHA>` 那段不放進表格格子。SHA 跟 HEAD 不同時，/push 會傳來沿用理由：在表格下面寫一行「AC-n 的截圖拍在 <SHA 前 9 碼>，<沿用理由>」。沒傳理由就寫成 `AC-n 待補：截圖拍在舊版本，沒確認能不能沿用`
    - 品質關卡（lint、type-check、test、build）不是 AC：/push 傳了 `summary.txt` 就在 Evidence 最後加一行「品質關卡：…」；整體回歸是 `通過` 就再加一行「整體回歸：…」。這兩行一律照 `python3 -I ~/.claude/scripts/gitlab/_evidence_sync.py render --acceptance <清單> --summary <summary.txt>` 印出的字串逐字貼上，不自己改寫；之後 rebase 或補跑回歸只差這兩行時，`mr-evidence-sync.sh` 會用同一個格式原地換掉
    - 關卡有非 0、但重跑全綠時，在「品質關卡：」那行下面另起一段寫失敗說明（哪個檔、為什麼判成負載），這段 `mr-evidence-sync.sh` 不會動
    - /push 傳來「使用者已跳過整體回歸」（mission-band 的 `verify-acceptance/overall` 已跳過）時，寫 `整體回歸：已跳過（<SHA 前 9 碼>）：<N> 條通過、<M> 條失敗，<失敗原因一句白話>`，數字和原因照清單的整體回歸那行；清單沒有跑過的紀錄就寫 `整體回歸：已跳過，沒有跑`。「已跳過」是使用者裁定不擋合併，跟待補不同
    - 其他狀態寫 `整體回歸：待補`
    - 截圖是主 checkout 的本機檔案，MR 上要看得到得先上傳（`~/.claude/scripts/gitlab/mr-upload-evidence.sh`）。這個 skill 不上傳：每張截圖逐字寫成 `` `<證據檔路徑>`（待上傳；<說明>） ``（說明可省略，寫成 `` `<路徑>`（待上傳） ``），這是上傳腳本唯一認得的格式，寫成「待上傳：`<路徑>`」這類變體會讓腳本報錯、不上傳。提醒使用者或 /push 處理。這是下面「不寫路徑」規則的例外，上傳換成圖片後路徑就不見了
  - **沒有清單**：列對話裡實際有的證據；沒有就寫「待補：缺 <什麼>」
- **詞彙**：專案有 `GLOSSARY.md` 就用裡面的領域詞

**其他規則**

- 新增檔案的位置若不符合 `fe-arch` skill 的規範，在「為什麼要這樣做」後面加一段「注意事項」，說明偏離原因或建議搬移（只標注、不改 code）
- 檔案路徑只能出現在 Summary 的程式碼區塊裡（pr 的 component tree、file tree 本來就帶路徑）。關聯、為什麼要這樣做、Merge Danger、Evidence 的文字段落一律用功能描述，不寫路徑
- **description 最後一行固定附隱形標記** `<!-- mr:fe-mr-generator -->`。`mr-create.sh`、`mr-update.sh` 和 PreToolUse hook 都會檢查它，缺了會擋下建立 MR

### Step 7: 輸出結果

輸出前先把 description 寫成檔，跑 `python3 -I ~/.claude/scripts/gitlab/_html_tag_guard.py <檔>`。它印出的每一行是 `<行號>	<標籤>`：GitLab 會把那個角括號當 HTML 吃掉，`mr-create.sh`／`mr-update.sh` 也會擋。把印出來的每一處用反引號包起來，重跑到完全沒有輸出才算過（這支腳本 exit code 固定是 0，只看 stdout）。

把 Title 和 Description 用一個 markdown code block 包起來輸出：

````
```markdown
<title>

<description>

<!-- mr:fe-mr-generator -->
```
````

輸出後提醒使用者：

1. Evidence 有「待補」的話，合併前要補上（可以先開 draft MR）；「後補」不擋合併，列成後續待辦即可
2. 需要閱讀地圖（diff 上的 inline 導覽註解）時跑 `/mr-reading-map <MR 號>`，這個 skill 不產
3. 因為驗收清單有 AC 沒通過而把關聯寫成 `Related to` 時，列一句：「因為 AC-x 後補，用 Related to；全部驗完要手動關 issue」。AC-x 換成實際的編號，受阻或交給其他 issue 驗的就把「後補」換成實際狀態

## 語氣與表達規範

這段約束「為什麼要這樣做」、Merge Danger 的說明文字。

### 語氣

- **不要過度吹捧。** 不用「教科書級」「堪稱典範」「極為優雅」這類誇飾。
- 評價要具體講「好在哪」，形容詞克制。
- 用口語的自述句，像在跟同事口頭講解。不要一句話塞滿縮寫和術語、讀起來像 commit message。

### 技術名詞的處理

- 句子**先用白話把事情講清楚**，不依賴讀者已經懂那些英文縮寫。
- 第一次出現的術語用「中文 (English)」格式，例如 `覆蓋率 (coverage)`、`統一入口 (barrel)`。
- 需要展開解釋的術語不要塞進主句，放到段落最後的「名詞補充」。
- 一句話最多一兩個術語，超過就拆句。

### 範例（同一段，改寫前後對照）

❌ 改寫前：

> DI factory 把 token 來源 per-broker 留在呼叫端、型別乾淨（readonly / 無 any）、零消費者引用 blast radius 為零。

✅ 改寫後：

> 這個工廠函式沒有把「每一家券商的 token 從哪來」寫死，而是交給呼叫的人決定，之後要換券商不用動到工廠本身。目前也沒有別的地方直接 import 它，這次改動幾乎不會波及其他檔案。
>
> **名詞補充**
> - **依賴注入工廠 (DI factory)**：負責組裝物件的函式，把「要用哪些依賴」集中在一處決定。

## 邊界情況處理

- **未提交的變更**：提醒使用者先 commit 或 stash
- **無 commit 差異**：告知使用者後結束
- **commit message 不夠清楚**：主動詢問使用者補充變更動機

## Reference

- `references/mr-title-rules.md` — MR Title 規則（含 monorepo 前綴邏輯）
- `references/mr-description-template.md` — MR Description 模板（五段）
