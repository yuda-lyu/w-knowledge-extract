// coreVersionsByProvenance.mjs — 依產出鏈取核心版本(純讀;跨套件之產出鏈規格 §6 之提煉端選件)
//
// 【資料來源】各核心狀態檔之 changelog 每筆之 produced(core/producedChain;stage 為 extract、regen-core、rollback)——真理源為狀態檔,不讀 md。
//   舊記錄(無 produced 之 changelog 筆)不出現在結果(不回填);被回退而封存之版本不在現行狀態檔,故不出現。
// 【狀態檔不可用者拋】讀不到、毀損而無上一版、非本格式版本者,其版本是否合於條件無從得知:列出該等核心而拋,不略過——選件之後接的是撤出,
//   名單少列即漏撤而看不出來。沒有狀態檔者(連上一版亦無)沒有版本可列,不拋。
// 【條件】皆為「且」:stamp(輪次 stamp;null＝輪次外之手動操作)、stage、provider／seat(多步產出者比對 steps,同一步須同時合 provider 與 seat;單一形〔如回退之 null／null〕
//   比對其頂層 seat／provider)、since／until(比對 produced.at;含界)。未給之條件不限。
// 【條件之檢測】給了而無效者拒收(拋錯,先於讀集合),不改用預設:非一般物件(承自原型之條件不入未知鍵之檢查)、未知之鍵(誤拼)、型別不符、空字串、時刻不可解析、起晚於迄皆然——丟掉一個條件
//   會放寬成「全部有產出鏈之版本」,而選件之後接的是撤出。
// 【之後】選件之後之重處理或撤出走既有路徑(重審、regenCore、rollbackCore),本函數不寫任何東西。

import isobj from 'wsemi/src/isobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import { checkKeys, cmp, msOfTimeTZ } from '../core/capturePackage.mjs'
import { liveCoresOf } from '../stores/conceptSelection.mjs'
import { coreStoreOf } from '../stores/coreStore.mjs'
import { EXTRACT_API_HINT } from '../stores/extractHolds.mjs'

/** opt 之可用鍵 */
const OPT_KEYS = Object.freeze(['dirs', 'stamp', 'stage', 'provider', 'seat', 'since', 'until'])

/** 訊息至多列出之不可用核心數(其餘以總數表示) */
const UNUSABLE_SHOWN = 5

/**
 * 等值條件之檢核:非空字串或 null(null 選「該欄為 null」者);num 為 true 者(席號)另收有限數字
 *
 * @param {*} v 輸入條件值(undefined 為未給)
 * @param {String} name 輸入條件名(訊息用)
 * @param {Boolean} [num=false] 輸入是否另收有限數字
 * @returns {String|Number|null|undefined} 回傳條件值(原值;未給為 undefined)
 * @throws {Error} 型別不符時拋出(訊息不含輸入值)
 */
function condOf(v, name, num = false) {
    if (v === undefined || v === null || (isestr(v) && v.trim() !== '') || (num && Number.isFinite(v))) return v
    throw new Error(`coreVersionsByProvenance 之 opt.${name} 須為${num ? '數字、' : ''}非空字串或 null`)
}

/**
 * 時間條件轉毫秒:時刻字串須帶時差(省略偏移、只給日期、寬鬆寫法即拋——依主機時區解讀會使同一條件在不同主機選出不同版本);
 *   毫秒數與 Date 為確定之時刻,照收;其餘拋
 *
 * @param {*} v 輸入時間
 * @param {String} name 輸入條件名(訊息用)
 * @returns {Number} 回傳毫秒
 */
function msOf(v, name) {
    const n = v instanceof Date ? v.getTime() : (typeof v === 'number' ? v : msOfTimeTZ(v))
    if (!Number.isFinite(n)) throw new Error(`coreVersionsByProvenance 之 opt.${name} 須為可解析之時間（帶時差之時刻字串 YYYY-MM-DDTHH:mm:ss[.sss] 加 Z 或 ±hh:mm、毫秒數或 Date）`)
    return n
}

/**
 * 依產出鏈取核心版本(純讀):逐核心讀狀態檔之 changelog,取 produced 合於條件者
 *
 * @param {Object} stores 輸入集合物件，需含 cores(select)
 * @param {Object} opt 輸入設定物件(必填;條件給了而無效者拒收,不改用預設——見檔頭【條件之檢測】)
 * @param {Object} opt.dirs 輸入目錄物件(同每輪依賴之 dirs；取 core、coreState、state)
 * @param {String|null} [opt.stamp] 輸入輪次 stamp(14 碼;null＝輪次外之手動操作);未給不限
 * @param {String|null} [opt.stage] 輸入產出階段(extract、regen-core、rollback、standards-fix);未給不限
 * @param {String|null} [opt.provider] 輸入實際成交條目(多步者比對任一 steps;與 seat 並給時須同一步);未給不限
 * @param {Number|String|null} [opt.seat] 輸入席位(多步者之席號〔收數字或數字字串〕;單一形者之席位字串);未給不限
 * @param {String|Number|Date|null} [opt.since] 輸入起(含;比對 produced.at);字串須帶時差(YYYY-MM-DDTHH:mm:ss[.sss] 加 Z 或 ±hh:mm);未給或 null 不限
 * @param {String|Number|Date|null} [opt.until] 輸入迄(含;比對 produced.at;不得早於 since);格式同 since;未給或 null 不限
 * @returns {Promise} 回傳 Promise，resolve 回傳 [{ concept, version, produced }](依概念、版本排序;無 produced 之舊記錄不出現;給 since／until 時
 *   produced.at 非帶時差之舊值不符)
 * @throws {Error} stores 缺 cores.select、opt 非一般物件、含未知之鍵、opt.dirs 缺 core／state、stamp／stage／provider 非非空字串或 null、seat 非有限數字、非空字串或 null、
 *   since／until 不合(非帶時差之時刻字串、毫秒數或 Date)或 since 晚於 until 時拋出;皆先於讀集合。
 *   任一核心之狀態檔讀不到、毀損而無上一版或非本格式版本時拋出(訊息載核心 id 與原因)
 * @example
 * need test in nodejs.
 *
 * let rows = await coreVersionsByProvenance(stores, { dirs, provider: 'codex:gpt-6.1-terra', stage: 'extract' })
 * console.log(rows.map((x) => `${x.concept}@v${x.version}`))
 */
export async function coreVersionsByProvenance(stores, opt = {}) {

    //check
    if (!isobj(stores) || !isobj(stores.cores) || !isfun(stores.cores.select)) {
        throw new Error('coreVersionsByProvenance 需要 stores.cores.select（cores 集合）')
    }
    if (!isPlainObj(opt)) throw new Error('coreVersionsByProvenance 之 opt 須為一般物件')
    checkKeys(opt, OPT_KEYS, 'coreVersionsByProvenance 之 opt')
    if (!isobj(opt.dirs) || !isestr(opt.dirs.core) || !isestr(opt.dirs.state)) {
        throw new Error(`coreVersionsByProvenance 需要 opt.dirs（${EXTRACT_API_HINT.regenDirs}）`)
    }
    // 各只讀一次:檢核、判缺值與比對用同一值(重讀者可能第一次是不合之值、第二次是 null 而當成未給)
    const stamp = condOf(opt.stamp, 'stamp')
    const stage = condOf(opt.stage, 'stage')
    const provider = condOf(opt.provider, 'provider')
    const seat = condOf(opt.seat, 'seat', true)
    const { since: sinceIn, until: untilIn } = opt
    const since = sinceIn === undefined || sinceIn === null ? null : msOf(sinceIn, 'since')
    const until = untilIn === undefined || untilIn === null ? null : msOf(untilIn, 'until')
    if (since !== null && until !== null && since > until) throw new Error('coreVersionsByProvenance 之 opt.since 不得晚於 opt.until')
    const store = coreStoreOf(opt.dirs)

    // 一筆 produced 是否合於全部條件
    const match = (p) => {
        if (!isobj(p)) return false
        if (stamp !== undefined && p.stamp !== stamp) return false
        if (stage !== undefined && p.stage !== stage) return false
        if (since !== null || until !== null) {
            // 已存之 at 不帶時差者(手改之舊值;makeProduced 所寫者恆帶偏移)不知是哪一刻 → 不符,不依主機時區猜
            const t = msOfTimeTZ(p.at)
            if (!Number.isFinite(t) || (since !== null && t < since) || (until !== null && t > until)) return false
        }
        if (provider !== undefined || seat !== undefined) {
            const steps = Array.isArray(p.steps) ? p.steps : [{ seat: p.seat, provider: p.provider }]
            const ok = (s) => (provider === undefined || s.provider === provider) && (seat === undefined || String(s.seat) === String(seat))
            if (!steps.some(ok)) return false
        }
        return true
    }

    const out = []
    const unusable = []
    for (const rec of liveCoresOf(await stores.cores.select())) {
        const r = store.loadUsable(rec.id)
        if (r.status === 'missing') continue
        if (!r.readable) {
            unusable.push(`${rec.id}（${r.why}）`)
            continue
        }
        for (const c of Array.isArray(r.state.changelog) ? r.state.changelog : []) {
            if (match(c?.produced)) out.push({ concept: r.state.concept, version: c.version, produced: c.produced })
        }
    }
    if (unusable.length) throw new Error(`coreVersionsByProvenance：${unusable.length} 個核心之狀態檔不可用，其版本是否合於條件無從得知：${unusable.slice(0, UNUSABLE_SHOWN).join('、')}`)
    return out.sort((a, b) => cmp(a.concept, b.concept) || a.version - b.version)
}

export default { coreVersionsByProvenance }
