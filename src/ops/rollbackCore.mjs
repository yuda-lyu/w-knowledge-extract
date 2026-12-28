// rollbackCore.mjs — 令指定概念之核心知識回退至較早之版本(維運能力;與 regenCore 之「打掉重練」相對:不重來,只退回)
//
// 【既有能力之盤點(本函數之依據)】①regenCore:封存整個核心、自 v1 重練(破壞性、非回退);②`prev`(核心狀態檔之上一份,每次寫入前由 coreStore.save 存):
//   只有「上一次寫入前」之內容——只落帳之寫入(略過、逾限標已用、已見衝突)不升知識版本,故 .prev 之版本可能與現版相同;③archive(壞檔隔離、重練、分身併入):
//   皆為另一類之封存;④essenceHistory、主張之 history(只對 revise 記 before):不足以逆推完整狀態。——無任何既有能力可回到指定版本,故新增本函數。
// 【回退之唯一來源是 .prev】只在 .prev 之版本恰為 toVersion(且低於現版)時可回退;不是者明確拒絕(refused,附原因碼與現況),不猜、不由 changelog 逆推。
//   (實務上緊接於升版之後之回退成立;其後若有只落帳之寫入,.prev 已被覆蓋為同版,即無從回退——須另有逐版快照才能回到任意版,見 sgud 狀態之已知缺口。)
// 【步驟】①取執行鎖(給 lockFile 時;管線持鎖中即拒絕)→ ②選對象(ops/opTarget:同鍵核心中有未完成之回退者先續作,皆無才選主核心)、讀現版與待判;非續作者讀 .prev、驗可回退 → ③組回退後之狀態(.prev 之內容
//   ＋一筆 changelog:mode 'rollback'、produced〔stage 'rollback'、不呼叫 AI 故 seat／provider 同時 null、stamp 為 null〕;version 即 toVersion)→ ④投影之材料讀畢
//   (筆記、推定判定,並先渲染一次)→ ⑤被回退之版本封存(狀態檔複本,標記 rollback;主檔仍在直到被新內容以 CAS 取代,無「無主檔」之空窗)→ ⑥投影未完成之標記
//   (dirty)→ 寫狀態(本次渲染之雜湊已於④算出並列入,一次寫成——其後之投影不再存檔,.prev 即被回退之版本)→ ⑦md 投影與 cores 記錄重渲染(coreProjection.writeProjections;需 opt.domain＝管線所用之 domain)→ ⑧結案該核心之待判(比照 regenCore:
//   以核心 id 為鍵之持久物全集;舊登錄與舊裁示不得作用於回退後之條目)。
// 【中斷與續作】⑥寫狀態之前任一步失敗者什麼都沒改(標記與複本撤回);之後失敗者重跑同一指令即續作——現版末筆 changelog 為 rollback,且標記仍在(投影未完成)或
//   仍有登錄時刻不晚於該次回退之待判:只補投影與結案,不再封存、不再寫 changelog,回傳之 archived 為空。皆已完成者照常拒絕(to-version-not-lower)。
//   續作先於選主核心:回退使版本降低,同鍵之另一核心可能因此成為主核心,重選即改做了它。給了 toVersion 而與前次所退回之版本不同者以 rollback-unfinished 拒絕。
//   續作所需之讀取(狀態、標記、待判、筆記、md)任一失敗者以 state-unreadable 拒絕而不當成已完成;登錄時刻無法比較之待判維持未結,於 messages 寫明。
// 【連動】已用筆記(consumed)、已見(seen)、已見衝突等隨狀態回到該版之值——回退之版本所消化之筆記回到「未消化」,下一輪依既有選篇規則重新處理(重處理走既有路徑)。
//   失敗帳與影響留待不動(退避僅影響排序)。
// 【md 之 changelog 末筆】回退之 changelog 筆沿用回退後版本末筆之 batch——渲染之 front matter「notes」取末筆之 batch,如此回退後之 md 與該版當時之 md 逐位元組相同。

import path from 'path'
import isobj from 'wsemi/src/isobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import { jsonClone as clone, makeProduced, msOfTimeTZParam, normalizeConcept, oneline, pkgIdOf, resolveClockCfg, resolveHold } from '../core/capturePackage.mjs'
import { strictReader, boolOf, estrOf, fileStampArg, stampOf } from '../core/extractOptions.mjs'
import { intOr } from '../core/readValues.mjs'
import { intakeLineOf, intakeStoresOf, lineLogOf } from '../core/textSafe.mjs'
import { twinsOf } from '../stores/conceptSelection.mjs'
import { coreMdFileOf, diskMdHashOf, markDirty, readMdStrict, twinsDueOf } from '../stores/coreResume.mjs'
import { ARCHIVE_TAGS, coreAuxDirs, coreStoreOf } from '../stores/coreStore.mjs'
import { createNoTopCache } from '../stores/contentCache.mjs'
import { renderOf, writeProjections } from '../stores/coreProjection.mjs'
import { NO_TOP_CACHE_FILE } from '../stores/extractFiles.mjs'
import { EXTRACT_API_HINT, coreHoldsToCloseOf } from '../stores/extractHolds.mjs'
import { lockOptOf, runInOpLock } from './opLock.mjs'
import { rollbackTargetOf } from './opTarget.mjs'

/** rollbackCore 可給之選項鍵 */
const ROLLBACK_OPT_KEYS = Object.freeze(['dirs', 'domain', 'toVersion', 'lockFile', 'staleMs', 'stamp', 'by', 'clock', 'dryRun'])

/**
 * 回退被拒之原因碼(refused 之值;rollbackCore 之回傳):
 *   no-core 找不到核心、state-unreadable 現版狀態檔(或判定、續作前次回退所需者:同名核心之狀態、投影標記、待判、筆記、md)讀不了、no-prev 無上一份(.prev)可讀、
 *   to-version-invalid toVersion 非非負整數、to-version-not-lower toVersion 不低於現版、version-unavailable 上一份之版本不是 toVersion(只可回到 .prev 之版本)、
 *   prev-mismatch 上一份屬另一概念、rollback-unfinished 該概念有未完成之回退而 toVersion 不是其所退回之版本
 *
 * @type {Object}
 */
export const ROLLBACK_REFUSED = Object.freeze({
    noCore: 'no-core',
    stateUnreadable: 'state-unreadable',
    noPrev: 'no-prev',
    toVersionInvalid: 'to-version-invalid',
    toVersionNotLower: 'to-version-not-lower',
    versionUnavailable: 'version-unavailable',
    prevMismatch: 'prev-mismatch',
    unfinished: 'rollback-unfinished',
})

/**
 * 令指定概念之核心回退至指定版本(至少回前一版;來源唯一為 .prev,見檔頭):被回退之版本封存(狀態檔複本)、回退後之狀態記一筆 changelog(mode 'rollback',
 * produced.stage 'rollback'、不呼叫 AI 故 steps 以不呼叫 AI 之單一形〔seat、provider 同時 null〕表達)、md 與 cores 記錄重渲染、該核心之待判結案;
 * 不可回退者(找不到、狀態讀不了、無上一份、版本不符…)明確拒絕(ok:false 與 refused 原因碼),不改任何東西
 *
 * @param {Object} stores 輸入集合物件，需含 cores(select、replace)、notes(select)、holds(get／replace／select;該核心之待判隨回退結案)
 * @param {String} conceptArg 輸入欲回退之概念名稱字串(以 normalizeConcept 正規化後比對；先找概念層、再找類別層)
 * @param {Object} opt 輸入設定物件(必填)
 * @param {Object} opt.dirs 輸入目錄物件(同每輪依賴之 dirs；取 core、coreState、state)
 * @param {Object} opt.domain 輸入提煉 domain(管線所用者,如 flow.info().domains.extract;md 投影以之渲染,版型須與管線同版)
 * @param {Integer} [opt.toVersion] 輸入欲回到之版本(非負整數,收數字字串;須低於現版且等於 .prev 之版本;不合者以拒絕碼回報而不拋);未給＝上一份之版本(前一版)
 * @param {String} [opt.lockFile] 輸入執行鎖檔路徑(與管線同一把)，給了即取鎖、管線持鎖中即拒絕
 * @param {Integer} [opt.staleMs] 輸入取鎖時持鎖者未宣告陳舊期限所用之毫秒數
 * @param {String} [opt.stamp] 輸入封存檔名之時間戳(單一檔名,至多 64 字;不收路徑分隔、冒號等不能作檔名者)，預設 clock.stamp8()
 * @param {String} [opt.by='api'] 輸入執行者(待判結案之處置方式記之;壓成單行)
 * @param {Object} [opt.clock] 輸入時鐘(取 iso8、stamp8)，未給依預設時區；iso8() 為寫入時刻(產出鏈之格式:YYYY-MM-DDTHH:mm:ss±hh:mm,不收 Z 與毫秒)
 * @param {Boolean} [opt.dryRun=false] 輸入預演:只驗可否回退並回 plan,不寫任何東西
 * @returns {Promise} 回傳 Promise，resolve 回傳 { ok:Boolean, notFound?:Boolean, locked?:Boolean, refused?:String(ROLLBACK_REFUSED 之值), dryRun?:Boolean, concept, coreId,
 *   fromVersion, toVersion, archived:Array(被回退之版本之封存檔), holdsResolved:Array(結案之登錄鍵), produced?:Object(寫入 changelog 之產出鏈), plan?:{ coreId, fromVersion, toVersion, archive:Boolean, holds:Array }(預演), messages:Array };
 *   執行鎖釋放失敗者 messages 末項寫明(ok 不變);本體拋錯而釋放亦失敗者拋新錯誤(訊息＝原錯誤之訊息加該說明,cause 為原錯誤,原有之 code 帶出)
 * @throws {Error} stores 缺必要方法、opt.dirs 缺 core／state、opt.domain 缺 renderState、opt 含不認得之鍵、或 lockFile／staleMs／stamp／by／dryRun 給了而無效
 *   (訊息「invalid opt.<鍵>: must be <種類>」)時拋出,皆先於任何讀寫;時鐘之寫入時刻非帶時差之時刻字串
 *   (invalid opt.clock.iso8(): …)或不合產出鏈之格式、stamp8() 不能作檔名(invalid opt.clock.stamp8(): …)時拋出(任何寫入前;預演不取、不檢)
 * @example
 * need test in nodejs.
 *
 * let r = await rollbackCore(stores, '光合作用', { dirs, domain, toVersion: 3, lockFile })
 * console.log(r.ok, r.fromVersion, r.toVersion)
 */
export async function rollbackCore(stores, conceptArg, opt = {}) {

    //check, 本函數實際用到之集合方法須一併檢查(缺者要到寫入之後才拋原生 TypeError,留下半套狀態)
    if (!isobj(stores) || !isobj(stores.cores) || !isfun(stores.cores.select) || !isfun(stores.cores.replace)) {
        throw new Error('rollbackCore 需要 stores.cores.select 與 stores.cores.replace（cores 集合）')
    }
    if (!isobj(stores.notes) || !isfun(stores.notes.select)) {
        throw new Error('rollbackCore 需要 stores.notes.select（notes 集合）')
    }
    if (!isobj(opt) || !isobj(opt.dirs) || !isestr(opt.dirs.core) || !isestr(opt.dirs.state)) {
        throw new Error(`rollbackCore 需要 opt.dirs（${EXTRACT_API_HINT.regenDirs}）`)
    }
    if (!isobj(opt.domain) || !isfun(opt.domain.renderState)) {
        throw new Error('rollbackCore 需要 opt.domain（管線所用之提煉 domain，如 flow.info().domains.extract；md 投影以之渲染）')
    }
    if (!['get', 'replace', 'select'].every((m) => isfun(stores.holds?.[m]))) {
        throw new Error(`rollbackCore 需要 holds 集合（具 get／replace／select 方法；${EXTRACT_API_HINT.holdsStore}）——該核心之未結待判須隨回退結案`)
    }
    const rd = strictReader('rollbackCore', opt, 'opt', ROLLBACK_OPT_KEYS)
    const lockOpt = lockOptOf(rd)
    const dryRun = boolOf(rd, 'dryRun', false)
    const ownStamp = stampOf(rd, 'stamp')
    const ownBy = estrOf(rd, 'by')
    // 未給為 null(＝上一份之版本);給了而非非負整數為 NaN(以拒絕碼回報,見下)
    const wanted = rd.status('toVersion') === 'absent' ? null : intOr(rd.read('toVersion'), NaN, 0)
    const messages = []
    const fail = (refused, text, extra = {}) => ({ ok: false, refused, notFound: refused === ROLLBACK_REFUSED.noCore, archived: [], holdsResolved: [], messages: [...messages, text], ...extra })
    if (!isestr(conceptArg)) return fail(ROLLBACK_REFUSED.noCore, `找不到概念「${conceptArg}」的核心知識`)

    stores = intakeStoresOf(stores)
    return runInOpLock(lockOpt, {
        onLocked: (m) => ({ ok: false, locked: true, archived: [], holdsResolved: [], messages: [`管線執行中，未回退：${m}`] }),
        onLeft: (r, why) => ({ ...r, messages: [...r.messages, why] }),
        body: async () => {
            const dirs = opt.dirs
            const clock = isfun(opt.clock?.iso8) && isfun(opt.clock?.stamp8) ? opt.clock : resolveClockCfg(opt.clock)
            const by = ownBy ? intakeLineOf(ownBy) : 'api'
            const key = normalizeConcept(conceptArg)
            const cores = await stores.cores.select()
            const log = lineLogOf({ warn: (m) => messages.push(m) })
            const store = coreStoreOf(dirs, { log })
            const aux = coreAuxDirs(dirs)
            // 寫入時刻與時戳(只於真要寫入時取;預演不取):時刻須帶時差,時戳須能作檔名(給了 opt.stamp 或只結案待判者亦驗,同 regenCore),不合即拋
            const timeOf = () => {
                const at = clock.iso8()
                msOfTimeTZParam(at, 'opt.clock.iso8()', { required: true })
                const stampNow = fileStampArg(clock.stamp8())
                return { at, stamp: ownStamp ?? stampNow }
            }
            // 投影之材料:筆記全表與出處之推定判定(逐篇讀 md 者只讀一次,寫入前之渲染已讀者寫入後不再讀)
            const envOf = async ({ at, stamp }) => {
                const notesById = new Map((await stores.notes.select()).map((n) => [n.id, n]))
                const noTop = createNoTopCache(path.join(dirs.state, NO_TOP_CACHE_FILE), opt.domain.evidenceRule ?? null)
                const memo = new Map()
                const noTopOf = (nid) => {
                    if (!memo.has(nid)) memo.set(nid, noTop.of(notesById.get(nid)))
                    return memo.get(nid)
                }
                return { aux, at, stamp, store, log, cores, stores, notesById, noTopOf }
            }
            const closeAll = async (list, at, a, b) => {
                const how = `回退（rollbackCore；執行者 ${by}）：核心已自 v${a} 回退至 v${b}，其後各版之條目不再存在，舊登錄與舊裁示不得作用於回退後之條目`
                for (const h of list) await resolveHold(stores.holds, h.id, { at, how })
                if (list.length) messages.push(`已結案該核心之待判 ${list.length} 則`)
                return list.map((h) => h.id)
            }
            const found = await rollbackTargetOf(cores, key, { store, aux, holds: stores.holds })
            if (!found) return fail(ROLLBACK_REFUSED.noCore, `找不到概念「${conceptArg}」的核心知識`)
            const { rec: target, cur } = found
            const id = target.id
            const file = coreMdFileOf(dirs, id, target)
            if (found.mode === 'blocked') return fail(ROLLBACK_REFUSED.stateUnreadable, `概念「${target.concept}」：${found.why}，無從判定前次回退是否完成，不續作（未改任何東西；排除後重跑）`, { concept: target.concept, coreId: id, ...(cur.status === 'ok' ? { fromVersion: cur.state.version } : {}) })
            if (cur.status !== 'ok') return fail(ROLLBACK_REFUSED.stateUnreadable, `概念「${target.concept}」之狀態檔不是可寫之正常狀態（${cur.status}${cur.error ? `：${cur.error}` : ''}），不回退（先跑一輪提煉段之維護修復）`, { concept: target.concept, coreId: id })
            const from = cur.state.version
            const base = { concept: target.concept, coreId: id, fromVersion: from }
            // 時刻無法判讀者(登錄或該次回退)分不出登錄於回退之前或之後:維持未結並寫明,不當成其後之新登錄而無聲略過
            if (found.unread.length) messages.push(`另有 ${found.unread.length} 則待判之登錄時刻無法與前次回退之時刻比較，維持未結`)

            // 續作(見檔頭【中斷與續作】):現版即前次回退所寫者,只補其未完成之投影與結案
            if (found.mode === 'resume') {
                const { last, undone, left } = found
                const word = `前次回退「${target.concept}」v${last.from} → v${from}`
                if (Number.isNaN(wanted)) return fail(ROLLBACK_REFUSED.toVersionInvalid, 'toVersion 須為非負整數', base)
                if (wanted !== null && wanted !== from) return fail(ROLLBACK_REFUSED.unfinished, `${word}（核心 ${id}）尚未完成，toVersion ${wanted} 不是其所退回之版本，不回退（未改任何東西；先不給 toVersion 重跑以完成前次之回退，再執行本次）`, { ...base, toVersion: wanted })
                const info = { ...base, fromVersion: last.from, toVersion: from }
                const todo = `${undone ? '重渲染 md 與記錄、' : ''}結案待判 ${left.length} 則`
                if (dryRun) return { ok: true, dryRun: true, ...info, archived: [], holdsResolved: [], plan: { coreId: id, fromVersion: last.from, toVersion: from, archive: false, holds: left.map((h) => h.id) }, messages: [...messages, `預演：${word} 中斷於狀態寫入之後，將續作（${todo}）；未寫入`] }
                const now = timeOf()
                if (undone) {
                    // 材料於寫入前讀畢(標記之內容、筆記與其推定判定、磁碟之 md、待併分身之 md),任一讀不到即拒,什麼都沒改
                    let env
                    try {
                        env = await envOf(now)
                        twinsDueOf(aux, id, cur.state.rev)
                        renderOf(cur.state, opt.domain, env, id)
                        diskMdHashOf(file)
                        for (const tw of twinsOf(cores, target)) readMdStrict(tw.file)
                    }
                    catch (e) {
                        return fail(ROLLBACK_REFUSED.stateUnreadable, `${word}：續作所需之材料未能讀畢（${oneline(e?.message ?? e, 160)}），不續作（未改任何東西；排除後重跑）`, base)
                    }
                    await writeProjections({ id, file, state: cur.state, env, domain: opt.domain })
                }
                messages.push(`${word} 中斷於狀態寫入之後，已續作（${todo}）`)
                const holdsResolved = await closeAll(left, now.at, last.from, from)
                return { ok: true, ...info, archived: [], holdsResolved, produced: last.produced, messages }
            }
            const holds = await coreHoldsToCloseOf(stores.holds, id)

            const prev = store.loadPrev(id)
            if (prev.status !== 'ok') return fail(ROLLBACK_REFUSED.noPrev, `概念「${target.concept}」（現為 v${from}）無上一份狀態（.prev）可讀（${prev.status}），不回退`, base)
            const to = wanted ?? prev.state.version
            if (!(to >= 0)) return fail(ROLLBACK_REFUSED.toVersionInvalid, 'toVersion 須為非負整數', base)
            if (to >= from) return fail(ROLLBACK_REFUSED.toVersionNotLower, `概念「${target.concept}」現為 v${from}，toVersion ${to} 不低於現版，不回退`, { ...base, toVersion: to })
            if (prev.state.version !== to) return fail(ROLLBACK_REFUSED.versionUnavailable, `概念「${target.concept}」現為 v${from}，上一份狀態（.prev）為 v${prev.state.version}，無從回到 v${to}（只可回到 .prev 之版本；回退來源唯一為 .prev）`, { ...base, toVersion: to })
            if (normalizeConcept(prev.state.concept) !== normalizeConcept(cur.state.concept)) return fail(ROLLBACK_REFUSED.prevMismatch, `上一份狀態屬概念「${prev.state.concept}」而非「${cur.state.concept}」，不回退`, { ...base, toVersion: to })

            const info = { ...base, toVersion: to }
            if (dryRun) {
                messages.push(`預演：將回退「${target.concept}」v${from} → v${to}（封存現版狀態檔複本 1 份、重渲染 md 與記錄、結案待判 ${holds.length} 則）；未寫入`)
                return { ok: true, dryRun: true, ...info, archived: [], holdsResolved: [], plan: { coreId: id, fromVersion: from, toVersion: to, archive: true, holds: holds.map((h) => h.id) }, messages }
            }

            // 寫入時刻先驗、產出鏈先組(不呼叫 AI;輪次外 stamp 為 null),皆於任何寫入前:時鐘值須帶時差(null、undefined 在 makeProduced 視為未給而取現在,
            //   原值到寫投影時才拋——狀態已回退);帶時差而非產出鏈之格式(Z、毫秒)由 makeProduced 拒。不合即拋,不留封存複本
            const now = timeOf()
            const { at } = now
            const produced = makeProduced({ stamp: null, stage: 'rollback', seat: null, provider: null, pkg: pkgIdOf(import.meta.url), at })
            // ③回退後之狀態:.prev 之內容＋一筆 rollback 之 changelog(produced 見上)
            const restored = clone(prev.state)
            const lastBatch = Array.isArray(restored.changelog?.[restored.changelog.length - 1]?.batch) ? restored.changelog[restored.changelog.length - 1].batch : []
            restored.changelog = [...(Array.isArray(restored.changelog) ? restored.changelog : []), { version: to, at, mode: 'rollback', batch: [...lastBatch], from, by, produced }]
            // ④材料於寫入前讀畢:筆記、推定判定之快取,並先渲染一次(所引筆記之 md 於此讀入並記住;版型拋錯者亦於此拋)——讀不到即拋,什麼都沒改
            const env = await envOf(now)
            //   renderHashes 取現版者加本次渲染(末筆):磁碟上之 md 即現版所渲染,缺之則手改偵測把它當成手改而另存;本次者先列入,投影即不再存一次檔
            const { hash } = renderOf(restored, opt.domain, env, id)
            restored.renderHashes = [...(cur.state.renderHashes || []).filter((h) => h !== hash), hash].slice(-2)
            // ⑤被回退之版本封存(複本;主檔仍在)
            const snap = store.snapshot(id, ARCHIVE_TAGS.rollback, env.stamp)
            const archived = snap ? [snap.replace(/\\/g, '/')] : []
            messages.push(archived.length ? `已封存被回退之 v${from}：${archived[0]}` : `無狀態檔複本可封存（v${from}）`)
            // ⑥投影未完成之標記先於狀態(其後任一步中斷,重跑本函數或管線下一輪皆據以接續),再寫狀態;標記或狀態未寫入者撤回本次所立之標記與複本
            let undoMark = () => ''
            let saved
            try {
                undoMark = markDirty(aux, id, at)
                saved = store.save(id, restored, { expectRev: cur.state.rev })
            }
            catch (e) {
                // 撤回不拋;刪不掉者寫明(標記留著只使下輪多補一次投影,複本留著不影響任何讀取)
                const left = [undoMark(), snap && fsDeleteFileSafe(snap).error ? snap : ''].filter(Boolean)
                return fail(ROLLBACK_REFUSED.stateUnreadable, `回退未寫入（${e.message}）${left.length ? `；下列檔案未能撤回：${left.map((f) => f.replace(/\\/g, '/')).join('、')}` : ''}`, info)
            }
            // ⑦md 投影與 cores 記錄(高水位:記錄之 rev、id 計數不倒退;條目編號之新配發不與被回退之版本撞號)
            await writeProjections({ id, file, state: saved, env, domain: opt.domain })
            messages.push(`已回退「${target.concept}」：v${from} → v${to}（md 與記錄已重渲染）`)
            // ⑧結案該核心之待判(未結與已豁免;比照 regenCore)
            const holdsResolved = await closeAll(holds, at, from, to)
            return { ok: true, ...info, archived, holdsResolved, produced, messages }
        },
    })
}

export default { ROLLBACK_REFUSED, rollbackCore }
