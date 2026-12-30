// opLock.mjs — 維運函數(回退、重練、還原撤回)之執行鎖:取鎖 → 執行本體 → 釋放,與釋放失敗之告知(三支同一份)
//
// 【為何不用 finally 釋放】釋放失敗(抓取套件之 release 不拋錯,回 { ok:false, message })須讓呼叫者知道——鎖檔留在原處,管線要等陳舊期限到期才回收:
//   本體完成者附於回傳(onLeft),本體拋錯者附於錯誤;不可無聲。
// 【不改寫原錯誤】所拋之值屬呼叫者或其相依(可能凍結、message 唯讀、非 Error):釋放成功者原樣拋出;釋放失敗者另拋新錯誤——
//   訊息＝原訊息加說明、cause＝原值、原有之 code 帶出(呼叫端以 code 分流者不受影響)。取原值之訊息與 code 時不得再拋。
// 【時鐘之值先驗再取鎖】時鐘無效屬呼叫錯誤,須一律拋出;於取鎖之後才驗者,管線持鎖中即回「持鎖中」而看不出選項有錯,且已動過鎖檔。各函數於取鎖前
//   以 opClockOf 之產物試取一次(只驗、不用其值),取鎖後另取所用之值:寫入時刻用以分辨待判之登錄在該次維運之前或之後,取自等鎖之前者會早於管線
//   最後一次登錄。預演不取寫入時刻。

import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { acquireLock, msOfTimeTZParam, resolveClockCfg } from '../core/capturePackage.mjs'
import { countOf, estrOf, fileStampArg } from '../core/extractOptions.mjs'
import { EXTRACT_API_HINT } from '../stores/extractHolds.mjs'

/**
 * 自任意所拋之值取文字或屬性(getter、Proxy、無原型物件皆可能於讀取時拋錯;拋者視為無)
 *
 * @param {Function} read 輸入讀取函數
 * @returns {*} 回傳讀得之值;讀取拋錯者回 undefined
 */
function readOf(read) {
    try {
        return read()
    }
    catch {
        return undefined
    }
}

/**
 * 釋放失敗時所拋之新錯誤(見檔頭【不改寫原錯誤】)
 *
 * @param {*} cause 輸入本體所拋之值
 * @param {String} why 輸入釋放失敗之說明
 * @returns {Error} 回傳新錯誤
 */
function lockLeftErrorOf(cause, why) {
    // 各欄只讀一次:getter 可能第二次即拋或回另一值
    const said = readOf(() => {
        const m = cause?.message
        return isestr(m) ? m : String(cause)
    }) || '（原錯誤無法轉為文字）'
    const e = new Error(`${said}（${why}）`, { cause })
    const code = readOf(() => cause?.code)
    if (code !== undefined) e.code = code
    return e
}

/**
 * 維運函數之取鎖選項(任何讀寫之前檢核):鎖檔路徑給了而無效者不可當成未給——那等於不取鎖而與管線同時寫
 *
 * @param {Function} rd 輸入 core/extractOptions 之 strictReader 之產物
 * @returns {Object} 回傳 { lockFile:String|undefined, staleMs:Integer|undefined }
 * @throws {Error} lockFile 給了而非非空字串、staleMs 給了而非正整數時拋出
 */
export function lockOptOf(rd) {
    return { lockFile: estrOf(rd, 'lockFile'), staleMs: countOf(rd, 'staleMs', undefined) }
}

/**
 * 維運函數之時鐘:所取之值不合者即拋(iso8 須帶時差,stamp8 須能作檔名);iso8、stamp8 皆有者原樣採用,否則依預設時區建立
 *
 * @param {*} clock 輸入時鐘(可未給)
 * @param {String} name 輸入訊息中代表該時鐘之名稱(如 'opt.clock')
 * @returns {Object} 回傳 { iso8:()=>String, stamp8:()=>String }
 * @throws {Error} 給了而非時鐘物件時拋出;所取之值不合者於取值時拋出(訊息「invalid <name>.iso8(): …」)
 */
export function opClockOf(clock, name) {
    const own = isfun(clock?.iso8) && isfun(clock?.stamp8) ? clock : resolveClockCfg(clock)
    return {
        iso8: () => {
            const at = own.iso8()
            msOfTimeTZParam(at, `${name}.iso8()`, { required: true })
            return at
        },
        stamp8: () => fileStampArg(own.stamp8(), `${name}.stamp8()`),
    }
}

/**
 * 於執行鎖內執行維運函數之本體(未給 lockFile 即不取鎖、直接執行)
 *
 * @param {Object} opt 輸入取鎖選項 { lockFile?, staleMs? }(lockOptOf 之產物)
 * @param {Object} o 輸入 { body:()=>Promise(本體), onLocked:(訊息)=>回傳值(管線持鎖中而未執行), onLeft:(本體之回傳, 說明)=>回傳值(釋放失敗) }
 * @returns {Promise} 回傳 Promise，resolve 回傳本體之回傳值(持鎖中者為 onLocked 之值、釋放失敗者為 onLeft 之值)
 * @throws {*} 本體拋錯時拋出:釋放成功者為原值;釋放失敗者為新錯誤(cause 為原值)
 * @example
 * const o = { body: async () => ({ ok: true, messages: [] }), onLocked: (m) => ({ ok: false, messages: [m] }), onLeft: (r, why) => ({ ...r, messages: [...r.messages, why] }) }
 * console.log(await runInOpLock({ lockFile: path.join(dirs.state, 'run.lock') }, o), await runInOpLock({}, o))
 * // => { ok: true, messages: [] } { ok: true, messages: [] }
 */
export async function runInOpLock(opt, o) {
    let lock = null
    if (isestr(opt.lockFile)) {
        lock = acquireLock(opt.lockFile, opt.staleMs ? { staleMs: opt.staleMs } : {})
        if (!lock.ok) return o.onLocked(lock.message)
    }
    let r, err
    let threw = false
    try {
        r = await o.body()
    }
    catch (e) {
        threw = true
        err = e
    }
    const rel = lock?.release?.()
    const why = rel?.ok === false ? `釋放執行鎖失敗：${rel.message}；${EXTRACT_API_HINT.lockLeft}` : ''
    if (threw) throw why ? lockLeftErrorOf(err, why) : err
    return why ? o.onLeft(r, why) : r
}

export default { lockOptOf, opClockOf, runInOpLock }
