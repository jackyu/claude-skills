---
name: review-triage
description: 在 code review 交回 finding、reviewer 在 MR 留言、或審別人 MR 自己列出 finding 之後，派人修正、回覆或留言之前，逐筆判定：先分成指出 bug／質疑前提／改善／提問／風格五類，改善與範圍外的新 finding 收進這張功能票的後續票；指出 bug 的標重現層級、從真實入口複核可達性、必要時用 verify-admin／verify-client 實跑，判成確認／待驗證／撤銷／防禦性建議；質疑前提的追出處、交使用者決定。修正後重跑時核對上一輪確認的有沒有關掉，並抓出「在修上一輪修法」的訊號。由主對話把原始 finding 或 reviewer 留言照貼存成 <main>/.claude/verify-evidence/<key>/review-findings-r<N>.md（含 meta）後呼叫（reviewer 留言用 scripts/prep-reviewer-findings.py 一行產好），存檔前先讀本檔「主對話的準備」。
context: fork
background: false
---

# review-triage：判定 review finding 與 reviewer 留言

只判定，不修程式、不 commit、不發 GitLab。判定標準以 `references/reachability.md` 為準，先讀它。

**用法**：`/review-triage <finding 檔的絕對路徑>`

這個 skill 跑在乾淨的上下文，看不到主對話。呼叫前主對話要先把原文存成 finding 檔，參數只給路徑。沒有參數或檔案不存在 → 回報「請主對話先存 finding 檔」並結束。路徑不是 `.claude/verify-evidence/<key>/review-findings-r<N>.md`、或開頭沒有 meta → 回報「請主對話照『主對話的準備』第 3 步重存」並結束。

## 主對話的準備（呼叫前）

1. 定 `<key>`：照 `/cleanup` 的方式從參數、驗收清單 meta 的 `branch` 找；找不到就用 `branch-<分支名，底線換成連字號>`。必須符合 `^[a-z0-9-]+$`
2. 定輪次 `<N>`：`<main>/.claude/verify-evidence/<key>/` 底下已有幾份 `review-triage-r*.md` 再加 1
3. 寫 `<main>/.claude/verify-evidence/<key>/review-findings-r<N>.md`：
   - 開頭 meta：來源（`ai-review`、`reviewer` 或 `others-mr`）、審查範圍（第一輪是 `<base>...HEAD`，修正輪是 `<上一輪 HEAD>..HEAD`）、worktree 絕對路徑、base（預設 `origin/<預設分支>`）、目前 HEAD SHA、spec 與驗收清單路徑（沒有就寫無）；來源是 reviewer 時另附 MR iid
   - 來源是 `others-mr`（審別人的 MR）時：`<key>` 用 `mr-<iid>`；worktree 改寫成「本機能讀到這個 MR 的目錄」，HEAD 改寫成 MR 的 head SHA；另附 MR iid、R1 標的高風險區
   - `ai-review`：每道審查一節，**原文照貼**（Pocock code-review、Codex 的回報），標明來源
   - `reviewer`：先跑 `python3 -I ~/.claude/skills/review-triage/scripts/prep-reviewer-findings.py --wt <worktree> --project <GitLab 字面專案路徑> --mr <iid> [--note <id> ...]`，它照下面這段的規則產好整份 finding 檔、最後一行印路徑，exit 0 就直接跳到第 4 步。exit 非 0 時照 stderr 處理，或照下面手寫：「還沒處理」以 `~/.claude/scripts/gitlab/mr-pending-notes.sh <專案路徑> <iid>` 的輸出為準，不照對話裡記的待回清單；輸出的每則都要進 finding 檔，少收的要寫出理由。每則一節，標 discussion id 與 **note id**、作者、貼在哪個檔案哪一行（inline 的話），**原文照貼**；附件（影片、截圖）列出連結。用 `/mission-review` 同步過的討論串，每串都要列到它最新那則別人的 note
   - `others-mr`：fe-mr-review R3 的 finding 原文照貼
   - 不附主對話自己的判斷、實作者的辯護或開發對話
4. 呼叫 `/review-triage <那個檔的絕對路徑>`

## Step 1：讀材料

- finding 檔、`references/reachability.md`
- 上一輪 `review-triage-r<N-1>.md`（有的話）和它記的 HEAD
- `cd <wt> && git diff <base>...HEAD`（`others-mr` 把 HEAD 換成 MR 的 head SHA，程式碼一律用 `git show <head sha>:<路徑>` 讀，不 checkout 對方的分支）；有上一輪時另看 `git diff <上一輪 HEAD> HEAD`（這一輪的修正）
- spec、驗收清單（有的話）
- 來源是 reviewer 時，**先讀每則留言錨定的那一行**（含上下文），確認他指的是哪一段，再讀他的文字。留言常用「這邊」「這樣寫」這類指代詞，光讀文字很容易讀成別的東西
- 來源是 reviewer 時，留言引用到的其他 note 要讀原文（`glab api "projects/:id/merge_requests/<iid>/discussions"`，唯讀），不要把 reviewer 的提問當成定案

## Step 2：拆筆、分類

- 拆成一筆一筆；同一個問題被多個來源報的合併成一筆、註明全部來源
- 有上一輪時，每筆標記**新的**或**上一輪某筆的延續**（同一個根因還在）
- 每筆分成五類之一：

| 類型 | 判斷 | 走哪條 |
|---|---|---|
| 指出 bug | 說某個操作或情境會產生錯誤結果，或違反 spec、驗收條件 | Step 3 |
| 質疑前提 | 質疑某個行為該不該存在、做法對不對（「這個根本不用回報吧」「你們一直在對抗 X」） | Step 4 |
| 改善 | 重構、拆檔、抽共用、重複程式碼、smell、違反程式碼慣例但沒有行為後果 | 不擋合併，標「收進後續票」 |
| 提問 | 問為什麼這樣寫、這是什麼意思，沒有主張錯誤 | 只寫一段回答要點 |
| 風格、文件、原則 | 命名、格式、文件寫法、跨模組原則，沒有行為後果 | 只轉述，標「照文件化原則判斷或另開原則票」 |

沒把握就歸到要求較嚴的那類（質疑前提 ＞ 指出 bug ＞ 改善 ＞ 風格 ＞ 提問），並寫出另一個可能的分類。問句形式的留言特別要看它貼在哪段 code 上：「401 是不是不用回報」貼在 catch 上是質疑前提，不是提問。

## Step 3：指出 bug → 可達性判定

照 `references/reachability.md` 第一節逐步走，判成四種之一：

| 判定 | 條件 | 必附 |
|---|---|---|
| 確認 | 真實流程可達、有實際損害，或確實違反 spec、驗收條件 | 第二節的操作步驟、重現層級、防護為什麼沒擋住、點或一類（一類附掃描結果） |
| 待驗證 | 底層重現了，但實務可達性沒證實 | 已重現到哪一層、缺什麼證據、最小下一步 |
| 撤銷 | 必要操作被證實擋住、沒有其他入口 | 擋住它的防護 `檔案:行號` 與生效時機 |
| 防禦性建議 | 不是使用者會碰到的 bug，但加強有價值 | 一句理由 |

**判成確認後：一個點還是一類**。問題如果來自可以機械搜尋的特徵（某種寫法形狀、某個旗標、某個缺少的測試案例、某個型別），就是「一類」：對整個 diff 掃那一類（跨出 diff 才判得準的就掃整個 repo），列出找到的每一處。只有被點名那一處也要寫「掃過，只有這處」，否則分不出是驗過沒事還是沒看。只掃描、不修。

**要不要實跑 UI**：牽涉 UI 時序、生命週期、遮罩或導航，而程式碼讀不出定論 → 用使用者層 `~/.claude/skills/verify-admin` 或 `verify-client` 的 drive 走真實入口，指令寫成 `cd <wt> && ~/.claude/skills/verify-<app>/scripts/…`（腳本從目前目錄找 repo 根；起 app、port 規則、cleanup 照各自 SKILL.md；不碰 3000、3001）。reviewer 描述了操作或附了影片，就照它走。證據放 `<main>/.claude/verify-evidence/<key>/triage-r<N>/`。跑不起來就判待驗證、寫明卡在哪，不要用直接呼叫 handler 的測試冒充。

**`others-mr` 的證據上限是控制流**：不起 app、不 checkout 對方的分支。控制流已證實可達（入口與防護都有 `檔案:行號`）就能判確認，佐證寫「依程式碼推導，未在 UI 實跑」；只有底層行為成立就判待驗證。落在高風險區、要確認之前想實跑的，在回報裡列出來請使用者決定，不自己跑。

## Step 4：質疑前提 → 追出處

1. 把被質疑的行為講成一句話（例：「401 錯誤要回報 Sentry」「410 是讀取失敗」）
2. 追出處，依序查：spec 與 issue、使用者或 PM 的裁決紀錄（issue 留言）、`docs/adr/` 與 `.claude/reference/`、reviewer 引用的 note 原文。結論三選一：**有出處且涵蓋這個情境**／**有出處但沒涵蓋 reviewer 講的情況**／**找不到出處**（實作時自己推的）
3. 量這個前提撐起多少 code：列出為了它存在的程式碼，對照這些訊號——直接 `setState` 改 query 內部狀態、為了避免自己觸發自己而開的排除條件、越加越多的特例、跨輪在修同一段
4. 給使用者兩案，不自己選：
   - **保留**：回覆要附的出處
   - **推翻**：要拿掉或改的範圍、spec 與驗收清單要改的地方（spec 已凍結就要補 issue 留言；跨票的決定要寫 ADR），以及照「修在哪裡」規則該在哪修

## Step 5：修正輪的檢查（有上一輪才做）

- **上一輪確認的關掉沒**：每筆對照這一輪的修正 diff 和對應測試，標「已關／未關／部分」。已關要看到測試在修正前會紅（實作者的紅轉綠紀錄或自己重跑），而且測試層級不低於確認時的重現層級；只有 hook 測試、但當初是在實際 UI 確認的，算部分
- **範圍外的新 finding 不擋**：新 finding 指向的程式碼不在 `git diff <上一輪 HEAD> HEAD` 範圍內（第一輪就看得到、這輪才報），改善、防禦性建議一律「收進後續票」，風格照 Step 2 的表處理；判成確認的 bug 不自動建議派修，列在回報第一段交使用者決定這張 MR 修還是收進後續票。落在這一輪修正範圍內、判成確認的新 bug 才照常在同一張 MR 修
- **在修上一輪修法**：新 finding 指向的程式碼落在上一輪修正 diff 改過的範圍，而且跟上一輪同一個根因或同一段邏輯 → 標 ⚠，改走 Step 4 追前提，不建議繼續派修

## Step 6：寫報告

寫到 `<main>/.claude/verify-evidence/<key>/review-triage-r<N>.md`。**第一行固定是機器讀的 meta**（mission-band 靠它判斷審查階段的 review-triage 節點），JSON 單行、不換行：

```
<!-- review-triage: {"round":<N>,"head":"<HEAD sha>","notes":[<這次判定涵蓋的 GitLab note id，數字>],"counts":{"confirmed":0,"pending":0,"withdrawn":0,"defensive":0,"premise":0},"warn":false} -->
```

- `notes`：來源是 reviewer 時，列 finding 檔裡所有 note id（包含分類成提問、風格的）；來源是 ai-review 或 others-mr 時是空陣列
- `counts`：確認、待驗證、撤銷、防禦性建議、質疑前提各幾筆
- `warn`：有 ⚠ 時是 true

meta 之後：

1. 輪次、來源、worktree、base、HEAD、finding 檔路徑、是否實跑 UI
2. ⚠ 訊號（有的話）
3. 總表：編號、來源（含 note id）、分類、一句話、判定、重現層級、去向。去向先填「同一張 MR」「後續票（待開）」「不改」；後續票開好後，主對話把「待開」換成票號（例 `#506`）
4. 每筆細節：照 Step 3、Step 4 的「必附」
5. 上一輪確認項的關閉狀態（修正輪才有）
6. 後續票累計：這一輪和前幾輪報告裡去向是後續票的全部列在這裡（編號、一句話、去向），前幾輪已經開票的帶票號，這一輪修掉的拿掉並寫一句原因。這段是 followup 的唯一清單，問「還有哪些 followup」只讀最新一輪的這段

## Step 7：回報主對話

最後一則訊息就是回報，主對話只看得到它：

- 報告路徑、總表、⚠ 訊號原文
- 建議下一步，照判定：

| 判定 | 建議動作 | 回覆 reviewer 的方向（來源是 reviewer 才寫） |
|---|---|---|
| 確認 | 照「修在哪裡」決定位置；同一張 MR 修就先寫跟重現層級一致、修前會紅的測試 | 感謝＋一句話講問題 →「已在 `<commit>` 修正」 |
| 撤銷 | 不改 | 說明原本的設計與流程就收尾，證據不貼進回覆 |
| 防禦性建議、改善 | 收進這張功能票的後續票（原 MR 開出後從原分支切 stacked 分支接著做），不在原 MR 加輪 | 感謝建議 →「已開票處理 #N」 |
| 待驗證 | 先自己補驗證；重現不了再請使用者決定要不要問 reviewer | 結論前只回「感謝，我先重現看看」 |
| 質疑前提 | 停下來，把保留／推翻兩案交給使用者 | 等使用者決定 |
| 提問 | 不改 | 回答要點 |

**修在哪裡**：判成確認、還在這張票的 spec 內 → 同一張 MR（修正輪裡落在這一輪修正範圍外的，照 Step 5 交使用者決定）；改善、防禦性建議 → 這張功能票的後續票；超出 spec、要動到別的模組或共用套件 → 另開票；MR 已核准 → 先問使用者。

**範圍跟著 spec 走**：建議動作會讓這張 MR 改到 spec 沒列的檔案或行為時（包括使用者把收進後續票的項目拉回這張 MR），回報附一段「spec 與驗收清單要同步的地方」：引用 spec 要改的原句、建議改法、驗收清單要不要加條目或改操作。主對話在派修之前改好，先 cp 備份 spec，同輪更新驗收清單的 specMtime。

有 ⚠ 或質疑前提時，回報第一行就寫「先停下來，有前提要使用者決定」（`others-mr` 不適用，見下）。

**來源是 `others-mr` 時改用這張對應**，每筆附一段可以直接貼成留言的草稿：

| 判定 | 報告區塊 | 留言草稿 |
|---|---|---|
| 確認 | 需要修正 | 一句話問題 → 怎麼重現（起始畫面 → 按鈕與輸入 → 時機 → 預期／實際）→ 一句建議 → 佐證（「依程式碼推導，未在 UI 實跑」＋入口與防護的位置） |
| 待驗證 | 想請作者確認 | 提問語氣：「想確認一下：如果使用者 <操作>，<結果> 會不會……？我從 <入口> 看下去，沒找到擋住的地方」 |
| 質疑前提 | 想請作者確認 | 問出處、不下結論：「這裡 <行為> 是依據哪份規格或決定？」 |
| 防禦性建議、改善、風格 | 建議改進 | 標「非阻擋」＋一句理由 |
| 撤銷 | 已檢查、不成立 | 不留言，附擋住它的防護位置 |

另外標出每筆在不在 R1 的高風險區：「想請作者確認」落在高風險區的，合併建議要寫「待作者確認後可合」；一般區的不影響合併建議。

## 不做的事

- 不改程式、不寫測試、不 commit、不發 GitLab 留言
- 不自己再審一次找新 finding；只判定交進來的
- 不把待驗證包裝成確認，也不把未知寫成「不可能」
- 不替使用者決定前提要保留還是推翻
