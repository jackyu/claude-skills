// hooks/review-stage.ts 的純函式接到 $：glab api 同步（MR 狀態／核准／討論）、git 查本機與
// 遠端分支的 HEAD、本機回覆偵測怎麼寫回任務。跟 register.tsx 分開放，讓 register.tsx 專心做
// hook 註冊（products.ts 已經 399 行，新邏輯不往那裡疊）。
import type { EngineInterface } from 'claude-code'

import { NEW_FEATURE_FLOW } from '../flows/new-feature'
import type { Mission, MissionReview } from '../types'
import { tryParseJson } from './products'
import { findBoundMission, issueIidForMission, REVIEW_STAGE_ID, stageAt } from './model'
import { ownProjectPathOf } from './product-events'
import {
  applyReviewSync,
  approvedFrom,
  descriptionRegressionShaFrom,
  classifyDiscussion,
  discussionReplyMatch,
  markDiscussionRepliedLocally,
  mentionsDiscussionNotes,
  mrIidFromSearch,
  mrStateFrom,
  targetBranchFrom,
  targetDriftSuffix,
  type RawReviewDiscussion,
  resolveMrIid,
  type ReviewSyncSnapshot,
  usernameFrom,
} from './review-stage'
import { currentBinding, loadMissions, mutate } from './store'

const GLAB_TIMEOUT_MS = 15_000
const GIT_TIMEOUT_MS = 10_000

async function glabJson($: EngineInterface, argv: readonly string[], cwd: string): Promise<unknown | undefined> {
  const result = await $.process.run(argv, { cwd, timeoutMs: GLAB_TIMEOUT_MS })
  if (result.exitCode !== 0) return undefined
  return tryParseJson(result.stdout)
}

const DISCUSSIONS_PAGE_SIZE = 100
const DISCUSSIONS_PAGE_CAP = 10

/**
 * 討論列表要分頁抓完，不是只抓第一頁就當作全部——per_page=100 剛好卡在 100 筆的 MR
 * 會被靜默截斷，漏掉的討論可能剛好是還沒回的那幾則。頁數上限 10（最多 1000 筆）純粹
 * 防呆，正常不會碰到；某一頁讀失敗（exitCode 非 0 或不是陣列）整個回 undefined，呼叫端
 * 當同步失敗處理，不要用「讀到一半」的不完整清單覆蓋掉舊資料。
 */
async function fetchAllDiscussions($: EngineInterface, projectToken: string, mrIid: string, cwd: string): Promise<unknown[] | undefined> {
  const all: unknown[] = []
  for (let page = 1; page <= DISCUSSIONS_PAGE_CAP; page += 1) {
    const json = await glabJson($, ['glab', 'api', `projects/${projectToken}/merge_requests/${mrIid}/discussions?per_page=${DISCUSSIONS_PAGE_SIZE}&page=${page}`], cwd)
    if (!Array.isArray(json)) return undefined
    all.push(...json)
    if (json.length < DISCUSSIONS_PAGE_SIZE) break
  }
  return all
}

const RESOLVE_BASE_TIMEOUT_MS = 20_000

/** 用 resolve-base-branch.sh 照 issue milestone 算現在該用的 base；讀不到就回 undefined，不擋同步。 */
async function resolvedBaseBranch($: EngineInterface, projectPath: string, issueIid: string, cwd: string): Promise<string | undefined> {
  try {
    const result = await $.process.run(
      ['bash', '-c', '"$HOME/.claude/scripts/gitlab/resolve-base-branch.sh" "$0" "$1" --repo "$2"', projectPath, issueIid, cwd],
      { cwd, timeoutMs: RESOLVE_BASE_TIMEOUT_MS },
    )
    if (result.exitCode !== 0) return undefined
    const branch = result.stdout.trim()
    return branch === '' ? undefined : branch
  } catch {
    return undefined
  }
}

export type ReviewSyncOutcome = { ok: true; text: string; merged: boolean } | { ok: false; text: string }

/**
 * `/mission-review` 的核心：打 glab api 同步 MR 狀態／核准／討論，寫回 mission.review，
 * 回一句摘要文字。任何一步失敗（glab 掛了、approvals／自己帳號讀不到、讀不到專案路徑）
 * 都只回錯誤文字、完全不寫 store——approvals 讀失敗不能當「沒人核准」處理，自己的帳號
 * 讀失敗也不能用 undefined 硬分類討論（會把自己發的 note 誤判成別人的）。自己的帳號只在
 * 還沒快取過時才查一次（selfUsername）。成功之後順手刷新一次本機／遠端 HEAD，不等下一個
 * Bash 或 turn.complete，不然同步完 reverify／push-fix 節點還是舊資料。
 */
export async function syncReview($: EngineInterface, binding: string, now: number): Promise<ReviewSyncOutcome> {
  const bound = findBoundMission(await loadMissions($), binding)
  if (bound === undefined) return { ok: false, text: '這裡沒有綁定任務' }
  const [missionName, mission] = bound

  if (stageAt(NEW_FEATURE_FLOW, mission.stage).id !== REVIEW_STAGE_ID) return { ok: false, text: '還沒到審查階段' }

  // ownProjectPath 要先問出來：舊任務的 mr 事件沒帶 mrIid，resolveMrIid 要靠它從資產清單
  // 篩出「這個專案自己的」MR 網址，不然會誤認別的專案的 MR（見 hooks/review-stage.ts）。
  const ownProjectPath = await ownProjectPathOf($)
  const mrIid = await resolveMrIidWithFallback($, mission, ownProjectPath)
  if (mrIid === undefined) return { ok: false, text: '還沒偵測到 MR' }
  if (ownProjectPath === undefined) return { ok: false, text: '讀不到這個 repo 的 GitLab 專案路徑' }
  const projectToken = encodeURIComponent(ownProjectPath)
  const cwd = mission.worktreePath ?? (await $.session.root())

  let mrJson: unknown
  let approvalsJson: unknown
  let rawDiscussions: unknown[] | undefined
  try {
    mrJson = await glabJson($, ['glab', 'api', `projects/${projectToken}/merge_requests/${mrIid}`], cwd)
    approvalsJson = await glabJson($, ['glab', 'api', `projects/${projectToken}/merge_requests/${mrIid}/approvals`], cwd)
    rawDiscussions = await fetchAllDiscussions($, projectToken, mrIid, cwd)
  } catch (error) {
    return { ok: false, text: `同步失敗：glab api 執行出錯：${String(error)}` }
  }

  const mrState = mrStateFrom(mrJson)
  if (mrState === undefined) return { ok: false, text: '同步失敗：glab api 讀不到這個 MR' }
  if (approvalsJson === undefined) return { ok: false, text: '同步失敗：glab api 讀不到核准狀態' }
  if (rawDiscussions === undefined) return { ok: false, text: '同步失敗：glab api 讀不到討論列表' }

  let selfUsername = mission.review?.selfUsername
  if (selfUsername === undefined) {
    let userJson: unknown
    try {
      userJson = await glabJson($, ['glab', 'api', 'user'], cwd)
    } catch (error) {
      return { ok: false, text: `同步失敗：glab api 讀不到自己的帳號：${String(error)}` }
    }
    selfUsername = usernameFrom(userJson)
    if (selfUsername === undefined) return { ok: false, text: '同步失敗：glab api 讀不到自己的帳號' }
  }

  const discussions = rawDiscussions
    .map(raw => classifyDiscussion(raw as RawReviewDiscussion, selfUsername))
    .filter((d): d is NonNullable<ReturnType<typeof classifyDiscussion>> => d !== undefined)

  // followup 節點合併後也要分流提示，所以不只 MR 還開著才算基準分支；查不到就退回上次存的值，
  // 不要用 undefined 蓋掉已經查到過的快取（跟 maybeRefreshReviewHeads 查不到 git 不清空快取同一套原則）。
  const issueIid = issueIidForMission(missionName, mission)
  const resolvedBase = issueIid === undefined ? mission.review?.resolvedBaseBranch : (await resolvedBaseBranch($, ownProjectPath, issueIid, cwd)) ?? mission.review?.resolvedBaseBranch
  const targetBranch = targetBranchFrom(mrJson) ?? mission.review?.targetBranch

  const snapshot: ReviewSyncSnapshot = {
    mrState,
    approved: approvedFrom(approvalsJson),
    selfUsername,
    descriptionRegressionSha: descriptionRegressionShaFrom(mrJson),
    targetBranch,
    resolvedBaseBranch: resolvedBase,
    discussions,
  }

  let nextReview: MissionReview | undefined
  await mutate($, missions => {
    const bound2 = findBoundMission(missions, binding)
    if (bound2 === undefined) return missions
    const [name, m] = bound2
    nextReview = applyReviewSync(m.review, snapshot, now)
    return {
      ...missions,
      [name]: {
        ...m,
        review: nextReview,
        events: [...m.events, { at: now, kind: 'product' as const, name: 'review-sync', round: nextReview.round }].slice(-300),
      },
    }
  })

  const review = nextReview ?? applyReviewSync(mission.review, snapshot, now)
  const feedbackCount = discussions.filter(d => d.isFeedback).length
  const awaitingCount = discussions.filter(d => d.isFeedback && !d.resolved && !d.lastBySelf).length
  const closedSuffix = mrState === 'closed' ? `｜MR 已關閉沒合併，用 /mission-finish ${mission.name} --force 收尾` : ''
  const driftSuffix = targetDriftSuffix(mrState, targetBranch, resolvedBase)
  const text = `MR ${mrState}｜${review.approved === true ? '已核准' : '未核准'}｜${feedbackCount} 則回饋討論｜${awaitingCount} 則待回｜第 ${review.round} 輪${closedSuffix}${driftSuffix}`

  await maybeRefreshReviewHeads($, binding)
  return { ok: true, text, merged: mrState === 'merged' }
}

/** 本機 HEAD 跟遠端上游（`@{u}`）的 HEAD；上游名稱可能跟本機分支名不同，不能用 origin/<本機分支名> 猜。 */
async function currentHeads($: EngineInterface, cwd: string): Promise<{ local?: string; remote?: string } | undefined> {
  try {
    const headResult = await $.process.run(['git', 'rev-parse', 'HEAD'], { cwd, timeoutMs: GIT_TIMEOUT_MS })
    if (headResult.exitCode !== 0) return undefined
    const local = headResult.stdout.trim()

    // detached HEAD 或沒設上游都會讓這支指令非 0 退出；兩種情況都當「遠端未知」，
    // 不去猜 origin/<本機分支名>——上游名稱可能跟本機分支名不一樣。
    const upstreamResult = await $.process.run(['git', 'rev-parse', '@{u}'], { cwd, timeoutMs: GIT_TIMEOUT_MS })
    return { local, remote: upstreamResult.exitCode === 0 ? upstreamResult.stdout.trim() : undefined }
  } catch {
    return undefined
  }
}

/**
 * push-fix 節點要比對的本機／遠端 HEAD；只在審查階段、且已經同步過一次（mission.review
 * 存在）才查——離開審查階段不用再查，還沒進審查也沒有 round 基準可比；查不到（git 失敗、
 * worktree 目錄不見了）就放過，不清空既有的快取值。
 */
export async function maybeRefreshReviewHeads($: EngineInterface, binding: string): Promise<void> {
  const bound = findBoundMission(await loadMissions($), binding)
  if (bound === undefined || bound[1].review === undefined) return
  if (stageAt(NEW_FEATURE_FLOW, bound[1].stage).id !== REVIEW_STAGE_ID) return
  const [, mission] = bound

  const cwd = mission.worktreePath ?? (await $.session.root())
  const heads = await currentHeads($, cwd)
  if (heads === undefined) return

  await mutate($, missions => {
    const bound2 = findBoundMission(missions, binding)
    if (bound2 === undefined || bound2[1].review === undefined) return missions
    const [name, m] = bound2
    const review = m.review
    if (review === undefined || (review.localHead === heads.local && review.remoteHead === heads.remote)) return missions
    return { ...missions, [name]: { ...m, review: { ...review, localHead: heads.local, remoteHead: heads.remote } } }
  })
}

/** 目前 HEAD 所在分支的名稱；detached HEAD、git 失敗或拿不到都回 undefined，不猜。 */
async function currentBranchName($: EngineInterface, cwd: string): Promise<string | undefined> {
  try {
    const result = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeoutMs: GIT_TIMEOUT_MS })
    if (result.exitCode !== 0) return undefined
    const branch = result.stdout.trim()
    return branch === '' || branch === 'HEAD' ? undefined : branch
  } catch {
    return undefined
  }
}

/** resolveMrIid 的兩個來源都空時，退路用目前分支名查 GitLab 的 source_branch 搜尋；查不到分支、glab 失敗或丟例外都回 undefined，不 throw。 */
export async function resolveMrIidWithFallback($: EngineInterface, mission: Mission, ownProjectPath: string | undefined): Promise<string | undefined> {
  const resolved = resolveMrIid(mission, ownProjectPath)
  if (resolved !== undefined) return resolved
  if (ownProjectPath === undefined) return undefined

  const cwd = mission.worktreePath ?? (await $.session.root())
  const branch = await currentBranchName($, cwd)
  if (branch === undefined) return undefined

  const projectToken = encodeURIComponent(ownProjectPath)
  const query = `projects/${projectToken}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=created_at&sort=desc`
  try {
    const result = await $.process.run(['glab', 'api', query], { cwd, timeoutMs: GLAB_TIMEOUT_MS })
    if (result.exitCode !== 0) {
      $.ui.log(`mission-band: 用分支「${branch}」查 MR 失敗：glab exit ${result.exitCode}`)
      return undefined
    }
    return mrIidFromSearch(tryParseJson(result.stdout))
  } catch (error) {
    $.ui.log(`mission-band: 用分支「${branch}」查 MR 時 glab 執行出錯：${String(error)}`)
    return undefined
  }
}

/**
 * 成功發出一則討論回覆（glab api POST 到 discussions/<id>/notes，見
 * hooks/review-stage.ts 的 discussionReplyMatch）就把那個討論記成「最後一則是自己」，
 * 不用等下一次 /mission-review 同步；被拒絕執行、出錯、或 --dry-run 都不算。
 */
export async function maybeRecordDiscussionReply($: EngineInterface, binding: string, command: string, ranSuccessfully: boolean): Promise<void> {
  if (!ranSuccessfully || !mentionsDiscussionNotes(command)) return
  const bound = findBoundMission(await loadMissions($), binding)
  if (bound === undefined || bound[1].review === undefined) return

  const ownProjectPath = await ownProjectPathOf($)
  const mrIid = await resolveMrIidWithFallback($, bound[1], ownProjectPath)
  if (mrIid === undefined) return

  const discussionId = discussionReplyMatch(command, mrIid, ownProjectPath)
  if (discussionId === undefined) return

  await mutate($, missions => {
    const bound2 = findBoundMission(missions, binding)
    if (bound2 === undefined || bound2[1].review === undefined) return missions
    const [name, m] = bound2
    return { ...missions, [name]: { ...m, review: markDiscussionRepliedLocally(m.review as MissionReview, discussionId) } }
  })
}
