// regenCore.mjs — 令指定概念的核心知識「打掉重練」(維運能力)
//
// 【為何需要】模型輸出品質無法用程式可靠判定(規則式偵測會誤殺專有名詞音譯),故提供人工修復:
//   封存該概念之核心狀態與 md、刪核心記錄,下一輪以現有筆記從頭重練(v1),筆記本身不受影響。
// 【規則】①對象依 ops/opTarget 之序:同鍵而未完成之意圖先續作;同鍵之意圖已標 done 而管線尚未消化者不動任何核心,回 alreadyDone(重送同一指令時,
//     該核心之記錄已刪,重新選主核心會打掉同名之另一個核心);皆無才選主核心(coreForKey,與選題綁定一致;同鍵多核心時不取第一筆);
//   ②意圖先記(stores/regenIntent:逐核心 { key, scope, concept, file, stamp, by, at, done })→ 封存狀態檔(連 .prev;主檔缺亦封存 .prev)→ 封存 md
//     → 刪記錄(集合介面之 del)→ 結案該核心之待判 → 標 done。各步冪等:重跑同概念者一律先續作未完成之意圖——核心 id、md 檔名與時戳以意圖所載者
//     為準,不重新選核心(記錄已刪者,同鍵之另一核心不是它);封存檔撞名加序號;與進行中之提煉交錯時,提煉之 CAS(rev 比對)使其不寫回;
//     不刪檔(改名封存);檔之有無讀不到者拋(當成沒有會略過仍在之 .prev 或 md 而標 done);
//   ③不清 extractedAt:「已用過」是逐核心累積出處(狀態之 consumed),extractedAt 只是「曾被任一核心用過」之標記,
//     清掉會讓其他核心之統計失真;
//   ④失敗帳與影響留待由管線開工時消化已完成之意圖而清(跨行程之寫者只有管線;本函數不直接改帳——否則被管線之整份覆寫吃掉);
//     未完成之意圖每輪 WARN(須見),重跑本函數即續作;其間該核心與同鍵之概念由管線略過(stores/coreResume 之 regenHeldOf);
//   ⑤給 lockFile 時取執行鎖(管線持鎖中即拒絕;opt.staleMs 為持鎖者未宣告陳舊期限時所用),避免與管線同時動同一核心;
//   ⑥結案該核心之待判(以核心 id 為鍵之持久物全集:筆記層、爭議、主張、核心之存量處置;未結與已豁免皆結——新核心沿用同一 id、
//     條目編號自 C1／D1 重新配發,舊登錄與舊裁示不得作用於新條目;結案方式記打掉重練與執行者,豁免之裁示仍留於記錄供追溯);
//   ⑦opt.dryRun:只回將封存之檔、將刪之記錄與將結案之待判(plan),不寫任何東西(意圖檔損壞者亦不隔離,只於 messages 寫明)。

import fs from 'fs'
import path from 'path'
import isobj from 'wsemi/src/isobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { entryExists, normalizeConcept, resolveHold } from '../core/capturePackage.mjs'
import { liveCoresOf } from '../stores/conceptSelection.mjs'
import { ARCHIVE_TAGS, coreStoreOf, coreAuxDirs } from '../stores/coreStore.mjs'
import { strictReader, boolOf, estrOf, isFileStamp, stampOf } from '../core/extractOptions.mjs'
import { uniquePathOf } from '../core/uniquePath.mjs'
import { intakeLineOf, intakeStoresOf, lineLogOf } from '../core/textSafe.mjs'
import { coreMdFileOf } from '../stores/coreResume.mjs'
import { EXTRACT_API_HINT, coreHoldsToCloseOf } from '../stores/extractHolds.mjs'
import { readRegenIntents, writeRegenIntents } from '../stores/regenIntent.mjs'
import { lockOptOf, opClockOf, runInOpLock } from './opLock.mjs'
import { regenTargetOf } from './opTarget.mjs'

/** regenCore 可給之選項鍵(domain 不讀:與 rollbackCore 共用同一份選項之呼叫端會一併給) */
const REGEN_OPT_KEYS = Object.freeze(['dirs', 'domain', 'lockFile', 'staleMs', 'stamp', 'by', 'clock', 'dryRun'])

/**
 * 列出現有核心(排除已併入他核心之分身;依版本、筆記數降冪)
 *
 * @param {Object} stores 輸入集合物件，需含 cores(w-data-pipeline openCollection 介面，取 select)
 * @returns {Promise} 回傳 Promise，resolve 回傳核心記錄陣列
 * @throws {Error} stores 非物件或缺 stores.cores.select 時拋出
 * @example
 * need test in nodejs.
 *
 * let cores = await listCores(stores)
 * console.log(cores.length)
 */
export async function listCores(stores) {

    //check
    if (!isobj(stores) || !isobj(stores.cores) || !isfun(stores.cores.select)) {
        throw new Error('listCores 需要 stores.cores.select（cores 集合）')
    }

    const cores = await stores.cores.select()
    return liveCoresOf(cores).sort((a, b) => (b.version || 0) - (a.version || 0) || (b.noteCount || 0) - (a.noteCount || 0))
}

/**
 * 打掉指定概念的核心:意圖先記 → 封存狀態檔(連 .prev)與 md(改名至核心之封存目錄,不刪)→ 刪核心記錄 → 結案該核心之待判 → 標 done;
 * 下一輪管線開工消化意圖(清該核心之失敗帳與影響留待)後,以現有筆記從頭重練(v1),筆記本身與其 extractedAt 皆不受影響
 *
 * @param {Object} stores 輸入集合物件，需含 cores(select、del)、notes(select)、holds(get／replace／select;該核心之待判隨重練結案)
 * @param {String} conceptArg 輸入欲重練之概念名稱字串(以 normalizeConcept 正規化後比對；先找概念層、再找類別層)
 * @param {Object} opt 輸入設定物件(必填)
 * @param {Object} opt.dirs 輸入目錄物件(同每輪依賴之 dirs；取 core、coreState、state)
 * @param {String} [opt.lockFile] 輸入執行鎖檔路徑(與管線同一把)，給了即取鎖、管線持鎖中即拒絕
 * @param {Integer} [opt.staleMs] 輸入取鎖時持鎖者未宣告陳舊期限所用之毫秒數
 * @param {String} [opt.stamp] 輸入封存檔名之時間戳(單一檔名,至多 64 字;不收路徑分隔、冒號等不能作檔名者)，預設 clock.stamp8()(續作者沿用意圖之時戳;
 *   意圖所載者不能作檔名時改用本值並於 messages 寫明)
 * @param {String} [opt.by='api'] 輸入執行者(意圖與待判結案之處置方式記之;壓成單行)
 * @param {Object} [opt.clock] 輸入時鐘(取 iso8、stamp8)，未給依預設時區;iso8() 須帶時差(YYYY-MM-DDTHH:mm:ss[.sss] 加 Z 或 ±hh:mm),stamp8() 之限制同 opt.stamp
 * @param {Boolean} [opt.dryRun=false] 輸入預演:只回 plan,不寫任何東西
 * @returns {Promise} 回傳 Promise，resolve 回傳 { ok:Boolean, notFound:Boolean, locked?:Boolean, dryRun?:Boolean, coreId(所重練之核心;找不到或鎖住者無), concept, version, availableNotes, archived:Array,
 *   holdsResolved:Array(結案之登錄鍵), plan?:{ state, prev, md, record:Boolean, holds:Array, stamp(未給 opt.stamp、意圖亦無可用者而時鐘取不到可作檔名之時戳者為空字串) }(預演), messages:Array };
 *   同概念之前次重練已完成而管線尚未消化者不動任何核心,回 { ok:true, alreadyDone:true, coreId(前次所重練者), concept, version:null, archived:[], holdsResolved:[], messages }
 *   (預演同,不帶 plan;無 availableNotes);
 *   執行鎖釋放失敗者 messages 末項寫明(ok 不變);本體拋錯而釋放亦失敗者拋新錯誤(訊息＝原錯誤之訊息加該說明,cause 為原錯誤,原有之 code 帶出)
 * @throws {Error} stores 缺必要方法(含 holds)、opt.dirs 缺 core／state、opt 含不認得之鍵、或 lockFile／staleMs／stamp／by／dryRun 給了而無效(訊息「invalid opt.<鍵>: must be
 *   <種類>」)時拋出,皆先於任何讀寫;自備時鐘之 iso8() 非帶時差之時刻字串或 stamp8() 不能作檔名時拋出(訊息同式,名稱為
 *   opt.clock.iso8()、opt.clock.stamp8()),先於取鎖(預演不驗;給了 opt.stamp 者照驗);狀態檔、上一版或 md 之有無讀不到時拋出(記意圖之前即拋者什麼都沒改;其後者重跑即續作)
 * @example
 * need test in nodejs.
 *
 * let r = await regenCore(stores, '光合作用', { dirs, lockFile })
 * console.log(r.ok)
 */
export async function regenCore(stores, conceptArg, opt = {}) {

    //check, 本函數實際用到之集合方法須一併檢查(缺者要到封存之後才拋原生 TypeError,留下半套狀態)
    if (!isobj(stores) || !isobj(stores.cores) || !isfun(stores.cores.select)) {
        throw new Error('regenCore 需要 stores.cores.select（cores 集合）')
    }
    if (!isfun(stores.cores.del)) {
        throw new Error('regenCore 需要 stores.cores.del（集合介面之刪除）')
    }
    if (!isobj(stores.notes) || !isfun(stores.notes.select)) {
        throw new Error('regenCore 需要 stores.notes.select（notes 集合）')
    }
    if (!isobj(opt) || !isobj(opt.dirs) || !isestr(opt.dirs.core) || !isestr(opt.dirs.state)) {
        throw new Error(`regenCore 需要 opt.dirs（${EXTRACT_API_HINT.regenDirs}）`)
    }
    if (!['get', 'replace', 'select'].every((m) => isfun(stores.holds?.[m]))) {
        throw new Error(`regenCore 需要 holds 集合（具 get／replace／select 方法；${EXTRACT_API_HINT.holdsStore}）——該核心之未結待判須隨重練結案`)
    }
    const rd = strictReader('regenCore', opt, 'opt', REGEN_OPT_KEYS)
    const lockOpt = lockOptOf(rd)
    const dryRun = boolOf(rd, 'dryRun', false)
    const ownStamp = stampOf(rd, 'stamp')
    const ownBy = estrOf(rd, 'by')
    if (!isestr(conceptArg)) {
        return { ok: false, notFound: true, archived: [], holdsResolved: [], messages: [`找不到概念「${conceptArg}」的核心知識`] }
    }

    // 時鐘所給之值先驗再取鎖(ops/opLock 檔頭;意圖、待判之結案時刻與封存檔名皆用之,意圖檔之隔離亦是寫入):給了 opt.stamp 或續作者亦驗;預演不驗
    const clock = opClockOf(opt.clock, 'opt.clock')
    if (!dryRun) {
        clock.iso8()
        clock.stamp8()
    }
    // 預演所顯示之時戳:只有未給 opt.stamp 而意圖亦無可用者才試取;取不到或不能作檔名者為空字串(預演不寫檔,不因時鐘而失敗)
    const previewStamp = () => {
        try {
            return clock.stamp8()
        }
        catch {
            return ''
        }
    }

    stores = intakeStoresOf(stores)
    return runInOpLock(lockOpt, {
        onLocked: (m) => ({ ok: false, notFound: false, locked: true, archived: [], holdsResolved: [], messages: [`管線執行中，未重練：${m}`] }),
        onLeft: (r, why) => ({ ...r, messages: [...r.messages, why] }),
        body: async () => {
            const dirs = opt.dirs
            const at = dryRun ? '' : clock.iso8()
            const stampNow = dryRun ? '' : clock.stamp8()
            const by = ownBy ? intakeLineOf(ownBy) : 'api'
            const key = normalizeConcept(conceptArg)
            const messages = []
            const cores = await stores.cores.select()
            // 對象(ops/opTarget):未完成之意圖先續作,以其所載之核心為準(記錄已刪者 target 為 null);已完成而待消化者不動任何核心;皆無才選主核心
            const intents = readRegenIntents(dirs, { stamp: stampNow, log: lineLogOf({ warn: (m) => messages.push(m) }), quarantine: !dryRun })
            const found = regenTargetOf(cores, key, intents.cores)
            if (!found) return { ok: false, notFound: true, archived: [], holdsResolved: [], messages: [...messages, `找不到概念「${conceptArg}」的核心知識`] }
            const { id, rec: target } = found
            if (found.mode === 'done') {
                const concept = intents.cores[id].concept || conceptArg
                messages.push(`概念「${concept}」：該核心（${id}）已重練完成，待管線下一輪消化；要重練同名之另一個核心，於其後再執行`)
                return { ok: true, alreadyDone: true, ...(dryRun ? { dryRun: true } : {}), notFound: false, coreId: id, concept, version: null, archived: [], holdsResolved: [], messages }
            }
            const prior = intents.cores[id]?.done === false ? intents.cores[id] : null
            // 續作沿用意圖之時戳;所載者不能作檔名(舊版收下而卡在封存)即改用新時戳,否則每次續作都停在同一步
            const priorStamp = isFileStamp(prior?.stamp) ? prior.stamp : ''
            const stamp = priorStamp || ownStamp || (dryRun ? previewStamp() : stampNow)
            const concept = target?.concept || prior?.concept || conceptArg
            const scope = target?.scope || prior?.scope || 'concept'
            const notes = await stores.notes.select()
            const available = notes.filter((n) => (n.concepts || []).some((c) => normalizeConcept(c) === key))
            const priorWord = `前次重練（${priorStamp || '時戳不能作檔名'}）`
            messages.push(target
                ? `概念「${concept}」：現為 v${target.version}（依據 ${target.noteCount} 篇），可用筆記 ${available.length} 篇${prior ? `；${priorWord}未完成，續作` : ''}`
                : `概念「${concept}」：${priorWord}中斷於刪記錄之後，續作；可用筆記 ${available.length} 篇`)
            if (prior && !priorStamp) messages.push(`前次重練之意圖所載時戳不能作檔名，封存改用${stamp ? ` ${stamp}` : '執行時之時戳'}`)
            if (!stamp) messages.push('封存檔名之時戳於執行時取自時鐘（預演時取不到可用者）')

            const store = coreStoreOf(dirs)
            const aux = coreAuxDirs(dirs)
            const mdFile = coreMdFileOf(dirs, id, prior, target)
            const how = `打掉重練（regenCore；執行者 ${by}）：舊核心已封存，新核心自 v1 重起、條目編號重新配發`
            const holdsToClose = await coreHoldsToCloseOf(stores.holds, id)
            const planned = (file, what) => (entryExists(file, what) ? file.replace(/\\/g, '/') : '')
            const plan = {
                state: planned(store.fileOf(id), '狀態檔'),
                prev: planned(store.prevOf(id), '狀態檔之上一版'),
                md: planned(mdFile, '核心 md'),
                record: !!target,
                holds: holdsToClose.map((h) => h.id),
                stamp,
            }
            if (dryRun) {
                messages.push(`預演：將封存 ${[plan.state, plan.prev, plan.md].filter(Boolean).length} 檔、刪記錄 ${plan.record ? 1 : 0} 筆、結案待判 ${plan.holds.length} 則（未結 ${holdsToClose.filter((h) => h.status === 'open').length}、已豁免 ${holdsToClose.filter((h) => h.status === 'waived').length}）；未寫入`)
                return { ok: true, dryRun: true, notFound: false, coreId: id, concept, version: target?.version ?? null, availableNotes: available.length, archived: [], holdsResolved: [], plan, messages }
            }

            // ①意圖先記(續作者沿用其時戳與發起時刻);所需之材料(記錄、筆記、待判、意圖)皆於寫入之前讀入
            intents.cores[id] = { key, scope, concept, file: mdFile.replace(/\\/g, '/'), stamp, by, at: isestr(prior?.at) ? prior.at : at, done: false }
            writeRegenIntents(dirs, intents)
            // ②封存狀態檔(連 .prev;主檔缺亦封存 .prev——否則新核心首次寫入前狀態檔若損壞,會自舊版 .prev 還原出被打掉之核心)
            const archived = []
            const st = store.archive(id, ARCHIVE_TAGS.regen, stamp)
            if (st) archived.push(st.replace(/\\/g, '/'))
            // ③封存 md(撞名加序號)
            if (entryExists(mdFile, '核心 md')) {
                fs.mkdirSync(aux.archive, { recursive: true })
                const to = uniquePathOf(path.join(aux.archive, `${id}.md.${ARCHIVE_TAGS.regen}-${stamp}`), '.md')
                fs.renameSync(mdFile, to)
                archived.push(to.replace(/\\/g, '/'))
            }
            messages.push(archived.length ? `已封存：${archived.join('、')}` : '無狀態檔與 md 可封存（已封存或不存在）')
            // ④刪記錄(集合介面;進行中之提煉若於其後寫回,會因狀態檔已封存而 CAS 失敗、不寫投影)
            if (target) {
                await stores.cores.del(id)
                messages.push('已刪除核心索引記錄')
            }
            // ⑤結案該核心之待判(未結與已豁免;新核心沿用同一 id、條目編號重新配發——舊登錄與舊裁示不得作用於新條目)
            const holdsResolved = []
            for (const h of holdsToClose) {
                await resolveHold(stores.holds, h.id, { at, how })
                holdsResolved.push(h.id)
            }
            if (holdsResolved.length) messages.push(`已結案該核心之待判 ${holdsResolved.length} 則`)
            // ⑥標 done:失敗帳與影響留待由管線開工時消化
            intents.cores[id] = { ...intents.cores[id], done: true, doneAt: at }
            writeRegenIntents(dirs, intents)
            messages.push('重練意圖已記（管線下一輪開工時清其失敗帳與影響留待，再以現有筆記從頭重練）')
            return { ok: true, notFound: false, coreId: id, concept, version: target?.version ?? null, availableNotes: available.length, archived, holdsResolved, messages }
        },
    })
}

export default { listCores, regenCore }
