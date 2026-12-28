// readValues.mjs — 讀取資料列、模型回覆與內部參數之值:數值之寬鬆讀取、時刻之比較(內部小件,不列入主入口)
//
// 【與 extractOptions 之分工】決定範圍、停止條件與寫入目標之選項,給了而無效即拋(extractOptions);本檔為給了而無效時有明定去處者:模型所給之編號、
//   資料列之時刻、內部函數之分頁與批量參數。各站之去處(用哪個預設值、排在前或後)寫於該站,本檔只收「判定與換算」之一份。
// 【數字字串】模型常把編號寫成 "0";只認 Number.isInteger 者把它當成沒給,該項即靜默不生效。整數與數值之判定取 wsemi(iseint、isenum:
//   不收 true、[5]、'0x10'、''),通過後才轉數字。
// 【時刻之比較】時刻可帶不同時差(09:00+08:00 早於 02:00Z),依字面比較會排錯;皆換成毫秒再比。無法換算者(舊資料、沒有時差之字串)不得使比較恆為假:
//   兩者皆無法換算依字面比,只有一方無法換算者排在前面(視為最早,與空字串同)。

import iseint from 'wsemi/src/iseint.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import { cmp, msOfTimeTZ, strOf } from './capturePackage.mjs'

/**
 * 整數(收數字字串);不合者取 def
 *
 * @param {*} v 輸入值
 * @param {*} def 輸入不合時之值
 * @param {Integer} [min=1] 輸入下限
 * @returns {*} 回傳整數或 def
 * @example
 * console.log(intOr('3', 9), intOr(0, null, 0), [0, '0x10', true, [5], 1.5, undefined].map((v) => intOr(v, 9)))
 * // => 3 0 [ 9, 9, 9, 9, 9, 9 ]
 */
export function intOr(v, def, min = 1) {
    return iseint(v, { min }) ? Number(v) : def
}

/**
 * 數值(收數字字串,可含小數);不合者取 def
 *
 * @param {*} v 輸入值
 * @param {*} def 輸入不合時之值
 * @param {Number} [min=0] 輸入下限
 * @returns {*} 回傳數值或 def
 * @example
 * console.log(numOr('1.5', 7), numOr(0, 7), ['abc', -1, true, undefined].map((v) => numOr(v, 7)))
 * // => 1.5 0 [ 7, 7, 7, 7 ]
 */
export function numOr(v, def, min = 0) {
    return isenum(v, { min }) ? Number(v) : def
}

/**
 * 比較兩個時刻(排序用;見檔頭【時刻之比較】)
 *
 * @param {*} a 輸入時刻
 * @param {*} b 輸入時刻
 * @returns {Number} 回傳 -1、0、1(a 較早為 -1)
 * @example
 * console.log(cmpTime('2026-11-01T09:00:00+08:00', '2026-11-01T02:00:00Z'), cmpTime('2026-11-01T09:00:00+08:00', '2026-11-01T01:00:00Z'))
 * // => -1 0
 *
 * console.log(cmpTime('2026-11-02', '2026-11-01T00:00:00Z'), cmpTime('T2', 'T1'), cmpTime('', undefined))
 * // => -1 1 0
 */
export function cmpTime(a, b) {
    const x = msOfTimeTZ(a)
    const y = msOfTimeTZ(b)
    const okX = Number.isFinite(x)
    const okY = Number.isFinite(y)
    if (okX && okY) return cmp(x, y)
    if (okX !== okY) return okX ? 1 : -1
    return cmp(strOf(a), strOf(b))
}

export default { intOr, numOr, cmpTime }
