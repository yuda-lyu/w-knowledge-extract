# 規則帳本 — 外來文字（EXT-42；w-knowledge-extract）

> **路徑基準**：原始碼在 `src/`，本檔所列檔案路徑除已標 `src/`、`test/` 者外皆相對 `src/`。現況以 `../state/state.md` 為準。

- **EXT-42 外來文字之入庫、日誌，與放進核心 md、提示詞之寫法**：模型回覆、筆記與詞彙、使用者裁示、讀入之狀態檔所來之文字可能含換行、`|`、標籤、md 之區塊記號、未成對之代理碼元（半個字元）。值內之換行會使其後文字成為另一章、另一項、另一則意見或另一筆日誌；半個字元使資料庫整筆拒收。各種去處各有一種寫法，**皆只寫在 `core/textSafe.mjs` 一處**（內部共用件，不掛入入口；`unit-extract-entry` 守之），站點呼叫之，不自寫正則或跳脫：
  - **入庫**：①單列文字（待判之理由、檢核紀錄之理由、記錄之本質）一律 `intakeLineOf(值, 上限)`：補正半個字元 → 壓成單行 → 按字元截斷，三步之序固定（先截後補會把切開之半個字元補成替代字元）；②於入口一律 `wellFormedOf`：模型回覆（`workflow/aiCall` 兩出口）、讀入之狀態（`stores/coreState.normalizeState`）、寫入 `holds`／`checks`／`cores` 之每一筆（`intakeStoresOf(stores)` 包住集合，各寫入站點不必各自補正）、維運函數收到之使用者文字（`rollbackCore`、`regenCore` 之 `opt.by`；`reviveClaims` 之 `opt.by`、`opt.ruling` 皆為單列之欄位，經 `intakeLineOf` 而不設上限；直接寫進狀態檔與意圖檔，不經集合）；③起草者對衝突邊之宣告理由（`conflictDisposition.normalizeConflictDecl`）隨待判入庫，於正規化時即 `intakeLineOf`。
  - **表格**一律 wsemi 之 `mdTable`（自行壓行、跳脫 `|` 與標籤起首之 `<`、去頭尾之半形空格與 Tab）；該格須把 Tab、全形空格亦壓成一個空格者（「值／區間」）先經 `lineOf`。
  - **一列之文字**（標題、清單項、段落、`=== 出處 … ===` 之類標頭）一律 `lineOf(值)`（＝抓取套件 `oneline(值, null)`）。多值以「；」等相接者**逐項**壓行後才相接。
  - **位於 md 區塊起首之值**（段落或清單項之第一個字即為外來文字者）一律 `mdBlockTextOf(值)`：壓行後，起首為 `#`、`-`、`+`、`*`、`>`、編號加 `.` 或 `)`、圍欄、`|`、`===`、`---`、整行皆為減號（兩個者接在清單記號之後亦成分隔線）、HTML 標籤、連結定義（標籤內可有以反斜線跳脫之括號）而會成為區塊者加一個反斜線；`-5°C`、`#標籤`、`1.5 倍` 之類不動。只改渲染，狀態、記錄、提示詞皆為原文。
  - **frontmatter** 之外來值與正文同源，先 `lineOf` 再輸出；使用者自訂 domain 所回之 `front` 不改寫。
  - **截斷**一律抓取套件之 `cutAtChar(值, 上限)` 或 `intakeLineOf`，不論進資料庫、狀態檔、日誌、訊息或提示詞；`.slice`／`.substring` 只用於陣列、程式自產之字串（雜湊、時戳、編號）與只供比對者。
  - **日誌**一律由 `lineLogOf(log)` 包住 logger 本身，每則恰一列；各站點之字樣不變（日誌契約以字面掃描）。
  - **模型所給之物件**一律 `withoutProgramKeys`：底線起首之鍵為程式之加註（`_oid`、`_votes`、`_doubt`、`_hold`…），於 `standards/parse.normalizeDelta`、`workflow/reviewGuards.applyPatch` 之輸入處整份剝除，程式之加註皆於其後加；存疑之理由另於寫入狀態時驗其屬 `DOUBT_REASONS`。
  - **節錄與內容鍵**（`extractDomain.noteDigest`）取自同一份已壓行、去空項之欄位：各自處理時，只差空白之筆記會被當成內容變更，或節錄已變而鍵不變。
  - **取章內文**一律摘要套件之 `sectionBodyOf`，不自寫切章之正則，不直接用 `mdGetSections`（EXT-14）。

## 站點全集

盤點工具 `test/tools/textSites.mjs`（以語法樹走訪 `src/`；有「須處理」者離開碼 1；`--all` 逐筆印出檔、行、函數、歸類）。守門測試 `unit-extract-textsafe` ④ 核對「須處理者 0」與下列筆數：**增減站點即紅，逐一核過後連同本表改數**。

| 類 | 指令 → 站點數 | 歸類 |
|---|---|---|
| 日誌 | `node test/tools/textSites.mjs log` → 158 | 該站點所用之變數於同檔包裝 100；為函數參數而由已包裝之呼叫端傳入 58（`LOG_GIVEN` 逐檔、逐來源列傳入者；直接匯入 `standards/stockFix`、`bench/extractBench` 者之 logger 由呼叫者自備）；須處理 0 |
| 截字 | `node test/tools/textSites.mjs cut` → 138 | 陣列 101；程式自產之字串 32；只供比對 3；切點為標點 2；須處理 0（截外來文字者皆為 `cutAtChar`／`intakeLineOf`，不在此列） |
| 提示詞與 md 之插值 | `node test/tools/textSites.mjs interp` → 563 | 程式列舉、編號、已組成之段落 395；已壓行 158；只作內容鍵或去重鍵 3；`JSON.stringify` 2；刻意多行 5；須處理 0 |
| 核心 md 之清單項目 | `node test/tools/textSites.mjs item` → 23 | 標記之後為編號、連結或固定標籤者 22（值不在起首）；值在起首而經 `mdBlockTextOf` 者 1（相關概念）；須處理 0。值獨立成段者另有本質 1 處，亦經 `mdBlockTextOf`；分身轉址頁無清單 |
| md 之 frontmatter 欄位 | `node test/tools/textSites.mjs front` → 16 | 已壓行 4（`title`、`related_concepts`、核心與分身之 `concept`）；程式自產 9（編號、列舉、版次、筆記 id、時刻）；整份取自 `renderOf` 之寫檔 3；須處理 0 |
| 寫入集合 | `node test/tools/textSites.mjs write` → 23 | 該站點所用之變數於同檔包住 4；為函數參數而由已包住之呼叫端傳入 18（`WRITE_GIVEN` 逐檔、逐來源列）；只寫程式自產之值 1（筆記之 `extractedAt`）；須處理 0 |

日誌與寫入集合兩類逐站點沿作用域回溯其變數之來源（`originOf`）：同一檔內包裝過之變數與未包裝之變數並存者，後者照列為須處理。插值只看單一表示式：外來文字先存入區域變數再插值者不追蹤，由 `unit-extract-textsafe` ② 之逐葉替換涵蓋——輸入物件之每一個文字葉各代入含換行之值，輸出須與代入壓行後之值者相同（葉之全集由走訪取得，不手寫欄位清單）。

外來文字入庫之入口（三處，另單列文字之站點）：

- `workflow/aiCall`：`extractAiCall` 與 `extractFanout` 兩出口之解析結果；
- `stores/coreState.normalizeState`：讀入之狀態檔與 `.prev`；
- `intakeStoresOf`：`stages/extractStage`（提煉段全程）、`ops/{regenCore,rollbackCore,reviveClaims}`、`standards/stockFix`、`stores/coreProjection.coreWriterOf`。

盤點（行數，註解列不計）：`git grep -nE "mdTable\(" -- src` → 1；`git grep -nE "mdCell|\| --- \|" -- src` → 0；`git grep -nF ".replace(/\s+/g, ' ')" -- src` → 0；`git grep -nE '\$\{ctx\??\.concept' -- src` → 0（概念名未壓行即命中）；`git grep -n "sectionBodyOf(" -- src` → 1。

## 刻意不套

- 提示詞不跳脫 md 之區塊記號（模型須逐字照抄）；`renderRules` 之條文與筆記、出處之全文本可多行（標頭另起一列）。
- 以 `JSON.stringify` 放入提示詞者：換行已跳脫；U+2028／2029 不跳脫，但仍在引號之內。
- `domain/extractDomain.keyNorm`、`standards/panelVotes` 之裁決理由比對、`stores/contentCache.bodyHashOf` 為正規化（只作鍵或比對），不進輸出。
- 參數表之「參數」「條件」「期間」三欄：中間之 Tab、全形空格與連續空白保留（表格只壓含換行之空白段）。
- 本質以外之段落（免責、說明、統計列）為固定字樣起首，不經 `mdBlockTextOf`。

## 測試

`unit-extract-textsafe`（共用函數；逐葉替換 × 全部提示詞、核心 md、狀態摘要、筆記分節摘要、關聯脈絡、重審段；區塊起首 × 全部葉；frontmatter 往返；站點全集與判準自檢）、`unit-extract-domain`（md 與提示詞逐欄差分、章名全集、參數表、分面）、`unit-extract-prompts`、`unit-core-state`（元素形狀、載入補正、投影）、`unit-extract-workflow`（提示詞逐欄差分、程式專用鍵）、`unit-extract-assembly`（本質切在 emoji 中間之兩輪、帶半個字元之既有狀態）、`unit-extract-failpaths`（不收半個字元之集合下之全輪、日誌單行）、`unit-extract-orphan`／`-support`／`-dispute`／`-workflow`（截字各站點）、`unit-extract-stage`（既有 md 重寫一次）、`unit-extract-package`（自寫壓行為 0 處）。共用件：`test/tools/extractKit` 之 `WS_VARIANTS`、`LONG_VALUE`、`assertOneLined`、`assertCutAtChar`、`richCoreState`。
