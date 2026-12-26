// faultMatrix.mjs — 核心寫入之故障矩陣(測試共用層;不帶 .test. 中綴):提煉、機械維護、回退、還原、重練五種操作,逐一令其第 k 次磁碟或集合操作故障,
//   以兩種方式接續後,以不變式與未中斷之結果核對
//
// 【格】操作情境 × 故障種類(拋錯、行程中止;faultLayer)× 接續方式 × k(由 1 掃到該操作之末次)。接續方式:rerun＝重跑同一指令;
//   round＝先跑一輪管線(只機械維護)再重跑同一指令,末了再跑一輪(管線在操作之前或之後者,至此同為處理完畢)。操作為管線本身者一律重跑
//   (下一輪排程必到);維運函數回報完成(ok)者不重跑——使用者見其完成即不再執行。
// 【不變式】①狀態檔、上一版、記錄、md、標記、意圖彼此一致(consistencyOf)②故障當下與接續之後,未中斷時仍取得到之版本皆取得到(正本、上一版、封存)
//   ③與該操作無關之核心,其檔案、記錄、待判與未中斷者逐字相同④最終結果與未中斷者相同(viewOf;時刻與寫入序號除外)。
// 【容許之差異】上一版(.prev)之寫入本身故障者:正本已提交,該次之上一版未更新(寫入次序為正本先、上一版後),只此一項不比對②與 .prev。
//   另有既定規則所致而與未中斷者不同之格,逐項列於 KEPT(情境、故障點、容許之不同處、理由):所列以外之不同處仍為未通過,未再出現之項亦須刪去。
// 【夾具】同名之類別層核心、有分身之核心、記錄所載檔名與預設不同者、故障之後才登錄之待判(between)、只有前一版可回之核心、首次提煉而尚無記錄者。
// 【執行】node test/tools/faultMatrix.mjs [--route rerun|round|both] [--only <情境,…>] [--k <次>] [--out <結果.json>](完整版;不入全套);
//   快速版由 test/unit-extract-faults.test.mjs 執行:每種操作一個情境、全部 k、單一接續;行程中止而前一次操作只讀者,磁碟與集合同前一格,不重跑(skipSame)。

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ANN, SEATS, batchOf, extractDirsOf, fixedClock, noAi, runStage, scriptAi, seedCore, writeNote } from './extractKit.mjs'
import { tmpRoot, removeRoots } from './extractTestKit.mjs'
import { createFaultLayer, FAULT_KINDS, isReadOnly } from './faultLayer.mjs'
import { holdKey, putHold, sha1 } from '../../src/core/capturePackage.mjs'
import { resolveExtractSettings } from '../../src/core/extractSettings.mjs'
import { createRelateDomain } from '../../src/core/relatePackage.mjs'
import { readMd } from '../../src/core/summarizePackage.mjs'
import { createExtractDomain } from '../../src/domain/extractDomain.mjs'
import { regenCore } from '../../src/ops/regenCore.mjs'
import { reviveClaims } from '../../src/ops/reviveClaims.mjs'
import { rollbackCore } from '../../src/ops/rollbackCore.mjs'
import { writeProjections } from '../../src/stores/coreProjection.mjs'
import { ARCHIVE_TAGS, coreAuxDirs, coreStoreOf, mdHashOf } from '../../src/stores/coreStore.mjs'
import { emptyState } from '../../src/stores/coreState.mjs'
import { REGEN_FILE } from '../../src/stores/extractFiles.mjs'

/** 接續方式 */
export const ROUTES = Object.freeze({ rerun: '重跑同一指令', round: '先跑一輪管線再重跑' })

const CONCEPT = '甲概念' // 受測之核心
const OTHER = '乙概念' // 無關之核心
const FRESH = '丙概念' // 首次提煉者
const TWIN = 'twin-1'
const CATEGORY = 'category-1'
/** 起草替身所不涵蓋之筆記(首次未涵蓋即逾限 → 登錄待判) */
const UNCOVERED = ['a8', 'a9', 'a10', 'c10']


// ═══════════════════════ 夾具 ═══════════════════════

/** 筆記 md 之修改時刻(毫秒整數:還原樣板時可逐位寫回,內容快取才照常命中,各情境之操作次數不因執行次序而異) */
const NOTE_AT = new Date('2026-08-02T00:00:00.000Z')
const dayOf = (n) => `2026-10-${String(n).padStart(2, '0')}`

/** 起草替身:每篇一條主張(UNCOVERED 所列者不涵蓋;a9 於其後之批次涵蓋) */
const draftOf = (skip) => (prompt) => {
    const b = batchOf(prompt).filter((x) => !skip.includes(x.title))
    return {
        ops: [
            ...b.map((x, i) => ({ op: 'add', ref: `r${i}`, kind: 'rule', text: `主張 ${x.title}`, basis: '案例', sources: [x.code], ...ANN })),
            ...(b.length ? [{ op: 'essence', text: `本質 ${b[0].title}`, claims: ['@r0'], reason: '改寫' }] : []),
        ],
        skipped: [],
    }
}

/**
 * 一個受測環境:目錄固定(記錄載絕對路徑),內容可存成樣板並還原
 *
 * @param {String} root 輸入暫存根
 * @returns {Object} 回傳 { layer, env, data, save, restore, ... }
 */
function createWorld(root) {
    const dirs = extractDirsOf(`${root}/w`)
    const layer = createFaultLayer(`${root}/w`)
    const data = { notes: new Map(), cores: new Map(), relations: new Map(), holds: new Map(), checks: new Map(), docs: new Map() }
    const settings = resolveExtractSettings({ extract: { minNotes: 2, notesPerConcept: 3, perRun: 2, catchupBatches: 1, minPending: 1, maxWaitDays: 0, noteTries: 1, ai: SEATS } })
    const env = { dirs, stores: layer.storesOf(data), settings, domains: { extract: createExtractDomain({}), relate: createRelateDomain({}) } }
    const base = path.resolve(`${root}/w`)
    /** 全部檔案 Map(相對路徑 → 路徑);folders 給了則一併收資料夾 */
    const files = (folders = []) => {
        const out = new Map()
        const walk = (d) => {
            for (const e of fs.readdirSync(d, { withFileTypes: true })) {
                const f = path.join(d, e.name)
                const rel = f.slice(base.length + 1).replace(/\\/g, '/')
                if (!e.isDirectory()) out.set(rel, f)
                else {
                    folders.push(rel)
                    walk(f)
                }
            }
        }
        if (fs.existsSync(base)) walk(base)
        return out
    }
    let at = null // 磁碟現況所本之樣板:其後只有 layer.touched 所列者可能不同
    const settle = (tpl) => {
        at = tpl
        layer.touched.clear()
    }
    const save = () => {
        const folders = []
        const tpl = {
            files: new Map([...files(folders)].map(([rel, f]) => [rel, { text: fs.readFileSync(f), mtime: fs.statSync(f).mtime }])),
            folders: new Set(folders),
            data: Object.fromEntries(Object.entries(data).map(([k, m]) => [k, new Map(m)])),
        }
        settle(tpl)
        return tpl
    }
    /** 還原成樣板(檔案、資料夾、集合);whole 者逐檔走訪,否則只處理動過之路徑 */
    const restore = (tpl, whole = at !== tpl) => {
        const folders = []
        const rels = whole ? [...files(folders).keys(), ...tpl.files.keys()] : [...layer.touched]
        for (const rel of new Set(rels)) {
            if (!rel || rel === '.' || tpl.folders.has(rel)) continue
            const f = path.join(base, rel)
            const x = tpl.files.get(rel)
            if (!x) {
                fs.rmSync(f, { recursive: true, force: true })
                continue
            }
            fs.mkdirSync(path.dirname(f), { recursive: true })
            fs.writeFileSync(f, x.text)
            fs.utimesSync(f, x.mtime, x.mtime)
        }
        for (const rel of folders) if (!tpl.folders.has(rel)) fs.rmSync(path.join(base, rel), { recursive: true, force: true })
        for (const rel of tpl.folders) if (!fs.existsSync(path.join(base, rel))) fs.mkdirSync(path.join(base, rel), { recursive: true })
        for (const [k, m] of Object.entries(tpl.data)) data[k] = new Map(m)
        settle(tpl)
    }
    /** 與樣板不同之檔案與資料夾(還原是否完全之自驗) */
    const strayOf = (tpl) => {
        const folders = []
        const now = files(folders)
        return [
            ...[...now].filter(([rel, f]) => !tpl.files.get(rel)?.text.equals(fs.readFileSync(f))).map(([rel]) => rel),
            ...[...tpl.files.keys()].filter((rel) => !now.has(rel)),
            ...folders.filter((rel) => !tpl.folders.has(rel)),
            ...[...tpl.folders].filter((rel) => !folders.includes(rel)),
        ]
    }
    return { root, base, dirs, layer, data, env, files, save, restore, strayOf }
}

const rowsOf = (w, name) => [...w.data[name].values()].map((t) => JSON.parse(t))
const coreIdOf = (w, concept) => rowsOf(w, 'cores').find((c) => c.concept === concept && c.id !== TWIN && c.id !== CATEGORY)?.id

/** 一輪管線:維護(不呼叫 AI);或帶 AI 替身之完整一輪 */
const roundOf = (w, day, ai) => runStage(w.env, ai || noAi, ai ? {} : { deadline: () => true }, { clock: fixedClock(dayOf(day)) })

async function addNotesTo(w, ids, concept) {
    for (const id of ids) {
        const n = { id, title: id, concepts: [concept], category: '方法與技術', createdAt: '2026-08-01T00:00:00+08:00', relatedAt: '2026-08-02', claimType: '實證研究', evidenceLevel: '中', sourceName: `S-${id}`, docId: `d-${id}` }
        const file = writeNote(w.dirs, n)
        fs.utimesSync(file, NOTE_AT, NOTE_AT)
        await w.env.stores.notes.replace({ ...n, file })
    }
}

/** 以既定之狀態建一個核心(狀態、md、記錄經投影寫入器) */
async function landCore(w, state, file, day) {
    const cores = await w.env.stores.cores.select()
    const env = {
        aux: coreAuxDirs(w.dirs),
        at: fixedClock(dayOf(day)).iso8(),
        stamp: fixedClock(dayOf(day)).stamp8(),
        store: coreStoreOf(w.dirs),
        log: { info: () => {}, warn: () => {}, error: () => {} },
        stores: w.env.stores,
        cores,
        notesById: new Map(rowsOf(w, 'notes').map((n) => [n.id, n])),
        noTopOf: () => false,
    }
    const cur = env.store.load(state.coreId)
    const saved = env.store.save(state.coreId, state, { expectRev: cur.status === 'ok' ? cur.state.rev : null })
    await writeProjections({ id: state.coreId, file, state: saved, env, domain: w.env.domains.extract })
}

/**
 * 基本樣板:甲概念 v2(上一版 v1;md 檔名自訂;分身與同名之類別層核心各一;未結待判:筆記層二、主張層一;已豁免:核心層一)、
 *   乙概念 v2(未結待判一)。皆由真實之提煉段產生,只有分身、類別層核心與檔名以手造
 */
async function buildBase(w) {
    const ai = () => scriptAi({ draft: draftOf(UNCOVERED) })
    await addNotesTo(w, ['a1', 'a2'], CONCEPT)
    await addNotesTo(w, ['b1', 'b2'], OTHER)
    await roundOf(w, 1, ai())
    const seed = (coreId, scope) => ({ ...seedCore({ base: emptyState({ coreId, concept: CONCEPT, scope }), ops: [{ op: 'add', ref: 'a', kind: 'rule', text: `${coreId} 之主張`, basis: '案例', sources: ['N1'], ...ANN }, { op: 'essence', text: `${coreId} 之本質`, claims: ['@a'], reason: '首版' }], batch: [{ code: 'N1', id: 'a1' }], at: `${dayOf(1)}T00:00:00+08:00` }), coreId, scope })
    await landCore(w, seed(CATEGORY, 'category'), `${w.dirs.core}/${CATEGORY}.md`, 1)
    await addNotesTo(w, ['a3', 'a8', 'a9'], CONCEPT)
    await addNotesTo(w, ['b3'], OTHER)
    await roundOf(w, 2, ai())
    const id = coreIdOf(w, CONCEPT)
    const other = coreIdOf(w, OTHER)
    // 記錄所載之檔名與預設不同
    const rec = await w.env.stores.cores.get(id)
    const file = `${w.dirs.core}/自訂檔名-甲.md`
    fs.renameSync(rec.file, file)
    await w.env.stores.cores.replace({ ...rec, file })
    await landCore(w, seed(TWIN, 'concept'), `${w.dirs.core}/${TWIN}.md`, 2)
    // a9 之待判改記舊提示詞:下一次提煉重送(涵蓋後結案)
    const h9 = await w.env.stores.holds.get(holdKey('extract-note', `${id}:a9`, 'ES15'))
    await w.env.stores.holds.replace({ ...h9, ctx: { ...h9.ctx, promptId: '舊提示詞' } })
    const claimHold = (coreId, cid) => putHold(w.env.stores.holds, { object: 'claim', oid: `${coreId}:${cid}`, std: 'ES9', reason: '兩席不一致', next: '判讀', owner: 'user', deadline: '2026-12-01T00:00:00+08:00', ctx: { rev: '1', hash: 'h' } }, `${dayOf(2)}T00:00:00+08:00`)
    await claimHold(id, 'C1')
    await claimHold(other, 'C1')
    await w.env.stores.holds.replace({ id: holdKey('core', id, 'ES3'), object: 'core', oid: id, std: 'ES3', status: 'waived', reason: '存量處置', next: '判讀', owner: 'user', at: `${dayOf(2)}T00:00:00+08:00`, since: `${dayOf(2)}T00:00:00+08:00`, tries: 0, ctx: {}, waivedBy: '某人', ruling: '保留' })
    await roundOf(w, 3)
    const s = JSON.parse(fs.readFileSync(`${w.dirs.coreState}/${id}.state.json`, 'utf8'))
    const p = JSON.parse(fs.readFileSync(coreStoreOf(w.dirs).prevOf(id), 'utf8'))
    if (s.version !== 2 || p.version !== 1) throw new Error(`夾具：甲概念應為 v2 而上一版為 v1（實為 ${s.version}、${p.version}）`)
    if (rowsOf(w, 'holds').filter((h) => h.status === 'open').length !== 4) throw new Error('夾具：未結待判應為 4 筆')
    if (rowsOf(w, 'cores').find((c) => c.id === id).file !== file) throw new Error('夾具：記錄所載之檔名應為自訂者')
}


// ═══════════════════════ 操作情境 ═══════════════════════

const opOpt = (w, day) => ({ dirs: w.dirs, domain: w.env.domains.extract, clock: fixedClock(dayOf(day)) })
const stageOp = (ai) => ({
    stage: true,
    run: async (w, day) => {
        const { report, log } = await roundOf(w, day, ai?.())
        return { ok: true, report, log }
    }
})
const laterHold = (cid) => async (w) => {
    await putHold(w.env.stores.holds, { object: 'claim', oid: `${coreIdOf(w, CONCEPT)}:${cid}`, std: 'ES9', reason: '其後才登錄', next: '判讀', owner: 'user', deadline: '2026-12-01T00:00:00+08:00', ctx: { rev: '1', hash: 'later' } }, `${dayOf(6)}T00:00:00+08:00`)
    return holdKey('claim', `${coreIdOf(w, CONCEPT)}:${cid}`, 'ES9')
}
/** 故障時於指定之操作中止一次(以前一情境之半套狀態為樣板) */
const stopAt = (w, op, find) => async () => {
    const tpl = w.save()
    w.layer.arm(0)
    await op.run(w, 4)
    const { labels } = w.layer.disarm()
    const k = labels.findIndex(find) + 1
    if (!k) throw new Error('夾具：找不到欲中止之操作')
    w.restore(tpl)
    w.layer.arm(k, 'abort')
    await op.run(w, 4).catch(() => {})
    w.layer.disarm()
}

const EXTRACT = stageOp(() => scriptAi({ draft: draftOf(['a10', 'c10']) }))
const MAINTAIN = stageOp(null)

/**
 * 操作情境:{ op(五種操作之名), prepare(自基本樣板改成本情境), run(w, 日), stage(管線本身者), between(故障之後、接續之前),
 *   committed(w):故障當下是否已提交(between 之待判應否維持未結) }
 *
 * @type {Object}
 */
export const SCENARIOS = Object.freeze({
    '提煉:既有核心(併入分身)': { op: '提煉', ...EXTRACT, prepare: (w) => addNotesTo(w, ['a4', 'a10'], CONCEPT) },
    '提煉:首次': { op: '提煉', ...EXTRACT, prepare: (w) => addNotesTo(w, ['c1', 'c2', 'c10'], FRESH) },
    '維護:撤出處與意圖消化': {
        op: '機械維護',
        ...MAINTAIN,
        prepare: async (w) => {
            await w.env.stores.notes.del('a3')
            fs.writeFileSync(`${w.dirs.state}/relate-tombstones.json`, JSON.stringify({ ids: { a3: { at: `${dayOf(3)}T00:00:00+08:00`, reason: '重複' } } }))
            fs.writeFileSync(`${w.dirs.state}/${REGEN_FILE}`, JSON.stringify({ cores: { gone: { key: '丁概念', scope: 'concept', concept: '丁概念', stamp: '20261001', by: 'api', at: `${dayOf(1)}T00:00:00+08:00`, done: true } } }))
        },
    },
    '維護:壞檔修復': { op: '機械維護', ...MAINTAIN, prepare: (w) => fs.writeFileSync(`${w.dirs.coreState}/${coreIdOf(w, CONCEPT)}.state.json`, '{') },
    '維護:補做首次提煉': {
        op: '機械維護',
        ...MAINTAIN,
        prepare: async (w) => {
            await addNotesTo(w, ['c1', 'c2', 'c10'], FRESH)
            await stopAt(w, EXTRACT, (l) => l.startsWith('cores.replace'))()
        },
    },
    '維護:補做分身併入': {
        op: '機械維護',
        ...MAINTAIN,
        prepare: async (w) => {
            await addNotesTo(w, ['a4', 'a10'], CONCEPT)
            await stopAt(w, EXTRACT, (l) => l === `cores.replace ${TWIN}`)()
        },
    },
    '回退': { op: '回退', check: rolledPrev, run: (w, day) => rollbackCore(w.env.stores, CONCEPT, { ...opOpt(w, day), toVersion: 1 }) },
    '回退:其後另有登錄': {
        op: '回退',
        check: rolledPrev,
        run: (w, day) => rollbackCore(w.env.stores, CONCEPT, { ...opOpt(w, day), toVersion: 1 }),
        between: laterHold('C1'),
        committed: (w) => stateOf(w, coreIdOf(w, CONCEPT))?.changelog.at(-1).mode === 'rollback',
    },
    '還原': { op: '還原', prepare: retractC2, run: reviveC2 },
    '還原:其後另有登錄': {
        op: '還原',
        prepare: retractC2,
        run: reviveC2,
        between: laterHold('C2'),
        committed: (w) => stateOf(w, coreIdOf(w, CONCEPT))?.claims.find((c) => c.id === 'C2').status === 'active',
    },
    '重練': { op: '重練', run: (w, day) => regenCore(w.env.stores, CONCEPT, opOpt(w, day)) },
})

const DIFF_AT = (ids) => `與未中斷者不同 /(?:cores/(?:${ids})(?:-[0-9a-f]+)?|holds|checks|extracted)/`
const UNREAD_NOTE = '筆記 md 一次讀不到即計入該篇之重送次數(同未涵蓋),本夾具之上限為 1 次,故當次出隊並登錄待判(理由載明 md 讀不到):使用者見待判即可處置;其他筆記於次輪另行落盤者同下一類'
const TWO_STEPS = '故障只使首次所處理之內容較少(該次為正常之落盤),其餘於次輪處理:所收之筆記相同,惟多一次正常之落盤(條目編號、版本數與本質隨批次之先後而異);上一版只存一步,故為中間之一版'

/**
 * 與未中斷者不同而保留之格(皆為拋錯;行程中止者無):{ scenario, at:故障點之樣式, allow:容許之不同處, why:理由 }
 *
 * @type {Array}
 */
export const KEPT = Object.freeze([
    { scenario: '提煉:首次', at: /^fs\.readFile knowledge\/notes\/(?:c1|c2|c10|a9)\.md$/, allow: new RegExp(`^${DIFF_AT('丙概念|甲')}`), why: UNREAD_NOTE },
    { scenario: '提煉:既有核心(併入分身)', at: /^fs\.readFile knowledge\/notes\/(?:a4|a9|a10)\.md$/, allow: new RegExp(`^(?:${DIFF_AT('甲')}|接續後取不到 甲概念-[0-9a-f]+@v2$)`), why: UNREAD_NOTE },
    { scenario: '提煉:既有核心(併入分身)', at: /^fs\.(?:readFile knowledge\/core\/甲\.state\.json|stat knowledge\/notes\/a9\.md)$/, allow: new RegExp(`^(?:${DIFF_AT('甲')}|接續後取不到 甲概念-[0-9a-f]+@v2$)`), why: TWO_STEPS },
    { scenario: '維護:撤出處與意圖消化', at: /^fs\.readFile state\/relate-tombstones\.json$/, allow: /^(?:與未中斷者不同 \/cores\/甲\/prev：|接續後取不到 甲概念-[0-9a-f]+@v2$)/, why: TWO_STEPS },
])

/** 一格之處置:'pass'、'kept'(不同處皆在 KEPT 所列)、'fail' */
function verdictOf(c) {
    if (!c.problems.length) return 'pass'
    return KEPT.some((x) => x.scenario === c.scenario && c.kind === 'throw' && x.at.test(c.label) && c.problems.every((p) => x.allow.test(p))) ? 'kept' : 'fail'
}

/** 甲概念之 C2 改為程式撤回,並有一筆未結待判 */
async function retractC2(w) {
    const id = coreIdOf(w, CONCEPT)
    const s = stateOf(w, id)
    Object.assign(s.claims.find((c) => c.id === 'C2'), { status: 'retracted', retractReason: '覆核無出處支持' })
    await landCore(w, s, (await w.env.stores.cores.get(id)).file, 3)
    await putHold(w.env.stores.holds, { object: 'claim', oid: `${id}:C2`, std: 'ES8', reason: '失撐', next: '判讀', owner: 'user', deadline: '2026-12-01T00:00:00+08:00', ctx: { rev: '1', hash: 'h' } }, `${dayOf(3)}T00:00:00+08:00`)
}

function reviveC2(w, day) {
    const { dirs, domain, clock } = opOpt(w, day)
    return reviveClaims({ stores: w.env.stores, dirs, domain, clock }, { core: CONCEPT, ids: ['C2'], by: '某人', ruling: '原文支持' })
}

/** 回退完成後,上一版即被回退之版本(v2;不是回退前之更早一份,亦不是回退後之第一次存檔) */
function rolledPrev(w) {
    const p = jsonIn(coreStoreOf(w.dirs).prevOf(coreIdOf(w, CONCEPT)))
    return p?.version === 2 ? [] : [`回退後之上一版應為 v2，實為 v${p?.version}`]
}

const stateOf = (w, id) => {
    const f = `${w.dirs.coreState}/${id}.state.json`
    try {
        return JSON.parse(fs.readFileSync(f, 'utf8'))
    }
    catch {
        return null
    }
}


/** 快速版之情境:五種操作各一(各操作中牽涉之檔案與集合最多者) */
export const QUICK = Object.freeze(['提煉:既有核心(併入分身)', '維護:補做分身併入', '回退:其後另有登錄', '還原:其後另有登錄', '重練'])


// ═══════════════════════ 核對 ═══════════════════════

const TMP_FILE = /\.\d+-[0-9a-z]+-[0-9a-z]+\.tmp$/ // 原子寫入中止於改名前所留之暫存檔(不影響讀取)
const timeless = (x) => JSON.parse(JSON.stringify(x).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}/g, 'T'))
/** 一份狀態之知識內容(時刻、寫入序號、渲染雜湊與記帳除外) */
const knowledgeOf = (s) => sha1(JSON.stringify(timeless([s.version, s.concept, s.scope, s.essence, s.claims, s.disputes, s.parameters, s.questions, s.consumed, s.withdrawn])))
const jsonIn = (f) => {
    try {
        return JSON.parse(fs.readFileSync(f, 'utf8'))
    }
    catch {
        return null
    }
}

/** 取得到之版本:正本、上一版、封存內之每一份可讀狀態(核心 id @ 內容) */
function versionsOf(w) {
    const out = new Map()
    for (const [rel, f] of w.files()) {
        if (!/\.state(\.prev)?\.json/.test(rel) || TMP_FILE.test(rel)) continue
        const s = jsonIn(f)
        if (s?.claims) out.set(`${s.coreId}@v${s.version}#${knowledgeOf(s)}`, rel)
    }
    return out
}

/** 現況之檢視(去除時刻與寫入序號;供與未中斷者比對) */
function viewOf(w) {
    const aux = coreAuxDirs(w.dirs)
    const store = coreStoreOf(w.dirs)
    const cores = Object.fromEntries(rowsOf(w, 'cores').sort((a, b) => (a.id < b.id ? -1 : 1)).map((r) => {
        const s = jsonIn(store.fileOf(r.id))
        const p = jsonIn(store.prevOf(r.id))
        const md = fs.existsSync(r.file) ? fs.readFileSync(r.file, 'utf8') : null
        const { rev, updatedAt, proposedAt, mergedAt, ...rec } = r
        return [r.id, timeless({ rec: { ...rec, file: path.basename(r.file), archivedFile: r.archivedFile ? 'yes' : '' }, state: s ? { ...s, rev: 0, renderHashes: 0 } : null, prev: p ? knowledgeOf(p) : null, md: md === null ? null : md.replace(/封存於 .*?。/, '') })]
    }))
    const archive = fs.existsSync(aux.archive) ? fs.readdirSync(aux.archive).filter((f) => !TMP_FILE.test(f)) : []
    return {
        cores,
        archive: [...new Set(archive.map((f) => {
            const s = /\.md$/.test(f) ? null : jsonIn(path.join(aux.archive, f))
            return `${f.replace(/-\d{8}(-\d+)?(\.md)?$/, '')}${s?.claims ? `#${knowledgeOf(s)}` : ''}`
        }))].sort(),
        manual: fs.existsSync(aux.manual) ? fs.readdirSync(aux.manual).length : 0,
        corrupt: [...w.files().keys()].filter((f) => f.includes('.corrupt-') && !f.includes('/archive/')).length,
        holds: Object.fromEntries(rowsOf(w, 'holds').sort((a, b) => (a.id < b.id ? -1 : 1)).map((h) => [h.id, h.status])),
        checks: Object.fromEntries(rowsOf(w, 'checks').sort((a, b) => (a.id < b.id ? -1 : 1)).map((c) => [c.id, timeless(c)])),
        // 時戳另以封存檔名核對(consistencyOf):先以何日之時戳記下,依故障在記意圖之前或之後而異
        intents: Object.fromEntries(Object.entries(jsonIn(`${w.dirs.state}/${REGEN_FILE}`)?.cores || {}).map(([id, x]) => [id, timeless({ ...x, stamp: 'S' })])),
        extracted: rowsOf(w, 'notes').filter((n) => n.extractedAt).map((n) => n.id).sort(),
    }
}

/** 一致性之不合處(狀態、記錄、md、標記、意圖) */
function consistencyOf(w) {
    const bad = []
    const aux = coreAuxDirs(w.dirs)
    const store = coreStoreOf(w.dirs)
    const recs = rowsOf(w, 'cores')
    for (const r of recs) {
        const s = jsonIn(store.fileOf(r.id))
        const md = readMd(r.file)
        if (r.status === 'merged') {
            if (s) bad.push(`${r.id} 已併入而狀態檔仍在原位`)
            if (md?.front?.type !== 'redirect') bad.push(`${r.id} 已併入而 md 非轉址頁`)
            if (!r.archivedFile || !fs.existsSync(r.archivedFile)) bad.push(`${r.id} 已併入而記錄無原文之封存路徑`)
            continue
        }
        if (!s) {
            bad.push(`${r.id} 有記錄而狀態檔不可讀`)
            continue
        }
        if (r.version !== s.version || r.rev !== s.rev) bad.push(`${r.id} 記錄 v${r.version} rev${r.rev}、狀態 v${s.version} rev${s.rev}`)
        if (md?.front?.version !== s.version) bad.push(`${r.id} 之 md 為 v${md?.front?.version}、狀態 v${s.version}`)
        else if (!s.renderHashes.includes(mdHashOf(fs.readFileSync(r.file, 'utf8')))) bad.push(`${r.id} 之 md 不是狀態所記之渲染`)
    }
    for (const [rel] of w.files()) {
        if (!rel.startsWith('knowledge/core/') || TMP_FILE.test(rel)) continue
        const name = path.basename(rel)
        if (name.endsWith('.state.json') && !recs.some((r) => `${r.id}.state.json` === name)) bad.push(`無記錄之狀態檔 ${name}`)
        if (name.endsWith('.md') && !recs.some((r) => path.basename(r.file) === name)) bad.push(`無記錄之 md ${name}`)
    }
    const marks = fs.existsSync(aux.dirty) ? fs.readdirSync(aux.dirty) : []
    if (marks.length) bad.push(`標記未清 ${marks.join('、')}`)
    for (const [id, it] of Object.entries(jsonIn(`${w.dirs.state}/${REGEN_FILE}`)?.cores || {})) {
        if (it.done !== true) bad.push(`${id} 之重練意圖未完成`)
        for (const f of fs.existsSync(aux.archive) ? fs.readdirSync(aux.archive) : []) {
            if (f.startsWith(`${id}.`) && f.includes(`.${ARCHIVE_TAGS.regen}-`) && !f.includes(`.${ARCHIVE_TAGS.regen}-${it.stamp}`)) bad.push(`封存檔 ${f} 之時戳非意圖所載之 ${it.stamp}`)
        }
    }
    return bad
}

/** 兩個檢視之不同處(路徑清單) */
function diffOf(a, b, at = '') {
    if (JSON.stringify(a) === JSON.stringify(b)) return []
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return [`${at}：${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`]
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => diffOf(a[k], b[k], `${at}/${k}`))
}


// ═══════════════════════ 執行 ═══════════════════════

const attempt = async (fn) => {
    try {
        const r = await fn()
        return { ok: r?.ok !== false, r }
    }
    catch (e) {
        return { ok: false, error: e }
    }
}

/** 接續至完成:round 者先一輪維護;管線之操作一律重跑,維運函數未回報完成者才重跑。回傳該操作之結果與接續後之不合處 */
async function goOn(w, sc, route, first) {
    if (route === 'round') await attempt(() => roundOf(w, 7))
    const last = sc.stage || !first.ok ? await attempt(() => sc.run(w, 8)) : first
    const bad = consistencyOf(w)
    if (route === 'round') {
        await attempt(() => roundOf(w, 9))
        for (const x of consistencyOf(w)) if (!bad.includes(x)) bad.push(`末輪後 ${x}`)
    }
    return { last, bad }
}

/**
 * 跑故障矩陣
 *
 * @param {Object} [o={}] 輸入 { kinds?:Array(FAULT_KINDS 之鍵), routes?:Array(ROUTES 之鍵), only?:Array(情境名;未給為全部), k?:Integer(只跑第 k 次),
 *   skipSame?:Boolean(行程中止而前一次操作只讀者沿用前一格之結果), name?:String(暫存根之名) }
 * @returns {Promise} 回傳 Promise，resolve 回傳 { cells:[{ scenario, op, kind, route, k, label, problems:Array, verdict:'pass'|'kept'|'fail', same?:Boolean(沿用前一格) }],
 *   bases:[{ scenario, op, route, count, problems }] }
 * @throws {Error} 夾具不合,或還原未完全(各格之起點即不相同)時拋出
 */
export async function runFaultMatrix(o = {}) {
    const root = tmpRoot(o.name || 'extract-faults')
    const w = createWorld(root)
    const cells = []
    const bases = []
    w.layer.install()
    try {
        for (const d of Object.values(w.dirs)) fs.mkdirSync(d, { recursive: true })
        await buildBase(w)
        const base = w.save()
        for (const [name, sc] of Object.entries(SCENARIOS)) {
            if (o.only && !o.only.includes(name)) continue
            w.restore(base)
            await sc.prepare?.(w)
            const tpl = w.save()
            const v0 = versionsOf(w)
            const target = coreIdOf(w, CONCEPT)
            for (const route of o.routes || Object.keys(ROUTES)) {
                // 未中斷者
                w.restore(tpl)
                w.layer.arm(0)
                const plain = await attempt(() => sc.run(w, 5))
                const { count, labels } = w.layer.disarm()
                const v1 = versionsOf(w)
                const base1 = await goOn(w, sc, route, plain)
                const want = viewOf(w)
                bases.push({ scenario: name, op: sc.op, route, count, problems: [...(plain.ok ? [] : [`未中斷而未完成：${plain.error?.message || JSON.stringify(plain.r)}`]), ...base1.bad, ...(sc.check?.(w) || [])] })
                const keep = [...v0.keys()].filter((x) => v1.has(x))
                for (const kind of o.kinds || Object.keys(FAULT_KINDS)) {
                    for (let k = o.k || 1; k <= (o.k || count); k++) {
                        if (o.skipSame && kind === 'abort' && k > 1 && isReadOnly(labels[k - 2])) {
                            cells.push({ ...cells.at(-1), k, label: labels[k - 1].replaceAll(target, '甲'), same: true })
                            continue
                        }
                        w.restore(tpl)
                        w.layer.arm(k, kind)
                        const first = await attempt(() => sc.run(w, 5))
                        const { hit } = w.layer.disarm()
                        const problems = []
                        // 上一版之寫入本身故障:正本已提交,上一版維持更早之一份
                        const prevSite = /^fs\.(writeFile|rename|mkdir|lstat|stat) state\/core\/prev(\/|$)/.test(hit) && sc.op !== '重練'
                        const lost = (at) => {
                            if (prevSite) return
                            const has = versionsOf(w)
                            for (const x of keep) if (!has.has(x)) problems.push(`${at}取不到 ${x.replace(/#.*/, '')}`)
                        }
                        lost('故障當下')
                        const committed = sc.committed?.(w)
                        const late = await sc.between?.(w)
                        if (first.ok && !sc.stage && kind === 'abort') first.ok = false // 行程中止者,使用者未見任何回報
                        const { last, bad } = await goOn(w, sc, route, first)
                        if (!last.ok) problems.push(`接續未完成：${String(last.error?.message || JSON.stringify(last.r?.messages || last.r?.errors)).slice(0, 160)}`)
                        lost('接續後')
                        problems.push(...bad, ...(prevSite ? [] : sc.check?.(w) || []))
                        const got = viewOf(w)
                        if (late) {
                            const should = committed ? 'open' : 'resolved'
                            if (got.holds[late] !== should) problems.push(`其後登錄之待判應為 ${should}，實為 ${got.holds[late]}`)
                            got.holds[late] = want.holds[late]
                        }
                        if (prevSite) for (const id of Object.keys(got.cores)) if (want.cores[id]) got.cores[id].prev = want.cores[id].prev
                        problems.push(...diffOf(want, got).slice(0, 40).map((d) => `與未中斷者不同 ${d.replaceAll(target, '甲')}`))
                        const cell = { scenario: name, op: sc.op, kind, route, k, label: hit.replaceAll(target, '甲'), problems }
                        cells.push({ ...cell, verdict: verdictOf(cell) })
                    }
                }
                w.restore(tpl)
                const stray = w.strayOf(tpl)
                if (stray.length) throw new Error(`還原未完全：${stray.slice(0, 5).join('、')}`)
            }
        }
    }
    finally {
        w.layer.uninstall()
        removeRoots([root])
    }
    return { cells, bases }
}

/**
 * 格數表:操作 × 故障種類 × 接續方式之總格數、通過、保留(KEPT 所列)、未通過
 *
 * @param {Array} cells 輸入 runFaultMatrix 之 cells
 * @returns {Array} 回傳 [{ op, kind, route, total, pass, kept, fail }]
 */
export function tallyOf(cells) {
    const m = new Map()
    for (const c of cells) {
        const key = `${c.op}|${c.kind}|${c.route}`
        const row = m.get(key) || m.set(key, { op: c.op, kind: FAULT_KINDS[c.kind], route: ROUTES[c.route], total: 0, pass: 0, kept: 0, fail: 0 }).get(key)
        row.total++
        row[c.verdict]++
    }
    return [...m.values()]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const arg = (k) => {
        const i = process.argv.indexOf(`--${k}`)
        return i > 0 ? process.argv[i + 1] : undefined
    }
    const t0 = Date.now()
    const route = arg('route') || 'both'
    const r = await runFaultMatrix({ name: 'extract-faults-full', routes: route === 'both' ? undefined : [route], only: arg('only')?.split(','), k: Number(arg('k')) || undefined })
    for (const b of r.bases) console.log(`基準 ${b.scenario}｜${ROUTES[b.route]}｜操作 ${b.count} 次${b.problems.length ? `｜不合：${b.problems.join('；')}` : ''}`)
    console.log('操作｜故障｜接續｜總格數｜通過｜保留｜未通過')
    for (const x of tallyOf(r.cells)) console.log(`${x.op}｜${x.kind}｜${x.route}｜${x.total}｜${x.pass}｜${x.kept}｜${x.fail}`)
    const [kept, fails] = ['kept', 'fail'].map((v) => r.cells.filter((c) => c.verdict === v))
    for (const c of kept) console.log(`保留 ${c.scenario}｜${ROUTES[c.route]}｜第 ${c.k} 次 ${c.label}`)
    for (const c of fails.slice(0, 20)) console.log(`未通過 ${c.scenario}｜${FAULT_KINDS[c.kind]}｜${ROUTES[c.route]}｜第 ${c.k} 次 ${c.label}：${c.problems[0].slice(0, 160)}`)
    console.log(`合計 ${r.cells.length} 格，通過 ${r.cells.length - kept.length - fails.length}，保留 ${kept.length}，未通過 ${fails.length}，${((Date.now() - t0) / 1000).toFixed(0)} 秒`)
    if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(r, null, 1))
    process.exitCode = fails.length || r.bases.some((b) => b.problems.length) ? 1 : 0
}

export default { ROUTES, SCENARIOS, QUICK, KEPT, runFaultMatrix, tallyOf }
