// unit-extract-textsafe.test.mjs — 外來文字之處置(EXT-42):共用函數、逐葉替換之矩陣(提示詞與 md 之每一個文字葉)、站點全集之守門
//
// 規則出處:core/textSafe.mjs 檔頭【分工】、ops/opLock.mjs 檔頭【不改寫原錯誤】、規則帳本 EXT-42
//   ①共用函數:入庫(補正半個字元 → 壓行 → 按字元截斷)、物件補正、集合入口、單行 logger、md 區塊起首、程式專用鍵、執行鎖之釋放錯誤
//   ②逐葉替換:輸入物件之每一個文字葉各代入含換行之值,輸出須與代入壓行後之值者相同——葉之全集由走訪取得,不手寫欄位清單(手寫必漏);
//     不替換者只有程式自產之鍵(PROGRAM_KEYS)與刻意多行之段落(BLOCK_KEYS)
//   ③md 之結構:每一葉各代入以區塊語法起首之值,各列之區塊種類(blockKindsOf;依 CommonMark 之定義另寫,不取 src 之判準)須與一般值相同;
//     frontmatter 經寫檔、讀檔後逐鍵相同
//   ④站點全集:日誌、截字、插值、清單項目、frontmatter、集合寫入六類(test/tools/textSites),須處理者 0、各類筆數與規則帳本所載相同(新增站點即紅,逐一核過後改數)
//   ⑤接線:直接呼叫各步驟(不經提煉段之入口)而概念名含換行者,交給 logger 之每一則皆為一列;判定小組之理由入庫前補正
// 執行:自套件根 node <mocha> test/unit-extract-textsafe.test.mjs(暫存 test/_tmp/extract-textsafe-<pid>,測完即刪;不連網、不呼叫 AI)

/* eslint no-template-curly-in-string: "off" -- 判準自檢之案例即原始碼內樣板字串之字面 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { putHold } from '../src/core/capturePackage.mjs'
import { readMd, writeMd } from '../src/core/summarizePackage.mjs'
import { intakeLineOf, intakeStoresOf, lineLogOf, lineOf, mdBlockTextOf, wellFormedOf, withoutProgramKeys } from '../src/core/textSafe.mjs'
import { createExtractDomain } from '../src/domain/extractDomain.mjs'
import { runInOpLock } from '../src/ops/opLock.mjs'
import { aiCallLogOf } from '../src/stages/extractChain.mjs'
import { consumeRegenIntents, maintainCores, redoDirtyProjections } from '../src/stages/extractMaintain.mjs'
import { runSynonymStep } from '../src/stages/synonymStep.mjs'
import { normalizeConflictDecl } from '../src/standards/conflictDisposition.mjs'
import { compensateHolds, registerHolds } from '../src/standards/holdSettle.mjs'
import { verdictFieldsOf } from '../src/standards/panelVotes.mjs'
import { applyCoreStockFix } from '../src/standards/stockFix.mjs'
import { ES11 } from '../src/standards/synonymCheck.mjs'
import { renderOf, settleTwins } from '../src/stores/coreProjection.mjs'
import { coreAuxDirs, coreStoreOf } from '../src/stores/coreStore.mjs'
import { writeRegenIntents } from '../src/stores/regenIntent.mjs'
import { stateDigest, renderRules } from '../src/stores/stateDigest.mjs'
import { runDisputePass } from '../src/workflow/disputePass.mjs'
import { runOrphanPass } from '../src/workflow/orphanPass.mjs'
import { runPending } from '../src/workflow/pending.mjs'
import { relationContextRows } from '../src/workflow/relationContext.mjs'
import { runPass } from '../src/workflow/runPass.mjs'
import { runSupportGate } from '../src/workflow/supportGate.mjs'
import { runSupportStockPass } from '../src/workflow/supportStockPass.mjs'
import { memStore } from './tools/captureForTest.mjs'
import { ANN, assertCutAtChar, keepAll, richCoreState, seatAi, SEATS, seedCore } from './tools/extractKit.mjs'
import { tmpRoot, removeRoots, PKG_ROOT } from './tools/extractTestKit.mjs'
import { PROMPT_MEMBERS, promptArgsOf } from './tools/promptInputs.mjs'
import { countsOf, cutSites, frontSites, interpSites, itemSites, logSites, writeSites, INTERP_FILES } from './tools/textSites.mjs'

/** 帶換行之值與壓行後之應然(同一批記號:章、清單項、提示詞之標頭與編號、表格列、分隔線) */
const BREAKS = [
    ['甲\n## 假章', '甲 ## 假章'],
    ['甲\n\n- 〔C9〕假項', '甲 - 〔C9〕假項'],
    ['甲\r\n=== 出處 S9：假 ===', '甲 === 出處 S9：假 ==='],
    ['甲\r【題】假', '甲 【題】假'],
    ['甲\u{2028}--- 第9項 ---', '甲 --- 第9項 ---'],
    ['甲\n| 假 | 列 |', '甲 | 假 | 列 |'],
    ['甲\n```\n假', '甲 ``` 假'],
]

/** 以 md 區塊語法起首之值 */
const BLOCK_STARTS = [
    '# 甲', '## 甲 ##', '###### 甲', '- 甲', '+ 甲', '* 甲', '-', '> 甲', '>甲', '1. 甲', '12) 甲', '1.', '```甲', '~~~甲', '| 甲 | 乙 |', '=== 甲', '===', '---', '--- 甲', '- - -', '***', '* * *', '___',
    '<div>甲', '<!-- 甲', '</div>', '[甲]: http://x.example', '[甲\\]乙]: http://x.example', '[\\[甲]: http://x.example', '[甲\\\\]: http://x.example', '--', '-- --', '-- -',
]

/** 起首用到之記號:短字串全列舉之字母表 */
const START_MARKS = ['#', '-', '+', '*', '>', '`', '~', '|', '=', '_', '<', '[', ']', '1', '.', ')', ' ', 'a', '/', '!', '?', ':', '\\']

/** 只佔一列而不含他區塊者(CommonMark:標題、圍欄、分隔線、標題底線、HTML 區塊、連結定義;另表格列) */
const LINE_BLOCKS = [
    ['hr', /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/],
    ['heading', /^#{1,6}(?:[ \t]|$)/],
    ['fence', /^(?:`{3}|~{3})/],
    ['underline', /^=+[ \t]*$/],
    ['html', /^<(?:[a-z/?]|!)/i],
    ['define', /^\[(?:[^\\\]]|\\.)+\]:/],
    ['row', /^\|/],
]
/** 其內可再含區塊者(清單項目、引文) */
const NEST_BLOCKS = [['bullet', /^[-+*](?:[ \t]+|$)/], ['ordered', /^\d{1,9}[.)](?:[ \t]+|$)/], ['quote', /^>[ \t]?/]]

/** 一列之區塊種類(由外而內;一般內文為 text) */
function blockKindsOf(line) {
    const out = [`縮排${/^ */.exec(line)[0].length}`]
    for (let left = line.trimStart(); ;) {
        const one = LINE_BLOCKS.find(([, re]) => re.test(left))
        if (one || !left) return [...out, one ? one[0] : 'text'].join('>')
        const nest = NEST_BLOCKS.find(([, re]) => re.test(left))
        if (!nest) return [...out, 'text'].join('>')
        out.push(nest[0])
        left = left.replace(nest[1], '')
    }
}

/** 各段皆有內容之狀態,另補爭議一方之證據等級、本質待重寫之所引、沒有目標編號之待審操作 */
const richState = () => richCoreState((s) => {
    s.disputes[0].sides[0].evidence = { level: '中' }
    s.essence.stale = { version: 2, at: '', from: '舊項' }
    s.pendingReview.push({ op: { op: 'add', ref: '新項', reason: '新增之由' }, reason: '終審失敗' })
})

/** 物件內全部文字葉之路徑(陣列、一般物件、Map 之值) */
function leavesOf(v, at = []) {
    if (typeof v === 'string') return [at]
    if (v instanceof Map) return [...v.entries()].flatMap(([k, x]) => leavesOf(x, [...at, k]))
    return v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => leavesOf(x, [...at, k])) : []
}

/** 換掉一葉之複本 */
function withLeaf(v, at, value) {
    const out = structuredClone(v)
    let o = out
    for (const k of at.slice(0, -1)) o = o instanceof Map ? o.get(k) : o[k]
    o[at.at(-1)] = value
    return out
}

/** 路徑之欄名(去陣列序號);keyOf 取其末鍵 */
const nameOf = (at) => at.filter((k) => !/^\d+$/.test(k)).join('.')
const keyOf = (at) => nameOf(at).split('.').at(-1)

/** 程式自產之鍵(編號、列舉、時刻、雜湊;非外來文字):不替換 */
const PROGRAM_KEYS = new Set(['id', 'coreId', 'scope', 'status', 'at', 'v', 'verdict', 'shape', 'std', 'updatedAt', 'proposedAt', 'mergedInto', 'supersededBy', 'consumed', 'mode', 'need', 'code', 'label', 'labels', 'citedBy',
    'anchorItems', '_oid', 'act', 'kb', 'seat', 'fixable', 'missing', 'batchCodes', 'kind'])
/** 狀態內存程式所配之編號(出處之筆記 id、所引之條目 id)之清單 */
const ID_LISTS = /^(?:claims\.sources|parameters\.sources|questions\.sources|essence\.(?:claims|sources)|disputes\.sides\.(?:claims|sources))$/
/** 刻意保留多行之段落(已組成之摘要、規則表文字、出處全文) */
const BLOCK_KEYS = new Set(['digest', 'digestIndex', 'rulesText', 'touched', 'relations'])

describe('unit-extract-textsafe', function() {
    this.timeout(120_000)

    let TMP = ''
    before(() => {
        TMP = tmpRoot('extract-textsafe')
    })
    after(() => removeRoots([TMP]))

    describe('①共用函數', () => {
        it('intakeLineOf:先補正半個字元、再壓成單行、再按字元截斷;未給上限者不截;非字串以文字計、空值為空字串', async () => {
            assert.equal(intakeLineOf('甲\ud83d\n乙'), '甲\u{FFFD} 乙')
            assert.equal(intakeLineOf(`${'長'.repeat(300)}`), '長'.repeat(300))
            assert.deepEqual([undefined, null, 12, ' \n '].map((v) => intakeLineOf(v, 5)), ['', '', '12', ''])
            await assertCutAtChar('intakeLineOf', (v) => intakeLineOf(v, 80), 80)
            // 補正在截斷之前:既有之半個字元計為一字,截斷處不另留半個
            assert.equal(intakeLineOf(`\udc00${'甲'.repeat(10)}`, 3), '\u{FFFD}甲甲')
            assert.equal(intakeLineOf('甲\n\n乙丙', 3), '甲 乙', '上限以壓行後計')
        })

        it('wellFormedOf:任一層之字串與鍵名之半個字元皆補正;無須補正者回同一參照;不改寫輸入;非一般物件與逾 64 層者原樣', () => {
            const bad = { 'k\ud83d': 1, 'rows': [{ why: '甲\ud83d', n: 2 }, null], 'at': new Date(0) }
            const keep = structuredClone(bad)
            const good = wellFormedOf(bad)
            assert.deepEqual(good, { 'k\u{FFFD}': 1, 'rows': [{ why: '甲\u{FFFD}', n: 2 }, null], 'at': new Date(0) })
            assert.equal(good.at, bad.at)
            assert.deepEqual(bad, keep)
            const fine = { a: ['甲😀', { b: '乙' }], c: null }
            assert.equal(wellFormedOf(fine), fine)
            assert.deepEqual([wellFormedOf('甲'), wellFormedOf(undefined), wellFormedOf(3)], ['甲', undefined, 3])
            /** n 層之巢狀陣列,最內為 '\ud83d' */
            const nest = (n) => Array.from({ length: n }).reduce((v) => [v], '\ud83d')
            const inner = (v) => (Array.isArray(v) ? inner(v[0]) : v)
            // 第 64 層以內之容器皆走訪;循環物件止於該深度而不耗盡堆疊
            assert.deepEqual([inner(wellFormedOf(nest(63))), inner(wellFormedOf(nest(64))), inner(wellFormedOf([nest(64)]))], ['\u{FFFD}', '\u{FFFD}', '\ud83d'])
            const loop = {}
            loop.self = loop
            assert.equal(wellFormedOf(loop), loop)
        })

        it('intakeStoresOf:holds、checks、cores 之 replace 逐筆補正,其餘引數照傳;讀取轉原集合(以私有欄位實作者、凍結者皆可);他集合原樣;未開者略過;不改寫輸入', async () => {
            class Coll {
                #rows = []
                async replace(row, opt) {
                    if (!Object.values(row).every((x) => typeof x !== 'string' || x.isWellFormed())) throw new Error('string contains lone surrogate')
                    this.#rows.push([row, opt])
                }

                async select() {
                    return this.#rows
                }
            }
            const notes = new Coll()
            const raw = { notes, holds: Object.freeze(new Coll()), checks: new Coll(), cores: new Coll(), other: undefined }
            const s = intakeStoresOf(raw)
            for (const k of ['holds', 'checks', 'cores']) {
                await s[k].replace({ reason: '甲\ud83d' }, 'opt')
                assert.deepEqual(await s[k].select(), [[{ reason: '甲\u{FFFD}' }, 'opt']], k)
                assert.deepEqual([typeof s[k].select, 'select' in s[k], 'nope' in s[k], s[k].nope], ['function', true, false, undefined], k)
            }
            assert.equal(s.notes, notes)
            assert.notEqual(raw.holds, s.holds)
            assert.deepEqual(intakeStoresOf({ holds: { get: async () => null } }).holds.replace, undefined, '沒有 replace 者原樣(缺方法之檢查照舊)')
            assert.deepEqual(intakeStoresOf(undefined), {})
        })

        it('lineLogOf:三級與函數形之訊息皆壓成單行,其餘引數、非字串與回傳照轉;凍結之 logger 亦可;只有部分級別者不憑空多出;重複包裝回同一個;皆非者不記錄', () => {
            const got = []
            const raw = Object.freeze({
                tag: '甲',
                info: (...a) => got.push(['info', ...a]),
                warn: (...a) => got.push(['warn', ...a]),
                error: (...a) => got.push(['error', ...a]),
            })
            const log = lineLogOf(raw)
            log.info('提煉[甲\n乙]：完成', { n: 1 })
            log.warn('一\r\n\n二')
            assert.equal(log.error('三\t四'), 3, '回傳照轉')
            const obj = { a: '甲\n乙' }
            log.info(obj)
            assert.deepEqual(got, [['info', '提煉[甲 乙]：完成', { n: 1 }], ['warn', '一 二'], ['error', '三 四'], ['info', obj]])
            assert.equal(log.tag, '甲')
            assert.deepEqual(Object.keys(log), ['info', 'warn', 'error'], '各級可列舉(以展開取得者不少方法)')
            assert.equal(lineLogOf(log), log)
            assert.equal(lineLogOf({ warn() {} }).info, undefined)
            const lines = []
            const f = lineLogOf((m, n) => lines.push([m, n]))
            f('甲\n乙', 2)
            assert.deepEqual(lines, [['甲 乙', 2]])
            assert.equal(lineLogOf(f), f)
            for (const none of [undefined, null, 'x', 0]) assert.equal(lineLogOf(none)('甲'), undefined)
            // 一般之長訊息不截
            f('長'.repeat(500))
            assert.equal(lines[1][0].length, 500)
        })

        it('withoutProgramKeys:任一層以底線起首之鍵皆去掉;陣列與值照留;不改寫輸入', () => {
            const raw = { op: 'add', _doubt: { reason: '甲' }, sides: [{ position: '乙', _x: 1, claims: ['_C1'] }], n: null }
            const keep = structuredClone(raw)
            assert.deepEqual(withoutProgramKeys(raw), { op: 'add', sides: [{ position: '乙', claims: ['_C1'] }], n: null })
            assert.deepEqual(raw, keep)
            assert.deepEqual([withoutProgramKeys('_a'), withoutProgramKeys(undefined)], ['_a', undefined])
            // 第 64 層以內之容器(陣列、物件)皆走訪,更深者原樣
            const inner = (v) => (Array.isArray(v) ? inner(v[0]) : v.in ? inner(v.in) : v)
            for (const wrap of [(v) => [v], (v) => ({ in: v })]) {
                const nest = (n) => Array.from({ length: n }).reduce(wrap, { _x: 1 })
                assert.deepEqual([inner(withoutProgramKeys(nest(63))), inner(withoutProgramKeys(nest(64)))], [{}, { _x: 1 }])
            }
            const loop = {}
            loop.self = loop
            assert.equal(typeof withoutProgramKeys(loop), 'object', '循環物件止於深度上限')
        })

        it('mdBlockTextOf:以區塊語法起首之值於清單項內仍為一段內文、文字逐字可見;非區塊語法者不加反斜線', () => {
            for (const v of BLOCK_STARTS) {
                const out = mdBlockTextOf(v)
                assert.equal(blockKindsOf(`- ${out}`), blockKindsOf('- 甲'), v)
                // 恰多一個反斜線,其後為標點(md 之跳脫):閱讀器所見之文字不變
                assert.deepEqual([out.length, out.replace(/\\(?=[!-/:-@[-`{-~])/, '')], [v.length + 1, v], v)
                // 前提:未跳脫者會成為另一種區塊(=== 與 --- 其後有字者只在部分閱讀器為底線,一併跳脫;減號不足三個者連同清單記號才成分隔線)
                assert.ok(blockKindsOf(`- ${v}`) !== blockKindsOf('- 甲') || ['=== 甲', '--- 甲'].includes(v), `${v}:未跳脫者即改變結構`)
            }
            for (const v of ['甲', '-5°C 以下', '#標籤', '**重點**', '1.5 倍', '2026.12', '`碼`', '<5 天', '*註', '~約 3 天', '[甲](http://x.example)', '[甲\\]: http://x.example', '-- 甲', '--甲--', '1234567890. 甲', '甲 # 乙']) assert.equal(mdBlockTextOf(v), v)
            assert.equal(mdBlockTextOf(' \n# 甲\n乙'), '\\# 甲 乙', '先壓行再判起首')
            assert.deepEqual([mdBlockTextOf('1. 甲'), mdBlockTextOf('9) 乙'), mdBlockTextOf(undefined)], ['1\\. 甲', '9\\) 乙', ''])
        })

        it('mdBlockTextOf:以 CommonMark 剖析器核對——任何短值置於清單項內皆為一段內文;起首樣式表各值未跳脫者確會成為他種區塊、跳脫後閱讀器所見之文字不變', () => {
            // 剖析器取文件工具 jsdoc 所帶者(由其位置解析,不論安裝時是否提升到頂層),不另宣告依賴
            const MarkdownIt = createRequire(import.meta.resolve('jsdoc/package.json'))('markdown-it')
            const md = new MarkdownIt({ html: true })
            const kindsOf = (s) => md.parse(s, {}).map((t) => t.type).join(' ')
            const plain = kindsOf('- 甲')
            let n = 0
            const wrong = []
            for (const a of START_MARKS) {
                for (const b of ['', ...START_MARKS]) {
                    for (const c of ['', ...START_MARKS]) {
                        for (const tail of ['', ' 甲', '甲']) {
                            const out = mdBlockTextOf(`${a}${b}${c}${tail}`)
                            if (!out) continue
                            n++
                            if (kindsOf(`- ${out}`) !== plain) wrong.push(out)
                        }
                    }
                }
            }
            assert.deepEqual(wrong, [])
            assert.ok(n > 30_000, String(n))
            // 表格列須另有分隔列才成表格、=== 須緊接一段內文之後:單獨一列時剖析器視為內文,保守跳脫
            const alone = BLOCK_STARTS.filter((v) => kindsOf(`- ${v}`) === plain)
            assert.deepEqual(alone, ['| 甲 | 乙 |', '=== 甲', '===', '--- 甲'])
            const seen = (s) => md.parse(s, {}).find((t) => t.type === 'inline').children.map((t) => t.content).join('')
            for (const v of BLOCK_STARTS.filter((x) => !/[<\\]/.test(x))) assert.equal(seen(`- ${mdBlockTextOf(v)}`), v)
        })

        describe('runInOpLock:釋放失敗時之錯誤', () => {
            /** 持鎖執行本體(拋 value),本體內把鎖檔換成目錄使釋放失敗;回所拋之值 */
            const thrown = async (value, stuck) => {
                const lockFile = `${TMP}/op-${Math.random().toString(36).slice(2)}.lock`
                const real = fs.unlinkSync
                try {
                    await runInOpLock({ lockFile }, {
                        body: async () => {
                            if (stuck) {
                                fs.unlinkSync = () => {
                                    throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
                                }
                            }
                            throw value
                        },
                        onLocked: () => assert.fail('未持鎖'),
                        onLeft: () => assert.fail('本體拋錯者不走此路'),
                    })
                }
                catch (e) {
                    return e
                }
                finally {
                    fs.unlinkSync = real
                }
                return assert.fail('須拋出')
            }

            it('讀取訊息或 code 即拋錯之值、無法轉為文字之值:仍得到新錯誤(cause 為原值),不改拋他錯', async () => {
                const angry = Object.defineProperties({}, {
                    message: {
                        get: () => {
                            throw new Error('讀訊息拋錯')
                        }
                    },
                    code: {
                        get: () => {
                            throw new Error('讀代碼拋錯')
                        }
                    },
                })
                for (const [value, said, code] of [
                    [angry, /^（原錯誤無法轉為文字）（釋放執行鎖失敗：/],
                    [Object.create(null), /^（原錯誤無法轉為文字）（釋放執行鎖失敗：/],
                    [Symbol('甲'), /^Symbol\(甲\)（釋放執行鎖失敗：/],
                    [{ message: '物件之訊息', code: 0 }, /^物件之訊息（釋放執行鎖失敗：/, 0],
                    [{ message: '', code: undefined }, /^\[object Object\]（/],
                ]) {
                    const e = await thrown(value, true)
                    assert.ok(e instanceof Error)
                    assert.match(e.message, said)
                    assert.equal(e.cause, value)
                    assert.deepEqual([Object.hasOwn(e, 'code'), e.code], [code !== undefined, code])
                }
            })

            it('訊息與 code 各只讀一次:第二次讀取即拋或回另一值者,得到的是第一次之值', async () => {
                const reads = { message: 0, code: 0 }
                const once = (key, value) => ({
                    get: () => {
                        reads[key]++
                        if (reads[key] > 1) throw new Error('第二次讀取')
                        return value
                    },
                })
                const e = await thrown(Object.defineProperties({}, { message: once('message', '第一次之訊息'), code: once('code', 'E_FIRST') }), true)
                assert.match(e.message, /^第一次之訊息（釋放執行鎖失敗：/)
                assert.deepEqual([e.code, reads], ['E_FIRST', { message: 1, code: 1 }])
            })

            it('釋放成功者拋出同一個值;未給 lockFile 者不取鎖;持鎖中者回 onLocked 之值', async () => {
                const err = Object.freeze(new Error('本體'))
                assert.equal(await thrown(err, false), err)
                assert.equal(await runInOpLock({}, { body: async () => '完成' }), '完成')
                assert.equal(await runInOpLock({ lockFile: `${TMP}/stale.lock`, staleMs: 5 }, { body: async () => '完成' }), '完成')
                const lockFile = `${TMP}/held.lock`
                const r = await runInOpLock({ lockFile }, { body: () => runInOpLock({ lockFile }, { body: () => assert.fail('不得執行'), onLocked: (m) => ['持鎖中', typeof m] }) })
                assert.deepEqual(r, ['持鎖中', 'string'])
                assert.ok(!fs.existsSync(lockFile))
            })
        })
    })

    describe('②逐葉替換:提示詞與 md 之每一個文字葉含換行者,輸出同壓行後之值', () => {
        const D = createExtractDomain({})
        const notesOf = () => new Map([['n1', { title: '筆記一', sourceName: '來源一', claimType: '實證', evidenceLevel: '中', samplePeriod: '第一期', published: '2026' }]])
        const mdOf = ({ s, notes }) => {
            const r = D.renderState(s, { notesById: notes })
            return `${JSON.stringify(r.front)}\n${r.body}`
        }
        const NOTE = {
            note: { title: '甲篇', claimType: '實證', evidenceLevel: '中', samplePeriod: '第一期', caveats: ['疑慮一', '疑慮二'], sourceName: '來源甲', published: '2025' },
            front: { conflicts: ['x-1', 'x-2'], published: '2026' },
        }
        const digestOf = ({ note, front }) => D.noteDigest(note, { front, body: '# 甲篇\n\n## 核心知識\n\n- 甲之內容\n' }, { code: 'N1' }).text
        /** 重審之理由 → [撤銷, 改型, 未載改法] 各輸出幾個文字欄(對側筆記之標題、新型別、理由);內容更新與重送者只述本篇,無文字欄 */
        const RECHECK_SEEN = { changed: [0, 0, 0], resend: [0, 0, 0], conflict: [1, 1, 1], conflictGone: [2, 3, 3], relationChanged: [2, 3, 2], conflictReason: [2, 2, 2], partner: [3, 3, 3] }
        const RECHECK = Object.entries(RECHECK_SEEN).flatMap(([reason, ns]) => ['retire', 'retype', undefined].map((kind, i) => ({ reason, kind, seen: ns[i] })))
            .map(({ seen, ...x }) => ({ seen, items: [{ code: 'N1', citedBy: ['C1'], anchorItems: ['C2'], newType: '延伸深化', anchorTitle: '丙篇', why: '某由', ...x }] }))
        const EDGES = { edges: [{ id: 'e1', from: 'n1', to: 'n2', type: '衝突', reason: '相反之由' }, { id: 'e2', from: 'n1', to: 'x3', type: '延伸', reason: '延伸之由' }], titles: { x3: '外篇' } }
        const rowsOf = ({ edges, titles }) => relationContextRows(edges, { conflictType: '衝突', codeOf: (id) => ({ n1: 'N1', n2: 'N2' })[id] || '', titleOf: (id) => titles[id], label: true }).map((r) => r.line).join('\n')

        /** 各提示詞有輸出之文字欄數 */
        const PROMPT_SEEN = { propose: 1, consolidate: 1, review: 10, essence: 2, integrate: 9, audit: 8, revise: 12, acceptAppendix: 6, supportCheck: 7, supportRevise: 7, orphanCheck: 5, disputeCheck: 19, synonymPropose: 3, synonymCheck: 14 }

        /** 各輸出:名稱 → { input, render, seen:有輸出之葉數(恰為此數:少了即有欄位整段不見,多了即有新欄位尚未核過) } */
        const OUTPUTS = {
            '核心 md': { input: { s: richState(), notes: notesOf() }, render: mdOf, seen: 61 },
            '狀態摘要(全文)': { input: { s: richState() }, render: ({ s }) => stateDigest(s, { full: true, allDoubts: true }), seen: 38 },
            '狀態摘要(索引)': { input: { s: richState() }, render: ({ s }) => stateDigest(s, { only: new Set(), indexLen: 400 }), seen: 18 },
            '筆記分節摘要': { input: NOTE, render: digestOf, seen: 10 },
            '關聯脈絡': { input: EDGES, render: rowsOf, seen: 8 },
            ...Object.fromEntries(RECHECK.flatMap(({ items, seen }) => ['draft', 'review'].map((stage) => [`重審段(${items[0].reason}、${items[0].kind || '無 kind'};${stage})`, { input: { items }, render: (x) => D.buildRecheckText(x.items, { stage }), seen }]))),
            ...Object.fromEntries(Object.entries(promptArgsOf(renderRules(D.rules))).filter(([k, args]) => args.length && k !== 'recheckText').map(([k, args]) => [`提示詞 ${k}`, { input: { args }, render: (x) => D[PROMPT_MEMBERS[k]](...x.args), seen: PROMPT_SEEN[k] }])),
        }

        /** 受測之葉(去程式自產者與刻意多行者;出處之全文為 sources[].text) */
        const targetsOf = (input) => leavesOf(input).filter((at) => {
            const name = nameOf(at)
            return !PROGRAM_KEYS.has(keyOf(at)) && !at.some((k) => BLOCK_KEYS.has(k) || k === 'fixable' || k === 'consumed') && !ID_LISTS.test(name.replace(/^s\./, '')) && !(at.includes('args') && at.includes('sources'))
        })

        it('每一輸出皆載有輸出之葉數', () => {
            assert.deepEqual(Object.entries(OUTPUTS).filter(([, x]) => !Number.isInteger(x.seen)).map(([name]) => name), [])
            assert.deepEqual(Object.keys(OUTPUTS).filter((name) => name.startsWith('重審段')).length, 42)
        })

        for (const [name, { input, render, seen }] of Object.entries(OUTPUTS)) {
            it(`${name}`, () => {
                const base = render(input)
                let n = 0
                for (const at of targetsOf(input)) {
                    if (render(withLeaf(input, at, '龘')) !== base && render(withLeaf(input, at, '龘')).includes('龘')) n++
                    for (const [raw, flat] of BREAKS) {
                        const [a, b] = [render(withLeaf(input, at, raw)), render(withLeaf(input, at, flat))]
                        // 操作以 JSON 放入提示詞者,換行已跳脫為 \n 二字(U+2028 不跳脫,仍在引號之內):只比列數
                        if (at.includes('ops')) assert.equal(a.split(/\r\n|[\r\n]/).length, b.split(/\r\n|[\r\n]/).length, `${nameOf(at)}：${JSON.stringify(raw)}`)
                        else assert.equal(a, b, `${nameOf(at)}：${JSON.stringify(raw)}`)
                    }
                }
                assert.equal(n, seen, `有輸出之葉 ${n}（應為 ${seen}）`)
            })
        }

        it('筆記之 published 未載於 frontmatter 者取記錄之值,同樣壓行', () => {
            const at = (v) => digestOf({ note: { ...NOTE.note, published: v }, front: {} })
            for (const [raw, flat] of BREAKS) assert.equal(at(raw), at(flat))
            assert.match(at('2025\n甲'), /｜發布：2025 甲$/m)
        })

        it('同義提議之概念名單:每名一列', () => {
            const listOf = (v) => D.buildSynonymProposePrompt(['甲概念', v])
            for (const [raw, flat] of BREAKS) assert.equal(listOf(raw), listOf(flat))
        })
    })

    describe('③md 之結構:每一個文字葉以區塊語法起首者,區塊序列與一般值相同', () => {
        const D = createExtractDomain({})
        const input = { s: richCoreState((s) => Object.assign(s, { related: ['相關一', '相關二'] })), notes: new Map([['n1', { title: '筆記一', sourceName: '來源一' }]]) }
        const partsOf = (x) => D.renderState(x.s, { notesById: x.notes })
        const blocksOf = (x) => partsOf(x).body.split('\n').map(blockKindsOf)
        const targets = leavesOf(input).filter((at) => !PROGRAM_KEYS.has(keyOf(at)) && !at.includes('consumed') && !ID_LISTS.test(nameOf(at).replace(/^s\./, '')))

        for (const v of BLOCK_STARTS) {
            it(`以「${v}」起首`, () => {
                for (const at of targets) assert.deepEqual(blocksOf(withLeaf(input, at, v)), blocksOf(withLeaf(input, at, '甲')), nameOf(at))
            })
        }

        it('狀態內之原值不改寫:跳脫只在渲染;相關概念之 frontmatter 為原字樣(不加反斜線)', () => {
            const x = withLeaf(input, ['s', 'related', '0'], '# 甲')
            const keep = structuredClone(x.s)
            const { front, body } = partsOf(x)
            assert.deepEqual(x.s, keep)
            assert.deepEqual(front.related_concepts, ['# 甲', '相關二'])
            assert.match(body, /\n## 相關概念\n\n- \\# 甲\n- 相關二\n/)
        })

        it('frontmatter 之每一個外來值先壓行;經寫檔、讀檔後逐鍵相同、正文不變(值內之 --- 不截斷 frontmatter)', () => {
            for (const raw of ['甲\n---\n乙', '甲\n- 乙: 丙', '甲\r\n# 乙', '甲: "乙"\t丙']) {
                const x = structuredClone(input)
                x.s.concept = raw
                x.s.related = [raw, '相關二']
                const { front, body } = partsOf(x)
                assert.deepEqual(front, { title: `核心知識：${lineOf(raw)}`, related_concepts: [lineOf(raw), '相關二'] })
                const file = `${TMP}/front.md`
                writeMd(file, front, body)
                const back = readMd(file)
                assert.deepEqual([back.front.title, back.front.related_concepts, back.body.trim()], [front.title, front.related_concepts, body.trim()])
            }
        })
    })

    describe('⑤接線:直接呼叫各步驟而概念名含換行者,交給 logger 之每一則皆為一列', () => {
        const NAME = '甲\n## 乙'
        const FLAT = '甲 ## 乙'
        const AT = '2026-10-01T00:00:00+08:00'
        const D = createExtractDomain({})
        const PANEL = { first: { use: 'a' }, second: { use: 'b' } }
        const NOTES = new Map([['n1', { id: 'n1', title: '筆記一' }]])
        const BATCH = [{ code: 'N1', id: 'n1', digest: '### N1 筆記一\n【核心知識】甲之內容' }]
        const ADD = { op: 'add', ref: 'r', kind: 'rule', text: '甲之主張', basis: '實證', sources: ['N1'], ...ANN }
        const dirsOf = (name) => {
            const dirs = { core: `${TMP}/${name}/core`, state: `${TMP}/${name}/state` }
            for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true })
            return dirs
        }
        /** 各專步共用之輸入:出處之內容讀不到(不送審而記一則) */
        const unread = (log, ids) => ({ state: richCoreState(), concept: NAME, ids, domain: D, seats: PANEL, ai: seatAi({}), notesById: NOTES, contentOf: () => null, at: AT, log })

        const STEPS = {
            'aiCallLogOf(逐棒日誌)': (log) => aiCallLogOf(`提煉事件[${NAME}]`, log, () => {})({ stage: 'draft1', ok: true, providerId: 'p1', ms: 1, tried: [] }),
            'consumeRegenIntents(重練意圖)': (log) => {
                const dirs = dirsOf('regen')
                writeRegenIntents(dirs, { cores: { k1: { key: '甲', scope: 'concept', concept: NAME, by: '某', at: AT, done: false } } })
                consumeRegenIntents({ dirs, ledger: { remove: () => false, save: () => {} }, stamp: '20261001000000' }, log)
            },
            'redoDirtyProjections(投影補做)': async (log) => {
                const dirs = dirsOf('redo')
                const aux = coreAuxDirs(dirs)
                fs.mkdirSync(aux.dirty, { recursive: true })
                fs.writeFileSync(path.join(aux.dirty, 'k1'), 'x', 'utf8')
                // 沒有渲染所需之環境:補做失敗,記一則告警
                await redoDirtyProjections({ aux, dirs, cores: [], store: { load: () => ({ status: 'ok', state: { concept: NAME } }) } }, D, log, { repaired: 0, maintainFailed: 0 })
            },
            'maintainCores(維護)': (log) => {
                const dirs = dirsOf('maintain')
                const store = {
                    load: () => {
                        throw new Error('讀不到')
                    }
                }
                return maintainCores({ contentCache: { enabled: false, save: () => {} }, noTopCache: { save: () => {} }, dirs, aux: coreAuxDirs(dirs), stamp: '20261001000000', at: AT, relEdges: [], notesById: new Map(), cores: [{ id: 'k1', concept: NAME, status: 'active' }], store }, D, log, { maintainFailed: 0 }, { recheck: { guard: 9 } })
            },
            'registerHolds(待判登錄)': (log) => registerHolds({ stores: { holds: memStore([]) }, at: AT, notesById: NOTES, noteKeyOf: () => '' }, { log }, { coreId: 'k1', concept: NAME, ap: { es9: ['n1'] }, msg: { stats: {} } }, { rev: 1, undo: [] }),
            'compensateHolds(登錄之撤銷)': (log) => compensateHolds({ stores: { holds: { replace: () => Promise.reject(new Error('寫不進')) } }, at: AT }, { log }, NAME, [{ id: 'h1', before: {} }]),
            // 兩名皆已非主核心之待判:結案並記一則(不呼叫 AI)
            'runSynonymStep(同義核心核對)': async (log) => {
                const holds = memStore([])
                await putHold(holds, { object: ES11.object, oid: '甲|乙', std: ES11.std, reason: '同義', next: 'n', owner: 'user', ctx: { a: NAME, b: '丙' } }, AT)
                await runSynonymStep({ env: { cores: [], notesById: NOTES, dirs: dirsOf('synonym'), at: AT, stores: { holds, checks: memStore([]) } }, domain: D, seats: PANEL, ai: seatAi({}), perRun: 1, log })
            },
            'runDisputePass(爭議覆核)': (log) => runDisputePass(unread(log, ['D1'])),
            'runOrphanPass(失撐主張找支持)': (log) => runOrphanPass(unread(log, ['C2'])),
            'runSupportStockPass(出處支持存量覆核)': (log) => runSupportStockPass(unread(log, ['C1'])),
            'runSupportGate(出處支持覆核)': (log) => runSupportGate({ ...unread(log), ops: [ADD], batch: BATCH, seats: { check: PANEL }, titleOf: (id) => id, gate: (ops) => ({ ops, rejected: [] }), call: async () => ({ ok: false }) }),
            'runPending(待審裁決)': (log) => {
                const state = seedCore({ coreId: 'k', concept: '甲', batch: BATCH, at: AT, ops: [ADD] })
                state.pendingReview = [{ op: { op: 'retract', id: 'C99', reason: '離題' }, sources: ['n1'], reason: '終審失敗', at: AT }]
                return runPending({ ...unread(log), state, batch: BATCH, seats: SEATS })
            },
            'runPass(3+3)': (log) => {
                // 整合席所稱之來源不在候選之內:拒收而記一則
                const draft = { ops: [ADD], skipped: [] }
                return runPass({ ...unread(log), state: seedCore({ coreId: 'k', concept: '甲', batch: BATCH, at: AT, ops: [] }), batch: BATCH, seats: SEATS, ai: seatAi({ d1: draft, d2: draft, int: { ops: [{ ...ADD, via: ['z9_9'] }], skipped: [] }, aud: { issues: [] }, acc: keepAll }) })
            },
        }
        for (const [name, run] of Object.entries(STEPS)) {
            it(name, async () => {
                const lines = []
                const put = (m) => {
                    lines.push(m)
                }
                // 核心之各專步與 3+3 之 log 為函數,其餘為物件
                await run(/^run(?!Synonym)/.test(name) ? put : { info: put, warn: put, error: put })
                assert.ok(lines.some((l) => l.includes(FLAT)), JSON.stringify(lines))
                assert.deepEqual(lines.filter((l) => /[\r\n]/.test(l)), [])
            })
        }

        it('normalizeConflictDecl:宣告之理由壓成單行、補正半個字元後按字元截斷(非對立者隨待判入庫)', async () => {
            for (const [raw, line] of BREAKS) assert.deepEqual(normalizeConflictDecl([{ edge: 'r1', disposition: '非對立', reason: raw }]), [{ edge: 'R1', disposition: '非對立', reason: line }])
            await assertCutAtChar('宣告之理由', (v) => normalizeConflictDecl([{ edge: 'R1', disposition: '非對立', reason: v }])[0].reason, 300)
            assert.ok(normalizeConflictDecl([{ edge: 'R1', disposition: '非對立', reason: '甲\ud83d' }])[0].reason.isWellFormed())
        })

        it('筆記節錄與內容鍵取自同一份欄位:節錄相同者鍵亦相同、節錄不同者鍵亦不同;一般值之鍵不因壓行而變', () => {
            const { noteDigest } = createExtractDomain({ vocab: { kbLabel: '甲庫' } })
            const md = { front: { published: '2026-10-01' }, body: '## 摘要\n\n甲文\n' }
            const of = (note, m = md) => noteDigest({ title: '題', sourceName: '源', samplePeriod: '2026 上半年', caveats: ['樣本少'], ...note }, m)
            const base = of({})
            for (const same of [{ samplePeriod: '2026 上半年 ' }, { samplePeriod: ' 2026\n上半年' }, { caveats: ['樣本少', ''] }, { caveats: [' 樣本少\n'] }, { caveats: ['樣本少', null] }]) {
                const got = of(same)
                assert.deepEqual([got.text, got.contentKey], [base.text, base.contentKey], JSON.stringify(same))
            }
            for (const other of [{ samplePeriod: '2026 下半年' }, { caveats: ['樣本少', '單一來源'] }, { caveats: [] }, { samplePeriod: '' }]) {
                const got = of(other)
                assert.ok(got.text !== base.text && got.contentKey !== base.contentKey, JSON.stringify(other))
            }
        })

        it('verdictFieldsOf:一席之理由壓成單行並補正半個字元(隨檢核紀錄與待判入庫)', () => {
            assert.deepEqual(verdictFieldsOf({ verdict: ' Same ', reason: '甲\n乙\ud83d' }), { verdict: 'same', reason: '甲 乙\u{FFFD}' })
        })

        it('核心與分身轉址頁之 frontmatter、狀態摘要之條目類別:讀入之值含換行者壓成單行', async () => {
            const env = { notesById: NOTES }
            assert.equal(renderOf({ ...richCoreState(), concept: NAME }, D, env, 'k').front.concept, FLAT)
            const kindOf = (kind) => stateDigest(richCoreState((s) => Object.assign(s.claims[0], { kind })), { full: true })
            assert.equal(kindOf(NAME), kindOf(FLAT))
            const dirs = dirsOf('twin')
            const file = `${dirs.core}/t1.md`
            writeMd(file, { type: 'core', concept: '甲' }, '合併前之原文')
            // 連續之換行:寫檔者逐一換成空白,先壓成單行者才只留一格
            const twin = { id: 't1', concept: '甲\n\n## 乙', scope: 'concept', status: 'merged', mergedInto: 'k1', file }
            const log = { info: () => {}, warn: () => {}, error: () => {} }
            await settleTwins({ id: 'k1', concept: '甲', scope: 'concept' }, { aux: coreAuxDirs(dirs), stamp: '20261001', at: AT, cores: [twin], store: coreStoreOf(dirs), stores: { cores: memStore([twin]) }, log }, D)
            const { front } = readMd(file)
            assert.deepEqual([front.type, front.concept, front.mergedInto], ['redirect', FLAT, 'k1'])
            // 自訂轉址版型沒有回傳者:本文為空,不印出字面值
            writeMd(file, { type: 'core', concept: '甲' }, '合併前之原文')
            await settleTwins({ id: 'k1', concept: '甲', scope: 'concept' }, { aux: coreAuxDirs(dirs), stamp: '20261002', at: AT, cores: [twin], store: coreStoreOf(dirs), stores: { cores: memStore([twin]) }, log }, { ...D, renderTwinRedirect: () => undefined })
            assert.deepEqual([readMd(file).front.type, readMd(file).body.trim()], ['redirect', ''])
        })

        it('applyCoreStockFix:修不了之說明含半個字元者,登錄待判之前補正(集合不收)', async () => {
            const holds = memStore([])
            const dirs = dirsOf('stock')
            coreStoreOf(dirs).save('k1', richCoreState((s) => Object.assign(s.claims[0], { text: '软件' })))
            const r = await applyCoreStockFix({ stores: { holds, cores: memStore([]) }, dirs }, { unfixable: [{ id: 'k1#C1', std: 'ES3', detail: '轉不了\ud83d' }] }, { at: AT })
            assert.deepEqual([r.held.length, r.errors], [1, []])
            assert.equal((await holds.get(r.held[0].key)).reason, '存量修不了（ES3）：〔C1〕轉不了\u{FFFD}')
        })
    })

    describe('④站點全集', () => {
        /** 逐一核過之筆數(規則帳本 EXT-42 同數):增減站點者核過後連同帳本改數 */
        const COUNTS = {
            log: [logSites, { all: 159, own: 101, given: 58 }],
            cut: [cutSites, { all: 138, array: 101, code: 32, compare: 3, point: 2 }],
            interp: [interpSites, { all: 563, program: 395, line: 158, key: 3, json: 2, block: 5 }],
            item: [itemSites, { all: 23, label: 22, escape: 1 }],
            front: [frontSites, { all: 16, line: 4, given: 3, program: 9 }],
            write: [writeSites, { all: 23, own: 4, given: 18, fixed: 1 }],
        }
        for (const [name, [run, counts]] of Object.entries(COUNTS)) {
            it(`${name}:須處理者 0;各類筆數與帳本相同`, () => {
                const rows = run()
                assert.deepEqual(rows.filter((x) => x.how === 'bare').map((x) => `${x.file}:${x.line} ${x.what}`), [])
                assert.deepEqual(countsOf(rows), counts)
                const book = fs.readFileSync(`${PKG_ROOT}/sgud/rule/rulebook_text.md`, 'utf8')
                assert.ok(book.includes(`textSites.mjs ${name}\` → ${counts.all}`), `規則帳本所載之 ${name} 站點數須為 ${counts.all}`)
            })
        }

        it('判準自檢:未包裝之日誌、對文字欄位之截字、未壓行之插值、值在起首而未跳脫之清單項目、未壓行之 frontmatter、未包住之集合寫入各被列為須處理;合規者不誤報', () => {
            const howOf = (run, code, file = 'x/y.mjs') => run([{ file, code }]).map((x) => x.how)
            assert.deepEqual(howOf(logSites, 'log.warn(`甲${x}`); o.log?.info(m); onLog(m); log(m); catalog(m)'), ['bare', 'bare', 'bare', 'bare'])
            assert.deepEqual(howOf(logSites, 'const log = lineLogOf(o.log); log.warn(m)'), ['own'])
            // 同一檔混用:包裝過之變數與未包裝者並存,只有前者算合規
            const mixed = {
                'const log = lineLogOf(o.log); log.warn(m); o.log.warn(m)': ['own', 'bare'],
                'function f(o) { const log = lineLogOf(o.log); log.warn(1) } function g(log) { log.warn(2) }': ['own', 'bare'],
                'function f(log) { log.warn(1); log = lineLogOf(log); log.warn(2); return () => log.error(3) }': ['bare', 'own', 'own'],
                'function f(ctx) { ctx = { ...ctx, log: lineLogOf(ctx.log) }; ctx.log.warn(1) } function g(ctx) { ctx = { log: lineLogOf(ctx.log), ...ctx }; ctx.log.warn(2) }': ['own', 'bare'],
                'const log = lineLogOf(a); const f = (o) => { const { log } = o; log.warn(1) }; log.warn(2)': ['bare', 'own'],
                'const log = o.log || lineLogOf(b); log.warn(1); const c = { log: lineLogOf(a) }; const { log: d } = c; d.warn(1); c.log.warn(2)': ['bare', 'own'],
            }
            for (const [code, how] of Object.entries(mixed)) assert.deepEqual(howOf(logSites, code), how, code)
            const cuts = 'x.text.slice(0, 80); String(v.reason).slice(0, 9); str(x.why).substring(0, 3); a.name.substr(1); (x.why || []).slice(0, 2); rows.slice(0, 3); sha1(x.text).slice(0, 8)'
            assert.deepEqual(howOf(cutSites, cuts), ['bare', 'bare', 'bare', 'bare', 'array', 'array', 'code'])
            const file = INTERP_FILES[0]
            const bad = ['c.text', 'c.why || 1', 'a ? n?.title : 2', '(x.pros || []).join(1)', 'String(d.note).trim()', 'xs.map((x) => x.reason).join(1)', 'x.a && x.period']
            for (const e of bad) assert.deepEqual(howOf(interpSites, `const s = \`\${${e}}\``, file), ['bare'], e)
            const good = { 'lineOf(c.text)': 'line', 'c.text ? 1 : 2': 'program', 'c.pros.map(lineOf).join(1)': 'line', 'JSON.stringify(c.text)': 'json', 'c.id': 'program', 'L.text': 'program' }
            for (const [e, how] of Object.entries(good)) assert.deepEqual(howOf(interpSites, `const s = \`\${${e}}\``, file), [how], e)
            const items = 'function renderState() { const f = (c) => `- ${lineOf(c)}`; return [`- 〔${c.id}〕`, `  - ${mdBlockTextOf(c)}`, \'- 共\', `甲`] } const prompt = () => `- ${x}`'
            assert.deepEqual(howOf(itemSites, items, file), ['bare', 'label', 'escape', 'label'])
            const fronts = 'const r = { front: { title: s.concept, a: lineOf(s.concept), id: s.id, b: s.related.slice(0, 8) } }; writeMd(f, { concept: tw.concept }, b); writeMd(f, rendered.front, b); writeMd(f, x, b)'
            assert.deepEqual(howOf(frontSites, fronts, file), ['bare', 'line', 'program', 'bare', 'bare', 'given', 'bare'])
            assert.deepEqual(howOf(writeSites, 'await stores.cores.replace(r); await putHold(h, r); s.replace(1, 2); holds.patch(1, 2)'), ['bare', 'bare', 'bare'])
            assert.deepEqual(howOf(writeSites, 'const s = intakeStoresOf(o); await s.cores.replace(r)'), ['own'])
            assert.deepEqual(howOf(writeSites, 'const s = intakeStoresOf(d.stores); const { holds } = s; putHold(holds, r); putHold(d.stores.holds, r); s.cores.replace(r); d.stores.cores.replace(r)'), ['own', 'bare', 'own', 'bare'])
        })
    })
})
