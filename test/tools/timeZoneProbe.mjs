// timeZoneProbe.mjs — 時區探針:於本行程之主機時區(環境變數 TZ)以固定一組輸入呼叫本套件接受時刻字串之入口,輸出 JSON
//
// unit-extract-time-zone 以子行程於多個時區執行本檔,比對各區結果相同(語意固定者不得隨主機時區而異)。
// 直接執行:node test/tools/timeZoneProbe.mjs <暫存資料夾>(只寫該資料夾內之核心狀態與處置帳夾具;不連網、不呼叫 AI)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { memStore } from './captureForTest.mjs'
import { createCoreStore } from '../../src/stores/coreStore.mjs'
import { emptyState } from '../../src/stores/coreState.mjs'
import { coreVersionsByProvenance } from '../../src/ops/coreVersionsByProvenance.mjs'
import { applyCoreStockFix, readCoreStockLedger } from '../../src/standards/stockFix.mjs'
import { extractHoldDeadlineOf } from '../../src/stores/extractHolds.mjs'

/** 餵給各入口之同一組輸入(帶時差者與不帶時差者) */
export const TIME_INPUTS = Object.freeze([
    '2026-11-08T10:00:00+08:00', '2026-11-08T02:00:00Z', '2026-11-08T02:00:00.500Z', '2026-11-07T21:00:00-05:00',
    '2026-11-08T10:00:00', '2026-11-08', '2026-11-08T10:00:00+0800', '2026-02-30T00:00:00Z',
])

// 拒收者記訊息開頭(拒在哪一個參數、哪一道檢查;載入或讀檔之其他錯誤不會與之同形)
const tried = async (fn) => {
    try {
        return await fn()
    }
    catch (e) {
        return `ERR ${String(e.message).slice(0, 40)}`
    }
}

/**
 * 於本行程之時區跑各入口
 *
 * @param {String} dir 輸入暫存資料夾(寫入核心狀態與處置帳夾具)
 * @returns {Promise} 回傳 Promise，resolve 回傳 { offsets:[一月之偏移, 七月之偏移], versions:無條件時之版本, entries:{ 輸入: 各入口之結果 } }
 * @example
 * need test in nodejs.
 */
export async function probeTimeEntries(dir) {
    const dirs = { core: path.join(dir, 'core'), coreState: path.join(dir, 'core'), state: path.join(dir, 'state') }
    for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true })
    // 版本之寫入時刻:v1 帶 +08:00(＝02:00Z)、v2 不帶時差之手改舊值(依主機時區解讀者在各區落在不同時刻)、v3 帶 Z(03:00Z)
    const state = emptyState({ coreId: 'core-t', concept: '時' })
    state.changelog = [['2026-11-08T10:00:00+08:00', 1], ['2026-11-08T05:00:00', 2], ['2026-11-08T03:00:00Z', 3]]
        .map(([at, version]) => ({ version, at, mode: 'delta', batch: [], produced: { v: 1, stamp: null, stage: 'extract', seat: null, provider: null, pkg: 'w-demo@1.0.0', at } }))
    createCoreStore({ dir: dirs.coreState }).save('core-t', state, { expectRev: null })
    const stores = { notes: memStore([]), cores: memStore([{ id: 'core-t', concept: '時', version: 3, file: path.join(dirs.core, 'core-t.md'), status: 'active' }]), relations: memStore([]), holds: memStore([]) }
    const ledger = path.join(dir, 'stock-fix.jsonl')
    const rows = [['r1', '2026-11-08T10:00:00+08:00'], ['r2', '2026-11-08T01:00:00Z']].map(([id, at]) => ({ at, object: 'hold', id: `core:${id}:ES1`, stds: ['ES1'], before: { hold: null }, hold: `core:${id}:ES1` }))
    fs.writeFileSync(ledger, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8')

    const versionsOf = async (cond) => (await coreVersionsByProvenance(stores, { dirs, ...cond })).map((x) => x.version).join(',')
    const entries = {}
    for (const v of TIME_INPUTS) {
        entries[v] = {
            since: await tried(() => versionsOf({ since: v })),
            until: await tried(() => versionsOf({ until: v })),
            ledgerSince: await tried(() => readCoreStockLedger(ledger, { since: v }).map((x) => x.id).join(',')),
            applyAt: await tried(async () => (await applyCoreStockFix({ stores, dirs }, { items: [] }, { at: v, ledgerFile: ledger })).at),
            deadline: await tried(() => extractHoldDeadlineOf(v)),
        }
    }
    return {
        offsets: [new Date(Date.UTC(2026, 0, 15)).getTimezoneOffset(), new Date(Date.UTC(2026, 6, 15)).getTimezoneOffset()],
        versions: await versionsOf({}),
        entries,
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    probeTimeEntries(process.argv[2]).then((r) => process.stdout.write(JSON.stringify(r)))
}
