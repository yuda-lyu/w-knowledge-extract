// textSites.mjs — 外來文字站點之盤點工具(以語法樹走訪 src/;指令與歸類記於 sgud/rule/rulebook_text.md,守門測試 unit-extract-textsafe 亦取此)
//
// 用法(於套件根):node test/tools/textSites.mjs <log|cut|interp|item|front|write> [--all]
//   log    全部日誌站點;how:own＝該站點所用之變數由 lineLogOf 包裝、given＝函數參數而由已包裝之呼叫端傳入(LOG_GIVEN)、bare＝須處理
//   cut    全部 .slice／.substring／.substr 站點;how:array＝陣列、code＝程式自產之字串(雜湊、時戳、編號、設定鍵)、compare＝只供比對、point＝切點為標點、bare＝須處理
//          (截外來文字一律 cutAtChar 或 intakeLineOf,不用此三者)
//   interp 提示詞與 md 之全部插值(INTERP_FILES);how:line＝已壓行、json＝JSON.stringify、block＝刻意多行(INTERP_BLOCKS)、key＝只作鍵(INTERP_KEYS)、
//          program＝程式列舉、編號、已組成之段落、bare＝須處理
//   item   核心 md 與分身轉址頁之全部清單項目(樣板、字串);how:label＝標記之後為編號、連結或固定標籤(值不在起首)、
//          escape＝值在起首而經 mdBlockTextOf、bare＝須處理
//   front  md 之 frontmatter 之全部欄位(MD_FRONTS 之物件與 writeMd 之第二參數);how:line＝已壓行、program＝程式自產、
//          given＝整份取自 renderOf(其欄位另列)、bare＝須處理
//   write  全部集合寫入站點;how:own＝該站點所用之變數由 intakeStoresOf 包住、given＝函數參數而由已包住之呼叫端傳入(WRITE_GIVEN)、
//          fixed＝只寫程式自產之值、bare＝須處理
//   預設印各類筆數與須處理者;--all 逐筆印出。有須處理者離開碼 1
// 【變數之來源】log 與 write 逐站點沿作用域回溯(originOf):同一檔內包裝過之變數與未包裝之變數並存者,後者照列為須處理
// 【限制】插值只看單一表示式:外來文字先存入區域變數再插值者不追蹤,由 unit-extract-textsafe 之逐葉替換測試涵蓋
// 走訪之根以本檔位置定,與 cwd 無關;原始檔之列舉取抓取套件之 sourceFilesOf

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as acorn from 'acorn'
import { sourceFilesOf } from './captureForTest.mjs'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src')

/** 日誌取自函數之參數、由已包裝之呼叫端傳入者(檔 → { 宣告該參數之函數:參數與其屬性 → 傳入者 }) */
export const LOG_GIVEN = Object.freeze({
    'bench/extractBench.mjs': { 'console.log': '終端輸出', 'runExtractBenchCli:inject.log': '評分之終端輸出(呼叫者自備)' },
    'core/textSafe.mjs': { 'lineLogOf:log': '包裝本身' },
    'stages/extractChain.mjs': { 'handle:ctx.log': 'stages/extractStage 之 ctx', 'logVerdicts:ctx.log': '本檔之 handle', 'notePartialStop:ctx.log': '本檔之 handle' },
    'stages/extractMaintain.mjs': { 'finishImpact:log': '本檔之 maintainCores' },
    'stages/extractSteps.mjs': { 'createSteps:o.log': 'stages/extractStage' },
    'standards/stockFix.mjs': { 'stockLedgerWriter().log': '處置紀錄之寫入器(逐列 JSON;不是日誌)' },
    'standards/synonymCheck.mjs': { 'synonymCandidatesOf:o.log': 'stages/synonymStep(檢定者不給)' },
    'stores/contentCache.mjs': { 'saveNoTopCache:log': 'stages/extractStage、stages/extractMaintain、stores/coreProjection 之 coreWriterOf' },
    'stores/coreProjection.mjs': { 'writeProjections:o.env.log': 'stages/extractStage 之 env、ops/rollbackCore、本檔之 coreWriterOf', 'settleTwins:env.log': '同 writeProjections', 'persistMechanical:env.log': '同 writeProjections' },
    'stores/extractFiles.mjs': { 'readLedgerJson:o.log': 'stages/extractStage、stages/extractMaintain、ops/regenCore' },
})

/** 集合取自函數之參數、由已包住之呼叫端傳入者(鍵同上;值之屬性含集合名) */
export const WRITE_GIVEN = Object.freeze({
    'stages/extractChain.mjs': { 'handle:msg.data._env.stores.cores': 'stages/extractStage 之 env' },
    'stages/synonymStep.mjs': { 'runSynonymStep:o.env.stores.holds': 'stages/extractStage 之 env', 'runSynonymStep:o.env.stores.checks': 'stages/extractStage 之 env' },
    'standards/holdSettle.mjs': {
        'registerHolds:env.stores.holds': 'stages/extractStage 之 env',
        'closeHolds:env.stores.holds': 'stages/extractStage 之 env',
        'closeHolds:env.stores.checks': 'stages/extractStage 之 env',
        'compensateHolds:env.stores.holds': 'stages/extractStage 之 env',
        'sweepStaleHolds:env.stores.holds': 'stages/extractStage 之 env',
    },
    'stores/coreProjection.mjs': {
        'writeProjections:o.env.stores.cores': 'stages/extractStage 之 env、ops/rollbackCore、本檔之 coreWriterOf',
        'settleTwins:env.stores.cores': '同 writeProjections',
        'persistMechanical:env.stores.cores': '同 writeProjections',
    },
})

/** 只寫程式自產之值之寫入(檔 → 所寫) */
const WRITE_FIXED = Object.freeze({ 'stores/noteFacts.mjs': '筆記之提煉時刻' })

/** 截字之對象為字串者(檔:對象 → [類別, 理由]);sha1(…) 與只留數字之時戳自動歸 code,其餘為陣列 */
const STRING_CUTS = Object.freeze({
    'bench/extractBench.mjs:a': ['code', '命令列引數'],
    'core/rejectKinds.mjs:key': ['code', '拒收類型別碼之鍵'],
    'domain/extractDomain.mjs:t': ['compare', '語氣詞前之字'],
    'guards/similarity.mjs:t': ['compare', '二元組'],
    'stages/extractChain.mjs:String(c)': ['code', '條目編號'],
    'standards/esCases.mjs:String(x.id)': ['code', '條目編號'],
    'standards/opStandards.mjs:id': ['code', '條目編號'],
    'standards/opStandards.mjs:cid': ['code', '條目編號'],
    'standards/supportCheck.mjs:s': ['code', '出處標號'],
    'standards/synonymCheck.mjs:k': ['code', '概念對之鍵'],
    'stores/coreDelta.mjs:v': ['code', '暫時代號'],
    'stores/coreDelta.mjs:x': ['code', '暫時代號'],
    'stores/coreDelta.mjs:reason': ['compare', '理由起首之列舉字樣'],
    'stores/coreState.mjs:String(x.id)': ['code', '條目編號'],
    'workflow/candidates.mjs:v': ['code', '暫時代號'],
    'workflow/candidates.mjs:cv': ['code', '暫時代號'],
    'workflow/runPass.mjs:head': ['point', '於標點或開括號處再退(已先經 cutAtChar)'],
    'workflow/verdicts.mjs:f': ['code', '欄名'],
})

/** 提示詞與 md 之組字檔(coreProjection 只取分身轉址頁之函數,其餘為編號與日誌) */
export const INTERP_FILES = Object.freeze(['domain/extractDomain.mjs', 'domain/prompts.mjs', 'stores/coreProjection.mjs', 'stores/stateDigest.mjs', 'workflow/relationContext.mjs'])
const INTERP_ONLY_FN = Object.freeze({ 'stores/coreProjection.mjs': ['twinRedirectBodyOf', 'recordOf'] })

/** 只作鍵或只供其後整段壓行之插值(表示式 → 理由) */
export const INTERP_KEYS = Object.freeze({
    'md?.front?.published || note?.published || \'\'': '內容鍵(整段經 keyNorm)',
    'str(e?.type)': '關聯列之去重鍵',
    's.essence?.text || \'\'': '記錄之本質(整段經 intakeLineOf)',
})

/** 程式常數之物件(其屬性不是外來文字):字數上限、章名、筆記缺值字樣 */
const PROGRAM_OBJECTS = new Set(['L', 'limits', 'CT', 'NOTE_PLACEHOLDERS'])

/** 刻意保留多行之插值(表示式 → 理由) */
export const INTERP_BLOCKS = Object.freeze({
    'String(s.text ?? \'\').trim()': '出處之全文(標頭另起一列)',
    'String(r.text).trim()': '規則表之條文(設定)',
})

/** 值為外來文字之欄名(筆記、核心狀態、模型回覆) */
const TEXT_FIELDS = new Set(['text', 'title', 'sourceName', 'name', 'value', 'question', 'position', 'basis', 'reason', 'retractReason', 'why', 'note', 'critique', 'facet', 'period',
    'conditions', 'pros', 'cons', 'claimType', 'evidenceLevel', 'level', 'published', 'samplePeriod', 'concept', 'essence', 'resolution', 'statusNote', 'validPeriod', 'newType', 'type',
    'anchorTitle', 'related', 'from', 'by', 'into', 'ref', 'fix', 'detail', 'severity', 'caveats'])

/** 壓行之函數名(皆定義於 core/textSafe 或抓取套件;keyNorm 為內容鍵之正規化) */
const PRESS = new Set(['lineOf', 'oneline', 'mdBlockTextOf', 'intakeLineOf', 'keyNorm', 'mdTable'])

/** 語法樹之走訪:fn(節點, 祖先陣列) */
function visit(node, fn, up = []) {
    fn(node, up)
    for (const k of Object.keys(node)) {
        for (const x of [node[k]].flat()) if (x && typeof x.type === 'string') visit(x, fn, [...up, node])
    }
}

/** 所在之具名函數(由內而外第一個有名者;頂層為 '(top)') */
function fnOf(up) {
    for (let i = up.length - 1; i >= 0; i--) {
        if (!/Function/.test(up[i].type)) continue
        const holder = up[i - 1]
        const id = up[i].id || (holder?.type === 'VariableDeclarator' ? holder.id : null) || (holder?.type === 'Property' ? holder.key : null)
        if (id?.name) return id.name
    }
    return '(top)'
}

/** src/ 之全部原始檔 [{ file(相對 src/), code }] */
const docsOf = () => sourceFilesOf(SRC).map((file) => ({ file, code: fs.readFileSync(path.join(SRC, file), 'utf8') }))

/**
 * 走訪各原始檔,取合條件之節點
 *
 * @param {Array} docs 輸入 [{ file, code }]
 * @param {Function} pick 輸入 (node, up, text, file) => 附加欄位物件、其陣列或 null(不取);text(節點) 回原始碼(空白壓成一格)
 * @returns {Array} 回傳 [{ file, line, fn, ...附加欄位 }]
 */
function sitesOf(docs, pick) {
    const out = []
    for (const { file, code } of docs) {
        const text = (n) => code.slice(n.start, n.end).replace(/\s+/g, ' ')
        visit(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true }), (n, up) => {
            for (const x of [pick(n, up, text, file)].flat()) if (x) out.push({ file, line: (x.at || n).loc.start.line, fn: fnOf(up), ...x, at: undefined })
        })
    }
    return out
}

/** 一個宣告樣式內,某名稱所取之屬性路徑(未宣告該名稱者 null);const { a: { b } } = x 之 b 為 ['a', 'b'] */
function pathInPattern(p, name) {
    if (p.type === 'Identifier') return p.name === name ? [] : null
    if (p.type === 'AssignmentPattern') return pathInPattern(p.left, name)
    if (p.type !== 'ObjectPattern') return null
    for (const x of p.properties) {
        if (x.type === 'RestElement') continue
        const sub = pathInPattern(x.value, name)
        if (sub) return [x.key.name ?? x.key.value, ...sub]
    }
    return null
}

/**
 * 一個表示式之來源:沿作用域回溯其變數之宣告、站點之前之重新指派與物件之屬性
 *
 * @param {Object} n 輸入表示式之節點
 * @param {Array} up 輸入祖先陣列(由外而內)
 * @param {String} wrapper 輸入包裝函數之名
 * @param {Array} [props=[]] 輸入其後所取之屬性路徑
 * @returns {String|null} 回傳 'own'(由包裝函數產生)、「函數名:參數.屬性…」(取自參數而未經包裝)、「函數名().屬性…」(其他函數之產物)、「全域名.屬性…」(未宣告者);無從回溯者 null
 */
function originOf(n, up, wrapper, props = []) {
    switch (n.type) {
    case 'ChainExpression': return originOf(n.expression, up, wrapper, props)
    // 兩者擇一者:任一未經包裝即取該者
    case 'LogicalExpression': return [n.left, n.right].map((x) => originOf(x, up, wrapper, props)).find((x) => x !== 'own') ?? 'own'
    case 'ConditionalExpression': return [n.consequent, n.alternate].map((x) => originOf(x, up, wrapper, props)).find((x) => x !== 'own') ?? 'own'
    case 'CallExpression': return n.callee.name === wrapper ? 'own' : (n.callee.name ? [`${n.callee.name}()`, ...props].join('.') : null)
    case 'MemberExpression': return n.computed ? null : originOf(n.object, up, wrapper, [n.property.name, ...props])
    case 'ObjectExpression': {
        // 後列者蓋過先列者;本物件未列之屬性取自展開之物件
        for (const p of [...n.properties].reverse()) {
            if (p.type === 'SpreadElement') return originOf(p.argument, up, wrapper, props)
            if (props.length && (p.key.name ?? p.key.value) === props[0]) return originOf(p.value, up, wrapper, props.slice(1))
        }
        return null
    }
    case 'Identifier': break
    default: return null
    }
    for (let i = up.length - 1; i >= 0; i--) {
        const scope = up[i]
        const outer = up.slice(0, i + 1)
        if (scope.type === 'BlockStatement' || scope.type === 'Program') {
            // 站點之前最近之重新指派
            const set = scope.body.filter((x) => x.type === 'ExpressionStatement' && x.expression.type === 'AssignmentExpression' && x.expression.left.name === n.name && x.end <= n.start).pop()
            if (set) return originOf(set.expression.right, outer, wrapper, props)
            for (const d of scope.body.flatMap((x) => (x.type === 'VariableDeclaration' ? x.declarations : []))) {
                const at = pathInPattern(d.id, n.name)
                if (at) return d.init ? originOf(d.init, outer, wrapper, [...at, ...props]) : null
            }
        }
        for (const p of /Function/.test(scope.type) ? scope.params : []) {
            const at = pathInPattern(p, n.name)
            if (at) return `${fnOf(outer)}:${[...((p.left || p).type === 'Identifier' ? [n.name] : []), ...at, ...props].join('.')}`
        }
    }
    return [n.name, ...props].join('.')
}

/** 站點之處置:own＝經包裝;given＝列於該檔之表;其餘 bare */
const howOfOrigin = (origin, table) => (origin === 'own' ? 'own' : (origin !== null && table && origin in table ? 'given' : 'bare'))

/**
 * 全部日誌站點
 *
 * @param {Array} [docs] 輸入 [{ file, code }](判準自檢用);未給即 src/ 全部
 * @returns {Array} 回傳 [{ file, line, fn, what, how, origin }]
 */
export function logSites(docs = docsOf()) {
    return sitesOf(docs, (n, up, text, file) => {
        if (n.type !== 'CallExpression') return null
        const callee = text(n.callee)
        if (!/(?:^|\.)log(?:\??\.(?:info|warn|error))?$/.test(callee) && !/(?:^|\.)onLog$/.test(callee)) return null
        const origin = originOf(/\.(?:info|warn|error)$/.test(callee) ? n.callee.object : n.callee, up, 'lineLogOf')
        return { what: `${callee}(${n.arguments[0] ? text(n.arguments[0]) : ''})`, how: howOfOrigin(origin, LOG_GIVEN[file]), origin }
    })
}

/**
 * 全部 .slice／.substring／.substr 站點
 *
 * @param {Array} [docs] 輸入 [{ file, code }](判準自檢用);未給即 src/ 全部
 * @returns {Array} 回傳 [{ file, line, fn, what, how }]
 */
export function cutSites(docs = docsOf()) {
    return sitesOf(docs, (n, up, text, file) => {
        if (n.type !== 'CallExpression' || n.callee.type !== 'MemberExpression' || !/^(?:slice|substring|substr)$/.test(n.callee.property.name || '')) return null
        const on = text(n.callee.object)
        const how = STRING_CUTS[`${file}:${on}`]?.[0] || (/^sha1\(|\.replace\(\/\\D\/g, ''\)$/.test(on) ? 'code' : (n.callee.property.name === 'slice' ? 'array' : 'bare'))
        // 自屬性取文字欄位之值而截者(x.text.slice、String(x.why).slice、str(x.reason).slice)即漏用 cutAtChar
        const leaks = how === 'array' && textLeaks(n.callee.object, text).length > 0 && !LIST_FIELDS.has(lastNameOf(n.callee.object))
        return { what: text(n), how: leaks ? 'bare' : how }
    })
}

/** 值為陣列之文字欄名(對其 .slice 是取前幾項) */
const LIST_FIELDS = new Set(['why', 'related', 'conditions', 'pros', 'cons', 'caveats'])

/** 表示式末端之屬性名(括號與「|| []」不計) */
function lastNameOf(n) {
    if (n.type === 'LogicalExpression') return lastNameOf(n.left)
    return n.type === 'MemberExpression' ? n.property.name : ''
}

/**
 * 一個表示式之值中,未經壓行之外來文字欄位(只看會成為值之位置:條件之判斷式、巢狀樣板〔其插值另計〕、已壓行者不計)
 *
 * @param {Object} n 輸入節點
 * @param {Function} text 輸入 節點 → 原始碼
 * @returns {Array} 回傳欄位之原始碼陣列
 */
function textLeaks(n, text) {
    switch (n.type) {
    case 'ConditionalExpression': return [...textLeaks(n.consequent, text), ...textLeaks(n.alternate, text)]
    case 'LogicalExpression': return [...(n.operator === '&&' ? [] : textLeaks(n.left, text)), ...textLeaks(n.right, text)]
    case 'ChainExpression': return textLeaks(n.expression, text)
    case 'MemberExpression': return !n.computed && TEXT_FIELDS.has(n.property.name) && !PROGRAM_OBJECTS.has(n.object.name) ? [text(n)] : []
    case 'CallExpression': {
        if (n.callee.type === 'Identifier') return PRESS.has(n.callee.name) ? [] : (/^(?:String|str)$/.test(n.callee.name) ? n.arguments.flatMap((x) => textLeaks(x, text)) : [])
        if (n.callee.type !== 'MemberExpression') return []
        // 逐項壓行(.map(lineOf))或逐項成樣板(.map((x) => `…`),其插值另計)者不計;其餘方法看其對象
        const arg = n.arguments[0]
        if (n.callee.property.name === 'map' && arg && ((arg.type === 'Identifier' && PRESS.has(arg.name)) || /Function/.test(arg.type))) return /Function/.test(arg.type) && arg.body.type !== 'BlockStatement' ? textLeaks(arg.body, text) : []
        return textLeaks(n.callee.object, text)
    }
    default: return []
    }
}

/**
 * 提示詞與 md 之全部插值(樣板字串之每一個 ${…})
 *
 * @param {Array} [docs] 輸入 [{ file, code }](判準自檢用);未給即 INTERP_FILES
 * @returns {Array} 回傳 [{ file, line, fn, what, how }]
 */
export function interpSites(docs = docsOf().filter((d) => INTERP_FILES.includes(d.file))) {
    return sitesOf(docs, (n, up, text, file) => {
        if (n.type !== 'TemplateLiteral' || (INTERP_ONLY_FN[file] && !INTERP_ONLY_FN[file].includes(fnOf(up)))) return null
        return n.expressions.map((e) => {
            const what = text(e)
            const how = INTERP_BLOCKS[what] ? 'block' : INTERP_KEYS[what] ? 'key' : (textLeaks(e, text).length ? 'bare' : (/\bJSON\.stringify\(/.test(what) ? 'json' : (/\b(?:lineOf|oneline|mdBlockTextOf|keyNorm)\b/.test(what) ? 'line' : 'program')))
            return { at: e, what, how }
        })
    })
}

/** 組 md 之函數(其內之全部樣板;提示詞之清單不在此列) */
const MD_FNS = new Set(['renderState', 'twinRedirectBodyOf'])

/**
 * 核心 md 與分身轉址頁之全部清單項目
 *
 * @param {Array} [docs] 輸入 [{ file, code }](判準自檢用);未給即 INTERP_FILES
 * @returns {Array} 回傳 [{ file, line, fn, what, how }]
 */
export function itemSites(docs = docsOf().filter((d) => INTERP_FILES.includes(d.file))) {
    return sitesOf(docs, (n, up, text) => {
        const lead = n.type === 'TemplateLiteral' ? n.quasis[0].value.cooked : (n.type === 'Literal' && typeof n.value === 'string' ? n.value : '')
        const item = /^\s*- /.exec(lead)
        if (!item || !up.some((x, i) => MD_FNS.has(fnOf(up.slice(0, i + 1))))) return null
        const how = lead.length > item[0].length ? 'label' : (/^mdBlockTextOf\(/.test(n.expressions?.length ? text(n.expressions[0]) : '') ? 'escape' : 'bare')
        return { what: text(n), how }
    })
}

/** frontmatter 之物件(檔:變數或屬性名) */
const MD_FRONTS = new Set(['domain/extractDomain.mjs:front', 'stores/coreProjection.mjs:mech'])

/**
 * md 之 frontmatter 之全部欄位
 *
 * @param {Array} [docs] 輸入 [{ file, code }](判準自檢用);未給即 src/ 全部
 * @returns {Array} 回傳 [{ file, line, fn, what, how }]
 */
export function frontSites(docs = docsOf()) {
    return sitesOf(docs, (n, up, text, file) => {
        const holder = up.at(-1)
        const named = n.type === 'ObjectExpression' && MD_FRONTS.has(`${file}:${(holder.type === 'Property' ? holder.key : holder.type === 'VariableDeclarator' ? holder.id : {}).name}`)
        const fields = (o) => o.properties.map((p) => ({ at: p, what: text(p), how: textLeaks(p.value, text).length ? 'bare' : (/\blineOf\b/.test(text(p.value)) ? 'line' : 'program') }))
        if (named) return fields(n)
        if (n.type !== 'CallExpression' || text(n.callee) !== 'writeMd') return null
        return n.arguments[1].type === 'ObjectExpression' ? fields(n.arguments[1]) : { what: text(n), how: text(n.arguments[1]) === 'rendered.front' ? 'given' : 'bare' }
    })
}

/** 寫入集合之共用件(抓取套件;首參數為集合)與集合方法 */
const WRITE_CALL = /^(?:putHold|resolveHold|recordCheck|queueConflictCheck|stockHold)$/
const WRITE_METHOD = /(?:^|\.)(?:cores|holds|checks|notes)\??\.(?:replace|patch|insert)$/

/**
 * 全部集合寫入站點
 *
 * @param {Array} [docs] 輸入 [{ file, code }](判準自檢用);未給即 src/ 全部
 * @returns {Array} 回傳 [{ file, line, fn, what, how, origin }]
 */
export function writeSites(docs = docsOf()) {
    return sitesOf(docs, (n, up, text, file) => {
        if (n.type !== 'CallExpression') return null
        const callee = text(n.callee)
        if (!WRITE_CALL.test(callee) && !WRITE_METHOD.test(callee)) return null
        const origin = originOf(WRITE_CALL.test(callee) ? n.arguments[0] : n.callee.object, up, 'intakeStoresOf')
        return { what: text(n), how: file in WRITE_FIXED ? 'fixed' : howOfOrigin(origin, WRITE_GIVEN[file]), origin }
    })
}

/**
 * 各類之筆數
 *
 * @param {Array} rows 輸入站點陣列
 * @returns {Object} 回傳 { all:總數, <how>:筆數 }
 */
export function countsOf(rows) {
    const out = { all: rows.length }
    for (const x of rows) out[x.how] = (out[x.how] || 0) + 1
    return out
}

export default { LOG_GIVEN, WRITE_GIVEN, INTERP_FILES, INTERP_BLOCKS, INTERP_KEYS, logSites, cutSites, interpSites, itemSites, frontSites, writeSites, countsOf }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const run = { log: logSites, cut: cutSites, interp: interpSites, item: itemSites, front: frontSites, write: writeSites }[process.argv[2]]
    if (!run) {
        console.log('用法：node test/tools/textSites.mjs <log|cut|interp|item|front|write> [--all]')
        process.exitCode = 1
    }
    else {
        const rows = run()
        const show = process.argv.includes('--all') ? rows : rows.filter((x) => x.how === 'bare')
        for (const x of show) console.log(`${x.file}:${x.line}\t${x.fn}\t${x.how}\t${'origin' in x ? `${x.origin}\t` : ''}${x.what.slice(0, 160)}`)
        console.log(JSON.stringify(countsOf(rows)))
        if (rows.some((x) => x.how === 'bare')) process.exitCode = 1
    }
}
