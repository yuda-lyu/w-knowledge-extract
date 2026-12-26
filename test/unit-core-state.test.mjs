// unit-core-state.test.mjs — 主張庫之差量套用(applyDelta)、終審裁決、涵蓋落帳、不變式、狀態正規化、證據等級(純函數)
//
// 規格來源:extract/stores/coreState.mjs 檔頭【操作語意】①～⑬與各函數之 JSDoc。每條斷言對應之規格句見其訊息字串。
// 執行:npx mocha test/unit-core-state.test.mjs(純函數,不落檔、不開埠)

import assert from 'node:assert/strict'
import { emptyState, normalizeState, findItem, checkInvariants, STATE_VERSION, CORRUPT_STATE_CODE, RETRACT_REASONS, PROGRAM_RETRACT_REASONS, reviveItems, holdItems, releaseHeld, unsupportedOf, withdrawSources, setExcluded, excludedSourcesOf, supportingSourcesOf, citedNotesOf } from '../src/stores/coreState.mjs'
import { applyDelta, coverageOf, commitBatch, queuePendingReview } from '../src/stores/coreDelta.mjs'
import { applyVerdicts, pendingReviewOps, DISPUTE_DROP_REASONS, DOUBT_REASONS, DROP_REASONS, NEW_ITEM_DROP_REASONS, FIXABLE_FIELDS } from '../src/workflow/verdicts.mjs'
import { stateDigest } from '../src/stores/stateDigest.mjs'
import { makeEvidence, UNASSESSED } from '../src/stores/evidence.mjs'
import { recordOf, twinRedirectBodyOf } from '../src/stores/coreProjection.mjs'
import { seedCore, assertOneLined, assertCutAtChar, richCoreState } from './tools/extractKit.mjs'

const B = (...ids) => ids.map((id, k) => ({ code: `N${k + 1}`, id }))
const BATCH = B('n1', 'n2', 'n3', 'n4')
const run = (state, ops, extra = {}) => applyDelta(state, { ops }, { batch: BATCH, at: 'T', ...extra })
const reasons = (r) => r.rejected.map((x) => x.reason)
const claim = (s, id) => findItem(s, id)?.item

/** 以一組操作建立起點狀態(並落帳,使 consumed 涵蓋出處;造法取共用件 seedCore,test/tools/extractKit) */
function seed() {
    return seedCore({
        concept: '均值回歸',
        ops: [
            { op: 'add', ref: 'a', kind: 'principle', text: '價格偏離均值後傾向回歸', sources: ['N1'] },
            { op: 'add', ref: 'b', kind: 'pitfall', text: '強趨勢下回歸失效', conditions: ['強趨勢'], sources: ['N2'] },
            { op: 'add', ref: 'c', kind: 'rule', text: '偏離兩個標準差以上才進場', sources: ['N3'] },
            { op: 'param_add', ref: 'p', name: '半衰期', value: '5–20 日', claim: '@a', sources: ['N1'] },
            { op: 'question_add', ref: 'q', text: '回歸速度是否隨市況而變', sources: [] },
        ],
        batch: BATCH,
        at: 'T'
    })
}

/** 共用狀態 richCoreState() 之狀態摘要(1.0.115 之輸出;整併所見之全部欄位、終審存疑一律顯示)——一般內容之摘要不隨壓行改變 */
const RICH_DIGEST = `【本質】本質文字（依〔C1〕）
【主張】共 3 條
〔C1〕[rule｜面向一] 主張一｜條件：條件一；條件二｜利：利一；利二｜弊：弊一；弊二｜時期：期間一｜銳評：銳評一｜證據中、出處 1 篇
〔C2〕[rule] 失撐主張｜證據中、出處 0 篇、出處已撤（待補出處）
〔C3〕[rule] 待判主張｜證據中、出處 1 篇、出處支持未能判定（隔離待判，勿引用）
【爭議】（各方以 side k 標示，k 即操作之 "side" 值，自 0 起）
〔D1〕爭議之問｜side 0：甲方立場〔理論〕｜side 1：乙方立場｜終審存疑（非對立）：存疑之註
【參數】
〔P1〕參數一＝值一（參數條件）｜時期：參數期間
【待解問題】
〔Q1〕待解之問
【相關概念】相關一、相關二
【待審（終審失敗或未得裁決而暫緩之不可逆操作——取代、撤回、合併、拆解；出處支持覆核未完成之操作；勿重複提出）】〔C1〕supersede→〔@x〕
【已取代／撤回】〔C4〕撤回（離題）、〔C5〕取代、〔D2〕撤回（非對立）、〔D3〕撤回（離題）、〔P2〕取代`
/** 同上狀態之索引行(1.0.115 之輸出;indexLen 為預設之 30) */
const RICH_INDEX = `【本質】本質文字（依〔C1〕）
【主張】共 3 條（其中 0 條附全文，其餘只列索引）
〔C1〕（索引）主張一…
〔C2〕（索引）失撐主張…
〔C3〕（索引）待判主張…
【爭議】（各方以 side k 標示，k 即操作之 "side" 值，自 0 起）
〔D1〕（索引）爭議之問…
【參數】
〔P1〕（索引）參數一＝值一…
【待解問題】
〔Q1〕（索引）待解之問…
【相關概念】相關一、相關二
【待審（終審失敗或未得裁決而暫緩之不可逆操作——取代、撤回、合併、拆解；出處支持覆核未完成之操作；勿重複提出）】〔C1〕supersede→〔@x〕
【已取代／撤回】〔C4〕撤回（離題）、〔C5〕取代、〔D2〕撤回（非對立）、〔D3〕撤回（離題）、〔P2〕取代`

describe('unit-core-state', function() {

    describe('applyDelta:新增與出處', function() {

        it('add:種類在許可清單、text 非空、出處以本批代號或 id 皆可;非本批出處被剝除;新項 id 由程式配發', () => {
            const r = run(emptyState(), [
                { op: 'add', kind: 'principle', text: '甲', sources: ['N1', 'n2', 'n9'] },
                { op: 'add', kind: 'nonsense', text: '乙', sources: ['N1'] },
                { op: 'add', kind: 'rule', text: '', sources: ['N1'] },
                { op: 'add', kind: 'rule', text: '丙', sources: ['n9'] },
            ])
            assert.deepEqual(r.applied.map((a) => a.id), ['C1'])
            assert.deepEqual(claim(r.state, 'C1').sources, ['n1', 'n2'], '出處只收本批(n9 被剝除)')
            assert.deepEqual(reasons(r), ['種類「nonsense」不在許可清單（principle、rule、pitfall、temporal）', '缺 text', '無本批出處'])
            assert.equal(r.state.version, 1)
            assert.equal(r.state.changelog.length, 1)
        })

        it('殘留之本批代號:理由類欄位(statusNote、沿革說明、待審之 reason)換成筆記連結(代號只在本批有效;非本批代號與夾在英數中者不動);內容欄位不換(ES17:由納入閘交修訂、定稿仍殘留即不採——2026-10-04 起移除內容欄之自動轉連結)', () => {
            const s = seed()
            const r = run(s, [
                { op: 'add', ref: 'x', kind: 'rule', text: '依 N4 之實驗，偏離大時先減碼', conditions: ['N4、N2 皆見'], sources: ['N4'] },
                { op: 'dispute_add', question: '回歸是否在強趨勢下成立', note: 'N2 與 N4 結論相反；N9 非本批；RN4 不動', sides: [{ position: '成立（N4）', claims: ['@x'], sources: ['N4'] }, { position: '不成立', claims: ['C2'] }] },
                { op: 'essence', text: '回歸多數時成立（N4），強趨勢下失效', claims: ['C1', '@x'], reason: '依 N4 補充' },
                { op: 'supersede', id: 'C3', by: '@x', reason: 'N4 之新證據', validPeriod: 'N4 以前之研究', sources: ['N4'] },
                { op: 'retract', id: 'C2', reason: '無出處支持', note: '經 N2 重讀後不成立' },
            ], { withhold: ['supersede'] })
            assert.equal(reasons(r).length, 0, reasons(r).join('；'))
            const c = r.state.claims.find((x) => x.text.startsWith('依'))
            assert.deepEqual([c.text, c.conditions], ['依 N4 之實驗，偏離大時先減碼', ['N4、N2 皆見']], '內容欄不換')
            const d = r.state.disputes[0]
            assert.deepEqual([d.note, d.sides[0].position, r.state.essence.text], ['N2 與 N4 結論相反；N9 非本批；RN4 不動', '成立（N4）', '回歸多數時成立（N4），強趨勢下失效'])
            const c2 = claim(r.state, 'C2')
            assert.equal(c2.statusNote, '經 [[n2]] 重讀後不成立', '理由類欄位換成連結')
            assert.match(c2.history[c2.history.length - 1].note, /經 \[\[n2\]\] 重讀後不成立/)
            assert.deepEqual([r.withheld[0].resolved.reason, r.withheld[0].resolved.validPeriod], ['[[n4]] 之新證據', 'N4 以前之研究'], '待審:理由換、內容欄不換')
            const after = commitBatch(r.state, coverageOf({ batch: BATCH, applied: r.applied, queued: r.withheld.filter((w) => w.resolved) }))
            assert.deepEqual(checkInvariants(s, after, { touched: r.touched }), [])
        })

        it('文字中之〔@ref〕(如本質文字寫「〔@a〕」):落盤前換成實際 id;ref 未定義 → 拒收(文字引用懸空);所指新項不成立(同差量稍後失敗、或已被終審剔除)→ 去掉標記、不連帶拒收(兩種不成立同一處置),不留短命識別碼', () => {
            const s = seed()
            const r = run(s, [
                { op: 'add', ref: 'x', kind: 'rule', text: '偏離大時先減碼（承〔@y〕）', sources: ['N4'] },
                { op: 'add', ref: 'y', kind: 'principle', text: '回歸在低波動期較明顯', sources: ['N3'] },
                { op: 'dispute_add', ref: 'd', question: '回歸何時成立', note: '〔@x〕與〔C2〕結論相反', sides: [{ position: '成立', claims: ['@x'] }, { position: '不成立', claims: ['C2'], sources: ['N2'] }] },
                { op: 'essence', text: '回歸多數時成立〔@y〕，強趨勢下失效〔C2〕', claims: ['@y', 'C2'], reason: 'r' },
                { op: 'add', kind: 'rule', text: '未定義之引用〔@nope〕', sources: ['N1'] },
                { op: 'add', ref: 'z', kind: 'rule', text: '承〔@w〕之說', sources: ['N1'] },
                { op: 'add', ref: 'w', kind: 'bogus', text: 'w', sources: ['N1'] },
            ])
            assert.deepEqual(r.rejected.map((x) => [x.index, x.reason]).sort((a, b) => a[0] - b[0]), [[4, '文字引用懸空：〔@nope〕（ref 未定義）'], [6, '種類「bogus」不在許可清單（principle、rule、pitfall、temporal）']])
            const x = r.state.claims.find((c) => c.text.startsWith('偏離大時'))
            const y = r.state.claims.find((c) => c.text.startsWith('回歸在'))
            assert.equal(x.text, `偏離大時先減碼（承〔${y.id}〕）`, '先引用、後定義(同相)亦換成實際 id')
            assert.equal(r.state.disputes[0].note, `〔${x.id}〕與〔C2〕結論相反`)
            assert.equal(r.state.essence.text, `回歸多數時成立〔${y.id}〕，強趨勢下失效〔C2〕`)
            assert.equal(r.state.claims.find((c) => c.text.startsWith('承')).text, '承之說', '所指新項稍後失敗 → 去掉標記')
            assert.ok(!JSON.stringify(r.state).includes('〔@'), '狀態內不留〔@ref〕')
            // 被終審剔除之新項:文字中之提及不是結構引用 → 去掉標記、本操作照套(與「同差量稍後失敗」同一結果,內容不連帶遺失)
            const v = applyVerdicts({ ops: [{ op: 'add', ref: 'a', kind: 'rule', text: '甲', sources: ['N1'] }, { op: 'add', kind: 'rule', text: '承〔@a〕之說', sources: ['N2'] }] }, [{ i: 0, action: 'drop', reason: '離題' }, { i: 1, action: 'keep' }])
            assert.deepEqual(v.conflicts, [], '文字提及不列依賴衝突(不連帶拒收)')
            const r2 = applyDelta(s, v.delta, { batch: BATCH, at: 'T', droppedRefs: v.droppedRefs })
            assert.deepEqual([reasons(r2), r2.state.claims.at(-1).text], [[], '承之說'])
            assert.deepEqual(checkInvariants(s, commitBatch(r.state, coverageOf({ batch: BATCH, applied: r.applied })), { touched: r.touched }), [])
        })

        it('操作之目標 id 可為同一差量新項之 @ref(如把本批新主張 contest 進既有爭議);所依新項被拒 → 拒收理由寫明根因', () => {
            let s = seed()
            s = run(s, [{ op: 'dispute_add', question: '回歸是否普遍成立', sides: [{ position: '是', claims: ['C1'] }, { position: '否', claims: ['C2'] }], sources: ['N1'] }]).state
            const r = run(s, [
                { op: 'add', ref: 'n', kind: 'principle', text: '回歸在低波動期較明顯', sources: ['N3'] },
                { op: 'contest', id: '@n', dispute: 'D1', side: 0, reason: '新證據支持成立方', sources: ['N3'] },
                { op: 'add', ref: 'bad', kind: 'nonsense', text: 'x', sources: ['N4'] },
                { op: 'contest', id: '@bad', dispute: 'D1', side: 1, reason: 'y', sources: ['N4'] },
                { op: 'confirm', id: '@nope', sources: ['N4'] },
            ])
            assert.deepEqual(reasons(r), ['種類「nonsense」不在許可清單（principle、rule、pitfall、temporal）', '所引 @bad 已被拒收（種類「nonsense」不在許可清單（principle、rule、pitfall、temporal））', 'ref「@nope」未定義'])
            assert.ok(findItem(r.state, 'D1').item.sides[0].claims.includes('C4'))
            assert.equal(claim(r.state, 'C4').status, 'contested')
        })

        it('add 與既有非終態主張全文相同(忽略空白標點) → 改記為確認,不另立重複項', () => {
            const s = seed()
            const r = run(s, [{ op: 'add', kind: 'principle', text: '價格偏離均值後，傾向回歸。', sources: ['N4'] }])
            assert.equal(r.state.claims.length, 3)
            assert.equal(r.applied[0].asConfirm, true)
            assert.deepEqual(claim(r.state, 'C1').sources, ['n1', 'n4'])
        })

        it('長度:逾上限 2 倍拒收(不截斷改寫)、逾上限計入 overLimit;文字欄之〔id〕須可解析', () => {
            const r = run(emptyState(), [
                { op: 'add', kind: 'rule', text: 'x'.repeat(181), sources: ['N1'] },
                { op: 'add', kind: 'rule', text: 'y'.repeat(120), sources: ['N1'] },
                { op: 'add', kind: 'rule', text: '見〔C41〕', sources: ['N1'] },
                { op: 'add', kind: 'rule', text: '2024 年 Q1 營收下滑(自由文字之 Q1 不檢查)', sources: ['N2'] },
            ], { limits: { text: 90 } })
            assert.deepEqual(reasons(r), ['text 過長（181 字，上限 90）', '文字引用懸空：〔C41〕'])
            assert.equal(r.overLimit, 1)
            assert.equal(r.lengthChecked, 2, '受檢欄數＝放行者之非空受限欄(超長率之分母;安裝方 §3 #5 ≤10%)')
            assert.equal(r.state.claims.length, 2)
        })

        it('本質為硬上限(逾即拒,不計入 overLimit;安裝方 §3 #5「本質 ≤220 字」屬程式判定);整併改寫主張文字亦計入超長與受檢', () => {
            const s = seed()
            const ok = run(s, [{ op: 'essence', text: '本'.repeat(220), claims: ['C1'], reason: 'r' }])
            assert.deepEqual([reasons(ok), ok.state.essence.text.length, ok.overLimit], [[], 220, 0])
            const bad = run(s, [{ op: 'essence', text: '本'.repeat(221), claims: ['C1'], reason: 'r' }])
            assert.deepEqual(reasons(bad), ['essence 過長（221 字，上限 220）'])
            assert.equal(bad.state.essence.text, '', '本質未被改寫')
            // 合併稿須保有 into 與被併項之過半內容(coreState 檔頭⑪);此處另以補述把長度推過上限 90 以測超長計數
            const long = `價格偏離均值後傾向回歸；偏離兩個標準差以上才進場${'（補述）'.repeat(18)}`
            assert.ok(long.length > 90 && long.length <= 180)
            const m = applyDelta(s, { ops: [{ op: 'merge', into: 'C1', from: ['C3'], reason: '同一主張', text: long }] }, { mode: 'consolidate', at: 'T' })
            assert.deepEqual([reasons(m), m.overLimit, m.lengthChecked], [[], 1, 1])
        })
    })

    describe('applyDelta:確認、修訂、取代、撤回', function() {

        it('confirm:主張／參數累積出處;爭議可指明一方;全部已存在者記 noop;終態目標拒收', () => {
            const s = seed()
            const r = run(s, [
                { op: 'confirm', id: 'C1', sources: ['N4', 'N1'] },
                { op: 'confirm', id: 'P1', sources: ['N2'] },
                { op: 'confirm', id: 'C2', sources: ['N2'] },
                { op: 'confirm', id: 'C9', sources: ['N1'] },
            ])
            assert.deepEqual(claim(r.state, 'C1').sources, ['n1', 'n4'])
            assert.deepEqual(findItem(r.state, 'P1').item.sources, ['n1', 'n2'])
            assert.equal(r.applied.find((a) => a.id === 'C2').noop, true)
            assert.deepEqual(reasons(r), ['目標 C9 不存在'])
        })

        it('revise:只改許可欄位、前像入 history、id／sources／status 不可改;增量須本批出處,整併不需', () => {
            const s = seed()
            const r = run(s, [{ op: 'revise', id: 'C1', fields: { text: '價格偏離長期均值後傾向回歸', id: 'HACK', status: 'retracted', sources: [] }, reason: '精確化', sources: ['N4'] }])
            const c = claim(r.state, 'C1')
            assert.equal(c.text, '價格偏離長期均值後傾向回歸')
            assert.equal(c.id, 'C1')
            assert.equal(c.status, 'active')
            assert.deepEqual(c.sources, ['n1', 'n4'])
            assert.deepEqual(c.history.at(-1).before, { text: '價格偏離均值後傾向回歸' })
            const r2 = run(s, [{ op: 'revise', id: 'C1', fields: { text: 'x' }, reason: 'r', sources: [] }])
            assert.deepEqual(reasons(r2), ['無本批出處'])
            const r3 = applyDelta(s, { ops: [{ op: 'revise', id: 'C1', fields: { text: '合併後文字' }, reason: '整併' }] }, { mode: 'consolidate', at: 'T' })
            assert.equal(claim(r3.state, 'C1').text, '合併後文字')
            const r4 = run(s, [{ op: 'revise', id: 'C1', fields: { text: '' }, reason: 'r', sources: ['N1'] }, { op: 'revise', id: 'C2', fields: { kind: 'bogus' }, reason: 'r', sources: ['N1'] }])
            assert.deepEqual(reasons(r4), ['必要欄位不可改為空', '種類「bogus」不在許可清單'])
        })

        it('revise 只驗被改之欄位(⑩):未改之欄位即使逾本次上限 2 倍亦不重驗;被改之欄位照驗長度與文字引用', () => {
            const r0 = run(emptyState(), [{ op: 'add', kind: 'rule', text: '甲規則', conditions: ['條'.repeat(100)], sources: ['N1'] }])
            assert.deepEqual([reasons(r0), r0.overLimit], [[], 1], 'conditions 100 字:逾上限 60、未逾 2 倍 → 放行並計數')
            const s = commitBatch(r0.state, coverageOf({ batch: BATCH, applied: r0.applied }))
            const strict = { limits: { conditions: 40 } }
            const ok = run(s, [{ op: 'revise', id: 'C1', fields: { text: '甲規則（修）' }, reason: 'r', sources: ['N2'] }], strict)
            assert.deepEqual([reasons(ok), claim(ok.state, 'C1').text], [[], '甲規則（修）'], '未改之 conditions(100 字＞40×2)不重驗')
            assert.deepEqual(reasons(run(s, [{ op: 'revise', id: 'C1', fields: { conditions: ['條'.repeat(100)] }, reason: 'r', sources: ['N2'] }], strict)), ['conditions 過長（100 字，上限 40）'])
            assert.deepEqual(reasons(run(s, [{ op: 'revise', id: 'C1', fields: { text: '見〔C9〕' }, reason: 'r', sources: ['N2'] }])), ['文字引用懸空：〔C9〕'])
        })

        it('supersede:須理由與成立期間(可為「不詳」或相對期間);by 須存在且非自身;主張與參數皆可;終態不可再操作', () => {
            const s = seed()
            const r = run(s, [
                { op: 'supersede', id: 'C2', reason: '新研究顯示弱回歸', validPeriod: '較早之研究', by: 'C1', sources: ['N4'] },
                { op: 'supersede', id: 'C3', reason: 'r', sources: ['N4'] },
                { op: 'supersede', id: 'P1', reason: '新樣本', validPeriod: '不詳', sources: ['N4'] },
            ])
            assert.equal(claim(r.state, 'C2').status, 'superseded')
            assert.equal(claim(r.state, 'C2').supersededBy, 'C1')
            assert.equal(findItem(r.state, 'P1').item.status, 'superseded')
            assert.match(reasons(r)[0], /缺 validPeriod/)
            const r2 = run(r.state, [{ op: 'confirm', id: 'C2', sources: ['N1'] }, { op: 'supersede', id: 'C3', reason: 'r', validPeriod: 'x', by: 'C3', sources: ['N1'] }])
            assert.deepEqual(reasons(r2), ['目標 C2 已取代', '取代者不可為自身'])
        })

        it('引用不成立之拒收理由寫根因(如本質引爭議之 @ref 寫明「為爭議，須為主張」):ref 未定義、不存在、種類不符、終態各自寫明,不以「不存在或為終態」概括', () => {
            const s = run(seed(), [{ op: 'retract', id: 'C3', reason: '離題' }]).state
            const r = run(s, [
                { op: 'dispute_add', ref: 'd', question: 'q', sides: [{ position: '甲', claims: ['C1'], sources: ['N4'] }, { position: '乙', claims: ['C2'] }] },
                { op: 'essence', text: '本質', claims: ['C1', '@d'], reason: 'r' },
                { op: 'dispute_add', question: 'q2', sides: [{ position: '甲', claims: ['@nope'], sources: ['N4'] }, { position: '乙', claims: ['C2'] }] },
                { op: 'dispute_add', question: 'q3', sides: [{ position: '甲', claims: ['C3'], sources: ['N4'] }, { position: '乙', claims: ['C2'] }] },
                { op: 'dispute_add', question: 'q4', sides: [{ position: '甲', claims: ['C9'], sources: ['N4'] }, { position: '乙', claims: ['C2'] }] },
                { op: 'supersede', id: 'C2', by: 'P1', reason: 'r', validPeriod: '不詳', sources: ['N4'] },
                { op: 'revise', id: 'Q1', reason: 'r', fields: { text: 'x' }, sources: ['N4'] },
            ])
            assert.deepEqual(r.rejected.map((x) => [x.index, x.reason]).sort((a, b) => a[0] - b[0]), [
                [1, '@d＝D1 為爭議，須為主張'],
                [2, 'ref「@nope」未定義'],
                [3, 'C3 已撤回'],
                [4, '引用之項目 C9 不存在'],
                [5, '取代者 P1 為參數，須為主張'],
                [6, '目標 Q1 為問題，須為主張或參數'],
            ])
            const merge = (into, from) => reasons(applyDelta(s, { ops: [{ op: 'merge', into, from, reason: 'r' }] }, { mode: 'consolidate', at: 'T' }))
            assert.deepEqual([merge('C3', ['C1']), merge('C1', ['P1']), merge('D1x', ['C1'])], [['into C3 已撤回'], ['from P1 為參數，須為主張'], ['into 引用之項目 D1x 不存在']])
            // 目標欄與引用欄同一規則:種類不符寫明種類,不報成「不存在」
            const one = (op) => reasons(run(s, [op]))
            assert.deepEqual([
                one({ op: 'confirm', id: 'Q1', sources: ['N4'] }),
                one({ op: 'supersede', id: 'Q1', reason: 'r', validPeriod: '不詳', sources: ['N4'] }),
                one({ op: 'contest', id: 'P1', dispute: 'D9', side: 0, reason: 'r', sources: ['N4'] }),
                one({ op: 'contest', id: 'C1', dispute: 'C2', side: 0, reason: 'r', sources: ['N4'] }),
                one({ op: 'dispute_update', id: 'C1', note: 'n', sources: ['N4'] }),
                one({ op: 'dispute_dissolve', id: 'P1', reason: 'r' }),
                one({ op: 'question_resolve', id: 'C2', resolution: 'x', sources: ['N4'] }),
                one({ op: 'param_add', name: 'k', value: '1', claim: 'Q1', sources: ['N4'] }),
                one({ op: 'retract', id: '@zz', reason: '離題' }),
                one({ op: 'confirm', id: 'C9', sources: ['N4'] }),
            ], [
                ['目標 Q1 為問題，須為主張或參數或爭議'],
                ['目標 Q1 為問題，須為主張或參數'],
                ['目標 P1 為參數，須為主張'],
                ['所連爭議 C2 為主張，須為爭議'],
                ['目標 C1 為主張，須為爭議'],
                ['目標 P1 為參數，須為爭議'],
                ['目標 C2 為主張，須為問題'],
                ['所依主張 Q1 為問題，須為主張'],
                ['ref「@zz」未定義'],
                ['目標 C9 不存在'],
            ])
        })

        it('retract:理由須為列舉值、為終態(保留於狀態)、不需出處;撤回爭議後其所引主張回到 active', () => {
            const s = seed()
            const r = run(s, [
                { op: 'dispute_add', ref: 'd', question: '回歸是否穩定', sides: [{ position: '甲', claims: ['C1'] }, { position: '乙', claims: ['C2'] }], sources: ['N4'] },
            ])
            assert.equal(claim(r.state, 'C1').status, 'contested', 'contested 為衍生狀態:被未解決之爭議某方引用')
            const r2 = run(r.state, [{ op: 'retract', id: 'D1', reason: '離題' }, { op: 'retract', id: 'C3', reason: '看不順眼' }])
            assert.equal(findItem(r2.state, 'D1').item.status, 'retracted')
            assert.equal(claim(r2.state, 'C1').status, 'active')
            assert.deepEqual(reasons(r2), [`撤回理由須為：${RETRACT_REASONS.join('、')}`])
            assert.equal(r2.state.disputes.length, 1, '撤回不刪除')
        })

        it('本質所引主張之處置(⑭,審查 X1):supersede → 自本質移除並標 stale(不改指 by);retract「重複」→ 改指存活之 into;retract 其他 → 移除並標 stale;merge／split 照改指;不變式皆成立;重寫 essence 即解除 stale', () => {
            const base = () => {
                const r = run(seed(), [{ op: 'essence', text: '均值回歸之本質', claims: ['C1', 'C2'], reason: '首版' }])
                assert.deepEqual(r.rejected, [])
                return commitBatch(r.state, coverageOf({ batch: BATCH, applied: r.applied }))
            }
            // supersede by @x:本質移除 C1、標 stale、不改指新主張
            const s1 = base()
            const r1 = run(s1, [
                { op: 'add', ref: 'x', kind: 'principle', text: '新證據顯示回歸只在低波動期成立', sources: ['N4'] },
                { op: 'supersede', id: 'C1', by: '@x', reason: '新證據', validPeriod: '較早之研究', sources: ['N4'] },
            ])
            assert.deepEqual(reasons(r1), [])
            assert.deepEqual(r1.state.essence.claims, ['C2'], '被取代者自本質移除、不改指 by')
            assert.deepEqual([r1.state.essence.stale?.from, r1.state.essence.stale?.version], ['C1', s1.version + 1])
            assert.deepEqual(checkInvariants(s1, commitBatch(r1.state, coverageOf({ batch: BATCH, applied: r1.applied })), { touched: r1.touched }), [])
            assert.match(stateDigest(r1.state), /本質待重寫/, '摘要明示待重寫')
            // retract 重複 into C2:改指 C2(已引者去重);不標 stale
            const s2 = base()
            const r2 = run(s2, [{ op: 'retract', id: 'C1', reason: '重複', into: 'C2' }])
            assert.deepEqual(reasons(r2), [])
            assert.deepEqual(r2.state.essence.claims, ['C2'])
            assert.equal(r2.state.essence.stale, null)
            assert.deepEqual(checkInvariants(s2, commitBatch(r2.state, coverageOf({ batch: BATCH, applied: r2.applied })), { touched: r2.touched }), [])
            // retract 離題:移除並標 stale;本質可引空集合(不變式不要求非空)
            const s3 = base()
            const r3 = run(s3, [{ op: 'retract', id: 'C1', reason: '離題' }, { op: 'retract', id: 'C2', reason: '離題' }])
            assert.deepEqual(reasons(r3), [])
            assert.deepEqual(r3.state.essence.claims, [])
            assert.equal(r3.state.essence.stale?.from, 'C2')
            assert.deepEqual(checkInvariants(s3, commitBatch(r3.state, coverageOf({ batch: BATCH, applied: r3.applied })), { touched: r3.touched }), [])
            // 重寫 essence → stale 解除
            const r4 = run(r1.state, [{ op: 'essence', text: '重寫後之本質', claims: ['C2', 'C4'], reason: '重寫' }])
            assert.deepEqual(reasons(r4), [])
            assert.equal(r4.state.essence.stale, null)
            // 對照:supersede 之 by 為終態亦不會改指(一律移除),不變式仍成立
            const s5 = base()
            const r5 = run(s5, [{ op: 'supersede', id: 'C1', reason: 'x', validPeriod: '不詳', sources: ['N4'] }])
            assert.deepEqual(reasons(r5), [])
            assert.deepEqual(checkInvariants(s5, commitBatch(r5.state, coverageOf({ batch: BATCH, applied: r5.applied })), { touched: r5.touched }), [])
        })
    })

    describe('applyDelta:爭議、參數、問題、本質、相關概念', function() {

        it('dispute_add:至少兩方、每方有立場且有本批出處或所引主張;各方出處只有同一篇 → 拒收(同篇正反不成爭議)', () => {
            const s = seed()
            const r = run(s, [
                { op: 'dispute_add', question: 'q1', sides: [{ position: '甲', sources: ['N4'] }] },
                { op: 'dispute_add', question: 'q2', sides: [{ position: '甲', sources: ['N4'] }, { position: '乙', sources: ['N4'] }] },
                { op: 'dispute_add', question: 'q3', sides: [{ position: '甲', sources: ['N4'] }, { position: '', sources: ['N3'] }] },
                { op: 'dispute_add', question: 'q4', sides: [{ position: '甲', sources: ['N4'] }, { position: '乙', claims: ['C3'] }] },
            ])
            assert.deepEqual(reasons(r), ['少於兩方', 'side 0 與 side 1 之出處只有同一篇（同篇正反不成爭議；引述他人研究之一方請標 basis「轉述」）', '有一方缺立場'])
            const d = r.state.disputes[0]
            assert.deepEqual(d.sides[1].claims, ['C3'])
            assert.equal(claim(r.state, 'C3').status, 'contested')
        })

        it('同篇規則之例外(⑬):筆記所引述之他人研究與本篇結論相反——該方 basis 含「轉述」即成立爭議(basis 留在該方);ctx.reportedBasis 可換關鍵詞', () => {
            const s = seed()
            const same = [{ position: '本篇結論：回歸成立', sources: ['N4'] }, { position: '所引他人研究：回歸不成立', sources: ['N4'] }]
            assert.match(reasons(run(s, [{ op: 'dispute_add', question: 'q', sides: same }]))[0], /^side 0 與 side 1 之出處只有同一篇/)
            const r = run(s, [{ op: 'dispute_add', question: 'q', sides: [same[0], { ...same[1], basis: '轉述（引自他人研究）' }] }])
            assert.deepEqual(reasons(r), [])
            assert.deepEqual(r.state.disputes[0].sides.map((sd) => [sd.sources, sd.basis]), [[['n4'], undefined], [['n4'], '轉述（引自他人研究）']])
            assert.deepEqual(reasons(run(s, [{ op: 'dispute_add', question: 'q', sides: [same[0], { ...same[1], basis: '引述' }] }], { reportedBasis: ['引述'] })), [])
            assert.match(reasons(run(s, [{ op: 'dispute_add', question: 'q', sides: [same[0], { ...same[1], basis: '轉述' }] }], { reportedBasis: ['引述'] }))[0], /^side 0 與 side 1 之出處只有同一篇/, '換關鍵詞後「轉述」不再豁免')
        })

        it('同篇規則對稱(檢定標準 ES1;B4):補方、三方、併爭議皆不得新增「兩方皆只有同一篇」之對(轉述只豁免其所在之對);既有之對不擋;各 ≥2 篇而集合相同者不在此列;contest 只使篇集變大', () => {
            const s = seed()
            const base = run(s, [{ op: 'dispute_add', ref: 'd', question: '回歸速度', sides: [{ position: '快', sources: ['N1'] }, { position: '慢', sources: ['N2'] }] }])
            assert.deepEqual(reasons(base), [])
            const s1 = base.state
            // 補方(sides_add)與既有 side 0 同為 n1 之單篇 → 拒收;補方為轉述 → 成立
            assert.deepEqual(reasons(run(s1, [{ op: 'dispute_update', id: 'D1', note: '補一方', sides_add: [{ position: '視市況', sources: ['N1'] }] }])), ['side 0 與 side 2 之出處只有同一篇（同篇正反不成爭議；引述他人研究之一方請標 basis「轉述」）'])
            assert.deepEqual(reasons(run(s1, [{ op: 'dispute_update', id: 'D1', note: '補一方', sides_add: [{ position: '視市況', sources: ['N1'], basis: '轉述' }] }])), [])
            assert.deepEqual(reasons(run(s1, [{ op: 'dispute_update', id: 'D1', note: '補一方', sides_add: [{ position: '視市況', sources: ['N3'] }] }])), [])
            // 三方皆 n4、一方轉述:另兩方仍為同一研究之正反(舊判準「任一方轉述即整體豁免」放過此例)
            const three = [{ position: '甲', sources: ['N4'] }, { position: '乙', sources: ['N4'], basis: '轉述' }, { position: '丙', sources: ['N4'] }]
            assert.match(reasons(run(s, [{ op: 'dispute_add', question: 'q', sides: three }]))[0], /^side 0 與 side 2 之出處只有同一篇/)
            // 篇集經所引主張而來:C1(n1)與 n1 之方 → 同篇
            assert.match(reasons(run(s, [{ op: 'dispute_add', question: 'q', sides: [{ position: '甲', claims: ['C1'] }, { position: '乙', sources: ['N1'] }] }]))[0], /^side 0 與 side 1/)
            // 兩方篇集相同而各 2 篇(辯論型報導)→ 不在此列
            assert.deepEqual(reasons(run(s, [{ op: 'dispute_add', question: 'q', sides: [{ position: '甲', sources: ['N1', 'N2'] }, { position: '乙', sources: ['N1', 'N2'] }] }])), [])
            // 併爭議:併後新增同篇成對 → 拒收;不新增者照併
            const two = run(s1, [{ op: 'dispute_add', ref: 'e', question: '回歸速度（他篇）', sides: [{ position: '很快', sources: ['N1'], basis: '轉述' }, { position: '不一定', sources: ['N3'] }] }, { op: 'dispute_add', ref: 'f', question: '回歸速度（第三）', sides: [{ position: '很慢', sources: ['N2'], basis: '轉述' }, { position: '看標的', sources: ['N1'] }] }]).state
            assert.match(reasons(run(two, [{ op: 'merge', into: 'D1', from: ['D3'], reason: '同一問題' }], { mode: 'consolidate' }))[0], /^併後side 0 與 side 3 之出處只有同一篇/)
            assert.deepEqual(reasons(run(two, [{ op: 'merge', into: 'D1', from: ['D2'], reason: '同一問題' }], { mode: 'consolidate' })), [])
            // contest 把同篇主張列入一方:該方篇集變大(n2 → n1、n2),不新增同篇成對
            assert.deepEqual(reasons(run(s1, [{ op: 'contest', id: 'C1', dispute: 'D1', side: 1, reason: '另見', sources: ['N1'] }])), [])
        })

        it('contest 須連爭議並指明一方;dispute_update 可解決爭議(所引主張回 active)、可加一方', () => {
            const s = seed()
            const r = run(s, [
                { op: 'dispute_add', ref: 'd', question: '回歸速度', sides: [{ position: '快', sources: ['N1'] }, { position: '慢', sources: ['N2'] }] },
                { op: 'contest', id: 'C1', dispute: '@d', side: 0, reason: '速度依市況', sources: ['N1'] },
                { op: 'contest', id: 'C2', reason: '沒連爭議', sources: ['N2'] },
                { op: 'contest', id: 'C3', dispute: '@d', side: 5, reason: 'x', sources: ['N2'] },
            ])
            assert.deepEqual(reasons(r), ['contest 須連既有或同一差量新建之爭議', '爭議 D1 無 side 5（contest 須指明 side；現有 side 0～1）'])
            assert.equal(claim(r.state, 'C1').status, 'contested')
            const r2 = run(r.state, [{ op: 'dispute_update', id: 'D1', note: '新證據支持依市況而定', status: 'resolved', sides_add: [{ position: '依市況', sources: ['N3'] }], sources: ['N3'] }])
            const d = findItem(r2.state, 'D1').item
            assert.equal(d.status, 'resolved')
            assert.equal(d.sides.length, 3)
            assert.equal(claim(r2.state, 'C1').status, 'active', '爭議解決後不再 contested')
        })

        it('ref:先引用後定義可解析;被拒之新項其依賴操作連鎖拒收(理由寫明所依之 @ref 與其拒收理由);ref 重複皆拒', () => {
            const r = run(emptyState(), [
                { op: 'dispute_add', question: 'q', sides: [{ position: '甲', claims: ['@a'] }, { position: '乙', claims: ['@x'] }] },
                { op: 'add', ref: 'a', kind: 'rule', text: '甲', sources: ['N1'] },
                { op: 'add', ref: 'x', kind: 'rule', text: '', sources: ['N2'] },
                { op: 'param_add', name: 'k', value: '1', claim: '@x', sources: ['N2'] },
                { op: 'add', ref: 'y', kind: 'rule', text: '丙', sources: ['N3'] },
                { op: 'add', ref: 'y', kind: 'rule', text: '丁', sources: ['N3'] },
            ])
            assert.deepEqual(r.rejected.map((x) => [x.index, x.reason]).sort((a, b) => a[0] - b[0]), [
                [0, '所引 @x 已被拒收（缺 text）'], [2, '缺 text'], [3, '所引 @x 已被拒收（缺 text）'], [4, 'ref「y」重複'], [5, 'ref「y」重複'],
            ])
            assert.deepEqual(r.applied.map((a) => a.id), ['C1'])
        })

        it('param_add／question_add／question_resolve;essence 須引主張、同一差量只一個、改寫入沿革、出處＝所引主張之聯集', () => {
            const s = seed()
            const r = run(s, [
                { op: 'essence', text: '偏離均值之價格傾向回歸，但速度依市況', claims: ['C1', 'C2'], reason: '首版' },
                { op: 'essence', text: '第二個', claims: ['C1'], reason: 'x' },
                { op: 'question_resolve', id: 'Q1', resolution: '依市況而變', sources: ['N4'] },
                { op: 'param_add', name: '', value: '1', sources: ['N1'] },
            ])
            assert.deepEqual(reasons(r), ['同一差量只能有一個 essence', '缺 name 或 value'])
            assert.deepEqual(r.state.essence.sources, ['n1', 'n2'])
            assert.equal(findItem(r.state, 'Q1').item.status, 'resolved')
            const r2 = run(r.state, [{ op: 'essence', text: '新本質', claims: ['C1'], reason: '新證據' }, { op: 'confirm', id: 'C1', sources: ['N4'] }])
            assert.equal(r2.state.essenceHistory.at(-1).text, '偏離均值之價格傾向回歸，但速度依市況')
            assert.deepEqual(r2.state.essence.sources, ['n1', 'n4'], '同一差量之確認亦反映於本質出處')
            const r3 = run(s, [{ op: 'essence', text: '無依據', claims: [], reason: 'x' }])
            assert.deepEqual(reasons(r3), ['essence 須引至少一條主張（claims）'])
            // reason 只在改寫時入沿革:首次歸納缺 reason 照收(2026-10-04 收尾 B2:整合員漏 reason 致新核心無本質);改寫缺 reason 仍拒;缺 text 一律拒
            const r4 = run(s, [{ op: 'essence', text: '首次歸納不附理由', claims: ['C1'] }])
            assert.deepEqual([reasons(r4), r4.state.essence.text], [[], '首次歸納不附理由'])
            assert.deepEqual(reasons(run(r4.state, [{ op: 'essence', text: '改寫但不附理由', claims: ['C1'] }])), ['缺 reason（改寫本質須說明理由）'])
            assert.deepEqual(reasons(run(s, [{ op: 'essence', text: '', claims: ['C1'], reason: 'x' }])), ['缺 text'])
        })

        it('related_add 正規化去重、去自身;related_prune 限整併', () => {
            const s = seed()
            const r = run(s, [{ op: 'related_add', concepts: ['動量', '動量 ', '均值回歸', '配對交易'] }], { self: '均值回歸' })
            assert.deepEqual(r.state.related, ['動量', '配對交易'])
            assert.match(reasons(run(r.state, [{ op: 'related_prune', concepts: ['動量'] }]))[0], /增量模式不可用「related_prune」/)
            const r2 = applyDelta(r.state, { ops: [{ op: 'related_prune', concepts: ['動量'] }] }, { mode: 'consolidate', at: 'T' })
            assert.deepEqual(r2.state.related, ['配對交易'])
        })
    })

    describe('拆解硬配之爭議(dispute_dissolve;爭議可立亦可拆)', function() {

        /** 起點:爭議 D1 一方引主張 C3、一方只有立場文字(出處 n4) */
        const withDispute = () => commitBatch(run(seed(), [{ op: 'dispute_add', question: '回歸何時成立', sides: [{ position: '偏離大時成立', claims: ['C3'] }, { position: '低流動性時才成立', conditions: ['小型股'], sources: ['N4'] }] }]).state, { used: ['n4'] })

        it('拆解:爭議轉終態(理由「非對立」)、只有立場之方轉為主張(出處與條件沿用、種類取 kinds[k])、引主張之方回 active;不變式成立', () => {
            const s = withDispute()
            assert.equal(claim(s, 'C3').status, 'contested')
            const r = run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: '兩方回答的是不同條件下之成立與否', kinds: [null, 'principle'] }])
            assert.deepEqual(reasons(r), [])
            const d = findItem(r.state, 'D1').item
            assert.deepEqual([d.status, d.retractReason, d.statusNote], ['retracted', '非對立', '兩方回答的是不同條件下之成立與否'])
            const c = claim(r.state, 'C4')
            assert.deepEqual([c.kind, c.text, c.conditions, c.sources, c.origin], ['principle', '低流動性時才成立', ['小型股'], ['n4'], 'dispute'], '內容與出處全留')
            assert.deepEqual(d.sides.map((sd) => sd.claims), [['C3'], ['C4']], '各方可追溯至主張')
            assert.equal(claim(r.state, 'C3').status, 'active', '對立標籤拿掉')
            assert.deepEqual(checkInvariants(s, r.state, { touched: r.touched }), [])
            // kinds 依方序;轉為主張之方之種類須在清單(自訂種類亦然)——缺或不在清單即整條拒收(與 ES14 之組裝同一判定),爭議不動
            assert.equal(claim(run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: ['rule', 'pitfall'] }]).state, 'C4').kind, 'pitfall')
            for (const kinds of [['x', 'nope'], undefined, [null]]) {
                const bad = run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', ...(kinds ? { kinds } : {}) }])
                assert.deepEqual([reasons(bad).length, findItem(bad.state, 'D1').item.status], [1, 'open'], JSON.stringify(kinds))
                assert.match(reasons(bad)[0], /^side 1 之種類「.+」不在主張種類（principle、rule、pitfall、temporal）$/)
            }
            assert.equal(claim(run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: [null, '規則'] }], { claimKinds: ['觀察', '規則'] }).state, 'C4').kind, '規則', '自訂種類')
            assert.deepEqual(reasons(run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: [null, 'rule'] }], { claimKinds: ['觀察', '規則'] })), ['side 1 之種類「rule」不在主張種類（觀察、規則）'])
            assert.equal(findItem(run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: [null, 'principle'] }]).state, 'C4').item.history[0].note, '拆自 D1 side 1', '沿革以 side k 標示')
            // 錯種類之拆解被拒,同一差量之他操作照套
            const mix = run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: [null, 'x'] }, { op: 'add', kind: 'rule', text: '他操作照套之新主張', sources: ['N1'] }])
            assert.deepEqual([mix.applied.map((a) => a.op), reasons(mix).length], [['add'], 1])
        })

        it('拆解不遺失「方層出處」(confirm side 所加、不在所引主張出處內者):只引一條有效主張 → 併入該主張;引多條 → 以該方立場另立一條主張', () => {
            const s0 = withDispute()
            // side 0(引 C3)另有方層出處 n1
            const s = commitBatch(run(s0, [{ op: 'confirm', id: 'D1', side: 0, sources: ['N1'] }]).state, { used: ['n1'] })
            assert.deepEqual(findItem(s, 'D1').item.sides[0].sources, ['n1'])
            const r = run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: '兩方回答不同問題', kinds: [null, 'principle'] }])
            assert.deepEqual(reasons(r), [])
            assert.deepEqual(claim(r.state, 'C3').sources, ['n3', 'n1'], '併入唯一所引之主張')
            assert.match(claim(r.state, 'C3').history.at(-1).note, /併入 D1 side 0 之方層出處/)
            assert.deepEqual(checkInvariants(s, r.state, { touched: r.touched }), [])
            // 引兩條主張之方有方層出處 → 另立主張承接
            const t0 = commitBatch(run(seed(), [{ op: 'dispute_add', question: 'q', sides: [{ position: '甲方立場', claims: ['C1', 'C3'], sources: ['N4'] }, { position: '乙方', claims: ['C2'] }] }]).state, { used: ['n4'] })
            const r2 = run(t0, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: ['rule'] }])
            const extra = r2.state.claims.find((c) => c.origin === 'dispute')
            assert.deepEqual([extra.text, extra.kind, extra.sources], ['甲方立場', 'rule', ['n4']])
            assert.deepEqual(findItem(r2.state, 'D1').item.sides[0].claims, ['C1', 'C3', extra.id])
            assert.deepEqual(checkInvariants(t0, r2.state, { touched: r2.touched }), [])
        })

        it('拆解之拒收:缺理由、目標非爭議、已撤回;為不可逆操作(終審失敗時暫緩);與確認同一爭議並存皆拒;整併模式可用', () => {
            const s = withDispute()
            assert.deepEqual(reasons(run(s, [{ op: 'dispute_dissolve', id: 'D1' }])), ['缺 reason（兩方為何不是對立）'])
            assert.deepEqual(reasons(run(s, [{ op: 'dispute_dissolve', id: 'C3', reason: 'r' }])), ['目標 C3 為主張，須為爭議'])
            assert.deepEqual(reasons(run(s, [{ op: 'dispute_dissolve', id: 'D7', reason: 'r' }])), ['目標爭議 D7 不存在'])
            const once = run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: [null, 'principle'] }]).state
            assert.deepEqual(reasons(run(once, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r', kinds: [null, 'principle'] }])), ['爭議 D1 已撤回'])
            const w = run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r' }], { withhold: ['dispute_dissolve'] })
            assert.deepEqual([w.withheld.length, findItem(w.state, 'D1').item.status], [1, 'open'], '暫緩:爭議不動')
            const both = run(s, [{ op: 'dispute_dissolve', id: 'D1', reason: 'r' }, { op: 'confirm', id: 'D1', sources: ['N1'] }])
            assert.equal(both.applied.length, 0, reasons(both).join('；'))
            const c = applyDelta(s, { ops: [{ op: 'dispute_dissolve', id: 'D1', reason: '整併時發現為硬配', kinds: [null, 'principle'] }] }, { mode: 'consolidate', at: 'T' })
            assert.deepEqual([reasons(c), findItem(c.state, 'D1').item.status], [[], 'retracted'])
        })

        it('終審存疑:爭議類操作之「非對立」「同篇」不剔除——doubt 照套並在爭議記存疑(不改狀態);drop＋非對立／同篇視同 doubt(byDrop 標示);doubt 不適用於非爭議類;拆解可以「對立成立」剔除', () => {
            // 爭議類之剔除只收「離題」(閘門另要求高嚴重度離題意見);同篇與非對立同為存疑(E13:結構上之同篇由 applyDelta 判定)
            assert.deepEqual(DISPUTE_DROP_REASONS, ['離題'], '爭議類只收形式理由')
            assert.deepEqual(DOUBT_REASONS, ['非對立', '同篇'])
            const ops = [
                { op: 'add', ref: 'a', kind: 'rule', text: '新主張', sources: ['N1'] },
                { op: 'dispute_add', question: 'q', sides: [{ position: '甲方', claims: ['@a'] }, { position: '乙方之立場', conditions: ['c'], sources: ['N2'] }] },
                { op: 'contest', id: 'C1', dispute: 'D9', side: 0, reason: 'r', sources: ['N3'] },
                { op: 'dispute_dissolve', id: 'D9', reason: 'r' },
            ]
            const v = applyVerdicts({ ops }, [
                { i: 1, action: 'doubt', reason: '非對立', note: '兩方回答不同問題' },
                { i: 2, action: 'drop', reason: '非對立' },
                { i: 3, action: 'drop', reason: '對立成立', note: '對立成立' },
            ])
            assert.deepEqual(v.doubted.map((x) => [x.index, x.reason, x.note, x.byDrop]), [[1, '非對立', '兩方回答不同問題', false], [2, '非對立', '', true]], 'byDrop:以 drop＋非對立表達者為 true')
            const vs = applyVerdicts({ ops }, [{ i: 1, action: 'drop', reason: '同篇', note: '兩方皆出自同一研究之利弊' }, { i: 2, action: 'doubt', reason: '同篇' }])
            assert.deepEqual(vs.doubted.map((x) => [x.index, x.reason, x.byDrop]), [[1, '同篇', true], [2, '同篇', false]], '同篇:drop 或 doubt 皆為存疑')
            assert.deepEqual(vs.dropped, [])
            assert.deepEqual(v.dropped.map((x) => [x.index, x.reason, x.note]), [[3, '對立成立', '對立成立']])
            assert.deepEqual(v.delta.ops.filter((o) => o._doubt).map((o) => o._i), [1, 2], '存疑者照保留')
            // 套用:爭議照立,存疑記在爭議上(沿革另記);所引主張 contested(存疑不改狀態)
            const r = run(emptyState(), v.delta.ops.filter((o) => o._i !== 2))
            const d = findItem(r.state, 'D1').item
            assert.deepEqual([reasons(r), d.status, d.doubt.reason, d.doubt.note, d.doubt.op, d.doubt.count, d.history.at(-1).op], [[], 'open', '非對立', '兩方回答不同問題', 'dispute_add', 1, 'doubt'])
            assert.equal(claim(r.state, 'C1').status, 'contested')
            // contest 之存疑記所列入之主張與 side;未附說明者標「（終審未附說明）」;累計次數
            const s = run(seed(), [{ op: 'dispute_add', question: 'q2', sides: [{ position: '甲', claims: ['C1'] }, { position: '乙', claims: ['C2'] }], sources: ['N1'] }]).state
            const r2 = run(s, [{ op: 'contest', id: 'C3', dispute: 'D1', side: '1', reason: 'r', sources: ['N4'], _doubt: { reason: '非對立', note: '' } }])
            assert.deepEqual([reasons(r2), findItem(r2.state, 'D1').item.doubt.claim, findItem(r2.state, 'D1').item.doubt.side, findItem(r2.state, 'D1').item.doubt.note], [[], 'C3', 1, '（終審未附說明）'], 'side 容許數字字串')
            const s2 = commitBatch(r2.state, { used: ['n1', 'n4'] })
            const r3 = run(s2, [{ op: 'dispute_update', id: 'D1', note: 'n', sources: ['N3'], _doubt: { reason: '非對立', note: '再疑' } }])
            assert.equal(findItem(r3.state, 'D1').item.doubt.count, 2)
            // 未給理由者(舊形之存疑)以「非對立」落帳
            const r4 = run(s2, [{ op: 'dispute_update', id: 'D1', note: 'n', sources: ['N3'], _doubt: { note: '只有說明' } }])
            assert.deepEqual([findItem(r4.state, 'D1').item.doubt.reason, findItem(r4.state, 'D1').item.doubt.note], ['非對立', '只有說明'])
            // 理由不屬終審存疑之列舉者不落帳(操作照套):爭議上之存疑與沿革皆不動
            for (const reason of ['離題', 'toString', '甲\n## 沿革']) {
                const odd = run(s2, [{ op: 'dispute_update', id: 'D1', note: 'n', sources: ['N3'], _doubt: { reason, note: '再疑' } }])
                const item = findItem(odd.state, 'D1').item
                assert.deepEqual([reasons(odd), item.doubt, item.history.filter((h) => h.op === 'doubt').length], [[], findItem(s2, 'D1').item.doubt, 1], reason)
            }
            assert.deepEqual(checkInvariants(s2, commitBatch(r3.state, { used: ['n3'] }), { touched: r3.touched }), [])
            // doubt 用於非爭議類 → 裁決無效、按未裁決保留;拆解不可以「非對立」剔除(剔除拆解＝保留爭議,理由另列)
            const bad = applyVerdicts({ ops }, [{ i: 0, action: 'doubt', note: 'x' }, { i: 3, action: 'drop', reason: '非對立' }])
            assert.deepEqual([bad.verdictRejected.length, bad.unverdicted], [2, [0, 1, 2, 3]])
        })

        it('終審剔除之新項被保留之操作引用:回報依賴衝突,套用時拒收理由寫明「已被終審剔除(理由)」(12 種引用點同一機制);出處彙整含 sides_add', () => {
            const s = seed()
            const ops = [
                { op: 'add', ref: 'a', kind: 'rule', text: '新主張', sources: ['N1'] },
                { op: 'dispute_add', question: 'q', sides: [{ position: '甲', claims: ['@a'] }, { position: '乙', claims: ['C2'] }] },
                { op: 'param_add', name: 'k', value: '1', claim: '@a', sources: ['N1'] },
                { op: 'dispute_update', id: 'D9', note: 'n', sides_add: [{ position: '丙', sources: ['N4'] }] },
                { op: 'supersede', id: 'C1', by: '@a', reason: 'r', validPeriod: '不詳', sources: ['N1'] },
            ]
            const v = applyVerdicts({ ops }, [{ i: 0, action: 'drop', reason: '離題', note: '與本概念無關' }, { i: 3, action: 'drop', reason: '離題' }, { i: 4, action: 'keep' }])
            assert.deepEqual(v.droppedRefs, { a: '離題' })
            assert.deepEqual(v.conflicts.map((c) => [c.kept, c.keptOp, c.dropped, c.ref, c.reason]), [[1, 'dispute_add', 0, '@a', '離題'], [2, 'param_add', 0, '@a', '離題'], [4, 'supersede', 0, '@a', '離題']])
            assert.deepEqual(v.dropped.find((x) => x.index === 3).sources, ['N4'], 'dispute_update 之 sides_add 出處計入(否則筆記判未涵蓋而重送)')
            const r = run(s, v.delta.ops, { droppedRefs: v.droppedRefs })
            assert.deepEqual(reasons(r), Array(3).fill('所引 @a 已被終審剔除（離題）'), '各引用點同一句(取代者 by 亦不加前綴)')
        })
    })

    describe('applyDelta:整併(merge／refacet)', function() {

        it('merge 限整併:被併者為 superseded＋mergedInto、出處併入、爭議與本質與參數之引用改指 into', () => {
            let s = seed()
            s = commitBatch(run(s, [{ op: 'dispute_add', question: 'q', sides: [{ position: '甲', claims: ['C3'] }, { position: '乙', sources: ['N4'] }] }, { op: 'essence', text: 'e', claims: ['C3'], reason: 'r' }]).state, { used: ['n4'] })
            assert.match(reasons(run(s, [{ op: 'merge', into: 'C1', from: ['C3'], reason: 'x' }]))[0], /增量模式不可用「merge」/)
            // 合併稿須保有兩條之過半內容(⑪);與原文無關之「合併後」會被拒
            assert.match(reasons(applyDelta(s, { ops: [{ op: 'merge', into: 'C1', from: ['C3'], reason: '同一主張', text: '合併後' }] }, { mode: 'consolidate', at: 'T' }))[0], /過半/)
            const r = applyDelta(s, { ops: [{ op: 'merge', into: 'C1', from: ['C3'], reason: '同一主張', text: '價格偏離均值後傾向回歸，偏離兩個標準差以上才進場' }] }, { mode: 'consolidate', consolidate: true, at: 'T' })
            assert.deepEqual(reasons(r), [])
            const c3 = claim(r.state, 'C3')
            assert.equal(c3.status, 'superseded')
            assert.equal(c3.mergedInto, 'C1')
            assert.deepEqual(claim(r.state, 'C1').sources, ['n1', 'n3'])
            assert.deepEqual(r.state.disputes[0].sides[0].claims, ['C1'])
            assert.deepEqual(r.state.essence.claims, ['C1'])
            assert.equal(claim(r.state, 'C1').text, '價格偏離均值後傾向回歸，偏離兩個標準差以上才進場')
            assert.equal(r.state.lastConsolidated, r.state.version, 'ctx.consolidate 真值 → 記整併水位')
            assert.deepEqual(checkInvariants(s, r.state, { touched: r.touched }), [])
            // 套用機制與棒次分開(終審 §3 D5h):以整併機制套用而非整併者(本質專步)不記水位;沿革記實際棒次
            const e = applyDelta(s, { ops: [{ op: 'merge', into: 'C1', from: ['C3'], reason: '同一主張', text: '價格偏離均值後傾向回歸，偏離兩個標準差以上才進場' }] }, { mode: 'consolidate', step: 'essence', at: 'T' })
            assert.deepEqual([reasons(e), e.state.lastConsolidated, e.state.changelog.at(-1).mode], [[], s.lastConsolidated, 'essence'])
        })

        it('merge 不得使同一爭議之不同方指向同一主張(拒收;兩方立場相反卻引同一條);不變式只報新產生者', () => {
            let s = seed()
            s = commitBatch(run(s, [{ op: 'dispute_add', question: 'q', sides: [{ position: '甲', claims: ['C1'] }, { position: '乙', claims: ['C3'], sources: ['N4'] }] }]).state, { used: ['n4'] })
            // coreDelta merge:「併入會使同一爭議之不同方指向同一主張者拒收」
            const r = applyDelta(s, { ops: [{ op: 'merge', into: 'C1', from: ['C3'], reason: '同談同一題' }] }, { mode: 'consolidate', consolidate: true, at: 'T' })
            assert.match(reasons(r)[0], /合併會使爭議 D1 之不同方指向同一主張（C1、C3 分屬其各方）/)
            assert.deepEqual([claim(r.state, 'C3').mergedInto, claim(r.state, 'C3').status], ['', 'contested'], '不套用(C3 仍為爭議所引之 contested)')
            assert.deepEqual(r.state.disputes[0].sides.map((x) => x.claims), [['C1'], ['C3']])
            // checkInvariants:「同一爭議之不同方不得引同一主張……只報方數未變而新產生者」
            const bad = JSON.parse(JSON.stringify(s))
            bad.disputes[0].sides[1].claims = ['C1']
            assert.ok(checkInvariants(s, bad, { touched: ['D1'] }).some((x) => x === '爭議之不同方引同一主張：D1→C1'), JSON.stringify(checkInvariants(s, bad, { touched: ['D1'] })))
            assert.deepEqual(checkInvariants(bad, bad, { touched: [] }).filter((x) => /不同方引同一主張/.test(x)), [], '既有之違反不報(屬存量掃描)')
            // 方數增加者不報(爭議併爭議之各方原樣併入——見「merge 併爭議(⑪)」案;此處以新增一方模擬)
            const grown = JSON.parse(JSON.stringify(s))
            grown.disputes[0].sides.push({ ...grown.disputes[0].sides[1], claims: ['C1'] })
            assert.deepEqual(checkInvariants(s, grown, { touched: ['D1'] }).filter((x) => /不同方引同一主張/.test(x)), [])
        })

        it('refacet:面向改名作用於該面向之全部非終態主張', () => {
            let s = seed()
            s = run(s, [{ op: 'revise', id: 'C1', fields: { facet: '機制' }, reason: 'r', sources: ['N1'] }, { op: 'revise', id: 'C2', fields: { facet: '機制' }, reason: 'r', sources: ['N2'] }]).state
            const r = applyDelta(s, { ops: [{ op: 'refacet', from: '機制', to: '原理與機制' }] }, { mode: 'consolidate', at: 'T' })
            assert.deepEqual(r.state.claims.map((c) => c.facet), ['原理與機制', '原理與機制', ''])
        })

        it('merge 併爭議(⑪):各方併入 into(方數只增、出處取聯集),被併之爭議轉終態(撤回「重複」、mergedInto);各方所引主張仍 contested;from 須同為爭議;限整併', () => {
            const s = commitBatch(run(seed(), [
                { op: 'dispute_add', question: '回歸是否普遍成立', sides: [{ position: '成立', claims: ['C1'] }, { position: '不成立', claims: ['C2'] }], sources: ['N1'] },
                { op: 'dispute_add', question: '回歸普遍嗎', sides: [{ position: '強趨勢下不成立', claims: ['C2'], sources: ['N4'] }, { position: '偏離大時成立', claims: ['C3'] }] },
            ]).state, { used: ['n4'] })
            assert.deepEqual(s.disputes.map((d) => d.id), ['D1', 'D2'])
            const r = applyDelta(s, { ops: [{ op: 'merge', into: 'D1', from: ['D2'], reason: '同一問題' }] }, { mode: 'consolidate', at: 'T' })
            assert.deepEqual(reasons(r), [])
            const d1 = findItem(r.state, 'D1').item
            const d2 = findItem(r.state, 'D2').item
            assert.deepEqual(d1.sides.map((sd) => [sd.position, sd.claims, sd.sources]), [['成立', ['C1'], []], ['不成立', ['C2'], []], ['強趨勢下不成立', ['C2'], ['n4']], ['偏離大時成立', ['C3'], []]], '方數只增、各方原樣')
            assert.deepEqual([d1.status, d1.sources], ['open', ['n1', 'n4']])
            assert.deepEqual([d2.status, d2.retractReason, d2.statusNote, d2.mergedInto], ['retracted', '重複', '併入 D1：同一問題', 'D1'])
            assert.deepEqual(['C1', 'C2', 'C3'].map((id) => claim(r.state, id).status), ['contested', 'contested', 'contested'])
            assert.deepEqual(checkInvariants(s, r.state, { touched: r.touched }), [])
            assert.deepEqual(reasons(applyDelta(s, { ops: [{ op: 'merge', into: 'D1', from: ['C3'], reason: 'r' }] }, { mode: 'consolidate', at: 'T' })), ['from C3 為主張，須為爭議'])
            assert.deepEqual(reasons(run(s, [{ op: 'merge', into: 'D1', from: ['D2'], reason: 'r' }])), ['增量模式不可用「merge」'])
        })
    })

    describe('applyDelta:拆分(split)', function() {

        /** 起點:C4 為一條含兩個主張之長條目(出處 n4;面向、證據性質已標),被本質與參數 P2 引用 */
        const withLong = () => {
            const r = run(seed(), [
                { op: 'add', ref: 'L', kind: 'principle', facet: '機制', text: '均值回歸在低波動期較明顯，但在高波動期常被趨勢淹沒', basis: '樣本外', sources: ['N4'] },
                { op: 'param_add', name: '低波動門檻', value: '年化 15%', claim: '@L', sources: ['N4'] },
                { op: 'essence', text: '均值回歸隨波動而變', claims: ['@L'], reason: '首版' },
            ])
            assert.deepEqual(reasons(r), [])
            return commitBatch(r.state, coverageOf({ batch: BATCH, applied: r.applied }))
        }
        const PARTS = [{ text: '均值回歸在低波動期較明顯' }, { text: '但在高波動期常被趨勢淹沒', kind: 'pitfall' }]

        it('split(⑫):原條轉終態(superseded＋splitInto)、新條沿用原條之出處／面向／證據性質／origin、種類可逐條指定;本質與參數之引用改指第一條;不需本批出處;增量、整併皆可用;不變式成立', () => {
            const s = withLong()
            assert.equal(claim(s, 'C4').text, '均值回歸在低波動期較明顯，但在高波動期常被趨勢淹沒')
            const r = run(s, [{ op: 'split', id: 'C4', reason: '一條含兩個主張', parts: PARTS }])
            assert.deepEqual(reasons(r), [])
            assert.deepEqual(r.applied.map((a) => [a.op, a.id, a.sources]), [['split', 'C4', []]], '純重組:不消耗本批筆記')
            const c4 = claim(r.state, 'C4')
            assert.deepEqual([c4.status, c4.splitInto, c4.statusNote, c4.history.at(-1).note], ['superseded', ['C5', 'C6'], '拆分為 C5、C6：一條含兩個主張', '拆分為 C5、C6'])
            const parts = ['C5', 'C6'].map((id) => claim(r.state, id))
            assert.deepEqual(parts.map((c) => [c.text, c.kind, c.facet, c.basis, c.sources, c.origin, c.status, c.history[0].note]), [
                ['均值回歸在低波動期較明顯', 'principle', '機制', '樣本外', ['n4'], 'note', 'active', '拆自 C4'],
                ['但在高波動期常被趨勢淹沒', 'pitfall', '機制', '樣本外', ['n4'], 'note', 'active', '拆自 C4'],
            ], '未指定種類者沿用原條')
            assert.deepEqual([r.state.essence.claims, findItem(r.state, 'P2').item.claim], [['C5'], 'C5'], '引用不懸空:改指第一條')
            assert.equal(r.state.version, s.version + 1)
            assert.deepEqual(checkInvariants(s, r.state, { touched: r.touched }), [])
            const c = applyDelta(s, { ops: [{ op: 'split', id: 'C4', reason: '整併時拆分', parts: PARTS }] }, { mode: 'consolidate', consolidate: true, at: 'T' })
            assert.deepEqual([reasons(c), claim(c.state, 'C4').splitInto, c.state.lastConsolidated], [[], ['C5', 'C6'], c.state.version])
        })

        it('split 之拒收:條數 2～8、各條須為原文之子集(不可加入原文沒有之內容)、合起來須涵蓋原文(不可丟內容)、種類須在許可清單、須 reason、目標須為非終態之主張;為不可逆操作(可暫緩);與他項改狀態操作並存皆拒', () => {
            const s = withLong()
            const one = (op, extra) => reasons(run(s, [op], extra))
            const sp = (parts, extra = {}) => ({ op: 'split', id: 'C4', reason: 'r', parts, ...extra })
            assert.deepEqual(one(sp([PARTS[0]])), ['parts 須為 2～8 條（各帶 text）'])
            assert.deepEqual(one(sp(Array(9).fill(PARTS[0]))), ['parts 須為 2～8 條（各帶 text）'])
            assert.deepEqual(one(sp([PARTS[0], { text: '均值回歸在低波動期較明顯，年化超額報酬達百分之十二' }])), ['第 2 條不是原文之子集（包含率須 ≥0.8）——拆分不可加入原文沒有之內容'])
            assert.match(one(sp([{ text: '均值回歸' }, { text: '趨勢淹沒' }]))[0], /^各條合起來只涵蓋原文 0\.\d\d（須 ≥0\.85）——拆分不可丟掉原文內容$/)
            assert.deepEqual(one(sp([PARTS[0], { ...PARTS[1], kind: 'bogus' }])), ['種類「bogus」不在許可清單'])
            assert.deepEqual(one(sp(PARTS, { reason: '' })), ['缺 reason'])
            assert.deepEqual(one(sp(PARTS, { id: 'P2' })), ['目標 P2 為參數，須為主張'])
            assert.deepEqual(one(sp(PARTS, { id: 'C9' })), ['目標主張 C9 不存在'])
            const done = run(s, [sp(PARTS)]).state
            assert.deepEqual(reasons(run(done, [sp(PARTS)])), ['目標 C4 已為終態'])
            const w = run(s, [sp(PARTS)], { withhold: ['split'] })
            assert.deepEqual([w.withheld.map((x) => [x.op, x.resolved.id]), claim(w.state, 'C4').status, w.state.claims.length], [[['split', 'C4']], 'active', s.claims.length], '暫緩:原條不動、不新增')
            assert.deepEqual(one(sp(PARTS)), [])
            assert.deepEqual(reasons(run(s, [sp(PARTS), { op: 'revise', id: 'C4', fields: { text: '均值回歸隨波動而變' }, reason: 'r', sources: ['N4'] }])), Array(2).fill('同一項目 C4 有多個改狀態操作'))
        })

        it('split 與其他文字欄:被爭議引用之主張可拆分(爭議方改指第一條、不變式成立,同 merge 之改指);子集與涵蓋以全部文字欄計——原條之條件移入拆出條之 conditions 不誤拒、他欄夾帶原文沒有之內容被拒;證據性質沿用原條', () => {
            // ①被爭議某方引用之 C4 拆分:引用改指第一條,checkInvariants 不得報「所引主張遺失」
            const s0 = withLong()
            const d = run(s0, [{ op: 'dispute_add', question: '均值回歸是否隨波動而變', sides: [{ position: '低波動期才成立', claims: ['C4'] }, { position: '與波動無關', sources: ['N1'] }] }])
            assert.deepEqual(reasons(d), [])
            const s = commitBatch(d.state, coverageOf({ batch: BATCH, applied: d.applied }))
            const did = s.disputes.at(-1).id
            const r = run(s, [{ op: 'split', id: 'C4', reason: '一條含兩個主張', parts: PARTS }])
            assert.deepEqual(reasons(r), [])
            const first = claim(r.state, 'C4').splitInto[0]
            assert.deepEqual(findItem(r.state, did).item.sides[0].claims, [first], '爭議方之引用改指第一條')
            assert.deepEqual(checkInvariants(s, r.state, { touched: r.touched }), [], '拆分後之改指不算「所引主張遺失」')
            // ②原條帶條件:拆出條把條件放在自身之 conditions(內容未丟)→ 涵蓋足夠、照套
            const w = run(seed(), [{ op: 'add', kind: 'principle', text: '動量在趨勢市場有效，在盤整市場失效', conditions: ['僅限流動性高之大型股'], basis: '樣本內', sources: ['N4'] }])
            const sw = commitBatch(w.state, coverageOf({ batch: BATCH, applied: w.applied }))
            const id = w.applied[0].id
            const ok = run(sw, [{ op: 'split', id, reason: '兩種市況', parts: [{ text: '動量在趨勢市場有效', conditions: ['僅限流動性高之大型股'] }, { text: '在盤整市場失效', basis: '樣本外' }] }])
            assert.deepEqual(reasons(ok), [], '條件移入拆出條之 conditions 不算丟失')
            assert.deepEqual(claim(ok.state, id).splitInto.map((x) => claim(ok.state, x).basis), ['樣本內', '樣本內'], '證據性質沿用原條(拆出條給之 basis 不採)')
            // ③他欄夾帶原文沒有之內容 → 該條不是原文之子集
            const smuggle = run(sw, [{ op: 'split', id, reason: 'r', parts: [{ text: '動量在趨勢市場有效', critique: '此策略年化報酬可達百分之五十並適用全部市場' }, { text: '在盤整市場失效', conditions: ['僅限流動性高之大型股'] }] }])
            assert.deepEqual(reasons(smuggle), ['第 1 條不是原文之子集（包含率須 ≥0.8）——拆分不可加入原文沒有之內容'])
        })
    })

    describe('applyDelta:跨操作規則、暫緩、版號', function() {

        it('同一既有項至多一個改狀態操作(皆拒);確認與取代／撤回同一項(皆拒);他項不受影響', () => {
            const s = seed()
            const r = run(s, [
                { op: 'revise', id: 'C1', fields: { text: 'a' }, reason: 'r', sources: ['N1'] },
                { op: 'supersede', id: 'C1', reason: 'r', validPeriod: 'x', sources: ['N1'] },
                { op: 'confirm', id: 'C2', sources: ['N4'] },
                { op: 'retract', id: 'C2', reason: '離題' },
                { op: 'confirm', id: 'C3', sources: ['N4'] },
            ])
            assert.deepEqual(r.rejected.map((x) => x.index), [0, 1, 2, 3])
            assert.match(r.rejected[0].reason, /C1 有多個改狀態操作/)
            assert.match(r.rejected[2].reason, /C2 同時被確認與取代／撤回/)
            assert.deepEqual(r.applied.map((a) => a.id), ['C3'])
        })

        it('withhold(終審失敗之降級):指定操作暫緩、記入 withheld(含其出處),其 ref 之依賴連鎖拒收', () => {
            const s = seed()
            const r = run(s, [{ op: 'supersede', id: 'C2', reason: 'r', validPeriod: 'x', sources: ['N4'] }, { op: 'confirm', id: 'C1', sources: ['N3'] }], { withhold: ['supersede', 'retract'] })
            assert.deepEqual(r.withheld.map((w) => [w.index, w.op, w.sources]), [[0, 'supersede', ['n4']]])
            assert.equal(r.withheld[0].resolved.id, 'C2')
            assert.equal(claim(r.state, 'C2').status, 'active')
            assert.deepEqual(r.applied.map((a) => a.id), ['C1'])
        })

        it('全數拒收:知識版號不變、無 changelog;整併模式不可用增量操作', () => {
            const s = seed()
            const r = run(s, [{ op: 'confirm', id: 'C99', sources: ['N1'] }])
            assert.equal(r.state.version, s.version)
            assert.equal(r.state.changelog.length, s.changelog.length)
            const r2 = applyDelta(s, { ops: [{ op: 'add', kind: 'rule', text: 'x', sources: ['N1'] }] }, { mode: 'consolidate' })
            assert.match(reasons(r2)[0], /整併模式不可用「add」/)
        })
    })

    describe('跨批對立、重複撤回、待審與裁決回報', function() {

        it('新筆記與既有主張相反:一方引既有主張(其出處早已 consumed)、一方引本批 → 爭議成立', () => {
            const s = seed()
            const r = run(s, [
                { op: 'dispute_add', ref: 'd', question: '偏離均值後是否回歸', sides: [{ position: '會回歸', claims: ['C1'] }, { position: '不回歸', sources: ['N4'] }] },
                { op: 'add', ref: 'x', kind: 'principle', text: '部分資產不回歸均值', sources: ['N4'] },
            ])
            assert.deepEqual(reasons(r), [])
            assert.equal(claim(r.state, 'C1').status, 'contested', '既有主張因被未解決之爭議引用而 contested,對立並陳')
            assert.deepEqual(r.state.disputes[0].sources, ['n4'])
        })

        it('retract「重複」須帶 into(存活之同種類項),被撤回者之出處併入 into', () => {
            const s = seed()
            const r = run(s, [{ op: 'retract', id: 'C3', reason: '重複' }])
            assert.match(reasons(r)[0], /須帶 into/)
            const r2 = run(s, [{ op: 'retract', id: 'C3', reason: '重複', into: 'C1' }])
            assert.equal(claim(r2.state, 'C3').status, 'retracted')
            assert.deepEqual(claim(r2.state, 'C1').sources.sort(), ['n1', 'n3'])
            assert.deepEqual(checkInvariants(s, r2.state, { touched: r2.touched }), [])
        })

        it('暫緩之操作其理由為錯型之值者:存入待審前轉為文字(物件視為未給、清單併為一句),落盤後可再載入', () => {
            for (const [reason, text] of [[{ a: 1 }, ''], [['甲', '乙'], '甲；乙'], ['離題', '離題']]) {
                const r = run(seed(), [{ op: 'retract', id: 'C1', reason, ref: { b: 1 } }], { withhold: ['retract'] })
                assert.deepEqual([r.rejected, r.withheld.map((w) => [w.resolved.reason, w.resolved.ref])], [[], [[text, '']]])
                const q = queuePendingReview(r.state, r.withheld, { at: 'T', reason: '終審失敗' })
                assert.equal(normalizeState(JSON.parse(JSON.stringify(q.state))).pendingReview[0].op.reason, text)
            }
        })

        it('終審失敗之降級:終態操作暫緩並保存待審(@ref 換成實際 id),其筆記算涵蓋;待審目標轉為終態者丟棄;上限 20', () => {
            const s = seed()
            const r = run(s, [
                { op: 'add', ref: 'n', kind: 'principle', text: '回歸在高頻資料中不成立', sources: ['N4'] },
                { op: 'supersede', id: 'C1', by: '@n', reason: '新研究', validPeriod: '較早之研究', sources: ['N4'] },
            ], { withhold: ['supersede', 'retract', 'merge'] })
            assert.deepEqual(r.withheld[0].resolved, { op: 'supersede', id: 'C1', by: 'C4', reason: '新研究', validPeriod: '較早之研究', sources: ['n4'] })
            const q = queuePendingReview(r.state, r.withheld, { at: 'T', reason: '終審失敗' })
            assert.equal(q.queued, 1)
            assert.equal(q.state.pendingReview[0].op.by, 'C4')
            const cov = coverageOf({ batch: BATCH, applied: r.applied, queued: r.withheld.filter((w) => w.resolved) })
            assert.deepEqual(cov.used, ['n4'])
            const s2 = commitBatch(q.state, cov)
            assert.deepEqual(checkInvariants(s, s2, { touched: r.touched }), [])
            assert.deepEqual(pendingReviewOps(s2).ops.map((o) => [o.op, o.id, o.by]), [['supersede', 'C1', 'C4']])
            assert.match(stateDigest(s2), /【待審.*〔C1〕supersede→〔C4〕/)
            // 待審者之目標已為終態 → 丟棄
            const s3 = run(s2, [{ op: 'retract', id: 'C1', reason: '離題' }]).state
            assert.equal(pendingReviewOps(s3).stale.length, 1)
            // 上限
            let big = s2
            for (let k = 0; k < 25; k++) big = queuePendingReview(big, [{ resolved: { op: 'retract', id: `C${k + 10}`, reason: '離題' }, sources: [] }]).state
            assert.equal(big.pendingReview.length, 20)
        })

        it('applyVerdicts:fix 刪去之出處回報為 removed(算涵蓋);未得有效裁決者回報 unverdicted;逐筆 _withhold 之操作暫緩', () => {
            const ops = [
                { op: 'add', kind: 'rule', text: '甲', sources: ['N1', 'N2'] },
                { op: 'supersede', id: 'C1', reason: 'r', validPeriod: 'x', sources: ['N3'] },
            ]
            const v = applyVerdicts({ ops }, [{ i: 0, action: 'fix', reason: '同篇', fields: { sources: ['N1'] } }])
            assert.deepEqual(v.removed, [{ note: 'N2', reason: '同篇' }])
            assert.deepEqual(v.unverdicted, [1])
            const cov = coverageOf({ batch: BATCH, applied: [{ sources: ['n1'] }], removed: v.removed })
            assert.deepEqual(cov.dropped, [{ note: 'n2', reason: '終審刪去出處：同篇' }])
            const s = seed()
            const marked = v.delta.ops.map((o) => (o._i === 1 ? { ...o, _withhold: true } : o))
            const r = run(s, marked)
            assert.deepEqual(r.withheld.map((w) => [w.index, w.op]), [[1, 'supersede']])
            assert.equal(r.withheld[0].resolved._withhold, undefined)
        })

        it('checkInvariants:待審引用懸空可被抓到', () => {
            const s = seed()
            const x = JSON.parse(JSON.stringify(s))
            x.pendingReview = [{ op: { op: 'supersede', id: 'C77' }, sources: [] }]
            assert.match(checkInvariants(s, x).join('｜'), /待審引用懸空：supersede→C77/)
        })
    })

    describe('applyVerdicts:終審逐操作裁決', function() {

        it('keep／drop／fix;未裁決者保留;不得新增操作;fix 不得增加出處;爭議類之剔除只收「離題／同篇」;回報用差量原序號', () => {
            const ops = [
                { op: 'add', kind: 'rule', text: '甲', sources: ['N1', 'N2'] },
                { op: 'add', kind: 'rule', text: '乙（離題）', sources: ['N3'] },
                { op: 'dispute_add', question: 'q', sides: [{ position: 'a', sources: ['N1'] }, { position: 'b', sources: ['N2'] }] },
                { op: 'add', kind: 'rule', text: '丙', sources: ['N4'] },
            ]
            const v = applyVerdicts({ ops }, [
                { i: 0, action: 'fix', fields: { text: '甲（修）', sources: ['N1', 'N9'] } },
                { i: 1, action: 'drop', reason: '離題' },
                { i: 2, action: 'drop', reason: '重複' },
                { i: 9, action: 'drop', reason: '離題' },
                { i: 3, action: 'add' },
            ])
            assert.deepEqual(v.delta.ops.map((o) => o._i), [0, 2, 3], '被剔除者移除;未知裁決與爭議之非法理由 → 保留')
            assert.deepEqual(v.delta.ops[0].sources, ['N1'], '不得增加出處(N9 被忽略)')
            assert.equal(v.delta.ops[0].text, '甲（修）')
            // 刻意更新(Gitea #109 §1):剔除項新增 kind 欄(理由之型別碼,core/rejectKinds 之 acceptDropped 組;其餘欄不變)
            assert.deepEqual(v.dropped, [{ index: 1, op: 'add', reason: '離題', note: '', sources: ['N3'], ref: '', kind: 'off-topic' }])
            assert.deepEqual(v.verdictRejected.map((x) => x.i), [9, 2, 3])
            const r = run(emptyState(), v.delta.ops)
            assert.deepEqual(r.applied.map((a) => a.index).sort(), [0, 2, 3], 'applyDelta 回報原序號')
        })

        it('可修者不刪(coreState 檔頭⑨):新增主張／參數不收「性質標錯」——按未裁決保留、引用它之爭議照立;標籤以 fix 改 kind／basis／snapshot;其他操作仍可用「性質標錯」', () => {
            assert.deepEqual(NEW_ITEM_DROP_REASONS, ['離題', '無出處支持', '同篇', '重複', '捏造'])
            assert.ok(DROP_REASONS.includes('性質標錯'), '操作類別用錯(如應立爭議卻寫成取代)仍可剔除')
            assert.deepEqual(FIXABLE_FIELDS.add.filter((k) => ['kind', 'basis'].includes(k)), ['basis', 'kind'])
            const s = seed()
            const ops = [
                { op: 'add', ref: 'a', kind: 'principle', text: '單篇之實驗結果', basis: '樣本外', sources: ['N4'] },
                { op: 'add', ref: 'b', kind: 'principle', text: '另一篇之相反結果', basis: '觀點', sources: ['N3'] },
                { op: 'dispute_add', question: '是否成立', sides: [{ position: '成立', claims: ['@a'], sources: ['N4'] }, { position: '不成立', claims: ['@b'], sources: ['N3'] }] },
                { op: 'param_add', name: 'k', value: '1', claim: '@a', snapshot: true, sources: ['N4'] },
                { op: 'supersede', id: 'C3', reason: '應立爭議', validPeriod: '不詳', sources: ['N4'] },
            ]
            const v = applyVerdicts({ ops }, [
                { i: 0, action: 'drop', reason: '性質標錯', note: '單篇不宜列為原理' },
                { i: 1, action: 'fix', fields: { kind: 'pitfall', basis: '案例' }, note: '單篇、證據為案例' },
                { i: 2, action: 'keep' },
                { i: 3, action: 'drop', reason: '性質標錯' },
                { i: 4, action: 'drop', reason: '性質標錯', note: '時期重疊，應立爭議' },
            ])
            assert.deepEqual(v.verdictRejected, [
                { i: 0, reason: '新增主張／參數之剔除理由須為：離題、無出處支持、同篇、重複、捏造（收到「性質標錯」——標籤（種類、證據性質、快照）請以 fix 改正）' },
                { i: 3, reason: '新增主張／參數之剔除理由須為：離題、無出處支持、同篇、重複、捏造（收到「性質標錯」——標籤（種類、證據性質、快照）請以 fix 改正）' },
            ])
            assert.deepEqual([v.dropped.map((x) => [x.index, x.reason]), v.droppedRefs, v.conflicts], [[[4, '性質標錯']], {}, []], '其他操作之「性質標錯」照剔除;新項未被剔除 → 無連帶')
            const r = run(s, v.delta.ops)
            assert.deepEqual(reasons(r), [])
            const b = r.state.claims.find((c) => c.text === '另一篇之相反結果')
            assert.deepEqual([b.kind, b.basis], ['pitfall', '案例'], 'fix 改標籤')
            assert.equal(r.state.disputes.length, 1, '引用之爭議照立(不連帶拒收)')
            assert.equal(findItem(r.state, 'C3').item.status, 'active')
        })
    })

    describe('涵蓋與落帳', function() {

        it('coverageOf:被已套用操作引用、列入 skipped(理由合法)、被終審剔除者皆算涵蓋;只被拒收或暫緩者為未涵蓋', () => {
            const cov = coverageOf({
                batch: BATCH,
                applied: [{ sources: ['n1'] }],
                skipped: [{ note: 'N2', reason: '離題' }, { note: 'N1', reason: '離題' }, { note: 'N3', reason: '看過了' }],
                dropped: [{ reason: '重複', sources: ['N3'] }],
            })
            assert.deepEqual(cov.used, ['n1'])
            assert.deepEqual(cov.skipped, [{ note: 'n2', reason: '離題' }], '已被引用者不再列略過')
            assert.deepEqual(cov.dropped, [{ note: 'n3', reason: '終審剔除：重複' }])
            assert.deepEqual(cov.uncovered, ['n4'])
            assert.deepEqual(cov.badSkipped, [{ note: 'N3', reason: '看過了' }])
        })

        it('commitBatch:consumed 只增(已涵蓋＋逾限)、理由入 skipped、不改版號', () => {
            const s = seed()
            const s2 = commitBatch(s, { used: ['n4'], skipped: [{ note: 'n2', reason: '離題' }], dropped: [] }, { exhausted: ['n3'] })
            assert.deepEqual(s2.consumed.sort(), ['n1', 'n2', 'n3', 'n4'])
            assert.deepEqual(s2.skipped.map((x) => x.reason), ['離題', '未涵蓋逾限'])
            assert.equal(s2.version, s.version)
        })
    })

    describe('checkInvariants', function() {

        it('正常套用後無違反;每類違反各一例皆抓得到', () => {
            const s = seed()
            assert.deepEqual(checkInvariants(emptyState(), s), [])
            const bad = (fn) => {
                const x = JSON.parse(JSON.stringify(s))
                fn(x)
                return checkInvariants(s, x, { touched: ['C1'] }).join('｜')
            }
            assert.match(bad((x) => x.claims.splice(1, 1)), /既有項遺失：C2/)
            assert.match(bad((x) => {
                x.claims[0].sources = []
            }), /出處減少：C1/)
            assert.match(bad((x) => {
                x.claims[0].history = []
            }), /沿革被改寫：C1/)
            assert.match(bad((x) => {
                x.claims[2].text = '被偷改'
            }), /未觸及之項被改動：C3/)
            assert.match(bad((x) => {
                x.claims[0].status = 'superseded'
            }), /終態無理由：C1/)
            assert.match(bad((x) => {
                x.parameters[0].claim = 'C77'
            }), /參數引用懸空：P1→C77/)
            assert.match(bad((x) => {
                x.consumed = []
            }), /已用筆記減少/)
            assert.match(bad((x) => {
                x.nextId.C = 2
            }), /id 計數/)
            assert.match(bad((x) => {
                x.version += 2
            }), /版號跳動/)
            assert.match(bad((x) => {
                x.claims.push({ ...x.claims[0] })
            }), /id 重複：C1/)
            assert.match(bad((x) => {
                x.claims[1].status = 'superseded'; x.claims[1].statusNote = 'r'; x.claims[1].validPeriod = 'v'; x.claims[1].supersededBy = 'C1'
                x.claims[0].status = 'superseded'; x.claims[0].statusNote = 'r'; x.claims[0].validPeriod = 'v'; x.claims[0].supersededBy = 'C2'
            }), /取代鏈成環/)
            const x = JSON.parse(JSON.stringify(s))
            x.claims[0].sources.push('n77')
            assert.match(checkInvariants(s, x, { touched: ['C1'] }).join('｜'), /出處不在已用筆記內：n77/)
        })

        it('性質測試:隨機操作序列(多組固定種子)各 40 輪——applyDelta 不拋錯,落帳後不變式恆成立', () => {
            for (const seed of [20260929, 20261003, 7, 424242]) runProperty(seed)
        })

        /** 單一種子之性質測試(種子固定、可重現;多組種子以涵蓋單一序列碰不到之操作組合) */
        function runProperty(seed) {
            let seedN = seed
            const rnd = () => {
                seedN = (seedN * 1103515245 + 12345) % 2147483648
                return seedN / 2147483648
            }
            const pick = (arr) => arr[Math.floor(rnd() * arr.length)]
            const ev = makeEvidence({ levels: ['高', '中', '低'], caps: { '觀點評論': '低' } })
            const notes = new Map()
            let s = emptyState({ concept: '測試' })
            for (let round = 0; round < 40; round++) {
                const ids = Array.from({ length: 4 }, (_, k) => `r${round}n${k}`)
                for (const id of ids) notes.set(id, { evidenceLevel: pick(['高', '中', '低', '未評估']), claimType: pick(['實證研究', '觀點評論']) })
                const batch = ids.map((id, k) => ({ code: `N${k + 1}`, id }))
                const existing = [...s.claims, ...s.disputes, ...s.parameters, ...s.questions].map((x) => x.id)
                const anyId = () => (existing.length && rnd() < 0.8 ? pick(existing) : pick(['C999', '@r0', '@r1', '']))
                const src = () => [pick(['N1', 'N2', 'N3', 'N4', 'n0', 'X'])]
                const ops = Array.from({ length: 1 + Math.floor(rnd() * 7) }, (_, k) => {
                    const kind = pick(['add', 'add', 'confirm', 'revise', 'supersede', 'retract', 'contest', 'dispute_add', 'dispute_update', 'dispute_dissolve', 'param_add', 'question_add', 'question_resolve', 'essence', 'related_add', 'merge', 'bogus'])
                    return {
                        add: { op: 'add', ref: `r${k}`, kind: pick(['rule', 'principle', 'x']), text: pick(['甲', `主張${round}-${k}`, '']), sources: src() },
                        confirm: { op: 'confirm', id: anyId(), sources: src() },
                        revise: { op: 'revise', id: anyId(), fields: { text: `改${round}` }, reason: pick(['r', '']), sources: src() },
                        supersede: { op: 'supersede', id: anyId(), reason: 'r', validPeriod: pick(['不詳', '']), by: pick(['', anyId()]), sources: src() },
                        retract: { op: 'retract', id: anyId(), reason: pick(['離題', '重複', 'x']) },
                        contest: { op: 'contest', id: anyId(), dispute: anyId(), side: pick([0, 1, 3]), reason: 'r', sources: src() },
                        dispute_add: { op: 'dispute_add', ref: `r${k}`, question: 'q', sides: [{ position: 'a', sources: src(), claims: rnd() < 0.3 ? [anyId()] : [] }, { position: 'b', sources: src() }] },
                        dispute_update: { op: 'dispute_update', id: anyId(), note: 'n', status: pick(['open', 'resolved', undefined]), sources: src() },
                        param_add: { op: 'param_add', ref: `r${k}`, name: 'k', value: pick(['1', '']), claim: pick(['', anyId()]), sources: src() },
                        question_add: { op: 'question_add', text: 'q?', sources: src() },
                        question_resolve: { op: 'question_resolve', id: anyId(), resolution: 'r', sources: src() },
                        dispute_dissolve: (() => {
                            const id = anyId(); const reason = pick(['r', '']); const k = pick(['rule', 'pitfall', 'principle', 'x']); return { op: 'dispute_dissolve', id, reason, kinds: [k, k] }
                        })(),
                        essence: { op: 'essence', text: `本質${round}`, claims: [anyId()], reason: 'r' },
                        related_add: { op: 'related_add', concepts: [pick(['甲', '乙'])] },
                        merge: { op: 'merge', into: anyId(), from: [anyId()], reason: 'r' },
                        bogus: { op: 'bogus' },
                    }[kind]
                })
                const mode = rnd() < 0.15 ? 'consolidate' : 'delta'
                const before = s
                const r = applyDelta(s, { ops }, { batch: mode === 'delta' ? batch : [], mode, at: `R${round}` })
                let next = commitBatch(r.state, coverageOf({ batch: mode === 'delta' ? batch : [], applied: r.applied }))
                next = ev.apply(next, notes)
                const v = checkInvariants(before, next, { touched: r.touched })
                assert.deepEqual(v, [], `種子 ${seed} 第 ${round} 輪(${mode}):${JSON.stringify(ops)}`)
                s = next
            }
            assert.ok(s.claims.length > 3, `種子 ${seed}:序列確實有累積`)
        }
    })

    describe('證據等級(中立預設)', function() {

        const notes = new Map([
            ['h1', { evidenceLevel: '高', claimType: '實證研究' }], ['h2', { evidenceLevel: '高', claimType: '實證研究' }],
            ['m1', { evidenceLevel: '中', claimType: '實證研究' }], ['l1', { evidenceLevel: '低', claimType: '實證研究' }],
            ['op', { evidenceLevel: '高', claimType: '觀點評論' }], ['u1', { evidenceLevel: '未評估', claimType: '實證研究' }],
        ])
        const ev = makeEvidence({ levels: ['高', '中', '低'], caps: { '觀點評論': '低', '理論模型': '中', '不存在類': '極高' } })

        it('最高級須 ≥2 篇同達,否則封頂次高級;有爭議封頂次高級;內容類型封頂;未評估排最低之下;無出處＝未評估', () => {
            const lv = (src, contested) => ev.claimEvidence(src, notes, contested).level
            assert.equal(lv(['h1']), '中', '[高]→中(單一來源)')
            assert.equal(lv(['h1', 'h2']), '高', '[高,高]→高')
            assert.equal(lv(['h1', 'l1']), '中', '[高,低]→中')
            assert.equal(lv(['h1', 'h2'], true), '中', 'contested 封頂中')
            assert.equal(lv(['m1'], true), '中', 'contested 之中級不再降')
            assert.equal(lv(['op']), '低', '觀點評論封頂低')
            assert.equal(lv(['u1', 'l1']), '低', '未評估＋低 → 低(不是 undefined)')
            assert.equal(lv(['u1']), UNASSESSED)
            assert.equal(lv([]), UNASSESSED)
            assert.match(ev.claimEvidence(['h1'], notes).trace, /高級僅 1 份文件 → 封頂中/)
        })

        it('「最高級須 ≥2」以相異文件(docId)計:同一研究兩個網址入庫不構成獨立驗證;封頂可用位置表達(等級改名亦生效)', () => {
            const n = new Map([['a', { evidenceLevel: '高', docId: 'd1' }], ['b', { evidenceLevel: '高', docId: 'd1' }], ['c', { evidenceLevel: '高', docId: 'd2' }]])
            assert.equal(ev.claimEvidence(['a', 'b'], n).level, '中', '同一文件兩篇筆記')
            assert.equal(ev.claimEvidence(['a', 'c'], n).level, '高')
            const evPos = makeEvidence({ levels: ['A', 'B', 'C'], caps: { '觀點評論': -1, '理論模型': 1, '壞': 9 } })
            assert.equal(evPos.capRank('觀點評論'), 2)
            assert.equal(evPos.capRank('理論模型'), 1)
            assert.equal(evPos.capRank('壞'), null, '超出範圍之位置忽略')
            const n2 = new Map([['x', { evidenceLevel: 'A', claimType: '觀點評論', docId: 'x' }], ['y', { evidenceLevel: 'A', claimType: '觀點評論', docId: 'y' }]])
            assert.equal(evPos.claimEvidence(['x', 'y'], n2).level, 'C', '等級改名為 A／B／C 仍依位置封頂為最低')
        })

        it('等級名稱依詞彙:2 級與 4 級詞彙皆有定義', () => {
            const ev2 = makeEvidence({ levels: ['強', '弱'] })
            const n2 = new Map([['a', { evidenceLevel: '強' }], ['b', { evidenceLevel: '強' }]])
            assert.equal(ev2.claimEvidence(['a'], n2).level, '弱')
            assert.equal(ev2.claimEvidence(['a', 'b'], n2).level, '強')
            const ev4 = makeEvidence({ levels: ['A', 'B', 'C', 'D'] })
            const n4 = new Map([['a', { evidenceLevel: 'A' }], ['c', { evidenceLevel: 'C' }]])
            assert.equal(ev4.claimEvidence(['a', 'c'], n4).level, 'B')
        })

        it('apply:爭議各方取所引主張之最高等級;參數取所依主張;終態項不重算', () => {
            let s = emptyState()
            const ops = [
                { op: 'add', ref: 'a', kind: 'rule', text: '甲', sources: ['h1', 'h2'] },
                { op: 'add', ref: 'b', kind: 'rule', text: '乙', sources: ['op'] },
                { op: 'param_add', name: 'k', value: '1', claim: '@a', sources: ['m1'] },
                { op: 'dispute_add', question: 'q', sides: [{ position: 'x', claims: ['@a'] }, { position: 'y', sources: ['l1'] }] },
            ]
            s = applyDelta(s, { ops }, { batch: [...notes.keys()].map((id) => ({ id })) }).state
            ev.apply(s, notes)
            assert.equal(claim(s, 'C1').evidence.level, '中', 'C1 被爭議引用 → contested 封頂中')
            assert.equal(findItem(s, 'P1').item.evidence.level, '中', '參數取所依主張')
            assert.equal(s.disputes[0].sides[0].evidence.level, '中')
            assert.equal(s.disputes[0].sides[1].evidence.level, '低')
            assert.equal(claim(s, 'C2').evidence.level, '低')
            // 終態項(主張、參數、爭議)保留原值;非終態者以新等級重算(出處筆記之等級升為高)
            const up = new Map([...notes, ['l1', { evidenceLevel: '高', claimType: '實證研究' }], ['op', { evidenceLevel: '高', claimType: '實證研究' }]])
            const t = JSON.parse(JSON.stringify(s))
            claim(t, 'C2').status = 'retracted'
            findItem(t, 'P1').item.status = 'superseded'
            t.disputes[0].status = 'retracted'
            const frozen = JSON.stringify([claim(t, 'C2').evidence, findItem(t, 'P1').item.evidence, t.disputes[0].sides.map((sd) => sd.evidence)])
            ev.apply(t, up)
            assert.equal(JSON.stringify([claim(t, 'C2').evidence, findItem(t, 'P1').item.evidence, t.disputes[0].sides.map((sd) => sd.evidence)]), frozen, '終態項不重算(含已撤回之爭議各方)')
            const live = JSON.parse(JSON.stringify(s))
            ev.apply(live, up)
            assert.deepEqual([claim(live, 'C2').evidence.level, live.disputes[0].sides[1].evidence.level], ['中', '中'], '對照:非終態者重算(高級僅 1 份文件 → 封頂中)')
        })

        it('主張本身之兩道封頂(只壓低不抬高):證據性質(basis)取所含關鍵詞之最嚴者、皆不含取「*」;自承限制片語 → 次高;皆記入 trace(安裝方驗收 §3 #3)', () => {
            const evB = makeEvidence({
                levels: ['高', '中', '低'],
                basisCaps: { '樣本外實證': 0, '理論': 1, '觀點': -1, '*': 1 },
                selfLimit: ['單一研究', '未經獨立驗證'],
            })
            const n = new Map([['a', { evidenceLevel: '高', docId: 'a' }], ['b', { evidenceLevel: '高', docId: 'b' }], ['l', { evidenceLevel: '低', docId: 'l' }]])
            const lvOf = (c) => {
                const s = { ...emptyState(), claims: [{ id: 'C1', status: 'active', sources: ['a', 'b'], ...c }] }
                evB.apply(s, n)
                return s.claims[0].evidence
            }
            assert.equal(lvOf({ basis: '樣本外實證' }).level, '高', '兩篇高＋樣本外實證 → 高')
            assert.equal(lvOf({ basis: '實證研究＋理論解釋' }).level, '中', '含「理論」→ 次高')
            assert.equal(lvOf({ basis: '樣本外實證、觀點' }).level, '低', '並列時取最嚴')
            assert.equal(lvOf({ basis: '實證研究' }).level, '中', '不在表內 → 「*」次高(只有樣本外實證可達最高)')
            assert.equal(lvOf({}).level, '中', '未寫 basis → 「*」')
            assert.match(lvOf({ basis: '理論' }).trace, /性質「理論」→ 封頂中/)
            const lim = lvOf({ basis: '樣本外實證', critique: '僅見於單一研究' })
            assert.deepEqual([lim.level, /自承限制「單一研究」→ 封頂中/.test(lim.trace)], ['中', true], '銳評自承限制 → 次高(與出處無關之獨立防線)')
            assert.equal(lvOf({ basis: '樣本外實證', conditions: ['未經獨立驗證'] }).level, '中', 'conditions 亦算')
            assert.equal(lvOf({ basis: '樣本外實證', sources: ['l'] }).level, '低', '只壓低、不抬高')
            const plain = makeEvidence({ levels: ['高', '中', '低'] })
            const s0 = { ...emptyState(), claims: [{ id: 'C1', status: 'active', sources: ['a', 'b'], basis: '理論', critique: '單一研究' }] }
            plain.apply(s0, n)
            assert.equal(s0.claims[0].evidence.level, '高', '未給兩表 → 不封頂(兩道封頂只在給了 basisCaps／selfLimit 時生效)')
        })
    })

    describe('normalizeState／stateDigest', function() {

        describe('normalizeState:清單欄位連同其元素之形狀(不合者為壞檔,不到渲染才拋)', () => {
            /** 各段皆有內容之狀態,另補渲染夾具所無之清單欄位 */
            const full = () => richCoreState((s) => {
                Object.assign(s.claims[0], { history: [{ version: 1 }], splitInto: ['C2'] })
                Object.assign(s.disputes[0], { sources: ['n1'], history: [{ version: 1 }] })
                Object.assign(s.disputes[0].sides[0], { claims: ['C1'] })
                Object.assign(s.parameters[0], { history: [{ version: 1 }] })
                Object.assign(s.questions[0], { history: [{ version: 1 }] })
                Object.assign(s, { skipped: [{ id: 'n8' }], changelog: [{ version: 1, batch: ['n1'] }], renderHashes: ['h'], seenConflicts: ['e'], srcExcluded: { C1: { ids: ['n9'] } } })
            })
            /** 一值內全部陣列之路徑 */
            const listsOf = (v, at = []) => (v && typeof v === 'object' ? [...(Array.isArray(v) ? [at] : []), ...Object.entries(v).flatMap(([k, x]) => listsOf(x, [...at, k]))] : [])
            const at = (s, p) => p.reduce((o, k) => o[k], s)
            const isBad = (e) => e.code === CORRUPT_STATE_CODE
            /** 清單所存者為文字(否則為物件) */
            const LISTS = listsOf(full()).map((p) => ({ p, name: p.map((k) => (/^\d+$/.test(k) ? `[${k}]` : `.${k}`)).join('').slice(1), text: typeof at(full(), p)[0] === 'string' }))

            it('前提:各段皆有內容之狀態本身合格;清單欄位涵蓋狀態預設之全部陣列欄與各內層清單', () => {
                assert.doesNotThrow(() => normalizeState(full()))
                const names = new Set(LISTS.map((x) => x.name.replace(/\[\d+\]/g, '')))
                for (const [k, v] of Object.entries(emptyState())) if (Array.isArray(v)) assert.ok(names.has(k), k)
                assert.deepEqual([...names].sort(), ['changelog', 'changelog.batch', 'claims', 'claims.conditions', 'claims.cons', 'claims.history', 'claims.pros', 'claims.sources', 'claims.splitInto', 'consumed',
                    'disputes', 'disputes.history', 'disputes.sides', 'disputes.sides.claims', 'disputes.sides.conditions', 'disputes.sides.sources', 'disputes.sources', 'essence.claims', 'essence.sources', 'essenceHistory',
                    'parameters', 'parameters.history', 'parameters.sources', 'pendingReview', 'questions', 'questions.history', 'questions.sources', 'related', 'renderHashes', 'seenConflicts', 'skipped', 'srcExcluded.C1.ids'])
            })

            it('每一清單:元素為 null、他型別,或該欄非陣列者皆拋「核心狀態檔錯形狀」並指明欄位路徑', () => {
                for (const { p, name, text } of LISTS) {
                    for (const bad of [null, 7, ['x'], text ? { a: 1 } : 'x']) {
                        const s = full()
                        at(s, p).push(bad)
                        const i = at(s, p).length - 1
                        assert.throws(() => normalizeState(s), (e) => isBad(e) && e.message === `核心狀態檔錯形狀（${text ? `${name} 之元素應為字串` : `${name}[${i}] 應為物件`}）`, `${name}：${JSON.stringify(bad)}`)
                    }
                    const s = full()
                    at(s, p.slice(0, -1))[p.at(-1)] = 'x'
                    assert.throws(() => normalizeState(s), (e) => isBad(e) && e.message === `核心狀態檔錯形狀（${name} 應為陣列）`, name)
                }
            })

            it('內層清單缺欄或為 null 者照收(舊狀態檔);待審之項無操作者為壞檔;自由文字欄收數字與布林以外之型別者見驗形表之測試', () => {
                for (const { p } of LISTS.filter((x) => x.p.length > 1)) {
                    for (const v of [undefined, null]) {
                        const s = full()
                        at(s, p.slice(0, -1))[p.at(-1)] = v
                        assert.doesNotThrow(() => normalizeState(s), p.join('.'))
                    }
                }
                for (const op of [undefined, null, 'x', []]) {
                    const s = full()
                    s.pendingReview.push({ op, reason: '由' })
                    assert.throws(() => normalizeState(s), (e) => isBad(e) && e.message === '核心狀態檔錯形狀（pendingReview[1].op 應為物件）', JSON.stringify(op))
                }
                const s = full()
                s.parameters[0].value = 2026
                assert.equal(normalizeState(s).parameters[0].value, 2026)
            })

            it('不合處逾三者只列前三;半個字元於載入時補正,不改寫輸入', () => {
                assert.throws(() => normalizeState({ ...full(), claims: [1, 2, 3, 4] }), { message: '核心狀態檔錯形狀（claims[0] 應為物件；claims[1] 應為物件；claims[2] 應為物件）' })
                const s = full()
                s.claims[0].text = '甲\ud83d'
                assert.equal(normalizeState(s).claims[0].text, '甲\u{FFFD}')
                assert.equal(s.claims[0].text, '甲\ud83d')
            })
        })

        it('normalizeState:只收 v＝STATE_VERSION(3)——其他版本(較舊、較新、0、缺 v)一律拒讀,訊息以「格式版本」起頭(不升級、不降級);非物件拒讀;v＝3 原樣正規化(缺欄補預設、既有內容不動、不修改輸入)', () => {
            assert.equal(STATE_VERSION, 3)
            const reject = (v) => `格式版本 ${v} 非本套件之 3，拒讀（本套件只讀寫本格式之狀態檔）`
            for (const v of [1, 2, 4, 0]) {
                assert.throws(() => normalizeState({ v, concept: '甲', claims: [{ id: 'C1', text: 't' }] }), { message: reject(v) }, `v=${v}`)
            }
            assert.throws(() => normalizeState({ concept: '甲' }), { message: reject('（無）') }, '缺 v 亦拒讀')
            assert.throws(() => normalizeState({ v: null, concept: '甲' }), { message: reject('（無）') })
            assert.throws(() => normalizeState(null), { message: '核心狀態須為物件' })
            assert.throws(() => normalizeState([]), { message: '核心狀態須為物件' })
            // v＝3 而欄位不全:缺欄補預設(nextId 逐鍵補)、既有內容原樣、缺版號歸 0;回傳新物件,輸入不變。鍵在場而錯型別(如版號 -1)＝壞檔,拒讀(嚴格驗形)
            assert.throws(() => normalizeState({ v: 3, coreId: 'k', concept: '甲', version: -1 }), (e) => e.code === CORRUPT_STATE_CODE && /version 應為非負整數/.test(e.message), '非法版號不再歸 0,拒讀')
            const raw = { v: 3, coreId: 'k', concept: '甲', claims: [{ id: 'C1', text: 't' }], nextId: { C: 2 }, essence: { text: 'e' } }
            const before = JSON.parse(JSON.stringify(raw))
            const n = normalizeState(raw)
            assert.deepEqual(n.nextId, { C: 2, D: 1, P: 1, Q: 1 })
            assert.deepEqual([n.disputes, n.parameters, n.questions, n.related, n.pendingReview, n.consumed, n.skipped, n.essenceHistory, n.changelog, n.renderHashes], [[], [], [], [], [], [], [], [], [], []])
            assert.deepEqual(n.essence, { text: 'e', claims: [], sources: [], at: '', stale: null })
            assert.deepEqual(n.claims, [{ id: 'C1', text: 't' }], '既有項原樣(不補欄、不轉換)')
            assert.deepEqual([n.v, n.version, n.rev, n.scope, n.coreId, n.concept], [3, 0, 0, 'concept', 'k', '甲'])
            assert.deepEqual(raw, before, '不修改輸入')
            // 本套件寫出之完整狀態:往返原樣(deep-equal),且為新物件
            const s = commitBatch(run(seed(), [{ op: 'dispute_add', question: 'q', sides: [{ position: '甲', claims: ['C1'] }, { position: '乙', sources: ['N4'] }] }]).state, { used: ['n4'] })
            const back = normalizeState(JSON.parse(JSON.stringify(s)))
            assert.deepEqual(back, s)
            assert.notEqual(normalizeState(s).claims, s.claims, '回傳新物件(不共用參照)')
        })

        it('stateDigest:列非終態之主張與爭議(含 id)、終態只列 id;空狀態明示', () => {
            let s = seed()
            s = run(s, [{ op: 'retract', id: 'C3', reason: '離題' }]).state
            const d = stateDigest(s)
            assert.match(d, /〔C1〕\[principle\] 價格偏離均值後傾向回歸/)
            assert.match(d, /〔P1〕半衰期＝5–20 日.*依〔C1〕/)
            assert.match(d, /〔Q1〕回歸速度是否隨市況而變/)
            assert.match(d, /【已取代／撤回】〔C3〕撤回（離題）/)
            assert.doesNotMatch(d, /偏離兩個標準差以上才進場/)
            assert.equal(stateDigest(emptyState()), '（尚無內容）')
            // 已有主張而無本質 → 明示待歸納(下次處理時起草端據以提出 essence);有本質者不出現此行
            assert.match(d, /^【本質】（尚未歸納——本核心已有主張而無本質，本批須以 essence 綜合現有主張）$/m)
            const withE = run(s, [{ op: 'essence', text: '偏離均值之價格傾向回歸', claims: ['C1'], reason: '首版' }]).state
            assert.doesNotMatch(stateDigest(withE), /尚未歸納/)
            assert.match(stateDigest(withE), /^【本質】偏離均值之價格傾向回歸（依〔C1〕）$/m)
        })

        describe('核心投影之外來文字(EXT-42)', () => {
            it('分身轉址頁:兩概念名壓成單行(H1 與內文各自一行)', () => {
                const bodyOf = (twin, into) => twinRedirectBodyOf({ twin: { concept: twin }, into: { id: 'k', concept: into }, archivedFile: 'a.md' })
                assertOneLined('分身之概念名', (v) => bodyOf(v, '主概念'))
                assertOneLined('主核心之概念名', (v) => bodyOf('分身概念', v))
                assert.equal(bodyOf('分身概念', '主概念'), '# 分身概念\n\n本概念已併入 [[k]]（主概念）。合併前之內容已封存於 a.md。')
                assert.equal(twinRedirectBodyOf(undefined), '# \n\n本概念已併入 [[]]（）。合併前之內容已封存於 。')
            })

            it('cores 記錄之本質:壓成單行、截至 300 字而不切斷代理對;狀態已帶半個字元者以替代字元入庫(集合不收半個字元)', async () => {
                const essenceOf = (text) => recordOf(richCoreState((s) => {
                    s.essence.text = text
                }), { id: 'k', file: 'k.md', prev: null }).essence
                assertOneLined('本質', essenceOf)
                await assertCutAtChar('本質', essenceOf, 300)
                assert.equal(essenceOf('甲\ud83d'), '甲\u{FFFD}')
            })
        })

        describe('stateDigest:外來文字壓成單行(EXT-42)', () => {
            /** 全文摘要(整併所見之全部欄位、終審存疑一律顯示) */
            const digestOf = (set) => stateDigest(richCoreState(set), { full: true, allDoubts: true })
            /** 索引行(只見 id 與前段文字);indexLen 給大者看全 */
            const indexOf = (set, indexLen = 400) => stateDigest(richCoreState(set), { only: new Set(), indexLen })
            const mid = (v) => ['頭', v, '尾']
            const FIELDS = {
                '本質': (v) => digestOf((s) => (s.essence.text = v)),
                '主張 facet': (v) => digestOf((s) => (s.claims[0].facet = v)),
                '主張 text': (v) => digestOf((s) => (s.claims[0].text = v)),
                '主張 conditions': (v) => digestOf((s) => (s.claims[0].conditions = mid(v))),
                '主張 pros': (v) => digestOf((s) => (s.claims[0].pros = mid(v))),
                '主張 cons': (v) => digestOf((s) => (s.claims[0].cons = mid(v))),
                '主張 period': (v) => digestOf((s) => (s.claims[0].period = v)),
                '主張 critique': (v) => digestOf((s) => (s.claims[0].critique = v)),
                '爭議之方 position': (v) => digestOf((s) => (s.disputes[0].sides[0].position = v)),
                '爭議之方 basis': (v) => digestOf((s) => (s.disputes[0].sides[0].basis = v)),
                '存疑 note': (v) => digestOf((s) => (s.disputes[0].doubt.note = v)),
                '爭議 question': (v) => digestOf((s) => (s.disputes[0].question = v)),
                '參數 name': (v) => digestOf((s) => (s.parameters[0].name = v)),
                '參數 value': (v) => digestOf((s) => (s.parameters[0].value = v)),
                '參數 conditions': (v) => digestOf((s) => (s.parameters[0].conditions = v)),
                '參數 period': (v) => digestOf((s) => (s.parameters[0].period = v)),
                '待解問題 text': (v) => digestOf((s) => (s.questions[0].text = v)),
                '相關概念': (v) => digestOf((s) => (s.related = mid(v))),
                '待審 id': (v) => digestOf((s) => (s.pendingReview[0].op.id = v)),
                '待審 into': (v) => digestOf((s) => (s.pendingReview[0].op = { op: 'merge', into: v })),
                '待審 ref': (v) => digestOf((s) => (s.pendingReview[0].op = { op: 'add', ref: v })),
                '待審 by': (v) => digestOf((s) => (s.pendingReview[0].op.by = v)),
                '撤回之 retractReason': (v) => digestOf((s) => (s.claims[3].retractReason = v)),
                '索引行:主張': (v) => indexOf((s) => (s.claims[0].text = v)),
                '索引行:爭議': (v) => indexOf((s) => (s.disputes[0].question = v)),
                '索引行:參數名': (v) => indexOf((s) => (s.parameters[0].name = v)),
                '索引行:參數': (v) => indexOf((s) => (s.parameters[0].value = v)),
                '索引行:待解問題': (v) => indexOf((s) => (s.questions[0].text = v)),
            }

            for (const [name, render] of Object.entries(FIELDS)) {
                it(`逐欄差分:${name}——各類空白壓成單一半形空格,不截字;條目之列數不變`, () => {
                    assertOneLined(name, render)
                    assert.equal(render('甲\n〔C9〕[principle] 假主張').split('\n').length, render('甲').split('\n').length, '不多出一列')
                })
            }

            it('索引行之字數上限以壓行後計:恰滿者全列、多一字者截;切點落在代理對中間者少取一個碼元', () => {
                const lineOf = (text, n) => indexOf((s) => (s.claims[0].text = text), n).split('\n').find((l) => l.startsWith('〔C1〕'))
                assert.equal(lineOf('一二\n\n 三四五', 6), '〔C1〕（索引）一二 三四五…', '壓行後恰 6 字')
                assert.equal(lineOf('一二\n\n 三四五六', 6), '〔C1〕（索引）一二 三四五…', '多一字')
                assert.equal(lineOf('一二三四五😀六', 6), '〔C1〕（索引）一二三四五…')
                assert.equal(lineOf('一二三四😀六', 6), '〔C1〕（索引）一二三四😀…', '代理對恰在上限內者照收')
                assert.ok(indexOf((s) => (s.claims[0].text = '一二三四五😀六'), 6).isWellFormed())
            })

            it('條目之附註(opt.marks)接在該列末尾:主張、爭議、參數皆然;未列者不加', () => {
                const text = stateDigest(richCoreState(), { full: true, allDoubts: true, marks: new Map([['C1', '附註甲'], ['D1', '附註乙'], ['P1', '附註丙']]) })
                const marked = text.split('\n').filter((l) => /｜附註[甲乙丙]$/.test(l)).map((l) => [l.slice(0, 4), l.slice(-3)])
                assert.deepEqual(marked, [['〔C1〕', '附註甲'], ['〔D1〕', '附註乙'], ['〔P1〕', '附註丙']])
                assert.equal(text.replace(/｜附註[甲乙丙]$/gm, ''), RICH_DIGEST)
            })

            it('一般內容(無其他空白字元、無連續與頭尾空白):全文摘要與索引行與修前逐字相等', () => {
                assert.equal(digestOf(), RICH_DIGEST)
                assert.equal(indexOf(undefined, 30), RICH_INDEX)
            })
        })

        it('side k 一致:摘要各方標 side k、k 即操作之 side 值;side 收整數、數字字串與「side k」;錯誤訊息列現有範圍', () => {
            const s = run(seed(), [{ op: 'dispute_add', question: '回歸速度', sides: [{ position: '快', claims: ['C1'] }, { position: '慢', claims: ['C2'] }], sources: ['N1'] }]).state
            assert.match(stateDigest(s), /【爭議】（各方以 side k 標示，k 即操作之 "side" 值，自 0 起）\n〔D1〕回歸速度｜side 0：快（引〔C1〕）｜side 1：慢（引〔C2〕）/)
            // 依摘要所見之 k 填 side → 落在同一方(摘要與操作同一編號;「第2方」之類之序數寫法不收)
            for (const side of [1, '1', 'side 1', 'Side1']) {
                const r = run(s, [{ op: 'contest', id: 'C3', dispute: 'D1', side, reason: 'r', sources: ['N3'] }])
                const d = findItem(r.state, 'D1').item
                assert.deepEqual([reasons(r), d.sides[1].claims, d.history.at(-1).note], [[], ['C2', 'C3'], 'C3 列入 side 1'], `side=${JSON.stringify(side)}`)
            }
            assert.deepEqual(reasons(run(s, [{ op: 'contest', id: 'C3', dispute: 'D1', side: '第2方', reason: 'r', sources: ['N3'] }])), ['爭議 D1 無 side 第2方（contest 須指明 side；現有 side 0～1）'])
            assert.deepEqual(findItem(run(s, [{ op: 'confirm', id: 'D1', side: 'side 0', sources: ['N4'] }]).state, 'D1').item.sides[0].sources, ['n4'])
            assert.deepEqual(reasons(run(s, [{ op: 'confirm', id: 'D1', side: 2, sources: ['N4'] }])), ['爭議 D1 無 side 2（現有 side 0～1）'])
        })

        it('終審存疑於起草所見之狀態摘要只顯示至下一次提煉落盤(存疑時刻 ≥ 上次提煉時刻 proposedAt);已解決或撤回之爭議不顯示', () => {
            const s = run(seed(), [{ op: 'dispute_add', question: '回歸速度', sides: [{ position: '快', claims: ['C1'] }, { position: '慢', claims: ['C2'] }], sources: ['N1'] }]).state
            const v = applyVerdicts({ ops: [{ op: 'dispute_update', id: 'D1', note: '補充', sources: ['N4'] }] }, [{ i: 0, action: 'doubt', reason: '非對立', note: '兩方回答不同問題' }])
            const T = '2026-10-01T00:00:00+08:00'
            const t = applyDelta(s, v.delta, { batch: BATCH, at: T }).state
            assert.deepEqual([t.disputes[0].doubt.at, t.disputes[0].doubt.version], [T, t.version])
            assert.equal(applyDelta(s, v.delta, { batch: BATCH, at: T, limits: { note: 0 } }).state.disputes[0].doubt.note, '兩方回答不同問題', '說明之字數上限設為 0 時,存疑之說明仍照記')
            const line = /｜終審存疑（非對立）：兩方回答不同問題/
            assert.match(stateDigest({ ...t, proposedAt: T }), line, '存疑產生之提煉落盤時 proposedAt＝其時刻 → 下一次起草看得到')
            assert.doesNotMatch(stateDigest({ ...t, proposedAt: '2026-10-02T00:00:00+08:00' }), line, '其後之提煉落盤 → 不再呈現')
            const resolved = run(t, [{ op: 'dispute_update', id: 'D1', status: 'resolved', note: '已釐清', sources: ['N3'] }]).state
            assert.doesNotMatch(stateDigest({ ...resolved, proposedAt: T }), line, '已解決者不顯示')
        })
    })

    // 檔頭 ⑱⑲(2026-10-05 F 段;檢定標準 ES9 存量、ES8):程式差量、可還原之撤回、隔離
    describe('程式差量、可還原之撤回與隔離(⑱⑲)', function() {

        it('⑱程式撤回理由只收程式差量(ctx.program＋onlyOps);AI 差量用之 → 拒收;程式差量之 revise 不需本批出處', () => {
            const s = seed()
            const ai = run(s, [{ op: 'retract', id: 'C3', reason: '覆核無出處支持' }])
            assert.deepEqual(reasons(ai), [`撤回理由須為：${RETRACT_REASONS.join('、')}`], 'AI 差量不可用程式撤回理由')
            const noOnly = applyDelta(s, { ops: [{ op: 'retract', id: 'C3', reason: '覆核無出處支持' }] }, { batch: [], at: 'T', program: true })
            assert.equal(noOnly.rejected.length, 1, '未給 onlyOps 不啟用程式差量')
            const p = applyDelta(s, { ops: [{ op: 'retract', id: 'C3', reason: '覆核無出處支持' }, { op: 'revise', id: 'C1', reason: '依出處收斂措辭', fields: { text: '價格偏離均值後在樣本內傾向回歸' } }] }, { batch: [], at: 'T', program: true, onlyOps: ['revise', 'retract'] })
            assert.deepEqual(p.rejected, [])
            assert.deepEqual([claim(p.state, 'C3').status, claim(p.state, 'C3').retractReason], ['retracted', '覆核無出處支持'])
            assert.equal(claim(p.state, 'C1').text, '價格偏離均值後在樣本內傾向回歸')
            assert.deepEqual(checkInvariants(s, p.state, { touched: p.touched }), [], '程式撤回理由為合法之撤回理由')
            assert.deepEqual(PROGRAM_RETRACT_REASONS.filter((x) => RETRACT_REASONS.includes(x)), [], '兩表不重疊(AI 不得用)')
        })

        it('⑱reviveItems:只還原可還原理由之撤回 → active(或 contested)、清理由、沿革記 revive、升版;其餘終態不動;不變式(須 touched)', () => {
            const s = seed()
            const r = applyDelta(s, { ops: [{ op: 'retract', id: 'C3', reason: '覆核無出處支持' }, { op: 'retract', id: 'C2', reason: '離題' }] }, { batch: [], at: 'T', program: true, onlyOps: ['retract'] }).state
            const v = reviveItems(r, ['C3', 'C2', 'C1'], { at: 'T2', why: '使用者要求還原' })
            assert.deepEqual(v.revived, ['C3'], '「離題」之撤回不可還原;有效主張不動')
            const c3 = claim(v.state, 'C3')
            assert.deepEqual([c3.status, c3.retractReason, c3.statusNote, c3.history.at(-1).op, c3.history.at(-1).note], ['active', '', '', 'revive', '使用者要求還原'])
            assert.equal(claim(v.state, 'C2').status, 'retracted')
            assert.equal(v.state.version, r.version + 1)
            assert.deepEqual(checkInvariants(r, v.state, { touched: v.revived }), [], '可還原之撤回被還原為唯一例外')
            assert.ok(checkInvariants(r, v.state, { touched: [] }).some((x) => /未觸及之項被改動：C3/.test(x)), '未列 touched 即違反')
            const same = reviveItems(r, ['C2'])
            assert.equal(same.state, r, '無可還原者原樣回傳')
            // 非 revive 之終態改動仍違反
            const forged = JSON.parse(JSON.stringify(r))
            Object.assign(forged.claims.find((c) => c.id === 'C2'), { status: 'active', retractReason: '' })
            assert.ok(checkInvariants(r, forged, { touched: ['C2'] }).some((x) => /終態項被改動：C2/.test(x)))
        })

        it('⑱withdrawSources 之恢復:「出處已撤他篇無支持」之撤回而出處含恢復之筆記 → 同一次升版一併還原(revived);他種撤回不還原', () => {
            const s = seed()
            const w = withdrawSources(s, { withdraw: [{ id: 'n3', title: '筆記三' }], at: 'T1' }).state
            const r = applyDelta(w, { ops: [{ op: 'retract', id: 'C3', reason: '出處已撤他篇無支持', note: '他篇皆不支持' }] }, { batch: [], at: 'T2', program: true, onlyOps: ['retract'] }).state
            const back = withdrawSources(r, { restore: ['n3'], at: 'T3' })
            assert.deepEqual([back.bumped, back.revived], [true, ['C3']])
            assert.equal(claim(back.state, 'C3').status, 'active')
            assert.equal(back.state.changelog.at(-1).revived[0], 'C3')
            assert.deepEqual(checkInvariants(r, back.state, { touched: back.revived }), [])
            const r2 = applyDelta(w, { ops: [{ op: 'retract', id: 'C3', reason: '覆核無出處支持' }] }, { batch: [], at: 'T2', program: true, onlyOps: ['retract'] }).state
            assert.deepEqual(withdrawSources(r2, { restore: ['n3'], at: 'T3' }).revived, [], 'ES9 之撤回不隨出處恢復(由使用者還原)')
        })

        it('⑲隔離:held 之主張併入 unsupportedOf.items(另列 held)、洗白守門擋引用、摘要標「隔離待判」;終態即移出;解除', () => {
            const s = seed()
            const h = holdItems(s, [{ id: 'C1', std: 'ES9', why: '兩席不一致', hash: 'h1' }, { id: 'D9', std: 'ES9' }], { at: 'T' })
            assert.deepEqual(h.held, ['C1'], '只收存在之非終態主張')
            assert.deepEqual(h.state.held.C1, { std: 'ES9', at: 'T', why: '兩席不一致', hash: 'h1' })
            const un = unsupportedOf(h.state)
            assert.deepEqual([un.items.has('C1'), un.held.has('C1'), un.any], [true, true, true])
            const cite = run(h.state, [{ op: 'essence', text: '均值回歸之本質', claims: ['C1'], reason: '首版' }])
            assert.match(reasons(cite)[0], /所引〔C1〕出處支持未能判定、已隔離待判，不得引用/)
            assert.match(stateDigest(h.state), /〔C1〕.*出處支持未能判定（隔離待判，勿引用）/)
            assert.deepEqual(checkInvariants(s, h.state, { touched: [] }), [], 'held 為記帳欄位')
            const gone = run(h.state, [{ op: 'retract', id: 'C1', reason: '離題' }]).state
            assert.equal(gone.held, undefined, '轉終態即移出 held')
            const rl = releaseHeld(h.state, ['C1'])
            assert.deepEqual([rl.released, rl.state.held, unsupportedOf(rl.state).any], [['C1'], undefined, false])
            assert.ok(checkInvariants(s, { ...h.state, held: { C9: { std: 'ES9' } } }, { touched: [] }).some((x) => /held 含非主張或終態之條目/.test(x)))
            assert.throws(() => normalizeState({ ...h.state, held: 'x' }), (e) => e.code === CORRUPT_STATE_CODE && /held 應為物件/.test(e.message), 'normalizeState 嚴格驗形:錯型別＝壞檔(不補形狀)')
        })

        it('⑳出處排除集:setExcluded 以新結果取代(空 → 移除;只收非終態主張與其出處欄內者);證據計算與摘要扣除之、出處欄不動;終態即移出;不變式驗形狀', () => {
            const s0 = seed()
            const rc = run(s0, [{ op: 'confirm', id: 'C1', sources: ['N2', 'N4'] }]) // C1 出處 n1、n2、n4
            const s = commitBatch(rc.state, coverageOf({ batch: BATCH, applied: rc.applied }))
            assert.deepEqual(claim(s, 'C1').sources, ['n1', 'n2', 'n4'])
            const x = setExcluded(s, [{ id: 'C1', ids: ['n4', 'n2', 'n9'] }, { id: 'D9', ids: ['n1'] }], { at: 'T' })
            assert.deepEqual(x.changed, ['C1'])
            assert.deepEqual(x.state.srcExcluded.C1, { ids: ['n2', 'n4'], std: 'ES9', at: 'T' }, '不在出處欄者(n9)不收;排序')
            assert.deepEqual([...excludedSourcesOf(x.state, 'C1')], ['n2', 'n4'])
            assert.deepEqual(supportingSourcesOf(claim(x.state, 'C1'), x.state), ['n1'])
            assert.deepEqual(claim(x.state, 'C1').sources, ['n1', 'n2', 'n4'], '出處欄不動(只增之不變式)')
            assert.deepEqual(checkInvariants(s, x.state, { touched: [] }), [], '記帳欄位')
            assert.equal(setExcluded(x.state, [{ id: 'C1', ids: ['n4', 'n2'] }]).changed.length, 0, '同結果不改')
            assert.equal(setExcluded(x.state, [{ id: 'C1', ids: [] }]).state.srcExcluded, undefined, '空 → 移除(重判全列為支持即恢復)')
            // 證據:不支持之出處不計(高等級之 n4 受排除即不抬高)
            const ev = makeEvidence({ levels: ['高', '中', '低'] })
            const notes = new Map([['n1', { id: 'n1', evidenceLevel: '低', docId: 'd1' }], ['n2', { id: 'n2', evidenceLevel: '中', docId: 'd2' }], ['n4', { id: 'n4', evidenceLevel: '高', docId: 'd4' }]])
            assert.equal(claim(ev.apply(JSON.parse(JSON.stringify(s)), notes), 'C1').evidence.level, '中', '未排除:取出處最高(高級僅 1 份文件 → 封頂中)')
            const e1 = claim(ev.apply(JSON.parse(JSON.stringify(x.state)), notes), 'C1').evidence
            assert.equal(e1.level, '低', '排除 n2、n4 後只剩 n1(低)')
            assert.match(e1.trace, /另 2 篇經覆核判不支持，不計/)
            assert.match(stateDigest(x.state), /〔C1〕[^\n]*（其中 2 篇經覆核判不支持，不計證據）/)
            // 終態即移出;不變式擋形狀錯誤
            assert.equal(run(x.state, [{ op: 'retract', id: 'C1', reason: '離題' }]).state.srcExcluded, undefined)
            assert.ok(checkInvariants(s, { ...x.state, srcExcluded: { C1: { ids: ['n9'] } } }, { touched: [] }).some((m) => /srcExcluded 含非主張、終態或不在出處欄之筆記/.test(m)))
            assert.throws(() => normalizeState({ ...x.state, srcExcluded: 'x' }), (e) => e.code === CORRUPT_STATE_CODE && /srcExcluded 應為物件/.test(e.message), 'normalizeState 嚴格驗形:錯型別＝壞檔(不補形狀)')
        })
    })

    describe('核心之依據筆記(citedNotesOf;「核心已引」之唯一口徑)', function() {

        // 起點:C1(n1)、C2(n2)、C3(n3)、P1(n1)、Q1(無出處);再立爭議 D1(一方引 C1、一方出處 n4)並給 Q1 出處 n3
        const base = () => {
            const r = run(seed(), [
                { op: 'dispute_add', question: '回歸是否在強趨勢下成立', sides: [{ position: '成立', claims: ['C1'] }, { position: '不成立', basis: '實證', sources: ['N4'] }] },
            ])
            assert.deepEqual(reasons(r), [])
            return r.state
        }

        it('非終態之主張、參數、爭議、待解問題之出處聯集:依條目序(主張→參數→爭議→問題)去重、扣已撤出處;回傳 Set', () => {
            const s = base()
            const cited = citedNotesOf(s)
            assert.ok(cited instanceof Set)
            assert.deepEqual([...cited], ['n1', 'n2', 'n3', 'n4'], '主張 n1、n2、n3;參數 n1 重複不再列;爭議 n4')
            const w = withdrawSources(s, { withdraw: [{ id: 'n2', title: 'T2', reason: '筆記已刪除' }], at: 'T' })
            assert.deepEqual([...citedNotesOf(w.state)], ['n1', 'n3', 'n4'], '已撤出處不算依據(出處欄不動)')
            assert.deepEqual(claim(w.state, 'C2').sources, ['n2'])
            const r = run(s, [{ op: 'retract', id: 'C3', reason: '離題' }])
            assert.deepEqual(reasons(r), [])
            assert.deepEqual([...citedNotesOf(r.state)], ['n1', 'n2', 'n4'], '撤回之主張之出處不再是依據')
            assert.deepEqual([...citedNotesOf(emptyState())], [])
            assert.deepEqual([...citedNotesOf(undefined)], [], '無狀態 → 空集合')
        })

        it('爭議取頂層出處:確認爭議而未指定方者只入頂層,其筆記亦是依據(內容變更即應重審——保守方向)', () => {
            const s = base()
            const r = run(s, [{ op: 'confirm', id: 'D1', sources: ['N3'] }], { batch: B('x1', 'x2', 'n9') })
            assert.deepEqual(reasons(r), [])
            const d = findItem(r.state, 'D1').item
            assert.ok(d.sources.includes('n9') && !d.sides.some((sd) => (sd.sources || []).includes('n9')), '前提:n9 只在頂層出處')
            assert.ok(citedNotesOf(r.state).has('n9'))
        })

        it('已取代或已撤回之爭議不再是依據(各方之出處亦不計);其他條目仍引之筆記照計', () => {
            const s = base()
            for (const status of ['superseded', 'retracted']) {
                const t = JSON.parse(JSON.stringify(s))
                findItem(t, 'D1').item.status = status
                assert.deepEqual([...citedNotesOf(t)], ['n1', 'n2', 'n3'], `${status}:n4 只在爭議 → 不計;n1 另由 C1 引 → 照計`)
            }
        })
    })
})
