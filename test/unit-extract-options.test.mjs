// unit-extract-options.test.mjs — 決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效即拋且先於任何讀寫;空陣列＝一項都不選;
//   未給(undefined、null)才用預設;會讀寫資料之入口含不認得之鍵即拋
//
// 【全集】各入口之可用鍵取自原始碼之 *_OPT_KEYS;每一個鍵須於下列 KEYS 有其種類,或列於 FREE 並寫明由何處檢查——新增鍵而未歸類即紅。

import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fixedClock, mkEnvIn, noAi, runStage, seedCore, ANN } from './tools/extractKit.mjs'
import { PKG_ROOT, tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import { boolOf, countOf, estrOf, funOf, strictReader, strListOf } from '../src/core/extractOptions.mjs'
import { lockOptOf } from '../src/ops/opLock.mjs'
import { regenCore } from '../src/ops/regenCore.mjs'
import { reviveClaims } from '../src/ops/reviveClaims.mjs'
import { rollbackCore } from '../src/ops/rollbackCore.mjs'
import { mwSelectNotes } from '../src/stages/extractChain.mjs'
import { stageExtract } from '../src/stages/extractStage.mjs'
import { auditExtractStandards } from '../src/standards/audit.mjs'
import { applyCoreStockFix, planCoreStockFix, rollbackCoreStockFix } from '../src/standards/stockFix.mjs'
import { coreStoreOf } from '../src/stores/coreStore.mjs'

/** 各種類:給了而無效之值與訊息所載之說明 */
const KIND = {
    bool: { bads: ['true', 1, 0, {}, []], what: 'a boolean' },
    pint: { bads: [0, -1, 1.5, 'x', '', NaN, Infinity, true, {}, [1]], what: 'a positive integer' },
    int: { bads: [-1, 1.5, 'x', '', NaN, true, {}], what: 'a non-negative integer' },
    num: { bads: [-1, 'x', NaN, true, {}], what: 'a non-negative number' },
    finite: { bads: ['x', '1', NaN, Infinity, true, {}], what: 'a finite number' },
    fun: { bads: ['x', 1, true, {}], what: 'a function' },
    str: { bads: ['', 1, true, {}, ['x']], what: 'a non-empty string' },
    obj: { bads: ['x', 1, true, [], () => {}], what: 'an object' },
    list: { bads: ['k1', 1, true, {}, new Set(['k1'])], what: 'an array', items: [1, '', null, {}, ['k1']] },
}

/** 讀寫任一集合或目錄即拋之依賴:選項之檢查須先於此 */
const untouchable = () => {
    const trap = (what) => new Proxy({}, {
        get: (t, k) => {
            if (typeof k === 'symbol') return undefined
            return () => {
                throw new Error(`檢查之前已讀寫：${what}.${k}`)
            }
        },
    })
    return { notes: trap('notes'), cores: trap('cores'), relations: trap('relations'), holds: trap('holds'), checks: trap('checks'), docs: trap('docs') }
}

describe('unit-extract-options', function() {
    this.timeout(120_000)

    let TMP = ''
    let mkEnv = null
    let domain = null
    before(() => {
        TMP = tmpRoot('extract-options')
        mkEnv = mkEnvIn(TMP)
        domain = mkEnv([]).domains.extract
    })
    after(() => removeRoots([TMP]))
    const dirsOf = () => ({ core: `${TMP}/無/core`, coreState: `${TMP}/無/core`, state: `${TMP}/無/state` })

    /** 入口 → { run(選項), file:原始檔, keysName:可用鍵常數, keys:{ 鍵 → 種類 }, free:{ 鍵 → 由何處檢查 }, base:必要之其他選項 } */
    const ENTRIES = {
        auditExtractStandards: {
            run: (o) => auditExtractStandards({ stores: untouchable(), dirs: dirsOf(), domain }, o),
            file: 'standards/audit.mjs',
            keysName: 'AUDIT_OPT_KEYS',
            keys: { only: 'list', material: 'bool', materialOf: 'fun', onNote: 'fun', maxIds: 'int', disputeCheck: 'obj', nowMs: 'finite' },
        },
        planCoreStockFix: {
            run: (o) => planCoreStockFix({ stores: untouchable(), dirs: dirsOf(), domain }, o),
            file: 'standards/stockFix.mjs',
            keysName: 'PLAN_OPT_KEYS',
            keys: { stds: 'list', ids: 'list', limit: 'pint', material: 'bool' },
            free: { at: '時刻字串(stockAtOf)' },
        },
        applyCoreStockFix: {
            run: (o) => applyCoreStockFix({ stores: untouchable(), dirs: dirsOf(), domain }, { items: [], unfixable: [] }, o),
            file: 'standards/stockFix.mjs',
            keysName: 'APPLY_OPT_KEYS',
            keys: { material: 'bool', ledgerFile: 'str' },
            free: { at: '須帶時差(msOfTimeTZParam)', stamp: '14 碼(standardsFixProducedOf)', onRow: '逐列之回呼(無效者不呼叫;不影響範圍)' },
        },
        rollbackCoreStockFix: {
            run: (o) => rollbackCoreStockFix({ stores: untouchable(), dirs: dirsOf(), domain }, [], o),
            file: 'standards/stockFix.mjs',
            keysName: 'UNDO_OPT_KEYS',
            keys: { acceptCurrent: 'bool', ledgerFile: 'str' },
            free: { at: '時刻字串(stockAtOf)' },
        },
        regenCore: {
            run: (o) => regenCore(untouchable(), '甲', { dirs: dirsOf(), ...o }),
            file: 'ops/regenCore.mjs',
            keysName: 'REGEN_OPT_KEYS',
            keys: { lockFile: 'str', staleMs: 'pint', stamp: 'str', dryRun: 'bool' },
            free: { dirs: '必給(regenDirs)', domain: '不讀(供與 rollbackCore 共用選項之呼叫端)', by: '記錄用之文字', clock: 'resolveClockCfg' },
        },
        rollbackCore: {
            run: (o) => rollbackCore(untouchable(), '甲', { dirs: dirsOf(), domain, toVersion: 1, ...o }),
            file: 'ops/rollbackCore.mjs',
            keysName: 'ROLLBACK_OPT_KEYS',
            keys: { lockFile: 'str', staleMs: 'pint', stamp: 'str', dryRun: 'bool' },
            free: { dirs: '必給', domain: '必給', toVersion: '無效者以拒絕碼 to-version-invalid 回報', by: '記錄用之文字', clock: 'resolveClockCfg' },
        },
        reviveClaims: {
            run: (o) => reviveClaims({ stores: untouchable(), dirs: dirsOf(), domain }, { core: 'k', ids: ['C1'], by: '某人', ruling: '成立', ...o }),
            file: 'ops/reviveClaims.mjs',
            keysName: 'REVIVE_OPT_KEYS',
            keys: { ids: 'list', lockFile: 'str', staleMs: 'pint' },
            free: { core: '必給', by: '必給', ruling: '必給', stamp: '14 碼(standardsFixProducedOf)' },
        },
    }
    const throwsWith = (run, o, message) => assert.rejects(async () => run(o), (e) => {
        assert.equal(e.message, message)
        return true
    })

    describe('①會讀寫資料之入口', () => {
        for (const [name, x] of Object.entries(ENTRIES)) {
            it(`${name}:可用鍵皆有歸類;給了而無效即拋、不認得之鍵即拋,皆先於任何讀寫`, async () => {
                const code = fs.readFileSync(path.join(PKG_ROOT, 'src', x.file), 'utf8')
                const listed = new RegExp(`const ${x.keysName} = Object\\.freeze\\(\\[([^\\]]*)\\]\\)`).exec(code)[1].match(/\w+/g)
                assert.deepEqual([...Object.keys(x.keys), ...Object.keys(x.free || {})].sort(), [...listed].sort())
                for (const [key, kind] of Object.entries(x.keys)) {
                    const { bads, what, items } = KIND[kind]
                    for (const v of bads) await throwsWith(x.run, { [key]: v }, `invalid opt.${key}: must be ${what}`)
                    for (const v of items || []) await throwsWith(x.run, { [key]: ['a', v] }, `invalid opt.${key}[1]: must be a non-empty string`)
                }
                const typo = Object.keys(x.keys)[0].toUpperCase()
                await assert.rejects(async () => x.run({ [typo]: undefined }), (e) => e.message.startsWith(`${name} 之 opt 含不認得之鍵：${typo}（可用：`))
                for (const v of name === 'regenCore' || name === 'rollbackCore' || name === 'reviveClaims' ? [] : ['x', 1, [], true]) await assert.rejects(async () => x.run(v), /opt.*must be|invalid opt/, String(v))
            })
        }

        it('auditExtractStandards 之 disputeCheck:內層之鍵同樣嚴格', async () => {
            const { run } = ENTRIES.auditExtractStandards
            for (const v of KIND.int.bads) await throwsWith(run, { disputeCheck: { minVersions: v } }, 'invalid opt.disputeCheck.minVersions: must be a non-negative integer')
            for (const v of KIND.num.bads) await throwsWith(run, { disputeCheck: { waitDays: v } }, 'invalid opt.disputeCheck.waitDays: must be a non-negative number')
            await assert.rejects(async () => run({ disputeCheck: { minVersion: 1 } }), /opt\.disputeCheck 含不認得之鍵：minVersion（可用：/)
        })
    })

    describe('②範圍:空陣列＝一項都不選;未給才是全部', () => {
        /** 兩個核心皆有可由程式修者(主張為簡體,ES3)與修不了者(無標注、無本質) */
        async function stocked() {
            const e = mkEnv([{ id: 'n1', concepts: ['甲'] }])
            const store = coreStoreOf(e.dirs)
            for (const [id, concept] of [['k1', '甲'], ['k2', '乙']]) {
                const s = seedCore({ coreId: id, concept, batch: [{ code: 'N1', id: 'n1' }], at: '2026-10-01T00:00:00+08:00', ops: [{ op: 'add', ref: 'r', kind: 'rule', text: `${concept}之成本會侵蝕收益`, basis: '案例', sources: ['N1'], ...ANN }] })
                Object.assign(s.claims[0], { text: `${concept}之成本会侵蚀收益`, critique: '', pros: [], cons: [] })
                const saved = store.save(id, s)
                await e.stores.cores.replace({ id, concept, scope: 'concept', status: 'active', version: saved.version, rev: saved.rev, file: `${e.dirs.core}/${id}.md` })
            }
            return { stores: e.stores, dirs: e.dirs, domain: e.domains.extract, relateDomain: e.domains.relate, settings: e.settings }
        }

        it('planCoreStockFix 之 ids、stds、limit', async () => {
            const deps = await stocked()
            /** 處置項與修不了者所涉之核心 */
            const idsOf = async (o) => {
                const plan = await planCoreStockFix(deps, o)
                return [plan.items.map((x) => x.id).sort(), [...new Set(plan.unfixable.map((x) => String(x.id).split('#')[0]))].sort()]
            }
            const all = await idsOf()
            assert.deepEqual(all, [['k1', 'k2'], ['k1', 'k2']], '前提：兩個核心皆有可修者與修不了者')
            for (const none of [undefined, null]) assert.deepEqual(await idsOf({ ids: none, stds: none, limit: none, material: none }), all)
            assert.deepEqual(await idsOf({ ids: [] }), [[], []])
            assert.deepEqual(await idsOf({ stds: [] }), [[], []])
            assert.deepEqual(await idsOf({ ids: ['k2'] }), [['k2'], ['k2']])
            assert.deepEqual(await idsOf({ ids: ['不存在'] }), [[], []])
            for (const limit of [1, '1']) assert.deepEqual(await idsOf({ limit }), [['k1'], ['k1', 'k2']], '整數收數字字串；修不了者照列')
            for (const none of [{ ids: [] }, { stds: [] }]) assert.deepEqual((await planCoreStockFix({ stores: untouchable(), dirs: deps.dirs, domain: deps.domain }, none)).items, [], '一項都不選：不讀任何集合')
        })

        it('修不了者之判定材料取自 deps.domain(預演列出、套用登錄待判,與掃描同一份長度上限)', async () => {
            const deps = await stocked()
            // 主張之長度上限 2(硬上限為其 2 倍)：以內建上限判定者兩個主張皆合格
            deps.domain = { ...deps.domain, limits: { ...deps.domain.limits, text: 2 } }
            const plan = await planCoreStockFix(deps, { stds: ['ES1'] })
            assert.deepEqual(plan.unfixable.map((x) => [x.id, x.std]), [['k1#C1', 'ES1'], ['k2#C1', 'ES1']])
            const r = await applyCoreStockFix(deps, plan)
            assert.deepEqual([r.held.map((x) => x.key), r.stale, r.errors], [['core:k1:ES1', 'core:k2:ES1'], [], []])
        })

        it('auditExtractStandards 之 only、maxIds', async () => {
            const deps = await stocked()
            const listed = async (o) => Object.keys((await auditExtractStandards(deps, o)).standards).sort()
            const all = await listed()
            assert.ok(all.length > 5, all.join('、'))
            assert.deepEqual(await listed({ only: null }), all)
            assert.deepEqual(await listed({ only: [] }), [])
            assert.deepEqual(await listed({ only: ['ES3'] }), ['ES3'])
            const idsAt = async (o) => (await auditExtractStandards(deps, { only: ['ES3'], ...o })).standards.ES3.violations.length
            assert.deepEqual([await idsAt(), await idsAt({ maxIds: null }), await idsAt({ maxIds: 1 }), await idsAt({ maxIds: '1' }), await idsAt({ maxIds: 0 })], [2, 2, 1, 1, 0])
        })
    })

    describe('③提煉段之覆寫鍵與共用讀法', () => {
        it('stageExtract、mwSelectNotes:建立時即驗(不待執行);未給取設定;有效者照用', async () => {
            const keys = { minNotes: 'pint', notesPerTarget: 'pint', parallel: 'int', minRemainingMs: 'int', shouldStop: 'fun', deadline: 'fun' }
            for (const [key, kind] of Object.entries(keys)) {
                for (const v of KIND[kind].bads) assert.throws(() => stageExtract({ [key]: v }), { message: `invalid opt.${key}: must be ${KIND[kind].what}` }, `${key}：${String(v)}`)
                assert.doesNotThrow(() => stageExtract({ [key]: undefined }))
                assert.doesNotThrow(() => stageExtract({ [key]: null }))
            }
            for (const v of ['true', 1, true, [], { minNotes: '3' }, { minNote: 3 }]) assert.throws(() => stageExtract({ categoryFallback: v }), /^Error: invalid opt\.categoryFallback: must be /, JSON.stringify(v))
            for (const v of [null, false, {}, { minNotes: 3, minGain: 1 }]) assert.doesNotThrow(() => stageExtract({ categoryFallback: v }), JSON.stringify(v))
            for (const v of KIND.pint.bads) assert.throws(() => mwSelectNotes({ notesPerTarget: v }), { message: 'invalid opt.notesPerTarget: must be a positive integer' })
            // 覆寫生效:門檻 3 篇者,兩篇之概念不選
            const picked = async (o) => {
                const e = mkEnv([{ id: 'n1', concepts: ['甲'] }, { id: 'n2', concepts: ['甲'] }])
                const { detail } = (await runStage(e, noAi, { shouldStop: () => true, ...o }, { clock: fixedClock('2026-10-05') })).report
                return [detail.concepts, detail.stopped]
            }
            assert.deepEqual([await picked(), await picked({ minNotes: null }), await picked({ minNotes: '2' }), await picked({ minNotes: '3' })], [[1, 1], [1, 1], [1, 1], [0, 0]])
        })

        it('extractOptions:未給取預設;整數收數字字串;opt 給了而非一般物件即拋;讀取鎖之選項', () => {
            const rd = strictReader('f', { n: '2', zero: 0, b: false, f: assert.ok, s: 'x', list: ['a'], none: null })
            assert.deepEqual([countOf(rd, 'n', 9), countOf(rd, 'zero', 9, 0), countOf(rd, 'none', 9), countOf(rd, 'absent', 9)], [2, 0, 9, 9])
            assert.deepEqual([boolOf(rd, 'b', true), boolOf(rd, 'none', true), funOf(rd, 'f'), funOf(rd, 'none')], [false, true, assert.ok, null])
            assert.deepEqual([estrOf(rd, 's'), estrOf(rd, 'none'), strListOf(rd, 'list'), strListOf(rd, 'none')], ['x', undefined, ['a'], undefined])
            assert.throws(() => countOf(rd, 'zero', 9), { message: 'invalid opt.zero: must be a positive integer' })
            for (const none of [undefined, null]) assert.equal(countOf(strictReader('f', none), 'n', 9), 9)
            for (const v of ['x', 1, true, [], new Map()]) assert.throws(() => strictReader('f', v), /must be/, String(v))
            assert.throws(() => strictReader('f', { a: 1, dryrun: true }, 'opt', ['dryRun', 'a']), { message: 'f 之 opt 含不認得之鍵：dryrun（可用：dryRun、a）' })
            assert.throws(() => strictReader('f', { x: 1 }, undefined, ['a']), { message: 'f 之 opt 含不認得之鍵：x（可用：a）' }, '名稱未給者為 opt')
            assert.deepEqual(lockOptOf(strictReader('f', {})), { lockFile: undefined, staleMs: undefined })
            assert.deepEqual(lockOptOf(strictReader('f', { lockFile: 'a.lock', staleMs: '5' })), { lockFile: 'a.lock', staleMs: 5 })
        })
    })
})
