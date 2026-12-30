# 規則帳本 — 選項之嚴格讀取、時刻與編號之讀法、狀態檔驗形、總組裝之副作用（EXT-44～47、EXT-50；w-knowledge-extract）

> **路徑基準**：原始碼在 `src/`，本檔所列檔案路徑除已標 `src/`、`test/` 者外皆相對 `src/`。現況以 `../state/state.md` 為準。

## EXT-44 決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效即拋

- **規則**：這些鍵給錯時若退回預設，會處理呼叫端沒有要求之範圍（`ids` 不是陣列而處理全部、`dryRun:'true'` 而真的執行），或使該停者不停、該取鎖者不取。故：①給了而無效一律拋 `invalid opt.<鍵>: must be <種類>`（不含傳入之值），且先於任何讀寫與任何 AI 呼叫；②未給（`undefined`、`null`）才用預設；整數收數字字串；③選取之鍵（`only`、`stds`、`ids`）之空陣列＝一項都不選；④會讀寫資料之入口含不認得之鍵即拋（打錯之鍵使正名鍵維持預設，後果同①）；⑤`opt` 給了而非一般物件亦拋；⑥必要之陣列與字串（位置參數 `rows`、`ids`、`at`，或計畫之 `items`）沒有預設可用，未給亦拋——當成空的會回「0 件、沒有錯誤」；⑦會接進檔名之時戳（`stamp`、時鐘之 `stamp8()`）須為單一檔名、至多 64 字，於任何寫入前驗：不合者若到改名時才失敗，意圖已寫而停在半途。
- **寫法**：只在 `core/extractOptions.mjs` 一處（內部共用件；判定取 wsemi `getOptReader` 之嚴格讀取）：`strictReader(函數名, opt, 名稱, 可用鍵)` 建讀取器，`countOf`、`boolOf`、`funOf`、`estrOf`、`strListOf`、`stampOf` 讀各種類；位置參數與必要之欄位用 `arrArg`、`strListArg`、`estrArg`，時鐘之時戳用 `fileStampArg`；取鎖之兩鍵一律 `ops/opLock.lockOptOf`。各鍵於函數之首一次讀畢，其後不再讀 `opt.<鍵>`。

| 入口 | 可用鍵之常數 | 嚴格讀取之鍵 | 由他處檢查之鍵 |
|---|---|---|---|
| `standards/audit.auditExtractStandards` | `AUDIT_OPT_KEYS`、`DISPUTE_OPT_KEYS` | `only`、`material`、`materialOf`、`onNote`、`maxIds`、`disputeCheck`（內層 `minVersions`、`waitDays`）、`nowMs` | 無 |
| `standards/stockFix.planCoreStockFix` | `PLAN_OPT_KEYS` | `stds`、`ids`、`limit`、`material` | `at`（時刻，EXT-41） |
| `standards/stockFix.applyCoreStockFix` | `APPLY_OPT_KEYS` | `material`、`ledgerFile`；`plan` 之 `items`、`unfixable`、`resolvable`（至少一種） | `at`（時刻）、`stamp`（輪次，14 碼）、`onRow`（逐列之回呼；拋錯列 `errors`、不影響處置） |
| `standards/stockFix.rollbackCoreStockFix` | `UNDO_OPT_KEYS` | `acceptCurrent`、`ledgerFile`；`rows` | `at`（時刻） |
| `standards/stockFix.readCoreStockLedger` | `LEDGER_OPT_KEYS` | 無 | `since`、`at`、`allowBad`（抓取套件之讀帳件驗） |
| `standards/stockFix.verifyCoreStockChain` | 無選項 | `rows` | 無 |
| `standards/coreStockFix.coreFixOf` | 不檢查未知鍵（`ctx` 由呼叫端組） | `stds` | `locale`、`produced` |
| `ops/regenCore` | `REGEN_OPT_KEYS` | `lockFile`、`staleMs`、`stamp`（檔名）、`by`、`dryRun` | `dirs`（必給）、`domain`（可給而不讀：供與 `rollbackCore` 共用選項之呼叫端）、`clock`（所給之值於取鎖前驗，見下） |
| `ops/rollbackCore` | `ROLLBACK_OPT_KEYS` | 同上 | `dirs`、`domain`（必給）、`toVersion`（收數字字串；無效者以拒絕碼回報）、`clock`（同上） |
| `ops/reviveClaims` | `REVIVE_OPT_KEYS` | `ids`、`lockFile`、`staleMs` | `core`、`by`、`ruling`（必給）、`stamp`（輪次，14 碼；取鎖前驗）；`deps.clock` 之值於取鎖前驗，見下 |
| `stores/rebaseline.requestRebaseline` | `REBASELINE_OPT_KEYS` | `by`；`ids`、`at` | 無 |
| `stores/rebaseline` 之 `cancelRebaseline`、`rebaselineDone` | 無選項 | `ids` | 無 |
| `stores/regenIntent.writeRegenIntents` | 無選項 | `data.cores`（物件；要清空者明給 `{ cores: {} }`） | 無 |
| `extractRuntime.createExtractRuntime` | `RUNTIME_OPT_KEYS` | `cfg` 為一般物件、`vocab` | `prompts`、`domains`、`relateDomain`（各有自己之檢查） |
| `domain/extractDomain.createExtractDomain` | `DOMAIN_OPT_KEYS` | `limits`（內層之鍵限 `DEFAULT_LIMITS`，值為正數） | `vocab`、`prompts`、`locale`（各有自己之檢查） |
| `stages/extractStage.stageExtract` | 不檢查未知鍵（與他階段共用同一選項物件） | `minNotes`、`notesPerTarget`、`parallel`、`minRemainingMs`、`categoryFallback`、`shouldStop`、`deadline`；建立時即驗 | 無 |
| `stages/extractChain.mwSelectNotes` | 同上 | `notesPerTarget`；建立時即驗 | 無 |

- **維運函數之時鐘：先驗再取鎖**（`ops/opLock.opClockOf`）：參數有錯須一律拋出，而不是管線執行中時回「持鎖中」、又已動過鎖檔。時刻須於取鎖之後才取——它用以分辨待判之登錄在該次維運之前或之後，取自等鎖之前者會早於管線最後一次登錄——故取鎖前試取一次只驗形式、不用其值，取鎖後另取所用之值，兩次同一判準。預演不取寫入時刻，亦不驗時鐘。持鎖之函數全集（`git grep --untracked -nE "return runInOpLock\(" -- src` → 3）：

| 函數 | 取鎖前所驗（依序） | 取鎖後 |
|---|---|---|
| `ops/regenCore` | 集合與 `dirs`；選項（`lockFile`、`staleMs`、`dryRun`、`stamp`、`by`、不認得之鍵）；非預演者 `iso8()`、`stamp8()` | 另取兩值，記意圖之前；預演只於須顯示封存檔名時試取 `stamp8()`，取不到為空字串並寫於 `messages`，不拋 |
| `ops/rollbackCore` | 集合、`dirs`、`domain`；選項（同上，另 `toVersion` 記為拒絕碼）；非預演者 `iso8()`、`stamp8()` 與產出鏈之組成（`Z`、毫秒由此拒） | 另取，封存複本或結案續作之前；預演不取 |
| `ops/reviveClaims` | 集合、`dirs`、`domain`、`core`；選項（`lockFile`、`staleMs`、`ids`、不認得之鍵）；`by`、`ruling`；`iso8()` 與產出鏈之組成（`opt.stamp` 由此拒）、`stamp8()` | 另取，任何寫入之前（無預演） |

  `stores/regenIntent` 等不取鎖之件不在此列。新增持鎖之維運函數者，於上表加一列，並於 `unit-extract-resume`〈④〉加「持鎖中而時鐘無效亦拋、鎖檔不變」之案。
- 盤點（註解列不計）：`git grep -nF "strictReader(" -- src` → 定義 1、呼叫 18（`auditExtractStandards`、`createExtractDomain` 有內外兩層，`applyCoreStockFix` 另讀計畫，`createExtractRuntime` 另讀 `cfg`）；`git grep -nE "_OPT_KEYS = " -- src` → 12（另 `coreVersionsByProvenance` 之 `OPT_KEYS`，EXT-40）。新增可用鍵者須同時歸類於 `unit-extract-options` 之 `ENTRIES`，未歸類即紅。
- **刻意不套**（值取自已解析之設定，或無效時退回設定預設而不是「全部」；皆不直接寫入）：`stores/conceptSelection` 之 `pickConcepts`、`pickCategories`、`orphanNotes`（`minNotes`、`minPending`、`minGain`、`maxWaitDays`、`notesPerTarget`、`catchup`、`graceDays`、`now`）、`selectNotes`（`limit`、`sourceCap`、`newestShare`、`levels`）、`extractStuckOf` 之 `min`、`stateDigest` 之 `indexLen`／`allDoubts`、`disputeDueOf`、`runSynonymStep` 與 `runPending` 之 `maxTries`、`runPass` 之 `promptBudget`。`opt` 非一般物件而改用空物件者亦只剩不寫入、只供程式內部呼叫之件：`resolveExtractDirs` 之 `extra`（JSDoc 載明）、`extractDomain` 內之 `defaultRules`（`limits` 由工廠交已檢核者）、`stateDigest`、`noteSelection`、`conceptSelection` 之純函數。設定鍵本身之型別由 `resolveExtractSettings` 驗。
- 測試：`unit-extract-options`（全部入口 × 全部鍵 × 該種類之無效值，以一讀即拋之集合替身證明先於讀寫；不認得之鍵；空陣列；未給；位置參數與必要之欄位；檔名時戳）、`unit-extract-resume`〈④〉（時戳與時鐘值先於寫入）、`unit-extract-stage`、`unit-extract-stockfix`、`unit-extract-audit`。

## EXT-46 兩個時刻之先後換成毫秒再比

- **規則**：時刻字串可能帶不同時差（筆記取自各上游、時鐘由使用端給），字串之大小不等於先後。比較兩個時刻一律用 `core/readValues.cmpTime(a, b)`（換算取抓取套件之 `msOfTimeTZ`）：兩者皆可換算者比毫秒；一方不可換算（空、只給日期、不帶時差）者視為較舊；皆不可換算者比字面。不得直接以 `msOfTimeTZ` 之結果作 `<=` 比較而不處理 `NaN`：比較恆為假，等於悄悄走了另一個分支。
- 站點全集（`git grep --untracked -nF "cmpTime(" -- src`，註解列與定義不計，10）與不可換算者之去處：

| 站點 | 比較何者 | 不可換算者 |
|---|---|---|
| `stores/coreIndex.primaryOrder` 之同鍵主從（`stores/conceptSelection.coreForKey` 取用之） | `updatedAt`，新者為主 | 不為主 |
| `stores/noteSelection` 之選篇次序、最新保留（2） | `createdAt` | 排在最舊端；不占最新保留之格 |
| `stores/stateDigest` 之終審存疑 | 存疑時刻不早於前次提煉者列出 | 存疑時刻不可換算而前次提煉可換算者不列；反之列出 |
| `stages/extractSteps` 之待審專步次序 | 前次處理時刻，舊者先 | 先處理（未處理過者亦為空） |
| `standards/recheck`（3） | 衝突事件之最後一筆、兩端皆被引用時之呈現端、重審項由舊到新 | 不為最後一筆；另一端呈現；先重審 |
| `standards/disputeCheck` 之豁免 | 存疑時刻不晚於豁免者仍屬豁免 | 存疑時刻不可換算者視為較早，仍屬豁免；豁免時刻不可換算者不屬豁免 |
| `workflow/relationContext` 之關聯脈絡 | 新者先列 | 排在最後 |

- **用於排序者一律有末位鍵**（id 或鍵；6 列：`coreIndex`、`noteSelection` 2、`extractSteps`、`recheck.pickRecheck`〔全部理由於同一理由內皆依時刻、再依筆記 id；理由之先後為 `PICK_ORDER`〕、`relationContext`；`ops/opTarget` 之未完成者之先後取抓取套件之 `resendTargetOf`，同此規則）：同一瞬間者之次序由 id 定，不隨輸入之次序——取前 N 項時，次序不定即取捨不定。其餘 4 列非排序，不需：`stateDigest`、`disputeCheck` 為門檻；`recheck` 之「最後一筆」同時刻取帳內後者，「呈現端」同時刻取邊之起點。
- 以 `msOfTimeTZ` 直接比者 2 站，皆另計不可換算之件數並寫明：`ops/rollbackCore` 續作之待判（判定在 `ops/opTarget`）（維持未結，記於 `messages`）、`ops/reviveClaims` 續作之待判（維持未結，記於 `errors`）。
- **刻意不套**：讀本套件自寫欄位或內部時鐘值以算「相隔幾天」之 `Date.parse`（EXT-41〈刻意不收〉），不是兩個來源之先後；無效者之處置各站已寫（`Number.isFinite` 篩）。
- 測試：`unit-extract-values`（各站各一案，時差相異而字面次序相反；不可換算者）、`unit-extract-resume`〈④〉〈⑤〉（續作之待判）。

## EXT-50 總組裝:全部檢核通過才改行程共用之設定;管線與維運同用一份 domain

- **概念鍵之折疊為行程共用**（抓取套件 `setConceptFold`；〈模組私有標記之單例〉，見 `rulebook_general.md`；四套件同一份），不為各實例持有。故 `createKnowledgeExtract`、`createExtractRuntime` 於自己之全部檢核通過後才套用：建構失敗者不得改到既有實例所用之設定。總組裝在執行期件之後另有檢核，經內部鍵 `core/extractOptions.DEFER_FOLD`（Symbol，不屬公開選項）把套用延到最後；他總組裝直接呼叫 `createExtractRuntime` 者於其返回前即已套用。`conceptFold` 本身之型別仍於原處先驗，拋錯之先後不變。
  - 限制：同一行程只能有一組折疊，後建構者之設定對先前之實例同樣生效（README §19）。自訂折疊函數於登錄別名時自行拋錯者，仍可能已改到既有設定（套用在抓取套件內一次完成，本套件無從先驗）。
  - 盤點：`git grep --untracked -nE "applyConceptFold\(|DEFER_FOLD" -- src` → 套用只在 `extractRuntime` 一處，延後只在 `createKnowledgeExtract` 一處。
- **管線與 `info()`、符合度掃描、維運函數須用同一份 domain**：`cfg.stageOpts.extract.domain` 只換掉管線那一份，核心以此寫、以彼判，故給了即拋並指向 `cfg.domains.extract`。自組子階段（`stageExtract`、`createExtractObject`）之 `opt.domain` 不在此限：由組裝者自負一致。
- 測試：`unit-extract-assembly`（建構失敗各情形後概念鍵不變、成功者照舊套用、`stageOpts.extract.domain` 即拋、`info()` 與管線同一份）。

## EXT-47 模型所給之編號、物件與內部參數之讀法

- **編號**：模型常把編號寫成 `"0"`；只認 `Number.isInteger` 者把它當成沒給，該項裁決靜默不生效。模型所給之 `i` 一律經 `core/readValues.intOr(值, 預設, 下限)`（判定取 wsemi `iseint`，回數字）；其後之對映、範圍檢查與輸出皆用轉後之值。站點：`workflow/verdicts.applyVerdicts`、`workflow/reviewGuards.gateVerdicts`。判定小組之 `standards/panelVotes` 之 `index` 刻意維持只收整數（既定規則：字串、小數、缺之皆為缺票；放寬會改變小組成立與否與席位評比之計分，由 `unit-extract-aicall` 釘住）；`_i` 為程式所加，不在此列。
- **同一操作之兩份裁決是否相同**：用抓取套件之 `sameValue`（鍵序不影響），不以 `JSON.stringify` 之字面。
- **物件**：模型所給之操作、`fields`、裁決、爭議之各方須為一般物件，以 wsemi `isPlainObj` 判；`isobj` 或 `typeof x === 'object'` 收下陣列，成為沒有內容之操作往下傳。站點（`git grep --untracked -nE "isPlainObj\(" -- src/standards src/workflow`，註解列不計）：`standards/parse`、`standards/opGuards`、`standards/conflictDisposition`、`workflow/{pending,candidates,reviewGuards}`。讀程式自產之物件者仍用 `isobj`。
- **內部函數之數值參數**（分頁上限、每輪件數、門檻）：無效或未給時用具名之預設，不得成為不分頁、0 件或門檻恆成立；經 `intOr`／`numOr`。站點：`standards/{supportCheck,orphanCheck,disputeCheck,supportRevise}` 之分頁上限、`workflow/aiCall` 之最短時間、`standards/recheck`（`slots`、`minConflict`、`waitDays`）、`standards/supportStock.pickStock`、`workflow/relationContext` 之列數上限。對外入口之選項不適用本條，依 EXT-44 即拋。
- **另存與封存之檔名**：同一時戳已有同名者一律加序號，經 `core/uniquePath.uniquePathOf`（`ops/regenCore` 之 md 封存、`stores/coreStore` 之狀態檔封存與手改副本）——不以後一份覆寫前一份；手改副本與既有者內容相同時沿用（中斷後以同一時戳重跑，不另存）。既有之檔讀不到者即拋，不以該名寫入。
- **讀入之 JSON 檔**：狀態檔開頭之 BOM 去除一個再解析（以文字編輯器另存者）；寫帳檔之 `saveLedgerJson` 遇不能以 JSON 表示之值（`undefined`、函數、BigInt、循環參照）一律拋同一訊息，原錯誤放 `cause`，不寫出壞檔。
- 測試：`unit-extract-values`（上列各項）、`unit-extract-workflow`、`unit-extract-support`、`unit-extract-orphan`。

## EXT-45 狀態檔於載入時嚴格驗形

- **規則**：渲染、狀態摘要、不變式與各流程實際讀取之欄位，其型別皆列於 `stores/stateShape.STATE_SHAPE` 一表；`normalizeState` 於載入時逐欄核對，不合者為壞檔（以上一版還原、隔離，EXT-25），錯誤訊息指出欄位路徑（至多列三處）。型別錯而放過者，會在渲染時拋錯、印成 `[object Object]`，或使比對悄悄落空。
- 自由文字收字串與數字；當成鍵或列舉者、文字清單之元素只收字串；缺鍵與 `null` 視為空（較舊之狀態檔缺後加之鍵）；列舉之值不驗。
- **待審操作**之 `op` 為模型所給：寫入狀態前其呈現欄位以 `pendingOpTextsOf` 轉為文字，內容欄於裁決時由套用端正規化。
- 新增讀取之欄位須同時列入本表。盤點：`git grep -nF "stateShapeProblems(" -- src` → 定義 1、呼叫 1（`coreState.normalizeState`）；`git grep -nF "pendingOpTextsOf(" -- src` → 定義 1、呼叫 1（`stores/coreDelta`）。
- 測試：`unit-extract-shape`（表上每一葉 × 每一種錯型別之值皆拒；記錄讀取路徑之替身跑渲染、摘要、不變式與各流程，所讀之內層欄位皆在表上）、`unit-core-state`。
