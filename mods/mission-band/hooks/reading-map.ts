// mr-reading-map 節點的純函式層：mr-reading-map-publish.sh 的指令怎麼比對、摘要怎麼解析、
// 這個節點算不算完成。跟 products.ts 裡 mr-create.sh／mr-update.sh 的 looksLikeMrCommand
// 同一套規則，分開放是因為 products.ts 已經貼著 400 行的上限。不碰 $，$ 這層的事件寫入在
// hooks/product-events.ts。
import type { Mission, MissionEvent } from '../types'
import { DRY_RUN_FLAG_PATTERN, type DoneWhenResult } from './products'

const MR_READING_MAP_SCRIPT_PATTERN = /\bmr-reading-map-publish\.sh\b/

/**
 * Bash 指令是不是真的在跑閱讀地圖發布：要跑 mr-reading-map-publish.sh，且不是 --dry-run
 * （dry-run 只印預覽，沒有真的發文，不該算進度）。
 */
export function looksLikeMrReadingMapCommand(command: string): boolean {
  return MR_READING_MAP_SCRIPT_PATTERN.test(command) && !DRY_RUN_FLAG_PATTERN.test(command)
}

export type MrReadingMapSummary = {
  posted: number
  postAttempted: number
  chainOk: number
  chainAttempted: number
  mapStatus: string
  lastLineOk: boolean
  // 摘要那一行的原文，記事件時存起來當 detail；沒成功時顯示給使用者看原因比較清楚。
  text: string
}

// mr-reading-map-publish.sh 成功跑完時印的最後一行摘要，例：
// 「發文 9/9｜補導引 8/8｜地圖 已插入｜首行核對 8/8｜結尾標記 yes」；地圖欄第一次寫入是
// 「已插入」，重跑替換既有區塊是「已更新」，寫入失敗是「寫入失敗」。
const SUMMARY_PATTERN =
  /發文\s*(\d+)\/(\d+)｜補導引\s*(\d+)\/(\d+)｜地圖\s*([^｜]+)｜首行核對\s*\d+\/\d+｜結尾標記\s*(yes|no)/

/** 從 stdout 找出摘要那一行並解析；指令還沒跑完、或根本不是這支腳本的輸出都回 undefined，不猜。 */
export function parseMrReadingMapSummary(stdout: string): MrReadingMapSummary | undefined {
  const match = SUMMARY_PATTERN.exec(stdout)
  if (match === null) return undefined
  const [line, posted, postAttempted, chainOk, chainAttempted, mapStatus, lastLineOk] = match
  return {
    posted: Number(posted),
    postAttempted: Number(postAttempted),
    chainOk: Number(chainOk),
    chainAttempted: Number(chainAttempted),
    mapStatus: (mapStatus ?? '').trim(),
    lastLineOk: lastLineOk === 'yes',
    text: line,
  }
}

const MAP_WRITE_FAILED_STATUS = '寫入失敗'

/**
 * 摘要代表這次發布是不是全部成功：發文、補導引兩個比例都要全中，地圖欄不能是「寫入失敗」
 * （已插入／已更新都算成功，之後腳本改了措辭也一樣——只要不是失敗那個值），結尾標記
 * （重抓 MR 描述確認 marker 還在）要是 yes。這幾項合起來等於腳本自己 exit 0 的條件；
 * PostToolUse(Bash) 的事件拿不到 shell exit code，只能從印出來的摘要反推。
 */
export function mrReadingMapSucceeded(summary: MrReadingMapSummary): boolean {
  return (
    summary.posted === summary.postAttempted &&
    summary.chainOk === summary.chainAttempted &&
    summary.mapStatus !== MAP_WRITE_FAILED_STATUS &&
    summary.lastLineOk
  )
}

function latestMrReadingMapEvent(mission: Mission, enteredAt: number): MissionEvent | undefined {
  const matches = mission.events.filter(event => event.at >= enteredAt && event.kind === 'product' && event.name === 'mr-reading-map')
  return matches.at(-1)
}

/**
 * mr-reading-map 節點的完成條件：真的跑過一次 mr-reading-map-publish.sh（非 dry-run）
 * 且摘要顯示全部成功才算 done。只叫過 /mr-reading-map skill、只跑過 --dry-run 預覽、或
 * 跑了但沒全部成功（例如發文 8/9），都不會記出一筆成功的事件，done 維持 false。
 */
export function evaluateMrReadingMapDoneWhen(mission: Mission, enteredAt: number): DoneWhenResult {
  const event = latestMrReadingMapEvent(mission, enteredAt)
  if (event === undefined) return { done: false }
  const done = event.readingMapOk === true
  return { done, detail: done ? undefined : event.readingMapSummary }
}
