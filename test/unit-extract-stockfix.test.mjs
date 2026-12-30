// unit-extract-stockfix.test.mjs — 核心之存量處置:coreFixOf 之直接案、預演／套用／連鎖斷言／回退、修不了者之登錄、已不再違反者之結案、
//   邊庫快照之連鎖處理器、處置帳之讀法
//
// 規格來源:standards/coreStockFix 與 standards/stockFix 之檔頭與 JSDoc;每條斷言之訊息標明所對之規格句。
// 執行:自套件根 node <mocha> test/unit-extract-stockfix.test.mjs(暫存落 test/_tmp/extract-stockfix-<pid>〔tmpRoot〕,測完即刪〔removeRoots〕;不連網、不開埠)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { memStore, STOCK_LEDGER_FILE, silentLog } from './tools/captureForTest.mjs'
import { stockLedgerRowsOf } from '../src/core/capturePackage.mjs'
import { seedCore, readState, ANN } from './tools/extractKit.mjs'
import { tmpRoot, removeRoots, PKG_ROOT } from './tools/extractTestKit.mjs'
import { applyEdgeStockFix, planEdgeStockFix, rollbackEdgeStockFix } from './tools/relateForTest.mjs'
import { coreVersionsByProvenance } from '../src/ops/coreVersionsByProvenance.mjs'
import { writeMd, readMd } from '../src/core/summarizePackage.mjs'
import { createRelateDomain } from '../src/core/relatePackage.mjs'
import { createExtractDomain } from '../src/domain/extractDomain.mjs'
import { createCoreStore, coreAuxDirs } from '../src/stores/coreStore.mjs'
import { EXTRACT_HOLD_NEXT, extractHoldDeadlineOf } from '../src/stores/extractHolds.mjs'
import { coreFixOf, CORE_FIX_STDS, stateFingerprintOf } from '../src/standards/coreStockFix.mjs'
import { edgeSigOf, edgeSnapshotOf, EDGE_SEEN_FILE, relationEventsOf } from '../src/standards/relationImpact.mjs'
import {
    planCoreStockFix, applyCoreStockFix, verifyCoreStockChain, readCoreStockLedger, rollbackCoreStockFix, edgeSeenSyncOf,
    CORE_FIX_STDS as FIX_FROM_STOCK, STOCK_STDS,
} from '../src/standards/stockFix.mjs'

let TMP = ''
const AT = '2026-10-11T09:00:00+08:00'
const AT2 = '2026-10-11T10:00:00+08:00'
const clockAt = (iso) => ({ iso8: () => iso, stamp8: () => iso.replace(/\D/g, '').slice(0, 14), date8: () => iso.slice(0, 10) })
const DOMAIN = createExtractDomain({})
const REL = createRelateDomain({})
const clone = (v) => JSON.parse(JSON.stringify(v))

/** 甲:C1 簡體、爭議 D1 之一方簡體、本質簡體(ES3);已見衝突 e1 未處置(ES5)、e2 由 D1 兩方處置、e3 已交 RS4 */
function stateA() {
    const B = ['n1', 'n2', 'n3'].map((id, k) => ({ code: `N${k + 1}`, id }))
    const s = seedCore({
        coreId: 'core-a', concept: '甲', batch: B, at: '2026-10-01T00:00:00+08:00',
        ops: [
            { op: 'add', kind: 'rule', text: '成本會侵蝕收益', basis: '實證', sources: ['N1'], ...ANN },
            { op: 'add', kind: 'rule', text: '長期才出現', basis: '實證', sources: ['N2'], ...ANN },
            { op: 'add', kind: 'rule', text: '丙之規則', basis: '實證', sources: ['N3'], ...ANN },
            { op: 'dispute_add', question: '是否持續', sides: [{ position: '持續', claims: ['C1'] }, { position: '會反轉', basis: '實證', sources: ['N2'] }] },
            { op: 'essence', text: '成本會侵蝕收益', claims: ['C1'], reason: '首版' },
        ],
    })
    s.claims[0].text = '成本会侵蚀收益'
    s.disputes[0].sides[1].position = '会反转'
    s.essence.text = '成本会侵蚀收益'
    s.seenConflicts = ['e1', 'e2', 'e3']
    return s
}
const simple = (coreId, concept) => seedCore({ coreId, concept, batch: [{ code: 'N1', id: 'n1' }], at: '2026-10-01T00:00:00+08:00', ops: [{ op: 'add', kind: 'rule', text: `${concept}之規則`, basis: '實證', sources: ['N1'], ...ANN }, { op: 'essence', text: `${concept}之本質`, claims: ['C1'], reason: '首版' }] })

let seq = 0
function mkEnv(o = {}) {
    const dir = `${TMP}/w${++seq}`
    const dirs = { core: `${dir}/core`, coreState: `${dir}/core`, state: `${dir}/state`, notes: `${dir}/notes` }
    for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true })
    const notes = ['n1', 'n2', 'n3'].map((id, k) => {
        const file = `${dirs.notes}/${id}.md`
        writeMd(file, { title: id }, `# ${id}\n\n## 一句話重點\n\n${id} 之重點\n\n## 核心知識\n\n- ${id} 之知識\n`)
        return { id, file, docId: `d${k + 1}`, title: id, evidenceLevel: '中', claimType: '實證研究', extractedAt: AT }
    })
    const store = createCoreStore({ dir: dirs.coreState })
    const put = (id, st) => {
        store.save(id, st, { expectRev: null })
        writeMd(`${dirs.core}/${id}.md`, { concept: st.concept }, `# 核心知識：${st.concept}\n`)
    }
    put('core-a', stateA())
    put('core-b', simple('core-b', '乙'))
    const cores = [
        { id: 'core-a', concept: '甲', version: 9, noteCount: 3, file: `${dirs.core}/core-a.md`, status: 'active' },
        { id: 'core-b', concept: '乙', version: 1, noteCount: 1, file: `${dirs.core}/core-b.md`, status: 'active' },
    ]
    if (o.corrupt) {
        fs.writeFileSync(`${dirs.coreState}/core-c.state.json`, '{壞檔', 'utf8')
        cores.push({ id: 'core-c', concept: '丙', version: 1, file: `${dirs.core}/core-c.md`, status: 'active' })
    }
    const edges = [
        { id: 'e1', from: 'n1', to: 'n3', type: REL.conflictType, reason: 'r' },
        { id: 'e2', from: 'n1', to: 'n2', type: REL.conflictType, reason: 'r' },
        { id: 'e3', from: 'n2', to: 'n3', type: REL.conflictType, reason: 'r' },
    ]
    const holds = o.holds === null ? undefined : memStore(o.holds || [{ id: 'edge:e3:RS4', object: 'edge', oid: 'e3', std: 'RS4', status: 'open', reason: 'r', next: 'n', owner: 'pipeline', since: AT, at: AT, tries: 0, ctx: {} }])
    const stores = { notes: memStore(notes), cores: memStore(cores), relations: memStore(edges), ...(holds ? { holds } : {}) }
    return { dirs, stores, deps: { stores, dirs, domain: DOMAIN, relateDomain: REL, clock: clockAt(AT), log: silentLog }, ledger: path.join(dirs.state, STOCK_LEDGER_FILE) }
}
const derivedFree = (s) => {
    const t = clone(s)
    for (const k of ['claims', 'parameters', 'disputes']) for (const x of t[k] || []) {
        delete x.evidence
        for (const sd of x.sides || []) delete sd.evidence
    }
    return { ...t, rev: undefined, renderHashes: undefined }
}
/** 帳上未回退、未作廢之列(不分套件) */
const readLedgerRows = (file) => stockLedgerRowsOf(file)
const isSeen = (r) => typeof r.seen?.from === 'string' && typeof r.seen?.to === 'string' && r.seen.from !== r.seen.to
const openHold = (object, oid, std) => ({ id: `${object}:${oid}:${std}`, object, oid, std, status: 'open', reason: 'r', next: 'n', owner: 'user', since: AT, at: AT, tries: 0, ctx: {} })

describe('unit-extract-stockfix', function() {

    before(() => {
        TMP = tmpRoot('extract-stockfix')
    })

    after(() => {
        removeRoots([TMP])
    })

    describe('coreFixOf(純函數)', function() {

        it('ES3:非終態條目、爭議之方與本質之簡體只改違規處;[[連結]] 與網址不轉;條目沿革記存量處置、升一版、changelog 記 stock-fix;本質之改寫入本質沿革;終態條目、已撤回之爭議不動', () => {
            const s = stateA()
            s.claims[1].text = '长期才出现[[n2]] https://x.cn/后'
            s.claims.push({ ...clone(s.claims[1]), id: 'C9', text: '已撤回之简体', status: 'retracted', retractReason: '離題', statusNote: '離題' })
            const r = coreFixOf(s, { stds: ['ES3'], at: AT })
            const c = (id) => r.state.claims.find((x) => x.id === id)
            assert.deepEqual([c('C1').text, c('C2').text, r.state.disputes[0].sides[1].position, r.state.essence.text], ['成本會侵蝕收益', '長期才出現[[n2]] https://x.cn/后', '會反轉', '成本會侵蝕收益'])
            assert.equal(c('C9').text, '已撤回之简体', '終態條目不動')
            assert.deepEqual(r.changes.map((x) => [x.std, x.id]), [['ES3', 'C1'], ['ES3', 'C2'], ['ES3', 'D1'], ['ES3', 'essence']])
            assert.match(r.changes.find((x) => x.id === 'D1').what, /sides\[1\]\.position 轉正體/)
            assert.deepEqual([r.state.version, r.bumped, r.touched], [s.version + 1, true, ['C1', 'C2', 'D1']])
            assert.deepEqual([c('C1').history.at(-1).op, r.state.changelog.at(-1).mode, r.state.changelog.at(-1).items], ['stock-fix', 'stock-fix', ['C1', 'C2', 'D1', 'essence']])
            assert.deepEqual(r.state.essenceHistory.at(-1).text, '成本会侵蚀收益', '本質之改寫入本質沿革')
            assert.equal(s.claims[0].text, '成本会侵蚀收益', '不修改輸入')
        })

        it('ES5:已見而無去向之衝突移出已見(不升版);已處置(爭議兩方)與已交 RS4 者留存;未給 conflictEndsOf 者不處置;stds 只給 ES3 者不處置 ES5;無變更者回原物件', () => {
            const s = stateA()
            const ctx = { conflictEndsOf: (id) => ({ e1: ['n1', 'n3'], e2: ['n1', 'n2'], e3: ['n2', 'n3'] })[id] || null, rs4HeldOf: (id) => id === 'e3' }
            const r = coreFixOf(s, { stds: ['ES5'], at: AT, ...ctx })
            assert.deepEqual([r.state.seenConflicts, r.seenRemoved, r.bumped, r.state.version], [['e2', 'e3'], ['e1'], false, s.version])
            assert.match(r.changes[0].what, /衝突（n1 ⇄ n3）移出已見/)
            assert.equal(coreFixOf(s, { stds: ['ES5'] }).changes.length, 0, '未給 conflictEndsOf → 不處置')
            assert.deepEqual(coreFixOf(s, { stds: ['ES3'], ...ctx }).seenRemoved, [], '只給 ES3')
            const clean = simple('core-b', '乙')
            const same = coreFixOf(clean, { at: AT, ...ctx })
            assert.deepEqual([same.state === clean, same.changes], [true, []])
            assert.equal(FIX_FROM_STOCK, CORE_FIX_STDS, '存量處置模組轉出同一實體')
        })
    })

    describe('預演／套用／連鎖斷言／回退', function() {

        it('預演:列出各核心之處置(掃描之違反、修法、計數);ids 只處置所列;limit 為每種修正組合之核心數;不寫任何東西', async () => {
            const env = mkEnv()
            const before = fs.readFileSync(`${env.dirs.coreState}/core-a.state.json`, 'utf8')
            const p = await planCoreStockFix(env.deps, { at: AT })
            assert.deepEqual(p.items.map((x) => [x.object, x.id, x.stds.sort()]), [['core', 'core-a', ['ES3', 'ES5']]])
            assert.deepEqual([p.counts.violations.ES3, p.counts.violations.ES5, Object.entries(p.counts.violations).filter(([k, v]) => v && !['ES3', 'ES5'].includes(k)), p.counts.fixes, p.unfixable, p.resolvable], [3, 1, [], { ES3: 1, ES5: 1 }, [], []], '違反逐條目計(主張、爭議之方、本質),修正逐核心計;範圍為掃描之全部逐件標準,其餘無違反')
            assert.deepEqual(p.stds, STOCK_STDS, '預設範圍＝掃描之逐件判定標準(可修者只 ES3／ES5,其餘之違反列修不了)')
            assert.equal((await planCoreStockFix({ ...env.deps, clock: clockAt('2026-10-12T00:00:00+08:00') })).at, '2026-10-12T00:00:00+08:00', '未給處置時刻者取時鐘')
            assert.deepEqual((await planCoreStockFix(env.deps, { ids: ['core-b'] })).items, [], 'ids')
            assert.deepEqual((await planCoreStockFix(env.deps, { stds: ['ES5', 'XX'] })).stds, ['ES5'], '不認得之標準略過')
            assert.equal(fs.readFileSync(`${env.dirs.coreState}/core-a.state.json`, 'utf8'), before, '預演不寫')
            assert.equal(fs.existsSync(env.ledger), false)
            // limit:同一修正組合(只 ES3)之核心至多 limit 個(依掃描之序)
            const sb = readState(env, 'core-b')
            sb.claims[0].text = '乙之规则'
            fs.writeFileSync(`${env.dirs.coreState}/core-b.state.json`, JSON.stringify(sb), 'utf8')
            const lim = await planCoreStockFix(env.deps, { stds: ['ES3'], limit: 1 })
            assert.deepEqual([lim.items.map((x) => x.id), lim.counts.violations.ES3], [['core-a'], 4])
            assert.deepEqual((await planCoreStockFix(env.deps, { stds: ['ES3'] })).items.map((x) => x.id), ['core-a', 'core-b'])
        })

        it('套用:經核心寫入器落盤(狀態、md、cores 記錄)、即記帳;連鎖斷言無問題;再套用同一計畫 → 現值已不須處置(stale);回退寫回處置前之狀態、附寫回退列,讀帳即排除', async () => {
            const env = mkEnv()
            const original = readState(env, 'core-a')
            const p = await planCoreStockFix(env.deps, { at: AT })
            const rows = []
            const r = await applyCoreStockFix(env.deps, p, { at: AT, onRow: (x) => rows.push(x) })
            assert.deepEqual([r.counts, r.applied, r.errors, r.stale], [{ ES3: 1, ES5: 1 }, [{ id: 'core-a', stds: ['ES3', 'ES5'] }], [], []])
            const s = readState(env, 'core-a')
            assert.deepEqual([s.claims[0].text, s.seenConflicts, s.version], ['成本會侵蝕收益', ['e2', 'e3'], original.version + 1])
            assert.match(readMd(`${env.dirs.core}/core-a.md`).body, /成本會侵蝕收益/, 'md 重新渲染')
            assert.deepEqual([(await env.stores.cores.get('core-a')).rev, (await env.stores.cores.get('core-a')).version], [s.rev, s.version], 'cores 記錄同步')
            assert.deepEqual([rows.length, r.rows.length, rows[0].object, rows[0].seq, rows[0].before.state.version, path.basename(rows[0].file), rows[0].after], [1, 1, 'core', 0, original.version, 'core-a.md', { rev: s.rev, hash: stateFingerprintOf(s) }], '帳列(先記:after＝預測之版次與內容指紋;seq 精確對應)')
            assert.deepEqual((await verifyCoreStockChain(env.deps, r.rows)).problems, [])
            assert.deepEqual((await applyCoreStockFix(env.deps, p, { at: AT2 })).stale, ['core-a'], '再套用 → stale')
            const led = readCoreStockLedger(env.ledger)
            const rb = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, led)
            assert.deepEqual([rb.restored, rb.accepted, rb.conflicts, rb.errors], [1, 0, [], []])
            assert.deepEqual(derivedFree(readState(env, 'core-a')), derivedFree(original), '寫回處置前之狀態(衍生欄位除外)')
            assert.deepEqual(readCoreStockLedger(env.ledger), [], '已回退之列不再列出')
            // 續作(寫回後、回退列前中斷):內容已回到處置前 → 已完成,不再寫
            const rev = readState(env, 'core-a').rev
            const again = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, r.rows)
            assert.deepEqual([again.restored, again.conflicts, again.errors, readState(env, 'core-a').rev], [1, [], [], rev])
        })

        it('產出鏈(EXT-39;stage standards-fix):套用寫入之 changelog 該筆(mode stock-fix)帶 produced——單一形(seat／provider 皆 null、無 promptFp／steps)、stamp 依 opt.stamp(輪次內給、輪次外 null)、at＝套用時刻;stamp 不合式即拋且未寫入未記帳;只移出已見(不升版)者不寫 changelog;依產出鏈取回該版(stage 選得到、provider 選不到)', async () => {
            const KEYS = ['v', 'stamp', 'stage', 'seat', 'provider', 'pkg', 'at']
            const PKG = `w-knowledge-extract@${JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8')).version}`
            const STAMP_A = '20261108150000'
            // 輪次內(給 opt.stamp)
            const env = mkEnv()
            const r = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps, { at: AT }), { at: AT, stamp: STAMP_A })
            assert.deepEqual(r.errors, [])
            const s = readState(env, 'core-a')
            const e = s.changelog.at(-1)
            assert.deepEqual([e.mode, e.version, e.at], ['stock-fix', s.version, AT], '前提:存量處置升版並寫一筆 stock-fix')
            assert.deepEqual(Object.keys(e.produced), KEYS, '規格 §2.1 單一形')
            assert.deepEqual([e.produced.v, e.produced.stamp, e.produced.stage, e.produced.seat, e.produced.provider, e.produced.pkg, e.produced.at], [1, STAMP_A, 'standards-fix', null, null, PKG, AT])
            // 輪次外(未給 opt.stamp):stamp 為 null
            const env2 = mkEnv()
            await applyCoreStockFix(env2.deps, await planCoreStockFix(env2.deps, { at: AT }), { at: AT })
            assert.deepEqual(Object.keys(readState(env2, 'core-a').changelog.at(-1).produced), KEYS)
            assert.equal(readState(env2, 'core-a').changelog.at(-1).produced.stamp, null)
            // stamp 不合式:寫入前即拋(狀態檔不動、不記帳)
            const env3 = mkEnv()
            const plan3 = await planCoreStockFix(env3.deps, { at: AT })
            const file3 = `${env3.dirs.coreState}/core-a.state.json`
            const before3 = fs.readFileSync(file3, 'utf8')
            await assert.rejects(() => applyCoreStockFix(env3.deps, plan3, { at: AT, stamp: 'BADSTAMP' }), (x) => /invalid o\.stamp/.test(x.message) && !x.message.includes('BADSTAMP'))
            assert.deepEqual([fs.readFileSync(file3, 'utf8') === before3, fs.existsSync(env3.ledger)], [true, false], '未寫入、未記帳')
            // 只移出已見(ES5;不升版)→ 不寫 changelog(無版本可掛產出鏈)
            const env4 = mkEnv()
            const n4 = readState(env4, 'core-a').changelog.length
            const r4 = await applyCoreStockFix(env4.deps, await planCoreStockFix(env4.deps, { at: AT, stds: ['ES5'] }), { at: AT, stamp: STAMP_A })
            assert.deepEqual([r4.errors, r4.applied.length, readState(env4, 'core-a').changelog.length], [[], 1, n4], '只改記帳欄位,不升版、不寫沿革')
            // 依產出鏈取回:stage 選得到該版、起草席成交者選不到、不呼叫 AI(provider null)選得到
            const q = (o) => coreVersionsByProvenance(env.stores, { dirs: env.dirs, ...o })
            assert.deepEqual((await q({ stage: 'standards-fix' })).map((x) => [x.concept, x.version]), [['甲', s.version]])
            assert.deepEqual((await q({ stage: 'standards-fix', stamp: STAMP_A })).map((x) => x.version), [s.version])
            assert.deepEqual((await q({ stage: 'standards-fix', stamp: '20200101000000' })).map((x) => x.version), [])
            assert.deepEqual((await q({ provider: 'stub-d1' })).map((x) => x.version), [], '成交者選不到不呼叫 AI 之版本')
            assert.deepEqual((await q({ provider: null })).map((x) => x.version), [s.version])
        })

        it('回退＝撤銷:其後被改寫(版次≠處置後)→ 衝突、不覆寫、不記回退列(仍列於帳);acceptCurrent 記取代列;核心已不在 → 衝突;缺 after 之列即錯', async () => {
            const env = mkEnv()
            const r = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps, { at: AT }), { at: AT })
            const st = readState(env, 'core-a')
            const later = { ...st, claims: st.claims.map((c, k) => (k ? c : { ...c, text: '其後提煉改寫之主張' })), rev: st.rev + 1 }
            fs.writeFileSync(`${env.dirs.coreState}/core-a.state.json`, JSON.stringify(later), 'utf8')
            const rb = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, r.rows)
            assert.deepEqual([rb.restored, rb.accepted, rb.errors, rb.conflicts], [0, 0, [], [{ id: 'core-a', object: 'core', units: ['狀態（內容指紋 ≠ 處置後之指紋）'] }]])
            assert.deepEqual([readState(env, 'core-a').claims[0].text, readCoreStockLedger(env.ledger).length], ['其後提煉改寫之主張', 1], '不覆寫;仍列於帳')
            const ok = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, r.rows, { acceptCurrent: true })
            assert.deepEqual([ok.restored, ok.accepted, ok.conflicts, readState(env, 'core-a').claims[0].text, readCoreStockLedger(env.ledger)], [0, 1, [], '其後提煉改寫之主張', []], '接受現值:值不動、帳不再列')
            // 狀態檔遺失而上一版在 → 由上一版讀出而尚未修復:拒(不是核心不在);連上一版亦不在 → 核心不在(衝突)
            fs.rmSync(`${env.dirs.coreState}/core-a.state.json`)
            const lost = await rollbackCoreStockFix(env.deps, r.rows)
            assert.deepEqual([lost.conflicts, lost.errors.length], [[], 1])
            assert.match(lost.errors[0].error, /^核心狀態檔不可寫：狀態檔遺失，已由上一版讀出但尚未修復/)
            fs.rmSync(`${coreAuxDirs(env.dirs).prev}/core-a.state.prev.json`)
            assert.deepEqual((await rollbackCoreStockFix(env.deps, r.rows)).conflicts, [{ id: 'core-a', object: 'core', units: ['（核心不在）'] }])
            const bad = await rollbackCoreStockFix(env.deps, [{ ...r.rows[0], after: undefined }])
            assert.deepEqual(bad.errors, [{ id: 'core-a', object: 'core', error: '帳列缺 after（處置後之指紋或版次），無從判定其後是否被改寫' }])
        })

        it('連鎖斷言:核心之版號被他處覆寫 → 回報;內容被他處改寫(指紋變)→ 回報,只升 rev 不報;待判列之登錄不在 → 回報', async () => {
            const env = mkEnv()
            const r = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps, { at: AT }), { at: AT })
            const st = readState(env, 'core-a')
            fs.writeFileSync(`${env.dirs.coreState}/core-a.state.json`, JSON.stringify({ ...st, version: st.version + 5 }), 'utf8')
            assert.match((await verifyCoreStockChain(env.deps, r.rows)).problems[0], /^核心 core-a：版號 \d+ ≠ 處置後應有之 \d+（被他處覆寫？）$/)
            fs.writeFileSync(`${env.dirs.coreState}/core-a.state.json`, JSON.stringify({ ...st, seenConflicts: [...st.seenConflicts, 'e9'] }), 'utf8')
            assert.deepEqual((await verifyCoreStockChain(env.deps, r.rows)).problems, ['核心 core-a：內容指紋 ≠ 帳列之處置後指紋（被他處覆寫？）'], 'ES5 只動已見(不升版)者亦驗得出(指紋含 seenConflicts)')
            fs.writeFileSync(`${env.dirs.coreState}/core-a.state.json`, JSON.stringify({ ...st, rev: st.rev + 1 }), 'utf8')
            await env.stores.cores.replace({ ...(await env.stores.cores.get('core-a')), rev: st.rev + 1 })
            assert.deepEqual((await verifyCoreStockChain(env.deps, r.rows)).problems, [], '只升 rev(投影更新)不報')
            const v = await verifyCoreStockChain(env.deps, [{ at: AT, object: 'hold', id: 'core:core-a:ES3', stds: ['ES3'], before: {}, hold: 'core:core-a:ES3' }])
            assert.deepEqual(v.problems, ['待判 core:core-a:ES3：未登錄'])
        })

        it('修不了者:同一核心同一標準登錄一筆使用者待判(原因列各條、期限與下一步取常數)、記待判列;登錄前以現值重驗(標準,條目)——已不違反之條目不列、全不違反即不登錄(stale);已有未結或已豁免者不重登;未開 holds 集合 → errors;回退只結未結者(其後已豁免者不動)', async () => {
            const env = mkEnv()
            // 甲之 C1 仍簡體(違反)、C2 已正體(不違反);乙之 ES5 無已見衝突可違反 → 全不違反、不登錄;他模組之項略過
            const plan = { items: [], unfixable: [{ id: 'core-a#C1', std: 'ES3', detail: '轉不了甲' }, { id: 'core-a#C2', std: 'ES3', detail: '轉不了乙' }, { id: 'core-b', std: 'ES5', detail: '狀態檔 corrupt' }, { id: 'n1', std: 'SS3', detail: '他模組之項' }] }
            const r = await applyCoreStockFix(env.deps, plan, { at: AT })
            assert.deepEqual([r.held.map((x) => x.key), r.stale], [['core:core-a:ES3'], ['core:core-b:ES5']], '「以現值重驗(標準,條目):已不違反者不列,全不違反即不登錄」')
            const h = await env.stores.holds.get('core:core-a:ES3')
            assert.deepEqual([h.status, h.owner, h.next, h.deadline, h.reason], ['open', 'user', EXTRACT_HOLD_NEXT.coreStock, extractHoldDeadlineOf(AT), '存量修不了（ES3）：〔C1〕轉不了甲'])
            assert.deepEqual(r.rows.map((x) => [x.object, x.id]), [['hold', 'core:core-a:ES3']])
            assert.deepEqual((await applyCoreStockFix(env.deps, plan, { at: AT2 })).alreadyHeld, ['core:core-a:ES3'], '已有未結 → 不重登')
            await env.stores.holds.replace({ ...(await env.stores.holds.get('core:core-a:ES3')), status: 'waived', waivedBy: 'u', ruling: 'r', waivedAt: AT2 })
            const rb = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, r.rows)
            assert.deepEqual([rb.restored, (await env.stores.holds.get('core:core-a:ES3')).status], [1, 'waived'], '回退只結未結者(其後已豁免者不動;回退列仍附寫)')
            const noHolds = mkEnv({ holds: null })
            const e = await applyCoreStockFix(noHolds.deps, { unfixable: [{ id: 'core-a#C1', std: 'ES3', detail: 'x' }] }, { at: AT })
            assert.deepEqual(e.errors, [{ id: 'core-a', object: 'core', error: '未開 holds 集合，修不了之存量未登錄待判' }])
            // 待判列以登錄鍵前綴 core: 認(不限標準):他標準之核心待判列亦為本模組之列
            const foreign = await rollbackCoreStockFix(env.deps, [{ at: AT, object: 'hold', id: 'core:core-a:ES9', stds: ['ES9'], before: { hold: null }, hold: 'core:core-a:ES9' }])
            assert.deepEqual([foreign.restored, foreign.errors], [1, []], '「待判列以 hold 鍵前綴 core: 認,不限 stds」')
        })

        it('先記後寫:帳列先於寫入(after＝預測之版次與內容指紋);寫入失敗而狀態未變 → 附寫作廢列(rollbackOfSeq 精確對應),讀帳即排除、不計已套用', async () => {
            const env = mkEnv()
            const stFile = `${env.dirs.coreState}/core-a.state.json`
            const text0 = fs.readFileSync(stFile, 'utf8')
            // 寫入前他處改動(CAS 失敗):以 cores.get 為鉤(套用於載入之後、寫入之前取記錄)
            const get = env.stores.cores.get
            env.stores.cores.get = async (id) => {
                const s = JSON.parse(fs.readFileSync(stFile, 'utf8'))
                fs.writeFileSync(stFile, JSON.stringify({ ...s, rev: s.rev + 5 }), 'utf8')
                return get(id)
            }
            const r = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps, { at: AT }), { at: AT })
            env.stores.cores.get = get
            assert.deepEqual([r.applied, r.rows.map((x) => [x.object, x.id, x.seq])], [[], [['core', 'core-a', 0]]], '帳列已記(先記)而未套用')
            assert.match(r.errors[0].error, /核心狀態已被他處改動/)
            const lines = fs.readFileSync(env.ledger, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
            assert.deepEqual(lines.map((x) => [x.object, x.id, x.seq, x.rollbackOf, x.rollbackOfSeq, x.voided]), [['core', 'core-a', 0, undefined, undefined, undefined], ['core', 'core-a', undefined, AT, 0, 'write-failed']], '「寫入失敗而狀態未變者附寫作廢列」')
            assert.deepEqual(readCoreStockLedger(env.ledger), [], '作廢列使先記之列不再列於帳')
            assert.equal(JSON.parse(fs.readFileSync(stFile, 'utf8')).rev, JSON.parse(text0).rev + 5, '狀態為他處之值,未被覆寫')
            assert.deepEqual((await verifyCoreStockChain(env.deps, readCoreStockLedger(env.ledger))).problems, [])
        })

        /** 執行期間令 fs 之某函數於合條件時拋 EIO(when 收引數);結束還原 */
        async function faulty(name, when, fn) {
            const real = fs[name]
            fs[name] = (...args) => {
                if (when(...args)) throw Object.assign(new Error('EIO: 注入之故障'), { code: 'EIO' })
                return real.apply(fs, args)
            }
            try {
                return await fn()
            }
            finally {
                fs[name] = real
            }
        }
        const isAt = (a, b) => path.resolve(String(a)) === path.resolve(String(b))
        const rawRows = (env) => fs.readFileSync(env.ledger, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
        const ES3A = { items: [{ object: 'core', id: 'core-a', stds: ['ES3'] }] }

        it('onRow 為呼叫端之日誌出口:拋錯者列入 errors,核心之修正、待判之登錄與結案照常(帳上之列皆為實際發生者)', async () => {
            const onRow = () => {
                throw new Error('日誌出口失敗')
            }
            const wordOf = (object, id) => ({ id, object, error: 'onRow 拋錯（帳列已記，處置照常）：日誌出口失敗' })
            const env = mkEnv({ holds: [openHold('core', 'core-b', 'ES3')] })
            const r = await applyCoreStockFix(env.deps, { ...ES3A, resolvable: [{ key: 'core:core-b:ES3', id: 'core-b', std: 'ES3' }] }, { at: AT, onRow })
            assert.deepEqual([r.applied, r.resolved, r.errors], [[{ id: 'core-a', stds: ['ES3'] }], ['core:core-b:ES3'], [wordOf('core', 'core-a'), wordOf('hold-resolved', 'core:core-b:ES3')]])
            assert.deepEqual([readState(env, 'core-a').claims[0].text, (await env.stores.holds.get('core:core-b:ES3')).status, rawRows(env).some((x) => x.voided)], ['成本會侵蝕收益', 'resolved', false])
            const env2 = mkEnv()
            const h = await applyCoreStockFix(env2.deps, { unfixable: [{ id: 'core-a#C1', std: 'ES3', detail: 'x' }] }, { at: AT, onRow })
            assert.deepEqual([h.held.length, h.errors, (await env2.stores.holds.get('core:core-a:ES3')).status], [1, [wordOf('hold', 'core:core-a:ES3')], 'open'])
            assert.deepEqual((await verifyCoreStockChain(env2.deps, readCoreStockLedger(env2.ledger))).problems, [])
        })

        it('寫入失敗後重讀不到:無從判定是否落地,不作廢而於 errors 寫明;可讀後重跑——已落地者其列仍有效,未落地者作廢舊列(interrupted)另記新列', async () => {
            for (const landed of [true, false]) {
                const env = mkEnv()
                const st = `${env.dirs.coreState}/core-a.state.json`
                let lost = false
                const real = fs.renameSync
                fs.renameSync = (from, to) => {
                    if (!isAt(to, st)) return real.call(fs, from, to)
                    lost = true
                    if (!landed) throw Object.assign(new Error('EIO: 注入之故障'), { code: 'EIO' })
                    return real.call(fs, from, to)
                }
                let first
                try {
                    first = await faulty('readFileSync', (f) => lost && isAt(f, st), () => applyCoreStockFix(env.deps, ES3A, { at: AT }))
                }
                finally {
                    fs.renameSync = real
                }
                assert.deepEqual([first.applied, first.errors.length, first.errors[0].id, first.errors[0].object], [[], 1, 'core-a', 'core'])
                assert.match(first.errors[0].error, /^無法確認是否落地，重跑時判定（狀態檔讀取失敗.*EIO/)
                assert.deepEqual([rawRows(env).length, readCoreStockLedger(env.ledger).length], [1, 1], '不作廢')
                const again = await applyCoreStockFix(env.deps, ES3A, { at: AT2 })
                assert.deepEqual([again.errors, again.stale, again.applied.length], [[], landed ? ['core-a'] : [], landed ? 0 : 1])
                const rows = readCoreStockLedger(env.ledger)
                assert.deepEqual([rows.map((x) => x.at), rawRows(env).filter((x) => x.voided).map((x) => [x.voided, x.rollbackOf])], landed ? [[AT], []] : [[AT2], [['interrupted', AT]]])
                assert.equal(readState(env, 'core-a').claims[0].text, '成本會侵蝕收益')
                assert.equal((await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, rows)).restored, 1)
                assert.equal(readState(env, 'core-a').claims[0].text, '成本会侵蚀收益')
            }
        })

        it('寫入失敗後重讀不到:原因截為 80 字,其後仍附寫入失敗之錯誤碼', async () => {
            const env = mkEnv()
            const st = `${env.dirs.coreState}/core-a.state.json`
            const { renameSync, readFileSync } = fs
            let lost = false
            fs.renameSync = (from, to) => {
                if (!isAt(to, st)) return renameSync.call(fs, from, to)
                lost = true
                throw Object.assign(new Error('EIO: 寫不進'), { code: 'EIO' })
            }
            fs.readFileSync = (f, ...a) => {
                if (lost && isAt(f, st)) throw Object.assign(new Error('長'.repeat(300)), { code: 'EIO' })
                return readFileSync.call(fs, f, ...a)
            }
            let r
            try {
                r = await applyCoreStockFix(env.deps, ES3A, { at: AT })
            }
            finally {
                Object.assign(fs, { renameSync, readFileSync })
            }
            const m = /^無法確認是否落地，重跑時判定（(狀態檔讀取失敗.*?)\.{3}）：(.+)$/.exec(r.errors[0].error)
            assert.deepEqual([r.errors.length, m[1].length], [1, 80], r.errors[0].error)
            assert.match(m[2], /EIO/, '其後為寫入失敗之錯誤碼')
        })

        it('記帳而中斷所留之舊列有多筆者由新到舊逐筆作廢,至現值即其處置後之列為止;他核心之列、無關之壞行不動;作廢寫不進者不記新列', async () => {
            const env = mkEnv()
            const before = readState(env, 'core-a')
            const rowOf = (at, o) => ({ at, object: 'core', id: 'core-a', stds: ['ES3'], file: `${env.dirs.core}/core-a.md`, ...o })
            const side = (s) => ({ rev: s.rev, hash: stateFingerprintOf(s) })
            const older = { ...before, claims: before.claims.map((c, k) => (k ? c : { ...c, text: '更早' })) }
            fs.writeFileSync(env.ledger, [
                rowOf('2026-10-01T00:00:00+08:00', { before: { state: older }, after: side(before) }), // 有效:現值即其處置後
                rowOf('2026-10-02T00:00:00+08:00', { before: { state: before }, after: { rev: 99, hash: 'x' } }),
                rowOf('2026-10-03T00:00:00+08:00', { id: 'core-b', before: { state: before }, after: { rev: 99, hash: 'x' } }),
                '{壞行',
                rowOf('2026-10-04T00:00:00+08:00', { before: { state: before }, after: { rev: 99, hash: 'x' } }),
            ].map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n'))
            const was = fs.readFileSync(env.ledger, 'utf8')
            const stuck = await faulty('openSync', (f, flags) => isAt(f, env.ledger) && String(flags).startsWith('a'), () => applyCoreStockFix(env.deps, ES3A, { at: AT }))
            assert.deepEqual([stuck.applied, stuck.errors.length, fs.readFileSync(env.ledger, 'utf8'), readState(env, 'core-a').claims[0].text], [[], 1, was, '成本会侵蚀收益'])
            const r = await applyCoreStockFix(env.deps, ES3A, { at: AT })
            assert.deepEqual([r.errors, r.applied.length], [[], 1])
            const left = readCoreStockLedger(env.ledger, { allowBad: true }).map((x) => [x.id, x.at])
            assert.deepEqual(left, [['core-a', '2026-10-01T00:00:00+08:00'], ['core-b', '2026-10-03T00:00:00+08:00'], ['core-a', AT]])
        })

        it('一次套用之多個核心各有中斷所留之舊列:逐核心作廢;同一核心列兩次者舊列只作廢一次', async () => {
            const env = mkEnv()
            const itemOf = (id) => ({ object: 'core', id, stds: ['ES3'] })
            fs.writeFileSync(env.ledger, ['core-a', 'core-b'].map((id) => JSON.stringify({ at: '2026-10-01T00:00:00+08:00', object: 'core', id, stds: ['ES3'], file: `${env.dirs.core}/${id}.md`, before: { state: readState(env, id) }, after: { rev: 99, hash: 'x' } })).join('\n') + '\n')
            const r = await applyCoreStockFix(env.deps, { items: ['core-b', 'core-b', 'core-a'].map(itemOf) }, { at: AT })
            assert.deepEqual([r.errors, r.applied.map((x) => x.id), r.stale], [[], ['core-a'], ['core-b', 'core-b']])
            assert.deepEqual(rawRows(env).filter((x) => x.voided).map((x) => [x.id, x.voided]), [['core-b', 'interrupted'], ['core-a', 'interrupted']])
        })

        it('套用時以現值重驗而狀態檔讀不到者:不登錄待判、不結案、不列 stale,逐核心與標準列入 errors;可讀後重跑照常', async () => {
            const env = mkEnv({ holds: [openHold('core', 'core-b', 'ES3')] })
            const plan = {
                unfixable: [{ id: 'core-a#C1', std: 'ES3', detail: '甲' }, { id: 'core-a#C2', std: 'ES3', detail: '乙' }],
                resolvable: [{ key: 'core:core-b:ES3', id: 'core-b', std: 'ES3' }],
            }
            const run = () => applyCoreStockFix(env.deps, plan, { at: AT })
            const r = await faulty('readFileSync', (f) => /core-[ab]\.state\.json$/.test(String(f)), run)
            assert.deepEqual([r.held, r.resolved, r.stale, r.rows], [[], [], [], []])
            assert.deepEqual(r.errors.map((x) => [x.id, x.object]), [['core:core-b:ES3', 'core'], ['core-a', 'core']])
            assert.match(r.errors[0].error, /^待判未結案，留待重跑：核心狀態檔讀取失敗/)
            assert.match(r.errors[1].error, /^ES3 之待判未登錄，留待重跑：核心狀態檔讀取失敗/)
            assert.deepEqual([await env.stores.holds.get('core:core-a:ES3'), (await env.stores.holds.get('core:core-b:ES3')).status], [null, 'open'])
            const again = await run()
            assert.deepEqual([again.held.map((x) => x.key), again.resolved, again.errors], [['core:core-a:ES3'], ['core:core-b:ES3'], []])
        })

        it('連鎖斷言:cores 記錄查無或讀不到、md 不存在、前言無版號或讀不到,皆列入 problems;受檢列數照計;未給 cores 集合者只驗 md', async () => {
            const env = mkEnv()
            const { rows } = await applyCoreStockFix(env.deps, ES3A, { at: AT })
            const { cores } = env.stores
            const md = `${env.dirs.core}/core-a.md`
            const text = fs.readFileSync(md, 'utf8')
            const verify = (stores = {}) => verifyCoreStockChain({ ...env.deps, stores: { ...env.stores, ...stores } }, rows)
            assert.deepEqual(await verify(), { checked: 1, problems: [] }, '前提')
            assert.deepEqual(await verify({ cores: { ...cores, get: async () => null } }), { checked: 1, problems: ['核心 core-a：cores 記錄查無（投影未更新）'] })
            assert.deepEqual(await verify({ cores: { ...cores, get: () => Promise.reject(new Error('EIO 記錄')) } }), { checked: 1, problems: ['核心 core-a：cores 記錄讀不到（EIO 記錄）'] })
            assert.match((await verify({ cores: { ...cores, get: () => Promise.reject(new Error('長'.repeat(500))) } })).problems[0], /^核心 core-a：cores 記錄讀不到（長{160}\.{3}）$/)
            assert.deepEqual(await verify({ cores: undefined }), { checked: 1, problems: [] })
            const unread = await faulty('readFileSync', (f) => isAt(f, md), verify)
            assert.deepEqual([unread.checked, unread.problems.length], [1, 1])
            assert.match(unread.problems[0], /^核心 core-a：md 讀不到（.*EIO/)
            const noFront = { checked: 1, problems: ['核心 core-a：md 不存在或前言無版號（投影未更新）'] }
            fs.writeFileSync(md, '沒有前言之內容')
            assert.deepEqual(await verify(), noFront)
            fs.rmSync(md)
            assert.deepEqual(await verify(), noFront)
            fs.writeFileSync(md, text.replace(/^version: \d+$/m, 'version: 77'))
            assert.match((await verify()).problems[0], /^核心 core-a：md 前言之版號 77 ≠ 狀態 \d+（投影未更新）$/)
        })

        it('回退:舊版帳列沒有內容指紋者以版次比——版次不同而內容又非處置前者為衝突,版次相同者寫回', async () => {
            const env = mkEnv()
            const r = await applyCoreStockFix(env.deps, { items: [{ object: 'core', id: 'core-a', stds: ['ES3'] }] }, { at: AT })
            const rows = r.rows.map((x) => ({ ...x, after: { rev: x.after.rev } }))
            const stFile = `${env.dirs.coreState}/core-a.state.json`
            const st = readState(env, 'core-a')
            const undo = () => rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, rows)
            fs.writeFileSync(stFile, JSON.stringify({ ...st, rev: st.rev + 3 }), 'utf8')
            const no = await undo()
            assert.deepEqual([no.restored, no.errors, no.conflicts], [0, [], [{ id: 'core-a', object: 'core', units: [`狀態（版次 ${st.rev + 3} ≠ 處置後之 ${st.rev}）`] }]])
            fs.writeFileSync(stFile, JSON.stringify(st), 'utf8')
            const rb = await undo()
            assert.deepEqual([rb.restored, rb.errors, rb.conflicts, readState(env, 'core-a').claims[0].text], [1, [], [], '成本会侵蚀收益'])
        })

        it('回退:md 寫至現行記錄所載之路徑,不寫回帳列所載之舊路徑', async () => {
            const env = mkEnv()
            const r = await applyCoreStockFix(env.deps, { items: [{ object: 'core', id: 'core-a', stds: ['ES3'] }] }, { at: AT })
            const rec = await env.stores.cores.get('core-a')
            const moved = `${env.dirs.core}/core-a-moved.md`
            fs.renameSync(rec.file, moved)
            await env.stores.cores.replace({ ...rec, file: moved })
            const rb = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, r.rows)
            const version = Number(/^version: (\d+)$/m.exec(fs.readFileSync(moved, 'utf8'))[1])
            assert.deepEqual([rb.restored, rb.errors, fs.existsSync(rec.file), version], [1, [], false, readState(env, 'core-a').version])
        })

        it('回退:cores 記錄已不在者,md 寫至帳列所載之路徑', async () => {
            const env = mkEnv()
            const { file } = await env.stores.cores.get('core-a')
            const r = await applyCoreStockFix(env.deps, { items: [{ object: 'core', id: 'core-a', stds: ['ES3'] }] }, { at: AT })
            fs.rmSync(file)
            const gone = { ...env.stores, cores: { ...env.stores.cores, get: async () => null } }
            const rb = await rollbackCoreStockFix({ ...env.deps, stores: gone, clock: clockAt(AT2) }, r.rows)
            assert.deepEqual([rb.restored, rb.errors, fs.existsSync(file)], [1, [], true])
        })

        it('回退判準以內容指紋為主:套用後只有投影更新(rev 升、內容不變)仍可回退;寫回前驗形(壞 before 即 errors);md 路徑取現行記錄;連鎖斷言加驗 ES3 重跑無改動與投影版號', async () => {
            const env = mkEnv()
            const r = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps, { at: AT }), { at: AT })
            const stFile = `${env.dirs.coreState}/core-a.state.json`
            const st = readState(env, 'core-a')
            // 投影更新:只升 rev、改渲染雜湊(內容不變)→ 指紋同 → 斷言仍過、回退仍寫回
            fs.writeFileSync(stFile, JSON.stringify({ ...st, rev: st.rev + 3, renderHashes: ['x'] }), 'utf8')
            await env.stores.cores.replace({ ...(await env.stores.cores.get('core-a')), rev: st.rev + 3 })
            assert.deepEqual((await verifyCoreStockChain(env.deps, r.rows)).problems, [], '「投影更新只升 rev、不改指紋」')
            // 連鎖加驗:cores 記錄之版號 ≠ 狀態 → problem;其後寫入簡體 → ES3 重跑有改動 → problem(指紋亦變)
            await env.stores.cores.replace({ ...(await env.stores.cores.get('core-a')), version: st.version + 9 })
            assert.match((await verifyCoreStockChain(env.deps, r.rows)).problems[0], /cores 記錄之版號 \d+ ≠ 狀態 \d+（投影未更新）/)
            await env.stores.cores.replace({ ...(await env.stores.cores.get('core-a')), version: st.version })
            const rb = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, r.rows)
            assert.deepEqual([rb.restored, rb.conflicts, rb.errors], [1, [], []], '「現值仍為該次處置之結果(指紋＝after.hash)才寫回」——投影更新不礙回退')
            assert.equal(readState(env, 'core-a').claims[0].text, '成本会侵蚀收益', '寫回處置前')
            // 壞 before:寫回前驗形 → errors、不寫
            const r2 = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps, { at: AT2 }), { at: AT2 })
            const bad = { ...r2.rows[0], before: { state: { ...r2.rows[0].before.state, claims: 'x' } } }
            const rbBad = await rollbackCoreStockFix(env.deps, [bad])
            assert.deepEqual([rbBad.restored, rbBad.errors.length], [0, 1])
            assert.match(rbBad.errors[0].error, /核心狀態檔錯形狀/)
            assert.equal(readState(env, 'core-a').claims[0].text, '成本會侵蝕收益', '未寫')
            // 缺 after(指紋與版次皆無)即錯
            const noAfter = await rollbackCoreStockFix(env.deps, [{ ...r2.rows[0], after: {} }])
            assert.match(noAfter.errors[0].error, /帳列缺 after（處置後之指紋或版次）/)
        })

        it('已不再違反之未結登錄:預演須以現值重判全為合格才列;套用時再驗一次,仍違反者不結案(stale)', async () => {
            const env = mkEnv({ holds: [openHold('core', 'core-a', 'ES3')] })
            assert.deepEqual((await planCoreStockFix(env.deps, { at: AT })).resolvable, [], '甲仍違反 → 不列')
            const r = await applyCoreStockFix(env.deps, { items: [], unfixable: [], resolvable: [{ key: 'core:core-a:ES3', id: 'core-a', std: 'ES3' }] }, { at: AT })
            assert.deepEqual([r.resolved, r.stale, (await env.stores.holds.get('core:core-a:ES3')).status], [[], ['core:core-a:ES3'], 'open'], '「套用時以現值再驗一次才結案」')
        })

        it('已不再違反之未結登錄:預演列 resolvable(本次掃到之主核心、該標準無違反亦無未能判定者;壞檔之核心不列)、套用結案並記結案列;回退復原為結案前之登錄(其後已被重開者不動)', async () => {
            const env = mkEnv({ corrupt: true, holds: [openHold('core', 'core-b', 'ES3'), openHold('core', 'core-a', 'ES3'), openHold('core', 'core-c', 'ES3'), openHold('core', 'core-d', 'ES3'), openHold('core', 'ghost', 'ES5')] })
            // 丁為乙之同鍵分身(版次較低故非主核心),其狀態本身合格
            createCoreStore({ dir: env.dirs.coreState }).save('core-d', simple('core-d', '乙'), { expectRev: null })
            await env.stores.cores.insertNew([{ id: 'core-d', concept: '乙', version: 0, noteCount: 1, file: `${env.dirs.core}/core-d.md`, status: 'active' }])
            const p = await planCoreStockFix(env.deps, { at: AT })
            assert.deepEqual(p.resolvable, [{ key: 'core:core-b:ES3', id: 'core-b', std: 'ES3' }], '甲仍違反、丙壞檔、丁非主核心、ghost 非現存核心 → 不列')
            const r = await applyCoreStockFix(env.deps, p, { at: AT })
            const h = await env.stores.holds.get('core:core-b:ES3')
            assert.deepEqual([r.resolved, h.status, h.how, r.counts.resolved], [['core:core-b:ES3'], 'resolved', '存量處置重掃已無此違反', 1])
            assert.deepEqual((await verifyCoreStockChain(env.deps, r.rows)).problems, [])
            const rb = await rollbackCoreStockFix({ ...env.deps, clock: clockAt(AT2) }, r.rows.filter((x) => x.object === 'hold-resolved'))
            assert.deepEqual([rb.restored, (await env.stores.holds.get('core:core-b:ES3')).status], [1, 'open'], '回退復原')
        })

        it('四態分流表:由上一版讀出而尚未修復(recovered)者進不了計畫(預演列 unreadable、不列修不了、不登錄待判);套用拒;連鎖斷言報 problem;回退拒;狀態檔與上一版皆不在者回退為核心不在(衝突)', async () => {
            const env = mkEnv()
            // 甲(有違反):主檔弄壞、留上一版(提煉段之附屬目錄)→ recovered:掃描以上一版掃到違反,但不可寫
            const prevDir = coreAuxDirs(env.dirs).prev
            fs.mkdirSync(prevDir, { recursive: true })
            fs.copyFileSync(`${env.dirs.coreState}/core-a.state.json`, `${prevDir}/core-a.state.prev.json`)
            fs.writeFileSync(`${env.dirs.coreState}/core-a.state.json`, '{壞檔', 'utf8')
            const p = await planCoreStockFix(env.deps, { at: AT })
            assert.deepEqual([p.items, p.unfixable, p.unreadable.map((u) => [u.id, u.status]), p.counts.unreadable], [[], [], [['core-a', 'recovered']], 1], '「狀態檔讀不了或尚未修復者進不了計畫:預演另列 unreadable(不列修不了、不登錄待判)」')
            assert.match(p.unreadable[0].why, /^狀態檔毀損，已由上一版讀出但尚未修復（跑一輪提煉段/)
            const r = await applyCoreStockFix(env.deps, { items: [{ object: 'core', id: 'core-a', stds: ['ES3'], changes: [] }] }, { at: AT })
            assert.deepEqual([r.applied, r.held, r.errors.map((e) => [e.id, e.object])], [[], [], [['core-a', 'core']]])
            assert.match(r.errors[0].error, /^核心狀態檔不可寫：狀態檔毀損，已由上一版讀出但尚未修復/, '「不可寫者套用拒」')
            const row = { at: AT, object: 'core', id: 'core-a', stds: ['ES3'], changes: [{ std: 'ES3' }], before: { state: stateA() }, after: { rev: 1 }, file: `${env.dirs.core}/core-a.md` }
            assert.match((await verifyCoreStockChain(env.deps, [row])).problems[0], /^核心 core-a：狀態檔毀損，已由上一版讀出但尚未修復/, '「斷言報 problem」')
            const rb = await rollbackCoreStockFix(env.deps, [row])
            assert.deepEqual([rb.restored, rb.conflicts], [0, []])
            assert.match(rb.errors[0].error, /^核心狀態檔不可寫：狀態檔毀損，已由上一版讀出但尚未修復/, '「回退拒」')
            assert.equal(fs.readFileSync(`${env.dirs.coreState}/core-a.state.json`, 'utf8'), '{壞檔', '預演、套用、斷言、回退皆不動壞檔(修復是提煉段維護之事)')
            // 狀態檔與上一版皆不在 → 核心不在(衝突,可 acceptCurrent)
            fs.rmSync(`${env.dirs.coreState}/core-a.state.json`)
            fs.rmSync(`${prevDir}/core-a.state.prev.json`)
            const gone = await rollbackCoreStockFix(env.deps, [row])
            assert.deepEqual([gone.restored, gone.errors, gone.conflicts], [0, [], [{ id: 'core-a', object: 'core', units: ['（核心不在）'] }]], '「狀態檔與上一版皆不在者為核心不在,衝突」')
        })

        it('回退逐列:他模組之列略過(restored 0、不報錯);處置帳之讀法排除他模組之列與回退列,遇無法解析之列即拋(allowBad 才略過),依 since／at 取列', async () => {
            const env = mkEnv()
            const r = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps, { at: AT }), { at: AT })
            fs.appendFileSync(env.ledger, `${JSON.stringify({ at: AT, object: 'note', id: 'n1', stds: ['SS3'], before: {} })}\n{壞行\n${JSON.stringify({ at: AT, object: 'hold', id: 'note:n1:SS3', stds: ['SS3'], hold: 'note:n1:SS3', before: {} })}\n`, 'utf8')
            assert.throws(() => readCoreStockLedger(env.ledger), /有 1 行無法解析（第 3 行：/)
            assert.deepEqual(readCoreStockLedger(env.ledger, { allowBad: true }).map((x) => x.object), ['core'])
            assert.deepEqual([readCoreStockLedger(env.ledger, { at: AT, allowBad: true }).length, readCoreStockLedger(env.ledger, { since: AT2, allowBad: true }).length], [1, 0])
            const other = await rollbackCoreStockFix(env.deps, [{ at: AT, object: 'note', id: 'n1', stds: ['SS3'], before: {} }])
            assert.deepEqual([other.restored, other.errors], [0, []])
            assert.equal(r.rows.length, 1)
            assert.deepEqual([readCoreStockLedger(undefined), readCoreStockLedger(`${env.ledger}.none`)], [[], []], '無檔回空陣列')
        })
    })

    // 時刻參數須帶時差(抓取套件之判準 msOfTimeTZParam:YYYY-MM-DDTHH:mm:ss[.sss] 加 Z 或 ±hh:mm;使用端第 878 項):
    //   套用之處置時刻於任何讀寫之前驗——期限在最後一段(修不了之登錄)才算,不合者若到該處才拋,前面之核心已改寫、結案已落地
    describe('時刻參數須帶時差', function() {

        /** 資料夾下全部檔之內容(遞迴;鍵為相對路徑) */
        const stateFilesOf = (root, base = root, out = {}) => {
            for (const e of fs.readdirSync(root, { withFileTypes: true })) {
                const f = path.join(root, e.name)
                if (e.isDirectory()) stateFilesOf(f, base, out)
                else out[path.relative(base, f).replace(/\\/g, '/')] = fs.readFileSync(f, 'utf8')
            }
            return out
        }
        /** 套用入口之全部寫入面:核心(狀態／md)、各集合(記錄、待判)、處置帳(在 dirs.state 下) */
        const writeSurfaceOf = (env) => ({ files: stateFilesOf(path.dirname(env.dirs.state)), stores: Object.fromEntries(Object.entries(env.stores).map(([k, s]) => [k, s._dump()])) })
        /** 一次套用觸發全部三段寫入:核心之修正(core-a)、已不再違反之結案(core-b)、修不了之登錄(core-d 之簡體,不在修正之列) */
        const threePhaseEnv = (o = {}) => {
            const env = mkEnv({ holds: [openHold('core', 'core-b', 'ES3')], ...o })
            const sd = simple('core-d', '丁')
            sd.claims[0].text = '丁之规则'
            createCoreStore({ dir: env.dirs.coreState }).save('core-d', sd, { expectRev: null })
            writeMd(`${env.dirs.core}/core-d.md`, { concept: '丁' }, '# 核心知識：丁\n')
            env.stores.cores.replace({ id: 'core-d', concept: '丁', version: 1, noteCount: 1, file: `${env.dirs.core}/core-d.md`, status: 'active' })
            const plan = {
                items: [{ object: 'core', id: 'core-a', stds: ['ES3'] }],
                resolvable: [{ key: 'core:core-b:ES3', id: 'core-b', std: 'ES3' }],
                unfixable: [{ id: 'core-d#C1', std: 'ES3', detail: '轉不了' }],
            }
            return { env, plan }
        }
        /** 各集合之方法呼叫記入 calls(拒收須先於任何讀寫,不只不改寫) */
        const spiedStoresOf = (stores, calls) => Object.fromEntries(Object.entries(stores).map(([k, store]) => [k, new Proxy(store, {
            get: (t, p) => {
                if (typeof t[p] !== 'function') return t[p]
                return (...a) => {
                    calls.push(`${k}.${String(p)}`)
                    return t[p](...a)
                }
            },
        })]))
        const unwritten = async (env, plan, opt, re, msg) => {
            const before = writeSurfaceOf(env)
            const calls = []
            await assert.rejects(() => applyCoreStockFix({ ...env.deps, stores: spiedStoresOf(env.stores, calls) }, plan, opt), re, msg)
            assert.deepEqual(writeSurfaceOf(env), before, `${msg}:任何資料不改寫`)
            assert.deepEqual(calls, [], `${msg}:拒收先於任何集合之讀寫`)
        }

        it('夾具之鑑別力:帶時差之處置時刻下,三段寫入(核心修正、結案、修不了之登錄)確實發生', async () => {
            const { env, plan } = threePhaseEnv()
            const before = writeSurfaceOf(env)
            const r = await applyCoreStockFix(env.deps, plan, { at: AT })
            assert.deepEqual([r.applied.map((x) => x.id), r.resolved, r.held.map((x) => x.key), r.errors], [['core-a'], ['core:core-b:ES3'], ['core:core-d:ES3'], []])
            assert.deepEqual(r.rows.map((x) => x.object), ['core', 'hold-resolved', 'hold'])
            assert.notDeepEqual(writeSurfaceOf(env), before)
        })

        it('省略偏移(及只給日期、寬鬆寫法、代號、非字串)之 opt.at → 於任何讀寫前拒收,任何資料不改寫', async () => {
            const { env, plan } = threePhaseEnv()
            const bad = ['2026-10-11T09:00:00', '2026-10-11', '2026-10-11 09:00:00+08:00', '2026-10-11T09:00:00+0800', '2026-10-11T09:00+08:00', '2026-02-30T09:00:00+08:00', '2026/10/11 09:00:00', 'T0', '  ', 20261011090000, 0, false, {}, new Date('2026-10-11T01:00:00Z'), ['2026-10-11T09:00:00+08:00']]
            for (const at of bad) await unwritten(env, plan, { at }, /^Error: invalid opt\.at: must be a time string with timezone/, `opt.at=${JSON.stringify(at)}`)
        })

        it('未給 opt.at 而 deps.clock.iso8() 不帶時差(或非字串)→ 於任何讀寫前拒收,任何資料不改寫;時鐘回空值取現在(UTC,帶 Z)', async () => {
            const { env, plan } = threePhaseEnv()
            for (const v of ['2026-10-11T09:00:00', '2026-10-11', 12345]) {
                const deps = { ...env.deps, clock: { ...clockAt(AT), iso8: () => v } }
                await unwritten({ ...env, deps }, plan, {}, /^Error: invalid deps\.clock\.iso8\(\): must be/, `iso8()=${JSON.stringify(v)}`)
                await unwritten({ ...env, deps }, plan, { at: '' }, /invalid deps\.clock\.iso8\(\)/, `opt.at='' 視為未給,iso8()=${JSON.stringify(v)}`)
            }
            const r = await applyCoreStockFix({ ...env.deps, clock: { ...clockAt(AT), iso8: () => '' } }, { items: [] }, {})
            assert.match(r.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
        })

        // 核心寫入器另取時鐘值作投影時刻(dirty 標記、筆記之 extractedAt;只寫入、不解讀),故不檢
        it('opt.at 給了者不檢時鐘值:含核心修正之套用照常完成,處置時刻為 opt.at', async () => {
            const { env, plan } = threePhaseEnv()
            const r = await applyCoreStockFix({ ...env.deps, clock: { ...clockAt(AT), iso8: () => '2026-10-11T09:00:00' } }, plan, { at: AT })
            assert.deepEqual([r.at, r.applied.map((x) => x.id), r.errors], [AT, ['core-a'], []])
        })

        it('期限超出年份 9999 者亦於任何讀寫前拒收(RangeError),任何資料不改寫', async () => {
            const { env, plan } = threePhaseEnv()
            await unwritten(env, plan, { at: '9999-12-31T00:00:00+08:00' }, /^RangeError: invalid days/, '期限超出年份')
        })

        it('帶時差之各寫法(±hh:mm、Z、毫秒)照收;undefined／null／空字串之 opt.at 視為未給(取時鐘)', async () => {
            for (const at of ['2026-10-11T09:00:00+08:00', '2026-10-11T01:00:00Z', '2026-10-11T01:00:00.250Z', '2026-10-11T09:00:00.250-05:30']) {
                const { env, plan } = threePhaseEnv()
                const r = await applyCoreStockFix(env.deps, plan, { at })
                assert.deepEqual([r.at, r.errors, r.held.length], [at, [], 1], at)
                assert.equal((await env.stores.holds.get('core:core-d:ES3')).deadline, extractHoldDeadlineOf(at), at)
            }
            for (const at of [undefined, null, '']) {
                const { env } = threePhaseEnv()
                assert.equal((await applyCoreStockFix(env.deps, { items: [] }, { at })).at, AT, `opt.at=${JSON.stringify(at)}`)
            }
        })

        it('opt.at 只讀一次:驗的值即用的值', async () => {
            const { env, plan } = threePhaseEnv()
            let n = 0
            const opt = {
                get at() {
                    n++
                    return n === 1 ? AT : '2026-10-11T09:00:00'
                },
            }
            const r = await applyCoreStockFix(env.deps, plan, opt)
            assert.deepEqual([n, r.at, r.errors], [1, AT, []])
        })

        it('讀處置帳之 since:省略偏移、只給日期、代號即拋 invalid opt.since;帶時差之寫法照篩(以時刻比較);空字串不篩', async () => {
            const { env, plan } = threePhaseEnv()
            await applyCoreStockFix(env.deps, plan, { at: AT })
            for (const since of ['2026-10-11T09:00:00', '2026-10-11', 'T0', 5]) assert.throws(() => readCoreStockLedger(env.ledger, { since }), /^Error: invalid opt\.since/, JSON.stringify(since))
            const n = (since) => readCoreStockLedger(env.ledger, { since }).length
            assert.deepEqual([n('2026-10-11T01:00:00Z'), n('2026-10-11T09:00:00+08:00'), n('2026-10-11T09:00:00.001+08:00'), n(''), n(undefined)], [3, 3, 0, 3, 3])
        })

        it('待判期限之起點(extractHoldDeadlineOf)須帶時差(RangeError)', () => {
            for (const v of ['2026-10-05T10:00:00', '2026-10-05', '', undefined]) assert.throws(() => extractHoldDeadlineOf(v), RangeError, String(v))
            assert.equal(extractHoldDeadlineOf('2026-10-05T10:00:00+08:00'), '2026-11-04T02:00:00.000Z')
        })
    })

    describe('邊庫快照之連鎖處理器(edgeSeenSyncOf)', function() {

        it('字形修正:快照原與舊值同步者換為新值之簽章(回傳之 seen 併入關聯之帳列;回呼之內即寫回,flush 只回報是否寫過);不同步者不動;回退:快照仍為處置所換之值者換回;連鎖斷言比對快照與現值', async () => {
            const env = mkEnv()
            assert.throws(() => edgeSeenSyncOf({}), /edgeSeenSyncOf 需要 dirs\.state/)
            const file = path.join(env.dirs.state, EDGE_SEEN_FILE)
            const before = { id: 'e9', from: 'n1', to: 'n2', type: REL.conflictType, reason: '后来不同', updatedAt: AT }
            const after = { ...before, reason: '後來不同' }
            const other = { id: 'e8', from: 'n1', to: 'n3', type: REL.conflictType, reason: '甲', updatedAt: AT }
            fs.writeFileSync(file, JSON.stringify({ edges: { e9: edgeSigOf(before), e8: 'stale-sig' } }), 'utf8')
            const sync = edgeSeenSyncOf(env.dirs)
            const x = sync.onEdgeFixed(before, after)
            assert.deepEqual(x, { seen: { from: edgeSigOf(before), to: edgeSigOf(after) } })
            assert.equal(sync.onEdgeFixed(other, { ...other, reason: '乙' }), undefined, '不同步者不動')
            assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).edges.e9, edgeSigOf(after), '「兩者皆於回呼之內以磁碟之現值判、逐條原子寫回」')
            const mtime = fs.statSync(file).mtimeMs
            assert.deepEqual(sync.onEdgeFixed(before, after), x, '「同一條邊以同一組值再次呼叫…已換過者回傳同一物件」')
            assert.equal(fs.statSync(file).mtimeMs, mtime, '已換過者不再寫檔')
            assert.deepEqual([sync.flush(), sync.flush()], [true, false], '自上次呼叫以來是否寫過')
            const row = { at: AT, object: 'edge', id: 'e9', stds: ['RS3'], before: { edge: before }, ...x }
            await env.stores.relations.replace(after)
            assert.deepEqual((await verifyCoreStockChain(env.deps, [row])).problems, [], '快照已換簽章')
            sync.onEdgeRolledBack(row)
            assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).edges.e9, edgeSigOf(before), '回退換回')
            assert.deepEqual((await verifyCoreStockChain(env.deps, [row])).problems, ['邊 e9：提煉之邊庫快照未隨字形修正換簽章（下輪會產生「理由已更新」事件）'])
        })

        /** 邊 e1、e2 之理由為簡體、邊庫快照與之同步;關聯之預演與套用所需 */
        async function edgeEnv() {
            const env = mkEnv()
            const { relations } = env.stores
            for (const id of ['e1', 'e2']) await relations.replace({ ...await relations.get(id), reason: `${id} 后来不同` })
            const file = path.join(env.dirs.state, EDGE_SEEN_FILE)
            const old = Object.fromEntries((await relations.select()).map((x) => [x.id, edgeSigOf(x)]))
            fs.writeFileSync(file, JSON.stringify({ edges: old }), 'utf8')
            const deps = { stores: env.stores, domain: REL, dirs: env.dirs, clock: clockAt(AT) }
            const plan = await planEdgeStockFix(deps, { stds: ['RS3'] })
            assert.deepEqual(plan.items.map((x) => x.id).sort(), ['e1', 'e2'], '前提：兩條邊皆可由程式修正')
            const nowSigs = async () => Object.fromEntries((await relations.select()).map((x) => [x.id, edgeSigOf(x)]))
            return { env, deps, plan, file, old, nowSigs, seen: () => JSON.parse(fs.readFileSync(file, 'utf8')).edges }
        }

        it('關聯之套用中止於 flush 之前(未呼叫 flush):已修正之邊其快照皆已落盤,下輪不產生「理由已更新」事件;帳列載明所換之簽章,回退換回亦不待 flush', async () => {
            const { env, deps, plan, old, nowSigs, seen } = await edgeEnv()
            const at = [] // 第二條邊寫入之前,第一條之快照已換
            const sync = edgeSeenSyncOf(env.dirs)
            const r = await applyEdgeStockFix(deps, plan, {
                onEdgeFixed: (b, a) => {
                    const x = sync.onEdgeFixed(b, a)
                    at.push(seen()[b.id] === edgeSigOf(a))
                    return x
                },
            })
            assert.deepEqual([r.errors, at], [[], [true, true]])
            assert.notDeepEqual(seen(), old)
            assert.deepEqual(seen(), await nowSigs())
            const rows = readLedgerRows(env.ledger).filter((x) => x.object === 'edge' && isSeen(x))
            assert.deepEqual(rows.map((x) => x.id).sort(), ['e1', 'e2'])
            assert.deepEqual(await verifyCoreStockChain(env.deps, rows), { checked: 2, problems: [] })
            const back = await rollbackEdgeStockFix(deps, rows, { at: AT2 })
            assert.deepEqual([back.restored, back.errors, back.conflicts], [2, [], []])
            for (const x of rows) edgeSeenSyncOf(env.dirs).onEdgeRolledBack(x)
            assert.deepEqual(seen(), old)
        })

        it('快照一時寫不進者該條列入 errors、快照不變;以同一計畫重跑即補換,帳列亦補記簽章', async () => {
            const { env, deps, plan, file, old, nowSigs, seen } = await edgeEnv()
            const real = fs.renameSync
            let left = 1
            fs.renameSync = (from, to) => {
                if (left > 0 && path.resolve(String(to)) === path.resolve(file)) {
                    left--
                    throw Object.assign(new Error('EIO: 注入之故障'), { code: 'EIO' })
                }
                return real.call(fs, from, to)
            }
            let first
            try {
                first = await applyEdgeStockFix(deps, plan, { onEdgeFixed: edgeSeenSyncOf(env.dirs).onEdgeFixed })
            }
            finally {
                fs.renameSync = real
            }
            assert.equal(first.errors.length, 1)
            assert.match(first.errors[0].error, /EIO/)
            const failed = first.errors[0].id
            assert.deepEqual([seen()[failed] === old[failed], Object.keys(old).filter((id) => seen()[id] !== old[id]).length], [true, 1], '只換成一條')
            const second = await applyEdgeStockFix(deps, plan, { onEdgeFixed: edgeSeenSyncOf(env.dirs).onEdgeFixed })
            assert.deepEqual([second.errors, seen()], [[], await nowSigs()])
            const rows = readLedgerRows(env.ledger).filter((x) => x.object === 'edge')
            assert.deepEqual([rows.map((x) => x.id).sort(), rows.every(isSeen)], [['e1', 'e2'], true])
        })

        it('快照原就是新值而非本模組所換者不回 seen(回退不改掉它);本模組換過者有紀錄,重跑回同一組;回退換回即移除紀錄;較舊之快照(無紀錄)視為沒換過', () => {
            const env = mkEnv()
            const file = path.join(env.dirs.state, EDGE_SEEN_FILE)
            const before = { id: 'e9', from: 'n1', to: 'n2', type: REL.conflictType, reason: '后来不同' }
            const after = { ...before, reason: '後來不同' }
            const [from, to] = [edgeSigOf(before), edgeSigOf(after)]
            const write = (o) => fs.writeFileSync(file, JSON.stringify(o), 'utf8')
            const read = () => JSON.parse(fs.readFileSync(file, 'utf8'))
            const sync = edgeSeenSyncOf(env.dirs)
            for (const swaps of [undefined, {}, [], 'x', { e8: { from, to } }, { e9: { from: '他值', to } }, { e9: { from, to: '他值' } }, { e9: null }]) {
                write({ edges: { e9: to }, swaps })
                const was = fs.readFileSync(file, 'utf8')
                assert.deepEqual([sync.onEdgeFixed(before, after), fs.readFileSync(file, 'utf8')], [undefined, was], JSON.stringify(swaps))
            }
            write({ v: 1, at: AT, edges: { e9: from, e8: '別條' } })
            const x = sync.onEdgeFixed(before, after)
            assert.deepEqual([x, read()], [{ seen: { from, to } }, { v: 1, at: AT, edges: { e9: to, e8: '別條' }, swaps: { e9: { from, to } } }])
            assert.deepEqual(edgeSeenSyncOf(env.dirs).onEdgeFixed(before, after), x, '中止後重跑')
            sync.onEdgeRolledBack({ id: 'e9', ...x })
            assert.deepEqual(read(), { v: 1, at: AT, edges: { e9: from, e8: '別條' } }, '換回且無其他紀錄者不留空欄')
            // 帳列載有 seen 而快照沒有紀錄(舊版所換):照樣換回
            write({ edges: { e9: to }, swaps: { e8: { from: 'a', to: 'b' } } })
            sync.onEdgeRolledBack({ id: 'e9', ...x })
            assert.deepEqual(read(), { edges: { e9: from }, swaps: { e8: { from: 'a', to: 'b' } } })
            // 新舊同簽章者(理由之外之改動)無須換,亦不留紀錄
            assert.deepEqual([sync.onEdgeFixed(before, { ...before, updatedAt: AT2 }), read().swaps.e9], [{ seen: { from, to: from } }, undefined])
        })

        it('提煉段重建快照:換過之值仍為現值者其紀錄照留(其後重跑關聯之處置仍認得),已變或已不在者移除;紀錄不影響差分', () => {
            const edge = (id, reason) => ({ id, from: 'a', to: 'b', type: '延伸深化', reason })
            const edges = [edge('e1', '甲'), edge('e2', '乙'), edge('e3', '丙')]
            const sig = (id) => edgeSigOf(edges.find((x) => x.id === id))
            const swaps = { e1: { from: '舊', to: sig('e1') }, e2: { from: '舊', to: '其後又變' }, e9: { from: '舊', to: 'x' }, e3: null }
            const snap = edgeSnapshotOf(edges, AT, swaps)
            assert.deepEqual([snap.v, snap.at], [1, AT])
            assert.deepEqual([snap.swaps, Object.keys(snap.edges)], [{ e1: swaps.e1 }, ['e1', 'e2', 'e3']])
            for (const none of [undefined, null, {}, [], 'x', { e2: swaps.e2 }]) assert.deepEqual(edgeSnapshotOf(edges, AT, none), edgeSnapshotOf(edges, AT), JSON.stringify(none))
            assert.equal('swaps' in edgeSnapshotOf(edges, AT), false)
            assert.deepEqual(relationEventsOf(snap, [edge('e1', '改')]), relationEventsOf({ ...snap, swaps: undefined }, [edge('e1', '改')]))
        })

        it('快照檔損壞者不換值、不覆寫、不隔離(提煉段下輪處置);沒有快照檔者不建立', async () => {
            const env = mkEnv()
            const file = path.join(env.dirs.state, EDGE_SEEN_FILE)
            const before = { id: 'e9', from: 'n1', to: 'n2', type: REL.conflictType, reason: '后来不同' }
            const sync = edgeSeenSyncOf(env.dirs)
            const run = () => {
                const x = sync.onEdgeFixed(before, { ...before, reason: '後來不同' })
                sync.onEdgeRolledBack({ id: 'e9', seen: { from: 'a', to: 'b' } })
                return [x, sync.flush()]
            }
            assert.deepEqual([run(), fs.existsSync(file)], [[undefined, false], false])
            fs.writeFileSync(file, '{壞', 'utf8')
            assert.deepEqual([run(), fs.readFileSync(file, 'utf8'), fs.readdirSync(env.dirs.state).length], [[undefined, false], '{壞', 1])
            // 可解析而結構不合(另一條邊之簽章非字串)者同樣視為損壞:本條之簽章雖對得上亦不換
            const odd = JSON.stringify({ edges: { e9: edgeSigOf(before), e8: 5 } })
            fs.writeFileSync(file, odd, 'utf8')
            assert.deepEqual([run(), fs.readFileSync(file, 'utf8'), fs.readdirSync(env.dirs.state).length], [[undefined, false], odd, 1])
        })
    })

    describe('同一本帳(關聯與提煉同一時刻各寫其列)', () => {

        it('同一時刻先後由兩套件記帳:序號不重複;回退其中一方之列不使他方之列離帳(兩種先後)', async () => {
            for (const edgeFirst of [true, false]) {
                const env = mkEnv()
                const { relations } = env.stores
                await relations.replace({ ...await relations.get('e1'), reason: '后来不同' })
                const deps = { stores: env.stores, domain: REL, dirs: env.dirs, clock: clockAt(AT) }
                const edges = async () => {
                    const r = await applyEdgeStockFix(deps, await planEdgeStockFix(deps, { stds: ['RS3'] }), { at: AT })
                    assert.deepEqual([r.rows.filter((x) => x.object === 'edge').length, r.errors], [1, []])
                }
                const cores = async () => {
                    const r = await applyCoreStockFix(env.deps, await planCoreStockFix(env.deps), { at: AT })
                    assert.deepEqual([r.rows.filter((x) => x.object === 'core').length > 0, r.errors], [true, []])
                }
                for (const run of edgeFirst ? [edges, cores] : [cores, edges]) await run()
                const all = fs.readFileSync(env.ledger, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
                assert.ok(all.every((x) => x.at === AT && Number.isInteger(x.seq)))
                assert.equal(new Set(all.map((x) => x.seq)).size, all.length, '「同一 at 之各列序號不重複」')
                const listed = () => readLedgerRows(env.ledger).map((x) => `${x.object}:${x.id}:${x.seq}`)
                const edgeRows = listed().filter((x) => x.startsWith('edge:'))
                const coreRows = readCoreStockLedger(env.ledger)
                assert.ok(coreRows.length > 0 && edgeRows.length === 1)
                const back = await rollbackCoreStockFix(env.deps, coreRows, { at: AT2 })
                assert.deepEqual([back.errors, readCoreStockLedger(env.ledger), listed().filter((x) => x.startsWith('edge:'))], [[], [], edgeRows])
            }
        })
    })
})
