# 規則帳本 — 核心數量大時之步驟（EXT-48；w-knowledge-extract）

> **路徑基準**：原始碼在 `src/`，本檔所列檔案路徑除已標 `src/`、`test/` 者外皆相對 `src/`。現況以 `../state/state.md` 為準。

## EXT-48 逐核心詢問全體者，先建一輪一次之索引

- **規則**：一個步驟要對許多核心逐一問「是否為主核心」「觸及哪些衝突邊」「概念鍵為何」時，不得每問一次就走訪全部核心或全部邊（成為平方走訪）；先建索引再問。索引只在 `stores/coreIndex.mjs` 一處（內部共用件，不掛入入口）：`primaryIndexOf(live)` 給主核心、`edgesTouchingOf(edges)` 給觸及之邊、`conceptKeyIn(env, 概念)` 於一輪內記住正規化之概念鍵。
- **輸出逐位不變**：主核心之先後只有 `primaryOrder` 一份（`conceptSelection.coreForKey` 與索引共用）；同鍵之核心、同筆記之邊依輸入之序收集。索引不跨越寫入：增刪核心、改版次之後須重建，故主核心之索引一律於同步之篩選前就地建立，不存於他處；衝突邊於一輪之內不變，一輪一份。
- **同義候選之兩兩比對**只加前置排除，候選集合不變：一方包含另一方者先判；其餘者，一名有而另一名沒有之相異字數不超過編輯距離，以每名 32 格之占用標記比對即知已逾門檻者，不必算距離（異字可能同格，只會少排除、不會多排除）。
- 站點（`git grep --untracked -nE "primaryIndexOf\(|edgesTouchingOf\(|conceptKeyIn\(" -- src`，定義與匯入不計，14）：

| 件 | 站點 |
|---|---|
| `primaryIndexOf`（9） | `ops/recheckOps`、`stages/extractMaintain` 2、`stages/extractSteps`、`standards/{audit,stockFix,synonymCheck}` 各 1、`stores/conceptSelection` 2（`pickConcepts`、`pickCategories`） |
| `edgesTouchingOf`（3） | `ops/recheckOps`、`stages/{extractMaintain,extractStage}` |
| `conceptKeyIn`（2） | `stores/coreProjection` 之 `closeDirty` |

- **刻意不套**：一次只問一個核心者用 `coreForKey`、`isPrimaryCore`：`ops/{opTarget,reviveClaims}`、`stages/extractChain`（落盤後之分身併入）、`stores/coreProjection`（只比對同鍵之數個）。符合度掃描與機械維護逐核心讀寫狀態檔與 md，耗時與核心數成正比，不屬本條。
- **量測**（2026-12-30；合成資料：名稱相異之主核心 N 個、衝突邊 N 條；Node.js 26，單一行程，毫秒；「未量」＝前一步已逾 60 秒而停）：

| N | 步驟 | 改前 | 改後 |
|---|---|---|---|
| 500 | `pickConcepts`／`synonymCandidatesOf`／`auditExtractStandards` | 534／793／1,398 | 11／22／962 |
| 500 | `maintainCores` 首輪／次輪 | 5,449／601 | 4,098／273 |
| 2,000 | `pickConcepts`／`synonymCandidatesOf`／`auditExtractStandards` | 11,670／13,578／25,182 | 46／165／1,575 |
| 2,000 | `maintainCores` 首輪／次輪 | 78,080／逾時 | 14,281／1,096 |
| 5,000 | `pickConcepts`／`synonymCandidatesOf`／`auditExtractStandards` | 67,152／未量／未量 | 116／765／5,408 |
| 5,000 | `maintainCores` 首輪／次輪 | 未量 | 53,108／2,746 |

  - 凡兩欄皆有值者，兩版之輸出雜湊相同。
  - 改後於 5,000 個仍逾 5 秒者兩項，皆為逐核心之檔案讀寫，隨核心數線性增加：`maintainCores` 首輪約 10 毫秒／核心（每個核心皆須重寫狀態、md 與記錄；次輪無變更即不寫），`auditExtractStandards` 約 1 毫秒／核心（逐一讀狀態檔）。要再縮短須改為增量掃描或並行寫檔，屬行為之改變，未做。
- 新增「對全部核心逐一處理」之步驟者：問主核心、觸及之邊一律取索引，並於 `unit-extract-index` 加一案（與逐筆比對全部者之結果相同）。
- 測試：`unit-extract-index`（① 與逐筆比對全部者之結果相同；② 各步之正規化、邊之讀取、編輯距離之計算次數與核心數成比例；③ 同一輪內名稱之鍵只算一次）。
