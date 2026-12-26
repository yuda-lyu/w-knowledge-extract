// unit-extract-faults.test.mjs — 核心寫入於任一次磁碟或集合操作故障後之接續(故障矩陣之快速版;工具與不變式見 test/tools/faultMatrix)
//
// 【範圍】提煉、機械維護、回退、還原、重練各一個情境,全部 k × 兩種故障(拋錯、行程中止)× 重跑同一指令。其餘情境與「先跑一輪管線再重跑」
//   由完整版執行:node test/tools/faultMatrix.mjs(約數分鐘;改動寫入次序、標記、意圖檔或待判之結案者須跑)

import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { tmpRoot, removeRoots } from './tools/extractTestKit.mjs'
import { createFaultLayer, FAULT_KINDS, isReadOnly } from './tools/faultLayer.mjs'
import { KEPT, QUICK, ROUTES, runFaultMatrix, SCENARIOS, tallyOf } from './tools/faultMatrix.mjs'

describe('unit-extract-faults', function() {
    this.timeout(120_000)

    describe('①注入層:編號與兩種故障', () => {
        let root = ''
        let layer = null
        before(() => {
            root = tmpRoot('extract-fault-layer')
            layer = createFaultLayer(root)
            layer.install()
        })
        after(() => {
            layer.uninstall()
            removeRoots([root])
        })
        /** 三次寫入、一次讀取;各自接住錯誤而續行(同中止後仍會走完之收尾) */
        const steps = async (stores) => {
            const errors = []
            for (const fn of [() => fs.writeFileSync(`${root}/a`, '1'), () => fs.readFileSync(`${root}/a`), () => stores.cores.replace({ id: 'c1' }), () => fs.writeFileSync(`${root}/b`, '2')]) {
                try {
                    await fn()
                }
                catch (e) {
                    errors.push(e.code)
                }
            }
            return errors
        }

        it('拋錯者只有第 k 次不執行;中止者自第 k 次起皆不執行;未武裝與根目錄以外者不受影響;動過之路徑皆記下', async () => {
            for (const [k, kind, errors, left] of [
                [0, 'throw', 0, [true, true, 1]],
                [1, 'throw', 2, [false, true, 1]],
                [3, 'throw', 1, [true, true, 0]],
                [3, 'abort', 2, [true, false, 0]],
                [1, 'abort', 4, [false, false, 0]],
            ]) {
                const data = { cores: new Map() }
                for (const f of ['a', 'b']) fs.rmSync(`${root}/${f}`, { force: true })
                layer.touched.clear()
                layer.arm(k, kind)
                const got = await steps(layer.storesOf(data))
                const outside = fs.readFileSync(path.resolve('package.json'), 'utf8').length > 0
                const { count, hit } = layer.disarm()
                assert.deepEqual([got.length, fs.existsSync(`${root}/a`), fs.existsSync(`${root}/b`), data.cores.size, outside], [errors, ...left, true], `${k} ${kind}`)
                assert.equal(Boolean(hit), k > 0)
                if (!k) assert.equal(count, 4)
                assert.deepEqual([...layer.touched].sort(), ['a', 'b'], '未執行者亦記(多還原一次無妨)')
            }
        })

        it('只讀之操作不改磁碟與集合;其餘一律視為會改', () => {
            for (const x of ['fs.readFile a', 'fs.stat a', 'fs.readdir .', 'cores.select', 'holds.get x', 'notes.count']) assert.equal(isReadOnly(x), true, x)
            for (const x of ['fs.writeFile a', 'fs.rename a', 'fs.open a', 'fs.rm a', 'fs.mkdir a', 'fs.utimes a', 'fs.copyFile a', 'cores.replace c1', 'holds.del x', 'notes.patch n', 'cores.insertNew']) assert.equal(isReadOnly(x), false, x)
        })
    })

    describe('②故障矩陣(快速版):每一次操作故障後重跑,版本皆取得到、彼此一致、不動其他核心、結果同未中斷者', () => {
        it('五種操作各取一個情境;保留之格皆屬現有之情境', () => {
            assert.deepEqual(QUICK.map((x) => SCENARIOS[x].op), ['提煉', '機械維護', '回退', '還原', '重練'])
            assert.deepEqual([...new Set(Object.values(SCENARIOS).map((x) => x.op))], ['提煉', '機械維護', '回退', '還原', '重練'])
            for (const x of KEPT) assert.ok(SCENARIOS[x.scenario] && x.why, x.scenario)
        })

        for (const name of QUICK) {
            it(name, async () => {
                const { cells, bases } = await runFaultMatrix({ name: `extract-faults-${QUICK.indexOf(name)}`, routes: ['rerun'], only: [name], skipSame: true })
                assert.deepEqual(bases.map((b) => b.problems), [[]], '未中斷者')
                const { count } = bases[0]
                assert.ok(count > 30, `操作 ${count} 次`)
                assert.deepEqual(tallyOf(cells).map((x) => [x.kind, x.route, x.total]), Object.values(FAULT_KINDS).map((kind) => [kind, ROUTES.rerun, count]), '兩種故障各取全部 k')
                assert.deepEqual(cells.filter((c) => c.verdict === 'fail').map((c) => `${FAULT_KINDS[c.kind]} 第 ${c.k} 次 ${c.label}：${c.problems.slice(0, 3).join('；')}`), [])
                // 保留之項仍會出現(不再出現者即應刪去);只限拋錯
                for (const x of KEPT.filter((y) => y.scenario === name)) assert.ok(cells.some((c) => c.verdict === 'kept' && x.at.test(c.label)), `保留之項未再出現：${x.at}`)
            })
        }
    })
})
