// unit-extract-failpaths.test.mjs — 提煉段之失敗／中斷路徑:狀態檔四態於段層、高水位與投影補正之不變式、分身補完、維護失敗之留待、判定小組專步之斷網、並行共寫失敗帳、還原撤回之中斷、手改另存、步 × 到點、失敗帳寫入失敗
//
// 規則出處(逐項;斷言之上一行另標所對應之規則句):
//   ①狀態檔四態(段層):stages/extractChain.mjs mwLoadState 之 JSDoc(短路:壞檔無上一版、修復失敗、非本格式版本、讀取失敗;recovered 立即修復——
//     不留「可讀不可寫」之狀態給其後之落盤)、stores/coreStore.mjs 檔頭【四態分流表只一份】、stores/coreProjection.mjs newCoreIdOf 之註解(壞檔無上一版
//     由選中時之載入隔離並記 ERROR,不以之改種子)、stages/extractMaintain.mjs STATE_REPAIR_FUSE、stages/extractStage.mjs 檔頭【失敗帳】、規則帳本 EXT-25
//   ②高水位:stores/coreProjection.mjs highWater／programWriteProblems 之 JSDoc、mwLoadState 之 JSDoc(狀態比投影舊者 WARN 並保 id 高水位)
//   ③分身補完:stores/coreProjection.mjs settleTwins 之 JSDoc(補完先前中斷之分身;冪等;回傳本次新標記之分身數)
//   ④維護失敗:stages/extractMaintain.mjs finishImpact 之 JSDoc 與 catch 註解、maintainCores 之重設基準註解、stores/rebaseline.mjs rebaselineDone 之 JSDoc、
//     stores/contentCache.mjs 檔頭(派生檔)與 saveNoTopCache 之 JSDoc、規則帳本 EXT-18／EXT-26、logContract.mjs EXTRACT_LOG_MUST_SEE(維護失敗)
//   ⑤四專步之斷網:workflow/aiCall.mjs 檔頭【歸類】②、規則帳本之三原則③、規則帳本鐵則 5／EXT-27、stages/extractChain.mjs mwPass 之註解
//     (專步之失敗另立欄位)與 stopWord、stages/synonymStep.mjs 檔頭
//   ⑥並行共寫:stores/extractLedger.mjs 檔頭【單一共享物件】、stages/extractStage.mjs 檔頭【失敗帳】
//   ⑦還原撤回之中斷:ops/reviveClaims.mjs 檔頭【規則】③序(可續作)與 JSDoc @throws(未落盤;裁示紀錄已寫,待判不動——重跑即續作)
//   ⑧手改另存:stores/coreStore.mjs 檔頭【手改偵測】與 guardManualEdit 之 JSDoc、stores/coreProjection.mjs writeProjections／persistMechanical 之 JSDoc、
//     stages/extractMaintain.mjs redoDirtyProjections 之 JSDoc
//   ⑨步 × 到點:stages/extractStage.mjs 檔頭【時間預算】與【失敗帳】(時間預算截止只記 lastTriedAt)、stages/extractSteps.mjs NO_FAIL_HALTS、
//     stages/extractChain.mjs mwPass 之註解(MODES 之專步不動 tries)
//   ⑩失敗帳寫入失敗:stages/extractSteps.mjs finish() 之註解、logContract.mjs EXTRACT_LOG_MUST_SEE(帳檔寫入失敗)
// 注入手法:狀態檔或帳檔之路徑以目錄占用(讀寫失敗)、集合之替身(spread 既有記憶體集合後覆寫 replace)、AI 替身之回覆函數內於本輪中途建目錄;不改 fs 之方法(唯「標記刪不掉」以 withStuckDirty 只擋標記夾內之刪除,用畢還原)
// 執行:自套件根 node <mocha> test/unit-extract-failpaths.test.mjs(暫存 test/_tmp/extract-failpaths-<pid>,測完即刪;AI 為替身)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import {
    mkEnvIn, runStage, scriptAi, fixedClock, has, readState, ledgerOf, draftAll, codesIn, ANN, doubtOn, addNotes, noteRow, writeNote
} from './tools/extractKit.mjs'
import { DELETION_FILES } from './tools/relateForTest.mjs'
import { QUANT_RULE } from './tools/summarizeForTest.mjs'
import { QUANT_VOCAB } from './tools/quantVocab.mjs'
import { defineMw, slugify, putHold } from '../src/core/capturePackage.mjs'
import { readMd, writeMd } from '../src/core/summarizePackage.mjs'
import { emptyState } from '../src/stores/coreState.mjs'
import { coreWriterOf } from '../src/stores/coreProjection.mjs'
import { coreAuxDirs, coreStoreOf, createCoreStore } from '../src/stores/coreStore.mjs'
import { redoDirtyProjections } from '../src/stages/extractMaintain.mjs'
import { coreLedgerKeyOf } from '../src/stores/extractLedger.mjs'
import { ATTEMPTS_FILE, CONTENT_CACHE_FILE, NO_TOP_CACHE_FILE, EDGE_SEEN_FILE, IMPACT_LEDGER_FILE, REBASELINE_FILE, REGEN_FILE } from '../src/stores/extractFiles.mjs'
import { requestRebaseline } from '../src/stores/rebaseline.mjs'
import { createExtractDomain } from '../src/domain/extractDomain.mjs'
import { SYNONYM_LEDGER_KEY } from '../src/stages/synonymStep.mjs'
import { reviveClaims } from '../src/ops/reviveClaims.mjs'
import { regenCore } from '../src/ops/regenCore.mjs'
import { rollbackCore, ROLLBACK_REFUSED } from '../src/ops/rollbackCore.mjs'
import { EXTRACT_LOG_MUST_SEE } from '../src/logContract.mjs'

let TMP = ''
let mkEnv = null

/** 巡檢之須見字樣(logContract;行內命中即列出) */
const MUST = new RegExp(EXTRACT_LOG_MUST_SEE.join('|'))
/** 到點之判定(兩棒之間問 shouldStop;給了即截止感知) */
const STOP = () => true
/** 判定小組三席皆斷網(調度層標整鏈皆敗且本機網路不通;extractKit 之 scriptAi 之 'netDown') */
const DOWN = Object.freeze({ ck1: 'netDown', ck2: 'netDown', ck3: 'netDown' })
const AT = '2026-10-01T12:00:00+08:00'

/** 一個概念之筆記夾具(id＝前綴＋序號) */
const notesOf = (prefix, concept, n = 3) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, concepts: [concept] }))
/** 核心狀態檔之路徑 */
const stateFileOf = (env, id) => `${env.dirs.coreState}/${id}.state.json`
/** 讀檔(utf8) */
const textOf = (file) => fs.readFileSync(file, 'utf8')
/** 投影未完成之標記(核心 id;排序) */
const dirtyOf = (env) => (fs.existsSync(`${env.dirs.state}/core/dirty`) ? fs.readdirSync(`${env.dirs.state}/core/dirty`).sort() : [])
/** 某集合之某方法改為拋錯之環境(其餘照常;when 未給即每次皆拋) */
const failing = (stores, coll, method, message, when = () => true) => ({
    ...stores,
    [coll]: {
        ...stores[coll],
        [method]: async (...a) => {
            if (when(...a)) throw new Error(message)
            return stores[coll][method](...a)
        },
    },
})
/** 執行 fn 之期間,投影未完成之標記刪不掉(被他行程占用;其餘檔案照常) */
const withStuckDirty = async (fn) => {
    const real = { rmSync: fs.rmSync, unlinkSync: fs.unlinkSync }
    for (const [k, f] of Object.entries(real)) {
        fs[k] = (file, ...a) => {
            if (/[\\/]core[\\/]dirty[\\/]/.test(String(file))) throw Object.assign(new Error('EPERM: 標記被占用'), { code: 'EPERM' })
            return f(file, ...a)
        }
    }
    try {
        return await fn()
    }
    finally {
        Object.assign(fs, real)
    }
}
/** 寫入時驗每一個字串皆無半個字元之集合(真集合 LMDB 之行為:不收者整筆寫不進) */
const strictStores = (stores) => {
    const bad = (v) => (typeof v === 'string' ? !v.isWellFormed() : !!v && typeof v === 'object' && Object.entries(v).some(([k, x]) => !k.isWellFormed() || bad(x)))
    return ['holds', 'checks', 'cores'].reduce((s, k) => failing(s, k, 'replace', 'string contains lone surrogate', (row) => bad(row)), stores)
}
/** 唯一之核心記錄 */
const coreRec = async (env) => (await env.stores.cores.select())[0]
/** 概念之失敗帳鍵 */
const lkey = (concept) => coreLedgerKeyOf({ concept })
/** 判定小組席位(覆核三席;各專步共用) */
const panelSeats = (env) => {
    env.settings.extract.standards.ai = { first: { use: 'ck1' }, second: { use: 'ck2' }, third: { use: 'ck3' } }
}
/** 路徑統一為正斜線(比對用) */
const slash = (p) => String(p).replace(/\\/g, '/')

/** 存量覆核替身:依斷言開頭回裁決(by:{ 開頭: 裁決 });其餘 supported */
const stockCk = (by = {}) => (p) => ({
    checks: [...p.matchAll(/^--- 第(\d+)項（.+?）---\n斷言：(.+)$/gm)].map((m) => {
        const hit = Object.keys(by).find((k) => m[2].startsWith(k))
        return { index: Number(m[1]), verdict: hit ? by[hit] : 'supported', reason: '出處之內容與斷言之關係說明' }
    })
})
/** 爭議覆核替身:每項回 v */
const disputeCk = (v) => (p) => ({ checks: [...p.matchAll(/^--- 第(\d+)項 ---$/gm)].map((m) => ({ index: Number(m[1]), ...v })) })
const OPPOSED = { verdict: 'opposed', reason: '一方說需要預熱一方說可省略' }
/** 同義替身:提議席回空名單;覆核逐項回 same */
const synCk = (p) => (/的同義概念提議員/.test(p) ? { pairs: [] } : { checks: [...p.matchAll(/^--- 第(\d+)項 ---$/gm)].map((m) => ({ index: Number(m[1]), verdict: 'same', reason: '兩者之本質與主張談的是同一件事' })) })
/** 同義之兩個主核心(名稱相近)之筆記 */
const synNotes = () => [...notesOf('s', '最優執行'), ...notesOf('t', '最適執行')]

/** 起草替身:一條主張＋一則爭議(一方只有立場文字)＋本質(終審以 doubtOn 存疑 → 爭議覆核到期) */
const draftDispute = (p) => {
    const [a, b, c] = codesIn(p)
    return {
        ops: [
            { op: 'add', ref: 'x', kind: 'rule', text: '大批次時要預熱', basis: '案例', sources: [a], ...ANN },
            { op: 'dispute_add', question: '預熱是否必要', sides: [{ position: '需要', claims: ['@x'] }, { position: '小資料微調時可省略', conditions: ['小資料微調'], sources: [b] }] },
            { op: 'add', kind: 'rule', text: '看資料量而定', basis: '案例', sources: [c], ...ANN },
            { op: 'essence', text: '預熱是否必要依資料量而定', claims: ['@x'], reason: '首版' },
        ],
        skipped: [],
    }
}
/** 起草替身:同 draftAll 而主張不寫證據性質(推定只及於未寫者) */
const draftPlain = (p) => {
    const out = draftAll(p)
    return { ...out, ops: out.ops.map((op) => (op.op === 'add' ? { ...op, basis: '' } : op)) }
}
/** 起草替身:新增一條並以之取代 C1(終審失敗 → 取代存待審) */
const draftSupersede = (p) => ({
    ops: [{ op: 'add', ref: 'n', kind: 'rule', text: '新主張', basis: '案例', sources: [codesIn(p)[0]], ...ANN }, { op: 'supersede', id: 'C1', by: '@n', reason: '新研究', validPeriod: '較早之研究', sources: [codesIn(p)[0]] }],
    skipped: [{ note: codesIn(p)[1], reason: '離題' }, { note: codesIn(p)[2], reason: '離題' }],
})

/** 寫刪除墓碑(關聯段之明示刪除;提煉讀之以撤出處) */
const tombstone = (env, id) => fs.writeFileSync(path.join(env.dirs.state, DELETION_FILES.tombstones), JSON.stringify({ ids: { [id]: { at: AT, reason: '測試刪除' } } }), 'utf8')

/**
 * 還原撤回之前置:建核心 → 存量覆核撤回「主張 q2」(覆核無出處支持)→ 其 ES9 待判(未結)
 *
 * @param {String} concept 輸入概念名
 * @returns {Promise<Object>} 回傳 { env, rec, q2, file, key, deps, opt }
 */
async function seedRetracted(concept) {
    const env = mkEnv(notesOf('q', concept))
    panelSeats(env)
    await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
    const rec = await coreRec(env)
    env.settings.extract.standards.supportStock.perRun = 10
    await runStage(env, scriptAi({ ck1: stockCk({ '主張 q2': 'insufficient' }), ck2: stockCk({ '主張 q2': 'contradicted' }) }), {}, { clock: fixedClock('2026-10-02') })
    const file = stateFileOf(env, rec.id)
    const q2 = JSON.parse(textOf(file)).claims.find((c) => c.text === '主張 q2')
    assert.deepEqual([q2.status, q2.retractReason], ['retracted', '覆核無出處支持'], '前提:存量覆核撤回')
    // 受檢雜湊取存量覆核所記者:內容未變,與其後裁示所算者相同(缺雜湊者續作時不結案,EXT-43 ⑦)
    const { hash } = await env.stores.checks.get(`claim:${rec.id}:${q2.id}`)
    await putHold(env.stores.holds, { object: 'claim', oid: `${rec.id}:${q2.id}`, std: 'ES9', reason: '相關之未結待判', next: 'n', owner: 'user', ctx: { hash } }, '2026-10-02T12:00:00+08:00')
    const deps = { stores: env.stores, dirs: env.dirs, domain: env.domains.extract, clock: fixedClock('2026-10-03') }
    return { env, rec, q2, file, key: `claim:${rec.id}:${q2.id}`, deps, opt: { core: rec.id, ids: [q2.id], by: '王小明', ruling: '原文第二段即支持此主張' } }
}

describe('unit-extract-failpaths', function() {

    this.timeout(180_000)

    before(() => {
        TMP = tmpRoot('extract-failpaths')
        mkEnv = mkEnvIn(TMP)
    })
    after(() => removeRoots([TMP]))

    // ══════════════════════════ ① 狀態檔四態於段層 ══════════════════════════

    it('①讀取失敗(error 態;狀態檔之路徑被目錄占用):ERROR「狀態檔讀取失敗」、本概念跳過——不呼叫 AI、不覆寫(路徑原樣、md 與記錄不動)、失敗帳 tries＋1、計入失敗', async function () {
        const env = mkEnv(notesOf('r', '讀取態'))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const rec = await coreRec(env)
        const file = stateFileOf(env, rec.id)
        fs.rmSync(file)
        fs.mkdirSync(file)
        const mdBefore = textOf(rec.file)
        await addNotes(env, ['r4', 'r5', 'r6'], ['讀取態'])
        const ai = scriptAi({ draft: draftAll })
        const { report, log } = await runStage(env, ai, {}, { clock: fixedClock('2026-10-02') })
        // mwLoadState「短路:…讀取失敗」;四態分流表 error 態(四態皆否、why 載明「狀態檔讀取失敗」)→ ERROR、本概念跳過、不覆寫
        assert.ok(has(log, /^ERROR 提煉\[讀取態\]：狀態檔讀取失敗（.+）；本概念跳過、不覆寫$/), log.lines.join('\n'))
        // 「本概念跳過」:不呼叫 AI
        assert.equal(ai.calls.length, 0)
        // 「不覆寫」:狀態檔之路徑原樣(仍為目錄)、md 與 cores 記錄不動
        assert.ok(fs.statSync(file).isDirectory())
        assert.equal(textOf(rec.file), mdBefore)
        assert.equal((await env.stores.cores.get(rec.id)).rev, rec.rev)
        // 檔頭【失敗帳】「凡本輪對此核心有嘗試而未落盤皆須落帳…狀態檔損壞／非本格式／遺失…→ tries＋1」(mwLoadState 之載入失敗之落帳:tries、lastTriedAt、lastError)
        const led = ledgerOf(env, lkey('讀取態'))
        assert.deepEqual([led.tries, led.lastTriedAt], [1, '2026-10-02T00:00:00+08:00'])
        assert.match(led.lastError, /^狀態檔讀取失敗（/)
        // extractSteps 檔頭【失敗之計】「各 pass 之未產出計入本核心之失敗;無事可做與截止不計」
        assert.equal(report.detail.failed, 1)
    })

    it('①壞檔無上一版(corrupt 態;無記錄之孤兒狀態檔):選中之載入隔離為 .corrupt-<時戳>、ERROR、本概念跳過(不呼叫 AI、不建記錄與 md)、失敗帳 tries＋1;次輪新核心沿用原 slug(壞檔不改種子)', async function () {
        const concept = '孤兒檔'
        const env = mkEnv(notesOf('o', concept))
        const id = slugify(concept, `core|${concept}`)
        const file = stateFileOf(env, id)
        const bad = '{"v":3,"claims":"壞'
        fs.writeFileSync(file, bad, 'utf8')
        const ai1 = scriptAi({ draft: draftAll })
        const r1 = await runStage(env, ai1, {}, { clock: fixedClock('2026-10-01') })
        // mwLoadState「短路:壞檔無上一版」:隔離(coreStore 檔頭「壞檔隔離(標記 corrupt)」)並 ERROR、本概念跳過、不覆寫
        assert.ok(has(r1.log, /^ERROR 提煉\[孤兒檔\]：狀態檔毀損且無上一版（JSON 解析失敗：.*）；本概念跳過、不覆寫$/), r1.log.lines.join('\n'))
        assert.equal(ai1.calls.length, 0, '「本概念跳過」:不呼叫 AI')
        // 隔離＝改名移開(不刪):封存檔名 <檔名>.<標記>-<時刻>,內容即原壞檔
        assert.equal(fs.existsSync(file), false)
        const archived = `${env.dirs.state}/core/archive/${id}.state.json.corrupt-20261001`
        assert.equal(textOf(archived), bad)
        // 「不覆寫」:不建 cores 記錄、不寫核心 md
        assert.deepEqual([(await env.stores.cores.select()).length, fs.existsSync(`${env.dirs.core}/${id}.md`)], [0, false])
        // 檔頭【失敗帳】「狀態檔損壞…→ tries＋1」
        const led = ledgerOf(env, lkey(concept))
        assert.equal(led.tries, 1)
        assert.match(led.lastError, /^狀態檔毀損且無上一版（/)
        // newCoreIdOf「壞檔無上一版…由選中時之載入隔離並記 ERROR,不以之改種子(否則該概念永遠配到 -1 之 id,原檔隔離後亦不回頭)」
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
        const rec = await coreRec(env)
        assert.equal(rec.id, id)
        assert.deepEqual([readState(env, id).rev, readState(env, id).consumed.length], [1, 3])
        // mwPersistState「落盤成功 → tries 歸零」(選題之失敗帳清除)
        assert.equal(ledgerOf(env, lkey(concept)).tries, 0)
    })

    it('①recovered 於選中之載入(維護段熔斷後未修之核心被選中):立即修復(隔離壞檔、自上一版落盤、投影)再照常提煉——六份壞檔皆還原、無 CAS 錯誤、各核心升版', async function () {
        const concepts = ['甲一', '甲二', '甲三', '甲四', '甲五', '甲六']
        const env = mkEnv(concepts.flatMap((c, k) => notesOf(`f${k}`, c)), { extract: { perRun: 6 } })
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const cores = await env.stores.cores.select()
        assert.equal(cores.length, 6, '前提:六個核心')
        const prevDir = `${env.dirs.state}/core/prev`
        fs.mkdirSync(prevDir, { recursive: true })
        for (const c of cores) {
            fs.copyFileSync(stateFileOf(env, c.id), `${prevDir}/${c.id}.state.prev.json`)
            fs.writeFileSync(stateFileOf(env, c.id), '{"v":3,"claims":"壞', 'utf8')
        }
        await env.stores.notes.insertNew(concepts.map((c, k) => noteRow(env.dirs, { id: `f${k}9`, concepts: [c] })))
        const { report, log } = await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
        // STATE_REPAIR_FUSE「維護段單輪修復＋隔離逾此數即停手、其餘留待下輪」:熔斷須見
        assert.ok(has(log, /^WARN 提煉狀態檔熔斷：本輪已修復或隔離 5 份核心狀態檔（上限 5）/), log.lines.join('\n'))
        // mwLoadState「壞檔或遺失而上一版救得回者立即修復(隔離、高水位、落盤、投影)」:熔斷所留之第六份由選中之載入修復——六個概念各一行還原
        const restored = log.lines.filter((l) => /^WARN 提煉狀態還原\[/.test(l)).map((l) => l.match(/^WARN 提煉狀態還原\[(.+?)\]/)[1])
        assert.deepEqual([...restored].sort(), [...concepts].sort(), log.lines.join('\n'))
        // 「不留可讀不可寫之狀態給其後之落盤(CAS 必撞壞檔)」:無任何 ERROR(CAS、跳過)
        assert.deepEqual(log.lines.filter((l) => /^ERROR /.test(l)), [])
        // 修復後照常提煉:各核心納入新筆記並升版;壞檔皆隔離(不刪)
        for (const [k, c] of cores.entries()) {
            const st = readState(env, c.id)
            assert.ok(st.version === 2 && st.consumed.some((id) => /9$/.test(id)), `${c.concept}:${JSON.stringify([st.version, st.consumed])}`)
            assert.ok(st.rev > c.rev, `${c.id}:rev 延續遞增(${k})`)
        }
        assert.equal(fs.readdirSync(`${env.dirs.state}/core/archive`).filter((f) => /\.state\.json\.corrupt-/.test(f)).length, 6)
        assert.equal(report.detail.updated, 6)
    })

    // ══════════════════════════ ② 高水位 ══════════════════════════

    it('②狀態比投影舊(record.rev > state.rev;如 git 回滾狀態檔):WARN「比投影舊」、以狀態為準重建投影,rev 與 id 計數取高水位——新條目不重用回滾掉之編號', async function () {
        const concept = '高水位'
        const env = mkEnv(notesOf('h', concept))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const id = (await coreRec(env)).id
        const file = stateFileOf(env, id)
        const text1 = textOf(file)
        await addNotes(env, ['h4', 'h5', 'h6'], [concept])
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
        const rec2 = await env.stores.cores.get(id)
        const s1 = JSON.parse(text1)
        const s2 = readState(env, id)
        assert.ok(rec2.rev > s1.rev && s2.claims.length > s1.claims.length, '前提:第二版落盤')
        // 回滾:狀態檔回到第一版(投影仍為第二版)
        fs.writeFileSync(file, text1, 'utf8')
        await addNotes(env, ['h7', 'h8', 'h9'], [concept])
        const { log } = await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-03') })
        // mwLoadState「狀態比投影舊者 WARN 並保 id 高水位」
        assert.ok(has(log, new RegExp(`^WARN 提煉投影補正\\[${concept}\\]：狀態（rev ${s1.rev}）比投影舊（rev ${rec2.rev}），以狀態為準重建投影（回滾後被退掉之版次所用筆記重新待提煉）$`)), log.lines.join('\n'))
        // mwLoadState「磁碟 md 為較新之投影(回滾後):其雜湊記入已知集……否則重建投影時被當手改另存」:較新之投影不是手改
        assert.ok(!has(log, /提煉手改另存/), log.lines.filter((l) => /手改/.test(l)).join('\n'))
        const s3 = readState(env, id)
        // highWater「狀態自較舊來源接續時(.prev 還原、git 回滾)取投影之高水位:rev」——否則同一 rev 在投影與新狀態中指不同內容
        assert.ok(s3.rev > rec2.rev, `${s3.rev} > ${rec2.rev}`)
        // recordOf「所有投影寫入器皆經此」:投影與狀態同步
        assert.equal((await env.stores.cores.get(id)).rev, s3.rev)
        // highWater「…與各前綴之下一個 id——否則同一〔C5〕在投影與新狀態中指不同內容」:回滾後新立之條目不得與第二版之條目同號
        const v1Ids = new Set(s1.claims.map((c) => c.id))
        const v2Ids = new Set(s2.claims.map((c) => c.id))
        const fresh = s3.claims.map((c) => c.id).filter((x) => !v1Ids.has(x))
        assert.ok(fresh.length > 0, '前提:回滾後之一批立了新條目')
        assert.deepEqual(fresh.filter((x) => v2Ids.has(x)), [], `新條目 ${fresh} 不重用第二版之 ${[...v2Ids]}`)
    })

    it('②投影補正違反程式寫入之不變式(programWriteProblems;手造之舊狀態:seen 含未消化之筆記):ERROR「投影補正違反不變式(未落盤)」、不呼叫 AI、狀態檔與記錄不動、失敗帳 tries＋1', async function () {
        const concept = '補正不變式'
        const env = mkEnv(notesOf('v', concept))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const id = (await coreRec(env)).id
        const file = stateFileOf(env, id)
        const s1 = JSON.parse(textOf(file))
        await addNotes(env, ['v4', 'v5', 'v6'], [concept])
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
        const rec2 = await env.stores.cores.get(id)
        // 手造:回滾至第一版且帶一筆未消化筆記之出處版本紀錄(舊資料／手改之殘留)
        s1.seen.ghost = { ...(s1.seen[s1.consumed[0]] || { k: 'k', v: 'v' }) }
        fs.writeFileSync(file, `${JSON.stringify(s1, null, 2)}\n`, 'utf8')
        const textBad = textOf(file)
        await addNotes(env, ['v7', 'v8', 'v9'], [concept])
        const ai = scriptAi({ draft: draftAll })
        const { log } = await runStage(env, ai, {}, { clock: fixedClock('2026-10-03') })
        // programWriteProblems「程式自身之寫入(…高水位補正)…皆為違反——不寫入」;mwLoadState 之 ERROR 字樣(須見「違反不變式」)
        const line = log.lines.find((l) => /投影補正違反不變式/.test(l))
        assert.match(line || '', new RegExp(`^ERROR 提煉\\[${concept}\\]：投影補正違反不變式（未落盤）：.*seen 含未消化之筆記：ghost`), log.lines.join('\n'))
        assert.ok(MUST.test(line), '須見')
        // 「未落盤」:狀態檔逐字不動、cores 記錄不動;本概念不呼叫 AI
        assert.equal(textOf(file), textBad)
        assert.equal((await env.stores.cores.get(id)).rev, rec2.rev)
        assert.equal(ai.calls.length, 0)
        // 檔頭【失敗帳】「凡本輪對此核心有嘗試而未落盤皆須落帳」
        const led = ledgerOf(env, lkey(concept))
        assert.equal(led.tries, 1)
        assert.match(led.lastError, /^投影補正違反不變式：.*seen 含未消化之筆記：ghost/)
    })

    // ══════════════════════════ ③ 分身補完 ══════════════════════════

    it('③分身補完(手造之舊資料／中斷殘留:記錄已標 merged＋mergedInto 而 md 仍為原文、狀態檔未封存):主核心落盤後補做——原文封存、md 改轉址頁、狀態檔封存;不計為本次新標記;冪等', async function () {
        const concept = '分身補完'
        const env = mkEnv(notesOf('t', concept))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const main = await coreRec(env)
        const twinId = 'twin-old'
        const twinFile = slash(`${env.dirs.core}/${twinId}.md`)
        writeMd(twinFile, { concept, type: 'core', version: 1 }, `# 核心知識：${concept}\n\n合併前之原文（舊分身）`)
        createCoreStore({ dir: env.dirs.coreState }).save(twinId, emptyState({ coreId: twinId, concept }), { expectRev: null })
        await env.stores.cores.replace({ id: twinId, concept, scope: 'concept', file: twinFile, version: 1, rev: 1, noteCount: 0, noteIds: [], status: 'merged', mergedInto: main.id, mergedAt: '2026-09-30T00:00:00+08:00', updatedAt: '2026-09-30T00:00:00+08:00', pendingReview: 0 })
        await addNotes(env, ['t4', 't5', 't6'], [concept])
        const r2 = await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
        // settleTwins「並補完先前中斷之分身(mergedInto＝本核心而 md 尚非轉址頁者)」;「前言之機制鍵(type:'redirect'、concept、mergedInto)由本函數寫」
        const md = readMd(twinFile)
        assert.deepEqual([md.front.type, md.front.concept, md.front.mergedInto], ['redirect', concept, main.id])
        assert.match(md.body, new RegExp(`\\[\\[${main.id}\\]\\]`), '轉址頁指向主核心')
        // settleTwins「原 md 封存並改寫轉址頁」:封存檔為合併前之原文;記錄記封存路徑,mergedAt 沿用既有者
        const archived = slash(`${env.dirs.state}/core/archive/${twinId}.md.merged-20261002.md`)
        assert.match(textOf(archived), /合併前之原文（舊分身）/)
        const tw = await env.stores.cores.get(twinId)
        assert.deepEqual([tw.status, tw.mergedInto, tw.mergedAt, slash(tw.archivedFile)], ['merged', main.id, '2026-09-30T00:00:00+08:00', archived])
        // settleTwins「→ 狀態檔封存」:不留在狀態目錄,改名入封存目錄
        assert.equal(fs.existsSync(stateFileOf(env, twinId)), false)
        assert.ok(fs.existsSync(`${env.dirs.state}/core/archive/${twinId}.state.json.merged-20261002`))
        // settleTwins「resolve 回傳本次新標記之分身數」:補完者不是本次新標記
        assert.equal(r2.report.detail.twinsMerged, 0)
        // 「冪等」:再一次主核心落盤 → 已是轉址頁者不再包(封存檔不被轉址頁覆寫、不另封存)
        await addNotes(env, ['t7', 't8', 't9'], [concept])
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-03') })
        assert.match(textOf(archived), /合併前之原文（舊分身）/)
        assert.equal(fs.existsSync(`${env.dirs.state}/core/archive/${twinId}.md.merged-20261003.md`), false)
        assert.equal(readMd(twinFile).front.type, 'redirect')
    })

    // ══════════════════════════ ④ 維護失敗 ══════════════════════════

    it('④關聯影響收尾失敗(finishImpact 之 catch;影響帳之路徑被目錄占用):maintainFailed＋1、WARN「提煉維護失敗[關聯影響收尾]」(須見)、快照不前進;下輪以同一舊快照重算差分並補寫', async function () {
        const env = mkEnv(notesOf('i', '影響收尾'), { extract: { recheck: { relationImpact: true } } })
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const seenFile = `${env.dirs.state}/${EDGE_SEEN_FILE}`
        const snap1 = textOf(seenFile)
        await env.stores.relations.insertNew([{ id: 'e-x', from: 'xx', to: 'yy', type: '互補搭配', reason: '無關', createdAt: AT, updatedAt: AT }])
        const ledgerPath = `${env.dirs.state}/${IMPACT_LEDGER_FILE}`
        fs.mkdirSync(ledgerPath)
        const r2 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-02') })
        // 規則帳本 EXT-26「影響收尾 finishImpact try/catch 留待下輪(WARN「提煉維護失敗[關聯影響收尾]」)」
        const line = r2.log.lines.find((l) => /提煉維護失敗\[關聯影響收尾\]/.test(l))
        assert.match(line || '', /^WARN 提煉維護失敗\[關聯影響收尾\]：/, r2.log.lines.join('\n'))
        assert.ok(MUST.test(line), '須見')
        assert.equal(r2.report.detail.maintainFailed, 1)
        // catch 註解「快照未更新 → 下輪以同一舊快照重算差分」;finishImpact「先帳與留待、後快照——快照寫成即視為本輪事件已交付」
        assert.equal(textOf(seenFile), snap1)
        fs.rmSync(ledgerPath, { recursive: true, force: true })
        const r3 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-03') })
        // 「下輪以同一舊快照重算差分(處置為冪等)」:同一事件再產生一次、此次交付(影響帳有該邊、快照前進)
        assert.deepEqual([r3.report.detail.impactEvents, r3.report.detail.maintainFailed], [1, 0], JSON.stringify(r3.report.detail))
        const rows = textOf(ledgerPath).trim().split('\n').map((l) => JSON.parse(l))
        assert.ok(rows.some((x) => x.edgeId === 'e-x' || (x.edges || []).includes('e-x')), JSON.stringify(rows))
        assert.ok(JSON.parse(textOf(seenFile)).edges['e-x'])
    })

    it('④派生快取寫不進(內容鍵快取、推定判定快取之路徑被目錄占用):WARN「提煉維護失敗[內容鍵快取]」／「[推定判定快取]」(須見),本輪照常提煉', async function () {
        const env = mkEnv(notesOf('c', '快取寫入'))
        fs.mkdirSync(`${env.dirs.state}/${CONTENT_CACHE_FILE}`)
        const r1 = await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        // maintainCores 之 cache.save() 以 try/catch 告警(logContract:「維護失敗」須見)
        const line = r1.log.lines.find((l) => /提煉維護失敗\[內容鍵快取\]/.test(l))
        assert.match(line || '', /^WARN 提煉維護失敗\[內容鍵快取\]：/, r1.log.lines.join('\n'))
        assert.ok(MUST.test(line))
        // contentCache 檔頭「派生檔,缺／壞／版本不符即重建」:寫不進不影響本輪之提煉
        assert.deepEqual([r1.report.detail.updated, r1.report.detail.failed], [1, 0])
        // 推定判定快取(規則開啟之 domain 才讀寫)
        const envN = mkEnv(['p1', 'p2', 'p3'].map((id) => ({ id, concepts: ['推定快取'], caveats: ['無樣本外驗證'] })))
        envN.domains.extract = createExtractDomain({ vocab: { ...QUANT_VOCAB, evidenceRule: QUANT_RULE } })
        fs.mkdirSync(`${envN.dirs.state}/${NO_TOP_CACHE_FILE}`)
        const rN = await runStage(envN, scriptAi({ draft: draftPlain }), {}, { clock: fixedClock('2026-10-01') })
        // saveNoTopCache「派生檔:寫不進只 WARN——下次以 md 重判,不影響本輪之渲染」
        const lineN = rN.log.lines.find((l) => /提煉維護失敗\[推定判定快取\]/.test(l))
        assert.match(lineN || '', /^WARN 提煉維護失敗\[推定判定快取\]：/, rN.log.lines.join('\n'))
        assert.ok(MUST.test(lineN))
        assert.deepEqual([rN.report.detail.updated, rN.report.detail.failed], [1, 0])
    })

    it('④有核心維護失敗(故障注入:證據外掛改主張文字 → 維護寫入違反不變式)→ 重設基準名單中屬該核心之 id 保留至下輪(INFO 載明);修好後下輪處置並刪名單', async function () {
        const concept = '重設保留'
        const env = mkEnv(notesOf('g', concept))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const flag = requestRebaseline(env.dirs, '2026-10-01T18:00:00+08:00', ['g1'])
        assert.equal(slash(flag), slash(`${env.dirs.state}/${REBASELINE_FILE}`), '前提:名單檔之位置')
        const dom = env.domains.extract
        env.domains.extract = {
            ...dom,
            evidence: {
                ...dom.evidence,
                apply: (s, m) => {
                    dom.evidence.apply(s, m); s.claims[0].text = '外掛改寫之文字'
                }
            }
        }
        const r1 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-02') })
        // EXT-18「逐核心 try/catch(WARN「提煉維護失敗[概念]」MUST_SEE)」(前提:本案之維護失敗確實發生)
        assert.ok(has(r1.log, new RegExp(`^WARN 提煉維護失敗\\[${concept}\\]：不變式違反（維護寫入，未落盤）`)), r1.log.lines.join('\n'))
        assert.equal(r1.report.detail.maintainFailed, 1)
        // maintainCores「維護畢只刪已處置之 id(所屬核心維護失敗者保留至下輪)」;rebaselineDone「所屬核心維護失敗者由呼叫端不列入,保留至下輪」
        assert.ok(has(r1.log, /^INFO 提煉重設內容基準（requestRebaseline 之名單 1 篇）：.*；1 篇所屬核心維護失敗，指示保留至下輪$/), r1.log.lines.join('\n'))
        assert.deepEqual(Object.keys(JSON.parse(textOf(flag)).ids), ['g1'])
        env.domains.extract = dom
        const r2 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-03') })
        // rebaselineDone「只刪已處置之 id…(空即刪檔)」
        assert.equal(r2.report.detail.maintainFailed, 0)
        assert.equal(fs.existsSync(flag), false)
    })

    // ══════════════════════════ ⑤ 四專步之斷網 ══════════════════════════

    it('⑤斷網不計(四專步;對稱關聯套件之 R75):爭議 ES14、存量 ES9、失撐 ES8、同義 ES11 之判定小組席皆斷網 → 不計 <mode>Tries／逐項計次、不記檢核紀錄、不登錄待判(不轉使用者)、狀態不落盤;WARN 含「本機網路不通」;下輪照排(未退避)', async function () {
        // ── 爭議覆核(ES14;檢核紀錄記於狀態之 doubtChecks)──
        const envD = mkEnv(notesOf('e', '爭議斷網'), { extract: { standards: { disputeCheck: { perRun: 2, waitDays: 0 } } } })
        panelSeats(envD)
        await runStage(envD, scriptAi({ draft: draftDispute, accept: doubtOn }), {}, { clock: fixedClock('2026-10-01') })
        const recD = await coreRec(envD)
        const textD = textOf(stateFileOf(envD, recD.id))
        const holdsD = (await envD.stores.holds.select()).length
        const rD = await runStage(envD, scriptAi(DOWN), {}, { clock: fixedClock('2026-10-02') })
        // aiCall【歸類】②「斷網:調度層標 netDown——網路問題不算在這一棒頭上(不計失敗、不計次)」;mwPass 之 stopWord(本機網路不通)
        assert.ok(has(rD.log, /^WARN 提煉\[爭議斷網\]：爭議覆核因本機網路不通未完成（本次不套用、不計失敗，下輪再做）$/), rD.log.lines.join('\n'))
        // 三原則③「基礎設施失敗留待、不計失敗、不轉使用者」:專步層之 disputeTries 與逐項之 disputeItemTries 皆不增
        const ledD = ledgerOf(envD, lkey('爭議斷網'))
        assert.deepEqual([ledD?.disputeTries || 0, ledD?.disputeItemTries], [0, undefined])
        // 「未判不記已審」:doubtChecks 不記(狀態檔逐字不變);待判不增(不轉使用者)
        assert.equal(textOf(stateFileOf(envD, recD.id)), textD)
        assert.equal((await envD.stores.holds.select()).length, holdsD)
        assert.deepEqual([rD.report.detail.failed, rD.report.detail.disputeFailStreak], [0, 0])
        // 不計失敗即不退避:下輪(同日)照排並判成
        const rD2 = await runStage(envD, scriptAi({ ck1: disputeCk(OPPOSED), ck2: disputeCk(OPPOSED) }), {}, { clock: fixedClock('2026-10-02') })
        assert.equal(rD2.report.detail.disputeOpposed, 1, '斷網之後未被退避')

        // ── 出處支持存量覆核(ES9 存量;檢核紀錄記於 checks 集合)──
        const envS = mkEnv(notesOf('q', '存量斷網'))
        panelSeats(envS)
        await runStage(envS, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        envS.settings.extract.standards.supportStock.perRun = 10
        const recS = await coreRec(envS)
        const textS = textOf(stateFileOf(envS, recS.id))
        const [holdsS, checksS] = [(await envS.stores.holds.select()).length, (await envS.stores.checks.select()).length]
        const rS = await runStage(envS, scriptAi(DOWN), {}, { clock: fixedClock('2026-10-02') })
        // aiCall【歸類】②;mwPass 之 stopWord
        assert.ok(has(rS.log, /^WARN 提煉\[存量斷網\]：出處支持存量覆核因本機網路不通未完成（本次不套用、不計失敗，下輪再做）$/), rS.log.lines.join('\n'))
        // 三原則③:supportTries、supportItemTries 不增
        const ledS = ledgerOf(envS, lkey('存量斷網'))
        assert.deepEqual([ledS?.supportTries || 0, ledS?.supportItemTries], [0, undefined])
        // 「未判不記已審」:checks 不增;待判不增;狀態不落盤(不隔離)
        assert.deepEqual([(await envS.stores.checks.select()).length, (await envS.stores.holds.select()).length], [checksS, holdsS])
        assert.equal(textOf(stateFileOf(envS, recS.id)), textS)
        assert.equal(rS.report.detail.failed, 0)

        // ── 失撐主張找支持(ES8)──
        const envO = mkEnv(notesOf('o', '失撐斷網'))
        panelSeats(envO)
        await runStage(envO, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        await envO.stores.notes.del('o1')
        tombstone(envO, 'o1')
        // 先一輪讓維護撤出處落盤(失撐專步未開;本質專步之起草亦斷網＝截止),本案之輪才能以「狀態檔逐字不變」判本輪不動
        await runStage(envO, scriptAi({ draft: 'netDown' }), {}, { clock: fixedClock('2026-10-01') })
        envO.settings.extract.standards.orphanCheck.perRun = 1
        const recO = await coreRec(envO)
        const textO = textOf(stateFileOf(envO, recO.id))
        const [holdsO, checksO] = [(await envO.stores.holds.select()).length, (await envO.stores.checks.select()).length]
        const rO = await runStage(envO, scriptAi({ ...DOWN, draft: 'netDown' }), {}, { clock: fixedClock('2026-10-02') })
        // aiCall【歸類】②;mwPass 之 stopWord
        assert.ok(has(rO.log, /^WARN 提煉\[失撐斷網\]：失撐主張找支持因本機網路不通未完成（本次不套用、不計失敗，下輪再做）$/), rO.log.lines.join('\n'))
        // 三原則③:orphanTries、orphanItemTries 不增
        const ledO = ledgerOf(envO, lkey('失撐斷網'))
        assert.deepEqual([ledO?.orphanTries || 0, ledO?.orphanItemTries], [0, undefined])
        // 「未判不記已審」、不轉使用者、不撤回(狀態不落盤)
        assert.deepEqual([(await envO.stores.checks.select()).length, (await envO.stores.holds.select()).length], [checksO, holdsO])
        assert.equal(textOf(stateFileOf(envO, recO.id)), textO)
        assert.equal(rO.report.detail.failed, 0)

        // ── 同義核心核對(ES11;全域鍵 step|synonym)──
        const envY = mkEnv(synNotes(), { extract: { standards: { synonymCheck: { perRun: 5 } } } })
        envY.settings.extract.standards.ai = { first: { use: 'ck1' }, second: { use: 'ck2' } }
        const downCheck = (p) => (/的同義概念提議員/.test(p) ? { pairs: [] } : 'netDown')
        const rY = await runStage(envY, scriptAi({ draft: draftAll, ck1: downCheck, ck2: 'netDown' }), {}, { clock: fixedClock('2026-10-01') })
        // synonymStep 檔頭:專步層之失敗只對「全部受檢項皆缺票或同一供應者」;斷網為截止(aiCall【歸類】②)——不記同義核對失敗
        assert.ok(!has(rY.log, /同義核心核對失敗/), rY.log.lines.join('\n'))
        // 三原則③:synonymTries 與逐對之 synonymItemTries 不增
        const ledY = ledgerOf(envY, SYNONYM_LEDGER_KEY)
        assert.deepEqual([ledY?.synonymTries || 0, ledY?.synonymItemTries], [0, undefined])
        assert.equal(rY.report.detail.synonymFailStreak, 0)
        // 「未判不記已審」、不轉使用者:ES11 之待判與檢核紀錄皆無
        assert.deepEqual([(await envY.stores.holds.select()).filter((h) => h.std === 'ES11').length, (await envY.stores.checks.select()).length], [0, 0])
        // 不計失敗即不退避:下輪(同日)照排並判成
        const rY2 = await runStage(envY, scriptAi({ ck1: synCk, ck2: synCk }), {}, { clock: fixedClock('2026-10-01') })
        assert.equal(rY2.report.detail.synonymSame, 1, '斷網之後未被退避')
    })

    // ══════════════════════════ ⑥ 並行共寫失敗帳 ══════════════════════════

    it('⑥並行(perRun 2)之兩概念同輪皆失敗 → 失敗帳兩鍵皆在、tries 各＋1(行程內單一共享物件,不互相覆蓋);再一輪各再＋1', async function () {
        const env = mkEnv([...notesOf('a', '並行甲'), ...notesOf('b', '並行乙')], { extract: { perRun: 2 } })
        const keys = [lkey('並行甲'), lkey('並行乙')]
        const r1 = await runStage(env, scriptAi({ draft: 'fail' }), {}, { clock: fixedClock('2026-10-01') })
        assert.equal(r1.report.detail.concepts, 2, '前提:同輪並行兩概念')
        // extractLedger 檔頭【單一共享物件】「並行概念共寫同一物件」;extractStage 檔頭【失敗帳】「AI 失敗…→ tries＋1」(讀改寫會失落更新)
        assert.deepEqual(keys.map((k) => ledgerOf(env, k)?.tries), [1, 1])
        assert.ok(keys.every((k) => ledgerOf(env, k).lastTriedAt === '2026-10-01T00:00:00+08:00' && /起草全敗/.test(ledgerOf(env, k).lastError)), JSON.stringify(ledgerOf(env)))
        await runStage(env, scriptAi({ draft: 'fail' }), {}, { clock: fixedClock('2026-10-02') })
        assert.deepEqual(keys.map((k) => ledgerOf(env, k)?.tries), [2, 2])
    })

    // ══════════════════════════ 半個字元之入庫(EXT-42) ══════════════════════════

    it('模型之裁決理由、起草之文字自帶半個字元:檢核紀錄、待判、狀態與記錄皆寫得進(補為替代字元),該輪照常完成', async function () {
        const env = mkEnv(notesOf('u', '半字概念'))
        env.stores = strictStores(env.stores)
        panelSeats(env)
        const broken = (p) => {
            const out = draftAll(p)
            return { ...out, ops: out.ops.map((op) => (op.op === 'add' ? { ...op, critique: '銳評\ud83d' } : op)) }
        }
        await runStage(env, scriptAi({ draft: broken }), {}, { clock: fixedClock('2026-10-01') })
        const rec = await coreRec(env)
        assert.equal(readState(env, rec.id).claims[0].critique, '銳評\u{FFFD}')
        env.settings.extract.standards.supportStock.perRun = 10
        // 席一、席二:一條受支持、一條判不受支持、一條兩席不一(→ 第三席亦不成 → 待判)
        const reason = '出處之內容與斷言之關係說明\ud83d'
        const ck = (by) => (p) => ({ checks: stockCk(by)(p).checks.map((x) => ({ ...x, reason })) })
        const { report, log } = await runStage(env, scriptAi({ ck1: ck({ '主張 u2': 'insufficient', '主張 u3': 'insufficient' }), ck2: ck({ '主張 u2': 'contradicted' }), ck3: ck({ '主張 u3': 'overclaim' }) }), {}, { clock: fixedClock('2026-10-02') })
        assert.deepEqual([report.detail.failed, log.lines.filter((l) => /surrogate/.test(l))], [0, []], log.lines.join('\n'))
        const rows = await env.stores.checks.select()
        assert.ok(rows.some((r) => /\u{FFFD}/u.test(r.results?.ES9?.reason || '')), JSON.stringify(rows))
    })

    it('既有狀態檔帶半個字元(他處寫入):載入即補正,維護之投影與記錄寫得進', async function () {
        const env = mkEnv(notesOf('w', '舊半字'))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const rec = await coreRec(env)
        const s = readState(env, rec.id)
        s.essence.text = '本質\ud83d'
        s.claims[0].facet = '面\udc00向'
        fs.writeFileSync(stateFileOf(env, rec.id), JSON.stringify(s), 'utf8')
        env.stores = strictStores(env.stores)
        await env.stores.notes.patch('w1', { title: 'w1 新標題' })
        const { report, log } = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-02') })
        assert.equal(report.detail.maintainFailed, 0, log.lines.join('\n'))
        assert.match((await coreRec(env)).essence, /本質\u{FFFD}$/u)
        assert.match(textOf(rec.file), /^### 面\u{FFFD}向$/mu)
    })

    it('集合內既有之列帶半個字元(他處寫入):提煉段之清掃結案寫得進(補為替代字元)', async function () {
        const env = mkEnv(notesOf('x', '清掃半字'))
        const h = await putHold(env.stores.holds, { object: 'claim', oid: 'gone:C1', std: 'ES9', reason: '相關之未結待判', next: 'n', owner: 'user' }, AT)
        const id = h?.id || 'claim:gone:C1:ES9'
        await env.stores.holds.replace({ ...await env.stores.holds.get(id), reason: '未結\ud83d待判' })
        env.stores = strictStores(env.stores)
        const { report } = await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
        assert.equal(report.detail.holdsSwept, 1)
        const after = await env.stores.holds.get(id)
        assert.deepEqual([after.status, after.reason], ['resolved', '未結\u{FFFD}待判'])
    })

    it('核心寫入器(coreWriterOf)直接使用者:概念名含換行與半個字元 → 告警仍為一列、記錄寫得進', async function () {
        const env = mkEnv(notesOf('k', '寫入器'))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const rec = await coreRec(env)
        fs.appendFileSync(rec.file, '\n手改之一行\n', 'utf8')
        fs.mkdirSync(`${env.dirs.state}/core/dirty`, { recursive: true })
        fs.writeFileSync(`${env.dirs.state}/core/dirty/${rec.id}`, 'x', 'utf8')
        const lines = []
        const writer = await coreWriterOf({ stores: strictStores(env.stores), dirs: env.dirs, clock: fixedClock('2026-10-02'), domain: env.domains.extract, log: { info: () => {}, warn: (m) => lines.push(m), error: () => {} } })
        await writer.redo({ id: rec.id, file: rec.file, state: { ...readState(env, rec.id), concept: '寫\n入\ud83d器' } })
        assert.equal(lines.length, 1, JSON.stringify(lines))
        assert.match(lines[0], /^提煉手改另存\[寫 入.+器\]：[^\r\n]+\.manual\.txt$/)
        assert.deepEqual([(await coreRec(env)).concept, dirtyOf(env)], ['寫\n入\u{FFFD}器', []])
    })

    it('核心寫入器(coreWriterOf)之回退:寫回所給之整份狀態(版號與沿革倒退者不為不變式所拒),回傳落盤後之狀態', async function () {
        const env = mkEnv(notesOf('q', '寫回'))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const old = readState(env, (await coreRec(env)).id)
        await addNotes(env, ['q4', 'q5', 'q6'], ['寫回'])
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
        const { id, file, rev, version } = await coreRec(env)
        const writer = await coreWriterOf({ stores: env.stores, dirs: env.dirs, clock: fixedClock('2026-10-03'), domain: env.domains.extract })
        const back = await writer.restore({ id, file, state: structuredClone(old), expectRev: rev })
        assert.deepEqual([version, back.version, back.rev, back.claims.length], [2, 1, rev + 1, old.claims.length])
        assert.deepEqual(readState(env, id).claims, old.claims)
        assert.equal((await coreRec(env)).version, 1)
        // derive:落盤前之衍生——依現行筆記重算證據等級,原地改寫並回傳同一物件
        const bare = structuredClone(old)
        for (const c of bare.claims) delete c.evidence
        assert.equal(writer.derive(bare), bare)
        assert.ok(old.claims[0].evidence)
        assert.deepEqual(bare.claims, old.claims)
    })

    // ══════════════════════════ ⑦ 還原撤回之中斷 ══════════════════════════

    it('⑦reviveClaims 落盤之 CAS 衝突(裁示紀錄寫入時狀態檔被他處改動):拋錯、未落盤(主張仍為撤回、md 不動)、裁示紀錄已寫、待判不動;重跑即續作', async function () {
        const { env, rec, q2, file, key, deps, opt } = await seedRetracted('還原衝突')
        const before = JSON.parse(textOf(file))
        const mdBefore = textOf(rec.file)
        // 注入:檢核紀錄之集合於寫入後把狀態檔之 rev 推進(模擬維運工具於此刻改動同一檔)
        const checksCas = {
            ...env.stores.checks,
            replace: async (r) => {
                await env.stores.checks.replace(r)
                const s = JSON.parse(textOf(file))
                fs.writeFileSync(file, JSON.stringify({ ...s, rev: s.rev + 5 }), 'utf8')
            },
        }
        // JSDoc @throws「寫入違反不變式或 CAS 衝突時拋出(未落盤;…)」
        await assert.rejects(() => reviveClaims({ ...deps, stores: { ...env.stores, checks: checksCas } }, opt), /核心狀態已被他處改動/)
        // 「未落盤」:磁碟為他處之內容(rev＋5)、主張仍為撤回、版本不變;md 不動
        const now = JSON.parse(textOf(file))
        assert.deepEqual([now.rev, now.version, now.claims.find((c) => c.id === q2.id).status], [before.rev + 5, before.version, 'retracted'])
        assert.deepEqual([textOf(rec.file), dirtyOf(env)], [mdBefore, []], '狀態未寫者不留投影未完成之標記')
        // 「裁示紀錄已寫」(③序:先寫裁示紀錄 → 落盤 → 結案)
        const chk = await env.stores.checks.get(key)
        assert.deepEqual([chk.results.ES9.status, chk.results.ES9.seats], ['pass', 'user'])
        // 「待判不動」
        assert.equal((await env.stores.holds.get(`${key}:ES9`)).status, 'open')
        // 「重跑即續作」
        const again = await reviveClaims(deps, opt)
        assert.deepEqual([again.ok, again.revived, again.holdsResolved, again.errors], [true, [q2.id], [`${key}:ES9`], []])
        assert.equal(readState(env, rec.id).claims.find((c) => c.id === q2.id).status, 'active')
    })

    it('⑦reviveClaims 落盤衝突而標記又刪不掉:所拋者仍為落盤之錯誤(不為刪除之錯誤所蓋)', async function () {
        const { env, file, deps, opt } = await seedRetracted('還原衝突二')
        const checks = {
            ...env.stores.checks,
            replace: async (r) => {
                await env.stores.checks.replace(r)
                const s = JSON.parse(textOf(file))
                fs.writeFileSync(file, JSON.stringify({ ...s, rev: s.rev + 5 }), 'utf8')
            },
        }
        await withStuckDirty(() => assert.rejects(() => reviveClaims({ ...deps, stores: { ...env.stores, checks } }, opt), /核心狀態已被他處改動/))
    })

    it('⑦一般提煉之落盤衝突:狀態未寫,標記隨之撤除', async function () {
        const env = mkEnv(notesOf('t', '落盤撤標'))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const file = stateFileOf(env, (await coreRec(env)).id)
        await addNotes(env, ['t4', 't5', 't6'], ['落盤撤標'])
        const intruder = defineMw({
            name: 'intruder',
            handle: async (msg, ctx, next) => {
                const s = JSON.parse(textOf(file))
                fs.writeFileSync(file, JSON.stringify({ ...s, rev: s.rev + 5 }), 'utf8')
                return next(msg)
            },
        })
        const { log } = await runStage(env, scriptAi({ draft: draftAll }), { tap: { renderState: { after: [intruder] } } }, { clock: fixedClock('2026-10-02') })
        assert.ok(has(log, /^ERROR 提煉\[落盤撤標\]：核心狀態已被他處改動/), log.lines.join('\n'))
        assert.deepEqual(dirtyOf(env), [])
    })

    it('⑦一般提煉之落盤衝突而標記又刪不掉:照計一次失敗(tries＋1、原因為落盤衝突)、ERROR 寫明原因;下輪照常補好', async function () {
        const env = mkEnv(notesOf('s', '落盤衝突'))
        const at = (d) => ({ clock: fixedClock(`2026-10-0${d}`) })
        await runStage(env, scriptAi({ draft: draftAll }), {}, at(1))
        const rec = await coreRec(env)
        await addNotes(env, ['s4', 's5', 's6'], ['落盤衝突'])
        const file = stateFileOf(env, rec.id)
        const intruder = defineMw({
            name: 'intruder',
            handle: async (msg, ctx, next) => {
                const s = JSON.parse(textOf(file))
                fs.writeFileSync(file, JSON.stringify({ ...s, rev: s.rev + 5 }), 'utf8')
                return next(msg)
            },
        })
        const { log } = await withStuckDirty(() => runStage(env, scriptAi({ draft: draftAll }), { tap: { renderState: { after: [intruder] } } }, at(2)))
        assert.ok(has(log, /^ERROR 提煉\[落盤衝突\]：核心狀態已被他處改動/), log.lines.join('\n'))
        const led = ledgerOf(env, lkey('落盤衝突'))
        assert.deepEqual([led.tries, /核心狀態已被他處改動/.test(led.lastError), dirtyOf(env)], [1, true, [rec.id]])
        await runStage(env, scriptAi({ draft: draftAll }), {}, at(3))
        assert.deepEqual([dirtyOf(env), (await coreRec(env)).version, readState(env, rec.id).version], [[], 2, 2])
    })

    it('⑦reviveClaims 落盤成功後結案待判失敗(半套;待判之集合寫入拋錯):主張已還原落盤、待判仍開;重跑 → resumed(只結案待判、不再落盤)', async function () {
        const { env, rec, q2, key, deps, opt } = await seedRetracted('還原半套')
        let armed = true
        // 注入:待判之集合於第一次結案時拋錯(只拋一次)
        const holdsFlaky = {
            ...env.stores.holds,
            replace: async (r) => {
                if (armed && r.status === 'resolved') {
                    armed = false
                    throw new Error('注入：待判結案寫入失敗')
                }
                return env.stores.holds.replace(r)
            },
        }
        await assert.rejects(() => reviveClaims({ ...deps, stores: { ...env.stores, holds: holdsFlaky } }, opt), /注入：待判結案寫入失敗/)
        // ③序「→ 經核心之程式寫入器落盤 → 結案其主張物件之未結待判」:落盤已完成(主張 active、沿革 revive)、結案未完成
        const s1 = readState(env, rec.id)
        const c1 = s1.claims.find((c) => c.id === q2.id)
        assert.deepEqual([c1.status, c1.history.at(-1).op], ['active', 'revive'])
        assert.equal((await env.stores.holds.get(`${key}:ES9`)).status, 'open')
        // 「可續作:主張已 active 而檢核紀錄之席位為 user(前次於落盤後、結案前中斷)者跳過寫入、只結案待判」
        // 投影已完成(標記不在)者不重寫 md 與記錄
        const re = await reviveClaims({ ...deps, stores: failing(env.stores, 'cores', 'replace', '不應重寫記錄') }, opt)
        assert.deepEqual([re.ok, re.revived, re.resumed, re.holdsResolved, re.errors], [true, [], [q2.id], [`${key}:ES9`], []])
        assert.equal(readState(env, rec.id).rev, s1.rev, '續作不落盤')
        assert.equal((await env.stores.holds.get(`${key}:ES9`)).status, 'resolved')
    })

    it('⑦reviveClaims 讀未結待判失敗:於任何寫入前拋出(裁示紀錄未寫、狀態不變、待判仍開);重跑即照常還原', async function () {
        const { env, file, key, deps, opt, q2 } = await seedRetracted('還原讀待判')
        const before = textOf(file)
        const checksBefore = await env.stores.checks.get(key)
        await assert.rejects(() => reviveClaims({ ...deps, stores: failing(env.stores, 'holds', 'get', '注入：待判讀不到') }, opt), /注入：待判讀不到/)
        // 集合未給或缺方法者亦於此之前拋出
        for (const stores of [undefined, { ...env.stores, cores: undefined }, { ...env.stores, notes: {} }]) await assert.rejects(() => reviveClaims({ ...deps, stores }, opt), /需要 deps\.stores 之 notes、cores 集合/)
        assert.deepEqual([textOf(file), await env.stores.checks.get(key), (await env.stores.holds.get(`${key}:ES9`)).status], [before, checksBefore, 'open'])
        const again = await reviveClaims(deps, opt)
        assert.deepEqual([again.ok, again.revived, again.holdsResolved, again.errors], [true, [q2.id], [`${key}:ES9`], []])
    })

    it('⑦reviveClaims 狀態已寫而投影失敗(記錄寫不進):標記留存、待判仍開;重跑即補投影(md 與記錄同狀態)、結案待判,不再落盤', async function () {
        const { env, rec, q2, key, deps, opt } = await seedRetracted('還原投影')
        await assert.rejects(() => reviveClaims({ ...deps, stores: failing(env.stores, 'cores', 'replace', '注入：記錄寫不進') }, opt), /注入：記錄寫不進/)
        const s1 = readState(env, rec.id)
        assert.equal(s1.claims.find((c) => c.id === q2.id).status, 'active')
        assert.deepEqual([dirtyOf(env), (await env.stores.holds.get(`${key}:ES9`)).status, (await coreRec(env)).version < s1.version], [[rec.id], 'open', true])
        const again = await reviveClaims(deps, opt)
        assert.deepEqual([again.ok, again.revived, again.resumed, again.holdsResolved, again.version], [true, [], [q2.id], [`${key}:ES9`], s1.version])
        assert.deepEqual([dirtyOf(env), (await coreRec(env)).version, readState(env, rec.id).version], [[], s1.version, s1.version])
        assert.match(textOf(rec.file), new RegExp(`〔${q2.id}〕主張 q2`))
    })

    it('⑦使用者裁示含半個字元者:裁示紀錄、待判、狀態皆寫得進(補為替代字元)', async function () {
        const { env, rec, q2, key, deps, opt } = await seedRetracted('還原半字')
        const r = await reviveClaims({ ...deps, stores: strictStores(env.stores) }, { ...opt, by: '王\ud83d', ruling: '原文\ud83d即載' })
        assert.deepEqual([r.ok, r.revived, r.errors], [true, [q2.id], []])
        assert.match((await env.stores.checks.get(key)).results.ES9.reason, /裁示者 王\u{FFFD}：原文\u{FFFD}即載/u)
        const hold = await env.stores.holds.get(`${key}:ES9`)
        assert.equal(hold.status, 'resolved')
        assert.match(hold.how, /^使用者以 reviveClaims 還原（撤回理由 .+）——裁示者 王\u{FFFD}：原文\u{FFFD}即載；/u)
        // 直接看檔(載入時會再補正,由載入者看不出寫入之內容):JSON 內半個字元以跳脫碼表示
        assert.match(textOf(stateFileOf(env, rec.id)), /王\u{FFFD}/u)
        assert.doesNotMatch(textOf(stateFileOf(env, rec.id)), /\\ud[89a-f]/i)
    })

    it('⑦還原:記錄未帶檔案路徑者,md 寫至核心目錄之預設檔名,記錄隨之補上', async function () {
        const { env, rec, q2, deps, opt } = await seedRetracted('還原無路徑')
        await env.stores.cores.replace({ ...await coreRec(env), file: '' })
        fs.rmSync(rec.file)
        assert.deepEqual((await reviveClaims(deps, opt)).revived, [q2.id])
        assert.equal(slash((await coreRec(env)).file), slash(rec.file))
        assert.match(textOf(rec.file), new RegExp(`〔${q2.id}〕主張 q2`))
    })

    it('⑦還原:既有待判之列帶半個字元者結案寫得進;裁示者含換行者,日誌仍為一列', async function () {
        const { env, q2, key, deps, opt } = await seedRetracted('還原舊列')
        const id = `${key}:ES9`
        await env.stores.holds.replace({ ...await env.stores.holds.get(id), reason: '未結\ud83d待判' })
        const lines = []
        const put = (m) => {
            lines.push(m)
        }
        const r = await reviveClaims({ ...deps, stores: strictStores(env.stores), log: { info: put, warn: put, error: put } }, { ...opt, by: '王\n小明' })
        assert.deepEqual([r.ok, r.revived, r.holdsResolved], [true, [q2.id], [id]])
        assert.equal((await env.stores.holds.get(id)).reason, '未結\u{FFFD}待判')
        assert.deepEqual(lines.filter((l) => /^提煉還原/.test(l)), [`提煉還原[還原舊列]：〔${q2.id}〕撤回已還原（使用者裁示：王 小明）`])
        assert.deepEqual(lines.filter((l) => /[\r\n]/.test(l)), [])
    })

    it('⑦還原:裁示者與裁示內容含換行者,裁示紀錄、待判之處置方式、狀態檔皆為單行', async function () {
        const { env, rec, q2, key, deps, opt } = await seedRetracted('還原換行')
        const r = await reviveClaims(deps, { ...opt, by: '王\n小明', ruling: '原文\r\n# 第二段\u2028即載' })
        assert.deepEqual([r.ok, r.revived, r.errors], [true, [q2.id], []])
        const said = /裁示者 王 小明：原文 # 第二段 即載/
        const kept = [(await env.stores.checks.get(key)).results.ES9.reason, (await env.stores.holds.get(`${key}:ES9`)).how]
        for (const x of kept) {
            assert.match(x, said)
            assert.doesNotMatch(x, /[\r\n\u2028]/)
        }
        const state = textOf(stateFileOf(env, rec.id))
        assert.match(state, /王 小明/)
        assert.match(state, /原文 # 第二段 即載/)
        assert.doesNotMatch(state, /王\\n|原文\\r|第二段\u2028/)
    })

    describe('⑦回退(rollbackCore)之中斷與續作', function () {
        const concept = '回退中斷'

        /** 兩輪(v1、v2)之核心,另有兩則未結待判 */
        const seedV2 = async () => {
            const env = mkEnv(notesOf('b', concept))
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            const md1 = textOf((await coreRec(env)).file)
            await addNotes(env, ['b4', 'b5', 'b6'], [concept])
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-02') })
            const rec = await coreRec(env)
            assert.deepEqual([rec.version, readState(env, rec.id).version], [2, 2], '前提:現為 v2')
            // C2 與回退同一時刻登錄:仍屬回退前之條目,續作時一併結案
            for (const [c, at] of [['C1', '2026-10-02T12:00:00+08:00'], ['C2', '2026-10-05T00:00:00+08:00']]) await putHold(env.stores.holds, { object: 'claim', oid: `${rec.id}:${c}`, std: 'ES9', reason: '未結待判', next: 'n', owner: 'user' }, at)
            const opt = { dirs: env.dirs, domain: env.domains.extract, clock: fixedClock('2026-10-05') }
            const all = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => [x.name, textOf(path.join(x.parentPath, x.name))]).sort() : [])
            /** 狀態夾、核心夾、記錄、待判之全貌 */
            const image = async () => JSON.stringify([all(env.dirs.coreState), all(`${env.dirs.state}/core`), all(env.dirs.core), await env.stores.cores.select(), await env.stores.holds.select()])
            const openHolds = async () => (await env.stores.holds.select()).filter((h) => h.status === 'open').map((h) => h.id).sort()
            const ids = ['C1', 'C2'].map((c) => `claim:${rec.id}:${c}:ES9`)
            return { env, rec, md1, opt, image, openHolds, ids }
        }

        /** 未留下回退之封存複本 */
        const noSnap = (env) => !fs.existsSync(`${env.dirs.state}/core/archive`) || fs.readdirSync(`${env.dirs.state}/core/archive`).every((f) => !/rollback/.test(f))

        it('執行者含半個字元者:回退之狀態檔與待判、重練之意圖檔皆已補為替代字元(直接看檔)', async () => {
            const { env, rec, opt, ids } = await seedV2()
            const by = '王\ud83d'
            const stateText = () => textOf(stateFileOf(env, rec.id))
            const r = await rollbackCore(strictStores(env.stores), concept, { ...opt, toVersion: 1, by })
            assert.deepEqual([r.ok, r.holdsResolved.length], [true, 2])
            assert.match(stateText(), /王\u{FFFD}/u)
            assert.doesNotMatch(stateText(), /\\ud[89a-f]/i)
            for (const id of ids) assert.match((await env.stores.holds.get(id)).how, /執行者 王\u{FFFD}）：核心已自 v2 回退至 v1，/u)
            assert.equal((await regenCore(strictStores(env.stores), concept, { ...opt, by })).ok, true)
            const intents = textOf(`${env.dirs.state}/${REGEN_FILE}`)
            assert.match(intents, /王\u{FFFD}/u)
            assert.doesNotMatch(intents, /\\ud[89a-f]/i)
        })

        it('重練意圖檔損壞者:照常重練,回傳之訊息寫明其損壞與隔離', async () => {
            const { env, opt } = await seedV2()
            fs.writeFileSync(`${env.dirs.state}/${REGEN_FILE}`, '{壞', 'utf8')
            const r = await regenCore(env.stores, concept, opt)
            assert.equal(r.ok, true)
            assert.equal(r.messages.filter((m) => m.includes(`：${REGEN_FILE}（`) && /，已隔離為 [^\r\n]+；/.test(m)).length, 1, r.messages.join('\n'))
        })

        it('既有待判之列帶半個字元者:回退與重練之結案皆寫得進(補為替代字元)', async () => {
            const { env, opt, ids, rec } = await seedV2()
            const spoil = async (id) => env.stores.holds.replace({ ...await env.stores.holds.get(id), reason: '未結\ud83d待判' })
            await spoil(ids[0])
            const r = await rollbackCore(strictStores(env.stores), concept, { ...opt, toVersion: 1 })
            assert.deepEqual([r.ok, r.holdsResolved.length], [true, 2])
            await putHold(env.stores.holds, { object: 'claim', oid: `${rec.id}:C3`, std: 'ES9', reason: '未結待判', next: 'n', owner: 'user' }, '2026-10-06T12:00:00+08:00')
            const c3 = `claim:${rec.id}:C3:ES9`
            await spoil(c3)
            assert.deepEqual((await regenCore(strictStores(env.stores), concept, opt)).holdsResolved, [c3])
            for (const id of [ids[0], c3]) assert.equal((await env.stores.holds.get(id)).reason, '未結\u{FFFD}待判')
        })

        it('概念名含換行者:回退時手改另存之說明仍為一列', async () => {
            const { env, rec, opt } = await seedV2()
            for (const f of [stateFileOf(env, rec.id), `${env.dirs.state}/core/prev/${rec.id}.state.prev.json`]) fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(textOf(f)), concept: '回退\n中斷' }), 'utf8')
            fs.appendFileSync(rec.file, '\n手改之一行\n', 'utf8')
            const r = await rollbackCore(env.stores, concept, { ...opt, toVersion: 1 })
            assert.equal(r.ok, true)
            assert.match(r.messages.find((m) => /提煉手改另存/.test(m)) || '', /^提煉手改另存\[回退 中斷\]：[^\r\n]+\.manual\.txt$/)
        })

        it('讀材料失敗(筆記集合讀不到、版型拋錯):於任何寫入前拋出,什麼都沒改;重跑同一指令即成功', async () => {
            const { env, rec, md1, opt, image } = await seedV2()
            const before = await image()
            await assert.rejects(() => rollbackCore(failing(env.stores, 'notes', 'select', '注入：筆記讀不到'), concept, { ...opt, toVersion: 1 }), /注入：筆記讀不到/)
            assert.equal(await image(), before)
            await assert.rejects(() => rollbackCore(env.stores, concept, {
                ...opt,
                toVersion: 1,
                domain: {
                    ...opt.domain,
                    renderState: () => {
                        throw new Error('注入：版型拋錯')
                    }
                }
            }), /注入：版型拋錯/)
            assert.equal(await image(), before)
            const r = await rollbackCore(env.stores, concept, { ...opt, toVersion: 1 })
            assert.deepEqual([r.ok, r.fromVersion, r.toVersion, r.archived.length, r.holdsResolved.length], [true, 2, 1, 1, 2])
            assert.equal(r.messages[0], `已封存被回退之 v2：${r.archived[0]}`)
            assert.deepEqual([textOf(rec.file), dirtyOf(env)], [md1, []])
        })

        for (const [name, toVersion] of [['明給同一 toVersion', 1], ['未給 toVersion', undefined], ['toVersion 為 null', null]]) {
            it(`狀態已寫而投影失敗:標記留存;重跑(${name})即續作——補投影、結案待判,不再封存、不再寫沿革;再跑一次照常拒絕`, async () => {
                const { env, rec, md1, opt, image, openHolds, ids } = await seedV2()
                await assert.rejects(() => rollbackCore(failing(env.stores, 'cores', 'replace', '注入：記錄寫不進'), concept, { ...opt, toVersion }), /注入：記錄寫不進/)
                const s1 = readState(env, rec.id)
                assert.deepEqual([s1.version, dirtyOf(env), await openHolds(), (await coreRec(env)).version], [1, [rec.id], ids, 2], '前提:狀態已回退、投影未完成')
                const mid = await image()
                // 預演:列續作之計畫,不寫、不取時刻
                const never = () => assert.fail('預演不取時刻')
                const dry = await rollbackCore(env.stores, concept, { ...opt, toVersion, dryRun: true, clock: { iso8: never, stamp8: never } })
                assert.deepEqual([dry.ok, dry.dryRun, dry.plan], [true, true, { coreId: rec.id, fromVersion: 2, toVersion: 1, archive: false, holds: ids }])
                assert.deepEqual(dry.messages, [`預演：前次回退「${concept}」v2 → v1 中斷於狀態寫入之後，將續作（重渲染 md 與記錄、結案待判 2 則）；未寫入`])
                assert.equal(await image(), mid)
                const r = await rollbackCore(env.stores, concept, { ...opt, toVersion })
                assert.deepEqual([r.ok, r.fromVersion, r.toVersion, r.archived, r.holdsResolved.sort(), r.produced], [true, 2, 1, [], ids, s1.changelog.at(-1).produced])
                for (const x of [dry, r]) assert.deepEqual([x.concept, x.coreId], [concept, rec.id])
                assert.deepEqual(r.messages, [`前次回退「${concept}」v2 → v1 中斷於狀態寫入之後，已續作（重渲染 md 與記錄、結案待判 2 則）`, '已結案該核心之待判 2 則'])
                assert.deepEqual([textOf(rec.file), dirtyOf(env), await openHolds(), (await coreRec(env)).version], [md1, [], [], 1])
                assert.deepEqual(readState(env, rec.id).changelog.map((x) => x.mode), s1.changelog.map((x) => x.mode))
                assert.equal(fs.readdirSync(`${env.dirs.state}/core/archive`).filter((f) => /rollback/.test(f)).length, 1)
                const third = await rollbackCore(env.stores, concept, { ...opt, toVersion: 1 })
                assert.deepEqual([third.ok, third.refused], [false, ROLLBACK_REFUSED.toVersionNotLower])
            })
        }

        it('投影未完成而該核心沒有未結待判:重跑仍補投影', async () => {
            const { env, rec, md1, opt, ids } = await seedV2()
            for (const id of ids) await env.stores.holds.replace({ ...await env.stores.holds.get(id), status: 'resolved' })
            await assert.rejects(() => rollbackCore(failing(env.stores, 'cores', 'replace', '注入：記錄寫不進'), concept, { ...opt, toVersion: 1 }), /注入：記錄寫不進/)
            const r = await rollbackCore(env.stores, concept, { ...opt, toVersion: 1 })
            assert.deepEqual([r.ok, r.holdsResolved, textOf(rec.file), dirtyOf(env), (await coreRec(env)).version], [true, [], md1, [], 1])
        })

        it('投影已完成而結案待判中斷:重跑只結案其餘(不重渲染);回退之後才登錄者不結案', async () => {
            const { env, rec, opt, openHolds, ids } = await seedV2()
            let n = 0
            await assert.rejects(() => rollbackCore(failing(env.stores, 'holds', 'replace', '注入：待判寫不進', () => ++n > 1), concept, opt), /注入：待判寫不進/)
            const left = await openHolds()
            assert.deepEqual([left.length, dirtyOf(env), (await coreRec(env)).version], [1, [], 1], '前提:投影已完成、只結案一則')
            await putHold(env.stores.holds, { object: 'claim', oid: `${rec.id}:C3`, std: 'ES9', reason: '回退後之新登錄', next: 'n', owner: 'user' }, '2026-10-06T00:00:00+08:00')
            const mdStat = fs.statSync(rec.file).mtimeMs
            const r = await rollbackCore(env.stores, concept, { ...opt, clock: fixedClock('2026-10-07') })
            assert.deepEqual([r.ok, r.holdsResolved, await openHolds()], [true, left, [`claim:${rec.id}:C3:ES9`]])
            assert.match(r.messages[0], /已續作（結案待判 1 則）$/)
            assert.equal(fs.statSync(rec.file).mtimeMs, mdStat, 'md 未重寫')
            assert.ok(ids.includes(left[0]))
        })

        it('狀態寫入失敗(CAS 衝突):本次所立之標記與封存複本撤回;原有之標記保留', async () => {
            const { env, rec, opt } = await seedV2()
            const file = stateFileOf(env, rec.id)
            // 於讀筆記之時把狀態檔之 rev 推進(他處改動),其後之落盤即衝突
            const moved = (stores) => ({
                ...stores,
                notes: {
                    ...stores.notes,
                    select: async () => {
                        const s = JSON.parse(textOf(file))
                        fs.writeFileSync(file, JSON.stringify({ ...s, rev: s.rev + 5 }), 'utf8')
                        return stores.notes.select()
                    },
                },
            })
            const run = () => rollbackCore(moved(env.stores), concept, { ...opt, toVersion: 1 })
            const a = await run()
            assert.deepEqual([a.ok, a.refused, dirtyOf(env)], [false, ROLLBACK_REFUSED.stateUnreadable, []])
            fs.writeFileSync(`${env.dirs.state}/core/dirty/${rec.id}`, 'x', 'utf8')
            const b = await run()
            assert.deepEqual([b.ok, dirtyOf(env)], [false, [rec.id]])
            assert.ok(noSnap(env))
            assert.ok(!/未能撤回/.test([...a.messages, ...b.messages].join()))
            // 標記刪不掉者:仍為拒絕(不拋),寫明未能撤回之檔;複本照撤
            fs.rmSync(`${env.dirs.state}/core/dirty/${rec.id}`)
            const c = await withStuckDirty(run)
            assert.deepEqual([c.ok, c.refused, dirtyOf(env), noSnap(env)], [false, ROLLBACK_REFUSED.stateUnreadable, [rec.id], true])
            assert.match(c.messages.at(-1), new RegExp(`^回退未寫入（核心狀態已被他處改動.*；下列檔案未能撤回：[^、]*/core/dirty/${rec.id}$`))
        })

        it('標記寫不進(其夾之位置被檔案占用):拒絕而不拋,狀態不動、封存複本撤回;位置恢復後重跑即成功', async () => {
            const { env, rec, opt } = await seedV2()
            const dir = `${env.dirs.state}/core/dirty`
            fs.rmdirSync(dir)
            fs.writeFileSync(dir, 'x', 'utf8')
            const before = textOf(stateFileOf(env, rec.id))
            const a = await rollbackCore(env.stores, concept, { ...opt, toVersion: 1 })
            assert.deepEqual([a.ok, a.refused, noSnap(env)], [false, ROLLBACK_REFUSED.stateUnreadable, true])
            assert.match(a.messages.at(-1), /^回退未寫入（/)
            assert.equal(textOf(stateFileOf(env, rec.id)), before)
            fs.unlinkSync(dir)
            const b = await rollbackCore(env.stores, concept, { ...opt, toVersion: 1 })
            assert.deepEqual([b.ok, b.archived.length, readState(env, rec.id).version, dirtyOf(env)], [true, 1, 1, []])
        })
    })

    // ══════════════════════════ ⑧ 手改另存 ══════════════════════════

    it('⑧writeProjections(前次中斷之投影補做;dirty 標記)遇手改之 md:覆寫前另存 manual 副本(.txt、含手改內容)並 WARN「提煉手改另存」(須見),不呼叫 AI', async function () {
        const concept = '手改補做'
        const env = mkEnv(notesOf('m', concept))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const rec = await coreRec(env)
        fs.appendFileSync(rec.file, '\n手改之一行（補做）\n', 'utf8')
        fs.mkdirSync(`${env.dirs.state}/core/dirty`, { recursive: true })
        fs.writeFileSync(`${env.dirs.state}/core/dirty/${rec.id}`, 'x', 'utf8')
        const ai = scriptAi({})
        const { report, log } = await runStage(env, ai, {}, { clock: fixedClock('2026-10-02') })
        // coreStore【手改偵測】「覆寫前比對上次渲染之雜湊,不符即先另存一份再覆寫,不讓手改內容無聲消失」
        const line = log.lines.find((l) => /提煉手改另存/.test(l))
        assert.match(line || '', new RegExp(`^WARN 提煉手改另存\\[${concept}\\]：核心 md 與上次渲染不符，覆寫前已另存 .+\\.manual\\.txt$`), log.lines.join('\n'))
        assert.ok(MUST.test(line))
        // guardManualEdit「先另存副本(於 manualDir,副檔名 .txt,不讓筆記工具當成另一篇核心)」:副本含手改內容
        const manualDir = `${env.dirs.state}/core/manual`
        const saved = fs.readdirSync(manualDir)
        assert.deepEqual(saved, [`${rec.id}.20261002.manual.txt`])
        assert.match(textOf(`${manualDir}/${saved[0]}`), /手改之一行（補做）/)
        // writeProjections「以狀態重建投影」:md 以狀態覆寫(手改行不在投影中)
        assert.doesNotMatch(textOf(rec.file), /手改之一行/)
        // redoDirtyProjections「標記所指之核心可讀者以狀態重建投影並計一次修復」;無 AI
        assert.deepEqual([report.detail.repaired, ai.calls.length], [1, 0])
    })

    describe('⑧投影補做逐核心隔離(redoDirtyProjections;cores 記錄寫不進)', function() {
        const dirtyDir = (env) => `${env.dirs.state}/core/dirty`
        const dirtyIds = (env) => (fs.existsSync(dirtyDir(env)) ? fs.readdirSync(dirtyDir(env)).sort() : [])
        const markDirty = (env, id) => {
            fs.mkdirSync(dirtyDir(env), { recursive: true })
            fs.writeFileSync(`${dirtyDir(env)}/${id}`, 'x', 'utf8')
        }
        const statesOf = (env) => fs.readdirSync(env.dirs.coreState).filter((f) => f.endsWith('.state.json')).sort()
        /** 指定之核心寫不進集合(其餘照常);回傳還原函數 */
        const blockReplace = (env, blocked, message = '寫入層拒絕') => {
            const real = env.stores.cores
            const replace = async (rec) => {
                if (blocked(rec)) throw new Error(message)
                return real.replace(rec)
            }
            env.stores = { ...env.stores, cores: { ...real, replace } }
            return () => {
                env.stores = { ...env.stores, cores: real }
            }
        }
        /** 補做失敗之告警行 */
        const redoLines = (log) => log.lines.filter((l) => /投影補做未完成/.test(l))

        it('一個核心寫不進:其餘照補、該核心標記保留並計 maintainFailed、一列必看 WARN,本輪之新概念照常提煉;寫入恢復後之次輪補好', async () => {
            const env = mkEnv([...notesOf('a', '甲概念'), ...notesOf('b', '乙概念'), ...notesOf('c', '丙概念')], { extract: { perRun: 3 } })
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            const cores = (await env.stores.cores.select()).sort((x, y) => (x.id < y.id ? -1 : 1))
            assert.equal(cores.length, 3)
            for (const c of cores) markDirty(env, c.id)
            const bad = cores[1] // 標記依檔名序補做:排第二者失敗,其後者仍須補好
            const restore = blockReplace(env, (rec) => rec.id === bad.id)
            await env.stores.notes.insertNew(notesOf('d', '丁概念').map((n) => noteRow(env.dirs, n)))
            const ai = scriptAi({ draft: draftAll })
            const r1 = await runStage(env, ai, {}, { clock: fixedClock('2026-10-02') })
            assert.deepEqual([r1.report.detail.repaired, r1.report.detail.maintainFailed, r1.report.detail.updated, ai.calls.length], [2, 1, 1, 6], r1.log.lines.join('\n'))
            assert.deepEqual(dirtyIds(env), [bad.id])
            // 補好者各一列,寫明原記錄與補好後之 rev
            for (const c of [cores[0], cores[2]]) {
                const head = `WARN 提煉投影補正[${c.concept}]：前次落盤中斷（記錄 rev ${c.rev} → 狀態 rev `
                assert.equal(r1.log.lines.filter((l) => l.startsWith(head) && /rev \d+），已以狀態重建$/.test(l)).length, 1, r1.log.lines.join('\n'))
            }
            const lines = redoLines(r1.log)
            assert.deepEqual(lines, [`WARN 提煉維護失敗[${bad.concept}]：投影補做未完成，留待下輪：寫入層拒絕`])
            assert.ok(MUST.test(lines[0]))
            restore()
            const ai2 = scriptAi({ draft: draftAll })
            const r2 = await runStage(env, ai2, {}, { clock: fixedClock('2026-10-03') })
            assert.deepEqual([r2.report.detail.repaired, r2.report.detail.maintainFailed, ai2.calls.length, dirtyIds(env)], [1, 0, 0, []])
            assert.equal((await env.stores.cores.select()).length, 4)
        })

        /** 新概念首次寫入時 cores 即寫不進:有狀態檔與標記、無記錄 */
        const seedUnrecorded = async (concept) => {
            const env = mkEnv(notesOf('u', concept))
            const restore = blockReplace(env, () => true)
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            const files = statesOf(env)
            assert.deepEqual([files.length, dirtyIds(env).length, (await env.stores.cores.select()).length], [1, 1, 0], '前提:狀態檔與標記各一、無記錄')
            return { env, restore, files }
        }

        it('無記錄之核心(首次寫入即中斷)持續寫不進:每輪計一次、標記保留,仍視為既有核心——不當成新概念重跑(AI 0 次、狀態檔不增)', async () => {
            const { env, files } = await seedUnrecorded('戊概念')
            const [id] = dirtyIds(env)
            for (const day of ['2026-10-02', '2026-10-03']) {
                const ai = scriptAi({ draft: draftAll })
                const { report, log } = await runStage(env, ai, {}, { clock: fixedClock(day) })
                assert.deepEqual([report.detail.maintainFailed, report.detail.repaired, ai.calls.length], [1, 0, 0], log.lines.join('\n'))
                assert.deepEqual([statesOf(env), dirtyIds(env)], [files, [id]])
                assert.equal(redoLines(log).length, 1)
                assert.equal((await env.stores.cores.select()).length, 0, '只補進本輪之清單,不寫入集合')
                assert.deepEqual(fs.readdirSync(env.dirs.core).filter((f) => f.endsWith('.md') && f !== `${id}.md`), [], '不寫到他檔')
            }
        })

        it('無記錄之核心於寫入恢復後補好:核心一個、標記清除、不呼叫 AI', async () => {
            const { env, restore, files } = await seedUnrecorded('己概念')
            restore()
            const ai = scriptAi({ draft: draftAll })
            const { report, log } = await runStage(env, ai, {}, { clock: fixedClock('2026-10-02') })
            assert.deepEqual([report.detail.repaired, report.detail.maintainFailed, ai.calls.length], [1, 0, 0])
            assert.ok(log.lines.some((l) => /^WARN 提煉投影補正\[己概念\]：前次落盤中斷（無記錄 → 狀態 rev \d+），已以狀態重建$/.test(l)), log.lines.join('\n'))
            assert.deepEqual([(await env.stores.cores.select()).length, statesOf(env), dirtyIds(env)], [1, files, []])
        })

        it('補做失敗之核心於同輪之維護略過(失敗只計一次、狀態 rev 不增、內容變更留待下輪);寫得進之後補好並照計內容變更一次', async () => {
            const env = mkEnv(notesOf('w', '辛概念'))
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            markDirty(env, (await coreRec(env)).id)
            writeNote(env.dirs, { id: 'w1' }, 'w1 之知識(已修訂)')
            const id = (await coreRec(env)).id
            const rev = readState(env, id).rev
            const flag = requestRebaseline(env.dirs, '2026-10-01T18:00:00+08:00', ['w2'])
            const restore = blockReplace(env, () => true)
            const { report, log } = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-02') })
            const d = report.detail
            assert.deepEqual(Object.keys(JSON.parse(textOf(flag)).ids), ['w2'], '該核心之重設基準指示保留至下輪')
            assert.deepEqual([redoLines(log).length, d.maintainFailed, d.recheckChanged, readState(env, id).rev - rev, dirtyIds(env)], [1, 1, 0, 0, [id]], log.lines.join('\n'))
            restore()
            const next = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-03') })
            assert.deepEqual([next.report.detail.repaired, next.report.detail.maintainFailed, next.report.detail.recheckChanged, dirtyIds(env)], [1, 0, 1, []], next.log.lines.join('\n'))
            assert.equal(fs.existsSync(flag), false, '已處置者自名單移除')
        })

        it('補做失敗之告警只取錯誤訊息前 200 字;記錄無 rev 者補好時寫「記錄 rev 無」', async () => {
            const env = mkEnv(notesOf('v', '庚概念'))
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            const [c] = await env.stores.cores.select()
            await env.stores.cores.replace({ ...c, rev: undefined })
            markDirty(env, c.id)
            const restore = blockReplace(env, () => true, '誤'.repeat(201))
            const r1 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-02') })
            assert.deepEqual(redoLines(r1.log), [`WARN 提煉維護失敗[庚概念]：投影補做未完成，留待下輪：${'誤'.repeat(200)}...`])
            restore()
            const r2 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-03') })
            assert.ok(r2.log.lines.some((l) => /^WARN 提煉投影補正\[庚概念\]：前次落盤中斷（記錄 rev 無 → 狀態 rev \d+），已以狀態重建$/.test(l)), r2.log.lines.join('\n'))
        })

        it('狀態檔之清單含非物件之元素(claims 有 null):以狀態檔不合處置(隔離、須見之 ERROR),不於渲染時才拋;他核心照補、本輪照常進行', async () => {
            const env = mkEnv([...notesOf('a', '甲概念'), ...notesOf('b', '乙概念')], { extract: { perRun: 3 } })
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            const cores = (await env.stores.cores.select()).sort((x, y) => (x.id < y.id ? -1 : 1))
            const [bad, fine] = cores
            const file = stateFileOf(env, bad.id)
            const s = JSON.parse(textOf(file))
            fs.writeFileSync(file, JSON.stringify({ ...s, claims: [null, ...s.claims] }), 'utf8')
            for (const c of cores) markDirty(env, c.id)
            const { report, log } = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-02') })
            assert.deepEqual([report.detail.repaired >= 1, dirtyIds(env)], [true, []], log.lines.join('\n'))
            assert.ok(log.lines.some((l) => l.startsWith(`WARN 提煉投影補正[${fine.concept}]`)))
            assert.ok(log.lines.some((l) => MUST.test(l) && l.includes(bad.concept) && /claims\[0\] 應為物件/.test(l)), log.lines.join('\n'))
        })

        it('補做失敗後補記亦失敗者:同一件只計一次、同一列寫明兩個原因,其後之核心照補;無記錄之核心照補記', async () => {
            const env = mkEnv([...notesOf('a', '甲概念'), ...notesOf('b', '乙概念')], { extract: { perRun: 3 } })
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            const [first, second] = (await env.stores.cores.select()).sort((x, y) => (x.id < y.id ? -1 : 1))
            for (const c of [first, second]) markDirty(env, c.id)
            const restore = blockReplace(env, (rec) => rec.id === first.id)
            const lines = []
            const stat = { repaired: 0, maintainFailed: 0 }
            const at = '2026-10-02T00:00:00+08:00'
            const base = { aux: coreAuxDirs(env.dirs), dirs: env.dirs, store: coreStoreOf(env.dirs), stores: env.stores, at, stamp: '20261002', notesById: new Map((await env.stores.notes.select()).map((n) => [n.id, n])), noTopOf: () => false }
            const run = (cores) => redoDirtyProjections({ ...base, cores }, env.domains.extract, { info: () => {}, warn: (m) => lines.push(m), error: () => {} }, stat)
            // 清單不收(補記本身拋錯):不中斷、不另計
            await run(Object.assign([second], {
                push: () => {
                    throw new Error(`清單拒收\n${'長'.repeat(200)}`)
                }
            }))
            assert.deepEqual([stat, dirtyIds(env)], [{ repaired: 1, maintainFailed: 1 }, [first.id]], lines.join('\n'))
            assert.deepEqual(lines.filter((l) => /未完成/.test(l)), [`提煉維護失敗[${first.concept}]：投影補做未完成，留待下輪：寫入層拒絕；核心記錄亦未能補記：清單拒收 ${'長'.repeat(95)}...`])
            // 一般情形:補進本輪之清單
            const cores = [second]
            const env2 = { ...base, cores }
            await redoDirtyProjections(env2, env.domains.extract, { info: () => {}, warn: () => {}, error: () => {} }, stat)
            assert.deepEqual([cores.map((c) => c.id), [...env2.redoFailed]], [[second.id, first.id], [first.id]])
            assert.equal(slash(cores[1].file), slash(first.file), '補記之檔案路徑即該核心之 md')
            // 清單已有該核心者不重複補記
            await redoDirtyProjections(env2, env.domains.extract, { info: () => {}, warn: () => {}, error: () => {} }, stat)
            assert.deepEqual([cores.map((c) => c.id), stat], [[second.id, first.id], { repaired: 1, maintainFailed: 3 }])
            restore()
        })

        it('概念名含換行者:失敗與補正之告警仍各為一列', async () => {
            const env = mkEnv(notesOf('v', '己概念'))
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            const { id } = await coreRec(env)
            const s = readState(env, id)
            fs.writeFileSync(stateFileOf(env, id), JSON.stringify({ ...s, concept: '己\n概念' }), 'utf8')
            markDirty(env, id)
            const restore = blockReplace(env, () => true, '第一列\n第二列')
            const r1 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-02') })
            restore()
            const r2 = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-03') })
            assert.deepEqual([...r1.log.lines, ...r2.log.lines].filter((l) => /[\r\n]/.test(l)), [])
            assert.deepEqual(redoLines(r1.log), ['WARN 提煉維護失敗[己 概念]：投影補做未完成，留待下輪：第一列 第二列'])
            assert.ok(r2.log.lines.some((l) => l.startsWith('WARN 提煉投影補正[己 概念]：')), r2.log.lines.join('\n'))
            // 選題之日誌由提煉段自己記(概念名取核心記錄)
            await addNotes(env, ['v4', 'v5', 'v6'], ['己概念'])
            const r3 = await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-04') })
            assert.ok(r3.log.lines.some((l) => l.startsWith('INFO 提煉選題：己 概念×3')), r3.log.lines.join('\n'))
            assert.deepEqual(r3.log.lines.filter((l) => /[\r\n]/.test(l)), [])
        })

        it('標記所指之狀態不可讀(無狀態檔):清除標記、不計失敗', async () => {
            const env = mkEnv([])
            markDirty(env, 'gone')
            const { report } = await runStage(env, scriptAi({}), {}, { clock: fixedClock('2026-10-01') })
            assert.deepEqual([report.detail.repaired, report.detail.maintainFailed, dirtyIds(env)], [0, 0, []])
        })
    })

    it('⑧persistMechanical(維護之投影更新;筆記標題改了)遇手改之 md:覆寫前另存 manual 副本並 WARN「提煉手改另存」,投影照常更新', async function () {
        const concept = '手改維護'
        const env = mkEnv(notesOf('n', concept))
        await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
        const rec = await coreRec(env)
        fs.appendFileSync(rec.file, '\n手改之一行（維護）\n', 'utf8')
        await env.stores.notes.patch('n1', { title: 'n1 新標題' })
        const ai = scriptAi({})
        const { report, log } = await runStage(env, ai, {}, { clock: fixedClock('2026-10-02') })
        // persistMechanical「md(手改偵測:比對舊渲染雜湊與本次者)」;coreStore【手改偵測】「不符即先另存一份再覆寫」
        assert.ok(has(log, new RegExp(`^WARN 提煉手改另存\\[${concept}\\]：核心 md 與上次渲染不符，覆寫前已另存 .+\\.manual\\.txt$`)), log.lines.join('\n'))
        const manualDir = `${env.dirs.state}/core/manual`
        const saved = fs.readdirSync(manualDir)
        assert.equal(saved.length, 1)
        assert.match(textOf(`${manualDir}/${saved[0]}`), /手改之一行（維護）/)
        // EXT-18「投影更新:以現值(標題…)重算證據並渲染,渲染雜湊不同…→ 寫入」:投影已更新(新標題入 md、手改行不在)
        const md = textOf(rec.file)
        assert.match(md, /n1 新標題/)
        assert.doesNotMatch(md, /手改之一行/)
        assert.deepEqual([report.detail.projected, ai.calls.length], [1, 0])
    })

    // ══════════════════════════ ⑨ 步 × 到點 ══════════════════════════

    it('⑨步 × 到點(表驅動;shouldStop 為真):存量、失撐、僅重審、待審專步——不送 AI、本輪不動(狀態檔逐字不變)、不計失敗(各自之失敗帳欄位不增、stat.failed 0、記截止),WARN 寫「因時間預算截止未完成」', async function () {
        /** 步名 → 概念、pass 名(MODE_WORD)、失敗帳欄位、前置(使本輪排得到該步) */
        const STEPS = [
            {
                step: '存量',
                concept: '存量到點',
                word: '出處支持存量覆核',
                field: 'supportTries',
                setup: async (env) => {
                    await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
                    env.settings.extract.standards.supportStock.perRun = 10
                },
            },
            {
                step: '失撐',
                concept: '失撐到點',
                word: '失撐主張找支持',
                field: 'orphanTries',
                setup: async (env, ids) => {
                    await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
                    await env.stores.notes.del(ids[0])
                    tombstone(env, ids[0])
                    // 先一輪讓維護撤出處落盤(失撐專步未開;本質專步到點)
                    await runStage(env, scriptAi({}), { shouldStop: STOP }, { clock: fixedClock('2026-10-01') })
                    env.settings.extract.standards.orphanCheck.perRun = 1
                },
            },
            {
                step: '僅重審',
                concept: '重審到點',
                word: '重審',
                field: 'recheckTries',
                setup: async (env, ids) => {
                    await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
                    writeNote(env.dirs, { id: ids[0] }, `${ids[0]} 之知識(已修訂)`)
                },
            },
            {
                step: '待審',
                concept: '待審到點',
                word: '待審裁決',
                field: 'tries',
                n: 6,
                perRun: 1,
                setup: async (env) => {
                    await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
                    await runStage(env, scriptAi({ draft: draftSupersede, accept: 'fail' }), {}, { clock: fixedClock('2026-10-01') })
                },
            },
        ]
        for (const c of STEPS) {
            const notes = notesOf(`k${STEPS.indexOf(c)}`, c.concept, c.n || 3)
            const env = mkEnv(notes, c.perRun ? { extract: { perRun: c.perRun } } : {})
            panelSeats(env)
            await c.setup(env, notes.map((x) => x.id))
            const rec = await coreRec(env)
            const file = stateFileOf(env, rec.id)
            const before = textOf(file)
            if (c.step === '待審') assert.equal(JSON.parse(before).pendingReview.length, 1, '前提:有待審')
            const ai = scriptAi({})
            const { report, log } = await runStage(env, ai, { shouldStop: STOP }, { clock: fixedClock('2026-10-02') })
            // extractStage【時間預算】「兩棒之間問 shouldStop;截止時本 pass 不套用、不計失敗,下輪再做」;aiCall 步驟①「已到點 → 不送」
            assert.ok(has(log, new RegExp(`^WARN 提煉\\[${c.concept}\\]：${c.word}因時間預算截止未完成（本次不套用、不計失敗，下輪再做）$`)), `${c.step}:\n${log.lines.join('\n')}`)
            assert.equal(ai.calls.length, 0, `${c.step}:到點不送`)
            // 「不套用」:本輪不動
            assert.equal(textOf(file), before, `${c.step}:狀態檔逐字不變`)
            // NO_FAIL_HALTS「截止…不計失敗」;截止計入 stopped
            assert.ok(report.detail.failed === 0 && report.detail.stopped >= 1, `${c.step}:${JSON.stringify([report.detail.failed, report.detail.stopped])}`)
            const led = ledgerOf(env, lkey(c.concept)) || {}
            // mwPass「僅重審、本質、判定小組專步之失敗另立欄位…不動 tries」且截止不計;待審(非 MODES)「時間預算截止只記 lastTriedAt」
            assert.equal(led[c.field] || 0, 0, `${c.step}:${c.field} 不增`)
            if (c.field === 'tries') assert.equal(led.lastTriedAt, '2026-10-02T00:00:00+08:00', '待審:截止只記 lastTriedAt')
        }
    })

    it('⑨步 × 退避(存量、失撐):上次失敗者未滿 1 天之輪不排該步,滿 1 天之輪照排', async () => {
        // 規則:extractSteps「失敗依退避(1、2、4 天)」——主核心亦須過退避才列入須檢
        const STEPS = [
            {
                step: '存量',
                concept: '存量退避',
                kind: 'support',
                due: 'stockDue',
                setup: async (env) => {
                    env.settings.extract.standards.supportStock.perRun = 10
                },
            },
            {
                step: '失撐',
                concept: '失撐退避',
                kind: 'orphan',
                due: 'orphanDue',
                setup: async (env, ids) => {
                    await env.stores.notes.del(ids[0])
                    tombstone(env, ids[0])
                    await runStage(env, scriptAi({}), { shouldStop: STOP }, { clock: fixedClock('2026-10-01') })
                    env.settings.extract.standards.orphanCheck.perRun = 1
                },
            },
        ]
        for (const [k, c] of STEPS.entries()) {
            const notes = notesOf(`h${k}`, c.concept)
            const env = mkEnv(notes)
            panelSeats(env)
            await runStage(env, scriptAi({ draft: draftAll }), {}, { clock: fixedClock('2026-10-01') })
            await c.setup(env, notes.map((x) => x.id))
            const led = ledgerOf(env)
            const tried = { [`${c.kind}Tries`]: 1, [`${c.kind}LastTriedAt`]: '2026-10-01T12:00:00+08:00' }
            fs.writeFileSync(`${env.dirs.state}/${ATTEMPTS_FILE}`, JSON.stringify({ ...led, [lkey(c.concept)]: { ...led[lkey(c.concept)], ...tried } }), 'utf8')
            const dueOn = async (day) => (await runStage(env, scriptAi({}), { shouldStop: STOP }, { clock: fixedClock(day) })).report.detail[c.due]
            assert.equal(await dueOn('2026-10-02'), 0, `${c.step}:退避期內`)
            assert.ok(await dueOn('2026-10-03') > 0, `${c.step}:期滿`)
        }
    })

    // ══════════════════════════ ⑩ 失敗帳寫入失敗 ══════════════════════════

    it('⑩失敗帳寫入失敗(帳檔之位置於本輪中途被目錄占用):逐核心收尾與同義專步之寫帳皆告警「提煉：失敗帳寫入失敗」(須見)、本輪不中斷(兩核心照常落盤、report 照回);位置恢復後下輪照常寫帳', async function () {
        const env = mkEnv(synNotes(), { extract: { standards: { synonymCheck: { perRun: 5 } } } })
        env.settings.extract.standards.ai = { first: { use: 'ck1' }, second: { use: 'ck2' } }
        const ledgerFile = `${env.dirs.state}/${ATTEMPTS_FILE}`
        // 注入:第一次起草時把帳檔之位置建成目錄(開工時之讀帳已過;開工前即占用者讀帳即拋,非本案)
        const blockLedger = (p) => {
            if (!fs.existsSync(ledgerFile)) fs.mkdirSync(ledgerFile)
            return draftAll(p)
        }
        const { report, log } = await runStage(env, scriptAi({ draft: blockLedger, ck1: synCk, ck2: 'fail' }), {}, { clock: fixedClock('2026-10-01') })
        // extractSteps finish()「逐核心收尾…落失敗帳」以 try/catch 告警;同義專步之寫帳同(兩核心各一、同義專步一)
        const lines = log.lines.filter((l) => /提煉：失敗帳寫入失敗（/.test(l))
        assert.equal(lines.length, 3, log.lines.join('\n'))
        // logContract EXTRACT_LOG_MUST_SEE「帳檔寫入失敗(失敗帳、待審丟棄帳;寫入層壞了)」:須見
        assert.ok(lines.every((l) => /^(WARN|ERROR) 提煉：失敗帳寫入失敗（/.test(l) && MUST.test(l)), lines.join('\n'))
        // 寫帳失敗不中斷本輪:兩核心照常落盤
        assert.deepEqual([report.detail.updated, (await env.stores.cores.select()).length], [2, 2])
        assert.ok(fs.statSync(ledgerFile).isDirectory(), '前提:位置仍被占用(注入有效)')
        fs.rmSync(ledgerFile, { recursive: true, force: true })
        const r2 = await runStage(env, scriptAi({ ck1: synCk, ck2: synCk }), {}, { clock: fixedClock('2026-10-02') })
        assert.ok(!has(r2.log, /失敗帳寫入失敗/), r2.log.lines.join('\n'))
        assert.ok(fs.statSync(ledgerFile).isFile(), '位置恢復後照常寫帳')
    })
})
