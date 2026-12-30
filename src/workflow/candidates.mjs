// candidates.mjs — 三家起草候選之程式處理(純函數):穩定 id、ref 前綴、試套、計票、程式聯集、via 驗證、ref 別名
//
// 【穩定 id 依席位而非成功候選之序】runFanout 之 candidates 是「成功者依序過濾」,
//   第 2 席失敗時第 3 席之候選排第 2——以 r.agents 之席位序號給 id(a{席}_{n}),失敗席位不佔號。
// 【計票以實際成交之 provider】三席首選失敗而同落同一遞補家時,三份候選來自同一家,不算三個獨立支持(同一 provider 只算一票)。
// 【程式聯集保留單票者】整合失敗時之降級:保留全部合格操作(含只出現在一份候選者)——三家聯集勝過單家,
//   多出之知識正是這些單票者;「≥2 票才收」會把它們丟掉。
// 【整合員改 ref 名:「候選 ref → 輸出 ref／輸出操作」之對照只定義一份】整合員合併同義新增而只留一條時,常去掉席位前綴 a{席}_ 或取另一席之名,
//   依附該新條目之 param_add／dispute_add 等之目標隨之改指新名。對照定義於 successorOf(承接者)與 refAliasOf(改名表),兩處共用:
//   validateVia 之目標比對(目標＝候選目標經改名表之輸出名者視為相同)與 closeRefs 之別名(引用仍寫舊名者指向輸出)皆由此取,不各寫一份。
// 【起草席漏寫 @ 之同差量 ref 在候選前綴化前補回】改名表只對回 '@' 形之候選目標;候選之依附操作若漏寫 '@'(claim:"c8" 指自家 ref:"c8"),前綴化(remapRefs 只改寫 '@' 開頭者)
//   後仍是裸字串——試套必拒、改名表對不回候選。故 prefixCandidate 於前綴化前以本候選自定義之 ref 名集合呼叫 normalizeBareRefs 補回(整合輸出沿用同一函數;判準只此一份),
//   候選是各段(試套、計票、via 驗證、改名表、閉包)共讀之單一份,補一次各段同見。
// 【選填目標欄位之所引候選皆無者,validateVia 不比對目標】param_add 之 claim、supersede 之 by 為選填(OPTIONAL_TARGET_KEYS;applyDelta 缺之仍合法),起草席漏寫 claim 者是合法之不掛主張參數(試套通過);
//   整合員替它掛到輸出已定義之合併目標是補上而非改變目標。選填欄之目標比對只在所引候選至少一條帶該欄時進行(候選缺該欄以空字串比對必判「改目標」而誤拒);
//   所引候選只要有一條帶該欄,仍逐條比對(混引孤兒不放寬)。補上之目標是否存在,交其後 closeRefs(輸出已定義或自候選取回)與 applyDelta(既有編號須存在、@名須已定義)守門。
//   必填目標欄位(id、into、dispute)不在此列:候選皆缺者是格式不合之候選(試套已拒),整合員不得替破壞性操作(retract、contest 等)自訂目標,照舊逐條比對而拒。
// 【整合輸出缺選填目標欄位而所引候選帶之者,補回或拒收】缺之仍是合法操作,照收即參數不掛主張、取代不記取代者,而候選明明已指。所引之同種候選之值只有一個
//   相異值者補回(記 _restored,計入統計),兩個以上者無從擇一,以目標不符拒收。候選該值經試套判定不成立者(OMIT_KINDS)不採:補回即使整條被拒,不如照其所給收下;
//   目標為同差量新條目而整合員已收其定義者以承接者(successorOf)認,故兩席之舊名指向同一條輸出時是同一個值。程式聯集之代表缺該欄者同取群內之值。

import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import { applyDelta } from '../stores/coreDelta.mjs'
import { normalizeConflictDecl } from '../standards/conflictDisposition.mjs'
import { containment, mutualContainment, sameSubstance } from '../guards/similarity.mjs'
import { REF_FIELDS, findItem } from '../stores/coreState.mjs'
import { textValueOf as str, textListOf as strs, uniq, jsonClone as clone } from '../core/capturePackage.mjs'
import { rejectKindOf } from '../core/rejectKinds.mjs'

const REF_KEYS = REF_FIELDS.ids
const REF_LIST_KEYS = REF_FIELDS.lists

/**
 * 操作內之 '@ref' 改寫(含 sides／sides_add 之 claims 與文字中之〔@ref〕)
 *
 * @param {Object} op 輸入操作(就地修改)
 * @param {Function} map 輸入 (ref:String) => 新 ref(不含 @)
 * @returns {Object} 回傳同一操作
 * @example
 * const op = { op: 'dispute_add', ref: 'd', sides: [{ claims: ['@c'] }], text: '見〔@c〕' }
 * remapRefs(op, (ref) => `a1_${ref}`)
 * console.log(op.sides[0].claims, op.text)
 * // => [ '@a1_c' ] 見〔@a1_c〕
 */
export function remapRefs(op, map) {
    const fix = (v) => (typeof v === 'string' && v.startsWith('@') ? `@${map(v.slice(1))}` : v)
    for (const k of REF_KEYS) if (typeof op[k] === 'string') op[k] = fix(op[k])
    for (const k of REF_LIST_KEYS) if (Array.isArray(op[k])) op[k] = op[k].map(fix)
    for (const key of ['sides', 'sides_add']) if (Array.isArray(op[key])) for (const sd of op[key]) if (Array.isArray(sd?.claims)) sd.claims = sd.claims.map(fix)
    const txt = (v) => (typeof v === 'string' ? v.replace(/〔@([^〔〕\s]+)〕/g, (m, r) => `〔@${map(r)}〕`) : v)
    for (const k of ['text', 'question', 'note', 'critique', 'reason']) if (typeof op[k] === 'string') op[k] = txt(op[k])
    return op
}

/**
 * 候選加席位前綴:每條操作給穩定 id(a{席}_{n})、ref 改為 a{席}_{ref}、引用同步改寫;skipped 與衝突去向之宣告(conflicts,檢定標準 ES5)標席位。
 *   起草席漏寫 @ 之同差量引用(引用欄位之值恰等於本候選某操作之 ref,如 claim:"c8" 指自家 ref:"c8")於改名與改寫之前先補回 '@'(沿用 normalizeBareRefs),
 *   使其與 '@' 形引用同被前綴化——候選是試套、計票、via 驗證、改名表、ref 閉包共讀之單一份,在此補一次即各段同見;不補則成懸空字串:
 *   試套必拒(引用之項目不存在),且整合員把依附操作改掛合併後之目標時,validateVia 之改名表對不回候選而以「目標…與所引候選不同」拒收。
 *   只補本候選自定義之 ref 名:既有條目編號、他席之名、不在本候選 ref 集合之值、文字中之提及一概不動;
 *   與既有條目編號同形之 ref 名(狀態內以 findItem 查得到,即 applyDelta 判裸值為既有條目之同一判準)不入集合——該裸值是對既有條目之引用,補回會改指本候選之新條目
 *
 * @param {Object} delta 輸入候選 { ops, skipped, conflicts? }
 * @param {Integer} seat 輸入席位序號(1 起)
 * @param {Object} [state] 輸入目前狀態(只讀;用於排除與既有條目編號同形之 ref 名;不給則無從排除)
 * @returns {Object} 回傳 { ops, skipped, conflicts }(新物件)
 * @example
 * const d = prefixCandidate({ ops: [{ op: 'add', ref: 'r0', kind: 'rule', text: '甲', sources: ['N1'] }, { op: 'essence', text: '本質', claims: ['@r0'] }], skipped: [] }, 2)
 * console.log(d.ops.map((o) => [o._oid, o.ref, o.claims]))
 * // => [ [ 'a2_1', 'a2_r0', undefined ], [ 'a2_2', undefined, [ '@a2_r0' ] ] ]
 */
export function prefixCandidate(delta, seat, state) {
    const raw = (Array.isArray(delta?.ops) ? delta.ops : []).filter((o) => isPlainObj(o))
    const names = new Set(raw.map((o) => str(o.ref)).filter((r) => r && !findItem(state, r)))
    const ops = raw.map((o, n) => {
        const op = clone(o)
        if (names.size) normalizeBareRefs([op], names)
        if (str(op.ref)) op.ref = `a${seat}_${str(op.ref)}`
        remapRefs(op, (r) => `a${seat}_${r}`)
        op._oid = `a${seat}_${n + 1}`
        op._seat = seat
        return op
    })
    const skipped = (Array.isArray(delta?.skipped) ? delta.skipped : []).map((x) => ({ ...x, _seat: seat }))
    const conflicts = normalizeConflictDecl(delta?.conflicts).map((x) => ({ ...x, _seat: seat }))
    return { ops, skipped, conflicts }
}

/**
 * 試套:以 applyDelta 套於複本(不落盤),標出會被拒收之操作(_trial＝理由,_trialKind＝型別碼)
 *
 * @param {Object} state 輸入目前狀態
 * @param {Array} ops 輸入操作(就地加 _trial、_trialKind)
 * @param {Object} ctx 輸入 applyDelta 之 ctx(batch、mode、claimKinds、limits)
 * @returns {Object} 回傳 { applied:Integer, rejected:Integer }
 * @example
 * const ops = [{ op: 'add', ref: 'r0', kind: 'rule', text: '甲', basis: '案例', sources: ['N1'], critique: '僅單一案例', pros: ['出處未載'], cons: ['出處未載'] }]
 * trialApply(emptyState(), ops, { batch: [{ code: 'N1', id: 'n-a' }], mode: 'delta', claimKinds: DEFAULT_CLAIM_KINDS, limits: DEFAULT_LIMITS })
 * console.log(ops.map((o) => o._trial || 'ok'))
 * // => [ 'ok' ]
 */
export function trialApply(state, ops, ctx) {
    const r = applyDelta(state, { ops }, ctx)
    for (const x of r.rejected) if (ops[x.index]) Object.assign(ops[x.index], { _trial: x.reason, _trialKind: x.kind })
    return { applied: r.applied.length, rejected: r.rejected.length }
}

/** 操作之比對簽章:改狀態類以「操作＋目標」,新增類以文字 */
function sigOf(op) {
    if (['add'].includes(op.op)) return { kind: 'text', text: str(op.text) }
    if (op.op === 'dispute_add') return { kind: 'text', text: str(op.question) }
    if (op.op === 'param_add') return { kind: 'text', text: `${str(op.name)} ${str(op.value)}` }
    if (op.op === 'question_add') return { kind: 'text', text: str(op.text) }
    return { kind: 'target', key: `${op.op}|${str(op.id) || str(op.into)}` }
}
const similar = (a, b) => {
    if (a.op !== b.op) return false
    const sa = sigOf(a)
    const sb = sigOf(b)
    if (sa.kind !== sb.kind) return false
    return sa.kind === 'target' ? sa.key === sb.key : (sa.text && sb.text && (sameSubstance(sa.text, sb.text, 0.6) || mutualContainment(sa.text, sb.text) >= 0.6))
}

/**
 * 跨候選計票:每條操作之支持席位(以實際成交 provider 去重)
 *
 * @param {Array} cands 輸入 [{ seat, provider, ops }]
 * @returns {Map} 回傳 _oid → { votes:Integer(相異 provider 數), seats:Array, similar:Array(_oid) }
 * @example
 * const op = { op: 'add', kind: 'rule', text: '甲', sources: ['N1'] }
 * const votes = voteOps([{ seat: 1, provider: 'p1', ops: [{ ...op, _oid: 'a1_0' }] }, { seat: 2, provider: 'p2', ops: [{ ...op, _oid: 'a2_0' }] }])
 * console.log(votes.size)
 * // => 2
 */
export function voteOps(cands) {
    const all = cands.flatMap((c) => c.ops.map((op) => ({ op, seat: c.seat, provider: c.provider || `seat${c.seat}` })))
    const out = new Map()
    for (const x of all) {
        const peers = all.filter((y) => y.seat !== x.seat && similar(x.op, y.op))
        const providers = uniq([x.provider, ...peers.map((p) => p.provider)])
        out.set(x.op._oid, { votes: providers.length, seats: uniq([x.seat, ...peers.map((p) => p.seat)]), similar: peers.map((p) => p.op._oid) })
    }
    return out
}

/**
 * 程式聯集(整合失敗之降級):保留全部未被試套拒收之操作,相似者合為一條(取票多、文字長者為代表,出處取聯集;代表缺選填目標欄位〔claim、by〕
 *   者取同群帶有者之值,次序同代表之選取),每條附 _via
 *
 * @param {Array} cands 輸入 [{ seat, provider, ops }](ops 已試套)
 * @param {Map} votes 輸入 voteOps 之產出
 * @returns {Array} 回傳整合後之操作陣列
 * @example
 * const op = { op: 'add', kind: 'rule', text: '甲', sources: ['N1'] }
 * const cands = [{ seat: 1, provider: 'p1', ops: [{ ...op, _oid: 'a1_0' }] }, { seat: 2, provider: 'p2', ops: [{ ...op, _oid: 'a2_0', sources: ['N2'] }] }]
 * const u = programUnion(cands, voteOps(cands))
 * console.log(u.length, u[0].sources, u[0]._via)
 * // => 1 [ 'N1', 'N2' ] [ 'a1_0', 'a2_0' ]
 */
export function programUnion(cands, votes) {
    const pool = cands.flatMap((c) => c.ops).filter((op) => !op._trial)
    const used = new Set()
    const out = []
    for (const op of pool) {
        if (used.has(op._oid)) continue
        const group = [op, ...pool.filter((y) => y._oid !== op._oid && !used.has(y._oid) && similar(op, y))]
        for (const g of group) used.add(g._oid)
        const ranked = group.slice().sort((a, b) => (votes.get(b._oid)?.votes || 0) - (votes.get(a._oid)?.votes || 0) || str(b.text).length - str(a.text).length)
        const rep = ranked[0]
        const merged = clone(rep)
        merged.sources = uniq(group.flatMap((g) => strs(g.sources)))
        // 選填目標欄位:代表漏寫而同群他席已指者取之(只留代表之值即丟掉他席已指之目標)
        const key = OPTIONAL_TARGETS.get(rep.op)
        const donor = key && !str(rep[key]) ? ranked.find((g) => str(g[key])) : null
        if (donor) merged[key] = donor[key]
        // 關聯概念取聯集;爭議補方取聯集(同立場者去重)、說明取長者(終審 §3 D5i)
        if (rep.op === 'related_add') merged.concepts = uniq(group.flatMap((g) => strs(g.concepts)))
        if (rep.op === 'dispute_update') {
            const seen = new Set()
            const sides = group.flatMap((g) => (Array.isArray(g.sides_add) ? g.sides_add : [])).filter((sd) => isPlainObj(sd)).filter((sd) => (seen.has(str(sd.position)) ? false : (seen.add(str(sd.position)), true)))
            if (sides.length) merged.sides_add = sides.map(clone)
            const note = group.map((g) => str(g.note)).sort((a, b) => b.length - a.length)[0]
            if (note) merged.note = note
        }
        merged._via = group.map((g) => g._oid)
        merged._votes = votes.get(rep._oid)?.votes || 1
        out.push(merged)
    }
    return out
}

/** 整合者輸出與候選比對之文字(依操作種類:新增類之 text／question、修訂之 fields.text、本質之 text、參數之名稱＋值) */
const viaTextOf = (op) => (op?.op === 'revise' ? str(op.fields?.text) : (op?.op === 'param_add' ? [str(op.name), str(op.value)].filter(Boolean).join(' ') : (str(op?.text) || str(op?.question))))
/** 改狀態類之目標欄位(整合不得改目標;目標為同差量 ref 且整合員已改名者,依 refAliasOf 對回候選 ref 視為相同;選填欄之所引候選皆無者不比對,見 OPTIONAL_TARGET_KEYS) */
const TARGET_KEYS = ['id', 'into', 'by', 'dispute', 'claim']
/**
 * 目標欄位中「選填」者——所引候選皆缺這些欄時 validateVia 不比對目標(缺＝候選本無原目標,整合員補上是補全、不是改變);其餘欄位候選皆缺者是格式不合之候選(試套已拒),照舊逐條比對。
 *   依據＝applyDelta 缺該欄仍合法者:param_add 之 claim＝不掛主張之參數(stores/coreDelta.mjs:872 `if (str(op.claim))`)、supersede 之 by＝未指明取代者(:573 `if (str(op.by))`);
 *   缺則 applyDelta 拒收者不列入:各改狀態操作之 id(目標不存在)、retract 理由「重複」之 into(:612-615)、contest 之 dispute(:651-653)。
 *   界定只此一處(操作種類 → 其選填目標欄位);test/unit-extract-workflow 以行為對照(applyDelta 缺該欄是否仍被套用 ⇔ validateVia 對「所引候選皆缺」是否不比對)
 *   鎖住兩邊一致,不各寫一份
 */
const OPTIONAL_TARGETS = new Map([['param_add', 'claim'], ['supersede', 'by']])
const OPTIONAL_TARGET_KEYS = [...OPTIONAL_TARGETS.values()]
/** 候選之選填目標經試套判定不成立之型別碼(core/rejectKinds 之 opsRejected 組):其值不補回 */
const OMIT_KINDS = new Set(['item-not-found', 'target-kind-mismatch', 'ref-undefined', 'dependency-rejected', 'supersede-by-self'])

/**
 * 候選定義操作在整合者輸出中之承接者(「候選 ref → 輸出操作／輸出 ref」之唯一判準,refAliasOf 與 closeRefs 共用):
 *   同操作種類、_via 含該候選 _oid 者之第一條;to＝其 ref(空字串＝整合員未給 ref)
 */
function successorOf(def, ops) {
    const twin = ops.find((o) => o?.op === def.op && Array.isArray(o._via) && o._via.includes(def._oid))
    return twin ? { twin, to: str(twin.ref) } : null
}

/**
 * 整合員對同差量 ref 之改名表(候選 ref → 輸出 ref):候選定義操作(帶 ref)之承接者(輸出中同操作種類、_via 含其 _oid 之第一條)帶 ref 且名不同者入表——
 *   整合員合併同義新增而只留一條時,去掉席位前綴 a{席}_ 或取另一席之名,依附之 param_add／dispute_add 等之目標隨之改指新名,由此對回候選 ref。
 *   承接者未給 ref(由 closeRefs 補上候選之 ref)、名相同者不列;同一候選 ref 只取先見者
 *
 * @param {Array} ops 輸入整合者輸出之操作(帶 _via:Array 候選 _oid)
 * @param {Iterable} defs 輸入候選定義操作(帶 _oid、ref;無 ref 者略過)
 * @returns {Map} 回傳 候選 ref → 輸出 ref(皆不含 @)
 * @example
 * const def = { _oid: 'a2_1', op: 'add', ref: 'a2_def', kind: 'rule', text: '甲', sources: ['N2'] }
 * const out = [{ op: 'add', ref: 'def', kind: 'rule', text: '甲', sources: ['N2'], _via: ['a1_1', 'a2_1'] }]
 * console.log([...refAliasOf(out, [def])])
 * // => [ [ 'a2_def', 'def' ] ]
 */
export function refAliasOf(ops, defs) {
    const alias = new Map()
    for (const def of defs || []) {
        const from = str(def?.ref)
        if (!from || alias.has(from)) continue
        const s = successorOf(def, Array.isArray(ops) ? ops : [])
        if (s?.to && s.to !== from) alias.set(from, s.to)
    }
    return alias
}

/**
 * 整合輸出所缺之選填目標欄位與所引之同種候選所指之相異值(檔頭【整合輸出缺選填目標欄位而所引候選帶之者】)
 *
 * @param {Object} op 輸入整合者輸出之操作
 * @param {Array} cands 輸入所引候選
 * @param {Array} solid 輸入通過其餘判式之整合輸出(帶 _via;承接者由此找)
 * @param {Map} defs 輸入 ref → 候選定義操作
 * @returns {Object|null} 回傳 { key, values:Array(相異值;已改名者為輸出之名) };該操作種類無選填目標欄位、或輸出已給者為 null
 */
function omittedTargetOf(op, cands, solid, defs) {
    const key = OPTIONAL_TARGETS.get(op.op)
    if (!key || str(op[key])) return null
    const values = new Map() // 相異值之身分(承接者之輸出操作,或字面值) → 值
    for (const c of cands) {
        const v = c.op === op.op ? str(c[key]) : ''
        if (!v) continue
        const def = v.startsWith('@') ? defs.get(v.slice(1)) : null
        const s = def ? successorOf(def, solid) : null
        if (!s && OMIT_KINDS.has(c._trialKind)) continue
        const id = s ? s.twin : v
        if (!values.has(id)) values.set(id, s?.to ? `@${s.to}` : v) // 承接者未給 ref 者留候選之名,由 closeRefs 補上
    }
    return { key, values: [...values.values()] }
}

/**
 * 單條整合輸出之判式(依序:via、操作種類、目標、出處、文字),回第一個不合之 { why:拒收理由, kind:型別碼(core/rejectKinds 之 integrateRejected 組) },合格回空字串;
 *   sameTarget 為 null 時略過目標比對;omitted 為 omittedTargetOf 之產物(兩個以上相異值者為目標不符)
 */
function viaProblemOf(op, via, byOid, sameTarget, omitted = null) {
    if (!via.length) return { why: 'via 未指回任何候選操作（整合不可新增候選沒有之操作）', kind: 'via-missing' }
    const cands = via.map((x) => byOid.get(x))
    if (!cands.some((c) => str(c.op) === str(op.op))) return { why: `操作種類 ${str(op.op) || '?'} 與所引候選（${uniq(cands.map((c) => str(c.op))).join('、')}）不同（整合不可改變操作種類）`, kind: 'op-type-changed' }
    // 目標比對:必填欄(id、into、dispute)一律逐條比對;選填欄(OPTIONAL_TARGET_KEYS)只在所引候選至少一條帶該欄時比對——候選皆缺選填欄(str 為空字串:缺鍵、null、空白)者
    //   無「原目標」可改,整合員替它指定目標是補上、不是改變(起草席漏寫 param_add 之 claim 等),目標是否存在交其後 closeRefs／applyDelta 守門;
    //   所引候選只要有一條帶該欄,仍逐條比對(混引孤兒不放寬)。必填欄候選皆缺者是格式不合之候選(試套已拒),整合員不得替它自訂目標(破壞性操作之目標不放寬)
    const compared = (k) => !OPTIONAL_TARGET_KEYS.includes(k) || cands.some((c) => str(c[k]))
    const badTarget = sameTarget ? TARGET_KEYS.find((k) => typeof op[k] === 'string' && str(op[k]) && compared(k) && !cands.some((c) => sameTarget(str(op[k]), str(c[k])))) : ''
    if (badTarget) return { why: `目標 ${badTarget}＝${str(op[badTarget])} 與所引候選不同（整合不可改變操作之目標）`, kind: 'target-mismatch' }
    if (omitted?.values.length > 1) return { why: `未給目標 ${omitted.key}，而所引候選之值不一（${omitted.values.join('、')}）（整合不可略去操作之目標）`, kind: 'target-mismatch' }
    const srcs = srcUnion(cands)
    const extra = [...strs(op.sources), ...(Array.isArray(op.sides) ? op.sides.flatMap((sd) => strs(sd?.sources)) : [])].filter((x) => !srcs.has(x))
    if (extra.length) return { why: `出處 ${uniq(extra).join('、')} 不在所引候選之出處內`, kind: 'source-not-in-candidates' }
    const t = viaTextOf(op)
    if (t) {
        const base = cands.map(viaTextOf).filter(Boolean)
        if (base.length && Math.max(...base.map((b) => containment(t, b))) < 0.5 && Math.max(...base.map((b) => containment(b, t))) < 0.5) return { why: '文字與所引候選差異過大（整合不可改寫成候選沒有之內容）', kind: 'text-diverged' }
    }
    return ''
}

/**
 * 驗證整合者之輸出:每條須以 via 指回候選操作;操作種類須同所引候選之一;改狀態類之目標須同所引候選(目標為同差量 ref〔'@名'〕且整合員已改名者,
 *   候選之目標經 refAliasOf 之輸出名等於輸出之目標視為相同;既有條目編號不經改名表,真改指他條、或改指候選沒有且輸出亦未定義之 '@名' 仍拒;
 *   選填目標欄位〔claim、by;OPTIONAL_TARGET_KEYS〕之所引候選皆無者不比對〔缺鍵、null、空白皆算無〕——無原目標即無可改,起草席漏寫 param_add 之 claim 等,
 *   整合員替該孤兒操作指定之目標是補上而非改變,目標是否存在交其後 closeRefs／applyDelta 守門;所引候選只要有一條帶該欄,仍逐條比對,混引孤兒不放寬;
 *   必填目標欄位〔id、into、dispute〕候選皆缺者是格式不合之候選,照舊逐條比對、仍拒);
 *   整合輸出缺選填目標欄位而所引候選帶之者:相異值只有一個即補回該值(操作記 _restored:[欄名]),兩個以上即以目標不符拒收;候選該值經試套判定不成立者不採
 *   (檔頭【整合輸出缺選填目標欄位而所引候選帶之者】;必填目標欄位缺漏者不補,交 applyDelta 拒收);
 *   出處(含各方之出處)不得超出 via 所指操作之出處聯集;文字(新增類之 text／question、修訂之 fields.text、本質之 text、參數之名稱＋值)須保有 via 原文過半
 *   (終審 §3 D5i)——判式為兩向包含率任一 ≥0.5(新文為原文之子集而僅縮短者亦過;同 opGuards 之 revise 判式),非嚴格之「原文過半在新文」。
 *   兩段式:先以「其餘判式(via、種類、出處、文字)皆過」之輸出建改名表(定義該 ref 之新增本身被拒者不入表,依附操作不因改名而通過、目標懸空),再逐條全判;
 *   拒收理由字樣與判式次序不變(目標在出處、文字之前)
 *
 * @param {Array} ops 輸入整合者回傳之操作(各帶 via:Array)
 * @param {Map} byOid 輸入 _oid → 候選操作
 * @returns {Object} 回傳 { ops:Array(通過者,帶 _via;補回選填目標者另帶 _restored), rejected:Array({op,reason,kind(型別碼;core/rejectKinds 之 integrateRejected 組:via-missing、op-type-changed、target-mismatch、source-not-in-candidates、text-diverged)}) }
 * @example
 * const cand = { _oid: 'a1_0', op: 'add', kind: 'rule', text: '甲乙丙丁', sources: ['N1'] }
 * const r = validateVia([{ op: 'add', kind: 'rule', text: '甲乙丙丁', sources: ['N1'], via: ['a1_0'] }, { op: 'add', kind: 'rule', text: '全新文字', sources: ['N1'], via: ['a1_0'] }], new Map([['a1_0', cand]]))
 * console.log(r.ops.length, r.rejected.length)
 * // => 1 1
 */
export function validateVia(ops, byOid) {
    const items = []
    for (const op0 of Array.isArray(ops) ? ops : []) {
        if (!isPlainObj(op0)) continue
        const op = clone(op0)
        const via = strs(op.via).filter((x) => byOid.has(x))
        delete op.via
        items.push({ op, via })
    }
    // 第一段:其餘判式皆過者才是改名表之來源
    const solid = items.filter((it) => !viaProblemOf(it.op, it.via, byOid, null)).map((it) => ({ ...it.op, _via: it.via }))
    const alias = refAliasOf(solid, byOid.values())
    const sameTarget = (v, cv) => cv === v || (v.startsWith('@') && cv.startsWith('@') && alias.get(cv.slice(1)) === v.slice(1))
    // 第二段:逐條全判;通過而缺選填目標者補回
    const defs = new Map([...byOid.values()].filter((d) => str(d?.ref)).map((d) => [str(d.ref), d]))
    const ok = []
    const rejected = []
    for (const { op, via } of items) {
        const omitted = omittedTargetOf(op, via.map((x) => byOid.get(x)), solid, defs)
        const problem = viaProblemOf(op, via, byOid, sameTarget, omitted)
        if (problem) {
            rejected.push({ op, reason: problem.why, kind: rejectKindOf('integrateRejected', problem.kind) })
            continue
        }
        if (omitted?.values.length) {
            op[omitted.key] = omitted.values[0]
            op._restored = [omitted.key]
        }
        op._via = via
        ok.push(op)
    }
    return { ops: ok, rejected }
}
const srcUnion = (ops) => new Set(ops.flatMap((o) => [...strs(o?.sources), ...(Array.isArray(o?.sides) ? o.sides.flatMap((sd) => strs(sd?.sources)) : [])]))

/**
 * 「多數支持卻未被整合收入」之操作(交審計)
 *
 * @param {Array} cands 輸入候選
 * @param {Map} votes 輸入計票
 * @param {Array} integrated 輸入整合後操作(帶 _via)
 * @returns {Array} 回傳未被收入且票數 ≥2 之候選操作
 * @example
 * const op = { op: 'add', kind: 'rule', text: '甲', sources: ['N1'] }
 * const cands = [{ seat: 1, provider: 'p1', ops: [{ ...op, _oid: 'a1_0' }] }, { seat: 2, provider: 'p2', ops: [{ ...op, _oid: 'a2_0' }] }, { seat: 3, provider: 'p3', ops: [] }]
 * console.log(droppedMajority(cands, voteOps(cands), []).length)
 * // => 2
 */
export function droppedMajority(cands, votes, integrated) {
    const covered = new Set(integrated.flatMap((o) => o._via || []))
    return cands.flatMap((c) => c.ops).filter((op) => !op._trial && !covered.has(op._oid) && (votes.get(op._oid)?.votes || 0) >= 2 && !(votes.get(op._oid)?.similar || []).some((x) => covered.has(x)))
}

/**
 * ref 別名(新增轉確認後,原 ref 之引用改指既有條目 id)
 *
 * @param {Array} ops 輸入操作(就地改寫)
 * @returns {Array} 回傳同一陣列
 * @example
 * const ops = [{ op: 'confirm', id: 'C1', _refAlias: { ref: 'x', id: 'C1' }, sources: ['N1'] }, { op: 'essence', text: '本質', claims: ['@x'] }]
 * applyRefAliases(ops)
 * console.log(ops[1].claims)
 * // => [ 'C1' ]
 */
export function applyRefAliases(ops) {
    const alias = new Map(ops.filter((o) => o?._refAlias).map((o) => [o._refAlias.ref, o._refAlias.id]))
    if (!alias.size) return ops
    for (const op of ops) {
        const fix = (v) => (typeof v === 'string' && v.startsWith('@') && alias.has(v.slice(1)) ? alias.get(v.slice(1)) : v)
        for (const k of REF_KEYS) if (typeof op[k] === 'string') op[k] = fix(op[k])
        for (const k of REF_LIST_KEYS) if (Array.isArray(op[k])) op[k] = op[k].map(fix)
        for (const key of ['sides', 'sides_add']) if (Array.isArray(op[key])) for (const sd of op[key]) if (Array.isArray(sd?.claims)) sd.claims = sd.claims.map(fix)
    }
    return ops
}

/**
 * 操作所引之同差量 ref(去 @;含 sides 之 claims 與文字中之〔@ref〕)
 *
 * @param {Object} op 輸入操作
 * @returns {Array} 回傳 ref 名陣列(不含 @,去重)
 * @example
 * console.log(refsOf({ op: 'dispute_add', sides: [{ claims: ['@r1'] }], text: '見〔@r2〕', claims: ['@r0', 'C3'] }))
 * // => [ 'r0', 'r1', 'r2' ]
 */
export function refsOf(op) {
    const out = []
    const take = (v) => { if (typeof v === 'string' && v.startsWith('@') && v.length > 1) out.push(v.slice(1)) }
    for (const k of REF_KEYS) take(op?.[k])
    for (const k of REF_LIST_KEYS) if (Array.isArray(op?.[k])) op[k].forEach(take)
    for (const key of ['sides', 'sides_add']) if (Array.isArray(op?.[key])) for (const sd of op[key]) if (Array.isArray(sd?.claims)) sd.claims.forEach(take)
    for (const k of ['text', 'question', 'note', 'critique']) if (typeof op?.[k] === 'string') for (const m of op[k].matchAll(/〔@([^〔〕\s]+)〕/g)) out.push(m[1])
    return uniq(out)
}

/**
 * 漏寫 @ 之 ref 補回:引用欄位之值等於某個已知 ref 名(候選或本差量所定義)而非既有條目編號者,改為 '@名'
 * (整合員常寫 claims:["a3_c_xxx"] 而漏了 @,不補回則整條以「引用之項目不存在」被拒;起草席漏寫者由 prefixCandidate 於前綴化前同法補回)。
 * names 不可含既有條目編號:整合側之 names 取自前綴化後之 ref(a{席}_…),形狀上不撞編號(C／D／P／Q＋數字);候選側之 names 未帶前綴,由 prefixCandidate 以狀態排除
 *
 * @param {Array} ops 輸入操作(就地改寫)
 * @param {Set} names 輸入已知 ref 名集合
 * @returns {Array} 回傳同一陣列
 * @example
 * const ops = [{ op: 'essence', text: '本質', claims: ['a1_r0', 'C2'] }]
 * normalizeBareRefs(ops, new Set(['a1_r0']))
 * console.log(ops[0].claims)
 * // => [ '@a1_r0', 'C2' ]
 */
export function normalizeBareRefs(ops, names) {
    const fix = (v) => (typeof v === 'string' && !v.startsWith('@') && names.has(v) ? `@${v}` : v)
    for (const op of ops) {
        for (const k of REF_KEYS) if (typeof op[k] === 'string') op[k] = fix(op[k])
        for (const k of REF_LIST_KEYS) if (Array.isArray(op[k])) op[k] = op[k].map(fix)
        for (const key of ['sides', 'sides_add']) if (Array.isArray(op[key])) for (const sd of op[key]) if (Array.isArray(sd?.claims)) sd.claims = sd.claims.map(fix)
    }
    return ops
}

/**
 * ref 依賴閉包:整合(或程式聯集、修訂)後之操作所引之 '@ref' 未在本差量定義時——
 *   ①本差量中有操作之 _via 含該 ref 之定義操作(整合員把它合併改名或未給 ref)→ 別名指向它(必要時補上 ref;「承接者」之判準與 validateVia 之
 *     改名表 refAliasOf 同一份〔successorOf〕:引用仍寫候選舊名者在此指向輸出,引用已改寫為輸出名者由 validateVia 認得、無需別名);
 *   ②否則自候選取回定義操作(未被試套拒收者)一併收入,標 _closure。重複至不再增加。
 * (整合員常收了引用 @ref 之 param_add 與 dispute_add,卻漏了定義它之 add,不閉包則兩條皆被拒)
 *
 * @param {Array} ops 輸入操作(帶 _oid、_via)
 * @param {Array} cands 輸入候選 [{ ops }](已前綴、已試套)
 * @returns {Object} 回傳 { ops:Array(新陣列), added:Array({ref,by,how}) }
 * @example
 * const def = { _oid: 'a1_0', op: 'add', ref: 'a1_r0', kind: 'rule', text: '甲', sources: ['N1'] }
 * const ops = [{ _oid: 'i_1', op: 'essence', text: '本質', claims: ['@a1_r0'], _via: ['a1_1'] }]
 * const r = closeRefs(ops, [{ ops: [def] }])
 * console.log(r.ops.map((o) => o._oid), r.added)
 * // => [ 'i_1', 'a1_0' ] [ { ref: 'a1_r0', by: 'i_1', how: '取回 a1_0' } ]
 */
export function closeRefs(ops, cands) {
    const out = ops.map((o) => o)
    const pool = new Map()
    for (const c of cands || []) for (const op of c.ops || []) if (str(op.ref) && !op._trial && !pool.has(str(op.ref))) pool.set(str(op.ref), op)
    const defined = () => new Set(out.map((o) => str(o.ref)).filter(Boolean))
    const alias = new Map()
    const added = []
    for (let round = 0; round < 10; round++) {
        const have = defined()
        const missing = uniq(out.flatMap((o) => refsOf(o).map((r) => ({ r, by: o._oid })))
            .filter((x) => !have.has(x.r) && !alias.has(x.r) && pool.has(x.r)).map((x) => `${x.r}\u0000${x.by}`)).map((s) => s.split('\u0000'))
        if (!missing.length) break
        for (const [r, by] of missing) {
            if (defined().has(r) || alias.has(r)) continue
            const def = pool.get(r)
            const s = successorOf(def, out) // 候選 ref → 輸出操作／輸出 ref:與 validateVia 之改名表(refAliasOf)同一判準
            if (s) {
                if (!s.to) s.twin.ref = r
                else alias.set(r, s.to)
                added.push({ ref: r, by, how: `別名→${s.twin._oid}` })
                continue
            }
            const copy = clone(def)
            copy._via = [def._oid]
            copy._closure = true
            out.push(copy)
            added.push({ ref: r, by, how: `取回 ${def._oid}` })
        }
    }
    if (alias.size) for (const op of out) remapRefs(op, (x) => alias.get(x) || x)
    return { ops: out, added }
}

/**
 * 去掉程式欄位(送模型或 applyDelta 前;_i 由 applyVerdicts 自行管理)
 *
 * @param {Object} op 輸入操作
 * @returns {Object} 回傳去掉程式欄位(_oid、_via、_trial 等)後之操作複本
 * @example
 * console.log(stripProgramFields({ op: 'add', text: '甲', _oid: 'a1_0', _via: ['a1_0'], _trial: 'x' }))
 * // => { op: 'add', text: '甲' }
 */
export const stripProgramFields = (op) => {
    const o = clone(op)
    for (const k of Object.keys(o)) if (k.startsWith('_') && k !== '_i' && k !== '_withhold' && k !== '_doubt') delete o[k]
    return o
}

export default { remapRefs, prefixCandidate, trialApply, voteOps, programUnion, refAliasOf, validateVia, droppedMajority, applyRefAliases, refsOf, normalizeBareRefs, closeRefs, stripProgramFields }
