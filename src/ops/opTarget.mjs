// opTarget.mjs — 維運函數(regenCore、rollbackCore)以概念名選對象之唯一判定(內部小件,不列入主入口)
//
// 【為何須一份】同一概念可有兩個以上之核心(概念層與類別層同名、尚未併入之分身),主核心依記錄之版本、篇數、更新時刻選出;重練刪去記錄、回退降低版本,
//   主從隨之改變——重送同一指令時若只重新選主核心,動到的是另一個核心。
// 【判定之序】兩函數同一序(抓取套件之 resendTargetOf,四套件同一份;本件只判各核心之狀態);①有數個者先續作時刻最新者(時刻無法換算者排最後,同時刻依 id):
//   ①前次未完成者 → 續作它(重練:意圖未標 done;回退:末筆沿革為 rollback,而投影未完成之標記仍在,或有登錄時刻不晚於該次回退之待判未結案);
//   ②前次已完成而管線尚未消化者 → 不動任何核心(只有重練有此態:意圖已標 done 而仍在意圖檔內);
//   ③以上皆無 → 主核心(概念層先於類別層;stores/conceptSelection 之 coreForKey)。
// 【判不出者停下】回退之①須讀各同鍵核心之狀態、標記與待判;讀不到而可能是未完成者,不當成已完成而改做另一個核心。

import { msOfTimeTZ, normalizeConcept, oneline, resendTargetOf } from '../core/capturePackage.mjs'
import { coreForKey, liveCoresOf } from '../stores/conceptSelection.mjs'
import { hasDirty } from '../stores/coreResume.mjs'
import { coreHoldsToCloseOf } from '../stores/extractHolds.mjs'

/** ③主核心:概念層先於類別層;無則 null */
const primaryOf = (cores, key) => coreForKey(cores, 'concept', key) || coreForKey(cores, 'category', key)

/**
 * 重練之對象(檔頭【判定之序】);時刻取意圖之 at(記意圖之時刻)
 *
 * @param {Array} cores 輸入核心記錄陣列
 * @param {String} key 輸入正規化後之概念鍵
 * @param {Object} intents 輸入重練意圖 { [核心 id]: 意圖 }(readRegenIntents 之 cores)
 * @returns {Object|null} 回傳 { mode:'resume'|'done'|'fresh', id, rec:核心記錄或 null(記錄已刪者) };找不到為 null
 * @example
 * const cores = [{ id: 'b', concept: '甲', scope: 'category', version: 1 }]
 * console.log(regenTargetOf(cores, '甲', { a: { key: '甲', done: true } }).mode, regenTargetOf(cores, '甲', {}).id)
 * // => done b
 */
export function regenTargetOf(cores, key, intents) {
    const mine = Object.keys(intents).filter((id) => intents[id].key === key)
    const t = resendTargetOf(mine.map((id) => ({ id, state: intents[id].done === true ? 'done' : 'undone', at: intents[id].at })), primaryOf(cores, key))
    if (!t) return null
    const { id } = t.item
    return { mode: t.mode, id, rec: t.mode === 'fresh' ? t.item : cores.find((c) => c.id === id) || null }
}

/**
 * 一核心前次回退之未完成部分:投影未完成之標記、登錄時刻不晚於該次回退之待判;時刻無法比較之待判另列(分不出登錄於回退之前或之後)
 *
 * @param {Object} env 輸入 { aux(coreAuxDirs 之產物), holds(待判集合) }
 * @param {String} id 輸入核心 id
 * @param {Object} cur 輸入該核心狀態之載入結果(核心狀態庫 load 之產物)
 * @returns {Promise} 回傳 Promise,resolve 回傳 { last(該次回退之沿革), undone:Boolean, left:Array, unread:Array };確定沒有回退者為 null
 * @throws {Error} 標記或待判讀不到,或狀態檔不可用而尚有標記或待判(可能是未完成之回退)時拋出
 */
async function rollbackLeftOf(env, id, cur) {
    const last = cur.state?.changelog?.at(-1)
    if (cur.status === 'missing' || (cur.status === 'ok' && !(last?.mode === 'rollback' && last.version === cur.state.version))) return null
    const undone = hasDirty(env.aux, id)
    const holds = await coreHoldsToCloseOf(env.holds, id).catch((e) => {
        throw new Error(`待判讀不到（${oneline(e?.message, 160)}）`, { cause: e })
    })
    if (cur.status !== 'ok') {
        if (!undone && !holds.length) return null
        throw new Error(`同名之核心 ${id} 之狀態檔不是可寫之正常狀態（${cur.status}${cur.error ? `：${cur.error}` : ''}）`)
    }
    const gapOf = (h) => msOfTimeTZ(h.at) - msOfTimeTZ(last.at)
    return { last, undone, left: holds.filter((h) => gapOf(h) <= 0), unread: holds.filter((h) => Number.isNaN(gapOf(h))) }
}

/**
 * 回退之對象(檔頭【判定之序】);有多個未完成者取回退時刻最新者
 *
 * @param {Array} cores 輸入核心記錄陣列
 * @param {String} key 輸入正規化後之概念鍵
 * @param {Object} env 輸入 { store(核心狀態庫), aux, holds }
 * @returns {Promise} 回傳 Promise,resolve 回傳 { mode, rec(核心記錄), cur(其狀態之載入結果), … }——mode 為 'resume'(續作;另有 last、undone、left、unread)、
 *   'blocked'(可能有未完成之回退而讀不到;另有 why)或 'fresh'(主核心;另有 unread);找不到為 null
 * @example
 * need test in nodejs.
 *
 * const t = await rollbackTargetOf(cores, '甲', { store, aux, holds })
 */
export async function rollbackTargetOf(cores, key, env) {
    const primary = primaryOf(cores, key)
    if (!primary) return null
    const list = []
    let fresh = null
    for (const rec of liveCoresOf(cores).filter((c) => normalizeConcept(c.concept) === key)) {
        const cur = env.store.load(rec.id)
        let x = null
        let why = null
        try {
            x = await rollbackLeftOf(env, rec.id, cur)
        }
        catch (e) {
            why = e.message
        }
        const undone = !!x && (x.undone || x.left.length > 0)
        list.push({ id: rec.id, at: x?.last.at, state: why !== null ? 'unknown' : (undone ? 'undone' : 'none'), found: { rec, cur, ...(why !== null ? { why } : x) } })
        if (rec === primary) fresh = { mode: 'fresh', rec, cur, unread: x?.unread ?? [] }
    }
    const t = resendTargetOf(list, null)
    // 判不出者停下;主核心之狀態檔不可用者由呼叫端以其狀態拒絕
    if (t?.mode === 'resume' || (t?.mode === 'blocked' && fresh.cur.status === 'ok')) return { mode: t.mode, ...t.item.found }
    return fresh
}

export default { regenTargetOf, rollbackTargetOf }
