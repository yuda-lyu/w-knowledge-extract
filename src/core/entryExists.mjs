// entryExists.mjs — 路徑上有無項目之唯一判法(內部小件,不列入主入口)
//
// 【讀不到不等於沒有】fs.existsSync 把占用、權限、一時之讀取失敗一律回 false;以之決定封存、覆寫、撞名或完成與否者,會略過仍在之檔而回報完成,
//   或以改名覆寫已有之檔。本件只在確定沒有時回 false,判不出者拋錯,由呼叫端停在寫入之前或留待下次。

import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import { oneline } from './capturePackage.mjs'

/**
 * 路徑上有無項目(檔、夾、連結皆算有);讀不到即拋
 *
 * @param {String} file 輸入路徑(記錄未載者為 undefined 或空字串,視為沒有)
 * @param {String} [what='檔案'] 輸入該項目之名稱(錯誤訊息用)
 * @returns {Boolean} 回傳是否有
 * @throws {Error} 有無讀不到時拋出(訊息「<名稱>讀不到（<原因>）」,原錯誤為 cause)
 * @example
 * console.log(entryExists('no/such/dir/c1'))
 * // => false
 */
export function entryExists(file, what = '檔案') {
    if (!isestr(file)) return false
    const r = fsGetEntryKind(file)
    if (r.error) throw new Error(`${what}讀不到（${oneline(r.error?.message ?? r.error, 160)}）`, { cause: r.error })
    return r.success !== 'none'
}

export default { entryExists }
