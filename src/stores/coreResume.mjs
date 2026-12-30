// coreResume.mjs — 核心寫入之中斷與接續之共用件(stores 層):核心 md 之路徑、md 之讀取(分辨不存在與讀不到)、投影未完成之標記(dirty)、
//   未完成之重練意圖所擋下之核心
//
// 【內部共用件】只供本套件各寫入站點呼叫,不掛入入口、不承諾介面;站點全集與盤點指令見 sgud/rule/rulebook_resume.md。
// 【標記只在「已完成」或「確定沒有正本」時刪除】讀不到不等於沒有:狀態檔暫時讀不到、尚未修復或非本格式者標記留著,由下一輪接續;
//   落盤失敗者只撤回本次所立之標記,落盤前已存在者(前次中斷所留)保留——刪了它,該次已提交之狀態便無從補成記錄。
// 【標記之內容】首行為立標記之時刻;提煉段落盤者(其後須併入同鍵之分身)另記一行 twins:<本次寫出之 rev>:磁碟之 rev 已達該值即該次已提交,
//   補做須先併妥分身才清標記;未達者(標記已立而狀態未寫)不併。機械維護與維運函數所立者無此行,補做不併分身。
// 【續作以意圖所載者為準】未完成之重練意圖所指之核心,管線之補做、修復、維護、清掃、提煉一律略過:其狀態檔已移走而上一版可能尚在,
//   照常維護會由上一版重建出被打掉之核心。

import fs from 'fs'
import path from 'path'
import isestr from 'wsemi/src/isestr.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import { entryExists } from '../core/capturePackage.mjs'
import { readMd } from '../core/summarizePackage.mjs'
import { mdHashOf } from './coreStore.mjs'
import { coreLedgerKeyOf } from './extractLedger.mjs'

/** 標記內「其後須併入分身」之行 */
const TWINS_LINE = /^twins:(\d+)$/m

/**
 * 核心 md 之路徑:記錄(或意圖)所載之 file;皆未載者才用預設之 <核心 id>.md
 *
 * @param {Object} dirs 輸入每輪依賴之 dirs(取 core)
 * @param {String} id 輸入核心 id
 * @param {...Object} from 輸入依序取 file 者(核心記錄、重練意圖;可為 null)
 * @returns {String} 回傳路徑
 * @example
 * console.log(coreMdFileOf({ core: 'k' }, 'c1', null, { file: 'k/甲.md' }))
 * // => k/甲.md
 */
export function coreMdFileOf(dirs, id, ...from) {
    return from.map((x) => x?.file).find(isestr) || path.join(dirs.core, `${id}.md`)
}

/**
 * 讀 md:不存在或非合格之 md 回 null;存在而讀不到(占用、權限)即拋——不當成沒有(readMd 之 null 不分兩者)
 *
 * @param {String} file 輸入 md 路徑
 * @returns {Object|null} 回傳 { front, body } 或 null
 * @throws {Error} 檔在而讀不到時拋出
 * @example
 * console.log(readMdStrict('不存在之檔.md'), readMdStrict(undefined))
 * // => null null
 */
export function readMdStrict(file) {
    const md = readMd(file)
    if (md || !isestr(file)) return md
    try {
        fs.readFileSync(file)
    }
    catch (e) {
        if (e?.code === 'ENOENT') return null
        throw e
    }
    return readMd(file) // 前一次讀不到而此次可讀者
}

/**
 * 磁碟上核心 md 現值之雜湊(記入已知之渲染雜湊,重建投影時不當成手改)
 *
 * @param {String} file 輸入核心 md 路徑
 * @returns {String} 回傳雜湊;檔不存在為 ''
 * @throws {Error} 檔之有無或內容讀不到時拋出
 * @example
 * console.log(diskMdHashOf('不存在之檔.md') === '')
 * // => true
 */
export function diskMdHashOf(file) {
    return entryExists(file, '核心 md') ? mdHashOf(fs.readFileSync(file, 'utf8')) : ''
}

/**
 * 投影未完成之標記檔之路徑
 *
 * @param {Object} aux 輸入 coreAuxDirs 之產物(取 dirty)
 * @param {String} id 輸入核心 id
 * @returns {String} 回傳路徑
 * @example
 * console.log(dirtyFileOf({ dirty: 's/dirty' }, 'c1').replace(/\\/g, '/'))
 * // => s/dirty/c1
 */
export const dirtyFileOf = (aux, id) => path.join(aux.dirty, id)

/**
 * 標記檔或標記目錄是否存在:讀不到(占用、權限)即拋——不當成沒有。當成沒有者會略過未完成之投影,或把仍待接續之核心判為已不在
 *
 * @param {String} file 輸入路徑
 * @returns {Boolean} 回傳是否存在
 * @throws {Error} 存在與否讀不到時拋出(原錯誤為 cause)
 * @example
 * console.log(hasMarker('no/such/dir/c1'))
 * // => false
 */
export const hasMarker = (file) => entryExists(file, '投影未完成之標記')

/**
 * 該核心有無投影未完成之標記(hasMarker:讀不到即拋)
 *
 * @param {Object} aux 輸入 coreAuxDirs 之產物(取 dirty)
 * @param {String} id 輸入核心 id
 * @returns {Boolean} 回傳是否有
 * @throws {Error} 存在與否讀不到時拋出
 * @example
 * console.log(hasDirty({ dirty: 'no/such/dir' }, 'c1'))
 * // => false
 */
export const hasDirty = (aux, id) => hasMarker(dirtyFileOf(aux, id))

/** 標記之內容;不存在回 null,讀不到即拋(不當成沒有) */
function dirtyTextOf(aux, id) {
    try {
        return fs.readFileSync(dirtyFileOf(aux, id), 'utf8')
    }
    catch (e) {
        if (e?.code === 'ENOENT') return null
        throw e
    }
}

/**
 * 立投影未完成之標記(寫狀態之前):已存在者保留其內容,只在尚未記「須併分身」而本次須併時補記
 *
 * @param {Object} aux 輸入 coreAuxDirs 之產物(取 dirty)
 * @param {String} id 輸入核心 id
 * @param {String} at 輸入時刻
 * @param {Integer} [twinsRev=0] 輸入其後須併入分身者本次寫出之 rev(不併者 0)
 * @returns {Function} 回傳撤回函數(狀態未寫入時呼叫;不拋錯):只撤回本次所立或所補記者,回傳未能撤回之檔案路徑(撤回者為 '')
 * @throws {Error} 標記寫不進或既有之標記讀不到時拋出(此時狀態尚未寫)
 * @example
 * const aux = coreAuxDirs(dirs)
 * const undo = markDirty(aux, 'c1', '2026-09-01T00:00:00+08:00')
 * console.log(hasDirty(aux, 'c1'), undo(), hasDirty(aux, 'c1'))
 * // => true  false
 */
export function markDirty(aux, id, at, twinsRev = 0) {
    const file = dirtyFileOf(aux, id)
    const was = dirtyTextOf(aux, id)
    const text = twinsRev > 0 && !TWINS_LINE.test(was ?? '') ? `${was ?? at}\ntwins:${twinsRev}` : (was ?? at)
    if (text === was) return () => ''
    fs.mkdirSync(aux.dirty, { recursive: true })
    try {
        fs.writeFileSync(file, text, 'utf8')
    }
    catch (e) {
        if (was === null) fsDeleteFileSafe(file) // 寫到一半而留下之空檔;刪不掉者只使下輪多補一次投影
        throw e
    }
    return () => {
        if (was === null) return fsDeleteFileSafe(file).error ? file : ''
        try {
            fs.writeFileSync(file, was, 'utf8')
            return ''
        }
        catch {
            return file // 補記之行留著:磁碟之 rev 未達其值者補做時不併分身
        }
    }
}

/**
 * 標記是否載有已提交而未併妥之分身
 *
 * @param {Object} aux 輸入 coreAuxDirs 之產物(取 dirty)
 * @param {String} id 輸入核心 id
 * @param {Number} rev 輸入磁碟上狀態之 rev(本次寫入之前)
 * @returns {Boolean} 回傳是否須併
 * @throws {Error} 標記存在而讀不到時拋出
 * @example
 * const aux = coreAuxDirs(dirs)
 * markDirty(aux, 'c1', '2026-09-01T00:00:00+08:00', 4)
 * console.log(twinsDueOf(aux, 'c1', 3), twinsDueOf(aux, 'c1', 4), twinsDueOf(aux, 'c2', 4))
 * // => false true false
 */
export function twinsDueOf(aux, id, rev) {
    const m = TWINS_LINE.exec(dirtyTextOf(aux, id) ?? '')
    return !!m && Number(rev) >= Number(m[1])
}

/**
 * 清標記(投影已完成,或確定沒有正本)
 *
 * @param {Object} aux 輸入 coreAuxDirs 之產物(取 dirty)
 * @param {String} id 輸入核心 id
 * @returns {void} 無回傳值
 * @example
 * const aux = coreAuxDirs(dirs)
 * markDirty(aux, 'c1', '2026-09-01T00:00:00+08:00')
 * clearDirty(aux, 'c1')
 * console.log(hasDirty(aux, 'c1'))
 * // => false
 */
export function clearDirty(aux, id) {
    fs.rmSync(dirtyFileOf(aux, id), { force: true })
}

/**
 * 未完成之重練意圖所擋下之核心(見檔頭【續作以意圖所載者為準】)
 *
 * @param {Object} [intents={}] 輸入未完成之意圖 { [核心 id]: { key, scope } }
 * @returns {Object} 回傳 { hasId:(核心 id)=>Boolean, hasKey:({ scope, key }或核心記錄)=>Boolean }
 * @example
 * const held = regenHeldOf({ c1: { key: '黑洞', scope: 'concept' } })
 * console.log(held.hasId('c1'), held.hasId('c2'), held.hasKey({ scope: 'concept', key: '黑洞' }))
 * // => true false true
 */
export function regenHeldOf(intents = {}) {
    const ids = new Set(Object.keys(intents))
    const keys = new Set(Object.values(intents).map((it) => coreLedgerKeyOf({ scope: it.scope, key: it.key })))
    return { hasId: (id) => ids.has(id), hasKey: (c) => keys.has(coreLedgerKeyOf(c)) }
}

export default { coreMdFileOf, readMdStrict, diskMdHashOf, dirtyFileOf, hasMarker, hasDirty, markDirty, twinsDueOf, clearDirty, regenHeldOf }
