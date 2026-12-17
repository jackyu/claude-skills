---
name: verify-acceptance
description: 照驗收清單（.claude/specs/acceptance-<key>.md）逐條驗收：依每條的證據類型起 app 截圖、跑測試或跑指令；會改變的行為另在分支的分岔點（baseline worktree）拍 Before、驗測試紅轉綠；把結果寫回清單，再把要進回歸的條目寫進 verify-admin／verify-client，最後跑整體回歸。驗收階段使用者打 /verify-acceptance 時使用。
disable-model-invocation: true
context: fork
background: false
---

# verify-acceptance：逐條驗收

清單格式以 `~/.claude/skills/_shared/acceptance/format.md` 為準，先讀它。這個 skill 只寫清單的 `結果`、`回歸入庫`、`整體回歸`、meta 的 `branch`，其他欄位是 `/to-acceptance` 的，不要改。

**用法**：`/verify-acceptance [key] [--all] [--only AC-1,AC-3] [--no-regression] [--regression-only] [--journeys <名稱,...>] [--branch <分支>] [--target <分支>] [--spec-ok] [--rebase-ok] [--shots-ok]`

**這個 skill 在 subagent 裡跑**（frontmatter `context: fork`）：驗收要起 app、讀大量輸出，放在主對話會讓之後每一次呼叫都重讀這些內容。subagent 中途問不了使用者，所以遇到要使用者決定的地方，一律停下來把問題寫進回報、結束這一輪，使用者回答後帶對應的旗標重跑。回報是主對話唯一看得到的內容，要能單獨讀懂；不管是跑完還是中途停下，都照下面「回報格式」寫。

- 預設只跑結果是 `待驗`、`未過`、`受阻`、`待重驗` 的條目；`--all` 連 `通過` 的也重跑；`--only` 只跑指定的
- 逐條跑完後接著做回歸入庫（Step 5）和整體回歸（Step 6）；`--no-regression` 跳過這兩步
- `--regression-only` 只跑整體回歸、重記 SHA：rebase 之後條目不用重驗時用。跳過 Step 1、3、4、5 和 Before，條目結果沿用上一輪。跟 `--all`、`--only`、`--no-regression` 一起給就停下來回報「`--regression-only` 不能跟 <旗標> 一起用」，結束
- `--journeys <名稱,...>` 指定 Step 6 整體回歸要跑哪些。admin 寫 `~/.claude/skills/verify-admin/journeys/` 底下的檔名、不帶 `.json`（例：`case-status-panel`）。client 寫 `~/.claude/skills/verify-client/features/` 底下的檔名、不帶 `.md`，選了一份 feature 就跑它 Driving 段落的每一條指令。逗號分隔，`all` 代表全部。同一個名稱在 admin、client 都有時，要加前綴 `admin:`／`client:`，沒加就停下回報，結束。名稱找不到就停下回報「找不到 journey：<名稱>」並列出候選清單，結束。跟 `--no-regression` 一起給就停下回報「`--journeys` 不能跟 `--no-regression` 一起用」，結束。沒給 `--journeys`、清單有 `- 回歸名單：` 那行時，就沿用那份名單（format.md「回歸名單」）
- 不 commit、不 push。驗收過程發現程式要改，回報給使用者，回實作階段修
- `--branch`、`--target`、`--spec-ok`、`--rebase-ok`、`--shots-ok` 是回答停下來的問題用的，見 Step 0 第 3～5、7 點
- verify-admin／verify-client 放在使用者層 `~/.claude/skills/verify-{admin,client}/`，不在 repo 裡：drive 腳本、journey、情境、feature 檔都在那裡讀寫，不跟功能進 MR
- 條目全過、`<wt>` 沒有未提交改動、也給了 `--journeys` 時，同一輪就會跑完整體回歸；`<wt>` 有未提交改動就跳過整體回歸，請使用者 commit 後再跑一次，記下的 SHA 才是最後要進 MR 的那一個。條目都已經過、只差整體回歸時，可以改用 `--regression-only`

## 回報格式（每次結束都照這個寫，含中途停下）

回報先交回主對話，再由主對話轉給使用者。第一行固定寫給主對話：`〔主對話：下面整段照原順序轉給使用者，這一行刪掉即可；不要摘要、不要改寫，「你要做的事」一定放在你回覆的最後〕`

接著依序五段，標題照抄：

1. **`### 現況`**：一行，符號＋一句結論＋統計。統計照整份清單算，數量是 0 的類別不寫；有後補時不寫「全部通過」。例：`✅ 可以 push：通過 23、後補 3，整體回歸通過`、`❌ AC-7 未過，要回實作修（通過 6／未過 1／待驗 19）`、`⏸ 沒開始驗：worktree 缺 .env`（中途停下不附統計）
2. **`### 逐條結果`**（列整份清單的現況，不只這輪跑的；中途停下、一條都沒跑時整段省略）：
   - 通過的收成一行，照編號數字排：`✅ 通過：AC-1～AC-6、AC-8`（證據路徑清單裡都有，這裡不列）
   - 其他每條一行，說明一句話、最多附一個證據路徑：`❌ AC-7 未過：<哪裡不符>（<截圖路徑>）`、`⚠️ AC-9 受阻：<缺什麼>`、`⏳ AC-22 後補：<等什麼>`、`⬜ AC-10 待驗`
3. **`### 整體回歸`**：一行。`✅ 通過｜<SHA 前 9 碼>｜<N> 份：<名稱,...>（來自 --journeys／回歸名單）`、`❌ 未過：<哪份、為什麼>`、`➖ 沒跑：<原因>`。中途停下時寫清單現有的值並註明是上一輪，例：`➖ 這輪沒跑；清單上一輪是 ✅ 通過｜8bd7eb8a8`。`<N>` 是名稱的份數（client 一份 feature 算 1 份，不是指令條數）
4. **`### 補充`**（沒有就整段省略）：只放參考用、不用使用者動手的事，每項一行。例：回歸入庫改了哪些檔、既有問題候選、首跑逾時重跑過
5. **`### 你要做的事`**：一定要有，放最後
   - 照執行順序編號，擋住的排前面並標擋什麼：`（擋驗收）`＝不做這輪驗不下去、`（擋合併）`＝不做不能合併
   - 每項寫「做什麼：怎麼做」，指令或旗標要能照抄，多行指令就直接貼成程式碼區塊。例：`1. 補 .env（擋驗收）：! cp <main>/apps/client/.env <wt>/apps/client/.env，再重跑 /verify-acceptance 518`
   - 要使用者決定的事也放這裡，附推薦做法
   - 後補的條目另起一組 `條件到了再做（不擋 push）：`，排在編號待辦之後，每條寫等什麼、到時怎麼做（要執行的指令照貼，例如 `AC-n-cmd.txt` 的內容，跑完 `/verify-acceptance <key> --only AC-n`）
   - 都沒有就寫 `沒有要你做的事。下一步：<指令>`。下一步照這個判斷：條目有未過→回實作修；整體回歸沒跑或未過→照上面的待辦；都過→`/push`（已開 MR 就是同步 MR 描述）

前面四段出現過的待辦，最後一段要再列一次；寧可重複，不能只藏在前面。✅❌⚠️⏳⬜ 這些符號只用在回報，不寫進清單的 `- 結果：` 行（mission-band、fe-mr-generator、mr-evidence-sync.sh 會解析那行）。

## Step 0：準備

`<main>` 是主 checkout、`<wt>` 是功能 worktree、`<base>` 是 baseline worktree，都用絕對路徑。**起 app、drive、跑測試、git 指令一律寫成 `cd <目錄> && …`**：verify-admin／verify-client 的腳本從目前目錄用 `git rev-parse --show-toplevel` 找 repo 根（或讀 `RSC_WT=<路徑>`），從別的目錄呼叫會起到別的 checkout 的 app。清單和證據目錄在 `<main>`，用絕對路徑讀寫。

1. `<main>`：`dirname "$(git rev-parse --path-format=absolute --git-common-dir)"`
2. **找清單**：給了 key 就讀 `<main>/.claude/specs/acceptance-<key>.md`；沒給就照 format.md「檔案與 key」從目前分支或 mission 名稱找。找不到 → 請使用者先跑 `/to-acceptance`，結束
3. **找 `<wt>`**：
   - meta 有 `branch` → `git worktree list` 找那個分支的目錄
   - 沒有 → 用目前所在的 worktree。但目前分支是預設分支（`git symbolic-ref --short refs/remotes/origin/HEAD` 去掉 `origin/`）或 `rc/*` 時：有 `--branch` 就用它；沒有就停下來，回報「目前在 <分支>，請用 `--branch <功能分支>` 重跑」，結束
   - 確定後把分支名寫進 meta `branch`
4. **決定比較基準 `<baseRef>`**（改動前＝這個分支切出來的地方）：
   - 有 `--target` → `origin/<--target>`
   - 這個分支有開著的 MR（`glab api "projects/:id/merge_requests?state=opened&source_branch=<分支>"`）→ `origin/<MR 的 target_branch>`，不管 branchType；feat 分支合進 `rc/*` 時拿預設分支比，會誤報落後、叫人 rebase 到錯的分支
   - 都沒有、meta `branchType` 是 `fix`（hotfix，目標是 `rc/*`）→ 停下來回報「hotfix 要指定目標，請用 `--target rc/<版本>` 重跑」，結束
   - 其他 → `origin/<預設分支>`
   - `cd <wt> && git fetch origin`，算出分岔點 `<baseSha>`＝`git merge-base HEAD <baseRef>`。之後所有 diff 都用 `<baseSha>...HEAD`，Before 也跑在 `<baseSha>`
   - `git rev-list --count HEAD..<baseRef>` 大於 0 → 提醒「分支落後 N 個 commit，建議先 rebase」，不擋（Before 用分岔點，不會混到別人的改動）
   - 落後時再跑 `git merge-tree --write-tree <baseRef> HEAD > /dev/null; echo "exit=$?"`：exit 1 代表跟 `<baseRef>` 有衝突，合併前一定要 rebase、SHA 一定會變，記成 `needsRebase`（第 7 點和 Step 6 會用）。只落後、沒衝突不算，照現況推也行
5. **規格改過沒有**：meta `spec` 不是 null 時，spec 檔現在的 mtime（取到整秒）比 `specMtime` 新 → 沒有 `--spec-ok` 就停下來，回報「規格改過，清單可能沒跟上：先跑 /to-acceptance 更新；確定不用更新就加 `--spec-ok` 重跑」，結束
6. **分支狀態**：
   - `~/.claude/skills/verify-admin/scripts/launch.sh`（client 換成 `verify-client`）不存在 → 截圖類先記成 `受阻｜使用者層沒有 verify-<app> skill`。`--regression-only` 不改條目，改寫 `整體回歸：受阻｜使用者層沒有 verify-<app> skill` 後結束
   - 未提交改動：`git status --porcelain --untracked-files=no` 有東西，或 `git status --porcelain -- apps packages` 有未追蹤檔 → 提醒驗收跑的是含未提交改動的版本
7. **`--regression-only` 開跑前先擋五種情況**，都是停下來回報、結束，不起 app：
   - 第 6 點判斷 `<wt>` 有未提交改動 →「有未提交改動，SHA 記了也對不上實際跑的程式碼：請先 commit 再重跑」
   - 有條目結果不是 `通過`（`受阻` 而且 `驗不了時` 是 `可後補` 的不算），或有條目是 `回歸入庫：待寫` →「還有 AC-n 沒驗完或回歸沒入庫，先用預設模式跑」
   - 沒給 `--journeys`、清單也沒有 `回歸名單` →「請用 `--journeys` 指定要跑的回歸」，並附候選清單（格式見 Step 6）
   - `needsRebase` 而且沒有 `--rebase-ok` →「分支跟 <baseRef> 有衝突，rebase 後 SHA 會變、這輪回歸會作廢：先 rebase 再跑；確定要先跑就加 `--rebase-ok`」
   - 截圖過期：沒有 `--shots-ok` 時，逐條找結果帶 `拍攝於 <SHA>`、而且 SHA 不是 HEAD 的條目，各跑一次 `cd <wt> && SHOT_APP=<meta app> ~/.claude/skills/_shared/acceptance/shot-check.sh <SHA> "$(git merge-base HEAD <baseRef>)"; echo "exit=$?"`（meta 沒有 `app` 或是 `both` 就拿掉 `SHOT_APP=<meta app>`）。任一條 exit 1、exit 2，或拍攝於寫著 `（有未提交改動）` → 全部跑完後一次列出這些條目和各自 CHANGED 的檔：「這幾條截圖拍在舊 SHA，之後分支改了上面的檔。要換的先用 `--only AC-n,…` 重拍，再跑回歸，不然重拍會把這輪回歸改回未跑；其餘確定可以沿用，就加 `--shots-ok`」。全部 exit 0 才往下
8. **`.env` 先檢查**：依 meta `app`（`both` 就兩個都看），`<wt>/apps/<app>/.env` 不存在、而且這一輪有截圖類條目或要跑 Step 6 → 立刻停下來，回報「請你執行 `! cp <main>/apps/<app>/.env <wt>/apps/<app>/.env`，再重跑」，結束。不要先跑測試類條目再回頭，缺 `.env` 的那一輪幾乎都得整輪重跑
9. **證據目錄**：`<main>/.claude/verify-evidence/<key>/`，沒有就建
10. **列出要跑的條目**和各自的證據類型，給使用者看一眼就開始，不用等確認。`--regression-only` 改列這輪要跑的 journey（註明來自 `--journeys` 還是清單的 `回歸名單`），並註明條目結果沿用上一輪、這一輪不重驗

## Step 1：先分出跑不了 mock 的條目

`前提` 依賴外部環境的條目（例：「後端 #760 已部署到 UAT」「接真的後端」），**不起 mock app 驗它**：verify-admin／verify-client 會把所有 API 請求 mock 掉，拍出來的畫面證明不了後端行為。怎麼處理看這條的 `驗不了時`：

- **`只驗前端`**：只驗前端那一半（mock 能驗到的部分）。這一半的證據都拿到且都過，就寫 `通過｜只驗前端｜<證據>`（跟 Step 4 同一個字串），不要因為後端那一半驗不到而整項記成受阻；前端那一半連證據都拿不到 → 一樣寫 `受阻`（當成 `必須驗過` 一樣擋，見 Step 4）
- **`必須驗過`，或缺漏／值不認得**：
  - 證據有截圖 → 截圖那項記成受阻：`受阻｜需接 <環境>，mock 驗不到`
  - 證據有指令輸出 → 照 Step 3「指令輸出」處理
  - 證據有測試 → 照常跑測試（只能證明前端那一半）
- **`可後補｜<等什麼>`**：處理方式跟上面 `必須驗過` 一樣（一樣記 `受阻｜<缺什麼>`），差別只在 Step 7 回報時歸進「後補」那組，不當阻塞項

## Step 2：起 app

### After（有截圖類條目，或這一輪要跑 Step 6 整體回歸才做）

依 meta `app`（`both` 時看每條的 `範圍`；`--regression-only` 時 `both` 就兩個都起）：

| app | 怎麼起 | 預設 port |
|-----|--------|-----------|
| admin | `cd <wt> && ~/.claude/skills/verify-admin/scripts/launch.sh <port> webpack <這次要驗的頁面路徑>`，再跑 doctor（`--regression-only` 的頁面路徑取回歸地圖第一份 journey 的 route） | 3201 |
| client | `cd <wt> && ~/.claude/skills/verify-client/scripts/launch.sh <port>`，再跑 doctor | 3202 |

- 預設 port 被別人占用就換一個（3211、3212…）。之後 drive、doctor、cleanup，以及寫進 `.cmd.txt` 的指令，一律明寫 `--port`。不碰 3000、3001，那是使用者自己的 dev server
- 會用到 PdfViewer 的 admin 頁面改用 `turbopack`（見 verify-admin SKILL.md）
- 前置條件不滿足（`.env` 不在、`node_modules` 沒裝）：`.env` 只能請使用者自己 `! cp <main>/apps/<app>/.env <wt>/apps/<app>/.env`，主對話不讀不複製。等不到就把所有截圖類條目記成 `受阻｜<app> 起不來：<原因>`，繼續跑測試和指令類。`--regression-only` 不改條目，改寫 `整體回歸：受阻｜<app> 起不來：<原因>` 後結束
- After 的 app 開到 Step 6 整體回歸跑完才關

### Before（有 `needsBefore` 的條目才做；`--regression-only` 不做）

`needsBefore`＝`改動前` 不是 `無（新功能）`、也不是 `同預期` 或 `不拍 Before` 開頭。整份清單沒有這種條目就整段跳過。

Before 跑在 baseline worktree `<base>`＝`<main>/.claude/worktrees/verify-baseline`，切到 `<baseSha>`：

1. **鎖**：鎖檔放在 `<base>` 外面，`<main>/.claude/worktrees/verify-baseline.lock`（放在 `<base>` 裡會被當成未追蹤檔）。存在、內容的 key 不是這次的、而且修改時間在 2 小時內 → 有別的驗收正在用，Before 截圖和測試紅轉綠記成 `受阻｜baseline 被 <鎖檔的 key> 占用`，After 照跑，回報裡說明。否則寫入 `<key> <ISO 時間>`，Step 7 收尾時刪掉
2. **第一次**（`<base>` 不存在）：
   ```bash
   git -C <main> worktree add --detach <base> <baseSha>
   cd <base> && pnpm install --frozen-lockfile
   ```
   `.env` 請使用者自己 `! cp <main>/apps/<app>/.env <base>/apps/<app>/.env`，只要一次
3. **之後每次**：
   - 確認 Before 的 port 上沒有還在跑的 dev server（有就先 cleanup）
   - `cd <base> && git status --porcelain`；有上次沒清掉的測試檔就 `git clean -fd -- 'apps/*/test'`（不帶 `-x`，`.env`、`node_modules` 不會被刪）
   - `git checkout --detach -f <baseSha>`
   - `git diff --name-only <切換前的 HEAD> <baseSha> -- pnpm-lock.yaml` 有東西，或 launch／測試回報缺 `node_modules` → `pnpm install --frozen-lockfile`
4. install 之後看 `git -C <base> status --short`，lockfile 被改寫就 `git checkout -- pnpm-lock.yaml`，保持 `<base>` 乾淨
5. 確認 `<base>` 有 `.env`（`git check-ignore -q apps/<app>/.env && test -f apps/<app>/.env`）。沒有就把 Before 截圖記成 `受阻｜baseline 沒有 .env`；Before journey 照樣寫好（補了 `.env` 重跑就能直接用），After 和測試紅轉綠照跑（測試不需要 `.env`）
6. 有 `.env` 才起 app（沒有的話 launch 一定失敗，不用試）：admin `cd <base> && ~/.claude/skills/verify-admin/scripts/launch.sh <port> …`（預設 3203），client 預設 3204，再跑 doctor 並記下 `<base>` 的 HEAD；PdfViewer 頁面一樣用 turbopack
7. `<base>` 只拿來跑，不 commit、不改追蹤的檔案；暫時放進去的檔案用完就刪

## Step 3：逐條跑

一條一條來，每條跑完立刻寫回清單（見 Step 4），不要全部跑完才寫：中途斷網或被打斷時，已驗的結果還留著。

**失敗即停**：驗收是要找出要回實作修的地方，找到第一個就夠了，後面的條目和回歸跑了也要重來。
- 某條判成 `未過` → 停在這裡：後面的條目不跑（結果維持原樣），跳過 Step 5、6，直接到 Step 7 回報
- launch／doctor 起不來、drive 本身報錯（不是斷言不符）→ 一樣停，回報錯誤訊息。不在驗收途中改 `verify-admin`／`verify-client` 的腳本，那是另一件事，回報給使用者決定
- 這一輪自己寫的臨時 journey 寫錯（定位找不到、mock 少了端點）可以修一次重跑；第二次還失敗就照實記結果、停下
- `受阻`（缺環境、等外部依賴）不算失敗，繼續下一條
- 判定只看 drive／jest／`run-batch.sh` 印出的摘要；過了就不再用 ls、cat、grep 逐一確認檔案，失敗時才讀 log

### 截圖：admin

1. 寫臨時 journey 到 `<證據目錄>/journeys/AC-<n>.json`（Step 5 回歸入庫會用到，不要刪）。已經存在、而且 mock 跟「前提」對得上就沿用；條目內容改過（`待重驗`）就重寫
   - 範本：`~/.claude/skills/verify-admin/journeys/*.json` 裡同區域的那份，照抄後依「前提」改 `mocks` 的資料
   - 必填：`route`、`roles`、`ready`、`mocks`、`steps`。角色以 AC「前提／操作」寫的為準，沒寫才用範本的（吉盈頁面給 `ji_admin`）
   - `steps`：照「操作」寫動作；「預期」寫成 `expectVisible`／`expectCount`／`expectUrl` 等斷言。`capture` 拍兩張：第一個動作之前一張、最後一個斷言之後一張
   - drive 沒有的動作（例：hover）改用等效的鍵盤操作（例：focus 觸發 tooltip），並在結果裡寫明替代方式
   - 定位注意：真瀏覽器的 ARIA role 可能跟 jsdom 測試不同（例：表頭 `<th>` 在 Chromium 是 `cell`）；同一段文字出現在多處（側欄、標題、麵包屑）要加 `nth` 或換定位
2. 跑：`cd <wt> && node ~/.claude/skills/verify-admin/scripts/drive.mjs --port <After port> --journey <證據目錄>/journeys/AC-<n>.json`
3. 判定：exit 0、斷言都過才算過。順序、字數這類斷言寫不出來的，讀 capture 的 `.aria.txt` 核對，結果裡寫明「順序由 ARIA snapshot 核對」。有 `aborted-unmocked` 的請求要說明影不影響結果
4. 判定前用 Read 看斷言後那張截圖：
   - 畫面是錯誤、空白或載入失敗狀態（常見於 aborted-unmocked），而這條要證明的不是這個畫面 → 補 mock 讓畫面正常再拍；補不了就在結果寫明「截圖是 <狀態> 畫面，只證明 <斷言內容>」
   - 看到跟這條無關的版面異常（例如沒對齊、被截斷）→ 不影響判定，回報時列為「既有問題候選」

### 截圖：client

1. 從 `~/.claude/skills/verify-client/scripts/scenarios.mjs` 挑符合「前提」的情境。**沒有合適的就在這份 scenarios.mjs 新增一個**（欄位名照真實後端：proxy 逐字轉發不轉 case，回應形狀以 `<wt>/apps/client/src` 對應 api 模組的型別為準），直接改使用者層這份、不進 MR，記進 Step 5 的回歸入庫清單
2. 寫兩個檔到 `<證據目錄>/journeys/`：`AC-<n>.actions.json`（動作陣列，「預期」寫成 `waitText`／`expectAbsentText`／`expectEnabled` 等）和 `AC-<n>.cmd.txt`（完整的 drive 指令，含 `--port --feature --route --scenario --wait-text --widths --actions`）
3. 跑 `AC-<n>.cmd.txt` 那行（在 `<wt>`）。預設有沒 mock 到的 `/api/*` 就整體失敗：先看是不是情境不夠；確認不影響這條的判定才加 `--allow-unmocked`，並在結果裡寫明
4. 判定：每個寬度都 `PASS`。順序類的讀 capture 的 `.aria.yml` 核對
5. 判定前每個寬度的截圖都照 admin 第 4 步看一次

### 截圖：收證據

把這次 drive 的整個證據目錄（截圖、ARIA、network log）複製到 `<證據目錄>/runs/AC-<n>-after/`（已有舊的就先刪掉再複製，不要新舊混在一起），再把斷言後那張截圖另外複製成 `<證據目錄>/AC-<n>-after-<寬度>.png`；同一個寬度有好幾張要當證據時，加流水號 `AC-<n>-after-<寬度>-<序號>.png`，每張都寫進結果。worktree 刪掉後證據還在。

### 測試

1. 找對應的測試：
   - 先看 `cd <wt> && git diff --name-only <baseSha>...HEAD` 裡的測試檔，讀測試名稱，挑出驗這條行為的那幾個
   - diff 裡沒有（常見於「同預期」條目）→ 到 `<wt>/apps/<app>/test/` 鏡像目錄搜被測元件或頁面的名稱，找既有的測試
   - 測試檔有，但沒有任何一個斷言驗到這條「預期」的核心 → 當成找不到
   - 都找不到 → `受阻｜找不到對應的測試`，回報建議補哪個斷言（屬於實作階段的事，這裡不改程式）
   - 測試只驗到「預期」的一部分、其餘由截圖驗到 → 可以算過，結果裡寫明測試涵蓋哪部分
2. 跑測試檔（路徑相對於 `apps/<app>`）：`cd <wt> && pnpm --filter <app> exec jest --runTestsByPath '<路徑>'`
   - 用 `--runTestsByPath`，路徑裡的 `(…)`、`[…]` 才不會被當成 regex；用 `exec jest`，因為 `pnpm test -- …` 會把 `--` 原樣傳給 jest，後面的參數全被當成 pattern
   - Vitest 專案改用 `exec vitest run '<路徑>'`；先看 `apps/<app>/package.json` 用哪個
   - 輸出存到 `<證據目錄>/<測試檔名去掉 .test.tsx 之類的副檔名>-test-after.txt`（例：`ManualFilingTable-test-after.txt`）。好幾條 AC 共用同一個測試檔時只跑一次，結果都指向同一份輸出。這一輪所有測試類條目要跑的測試檔，一次用 `--runTestsByPath <路徑1> <路徑2> …` 跑完，再逐條對輸出判定，不要一條跑一次
3. 這條指定的那幾個測試通過才算這項過

### 指令輸出

1. 照「操作」跑。需要外部環境（UAT 的 API）、帳密或 `.env` 的，主對話不讀密鑰、不自己打：把使用者要照抄的指令寫進 `<證據目錄>/AC-<n>-cmd.txt`（指令裡常有 `|`，不能寫進結果欄，會被當成分隔符），這條記 `受阻｜等使用者執行 <證據目錄相對路徑>/AC-<n>-cmd.txt`，回報時把指令貼出來；使用者跑完後重跑 `/verify-acceptance --only AC-<n>` 判讀
2. 輸出存到 `<證據目錄>/AC-<n>-output.<副檔名>`；同一條有好幾份輸出就用 `AC-<n>-output-<標籤>.<副檔名>`（例：`-page1`、`-page2`），依「預期」判斷

### 改動前（Before）

只有 `needsBefore` 的條目做。

**截圖**

1. 另寫一份 `<證據目錄>/journeys/AC-<n>.before.json`（client 是 `AC-<n>.before.actions.json` 加 `AC-<n>.before.cmd.txt`），從 After 那份改：
   - `ready`（client 的 `--wait-text`）改成改動前也有的東西
   - 步驟只留改動前存在的部分（點不到改動後才有的元素）；「預期」的斷言拿掉，換成「改動前」寫得出來的斷言，寫不出來就只靠 capture
   - mock：改動前的程式可能打不同的端點。先跑一次看 `network.jsonl`（client 是 `network.json`）有哪些 `aborted-unmocked`，補上它實際打的端點再跑
   - 真的走不到要拍的畫面：拿 `failure.png` 當 Before 證據，結果裡寫明
2. 跑：跟 After 同一份使用者層的 drive，一樣 `cd <wt>`（證據才會落在 `<wt>/.claude/verify-evidence/`），只把 port 換成 Before 的。admin：`cd <wt> && node ~/.claude/skills/verify-admin/scripts/drive.mjs --port <Before port> --journey <證據目錄>/journeys/AC-<n>.before.json`；client：`AC-<n>.before.cmd.txt` 一樣在 `<wt>` 跑、`--port` 寫 Before 的
3. 收證據：整個 run 目錄複製到 `<證據目錄>/runs/AC-<n>-before/`，截圖複製成 `<證據目錄>/AC-<n>-before-<寬度>.png`
4. Before 畫面跟「改動前」描述對不上 → 不影響這條的判定；回報時列出來，並附照 Before 實測改寫好的「改動前」句子，讓使用者一次確認。描述有 `推測：` 而 Before 符合時，回報建議拿掉 `推測：`

**測試紅轉綠**

`needsBefore` 的條目只接受「紅→綠」：行為改了，測試卻在前後都綠，代表它沒驗到這個改變。

1. 對應的測試檔要是這個分支新增或改過的。對應到的是沒改過的既有測試 → 當成「找不到對應的測試」
2. 把要帶進 `<base>` 的檔案找齊：這個測試檔，加上 `git diff --name-only <baseSha>...HEAD -- apps/<app>/test/` 裡被它 import 的輔助檔（helpers、fixtures）。原本 `<base>` 有的先備份
3. 在 `<base>` 只跑指定的測試（好幾條 AC 共用同一個測試檔時，用 `-t '<名稱 A>|<名稱 B>'` 一次跑完，共用一份輸出）：`cd <base> && pnpm --filter <app> exec jest --runTestsByPath '<路徑>' -t '<測試名稱>'`，輸出存到 `<證據目錄>/<測試檔名去掉副檔名>-test-before.txt`
   - `-t` 比對的是 describe 加 it 的完整名稱，是 regex：名稱裡的 `( ) [ ] . * + ?` 要先跳脫
   - 判定前確認輸出裡指定的測試**真的有跑**（passed 加 failed 至少 1）。全部 skipped 代表 `-t` 沒比對到，修好重跑，不能當成綠
4. 跑完還原 `<base>`：改過的 `git -C <base> checkout -- <路徑>`，新增的刪掉，最後 `git -C <base> status --porcelain` 要是空的
5. 判定（只看指定的測試名稱）：
   - 改動前紅、改動後綠 → 測試證據寫 `（紅→綠）`
   - 改動前也綠 → `未過｜測試在改動前也會過，證明不了改動：<測試名稱>`
   - 整檔載入失敗：缺的模組在 `src/` 底下（正式程式碼新增的）→ 算紅，結果裡寫明「改動前整檔載入失敗」；缺的是 `test/` 底下的輔助檔或 `jest.mock` 的路徑 → 是帶錯檔案，補齊再跑，不能算紅

## Step 4：寫回清單

- 判定順序：任一項不符合預期 → `未過｜<哪裡不符>｜<證據>`（優先於受阻）。不符的原因如果是這個分支沒動到的既有行為，原因開頭寫 `既有問題：`，回報時提醒使用者依專案慣例收進追蹤票，不要自己開票或改程式；否則有一項拿不到 → `受阻｜<缺什麼>｜<證據>`；全部拿到而且都過 → `通過｜<證據>…`
- **`驗不了時：只驗前端` 的條目**：不限於 Step 1 挑出的「跑不了 mock」條目——不管這條的「前提」寫的是不是外部環境依賴，只要 `驗不了時` 是 `只驗前端`，判定就只看前端那一半。前端那一半都過 → `通過｜只驗前端｜<證據>`，不要因為後端那一半驗不到就寫受阻；前端那一半沒過 → `未過`；前端那一半連證據都拿不到 → `受阻｜<缺什麼>｜<已拿到的證據>`，當成跟 `必須驗過` 一樣會擋合併（`只驗前端` 不代表不擋，只代表後端那一半不算進受阻判定）
- **`驗不了時：可後補｜<X>` 的條目**：受阻時一樣寫 `受阻｜<缺什麼>｜<已拿到的證據>`，寫法跟 `必須驗過` 相同，只是 Step 7 回報時歸進「後補」那組
- 證據路徑一律相對於 `<main>`
- 這一輪有拍 After 截圖的條目，結果最後一段寫 `拍攝於 <cd <wt> && git rev-parse HEAD>`；Step 0 第 6 點判斷 `<wt>` 有未提交改動時寫成 `拍攝於 <SHA>（有未提交改動）`。只重跑測試或指令、沒重拍截圖的條目，沿用原本的 `拍攝於`
- 任何一條的結果變了，`整體回歸` 改回 `未跑`
- 用 Edit 改 `- 結果：` 那一行。每條的結果行常常長得一樣，old_string 要連同上一行 `- 來源：…` 一起帶上才唯一。Edit 失敗會報錯，所以每條不用 Read 回來；Step 7 收尾前用一次 `grep -n '^- 結果：\|^- 回歸入庫：\|^- 整體回歸：\|^- 回歸名單：' <清單>` 一起核對
- 新的結果跟原本一字不差就不用改，也不算「結果變了」
- **規格裡的待查句**：某條判成 `通過`、寫回清單之後，meta `spec` 不是 null 就跑 `grep -nE '未深查|待確認|再決定|待驗證' <main>/.claude/specs/<spec>`。命中的句子講的正好是這條 AC 驗的事，就記下行號、原句，以及改成驗出來結論的建議句，留到 Step 7 回報。不停、不算失敗，也不在這裡改規格或 `specMtime`。例：規格寫「加密頁辨識（未深查）…實作時先跑一次再決定」，AC 驗過後就建議改成實測得到的辨識方式
- **規格裡跟已接受偏離矛盾的句子**：某條判成 `通過`，靠的是使用者接受的偏離（預期或結果寫著「已接受」「使用者接受」），就到規格搜那條 AC 原本的說法（例：AC-18 接受文章頁 First Load JS 332→333 kB，就搜 `First Load JS`、`不變`）。規格還寫舊結論的，跟待查句一樣記行號、原句、建議句，留到 Step 7。不然規格跟清單會各說各話，要到 /push 凍結規格時才被抓到

## Step 5：回歸入庫

對 `回歸：是`、`回歸入庫：待寫` 的條目，把臨時腳本正式寫進使用者層的 `~/.claude/skills/verify-admin/`（client 是 `verify-client/`），不進 MR。條件是 After 截圖已經過；結果是 `通過`，或只因為缺 Before 而 `受阻` 都可以（回歸只跑 After）。

- **verify-admin**：一份 journey 只有一個 route、一組角色、一條線性步驟，不要硬併進既有的 journey
  - 新增 `journeys/<feature>-<描述>.json`（例：`manual-filing-list-backend-order.json`），內容就是臨時 journey
  - `更新 <feature>`：在 `features/<feature>.md` 的 Driving 段落加上新 journey 的指令和它驗什麼，順便改掉 Preconditions、Gotchas 裡因為這次改動而過時的描述（既有 journey 的斷言因此失效的，也一起改）
  - `新增 <feature>`：照 `features/README.md` 的「Feature entry contract」寫 `features/<feature>.md`，並加進 README 的 Features 清單
- **verify-client**：actions 放 `scripts/actions/<feature>-<描述>.json`（不要覆蓋既有的檔）；在 `features/<feature>.md` 的 Driving 段落加上可照抄、帶 `--port` 的 drive 指令；Step 3 新增的情境也算進來
- 寫完用新的 journey／指令對 After 再跑一次，要過
- 清單改成 `- 回歸入庫：已寫｜<~/.claude/skills/ 開頭的路徑>、<~/.claude/skills/ 開頭的路徑>`
- 回報時列出改了哪些檔。使用者層的 skill 不是 git repo，改壞了沒有版本可退：改既有檔之前先複製一份到 `~/.claude/backups/`

## Step 6：整體回歸

**`<wt>` 有未提交改動（照 Step 0 第 6 點的判斷）→ 跳過這步**，清單維持 `整體回歸：未跑`，回報請使用者 commit 後再跑一次。記下的 SHA 必須是實際跑的程式碼。

`needsRebase` 而且沒有 `--rebase-ok` → 也跳過這步，清單維持 `整體回歸：未跑`，回報請使用者 rebase 後用 `--regression-only` 跑（名單會沿用 `回歸名單`）。

否則對 After 跑 `--journeys` 選到的項目；沒給 `--journeys` 就跑清單 `回歸名單` 那份。兩者都沒有時跳過這步，清單維持 `整體回歸：未跑`，Step 7 回報候選清單，請使用者用 `--regression-only --journeys <名稱,...>` 重跑。`--regression-only` 從 Step 2 的 After 直接跳到這裡。每條 journey／指令都用前景 Bash 跑完（帶 timeout，最長 600000），不要丟背景、也不要掛 Monitor 等通知：這個 skill 跑在 fork 裡，回合一結束就收不到結果，整體回歸會變成沒跑完、只能整輪重跑。

- admin：`--journeys` 選到的 `~/.claude/skills/verify-admin/journeys/<名稱>.json` 每一份各跑一次，`--port` 換成 After 的。選到的 journey 對應的 features 檔若有標成「預期失敗」的變體（例：`--role sales` 驗無權限），也一起跑，照它寫的指令跑，結果符合它寫的預期就算過
- client：`--journeys` 選到的 `~/.claude/skills/verify-client/features/<名稱>.md`，每份 Driving 段落的每條指令各跑一次（`--port` 換成 After 的）
- 候選清單：admin、client 分開列出全部名稱；這份驗收清單 `回歸` 欄提到的 feature，以及這一輪 Step 5 寫進去的 journey，標成「建議」
- **一律用 `run-batch.sh` 一次跑完**，不要自己寫迴圈或 runner：把每條 journey／指令寫成 `<證據目錄>/regression.tsv`（一行「名稱<TAB>指令」，`--port` 換成 After 的），在 `<wt>` 跑 `cd <wt> && ~/.claude/skills/verify-acceptance/scripts/run-batch.sh <證據目錄>/regression.tsv <證據目錄>/runs/regression`（前景、timeout 600000）。它會印 load average、每條一行 PASS／FAIL，最後一行是結果
  - 逾時的那一條它會自己重跑一次（next dev 第一次編譯路由、負載高時常見），重跑過的那行會標「首跑逾時、重跑過」，照抄進通過那行最後一欄 `｜<名稱> 首跑逾時、重跑過，load <數字>`
  - 斷言不符、或重跑仍逾時 → 它會停下，後面的不跑。只讀它印出的那份 log 判斷原因，不要整批重跑
  - exit 3（累計超過 480 秒）→ 照最後一行的 `--from <序號>` 另開一次前景 Bash 接著跑，名單和 log 目錄不變
- 全過 → `- 整體回歸：通過｜<ISO 時間>｜<cd <wt> && git rev-parse HEAD>｜<N> 條 journey`，下一行寫 `- 回歸名單：<這輪跑的名稱,...>`（沒有這行就新增，有就換掉）
  - **同一個 SHA 補跑**：跑之前清單已經是 `通過`、記的 SHA 等於這輪的 HEAD，這輪又全過 → 名單寫成舊名單和這輪的聯集，`<N>` 是聯集的份數，時間寫這輪的。不另外在數字後面加說明文字
- 跑完但沒全過 → `回歸名單` 一樣換成這輪跑的名單，方便修好後原樣重跑
- 有失敗 → `- 整體回歸：未過｜<哪幾條、為什麼>`；是這次改動造成的就回實作階段修，是 journey 本身過時就回報請使用者決定
- 起不來 → `- 整體回歸：受阻｜<原因>`

## Step 7：收尾回報

- 跑 cleanup 關掉自己起的 app（After 和 Before 都要），確認 port 釋放（drive 和 cleanup 會在 `<wt>/.claude/verify-evidence/` 留下 run 目錄和 dev log，那裡已 gitignore，不用清）；刪掉 `<main>/.claude/worktrees/verify-baseline.lock`（只刪這一輪自己寫的；內容是別的 key 就不動）；確認 `<base>` 的 `git status --porcelain` 是空的
- 回報照上面「回報格式」寫，各項放哪一段：
  - 統計（通過 N／未過 N／受阻 N／後補 N／待驗 N，待驗含待重驗；`可後補` 的受阻算後補）→ `現況`
  - 未過：原因和截圖路徑 → `逐條結果`；「回實作階段修 AC-n」→ `你要做的事`
  - 受阻（`必須驗過`、缺漏或值不認得、`只驗前端` 但前端那一半也沒證據）：缺什麼 → `逐條結果`；誰能解、怎麼解 → `你要做的事`，標 `（擋合併）`；要使用者執行的指令（`AC-n-cmd.txt`）照貼在這一項
  - 後補（`可後補｜<X>`）：在等什麼 → `逐條結果`；到時要做的事（含 `AC-n-cmd.txt` 的指令）→ `你要做的事` 的「條件到了再做（不擋 push）」組
  - 回歸入庫改了哪些檔 → `補充`
  - `<wt>` 有未提交改動 → `你要做的事`：commit 後再跑一次
  - 整體回歸跑了哪幾份、結果、SHA → `整體回歸`；沒跑時附候選清單和可照抄的 `--regression-only --journeys <名稱,...>` → `你要做的事`；因 `needsRebase` 跳過的寫明「先 rebase」
- `--regression-only`：`整體回歸` 那行後面接一句「條目結果沿用上一輪；rebase 帶進的改動會影響某條的話，改用預設模式重跑那幾條（`--only AC-n`）」
- 整體回歸通過、分支已經有開著的 MR 時，`你要做的事` 加一項「同步 MR 描述（主對話可代跑）」並附這行：`~/.claude/scripts/gitlab/mr-evidence-sync.sh "<GitLab 專案路徑，例：fugle/brokerage-service-development/r-securities/rsc-frontend>" <MR 號> --acceptance <清單絕對路徑> --only regression`（品質關卡也重跑過就改帶 `--summary <summary.txt>`、拿掉 `--only regression`）。exit 4 或描述其他段落也過時了，才改用 fe-mr-generator 重產
- 這一輪有拍 After 截圖的條目、而且分支已經有開著的 MR 時，`你要做的事` 再加一項「換掉 MR 描述裡的舊截圖（主對話可代跑，先看 `--dry-run` 會換哪些）」並附這行：`~/.claude/scripts/gitlab/mr-upload-evidence.sh "<GitLab 專案路徑>" <MR 號> --refresh --acceptance <清單絕對路徑> --only <這輪重拍的 AC 編號,…> --dry-run`
- 以下三種都要使用者決定，放 `你要做的事`、附推薦：Step 3 在使用者層新增但沒進回歸入庫的檔（例：條目未過時新增的 client 情境）留不留；Before 跟「改動前」描述對不上的條目，附改寫好的句子；`推測：` 已被 Before 證實、建議拿掉的條目
- Step 4 記下的規格待查句：放 `你要做的事`，逐句列 AC 編號、規格行號、原句、建議改寫，問使用者要不要改。使用者同意後，主對話照順序做三件事：`cp <規格> <證據目錄>/spec-backup-<YYYYMMDDHHmm>.md` 備份、改規格、同一輪用 format.md 的指令把清單 meta `specMtime` 更新成改完的 mtime。`specMtime` 沒跟著改，下一輪會被 Step 0 第 5 點當成規格改過而擋下
