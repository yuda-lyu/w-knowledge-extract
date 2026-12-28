// unit-extract-options.test.mjs — 決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效即拋且先於任何讀寫;空陣列＝一項都不選;
//   未給(undefined、null)才用預設;會讀寫資料之入口含不認得之鍵即拋;必要之陣列與字串(位置參數、計畫之欄)未給亦拋
//
// 【全集】各入口之可用鍵取自原始碼之 *_OPT_KEYS;每一個鍵須於下列 KEYS 有其種類,或列於 FREE 並寫明由何處檢查——新增鍵而未歸類即紅。

import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fixedClock, mkEnvIn, noAi, runStage, seedCore, ANN } from './tools/extractKit.mjs'
import { PKG_ROOT, tmpRoot, removeRoots, resetConceptFold } from './tools/extractTestKit.mjs'
import { arrArg, boolOf, countOf, estrArg, estrOf, fileStampArg, funOf, isFileStamp, stampOf, strictReader, strListArg, strListOf } from '../src/core/extractOptions.mjs'
import { resolveExtractSettings } from '../src/core/extractSettings.mjs'
import { createExtractDomain } from '../src/domain/extractDomain.mjs'
import { createExtractRuntime } from '../src/extractRuntime.mjs'
import { lockOptOf } from '../src/ops/opLock.mjs'
import { regenCore } from '../src/ops/regenCore.mjs'
import { reviveClaims } from '../src/ops/reviveClaims.mjs'
import { rollbackCore } from '../src/ops/rollbackCore.mjs'
import { mwSelectNotes } from '../src/stages/extractChain.mjs'
import { stageExtract } from '../src/stages/extractStage.mjs'
import { auditExtractStandards } from '../src/standards/audit.mjs'
import { coreFixOf, CORE_FIX_STDS } from '../src/standards/coreStockFix.mjs'
import { applyCoreStockFix, planCoreStockFix, readCoreStockLedger, rollbackCoreStockFix, verifyCoreStockChain } from '../src/standards/stockFix.mjs'
import { DEFAULT_LIMITS } from '../src/stores/coreState.mjs'
import { coreStoreOf } from '../src/stores/coreStore.mjs'
import { saveLedgerJson } from '../src/stores/extractFiles.mjs'
import { cancelRebaseline, rebaselineDone, requestRebaseline } from '../src/stores/rebaseline.mjs'
import { writeRegenIntents } from '../src/stores/regenIntent.mjs'

/** 各種類:給了而無效之值與訊息所載之說明 */
const KIND = {
    bool: { bads: ['true', 1, 0, {}, []], what: 'a boolean' },
    pint: { bads: [0, -1, 1.5, 'x', '', NaN, Infinity, true, {}, [1]], what: 'a positive integer' },
    int: { bads: [-1, 1.5, 'x', '', NaN, true, {}], what: 'a non-negative integer' },
    num: { bads: [-1, 'x', NaN, true, {}], what: 'a non-negative number' },
    finite: { bads: ['x', '1', NaN, Infinity, true, {}], what: 'a finite number' },
    fun: { bads: ['x', 1, true, {}], what: 'a function' },
    str: { bads: ['', 1, true, {}, ['x']], what: 'a non-empty string' },
    // 檔名段:非字串與空字串之訊息同 str;不能作檔名之字串見〈檔名時戳〉
    seg: { bads: ['', 1, true, {}, ['x']], what: 'a non-empty string' },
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
    after(() => {
        resetConceptFold() // 執行期件之組裝會設概念折疊(模組級單例)
        removeRoots([TMP])
    })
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
            keys: { lockFile: 'str', staleMs: 'pint', stamp: 'seg', by: 'str', dryRun: 'bool' },
            free: { dirs: '必給(regenDirs)', domain: '不讀(供與 rollbackCore 共用選項之呼叫端)', clock: 'resolveClockCfg;時鐘值見〈時刻與時戳〉' },
        },
        rollbackCore: {
            run: (o) => rollbackCore(untouchable(), '甲', { dirs: dirsOf(), domain, toVersion: 1, ...o }),
            file: 'ops/rollbackCore.mjs',
            keysName: 'ROLLBACK_OPT_KEYS',
            keys: { lockFile: 'str', staleMs: 'pint', stamp: 'seg', by: 'str', dryRun: 'bool' },
            free: { dirs: '必給', domain: '必給', toVersion: '無效者以拒絕碼 to-version-invalid 回報', clock: 'resolveClockCfg' },
        },
        readCoreStockLedger: {
            // 帳檔之位置為資料夾:一讀即拋 EISDIR,故下列之拒收皆先於讀檔
            run: (o) => readCoreStockLedger(TMP, o),
            file: 'standards/stockFix.mjs',
            keysName: 'LEDGER_OPT_KEYS',
            keys: { at: 'str', allowBad: 'bool' },
            free: { since: '時刻字串(抓取套件之 stockLedgerRowsOf)' },
        },
        requestRebaseline: {
            run: (o) => requestRebaseline(dirsOf(), '2026-10-01T00:00:00+08:00', ['n1'], o),
            file: 'stores/rebaseline.mjs',
            keysName: 'REBASELINE_OPT_KEYS',
            keys: { by: 'str' },
        },
        createExtractRuntime: {
            run: (o) => createExtractRuntime({}, resolveExtractSettings({}), o),
            file: 'extractRuntime.mjs',
            keysName: 'RUNTIME_OPT_KEYS',
            keys: { vocab: 'obj' },
            free: { prompts: 'promptOverridesOf', domains: 'promptDomainConflicts、mergeDomains', relateDomain: 'relateDomainNeedsOf' },
        },
        createExtractDomain: {
            run: (o) => createExtractDomain(o),
            file: 'domain/extractDomain.mjs',
            keysName: 'DOMAIN_OPT_KEYS',
            keys: { limits: 'obj' },
            free: { vocab: 'resolveExtractVocab', prompts: 'promptOverridesOf', locale: 'resolveLocale' },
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

    describe('①之二 必要之陣列與字串、時刻與檔名時戳:先於任何讀寫', () => {
        const AT = '2026-10-01T00:00:00+08:00'
        const TZ = 'must be a time string with timezone: YYYY-MM-DDTHH:mm:ss[.sss] followed by Z or ±hh:mm'
        const depsOf = () => ({ stores: untouchable(), dirs: dirsOf(), domain })
        const NOT_LISTS = [undefined, null, 'x', 1, true, {}, { rows: [] }, new Set(['x'])]

        it('存量處置之帳列、計畫之各種項:非陣列即拋(當成空者回「0 筆、沒有問題」);空陣列照收', async () => {
            for (const v of NOT_LISTS) {
                await throwsWith((o) => verifyCoreStockChain(depsOf(), o), v, 'invalid rows: must be an array')
                await throwsWith((o) => rollbackCoreStockFix(depsOf(), o), v, 'invalid rows: must be an array')
            }
            assert.deepEqual(await verifyCoreStockChain(depsOf(), []), { checked: 0, problems: [] })
            assert.equal((await rollbackCoreStockFix(depsOf(), [])).restored, 0)
            const apply = (plan) => applyCoreStockFix(depsOf(), plan, { at: AT })
            for (const v of ['x', 1, true, [], [{ object: 'core', id: 'k1' }]]) await throwsWith(apply, v, 'invalid plan: must be a readable object')
            for (const v of [undefined, null, {}, { item: [] }, { items: null }]) await throwsWith(apply, v, 'invalid plan.items: must be an array')
            for (const key of ['items', 'unfixable', 'resolvable']) {
                for (const v of ['x', 1, true, {}]) await throwsWith(apply, { items: [], [key]: v }, `invalid plan.${key}: must be an array`)
                assert.deepEqual((await apply({ [key]: [] })).errors, [], '三種項可只給其中之一')
            }
        })

        it('coreFixOf 之 ctx.stds:空陣列＝一項都不處置;未給＝全部;非陣列、元素不合即拋', () => {
            const s = { claims: [{ id: 'C1', status: 'active', text: '成本会侵蚀收益' }], parameters: [], disputes: [], questions: [], seenConflicts: [], version: 1 }
            const n = (ctx) => coreFixOf(s, ctx).changes.length
            assert.deepEqual([n(), n(null), n({ stds: undefined }), n({ stds: null }), n({ stds: [...CORE_FIX_STDS] }), n({ stds: ['ES5'] }), n({ stds: [] })], [1, 1, 1, 1, 1, 0, 0])
            for (const v of KIND.list.bads) assert.throws(() => coreFixOf(s, { stds: v }), { message: 'invalid ctx.stds: must be an array' })
            assert.throws(() => coreFixOf(s, { stds: ['ES3', 5] }), { message: 'invalid ctx.stds[1]: must be a non-empty string' })
            assert.throws(() => coreFixOf(s, 'x'), { message: 'invalid ctx: must be a readable object' })
        })

        it('重設內容基準之名單:非字串陣列即拋(取消者原回 0 而沒有取消);不建立資料夾', () => {
            for (const v of NOT_LISTS) {
                for (const run of [cancelRebaseline, rebaselineDone]) assert.throws(() => run(dirsOf(), v), { message: 'invalid ids: must be an array' })
                assert.throws(() => requestRebaseline(dirsOf(), AT, v), { message: 'invalid ids: must be an array' })
            }
            for (const v of [null, {}, 5, '']) for (const run of [cancelRebaseline, rebaselineDone, (d, ids) => requestRebaseline(d, AT, ids)]) assert.throws(() => run(dirsOf(), ['n1', v]), { message: 'invalid ids[1]: must be a non-empty string' })
            for (const v of [undefined, null, '', {}, 5]) assert.throws(() => requestRebaseline(dirsOf(), v, ['n1']), { message: 'invalid at: must be a non-empty string' })
            assert.deepEqual([cancelRebaseline(dirsOf(), []), rebaselineDone(dirsOf(), [])], [0, 0], '空陣列＝一則都不動')
            assert.equal(fs.existsSync(dirsOf().state), false)
        })

        it('重練意圖之寫入:缺 cores 物件即拋而意圖檔不動(原把整份刪除);清空以 { cores: {} } 表達;帳檔之內容不能表為 JSON 者亦不動檔', () => {
            const dirs = { state: `${TMP}/intent` }
            fs.mkdirSync(dirs.state, { recursive: true })
            writeRegenIntents(dirs, { cores: { k: { key: '甲', scope: 'concept', concept: '甲', done: false } } })
            const [file] = fs.readdirSync(dirs.state).map((f) => path.join(dirs.state, f))
            const was = fs.readFileSync(file, 'utf8')
            for (const v of [undefined, null, 'x', [], {}, { core: {} }, { cores: null }, { cores: [] }, { cores: 'x' }]) assert.throws(() => writeRegenIntents(dirs, v), { message: 'invalid data.cores: must be an object' })
            for (const v of [undefined, () => {}, Symbol('x')]) for (const o of [undefined, { pretty: true }]) assert.throws(() => saveLedgerJson(file, v, o), { message: 'invalid data: must be a JSON-serializable value' })
            const loop = {}
            loop.self = loop
            const thrower = {
                toJSON: () => {
                    throw new RangeError('轉不出')
                },
            }
            for (const [v, Kind] of [[1n, TypeError], [{ n: [1n] }, TypeError], [loop, TypeError], [thrower, RangeError]]) {
                for (const o of [undefined, { pretty: true }]) assert.throws(() => saveLedgerJson(file, v, o), (e) => e.message === 'invalid data: must be a JSON-serializable value' && e.cause instanceof Kind)
            }
            assert.equal(fs.readFileSync(file, 'utf8'), was)
            writeRegenIntents(dirs, { cores: {} })
            assert.equal(fs.existsSync(file), false)
            saveLedgerJson(file, { a: [1] })
            assert.equal(fs.readFileSync(file, 'utf8'), '{"a":[1]}')
            saveLedgerJson(file, { a: [1] }, { pretty: true })
            assert.equal(fs.readFileSync(file, 'utf8'), '{\n  "a": [\n    1\n  ]\n}\n')
        })

        it('預演與回退之 opt.at:須帶時差(原照寫入帳與待判)', async () => {
            for (const v of ['abc', '2026-10-01', '2026-10-01T00:00:00', 5, {}]) {
                await throwsWith((o) => planCoreStockFix(depsOf(), { stds: [], at: o }), v, `invalid opt.at: ${TZ}`)
                await throwsWith((o) => rollbackCoreStockFix(depsOf(), [], { at: o }), v, `invalid opt.at: ${TZ}`)
            }
            assert.deepEqual([(await planCoreStockFix(depsOf(), { stds: [], at: AT })).at, (await rollbackCoreStockFix(depsOf(), [], { at: AT })).at], [AT, AT])
        })

        it('檔名時戳(regenCore、rollbackCore 之 stamp):只收單一檔名,至多 64 字', async () => {
            for (const v of ['10:30', '2026/12/28', '..\\x', '../x', '..', 'a?b', 'a.', 'a ', 'con', 'a\nb']) {
                for (const x of [ENTRIES.regenCore, ENTRIES.rollbackCore]) await assert.rejects(async () => x.run({ stamp: v }), /^Error: invalid opt\.stamp: must be a single file or folder name \(/, JSON.stringify(v))
                assert.equal(isFileStamp(v), false, JSON.stringify(v))
                assert.throws(() => fileStampArg(v), /^Error: invalid opt\.clock\.stamp8\(\): must be a single file or folder name \(/)
            }
            await throwsWith(ENTRIES.regenCore.run, { stamp: 'x'.repeat(65) }, 'invalid opt.stamp: must be at most 64 characters')
            assert.deepEqual(['20261001093000', 'T1', 'x'.repeat(64)].map((v) => [isFileStamp(v), stampOf(strictReader('f', { stamp: v }), 'stamp') === v, fileStampArg(v) === v]), [[true, true, true], [true, true, true], [true, true, true]])
            assert.deepEqual([undefined, null].map((v) => stampOf(strictReader('f', { stamp: v }), 'stamp')), [undefined, undefined])
        })

        it('領域預設之長度上限:逐鍵,收數字字串;不認得之鍵、非正數即拋(原使該上限失效)', () => {
            for (const v of ['abc', 0, -1, NaN, Infinity, true, {}]) assert.throws(() => createExtractDomain({ limits: { text: v } }), { message: 'invalid opt.limits.text: must be a positive number' }, String(v))
            assert.throws(() => createExtractDomain({ limits: { esence: 5 } }), /^Error: createExtractDomain 之 opt\.limits 含不認得之鍵：esence（可用：/)
            assert.deepEqual(createExtractDomain({ limits: { text: '30', essence: undefined, note: null } }).limits, { ...DEFAULT_LIMITS, text: 30 })
            for (const none of [undefined, null]) assert.deepEqual(createExtractDomain({ limits: none }).limits, DEFAULT_LIMITS)
            assert.deepEqual(createExtractDomain(null).limits, DEFAULT_LIMITS)
        })

        it('執行期件之 cfg:給了而非一般物件即拋(原改用空物件,語言與詞彙之覆寫全部不生效);未給者照常', () => {
            for (const v of ['x', 1, true, [], new Map()]) assert.throws(() => createExtractRuntime(v, resolveExtractSettings({})), { message: 'invalid cfg: must be a readable object' }, String(v))
            for (const v of [undefined, null, {}]) assert.equal(typeof createExtractRuntime(v, resolveExtractSettings({}), v).domains.extract.buildProposePrompt, 'function')
            assert.equal(createExtractRuntime({ data: { vocab: { domain: '天文' } } }, resolveExtractSettings({}), { vocab: { domain: '生物' } }).vocab.domain, '生物')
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
            // 陣列與字串:選項讀取所回為新陣列;位置參數未給亦拋
            const list = ['a', 'b']
            const got = strListOf(strictReader('f', { list }), 'list')
            assert.deepEqual([got, got === list, strListArg(list, 'ids'), arrArg(list, 'rows') === list, estrArg('x', 'at')], [list, false, list, true, 'x'])
            for (const run of [() => arrArg(undefined, 'rows'), () => strListArg(undefined, 'rows')]) assert.throws(run, { message: 'invalid rows: must be an array' })
            assert.throws(() => estrArg(undefined, 'at'), { message: 'invalid at: must be a non-empty string' })
            assert.deepEqual(lockOptOf(strictReader('f', {})), { lockFile: undefined, staleMs: undefined })
            assert.deepEqual(lockOptOf(strictReader('f', { lockFile: 'a.lock', staleMs: '5' })), { lockFile: 'a.lock', staleMs: 5 })
        })
    })
})
