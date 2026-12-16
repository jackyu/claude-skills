import { describe, expect, test } from 'claude-code/testing'

import type { Mission } from '../types'
import { evaluateMrReadingMapDoneWhen, looksLikeMrReadingMapCommand, mrReadingMapSucceeded, parseMrReadingMapSummary } from './reading-map'

function mission(overrides: Partial<Mission> = {}): Mission {
  return { name: 'demo', flow: 'new-feature', binding: '/repo', createdAt: 0, stage: 3, skips: {}, events: [], ...overrides }
}

const SUCCESS_SUMMARY = '發文 9/9｜補導引 8/8｜地圖 已插入｜首行核對 8/8｜結尾標記 yes'
const RERUN_SUCCESS_SUMMARY = '發文 9/9｜補導引 8/8｜地圖 已更新｜首行核對 8/8｜結尾標記 yes'
const PARTIAL_POST_SUMMARY = '發文 8/9｜補導引 8/8｜地圖 已插入｜首行核對 8/8｜結尾標記 yes'

describe('looksLikeMrReadingMapCommand', () => {
  test('真的在跑 mr-reading-map-publish.sh（非 dry-run）才算', () => {
    expect(looksLikeMrReadingMapCommand('bash ~/.claude/scripts/gitlab/mr-reading-map-publish.sh org/repo 499')).toBe(true)
  })

  test('--dry-run 不算：只印預覽，沒有真的發文', () => {
    expect(looksLikeMrReadingMapCommand('mr-reading-map-publish.sh org/repo 499 --dry-run')).toBe(false)
  })

  test('不相關的指令不算', () => {
    expect(looksLikeMrReadingMapCommand('mr-create.sh org/repo --title x')).toBe(false)
    expect(looksLikeMrReadingMapCommand('cat docs/spec.md')).toBe(false)
  })
})

describe('parseMrReadingMapSummary', () => {
  test('解析出發文、補導引、地圖狀態、結尾標記', () => {
    expect(parseMrReadingMapSummary(`一些前面的 log\n${SUCCESS_SUMMARY}\n`)).toEqual({
      posted: 9,
      postAttempted: 9,
      chainOk: 8,
      chainAttempted: 8,
      mapStatus: '已插入',
      lastLineOk: true,
      text: SUCCESS_SUMMARY,
    })
  })

  test('重跑時地圖欄是「已更新」也解析得出來', () => {
    expect(parseMrReadingMapSummary(RERUN_SUCCESS_SUMMARY)?.mapStatus).toBe('已更新')
  })

  test('結尾標記 no 解析成 false', () => {
    const summary = '發文 9/9｜補導引 8/8｜地圖 已插入｜首行核對 8/8｜結尾標記 no'
    expect(parseMrReadingMapSummary(summary)?.lastLineOk).toBe(false)
  })

  test('stdout 裡沒有這一行摘要：回 undefined（指令還沒跑完、或根本不是這支腳本）', () => {
    expect(parseMrReadingMapSummary('網路斷線，指令中止')).toBeUndefined()
  })
})

describe('mrReadingMapSucceeded', () => {
  test('發文、補導引都全中，地圖不是寫入失敗，結尾標記 yes：成功', () => {
    const summary = parseMrReadingMapSummary(SUCCESS_SUMMARY)
    expect(summary).toBeDefined()
    if (summary === undefined) return
    expect(mrReadingMapSucceeded(summary)).toBe(true)
  })

  test('發文 8/9：不算成功', () => {
    const summary = parseMrReadingMapSummary(PARTIAL_POST_SUMMARY)
    expect(summary).toBeDefined()
    if (summary === undefined) return
    expect(mrReadingMapSucceeded(summary)).toBe(false)
  })

  test('地圖欄是「寫入失敗」：不算成功', () => {
    const summary = parseMrReadingMapSummary('發文 9/9｜補導引 8/8｜地圖 寫入失敗｜首行核對 8/8｜結尾標記 yes')
    expect(summary).toBeDefined()
    if (summary === undefined) return
    expect(mrReadingMapSucceeded(summary)).toBe(false)
  })

  test('結尾標記 no：不算成功', () => {
    const summary = parseMrReadingMapSummary('發文 9/9｜補導引 8/8｜地圖 已插入｜首行核對 8/8｜結尾標記 no')
    expect(summary).toBeDefined()
    if (summary === undefined) return
    expect(mrReadingMapSucceeded(summary)).toBe(false)
  })
})

describe('evaluateMrReadingMapDoneWhen', () => {
  test('沒有 mr-reading-map 事件：not done（只叫過 skill，不會記這個事件）', () => {
    expect(evaluateMrReadingMapDoneWhen(mission(), 0)).toEqual({ done: false })
  })

  test('有事件但標記不成功（dry-run 或發文沒全過都不會記成成功）：not done，detail 是原始摘要', () => {
    const m = mission({
      events: [{ at: 1, kind: 'product', name: 'mr-reading-map', readingMapOk: false, readingMapSummary: PARTIAL_POST_SUMMARY }],
    })
    expect(evaluateMrReadingMapDoneWhen(m, 0)).toEqual({ done: false, detail: PARTIAL_POST_SUMMARY })
  })

  test('事件標記成功：done，沒有 detail', () => {
    const m = mission({ events: [{ at: 1, kind: 'product', name: 'mr-reading-map', readingMapOk: true, readingMapSummary: SUCCESS_SUMMARY }] })
    expect(evaluateMrReadingMapDoneWhen(m, 0)).toEqual({ done: true, detail: undefined })
  })

  test('enteredAt 之前的事件不算（跟其他 doneWhen 的時間窗規則一致）', () => {
    const m = mission({ events: [{ at: 1, kind: 'product', name: 'mr-reading-map', readingMapOk: true }] })
    expect(evaluateMrReadingMapDoneWhen(m, 5).done).toBe(false)
  })
})
