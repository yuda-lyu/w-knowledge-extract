// textSafe.mjs — 外來文字(模型回覆、筆記內容、使用者裁示、讀入之狀態)之共用處置:入庫、壓行、日誌、md 區塊起首、程式專用鍵
//
// 【為何只此一份】外來文字進入檢核、待判、狀態、記錄、日誌、提示詞與 md 之處甚多,各站點自寫即漏:集合(LMDB)不收半個字元(未成對之代理碼元),
//   一欄帶之即整筆寫不進;值內之換行使日誌一筆散成多行、使其後文字成為另一章或另一項;以 # 或 - 起首之值在清單項目內成為標題或巢狀清單。
//   各處置只寫在本檔,站點呼叫之;站點全集與盤點指令見 sgud/rule/rulebook_text.md(守門測試逐站點核對)。
// 【內部共用件】本檔與 ops/opLock.mjs 只供本套件各站點呼叫,不掛入入口、不承諾介面。
// 【分工】
//   ①intakeLineOf:單列文字之入庫——補正半個字元 → 壓成單行 → 按字元截斷,三步之序固定(先截後補會把切開之半個字元補成替代字元);
//   ②wellFormedOf:整個物件之入庫——逐值補正半個字元,不壓行、不截斷。用於三個入口:模型回覆(workflow/aiCall)、讀入之狀態(stores/coreState)、
//     寫入集合之每一筆(intakeStoresOf 包住集合,各寫入站點不必各自補正);
//   ③lineLogOf:日誌——包住 logger 本身,各站點之字樣不變(日誌契約以字面掃描);
//   ④mdBlockTextOf:md 區塊起首——只跳脫真會成為區塊語法者;提示詞不用(模型須逐字照抄);
//   ⑤withoutProgramKeys:模型所給之操作——剝除底線起首之鍵(程式之加註),程式之加註皆於其後加。

import isarr from 'wsemi/src/isarr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import { cutAtChar, oneline } from './capturePackage.mjs'


/** 深層走訪之深度上限:提煉之各形狀皆在 10 層以內;更深者不是可用之內容,原樣放過(不為其耗盡呼叫堆疊) */
const DEEP_MAX = 64

/** 日誌之各級(包裝者只覆寫此三者) */
const LOG_LEVELS = ['info', 'warn', 'error']

/** 本套件寫入之集合(待判、檢核紀錄、核心記錄;寫入方法皆為 replace) */
const INTAKE_STORES = ['holds', 'checks', 'cores']

/** 已包裝之 logger(同一 logger 經多層傳遞時只包一次) */
const lineLogs = new WeakSet()

/** md 之區塊起首語法(CommonMark;值已壓成單行、無前導空白):起首合其一者於最前加反斜線。
 *   只列真會成為區塊者——「-5°C」「**重點**」「#標籤」不是區塊,不動 */
const MD_BLOCK_STARTS = [
    /^#{1,6}(?:\s|$)/, // 標題
    /^[-+*](?:\s|$)/, // 項目符號
    /^>/, // 引言
    /^(?:`{3}|~{3})/, // 圍欄
    /^\|/, // 表格列
    /^(?:={3}|-{3})/, // 前一段之標題底線、分隔線
    /^([*_])(?:\s*\1){2,}\s*$/, // 分隔線(整行)
    /^-(?:\s*-)+\s*$/, // 整行皆為減號:兩個者接在清單記號「- 」之後亦成分隔線
    /^<[A-Za-z/!?]/, // HTML 區塊
    /^\[(?:\\.|[^\\\]])+\]:/, // 連結定義(整行自畫面消失;標籤內可有反斜線跳脫之括號)
]

/** 編號清單之起首(數字後之點或括號;跳脫加在點或括號之前,數字不可跳脫) */
const MD_ORDERED_START = /^(\d{1,9})([.)])(?=\s|$)/

/**
 * 外來文字壓成單行、不截斷(空白含換行壓成一格、去頭尾):放進 md 或提示詞之一列(標題、清單項、段落、表格外之值)
 *
 * @param {*} v 輸入值(非字串以 String 轉;null、undefined 為空字串)
 * @returns {String} 回傳單行文字
 * @example
 * console.log(lineOf('甲\n乙'))
 * // => 甲 乙
 */
export const lineOf = (v) => oneline(v, null)

/**
 * 單列外來文字之入庫(寫入檢核、待判、狀態、記錄之理由與說明):補正半個字元 → 壓成單行 → 按字元截斷(不加刪節號)
 *
 * @param {*} v 輸入值(非字串以 String 轉;null、undefined 為空字串)
 * @param {Integer} [max] 輸入字數上限;未給則不截斷
 * @returns {String} 回傳可入庫之單行文字
 * @example
 * console.log(intakeLineOf('甲\n乙\ud83d', 10).isWellFormed(), intakeLineOf('甲\n乙丙', 3))
 * // => true 甲 乙
 */
export function intakeLineOf(v, max) {
    const s = lineOf(String(v ?? '').toWellFormed())
    return max === undefined ? s : cutAtChar(s, max)
}

/**
 * 物件(JSON 資料)之入庫:逐層將字串與鍵名之半個字元補為替代字元;不壓行、不截斷
 *
 * @param {*} v 輸入值(字串、陣列、一般物件;其餘原樣回傳)
 * @param {Integer} [depth=0] 輸入目前深度(遞迴用)
 * @returns {*} 回傳補正後之值;無一處須補正者回傳同一參照(不改寫輸入)
 * @example
 * const a = { reason: '甲', ids: ['C1'] }
 * console.log(wellFormedOf(a) === a, wellFormedOf({ reason: '乙\ud83d' }).reason.isWellFormed())
 * // => true true
 */
export function wellFormedOf(v, depth = 0) {
    if (typeof v === 'string') return v.isWellFormed() ? v : v.toWellFormed()
    if (depth >= DEEP_MAX) return v
    if (isarr(v)) {
        const out = v.map((x) => wellFormedOf(x, depth + 1))
        return out.some((x, i) => x !== v[i]) ? out : v
    }
    if (isobj(v)) {
        let changed = false
        const rows = Object.entries(v).map(([k, x]) => {
            const row = [k.toWellFormed(), wellFormedOf(x, depth + 1)]
            if (row[0] !== k || row[1] !== x) changed = true
            return row
        })
        return changed ? Object.fromEntries(rows) : v
    }
    return v
}

/**
 * 寫入集合之入口:包住本套件寫入之集合(holds、checks、cores),使其 replace 之每一筆先經 wellFormedOf;讀取與其餘方法照轉原集合(其 this 仍為原集合)
 *
 * @param {Object} stores 輸入集合物件(未開之集合略過)
 * @returns {Object} 回傳新的集合物件(不改寫輸入)
 * @example
 * const rows = []
 * await intakeStoresOf({ holds: { replace: async (r) => rows.push(r) } }).holds.replace({ reason: '甲\ud83d' })
 * console.log(rows[0].reason.isWellFormed())
 * // => true
 */
export function intakeStoresOf(stores) {
    const out = { ...stores }
    for (const k of INTAKE_STORES) {
        const coll = out[k]
        if (!isobj(coll) || typeof coll.replace !== 'function') continue
        const replace = (row, ...rest) => coll.replace(wellFormedOf(row), ...rest)
        // 代理之目標為空物件(原集合可能凍結,以之為目標者不可換回傳值)
        out[k] = new Proxy({}, {
            has: (t, p) => p in coll,
            get: (t, p) => {
                if (p === 'replace') return replace
                const v = coll[p]
                return typeof v === 'function' ? v.bind(coll) : v
            },
        })
    }
    return out
}

/**
 * 單行之 logger:訊息(字串)一律壓成單行再交原 logger——外來值(概念名、模型回覆、錯誤訊息)內之換行不得使一筆日誌散成多行。
 *   包在取得 logger 之處,站點之字樣不變;同一 logger 重複包裝者回傳原包裝
 *
 * @param {Object|Function} log 輸入 logger 物件(info、warn、error)或 (line)=>void 函數;皆非者視為不記錄
 * @returns {Object|Function} 回傳同形之 logger(物件者保留原物件之其餘成員);皆非者回傳不做事之函數
 * @example
 * const lines = []
 * lineLogOf({ info: (m) => lines.push(m) }).info('提煉[甲\n乙]：完成')
 * console.log(lines)
 * // => [ '提煉[甲 乙]：完成' ]
 */
export function lineLogOf(log) {
    if (typeof log !== 'function' && (log === null || typeof log !== 'object')) return () => {}
    if (lineLogs.has(log)) return log
    const one = (m) => (typeof m === 'string' ? lineOf(m) : m)
    // 物件以原物件為原型、另立三個方法(原物件可能凍結,故以屬性定義而非指派)
    const out = typeof log === 'function'
        ? (m, ...rest) => log(one(m), ...rest)
        : Object.create(log, Object.fromEntries(LOG_LEVELS.filter((k) => typeof log[k] === 'function').map((k) => [k, { value: (m, ...rest) => log[k](one(m), ...rest), enumerable: true, writable: true, configurable: true }])))
    lineLogs.add(out)
    return out
}

/**
 * 外來文字位於 md 區塊起首(段落、清單項目之第一個字)時之跳脫:壓成單行後,起首為區塊語法者加反斜線,使其仍為內文;
 *   只改渲染、不改狀態原值
 *
 * @param {*} v 輸入值
 * @returns {String} 回傳可置於區塊起首之單行文字
 * @example
 * console.log(mdBlockTextOf('# 甲'), mdBlockTextOf('1. 乙'), mdBlockTextOf('-5°C'))
 * // => \# 甲 1\. 乙 -5°C
 */
export function mdBlockTextOf(v) {
    const s = lineOf(v)
    if (MD_BLOCK_STARTS.some((re) => re.test(s))) return `\\${s}`
    return s.replace(MD_ORDERED_START, '$1\\$2')
}

/**
 * 模型所給之物件去掉底線起首之鍵(深層):底線起首者為程式之加註(操作編號、票、存疑、暫緩…),模型自帶者會被當成程式所加
 *
 * @param {*} v 輸入值(陣列、一般物件;其餘原樣回傳)
 * @param {Integer} [depth=0] 輸入目前深度(遞迴用)
 * @returns {*} 回傳去掉後之新值(不改寫輸入)
 * @example
 * console.log(withoutProgramKeys({ op: 'add', _doubt: { reason: '甲' }, sides: [{ position: '乙', _x: 1 }] }))
 * // => { op: 'add', sides: [ { position: '乙' } ] }
 */
export function withoutProgramKeys(v, depth = 0) {
    if (depth >= DEEP_MAX) return v
    if (isarr(v)) return v.map((x) => withoutProgramKeys(x, depth + 1))
    if (isobj(v)) return Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')).map(([k, x]) => [k, withoutProgramKeys(x, depth + 1)]))
    return v
}

export default { lineOf, intakeLineOf, wellFormedOf, intakeStoresOf, lineLogOf, mdBlockTextOf, withoutProgramKeys }
