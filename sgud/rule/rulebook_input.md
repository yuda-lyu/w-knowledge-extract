# 規則帳本 — 選項之嚴格讀取與狀態檔驗形（EXT-44、EXT-45；w-knowledge-extract）

> **路徑基準**：原始碼在 `src/`，本檔所列檔案路徑除已標 `src/`、`test/` 者外皆相對 `src/`。現況以 `../state/state.md` 為準。

## EXT-44 決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效即拋

- **規則**：這些鍵給錯時若退回預設，會處理呼叫端沒有要求之範圍（`ids` 不是陣列而處理全部、`dryRun:'true'` 而真的執行），或使該停者不停、該取鎖者不取。故：①給了而無效一律拋 `invalid opt.<鍵>: must be <種類>`（不含傳入之值），且先於任何讀寫與任何 AI 呼叫；②未給（`undefined`、`null`）才用預設；整數收數字字串；③選取之鍵（`only`、`stds`、`ids`）之空陣列＝一項都不選；④會讀寫資料之入口含不認得之鍵即拋（打錯之鍵使正名鍵維持預設，後果同①）；⑤`opt` 給了而非一般物件亦拋。
- **寫法**：只在 `core/extractOptions.mjs` 一處（內部共用件；判定取 wsemi `getOptReader` 之嚴格讀取）：`strictReader(函數名, opt, 名稱, 可用鍵)` 建讀取器，`countOf`、`boolOf`、`funOf`、`estrOf`、`strListOf` 讀各種類；取鎖之兩鍵一律 `ops/opLock.lockOptOf`。各鍵於函數之首一次讀畢，其後不再讀 `opt.<鍵>`。

| 入口 | 可用鍵之常數 | 嚴格讀取之鍵 | 由他處檢查之鍵 |
|---|---|---|---|
| `standards/audit.auditExtractStandards` | `AUDIT_OPT_KEYS`、`DISPUTE_OPT_KEYS` | `only`、`material`、`materialOf`、`onNote`、`maxIds`、`disputeCheck`（內層 `minVersions`、`waitDays`）、`nowMs` | 無 |
| `standards/stockFix.planCoreStockFix` | `PLAN_OPT_KEYS` | `stds`、`ids`、`limit`、`material` | `at` |
| `standards/stockFix.applyCoreStockFix` | `APPLY_OPT_KEYS` | `material`、`ledgerFile` | `at`、`stamp`（格式）、`onRow`（逐列之回呼） |
| `standards/stockFix.rollbackCoreStockFix` | `UNDO_OPT_KEYS` | `acceptCurrent`、`ledgerFile` | `at` |
| `ops/regenCore` | `REGEN_OPT_KEYS` | `lockFile`、`staleMs`、`stamp`、`dryRun` | `dirs`（必給）、`domain`（可給而不讀：供與 `rollbackCore` 共用選項之呼叫端）、`by`、`clock` |
| `ops/rollbackCore` | `ROLLBACK_OPT_KEYS` | 同上 | `dirs`、`domain`（必給）、`toVersion`（無效者以拒絕碼回報）、`by`、`clock` |
| `ops/reviveClaims` | `REVIVE_OPT_KEYS` | `ids`、`lockFile`、`staleMs` | `core`、`by`、`ruling`（必給）、`stamp` |
| `stages/extractStage.stageExtract` | 不檢查未知鍵（與他階段共用同一選項物件） | `minNotes`、`notesPerTarget`、`parallel`、`minRemainingMs`、`categoryFallback`、`shouldStop`、`deadline`；建立時即驗 | 無 |
| `stages/extractChain.mwSelectNotes` | 同上 | `notesPerTarget`；建立時即驗 | 無 |

- 盤點（註解列不計）：`git grep -nF "strictReader(" -- src` → 定義 1、呼叫 10（`auditExtractStandards` 有內外兩層）；`git grep -nE "_OPT_KEYS = " -- src` → 9（含 `extractRuntime` 之 `RUNTIME_OPT_KEYS`，EXT-31；另 `coreVersionsByProvenance` 之 `OPT_KEYS`，EXT-40）。新增可用鍵者須同時歸類於 `unit-extract-options` 之 `ENTRIES`，未歸類即紅。
- **刻意不套**（值取自已解析之設定，或無效時退回設定預設而不是「全部」；皆不直接寫入）：`stores/conceptSelection` 之 `pickConcepts`、`pickCategories`、`orphanNotes`（`minNotes`、`minPending`、`minGain`、`maxWaitDays`、`notesPerTarget`、`catchup`、`graceDays`、`now`）、`selectNotes`（`limit`、`sourceCap`、`newestShare`、`levels`）、`extractStuckOf` 之 `min`、`stateDigest` 之 `indexLen`／`allDoubts`、`disputeDueOf`、`runSynonymStep` 與 `runPending` 之 `maxTries`、`runPass` 之 `promptBudget`、`readCoreStockLedger` 之 `allowBad`。設定鍵本身之型別由 `resolveExtractSettings` 驗。
- 測試：`unit-extract-options`（全部入口 × 全部鍵 × 該種類之無效值，以一讀即拋之集合替身證明先於讀寫；不認得之鍵；空陣列；未給）、`unit-extract-stage`、`unit-extract-stockfix`、`unit-extract-audit`。

## EXT-45 狀態檔於載入時嚴格驗形

- **規則**：渲染、狀態摘要、不變式與各流程實際讀取之欄位，其型別皆列於 `stores/stateShape.STATE_SHAPE` 一表；`normalizeState` 於載入時逐欄核對，不合者為壞檔（以上一版還原、隔離，EXT-25），錯誤訊息指出欄位路徑（至多列三處）。型別錯而放過者，會在渲染時拋錯、印成 `[object Object]`，或使比對悄悄落空。
- 自由文字收字串與數字；當成鍵或列舉者、文字清單之元素只收字串；缺鍵與 `null` 視為空（較舊之狀態檔缺後加之鍵）；列舉之值不驗。
- **待審操作**之 `op` 為模型所給：寫入狀態前其呈現欄位以 `pendingOpTextsOf` 轉為文字，內容欄於裁決時由套用端正規化。
- 新增讀取之欄位須同時列入本表。盤點：`git grep -nF "stateShapeProblems(" -- src` → 定義 1、呼叫 1（`coreState.normalizeState`）；`git grep -nF "pendingOpTextsOf(" -- src` → 定義 1、呼叫 1（`stores/coreDelta`）。
- 測試：`unit-extract-shape`（表上每一葉 × 每一種錯型別之值皆拒；記錄讀取路徑之替身跑渲染、摘要、不變式與各流程，所讀之內層欄位皆在表上）、`unit-core-state`。
