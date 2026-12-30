# 規則帳本 — 中斷與接續（EXT-43；w-knowledge-extract）

> **路徑基準**：原始碼在 `src/`，本檔所列檔案路徑除已標 `src/`、`test/` 者外皆相對 `src/`。現況以 `../state/state.md` 為準。正本與 `.prev` 之寫入次序見 `rulebook_provenance.md` 之 EXT-40。

- **EXT-43 核心之寫入在任一步中斷（拋錯、行程中止），接續後之結果與未中斷者相同**：提煉、機械維護、回退、還原撤回、打掉重練皆是多步寫入（標記 → 狀態檔 → `.prev` → md → 記錄 → 筆記 → 待判）。接續所需之共用件只在 `stores/coreResume.mjs` 一處（內部共用件，不掛入入口），各站點呼叫之，不自行組路徑、刪標記或讀意圖：
  1. **投影未完成之標記**（`dirs.coreState` 旁之 `dirty/<核心 id>`）於寫狀態之前立（`markDirty`），其回傳值為撤回函數；狀態未寫入者呼叫之，只撤回**本次**所立或所補記者，落盤前已存在者保留。標記只在「投影已完成」或「確定沒有正本」時刪（`clearDirty`）：狀態檔讀不到、尚未修復、非本格式者一律保留，由下一輪接續——讀不到不等於沒有。**標記本身亦同**：有沒有標記一律問 `hasDirty`、`hasMarker`（判定見第 9 項），被占用、無權限而讀不到者拋出；六站之去處見下表。
  2. **分身待併**：提煉段之落盤其後須併入同鍵之分身者，標記另記一行 `twins:<本次寫出之 rev>`；磁碟之 rev 已達該值即該次已提交，補做須先併妥分身才清標記（`twinsDueOf`）。
  3. **機械維護與壞檔修復之存狀態**一律經 `stores/coreProjection.underMark`：先立標記、存狀態失敗即撤回——先存後立者，中斷於兩者之間時沒有任何跡象，記錄與 md 停在舊版。
  4. **核心 md 之路徑**一律 `coreMdFileOf(dirs, id, …來源)`：取記錄或意圖所載之 `file`，皆未載者才用預設之 `<核心 id>.md`。
  5. **讀 md** 而其結果決定要不要改寫、算不算變更者用 `readMdStrict`：不存在回 null，存在而讀不到即拋。
  6. **打掉重練之意圖**（`extract-regen.json`）載核心 id、概念鍵、md 檔名、時戳；同一核心或同鍵有未完成之意圖者，`regenCore` 一律先續作該意圖（id、檔名、時戳取自意圖），不重新選題。意圖所載之時戳不能作檔名者改用新時戳並於 `messages` 寫明——沿用則每次都在封存改名時失敗，該核心無從解開；新給之時戳於寫意圖之前驗（EXT-44 ⑦）。未完成者其間由管線之補做、維護、清掃、選題、待審、分身併入略過（`regenHeldOf`）——狀態檔已移走而 `.prev` 可能尚在，照常維護會重建出被打掉之核心。預演只讀意圖檔，壞檔只告警、不改名。
  7. **還原撤回之續作**（`reviveClaims`）只結該次裁示時已在之待判：登錄時刻不晚於裁示紀錄，出處覆核者另須受檢雜湊相同；其後才登錄者維持未結並回報件數；登錄或裁示之時刻不可換算而分不出先後者，與出處覆核而登錄或裁示紀錄任一方缺受檢雜湊、分不出是否為同一內容者，亦維持未結，另列件數（EXT-46）。
  8. **回退**先寫正本；狀態含渲染雜湊一次寫成，其後不再寫狀態（EXT-40）。續作時材料（標記之內容、筆記、磁碟之 md、待併分身之 md）於寫入前讀畢，任一讀不到以 `state-unreadable` 拒絕。
  9. **檔案之有無**一律問抓取套件之 `entryExists`（經抓取埠 `core/capturePackage` 取用，本套件不另寫；只在確定沒有時回 `false`，判不出即拋），`src/` 不用 `existsSync`——後者讀不到時回 `false`，封存略過仍在之檔而回報完成、改名覆寫既有之副本、手改未留副本即被覆寫。判定與其後之寫入涉及兩個以上之檔者，先判畢再動第一個（`coreStore.archiveAs`）。
  10. **維運函數以概念名選對象**只在 `ops/opTarget` 一處（`regenTargetOf`、`rollbackTargetOf`），先後取抓取套件之 `resendTargetOf`（本套件只判各核心之狀態），序為：前次未完成者續作（有數個者取時刻最新者，同時刻依 id）→ 判不出是否未完成者停下 → 前次已完成而管線尚未消化者不動任何核心 → 主核心。同一概念可有兩個以上之核心，重練刪記錄、回退降版本，主從隨之改變；重送同一指令時若直接選主核心，動到的是另一個核心。判不出是否未完成者停下，不改做另一個。
     - 限制：回退沒有「已完成而待消化」之記號（狀態檔之形狀不為此增欄），前次回退已全部完成後再送同一指令，對象為當時之主核心；README 提醒先以 `dryRun` 看 `coreId`。同名同層之兩個核心於下次提煉即併為一個，屬過渡狀態。
  11. **帳列與實際落地一致**（存量處置；`standards/stockFix`）：先記帳列、後寫狀態，任一步中斷後重跑（套用、回退、先跑一輪管線再套用）者，有效之列恰為已落地者，狀態、記錄、md 之版號相同。做法四項：①下次處置同一核心時，先以內容指紋判其舊列（`rowSideOf`），現值為其處置前者附作廢列 `voided: 'interrupted'`，再記新列；②寫入拋錯而重讀不到者不作廢，列 `errors`，重跑時依①判；③`onRow` 為使用端之日誌出口，拋錯列 `errors` 而不中止該件；④回退遇現值已為處置前者，投影未完成（標記在，或記錄、md 之版號不符、不在）即先補，成功後才記回退列——附了回退列即離帳，不再有人補。

## 站點全集

盤點（於套件根；註解列與 `stores/coreResume.mjs` 自身不計）：

| 件 | 指令 | 站點 |
|---|---|---|
| 選對象 | `git grep -nE "(regen\|rollback)TargetOf\(" -- src` | 定義 2（`ops/opTarget`）、使用 2（`ops/{regenCore,rollbackCore}`）；`reviveClaims` 以核心 id 或概念名取主核心而不套：還原使版本升高，原核心仍為主核心 |
| 檔案之有無 | `git grep -nF "entryExists(" -- src` | 使用 15：`ops/regenCore` 2、`stages/extractMaintain` 1、`stores/coreProjection` 3、`stores/coreResume` 2、`stores/coreStore` 6、`core/uniquePath` 1，另 `hasMarker` 之使用見下；`git grep -nE "existsSync\|accessSync" -- src` 除 `core/capturePackage` 之註解外為 0；`statSync` 2 處（`stores/contentCache`）為快取鍵，讀不到即不用快取 |
| 立標記 | `git grep -nF "markDirty(" -- src` | 4：`ops/rollbackCore`、`stages/extractChain`（核心落盤）、`stores/coreProjection` 之 `writeProjections`、`underMark` |
| 先立標記再存狀態 | `git grep -nF "underMark(" -- src` | 定義 1、呼叫 2（`persistMechanical`、`repairCore`） |
| 清標記 | `git grep -nF "clearDirty(" -- src` | 4：核心落盤之末、投影完成（`stores/coreProjection`）、補做時狀態檔不存在、維護時已無正本（`stages/extractMaintain`） |
| 分身待併 | `git grep -nF "twinsDueOf(" -- src` | 3（`stores/coreProjection` 2；`ops/rollbackCore` 1，續作前先讀） |
| 核心 md 路徑 | `git grep -nF "coreMdFileOf(" -- src` | 5：`ops/{regenCore,rollbackCore,reviveClaims}`、`stages/{extractChain,extractMaintain}`；`git grep -nE "dirs\.core, .*\.md" -- src` 除本件外只有配新核心 id 時之占用檢查 1 處 |
| 讀 md | `git grep -nF -e "readMdStrict(" -e "diskMdHashOf(" -- src` | `readMdStrict` 6：`stores/coreProjection`（分身之 md）、`stores/contentCache` 2、`ops/reviveClaims`、`ops/rollbackCore`（續作前）、`standards/stockFix`（投影缺口）；`diskMdHashOf`（磁碟現值之雜湊，重建投影前記為已知）3：`stages/extractChain`、`stores/coreProjection`、`ops/rollbackCore` |
| 有無標記 | `git grep -nF -e "hasDirty(" -e "hasMarker(" -- src` | 使用 5（下表），`stores/coreResume` 自身不計 |
| 重練意圖之略過 | `git grep -n "regenHeld" -- src` | 設定 1（`consumeRegenIntents`）、使用 7（補做、維護、選題、待審、清掃、分身併入、分身選取之同一函數） |

標記讀不到時之去處：

| 站點 | 去處 | 當成沒有之後果 |
|---|---|---|
| `ops/opTarget.rollbackTargetOf`（`ops/rollbackCore` 選對象） | 以 `state-unreadable` 拒絕，不改任何東西 | 略過重渲染，md 與記錄停在被回退之版本；或改做同名之另一個核心 |
| `standards/stockFix.rollbackCoreStockFix`（現值已為處置前者） | 該列列 `errors`、不記回退列，重跑即接續 | 記了回退列而投影停在處置後，不再有人補 |
| `stores/coreProjection.coreWriterOf` 之 `redo`（`ops/reviveClaims` 續作） | 拋出；此時待判尚未結案，排除後重跑即續作 | 投影未補而待判已結案，不再有續作之線索 |
| `stages/extractMaintain.redoDirtyProjections`（標記目錄） | 拋出，該輪提煉不續行 | 首次提煉中斷而無記錄之核心，其概念另配 id 重跑 AI |
| `standards/holdSettle.sweepStaleHolds` 之核心在否 | 該核心之待判不結案、記一則 WARN，留待下輪 | 誤判核心已不在而結案，其後不再出現 |
| `stores/coreProjection.newCoreIdOf`（同鍵之既有狀態檔是否已占用該 id；讀的是狀態檔，不是標記） | 拋出；該概念計一次失敗、記 WARN，下輪再試，其餘概念照做。狀態檔毀損或他版者照舊視為未占用（由維護段修復或隔離） | 配出與既有核心相同之 id，兩個核心共用一份狀態檔 |

刻意不套：讀筆記 md 供起草、供出處資訊者（`stages/extractChain`、`stores/noteFacts`）仍用 `readMd`（讀不到即記「md 讀不到」並計次，EXT-06）；讀核心 md 之 frontmatter 只為判斷是否須重新投影者（`extractChain`、`coreProjection.settleTwins`）亦然——讀不到只多投影一次；`stores/coreStore` 之狀態檔讀取另有四態（EXT-25）。

## 故障矩陣

`test/tools/faultMatrix.mjs`（注入層 `test/tools/faultLayer.mjs`）：令某一操作之第 k 次磁碟或集合操作拋錯或使行程中止（其後之操作皆不執行），再以兩種方式接續——重跑同一指令、先跑一輪管線再重跑——與未中斷者比對。不變式：狀態檔、`.prev`、記錄、md、標記、意圖、待判、封存彼此一致；未中斷時仍取得到之版本皆取得到；無關之核心逐位未動；最終結果相同。夾具含同名之類別層核心、有分身之核心、記錄所載檔名與預設不同者、故障之後才登錄之待判、只有前一版可回之核心、首次提煉而尚無記錄者。

- **快速版**（入全套）：`unit-extract-faults`，每種操作一個情境、全部 k、重跑同一指令，上限 60 秒。
- **完整版**（不入全套，約 3～5 分鐘）：`node test/tools/faultMatrix.mjs --route both --out <結果.json>`；單一情境 `--only <情境>`、單一格 `--k <次>`。改動核心寫入之任一步者須跑，未通過須為 0。
- **保留之格**逐項列於該檔之 `KEPT`（情境、故障點、容許之不同處、理由），所列以外之不同處仍為未通過。兩類理由，皆為既定規則所致，且只見於讀取拋錯：
  1. 筆記 md 一次讀不到即計入該篇之重送次數（EXT-06）；夾具之上限為 1 次，故當次出隊並登錄使用者待判。
  2. 故障只使首次所處理之內容較少（正常落盤），其餘於次輪處理：所收之筆記相同，惟多一次落盤（條目編號、版本數與本質隨批次之先後而異）；`.prev` 只存一步，故為中間之一版，未中斷時可由 `.prev` 取得之更前一版在此取不到。

測試：`unit-extract-resume`（〈⑩〉重送同一回退指令、〈⑪〉存量處置之中斷點 × 重跑 48 格、〈⑫〉邊庫快照之換值紀錄跨輪次保留、寫入次序、標記之立與撤與清、分身待併、重練續作與其 md 讀不到、預演不改名、md 路徑、待判之續作範圍、時戳與時鐘值先於寫入、標記讀不到之各站）、`unit-extract-values`（檔案之有無判不出即拋）、`unit-extract-faults`（注入層自驗、快速版）、`unit-extract-failpaths`、`unit-extract-rollback`、`unit-extract-ops`。
