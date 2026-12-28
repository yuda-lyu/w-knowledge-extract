// unit-extract-values.test.mjs — 讀取模型回覆、資料列與內部參數之值:編號與數值收數字字串、時刻換成毫秒再比、操作與欄位須為一般物件;
//   以及狀態檔首之 BOM、同一時戳之副本不互相覆寫
//
// 【規格來源】core/readValues.mjs 與 core/uniquePath.mjs 之檔頭與 JSDoc、各站之 JSDoc;規則帳本 EXT-46(時刻之比較)、EXT-47(編號與物件之判定)。
// 【時刻之夾具】EARLY 為 01:00Z、LATE 為 02:00Z,而 EARLY 之字面較大:依字面比較者次序相反。

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ANN, fixedClock, mkEnvIn, runStage, scriptAi, seedCore } from './tools/extractKit.mjs'
import { tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import { cmpTime, intOr, numOr } from '../src/core/readValues.mjs'
import { entryExists } from '../src/core/entryExists.mjs'
import { uniquePathOf } from '../src/core/uniquePath.mjs'
import { createExtractDomain } from '../src/domain/extractDomain.mjs'
import { EXTRACT_DEFAULT } from '../src/core/extractSettings.mjs'
import { normalizeConflictDecl } from '../src/standards/conflictDisposition.mjs'
import { disputeHeldIdsOf, runDisputeCheck } from '../src/standards/disputeCheck.mjs'
import { ES_CASE_STDS, esPageSizeOf } from '../src/standards/esCases.mjs'
import { bracketRefs, guardOps, rewriteTextFields, textFieldsOf } from '../src/standards/opGuards.mjs'
import { packOrphanPages, runOrphanCheck } from '../src/standards/orphanCheck.mjs'
import { normalizeDelta } from '../src/standards/parse.mjs'
import { conflictGoneOf, pickRecheck, recheckDue, recheckItemsOf } from '../src/standards/recheck.mjs'
import { packSupportPages, runSupportCheck, SUPPORT_PAGE_CHARS } from '../src/standards/supportCheck.mjs'
import { runSupportRevise } from '../src/standards/supportRevise.mjs'
import { pickStock } from '../src/standards/supportStock.mjs'
import { coreForKey } from '../src/stores/conceptSelection.mjs'
import { emptyState } from '../src/stores/coreState.mjs'
import { coreAuxDirs, createCoreStore, hasCoreArchive, mdHashOf } from '../src/stores/coreStore.mjs'
import { ATTEMPTS_FILE } from '../src/stores/extractFiles.mjs'
import { coreLedgerKeyOf } from '../src/stores/extractLedger.mjs'
import { selectNotes } from '../src/stores/noteSelection.mjs'
import { stateDigest } from '../src/stores/stateDigest.mjs'
import { extractAiCall } from '../src/workflow/aiCall.mjs'
import { prefixCandidate, programUnion, validateVia, voteOps } from '../src/workflow/candidates.mjs'
import { pendingReviewPromptOf } from '../src/workflow/pending.mjs'
import { relationContextRows } from '../src/workflow/relationContext.mjs'
import { applyPatch, gateVerdicts, inferOp, normalizeIssues } from '../src/workflow/reviewGuards.mjs'
import { applyVerdicts } from '../src/workflow/verdicts.mjs'

const AT = '2026-10-01T00:00:00+08:00'
const EARLY = '2026-10-01T09:00:00+08:00'
const LATE = '2026-10-01T02:00:00Z'
/** 不是整數編號者:給 null 即當成沒給 */
const NOT_INTS = [true, false, [0], ['0'], {}, null, undefined, 1.5, '1.5', '0x0', '', ' ', '一', NaN]
const show = (v) => (v === undefined ? 'undefined' : JSON.stringify(v))

describe('unit-extract-values', function() {
    this.timeout(120_000)

    let TMP = ''
    before(() => {
        TMP = tmpRoot('extract-values')
    })
    after(() => removeRoots([TMP]))

    const stateOf = (o = {}) => Object.assign(seedCore({ coreId: 'k', concept: '甲', batch: [{ code: 'N1', id: 'n1' }, { code: 'N2', id: 'n2' }], at: AT, ops: [{ op: 'add', ref: 'r', kind: 'rule', text: '成本會侵蝕收益', basis: '實證', sources: ['N1'], ...ANN }] }), o)

    describe('讀值之三件(readValues)', () => {
        it('intOr、numOr:收數字字串;不合者取預設,不拋;下限依呼叫端', () => {
            assert.deepEqual([3, '3', ' 3 ', '1e2'].map((v) => intOr(v, 9)), [3, 3, 3, 100])
            for (const v of [...NOT_INTS, 0, -1, '0', Infinity]) assert.equal(intOr(v, 9), 9, show(v))
            assert.deepEqual([intOr(0, null, 0), intOr('0', null, 0), intOr(-1, null, 0), intOr(-1, null, -Infinity)], [0, 0, null, -1])
            assert.deepEqual([1.5, '1.5', 0, '0'].map((v) => numOr(v, 7)), [1.5, 1.5, 0, 0])
            for (const v of [true, [5], {}, null, undefined, '', 'abc', '0x10', NaN, Infinity, -1]) assert.equal(numOr(v, 7), 7, show(v))
            assert.equal(numOr(0, 7, 1), 7)
        })

        it('cmpTime:換成毫秒再比;一方無法換算者排在前,兩者皆無法換算依字面;任何輸入皆回 -1、0、1(不得為 NaN)', () => {
            assert.deepEqual([cmpTime(EARLY, LATE), cmpTime(LATE, EARLY), cmpTime(EARLY, '2026-10-01T01:00:00Z')], [-1, 1, 0])
            for (const bad of ['', undefined, null, '2026-10-01', '2026-10-01T09:00:00', 'abc', '9999', {}]) assert.deepEqual([cmpTime(bad, EARLY), cmpTime(EARLY, bad)], [-1, 1], show(bad))
            assert.deepEqual([cmpTime('T2', 'T1'), cmpTime('T1', 'T2'), cmpTime('', undefined), cmpTime(null, '')], [1, -1, 0, 0])
        })
    })

    describe('時刻之比較:各站皆依實際時刻,不依字面', () => {
        it('爭議之豁免、關聯脈絡、終審存疑之呈現', () => {
            const held = (doubt, waivedAt) => [...disputeHeldIdsOf({ disputes: [{ id: 'D1', status: 'open', doubt }] }, { held: [], waived: [['D1', waivedAt]] })]
            assert.deepEqual([held({ at: EARLY }, LATE), held({ at: LATE }, EARLY), held({ at: LATE }, LATE)], [['D1'], [], ['D1']], '豁免之後才存疑者不再豁免')
            assert.deepEqual([held(undefined, LATE), held({ at: '2026-10-01' }, LATE)], [['D1'], ['D1']], '存疑時刻無法換算者仍在豁免之列')
            const rows = (a, b) => relationContextRows([{ id: 'x', from: 'a', to: 'b', type: '關', updatedAt: a }, { id: 'y', from: 'a', to: 'c', type: '關', updatedAt: b }], { conflictType: '對立', codeOf: () => 'N' }).map((r) => r.id)
            assert.deepEqual([rows(EARLY, LATE), rows(LATE, EARLY)], [['y', 'x'], ['x', 'y']], '新到舊')
            // 本質提案之後才記之存疑才呈現
            const digest = (doubtAt, proposedAt) => stateDigest(stateOf({ proposedAt, disputes: [{ id: 'D1', status: 'open', question: '是否持續', sides: [], doubt: { reason: '同一觀點', note: '兩方相容', at: doubtAt } }] })).includes('終審存疑')
            assert.deepEqual([digest(LATE, EARLY), digest(EARLY, LATE), digest(EARLY, EARLY), digest(EARLY, undefined)], [true, false, true, true])
        })

        it('重審項:湊批者舊到新;同一條邊取最末事件;兩端皆被引用者呈現較新建立之一端', () => {
            const items = [{ id: 'l', reason: 'conflict', at: LATE }, { id: 'e', reason: 'conflict', at: EARLY }, { id: 'none', reason: 'conflict' }]
            assert.deepEqual([pickRecheck(items, 3).ids, pickRecheck([...items].reverse(), 3).ids], [['none', 'e', 'l'], ['none', 'e', 'l']])
            // 同一瞬間(寫法不同)、或皆無時刻者依 id:取前幾項時不隨輸入次序而變
            const [ea, za] = [new Date(Date.parse(EARLY)).toISOString(), EARLY]
            for (const reason of ['conflict', 'partner']) {
                for (const [p, q] of [[ea, za], [za, ea], [undefined, undefined]]) {
                    const tie = [{ id: 'b', reason, at: p }, { id: 'a', reason, at: q }]
                    assert.deepEqual([pickRecheck(tie, 1).ids, pickRecheck([...tie].reverse(), 1).ids], [['a'], ['a']], `${reason} ${p} ${q}`)
                }
            }
            const s = { claims: [{ id: 'C1', status: 'active', sources: ['p', 'q'] }], disputes: [{ id: 'D1', status: 'open', sides: [{ sources: ['p'] }] }], seenConflicts: ['e1'] }
            const notes = (p, q) => new Map([['p', { id: 'p', createdAt: p }], ['q', { id: 'q', createdAt: q }]])
            const ev = (at, newType) => ({ edgeId: 'e1', from: 'p', to: 'q', note: 'p', at, newType })
            const same = conflictGoneOf(s, { conflictEvents: [ev(LATE, '先記'), ev('2026-10-01T10:00:00+08:00', '後記')], conflictIds: new Set(), notesById: notes(AT, AT), keyOf: () => 'k' })
            assert.deepEqual(same.items.map((x) => x.newType), ['後記'], '同一時刻(寫法不同)者取後記之一筆')
            for (const list of [[ev(EARLY, '舊'), ev(LATE, '新')], [ev(LATE, '新'), ev(EARLY, '舊')]]) assert.deepEqual(conflictGoneOf(s, { conflictEvents: list, conflictIds: new Set(), notesById: notes(AT, AT), keyOf: () => 'k' }).items.map((x) => x.newType), ['新'])
            const shown = (p, q) => recheckItemsOf({ ...s, seenConflicts: [] }, { notesById: notes(p, q), keyOf: () => 'k', conflictEdges: [{ id: 'e2', from: 'p', to: 'q' }] }).map((x) => [x.id, x.anchor])
            assert.deepEqual([shown(EARLY, LATE), shown(LATE, EARLY), shown(AT, AT)], [[['q', 'p']], [['p', 'q']], [['p', 'q']]])
        })

        it('選主核心、選篇:較新者勝;同年之較舊者先', () => {
            const pick = (a, b) => coreForKey([{ id: 'x', concept: '甲', updatedAt: a }, { id: 'y', concept: '甲', updatedAt: b }], 'concept', '甲').id
            assert.deepEqual([pick(EARLY, LATE), pick(LATE, EARLY)], ['y', 'x'])
            const cand = (id, createdAt, primary = true) => ({ note: { id, createdAt, year: 2026 }, primary })
            const take = (list, o) => selectNotes(list, o).map((x) => x.id)
            for (const list of [[cand('e', EARLY), cand('l', LATE)], [cand('l', LATE), cand('e', EARLY)]]) {
                assert.deepEqual(take(list, { limit: 1 }), ['l'], '最新保留')
                assert.deepEqual(take(list, { limit: 1, newestShare: 0 }), ['e'], '分層內舊者先')
            }
            // 同層之次序逐級判:重送者殿後 → 權重高者先 → 舊者先 → id;各級之結果與其後各級相反
            const top = (a, b, o) => [take([a, b], { limit: 1, newestShare: 0, ...o })[0], take([b, a], { limit: 1, newestShare: 0, ...o })[0]]
            const level = (c, evidenceLevel) => ({ ...c, note: { ...c.note, evidenceLevel } })
            assert.deepEqual(top(cand('z', EARLY), cand('a', LATE)), ['z', 'z'], '舊者先於 id')
            assert.deepEqual(top(level(cand('z', LATE), '高'), level(cand('a', EARLY), '低')), ['z', 'z'], '權重先於新舊')
            assert.deepEqual(top(level(cand('z', LATE), '低'), level(cand('a', EARLY), '高'), { triesOf: (id) => (id === 'a' ? 1 : 0) }), ['z', 'z'], '重送者殿後先於權重')
            assert.deepEqual(top(cand('b', EARLY), cand('a', '2026-10-01T01:00:00Z')), ['a', 'a'], '同一時刻(寫法不同)者依 id')
        })

        it('待審專步:久未嘗試者先(併發 1 者每輪一個)', async () => {
            const mkEnv = mkEnvIn(TMP)
            for (const [first, a, b] of [['b', LATE, EARLY], ['a', EARLY, LATE]]) {
                const e = mkEnv([{ id: 'n1', concepts: ['丙'] }], { extract: { perRun: 1 } })
                const store = createCoreStore({ dir: e.dirs.coreState })
                const ledger = {}
                for (const [id, concept, at] of [['a', '甲', a], ['b', '乙', b]]) {
                    const s = seedCore({ coreId: id, concept, batch: [{ code: 'N1', id: 'n1' }], at: AT, ops: [{ op: 'add', ref: 'r', kind: 'rule', text: `${concept}之規則`, basis: '實證', sources: ['N1'], ...ANN }] })
                    s.pendingReview = [{ op: { op: 'retract', id: s.claims[0].id, reason: '離題' }, sources: ['n1'], at: AT, version: 1, reason: '終審失敗' }]
                    const saved = store.save(id, s, { expectRev: null })
                    const rec = { id, concept, scope: 'concept', status: 'active', version: saved.version, rev: saved.rev, pendingReview: 1, file: `${e.dirs.core}/${id}.md` }
                    await e.stores.cores.replace(rec)
                    ledger[coreLedgerKeyOf(rec)] = { pendingTriedAt: at }
                }
                fs.writeFileSync(path.join(e.dirs.state, ATTEMPTS_FILE), JSON.stringify(ledger))
                const ai = scriptAi({})
                await runStage(e, ai, { parallel: 1 }, { clock: fixedClock('2026-10-05') })
                const seen = ai.calls.map((c) => (c.prompt.includes('甲之規則') ? 'a' : (c.prompt.includes('乙之規則') ? 'b' : ''))).filter(Boolean)
                assert.equal(seen[0], first)
            }
        })
    })

    describe('裁決之編號(i):收數字字串', () => {
        const delta = () => ({ ops: [{ op: 'add', _oid: 'a', ref: 'r0', kind: 'rule', text: '甲', sources: ['N1'] }, { op: 'add', _oid: 'b', ref: 'r1', kind: 'rule', text: '乙', sources: ['N2'] }] })

        it('applyVerdicts:寫成 "0" 之剔除照樣生效;不是編號者列為無效(回報原值),該操作照保留', () => {
            for (const i of [1, '1', ' 1 ']) {
                const r = applyVerdicts(delta(), [{ i, action: 'drop', reason: '離題' }])
                assert.deepEqual([r.delta.ops.map((o) => o.ref), r.dropped.length, r.unverdicted, r.verdictRejected], [['r0'], 1, [0], []], show(i))
            }
            for (const i of [...NOT_INTS, -1, 2, '2']) {
                const r = applyVerdicts(delta(), [{ i, action: 'drop', reason: '離題' }])
                assert.deepEqual([r.delta.ops.length, r.unverdicted, r.verdictRejected], [2, [0, 1], [{ i, reason: 'i 無效' }]], show(i))
            }
            for (const v of [null, undefined, 'x', 5]) assert.deepEqual(applyVerdicts(delta(), [v]).verdictRejected, [{ i: undefined, reason: 'i 無效' }], show(v))
        })

        it('applyVerdicts:同一裁決給兩份者照採(鍵之先後、編號之型別不算不同);內容不同者兩份皆不採', () => {
            const a = { i: 0, action: 'drop', reason: '離題', note: 'x' }
            for (const b of [{ note: 'x', reason: '離題', action: 'drop', i: 0 }, { ...a, i: '0' }]) {
                const r = applyVerdicts(delta(), [a, b])
                assert.deepEqual([r.dropped.length, r.verdictRejected], [1, []])
            }
            const r = applyVerdicts(delta(), [a, { ...a, action: 'keep' }])
            assert.deepEqual([r.dropped.length, r.verdictRejected.length], [0, 1])
        })

        it('gateVerdicts:編號收數字字串;給了編號而超出範圍者拒收;不是整數者以 ref 定位', () => {
            const gate = (v) => gateVerdicts(delta().ops, [v], { state: stateOf(), issues: [] })
            const ok = gate({ i: 1, action: 'keep' })
            assert.equal(ok.rejected.length, 0, '前提')
            assert.deepEqual(gate({ i: '1', action: 'keep' }), ok)
            for (const i of [-1, '-1', 2, '2']) assert.equal(gate({ i, ref: 'a', action: 'keep' }).rejected.length, 1, `${show(i)}：不改以 ref 定位`)
            for (const i of NOT_INTS) assert.deepEqual(gate({ i, ref: 'b', action: 'keep' }), gate({ ref: 'b', action: 'keep' }), show(i))
            assert.deepEqual(['a', 'b', 'x'].map((ref) => gate({ ref, action: 'keep' }).verdicts.map((v) => v.i)), [[0], [1], []], 'ref 對到該操作之編號')
        })
    })

    describe('內部參數:給了而無效者用預設(不取最寬之值)', () => {
        const LOOSE = [true, '0x3E8', [60], 'abc', 0, -1, 1.5, null, undefined] // 逐頁字數不收者

        it('分頁之每頁字數:未給或無效用預設(不變成不分頁);收數字字串', async () => {
            const two = [{ key: 'a', notes: ['1'] }, { key: 'b', notes: ['2'] }]
            const over = () => SUPPORT_PAGE_CHARS // 兩項合計逾一頁
            const pagesOf = (size, cap) => [packSupportPages(two, () => size, cap).length, packOrphanPages(['1', '2'], () => size, cap).length]
            for (const cap of LOOSE) assert.deepEqual([pagesOf(over(), cap), pagesOf(50, cap)], [[2, 2], [1, 1]], show(cap))
            for (const cap of [60, '60']) assert.deepEqual([pagesOf(50, cap), pagesOf(30, cap)], [[2, 2], [1, 1]], show(cap))

            const domain = createExtractDomain({})
            const seats = { first: { use: 'a' }, second: { use: 'b' } }
            const base = { concept: '甲', contentOf: () => 'x'.repeat(50), titleOf: (n) => n, seats }
            const items = [{ key: '0', kind: 'add', text: '甲斷言', notes: ['n1'] }, { key: '1', kind: 'add', text: '乙斷言', notes: ['n2'] }]
            const disputes = ['D1', 'D2'].map((id, k) => ({ key: id, dispute: { id, question: `問${k}` }, doubt: { reason: '', note: '' }, notes: [`n${k}`], sides: ['正', '反'].map((position) => ({ position, conditions: [], claims: [], notes: [`n${k}`] })) }))
            const targets = items.map((it) => ({ it, d: { votes: [] }, fields: { text: it.text, conditions: [], period: '' } }))
            /** 第一席之呼叫數(＝頁數);修訂者為未送之項數 */
            const seen = async (run) => {
                let n = 0
                const r = await run(async (stage, seat) => {
                    if (seat === seats.first) n++
                    return { ok: false, error: 'x' }
                })
                return r.skipped ? r.skipped.length : n
            }
            const runs = {
                support: (pageChars, o) => (call) => runSupportCheck({ ...base, items, buildPrompt: domain.buildSupportCheckPrompt, call, pageChars, ...o }),
                orphan: (pageChars, o) => (call) => runOrphanCheck({ ...base, items: [{ key: 'C1', text: '甲' }], notes: ['n1', 'n2'], buildPrompt: domain.buildOrphanCheckPrompt, call, pageChars, ...o }),
                dispute: (pageChars, o) => (call) => runDisputeCheck({ ...base, items: disputes, buildPrompt: () => 'x', call, pageChars, ...o }),
                revise: (pageChars) => (call) => runSupportRevise({ ...base, targets, buildPrompt: domain.buildSupportRevisePrompt, call, seat: seats.first, pageChars }),
            }
            for (const [name, run] of Object.entries(runs)) {
                const [split, whole] = name === 'revise' ? [1, 0] : [2, 1]
                for (const v of [60, '60']) assert.equal(await seen(run(v)), split, `${name}：${show(v)}`)
                for (const v of LOOSE) assert.equal(await seen(run(v)), whole, `${name}：${show(v)}`)
                // 取不到內容之筆記計 0 字:另一則恰滿一頁者不另開頁
                if (name !== 'revise') assert.equal(await seen(run(60, { contentOf: (nid) => (nid === 'n1' ? null : 'x'.repeat(60)) })), 1, `${name}：取不到內容者`)
            }
        })

        it('重審:篇數門檻與等待天數無效者用設定預設(原為一篇即到期、不等待);每批篇數收數字字串', () => {
            const need = Math.ceil(EXTRACT_DEFAULT.notesPerConcept / 2)
            const days = EXTRACT_DEFAULT.recheck.waitDays
            const items = (n) => Array.from({ length: n }, (_, k) => ({ id: `n${k}`, reason: 'conflict', at: AT }))
            const after = (d) => Date.parse(AT) + d * 86400_000
            for (const minConflict of ['abc', undefined, null, 0, -1, 1.5, true, [1]]) assert.deepEqual([recheckDue(items(need - 1), { minConflict, waitDays: 7, nowMs: after(0) }), recheckDue(items(need), { minConflict, waitDays: 7, nowMs: after(0) })], [false, true], show(minConflict))
            for (const minConflict of [2, '2']) assert.deepEqual([1, 2].map((n) => recheckDue(items(n), { minConflict, waitDays: 7, nowMs: after(0) })), [false, true], show(minConflict))
            for (const waitDays of ['abc', undefined, null, -1, true, [1]]) assert.deepEqual([days - 0.1, days].map((d) => recheckDue(items(1), { minConflict: 6, waitDays, nowMs: after(d) })), [false, true], show(waitDays))
            for (const waitDays of [1.5, '1.5']) assert.deepEqual([1.4, 1.5].map((d) => recheckDue(items(1), { minConflict: 6, waitDays, nowMs: after(d) })), [false, true], show(waitDays))
            assert.equal(recheckDue(items(1), { minConflict: 6, waitDays: 0, nowMs: after(0) }), true, '0 天＝不等待')
            assert.equal(recheckDue(items(1), { minConflict: 6, waitDays: 7, nowMs: after(7) - 1 }), false, '差 1 毫秒即未滿 7 天')
            assert.deepEqual([1, '1', 0, 'x', undefined].map((n) => pickRecheck(items(3), n).ids.length), [1, 1, 0, 0, 0])
        })

        it('存量每輪則數、關聯脈絡之列數、席位之最短嘗試時間', async () => {
            const rows = ['C1', 'C2'].map((id) => ({ cid: 'c', id }))
            assert.deepEqual([1, '1', 0, 'x', true, undefined].map((n) => pickStock(rows, n).length), [1, 1, 0, 0, 0, 0])
            const edges = Array.from({ length: 41 }, (_, k) => ({ id: `e${k}`, from: 'a', to: `b${k}`, type: '關' }))
            const count = (max) => relationContextRows(edges, { conflictType: '對立', codeOf: () => 'N', max }).length
            assert.deepEqual([1, '1', 0, 'x', true, undefined].map(count), [1, 1, 40, 40, 40, 40])
            // 預算耗盡而剩餘不足最短嘗試者歸為截止;未給或無效取 20 秒
            const stopped = async (minAttemptMs, left) => {
                const ai = { getWkf: () => ({ callAi: async () => ({ ok: false, error: 'x', errorType: 'budget', tried: [] }) }), seatSpec: () => ({ use: 'm', timeoutMs: 1, budgetMs: 1 }), recordCall: () => {} }
                return (await extractAiCall(ai, { stage: 'a', seat: { use: 'm', minAttemptMs }, prompt: 'p', parse: (s) => s, check: () => true, shouldStop: () => false, remainingMs: () => left })).stopped === true
            }
            for (const v of [undefined, null, 0, 'abc', -1, true, [5]]) assert.deepEqual([await stopped(v, 19_999), await stopped(v, 20_000)], [true, false], show(v))
            for (const v of [30_000, '30000']) assert.deepEqual([await stopped(v, 29_999), await stopped(v, 30_000)], [true, false], show(v))
        })

        it('逐案題組:訊息只列可用者與種類,不含所給之值', () => {
            assert.throws(() => esPageSizeOf('密語'), { message: `不認得之逐案題組標準（可用：${ES_CASE_STDS.join('、')}）` })
            assert.deepEqual([ES_CASE_STDS.length > 1, esPageSizeOf('ES9', 1)], [true, 1], '每頁一案者照收')
            for (const v of ['密語', 0, 1.5, true, {}, 5n]) assert.throws(() => esPageSizeOf('ES9', v), { message: '每頁案數須為正整數' })
        })
    })

    describe('操作與其欄位須為一般物件(陣列、類別實例不算)', () => {
        const arrOp = () => Object.assign([], { op: 'add', kind: 'rule', text: '甲乙丙丁', sources: ['N1'], position: '方', conditions: ['x'] })

        it('回覆之解析、守門、候選、裁決、議題、衝突宣告:陣列項不採', () => {
            const s = stateOf()
            const good = { op: 'add', kind: 'rule', text: '甲乙丙丁', sources: ['N1'] }
            const got = normalizeDelta({ ops: [arrOp(), good, 'x', null] })
            assert.deepEqual([got.ops, got.dropped, guardOps([arrOp(), good], { state: s }).ops.length], [[good], 3, 1])
            assert.equal(prefixCandidate({ ops: [arrOp(), good] }, 'a', s).ops.length, 1)
            assert.equal(validateVia([arrOp()], new Map()).rejected.length, 0, '不當成一條操作')
            const bare = Object.assign([], { kind: 'rule', text: '甲' })
            assert.equal(inferOp(bare), bare, '不補 op')
            assert.equal(inferOp({ kind: 'rule', text: '甲' }).op, 'add')
            assert.deepEqual([normalizeIssues([arrOp(), { type: 'x' }]).length, normalizeConflictDecl([Object.assign([], { edge: 'R1', disposition: '立爭議' }), { edge: 'r1', disposition: '立爭議' }]).length], [1, 1])
            const gated = gateVerdicts([{ ...good, _oid: 'a' }], [Object.assign([], { i: 0, action: 'drop' })], { state: s, issues: [] })
            assert.match(gated.rejected[0].reason, /^裁決非物件/)
        })

        it('欄位為陣列者不展開、不改寫;一般物件照舊', () => {
            assert.deepEqual([textFieldsOf({ op: 'revise', fields: ['甲'] }), textFieldsOf({ op: 'revise', fields: { text: '甲' } })], [[], [{ path: 'fields.text', text: '甲' }]])
            const up = (v) => (typeof v === 'string' ? `${v}!` : (Array.isArray(v) ? v.map((x) => `${x}!`) : v))
            // 改寫於深拷貝上進行:陣列上附加之欄於拷貝時即失,故驗其成為空陣列(不展開成物件、不補欄),而非只驗該欄未改
            const arrSide = Object.assign([], { position: '方' })
            const arrFields = Object.assign([], { text: '甲' })
            for (const key of ['sides', 'sides_add', 'parts', 'annotations']) {
                const field = { sides: 'position', sides_add: 'position', parts: 'text', annotations: 'critique' }[key]
                const got = rewriteTextFields({ op: 'x', [key]: [Object.assign([], { [field]: '方' }), { [field]: '方' }] }, up)[key]
                assert.deepEqual(got, [[], { [field]: '方!' }], key)
                assert.deepEqual(rewriteTextFields({ op: 'x', [key]: [['方']] }, up)[key], [['方']], `${key}:陣列之元素不改寫`)
            }
            assert.deepEqual(rewriteTextFields({ op: 'revise', fields: ['甲'] }, up).fields, ['甲'], '陣列之元素不改寫')
            assert.deepEqual([rewriteTextFields({ op: 'revise', fields: arrFields }, up).fields, rewriteTextFields({ op: 'revise', fields: { text: '甲' } }, up).fields], [[], { text: '甲!' }])
            // 編號之方括號化:同上
            const s = stateOf()
            const cid = s.claims[0].id
            const seen = (op) => JSON.stringify(bracketRefs(op, s))
            const plain = seen({ op: 'add', text: `見 ${cid}` })
            assert.notEqual(plain, JSON.stringify({ op: 'add', text: `見 ${cid}` }), '前提：會改寫')
            // 修訂之 fields 只補文字欄(單值與清單);非文字欄之值即使形似編號亦照原樣
            assert.deepEqual(bracketRefs({ op: 'revise', id: cid, fields: { text: `見 ${cid}`, conditions: [`依 ${cid}`], kind: `見 ${cid}` } }, s),
                { op: 'revise', id: cid, fields: { text: `見 〔${cid}〕`, conditions: [`依 〔${cid}〕`], kind: `見 ${cid}` } })
            for (const key of ['sides', 'sides_add']) {
                assert.notEqual(seen({ op: 'x', [key]: [{ position: `見 ${cid}` }] }), JSON.stringify({ op: 'x', [key]: [{ position: `見 ${cid}` }] }), key)
                const op = { op: 'x', [key]: [arrSide] }
                assert.deepEqual(bracketRefs(op, s)[key], [[]], '陣列之方不處理、不補欄')
                assert.deepEqual(bracketRefs({ op: 'x', [key]: [[`見 ${cid}`]] }, s)[key], [[`見 ${cid}`]], '陣列之元素不改寫')
                // 一般物件之方:立場與條件皆補;沒有條件者不多出該欄
                assert.deepEqual(bracketRefs({ op: 'x', [key]: [{ position: `見 ${cid}`, conditions: [`依 ${cid}`, '無'] }, { position: '甲' }] }, s)[key], [{ position: `見 〔${cid}〕`, conditions: [`依 〔${cid}〕`, '無'] }, { position: '甲' }], key)
            }
            assert.deepEqual(bracketRefs({ op: 'split', parts: [{ text: `見 ${cid}` }] }, s).parts, [{ text: `見 〔${cid}〕` }], '拆分之各份:只補既有之欄')
        })

        it('修補:fields 為陣列者不採其值;補列之 op 為陣列者不列入', () => {
            const op = { _oid: 'a', op: 'revise', id: 'C1', fields: { text: '成本會侵蝕收益' }, sources: ['N1'] }
            const patch = (fields) => applyPatch([op], { edits: [{ ref: 'a', fields }] }, { state: stateOf(), issues: [] })
            const was = patch({}).ops[0].fields
            for (const fields of [['x'], Object.assign([], { text: '成本會侵蝕收益之半' })]) assert.deepEqual(patch(fields).ops[0].fields, was)
            // 欄位分置於內外兩層者合併;原文保有恰半者收、不足半者拒
            assert.deepEqual(patch({ fields: { period: '2024' }, conditions: ['長期'] }).ops[0].fields, { text: '成本會侵蝕收益', period: '2024', conditions: ['長期'] })
            assert.deepEqual(['成本會侵丙丁', '成本會丙丁'].map((text) => patch({ text }).ops[0].fields.text), ['成本會侵丙丁', '成本會侵蝕收益'])
            const added = (adds) => applyPatch([op], { adds }, { state: stateOf(), issues: [] }).ops.length
            assert.equal(added([['x']]), 1)
            assert.deepEqual([patch({ fields: ['x'] }).ops[0].fields, patch({ fields: ['x'], period: '2024' }).ops[0].fields], [was, { ...was, period: '2024' }], '內層為陣列者不展開成 0、1…之鍵')
            // op 不是字串而為陣列者視同漏寫 op:依其餘欄位推定
            const issues = normalizeIssues([{ ref: 'a', type: '重複', severity: '低', detail: '缺一條' }])
            const add = (o) => applyPatch([op], { adds: [{ kind: 'pitfall', text: '交易成本侵蝕', sources: ['N1'], issue: issues[0].k, ...o }] }, { state: stateOf(), issues }).ops.slice(1).map((x) => x.op)
            assert.deepEqual([add({}), add({ op: ['x'] }), add({ op: 'add' })], [['add'], ['add'], ['add']])
        })

        it('併方與待審提示詞:方為陣列者不當成一方', () => {
            const cand = (seat, sides) => prefixCandidate({ ops: [{ op: 'dispute_update', id: 'D1', sides_add: sides, sources: ['N1'] }] }, seat, stateOf())
            const cands = [cand('a', [{ position: '甲方' }, ['x']]), cand('b', [{ position: '乙方' }, ['y']])]
            const merged = programUnion(cands, voteOps(cands))
            assert.deepEqual([merged.length, merged[0].sides_add.map((sd) => sd.position)], [1, ['甲方', '乙方']])
            const s = stateOf()
            const sd = Object.assign([], { sources: ['n1'] })
            const { ops } = pendingReviewPromptOf({ state: s, pend: { ops: [{ op: 'dispute_add', question: 'q', sources: ['n1'], sides: [sd, { position: '甲', sources: ['n1'] }], sides_add: [sd, { position: '乙', sources: ['n1'] }] }] }, concept: '甲', batch: [{ code: 'N1', id: 'n1' }], domain: createExtractDomain({}) })
            assert.deepEqual([ops[0].sides[0] === sd, ops[0].sides[1].sources, ops[0].sides_add[0] === sd, ops[0].sides_add[1].sources], [true, ['N1'], true, ['N1']])
        })
    })

    describe('狀態檔與封存檔', () => {
        const storeAt = (name) => createCoreStore({ dir: `${TMP}/${name}/core` })

        it('狀態檔首有 BOM 者照讀(一個;兩個即壞檔),上一版亦同', () => {
            const store = storeAt('bom')
            const first = store.save('k', stateOf(), { expectRev: null })
            store.save('k', first, { expectRev: first.rev })
            for (const [file, load] of [[store.fileOf('k'), () => store.load('k')], [store.prevOf('k'), () => store.loadPrev('k')]]) {
                const text = fs.readFileSync(file, 'utf8')
                const want = load().state
                fs.writeFileSync(file, `\u{FEFF}${text}`)
                assert.deepEqual([load().status, load().state], ['ok', want])
            }
            fs.writeFileSync(store.prevOf('k'), `\u{FEFF}\u{FEFF}${fs.readFileSync(store.fileOf('k'), 'utf8').replace(/^\u{FEFF}/u, '')}`)
            assert.notEqual(store.loadPrev('k').status, 'ok')
        })

        it('同一時戳之第二份手改副本加序號,不覆寫第一份', () => {
            const store = storeAt('manual')
            const dir = `${TMP}/manual/state`
            const md = `${TMP}/manual/k.md`
            fs.mkdirSync(path.dirname(md), { recursive: true })
            const names = ['一', '二', '三'].map((text) => {
                fs.writeFileSync(md, text)
                return store.guardManualEdit(md, [mdHashOf('原')], 'T1', dir)
            })
            assert.deepEqual(names.map((f) => path.basename(f)), ['k.T1.manual.txt', 'k.T1-1.manual.txt', 'k.T1-2.manual.txt'])
            assert.deepEqual(names.map((f) => fs.readFileSync(f, 'utf8')), ['一', '二', '三'])
        })

        it('同一時戳而內容相同之手改副本沿用既有者(含加序號者),不另存;內容不同者照加序號', () => {
            const store = storeAt('manual-same')
            const dir = `${TMP}/manual-same/state`
            const md = `${TMP}/manual-same/k.md`
            fs.mkdirSync(path.dirname(md), { recursive: true })
            const save = (text, stamp = 'T1') => {
                fs.writeFileSync(md, text)
                return path.basename(store.guardManualEdit(md, [mdHashOf('原')], stamp, dir))
            }
            const names = [['一'], ['一'], ['二'], ['二'], ['一'], ['一\n'], ['一', 'T2']].map((x) => save(...x))
            assert.deepEqual(names, ['k.T1.manual.txt', 'k.T1.manual.txt', 'k.T1-1.manual.txt', 'k.T1-1.manual.txt', 'k.T1.manual.txt', 'k.T1-2.manual.txt', 'k.T2.manual.txt'])
            assert.equal(fs.readdirSync(dir).length, 4)
            const old = new Date('2026-01-01T00:00:00Z')
            fs.utimesSync(`${dir}/k.T1.manual.txt`, old, old)
            assert.equal(save('一'), 'k.T1.manual.txt')
            assert.equal(fs.statSync(`${dir}/k.T1.manual.txt`).mtimeMs, old.getTime(), '沿用者不重寫')
        })

        it('檔案之有無判不出者即拋,不當成沒有:封存(正本或上一版)兩者皆不動、留複本、手改副本、撞名改名、封存之有無', () => {
            const store = storeAt('unsure')
            const v1 = store.save('k', { ...emptyState({ coreId: 'k', concept: '甲' }), version: 1 })
            store.save('k', { ...v1, version: 2 }, { expectRev: v1.rev })
            const md = `${TMP}/unsure/k.md`
            fs.writeFileSync(md, '手改')
            const list = () => fs.readdirSync(`${TMP}/unsure`, { recursive: true }).sort()
            const was = list()
            const unsure = (file, run) => {
                const real = fs.lstatSync
                fs.lstatSync = (f, ...a) => {
                    if (path.resolve(String(f)) === path.resolve(file)) throw Object.assign(new Error('EIO: 注入之故障'), { code: 'EIO' })
                    return real.call(fs, f, ...a)
                }
                try {
                    return run()
                }
                finally {
                    fs.lstatSync = real
                }
            }
            const dir = `${TMP}/unsure/state`
            for (const [file, run, what = ''] of [
                [store.fileOf('k'), () => store.archive('k', 'regen', 'T1'), '狀態檔讀不到（'],
                [store.prevOf('k'), () => store.archive('k', 'regen', 'T1'), '狀態檔之上一版讀不到（'],
                [store.fileOf('k'), () => store.snapshot('k', 'rollback', 'T1')],
                [md, () => store.guardManualEdit(md, [mdHashOf('原')], 'T1', dir)],
                [`${dir}/k.T1.manual.txt`, () => store.guardManualEdit(md, [mdHashOf('原')], 'T1', dir)],
                [`${TMP}/unsure/a.md`, () => uniquePathOf(`${TMP}/unsure/a`, '.md')],
            ]) {
                assert.throws(() => unsure(file, run), (e) => /讀不到（.*EIO/.test(e.message) && e.message.startsWith(what) && !!e.cause, file)
                assert.deepEqual(list().filter((x) => x !== 'state'), was, file)
            }
            const dirs = { core: `${TMP}/unsure/core`, state: dir }
            const { archive } = coreAuxDirs(dirs)
            assert.equal(hasCoreArchive(dirs, 'k', 'regen'), false)
            fs.mkdirSync(archive, { recursive: true })
            fs.writeFileSync(`${archive}/k.state.json.regen-T1`, '{}')
            assert.throws(() => unsure(archive, () => hasCoreArchive(dirs, 'k', 'regen')), /^Error: 封存目錄讀不到（/)
            assert.equal(hasCoreArchive(dirs, 'k', 'regen'), true)
            // 確定沒有者照常,皆回空字串
            assert.deepEqual([store.snapshot('none', 'rollback', 'T1'), store.guardManualEdit(`${TMP}/unsure/none.md`, ['h'], 'T1', dir), store.guardManualEdit(md, [], 'T1', dir), store.guardManualEdit(md, [mdHashOf('手改')], 'T1', dir)], ['', '', '', ''])
            // 未給副本之目錄者存於 md 旁
            assert.equal(path.resolve(store.guardManualEdit(md, [mdHashOf('原')], 'T1')), path.resolve(`${TMP}/unsure/k.T1.manual.txt`))
        })

        it('entryExists:未載路徑者為沒有,檔與夾皆為有;讀不到者拋,未給名稱者以[檔案]稱之,原錯誤為 cause', () => {
            const dir = `${TMP}/entry`
            const file = `${dir}/a.txt`
            assert.equal(entryExists(file), false)
            fs.mkdirSync(dir, { recursive: true })
            fs.writeFileSync(file, 'x')
            assert.deepEqual([undefined, null, '', file, dir].map((x) => entryExists(x)), [false, false, false, true, true])
            const real = fs.lstatSync
            let err = Object.assign(new Error('EIO: 注入之故障'), { code: 'EIO' })
            fs.lstatSync = () => {
                throw err
            }
            try {
                assert.throws(() => entryExists(file), (e) => e.message.startsWith('檔案讀不到（') && !!e.cause)
                err = new Error('長'.repeat(500)) // 不帶錯誤碼者為原文
                assert.throws(() => entryExists(file), /^Error: 檔案讀不到（長{160}\.{3}）$/, '原因截為 160 字')
                assert.throws(() => entryExists(file, '記錄檔'), (e) => e.message.startsWith('記錄檔讀不到（') && !!e.cause)
            }
            finally {
                fs.lstatSync = real
            }
        })

        it('uniquePathOf:未占用者用原名;已占用者依序取第一個空號', () => {
            const base = `${TMP}/uniq/a.T1`
            fs.mkdirSync(path.dirname(base), { recursive: true })
            for (const [ext, want] of [['.md', ['.md', '-1.md', '-2.md']], ['', ['', '-1', '-2']]]) {
                for (const w of want) {
                    assert.equal(uniquePathOf(base, ext), `${base}${w}`)
                    fs.writeFileSync(`${base}${w}`, 'x')
                }
            }
            fs.rmSync(`${base}-1.md`)
            assert.equal(uniquePathOf(base, '.md'), `${base}-1.md`)
        })

        it('uniquePathOf:序號至 999 為止;再撞名即拋並寫明路徑(不覆寫、不無限找)', () => {
            const base = `${TMP}/uniq-full/a.T1`
            fs.mkdirSync(path.dirname(base), { recursive: true })
            for (let n = 0; n < 999; n++) fs.writeFileSync(`${base}${n ? `-${n}` : ''}.md`, '')
            assert.equal(uniquePathOf(base, '.md'), `${base}-999.md`)
            fs.writeFileSync(`${base}-999.md`, '')
            assert.throws(() => uniquePathOf(base, '.md'), { message: `封存檔撞名逾 1000 份：${base}.md` })
        })
    })
})
