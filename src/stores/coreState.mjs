// coreState.mjs — 核心知識之狀態(主張庫)之模型、衍生、不變式與常數,與差量操作之語意:純函數,不做 IO
//
// 【狀態為真理、md 為投影】模型只提「差量操作」,由本檔套用並保證不變式——既有項不刪(被取代／撤回者保留並附理由)、
//   出處只增、id 穩定、引用可解析。每條知識皆有逐條出處(本批筆記)。
// 【機制所有,domain 不可放寬】操作之結構規則(出處須屬本批、跨操作衝突、ref 連鎖、同篇爭議、文字引用、長度上限)屬機制;
//   domain 只給內容層:主張種類(claimKinds)、長度上限(limits)、證據演算法(evidence:makeEvidence 之產物)、提示詞與渲染。
// 【操作語意】
//   ①同一差量內每個既有項至多一個改狀態操作(revise／supersede／retract／contest／merge-from),違者皆拒——意圖矛盾時不猜。
//   ②confirm 與 supersede／retract 同一項 → 皆拒。③新項以 ref 互引(他處寫 '@ref'),被拒之新項其依賴操作連鎖拒收
//     (否則引用懸空觸發不變式、整個差量丟棄)。④爭議之立場若出處全來自同一篇 → 拒收(同篇正反不成爭議;例外見⑬)。
//   ⑤contested 為衍生狀態:被未解決之爭議某方引用即 contested,否則 active——模型不直接改;終態(superseded／retracted)不可逆。
//   ⑥文字欄以〔C12〕格式引用他項,引用不存在者拒收(自由文字之「Q1」「C4」可能是季度或術語,不檢查);同差量之新項寫〔@ref〕,
//     落盤前換成實際 id,ref 未定義者拒收,所指新項不成立(被剔除、被拒收)者只去掉標記——文字提及不是結構引用,不連帶拒收。
//   ⑦新增項與既有項全文相同 → 改記為 confirm(累積出處,不另立重複項)。
//   ⑧爭議可立亦可拆:兩方並非回答同一問題、或結論並不相反之「硬配對立」,以 dispute_dissolve 拆解——爭議轉終態(理由「非對立」),
//     只有立場文字之一方由程式轉為獨立主張(出處沿用),內容與出處全留、只拿掉對立標籤;拆解為不可逆操作,須終審明列保留。
//     終審對爭議類操作只能以形式理由(離題、同篇)剔除,認為非對立者以 doubt 標示存疑——照套該操作並記於爭議。
//   ⑨終審之剔除只用於內容不成立者;可修者不刪:新增主張與參數之標籤(種類、證據性質、快照)錯誤以 fix 改正,
//     「性質標錯」對其不予剔除(按未裁決保留)。保留之操作所引新項被剔除而連帶拒收者,裁決自相矛盾,由呼叫端一律記 WARN。
//   ⑩revise 只驗被改之欄位(未改之欄位不重驗長度)。
//   ⑪merge 可併爭議(各方併入 into);主張合併給 text 時,into 與每條被併項之文字皆須在合併稿保有過半(包含率 ≥0.5),
//     長度上限放寬為 max(上限×2, 最長輸入×1.2)——不給 text 則 into 原文不變、被併者入沿革。
//   ⑫split:長條目拆為 2～8 條,各條須為原文之子集(包含率 ≥0.8)、合起來涵蓋原文 ≥0.85(皆以 text、conditions、pros、cons、critique
//     全部文字欄計);出處與證據性質(basis)沿用原條;原條轉終態(splitInto),引用原條之爭議方、本質、參數改指第一條。
//   ⑭本質引用之處置只寫一份(redirectEssence):主張轉終態時本質所引一律改指或移除——merge 改指 into、split 改指第一條、
//     retract「重複」改指 into(須為存活主張)、其餘 retract 與 supersede 一律移除並標 essence.stale(本質待重寫:取代後本質文字仍在
//     述舊觀點,改指新主張會成「文字說 X、所引主張說非 X」之假支持)。不處置則不變式「本質所引主張懸空或為終態」必違反,
//     取代／撤回本質所引之主張永遠落不了地。
//   ⑬同篇規則排除的是「同一研究自身之正反(利弊、條件、限制)」;筆記所引述之他人研究與本篇結論相反者是真爭議——
//     該方標 basis 含轉述(REPORTED_BASIS)即不受④限制,其證據等級依 basis 封頂(轉述＝最低)。拆解(⑧)時自帶性質之方另立主張並沿用其 basis。
//   ⑮出處撤出(筆記經明示刪除):出處欄不動,withdrawn 記已撤之筆記;「存活出處」與「失撐」(unsupportedOf)
//     一律衍生、不持久——還原即回復(真值維護之 OUT／IN);只有非終態條目受影響才升版。失撐條目不得被合併、不得被新本質／新爭議方／
//     contest 引用(同一差量內已 confirm 補出處者除外),否則失撐內容以他條出處呈現。
//   ⑯重審(內容已更新或新衝突之夥伴筆記入批):批內尚有重審筆記以外之存活出處者,不得以「無出處支持」撤回(只可 revise);
//     重審筆記另收略過理由 RECHECK_SKIP_REASONS。confirm 之出處皆已在者為 noop,全為 noop 之差量不升版。
//   ⑰關聯變更之影響(檢定標準 ES10;standards/relationImpact):partners(新關聯之夥伴候選,只收未消化者——消化即移出,commitBatch)、
//     impactRecheck(關聯變更之重審項)、via(經夥伴入批之邊)只收已消化者;皆為記帳欄位,不影響條目與版號。
//   ⑱程式差量與可還原之撤回(檢定標準 ES9 存量、ES8):ctx.program 之差量可用全部操作、revise 不需本批出處、
//     撤回可用 PROGRAM_RETRACT_REASONS(AI 差量不可)。此類撤回可還原(reviveItems:status 回 active、沿革記 revive)——終態不可逆之唯一例外;
//     ES8 之撤回於出處筆記還原時由 withdrawSources 一併還原。
//   ⑲隔離(held;檢定標準之「未能判定不入正式可用集合」):held 之主張併入 unsupportedOf 之 items(洗白守門、本質待重寫一體適用),
//     渲染另立「待判」;解除以 releaseHeld(記帳欄位,不升版)。
//   ⑳出處排除集(srcExcluded;檢定標準 ES9「出處只增不減需衍生排除集」):主張 × 出處經 ES9 判定小組判受支持、
//     而成立之兩票皆未列為支持者 → 記入 srcExcluded[主張 id]＝{ ids, std, at }(setExcluded;每次判定以新結果取代——重判可恢復)。
//     出處欄不動(只增之不變式維持);證據計算(stores/evidence)與渲染之出處扣除之(supportingSourcesOf);覆核之材料仍用全部存活出處
//     (liveSourcesOf),故改寫或出處內容變更後之重判可把它列回。記帳欄位,不升版;終態主張與已不在出處欄者移出。
// 【分檔】本檔:狀態模型(emptyState／normalizeState)、衍生(withdrawnOf、liveSourcesOf、citedNotesOf、unsupportedOf、findItem…)、
//   不變式(checkInvariants)、隔離與排除集與撤出處(holdItems／releaseHeld／setExcluded／withdrawSources)與常數;差量之套用、涵蓋與落帳、
//   暫緩之存入待審在 stores/coreDelta;終審裁決之套用與待審之取出在 workflow/verdicts;狀態之提示詞摘要與規則表在 stores/stateDigest。
// 【兩種模式】delta(一批筆記併入;出處須屬本批)、consolidate(整併:合併、重排面向、精簡;不需本批出處)。

import isobj from 'wsemi/src/isobj.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import { cutAtChar, textValueOf as str, textListOf as strs, uniq, jsonClone as clone } from '../core/capturePackage.mjs'
import { wellFormedOf } from '../core/textSafe.mjs'
import { stateShapeProblems } from './stateShape.mjs'

/** 狀態格式版本:本套件只讀寫此版(normalizeState 遇其他版本即拒讀,不升級、不降級) */
export const STATE_VERSION = 3

/** 他版狀態檔之錯誤碼(normalizeState 拒讀他版時之 err.code;核心儲存據以分流為 foreign,不當壞檔) */
export const FOREIGN_STATE_CODE = 'STATE_FOREIGN_VERSION'

/** 錯形狀之錯誤碼(normalizeState 嚴格驗形:鍵在場而錯型別;核心儲存據以分流為 corrupt——以上一版還原、壞檔隔離) */
export const CORRUPT_STATE_CODE = 'STATE_CORRUPT_SHAPE'

/** 增量模式之操作 */
export const DELTA_OPS = ['add', 'confirm', 'revise', 'supersede', 'retract', 'contest', 'dispute_add', 'dispute_update', 'dispute_dissolve', 'param_add', 'question_add', 'question_resolve', 'essence', 'related_add', 'split']

/** 整併模式之操作(不消耗筆記、不需本批出處) */
export const CONSOLIDATE_OPS = ['merge', 'refacet', 'revise', 'essence', 'related_prune', 'dispute_dissolve', 'split']

/** 拆分之門檻(⑫):各條為原文子集、合起來涵蓋原文 */
export const SPLIT_PART_MIN = 0.8

/** 拆分之涵蓋門檻(⑫):各部合起來須涵蓋原文之比例下限 */
export const SPLIT_COVER_MIN = 0.85
/** 合併保留門檻(⑪):into 與每條被併項之文字在合併稿保有過半 */
export const MERGE_KEEP_MIN = 0.5

/** 爭議之一方為「引述他人研究」之證據性質關鍵詞(⑬;ctx.reportedBasis 可覆寫,須與 domain 之 basis 詞彙一致) */
export const REPORTED_BASIS = ['轉述']

/** 離題之理由名(撤回、終審剔除、爭議剔除、略過共用;已持久化於狀態之略過與撤回理由,值不可改) */
export const OFFTOPIC_REASON = '離題'

/** 撤回之理由(列舉;撤回為終態,項目保留並渲染於沿革);「重複」須帶 into(存活之同種類項),出處併入之 */
export const RETRACT_REASONS = [OFFTOPIC_REASON, '無出處支持', '同篇誤配', '重複']

/** 程式撤回之理由(只收程式差量:applyDelta ctx.program;AI 差量用之即拒收)——檢定標準 ES9 存量覆核成立不受支持、ES8 失撐主張他篇皆無支持(⑱) */
export const PROGRAM_RETRACT_REASONS = ['覆核無出處支持', '出處已撤他篇無支持']

/** 可還原之撤回理由(reviveItems;⑱):ES8 於出處筆記還原時自動還原、ES9 存量由使用者要求還原 */
export const REVIVABLE_RETRACT = ['覆核無出處支持', '出處已撤他篇無支持']

/** 拆解(dispute_dissolve)後爭議之撤回理由(爭議轉終態;渲染以之辨認「已拆解」——寫入與辨認同讀此值,已持久化,值不可改) */
export const DISSOLVED_RETRACT_REASON = '非對立'

/** 終態操作(不可逆):終審失敗或漏裁決時不套用,改存待審(pendingReview) */
export const TERMINAL_OPS = ['supersede', 'retract', 'merge', 'dispute_dissolve', 'split']

/** 終態操作之中文名(終審提示詞之不可逆清單由 TERMINAL_OPS 產生——提示詞與程式同一來源,新增終態操作不致漏列) */
export const TERMINAL_OP_LABELS = Object.freeze({ supersede: '取代', retract: '撤回', merge: '合併', dispute_dissolve: '拆解', split: '拆分' })

/** 待審上限:逾者丟最舊並由呼叫端記 WARN */
export const PENDING_REVIEW_CAP = 20

/** 預設主張種類(domain 以 claimKinds 覆寫) */
export const DEFAULT_CLAIM_KINDS = ['principle', 'rule', 'pitfall', 'temporal']

/** 預設長度上限(字元;domain 以 limits 覆寫)——提示詞寫入、超過即計入超長率;逾 2 倍拒收(防失控,不截斷改寫) */
export const DEFAULT_LIMITS = { essence: 220, text: 90, conditions: 60, pros: 60, cons: 60, critique: 90, period: 40, basis: 90, position: 90, question: 90, note: 120, resolution: 120, name: 40, value: 60 }

/** 雜湊與指紋之欄位分隔字元(檢核紀錄之素材雜湊、存量覆核之內容雜湊、邊之簽名;已持久化於雜湊與快照,值不可改——各組雜湊處同讀此值) */
export const HASH_FIELD_SEP = '\u0001'
/** 條目 id 之前綴 → 集合鍵(C 主張、D 爭議、P 參數、Q 待解問題;findItem、不變式與長度判準同讀此一份) */
export const KEY_OF_PREFIX = Object.freeze({ C: 'claims', D: 'disputes', P: 'parameters', Q: 'questions' })
/** 條目之終態(取代、撤回):不再參與知識之計算(證據、引用、去向、渲染之有效條目)——各模組之終態判斷皆取此一份 */
export const TERMINAL_STATUSES = Object.freeze(['superseded', 'retracted'])
/** 終態之集合(TERMINAL_STATUSES 之 Set;各模組判終態取此一份) */
export const TERMINAL_SET = Object.freeze(new Set(TERMINAL_STATUSES))
/** 爭議類操作(dispute_add、dispute_update、contest):終審之剔除理由與存疑依之 */
export const DISPUTE_OPS = new Set(['dispute_add', 'dispute_update', 'contest'])
/**
 * 操作之引用欄位(一份):ids＝指向單一條目之鍵、lists＝指向多條目之鍵(陣列)、texts＝可含〔id〕文字引用之欄——
 *   同差量之 @ref 換號(workflow/candidates)、存待審時之 ref 換號(stores/coreDelta)、文字引用之改寫(standards/opGuards)、指向條目之擷取(workflow/verdicts)同讀
 *
 * @type {Object}
 */
export const REF_FIELDS = Object.freeze({
    ids: Object.freeze(['id', 'by', 'into', 'dispute', 'claim']),
    lists: Object.freeze(['from', 'claims']),
    texts: Object.freeze(['text', 'question', 'note', 'critique', 'period', 'conditions', 'pros', 'cons', 'resolution']),
})
/** 各項之文字欄(長度上限、〔id〕引用、正體與檢定標準之範圍;爭議之各方另見 SIDE_TEXT_FIELDS)——套用、檢定標準與存量處置同讀此一份 */
export const ITEM_TEXT_FIELDS = Object.freeze({
    claims: Object.freeze(['text', 'conditions', 'pros', 'cons', 'period', 'critique', 'basis']),
    parameters: Object.freeze(['name', 'value', 'conditions', 'period']),
    questions: Object.freeze(['text', 'resolution']),
    disputes: Object.freeze(['question', 'note']),
})
/** 爭議之一方之文字欄 */
export const SIDE_TEXT_FIELDS = Object.freeze(['position', 'conditions', 'basis'])

/**
 * 狀態之全部條目(主張、爭議、參數、待解問題;依此序)
 *
 * @param {Object} s 輸入狀態(四集合皆為陣列)
 * @returns {Array} 回傳條目陣列(新陣列,元素為原物件)
 * @example
 * console.log(allItemsOf({ claims: [{ id: 'C1' }], disputes: [], parameters: [{ id: 'P1' }], questions: [] }).map((x) => x.id))
 * // => [ 'C1', 'P1' ]
 */
export function allItemsOf(s) {
    return [...s.claims, ...s.disputes, ...s.parameters, ...s.questions]
}

/**
 * 代號或 id 之清單 → 本批筆記 id(取 textListOf 之文字值、以 noteOfCode 對回、去不在本批者、去重保序):操作之出處欄之讀法(納入閘、出處支持覆核同讀)
 *
 * @param {Map} codeMap 輸入 codeMapOf 之產物
 * @param {*} v 輸入出處欄(陣列或單值)
 * @returns {Array} 回傳筆記 id 陣列
 * @example
 * console.log(notesOfCodes(codeMapOf([{ code: 'N1', id: 'n-a' }, { code: 'N2', id: 'n-b' }]), ['n1', 'N3', 'n-a', 'N2']))
 * // => [ 'n-a', 'n-b' ]
 */
export function notesOfCodes(codeMap, v) {
    return uniq(strs(v).map((x) => noteOfCode(codeMap, x)).filter(Boolean))
}
/**
 * 文字欄之長度硬上限(套用之拒收與檢定標準 ES1 之判準同一份):本質為 limits.essence;其餘為該欄上限之 2 倍(1～2 倍放行而計數);
 *   爭議之方之欄(sides[k].x)以其欄名計;無上限之欄回 0
 *
 * @param {String} field 輸入欄名('essence'、條目之欄或 sides[k].欄)
 * @param {Object} limits 輸入長度上限
 * @returns {Number} 回傳硬上限(0＝無上限)
 * @example
 * console.log(lengthCapOf('text', { text: 200 }), lengthCapOf('sides[1].position', { position: 50 }), lengthCapOf('essence', { essence: 300 }))
 * // => 400 100 300
 */
export function lengthCapOf(field, limits) {
    if (field === 'essence') return Number(limits?.essence) || 0
    const base = String(field).replace(/^sides\[\d+\]\./, '')
    return limits?.[base] ? limits[base] * 2 : 0
}
/**
 * 本批代號對照:完整 id 與本批代號(大寫)皆對回筆記 id(套用、涵蓋與檢定標準之讀法同一份)
 *
 * @param {Array} batch 輸入本批 [{ code, id }]
 * @returns {Map} 回傳 Map(代號或 id → 筆記 id);查詢以 noteOfCode(不分大小寫)
 * @example
 * console.log(noteOfCode(codeMapOf([{ code: 'N1', id: 'n-a' }]), 'n1'))
 * // => n-a
 */
export function codeMapOf(batch) {
    const map = new Map()
    for (const b of isarr(batch) ? batch : []) {
        if (!isobj(b) || !str(b.id)) continue
        map.set(str(b.id), str(b.id))
        if (str(b.code)) map.set(str(b.code).toUpperCase(), str(b.id))
    }
    return map
}

/**
 * 以本批代號對照取筆記 id(代號不分大小寫——模型常寫 n3)
 *
 * @param {Map} map 輸入 codeMapOf 之產物
 * @param {*} x 輸入代號或 id
 * @returns {String|null} 回傳筆記 id;不在本批回 null
 * @example
 * console.log(noteOfCode(codeMapOf([{ code: 'N1', id: 'n-a' }]), 'n1'))
 * // => n-a
 */
export function noteOfCode(map, x) {
    return map.get(str(x)) || map.get(str(x).toUpperCase()) || null
}

/**
 * 「方」之索引:接受整數、數字字串與「side1／side 1」(提示詞以 `side k` 標示,模型可能照抄);其餘回 null
 *
 * @param {*} v 輸入索引
 * @returns {Integer|null} 回傳索引
 * @example
 * console.log([parseSide(1), parseSide(' side 2 '), parseSide('x')])
 * // => [ 1, 2, null ]
 */
export function parseSide(v) {
    if (Number.isInteger(v)) return v
    const m = typeof v === 'string' ? /^\s*(?:side\s*)?(\d+)\s*$/i.exec(v) : null
    return m ? Number(m[1]) : null
}

/**
 * 操作所帶之爭議方(dispute_add 之 sides 與 dispute_update 之 sides_add,依序)
 *
 * @param {Object} op 輸入操作
 * @returns {Array} 回傳方之陣列
 * @example
 * console.log(opSidesOf({ op: 'dispute_add', sides: [{ position: '甲' }, { position: '乙' }] }).length, opSidesOf({ op: 'add' }).length)
 * // => 2 0
 */
export function opSidesOf(op) {
    return [...(isarr(op?.sides) ? op.sides : []), ...(isarr(op?.sides_add) ? op.sides_add : [])]
}

/**
 * 操作所指之條目 id(id、into、ref 依序取第一個非空之文字值;無則空字串):覆核之日誌、剔除與修訂之記錄同讀
 *
 * @param {Object} op 輸入操作
 * @returns {String} 回傳 id
 * @example
 * console.log([opIdOf({ op: 'revise', id: 'C2' }), opIdOf({ op: 'merge', into: 'C1' }), opIdOf({ op: 'add', ref: 'a' }), opIdOf({ op: 'add' })])
 * // => [ 'C2', 'C1', 'a', '' ]
 */
export function opIdOf(op) {
    return str(op.id) || str(op.into) || str(op.ref)
}

/**
 * 空狀態(新概念之首版起點)
 *
 * @param {Object} [meta={}] 輸入 { coreId, concept, scope }，非物件視為{}
 * @returns {Object} 回傳狀態物件(version 0)
 * @example
 * console.log(emptyState({ concept: '甲' }).version)
 * // => 0
 */
export function emptyState(meta = {}) {
    if (!isobj(meta)) meta = {}
    return {
        v: STATE_VERSION,
        coreId: str(meta.coreId),
        concept: str(meta.concept),
        scope: meta.scope === 'category' ? 'category' : 'concept',
        version: 0, // 知識版本:有操作套用才 +1(md 與索引顯示者)
        rev: 0, // 寫入序號:每次寫檔 +1(含只改 consumed 之落帳);投影對帳與 CAS 一律比 rev——比 version 看不見只落帳之寫入
        updatedAt: '', // 最近一次知識版本之時刻(渲染取此值,使 md 為狀態之純函數)
        essence: { text: '', claims: [], sources: [], at: '', stale: null }, // stale:所引主張被取代／撤回而未重寫時之標記 { version, at, from }
        claims: [],
        disputes: [],
        parameters: [],
        questions: [],
        related: [],
        pendingReview: [],
        consumed: [],
        skipped: [],
        essenceHistory: [],
        changelog: [],
        lastConsolidated: 0,
        proposedAt: '', // 最近一次提煉批次之時刻(選題之等待錨點;整併不更新)
        renderHashes: [], // 最近兩次渲染之 md 雜湊(手改偵測;無則不比對)
        // 出處版本紀錄:已消化筆記於消化當下之內容鍵 { [筆記 id]: { k:雜湊, v:內容鍵版本 } }——內容變更偵測之基準
        seen: {},
        seenConflicts: [], // 已於【關聯脈絡】實際呈現之衝突邊 id(新衝突以集合成員判定,不比時間)
        withdrawn: {}, // 已刪除筆記之撤出處 { [筆記 id]: { at, title, reason } }:出處欄不動,「存活出處」由此衍生;還原即移除(可逆)
        lineage: null, // 內容基準之建立 { at }:首見即以現值為基準(不視為變更);null＝尚未建立(維護時建立)
        nextId: { C: 1, D: 1, P: 1, Q: 1 },
    }
}


/**
 * 讀入之狀態形狀補齊(缺鍵補預設)與嚴格驗形(鍵在場而錯型別即拒;連同渲染與流程所讀之每一個內層欄位,形狀見 stores/stateShape);格式版本須為 STATE_VERSION,其他版本一律拒讀(本套件不升級、不降級、不轉換他種格式)
 *
 * @param {*} raw 輸入自檔案讀出之物件
 * @returns {Object} 回傳可用之狀態物件(新物件,不修改輸入)
 * @throws {Error} raw 非物件、v 不等於 STATE_VERSION(err.code 為 FOREIGN_STATE_CODE)、或鍵在場而錯型別(err.code 為 CORRUPT_STATE_CODE)時拋出;核心儲存據此分流
 * @example
 * const s = normalizeState({ v: STATE_VERSION, concept: '黑洞' })
 * console.log(s.concept, s.claims, s.disputes.length)
 * // => 黑洞 [] 0
 */
export function normalizeState(raw) {
    if (!isobj(raw)) throw new Error('核心狀態須為物件')
    if (raw.v !== STATE_VERSION) {
        const e = new Error(`格式版本 ${raw.v ?? '（無）'} 非本套件之 ${STATE_VERSION}，拒讀（本套件只讀寫本格式之狀態檔）`)
        e.code = FOREIGN_STATE_CODE
        throw e
    }
    const base = emptyState({ coreId: raw.coreId, concept: raw.concept, scope: raw.scope })
    const s = { ...base, ...clone(wellFormedOf(raw)) }
    // 【嚴格驗形】鍵在場而錯型別＝壞檔(拋 CORRUPT_STATE_CODE;核心儲存分流為 corrupt、以上一版還原);缺鍵補預設(舊碼寫出之狀態檔缺後加之鍵,同一格式版本)。
    //   錯形狀若靜默補成空值,下次存檔即永久遺失該集合,不變式以已清空之前像比對亦過——故不補、只拒
    const bad = []
    const want = (k, ok, what) => {
        if (s[k] !== undefined && !ok(s[k])) bad.push(`${k} 應為${what}`)
    }
    for (const k of ['claims', 'disputes', 'parameters', 'questions', 'related', 'pendingReview', 'consumed', 'skipped', 'essenceHistory', 'changelog', 'renderHashes', 'seenConflicts']) want(k, isarr, '陣列')
    for (const k of ['essence', 'nextId', 'seen', 'withdrawn']) want(k, isobj, '物件')
    // 爭議覆核之結案紀錄(檢定標準 ES14;記帳欄位,只在有覆核時出現);關聯變更之影響(ES10;⑰):夥伴候選、關聯變更之重審項、經夥伴入批之邊(只在開啟後出現);隔離(⑲)
    for (const k of ['doubtChecks', 'partners', 'impactRecheck', 'via', 'held', 'srcExcluded']) want(k, isobj, '物件')
    for (const k of ['version', 'rev', 'lastConsolidated']) want(k, (v) => Number.isInteger(v) && v >= 0, '非負整數')
    for (const k of ['coreId', 'concept', 'scope', 'updatedAt', 'proposedAt']) want(k, (v) => typeof v === 'string', '字串')
    want('lineage', (v) => v === null || isobj(v), 'null 或物件')
    if (!bad.length) bad.push(...stateShapeProblems(s))
    if (bad.length) {
        const e = new Error(`核心狀態檔錯形狀（${bad.slice(0, 3).join('；')}）`)
        e.code = CORRUPT_STATE_CODE
        throw e
    }
    for (const k of ['claims', 'disputes', 'parameters', 'questions', 'related', 'pendingReview', 'consumed', 'skipped', 'essenceHistory', 'changelog', 'renderHashes']) {
        if (!isarr(s[k])) s[k] = []
    }
    s.essence = { ...base.essence, ...(isobj(s.essence) ? s.essence : {}) }
    s.nextId = { ...base.nextId, ...(isobj(s.nextId) ? s.nextId : {}) }
    for (const k of ['seen', 'withdrawn']) if (!isobj(s[k])) s[k] = {}
    if (!isobj(s.lineage)) s.lineage = null
    s.seenConflicts = isarr(s.seenConflicts) ? uniq(s.seenConflicts.map((x) => str(x)).filter(Boolean)) : []
    if (!Number.isInteger(s.version) || s.version < 0) s.version = 0
    if (!Number.isInteger(s.rev) || s.rev < 0) s.rev = 0
    s.v = STATE_VERSION
    return s
}


/**
 * 依 id 找項目(主張 C／爭議 D／參數 P／待解問題 Q)
 *
 * @param {Object} s 輸入狀態
 * @param {String} id 輸入 id
 * @returns {Object|null} 回傳 { key, item }，找不到回 null
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }] }).state
 * console.log(findItem(s, 'C1').key, findItem(s, 'C1').item.text, findItem(s, 'C9'))
 * // => claims 甲 null
 */
export function findItem(s, id) {
    const key = KEY_OF_PREFIX[String(id || '')[0]]
    if (!key || !isarr(s?.[key])) return null
    const item = s[key].find((x) => x.id === id)
    return item ? { key, item } : null
}


/**
 * 拆解(dispute_dissolve)時爭議各方之去處——拆解與檢定標準 ES14 之單一判定:引主張且無方層出處之方 → none(不動);
 *   只引一條有效主張、有方層出處(confirm side／contest 所加,不在所引主張出處內者)且不自帶證據性質之方 → merge(方層出處併入該主張);
 *   其餘(只有立場文字、或引多條、或自帶 basis——併入即以該主張之性質呈現,證據封頂被放寬)→ claim
 *   (以該方立場另立一條主張,須有種類與標注)
 *
 * @param {Object} s 輸入狀態
 * @param {Object} d 輸入爭議
 * @returns {Array} 回傳 [{ k, to:'claim'|'merge'|'none', cited:Array(findItem 之結果,有效者), extra:Array(方層出處中不在所引主張出處內者) }]
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }, { text: '乙', sources: ['n2'] }], disputes: [{ question: '丙', sides: [{ position: '一方', claims: ['C1'], sources: ['n1'] }, { position: '他方', claims: ['C2'], sources: ['n2'] }] }] }).state
 * console.log(dissolveSidesOf(s, s.disputes[0]).map((x) => x.to))
 * // => [ 'none', 'none' ]
 */
export function dissolveSidesOf(s, d) {
    const out = []
    for (const [k, sd] of (isarr(d?.sides) ? d.sides : []).entries()) {
        const cited = (isarr(sd?.claims) ? sd.claims : []).map((cid) => findItem(s, cid)).filter((h) => h && !TERMINAL_SET.has(h.item.status))
        const covered = new Set(cited.flatMap((h) => h.item.sources || []))
        const extra = (isarr(sd?.sources) ? sd.sources : []).filter((x) => !covered.has(x))
        const to = (isarr(sd?.claims) && sd.claims.length && !extra.length) ? 'none' : (cited.length === 1 && extra.length && !str(sd?.basis) ? 'merge' : 'claim')
        out.push({ k, to, cited, extra })
    }
    return out
}


/**
 * 已撤出處之筆記 id 集合(state.withdrawn 之鍵)
 *
 * @param {Object} s 輸入狀態
 * @returns {Set} 回傳筆記 id 集合
 * @example
 * console.log([...withdrawnOf({ withdrawn: { n1: { at: 'T1' } } })])
 * // => [ 'n1' ]
 */
export function withdrawnOf(s) {
    return new Set(Object.keys(isobj(s?.withdrawn) ? s.withdrawn : {}))
}


/**
 * 條目之存活出處(出處欄位不動,扣除已撤者——出處只增之不變式維持,撤除與還原皆可逆)
 *
 * @param {Object} item 輸入條目(取 sources)
 * @param {Object} s 輸入狀態
 * @param {Set} [W] 輸入已撤集合(批次呼叫時傳入,免重算)
 * @returns {Array} 回傳存活之筆記 id 陣列
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1', 'n2'] }] }).state
 * s.withdrawn = { n2: { at: 'T1' } }
 * console.log(liveSourcesOf(s.claims[0], s))
 * // => [ 'n1' ]
 */
export function liveSourcesOf(item, s, W) {
    const w = W instanceof Set ? W : withdrawnOf(s)
    return (isarr(item?.sources) ? item.sources : []).filter((x) => !w.has(x))
}


/**
 * 核心之依據筆記——「核心已引」之唯一口徑:非終態之主張、參數、爭議、待解問題之出處聯集,扣已撤出處(依條目序去重)
 *   「提煉自」與「依據 N 篇」、cores 記錄之篇數、關聯脈絡之已引標記、維護之內容變更判定(被引用者重審、未被引用者靜默重設基準)、
 *   重審項(內容已變、新判衝突)、關聯影響之夥伴判定同讀之。以依據為準:內容變更之筆記屬核心之依據者即應重審(保守方向)——
 *   爭議取其頂層出處(各寫入路徑皆併入各方之出處;確認爭議而未指定方者只入頂層),已取代或已撤回之條目(含爭議)不再是依據
 *
 * @param {Object} s 輸入狀態
 * @returns {Set} 回傳筆記 id 集合(依條目序:主張、參數、爭議、待解問題)
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }, { text: '乙', sources: ['n2', 'n1'] }] }).state
 * console.log(citedNotesOf(s))
 * // => Set(2) { 'n1', 'n2' }
 */
export function citedNotesOf(s) {
    const W = withdrawnOf(s)
    const out = new Set()
    for (const x of [...(s?.claims || []), ...(s?.parameters || []), ...(s?.disputes || []), ...(s?.questions || [])]) {
        if (TERMINAL_SET.has(x?.status)) continue
        for (const id of isarr(x?.sources) ? x.sources : []) if (!W.has(id)) out.add(id)
    }
    return out
}


/**
 * 主張之受排除出處(⑳;ES9 判受支持而兩席皆未列為支持者)
 *
 * @param {Object} s 輸入狀態
 * @param {String} id 輸入主張 id
 * @returns {Set} 回傳筆記 id 集合(無則空集合)
 * @example
 * const s0 = coreStateOf({ claims: [{ text: '甲', sources: ['n1', 'n2'] }] }).state
 * const s = setExcluded(s0, [{ id: 'C1', ids: ['n2'], std: 'ES9' }], { at: 'T1' }).state
 * console.log(excludedSourcesOf(s, 'C1'))
 * // => Set(1) { 'n2' }
 */
export function excludedSourcesOf(s, id) {
    const e = isobj(s?.srcExcluded) ? s.srcExcluded[str(id)] : null
    return new Set(isarr(e?.ids) ? e.ids.map(str).filter(Boolean) : [])
}


/**
 * 條目之支持出處:存活出處扣除受排除者(⑳;證據計算與渲染用——覆核之材料仍用 liveSourcesOf)
 *
 * @param {Object} item 輸入條目
 * @param {Object} s 輸入狀態
 * @param {Set} [W] 輸入已撤集合
 * @returns {Array} 回傳筆記 id 陣列
 * @example
 * const s0 = coreStateOf({ claims: [{ text: '甲', sources: ['n1', 'n2'] }] }).state
 * const s = setExcluded(s0, [{ id: 'C1', ids: ['n2'], std: 'ES9' }], { at: 'T1' }).state
 * console.log(supportingSourcesOf(s.claims[0], s))
 * // => [ 'n1' ]
 */
export function supportingSourcesOf(item, s, W) {
    const x = excludedSourcesOf(s, item?.id)
    return liveSourcesOf(item, s, W).filter((n) => !x.has(n))
}


/**
 * 設定出處排除集(⑳;記帳欄位,不升版):每條以新結果取代;ids 空 → 移除該條;只收非終態主張與其出處欄內之筆記
 *
 * @param {Object} state 輸入狀態(不修改,回傳新狀態)
 * @param {Array} entries 輸入 [{ id(主張 id), ids:Array(不支持之筆記 id), std? }]
 * @param {Object} [o={}] 輸入 { at }
 * @returns {Object} 回傳 { state, changed:Array(主張 id) }
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1', 'n2'] }] }).state
 * const r = setExcluded(s, [{ id: 'C1', ids: ['n2'], std: 'ES9' }], { at: 'T1' })
 * const back = setExcluded(r.state, [{ id: 'C1', ids: [] }])
 * console.log(r.changed, excludedSourcesOf(r.state, 'C1'), back.changed, excludedSourcesOf(back.state, 'C1'))
 * // => [ 'C1' ] Set(1) { 'n2' } [ 'C1' ] Set(0) {}
 */
export function setExcluded(state, entries, o = {}) {
    const s = clone(state)
    const changed = []
    for (const e of isarr(entries) ? entries : []) {
        const id = str(e?.id)
        const h = id ? findItem(s, id) : null
        if (!h || h.key !== 'claims') continue
        const ids = TERMINAL_SET.has(h.item.status) ? [] : uniq(strs(e.ids)).filter((n) => (h.item.sources || []).includes(n)).sort()
        const cur = isobj(s.srcExcluded?.[id]) ? s.srcExcluded[id] : null
        if (!ids.length) {
            if (cur) {
                delete s.srcExcluded[id]
                changed.push(id)
            }
            continue
        }
        if (cur && JSON.stringify(cur.ids || []) === JSON.stringify(ids)) continue
        if (!isobj(s.srcExcluded)) s.srcExcluded = {}
        s.srcExcluded[id] = { ids, std: str(e.std) || 'ES9', at: str(o?.at) }
        changed.push(id)
    }
    if (isobj(s.srcExcluded) && !Object.keys(s.srcExcluded).length) delete s.srcExcluded
    return { state: changed.length ? s : state, changed }
}


/**
 * 失撐判定(衍生,不持久化——還原筆記即自動回復,同真值維護之 IN／OUT):
 *   主張、待解問題:出處非空而存活出處為空;
 *   參數:自身出處非空而存活為空,且無所依主張或所依主張已失撐／已終態;
 *   爭議方:方層出處非空而存活為空,且所引之存活主張皆失撐(或無所引)。
 * 只看非終態條目;部分出處已撤(存活非空)者另列 partial(狀態摘要標示用,不觸發 AI)。
 * 隔離(⑲ held;出處支持未能判定之主張)併入 items——排除路徑一體適用;held 只列「非因出處已撤」者(渲染據以分節:出處已撤優先)。
 *   爭議方與參數之失撐只依出處已撤判定(held 為待使用者判讀之暫態,不連帶)
 *
 * @param {Object} s 輸入狀態
 * @returns {Object} 回傳 { items:Set(失撐或隔離之條目 id), sides:Map(爭議 id → Set(失撐之 side 索引)), partial:Set(部分出處已撤之條目 id), held:Set(隔離而出處未撤之主張 id), any:Boolean }
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }, { text: '乙', sources: ['n2'] }] }).state
 * s.withdrawn = { n1: { at: 'T1' } }
 * console.log([...unsupportedOf(s).items], unsupportedOf(s).any)
 * // => [ 'C1' ] true
 */
export function unsupportedOf(s) {
    const W = withdrawnOf(s)
    const items = new Set()
    const sides = new Map()
    const partial = new Set()
    const held = new Set()
    const heldIds = Object.keys(isobj(s?.held) ? s.held : {})
    const addHeld = () => {
        for (const id of heldIds) {
            const h = findItem(s, id)
            if (!h || h.key !== 'claims' || TERMINAL_SET.has(h.item.status) || items.has(id)) continue
            held.add(id)
            items.add(id)
        }
    }
    if (!W.size) {
        addHeld()
        return { items, sides, partial, held, any: items.size > 0 }
    }
    const lost = (x) => {
        const src = isarr(x?.sources) ? x.sources : []
        const live = src.filter((y) => !W.has(y))
        if (src.length && live.length && live.length < src.length) partial.add(x.id)
        return src.length > 0 && live.length === 0
    }
    for (const c of s?.claims || []) if (!TERMINAL_SET.has(c.status) && lost(c)) items.add(c.id)
    for (const q of s?.questions || []) if (!TERMINAL_SET.has(q.status) && lost(q)) items.add(q.id)
    const claimOk = (cid) => {
        const h = findItem(s, cid)
        return !!(h && h.key === 'claims' && !TERMINAL_SET.has(h.item.status) && !items.has(cid))
    }
    for (const p of s?.parameters || []) {
        if (TERMINAL_SET.has(p.status)) continue
        if (lost(p) && !(p.claim && claimOk(p.claim))) items.add(p.id)
    }
    for (const d of s?.disputes || []) {
        if (d.status === 'retracted') continue
        ;(d.sides || []).forEach((sd, k) => {
            const src = isarr(sd?.sources) ? sd.sources : []
            const ownLost = src.length > 0 && src.every((y) => W.has(y))
            const cited = (isarr(sd?.claims) ? sd.claims : []).filter((cid) => {
                const h = findItem(s, cid)
                return h && !TERMINAL_SET.has(h.item.status)
            })
            if ((ownLost || !src.length) && (cited.length ? cited.every((cid) => items.has(cid)) : ownLost)) {
                if (!sides.has(d.id)) sides.set(d.id, new Set())
                sides.get(d.id).add(k)
            }
        })
    }
    addHeld()
    return { items, sides, partial, held, any: items.size > 0 || sides.size > 0 }
}


/**
 * 隔離主張(⑲;記帳欄位,不升版):出處支持未能判定者移出有效集合,待使用者判讀或內容變更後重判
 *
 * @param {Object} state 輸入狀態(不修改,回傳新狀態)
 * @param {Array} entries 輸入 [{ id(主張 id), std, why, hash?(隔離時之受檢雜湊;內容或出處變了即再檢) }]
 * @param {Object} [o={}] 輸入 { at }
 * @returns {Object} 回傳 { state, held:Array(新隔離之 id) }
 * @example
 * const s0 = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }] }).state
 * const r = holdItems(s0, [{ id: 'C1', std: 'ES9', why: '兩席意見不一致' }], { at: 'T1' })
 * console.log(r.held, [...unsupportedOf(r.state).held], [...unsupportedOf(s0).held])
 * // => [ 'C1' ] [ 'C1' ] []
 */
export function holdItems(state, entries, o = {}) {
    const s = clone(state)
    const out = []
    for (const e of isarr(entries) ? entries : []) {
        const id = str(e?.id)
        const h = id ? findItem(s, id) : null
        if (!h || h.key !== 'claims' || TERMINAL_SET.has(h.item.status)) continue
        if (!isobj(s.held)) s.held = {}
        if (!s.held[id]) out.push(id)
        s.held[id] = { std: str(e.std), at: str(o?.at), why: cutAtChar(str(e.why), 300), ...(str(e.hash) ? { hash: str(e.hash) } : {}) }
    }
    return { state: s, held: out }
}


/**
 * 解除隔離(⑲;記帳欄位,不升版):使用者豁免／要求重判、或重判受支持
 *
 * @param {Object} state 輸入狀態(不修改,回傳新狀態)
 * @param {Array} ids 輸入主張 id
 * @returns {Object} 回傳 { state, released:Array(id) }
 * @example
 * const s0 = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }] }).state
 * const held = holdItems(s0, [{ id: 'C1', std: 'ES9', why: '兩席意見不一致' }], { at: 'T1' }).state
 * const r = releaseHeld(held, ['C1'])
 * console.log(r.released, unsupportedOf(held).held.size, unsupportedOf(r.state).held.size)
 * // => [ 'C1' ] 1 0
 */
export function releaseHeld(state, ids) {
    const want = new Set(strs(ids))
    const cur = isobj(state?.held) ? state.held : {}
    const released = Object.keys(cur).filter((id) => want.has(id))
    if (!released.length) return { state, released }
    const s = clone(state)
    for (const id of released) delete s.held[id]
    if (!Object.keys(s.held).length) delete s.held
    return { state: s, released }
}


/**
 * 還原可還原之撤回(⑱;程式寫入):只收 status retracted 且理由在 REVIVABLE_RETRACT 之主張 → active(deriveStatus 重算 contested)、
 *   清撤回理由與說明、沿革記 revive;有還原者升版並記 changelog。本質不自動改回(撤回時已標待重寫,由本質專步重寫)
 *
 * @param {Object} state 輸入狀態(不修改,回傳新狀態)
 * @param {Array} ids 輸入主張 id
 * @param {Object} [o={}] 輸入 { at, why, produced?(不呼叫 AI 之產出鏈 standardsFixProducedOf 之產物;給了即寫入該筆 changelog 之 produced 欄,未給不寫) }
 * @returns {Object} 回傳 { state, revived:Array(id) }
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'], status: 'retracted', retractReason: '覆核無出處支持' }] }).state
 * const r = reviveItems(s, ['C1'], { at: 'T1' })
 * console.log(s.claims[0].status, r.state.claims[0].status, r.revived)
 * // => retracted active [ 'C1' ]
 */
export function reviveItems(state, ids, o = {}) {
    const want = new Set(strs(ids))
    const pick = (state?.claims || []).filter((c) => want.has(c.id) && c.status === 'retracted' && REVIVABLE_RETRACT.includes(c.retractReason)).map((c) => c.id)
    if (!pick.length) return { state, revived: [] }
    const s = clone(state)
    const at = str(o?.at)
    const version = s.version + 1
    for (const c of s.claims) {
        if (!pick.includes(c.id)) continue
        const was = c.retractReason
        Object.assign(c, { status: 'active', retractReason: '', statusNote: '' })
        c.history = [...(isarr(c.history) ? c.history : []), { version, at, op: 'revive', note: str(o?.why) || `撤回（${was}）已還原` }]
    }
    s.version = version
    s.updatedAt = at
    deriveStatus(s)
    s.changelog.push({ version, at, mode: 'revive', revived: pick, why: str(o?.why), ...(isobj(o?.produced) ? { produced: clone(o.produced) } : {}) })
    return { state: s, revived: pick }
}


/**
 * 本質是否待重寫之衍生原因(不寫 essence.stale):本質所引主張失撐 → 回傳其 id;另有持久之 stale(取代／撤回所致)由呼叫端另讀
 *
 * @param {Object} s 輸入狀態
 * @param {Object} [u] 輸入 unsupportedOf 之產物(免重算)
 * @returns {Array} 回傳本質所引而失撐之主張 id 陣列
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }], essence: { text: '本質', claims: ['C1'] } }).state
 * const t = withdrawSources(s, { withdraw: [{ id: 'n1', title: '甲筆記', reason: '刪除' }], at: 'T1' }).state
 * console.log(essenceLostOf(s), essenceLostOf(t))
 * // => [] [ 'C1' ]
 */
export function essenceLostOf(s, u) {
    const un = u || unsupportedOf(s)
    return (isarr(s?.essence?.claims) ? s.essence.claims : []).filter((id) => un.items.has(id))
}


/**
 * 本質之需求(檢定標準 ES6 v2;提煉段之本質專步與符合度掃描同一判定):有效主張 > 0 而無本質 → 'missing';
 *   本質待重寫(所引主張已被取代／撤回——持久之 essence.stale;或所引主張之出處已撤——衍生)→ 'stale';其餘 ''
 *
 * @param {Object} s 輸入狀態
 * @returns {Object} 回傳 { need:''|'missing'|'stale', live:Integer(有效主張數:非終態、未隔離、未失撐——本質只能引之), staleWhy:String(待重寫之原因,呈現用;無則'') }
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }] }).state
 * console.log(essenceNeedOf(s), JSON.stringify(essenceNeedOf(coreStateOf({}).state)))
 * // => { need: 'missing', live: 1, staleWhy: '' } {"need":"","live":0,"staleWhy":""}
 */
export function essenceNeedOf(s) {
    const un = unsupportedOf(s)
    const live = (s?.claims || []).filter((c) => !TERMINAL_SET.has(c.status) && !un.items.has(c.id) && !un.held.has(c.id)).length
    const lost = essenceLostOf(s, un)
    const staleWhy = [isobj(s?.essence?.stale) ? `所引〔${s.essence.stale.from}〕已被取代或撤回` : '', lost.length ? `所引〔${lost.join('〕〔')}〕之出處已撤` : ''].filter(Boolean).join('；')
    const need = !live ? '' : (!str(s?.essence?.text) ? 'missing' : (staleWhy ? 'stale' : ''))
    return { need, live, staleWhy }
}


/**
 * 撤出處／恢復(純函數,無 AI;刪除筆記之墓碑驅動):只有「非終態條目之出處」受影響時才升知識版本並寫沿革,
 *   只影響略過、逾限或終態條目者只記 withdrawn(呼叫端落盤即 rev+1)
 *
 *   恢復時,理由為「出處已撤他篇無支持」(檢定標準 ES8 之撤回)而出處含被恢復之筆記者一併還原(⑱;同一次升版,revived 列出)
 *
 * @param {Object} state 輸入狀態(不修改,回傳新狀態)
 * @param {Object} o 輸入 { withdraw:[{ id, title, reason }], restore:[id], at, produced?(不呼叫 AI 之產出鏈 standardsFixProducedOf 之產物;升版而寫 changelog 時帶入其 produced 欄,未給不寫) }
 * @returns {Object} 回傳 { state, changed:Boolean(withdrawn 有增減), bumped:Boolean(升版), withdrawn:Array(id), restored:Array(id), affected:Array(條目 id), revived:Array(主張 id) }
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }, { text: '乙', sources: ['n1', 'n2'] }] }).state
 * const r = withdrawSources(s, { withdraw: [{ id: 'n1', title: '甲筆記', reason: '刪除' }], at: 'T1' })
 * console.log(r.changed, r.bumped, Object.keys(r.state.withdrawn), liveSourcesOf(r.state.claims[1], r.state))
 * // => true true [ 'n1' ] [ 'n2' ]
 */
export function withdrawSources(state, o = {}) {
    const s = clone(state)
    if (!isobj(s.withdrawn)) s.withdrawn = {}
    const consumed = new Set(s.consumed || [])
    const at = str(o?.at)
    const W0 = withdrawnOf(s)
    const withdrawn = []
    for (const e of isarr(o?.withdraw) ? o.withdraw : []) {
        const id = str(e?.id)
        if (!id || W0.has(id) || !consumed.has(id) || withdrawn.includes(id)) continue
        s.withdrawn[id] = { at, title: str(e?.title) || id, reason: str(e?.reason) || 'deleted' }
        withdrawn.push(id)
    }
    const restored = []
    for (const x of isarr(o?.restore) ? o.restore : []) {
        const id = str(x)
        if (!W0.has(id) || restored.includes(id)) continue
        delete s.withdrawn[id]
        restored.push(id)
    }
    const changed = withdrawn.length + restored.length > 0
    if (!changed) return { state, changed: false, bumped: false, withdrawn, restored, affected: [], revived: [] }
    const ids = new Set([...withdrawn, ...restored])
    // ES8 之撤回(出處已撤他篇無支持):其出處筆記恢復即還原(⑱)
    const back = new Set(restored)
    const revived = (s.claims || []).filter((c) => c.status === 'retracted' && c.retractReason === '出處已撤他篇無支持' && (c.sources || []).some((y) => back.has(y))).map((c) => c.id)
    const affected = allItemsOf(s).filter((x) => !TERMINAL_SET.has(x.status) && (x.sources || []).some((y) => ids.has(y))).map((x) => x.id)
    const sideHit = (s.disputes || []).filter((d) => d.status !== 'retracted' && (d.sides || []).some((sd) => (sd.sources || []).some((y) => ids.has(y)))).map((d) => d.id)
    const hit = uniq([...affected, ...sideHit, ...revived])
    if (!hit.length) return { state: s, changed: true, bumped: false, withdrawn, restored, affected: [], revived: [] }
    s.version += 1
    s.updatedAt = at
    for (const c of s.claims) {
        if (!revived.includes(c.id)) continue
        Object.assign(c, { status: 'active', retractReason: '', statusNote: '' })
        c.history = [...(isarr(c.history) ? c.history : []), { version: s.version, at, op: 'revive', note: '出處筆記已還原，撤回（出處已撤他篇無支持）隨之還原' }]
    }
    if (revived.length) deriveStatus(s)
    s.changelog.push({ version: s.version, at, mode: withdrawn.length ? 'withdraw' : 'restore', withdrawn, restored, affected: hit, ...(revived.length ? { revived } : {}), ...(isobj(o?.produced) ? { produced: clone(o.produced) } : {}) })
    return { state: s, changed: true, bumped: true, withdrawn, restored, affected: hit, revived }
}


/**
 * 重算衍生狀態:主張被「未解決且未撤回之爭議」某方引用即 contested,否則 active(終態不動);essence 之出處＝所引主張出處之聯集
 *
 * @param {Object} s 輸入狀態(就地修改)
 * @returns {Array} 回傳狀態有變動之主張 id 陣列
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }, { text: '乙', sources: ['n2'] }], disputes: [{ question: '丙', sides: [{ position: '一方', claims: ['C1'], sources: ['n1'] }, { position: '他方', claims: [], sources: ['n2'] }] }] }).state
 * deriveStatus(s)
 * console.log(s.claims.map((c) => c.status))
 * // => [ 'contested', 'active' ]
 */
export function deriveStatus(s) {
    const cited = new Set()
    for (const d of s.disputes) {
        if (d.status !== 'open') continue
        for (const sd of d.sides || []) for (const cid of sd.claims || []) cited.add(cid)
    }
    const changed = []
    // 隔離(⑲)與出處排除集(⑳)只對非終態主張:已轉終態(撤回、取代、合併、拆分)者移出
    for (const k of ['held', 'srcExcluded']) {
        if (!isobj(s[k])) continue
        for (const id of Object.keys(s[k])) if (!s.claims.some((c) => c.id === id && !TERMINAL_SET.has(c.status))) delete s[k][id]
        if (!Object.keys(s[k]).length) delete s[k]
    }
    for (const c of s.claims) {
        if (TERMINAL_SET.has(c.status)) continue
        const want = cited.has(c.id) ? 'contested' : 'active'
        if (c.status !== want) {
            c.status = want
            changed.push(c.id)
        }
    }
    const ess = s.essence || {}
    ess.sources = uniq((ess.claims || []).flatMap((id) => findItem(s, id)?.item?.sources || []))
    return changed
}


/** 模型可列入 skipped 之理由(支持既有主張之筆記須 confirm,不可列 skipped) */
export const SKIP_REASONS = [OFFTOPIC_REASON, '無可用知識', '品質不足']

/** 重審專用之略過理由:只列於重審段、只對本批之重審筆記有效(coverageOf 之 recheckIds);
 *  一般批之 SKIP_REASONS 不變(它內插於一般起草提示詞,改了即改所有一般批)。「非對立」為新衝突判為非對立時之合法落點 */
export const RECHECK_SKIP_REASONS = Object.freeze(['重審無須變更', '非對立'])

/** 重審之略過理由之具名取值(RECHECK_SKIP_REASONS 之同值;重審段之提示詞以名取,不以位置):unchanged＝重審無須變更(所列條目皆仍成立)、notOpposed＝非對立(新判衝突而兩方並非對立) */
export const RECHECK_SKIP = Object.freeze({ unchanged: RECHECK_SKIP_REASONS[0], notOpposed: RECHECK_SKIP_REASONS[1] })

/** 終審致不涵蓋之筆記之落帳理由前綴(coverageOf 之 dropped):終審剔除之操作之出處、終審刪去之出處;前綴後接裁決之理由 */
export const ACCEPT_DROP_PREFIXES = Object.freeze({ dropped: '終審剔除：', removed: '終審刪去出處：' })

/** 未涵蓋達上限而出隊之筆記於 skipped 之理由(檢定標準 ES15:須有待判登錄) */
export const EXHAUSTED_REASON = '未涵蓋逾限'

/**
 * 不變式自檢(套用與落帳之後):違反者回傳說明字串陣列,空陣列＝通過
 *
 * @param {Object} before 輸入套用前狀態
 * @param {Object} after 輸入套用後狀態
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Array} [opt.touched=[]] 輸入本次被操作觸及之 id(applyDelta 之 touched)；未觸及者除衍生欄位(active／contested、evidence)外須逐欄不變
 * @returns {Array} 回傳違反說明陣列
 */
/**
 * 同一爭議之不同方引同一主張者(非終態之爭議;「D1→C3」):兩方立場相反卻指向同一條——不變式只報新產生者(既有狀態之違反屬存量掃描)
 *
 * @param {Object} s 輸入狀態
 * @returns {Array} 回傳「爭議 id→主張 id」字串陣列
 */
function sharedSideClaimsOf(s) {
    const out = []
    for (const d of s?.disputes || []) {
        if (TERMINAL_SET.has(d.status)) continue
        const seen = new Map()
        for (const [k, sd] of (d.sides || []).entries()) {
            for (const cid of sd?.claims || []) {
                if (seen.has(cid) && seen.get(cid) !== k) out.push(`${d.id}→${cid}`)
                else seen.set(cid, k)
            }
        }
    }
    return [...new Set(out)]
}

/**
 * 核心狀態之不變式檢查(寫入前後比對):id 不重複、既有項不遺失、出處只增、沿革不被改寫、終態項不被改動、爭議之方與其出處／所引主張不減、
 *   終態須有理由、取代鏈不成環、引用不懸空;被觸及之條目(opt.touched)可改其內容,其餘條目之非衍生欄位被改即違反
 *
 * @param {Object} before 輸入寫入前之狀態
 * @param {Object} after 輸入欲寫之狀態
 * @param {Object} [opt={}] 輸入設定物件，非物件視為{}
 * @param {Array} [opt.touched=[]] 輸入本次被觸及(允許改動)之條目 id
 * @returns {Array} 回傳違反說明陣列(空＝通過)
 * @example
 * const s = coreStateOf({ claims: [{ text: '甲', sources: ['n1'] }] }).state
 * const lost = { ...s, claims: [] }
 * console.log(checkInvariants(s, s), checkInvariants(s, lost))
 * // => [] [ '既有項遺失：C1' ]
 */
export function checkInvariants(before, after, opt = {}) {
    const out = []
    if (!isobj(opt)) opt = {}
    const touched = new Set(isarr(opt.touched) ? opt.touched : [])
    const idsAfter = new Map()
    for (const x of allItemsOf(after)) {
        if (idsAfter.has(x.id)) out.push(`id 重複：${x.id}`)
        idsAfter.set(x.id, x)
    }
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    // 衍生欄位(證據等級、active／contested)由程式重算,不屬「被改動」
    const derivedFree = (x) => {
        const y = clone(x)
        delete y.evidence
        if (y.status === 'active' || y.status === 'contested') delete y.status
        if (isarr(y.sides)) for (const sd of y.sides) delete sd.evidence
        return y
    }
    for (const x of allItemsOf(before)) {
        const y = idsAfter.get(x.id)
        if (!y) {
            out.push(`既有項遺失：${x.id}`)
            continue
        }
        const miss = (x.sources || []).filter((sid) => !(y.sources || []).includes(sid))
        if (miss.length) out.push(`出處減少：${x.id}（${miss.join('、')}）`)
        const hx = isarr(x.history) ? x.history : []
        const hy = isarr(y.history) ? y.history : []
        if (hy.length < hx.length || !eq(hy.slice(0, hx.length), hx)) out.push(`沿革被改寫：${x.id}`)
        // 可還原之撤回被還原(⑱):前為可還原理由之撤回、後非終態且沿革尾為 revive——終態不可逆之唯一例外(仍須在 touched 內)
        const revived = x.status === 'retracted' && REVIVABLE_RETRACT.includes(x.retractReason) && !TERMINAL_SET.has(y.status) && hy[hy.length - 1]?.op === 'revive'
        if (TERMINAL_SET.has(x.status) && !revived && !eq(derivedFree(x), derivedFree({ ...y, history: hx }))) out.push(`終態項被改動：${x.id}`)
        if (!touched.has(x.id) && !eq(derivedFree(x), derivedFree(y))) out.push(`未觸及之項被改動：${x.id}`)
        if (isarr(x.sides)) {
            if ((y.sides || []).length < x.sides.length) out.push(`爭議之方減少：${x.id}`)
            x.sides.forEach((sd, k) => {
                const ys = y.sides?.[k] || {}
                if ((sd.sources || []).some((sid) => !(ys.sources || []).includes(sid))) out.push(`爭議某方出處減少：${x.id} side ${k}`)
                for (const cid of sd.claims || []) {
                    // 所引主張被合併 → 改指 into;被拆分 → 改指拆出條之一(applyDelta 之 merge／split 皆如此改寫引用)
                    const after1 = idsAfter.get(cid)
                    const has = (id) => (ys.claims || []).includes(id)
                    const redirected = (after1?.mergedInto && has(after1.mergedInto)) || (isarr(after1?.splitInto) && after1.splitInto.some(has))
                    if (!has(cid) && !redirected) out.push(`爭議某方所引主張遺失：${x.id} side ${k}→${cid}`)
                }
            })
        }
    }
    for (const c of after.claims) {
        const split = isarr(c.splitInto) && c.splitInto.length > 0
        if (TERMINAL_SET.has(c.status) && !c.statusNote) out.push(`終態無理由：${c.id}`)
        if (c.status === 'superseded' && !c.validPeriod && !c.mergedInto && !split) out.push(`取代無成立期間：${c.id}`)
        if (c.status === 'retracted' && !RETRACT_REASONS.includes(c.retractReason) && !PROGRAM_RETRACT_REASONS.includes(c.retractReason)) out.push(`撤回理由不合：${c.id}`)
        for (const k of ['supersededBy', 'mergedInto']) if (c[k] && !idsAfter.has(c[k])) out.push(`${k} 懸空：${c.id}→${c[k]}`)
        if (split) for (const x of c.splitInto) if (!idsAfter.has(x)) out.push(`splitInto 懸空：${c.id}→${x}`)
    }
    // 取代鏈無環
    for (const c of after.claims) {
        const seen = new Set([c.id])
        let cur = c.supersededBy
        while (cur) {
            if (seen.has(cur)) {
                out.push(`取代鏈成環：${c.id}`)
                break
            }
            seen.add(cur)
            cur = idsAfter.get(cur)?.supersededBy
        }
    }
    for (const d of after.disputes) {
        for (const sd of d.sides || []) for (const cid of sd.claims || []) if (!idsAfter.has(cid)) out.push(`爭議引用懸空：${d.id}→${cid}`)
    }
    // 同一爭議之不同方不得引同一主張(把兩方所引之主張併為一條、方之引用改寫皆會致此):只報方數未變而新產生者——方數增加者(爭議併爭議之
    //   各方原樣併入、新增一方)不在此列,其同一主張見於兩方為既有之方原樣帶入
    const sharedBefore = new Set(sharedSideClaimsOf(before))
    const sidesBefore = new Map((before?.disputes || []).map((d) => [d.id, (d.sides || []).length]))
    for (const key of sharedSideClaimsOf(after)) {
        if (sharedBefore.has(key)) continue
        const did = key.split('→')[0]
        const d = after.disputes.find((x) => x.id === did)
        if (sidesBefore.has(did) && sidesBefore.get(did) === (d?.sides || []).length) out.push(`爭議之不同方引同一主張：${key}`)
    }
    for (const p of after.parameters) if (p.claim && !idsAfter.has(p.claim)) out.push(`參數引用懸空：${p.id}→${p.claim}`)
    for (const cid of after.essence?.claims || []) {
        const c = idsAfter.get(cid)
        if (!c || TERMINAL_SET.has(c.status)) out.push(`本質所引主張懸空或為終態：${cid}`)
    }
    for (const e of after.pendingReview || []) {
        for (const id of [e?.op?.id, e?.op?.by, e?.op?.into, ...(isarr(e?.op?.from) ? e.op.from : [])]) {
            if (id && !idsAfter.has(id)) out.push(`待審引用懸空：${e.op.op}→${id}`)
        }
    }
    // consumed 只增,且涵蓋所有出處(出處必為確實讀過之筆記)
    const consumed = new Set(after.consumed || [])
    if ((before.consumed || []).some((x) => !consumed.has(x))) out.push('已用筆記減少')
    const orphan = uniq(allItemsOf(after).flatMap((x) => x.sources || []).filter((sid) => !consumed.has(sid)))
    if (orphan.length) out.push(`出處不在已用筆記內：${orphan.slice(0, 5).join('、')}`)
    // 出處版本紀錄與撤出處只對已用筆記;關聯變更之重審項與經夥伴入批之邊亦然,夥伴候選則只對未消化者(⑰)
    for (const k of ['seen', 'withdrawn', 'impactRecheck', 'via']) {
        const extra = Object.keys(isobj(after[k]) ? after[k] : {}).filter((id) => !consumed.has(id))
        if (extra.length) out.push(`${k} 含未消化之筆記：${extra.slice(0, 5).join('、')}`)
    }
    // 隔離(⑲)只收非終態之主張
    const badHeld = Object.keys(isobj(after.held) ? after.held : {}).filter((id) => {
        const c = idsAfter.get(id)
        return !c || !str(id).startsWith('C') || TERMINAL_SET.has(c.status)
    })
    if (badHeld.length) out.push(`held 含非主張或終態之條目：${badHeld.slice(0, 5).join('、')}`)
    // 出處排除集(⑳):只對非終態主張,且受排除者須在其出處欄內
    const badExcl = Object.entries(isobj(after.srcExcluded) ? after.srcExcluded : {}).filter(([id, e]) => {
        const c = idsAfter.get(id)
        return !c || !str(id).startsWith('C') || TERMINAL_SET.has(c.status) || !isarr(e?.ids) || e.ids.some((n) => !(c.sources || []).includes(n))
    }).map(([id]) => id)
    if (badExcl.length) out.push(`srcExcluded 含非主張、終態或不在出處欄之筆記：${badExcl.slice(0, 5).join('、')}`)
    const eaten = Object.keys(isobj(after.partners) ? after.partners : {}).filter((id) => consumed.has(id))
    if (eaten.length) out.push(`partners 含已消化之筆記：${eaten.slice(0, 5).join('、')}`)
    // 本質沿革只增;本質改寫時前一版須入沿革
    const eh0 = before.essenceHistory || []
    const eh1 = after.essenceHistory || []
    if (eh1.length < eh0.length || !eq(eh1.slice(0, eh0.length), eh0)) out.push('本質沿革被改寫')
    if (before.essence?.text && after.essence?.text !== before.essence.text && eh1[eh1.length - 1]?.text !== before.essence.text) out.push('本質改寫未入沿革')
    // 版號與 changelog
    const dv = (after.version || 0) - (before.version || 0)
    if (dv !== 0 && dv !== 1) out.push(`版號跳動：${before.version}→${after.version}`)
    if ((after.changelog || []).length !== (before.changelog || []).length + dv) out.push('changelog 與版號不一致')
    // id 計數單調,且大於既有最大編號
    for (const [p, key] of Object.entries(KEY_OF_PREFIX)) {
        const n = Number(after.nextId?.[p]) || 0
        if (n < (Number(before.nextId?.[p]) || 0)) out.push(`id 計數倒退：${p}`)
        const max = Math.max(0, ...(after[key] || []).map((x) => Number(String(x.id).slice(1)) || 0))
        if (n <= max) out.push(`id 計數不大於既有編號：${p}${max}`)
    }
    return out
}


export default { STATE_VERSION, FOREIGN_STATE_CODE, CORRUPT_STATE_CODE, TERMINAL_STATUSES, TERMINAL_SET, HASH_FIELD_SEP, KEY_OF_PREFIX, DISPUTE_OPS, REF_FIELDS, ITEM_TEXT_FIELDS, SIDE_TEXT_FIELDS, allItemsOf, lengthCapOf, codeMapOf, noteOfCode, notesOfCodes, parseSide, opSidesOf, opIdOf, DELTA_OPS, CONSOLIDATE_OPS, SPLIT_PART_MIN, SPLIT_COVER_MIN, MERGE_KEEP_MIN, REPORTED_BASIS, OFFTOPIC_REASON, RETRACT_REASONS, PROGRAM_RETRACT_REASONS, REVIVABLE_RETRACT, DISSOLVED_RETRACT_REASON, holdItems, releaseHeld, reviveItems, TERMINAL_OPS, TERMINAL_OP_LABELS, PENDING_REVIEW_CAP, SKIP_REASONS, RECHECK_SKIP_REASONS, RECHECK_SKIP, ACCEPT_DROP_PREFIXES, EXHAUSTED_REASON, DEFAULT_CLAIM_KINDS, DEFAULT_LIMITS, emptyState, normalizeState, findItem, dissolveSidesOf, withdrawnOf, liveSourcesOf, citedNotesOf, excludedSourcesOf, supportingSourcesOf, setExcluded, unsupportedOf, essenceLostOf, withdrawSources, essenceNeedOf, deriveStatus, checkInvariants }
