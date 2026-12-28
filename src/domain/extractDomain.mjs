// extractDomain.mjs — 提煉的內建領域預設:規則表、各步之提示詞、筆記分節摘要、核心 md 版型;domain 之成員表與其形狀檢核
//
// 【模型只輸出差量】核心為「主張庫(狀態)＋差量操作＋程式套用」。本檔只有「提煉之要求長什麼樣」:
//   操作之合規、不變式、證據等級演算法、套用與落盤屬機制(stores/coreState、stores/coreDelta、stores/evidence、stores/coreProjection、workflow/、stages/)。
// 【同一類規則只定義一次、注入各步】rules 為資料:起草、整合、審計、修訂、終審、整併之提示詞引用同一份規則文字(依優先序),
//   安裝方改一條即各步同步。
// 【覆寫有三層】①詞彙表(稱呼 kbLabel／domain、證據性質封頂 basisCaps、推定詞 presumedBasis、提示詞之領域句 guide.extract 逐欄:規則落點、
//   弱證據、時效之說明,出處支持覆核之較窄／擴大範圍之例、修訂之收斂範圍、爭議覆核之對象之例、同義覆核之三種例)②提示詞函數(opt.prompts 之
//   17 鍵,收原參數＋末參數 ctx { kbLabel, domain, vocab, defaultPrompt },defaultPrompt 為內建函數,可包裝之;形式見 EXTRACT_PROMPT_SIGS)
//   ③整組 domain(組裝者之 cfg.domains;成員與其必填條件見 EXTRACT_DOMAIN_MEMBERS,形狀以 extractDomainShapeProblems 檢)。
// 【輸出格式段屬契約】「只回覆 JSON…」起之段落是機制解析所依賴者,不受 guide 影響;規則文字屬政策,可整份替換。輸出之驗證不隨提示詞覆寫
//   改變——覆寫者須依契約要求模型輸出,否則其輸出會被驗證擋下。
// 【首句之角色名屬契約】各提示詞首句「你是<稱呼>的<角色>。」(提煉器、整合員、審計員、修訂員、終審員、整併員、出處核對員、爭議覆核員、
//   同義概念提議員、同義概念覆核員):替身與觀察工具據此辨認棒次,改之即改契約。
// 【版型】章名:本質、原理、可操作規則、關鍵參數、陷阱與失效條件、爭議與未定論、時效與機制相依、出處已撤之條目(待重審)、
//   待判之條目(出處支持未能判定)、待解問題、相關概念、沿革、提煉自(自訂種類各一節,接於時效與機制相依之後);每條附主張編號、證據等級、出處;
//   md 為狀態之純函數(時刻取自狀態),
//   使投影重建逐字相同(手改偵測不誤報)。
// 【語氣標記由程式決定】證據性質關鍵詞＝basisCaps 之鍵(依表序;與證據封頂、規則表「擇自」同一來源),各冠〔〕附於文字尾;
//   主張取其 basis 之關鍵詞,未寫或不含關鍵詞者取出處筆記之內容類型,再無則推定:詞彙表給了推定詞(presumedBasis)而出處筆記皆自承無最高
//   證據等級之要件者標之(只推保守方向);爭議之一方取自身與所引主張之標記;證據等級最低者冠「有一說：」。

import isarr from 'wsemi/src/isarr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import mdTable from 'wsemi/src/mdTable.mjs'
import strTruncate from 'wsemi/src/strTruncate.mjs'
import { resolveExtractVocab } from '../core/vocab/extractVocab.mjs'
import { EXTRACT_DOMAIN_MEMBERS, extractFeatureProblems } from '../core/extractSettings.mjs'
import { twinRedirectBodyOf } from '../stores/coreProjection.mjs'
import { sha1, oneline, kbLabelOf, promptOverridesOf, promptTextOf, promptCtxOf, overridablePrompt, resolveLocale } from '../core/capturePackage.mjs'
import { lineOf, mdBlockTextOf } from '../core/textSafe.mjs'
import { strictReader } from '../core/extractOptions.mjs'
import { supportingSourcesOf, citedNotesOf, DISSOLVED_RETRACT_REASON, TERMINAL_STATUSES, TERMINAL_OPS, TERMINAL_OP_LABELS, DEFAULT_CLAIM_KINDS, DEFAULT_LIMITS, SKIP_REASONS, RECHECK_SKIP_REASONS, RECHECK_SKIP, RETRACT_REASONS, REPORTED_BASIS, withdrawnOf, unsupportedOf, essenceLostOf, excludedSourcesOf } from '../stores/coreState.mjs'
import { DROP_REASONS, NEW_ITEM_DROP_REASONS, DISPUTE_DROP_REASONS, DOUBT_REASONS, FIXABLE_FIELDS } from '../workflow/verdicts.mjs'
import { makeEvidence, UNASSESSED } from '../stores/evidence.mjs'
import { ANNOTATION_UNSTATED } from '../standards/coreStandards.mjs'
import { doubtCheckedOf } from '../standards/disputeCheck.mjs'
import { buildIntegratePrompt, buildAuditPrompt, buildRevisePrompt, buildAcceptAppendix } from './prompts.mjs'
import { sectionBodyOf, dropSection, NOTE_PLACEHOLDERS, noTopEvidenceOf, NOTE_SECTION_TITLES } from '../core/summarizePackage.mjs'
import { RELATE_SECTION_TITLES } from '../core/relatePackage.mjs'
import { RECHECK_REASONS } from '../standards/recheck.mjs'
import { CONFLICT_DISPOSITIONS } from '../standards/conflictDisposition.mjs'
import { SUPPORT_KINDS } from '../standards/supportCheck.mjs'

export { EXTRACT_DOMAIN_MEMBERS, extractFeatureProblems, twinRedirectBodyOf, SUPPORT_KINDS }

/** 出處支持覆核之斷言種類之中文(提示詞之種類對照;鍵＝SUPPORT_KINDS——對照表由之產生,缺中文之種類以其名呈現) */
const SUPPORT_KIND_TEXT = Object.freeze({ add: '新增主張', confirm: '以新出處確認既有主張', revise: '改寫後之主張', merge: '合併後之主張', side: '爭議之一方', contest: '爭議之一方（新增出處）', claim: '既有主張' })


/** 主張種類 → 核心 md 之章名 */
export const KIND_LABELS = { principle: '原理', rule: '可操作規則', pitfall: '陷阱與失效條件', temporal: '時效與機制相依' }

/**
 * 核心 md 之章名(跨套件之資料契約;唯一一份):本質、各主張種類(KIND_LABELS)、關鍵參數、爭議與未定論、出處已撤、待判、待解問題、相關概念、
 *   沿革、提煉自——renderState 之版型與讀核心 md 之下游(宿主)皆取此常數,不另寫字面
 *
 * @type {Object}
 */
export const CORE_SECTION_TITLES = Object.freeze({
    essence: '本質',
    ...KIND_LABELS,
    parameters: '關鍵參數',
    disputes: '爭議與未定論',
    lost: '出處已撤之條目（待重審）',
    held: '待判之條目（出處支持未能判定）',
    questions: '待解問題',
    related: '相關概念',
    history: '沿革',
    sources: '提煉自',
})

/** 筆記分節摘要之章節與各節字數上限(章名取摘要套件之筆記版型常數 NOTE_SECTION_TITLES;衝突章為關聯套件之投影章名 RELATE_SECTION_TITLES.conflicts) */
export const NOTE_SECTIONS = [
    [NOTE_SECTION_TITLES.summary, 150],
    [NOTE_SECTION_TITLES.keyPoints, 500],
    [NOTE_SECTION_TITLES.parameters, 250],
    [NOTE_SECTION_TITLES.methods, 200],
    [NOTE_SECTION_TITLES.conditions, 200],
    [NOTE_SECTION_TITLES.prosCons, 250],
    [NOTE_SECTION_TITLES.regime, 200],
    [NOTE_SECTION_TITLES.counterViews, 250],
    [RELATE_SECTION_TITLES.conflicts, 350],
]

/** 關聯段投影之章(衝突章;章名為關聯套件之跨套件契約常數):不算筆記內容(內容鍵不含;投影每輪可能改寫) */
const PROJECTED_SECTION = RELATE_SECTION_TITLES.conflicts

/**
 * 衝突之去向之說明(起草提示詞【衝突之去向】;去向之值與其序取 standards/conflictDisposition 之 CONFLICT_DISPOSITIONS——提示詞與宣告之驗證同一組值,
 *   新增之去向無說明者只列其值)
 *
 * @type {Object}
 */
const DISPOSITION_NOTES = Object.freeze({
    立爭議: '兩端分立兩方',
    併入爭議: '列入既有爭議之兩方',
    contested: '以 contest 把一端之主張列入爭議之一方',
    supersede: '新證據取代舊觀點',
    revise: '加條件使兩篇可同時成立，並引兩端為出處',
    非對立: 'reason 寫明兩方各回答什麼問題、或為何可同時成立',
    離題: '一端離題，並列入 skipped',
})

/** 起草提示詞之衝突去向清單(CONFLICT_DISPOSITIONS 依序,各附說明;「｜」相接) */
const dispositionsText = CONFLICT_DISPOSITIONS.map((d) => (DISPOSITION_NOTES[d] ? `${d}（${DISPOSITION_NOTES[d]}）` : d)).join('｜')

/** 內容鍵之版本(章節設定＋正規化與切章規則):改章名、字數上限、正規化規則或章節之取法即換版,已記之基準以首見規則重設,不算內容變更 */
export const CONTENT_KEY_VERSION = sha1(JSON.stringify(['ws-collapse-2', NOTE_SECTIONS.filter(([t]) => t !== PROJECTED_SECTION), 1800])).slice(0, 12)

/** 內容鍵之正規化:換行(CRLF／CR)與空白一律壓成單一空白——checkout 換行格式、關聯投影改寫、行尾空白皆不算內容變更 */
const keyNorm = (s) => oneline(s, null)


/**
 * 預設規則表(資料):{ id, text, priority }——數字小者優先;起草、整合、審計、修訂、終審、整併共用同一份
 *
 * @param {Object} vocab 輸入 resolveExtractVocab 之產物(取 guide.extract、basisCaps、inferenceBasis)
 * @param {Object} limits 輸入長度上限
 * @returns {Array} 回傳規則陣列(依 priority 升冪)
 * @example
 * console.log(defaultRules(resolveExtractVocab({}), DEFAULT_LIMITS).map((r) => r.id).slice(0, 3))
 * // => [ 'offtopic', 'source', 'confirm' ]
 */
export function defaultRules(vocab, limits) {
    const g = vocab.guide.extract
    const L = { ...DEFAULT_LIMITS, ...(isobj(limits) ? limits : {}) }
    // 證據性質之選項＝basisCaps 之鍵(程式據以封頂;單一來源,安裝方改表即改提示詞)
    const bases = Object.keys(isobj(vocab.basisCaps) ? vocab.basisCaps : {}).filter((k) => k !== '*')
    // 推論類(vocab.inferenceBasis):出處支持之覆核(ES9／ES8)以 basis 分判準——起草須知道覆核之判準,否則推論所得之主張(未寫前提)一律被判不受支持
    const infer = (isarr(vocab.inferenceBasis) ? vocab.inferenceBasis : []).filter(Boolean)
    const inferText = infer.length
        ? `由出處推算或推論而得（出處未直接陳述）之主張，basis 須含「${infer[0]}」，並在 text 或 conditions 寫明所依之前提（前提須為出處明載）——只寫結論者不採；其餘主張須為出處直接陳述之內容（同義改寫可）；`
        : '主張須為出處直接陳述之內容（同義改寫可），不寫入推論；'
    return [
        { id: 'offtopic', priority: 1, text: '只收與本概念直接相關之知識；離題之筆記列入 skipped（理由「離題」），離題之主張不得藉爭議或任何條目保留（本條優先於爭議規則）。' },
        { id: 'source', priority: 2, text: '只根據本批筆記與既有條目，不可加入筆記中沒有之數字、參數或結論；每條新增或修改皆須引本批代號為出處。' },
        // confirm 只累積出處、不帶任何內容:新筆記帶來之具體內容若只 confirm 就遺失
        { id: 'confirm', priority: 3, text: '新筆記支持既有條目、且沒有帶來新的具體內容時，一律 confirm 以累積出處，不另立同義條目；筆記對既有條目帶來新數字、條件、案例、限制或反例時，以 revise 補入該條或 add 新條，並引出處——只 confirm 會讓新內容遺失。每一篇筆記都要交代去向（被引為出處，或列入 skipped 並寫理由）。' },
        // 同篇之界線(coreState ⑬):排除的是同一研究自身之正反;筆記引述之他人研究與本篇相反者是真爭議。
        //   衝突章為投影章(由邊庫產生,列他篇筆記)——不是本篇之內容,要用須以該他篇為出處(否則出處與內容對不上,檢定標準 ES2)
        { id: 'dispute', priority: 4, text: `此概念之核心問題上，凡結論相反者皆立爭議（弱方照列並寫明各自之適用條件），不可擇一抹平、不可硬調和，也不可把對立藏進 cons 或待解問題；只排除同一研究自身之正反（同一篇之利弊、條件與限制）。筆記在「爭議與反方觀點」引述之他人研究與本篇結論相反者仍是爭議，該方 basis 寫「${REPORTED_BASIS[0]}」並引該筆記為出處；「${RELATE_SECTION_TITLES.conflicts}」列的是知識庫中他篇筆記（不是本篇之內容），要用其內容須以該他篇為出處（本批代號，或引用已以它為出處之既有條目），否則不得使用。兩方並非對立者（依下一條之界線）不是爭議，既有者以 dispute_dissolve 拆解（內容全留）。` },
        // 「非對立」之唯一定義(起草之拆解說明、終審、整併皆引用此條,不各寫一份);獨立成條,使用方可單獨替換
        { id: 'disputeBoundary', priority: 5, text: '【非對立之界線】只有兩方回答的是不同問題、或兩方結論可同時成立（例如一方說效果減弱、一方說仍然存在）時，才算非對立。兩方證據性質不同（理論對實證、實證對實務）、對象、情境或樣本不同、適用條件不同，而就同一問題結論方向相反者，仍是爭議——立爭議並寫明各方之適用條件，不可判為非對立。同一對象之結論隨時期改變（較早期間成立、其後之新證據顯示不再成立）屬演進，依演進規則以 supersede 處理；兩方就重疊之期間結論相反者，才是爭議。' },
        { id: 'question', priority: 6, text: '本批筆記指出、而現有材料回答不了且值得日後補證據之具體問題，以 question_add 列為待解問題（引出處）；已有相反結論者依爭議規則立爭議，不可改列為問題；新筆記回答了既有問題時以 question_resolve 結案。' },
        // 標注明示(檢定標準 ES4):出處沒有者明寫缺值字樣——不捏造,也不留白(留白無從分辨「出處沒有」與「漏寫」)
        { id: 'kind', priority: 7, text: `主張分四種：principle＝跨篇歸納之原理（不是單篇摘要之重述；出處須來自至少兩份不同文件）；rule＝${g.ruleTarget}，寫成「若…則…」或明確步驟；pitfall＝實務上會踩的坑與失效條件；temporal＝${String(g.temporal).replace(/[。.]\s*$/, '')}。每條主張都須有銳評（critique：具體指出其限制或可疑處）；principle、rule 須寫利（pros）與弊（cons），temporal 須寫期間（period），pitfall 須寫條件（conditions）——出處沒有該項內容時明寫「${ANNOTATION_UNSTATED}」，不可自行補寫。` },
        { id: 'evidence', priority: 8, text: `不要寫證據等級（由程式依出處與證據性質判定）；${bases.length ? `basis 寫證據性質，擇自（可並列）：${bases.join('、')}；` : '在 basis 寫證據性質；'}${inferText}限制（如單一研究、未經獨立驗證）照實寫在 conditions 或 critique；語氣須與證據相稱，不用絕對語氣；「${g.weakEvidence}」的參數須在 conditions 註明此限制。` },
        { id: 'evolution', priority: 9, text: '新證據使舊觀點過時或被推翻時用 supersede，validPeriod 寫舊觀點成立之期間：有年代者照列；年份不詳但材料明示先後者寫「較早之研究」或「較新之研究」；不得憑常識補歷史。' },
        // 不寫成通則≠不收:數個案例抽象成一句會丟掉各自之內容(指標、條件)
        { id: 'scope', priority: 10, text: '單一產品、單一事件或單篇敘事不寫成通則：照實收錄為該案例本身之主張（寫明標的、時點與限制，語氣保留），或併入 critique、pitfall——不要把數個案例抽象成一句而丟掉各自之內容。' },
        { id: 'length', priority: 11, text: `篇幅：text ≤${L.text} 字；conditions、pros、cons 每項 ≤${L.conditions} 字；critique ≤${L.critique} 字；本質 ≤${L.essence} 字；精簡而不刪對立。` },
        { id: 'ref', priority: 12, text: '文字中提到其他條目時寫〔C12〕格式（只可寫已存在之編號；同一差量內之新條目寫〔@ref名〕，由程式換成實際編號）；同一差量內之新條目以 ref 命名、他處以 "@ref名" 引用。知識內容之文字不得提及筆記：本批代號（N1…）只用於 sources（理由 reason 可提），文字中要提及某篇請寫其論點；文字殘留代號或筆記連結者會被要求修訂，定稿仍殘留即不採。' },
        { id: 'essence', priority: 13, text: '本質（essence）須綜合所引之主張（claims），不可擇一抹平爭議——有爭議者在文字中並陳兩方，claims 只列主張（不列爭議）。' },
    ]
}

/**
 * 核心差量之格式說明(起草用;契約段)
 *
 * @param {Array} kinds 輸入主張種類
 * @param {Array} [limitPhrases=[]] 輸入弱證據參數之 conditions 須含之限制語(檢定標準 ES13 以字面判讀:證據判定之自承限制片語＋弱證據之說法;空陣列＝不列)
 * @returns {String} 回傳操作說明文字
 */
function proposeOpsText(kinds, limitPhrases = []) {
    // 【程式以字面判讀之要求須以同樣之字面寫在這裡】模型只照提示詞之字面做:納入閘(dispute_add 整條須有本批出處 sources)與檢定標準 ES13(弱證據參數之 conditions
    //   須含限制語之字面)若未寫出,語意正確之回覆仍被拒收或不採(使用端之正式輪次已見同型拒收)。改此兩行＝改題目識別:須先以正式席位 A/B 驗證
    const lim = limitPhrases.length ? `；證據僅單一來源或未經獨立驗證者，conditions 須含「${limitPhrases.join('」「')}」之一（程式以字面判讀，同義改寫不算）` : ''
    return [
        '【操作】（每條為一個 JSON 物件；出處一律寫本批代號，如 "sources":["N1","N3"]；既有條目以〔〕內編號指稱，如 "id":"C12"；同一差量內之新條目以 "ref" 命名、他處以 "@ref名" 引用）',
        `- add 新增主張（標注依規則表之主張種類：critique 必填；principle／rule 之 pros、cons 必填；temporal 之 period、pitfall 之 conditions 必填；出處沒有者寫「${ANNOTATION_UNSTATED}」）：{"op":"add","ref":"a","kind":"${kinds.join('|')}","facet":"面向（選填）","text":"…","conditions":["…"],"pros":["…"],"cons":["${ANNOTATION_UNSTATED}"],"period":"適用期間","critique":"銳評","basis":"證據性質","sources":["N1"]}`,
        '- confirm 新筆記支持既有條目（主張 C、參數 P、爭議 D；爭議可加 "side":k 指明一方，k 即狀態摘要中該方之 side k）：{"op":"confirm","id":"C3","sources":["N2"]}',
        '- revise 修正既有主張或參數之文字：{"op":"revise","id":"C3","fields":{"text":"…"},"reason":"…","sources":["N2"]}',
        '- supersede 新證據使舊條目過時或被推翻：{"op":"supersede","id":"C3","by":"@a 或 C9（選填）","reason":"…","validPeriod":"舊觀點成立期間","sources":["N2"]}',
        `- retract 撤回既有條目：{"op":"retract","id":"C5","reason":"${RETRACT_REASONS.join('|')}","into":"C2（理由為「重複」時必填）"}`,
        `- dispute_add 結論相反者立爭議（每方須有本批出處或所引主張，且至少一方要寫本批出處 sources——各方只引主張（含同一差量之新主張 @名）而整條無 sources 者會被拒收；任兩方之出處不可皆只有同一篇——同一研究自身之正反不成爭議；引述他人研究之一方標 "basis":"${REPORTED_BASIS[0]}" 者除外）：{"op":"dispute_add","ref":"d","question":"…","sides":[{"position":"…","conditions":["…"],"claims":["C1"]},{"position":"…","claims":["@a"],"sources":["N3"],"basis":"證據性質（選填；引述他人研究者寫「${REPORTED_BASIS[0]}」）"}]}`,
        '- dispute_update 爭議之補充或解決：{"op":"dispute_update","id":"D2","note":"…","status":"open|resolved（選填）","sides_add":[…],"sources":["N4"]}',
        '- contest 把既有主張列入某爭議之一方（side 即狀態摘要中該方之 side k；新立之爭議依 sides 之順序自 0 起）：{"op":"contest","id":"C3","dispute":"D2 或 @d","side":0,"reason":"…","sources":["N1"]}',
        `- dispute_dissolve 拆解非對立之爭議（依規則表之爭議規則與「非對立之界線」判定；內容與出處全留，只拿掉對立標籤；reason 須寫明兩方各回答什麼問題、或為何可同時成立——標有「終審存疑」者請獨立判斷，不可只引述存疑；只有立場文字之方由程式轉為主張，kinds[k] 為 side k 轉出主張之種類、annotations[k] 為其標注（依種類填必填者，同新增主張；條件與該方原有之條件合併），引主張之方兩者皆填 null）：{"op":"dispute_dissolve","id":"D2","reason":"…","kinds":[null,"${kinds[1] || kinds[0]}"],"annotations":[null,{"critique":"…","pros":["…"],"cons":["${ANNOTATION_UNSTATED}"]}]}`,
        `- param_add 關鍵參數（conditions 寫適用條件${lim}）：{"op":"param_add","name":"…","value":"值或區間","conditions":"…","period":"…","snapshot":false,"claim":"C3 或 @a（選填）","sources":["N2"]}`,
        '- question_add／question_resolve 待解問題：{"op":"question_add","text":"…","sources":["N1"]}、{"op":"question_resolve","id":"Q1","resolution":"…","sources":["N2"]}',
        '- essence 本質（claims 只列所依之主張，不列爭議）：{"op":"essence","text":"…","claims":["C1","@a"],"reason":"…"}',
        '- related_add 相關概念：{"op":"related_add","concepts":["…"]}',
        '- split 長條目拆成數條（只拆不改：各條須逐字取自原文、合起來涵蓋原文；出處沿用原條；各條之標注取自原條、依其種類填必填者，同新增主張）：{"op":"split","id":"C12","parts":[{"text":"…","kind":"…","critique":"…"},{"text":"…","critique":"…"}],"reason":"…"}',
    ].join('\n')
}


/**
 * 提示詞覆寫(opt.prompts)之鍵與覆寫函數之形式(唯一一份;抓取套件之提示詞覆寫之 SIGS 形狀 { params, returns? }——cfg 層、執行期件與本工廠同讀;
 *   末參數 ctx 為 { kbLabel, domain, vocab, defaultPrompt },defaultPrompt＝該成員之內建函數)。各鍵對應之 domain 成員與回傳(呼叫期檢查;不合即拋):
 *   propose／review／consolidate／essence／integrate／audit／revise／supportCheck／supportRevise／orphanCheck／disputeCheck／synonymPropose／synonymCheck
 *     → build<鍵>Prompt(起草、終審、整併、本質、整合、審計、修訂、出處支持覆核、依出處收斂之修訂、失撐找支持、爭議覆核、同義提議、同義覆核):非空字串;
 *   acceptAppendix → buildAcceptAppendix(終審附錄):字串(無附錄時合法回 '');
 *   recheckText → buildRecheckText(重審段;opt 為 { stage }):字串(無重審段時合法回 '');
 *   withdrawnRule → withdrawnRule(條件規則):規則物件 { id, priority, text } 或 null(不加條件規則);
 *   rules → rules(資料成員;建構時套用一次,收內建規則表之複本):非空之規則陣列 [{ id, priority, text }](id 不重複)
 *
 * @type {Object}
 */
export const EXTRACT_PROMPT_SIGS = Object.freeze(Object.fromEntries(Object.entries({
    propose: { params: '(input, ctx)' },
    review: { params: '(input, ctx)' },
    consolidate: { params: '(input, ctx)' },
    essence: { params: '(input, ctx)' },
    recheckText: { params: '(items, opt, ctx)', returns: '字串（無重審段時回 \'\'）' },
    withdrawnRule: { params: '(ctx)', returns: '規則物件 { id, priority, text } 或 null' },
    rules: { params: '(defaultRules, ctx)', returns: '非空之規則陣列 [{ id, priority, text }]' },
    integrate: { params: '(input, ctx)' },
    audit: { params: '(input, ctx)' },
    revise: { params: '(input, ctx)' },
    acceptAppendix: { params: '(input, ctx)', returns: '字串（無附錄時回 \'\'）' },
    supportCheck: { params: '(input, ctx)' },
    supportRevise: { params: '(input, ctx)' },
    orphanCheck: { params: '(input, ctx)' },
    disputeCheck: { params: '(input, ctx)' },
    synonymPropose: { params: '(names, ctx)' },
    synonymCheck: { params: '(items, ctx)' },
}).map(([k, v]) => [k, Object.freeze(v)])))

/** 提示詞覆寫之工廠名(錯誤訊息用) */
const OWNER = 'createExtractDomain'

/**
 * 一條規則之形狀問題(合格回 '')
 *
 * @param {*} r 輸入規則
 * @returns {String} 回傳問題說明
 */
function ruleProblemOf(r) {
    if (!isobj(r)) return '須為物件 { id, priority, text }'
    if (!isestr(r.id) || !r.id.trim()) return 'id 須為非空字串'
    if (!(typeof r.priority === 'number' && Number.isFinite(r.priority))) return `「${r.id}」之 priority 須為數字`
    if (typeof r.text !== 'string' || !r.text.trim()) return `「${r.id}」之 text 須為非空字串`
    return ''
}

/**
 * 規則表之形狀問題(合格回 ''):非空陣列、逐條合 ruleProblemOf、id 不重複
 *
 * @param {*} rules 輸入規則表
 * @returns {String} 回傳問題說明
 */
function rulesProblemOf(rules) {
    if (!isarr(rules) || !rules.length) return '須為非空陣列'
    const seen = new Set()
    for (const [i, r] of rules.entries()) {
        const p = ruleProblemOf(r)
        if (p) return `第 ${i + 1} 條：${p}`
        if (seen.has(r.id)) return `id「${r.id}」重複`
        seen.add(r.id)
    }
    return ''
}

/** 資料成員之形狀問題(成員 → (值) => 問題說明,合格回 '') */
const DATA_SHAPES = Object.freeze({
    kb: (v) => (isestr(v) && v.trim() ? '' : '須為非空字串（知識庫之稱呼）'),
    claimKinds: (v) => (isarr(v) && v.length === DEFAULT_CLAIM_KINDS.length && v.every((k, i) => k === DEFAULT_CLAIM_KINDS[i]) ? '' : `須為內建之主張種類（${DEFAULT_CLAIM_KINDS.join('、')}）——不可覆寫：規則表、檢定標準與核心版型皆以之為準`),
    limits: (v) => (isobj(v) && Object.keys(v).length && Object.values(v).every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0) ? '' : '須為物件且各值為正數（長度上限）'),
    rules: (v) => {
        const p = rulesProblemOf(v)
        return p ? `須為規則陣列 [{ id, priority, text }]：${p}` : ''
    },
    evidence: (v) => (isobj(v) && isfun(v.apply) && isarr(v.levels) && v.levels.length && isfun(v.selfLimitOf) ? '' : '須為證據判定物件（具 apply、levels、selfLimitOf）'),
    weakEvidence: (v) => (typeof v === 'string' ? '' : '須為字串'),
    evidenceRule: (v) => {
        if (v === null) return ''
        try {
            if (isobj(v)) {
                noTopEvidenceOf({ caveats: ['—'] }, v)
                return ''
            }
        }
        catch { /* 不合規格之規則:同下 */ }
        return '須為摘要套件之證據規則（resolveExtractVocab 之 evidenceRule）或 null'
    },
    contentKeyVersion: (v) => (typeof v === 'string' ? '' : '須為字串（內容鍵之版本）'),
})

/**
 * 提煉 domain 之形狀問題(注入整組 domain 之檢核;成員表 EXTRACT_DOMAIN_MEMBERS):恆必填之成員缺之、函數成員非函數(選填者給了亦然)、
 *   資料成員之形狀不合(kb、claimKinds〔不可覆寫〕、limits、rules、evidence、weakEvidence、evidenceRule、contentKeyVersion)。
 *   依功能開啟而必填之成員與爭議覆核之「非對立之界線」只由功能之單一判定(extractFeatureProblems)判——不讀設定,同一規則不寫兩處
 *
 * @param {*} domain 輸入 domain
 * @returns {Array} 回傳問題說明陣列(無問題為空陣列)
 * @example
 * console.log(extractDomainShapeProblems(createExtractDomain({})))
 * // => []
 *
 * console.log(extractDomainShapeProblems({ ...createExtractDomain({}), claimKinds: ['rule'], kb: undefined }))
 * // => [ '缺成員：kb', 'claimKinds 須為內建之主張種類（principle、rule、pitfall、temporal）——不可覆寫：規則表、檢定標準與核心版型皆以之為準' ]
 */
export function extractDomainShapeProblems(domain) {
    if (!isobj(domain)) return ['domain 須為物件']
    const out = []
    const missing = Object.entries(EXTRACT_DOMAIN_MEMBERS).filter(([k, m]) => domain[k] === undefined && m.need === 'always').map(([k]) => k)
    if (missing.length) out.push(`缺成員：${missing.join('、')}`)
    for (const [k, m] of Object.entries(EXTRACT_DOMAIN_MEMBERS)) {
        if (domain[k] === undefined) continue
        if (m.kind === 'fn') {
            if (!isfun(domain[k])) out.push(`${k} 須為函數`)
            continue
        }
        const p = DATA_SHAPES[k](domain[k])
        if (p) out.push(`${k} ${p}`)
    }
    return out
}

/**
 * 覆寫之回傳檢查(呼叫期):可為空之字串(終審附錄、重審段——無內容時合法回 '';所需之回傳形式取 EXTRACT_PROMPT_SIGS 之 returns,訊息不另寫)
 *
 * @param {*} v 輸入覆寫函數之回傳值
 * @param {String} key 輸入鍵
 * @returns {String} 回傳同一字串
 */
function maybeEmptyTextOf(v, key) {
    if (typeof v !== 'string') throw new Error(`opt.prompts.${key} 須回傳${EXTRACT_PROMPT_SIGS[key].returns}`)
    return v
}

/**
 * 覆寫之回傳檢查(呼叫期):條件規則(規則物件或 null;回傳形式取 EXTRACT_PROMPT_SIGS 之 returns)
 *
 * @param {*} v 輸入覆寫函數之回傳值
 * @param {String} key 輸入鍵
 * @returns {Object|null} 回傳同一值
 */
function ruleOrNullOf(v, key) {
    if (v === null) return null
    const p = ruleProblemOf(v)
    if (p) throw new Error(`opt.prompts.${key} 須回傳${EXTRACT_PROMPT_SIGS[key].returns}（${p}）`)
    return v
}

/**
 * 覆寫之回傳檢查(建構期):規則表(opt.prompts.rules 之回傳;回傳形式取 EXTRACT_PROMPT_SIGS 之 returns)
 *
 * @param {*} v 輸入覆寫函數之回傳值
 * @returns {Array} 回傳同一陣列
 * @throws {Error} 不合規則陣列時拋出(附第一個問題)
 */
function rulesOf(v) {
    const p = rulesProblemOf(v)
    if (p) throw new Error(`opt.prompts.rules 須回傳${EXTRACT_PROMPT_SIGS.rules.returns}（${p}）`)
    return v
}

/** 內建領域預設之可用鍵(打錯者即拋;否則該項覆寫不生效而無提示) */
const DOMAIN_OPT_KEYS = Object.freeze(['vocab', 'limits', 'prompts', 'locale'])

/**
 * 長度上限:內建值疊上覆寫(逐鍵;收數字字串)
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @returns {Object} 回傳生效之長度上限(鍵同 DEFAULT_LIMITS)
 * @throws {Error} opt.limits 給了而非一般物件、含不認得之鍵、或值非正數時拋出
 */
function limitsOf(rd) {
    const lr = strictReader(OWNER, rd.strict('limits', undefined, isPlainObj, 'an object'), 'opt.limits', Object.keys(DEFAULT_LIMITS))
    return Object.fromEntries(Object.entries(DEFAULT_LIMITS).map(([k, def]) => [k, lr.strictNum(k, def, { use: 'positive' }, 'a positive number')]))
}


/**
 * 建立提煉之內建領域預設
 *
 * 回傳物件之全部成員皆可由組裝者整組置換(cfg.domains;成員與必填條件見 EXTRACT_DOMAIN_MEMBERS);提示詞與規則表可個別覆寫(opt.prompts)
 *
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Object} [opt.vocab=null] 輸入詞彙表覆寫物件(見 resolveExtractVocab;他段共用之詞彙表先以 pickExtractVocab 取子集)，取其 kbLabel／domain 作為
 *   知識庫稱呼、guide.extract 作為提示詞之領域句、evidenceLevels／evidenceCaps／basisCaps／selfLimitPhrases 作為證據判定、presumedBasis 與
 *   evidenceRule 作為推定、absolutePhrases 作為絕對語氣指標，預設null代表全用內建
 * @param {Object} [opt.limits] 輸入長度上限覆寫(逐鍵;鍵限 DEFAULT_LIMITS 所列,值為正數)
 * @param {Object} [opt.prompts] 輸入提示詞覆寫(鍵與函數形式、回傳之檢查見 EXTRACT_PROMPT_SIGS):各為函數,收原參數＋末參數
 *   ctx { kbLabel, domain, vocab, defaultPrompt(內建函數,參數同原成員) };未給者用內建
 * @param {String|Object} [opt.locale='zh-TW'] 輸入語言設定(語言代碼或抓取套件 resolveLocale 之產物;覆核類提示詞之理由語言句取其稱呼)
 * @returns {Object} 回傳 domain 物件:資料成員 kb、claimKinds、limits、rules、evidence、weakEvidence、evidenceRule、contentKeyVersion;
 *   函數成員 noteDigest、renderState、toneOf、buildProposePrompt、buildIntegratePrompt、buildAuditPrompt、buildRevisePrompt、buildReviewPrompt、
 *   buildAcceptAppendix、buildConsolidatePrompt、buildEssencePrompt、buildRecheckText、withdrawnRule、buildSupportCheckPrompt、buildSupportRevisePrompt、
 *   buildOrphanCheckPrompt、buildDisputeCheckPrompt、buildSynonymProposePrompt、buildSynonymCheckPrompt、renderTwinRedirect(各成員之必填條件見 EXTRACT_DOMAIN_MEMBERS)
 * @throws {Error} opt 給了而非一般物件或含不認得之鍵、opt.limits 不合(非一般物件、不認得之鍵、值非正數)、opt.vocab 不合規格(見 resolveExtractVocab)、opt.prompts 不合規格(非物件、不認得之鍵、值非函數)、或 opt.prompts.rules 之回傳
 *   不合規則陣列時拋出;覆寫之提示詞函數於呼叫時回傳不合者亦拋(見 EXTRACT_PROMPT_SIGS)
 * @example
 * const d = createExtractDomain({})
 * console.log(d.claimKinds)
 * // => [ 'principle', 'rule', 'pitfall', 'temporal' ]
 *
 * const d2 = createExtractDomain({ prompts: { audit: (input, ctx) => `${ctx.defaultPrompt(input)}\n（附註）` } })
 * console.log(d2.buildAuditPrompt({ concept: '甲' }).endsWith('（附註）'))
 * // => true
 */
export function createExtractDomain(opt = {}) {
    const rd = strictReader(OWNER, opt, 'opt', DOMAIN_OPT_KEYS)
    opt = opt ?? {}

    const vocab = resolveExtractVocab(opt.vocab)
    const custom = promptOverridesOf(opt.prompts, EXTRACT_PROMPT_SIGS, OWNER)
    const kb = kbLabelOf(vocab)
    const L = resolveLocale(opt.locale, `${OWNER} 之 opt.locale`).label // 輸出語言之稱呼(預設「繁體中文」,提示詞逐字不變)
    const g = vocab.guide.extract // 提示詞之領域句(安裝方可經 vocab.guide.extract 逐欄覆寫;輸出格式留在本檔)
    const limits = limitsOf(rd)
    const claimKinds = [...DEFAULT_CLAIM_KINDS]
    /** 覆寫函數之末參數(抓取套件之 promptCtxOf;defaultPrompt＝該成員之內建函數) */
    const ctxOf = (defaultPrompt) => promptCtxOf(vocab, kb, defaultPrompt)
    // 規則表:內建或覆寫(opt.prompts.rules;建構時套用一次並驗形狀)——各步之提示詞同讀此一份
    const builtinRules = () => defaultRules(vocab, limits)
    const rules = custom.rules ? rulesOf(custom.rules(builtinRules(), ctxOf(builtinRules))) : builtinRules()
    // 爭議覆核(ES14)之判準:生效之規則表之「非對立之界線」(呼叫端可另傳 boundary)
    const defaultBoundary = (rules.find((r) => r.id === 'disputeBoundary') || {}).text || ''
    const levels = isarr(vocab.evidenceLevels) ? vocab.evidenceLevels : []
    const lowest = levels[levels.length - 1]
    const scopeWord = (scope) => (scope === 'category' ? '類別' : '概念')
    const absolutes = (isarr(vocab.absolutePhrases) ? vocab.absolutePhrases : []).map(String).filter(Boolean)
    // 弱證據參數之 conditions 須含之限制語＝檢定標準 ES13 字面判讀之全集(weakEvidenceProblem):證據判定之自承限制片語〔vocab.selfLimitPhrases;makeEvidence 同樣去空白、去空、取其一〕
    //   ＋弱證據之說法〔guide.extract.weakEvidence〕;起草提示詞之 param_add 說明列出(隨詞彙而變,不寫死;去重)
    const limitPhrases = [...new Set([...(isarr(vocab.selfLimitPhrases) ? vocab.selfLimitPhrases : []), g.weakEvidence].map((x) => String(x ?? '').trim()).filter(Boolean))]

    // 推論類之證據性質(vocab.inferenceBasis;出處支持之覆核 ES9／ES8 以此分判準,見 buildSupportCheckPrompt)
    const inferWords = (isarr(vocab.inferenceBasis) ? vocab.inferenceBasis : []).filter(Boolean)
    const inferenceOf = (basis) => inferWords.some((k) => String(basis || '').includes(k))
    // 受檢項之證據性質標示(判準依類別;類別由程式判,不交模型判)
    const basisNote = (basis) => `證據性質：${lineOf(basis) || '未標'}；${inferenceOf(basis) ? '推論類' : '非推論類'}`
    // 「受支持」之判準(ES9 出處支持、ES8 失撐找支持同一判準;依 basis 類別)。同義改寫與擴大範圍之界線須明文:未明文時,用詞較概括之同義改寫
    //   會被判語氣超出、寫了推算前提之非推論類會被放行
    const supportRule = (src) => [
        `  ・非推論類之項：${src}本身寫出了斷言的結論（同義改寫亦可）。斷言即使寫了前提或推算過程，只要結論須自行計算或推論才得到，就不算（理由寫明「須推論」）。`,
        ...(inferWords.length ? [`  ・推論類之項：斷言可由${src}明載的內容推得，且斷言本身寫明了推論所依的前提（前提須為${src}明載）；只寫結論而未寫前提者不算受支持（理由寫明「未寫前提」）。`] : []),
        `  ・兩類皆須：斷言所附的條件、期間與${src}相符。`,
        `  ・同義改寫＝措辭不同而所指之對象、範圍、條件與${src}相同；以概括之名稱指稱${src}所測之分組或樣本（範圍未擴大），仍是同義改寫。`,
    ].join('\n')

    // 語氣標記(見檔頭):md 渲染使用
    const basisKeys = Object.keys(isobj(vocab.basisCaps) ? vocab.basisCaps : {}).filter((k) => k !== '*')
    const natureTags = (texts) => {
        const t = texts.filter((x) => typeof x === 'string' && x).join('\n')
        return basisKeys.filter((k) => t.includes(k)).map((k) => `〔${k}〕`).join('')
    }
    const typesOf = (ids, notesById) => (isarr(ids) ? ids : []).map((id) => notesById.get(id)?.claimType).filter(Boolean)
    // 推定(見檔頭【語氣標記】):出處筆記(現存者)皆自承無最高證據等級之要件 → 標推定詞(vocab.presumedBasis)。逐篇之判定由呼叫端以
    //   ctx.noTopOf 給(摘要套件之 noTopEvidenceOf——與摘要之最高級要件同一判準;材料為筆記 md 之 caveats 與證據說明,讀檔與快取屬機制)。
    //   只推保守方向:自承缺最高級之要件者,其證據性質不可能是最高級;推定詞須與要件成對,由安裝方指定,未指定即不推定
    const presumed = vocab.presumedBasis
    const presumedOf = (ids, notesById, noTopOf) => {
        if (!presumed) return false
        const ns = (isarr(ids) ? ids : []).filter((id) => notesById.has(id))
        return ns.length > 0 && ns.every((id) => noTopOf(id) === true)
    }
    const weakOf = (x) => ((x?.evidence?.level || UNASSESSED) === lowest ? '有一說：' : '')
    const claimMark = (c, notesById, noTopOf) => natureTags([String(c?.basis || '')]) || natureTags(typesOf(c?.sources, notesById)) || (presumedOf(c?.sources, notesById, noTopOf) ? natureTags([presumed]) : '')
    const sideMark = (sd, claimOf, notesById, noTopOf) => {
        const cited = (isarr(sd?.claims) ? sd.claims : []).map((id) => claimOf.get(id)).filter(Boolean)
        const own = natureTags([String(sd?.basis || ''), ...typesOf(sd?.sources, notesById)]) || (presumedOf(sd?.sources, notesById, noTopOf) ? natureTags([presumed]) : '')
        return natureTags([own, ...cited.map((c) => claimMark(c, notesById, noTopOf))])
    }

    /**
     * 絕對語氣指標(只計數不擋——否定句會誤判,故不做硬擋):文字中第一個非否定之絕對語氣片語
     * 片語之前兩字含「不未非無」或為「難以」者視為否定(如「不一定會」「並非總是」「難以保證會」)
     *
     * @param {String} text 輸入文字
     * @returns {String} 回傳命中之片語，無則空字串
     */
    function toneOf(text) {
        const t = String(text || '')
        for (const p of absolutes) {
            for (let i = t.indexOf(p); i >= 0; i = t.indexOf(p, i + 1)) {
                const prev = t.slice(Math.max(0, i - 2), i)
                if (!/[不未非無]/.test(prev) && prev !== '難以') return p
            }
        }
        return ''
    }

    /**
     * 筆記分節摘要:依章名取各節並限長(衝突章不會因位於文末而被截掉);列出 frontmatter conflicts;
     * 找不到任何已知章節(自訂筆記版型)→ 退回截斷正文(sectioned:false,由機制記 WARN)
     *
     * @param {Object} note 輸入筆記記錄
     * @param {Object|null} md 輸入 readMd 之產物(讀不到為 null)
     * @param {Object} [ctx={}] 輸入 { code:'N1', codeOf:(id)=>代號或'', titleOf:(id)=>標題 }
     * @returns {Object} 回傳 { text, sectioned, contentKey }:contentKey＝起草者讀得到之「筆記內容」(各章截斷後文字＋樣本期、品質疑慮、發布;
     *   不含標題、內容類型、證據等級——重標所改,走投影更新——亦不含衝突章與 frontmatter conflicts——關聯段之投影),換行與空白正規化;
     *   md 讀不到為 null(讀不到不等於內容被清空,不可當成內容變更)
     */
    function noteDigest(note, md, ctx = {}) {
        // 節錄與內容鍵同取此一份(壓成單行、去空項):兩者所見不一時,只差空白者被當成內容變更,或內容變更而鍵不變
        const period = lineOf(note?.samplePeriod)
        const caveats = (note?.caveats || []).map(lineOf).filter(Boolean)
        const head = [
            `### ${ctx.code || ''} ${lineOf(note?.title)}`,
            // 筆記之缺值以摘要之缺值字樣(摘要套件之 NOTE_PLACEHOLDERS;與筆記落地版型同一字樣)
            `標注：${lineOf(note?.claimType) || NOTE_PLACEHOLDERS.claimType}｜證據 ${lineOf(note?.evidenceLevel) || NOTE_PLACEHOLDERS.evidenceLevel}｜樣本期 ${period || NOTE_PLACEHOLDERS.samplePeriod}${caveats.length ? `｜⚠ ${caveats.join('/')}` : ''}`,
            `來源：${lineOf(note?.sourceName)}｜發布：${lineOf(md?.front?.published || note?.published) || '（未提供）'}`,
        ]
        // 換行先統一為 LF 再擷取與截斷(CRLF 之 \r 會佔截斷字數、改變截斷點;checkout 之換行格式不可改變起草者所見)
        const body = md ? dropSection(String(md.body ?? '').replace(/\r\n?/g, '\n'), RELATE_SECTION_TITLES.relations) : ''
        const keyHead = keyNorm(`樣本期 ${period}｜${caveats.join('/')}｜發布 ${md?.front?.published || note?.published || ''}`)
        const parts = []
        const keyParts = []
        for (const [title, max] of NOTE_SECTIONS) {
            const text = sectionBodyOf(body, title)
            if (!text) continue
            parts.push(`【${title}】\n${strTruncate(text, max)}`)
            if (title !== PROJECTED_SECTION) keyParts.push(`【${title}】${keyNorm(strTruncate(text, max))}`)
        }
        const conflicts = isarr(md?.front?.conflicts) ? md.front.conflicts.map(String) : []
        if (conflicts.length) {
            const who = conflicts.map((id) => {
                const c = typeof ctx.codeOf === 'function' ? ctx.codeOf(id) : ''
                return c ? `${c}（同批）` : `〈${lineOf((typeof ctx.titleOf === 'function' && ctx.titleOf(id)) || id)}〉（非本批）`
            })
            parts.push(`衝突對象：${who.join('、')}`)
        }
        if (!parts.length || (parts.length === 1 && conflicts.length)) {
            // 退回路徑(無已知章節之自訂版型):內容鍵取去掉兩個投影章(關聯、衝突章)後之正文,同截斷
            const fallbackKey = md ? keyNorm(strTruncate(dropSection(body, PROJECTED_SECTION).trim(), 1800)) : null
            return { text: [...head, strTruncate(body.trim(), 1800)].join('\n'), sectioned: false, contentKey: md ? `${keyHead}｜${fallbackKey}` : null }
        }
        if (!keyParts.length) {
            // 只認得程式投影之章(衝突章):筆記自身之內容不在任何可辨識之章內——節錄與內容鍵同取去掉投影章後之正文,否則起草者看不到內容、內容變更亦偵測不到
            const own = strTruncate(dropSection(body, PROJECTED_SECTION).trim(), 1800)
            return { text: [...head, ...(own ? [own] : []), ...parts].join('\n'), sectioned: false, contentKey: `${keyHead}｜${keyNorm(own)}` }
        }
        return { text: [...head, ...parts].join('\n'), sectioned: true, contentKey: md ? `${keyHead}｜${keyParts.join('')}` : null }
    }

    /**
     * 重審段(只在本批有重審筆記時附於起草、審計、修訂、終審提示詞之末;無則不出現——一般批提示詞逐字不變)
     *
     * @param {Array} items 輸入 [{ code, reason:'changed'|'conflict'|'conflictGone'|'resend'|'relationChanged'|'conflictReason'|'partner', citedBy:[條目 id], anchorTitle,
     *   anchorItems:[條目 id], kind?, newType?, why? }]
     * @param {Object} [opt={}] 輸入 { stage:'draft'|'review' }
     * @returns {String} 回傳段落文字(無項回'')
     */
    function buildRecheckText(items, opt = {}) {
        const list = isarr(items) ? items.filter((x) => isobj(x) && x.code) : []
        if (!list.length) return ''
        const ref = (ids) => (isarr(ids) && ids.length ? `〔${ids.join('〕〔')}〕` : '（無）')
        const relWord = (x) => (x.kind === 'retire' ? '已由關聯段撤銷' : x.kind === 'retype' ? `已改為「${lineOf(x.newType)}」` : '理由已更新')
        const line = (x) => (x.reason === RECHECK_REASONS.changed
            ? `- ${x.code}（內容已更新）：本核心引用它之條目 ${ref(x.citedBy)}。`
            : x.reason === RECHECK_REASONS.conflictGone
                ? `- ${x.code}（衝突已撤銷）：與核心已引之〈${lineOf(x.anchorTitle)}〉之衝突關係已由關聯段重評${x.kind === 'retire' ? '撤銷' : `改為「${lineOf(x.newType)}」`}${x.why ? `（理由：${lineOf(x.why)}）` : ''}；涉及之條目 ${ref(x.anchorItems)}。`
                : x.reason === RECHECK_REASONS.resend
                    ? `- ${x.code}（重送）：前次提煉多次未交代此篇之去向而出隊，今重送一次。`
                    : x.reason === RECHECK_REASONS.relationChanged
                        ? `- ${x.code}（關聯已變更）：此篇當初經與核心已引之〈${lineOf(x.anchorTitle)}〉之關聯入批，該關聯${relWord(x)}${x.why ? `（${x.kind === 'retire' ? '撤銷理由' : '現理由'}：${lineOf(x.why)}）` : ''}；本核心引用它之條目 ${ref(x.citedBy)}。`
                        : x.reason === RECHECK_REASONS.conflictReason
                            ? `- ${x.code}（衝突理由已更新）：與核心已引之〈${lineOf(x.anchorTitle)}〉之衝突關係理由已更新${x.why ? `為：${lineOf(x.why)}` : ''}；涉及之條目 ${ref(x.anchorItems)}。`
                            : x.reason === RECHECK_REASONS.partner
                                ? `- ${x.code}（新關聯）：此篇未曾入本核心，因與核心已引之〈${lineOf(x.anchorTitle)}〉（${ref(x.anchorItems)}之出處）新判「${lineOf(x.newType)}」關係而呈現${x.why ? `（理由：${lineOf(x.why)}）` : ''}。`
                                : `- ${x.code}（新判衝突）：與核心已引之〈${lineOf(x.anchorTitle)}〉（${ref(x.anchorItems)}之出處）於【關聯脈絡】判為衝突。`)
        // 衝突已撤銷、重送、關聯變更之說明只在本批有此型時附上(無此型之批,其重審段不隨之而變;檢定標準 ES15、ES10)
        const gone = list.some((x) => x.reason === RECHECK_REASONS.conflictGone)
        const resend = list.some((x) => x.reason === RECHECK_REASONS.resend)
        const relChanged = list.some((x) => x.reason === RECHECK_REASONS.relationChanged)
        const reasonUpd = list.some((x) => x.reason === RECHECK_REASONS.conflictReason)
        const partner = list.some((x) => x.reason === RECHECK_REASONS.partner)
        // 只有內容更新與新判衝突時,標頭與各行為該兩型之固定字樣;有關聯變更之理由(ES10)時,標頭依實況(新關聯者未曾入本核心)、
        //   各型之說明只列本批有者
        const anyNew = relChanged || reasonUpd || partner
        const onlyPartner = list.every((x) => x.reason === RECHECK_REASONS.partner)
        const has = (r) => list.some((x) => x.reason === r)
        const why = `因內容更新${relChanged || reasonUpd ? '、關聯變更' : ''}或新判衝突`
        if (opt?.stage === 'review') {
            const head = !anyNew
                ? '（本批有被本核心消化過、因內容更新或新判衝突而重新呈現之筆記）'
                : `（本批有${partner ? '因與核心已引之筆記新判關聯而呈現之新筆記' : ''}${partner && !onlyPartner ? '，及' : ''}${onlyPartner ? '' : `被本核心消化過、${why}而重新呈現之筆記`}）`
            const base = onlyPartner ? '' : '審核重審筆記相關之操作時：依其新內容判斷 revise／retract 是否成立；仍有他篇出處之條目不得以「無出處支持」撤回；新判衝突者應立爭議或明示非對立。'
            const tail = [
                base,
                gone ? '衝突已撤銷者：不得依已撤之衝突新立爭議；拆解爭議須寫明兩方為何已不再對立。' : '',
                resend ? '重送者：須有去向（被引為出處，或列入 skipped 並寫理由）。' : '',
                relChanged ? '關聯已變更者：以「離題」撤回須確認該篇內容確與本核心主題無關（不得只因關聯撤銷即撤回）。' : '',
                reasonUpd ? '衝突理由已更新者：拆解或改寫爭議須依新理由寫明兩方之關係。' : '',
                partner ? '新關聯者：被引為出處之內容須確實出自該篇；與本核心主題無關者應列入 skipped（離題），不得硬併入條目。' : '',
            ].join('')
            return `\n\n${[`【重審】${head}`, ...list.map(line), tail].join('\n')}`
        }
        const head = !anyNew
            ? '（以下筆記已被本核心消化過，因內容更新或新判衝突而重新呈現；其餘筆記照一般規則處理）'
            : onlyPartner
                ? '（以下筆記未曾入本核心，因與核心已引之筆記新判關聯而呈現；本批其餘筆記照一般規則處理）'
                : `（以下筆記${partner ? '中，標「新關聯」者未曾入本核心、因與核心已引之筆記新判關聯而呈現，其他' : ''}已被本核心消化過，${why}而重新呈現；本批其餘筆記照一般規則處理）`
        const parts = [
            `【重審】${head}`,
            ...list.map(line),
            !anyNew || has(RECHECK_REASONS.changed) ? '- 內容已更新者：逐條核對所列條目——仍成立者不動或 confirm；與新內容不符者 revise；僅以該篇為出處且已不成立者 retract（理由「無出處支持」）；仍有他篇出處者不可撤回、只可 revise；新內容中之新知識照常 add。' : '',
            !anyNew || has(RECHECK_REASONS.conflict) ? '- 新判衝突者：依爭議規則立爭議（該篇之立場以該篇代號為出處），或判為非對立。' : '',
            resend ? '- 重送者：照一般規則處理，務必交代去向——被引為出處（新增、確認或修正條目），或列入 skipped 並寫理由。' : '',
            gone ? `- 衝突已撤銷者：核對依此衝突所立之爭議是否仍成立——兩方確已不再對立者以 dispute_dissolve 拆解（reason 寫明兩方各回答什麼問題、或為何可同時成立），並於 skipped 寫「${RECHECK_SKIP.notOpposed}」；仍對立者維持，並於 skipped 寫「${RECHECK_SKIP.unchanged}」。` : '',
            relChanged ? `- 關聯已變更者：核對此篇是否仍屬本核心之主題——其內容與本核心相關者，所列條目仍成立即不動，並於 skipped 寫「${RECHECK_SKIP.unchanged}」；其內容與本核心無關（當初只因該關聯入批）者，僅以該篇為出處之條目 retract（理由「離題」），仍有他篇出處者只可 revise 去除只出自該篇之內容。` : '',
            reasonUpd ? `- 衝突理由已更新者：依新理由核對所涉爭議之問題與兩方立場——仍準確者不動，並於 skipped 寫「${RECHECK_SKIP.unchanged}」；須補充說明者以 dispute_update 寫 note（附該篇代號為出處）；兩方已不再對立者以 dispute_dissolve 拆解並於 skipped 寫「${RECHECK_SKIP.notOpposed}」。` : '',
            partner ? '- 新關聯者：照一般規則處理——內容與本核心既有條目相關者引為出處（confirm 補出處、revise 補條件或限制、或 add 新條目）；與本核心主題無關者列入 skipped（理由「離題」）。' : '',
            onlyPartner ? '' : `- 重審筆記之去向另可列入 skipped 之理由：${RECHECK_SKIP_REASONS.join('｜')}（前者＝內容已更新而所列條目皆仍成立；後者＝新判衝突而兩方並非對立）。${partner ? '新關聯者為新筆記，不適用此二理由。' : ''}`,
        ].filter(Boolean)
        return `\n\n${parts.join('\n')}`
    }

    /**
     * 條件規則:核心有「出處已撤」之條目時加入規則表(優先序排最後,不改既有規則之編號;無此類條目時不出現)
     *
     * @returns {Object} 回傳規則 { id, priority, text }
     */
    const withdrawnRule = () => ({ id: 'withdrawn', priority: 99, text: '標「出處已撤」之條目（其出處筆記已被刪除）：本批筆記支持者以 confirm 補出處；本批無相關者不動；確定不成立者 retract（理由「無出處支持」）。出處已撤之條目不得被合併，也不得被新本質、新爭議方引用。' })

    /**
     * 起草提示詞:目前狀態＋本批筆記 → 差量(3+3 之三家獨立起草共用同一份)
     *
     * @param {Object} ctx 輸入 { concept, scope, digest(stateDigest 之文字), batch:[{ code, digest }], rulesText, relations(關聯脈絡文字,選填) }
     * @returns {String} 回傳 prompt 字串
     */
    function buildProposePrompt(ctx) {
        const batch = isarr(ctx?.batch) ? ctx.batch : []
        // 關聯脈絡:本批筆記之間、以及與核心已引筆記之間之關聯;衝突邊須呈現為爭議或說明非對立
        const rel = String(ctx?.relations || '').trim()
        // 檢定標準 ES5:兩端皆可引之衝突列冠 R 編號(關聯脈絡之列,workflow/relationContext),須逐條於 conflicts 交代去向;無 R 列時不附衝突之去向段
        const hasR = /^- R\d+ /m.test(rel)
        return `你是${kb}的提煉器。以下是「${lineOf(ctx?.concept)}」這個${scopeWord(ctx?.scope)}目前之核心知識狀態，以及本批 ${batch.length} 篇尚未提煉之筆記（代號 N1～N${batch.length}）。請只輸出「差量操作」，把本批筆記之知識併入核心；程式會逐條套用並檢查，不合規者拒收。

【規則】（依優先序；衝突時以前者為準）
${ctx?.rulesText || ''}

${proposeOpsText(claimKinds, limitPhrases)}

【本批筆記之去向】每一篇都要交代：被某操作引為出處（支持既有條目者一律 confirm），或列入 skipped 並寫理由（${SKIP_REASONS.join('｜')}）。${hasR
    ? `

【衝突之去向】【關聯脈絡】中標 R 編號之衝突（兩端皆可引），每一條都要交代去向並列入 conflicts：${dispositionsText}。程式依套用結果核對，未處置者下次再呈現。`
    : ''}

【輸出格式】只回覆一個 JSON 物件，不要任何其他文字：
{"ops":[…],"skipped":[{"note":"N3","reason":"${SKIP_REASONS[0]}"}]${hasR ? ',"conflicts":[{"edge":"R1","disposition":"立爭議","reason":"…"}]' : ''}}

【目前核心狀態】
${ctx?.digest || '（尚無內容）'}

【本批筆記】
${batch.map((b) => b.digest).join('\n\n')}${rel
    ? `

【關聯脈絡】（關聯段判定之筆記間關係；標「衝突」者須依爭議規則處理——立爭議，或於 skipped／reason 說明為何非對立）
${rel}`
    : ''}`
    }

    /**
     * 終審提示詞:逐操作裁決(keep／drop／doubt／fix);不得新增操作、fix 不得增加出處;剔除只用於內容不成立者,標籤錯誤以 fix 改正
     *
     * @param {Object} ctx 輸入 { concept, scope, mode:'delta'|'pending'|'consolidate', ops:Array, batch:[{ code, digest }], touched(被觸及之既有條目摘要), rulesText }
     * @returns {String} 回傳 prompt 字串
     */
    function buildReviewPrompt(ctx) {
        const ops = isarr(ctx?.ops) ? ctx.ops : []
        const batch = isarr(ctx?.batch) ? ctx.batch : []
        const mode = ctx?.mode || 'delta'
        // fix 可改之欄位:只列本批出現之操作,取自程式之 FIXABLE_FIELDS(提示詞與程式同一來源)
        const fixable = [...new Set(ops.map((o) => o?.op))].filter((k) => FIXABLE_FIELDS[k]).map((k) => `${k}＝${FIXABLE_FIELDS[k].join('、')}`)
        const kindEx = claimKinds[Math.min(2, claimKinds.length - 1)]
        const lead = {
            pending: `以下是「${lineOf(ctx?.concept)}」前次未經終審裁決而暫緩之取代／撤回操作（逐條編號 i），以及其所引之筆記與被觸及之既有條目。`,
            consolidate: `以下是整併員對「${lineOf(ctx?.concept)}」提出之整併操作（逐條編號 i）與被觸及之既有條目；整併不處理筆記、不新增知識——請確認被合併者確為同義或重複、精簡後未改原意。`,
            essence: `以下是整併員為「${lineOf(ctx?.concept)}」所寫之本質（逐條編號 i）與其所引之既有條目；本步只寫本質、不處理筆記、不新增知識——請確認本質綜合所引之主張、未擇一抹平爭議、未加入所引主張沒有之內容。`,
        }[mode] || `以下是提煉器對「${lineOf(ctx?.concept)}」提出之差量操作（逐條編號 i），以及本批筆記與被觸及之既有條目。`
        return `你是${kb}的終審員。${lead}請逐條裁決：
- keep：保留；
- drop：剔除——只用於內容不成立者，reason 擇一：${DROP_REASONS.join('｜')}（「性質標錯」指操作類別用錯，如應立爭議卻寫成取代或待解問題；新增主張 add、參數 param_add 只能以「${NEW_ITEM_DROP_REASONS.join('」「')}」剔除——其種類、證據性質、快照標錯者請以 fix 改正，不可剔除；爭議類操作 dispute_add、dispute_update、contest 只能以「${DISPUTE_DROP_REASONS.join('」或「')}」剔除（須有嚴重度「高」之離題意見）——不可把真實之對立藏掉；拆解 dispute_dissolve 若對立其實成立，以「對立成立」剔除）；
- doubt：只用於爭議類操作——reason 擇一：「${DOUBT_REASONS[0]}」（你依規則表「非對立之界線」認為兩方並非對立）｜「${DOUBT_REASONS[1]}」（兩方之對立只出自同一研究自身之正反，如同一篇之利弊、條件與限制），note 寫明兩方各回答什麼問題、或為何可同時成立、或出自同一研究之何處；程式照常套用該操作，並在爭議上標示終審存疑，不會移除（拆解另由提煉器提出）；
- fix：以 fields 改正欄位（只寫要改之欄位與其新值），不可新增出處（sources 只可刪減）${fixable.length ? `；本次各操作可改之欄位：${fixable.join('；')}` : ''}；改主張之種類時須一併補足該種類所需之標注（規則表之主張種類；標注不全之定稿不採）；例：{"i":3,"action":"fix","fields":{"kind":"${kindEx}","critique":"…","conditions":["…"]},"note":"…"}。
各裁決可附 note（一句說明，≤120 字）；drop 與 doubt 請務必附。爭議各方以 side k 標示，k 即操作之 "side" 值（自 0 起）。
被其他操作以 "@ref名" 引用之新項若剔除，引用它之操作會一併不成立（連帶拒收）——內容可用而標籤或措辭有誤者，請以 fix 改正，不要剔除。
${TERMINAL_OPS.map((op) => `${TERMINAL_OP_LABELS[op]}（${op}）`).join('、')}不可逆，須逐條明列裁決；未列出者視為未審、本次不套用。${mode === 'pending' ? '其中材料仍不足以確定成立與否者（如出處載明尚待確認或核對），不要列出——留待審，待新材料再判，不可憑推測定案。' : ''}其餘操作未列出者視為 keep。不得新增操作，不要重寫整份核心。

【規則】（與提煉器相同；依優先序）
${ctx?.rulesText || ''}

【輸出格式】只回覆一個 JSON 物件，不要任何其他文字：
{"verdicts":[{"i":0,"action":"keep","reason":"","note":""}]}

【操作】
${ops.map((o, i) => `i=${i} ${JSON.stringify(o)}`).join('\n')}

【被觸及之既有條目】
${ctx?.touched || '（無）'}

【筆記】
${batch.map((b) => b.digest).join('\n\n') || '（無）'}`
    }

    /**
     * 整併提示詞:有效主張逾上限時合併重複、重排面向、精簡措辭;不處理筆記、不新增知識(3+3 之整併起草共用同一份)
     *
     * @param {Object} ctx 輸入 { concept, scope, digest(完整摘要), live(有效主張數), cap, rulesText }
     * @returns {String} 回傳 prompt 字串
     */
    function buildConsolidatePrompt(ctx) {
        return `你是${kb}的整併員。「${lineOf(ctx?.concept)}」這個${scopeWord(ctx?.scope)}之核心已累積 ${ctx?.live ?? '?'} 條有效主張（上限 ${ctx?.cap ?? '?'}），請整併以控制篇幅，不新增知識、不處理筆記：
- merge 合併同義或重複之主張／參數／待解問題：{"op":"merge","into":"C3","from":["C7","C9"],"reason":"…","text":"合併後文字（選填）"}（出處由程式取聯集；不可刪除有效主張之知識）
- refacet 面向改名或合併：{"op":"refacet","from":"舊面向","to":"新面向"}
- revise 精簡措辭（不改原意）：{"op":"revise","id":"C3","fields":{"text":"…"},"reason":"…"}
- essence 重寫本質（claims 只列主張，不列爭議）：{"op":"essence","text":"…","claims":["C1","C4"],"reason":"…"}
- related_prune 移除不相干之相關概念：{"op":"related_prune","concepts":["…"]}
- dispute_dissolve 拆解非對立之爭議（依規則表之爭議規則與「非對立之界線」判定；reason 寫明兩方各回答什麼問題、或為何可同時成立——標有「終審存疑」者請獨立判斷，不可只引述存疑；只有立場文字之方轉為主張，kinds[k]、annotations[k] 為其種類與標注，同新增主張之必填規則，引主張之方填 null）：{"op":"dispute_dissolve","id":"D2","reason":"…","kinds":[null,"${claimKinds[1] || claimKinds[0]}"],"annotations":[null,{"critique":"…","pros":["…"],"cons":["${ANNOTATION_UNSTATED}"]}]}（爭議轉入沿革；內容與出處全留）
爭議之各方不可合併成一方；有爭議之主張不可與其對立方合併；真實之對立不可拆解。

【規則】（依優先序）
${ctx?.rulesText || ''}

【輸出格式】只回覆一個 JSON 物件，不要任何其他文字：
{"ops":[…]}

【目前核心狀態（完整）】
${ctx?.digest || '（尚無內容）'}`
    }

    /**
     * 本質專步之提示詞(檢定標準 ES6:有效主張而無本質、或本質待重寫之核心——閒置核心不被選題選中,不另排則永不補):
     *   只寫本質、不處理筆記、不新增知識;給完整狀態(本質須綜合所引之主張)
     *
     * @param {Object} ctx 輸入 { concept, scope, digest(完整摘要), live(有效主張數), need:'missing'|'stale', why(待重寫之原因), rulesText }
     * @returns {String} 回傳 prompt 字串
     */
    function buildEssencePrompt(ctx) {
        const lead = ctx?.need === 'stale'
            ? `之本質待重寫（${lineOf(ctx?.why) || '所引主張已不成立'}）`
            : `已有 ${ctx?.live ?? '?'} 條有效主張而尚無本質`
        return `你是${kb}的整併員。「${lineOf(ctx?.concept)}」這個${scopeWord(ctx?.scope)}之核心${lead}，請只寫本質，不新增知識、不處理筆記、不輸出其他操作：
- essence 本質（綜合所引之主張；claims 只列主張，不列爭議；有爭議者在文字中並陳兩方）：{"op":"essence","text":"…","claims":["C1","C4"],"reason":"…"}

【規則】（依優先序）
${ctx?.rulesText || ''}

【輸出格式】只回覆一個 JSON 物件，不要任何其他文字：
{"ops":[…]}

【目前核心狀態（完整）】
${ctx?.digest || '（尚無內容）'}`
    }

    /**
     * 出處支持覆核之提示詞(檢定標準 ES9;standards/supportCheck):每項一個斷言(準備寫入之主張或爭議立場)與其所引出處,
     *   判出處是否支持;不確定為合法裁決(unsure;判定小組據以叫第三席或列未能判定)。出處以 S1… 標示、各列一次全文(不截斷)。
     *   overclaim 之較窄／擴大範圍之例取 vocab.guide.extract 之 narrowScope／broadScope。
     *
     * @param {Object} ctx 輸入 { concept, sources:[{ label, title, text }], items:[{ index, kind, text, basis?(證據性質;判準依推論類與否), labels:Array }] }
     * @returns {String} 回傳 prompt 字串
     */
    function buildSupportCheckPrompt(ctx) {
        const KIND = Object.fromEntries(SUPPORT_KINDS.map((k) => [k, SUPPORT_KIND_TEXT[k] || k]))
        const sources = (isarr(ctx?.sources) ? ctx.sources : []).map((s) => `=== 出處 ${s.label}：${lineOf(s.title)} ===\n${String(s.text ?? '').trim()}`).join('\n\n')
        const items = (isarr(ctx?.items) ? ctx.items : []).map((it) => `--- 第${it.index}項（${KIND[it.kind] || it.kind}；${basisNote(it.basis)}）---\n斷言：${lineOf(it.text)}\n所引出處：${(it.labels || []).join('、')}`).join('\n\n')
        return `你是${kb}的出處核對員。下列每一項是準備寫入「${lineOf(ctx?.concept)}」核心知識的一個斷言（主張或爭議之一方的立場），以及它所引用的出處筆記。請逐項判斷：所引出處的內容是否支持該斷言。每項標有證據性質與類別（推論類或非推論類），判準依類別而不同。

判準：
- supported：
${supportRule('所引出處')}
  by 列出所引出處中真正支持該斷言之出處編號（S…；所引出處中未支持者不列）。
- contradicted：所引出處明確陳述了與斷言相反或矛盾的內容。出處只支持較窄的範圍、沒有提到其他情形時，不是 contradicted（是 overclaim 或 insufficient）；不可用出處以外的知識判定相反。
- insufficient：所引出處沒有涉及斷言的內容，或只涉及一部分而不足以支持全部（只看「所引出處」，不看其他出處）；非推論類之項須推論才得到、推論類之項未寫明前提者，亦是 insufficient。
- overclaim：出處只支持較窄的結論（例如${g.narrowScope}），斷言卻把結論擴大到出處未涵蓋之範圍（${g.broadScope}），或寫成普遍或確定的說法。
- unsure：材料不足以判斷（例如出處內容過於簡略、無法確認是否指同一件事）；拿不準就回 unsure，不要猜。
reason 用${L}一句話，指出出處中哪一處支持、或為何不支持（至少十個字）。

只回覆一個 JSON 物件，每項一個裁決，以項之編號對應，不要任何其他說明文字，格式：
{"checks":[{"index":1,"verdict":"supported","by":["S1"],"reason":"..."},{"index":2,"verdict":"insufficient","reason":"..."}]}

【出處筆記】
${sources}

【待核斷言】
${items}`
    }

    /**
     * 失撐主張找支持之提示詞(檢定標準 ES8;standards/orphanCheck):每項一條出處筆記已全數刪除之主張,判本核心其餘已消化筆記(候選)
     *   中是否有支持者;supported 須列出支持之筆記編號(兩席所列有交集才補出處)。
     *
     * @param {Object} ctx 輸入 { concept, sources:[{ label, title, text }], items:[{ index, text, basis?(證據性質;判準依推論類與否,同 ES9) }] }
     * @returns {String} 回傳 prompt 字串
     */
    function buildOrphanCheckPrompt(ctx) {
        const sources = (isarr(ctx?.sources) ? ctx.sources : []).map((s) => `=== 筆記 ${s.label}：${lineOf(s.title)} ===\n${String(s.text ?? '').trim()}`).join('\n\n')
        const items = (isarr(ctx?.items) ? ctx.items : []).map((it) => `--- 第${it.index}項（${basisNote(it.basis)}）---\n主張：${lineOf(it.text)}`).join('\n\n')
        return `你是${kb}的出處核對員。下列每一項是「${lineOf(ctx?.concept)}」核心知識中的一條主張，它原本的出處筆記已被刪除（例如重複的文件合併時刪去其中一份）。請逐項判斷：下列候選筆記中，是否有筆記支持該主張。每項標有證據性質與類別（推論類或非推論類），判準依類別而不同（下文「斷言」即主張）。

判準：
- supported：有一篇或多篇候選筆記支持該主張：
${supportRule('筆記')}
  by 列出支持之筆記編號（只列真正支持者）。
- none：候選筆記皆不支持該主張——沒有涉及、只涉及一部分、結論不同、數字或條件不同、或只支持較窄的範圍，都算不支持；非推論類之項須推論才得到、推論類之項未寫明前提者，亦算不支持。
- unsure：材料不足以判斷；拿不準就回 unsure，不要猜。
只看候選筆記的內容，不可用筆記以外的知識判定。reason 用${L}一句話（至少十個字）：supported 指出筆記中哪一處支持；none 說明為何不支持。

只回覆一個 JSON 物件，每項一個裁決，以項之編號對應，不要任何其他說明文字，格式：
{"checks":[{"index":1,"verdict":"supported","by":["S2"],"reason":"..."},{"index":2,"verdict":"none","reason":"..."}]}

【候選筆記】
${sources}

【待核主張】
${items}`
    }

    /**
     * 依出處收斂措辭之修訂提示詞(檢定標準 ES9 之語氣超出證據;standards/supportRevise):每項一個經判定小組判為「語氣超出證據」之斷言,
     *   依所引出處改寫 text／conditions／period(方:立場與條件);改不成者 drop。改寫結果由程式過納入閘並交判定小組重判,受支持才採。
     *   收斂之範圍取 vocab.guide.extract 之 reviseScope。
     *
     * @param {Object} ctx 輸入 { concept, sources:[{ label, title, text }], items:[{ index, kind, text, conditions:Array, period, labels:Array, reasons:Array }] }
     * @returns {String} 回傳 prompt 字串
     */
    function buildSupportRevisePrompt(ctx) {
        const KIND = { add: '新增主張', revise: '改寫後之主張', side: '爭議之一方', claim: '既有主張' }
        const sources = (isarr(ctx?.sources) ? ctx.sources : []).map((s) => `=== 出處 ${s.label}：${lineOf(s.title)} ===\n${String(s.text ?? '').trim()}`).join('\n\n')
        const items = (isarr(ctx?.items) ? ctx.items : []).map((it) => [
            `--- 第${it.index}項（${KIND[it.kind] || it.kind}）---`,
            `斷言：${lineOf(it.text)}`,
            (it.conditions || []).length ? `條件：${it.conditions.map(lineOf).join('；')}` : '條件：（無）',
            it.kind === 'side' ? '' : `期間：${lineOf(it.period) || '（無）'}`,
            `所引出處：${(it.labels || []).join('、')}`,
            `覆核說明：${(it.reasons || []).map(lineOf).join('｜')}`,
        ].filter(Boolean).join('\n')).join('\n\n')
        return `你是${kb}的修訂員。下列每一項斷言經兩位覆核員判為「語氣超出證據」：所引出處只支持較窄的範圍、較弱的語氣或附條件的結論，斷言卻寫成普遍或確定的說法。請逐項改寫，使斷言只陳述所引出處明確支持的內容。

規則：
- 收斂語氣、縮小到出處涉及的${g.reviseScope}，並把出處所載之前提寫進條件（conditions）、期間寫進 period；覆核說明指出了出處實際支持的範圍，依此改寫。
- 不得加入出處沒有的內容，不得把斷言改成另一件事；只改這三欄（爭議之一方只改立場與條件）。
- text 為一句話（以 ${limits.text} 字為度），conditions 為字串陣列（每條以 ${limits.conditions} 字為度），period 為字串（無則省略）。
- 改寫後已沒有出處支持的內容可寫時，回 {"index":N,"drop":true}。

只回覆一個 JSON 物件，每項一筆，以項之編號對應，不要任何其他說明文字，格式：
{"fixes":[{"index":1,"text":"...","conditions":["..."],"period":"..."},{"index":2,"drop":true}]}

【出處筆記】
${sources}

【待改斷言】
${items}`
    }

    /**
     * 爭議覆核之提示詞(檢定標準 ES14;standards/disputeCheck):每項一則被終審標為存疑之未解決爭議,判兩方是否為真對立;
     *   判非對立者另給拆解欄位(與 dispute_dissolve 同形,經同一納入閘)。判準取規則表之「非對立之界線」(rules disputeBoundary)與
     *   終審存疑之兩種理由(DOUBT_REASONS)。不確定為合法裁決。兩方之對象之例取 vocab.guide.extract 之 opposedObjects。
     *
     * @param {Object} ctx 輸入 { concept, sources:[{ label, title, text }], items:[{ index, question, doubt:{ reason, note },
     *   sides:[{ position, conditions, basis, claims:[{ id, text, conditions }], labels, toClaim }] }],
     *   boundary?(生效之規則表「非對立之界線」全文;呼叫端取自 domain.rules,未給用本 domain 之規則表) }
     * @returns {String} 回傳 prompt 字串
     */
    function buildDisputeCheckPrompt(ctx) {
        const sources = (isarr(ctx?.sources) ? ctx.sources : []).map((s) => `=== 出處 ${s.label}：${lineOf(s.title)} ===\n${String(s.text ?? '').trim()}`).join('\n\n')
        const sideLine = (sd, k) => [
            `side ${k}：${lineOf(sd.position)}`,
            (sd.conditions || []).length ? `（條件：${sd.conditions.map(lineOf).join('；')}）` : '',
            sd.basis ? `（證據性質：${lineOf(sd.basis)}）` : '',
            (sd.claims || []).length ? `｜所引主張：${sd.claims.map((c) => `〔${c.id}〕${lineOf(c.text)}${(c.conditions || []).length ? `（條件：${c.conditions.map(lineOf).join('；')}）` : ''}`).join('；')}` : '',
            `｜出處：${(sd.labels || []).join('、') || '（無）'}`,
            sd.toClaim ? `｜拆解時轉為一條主張（須給 kinds[${k}]、annotations[${k}]）` : `｜拆解時不另立主張（kinds[${k}]、annotations[${k}] 填 null）`,
        ].join('')
        const items = (isarr(ctx?.items) ? ctx.items : []).map((it) => [
            `--- 第${it.index}項 ---`,
            `問題：${lineOf(it.question)}`,
            ...(it.sides || []).map(sideLine),
            `終審存疑（${lineOf(it.doubt?.reason)}）：${lineOf(it.doubt?.note) || '（未附說明）'}`,
        ].join('\n')).join('\n\n')
        const boundary = typeof ctx?.boundary === 'string' && ctx.boundary.trim() ? ctx.boundary.trim() : defaultBoundary
        return `你是${kb}的爭議覆核員。下列每一項是「${lineOf(ctx?.concept)}」核心知識中一則未解決的爭議；終審曾認為它可能不是真正的對立（終審存疑）。請逐項獨立判斷：兩方是否為真對立。

判準：
${boundary}
- opposed：兩方就同一問題給出方向相反或數值矛盾的結論。兩方之對象（${g.opposedObjects}）、證據性質或適用條件不同，而就同一問題結論方向相反者，**仍判 opposed**（各方之條件已記在其條件欄，爭議本來就要並陳）。
- not-opposed：兩方回答的是不同問題（如不同指標、不同口徑、不同面向），或兩方之結論並不相反（如一方說效果減弱、一方說仍然存在）；同一對象之結論隨時期改變（兩方期間不重疊：較早成立、其後不再成立）屬演進，亦判 not-opposed。
- same-study：兩方之對立只出自同一研究自身之正反（如同一篇之利與弊、條件與限制），不是不同來源之對立。引述他人研究之一方（證據性質「${REPORTED_BASIS[0]}」）不算同一研究。
- unsure：材料不足以判斷；拿不準就回 unsure，不要猜。
終審之存疑只是參考，請獨立判斷，不可只引述存疑。
reason 用${L}一句話（至少十個字）：opposed 寫出兩方之相反結論；not-opposed 寫明兩方各回答什麼問題、或為何可同時成立；same-study 寫明出自同一研究之何處。

判 not-opposed 或 same-study 時，另給拆解所需之欄位（拆解＝內容與出處全留，只拿掉對立標籤）：kinds、annotations 之長度皆等於方數，依各方標明之去處逐方填寫——
- 標明「拆解時轉為一條主張」之方：kinds[k] 必須是 ${claimKinds.join('｜')} 之一（**不可為 null**），annotations[k] 為其標注物件（critique 必填；principle／rule 之 pros、cons 必填；temporal 之 period、pitfall 之 conditions 必填；出處沒有者寫「${ANNOTATION_UNSTATED}」，不可捏造）；
- 標明「拆解時不另立主張」之方：kinds[k]、annotations[k] 皆填 null。

只回覆一個 JSON 物件，每項一個裁決，以項之編號對應，不要任何其他說明文字，格式（第 2 項示意兩方皆轉為主張之情形）：
{"checks":[{"index":1,"verdict":"opposed","reason":"..."},{"index":2,"verdict":"not-opposed","reason":"...","kinds":["${claimKinds[1] || claimKinds[0]}","${claimKinds[2] || claimKinds[0]}"],"annotations":[{"critique":"...","pros":["..."],"cons":["${ANNOTATION_UNSTATED}"]},{"critique":"...","conditions":["..."]}]}]}

【出處筆記】
${sources}

【待覆核之爭議】
${items}`
    }

    /**
     * 同義核心之提議提示詞(檢定標準 ES11;standards/synonymCheck):全部核心概念名一次列出,請提出可能指同一概念之配對
     *   (只是候選;成立與否由覆核席判)。名單變了才再提(呼叫端記名單雜湊)
     *
     * @param {Array} names 輸入核心概念名
     * @returns {String} 回傳 prompt 字串
     */
    function buildSynonymProposePrompt(names) {
        const list = (isarr(names) ? names : []).map((n) => `- ${lineOf(n)}`).join('\n')
        return `你是${kb}的同義概念提議員。下列是知識庫中各「核心知識」的概念名（每個概念一個核心）。請找出其中可能指**同一個概念**、因而不應分成兩個核心的配對：同義詞、譯名、簡稱或寫法不同（例如「數據」與「資料」、「最優」與「最適」、中英文名稱）。
只是不同概念之間有關（一方是另一方之子題、上位概念、應用或相關技術）者不要列。
只能用名單中出現的概念名，逐字照抄。沒有就回空陣列。

只回覆一個 JSON 物件，不要任何其他說明文字，格式：
{"pairs":[{"a":"概念名","b":"概念名","reason":"為何可能是同一概念"}]}

【核心概念名】
${list}`
    }

    /**
     * 同義核心之覆核提示詞(檢定標準 ES11):每項一對核心(概念名、本質、主要主張、主要出處之標題),判是否為同一概念。
     *   不確定為合法裁決。同一概念、子題與同領域不同主題之例取 vocab.guide.extract 之 sameExample／subtopicExample／siblingExample
     *
     * @param {Array} items 輸入 [{ index, a:{ concept, essence, claims:Array(文字), notes:Array(標題) }, b:{…} }]
     * @returns {String} 回傳 prompt 字串
     */
    function buildSynonymCheckPrompt(items) {
        const side = (label, x) => [
            `【${label}】概念：${lineOf(x?.concept)}`,
            `本質：${lineOf(x?.essence) || '（無）'}`,
            ...(isarr(x?.claims) && x.claims.length ? ['主要主張：', ...x.claims.slice(0, 6).map((c) => `- ${lineOf(c)}`)] : []),
            ...(isarr(x?.notes) && x.notes.length ? [`主要出處：${x.notes.slice(0, 6).map(lineOf).join('；')}`] : []),
        ].join('\n')
        const blocks = (isarr(items) ? items : []).map((it) => [`--- 第${it.index}項 ---`, side('甲', it.a), side('乙', it.b)].join('\n')).join('\n\n')
        return `你是${kb}的同義概念覆核員。下列每一項是兩個「核心知識」（甲、乙），各自以一個概念名累積知識。請逐項判斷：甲乙是不是**同一個概念**（應合為一個核心）。

判準：
- same：甲乙指同一個概念——同義詞、譯名、簡稱或只是寫法不同（例如${g.sameExample}）；兩者之本質與主張談的是同一件事。
- different：甲乙是不同概念——即使相關也算不同：一方是另一方之子題或上位概念（例如${g.subtopicExample}）、同一領域之不同主題（例如${g.siblingExample}）、或一方是另一方之應用。
- unsure：材料不足以判斷（例如兩者皆無本質與主張）；拿不準就回 unsure，不要猜。
reason 用${L}一句話（至少十個字）：same 寫明為何是同一概念；different 寫明兩者各指什麼。

只回覆一個 JSON 物件，每項一個裁決，以項之編號對應，不要任何其他說明文字，格式：
{"checks":[{"index":1,"verdict":"same","reason":"..."},{"index":2,"verdict":"different","reason":"..."},{"index":3,"verdict":"unsure","reason":"..."}]}

${blocks}`
    }

    /**
     * 自狀態渲染核心 md(純函數:時刻取自狀態,同一狀態與同一出處判定渲染逐字相同)。
     *   外來文字放進一列者(標題、清單項、段落)壓成單行(lineOf),參數表以 wsemi 之 mdTable 組表——值內之換行不生假章、假項、斷列;
     *   外來文字位於區塊起首者(本質、相關概念)另跳脫起首之區塊語法(mdBlockTextOf;只改渲染)——其餘清單項目之外來文字皆在程式之前綴(條目編號、欄名)之後
     *
     * @param {Object} state 輸入核心狀態
     * @param {Object} [ctx={}] 輸入 { notesById:Map(筆記 id → 記錄,供「提煉自」之標題與來源、語氣標記之內容類型),
     *   noTopOf:(筆記 id) => Boolean(該篇是否自承無最高證據等級之要件;推定之判準,見檔頭【語氣標記】——詞彙表給了推定詞時必給) }
     * @returns {Object} 回傳 { front, body }
     * @throws {Error} 詞彙表給了推定詞(presumedBasis)而 ctx.noTopOf 非函數時拋出(不可靜默不推定)
     */
    function renderState(state, ctx = {}) {
        const s = state || {}
        const notesById = ctx?.notesById instanceof Map ? ctx.notesById : new Map()
        if (presumed && typeof ctx?.noTopOf !== 'function') throw new Error(`renderState 需要 ctx.noTopOf(筆記 id) => Boolean：詞彙表之推定詞（presumedBasis「${presumed}」）已設，推定須知各出處筆記是否自承無最高證據等級之要件`)
        const noTopOf = typeof ctx?.noTopOf === 'function' ? ctx.noTopOf : () => false
        const TERM = new Set(TERMINAL_STATUSES)
        // 出處已撤:一律只列存活出處;失撐主張移至「出處已撤之條目」節、爭議方／參數／問題就地標示(皆為衍生,還原即回復)
        const W = withdrawnOf(s)
        const un = unsupportedOf(s)
        const alive = (ids) => (ids || []).filter((id) => !W.has(id))
        const live = (s.claims || []).filter((c) => !TERM.has(c.status) && !un.items.has(c.id))
        // 隔離(出處支持未能判定;檢定標準 ES9 存量)另立一節,不混入出處已撤
        const lost = (s.claims || []).filter((c) => !TERM.has(c.status) && un.items.has(c.id) && !un.held.has(c.id))
        const heldList = (s.claims || []).filter((c) => !TERM.has(c.status) && un.held.has(c.id))
        const lv = (x) => lineOf(x?.evidence?.level) || UNASSESSED
        const claimOf = new Map((s.claims || []).map((c) => [c.id, c]))
        const src = (ids0) => {
            const ids = alive(ids0)
            const list = ids.slice(0, 3).map((id) => `[[${id}]]`)
            return list.length ? `${list.join('、')}${ids.length > 3 ? ` 等 ${ids.length} 篇` : ''}` : '（無）'
        }
        const goneTitles = (ids) => (ids || []).filter((id) => W.has(id)).map((id) => lineOf(s.withdrawn[id]?.title) || id)
        const claimLine = (c) => {
            const meta = [lv(c) === UNASSESSED ? '證據未評估' : `證據${lv(c)}`, c.status === 'contested' ? '有爭議' : ''].filter(Boolean).join('｜')
            const lines = [`- 〔${c.id}〕${weakOf(c)}${lineOf(c.text)}${claimMark(c, notesById, noTopOf)}（${meta}）`]
            if ((c.conditions || []).length) lines.push(`  - 條件：${c.conditions.map(lineOf).join('；')}`)
            if ((c.pros || []).length) lines.push(`  - 利：${c.pros.map(lineOf).join('；')}`)
            if ((c.cons || []).length) lines.push(`  - 弊：${c.cons.map(lineOf).join('；')}`)
            if (c.period) lines.push(`  - 期間：${lineOf(c.period)}`)
            if (c.critique) lines.push(`  - 銳評：${lineOf(c.critique)}`)
            // 出處排除集(⑳;ES9 判受支持而兩席皆未列為支持之出處):不列為出處、不計證據,另註篇數(可追溯於狀態檔)
            const ex = excludedSourcesOf(s, c.id)
            const exNote = ex.size ? `（另 ${ex.size} 篇經出處覆核判不支持此主張，不列為出處）` : ''
            const own = supportingSourcesOf(c, s, W)
            lines.push(un.held.has(c.id) ? `  - 出處：${src(own)}${exNote}（出處支持覆核未能判定：${lineOf(s.held?.[c.id]?.why) || '—'}）` : (un.items.has(c.id) ? `  - 出處已撤：${goneTitles(c.sources).join('、')}（筆記已刪除；待以新出處確認或撤回）` : `  - 出處：${src(own)}${exNote}`))
            return lines.join('\n')
        }
        const kindSection = (kind) => {
            const list = live.filter((c) => c.kind === kind)
            if (!list.length) return ''
            const facets = [...new Set(list.map((c) => lineOf(c.facet)))]
            const out = [`## ${KIND_LABELS[kind] || kind}`, '']
            for (const f of facets) {
                if (f) out.push(`### ${f}`, '')
                out.push(list.filter((c) => lineOf(c.facet) === f).map(claimLine).join('\n'), '')
            }
            return out.join('\n').trim()
        }
        const params = (s.parameters || []).filter((p) => !TERM.has(p.status))
        const CT = CORE_SECTION_TITLES
        const paramTable = params.length
            ? [`## ${CT.parameters}`, '', mdTable(['編號', '參數', '值／區間', '條件', '期間', '證據', '出處'],
                params.map((p) => [p.id, p.name, `${lineOf(p.value)}${p.snapshot ? '（時點值）' : ''}`, p.conditions, p.period, lv(p), un.items.has(p.id) ? '（出處已撤）' : src(p.sources)]))].join('\n')
            : ''
        const disputes = (s.disputes || []).filter((d) => d.status !== 'retracted')
        // 各方之出處＝直接出處 ∪ 所引主張之出處(只引既有主張之一方不顯示「（無）」)
        const claimSrc = new Map((s.claims || []).map((c) => [c.id, c.sources || []]))
        const sideSrc = (sd) => [...new Set([...(sd.sources || []), ...(sd.claims || []).flatMap((cid) => claimSrc.get(cid) || [])])]
        const disputeSec = disputes.length
            ? [`## ${CT.disputes}`, '', ...disputes.map((d) => [
                `- 〔${d.id}〕${lineOf(d.question)}（${d.status === 'resolved' ? '已解決' : '未解決'}）`,
                ...(d.sides || []).map((sd, k) => `  - 第${k + 1}方：${weakOf(sd)}${lineOf(sd.position)}${sideMark(sd, claimOf, notesById, noTopOf)}${(sd.conditions || []).length ? `（條件：${sd.conditions.map(lineOf).join('；')}）` : ''}｜證據${lineOf(sd.evidence?.level) || UNASSESSED}${(sd.claims || []).length ? `｜依〔${sd.claims.join('〕〔')}〕` : ''}｜${un.sides.get(d.id)?.has(k) ? '出處已撤（筆記已刪除）' : `出處：${src(sideSrc(sd))}`}`),
                ...(d.note ? [`  - 註：${lineOf(d.note)}`] : []),
                // 終審存疑(未解決者常駐):終審認為兩方可能非對立而未移除,待提煉或整併以拆解處理或維持;
                //   檢定標準 ES14 之兩席覆核判為真對立者加註(存疑結案;判非對立者已拆解,不在此節)
                ...(d.status === 'open' && isobj(d.doubt) ? [`  - 終審存疑（v${d.doubt.version}${d.doubt.count > 1 ? `，累計 ${d.doubt.count} 次` : ''}；${lineOf(d.doubt.reason)}）：${lineOf(d.doubt.note)}${doubtCheckedOf(s, d) ? `；兩席覆核（v${s.doubtChecks[d.id].version}）：真對立——${lineOf(s.doubtChecks[d.id].reason) || '（未附說明）'}` : ''}`] : []),
            ].join('\n'))].join('\n')
            : ''
        const qs = (s.questions || []).filter((q) => q.status === 'open')
        const gone = [...(s.claims || []), ...(s.parameters || []), ...(s.disputes || []), ...(s.questions || [])].filter((x) => TERM.has(x.status))
        // 拆解之爭議(非對立):各方之內容在主張裡,列出主張編號供追溯
        const dissolvedLine = (x) => `- 〔${x.id}〕已拆解（非對立：${lineOf(x.statusNote)}；各方見〔${[...new Set((x.sides || []).flatMap((sd) => sd.claims || []))].join('〕〔')}〕）：${lineOf(x.question)}`
        const PENDING_VERB = { retract: '撤回', supersede: '取代', merge: '合併', dispute_dissolve: '拆解', add: '新增', dispute_add: '立爭議', param_add: '新增參數', question_add: '新增問題', revise: '改寫', confirm: '確認', contest: '列入爭議' }
        const history = [
            ...gone.map((x) => (x.status === 'retracted'
                ? (x.retractReason === DISSOLVED_RETRACT_REASON && isarr(x.sides) ? dissolvedLine(x) : `- 〔${x.id}〕已撤回（${lineOf(x.retractReason)}${x.mergedInto ? `，併入〔${x.mergedInto}〕` : ''}）：${lineOf(x.text || x.name || x.question)}`)
                : `- 〔${x.id}〕已取代${x.supersededBy ? `（由〔${x.supersededBy}〕）` : ''}：${lineOf(x.text || x.name)}｜理由：${lineOf(x.statusNote)}${x.validPeriod ? `｜舊觀點成立期間：${lineOf(x.validPeriod)}` : ''}`)),
            // 已結案之待解問題亦留痕:文字中之〔Q〕引用在本文可找到,答案與出處不隨結案消失
            ...(s.questions || []).filter((q) => q.status === 'resolved').map((q) => `- 〔${q.id}〕已結案：${lineOf(q.text)}｜${lineOf(q.resolution)}`),
            ...(s.pendingReview || []).map((e) => `- 待審：〔${lineOf(e.op.id || e.op.into || e.op.ref)}〕擬${lineOf(PENDING_VERB[e.op.op] || e.op.op)}${e.op.by ? `（由〔${lineOf(e.op.by)}〕）` : ''}：${lineOf(e.op.reason || e.reason)}`),
            ...(s.essenceHistory || []).map((e) => `- 先前之本質（v${e.version}）：${lineOf(e.text)}`),
        ]
        const used = [...citedNotesOf(s)]
        const usedLines = used.slice(0, 30).map((id) => {
            const n = notesById.get(id)
            return `- [[${id}]]${n ? ` ${lineOf(n.title)}（${lineOf(n.sourceName)}）` : ''}`
        })
        // 本質待重寫須呈現給讀者(否則讀者以為本質仍綜合現行主張):所引主張被取代／撤回(stale,持久)或出處已撤(衍生)
        const lostEss = essenceLostOf(s, un)
        const staleNote = [
            isobj(s.essence?.stale) ? `所引〔${lineOf(s.essence.stale.from)}〕已於 v${s.essence.stale.version} 被取代或撤回` : '',
            lostEss.length ? `所引〔${lostEss.join('〕〔')}〕之出處已撤` : '',
        ].filter(Boolean).join('；')
        const essence = s.essence?.text
            ? `${mdBlockTextOf(s.essence.text)}${(s.essence.claims || []).length ? `（依〔${s.essence.claims.join('〕〔')}〕）` : ''}${staleNote ? `\n\n> 本質待重寫：${staleNote}。` : ''}`
            : '（尚未歸納）'
        const contested = live.filter((c) => c.status === 'contested').length
        const lostSec = lost.length
            ? [`## ${CT.lost}`, '', '以下條目之出處筆記已被刪除；在以新出處確認或撤回前，不宜引用。', '', lost.map(claimLine).join('\n')].join('\n')
            : ''
        const heldSec = heldList.length
            ? [`## ${CT.held}`, '', '以下條目經兩席覆核仍無法判定是否受所引出處支持，已移出有效條目、待使用者判讀；判讀前不宜引用。', '', heldList.map(claimLine).join('\n')].join('\n')
            : ''
        const body = [
            `# 核心知識：${lineOf(s.concept)}`,
            '',
            `> v${s.version}｜有效主張 ${live.length} 條（有爭議 ${contested}）${lost.length ? `｜出處已撤 ${lost.length} 條` : ''}${heldList.length ? `｜待判 ${heldList.length} 條` : ''}｜依據 ${used.length} 篇｜更新 ${s.updatedAt || '—'}`,
            '',
            `## ${CT.essence}\n\n${essence}`,
            kindSection('principle'),
            kindSection('rule'),
            paramTable,
            kindSection('pitfall'),
            disputeSec,
            kindSection('temporal'),
            ...claimKinds.filter((k) => !KIND_LABELS[k]).map(kindSection),
            lostSec,
            heldSec,
            qs.length ? [`## ${CT.questions}`, '', ...qs.map((q) => `- 〔${q.id}〕${lineOf(q.text)}${un.items.has(q.id) ? '（出處已撤）' : ''}`)].join('\n') : '',
            (s.related || []).length ? [`## ${CT.related}`, '', ...s.related.map((r) => `- ${mdBlockTextOf(r)}`)].join('\n') : '',
            history.length ? [`## ${CT.history}`, '', ...history].join('\n') : '',
            used.length ? [`## ${CT.sources}`, '', ...usedLines, ...(used.length > 30 ? [`- …共 ${used.length} 篇（完整清單在核心狀態檔）`] : [])].join('\n') : '',
        ].filter(Boolean).join('\n\n')
        return { front: { title: `核心知識：${lineOf(s.concept)}`, related_concepts: (s.related || []).slice(0, 8).map(lineOf) }, body }
    }

    // ── 對外之提示詞:有覆寫者交覆寫函數(opt.prompts),否則用內建;覆寫之回傳於呼叫期檢查(見 EXTRACT_PROMPT_SIGS)──

    /**
     * 可覆寫之成員(抓取套件之 overridablePrompt):未覆寫即內建函數本身;覆寫者收原參數(經與內建同一之正規化)＋末參數 ctx,回傳經檢查
     *
     * @param {String} key 輸入 opt.prompts 之鍵
     * @param {Function} builtin 輸入內建函數(即 ctx.defaultPrompt)
     * @param {Function} check 輸入回傳之檢查 (值, 鍵) => 值(不合即拋)
     * @param {Function} [norm] 輸入原參數之正規化 (...原參數) => 參數陣列,未給即原樣
     * @returns {Function} 回傳與內建同參數之函數
     */
    const overridable = (key, builtin, check, norm) => overridablePrompt(custom, key, builtin, { check, norm, ctxOf })
    const listArg = (xs) => [isarr(xs) ? xs : []]
    // 整合、審計、修訂之內建實作(domain/prompts)之稱呼:一律帶入本 domain 之 kb(與其他各步同一稱呼;內建、覆寫與覆寫所取之 defaultPrompt 皆收到同一 ctx.kb)
    const withKb = (ctx) => [{ ...(isobj(ctx) ? ctx : {}), kb }]
    const kbBuiltin = (fn) => (ctx) => fn(...withKb(ctx))

    return {
        kb, // 知識庫稱呼(vocab.kbLabel／domain):各步之提示詞同一稱呼
        claimKinds,
        limits,
        rules,
        evidence: makeEvidence({ levels, caps: vocab.evidenceCaps, basisCaps: vocab.basisCaps, selfLimit: vocab.selfLimitPhrases }),
        weakEvidence: g.weakEvidence, // 弱證據之說法(規則「…的參數須在 conditions 註明此限制」;檢定標準 ES13 亦認之為限制語)
        evidenceRule: vocab.evidenceRule, // 最高證據等級之要件(推定之判準;呼叫端據以供給 renderState 之 ctx.noTopOf)
        toneOf,
        noteDigest,
        contentKeyVersion: CONTENT_KEY_VERSION, // 內容鍵版本(noteDigest 之 contentKey;換版即重設基準)
        buildRecheckText: overridable('recheckText', buildRecheckText, maybeEmptyTextOf, (items, o) => [isarr(items) ? items : [], isobj(o) ? o : {}]), // 重審段(只在有重審筆記時出現)
        withdrawnRule: overridable('withdrawnRule', withdrawnRule, ruleOrNullOf, () => []), // 條件規則(只在有出處已撤之條目時加入)
        buildProposePrompt: overridable('propose', buildProposePrompt, promptTextOf),
        buildIntegratePrompt: overridable('integrate', kbBuiltin(buildIntegratePrompt), promptTextOf, withKb), // 稱呼取本 domain 之 kb(閉包;呼叫端不另給)
        buildAuditPrompt: overridable('audit', kbBuiltin(buildAuditPrompt), promptTextOf, withKb),
        buildRevisePrompt: overridable('revise', kbBuiltin(buildRevisePrompt), promptTextOf, withKb),
        buildReviewPrompt: overridable('review', buildReviewPrompt, promptTextOf),
        buildAcceptAppendix: overridable('acceptAppendix', buildAcceptAppendix, maybeEmptyTextOf),
        buildConsolidatePrompt: overridable('consolidate', buildConsolidatePrompt, promptTextOf),
        buildEssencePrompt: overridable('essence', buildEssencePrompt, promptTextOf), // 本質專步(檢定標準 ES6)
        buildSupportCheckPrompt: overridable('supportCheck', buildSupportCheckPrompt, promptTextOf), // 出處支持覆核(檢定標準 ES9;新進與存量)
        buildSupportRevisePrompt: overridable('supportRevise', buildSupportRevisePrompt, promptTextOf), // 依出處收斂措辭之修訂(ES9 之語氣超出證據)
        buildOrphanCheckPrompt: overridable('orphanCheck', buildOrphanCheckPrompt, promptTextOf), // 失撐主張找支持(檢定標準 ES8)
        buildDisputeCheckPrompt: overridable('disputeCheck', buildDisputeCheckPrompt, promptTextOf), // 爭議覆核(檢定標準 ES14)
        buildSynonymProposePrompt: overridable('synonymPropose', buildSynonymProposePrompt, promptTextOf, listArg), // 同義核心之提議(檢定標準 ES11)
        buildSynonymCheckPrompt: overridable('synonymCheck', buildSynonymCheckPrompt, promptTextOf, listArg), // 同義核心之覆核(檢定標準 ES11)
        renderState,
        renderTwinRedirect: twinRedirectBodyOf, // 分身轉址頁之本文(內建版型)
    }
}


export default createExtractDomain
