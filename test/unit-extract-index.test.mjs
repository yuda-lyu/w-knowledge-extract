// unit-extract-index.test.mjs — 一輪建立一次之索引(stores/coreIndex)與名稱候選之前置排除:結果與逐筆比對全部者相同、計算次數不隨核心數平方成長
//
// 規格來源:stores/coreIndex 檔頭【結果相同】【為何】、規則帳本 EXT-48、standards/synonymCheck 之 nameCandidatesOf【先排除必不成立者】。
// 計算次數以可數之事實量測(字形折疊之呼叫次數、邊之讀取次數、名稱之拆字次數),不量時間。
// 執行:自套件根 node <mocha> test/unit-extract-index.test.mjs(暫存落 test/_tmp/extract-index-<pid>,測完即刪;不連網、不開埠)

import assert from 'node:assert/strict'
import { setConceptFold, resetConceptFold } from './tools/captureForTest.mjs'
import { ANN, blankAi, mkEnvIn, runStage, seedCore } from './tools/extractKit.mjs'
import { tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import { coreForKey, isMainCore, isPrimaryCore, liveCoresOf, pickCategories, pickConcepts } from '../src/stores/conceptSelection.mjs'
import { createCoreStore } from '../src/stores/coreStore.mjs'
import { normalizeConcept } from '../src/core/capturePackage.mjs'
import { editDistance, nameCandidatesOf, synonymCandidatesOf } from '../src/standards/synonymCheck.mjs'
import { recheckItemsOf } from '../src/standards/recheck.mjs'
import { auditExtractStandards } from '../src/standards/audit.mjs'
import { planCoreStockFix } from '../src/standards/stockFix.mjs'
import { previewRecheck } from '../src/ops/recheckOps.mjs'

let TMP = ''
let mkEnv
const AT = '2026-10-01T00:00:00+08:00'

/** 固定種子之亂數(mulberry32) */
function rngOf(seed) {
    let s = seed | 0
    const next = () => {
        s = (s + 0x6D2B79F5) | 0
        let t = Math.imul(s ^ (s >>> 15), 1 | s)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    return { next, int: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)] }
}

/** 執行期間字形折疊之呼叫次數(每正規化一次概念名即一次) */
async function foldsIn(run) {
    let n = 0
    setConceptFold((t) => {
        n++
        return t
    })
    try {
        await run()
    }
    finally {
        resetConceptFold()
    }
    return n
}

/** 一個有 n 個主核心(各一篇筆記、一條主張、一條衝突邊)之環境;reads.from 為邊之 from 之讀取次數 */
function manyCores(n) {
    const names = Array.from({ length: n }, (_, i) => `概念${i}號`)
    const env = mkEnv(names.map((name, i) => ({ id: `n${i}`, concepts: [name] })))
    const store = createCoreStore({ dir: env.dirs.coreState })
    const cores = names.map((concept, i) => {
        const id = `k${i}`
        store.save(id, seedCore({ coreId: id, concept, batch: [{ code: 'N1', id: `n${i}` }], at: AT, ops: [{ op: 'add', kind: 'rule', text: `${concept}之規則`, basis: '案例', sources: ['N1'], ...ANN }] }), { expectRev: null })
        return { id, concept, scope: 'concept', status: 'active', version: 1, rev: 1, noteCount: 1, noteIds: [`n${i}`], updatedAt: AT, proposedAt: AT, file: `${env.dirs.core}/${id}.md` }
    })
    const reads = { from: 0 }
    const edges = Array.from({ length: n }, (_, i) => ({
        id: `R${i}`,
        get from() {
            reads.from++
            return `n${i}`
        },
        to: `n${(i + 1) % n}`,
        type: env.domains.relate.conflictType,
        reason: '相反',
        createdAt: AT,
        updatedAt: AT,
    }))
    env.stores.relations = { ...env.stores.relations, select: async () => edges }
    return { env, cores, reads, store }
}

/** 逐對全算之名稱候選(規格之直譯:包含〔較短者 ≥2 字〕先判;其次編輯距離 ≤1〔四字以下〕或 ≤2) */
function bruteCandidates(names) {
    const list = [...new Set(names)].sort()
    const out = []
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
        const [la, lb] = [[...a].length, [...b].length]
        const [short, long] = la <= lb ? [a, b] : [b, a]
        if (Math.min(la, lb) < 2) return
        if (long.includes(short)) out.push({ a, b, by: 'contain' })
        else if (editDistance(a, b) <= (Math.max(la, lb) <= 4 ? 1 : 2)) out.push({ a, b, by: 'edit' })
    }))
    return out
}

describe('unit-extract-index', function() {

    before(() => {
        TMP = tmpRoot('extract-index')
        mkEnv = mkEnvIn(TMP)
        resetConceptFold()
    })
    after(() => {
        resetConceptFold() // 模組級單例,不留給同 worker 之他檔
        removeRoots([TMP])
    })

    describe('①結果相同', () => {
        it('主核心之索引:任一 (scope, 鍵) 所得與 coreForKey 為同一筆、任一記錄之判定與 isPrimaryCore 相同(含分身、同分、已併入、缺欄、重複 id 與空值)', async () => {
            const { primaryIndexOf } = await import('../src/stores/coreIndex.mjs')
            const rng = rngOf(7)
            let twins = 0
            for (let round = 0; round < 200; round++) {
                const cores = Array.from({ length: 1 + rng.int(14) }, (_, i) => (rng.next() < 0.05
                    ? null
                    : {
                        id: rng.pick([`k${i}`, `k${i}`, `k${rng.int(14)}`, undefined]),
                        concept: rng.pick(['甲', '甲 ', '乙', 'AB', 'ab', '', undefined]),
                        scope: rng.pick(['concept', 'concept', undefined, 'category']),
                        status: rng.pick(['active', undefined, 'merged']),
                        version: rng.pick([1, 1, 2, undefined]),
                        noteCount: rng.pick([3, 3, 4, undefined]),
                        updatedAt: rng.pick([AT, '2026-09-30T16:00:00Z', '2026-10-02T00:00:00+08:00', '壞值', undefined]),
                    }))
                const idx = primaryIndexOf(liveCoresOf(cores))
                for (const scope of ['concept', 'category', 'none']) {
                    for (const key of ['甲', '乙', 'ab', '', '無']) {
                        const want = coreForKey(cores, scope, key)
                        assert.ok(idx.coreOf(scope, key) === want, `${round} ${scope}|${key}`)
                    }
                }
                for (const c of cores) {
                    assert.equal(idx.isPrimary(c), isPrimaryCore(c, cores), `${round} ${JSON.stringify(c)}`)
                    if (c && c.status !== 'merged' && !isPrimaryCore(c, cores)) twins++
                }
            }
            assert.ok(twins > 100, `前提:樣本含足夠之分身(${twins})`)
        })

        it('選題取主核心:同鍵多核心時,概念層與類別層所取者與 coreForKey 相同,與陣列之序無關', () => {
            const notes = Array.from({ length: 3 }, (_, i) => ({ id: `n${i}`, concepts: ['甲'], category: '甲', createdAt: AT, relatedAt: AT }))
            const cores = [
                { id: 'a', concept: '甲', version: 1 }, { id: 'b', concept: '甲', version: 3 }, { id: 'c', concept: '甲', version: 9, status: 'merged' },
                { id: 'd', concept: '甲', scope: 'category', version: 2 }, { id: 'e', concept: '甲', scope: 'category', version: 7 },
            ]
            const o = { minPending: 1, minGain: 1, maxWaitDays: 0, now: Date.parse('2026-11-01T00:00:00Z') }
            for (const list of [cores, cores.slice().reverse()]) {
                assert.deepEqual([pickConcepts(notes, list, o)[0].core.id, pickCategories(notes, list, o)[0].core.id], ['b', 'e'])
                assert.deepEqual([coreForKey(list, 'concept', '甲').id, coreForKey(list, 'category', '甲').id], ['b', 'e'])
            }
        })

        it('重審項:只給觸及被引用筆記之邊並另給全部邊之 id,與給全部邊者相同(次序、同 id 重複之邊、兩端皆引用、已見與已撤銷之衝突)', async () => {
            const { edgesTouchingOf } = await import('../src/stores/coreIndex.mjs')
            const rng = rngOf(11)
            const seen = { conflict: 0, conflictGone: 0 }
            for (let round = 0; round < 200; round++) {
                const nid = () => `n${rng.int(12)}`
                const notesById = new Map(Array.from({ length: 11 }, (_, i) => [`n${i}`, { id: `n${i}`, createdAt: `2026-09-${String(1 + rng.int(28)).padStart(2, '0')}T00:00:00+08:00` }]))
                const edges = Array.from({ length: rng.int(20) }, () => ({ id: `R${rng.int(14)}`, from: nid(), to: nid(), createdAt: AT }))
                const cited = [nid(), nid(), nid()]
                const s = {
                    claims: [{ id: 'C1', status: 'active', sources: cited, history: [] }],
                    disputes: [{ id: 'D1', status: 'open', sides: [{ sources: [cited[0]], claims: ['C1'] }] }],
                    consumed: cited,
                    seenConflicts: [`R${rng.int(14)}`, `R${rng.int(18)}`],
                }
                const conflictEvents = [{ edgeId: `R${rng.int(18)}`, from: nid(), to: nid(), at: AT, kind: 'revoked' }, { edgeId: `R${rng.int(18)}`, from: cited[0], to: nid(), at: AT, kind: 'revoked' }]
                const o = { notesById, keyOf: () => 'k', version: '', conflictEvents }
                const all = recheckItemsOf(s, { ...o, conflictEdges: edges })
                const some = recheckItemsOf(s, { ...o, conflictEdges: edgesTouchingOf(edges)(new Set(cited)), conflictIds: new Set(edges.map((e) => e.id)) })
                assert.deepEqual(some, all, String(round))
                for (const x of all) seen[x.reason]++
            }
            assert.ok(seen.conflict > 100 && seen.conflictGone > 10, `前提:樣本含兩種重審項(${JSON.stringify(seen)})`)
        })

        it('名稱相近之候選:集合與次序和逐對全算者相同(含單字、包含、前後增刪字、擴充平面字與半個字元)', () => {
            const rng = rngOf(3)
            const CHARS = [...'甲乙丙丁戊己庚辛壬癸abAB', '\u{20000}', '\u{20020}', '\ud840', '\udc00', '\u{1f600}']
            const by = { edit: 0, contain: 0 }
            for (let round = 0; round < 60; round++) {
                const names = Array.from({ length: 30 }, () => Array.from({ length: 1 + rng.int(7) }, () => rng.pick(CHARS)).join(''))
                // 由既有之名改字、增字、刪字而得者:使距離 1、2、3 皆有足夠樣本
                for (const base of names.slice(0, 12)) {
                    const chars = [...base]
                    for (let k = 1 + rng.int(3); k > 0; k--) chars.splice(rng.int(chars.length + 1), rng.int(2), ...(rng.int(2) ? [rng.pick(CHARS)] : []))
                    names.push(chars.join(''))
                }
                const list = names.filter((x) => x && x === x.trim())
                const want = bruteCandidates(list)
                assert.deepEqual(nameCandidatesOf(list), want, String(round))
                for (const x of want) by[x.by]++
            }
            assert.ok(by.edit > 200 && by.contain > 200, `前提:兩種候選皆有足夠樣本(${JSON.stringify(by)})`)
        })
    })

    describe('②計算次數與核心數成比例(各步每核心之正規化為定數,不逐核心比對全部)', () => {
        const N = 60

        it('選題、同義候選、符合度掃描、存量預演、重審預覽', async () => {
            const { env, cores, store } = manyCores(N)
            env.stores.cores = { ...env.stores.cores, select: async () => cores }
            const notes = await env.stores.notes.select()
            const deps = { stores: env.stores, dirs: env.dirs, domain: env.domains.extract, relateDomain: env.domains.relate }
            const holds = cores.map((c) => ({ id: `core:${c.id}:ES3`, object: 'core', oid: c.id, std: 'ES3', status: 'open', reason: '待查', owner: 'user', at: AT, since: AT }))
            const runs = {
                pickConcepts: () => assert.equal(pickConcepts(notes, cores, { minNotes: 1 }).length, 0),
                pickCategories: () => pickCategories(notes.map((x, i) => ({ ...x, category: `類${i}` })), cores.map((c, i) => ({ ...c, scope: 'category', concept: `類${i}` })), { minNotes: 1 }),
                synonymCandidatesOf: () => assert.equal(synonymCandidatesOf({ cores, loadUsable: (id) => store.loadUsable(id), stateDir: env.dirs.state }).names.length, N),
                auditExtractStandards: async () => assert.equal((await auditExtractStandards(deps)).counts.cores, N),
                planCoreStockFix: async () => assert.equal((await planCoreStockFix({ ...deps, stores: { ...env.stores, holds: { ...env.stores.holds, select: async () => holds } } }, { at: AT })).resolvable.length, N),
                previewRecheck: async () => assert.equal((await previewRecheck(deps)).length, N),
            }
            const got = {}
            for (const [name, run] of Object.entries(runs)) got[name] = await foldsIn(run)
            // 逐核心比對全部者 ≥ N×N(3,600);建索引者每核心數次
            for (const [name, n] of Object.entries(got)) assert.ok(n >= N && n <= 12 * N, `${name}:${JSON.stringify(got)}`)
        })

        it('提煉段之一輪(首見基準之寫入、其後之無變更輪、時間足夠而排專步之輪皆然):主核心判定、投影收尾、重審項之邊', async () => {
            const { env, cores, reads } = manyCores(N)
            await env.stores.cores.insertNew(cores)
            // 剩餘時間不足 minRemainingMs(預設 15 分)者只做維護,不選題、不排專步
            const round = async (e = env, remainingMs = 60_000) => {
                reads.from = 0
                let r
                const folds = await foldsIn(async () => {
                    r = await runStage(e, blankAi, {}, { remainingMs })
                })
                return { folds, edges: reads.from, detail: r.report.detail, lines: r.log.lines }
            }
            const first = await round()
            assert.deepEqual([first.detail.baselined, first.detail.maintainFailed], [N, 0], '前提:全部核心皆寫入一次')
            const second = await round()
            assert.deepEqual([second.detail.baselined, second.detail.maintainFailed], [0, 0], '前提:第二輪無變更')
            // 時間足夠者:選題與專步之篩選皆執行;重審未到期、無本質專步,故不呼叫 AI
            const k = env.settings.extract
            const full = await round({
                ...env,
                settings: { ...env.settings, extract: { ...k, recheck: { ...k.recheck, waitDays: 1e6 } } },
                domains: { ...env.domains, extract: { ...env.domains.extract, buildEssencePrompt: undefined } },
            }, 3_600_000)
            assert.deepEqual([full.detail.concepts, full.detail.failed, full.lines.some((x) => /無累積足量新筆記的概念/.test(x))], [0, 0, true], '前提:已過時間之檢查而無事可做')
            const rounds = { first, second, full }
            const got = JSON.stringify(Object.entries(rounds).map(([n, x]) => [n, x.folds, x.edges]))
            assert.ok(Object.values(rounds).every((x) => x.folds >= N && x.folds <= 30 * N), `正規化次數 ${got}`)
            assert.ok(Object.values(rounds).every((x) => x.edges <= 12 * N), `邊之讀取次數 ${got}`)
        })

        it('重審預覽:邊之讀取次數與邊數成比例', async () => {
            const { env, cores, reads } = manyCores(N)
            env.stores.cores = { ...env.stores.cores, select: async () => cores }
            const rows = await previewRecheck({ stores: env.stores, dirs: env.dirs, domain: env.domains.extract, relateDomain: env.domains.relate })
            assert.equal(rows.length, N, '前提:每個核心皆有新判衝突')
            assert.ok(reads.from <= 12 * N, String(reads.from))
        })

        it('名稱相近之候選:名稱只各拆字一次,必不成立之對不算編輯距離', () => {
            const rng = rngOf(5)
            const names = Array.from({ length: 200 }, (_, i) => `${String.fromCodePoint(0x4e00 + i * 7)}${String.fromCodePoint(0x6000 + i * 11)}${String.fromCodePoint(0x7000 + rng.int(4000))}${String.fromCodePoint(0x8000 + i * 13)}`)
            const own = String.prototype[Symbol.iterator]
            let spreads = 0
            String.prototype[Symbol.iterator] = function() { // eslint-disable-line no-extend-native
                spreads++
                return own.call(this)
            }
            try {
                nameCandidatesOf(names)
            }
            finally {
                String.prototype[Symbol.iterator] = own // eslint-disable-line no-extend-native
            }
            const pairs = names.length * (names.length - 1) / 2
            assert.ok(spreads < pairs / 4, `拆字 ${spreads} 次;相異之對 ${pairs}`)
        })
    })

    it('同一輪內名稱之鍵只算一次;另一輪另起(折疊設定於兩輪之間改變者,新輪依新設定)', async () => {
        const { conceptKeyIn } = await import('../src/stores/coreIndex.mjs')
        const [a, b] = [{}, {}]
        const n = await foldsIn(() => {
            for (let i = 0; i < 5; i++) assert.equal(conceptKeyIn(a, ' 甲A '), normalizeConcept(' 甲A '))
        })
        assert.equal(n, 1 + 5, '備忘 1 次、對照組 5 次')
        setConceptFold((t) => t.replace('甲', '乙'))
        try {
            assert.deepEqual([conceptKeyIn(b, '甲'), conceptKeyIn(b, undefined)], ['乙', normalizeConcept(undefined)])
        }
        finally {
            resetConceptFold()
        }
        assert.equal(isMainCore({ id: 'k', concept: '甲' }, [{ id: 'k', concept: '甲' }]), true)
    })
})
