// unit-extract-resume.test.mjs — 核心寫入中斷與接續之具名情形(任一次操作故障之全掃見 unit-extract-faults)
//
// 【規則】①正本先寫、上一版後寫:正本寫不進者磁碟兩份皆不變,正本已寫而上一版寫不進者視為已提交;②標記只在已完成或確定沒有正本時刪除,落盤失敗者只撤本次所立;
//   ③未完成之重練意圖先續作其所載之核心,管線不動該核心;④md 之路徑依記錄所載;⑤維運函數所需之待判於寫入前讀出,續作只結該次裁示時已在者;
//   ⑥預演不改任何檔案;⑦不能作檔名之時戳、不帶時差之時鐘值於任何寫入前拋,意圖檔所載者改用新時戳續作;⑧標記讀不到不等於沒有:回退不續作、還原不結案、
//   維護不續行、清掃不結案;⑨登錄時刻無法比較之待判維持未結並寫明;⑩重送同一指令只續作原對象,不動同名之另一個核心;⑪存量處置於任一次寫入前中斷,
//   重跑後有效之帳列恰為實際落地者。

import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { addNotes, draftAll, fixedClock, has, mkEnvIn, noAi, readState, recLog, runStage, scriptAi } from './tools/extractKit.mjs'
import { tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import { STOCK_LEDGER_FILE } from './tools/captureForTest.mjs'
import { holdKey, oneline, putHold } from '../src/core/capturePackage.mjs'
import { readMd, writeMd } from '../src/core/summarizePackage.mjs'
import { regenTargetOf, rollbackTargetOf } from '../src/ops/opTarget.mjs'
import { regenCore } from '../src/ops/regenCore.mjs'
import { reviveClaims } from '../src/ops/reviveClaims.mjs'
import { rollbackCore } from '../src/ops/rollbackCore.mjs'
import { redoDirtyProjections } from '../src/stages/extractMaintain.mjs'
import { sweepStaleHolds } from '../src/standards/holdSettle.mjs'
import { applyCoreStockFix, edgeSeenSyncOf, readCoreStockLedger, rollbackCoreStockFix, verifyCoreStockChain } from '../src/standards/stockFix.mjs'
import { coreForKey } from '../src/stores/conceptSelection.mjs'
import { createContentCache } from '../src/stores/contentCache.mjs'
import { newCoreIdOf, persistMechanical, renderOf, repairCore, settleTwins } from '../src/stores/coreProjection.mjs'
import { clearDirty, dirtyFileOf, hasDirty, hasMarker, markDirty, regenHeldOf, twinsDueOf } from '../src/stores/coreResume.mjs'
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

        it('分身之 md 不在且沒有封存目錄者:照常併入,記錄之 archivedFile 為空字串', async () => {
            const main = { id: 'm', concept: '甲', status: 'active', version: 2 }
            const e = mkEnv([])
            const twin = { id: 't', concept: '甲', status: 'active', version: 1, file: path.join(e.dirs.core, 't.md') }
            for (const x of [main, twin]) await e.stores.cores.replace(x)
            const aux = coreAuxDirs(e.dirs)
            assert.equal(fs.existsSync(aux.archive), false)
            const settle = () => settleTwins(main, { store: coreStoreOf(e.dirs), aux, cores: [main, twin], stamp: '20261005', at: AT, stores: e.stores, log: recLog() }, e.domains.extract)
            await assert.rejects(withFault('lstatSync', (f) => same(f, aux.archive), settle), /^Error: 封存目錄讀不到（.*EIO/)
            assert.equal((await e.stores.cores.get('t')).status, 'active')
            await settle()
            const got = await e.stores.cores.get('t')
            assert.deepEqual([got.status, got.mergedInto, got.archivedFile], ['merged', 'm', ''])
        })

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

        it('md 之有無讀不到:拋而不當成沒有(預演同)——記意圖之前者什麼都沒改;其後者意圖未完成,可讀後重跑即封存 md 並完成', async () => {
            const { e, store } = await twoVersions()
            const md = `${e.dirs.core}/k.md`
            const was = listingOf(path.dirname(e.dirs.state))
            /** 令 md 之有無自第 n 次判定起讀不到 */
            const unsureFrom = (n, o = {}) => {
                let seen = 0
                return withFault('lstatSync', (f) => same(f, md) && ++seen >= n, () => regenCore(e.stores, '甲', opOf(e, o)))
            }
            for (const o of [{ dryRun: true }, {}]) await assert.rejects(unsureFrom(1, o), /^Error: 核心 md讀不到（.*EIO/)
            for (const [file, what] of [[store.fileOf('k'), /^Error: 狀態檔讀不到（.*EIO/], [store.prevOf('k'), /^Error: 狀態檔之上一版讀不到（.*EIO/]]) {
                await assert.rejects(withFault('lstatSync', (f) => same(f, file), () => regenCore(e.stores, '甲', opOf(e))), what)
            }
            assert.deepEqual([listingOf(path.dirname(e.dirs.state)), (await e.stores.cores.select()).length], [was, 1])
            await assert.rejects(unsureFrom(2), /^Error: 核心 md讀不到（.*EIO/)
            assert.deepEqual([readRegenIntents(e.dirs).cores.k.done, fs.existsSync(md), (await e.stores.cores.select()).length], [false, true, 1], '意圖未完成:不說成已封存、不刪記錄')
            const r = await regenCore(e.stores, '甲', opOf(e))
            assert.deepEqual([r.ok, r.archived.length, fs.existsSync(md), fs.existsSync(store.fileOf('k')), (await e.stores.cores.select()).length], [true, 1, false, false, 0])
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

        it('還原之續作:只結該次裁示時已在之待判;其後才登錄、受檢雜湊不同、或登錄與裁示任一方缺雜湊(ES9)者維持未結並回報件數', async () => {
            const later = '2026-10-06T00:00:00+08:00'
            const soon = AT.replace('+08:00', '.001+08:00')
            const LATER = /^該次還原之後另有 1 則待判登錄，非該次裁示所及，維持未結/
            const UNREAD = /^另有 1 則待判之登錄時刻或受檢雜湊無法與該次裁示比較，維持未結/
            for (const [std, at, hash, ruled, why] of [
                ['ES9', AT, 'old', 'old', null],
                ['ES9', AT, undefined, 'old', UNREAD], // 分不出是否為同一內容
                ['ES9', AT, 'old', undefined, UNREAD],
                ['ES9', AT, undefined, undefined, UNREAD],
                ['ES9', AT, 'new', 'old', LATER],
                ['ES9', later, 'old', 'old', LATER],
                ['ES9', later, undefined, 'old', LATER], // 其後才登錄者不必看雜湊
                ['ES8', AT, 'new', 'old', null],
                ['ES8', AT, undefined, undefined, null], // 失撐與內容無關:不比雜湊
                ['ES8', later, 'old', 'old', LATER],
                ['ES9', soon, 'old', 'old', LATER],
                ['ES8', soon, 'old', 'old', LATER],
            ]) {
                const closed = why === null
                const e = mkEnv([], { cores: [{ id: 'k', concept: '甲', version: 2 }] })
                coreStoreOf(e.dirs).save('k', stateWith('k', { version: 2, claims: [{ id: 'C1', status: 'active', history: [{ op: 'revive', at: AT, version: 2 }] }], changelog: [{ mode: 'revive', at: AT, version: 2 }] }))
                await e.stores.checks.replace({ id: 'claim:k:C1', ...(ruled ? { hash: ruled } : {}), results: { ES9: { seats: 'user', at: AT, reason: '（撤回理由 覆核無出處支持）' } } })
                const h = await putHold(e.stores.holds, { object: 'claim', oid: 'k:C1', std, reason: '待查', next: '覆核', owner: 'user', ctx: hash ? { hash } : {} }, at)
                const r = await reviveClaims({ stores: e.stores, dirs: e.dirs, domain: e.domains.extract, clock: fixedClock('2026-10-07') }, { core: 'k', ids: ['C1'], by: '甲', ruling: '原出處支持' })
                const label = `${std} ${at} ${hash} ${ruled}`
                assert.deepEqual([r.resumed, (await e.stores.holds.get(h.id)).status, r.holdsResolved], [['C1'], closed ? 'resolved' : 'open', closed ? [h.id] : []], label)
                assert.deepEqual(r.errors.map((x) => x.id), closed ? [] : ['C1'], label)
                if (!closed) assert.match(r.errors[0].why, why, label)
            }
        })

        it('續作時登錄時刻無法比較之待判維持未結並寫明(還原):登錄或裁示紀錄之時刻不帶時差者皆是,不說成其後之登錄', async () => {
            for (const [heldAt, ruledAt] of [['2026-10-01', AT], ['abc', AT], [AT, '2026-10-09'], ['2026-10-01T00:00:00', '2026-10-09T00:00:00']]) {
                const { e, h } = await revived({ ruledAt })
                await e.stores.holds.replace({ ...await e.stores.holds.get(h.id), at: heldAt })
                const r = await revive(e)
                assert.deepEqual([(await e.stores.holds.get(h.id)).status, r.holdsResolved, r.errors.length], ['open', [], 1], `${heldAt} ${ruledAt}`)
                assert.match(r.errors[0].why, /^另有 1 則待判之登錄時刻或受檢雜湊無法與該次裁示比較，維持未結/)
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

    /** 主張 C1 已還原而尚未結案待判(前次中斷於狀態寫入之後):狀態 v2、裁示紀錄、一則 ES9 待判 h */
    async function revived({ ruledAt = AT } = {}) {
        const e = mkEnv([], { cores: [{ id: 'k', concept: '甲', version: 2 }] })
        coreStoreOf(e.dirs).save('k', stateWith('k', { version: 2, claims: [{ id: 'C1', status: 'active', history: [{ op: 'revive', at: AT, version: 2 }] }], changelog: [{ mode: 'revive', at: AT, version: 2 }] }))
        await e.stores.checks.replace({ id: 'claim:k:C1', hash: 'h', results: { ES9: { seats: 'user', at: ruledAt, reason: '（撤回理由 覆核無出處支持）' } } })
        const h = await putHold(e.stores.holds, { object: 'claim', oid: 'k:C1', std: 'ES9', reason: '待查', next: '覆核', owner: 'user', ctx: { hash: 'h' } }, AT)
        return { e, h }
    }
    const revive = (e, ck = fixedClock('2026-10-07')) => reviveClaims({ stores: e.stores, dirs: e.dirs, domain: e.domains.extract, clock: ck }, { core: 'k', ids: ['C1'], by: '甲', ruling: '原出處支持' })
    const rootOf = (e) => path.dirname(e.dirs.state)

    describe('⑩同名之兩個核心:重送同一回退指令', () => {
        /** 概念甲之兩個核心:a(v3,上一版 v1;主核心)、b(v2,上一版 v1);a 有一則未結待判 h */
        async function pairOf() {
            const e = mkEnv([])
            const store = coreStoreOf(e.dirs)
            for (const [id, version] of [['a', 3], ['b', 2]]) {
                const v1 = store.save(id, stateWith(id, { version: 1 }))
                const { rev } = store.save(id, { ...v1, version }, { expectRev: v1.rev })
                await e.stores.cores.replace({ id, concept: '甲', scope: 'concept', status: 'active', version, rev, noteCount: 0, file: `${e.dirs.core}/${id}.md` })
                writeMd(`${e.dirs.core}/${id}.md`, { title: id, version }, id)
            }
            const h = await putHold(e.stores.holds, { object: 'core', oid: 'a', std: 'ES3', reason: '待查', next: '覆核', owner: 'user' }, AT)
            const versions = () => ['a', 'b'].map((id) => store.load(id).state.version)
            const mainOf = async () => coreForKey(await e.stores.cores.select(), 'concept', '甲').id
            return { e, h, store, versions, mainOf, run: (o = {}) => rollbackCore(e.stores, '甲', opOf(e, o)) }
        }
        const statusOf = async (e, h) => (await e.stores.holds.get(h.id)).status

        it('前次中斷於結案待判之前、或標記未撤:主核心已換成另一個者仍續作原核心,另一個不動', async () => {
            for (const left of ['待判', '標記']) {
                const { e, h, versions, mainOf, run } = await pairOf()
                const { holds } = e.stores
                const broken = { ...e.stores, holds: { ...holds, replace: () => Promise.reject(new Error('待判寫不進')) } }
                if (left === '待判') await assert.rejects(rollbackCore(broken, '甲', opOf(e)), /待判寫不進/)
                else {
                    assert.equal((await run()).coreId, 'a')
                    markDirty(coreAuxDirs(e.dirs), 'a', AT)
                }
                assert.deepEqual([versions(), await mainOf()], [[1, 2], 'b'], `前提：${left}`)
                const plan = await run({ dryRun: true })
                assert.deepEqual([plan.plan.coreId, plan.plan.archive, plan.plan.holds], ['a', false, left === '待判' ? [h.id] : []], left)
                const r = await run()
                assert.deepEqual([r.ok, r.coreId, r.fromVersion, r.toVersion, versions(), await statusOf(e, h)], [true, 'a', 3, 1, [1, 2], 'resolved'], left)
                assert.match((await holds.get(h.id)).how, /核心已自 v3 回退至 v1，/, left)
                assert.equal(hasDirty(coreAuxDirs(e.dirs), 'a'), false)
            }
        })

        it('有未完成之回退而指定其他版本者拒絕(rollback-unfinished)並寫明,什麼都不改;指定其所退回之版本者即續作', async () => {
            const { e, run } = await pairOf()
            await run()
            markDirty(coreAuxDirs(e.dirs), 'a', AT)
            const was = listingOf(rootOf(e))
            for (const o of [{ toVersion: 0 }, { toVersion: 2, dryRun: true }]) {
                const r = await run(o)
                assert.deepEqual([r.ok, r.refused, r.notFound, r.coreId, r.fromVersion, r.toVersion, r.archived, r.holdsResolved], [false, 'rollback-unfinished', false, 'a', 1, o.toVersion, [], []])
                assert.equal(r.messages.at(-1), `前次回退「甲」v3 → v1（核心 a）尚未完成，toVersion ${o.toVersion} 不是其所退回之版本，不回退（未改任何東西；先不給 toVersion 重跑以完成前次之回退，再執行本次）`)
            }
            assert.equal((await run({ toVersion: 'x' })).refused, 'to-version-invalid')
            assert.deepEqual(listingOf(rootOf(e)), was)
            assert.deepEqual([(await run({ toVersion: 1 })).coreId, hasDirty(coreAuxDirs(e.dirs), 'a')], ['a', false])
        })

        it('兩個核心皆未完成:先續作回退時刻較新者(以時刻比,不比字面),同時刻依 id', async () => {
            for (const [atA, atB, first] of [['2026-10-05T09:00:00+08:00', '2026-10-05T02:00:00+00:00', 'b'], ['2026-10-05T10:00:00+08:00', '2026-10-05T01:00:00+00:00', 'a'], [AT, AT, 'a']]) {
                const { e, store, run } = await pairOf()
                for (const [id, at] of [['a', atA], ['b', atB]]) {
                    const { state } = store.load(id)
                    store.save(id, { ...state, version: 1, changelog: [{ version: 1, mode: 'rollback', from: state.version, at, batch: [] }] }, { expectRev: state.rev })
                    markDirty(coreAuxDirs(e.dirs), id, at)
                }
                const cores = await e.stores.cores.select()
                for (const list of [cores, [...cores].reverse()]) {
                    assert.equal((await rollbackTargetOf(list, '甲', { store, aux: coreAuxDirs(e.dirs), holds: e.stores.holds })).rec.id, first, '與記錄之讀出次序無關')
                }
                const other = first === 'a' ? 'b' : 'a'
                assert.deepEqual([(await run()).coreId, (await run()).coreId], [first, other], `${atA} ${atB}`)
            }
        })

        it('續作之投影寫不進:拋出,待判不結案、標記仍在;可寫後重跑即完成', async () => {
            const { e, h, run } = await pairOf()
            const { cores, holds } = e.stores
            const broken = { ...e.stores, holds: { ...holds, replace: () => Promise.reject(new Error('待判寫不進')) } }
            await assert.rejects(rollbackCore(broken, '甲', opOf(e)), /待判寫不進/)
            const aux = coreAuxDirs(e.dirs)
            markDirty(aux, 'a', AT)
            await assert.rejects(rollbackCore({ ...e.stores, cores: { ...cores, replace: () => Promise.reject(new Error('記錄寫不進')) } }, '甲', opOf(e)), /記錄寫不進/)
            assert.deepEqual([await statusOf(e, h), hasDirty(aux, 'a')], ['open', true])
            const r = await run()
            assert.deepEqual([r.ok, r.coreId, r.holdsResolved, hasDirty(aux, 'a')], [true, 'a', [h.id], false])
        })

        it('重練與回退之對象:沒有同名核心亦沒有同鍵之意圖者,兩者皆為 null', async () => {
            assert.deepEqual([regenTargetOf([], '甲', {}), await rollbackTargetOf([], '甲', {})], [null, null])
        })

        it('回退之續作所及之待判:登錄時刻不晚於該次回退者;晚 1 毫秒者即為其後所登錄', async () => {
            const { e, h, store } = await pairOf()
            const { state } = store.load('a')
            store.save('a', { ...state, version: 1, changelog: [{ version: 1, mode: 'draft', at: '2026-10-01T00:00:00+08:00', batch: [] }, { version: 1, mode: 'rollback', from: 3, at: AT, batch: [] }] }, { expectRev: state.rev })
            const later = await putHold(e.stores.holds, { object: 'core', oid: 'a', std: 'ES5', reason: '其後', next: '覆核', owner: 'user' }, AT.replace('+08:00', '.001+08:00'))
            const t = await rollbackTargetOf(await e.stores.cores.select(), '甲', { store, aux: coreAuxDirs(e.dirs), holds: e.stores.holds })
            assert.deepEqual([t.mode, t.rec.id, t.undone, t.left.map((x) => x.id), t.unread, later.id !== h.id], ['resume', 'a', false, [h.id], [], true])
        })

        it('重練之對象:未完成之意圖先於已完成者,皆無才選主核心;主核心概念層先於類別層,只有類別層者取之', () => {
            const a = { id: 'a', concept: '甲', scope: 'concept', status: 'active', version: 1 }
            const b = { id: 'b', concept: '甲', scope: 'category', status: 'active', version: 9 }
            const x = { key: '甲', done: true }
            assert.deepEqual(regenTargetOf([b], '甲', {}), { mode: 'fresh', id: 'b', rec: b })
            assert.deepEqual(regenTargetOf([b, a], '甲', { x: { ...x, key: '乙' } }), { mode: 'fresh', id: 'a', rec: a })
            assert.deepEqual(regenTargetOf([b, a], '甲', { x }), { mode: 'done', id: 'x', rec: null })
            assert.deepEqual(regenTargetOf([b, a], '甲', { x, b: { ...x, done: false } }), { mode: 'resume', id: 'b', rec: b })
        })

        it('重練之對象有數個意圖者:取記意圖之時刻最新者(以時刻比,不比字面),時刻無法換算者排最後,同時刻依 id;與意圖檔內之次序無關', () => {
            const of = (at, done = false) => ({ key: '甲', done, ...(at === undefined ? {} : { at }) })
            const pick = (o) => [o, Object.fromEntries(Object.entries(o).reverse())].map((x) => {
                const t = regenTargetOf([], '甲', x)
                return `${t.mode}:${t.id}`
            })
            for (const done of [false, true]) {
                const m = done ? 'done' : 'resume'
                // 09:00+08:00 為 01:00Z,早於 02:00Z 而字面較大
                assert.deepEqual(pick({ m1: of('2026-10-05T09:00:00+08:00', done), m2: of('2026-10-05T02:00:00+00:00', done) }), [`${m}:m2`, `${m}:m2`])
                assert.deepEqual(pick({ m1: of(undefined, done), m2: of('2026-10-05T02:00:00Z', done) }), [`${m}:m2`, `${m}:m2`])
                assert.deepEqual(pick({ m2: of(AT, done), m1: of(AT, done) }), [`${m}:m1`, `${m}:m1`])
            }
        })

        it('同名之另一個核心可能是未完成之回退而讀不到(標記、待判、狀態檔):拒絕而不改做主核心;確定沒有者照常', async () => {
            const { e, h, store, versions, run } = await pairOf()
            await run()
            assert.equal(await statusOf(e, h), 'resolved')
            const { holds } = e.stores
            const was = listingOf(rootOf(e))
            const refusedWith = async (p, why) => {
                const r = await p
                assert.deepEqual([r.ok, r.refused, r.coreId], [false, 'state-unreadable', 'a'])
                assert.match(r.messages.at(-1), why)
                assert.deepEqual([listingOf(rootOf(e)), versions()], [was, [1, 2]])
            }
            await refusedWith(withFault('lstatSync', (f) => same(f, dirtyFileOf(coreAuxDirs(e.dirs), 'a')), run), /^概念「甲」：投影未完成之標記讀不到（.*EIO.*），無從判定前次回退是否完成，不續作/)
            let n = 0
            const flaky = { ...e.stores, holds: { ...holds, select: async (...a) => (n++ ? holds.select(...a) : Promise.reject(new Error('待判集合讀不到'))) } }
            await refusedWith(rollbackCore(flaky, '甲', opOf(e)), /^概念「甲」：待判讀不到（待判集合讀不到），無從判定/)
            n = 0
            const long = { ...e.stores, holds: { ...holds, select: async (...a) => (n++ ? holds.select(...a) : Promise.reject(new Error('長'.repeat(500)))) } }
            await refusedWith(rollbackCore(long, '甲', opOf(e)), /：待判讀不到（長{160}\.{3}），無從判定/)
            // 狀態檔壞而尚有標記:可能是未完成者;沒有標記亦沒有待判者不擋主核心
            const file = store.fileOf('a')
            const text = fs.readFileSync(file, 'utf8')
            fs.writeFileSync(file, '{壞')
            const mark = markDirty(coreAuxDirs(e.dirs), 'a', AT)
            const was2 = listingOf(rootOf(e))
            const r = await run()
            assert.deepEqual([r.refused, r.coreId, r.fromVersion, listingOf(rootOf(e))], ['state-unreadable', 'a', undefined, was2])
            assert.match(r.messages.at(-1), /同名之核心 a 之狀態檔不是可寫之正常狀態（[a-z]+：JSON 解析失敗/)
            mark()
            assert.deepEqual([(await run()).coreId, versions()[1]], ['b', 1])
            fs.writeFileSync(file, text)
        })

        it('續作所需之材料(標記之內容、筆記、渲染所讀者、磁碟之 md、待併分身之 md)讀不到:拒絕(state-unreadable)而不拋,什麼都不改;可讀後重跑即續作', async () => {
            const { e, run } = await pairOf()
            await run()
            const aux = coreAuxDirs(e.dirs)
            markDirty(aux, 'a', AT)
            const { notes } = e.stores
            const was = listingOf(rootOf(e))
            const busy = (file) => withFault('readFileSync', (f) => same(f, file), run)
            for (const p of [
                () => busy(dirtyFileOf(aux, 'a')),
                () => busy(`${e.dirs.core}/a.md`),
                () => busy(`${e.dirs.core}/b.md`),
                () => rollbackCore({ ...e.stores, notes: { ...notes, select: () => Promise.reject(new Error('EIO 筆記讀不到')) } }, '甲', opOf(e)),
                () => rollbackCore(e.stores, '甲', opOf(e, { domain: { ...e.domains.extract, renderState: () => assert.fail('EIO 渲染時讀不到') } })),
            ]) {
                const r = await p()
                assert.deepEqual([r.ok, r.refused, r.archived, r.holdsResolved], [false, 'state-unreadable', [], []])
                assert.match(r.messages.at(-1), /^前次回退「甲」v3 → v1：續作所需之材料未能讀畢（.*EIO.*），不續作（未改任何東西；排除後重跑）$/)
                assert.deepEqual(listingOf(rootOf(e)), was)
            }
            const cut = await rollbackCore({ ...e.stores, notes: { ...notes, select: () => Promise.reject(new Error('長'.repeat(500))) } }, '甲', opOf(e))
            assert.match(cut.messages.at(-1), /未能讀畢（長{160}\.{3}），不續作/)
            assert.deepEqual([(await run()).coreId, hasDirty(aux, 'a')], ['a', false])
        })
    })

    describe('⑪存量處置:任一次寫入前中斷,重跑後之有效帳列即實際落地者', () => {
        const BAD = '软件开发'
        const PLAN = { items: [{ object: 'core', id: 'k', stds: ['ES3'] }] }
        const stockFileOf = (e) => path.join(e.dirs.state, STOCK_LEDGER_FILE)
        const depsOf = (e, day) => ({ stores: e.stores, dirs: e.dirs, domain: e.domains.extract, relateDomain: e.domains.relate, clock: fixedClock(day) })
        const apply = (e, day) => applyCoreStockFix(depsOf(e, day), PLAN)
        const undo = (e, day) => rollbackCoreStockFix(depsOf(e, day), readCoreStockLedger(stockFileOf(e)))

        /** 核心 k(v1,本質為簡體);md 與記錄已投影 */
        async function stockEnv() {
            const e = mkEnv([], { cores: [{ id: 'k', concept: '甲', scope: 'concept', status: 'active', version: 1, rev: 0 }] })
            const s = stateWith('k', { version: 1, lineage: { at: AT } })
            s.essence.text = BAD
            coreStoreOf(e.dirs).save('k', s)
            await e.stores.cores.replace({ id: 'k', concept: '甲', scope: 'concept', status: 'active', version: 1, rev: 1, file: `${e.dirs.core}/k.md` })
            await maintain(e, '2026-10-01')
            return e
        }

        /** 於第 n 次寫入(自 0 起)之前中斷行程:其後一切寫入皆不發生(捕捉錯誤後之補救亦然);回傳已完成之寫入名 */
        async function killedAt(e, n, fn) {
            const store = coreStoreOf(e.dirs)
            const names = [[store.fileOf('k'), '狀態'], [store.prevOf('k'), '上一版'], [`${e.dirs.core}/k.md`, 'md'], [stockFileOf(e), '帳'], [dirtyFileOf(coreAuxDirs(e.dirs), 'k'), '標記']]
            const nameOf = (f) => names.find(([x]) => same(x, f))?.[1] ?? ''
            const did = []
            let dead = false
            const step = (name, run) => {
                dead = dead || (!!name && did.length >= n)
                if (dead) throw Object.assign(new Error('行程已中斷'), { code: 'EKILLED' })
                const r = run()
                if (name) did.push(name)
                return r
            }
            const real = {}
            const wrap = (key, nameBy) => {
                real[key] = fs[key]
                fs[key] = (...args) => step(nameBy(...args), () => real[key].apply(fs, args))
            }
            wrap('renameSync', (from, to) => nameOf(to))
            wrap('writeFileSync', nameOf)
            wrap('rmSync', (f) => (nameOf(f) ? `撤${nameOf(f)}` : ''))
            for (const key of ['copyFileSync', 'unlinkSync', 'mkdirSync']) wrap(key, () => '')
            real.openSync = fs.openSync
            fs.openSync = (f, flags, ...a) => (/[aw+]/.test(String(flags)) ? step(nameOf(f), () => real.openSync.call(fs, f, flags, ...a)) : real.openSync.call(fs, f, flags, ...a))
            const { cores } = e.stores
            const { replace } = cores
            cores.replace = async (r) => step('記錄', () => replace(r))
            try {
                await fn().catch(() => {})
            }
            finally {
                Object.assign(fs, real)
                cores.replace = replace
            }
            return { did, dead }
        }

        const lookAt = async (e) => {
            const { state } = coreStoreOf(e.dirs).load('k')
            const versions = [readMd(`${e.dirs.core}/k.md`).front.version, (await e.stores.cores.get('k')).version]
            return { fixed: state.essence.text !== BAD, rows: readCoreStockLedger(stockFileOf(e)).length, synced: versions.every((v) => v === state.version), marked: hasDirty(coreAuxDirs(e.dirs), 'k') }
        }
        const voidedOf = (e) => fs.readFileSync(stockFileOf(e), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.voided).map((r) => r.voided)

        // 各中斷點(已完成之寫入)× 三種重跑之應然:作廢之列數(0 或 1)、重跑後標記是否仍在(投影留給提煉段之維護)
        const APPLY = ['帳', '標記', '狀態', '上一版', 'md', '記錄', '撤標記']
        const UNDO = ['標記', '狀態', '上一版', 'md', '記錄', '撤標記', '帳']
        const voidedAt = (op, did) => (op === '套用' ? did.includes('帳') && !did.includes('狀態') : did.includes('狀態') && !did.includes('帳'))
        const heldAt = (did) => did.includes('標記') && !did.includes('撤標記')

        it('套用與回退之每一次寫入之前中斷 × 重跑套用、重跑回退、先跑提煉段之維護再套用:有效列恰一筆即狀態為處置後,零筆即為處置前;投影同版或留有標記', async () => {
            const table = []
            for (const [op, steps] of [['套用', APPLY], ['回退', UNDO]]) {
                for (let n = 0; n <= steps.length; n++) {
                    for (const again of ['套用', '回退', '維護後套用']) {
                        const e = await stockEnv()
                        if (op === '回退') assert.equal((await apply(e, '2026-10-02')).applied.length, 1)
                        const { did, dead } = await killedAt(e, n, () => (op === '套用' ? apply(e, '2026-10-05') : undo(e, '2026-10-05')))
                        const label = `${op}中斷於第 ${n} 次寫入前（已完成：${did.join('、') || '無'}）× ${again}`
                        assert.deepEqual([did, dead], [steps.slice(0, n), n < steps.length], label)
                        if (again === '維護後套用') await maintain(e, '2026-10-06')
                        const r = again === '回退' ? await undo(e, '2026-10-07') : await apply(e, '2026-10-07')
                        assert.deepEqual([r.errors, r.conflicts ?? []], [[], []], label)
                        const got = await lookAt(e)
                        // 處置後之狀態已在(套用已寫、回退未寫)而重跑套用者:現值已不須處置,投影留給維護
                        const kept = again === '套用' && heldAt(did) && did.includes('狀態') === (op === '套用')
                        assert.deepEqual([got.fixed, got.rows, got.marked], [again !== '回退', again === '回退' ? 0 : 1, kept], label)
                        assert.ok(got.synced || got.marked, `${label}：投影與狀態不一致而無標記`)
                        assert.deepEqual(fs.existsSync(stockFileOf(e)) ? voidedOf(e) : [], again !== '回退' && voidedAt(op, did) ? ['interrupted'] : [], label)
                        // 其後之維護補完投影,不改變處置之結果;連鎖斷言無問題
                        await maintain(e, '2026-10-08')
                        assert.deepEqual(await lookAt(e), { ...got, synced: true, marked: false }, label)
                        const v = await verifyCoreStockChain(depsOf(e, '2026-10-08'), readCoreStockLedger(stockFileOf(e)))
                        assert.deepEqual([v.checked, v.problems], [got.rows, []], label)
                        table.push(label)
                    }
                }
            }
            assert.equal(table.length, 48)
        })

        it('回退之續作:標記已不在而 md 或記錄仍為處置後者亦先補投影;補不成者列入 errors 而不附回退列,排除後重跑即完成', async () => {
            const e = await stockEnv()
            await apply(e, '2026-10-02')
            await killedAt(e, 3, () => undo(e, '2026-10-05'))
            fs.rmSync(dirtyFileOf(coreAuxDirs(e.dirs), 'k'))
            assert.deepEqual(await lookAt(e), { fixed: false, rows: 1, synced: false, marked: false }, '前提')
            const md = `${e.dirs.core}/k.md`
            const first = await withFault('renameSync', (from, to) => same(to, md), () => undo(e, '2026-10-06'))
            assert.deepEqual([first.restored, first.errors.length, (await lookAt(e)).rows], [0, 1, 1])
            const second = await undo(e, '2026-10-07')
            assert.deepEqual([second.restored, second.errors, await lookAt(e)], [1, [], { fixed: false, rows: 0, synced: true, marked: false }])
        })
    })

    describe('⑫邊庫快照之換值紀錄:跨提煉段之輪次', () => {
        it('關聯之處置中止於兩輪提煉之間:提煉段重建快照時保留換過之值之紀錄,重跑關聯之處置仍回同一組 seen,回退照樣換回並移除紀錄', async () => {
            const edge = { id: 'e1', from: 'a', to: 'b', type: '衝突或反例', reason: '后来不同', createdAt: AT, updatedAt: AT }
            const after = { ...edge, reason: '後來不同' }
            const e = mkEnv([], { extract: { recheck: { relationImpact: true, perRun: 0 } }, relations: [edge] })
            const seen = () => JSON.parse(fs.readFileSync(`${e.dirs.state}/extract-edges-seen.json`, 'utf8'))
            await maintain(e, '2026-10-05')
            const x = edgeSeenSyncOf(e.dirs).onEdgeFixed(edge, after)
            assert.deepEqual([typeof x?.seen?.to, seen().swaps], ['string', { e1: x.seen }], '前提:本模組換過')
            await e.stores.relations.replace(after)
            await maintain(e, '2026-10-06')
            assert.deepEqual([seen().at.slice(0, 10), seen().edges.e1, seen().swaps], ['2026-10-06', x.seen.to, { e1: x.seen }], '快照已重建而紀錄仍在')
            const sync = edgeSeenSyncOf(e.dirs)
            assert.deepEqual(sync.onEdgeFixed(edge, after), x)
            sync.onEdgeRolledBack({ id: 'e1', ...x })
            assert.deepEqual([seen().edges.e1, seen().swaps], [x.seen.from, undefined])
        })
    })

    describe('④不能作檔名之時戳、不帶時差之時鐘值、讀不到之標記', () => {
        it('標記之有無:檔與夾皆算有,不存在為沒有;讀不到即拋,訊息為單行並含錯誤代號,帶 cause', async () => {
            const dir = `${TMP}/marker`
            const file = `${dir}/k`
            assert.deepEqual([hasMarker(dir), hasMarker(file)], [false, false])
            fs.mkdirSync(dir, { recursive: true })
            fs.writeFileSync(file, '')
            assert.deepEqual([hasMarker(dir), hasMarker(file), hasDirty({ dirty: dir }, 'k'), hasDirty({ dirty: dir }, 'x')], [true, true, true, false])
            await withFault('lstatSync', (f) => same(f, file), async () => {
                assert.throws(() => hasMarker(file), (e) => /^投影未完成之標記讀不到（.*EIO.*）$/.test(e.message) && e.cause instanceof Error)
                assert.throws(() => hasDirty({ dirty: dir }, 'k'), /^Error: 投影未完成之標記讀不到（.*EIO.*）$/)
                assert.equal(hasDirty({ dirty: dir }, 'x'), false, '他檔不受影響')
            })
        })

        it('給了不合之時戳或時鐘值:寫意圖與狀態之前即拋,整個資料夾不變;合格者照常', async () => {
            const { e } = await twoVersions()
            const was = listingOf(rootOf(e))
            for (const stamp of ['10:30', '../x', '2026/12/28', 'x'.repeat(65)]) {
                for (const run of [(o) => regenCore(e.stores, '甲', opOf(e, o)), (o) => rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1, ...o }))]) {
                    await assert.rejects(run({ stamp }), /^Error: invalid opt\.stamp: must be /, stamp)
                    await assert.rejects(run({ clock: { ...CLOCK, stamp8: () => stamp } }), /^Error: invalid opt\.clock\.stamp8\(\): must be /, stamp)
                }
            }
            // 自行給了可用之時戳者,時鐘之時戳照驗(投影與隔離用之);預演不取
            for (const o of [{ stamp: 'T1' }, {}]) await assert.rejects(rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1, clock: { ...CLOCK, stamp8: () => '../x' }, ...o })), /^Error: invalid opt\.clock\.stamp8\(\): must be /)
            assert.equal((await rollbackCore(e.stores, '甲', opOf(e, { dryRun: true, clock: { ...CLOCK, stamp8: () => '../x' } }))).ok, true)
            const { e: e2 } = await revived()
            const was2 = listingOf(rootOf(e2))
            for (const iso of ['2026-10-05T00:00:00', '2026-10-05', 'abc', '', undefined, null, 5]) {
                const ck = { ...CLOCK, iso8: () => iso }
                await assert.rejects(regenCore(e.stores, '甲', opOf(e, { clock: ck })), /^Error: invalid opt\.clock\.iso8\(\): must be a time string with timezone/, String(iso))
                await assert.rejects(revive(e2, ck), /^Error: invalid deps\.clock\.iso8\(\): must be a time string with timezone/, String(iso))
            }
            assert.equal((await regenCore(e.stores, '甲', opOf(e, { dryRun: true, clock: { ...CLOCK, iso8: () => undefined } }))).ok, true, '預演不取時刻')
            assert.deepEqual([listingOf(rootOf(e)), listingOf(rootOf(e2))], [was, was2])
            assert.equal(readRegenIntents(e.dirs).cores.k, undefined)
            const r = await regenCore(e.stores, '甲', opOf(e, { clock: { ...CLOCK, iso8: () => '2026-10-05T00:00:00.500Z', stamp8: () => 'T1' } }))
            assert.deepEqual([r.ok, readRegenIntents(e.dirs).cores.k.at, readRegenIntents(e.dirs).cores.k.stamp], [true, '2026-10-05T00:00:00.500Z', 'T1'])
        })

        it('時鐘與時戳之值於取鎖之前即驗:不合者即使管線持鎖中亦拋選項錯誤,不碰鎖檔;合格者取鎖後另取時刻', async () => {
            const { e } = await twoVersions()
            const { e: e2 } = await revived()
            const lockFile = `${rootOf(e)}/run.lock`
            fs.mkdirSync(lockFile) // 取不到之鎖:路徑為資料夾
            const runs = {
                regen: (ck, o = {}) => regenCore(e.stores, '甲', opOf(e, { clock: ck, lockFile, ...o })),
                rollback: (ck, o = {}) => rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1, clock: ck, lockFile, ...o })),
                revive: (ck, o = {}) => reviveClaims({ stores: e2.stores, dirs: e2.dirs, domain: e2.domains.extract, clock: ck }, { core: 'k', ids: ['C1'], by: '甲', ruling: '原出處支持', lockFile, ...o }),
            }
            const was = [listingOf(rootOf(e)), listingOf(rootOf(e2))]
            for (const [name, go] of Object.entries(runs)) {
                const own = name === 'revive' ? 'deps' : 'opt'
                assert.equal((await go(CLOCK)).locked, true, `${name}:前提——時鐘合格者回報持鎖中`)
                await assert.rejects(go({ ...CLOCK, iso8: () => '2026-10-05' }), new RegExp(`^Error: invalid ${own}\\.clock\\.iso8\\(\\): must be a time string with timezone`), name)
                await assert.rejects(go({ ...CLOCK, stamp8: () => '../x' }), new RegExp(`^Error: invalid ${own}\\.clock\\.stamp8\\(\\): must be `), name)
                await assert.rejects(go({ iso8: CLOCK.iso8 }), /cfg\.clock 須為時鐘物件/, name)
            }
            // 回退之時刻另須合產出鏈之格式(不收 Z、毫秒);還原之輪次時戳須為 14 碼
            for (const iso of ['2026-10-05T00:00:00Z', '2026-10-05T00:00:00.500+08:00']) await assert.rejects(runs.rollback({ ...CLOCK, iso8: () => iso }), /^Error: invalid o\.at: must be /, iso)
            for (const stamp of ['T1', 5]) await assert.rejects(runs.revive(CLOCK, { stamp }), /stamp/, String(stamp))
            assert.deepEqual([listingOf(rootOf(e)), listingOf(rootOf(e2))], was)

            // 時刻須晚於取鎖(登錄之先後以之分辨):取鎖前之試取只驗形式,寫入者為取鎖後所取
            const free = `${rootOf(e)}/free.lock`
            const seen = []
            const ck = {
                iso8: () => {
                    seen.push(fs.existsSync(free))
                    return `2026-10-05T00:00:0${seen.length}+08:00`
                },
                stamp8: () => 'T1',
            }
            assert.equal((await regenCore(e.stores, '甲', opOf(e, { clock: ck, lockFile: free }))).ok, true)
            assert.deepEqual([seen, readRegenIntents(e.dirs).cores.k.at], [[false, true], '2026-10-05T00:00:02+08:00'])
        })

        it('重練之預演不因時鐘戳記失敗:給了 opt.stamp 或續作可用之時戳者不取;未給者試取,取不到或不能作檔名者 plan.stamp 為空並寫明', async () => {
            const { e } = await twoVersions()
            const was = listingOf(rootOf(e))
            const dry = (o) => regenCore(e.stores, '甲', opOf(e, { dryRun: true, ...o }))
            const never = () => assert.fail('不取時戳')
            assert.equal((await dry({ stamp: 'T3', clock: { iso8: never, stamp8: never } })).plan.stamp, 'T3')
            assert.equal((await dry({})).plan.stamp, CLOCK.stamp8())
            const say = '封存檔名之時戳於執行時取自時鐘（預演時取不到可用者）'
            for (const stamp8 of [() => '../x', () => undefined, () => {
                throw new Error('時鐘故障')
            }]) {
                const r = await dry({ clock: { ...CLOCK, stamp8 } })
                assert.deepEqual([r.ok, r.plan.stamp, r.messages.filter((m) => m === say).length], [true, '', 1])
            }
            assert.equal((await dry({})).messages.includes(say), false)
            assert.deepEqual(listingOf(rootOf(e)), was)
            // 續作:意圖所載者可用即沿用、不取;不能作檔名而時鐘亦取不到者,不寫出空的時戳
            const intent = (stamp) => writeRegenIntents(e.dirs, { cores: { k: { key: '甲', scope: 'concept', concept: '甲', file: `${e.dirs.core}/k.md`, stamp, by: 'api', at: '2026-10-02T00:00:00+08:00', done: false } } })
            intent('T7')
            assert.equal((await dry({ clock: { iso8: never, stamp8: never } })).plan.stamp, 'T7')
            intent('10:30')
            const r = await dry({ clock: { ...CLOCK, stamp8: () => '../x' } })
            assert.deepEqual([r.plan.stamp, r.messages.filter((m) => m.startsWith('前次重練之意圖所載時戳不能作檔名')), r.messages.includes(say)], ['', ['前次重練之意圖所載時戳不能作檔名，封存改用執行時之時戳'], true])
        })

        it('意圖檔所載時戳不能作檔名者(舊版收下而卡在封存):改用新時戳續作並寫明,發起時刻照舊;完成後同概念照常提煉', async () => {
            for (const stamp of ['10:30', '../x', 'x'.repeat(65)]) {
                const { e, store } = await twoVersions()
                writeRegenIntents(e.dirs, { cores: { k: { key: '甲', scope: 'concept', concept: '甲', file: `${e.dirs.core}/k.md`, stamp, by: 'api', at: '2026-10-02T00:00:00+08:00', done: false } } })
                const note = (r, to) => r.messages.filter((m) => m === `前次重練之意圖所載時戳不能作檔名，封存改用 ${to}`).length
                await addNotes(e, ['a', 'b', 'c'], ['甲'])
                const rec = await e.stores.cores.get('k')
                const plan = await regenCore(e.stores, '甲', opOf(e, { dryRun: true }))
                assert.deepEqual([plan.plan.stamp, note(plan, CLOCK.stamp8())], [CLOCK.stamp8(), 1], '未給 opt.stamp 者取時鐘')
                const r = await regenCore(e.stores, '甲', opOf(e, { stamp: 'T9' }))
                assert.deepEqual([r.ok, note(r, 'T9'), r.archived.length, r.archived.every((f) => f.includes('T9') && fs.existsSync(f))], [true, 1, 2, true])
                assert.equal(r.messages[0], `概念「甲」：現為 v2（依據 ${rec.noteCount} 篇），可用筆記 3 篇；前次重練（時戳不能作檔名）未完成，續作`)
                const it = readRegenIntents(e.dirs).cores.k
                assert.deepEqual([it.done, it.stamp, it.at, store.load('k').status, (await e.stores.cores.select()).length], [true, 'T9', '2026-10-02T00:00:00+08:00', 'missing', 0])
                await runStage(e, scriptAi({ draft: draftAll }), {}, { clock: CLOCK })
                assert.equal((await e.stores.cores.select()).length, 1)
            }
        })

        it('回退之續作:標記讀不到者拒絕而不當成已完成,什麼都不改;可讀後重跑即續作。登錄時刻無法比較之待判維持未結並寫明', async () => {
            const { e } = await twoVersions()
            assert.equal((await rollbackCore(e.stores, '甲', opOf(e, { toVersion: 1 }))).ok, true)
            const mark = dirtyFileOf(coreAuxDirs(e.dirs), 'k')
            markDirty(coreAuxDirs(e.dirs), 'k', AT)
            const h = await putHold(e.stores.holds, { object: 'core', oid: 'k', std: 'ES3', reason: '待查', next: '覆核', owner: 'user' }, AT)
            const odd = await putHold(e.stores.holds, { object: 'claim', oid: 'k:C1', std: 'ES9', reason: '待查', next: '覆核', owner: 'user' }, AT)
            await e.stores.holds.replace({ ...await e.stores.holds.get(odd.id), at: '2026-10-01' })
            const statusOf = async () => [(await e.stores.holds.get(h.id)).status, (await e.stores.holds.get(odd.id)).status]
            const was = listingOf(rootOf(e))
            for (const o of [{}, { toVersion: 1 }, { dryRun: true }]) {
                const r = await withFault('lstatSync', (f) => same(f, mark), () => rollbackCore(e.stores, '甲', opOf(e, o)))
                assert.deepEqual([r.ok, r.refused, r.archived, r.holdsResolved], [false, 'state-unreadable', [], []])
                assert.match(r.messages.at(-1), /^概念「甲」：投影未完成之標記讀不到（.*EIO.*），無從判定前次回退是否完成，不續作/)
            }
            assert.deepEqual([listingOf(rootOf(e)), await statusOf()], [was, ['open', 'open']])
            const unread = '另有 1 則待判之登錄時刻無法與前次回退之時刻比較，維持未結'
            const plan = await rollbackCore(e.stores, '甲', opOf(e, { dryRun: true }))
            assert.deepEqual([plan.plan.holds, plan.messages[0], plan.messages.length], [[h.id], unread, 2])
            const r = await rollbackCore(e.stores, '甲', opOf(e, { toVersion: '1' })) // 版本收數字字串
            assert.deepEqual([r.ok, r.holdsResolved, r.messages.filter((m) => m === unread).length, fs.existsSync(mark), await statusOf()], [true, [h.id], 1, false, ['resolved', 'open']])
        })

        it('還原之續作:標記讀不到即拋,待判不結案;可讀後重跑即補投影並結案', async () => {
            const { e, h } = await revived()
            const mark = dirtyFileOf(coreAuxDirs(e.dirs), 'k')
            markDirty(coreAuxDirs(e.dirs), 'k', AT)
            await assert.rejects(withFault('lstatSync', (f) => same(f, mark), () => revive(e)), /投影未完成之標記讀不到（.*EIO/)
            assert.deepEqual([(await e.stores.holds.get(h.id)).status, fs.existsSync(mark)], ['open', true])
            const r = await revive(e)
            assert.deepEqual([r.resumed, r.holdsResolved, fs.existsSync(mark), fs.existsSync(`${e.dirs.core}/k.md`)], [['C1'], [h.id], false, true])
        })

        it('維護:標記目錄讀不到即拋(當成沒有標記者,記錄寫出前中斷之核心會另配 id 重新提煉);清掃:單一標記讀不到者該核心之待判不結案、告警,可讀後照判', async () => {
            const e = mkEnv(['a', 'b', 'c'].map((id) => ({ id, concepts: ['甲'] })))
            const aux = coreAuxDirs(e.dirs)
            markDirty(aux, 'm', AT)
            const h = await putHold(e.stores.holds, { object: 'claim', oid: 'm:C1', std: 'ES9', reason: '待查', next: '覆核', owner: 'user' }, AT)
            const ai = scriptAi({ draft: draftAll })
            await assert.rejects(withFault('lstatSync', (f) => same(f, aux.dirty), () => runStage(e, ai, {}, { clock: CLOCK })), /投影未完成之標記讀不到/)
            assert.deepEqual([ai.calls.length, (await e.stores.cores.select()).length, fs.existsSync(dirtyFileOf(aux, 'm'))], [0, 0, true])

            const sweep = async () => {
                const log = recLog()
                const stat = {}
                await sweepStaleHolds({ stores: e.stores, store: coreStoreOf(e.dirs), aux, cores: [], notesById: new Map(), at: AT }, log, stat)
                return [(await e.stores.holds.get(h.id)).status, stat.holdsSwept || 0, log.lines.filter((l) => /提煉維護失敗\[m\]：待判清掃未判其核心是否仍在，留待下輪：.*EIO/.test(l)).length]
            }
            fs.rmSync(dirtyFileOf(aux, 'm'))
            assert.deepEqual(await withFault('lstatSync', (f) => same(f, dirtyFileOf(aux, 'm')), sweep), ['open', 0, 1])
            assert.deepEqual(await sweep(), ['resolved', 1, 0], '對照：讀得到而確實沒有標記')
        })
    })
})
