// jsdocExamples.mjs — JSDoc @example 之取出、實跑與寫法核對(守門測試 unit-extract-examples 取此;亦可單獨執行)
//
// 用法(於套件根):node test/tools/jsdocExamples.mjs [--need]
//   未給旗標:實跑全部可實跑之範例並核對其餘者之寫法,逐則印出不符者與筆數;--need 只列標「need test in nodejs.」者(檔、行、範例)
// 【兩類範例】註記 need test in nodejs. 者須 AI 或知識庫之集合,不實跑,只核對寫法(needProblemsOf);其餘皆可直接執行,其輸出須與範例內之 `// =>` 相同。
// 【執行環境】範例內可用之名:入口之全部匯出、該檔自己之匯出(內部共用件不在入口)、抓取套件之共用件(core/capturePackage)、node 之 path,以及
//   dirs(每輪依賴之目錄;每則一個空的暫存夾)與 log(靜音日誌)。每則之前後各還原概念折疊(行程單例;createExtractRuntime 之範例會改到它)。
// 【應然之寫法】`// => 值` 起一段,其後緊接之 `// ` 列為同一段之續行;各段依序相接即全部輸出。比對不計空白之差(一列過長者可折行)。

import fs from 'node:fs'
import path from 'node:path'
import util from 'node:util'
import { pathToFileURL } from 'node:url'
import { sourceFilesOf } from './captureForTest.mjs'
import { PKG_ROOT, removeRoots, resetConceptFold, silentLog, tmpRoot } from './extractTestKit.mjs'

const SRC = path.join(PKG_ROOT, 'src')
const NEED = /^need test in nodejs\.$/
const AsyncFunction = (async () => {}).constructor
let root = ''

const srcOf = (file) => import(pathToFileURL(path.join(SRC, file)).href)
const flat = (rows) => rows.join('\n').replace(/\s+/g, ' ').trim()

/**
 * 一段原始碼內之全部範例
 *
 * @param {String} code 輸入原始碼
 * @returns {Array} 回傳 [{ line(範例首列之行號), need:Boolean(標 need test in nodejs.), code(範例之程式,不含註記列), want:Array(應然之輸出列),
 *   returns(同一區塊 @returns 之全文;無則 '') }]
 */
export function examplesIn(code) {
    const rows = code.split(/\r?\n/)
    const out = []
    const textOf = (i) => rows[i].replace(/^\s*\* ?/, '')
    const until = (i) => {
        const body = []
        for (let j = i; j < rows.length && !/^\s*\*\/|^\s*\* @\w/.test(rows[j]); j++) body.push(textOf(j))
        return body
    }
    rows.forEach((row, i) => {
        if (!/^\s*\* @example\s*$/.test(row)) return
        const body = until(i + 1)
        const want = []
        let on = false
        for (const x of body) {
            const head = /^\s*\/\/ => ?(.*)$/.exec(x)
            const more = /^\s*\/\/ ?(.*)$/.exec(x)
            if (head) want.push(head[1])
            else if (on && more) want.push(more[1])
            on = !!head || (on && !!more)
        }
        let top = i
        while (top > 0 && !/^\s*\/\*\*/.test(rows[top])) top--
        const at = rows.findIndex((x, j) => j >= top && j < i && /^\s*\* @returns\b/.test(x))
        out.push({
            line: i + 2,
            need: body.some((x) => NEED.test(x.trim())),
            code: body.filter((x) => !NEED.test(x.trim())).join('\n'),
            want,
            returns: at < 0 ? '' : [textOf(at), ...until(at + 1)].join(' '),
        })
    })
    return out
}

/**
 * 某檔之範例內可用之名(見檔頭【執行環境】);dirs 在同一暫存根,每次呼叫即清空重建;用畢以 clearExampleRoot 刪除
 *
 * @param {String} file 輸入相對 src/ 之檔
 * @returns {Promise<Object>} 回傳 { 名: 值 }
 */
export async function scopeOf(file) {
    const capture = await srcOf('core/capturePackage.mjs')
    const entry = await srcOf('WKnowledgeExtract.mjs')
    const own = await srcOf(file)
    root = tmpRoot('jsdoc-examples')
    const dirs = entry.resolveExtractDirs(root)
    for (const d of [dirs.state, dirs.core]) fs.mkdirSync(d, { recursive: true })
    // default 為保留字,不能作參數名
    const { default: skip, ...names } = { ...capture, ...entry, ...own }
    return { path, dirs, log: silentLog, ...names }
}

/** 刪除 scopeOf 所建之暫存根 */
export const clearExampleRoot = () => removeRoots(root ? [root] : [])

/**
 * 實跑一則範例
 *
 * @param {Object} ex 輸入 examplesIn 之一項
 * @param {Object} scope 輸入 scopeOf 之產物
 * @returns {Promise<Object>} 回傳 { got:Array(輸出列), error:String(拋錯之訊息;無則 '') }
 */
export async function runExample(ex, scope) {
    const got = []
    const log = (...args) => got.push(...util.format(...args).split('\n'))
    const names = Object.keys(scope)
    resetConceptFold()
    try {
        await new AsyncFunction('console', ...names, ex.code)({ log }, ...names.map((k) => scope[k]))
        return { got, error: '' }
    }
    catch (e) {
        return { got, error: `${e?.name}: ${e?.message}` }
    }
    finally {
        resetConceptFold()
    }
}

/** 一則範例之輸出是否與其 `// =>` 相同(不計空白之差) */
export const sameOutput = (ex, r) => !r.error && flat(r.got) === flat(ex.want)

/**
 * 不實跑者之寫法核對:語法成立;由入口或該檔之函數取得之結果,範例所讀之欄位須見於該函數之 @returns
 *
 * @param {Object} ex 輸入 examplesIn 之一項
 * @param {Function} returnsOf 輸入 (函數名) => 其 @returns 之全文(不識之名回 '')
 * @returns {Array} 回傳問題(字串);無則空陣列
 */
export function needProblemsOf(ex, returnsOf) {
    const out = []
    try {
        new AsyncFunction(ex.code.replace(/^\s*import .*$/gm, '')) // 入口之使用示範為整份模組,其 import 陳述不在函數內
    }
    catch (e) {
        out.push(`語法不成立：${e.message}`)
    }
    const has = (fn, key) => new RegExp(`(?<![\\w$])${key}(?![\\w$])`).test(returnsOf(fn))
    for (const m of ex.code.matchAll(/(?:const|let) (\w+|\{[^}]*\}) = (?:await )?(\w+)\(/g)) {
        const [, to, fn] = m
        if (!returnsOf(fn)) continue
        const keys = to.startsWith('{')
            ? to.slice(1, -1).split(',').map((x) => x.split(':')[0].trim()).filter(Boolean)
            : [...ex.code.matchAll(new RegExp(`(?<![\\w$.])${to}\\.(\\w+)`, 'g'))].map((x) => x[1]).filter((k) => !(k in Array.prototype))
        for (const k of new Set(keys)) if (!has(fn, k)) out.push(`${fn} 之 @returns 沒有 ${k}`)
    }
    return out
}

/**
 * 全部範例之核對結果
 *
 * @param {Array} [sources] 輸入 [{ file(相對 src/), code }](未給為 src/ 全部原始檔)
 * @returns {Promise<Object>} 回傳 { ran:Integer, need:Array({ file, line, code }), bad:Array({ file, line, got, want, error }) }
 */
export async function checkExamples(sources = sourceFilesOf(SRC).map((file) => ({ file, code: fs.readFileSync(path.join(SRC, file), 'utf8') }))) {
    const all = sources.map((s) => ({ ...s, list: examplesIn(s.code) }))
    // 函數名 → @returns:範例之後第一個宣告即其函數
    const returns = new Map()
    for (const { code, list } of all) {
        const rows = code.split(/\r?\n/)
        for (const ex of list) {
            const name = rows.slice(ex.line - 1).map((x) => /^export (?:async )?(?:function|const) (\w+)/.exec(x)?.[1]).find(Boolean)
            if (name) returns.set(name, ex.returns)
        }
    }
    const out = { ran: 0, need: [], bad: [] }
    try {
        for (const { file, list } of all) {
            for (const ex of list) {
                const at = { file, line: ex.line }
                if (ex.need) {
                    out.need.push({ ...at, code: ex.code })
                    const error = needProblemsOf(ex, (fn) => returns.get(fn) || '').join('；')
                    if (error) out.bad.push({ ...at, got: [], want: [], error })
                    continue
                }
                const r = await runExample(ex, await scopeOf(file))
                out.ran++
                if (!sameOutput(ex, r)) out.bad.push({ ...at, ...r, want: ex.want })
            }
        }
    }
    finally {
        clearExampleRoot()
    }
    return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const r = await checkExamples()
    if (process.argv.includes('--need')) for (const x of r.need) console.log(`${x.file}:${x.line}\n${x.code.trim()}\n`)
    else for (const x of r.bad) console.log(`${x.file}:${x.line} ${x.error}\n  得 ${JSON.stringify(x.got)}\n  應 ${JSON.stringify(x.want)}`)
    console.log(`實跑 ${r.ran} 則;標 need test in nodejs. 者 ${r.need.length} 則;不符 ${r.bad.length} 則`)
    process.exitCode = r.bad.length ? 1 : 0
}
