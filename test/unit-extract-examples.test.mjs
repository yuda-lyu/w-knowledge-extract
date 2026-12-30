// unit-extract-examples.test.mjs — JSDoc 之範例與現行程式相符(sgud/rule/rulebook.md EXT-49)
// 規則:
//   ①未標「need test in nodejs.」之範例可直接執行,輸出與其 `// =>` 相同
//   ②標記者(須 AI 或知識庫之集合)語法成立,且所讀之回傳欄位見於該函數之 @returns;標記之檔與則數釘住——新範例不得以標記略過實跑
// 工具為 test/tools/jsdocExamples.mjs(可單獨執行)。
// 執行:自套件根 node <mocha> test/unit-extract-examples.test.mjs(暫存 test/_tmp/jsdoc-examples-<pid>,測完即刪;不連網、不起行程)

import assert from 'node:assert/strict'
import { checkExamples, examplesIn, needProblemsOf, runExample, sameOutput } from './tools/jsdocExamples.mjs'

// 標記者之檔與則數(須 AI 或集合;增減須逐則核過再改此表)
const NEED_COUNTS = Object.freeze({
    'WKnowledgeExtract.mjs': 1,
    'bench/extractBench.mjs': 2,
    'createKnowledgeExtract.mjs': 1,
    'ops/coreVersionsByProvenance.mjs': 1,
    'ops/opTarget.mjs': 1,
    'ops/recheckOps.mjs': 1,
    'ops/regenCore.mjs': 2,
    'ops/reviveClaims.mjs': 1,
    'ops/rollbackCore.mjs': 1,
    'stages/extractMaintain.mjs': 2,
    'stages/extractSteps.mjs': 1,
    'stages/synonymStep.mjs': 1,
    'standards/audit.mjs': 1,
    'standards/disputeCheck.mjs': 1,
    'standards/holdSettle.mjs': 5,
    'standards/orphanCheck.mjs': 1,
    'standards/stockFix.mjs': 5,
    'standards/supportCheck.mjs': 1,
    'standards/supportRevise.mjs': 1,
    'standards/synonymCheck.mjs': 1,
    'stores/coreProjection.mjs': 5,
    'stores/extractHolds.mjs': 1,
    'stores/noteFacts.mjs': 1,
    'workflow/aiCall.mjs': 3,
    'workflow/disputePass.mjs': 1,
    'workflow/orphanPass.mjs': 1,
    'workflow/pending.mjs': 1,
    'workflow/runPass.mjs': 1,
    'workflow/supportGate.mjs': 1,
    'workflow/supportStockPass.mjs': 1,
})

const doc = (...rows) => ['/**', ' * @returns {Object} 回傳 { ok, list }', ' * @example', ...rows.map((x) => ` * ${x}`), ' */', 'export function f() {}'].join('\n')

describe('JSDoc 範例：與現行程式相符', function () {
    this.timeout(60000)
    let r = null

    before(async () => {
        r = await checkExamples()
    })

    it('① 可實跑者之輸出與所載相同，② 標記者之寫法成立', () => {
        assert.deepEqual(r.bad.map((x) => `${x.file}:${x.line} ${x.error || `得 ${x.got.join('⏎')} 應 ${x.want.join('⏎')}`}`), [])
        assert.ok(r.ran > 300, `實跑 ${r.ran} 則（應逾 300：取不到範例時亦會是「沒有不符」）`)
    })

    it('② 標記者之檔與則數', () => {
        const counts = {}
        for (const x of r.need) counts[x.file] = (counts[x.file] || 0) + 1
        assert.deepEqual(counts, NEED_COUNTS)
    })

    it('自測：取出範例之程式、應然與 @returns', () => {
        const [a] = examplesIn(doc('console.log(1)', '// => {', '//   a: 1', '// }', 'console.log(2)', '// => 2'))
        assert.deepEqual([a.line, a.need, a.want], [4, false, ['{', '  a: 1', '}', '2']])
        assert.match(a.returns, /回傳 \{ ok, list \}/)
        assert.equal(examplesIn(doc('need test in nodejs.', '', 'f()'))[0].need, true)
    })

    it('自測：輸出不同、拋錯與缺一列皆驗得出；空白之差不計', async () => {
        const same = async (...rows) => {
            const [ex] = examplesIn(doc(...rows))
            return sameOutput(ex, await runExample(ex, {}))
        }
        assert.equal(await same('console.log([1, 2])', '// => [ 1, 2 ]'), true)
        assert.equal(await same('console.log([1, 2])', '// => [ 1,', '//   2 ]'), true)
        assert.equal(await same('console.log([1, 2])', '// => [ 1, 3 ]'), false)
        assert.equal(await same('console.log(1)', 'console.log(2)', '// => 1'), false)
        assert.equal(await same('console.log(noSuchName)', '// => 1'), false)
    })

    it('自測：標記者之語法不成立、讀了 @returns 沒有之欄位皆驗得出', () => {
        const returnsOf = (fn) => (fn === 'f' ? '回傳 { ok, list }' : '')
        const problems = (...rows) => needProblemsOf({ code: rows.join('\n') }, returnsOf)
        assert.deepEqual(problems('const r = await f(o)', 'console.log(r.ok, r.list.length)'), [])
        assert.deepEqual(problems('const r = await f(o)', 'console.log(r.done)'), ['f 之 @returns 沒有 done'])
        assert.deepEqual(problems('const { list, items } = f(o)'), ['f 之 @returns 沒有 items'])
        assert.match(problems('const r = await f({ …, a })')[0], /^語法不成立：/)
    })
})
