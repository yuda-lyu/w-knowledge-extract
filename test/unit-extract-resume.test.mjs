// unit-extract-resume.test.mjs — 核心寫入中斷與接續之具名情形(任一次操作故障之全掃見 unit-extract-faults)
//
// 【規則】①正本先寫、上一版後寫:正本寫不進者磁碟兩份皆不變,正本已寫而上一版寫不進者視為已提交;②標記只在已完成或確定沒有正本時刪除,落盤失敗者只撤本次所立;
//   ③未完成之重練意圖先續作其所載之核心,管線不動該核心;④md 之路徑依記錄所載;⑤維運函數所需之待判於寫入前讀出,續作只結該次裁示時已在者;
//   ⑥預演不改任何檔案。

import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { addNotes, draftAll, fixedClock, has, mkEnvIn, noAi, readState, recLog, runStage, scriptAi } from './tools/extractKit.mjs'
import { tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import { holdKey, oneline, putHold } from '../src/core/capturePackage.mjs'
import { readMd, writeMd } from '../src/core/summarizePackage.mjs'
import { regenCore } from '../src/ops/regenCore.mjs'
import { reviveClaims } from '../src/ops/reviveClaims.mjs'
import { rollbackCore } from '../src/ops/rollbackCore.mjs'
import { redoDirtyProjections } from '../src/stages/extractMaintain.mjs'
import { sweepStaleHolds } from '../src/standards/holdSettle.mjs'
import { createContentCache } from '../src/stores/contentCache.mjs'
import { newCoreIdOf, persistMechanical, renderOf, repairCore, settleTwins } from '../src/stores/coreProjection.mjs'
import { clearDirty, dirtyFileOf, markDirty, regenHeldOf, twinsDueOf } from '../src/stores/coreResume.mjs'
import { coreAuxDirs, coreStoreOf } from '../src/stores/coreStore.mjs'
import { emptyState } from '../src/stores/coreState.mjs'
import { EXTRACT_LEDGER_SHAPES, readLedgerJson, REGEN_FILE } from '../src/stores/extractFiles.mjs'
import { coreHoldsToCloseOf } from '../src/stores/extractHolds.mjs'
import { readRegenIntents, writeRegenIntents } from '../src/stores/regenIntent.mjs'

const AT = '2026-10-05T00:00:00+08:00'
const CLOCK = fixedClock('2026-10-05')
const same = (a, b) => path.resolve(String(a)) === path.resolve(String(b))

/** 執行期間令 fs 之某一函數於合條件時拋錯(fail(引數…) 為真者);結束還原 */
async function withFault(name, fail, fn) {
    const real = fs[name]
    fs[name] = (...args) => {
        if (fail(...args)) throw Object.assign(new Error('EIO: 注入之故障'), { code: 'EIO' })
        return real.apply(fs, args)
    }
    try {
        return await fn()
    }
    finally {
        fs[name] = real
    }
}

/** 整個資料夾之檔名、大小、修改時間 */
function listingOf(dir) {
    return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => {
        const f = path.join(x.parentPath, x.name)
        const s = fs.statSync(f)
        return `${path.relative(dir, f)}|${s.size}|${s.mtimeMs}`
    }).sort()
}

describe('unit-extract-resume', function() {
    this.timeout(120_000)

    let TMP = ''
    let mkEnv = null
    before(() => {
        TMP = tmpRoot('extract-resume')
        mkEnv = mkEnvIn(TMP)
    })
    after(() => removeRoots([TMP]))

    /** 只跑維護之一輪(不呼叫 AI) */
    const maintain = (e, day) => runStage(e, noAi, { deadline: () => true }, day ? { clock: fixedClock(day) } : {})
    const opOf = (e, o = {}) => ({ dirs: e.dirs, domain: e.domains.extract, clock: CLOCK, ...o })
    const stateWith = (id, o = {}) => ({ ...emptyState({ coreId: id, concept: '甲' }), ...o })
    /** 甲概念之核心 k:狀態 v2、上一版 v1、md 與記錄皆為 v2 */
    async function twoVersions(o = {}) {
        const e = mkEnv([], { cores: [{ id: 'k', concept: '甲', scope: 'concept', status: 'active', version: 1, rev: 0 }], ...o })
        const store = coreStoreOf(e.dirs)
        const v1 = store.save('k', stateWith('k', { version: 1, lineage: { at: AT } }))
        store.save('k', { ...v1, version: 2 }, { expectRev: v1.rev })
        await e.stores.cores.replace({ id: 'k', concept: '甲', scope: 'concept', status: 'active', version: 1, rev: 1, file: `${e.dirs.core}/k.md` })
        await maintain(e, '2026-10-01')
        const rec = await e.stores.cores.get('k')
        assert.deepEqual([rec.version, rec.rev, store.loadPrev('k').state.version], [2, store.load('k').state.rev, rec.rev > 2 ? 2 : 1], '夾具')
        // 投影回寫渲染雜湊者上一版為同版之前一份:另寫回 v1,使上一版確為前一個版本
        fs.writeFileSync(store.prevOf('k'), JSON.stringify({ ...v1 }))
        return { e, store }
    }

    describe('①寫入次序:正本先、上一版後', () => {
        it('回退時正本改名失敗:狀態與上一版皆不變,重跑即成;完成後上一版為被回退之版本、rev 恰加一,其後之維護不再改寫', async () => {
            const { e, store } = await twoVersions()
            const rev = store.load('k').state.rev
            const run = () => rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1 }))
            const first = await withFault('renameSync', (from, to) => same(to, store.fileOf('k')), run)
            assert.deepEqual([first.ok, first.refused, store.load('k').state.version, store.loadPrev('k').state.version], [false, 'state-unreadable', 2, 1])
            assert.ok(!fs.existsSync(dirtyFileOf(coreAuxDirs(e.dirs), 'k')), '本次所立之標記已撤')
            const second = await run()
            assert.equal(second.ok, true)
            assert.deepEqual([store.load('k').state.version, store.load('k').state.rev, store.loadPrev('k').state.version], [1, rev + 1, 2])
            assert.equal(readMd(`${e.dirs.core}/k.md`).front.version, 1)
            const texts = () => [store.fileOf('k'), store.prevOf('k'), `${e.dirs.core}/k.md`].map((f) => fs.readFileSync(f, 'utf8'))
            const was = texts()
            await maintain(e, '2026-10-06')
            assert.deepEqual(texts(), was)
        })

        it('回退:上一版寫不進者照常完成並附告警;渲染雜湊留現版末筆與本次一筆;中斷後之續作,預演與訊息載明概念、版本與待辦', async () => {
            const { e, store } = await twoVersions()
            const { state } = store.load('k')
            const shown = state.renderHashes.at(-1)
            fs.writeFileSync(store.fileOf('k'), JSON.stringify({ ...state, renderHashes: ['更早之雜湊', shown] }))
            const first = await withFault('renameSync', (from, to) => same(to, store.prevOf('k')), () => rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1 })))
            assert.equal(first.ok, true)
            assert.equal(first.messages.filter((m) => /狀態已寫入而上一版（\.prev）未能更新/.test(m)).length, 1)
            const hashes = store.load('k').state.renderHashes
            assert.deepEqual([hashes.length, hashes[0], hashes[1] === shown], [2, shown, false])

            markDirty(coreAuxDirs(e.dirs), 'k', AT)
            const h = await putHold(e.stores.holds, { object: 'core', oid: 'k', std: 'ES3', reason: '待查', next: '覆核', owner: 'user' }, AT)
            const what = '前次回退「甲」v2 → v1 中斷於狀態寫入之後'
            const todo = '（重渲染 md 與記錄、結案待判 1 則）'
            const plan = await rollbackCore(e.stores, '甲', opOf(e, { dryRun: true }))
            assert.deepEqual([plan.plan, plan.messages], [{ coreId: 'k', fromVersion: 2, toVersion: 1, archive: false, holds: [h.id] }, [`預演：${what}，將續作${todo}；未寫入`]])
            assert.equal((await e.stores.holds.get(h.id)).status, 'open')
            const done = await rollbackCore(e.stores, '甲', opOf(e))
            assert.deepEqual([done.holdsResolved, done.messages], [[h.id], [`${what}，已續作${todo}`, '已結案該核心之待判 1 則']])
        })

        it('存檔:上一版寫不進者正本已提交、告警一則;正本寫不進者拋出、兩份皆不變、不告警;未給日誌者照常', async () => {
            const e = mkEnv([])
            const log = recLog()
            const store = coreStoreOf(e.dirs, { log })
            const v1 = store.save('k', stateWith('k', { version: 1 }))
            const toPrev = (from, to) => same(to, store.prevOf('k'))
            const v2 = store.save('k', { ...v1, version: 2 }, { expectRev: v1.rev })
            assert.equal(store.loadPrev('k').state.version, 1)
            const v3 = await withFault('renameSync', toPrev, () => store.save('k', { ...v2, version: 3 }, { expectRev: v2.rev }))
            assert.deepEqual([v3.version, store.load('k').state.version, store.loadPrev('k').state.version], [3, 3, 1])
            const warned = () => log.lines.filter((l) => /狀態已寫入而上一版（\.prev）未能更新/.test(l)).length
            assert.equal(warned(), 1)
            await assert.rejects(async () => withFault('renameSync', (from, to) => same(to, store.fileOf('k')), () => store.save('k', { ...v3, version: 4 }, { expectRev: v3.rev })), /EIO/)
            assert.deepEqual([store.load('k').state.version, store.loadPrev('k').state.version, warned()], [3, 1, 1])
            const silent = coreStoreOf(e.dirs)
            const v4 = await withFault('renameSync', toPrev, () => silent.save('k', { ...v3, version: 4 }, { expectRev: v3.rev }))
            assert.equal(v4.version, 4)
            // 告警載明原因,截至 160 字
            const why = '磁碟已滿'.repeat(100)
            const real = fs.renameSync
            fs.renameSync = (from, to) => {
                if (toPrev(from, to)) throw new Error(why)
                return real(from, to)
            }
            try {
                store.save('k', { ...v4, version: 5 }, { expectRev: v4.rev })
            }
            finally {
                fs.renameSync = real
            }
            const tails = log.lines.map((l) => /更早之一份：(.*)$/.exec(l)?.[1]).filter(Boolean)
            assert.equal(tails.length, 2)
            assert.match(tails[0], /EIO/)
            assert.deepEqual([tails[1].includes('磁碟已滿'), tails[1].length], [true, oneline(why, 160).length])
        })
    })

    describe('②標記:只在已完成或確定沒有正本時刪除', () => {
        it('立標記:已在者保留其內容(只補記待併之分身);撤回只撤本次所立或所補記者', () => {
            const e = mkEnv([])
            const aux = coreAuxDirs(e.dirs)
            const textOf = () => (fs.existsSync(dirtyFileOf(aux, 'k')) ? fs.readFileSync(dirtyFileOf(aux, 'k'), 'utf8') : null)
            for (const [was, twinsRev, now] of [
                [null, 0, AT],
                [null, 3, `${AT}\ntwins:3`],
                ['先前', 0, '先前'],
                ['先前', 3, '先前\ntwins:3'],
                ['先前\ntwins:2', 0, '先前\ntwins:2'],
                ['先前\ntwins:2', 3, '先前\ntwins:2'],
            ]) {
                clearDirty(aux, 'k')
                if (was !== null) {
                    fs.mkdirSync(aux.dirty, { recursive: true })
                    fs.writeFileSync(dirtyFileOf(aux, 'k'), was)
                }
                const undo = markDirty(aux, 'k', AT, twinsRev)
                assert.equal(textOf(), now)
                assert.equal(undo(), '')
                assert.equal(textOf(), was, `撤回：${was}、${twinsRev}`)
            }
            // 磁碟之 rev 已達標記所載者才併分身(現為 twins:2)
            assert.deepEqual([1, 2, 3].map((rev) => twinsDueOf(aux, 'k', rev)), [false, true, true])
            assert.equal(twinsDueOf(aux, '不在', 9), false)
        })

        it('撤不掉者回報其路徑而不拋;標記讀不到者拋(不當成沒有)', async () => {
            const e = mkEnv([])
            const aux = coreAuxDirs(e.dirs)
            const undo = markDirty(aux, 'k', AT)
            const file = dirtyFileOf(aux, 'k')
            assert.ok(same(await withFault('unlinkSync', (f) => same(f, file), undo), file))
            const again = markDirty(aux, 'k', AT, 2)
            assert.ok(same(await withFault('writeFileSync', (f) => same(f, file), again), file))
            await assert.rejects(async () => withFault('readFileSync', (f) => same(f, file), () => twinsDueOf(aux, 'k', 1)), /EIO/)
            await assert.rejects(async () => withFault('readFileSync', (f) => same(f, file), () => markDirty(aux, 'k', AT)), /EIO/)
        })

        it('標記寫到一半而失敗者拋出,本次所立之半成品不留;未完成之重練意圖依概念類別與鍵擋下,類別不同者不擋', () => {
            const e = mkEnv([])
            const aux = coreAuxDirs(e.dirs)
            const file = dirtyFileOf(aux, 'k')
            const real = fs.writeFileSync
            fs.writeFileSync = (f, ...rest) => {
                if (!same(f, file)) return real(f, ...rest)
                real(f, '')
                throw new Error('磁碟已滿')
            }
            try {
                assert.throws(() => markDirty(aux, 'k', AT), /磁碟已滿/)
            }
            finally {
                fs.writeFileSync = real
            }
            assert.equal(fs.existsSync(file), false)
            const held = regenHeldOf({ c1: { key: '甲', scope: 'category' } })
            assert.deepEqual([held.hasId('c1'), held.hasId('c2')], [true, false])
            assert.deepEqual(['category', 'concept'].map((scope) => held.hasKey({ scope, key: '甲' })), [true, false])
        })

        it('狀態寫不進時,前次中斷所留之標記原樣保留(回退);狀態檔讀不到者標記保留並計一次失敗,次輪以原 id 補成記錄', async () => {
            const { e, store } = await twoVersions()
            const aux = coreAuxDirs(e.dirs)
            fs.mkdirSync(aux.dirty, { recursive: true })
            fs.writeFileSync(dirtyFileOf(aux, 'k'), '前次所留')
            const r = await withFault('renameSync', (from, to) => same(to, store.fileOf('k')), () => rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1 })))
            assert.deepEqual([r.ok, fs.readFileSync(dirtyFileOf(aux, 'k'), 'utf8')], [false, '前次所留'])

            const f = mkEnv([])
            const t = { concept: '甲', key: '甲', scope: 'concept' }
            const { id } = newCoreIdOf(t, [], f.dirs)
            coreStoreOf(f.dirs).save(id, stateWith(id))
            const marker = dirtyFileOf(coreAuxDirs(f.dirs), id)
            fs.mkdirSync(path.dirname(marker), { recursive: true })
            fs.writeFileSync(marker, '')
            const { report } = await withFault('readFileSync', (x) => same(x, coreStoreOf(f.dirs).fileOf(id)), () => maintain(f))
            assert.deepEqual([fs.existsSync(marker), report.detail.maintainFailed, (await f.stores.cores.select()).length], [true, 1, 0])
            await maintain(f)
            assert.deepEqual([(await f.stores.cores.select()).map((x) => x.id), fs.existsSync(marker)], [[id], false])
        })

        it('首次提煉於記錄寫出前中斷:其後之一輪先補記錄,已登錄之待判維持未結(不以「核心不在」結案);登錄時預定之 rev 未曾落盤者結案(補做推高 rev 不使其成立)', async () => {
            const e = mkEnv([{ id: 'n', concepts: ['甲'] }, { id: 'n2', concepts: ['甲'] }])
            const { dirty } = coreAuxDirs(e.dirs)
            fs.mkdirSync(dirty, { recursive: true })
            fs.writeFileSync(path.join(dirty, 'k'), AT)
            const put = (id, rev) => putHold(e.stores.holds, { object: 'extract-note', oid: `k:${id}`, std: 'ES15', reason: '未涵蓋逾限', next: '重送', owner: 'pipeline', ctx: { rev } }, AT)
            const h = await put('n', '1')
            const h2 = await put('n2', '2')
            const store = coreStoreOf(e.dirs)
            store.save('k', stateWith('k', { consumed: ['n', 'n2'] }))
            await maintain(e)
            assert.deepEqual([(await e.stores.cores.select()).map((x) => x.id), (await e.stores.holds.get(h.id)).status], [['k'], 'open'])
            const lost = await e.stores.holds.get(h2.id)
            assert.ok(store.load('k').state.rev >= 2, '夾具:補做回寫渲染雜湊而推高 rev')
            assert.deepEqual([lost.status, /落盤未完成/.test(lost.how)], ['resolved', true])
        })

        it('一般提煉之落盤:新核心之 md 用自己之預設檔名,完成者不留標記;狀態寫不進者撤除本次之標記並計一次失敗,磁碟之狀態不變', async () => {
            const e = mkEnv(['a', 'b', 'c'].map((id) => ({ id, concepts: ['甲'] })))
            const store = coreStoreOf(e.dirs)
            // 另有一個核心,其 md 為自訂檔名
            const other = path.join(e.dirs.core, '自訂檔名.md')
            store.save('z', { ...stateWith('z', { version: 1 }), concept: '乙' })
            await e.stores.cores.replace({ id: 'z', concept: '乙', scope: 'concept', status: 'active', version: 1, rev: 1, file: other })
            const run = (day) => runStage(e, scriptAi({ draft: draftAll }), {}, { clock: fixedClock(day) })
            await run('2026-10-05')
            const rec = (await e.stores.cores.select()).find((c) => c.concept === '甲')
            const { dirty } = coreAuxDirs(e.dirs)
            const marks = () => (fs.existsSync(dirty) ? fs.readdirSync(dirty) : [])
            assert.deepEqual([path.basename(rec.file), marks()], [`${rec.id}.md`, []])
            assert.ok(same((await e.stores.cores.get('z')).file, other))

            await addNotes(e, ['d', 'f', 'g'], ['甲'])
            const was = fs.readFileSync(store.fileOf(rec.id), 'utf8')
            const { report } = await withFault('renameSync', (from, to) => same(to, store.fileOf(rec.id)), () => run('2026-10-06'))
            assert.ok(report.detail.failed >= 1, JSON.stringify(report.detail))
            assert.deepEqual([marks(), fs.readFileSync(store.fileOf(rec.id), 'utf8') === was], [[], true])
        })

        it('開工之序:補做投影完成後才續行(寫記錄較慢者亦然);沒有待審之核心不排待審專步', async () => {
            const e = mkEnv([])
            coreStoreOf(e.dirs).save('k', stateWith('k', { version: 1 }))
            const { dirty } = coreAuxDirs(e.dirs)
            markDirty(coreAuxDirs(e.dirs), 'k', AT)
            const { cores } = e.stores
            const slow = {
                ...cores,
                replace: async (r) => {
                    await new Promise((resolve) => setTimeout(resolve, 50))
                    return cores.replace(r)
                },
            }
            await maintain({ ...e, stores: { ...e.stores, cores: slow } })
            assert.deepEqual([fs.readdirSync(dirty), (await cores.select()).map((x) => [x.id, x.pendingReview])], [[], [['k', 0]]])
            const { report } = await runStage(e, noAi, { shouldStop: () => true }, { clock: CLOCK })
            assert.equal(report.detail.concepts, 0)
        })

        it('正本不在而上一版一時讀不到:狀態為讀不到(不當成從未寫成),標記保留;可讀後由上一版修復', async () => {
            const { e, store } = await twoVersions()
            const mark = dirtyFileOf(coreAuxDirs(e.dirs), 'k')
            markDirty(coreAuxDirs(e.dirs), 'k', AT)
            fs.rmSync(store.fileOf('k'))
            await withFault('readFileSync', (f) => same(f, store.prevOf('k')), async () => {
                const r = store.load('k')
                assert.equal(r.status, 'error')
                assert.match(r.error, /^上一版讀取失敗：.*EIO/)
                await maintain(e)
            })
            assert.equal(fs.existsSync(mark), true)
            await maintain(e)
            assert.deepEqual([store.load('k').status, store.load('k').state.version, fs.existsSync(mark)], ['ok', 1, false])
        })

        it('清掃:無記錄之核心,狀態檔或投影未完成之標記仍在者其待判不結案;兩者皆無才以「核心不在」結案', async () => {
            const e = mkEnv([])
            const store = coreStoreOf(e.dirs)
            const aux = coreAuxDirs(e.dirs)
            store.save('s', stateWith('s', { claims: [{ id: 'C1', status: 'active' }] }))
            markDirty(aux, 'm', AT)
            const hs = {}
            for (const id of ['s', 'm', 'x']) hs[id] = await putHold(e.stores.holds, { object: 'claim', oid: `${id}:C1`, std: 'ES9', reason: '待查', next: '覆核', owner: 'user' }, AT)
            const stat = {}
            await sweepStaleHolds({ stores: e.stores, store, aux, cores: [], notesById: new Map(), at: AT }, recLog(), stat)
            assert.deepEqual(await Promise.all(['s', 'm', 'x'].map(async (id) => (await e.stores.holds.get(hs[id].id)).status)), ['open', 'open', 'resolved'])
            assert.equal(stat.holdsSwept, 1)
        })

        /** 投影補做一次(直接呼叫,不經整個提煉段) */
        const redo = async (e, o = {}) => {
            const env = { aux: coreAuxDirs(e.dirs), store: coreStoreOf(e.dirs), dirs: e.dirs, stores: e.stores, cores: await e.stores.cores.select(), notesById: new Map(), noTopOf: () => false, at: AT, stamp: '20261005', log: recLog() }
            const stat = { repaired: 0, maintainFailed: 0, ...o }
            await redoDirtyProjections(env, e.domains.extract, env.log, stat)
            return { env, stat }
        }

        it('補做之回報:補成者計一次修復,所併之分身累加於本輪之數;沒有正本者只清標記,不計修復亦不計失敗', async () => {
            for (const [was, now] of [[{}, 1], [{ twinsMerged: 2 }, 3]]) {
                const e = mkEnv([])
                const aux = coreAuxDirs(e.dirs)
                for (const [id, version] of [['m', 2], ['t', 1]]) {
                    await e.stores.cores.replace({ id, concept: '甲', scope: 'concept', status: 'active', version, file: path.join(e.dirs.core, `${id}.md`) })
                    coreStoreOf(e.dirs).save(id, stateWith(id, { version }))
                }
                markDirty(aux, 'm', AT, 1)
                markDirty(aux, 'gone', AT)
                const { stat, env } = await redo(e, was)
                assert.deepEqual(stat, { repaired: 1, maintainFailed: 0, twinsMerged: now })
                assert.deepEqual([fs.readdirSync(aux.dirty), [...env.redoFailed]], [[], []])
                assert.equal((await e.stores.cores.get('t')).status, 'merged')
            }
        })

        /** 主核心 m(v2;可不存狀態檔)與同名之分身 t;broken 為寫分身記錄即拋之集合 */
        async function twinPair(saved = true) {
            const e = mkEnv([])
            const recs = [['m', 2], ['t', 1]].map(([id, version]) => ({ id, concept: '甲', scope: 'concept', status: 'active', version, file: path.join(e.dirs.core, `${id}.md`) }))
            for (const r of recs) {
                await e.stores.cores.replace(r)
                if (saved || r.id === 't') coreStoreOf(e.dirs).save(r.id, stateWith(r.id, { version: r.version }))
            }
            const { cores } = e.stores
            const broken = Object.assign(Object.create(cores), {
                replace: async (r) => {
                    if (r.id === 't') throw new Error('分身記錄寫入失敗')
                    return cores.replace(r)
                },
            })
            return { e, recs, cores, broken, aux: coreAuxDirs(e.dirs), store: coreStoreOf(e.dirs) }
        }

        it('補做時分身之記錄寫不進者標記留著並計一次失敗,下次補完;沒有待併之分身者不計併入', async () => {
            const { e, cores, broken, aux } = await twinPair()
            markDirty(aux, 'm', AT, 1)
            assert.deepEqual((await redo({ ...e, stores: { ...e.stores, cores: broken } })).stat, { repaired: 0, maintainFailed: 1 })
            assert.deepEqual([fs.readdirSync(aux.dirty), (await cores.get('t')).status], [['m'], 'active'])
            assert.deepEqual((await redo(e)).stat, { repaired: 1, maintainFailed: 0, twinsMerged: 1 })
            assert.deepEqual([fs.readdirSync(aux.dirty), (await cores.get('t')).status], [[], 'merged'])
            markDirty(aux, 'm', AT)
            assert.deepEqual((await redo(e)).stat, { repaired: 1, maintainFailed: 0 })
        })

        it('機械寫入:標記所載之提煉已落盤者先併分身,併不成即拋而標記留著;尚無狀態檔者該次提煉未曾落盤,不併', async () => {
            for (const saved of [true, false]) {
                const { e, recs, cores, broken, aux, store } = await twinPair(saved)
                markDirty(aux, 'm', AT, 1)
                const env = { aux, store, dirs: e.dirs, stores: { ...e.stores, cores: broken }, cores: [...recs], notesById: new Map(), noTopOf: () => false, at: AT, stamp: '20261005', log: recLog() }
                const state = saved ? store.load('m').state : stateWith('m', { version: 2 })
                const write = persistMechanical(env, e.domains.extract, { id: 'm', file: recs[0].file, state, expectRev: saved ? state.rev : null, restore: true })
                if (saved) await assert.rejects(write, /分身記錄寫入失敗/)
                else await write
                assert.deepEqual([fs.readdirSync(aux.dirty), (await cores.get('t')).status, fs.existsSync(store.fileOf('m'))], [saved ? ['m'] : [], 'active', true])
            }
        })

        it('補做失敗:逐核心計一次並告警寫明原因;狀態可讀而無記錄者補進本輪之集合,已有記錄者不重複,狀態讀不到者不補', async () => {
            const e = mkEnv([])
            const store = coreStoreOf(e.dirs)
            const aux = coreAuxDirs(e.dirs)
            for (const id of ['k', 'm', 'x']) {
                store.save(id, stateWith(id, { version: 1 }))
                markDirty(aux, id, AT)
            }
            await e.stores.cores.replace({ id: 'm', concept: '甲', scope: 'concept', status: 'active', version: 1, file: path.join(e.dirs.core, 'm.md') })
            const { stat, env } = await withFault('renameSync', (from, to) => /[\\/][km]\.md$/.test(String(to)), () => withFault('readFileSync', (f) => same(f, store.fileOf('x')), () => redo(e)))
            assert.deepEqual(stat, { repaired: 0, maintainFailed: 3 })
            assert.deepEqual([[...env.redoFailed].sort(), env.cores.map((c) => c.id).sort(), fs.readdirSync(aux.dirty).sort()], [['k', 'm', 'x'], ['k', 'm'], ['k', 'm', 'x']])
            const lines = env.log.lines.filter((l) => /投影補做未完成，留待下輪/.test(l))
            assert.equal(lines.length, 3)
            for (const l of lines) assert.match(l, /EIO/)
            assert.equal(lines.filter((l) => /狀態檔讀取失敗（.*EIO/.test(l)).length, 1)
            assert.equal(lines.filter((l) => /亦未能補記/.test(l)).length, 0)
        })

        const twinCase = (twinsRev) => async () => {
            const main = { id: 'm', concept: '甲', status: 'active', version: 2 }
            const e = mkEnv([])
            const twin = { id: 't', concept: '甲', status: 'active', version: 1, file: path.join(e.dirs.core, 't.md') }
            for (const r of [main, twin]) await e.stores.cores.replace(r)
            const store = coreStoreOf(e.dirs)
            const aux = coreAuxDirs(e.dirs)
            for (const r of [main, twin]) store.save(r.id, stateWith(r.id, { version: r.version }))
            writeMd(twin.file, { type: 'core' }, '分身正文')
            markDirty(aux, 'm', AT, twinsRev)
            const failing = {
                replace: async () => {
                    throw new Error('分身記錄寫入失敗')
                },
            }
            await assert.rejects(settleTwins(main, { store, aux, cores: [main, twin], stamp: '20261005', stores: { cores: failing } }, e.domains.extract), /分身記錄寫入失敗/)
            await maintain(e)
            const r = await e.stores.cores.get('t')
            assert.deepEqual([r.status, readMd(twin.file).front.type, store.load('t').status, fs.existsSync(dirtyFileOf(aux, 'm'))], ['merged', 'redirect', 'missing', false])
            assert.match(fs.readFileSync(r.archivedFile, 'utf8'), /分身正文/)
        }
        it('分身之記錄寫入失敗者:補做先併妥分身才清標記', twinCase(1))
        it('分身之記錄寫入失敗、而標記未載須併分身者(較舊之版本所立):同樣補完併到一半之分身', twinCase(0))

        it('機械維護所立之標記:分身原封未動者,補做不併分身', async () => {
            const e = mkEnv([])
            const recs = [{ id: 'm', concept: '甲', status: 'active', version: 2 }, { id: 't', concept: '甲', status: 'active', version: 1, file: path.join(e.dirs.core, 't.md') }]
            const store = coreStoreOf(e.dirs)
            for (const r of recs) {
                await e.stores.cores.replace(r)
                store.save(r.id, stateWith(r.id, { version: r.version }))
            }
            writeMd(recs[1].file, { type: 'core' }, '分身正文')
            const aux = coreAuxDirs(e.dirs)
            markDirty(aux, 'm', AT)
            await maintain(e)
            assert.deepEqual([(await e.stores.cores.get('t')).status, store.load('t').status, fs.existsSync(dirtyFileOf(aux, 'm'))], ['active', 'ok', false])
        })

        it('壞檔修復:標記先於存回之狀態(存回之後、投影之前中斷者,次輪據以補做);存回失敗者不留標記', async () => {
            const { e, store } = await twoVersions()
            const aux = coreAuxDirs(e.dirs)
            const rec = await e.stores.cores.get('k')
            const env = { aux, store, at: AT, stamp: '20261005', cores: [rec], notesById: new Map(), noTopOf: () => false, log: recLog(), stores: e.stores }
            const o = { id: 'k', rec, file: rec.file, state: store.loadPrev('k').state, lost: true }
            fs.rmSync(store.fileOf('k'))
            await assert.rejects(withFault('renameSync', (from, to) => same(to, store.fileOf('k')), () => repairCore(env, e.domains.extract, o)), /EIO/)
            assert.deepEqual([fs.existsSync(store.fileOf('k')), fs.existsSync(dirtyFileOf(aux, 'k'))], [false, false])
            const marked = [] // 狀態檔就位之當下標記在否
            const atRename = (from, to) => {
                if (same(to, store.fileOf('k'))) marked.push(fs.existsSync(dirtyFileOf(aux, 'k')))
                return same(to, rec.file)
            }
            await assert.rejects(withFault('renameSync', atRename, () => repairCore(env, e.domains.extract, o)), /EIO/)
            assert.deepEqual(marked, [true])
            assert.deepEqual([store.load('k').state.version, readMd(rec.file).front.version, fs.existsSync(dirtyFileOf(aux, 'k'))], [1, 2, true])
            await maintain(e)
            assert.deepEqual([readMd(rec.file).front.version, (await e.stores.cores.get('k')).version, fs.existsSync(dirtyFileOf(aux, 'k'))], [1, 1, false])
        })
    })

    describe('③重練意圖:先續作其所載之核心', () => {
        it('刪記錄後中斷,重跑同一指令:續作原核心,不動另一個同名之核心', async () => {
            const e = mkEnv([], { cores: [{ id: 'a', concept: '甲', scope: 'concept', version: 2 }, { id: 'b', concept: '甲', scope: 'category', version: 1 }] })
            const { cores } = e.stores
            const stop = {
                ...e.stores,
                cores: {
                    ...cores,
                    del: async (id) => {
                        await cores.del(id)
                        throw new Error('刪記錄後中斷')
                    },
                },
            }
            await assert.rejects(regenCore(stop, '甲', opOf(e)), /刪記錄後中斷/)
            const was = readRegenIntents(e.dirs).cores.a
            assert.equal(was.done, false)
            await regenCore(e.stores, '甲', opOf(e, { clock: fixedClock('2026-10-08') }))
            const it = readRegenIntents(e.dirs).cores
            assert.deepEqual([(await cores.select()).map((x) => x.id), it.a.done, it.b], [['b'], true, undefined])
            // 續作沿用原意圖之時戳、發起時刻與檔名(檔名一律以 / 分隔)
            assert.deepEqual([it.a.stamp, it.a.at, it.a.file], [was.stamp, was.at, was.file])
            assert.ok(same(was.file, `${e.dirs.core}/a.md`) && !was.file.includes('\\'), was.file)
        })

        it('封存上一版之前中斷:其後之一輪不由上一版重建該核心,只告警;重跑即完成', async () => {
            const { e, store } = await twoVersions()
            await assert.rejects(withFault('renameSync', (from) => same(from, store.prevOf('k')), () => regenCore(e.stores, '甲', opOf(e))), /EIO/)
            assert.equal(fs.existsSync(store.fileOf('k')), false, '前提：正本已封存')
            const { log } = await maintain(e)
            assert.deepEqual([readRegenIntents(e.dirs).cores.k.done, fs.existsSync(store.fileOf('k')), fs.existsSync(store.prevOf('k'))], [false, false, true])
            assert.ok(has(log, /重練/), '管線略過該核心須告警')
            await regenCore(e.stores, '甲', opOf(e))
            assert.deepEqual([readRegenIntents(e.dirs).cores.k.done, fs.existsSync(store.prevOf('k')), (await e.stores.cores.select()).length], [true, false, 0])
        })

        const intend = (e, id, concept, done = false) => writeRegenIntents(e.dirs, { cores: { [id]: { key: concept, scope: 'concept', concept, done } } })

        it('意圖未完成之核心:投影不補做、待判不清掃,留待同一指令續作;意圖完成後照常', async () => {
            const { e, store } = await twoVersions()
            const mark = dirtyFileOf(coreAuxDirs(e.dirs), 'k')
            markDirty(coreAuxDirs(e.dirs), 'k', AT)
            const claim = await putHold(e.stores.holds, { object: 'claim', oid: 'k:C9', std: 'ES9', reason: '待查', next: '覆核', owner: 'user' }, AT)
            const statusOf = async () => (await e.stores.holds.get(claim.id)).status
            intend(e, 'k', '甲')
            const rev = store.load('k').state.rev
            await maintain(e)
            assert.deepEqual([fs.existsSync(mark), store.load('k').state.rev, await statusOf()], [true, rev, 'open'])
            intend(e, 'k', '甲', true)
            await maintain(e)
            assert.deepEqual([fs.existsSync(mark), await statusOf()], [false, 'resolved'], '對照:意圖已完成')
        })

        it('意圖未完成而核心之檔與記錄皆已封存:以該核心為物件之待判亦不清掃(由續作結案)', async () => {
            const e = mkEnv([])
            const h = await putHold(e.stores.holds, { object: 'core', oid: 'z', std: 'ES3', reason: '修不了', next: '人工', owner: 'user' }, AT)
            intend(e, 'z', '甲')
            await maintain(e)
            assert.equal((await e.stores.holds.get(h.id)).status, 'open')
            intend(e, 'z', '甲', true)
            await maintain(e)
            assert.equal((await e.stores.holds.get(h.id)).status, 'resolved', '對照:意圖已完成')
        })

        it('意圖未完成之概念:選題與待審專步皆不排(不呼叫 AI);意圖完成後照常', async () => {
            const e = mkEnv(['a', 'b', 'c'].map((id) => ({ id, concepts: ['甲'] })))
            const run = async () => {
                const ai = scriptAi({ draft: draftAll })
                await runStage(e, ai, {}, { clock: CLOCK })
                return ai.calls.length > 0
            }
            intend(e, 'z', '甲')
            assert.deepEqual([await run(), (await e.stores.cores.select()).length], [false, 0])
            intend(e, 'z', '甲', true)
            assert.deepEqual([await run(), (await e.stores.cores.select()).length], [true, 1], '對照:意圖已完成')
            const [rec] = await e.stores.cores.select()
            const file = coreStoreOf(e.dirs).fileOf(rec.id)
            const c1 = readState(e, rec.id).claims[0].id
            const pending = { op: { op: 'retract', id: c1, reason: '離題' }, sources: ['a'], at: AT, version: 1, reason: '終審失敗' }
            fs.writeFileSync(file, JSON.stringify({ ...readState(e, rec.id), pendingReview: [pending] }))
            await e.stores.cores.replace({ ...rec, pendingReview: 1 })
            intend(e, rec.id, '甲')
            assert.deepEqual([await run(), readState(e, rec.id).pendingReview.length], [false, 1])
            intend(e, rec.id, '甲', true)
            assert.equal(await run(), true, '對照:意圖已完成')
        })

        it('意圖未完成之分身:主核心之併入不動它(不標已併入、不封存)', async () => {
            for (const [held, status, kept] of [[true, 'active', 'ok'], [false, 'merged', 'missing']]) {
                const e = mkEnv([])
                const store = coreStoreOf(e.dirs)
                const main = { id: 'm', concept: '甲', scope: 'concept', status: 'active', version: 2 }
                const twin = { id: 't', concept: '甲', scope: 'concept', status: 'active', version: 1, file: path.join(e.dirs.core, 't.md') }
                for (const r of [main, twin]) {
                    await e.stores.cores.replace(r)
                    store.save(r.id, stateWith(r.id, { version: r.version }))
                }
                writeMd(twin.file, { type: 'core' }, '分身正文')
                const regenHeld = held ? regenHeldOf({ t: { key: '甲', scope: 'concept' } }) : undefined
                await settleTwins(main, { store, aux: coreAuxDirs(e.dirs), cores: [main, twin], stamp: '20261005', at: AT, stores: e.stores, log: recLog(), regenHeld }, e.domains.extract)
                assert.deepEqual([(await e.stores.cores.get('t')).status, store.load('t').status], [status, kept])
            }
        })

        it('意圖檔缺鍵或型別不合者隔離並告警(不當成已消化);合格者照讀', () => {
            const good = { key: '甲', scope: 'concept', concept: '甲', done: true }
            const bads = [
                ...['key', 'scope', 'concept'].flatMap((k) => [undefined, 1, {}, ['甲']].map((v) => ({ ...good, [k]: v }))),
                ...[1, 'true', {}].map((v) => ({ ...good, done: v })),
                '甲',
            ]
            for (const [i, x] of bads.entries()) {
                const dirs = { state: `${TMP}/intent-${i}` }
                fs.mkdirSync(dirs.state, { recursive: true })
                const file = `${dirs.state}/${REGEN_FILE}`
                fs.writeFileSync(file, JSON.stringify({ cores: { k: x } }))
                const log = recLog()
                assert.deepEqual(readRegenIntents(dirs, { stamp: '20261005', log }).cores, {}, JSON.stringify(x))
                assert.deepEqual([fs.existsSync(file), fs.readdirSync(dirs.state).length, log.lines.length], [false, 1, 1], JSON.stringify(x))
            }
            const dirs = { state: `${TMP}/intent-good` }
            fs.mkdirSync(dirs.state, { recursive: true })
            fs.writeFileSync(`${dirs.state}/${REGEN_FILE}`, JSON.stringify({ cores: { k: good } }))
            assert.deepEqual(readRegenIntents(dirs).cores, { k: good })
            assert.deepEqual(readLedgerJson(`${dirs.state}/${REGEN_FILE}`, { shape: EXTRACT_LEDGER_SHAPES.regen }), { cores: { k: good } })
        })
    })

    describe('④預演與拒絕:不改任何檔案', () => {
        it('重練與回退之預演、還原之各拒絕路徑:執行前後整個資料夾之檔名、大小、修改時間相同(意圖檔、狀態檔為壞檔者亦同)', async () => {
            const { e, store } = await twoVersions()
            const root = path.dirname(e.dirs.state)
            await e.stores.holds.replace({ id: holdKey('core', 'k', 'ES3'), object: 'core', oid: 'k', std: 'ES3', status: 'open', at: AT })
            const reviveOf = (o) => reviveClaims({ stores: e.stores, dirs: e.dirs, domain: e.domains.extract, clock: CLOCK }, { core: 'k', ids: ['C1'], by: '某人', ruling: '成立', ...o })
            const runs = {
                '重練之預演': () => regenCore(e.stores, '甲', opOf(e, { dryRun: true })),
                '回退之預演': () => rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1, dryRun: true })),
                '還原:非本核心之主張': () => reviveOf(),
                '還原:核心不存在': () => reviveOf({ core: '不存在' }),
            }
            const intent = `${e.dirs.state}/${REGEN_FILE}`
            for (const [what, set] of [
                ['皆可讀', () => {}],
                ['意圖檔毀損', () => fs.writeFileSync(intent, '{')],
                ['狀態檔毀損', () => fs.writeFileSync(store.fileOf('k'), '{')],
                ['上一版亦毀損', () => fs.writeFileSync(store.prevOf('k'), '{')],
            ]) {
                set()
                for (const [name, run] of Object.entries(runs)) {
                    const was = listingOf(root)
                    const r = await run()
                    assert.ok(r.dryRun === true || r.ok === false, `${what}、${name}：${JSON.stringify(r)}`)
                    assert.deepEqual(listingOf(root), was, `${what}、${name}`)
                }
            }
            assert.equal((await e.stores.holds.get(holdKey('core', 'k', 'ES3'))).status, 'open')
        })
    })

    describe('⑤md 之路徑、待判、半個字元', () => {
        it('補做投影:md 寫回記錄所載之檔,不另產生預設檔名之一份;記錄未載檔名者用預設', async () => {
            for (const custom of [true, false]) {
                const e = mkEnv([])
                const file = path.join(e.dirs.core, custom ? '原核心.md' : 'k.md')
                await e.stores.cores.replace({ id: 'k', concept: '甲', version: 2, ...(custom ? { file } : {}) })
                writeMd(file, { version: 2 }, '舊版')
                coreStoreOf(e.dirs).save('k', stateWith('k', { version: 1 }))
                markDirty(coreAuxDirs(e.dirs), 'k', AT)
                await maintain(e)
                assert.ok(same((await e.stores.cores.get('k')).file, file))
                assert.deepEqual([readMd(file).front.version, fs.readdirSync(e.dirs.core).filter((f) => f.endsWith('.md'))], [1, [path.basename(file)]])
            }
        })

        it('回退與重練:待判讀不到者於寫入前即拋,狀態、記錄、待判皆不變', async () => {
            const { e, store } = await twoVersions()
            const id = holdKey('core', 'k', 'ES3')
            await e.stores.holds.replace({ id, object: 'core', oid: 'k', std: 'ES3', status: 'open', at: AT })
            const stores = {
                ...e.stores,
                holds: {
                    ...e.stores.holds,
                    get: async () => {
                        throw new Error('待判讀不到')
                    },
                },
            }
            const was = listingOf(path.dirname(e.dirs.state))
            await assert.rejects(rollbackCore(stores, '甲', opOf(e, { toVersion: 1 })), /待判讀不到/)
            await assert.rejects(regenCore(stores, '甲', opOf(e)), /待判讀不到/)
            assert.deepEqual(listingOf(path.dirname(e.dirs.state)), was)
            assert.deepEqual([store.load('k').state.version, (await e.stores.cores.get('k')).version, (await e.stores.holds.get(id)).status], [2, 2, 'open'])
        })

        it('重練與回退所須結案之待判:本核心之未結與已豁免者,依 id 排序,且逐筆單讀過一次;他核心、已結案、以核心對為物件者不取', async () => {
            const { holds } = mkEnv([]).stores
            const put = (object, oid, std = 'ES9', day = 5) => putHold(holds, { object, oid, std, reason: '待查', next: '覆核', owner: 'user' }, `2026-10-0${day}T00:00:00+08:00`)
            // 登錄之先後與 id 之次序相反(列表依登錄時刻排)
            const [note, dispute, core, claim] = [await put('extract-note', 'k:n1', 'ES15', 1), await put('dispute', 'k:D1', 'ES14', 2), await put('core', 'k', 'ES3', 3), await put('claim', 'k:C1', 'ES9', 4)]
            for (const [o, id] of [['extract-note', 'k2:n1'], ['claim', 'kk:C1'], ['core', 'k2'], ['core-pair', 'k:乙'], ['core', 'k:C1']]) await put(o, id)
            const closed = await put('claim', 'k:C2')
            await holds.replace({ ...await holds.get(closed.id), status: 'resolved' })
            await holds.replace({ ...await holds.get(claim.id), status: 'waived' })
            const got = []
            const reads = Object.assign(Object.create(holds), {
                get: async (id) => {
                    got.push(id)
                    return holds.get(id)
                },
            })
            const want = [note, claim, dispute, core].map((h) => h.id).sort()
            assert.deepEqual((await coreHoldsToCloseOf(reads, 'k')).map((h) => h.id), want)
            assert.deepEqual(got, want)
        })

        it('內容鍵快取:md 在而一時讀不到者不記下,下次照讀(其後之內容變更仍看得見)', async () => {
            const e = mkEnv([{ id: 'n', concepts: ['甲'] }])
            const [note] = await e.stores.notes.select()
            const cache = createContentCache(`${e.dirs.state}/keys.json`, e.domains.extract)
            assert.deepEqual(await withFault('readFileSync', (f) => same(f, note.file), () => [cache.keyOf(note), cache.bodyOf(note)]), [null, null])
            const now = createContentCache(`${e.dirs.state}/other.json`, e.domains.extract)
            assert.ok(now.keyOf(note) && now.bodyOf(note), '前提：md 可讀')
            assert.deepEqual([cache.keyOf(note), cache.bodyOf(note)], [now.keyOf(note), now.bodyOf(note)])
        })

        it('還原之續作:只結該次裁示時已在之待判;其後才登錄、或受檢雜湊不同者維持未結並回報件數', async () => {
            const later = '2026-10-06T00:00:00+08:00'
            for (const [std, at, hash, closed] of [
                ['ES9', AT, 'old', true],
                ['ES9', AT, undefined, true],
                ['ES9', AT, 'new', false],
                ['ES9', later, 'old', false],
                ['ES8', AT, 'new', true],
                ['ES8', later, 'old', false],
            ]) {
                const e = mkEnv([], { cores: [{ id: 'k', concept: '甲', version: 2 }] })
                coreStoreOf(e.dirs).save('k', stateWith('k', { version: 2, claims: [{ id: 'C1', status: 'active', history: [{ op: 'revive', at: AT, version: 2 }] }], changelog: [{ mode: 'revive', at: AT, version: 2 }] }))
                await e.stores.checks.replace({ id: 'claim:k:C1', hash: 'old', results: { ES9: { seats: 'user', at: AT, reason: '（撤回理由 覆核無出處支持）' } } })
                const h = await putHold(e.stores.holds, { object: 'claim', oid: 'k:C1', std, reason: '待查', next: '覆核', owner: 'user', ctx: hash ? { hash } : {} }, at)
                const r = await reviveClaims({ stores: e.stores, dirs: e.dirs, domain: e.domains.extract, clock: fixedClock('2026-10-07') }, { core: 'k', ids: ['C1'], by: '甲', ruling: '原出處支持' })
                const label = `${std} ${at} ${hash}`
                assert.deepEqual([r.resumed, (await e.stores.holds.get(h.id)).status, r.holdsResolved], [['C1'], closed ? 'resolved' : 'open', closed ? [h.id] : []], label)
                assert.deepEqual(r.errors.map((x) => x.id), closed ? [] : ['C1'], label)
                if (!closed) assert.match(r.errors[0].why, /另有 1 則待判登錄/)
            }
        })

        it('狀態檔內之半個字元:維護寫回一次,磁碟即為補正後者;次輪不再寫', async () => {
            const e = mkEnv([])
            const file = path.join(e.dirs.core, 'k.md')
            await e.stores.cores.replace({ id: 'k', concept: '甲', file, rev: 1, version: 1 })
            const s = stateWith('k', { rev: 1, version: 1, lineage: { at: AT }, skipped: [{ note: 'n', reason: '\ud800' }] })
            const md = renderOf(s, e.domains.extract, { notesById: new Map(), noTopOf: () => false }, 'k')
            writeMd(file, md.front, md.body)
            s.renderHashes = [md.hash]
            const store = coreStoreOf(e.dirs)
            fs.writeFileSync(store.fileOf('k'), JSON.stringify(s))
            const textOf = () => fs.readFileSync(store.fileOf('k'), 'utf8')
            const marked = [] // 狀態檔就位之當下標記在否(先立標記、後存狀態)
            await withFault('renameSync', (from, to) => {
                if (same(to, store.fileOf('k'))) marked.push(fs.existsSync(dirtyFileOf(coreAuxDirs(e.dirs), 'k')))
                return false
            }, () => maintain(e, '2026-10-06'))
            assert.deepEqual(marked, [true])
            assert.equal(JSON.parse(textOf()).skipped[0].reason, '\u{FFFD}')
            const once = textOf()
            await maintain(e, '2026-10-07')
            assert.equal(textOf(), once)
        })
    })
})
