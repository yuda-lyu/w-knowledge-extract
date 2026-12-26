// unit-extract-shape.test.mjs — 核心狀態檔之驗形:渲染與流程當成鍵、文字、列舉或清單使用之每一個內層欄位,錯型別者載入時即為壞檔(不到渲染才拋)
//
// 【全集之來源】欄位由程式列舉:①STATE_SHAPE 之每一個葉逐一代入錯型之值;②以記錄讀取路徑之替身跑渲染、摘要、記錄、不變式與待審,
//   所讀之每一個內層欄位皆須列於 STATE_SHAPE——新增讀取而未列入者即紅。

import fs from 'node:fs'
import assert from 'node:assert/strict'
import { richCoreState } from './tools/extractKit.mjs'
import { tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import { createExtractDomain } from '../src/domain/extractDomain.mjs'
import { recordOf } from '../src/stores/coreProjection.mjs'
import { checkInvariants, CORRUPT_STATE_CODE, emptyState, normalizeState } from '../src/stores/coreState.mjs'
import { coreStoreOf } from '../src/stores/coreStore.mjs'
import { EXTRACT_LEDGER_SHAPES } from '../src/stores/extractFiles.mjs'
import { stateDigest } from '../src/stores/stateDigest.mjs'
import { pendingOpTextsOf, STATE_SHAPE, stateShapeProblems } from '../src/stores/stateShape.mjs'
import { pendingReviewOps } from '../src/workflow/verdicts.mjs'

/** 各種類之合格值 */
const GOOD = { key: '甲', text: '甲', num: 1, flag: true, loose: '甲', texts: ['甲'] }
/** 各種類之錯型值(JSON 可表達者;null 視為未給,不在此列) */
const BAD = {
    key: [1, true, {}, ['甲']],
    text: [true, {}, ['甲']],
    num: ['1', true, {}, [1]],
    flag: [1, 'true', {}],
    loose: [true, {}, [{}], [['甲']]],
    texts: ['甲', 1, {}, [1], [null], [{}]],
    list: ['甲', 1, {}],
    map: ['甲', 1, []],
    rec: ['甲', 1, []],
    must: ['甲', 1, [], null],
}

/** 錯型值之說明(訊息於欄位路徑之後所寫) */
const WHAT = { key: '應為字串', text: '應為文字', num: '應為數值', flag: '應為布林值', loose: '應為文字或文字清單', list: '應為陣列', map: '應為物件', rec: '應為物件', must: '應為物件' }
const whatOf = (kind, v) => (kind === 'texts' ? (Array.isArray(v) ? '之元素應為字串' : '應為陣列') : WHAT[kind])

/** 依形狀造一份每欄皆有值之內容 */
function sampleOf({ kind, of }) {
    if (kind === 'list') return [sampleOf(of)]
    if (kind === 'map') return { 甲: sampleOf(of) }
    if (kind === 'rec' || kind === 'must') return Object.fromEntries(Object.entries(of).map(([k, x]) => [k, sampleOf(x)]))
    return structuredClone(GOOD[kind])
}

/** 形狀內之全部節點 [{ path:Array(鍵與序號), kind }] */
function nodesOf(shape, path) {
    const { kind, of } = shape
    const inner = kind === 'list' ? [['0', of]] : (kind === 'map' ? [['甲', of]] : (kind === 'rec' || kind === 'must' ? Object.entries(of) : []))
    return [{ path, kind }, ...inner.flatMap(([k, x]) => nodesOf(x, [...path, k]))]
}
const NODES = Object.entries(STATE_SHAPE).flatMap(([k, shape]) => nodesOf(shape, [k]))
const nameOf = (path) => path.map((k) => (/^\d+$/.test(k) ? `[${k}]` : `.${k}`)).join('').slice(1)

/** 每欄皆有值之狀態 */
const fullState = () => ({ ...emptyState({ coreId: 'k', concept: '甲' }), ...Object.fromEntries(Object.entries(STATE_SHAPE).map(([k, x]) => [k, sampleOf(x)])) })
/** 換掉一欄之複本 */
function withValue(path, v) {
    const s = fullState()
    path.slice(0, -1).reduce((o, k) => o[k], s)[path.at(-1)] = v
    return s
}

/** 記錄讀取路徑之替身:物件之每一個鍵、陣列之元素(序號以 [] 計)皆記;方法照常 */
function recording(v, seen, at = '') {
    if (!v || typeof v !== 'object') return v
    return new Proxy(v, {
        get: (t, k) => {
            if (typeof k === 'symbol' || (Array.isArray(t) && !/^\d+$/.test(k)) || k in Object.prototype || k === 'toJSON') return Reflect.get(t, k)
            const here = Array.isArray(t) ? `${at}[]` : `${at}${at ? '.' : ''}${k}`
            seen.add(here)
            return recording(t[k], seen, here)
        },
    })
}

/** 一個讀取路徑在 STATE_SHAPE 內否 */
function inShape(name) {
    const [top, ...rest] = name.match(/\[\]|[^.[\]]+/g)
    let x = STATE_SHAPE[top]
    for (const k of rest) {
        if (!x) return false
        if (k === '[]') x = x.kind === 'list' ? x.of : (x.kind === 'texts' || x.kind === 'loose' ? { kind: 'text' } : null)
        else x = x.kind === 'map' ? x.of : x.of?.[k]
    }
    return Boolean(x)
}

describe('unit-extract-shape', function() {
    this.timeout(120_000)

    let TMP = ''
    before(() => {
        TMP = tmpRoot('extract-shape')
    })
    after(() => removeRoots([TMP]))

    it('前提:每欄皆有值之狀態合格;缺任一欄或為 null 者照收(必為物件者除外)', () => {
        assert.deepEqual(stateShapeProblems(fullState()), [])
        assert.doesNotThrow(() => normalizeState(fullState()))
        assert.ok(NODES.length > 150, `欄位 ${NODES.length}`)
        for (const { path, kind } of NODES.filter((x) => x.kind !== 'must')) {
            // 頂層之集合由載入者另驗,null 亦為壞檔
            for (const v of path.length > 1 ? [undefined, null] : [undefined]) assert.doesNotThrow(() => normalizeState(withValue(path, v)), `${nameOf(path)} ${kind}`)
        }
    })

    it('每一欄代入錯型之值:載入即拋,訊息指明欄位路徑與應有之型別', () => {
        let n = 0
        for (const { path, kind } of NODES) {
            for (const v of BAD[kind]) {
                const name = nameOf(path)
                assert.throws(() => normalizeState(withValue(path, v)), (e) => e.code === CORRUPT_STATE_CODE && (path.length === 1 || e.message.includes(`${name} ${whatOf(kind, v)}`)) && e.message.includes(name), `${name}＝${JSON.stringify(v)}`)
                n++
            }
        }
        assert.ok(n > 500, `${n} 格`)
        // 頂層之識別、時刻與概念名
        for (const k of ['coreId', 'concept', 'scope', 'updatedAt', 'proposedAt']) assert.throws(() => normalizeState({ ...fullState(), [k]: 1 }), new RegExp(`${k} 應為字串`))
    })

    it('待審之重試計數與登錄時刻:流程據以判斷是否逾上限,錯型者為壞檔', () => {
        for (const [k, v] of [['tries', '1'], ['es9Tries', '1'], ['version', '3'], ['lastAt', {}], ['at', {}]]) {
            assert.throws(() => normalizeState(withValue(['pendingReview', '0', k], v)), new RegExp(`pendingReview\\[0\\]\\.${k} 應為`))
        }
        // 沿革之版本:回退之續作與產出鏈之取版本據以比對
        for (const v of ['3', {}]) assert.throws(() => normalizeState(withValue(['changelog', '0', 'version'], v)), /changelog\[0\]\.version 應為數值/)
    })

    it('經核心儲存:正本之內層欄位錯型者由上一版還原(recovered)並指明欄位;沒有上一版者為壞檔(corrupt)', () => {
        const dirs = { core: `${TMP}/core`, coreState: `${TMP}/core`, state: `${TMP}/state` }
        for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true })
        const store = coreStoreOf(dirs)
        store.save('k', fullState())
        store.save('k', fullState(), { expectRev: 1 })
        const bad = JSON.stringify(withValue(['pendingReview', '0', 'op', 'op'], { toString: null }))
        fs.writeFileSync(store.fileOf('k'), bad)
        const r = store.load('k')
        assert.equal(r.status, 'recovered')
        assert.match(r.error, /pendingReview\[0\]\.op\.op 應為字串/)
        fs.writeFileSync(store.fileOf('b'), bad)
        assert.equal(store.load('b').status, 'corrupt')
    })

    it('渲染、摘要、記錄、不變式、待審實際讀取之每一個內層欄位皆列於 STATE_SHAPE', () => {
        const D = createExtractDomain({})
        const opt = { notesById: new Map([['n1', { id: 'n1', title: '筆記一' }]]), noTopOf: () => false }
        const seen = new Set()
        const s = () => recording(richCoreState((x) => {
            Object.assign(x.pendingReview[0], { sources: ['n1'], at: '2026-10-02', version: 3 })
            Object.assign(x, { skipped: [{ note: 'n1', reason: '離題' }], changelog: [{ version: 3, at: '', mode: 'delta', batch: ['n1'] }], seen: { n1: { k: 'k', v: 'v', h: 'h' } } })
        }), seen)
        assert.ok(D.renderState(s(), opt).body.includes('主張一'))
        for (const o of [{ full: true, allDoubts: true }, { only: new Set(), indexLen: 40 }, {}]) assert.ok(stateDigest(s(), o))
        assert.equal(recordOf(s(), { id: 'k', file: 'k.md', prev: null }).version, 3)
        assert.deepEqual(checkInvariants(s(), s(), {}), checkInvariants(richCoreState(), richCoreState(), {}), '替身只記錄讀取,不改結果')
        assert.equal(pendingReviewOps(s()).ops.length, 1)
        const inner = [...seen].filter((x) => /[.[]/.test(x))
        assert.ok(inner.length > 80, `讀取之內層欄位 ${inner.length}`)
        assert.deepEqual(inner.filter((x) => !inShape(x)), [])
    })

    it('各 JSON 帳之驗形:實際使用之每一欄錯型者不合;合格者與未給之欄照收', () => {
        const ev = { kind: 'retype', edgeId: 'e1', from: 'n1', to: 'n2', type: 'refutes', oldType: 'supports', reason: '改型' }
        const intent = { key: '甲', scope: 'concept', concept: '甲', done: false, file: 'k.md', stamp: '20261005', by: '甲', at: '', doneAt: '' }
        const pair = { a: '甲', b: '乙', by: 'ai' }
        const T = {
            attempts: {
                ok: [{}, { a: { tries: 1, essenceTries: 2, noteTries: { n1: 1 }, conflictTries: { e1: 2 }, orphanItemTries: { C1: 1 }, lastError: '逾時', essenceLastError: '逾時', lastAt: '' } }, { a: { tries: null, noteTries: null, lastError: null } }, { a: { 其他: { x: 1 } } }],
                bad: [null, [], '甲', { a: 1 }, { a: null }, { a: [] }, { a: { tries: '1' } }, { a: { essenceTries: {} } }, { a: { noteTries: 1 } }, { a: { noteTries: { n1: '1' } } }, { a: { conflictTries: { e1: null } } }, { a: { orphanItemTries: { C1: {} } } }, { a: { orphanItemTries: 2 } }, { a: { lastError: 1 } }, { a: { essenceLastError: {} } }, { a: { lastAt: 1 } }],
            },
            edgeSeen: { ok: [{ edges: {} }, { edges: { e1: '簽章' } }], bad: [null, {}, { edges: ['簽章'] }, { edges: { e1: 1 } }, { edges: { e1: null } }] },
            impactRetry: { ok: [{}, { k: [] }, { k: [ev] }, { k: [{ ...ev, oldType: null }] }], bad: [null, [], { k: {} }, { k: ['甲'] }, { k: [null] }, ...Object.keys(ev).map((x) => ({ k: [ev, { ...ev, [x]: 1 }] }))] },
            rebaseline: { ok: [{ ids: {} }, { ids: { n1: { at: '', by: '' } } }], bad: [null, {}, { ids: ['n1'] }, { ids: { n1: '甲' } }] },
            regen: {
                ok: [{}, intent, { ...intent, scope: 'category', done: true, file: undefined, doneAt: null }].map((x, i) => ({ cores: i ? { k: x } : {} })),
                bad: [null, {}, { cores: [intent] }, ...[null, '甲', { ...intent, key: '' }, { ...intent, scope: 'other' }, { ...intent, done: undefined }, ...['key', 'concept', 'file', 'stamp', 'by', 'at', 'doneAt'].map((x) => ({ ...intent, [x]: 1 }))].map((k) => ({ cores: { k } }))],
            },
            synonym: { ok: [{ pairs: [] }, { pairs: [pair, { ...pair, by: undefined }] }], bad: [null, {}, { pairs: { 0: pair } }, { pairs: ['甲'] }, ...Object.keys(pair).map((x) => ({ pairs: [pair, { ...pair, [x]: 1 }] })), { pairs: [{ a: '甲' }] }, { pairs: [{ b: '乙' }] }] },
        }
        assert.deepEqual(Object.keys(T).sort(), Object.keys(EXTRACT_LEDGER_SHAPES).sort(), '每一種帳皆列')
        for (const [k, { ok, bad }] of Object.entries(T)) {
            for (const d of ok) assert.equal(EXTRACT_LEDGER_SHAPES[k](d), '', `${k} 合格：${JSON.stringify(d)}`)
            for (const d of bad) assert.match(EXTRACT_LEDGER_SHAPES[k](d), /^結構應為 /, `${k} 不合：${JSON.stringify(d)}`)
        }
    })

    it('待審操作之呈現欄位:寫入前轉為文字(清單併為一句、物件視為未給),寫出者必可再載入', () => {
        for (const [raw, text] of [['甲', '甲'], [2026, 2026], [['甲', '乙'], '甲；乙'], [{ a: 1 }, ''], [undefined, undefined], [null, null]]) {
            for (const k of ['reason', 'ref']) {
                const op = pendingOpTextsOf({ op: 'retract', id: 'C1', [k]: raw })
                assert.deepEqual(op[k], text, `${k}：${JSON.stringify(raw)}`)
                assert.doesNotThrow(() => normalizeState({ ...fullState(), pendingReview: [{ op }] }))
            }
        }
    })
})
