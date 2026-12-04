// unit-extract-time-zone.test.mjs — 接受時刻字串之入口之結果與主機時區無關(使用端第 878 項;抓取套件之判準:帶 Z 或 ±hh:mm)
//
// 以子行程於 UTC、台北、紐約(含夏令時間)跑 test/tools/timeZoneProbe.mjs 之同一組輸入;子行程回報實際偏移,斷言時區確已生效
//   (時區名打錯時 node 靜默當 UTC);各區結果逐項相同,且各入口之結果合於規格(省略偏移等拒收、帶時差者以時刻比較)。

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmpRoot, removeRoots, PKG_ROOT } from './tools/extractTestKit.mjs'

const PROBE = fileURLToPath(new URL('./tools/timeZoneProbe.mjs', import.meta.url))

/** 時區 → [一月之偏移, 七月之偏移](分;getTimezoneOffset 之正負) */
const ZONES = { 'UTC': [0, 0], 'Asia/Taipei': [-480, -480], 'America/New_York': [300, 240] }

/** 帶時差之輸入 → 各入口應有之結果(版本、處置帳之列、處置時刻、期限) */
const VALID = {
    '2026-11-08T10:00:00+08:00': { since: '1,3', until: '1', ledgerSince: 'core:r1:ES1', deadline: '2026-12-08T02:00:00.000Z' },
    '2026-11-08T02:00:00Z': { since: '1,3', until: '1', ledgerSince: 'core:r1:ES1', deadline: '2026-12-08T02:00:00.000Z' },
    '2026-11-08T02:00:00.500Z': { since: '3', until: '1', ledgerSince: '', deadline: '2026-12-08T02:00:00.500Z' },
    '2026-11-07T21:00:00-05:00': { since: '1,3', until: '1', ledgerSince: 'core:r1:ES1', deadline: '2026-12-08T02:00:00.000Z' },
}
/** 不合之輸入 → 各入口之拒收訊息開頭 */
const REFUSED = { since: 'ERR coreVersionsByProvenance 之 opt.since', until: 'ERR coreVersionsByProvenance 之 opt.until', ledgerSince: 'ERR invalid opt.since: ', applyAt: 'ERR invalid opt.at: ', deadline: 'ERR invalid nowIso: ' }

describe('unit-extract-time-zone', function() {

    this.timeout(180_000)

    let root = ''

    before(() => {
        root = tmpRoot('extract-time-zone')
    })

    after(() => {
        removeRoots([root])
    })

    it('UTC、台北、紐約之子行程以同一組輸入得同一結果,且合於規格', () => {
        const results = {}
        let seq = 0
        for (const [TZ, offsets] of Object.entries(ZONES)) {
            const r = spawnSync(process.execPath, [PROBE, `${root}/z${++seq}`], { cwd: PKG_ROOT, env: { ...process.env, TZ }, encoding: 'utf8', windowsHide: true, timeout: 120_000 })
            assert.equal(r.status, 0, r.stderr)
            const out = JSON.parse(r.stdout)
            assert.deepEqual(out.offsets, offsets, `${TZ}:時區未生效`)
            results[TZ] = { versions: out.versions, entries: out.entries }
        }
        assert.deepEqual(results['Asia/Taipei'], results.UTC)
        assert.deepEqual(results['America/New_York'], results.UTC)
        const { versions, entries } = results.UTC
        assert.equal(versions, '1,2,3', '無時刻條件時不帶時差之舊值照列')
        assert.ok(Object.keys(entries).length >= 8)
        for (const [input, got] of Object.entries(entries)) {
            if (VALID[input]) assert.deepEqual(got, { ...VALID[input], applyAt: input }, input)
            else assert.deepEqual(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, String(v).slice(0, REFUSED[k].length)])), REFUSED, input)
        }
    })
})
