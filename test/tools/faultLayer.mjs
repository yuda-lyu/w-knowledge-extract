// faultLayer.mjs — 故障注入之底層(測試共用層;不帶 .test. 中綴):把一段執行內之每一次磁碟操作與集合操作依序編號,令第 k 次故障
//
// 【兩種故障】throw:第 k 次操作拋錯(不執行),其後照常——暫時性之讀寫失敗;abort:自第 k 次起全部不執行——行程中止。
//   中止後程式碼仍會走完其 catch 與收尾,但任何操作皆不落地,磁碟與集合停在第 k−1 次之後,與行程當場結束者相同。
// 【編號之範圍】fs 之 *Sync 函數中,對象在受測根目錄之下者(以路徑或以本層開啟之檔案代號認);fs 內部之巢狀呼叫不另計。
//   existsSync 不拋錯(介面如此),不列為故障點;其中止與下一次操作之中止為同一磁碟狀態。
// 【不受影響】根目錄以外之檔案(載入模組、詞彙)與未武裝時之全部操作照常執行。

import fs from 'node:fs'
import path from 'node:path'
import { syncBuiltinESMExports } from 'node:module'

/** 故障種類 */
export const FAULT_KINDS = Object.freeze({ throw: '拋錯', abort: '行程中止' })

/** 集合之操作(memStore 之介面) */
const STORE_OPS = ['select', 'get', 'insertNew', 'patch', 'replace', 'del', 'count']

/** 只讀之操作(標籤之起首):其餘一律視為會改磁碟或集合 */
const READ_ONLY = /^(?:fs\.(?:readFile|stat|lstat|readdir|access|realpath|read|fstat) |\w+\.(?:select|get|count)(?: |$))/

/**
 * 一次操作是否只讀(行程中止於其後一次者,磁碟與集合同中止於本次者)
 *
 * @param {String} label 輸入操作之標籤
 * @returns {Boolean} 回傳是否只讀
 */
export const isReadOnly = (label) => READ_ONLY.test(label)

/**
 * 建立故障層:install 後 fs 之 *Sync 函數經本層;arm(k, kind) 起計,disarm 停止並回報
 *
 * @param {String} root 輸入受測根目錄(絕對路徑)
 * @returns {Object} 回傳 { install, uninstall, arm, disarm, storesOf, touched(Set;install 後動過之路徑,相對於根;由使用者清空) }
 */
export function createFaultLayer(root) {
    const base = path.resolve(root).toLowerCase()
    const st = { on: false, n: 0, at: 0, kind: '', dead: false, hit: '', depth: 0, labels: [] }
    const fds = new Map()
    const real = {}
    const touched = new Set()

    /** 路徑相對於根(不在其下者 null);檔案代號取開啟時之路徑 */
    const relOf = (x) => {
        if (typeof x === 'number') return fds.get(x) ?? null
        const s = typeof x === 'string' ? x : (x instanceof URL || Buffer.isBuffer(x) ? String(x) : '')
        if (!s) return null
        const p = path.resolve(s)
        if (!p.toLowerCase().startsWith(base)) return null
        return p.slice(base.length + 1).replace(/\\/g, '/') || '.'
    }
    const failOf = (label) => Object.assign(new Error(`EIO: 注入之故障（${label}）`), { code: 'EIO' })
    /** 一次操作:編號,屆第 k 次即故障 */
    const step = (label) => {
        if (st.dead) throw failOf('已中止')
        st.n++
        st.labels.push(label)
        if (st.n !== st.at) return
        st.hit = label
        if (st.kind === 'abort') st.dead = true
        throw failOf(label)
    }

    const wrap = (name) => {
        const fn = real[name]
        // 動過之路徑在第幾個引數:改名與複製另含目的
        const paths = isReadOnly(`fs.${name.slice(0, -4)} `) ? 0 : (/^(?:rename|copyFile|cp|link|symlink)Sync$/.test(name) ? 2 : 1)
        const out = function(...args) {
            for (const x of args.slice(0, paths)) if (relOf(x) !== null) touched.add(relOf(x))
            const rel = st.on && st.depth === 0 ? relOf(args[0]) : null
            if (rel === null) return fn.apply(fs, args)
            if (name === 'closeSync') {
                // 代號必須真的關閉(否則檔案一直被占用);關閉不改磁碟內容
                fds.delete(args[0])
                fn.apply(fs, args)
                if (st.dead) throw failOf('已中止')
                return undefined
            }
            step(`fs.${name.slice(0, -4)} ${rel}`)
            st.depth++
            try {
                const r = fn.apply(fs, args)
                if (name === 'openSync') fds.set(r, rel)
                return r
            }
            finally {
                st.depth--
            }
        }
        return Object.assign(out, fn)
    }

    return {
        touched,
        install: () => {
            for (const name of Object.keys(fs)) {
                if (!/Sync$/.test(name) || name === 'existsSync' || typeof fs[name] !== 'function') continue
                real[name] = fs[name]
                fs[name] = wrap(name)
            }
            syncBuiltinESMExports()
        },
        uninstall: () => {
            Object.assign(fs, real)
            syncBuiltinESMExports()
        },
        /** 起計;k 為 0 者只編號、不故障 */
        arm: (k = 0, kind = 'throw') => Object.assign(st, { on: true, n: 0, at: k, kind, dead: false, hit: '', labels: [] }),
        /** 停止;回傳 { count, hit, labels } */
        disarm: () => {
            st.on = false
            st.dead = false
            return { count: st.n, hit: st.hit, labels: st.labels }
        },
        /**
         * 集合物件:內容為 { [集合]: Map(id → JSON 字串) }(讀寫皆為複本,同真集合),各操作經本層編號
         *
         * @param {Object} data 輸入內容(就地改寫)
         * @returns {Object} 回傳集合物件
         */
        storesOf: (data) => Object.fromEntries(Object.keys(data).map((name) => {
            const m = () => data[name]
            const rows = (find) => [...m().values()].map((t) => JSON.parse(t)).filter((r) => !find || Object.entries(find).every(([k, v]) => r[k] === v))
            const ops = {
                select: (find) => rows(find),
                get: (id) => (m().has(String(id)) ? JSON.parse(m().get(String(id))) : null),
                insertNew: (items) => {
                    const added = items.filter((x) => !m().has(x.id))
                    for (const x of added) m().set(x.id, JSON.stringify(x))
                    return { added, addCount: added.length, dupCount: items.length - added.length }
                },
                patch: (id, fields) => {
                    if (m().has(String(id))) m().set(String(id), JSON.stringify({ ...JSON.parse(m().get(String(id))), ...fields }))
                },
                replace: (rec) => {
                    m().set(rec.id, JSON.stringify(rec))
                },
                del: (id) => m().delete(String(id)),
                count: (find) => rows(find).length,
            }
            return [name, Object.fromEntries(STORE_OPS.map((op) => [op, async (...args) => {
                if (st.on) step(`${name}.${op}${typeof args[0] === 'string' ? ` ${args[0]}` : (args[0]?.id ? ` ${args[0].id}` : '')}`)
                return ops[op](...args)
            }]))]
        })),
    }
}

export default { FAULT_KINDS, isReadOnly, createFaultLayer }
