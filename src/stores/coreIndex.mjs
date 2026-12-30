// coreIndex.mjs — 一輪建立一次之索引(內部共用件):(scope, 正規化鍵) → 主核心、筆記 → 觸及之衝突邊
//
// 【為何】「此記錄是否為主核心」須比對全部核心記錄、「此核心觸及哪些衝突邊」須走訪全部邊;逐核心問之即為平方走訪(核心數千個時,一輪之選題、
//   無 AI 維護與符合度掃描即達數分鐘)。一次要問許多核心者先建索引;只問一次者用 conceptSelection 之 coreForKey、isPrimaryCore。
// 【結果相同】同鍵之核心、同筆記之邊皆依輸入之序收集:主核心於查詢時以同一比較式(primaryOrder)取第一,邊依原次序給出——與逐筆比對全部者相同。
// 【不跨越寫入】索引是建立當下之值:其後增刪核心、改版次或改邊者須重建。主核心之索引一律於同步之篩選前就地建立,不存於他處;
//   衝突邊於一輪之內不變,一輪建一份。
// 【層序】conceptSelection 取用本檔之比較式,本檔不反向匯入;已併入他核心者由呼叫端以 liveCoresOf 先濾。

import { normalizeConcept, cmp } from '../core/capturePackage.mjs'
import { cmpTime } from '../core/readValues.mjs'

/**
 * 主核心之先後:version 降冪 → noteCount 降冪 → updatedAt 降冪 → id 升冪
 *
 * @param {Object} a 輸入核心記錄
 * @param {Object} b 輸入核心記錄
 * @returns {Number} 回傳排序值(負＝a 在前)
 */
export function primaryOrder(a, b) {
    return (b.version || 0) - (a.version || 0) ||
        (b.noteCount || 0) - (a.noteCount || 0) ||
        cmpTime(b.updatedAt, a.updatedAt) ||
        cmp(String(a.id || ''), String(b.id || ''))
}

/**
 * 建立主核心之索引
 *
 * @param {Array} live 輸入現存之核心記錄(conceptSelection 之 liveCoresOf 之產出)
 * @returns {Object} 回傳 { coreOf:(scope, 鍵)=>記錄|null(同 coreForKey), isPrimary:(記錄)=>Boolean(同 isPrimaryCore) }
 */
export function primaryIndexOf(live) {
    const byScope = new Map()
    for (const c of live) {
        const scope = c.scope || 'concept'
        if (!byScope.has(scope)) byScope.set(scope, new Map())
        const byKey = byScope.get(scope)
        const key = normalizeConcept(c.concept)
        if (byKey.has(key)) byKey.get(key).push(c)
        else byKey.set(key, [c])
    }
    const coreOf = (scope, key) => {
        const list = byScope.get(scope)?.get(key)
        return list ? list.slice().sort(primaryOrder)[0] : null
    }
    return {
        coreOf,
        isPrimary: (c) => !!c && coreOf(c.scope || 'concept', normalizeConcept(c.concept))?.id === c.id,
    }
}

/** 各輪環境之 概念名 → 正規化鍵 */
const keysByEnv = new WeakMap()

/**
 * 概念名之正規化鍵,同一輪內同名只算一次(逐核心寫入時須於全部核心中找同鍵者;字形折疊逐次重算甚慢)
 *
 * @param {Object} env 輸入本輪之環境(備忘之範圍;另一輪另起)
 * @param {*} concept 輸入概念名
 * @returns {String} 回傳鍵(同 normalizeConcept)
 */
export function conceptKeyIn(env, concept) {
    if (!keysByEnv.has(env)) keysByEnv.set(env, new Map())
    const keys = keysByEnv.get(env)
    if (!keys.has(concept)) keys.set(concept, normalizeConcept(concept))
    return keys.get(concept)
}

/**
 * 建立邊之索引
 *
 * @param {Array} edges 輸入關聯邊({ id, from, to })
 * @returns {Function} 回傳 (筆記 id 之集合或陣列) => 觸及其中任一者之邊(各一次,依輸入之序)
 */
export function edgesTouchingOf(edges) {
    const byNote = new Map()
    edges.forEach((e, i) => {
        for (const nid of [e?.from, e?.to]) {
            if (byNote.has(nid)) byNote.get(nid).push(i)
            else byNote.set(nid, [i])
        }
    })
    return (nids) => [...new Set([...nids].flatMap((nid) => byNote.get(nid) || []))].sort((a, b) => a - b).map((i) => edges[i])
}

export default { primaryOrder, primaryIndexOf, conceptKeyIn, edgesTouchingOf }
