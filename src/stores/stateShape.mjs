// stateShape.mjs — 核心狀態檔之形狀(stores 層):每一個當成鍵、文字、列舉或清單使用之欄位及其型別,與嚴格驗形
//
// 【內部共用件】只供 stores/coreState 之 normalizeState 與測試呼叫,不掛入入口、不承諾介面。
// 【驗什麼】渲染、狀態摘要、不變式與各流程實際讀取之欄位:型別錯者會拋錯、渲染成錯文或使比對悄悄落空,故載入時即拒(壞檔:以上一版還原、隔離)。
//   新增讀取之欄位須同時列入本表——測試以記錄讀取路徑之替身核對兩者。
// 【不驗什麼】缺鍵與 null(下游皆視為空;舊碼寫出者缺後加之鍵)、列舉之值(只驗型別)、條目以外之自由欄位(產出鏈、套用計數)。
// 【文字與鍵】自由文字收字串與數字(兩者皆可原樣呈現);當成鍵或列舉者只收字串。
// 【待審之操作】op 為模型所給之操作:寫入前其呈現欄位已轉為文字(pendingOpTextsOf);內容欄(text、conditions、sides 等)於裁決時由套用端正規化,不在此列。

import isobj from 'wsemi/src/isobj.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import { textListOf as strs } from '../core/capturePackage.mjs'

const given = (v) => v !== undefined && v !== null
const isText = (v) => typeof v === 'string' || Number.isFinite(v)

/** 單值與字串清單之型別:{ ok:(值)=>Boolean, what:不合時之說明 } */
const LEAF = {
    key: { ok: (v) => typeof v === 'string', what: '應為字串' },
    text: { ok: isText, what: '應為文字' },
    num: { ok: Number.isFinite, what: '應為數值' },
    flag: { ok: (v) => typeof v === 'boolean', what: '應為布林值' },
    loose: { ok: (v) => isText(v) || (isarr(v) && v.every(isText)), what: '應為文字或文字清單' }, // 模型常把單值寫成字串而非陣列
}
const leaf = (kind) => Object.freeze({ kind })
const KEY = leaf('key')
const TEXT = leaf('text')
const NUM = leaf('num')
const FLAG = leaf('flag')
const LOOSE = leaf('loose')
const TEXTS = leaf('texts') // 字串清單
const listOf = (of) => Object.freeze({ kind: 'list', of })
const mapOf = (of) => Object.freeze({ kind: 'map', of })
/** 物件:在場者須為物件 */
const rec = (of) => Object.freeze({ kind: 'rec', of })
/** 必為物件(清單之元素;缺之亦不合) */
const must = (of) => Object.freeze({ kind: 'must', of })

const EVIDENCE = rec({ level: TEXT, basis: TEXT, trace: TEXT })
/** 條目(主張、爭議、參數、待解問題)之共同欄位:含不分種類讀取者——終態之列與推估取其有者為名(text、name、question)、不變式看有無各方(sides) */
const ITEM = {
    id: KEY,
    text: TEXT,
    name: TEXT,
    question: TEXT,
    sides: listOf(must({ position: TEXT, basis: TEXT, conditions: TEXTS, claims: TEXTS, sources: TEXTS, evidence: EVIDENCE })),
    status: KEY,
    statusNote: TEXT,
    validPeriod: TEXT,
    supersededBy: KEY,
    mergedInto: KEY,
    retractReason: KEY,
    sources: TEXTS,
    evidence: EVIDENCE,
    addedIn: NUM,
    history: listOf(must({ version: NUM, at: TEXT, op: KEY, note: TEXT, before: rec({}) })),
}

/**
 * 狀態檔各欄位之形狀(頂層之版本、序號、時刻與概念名由 normalizeState 另驗)
 *
 * @type {Object}
 */
export const STATE_SHAPE = Object.freeze({
    claims: listOf(must({ ...ITEM, kind: KEY, facet: TEXT, period: TEXT, critique: TEXT, basis: TEXT, conditions: TEXTS, pros: TEXTS, cons: TEXTS, splitInto: TEXTS })),
    disputes: listOf(must({
        ...ITEM,
        note: TEXT,
        doubt: rec({ reason: TEXT, note: TEXT, at: TEXT, op: KEY, claim: KEY, version: NUM, count: NUM }),
    })),
    parameters: listOf(must({ ...ITEM, value: TEXT, conditions: TEXT, period: TEXT, snapshot: FLAG, claim: KEY })),
    questions: listOf(must({ ...ITEM, resolution: TEXT })),
    related: TEXTS,
    pendingReview: listOf(must({
        op: must({ op: KEY, id: KEY, into: KEY, by: KEY, ref: TEXT, reason: TEXT, from: LOOSE, sources: TEXTS }),
        sources: TEXTS,
        reason: TEXT,
        at: TEXT,
        lastAt: TEXT,
        version: NUM,
        tries: NUM,
        es9Tries: NUM,
    })),
    consumed: TEXTS,
    skipped: listOf(must({ note: KEY, reason: TEXT, version: NUM })),
    essenceHistory: listOf(must({ version: NUM, at: TEXT, text: TEXT, reason: TEXT })),
    changelog: listOf(must({ version: NUM, at: TEXT, mode: KEY, batch: TEXTS, from: NUM, by: TEXT, produced: rec({}) })),
    renderHashes: TEXTS,
    seenConflicts: TEXTS,
    essence: rec({ text: TEXT, at: TEXT, claims: TEXTS, sources: TEXTS, stale: rec({ version: NUM, at: TEXT, from: KEY }) }),
    nextId: mapOf(NUM),
    seen: mapOf(rec({ k: KEY, v: KEY, h: KEY })),
    withdrawn: mapOf(rec({ at: TEXT, title: TEXT, reason: TEXT })),
    lineage: rec({ at: TEXT }),
    // 只在相應機制開啟或有內容時出現之記帳欄位
    held: mapOf(rec({ std: KEY, at: TEXT, why: TEXT, hash: KEY })),
    srcExcluded: mapOf(must({ ids: TEXTS, std: KEY, at: TEXT })),
    doubtChecks: mapOf(rec({ v: NUM, verdict: KEY, doubtVersion: NUM, doubtCount: NUM, version: NUM, hash: KEY, shape: KEY, at: TEXT, seats: TEXT, reason: TEXT })),
    partners: mapOf(rec({ edge: KEY, from: KEY, at: TEXT })),
    impactRecheck: mapOf(listOf(must({ reason: KEY, anchor: KEY, edgeId: KEY, kind: KEY, newType: KEY, why: TEXT, at: TEXT }))),
    via: mapOf(KEY),
})

/**
 * 一個值與其形狀之不合處(遞迴)
 *
 * @param {*} v 輸入值
 * @param {Object} shape 輸入形狀
 * @param {String} at 輸入欄位路徑(訊息用)
 * @returns {Array} 回傳不合處之說明;皆合為空陣列
 */
function shapeProblemsOf(v, shape, at) {
    const { kind, of } = shape
    if (!given(v)) return kind === 'must' ? [`${at} 應為物件`] : []
    if (LEAF[kind]) return LEAF[kind].ok(v) ? [] : [`${at} ${LEAF[kind].what}`]
    if (kind === 'texts' || kind === 'list') {
        if (!isarr(v)) return [`${at} 應為陣列`]
        if (kind === 'texts') return v.every((x) => typeof x === 'string') ? [] : [`${at} 之元素應為字串`]
        return v.flatMap((x, i) => shapeProblemsOf(x, of, `${at}[${i}]`))
    }
    if (!isobj(v)) return [`${at} 應為物件`]
    return kind === 'map'
        ? Object.entries(v).flatMap(([k, x]) => shapeProblemsOf(x, of, `${at}.${k}`))
        : Object.entries(of).flatMap(([k, sub]) => shapeProblemsOf(v[k], sub, `${at}.${k}`))
}

/**
 * 狀態與 STATE_SHAPE 之全部不合處
 *
 * @param {Object} s 輸入狀態
 * @returns {Array} 回傳說明陣列(空＝皆合)
 * @example
 * console.log(stateShapeProblems({ pendingReview: [{ op: { op: {} } }], related: ['甲'] }))
 * // => [ 'pendingReview[0].op.op 應為字串' ]
 */
export function stateShapeProblems(s) {
    return Object.entries(STATE_SHAPE).flatMap(([k, shape]) => shapeProblemsOf(s?.[k], shape, k))
}

/**
 * 待審操作之呈現欄位轉為文字(寫入狀態前):模型所給之 reason、ref 非文字者——清單併為一句,其餘視為未給;已是文字者原值
 *
 * @param {Object} op 輸入操作(就地改寫)
 * @returns {Object} 回傳同一操作
 * @example
 * console.log(pendingOpTextsOf({ op: 'retract', id: 'C1', reason: ['甲', '乙'] }).reason, pendingOpTextsOf({ reason: { a: 1 } }).reason === '')
 * // => 甲；乙 true
 */
export function pendingOpTextsOf(op) {
    for (const k of ['reason', 'ref']) if (given(op[k]) && !isText(op[k])) op[k] = strs(op[k]).join('；')
    return op
}

export default { STATE_SHAPE, stateShapeProblems, pendingOpTextsOf }
