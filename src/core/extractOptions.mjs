// extractOptions.mjs — 決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效一律拋錯(內部小件,不列入主入口)
//
// 【為何嚴格】這些鍵給錯時若改用預設,會處理呼叫端沒有要求之範圍(指定之 id 不是陣列而處理全部、dryRun 給 'true' 而真的執行),或使該停者不停、
//   該鎖者不鎖。故給了而無效即拋,且於任何讀寫與任何 AI 呼叫之前判定;未給(undefined、null)才用預設。整數收數字字串('5' 即 5)。
// 【空陣列】選取之鍵(only、stds、ids)之空陣列＝一項都不選,未給才是全部——篩選後恰為空者交入時,不得變成處理全部。
// 【不認得之鍵】會讀寫資料之入口交其可用鍵(strictReader 之 keys):鍵名打錯者正名鍵維持預設(dryrun 而真的執行),同樣是處理沒有要求之範圍,故亦拋。
// 【判定取 wsemi】整數、數值與自訂檢測皆經 getOptReader 之嚴格讀取(rd.strict…),陣列元素經 chkValues,不另寫一份;本檔只固定各種類之說明字樣。
//   訊息為「invalid <名稱>: must be <種類>」,不含傳入之值。

import getOptReader from 'wsemi/src/getOptReader.mjs'
import chkValues from 'wsemi/src/chkValues.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { checkKeys } from './capturePackage.mjs'

/** 篇數、件數、毫秒數之上限類整數:1 起 */
const COUNT_MIN1 = Object.freeze({ use: 'count', min: 1 })

/** 可為 0 之整數(0＝不做) */
const COUNT_MIN0 = Object.freeze({ use: 'count', min: 0 })

/**
 * 選項讀取器:opt 未給(undefined、null)視為無選項,給了而非一般物件即拋(否則全部之鍵皆視為未給,範圍退回預設)
 *
 * @param {String} fn 輸入函數名
 * @param {*} opt 輸入選項
 * @param {String} [name='opt'] 輸入訊息中代表該物件之名稱
 * @param {Array} [keys] 輸入可用鍵;給了則含其他鍵(值為 undefined 者亦算)即拋,未給不檢
 * @returns {Function} 回傳 wsemi getOptReader 之讀取函數
 * @throws {Error} opt 給了而非一般物件、或給了 keys 而含不認得之鍵時拋出
 * @example
 * try { strictReader('f', { dryrun: true }, 'opt', ['dryRun', 'ids']) } catch (e) { console.log(e.message) }
 * // => f 之 opt 含不認得之鍵：dryrun（可用：dryRun、ids）
 */
export function strictReader(fn, opt, name = 'opt', keys) {
    const rd = getOptReader(`w-knowledge-extract ${fn}`, opt, { name }).assertOpt()
    if (keys) checkKeys(opt, keys, `${fn} 之 ${name}`)
    return rd
}

/**
 * 整數(收數字字串);未給取 def
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {*} def 輸入未給時之值
 * @param {Integer} [min=1] 輸入下限(0 或 1)
 * @returns {*} 回傳整數或 def
 * @throws {Error} 給了而非該範圍之整數時拋出
 * @example
 * const rd = strictReader('f', { limit: '2', maxIds: 0 })
 * console.log(countOf(rd, 'limit', Infinity), countOf(rd, 'none', 9), countOf(rd, 'maxIds', 1, 0))
 * // => 2 9 0
 *
 * try { countOf(rd, 'maxIds', 1) } catch (e) { console.log(e.message) }
 * // => invalid opt.maxIds: must be a positive integer
 */
export function countOf(rd, key, def, min = 1) {
    return min === 0
        ? rd.strictInt(key, def, COUNT_MIN0, 'a non-negative integer')
        : rd.strictInt(key, def, COUNT_MIN1, 'a positive integer')
}

/**
 * 布林;未給取 def
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {*} def 輸入未給時之值
 * @returns {*} 回傳布林或 def
 * @throws {Error} 給了而非布林時拋出
 */
export function boolOf(rd, key, def) {
    return rd.strict(key, def, isbol, 'a boolean')
}

/**
 * 函數;未給回 null
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @returns {Function|null} 回傳函數或 null
 * @throws {Error} 給了而非函數時拋出
 */
export function funOf(rd, key) {
    return rd.strict(key, null, isfun, 'a function')
}

/**
 * 非空字串(檔案路徑、時戳);未給回 undefined
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @returns {String|undefined} 回傳字串或 undefined
 * @throws {Error} 給了而非非空字串時拋出
 */
export function estrOf(rd, key) {
    return rd.strict(key, undefined, isestr, 'a non-empty string')
}

/**
 * 非空字串之陣列(id、標準 id);未給回 undefined(＝全部)。空陣列為有效值,＝一項都不選(檔頭【空陣列】)
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {String} [name='opt'] 輸入訊息中代表該物件之名稱(同 strictReader)
 * @returns {Array|undefined} 回傳新陣列或 undefined
 * @throws {Error} 給了而非陣列、或元素非非空字串時拋出(訊息帶索引)
 * @example
 * const rd = strictReader('f', { ids: ['a', 1], only: 'ES3', stds: ['ES3'] })
 * console.log(strListOf(rd, 'stds'), strListOf(rd, 'none'))
 * // => [ 'ES3' ] undefined
 *
 * for (const k of ['ids', 'only']) try { strListOf(rd, k) } catch (e) { console.log(e.message) }
 * // => invalid opt.ids[1]: must be a non-empty string
 * // => invalid opt.only: must be an array
 */
export function strListOf(rd, key, name = 'opt') {
    if (rd.status(key) === 'absent') return undefined
    const r = chkValues(rd.read(key), 'S1', `${name}.${key}`)
    if (!r.ok) throw new Error(r.msg)
    return r.vs
}

export default { strictReader, countOf, boolOf, funOf, estrOf, strListOf }
