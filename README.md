# w-knowledge-extract
A general-purpose pipeline for knowledge extraction: building per-concept core knowledge from notes and the relations between them, updating it when knowledge or relations change, and vetting it with standards.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-knowledge-extract.svg?style=flat)](https://npmjs.org/package/w-knowledge-extract) 
[![license](https://img.shields.io/npm/l/w-knowledge-extract.svg?style=flat)](https://npmjs.org/package/w-knowledge-extract) 
[![npm download](https://img.shields.io/npm/dt/w-knowledge-extract.svg)](https://npmjs.org/package/w-knowledge-extract) 
[![npm download](https://img.shields.io/npm/dm/w-knowledge-extract.svg)](https://npmjs.org/package/w-knowledge-extract) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-knowledge-extract.svg)](https://www.jsdelivr.com/package/npm/w-knowledge-extract)

## 定位
通用知識提煉之管線:核心知識提煉、變更更新與檢定標準

## 何時用 / 不適用
- 適用:要自知識筆記與筆記間之關聯,為筆記累積達門檻(以主標籤計,預設 6 篇)之概念各提煉一份核心知識(主張、參數、爭議、待解問題與本質)。
- 適用:新筆記累積成批、或已提煉之筆記內容變更時,要更新受影響之核心(新判或撤銷之衝突會觸發重審;其他關聯變更之影響預設關,見第 1 節)。
- 適用:要以檢定標準剔除不合格之內容,對立之結論以爭議並陳(由程式判定之標準預設生效;出處支持覆核等由判定小組執行者預設關)。
- 不適用:抓取文章、逐篇摘要成筆記(請分別用 w-knowledge-capture、w-knowledge-summarize)。
- 不適用:在筆記之間建立關聯(請用 w-knowledge-relate)。
- 不適用:需要回到任意歷史版本之版本控管(核心最多回退至前一版,且不保證可行)。

## API 一覽
<!-- wpt:api:start files=WKnowledgeExtract.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| createKnowledgeExtract | [cfg], cfg.workDir, [cfg.name], [cfg.dirs], [cfg.timeZone], [cfg.clock], [cfg.lang], [cfg.data], [cfg.prompts], [cfg.domains], [cfg.conceptFold], [cfg.ai], [cfg.extract], [cfg.scheduleLimitMin], [cfg.deadlineMs], [cfg.lockStaleMs], [cfg.lock], [cfg.envFile], [cfg.aiWorkspace], [cfg.aiAdapter], [cfg.aiOptions], [cfg.stages], [cfg.stageOpts], [cfg.lmdb], [cfg.docs], [cfg.logFactory], [cfg.afterRun], [cfg.netGuard] | 總組裝:通用知識提煉(安裝即用,僅 workDir 必填;擴充入口見檔頭) |
| extractSummaryOf | reports | 提煉之固定格式摘要(預設子階段全數成功時):格式為對外契約——外部巡檢之正則退路依「更新 N 則核心」解析逐輪統計,既有段落不動, |
| createExtractObject | [opt], [opt.stages], [opt.extract], [opt.name], [opt.onError] | 提煉物件:extract(選題 → 並行逐核心之待審裁決、整併、3+3 提煉批次×追趕、各檢定標準之專步 → 軟性截止;時間預算接整輪)。 |
| resolveExtractData | d | 提煉所讀之資料(cfg.data 之 vocab)之檢核與正規化(抓取套件之 resolveDataCfg;各工作同一份);cfg.data 之鍵集由呼叫端檢核(各總組裝之 cfg.data 可另有其鍵) |
| resolveExtractDirs | workDir, dirsCfg, [extra] | 目錄之展開:workDir 展開基本目錄、他工作之目錄(extra)與提煉之目錄(EXTRACT_DIRS),cfg.dirs 逐鍵覆寫;coreState 於覆寫之後衍生(未給者＝core) |
| createExtractRuntime | cfg, settings, [opt], [opt.vocab], [opt.prompts], [opt.domains], [opt.relateDomain] | 組裝提煉執行期件(檔頭):建構期即驗資料、解析詞彙、設定概念鍵之折疊、建 domain 並檢核啟用之檢定標準——設定錯誤要在啟動期爆 |
| extractStatInit | [keys] | 統計之初值由契約生成(提煉段之 stat、各 pass 與專步之 stats 同讀;鍵之序即契約之序):未給鍵即全部非條件鍵;給了鍵即該子集。 |
| extractSeatsProblem | d | 提煉席位之設定問題(3+3:三家獨立起草＋整合、審計、修訂、終審);合格回空字串。設定之解析(啟動期)與提煉段(執行期)共用此判準 |
| extractResolvedProblem | settings | 提煉設定是否已解析(提煉段開工之守門;各段之值一律取解析後之設定,不另寫退路):settings.extract 須具 EXTRACT_SCHEMA 之全部鍵(組逐層;葉只驗在場—— |
| extractCapacityOf | settings | 提煉之每輪容量(由已解析設定推導之唯一來源;容量自洽檢核與外部巡檢取用,不另推導)。提煉每篇筆記恰落一個概念之待提煉(只計主標籤; |
| extractPanelsOf | settings | 提煉之判定小組(單一組:各覆核共用 extract.standards.ai;席位檢核工具與啟動期同家警告同讀,呼叫端不另寫小組之組成;摘要套件之 panelGroupOf): |
| extractWarningsOf | settings, [opt], [opt.inflow] | 提煉之啟動期警告:容量自洽(只在組裝者給進料上界時判;只警告「進料 > 容量」;extract.perRun 0＝停用不判)、已開啟之判定小組兩席同家。 |
| resolveExtractSettings | [cfg], [cfg.ai], [cfg.extract] | ai／extract 兩段逐組覆寫,每組依 schema 驗鍵集、型別與值域(檔頭);另推導容量(capacity)並產生啟動期警告(warnings;進料上界屬組裝者, |
| extractSeatsOf | settings | 提煉之 AI 席位(設定路徑 → 席位;只列已設者——判定小組之空席 null 不列):啟動期席位檢核、主力供應商計算與席位檢核工具取用, |
| extractSeatHintsOf | settings | 3+3 之席位語意提示(只提示、不擋:候選池有限時強制會讓鏈短到失去韌性,由人判斷;同家＝首選 use 相同): |
| extractReserveMs | settings | 提煉之保留時間:提煉啟用(extract.perRun 非 0)時＝extract.minRemainingMs,否則 0(提煉停用時不白白預留)——多工作之組裝把它交給前段, |
| extractPickOf | settings | 提煉之選題參數(由已解析設定映射之唯一一份;提煉段之選題與外部巡檢之待提煉估算同讀,不各寫一份):欄名即選題函數之讀法—— |
| extractFeatureProblems | settings, domain, [o] | 檢定標準之功能與席位之問題(單一判定;抓取套件之 featureProblemsOf;提煉段之執行期與組裝者之啟動期同讀,字樣同一份):已開啟之功能 |
| extractGuideDefaultOf |  | 提示詞領域句之預設值(中立句,不隨主題範圍變) |
| resolveExtractVocab | [override] | 合併內建預設詞彙表與執行端覆寫(整鍵替換;guide 逐欄回退預設):借用之鍵各交擁有者之解析(只交該擁有者之鍵),自有之鍵於此驗 |
| pickExtractVocab | [vocab] | 自任意詞彙表取本套件所讀之鍵(EXTRACT_VOCAB_KEYS;guide 只取 extract 段):他段與本套件共用一份詞彙表時,以此取子集交本套件 |
| extractVocabWarningsOf | [vocab] | 詞彙之啟動期警告:安裝方換了內容類型清單(claimTypes)而未給證據封頂(evidenceCaps),使預設封頂表之鍵全數對不上 → 主張證據等級退回 |
| rejectKindOf | group, code | 取某組之合法碼:不在該組清單(含非字串)者歸 unclassified(安全網) |
| rejectTag | code | 日誌行之型別碼標記(〔碼〕;日誌行與 detail 皆經此組出,字樣只此一處) |
| rejectStatKey | group, code | 計數用之扁平統計鍵(msg.stats 為純數字累加,巢狀 map 以 `<By 鍵>:<碼>` 之扁平鍵累加,段層彙總時轉回 { 碼: 計數 }) |
| rejectStatSplit | key | 扁平統計鍵拆回 [By 鍵, 碼];非此形者回 null |
| kindTally | group, items | 型別碼之計數(某組之拒收／擋下項各帶 kind;未登記者歸 unclassified):{ 碼: 計數 },各鍵之和等於項數 |
| passKindStats | r | 一個 pass 之結果(runPass／runPending 之回傳)之型別計數:提煉段逐鍵 count 入本輪統計之扁平鍵(`<By 鍵>:<碼>`)與整合驗證拒收之總數—— |
| callRoleOf | stage, [mode] | 一次呼叫之角色資訊(CALL_ROLES 依 mode 覆蓋):mode 為 'consolidate'／'essence' 時起草席為 consolidate／essence、'pending' 時終審席為 pending |
| triedProviderOf | t | 失敗嘗試之條目 id(去調度層之金鑰序號後綴 `#n`:keyId＝`<條目 id>#<序號>`;成交之 providerId 無此後綴,兩者須同一寫法才能依條目 id 選件) |
| producedOfCalls | o, o.calls, o.stamp, o.stage, o.pkg, [o.at], [o.mode], [o.promptFpOf] | 自一個 pass 之逐棒呼叫紀錄組出核心版本之產出鏈(經 makeProduced;無成交呼叫者為不呼叫 AI 之單一形) |
| producedMetaOf | [producedOf] | 寫入 changelog 之附加欄位(applyDelta 之 ctx.meta 展開):呼叫端供應 producedOf 且其回傳非空者為 { produced },否則 {}—— |
| standardsFixProducedOf | [o], [o.stamp], [o.at] | 不呼叫 AI 之確定性寫入之產出鏈(規格 §2.1 單一形;stage `standards-fix`;`seat`／`provider` 同時 null、無 `promptFp`):寫 changelog 一筆而無 AI 呼叫者 |
| allItemsOf | s | 狀態之全部條目(主張、爭議、參數、待解問題;依此序) |
| notesOfCodes | codeMap, v | 代號或 id 之清單 → 本批筆記 id(取 textListOf 之文字值、以 noteOfCode 對回、去不在本批者、去重保序):操作之出處欄之讀法(納入閘、出處支持覆核同讀) |
| lengthCapOf | field, limits | 文字欄之長度硬上限(套用之拒收與檢定標準 ES1 之判準同一份):本質為 limits.essence;其餘為該欄上限之 2 倍(1～2 倍放行而計數); |
| codeMapOf | batch | 本批代號對照:完整 id 與本批代號(大寫)皆對回筆記 id(套用、涵蓋與檢定標準之讀法同一份) |
| noteOfCode | map, x | 以本批代號對照取筆記 id(代號不分大小寫——模型常寫 n3) |
| parseSide | v | 「方」之索引:接受整數、數字字串與「side1／side 1」(提示詞以 `side k` 標示,模型可能照抄);其餘回 null |
| opSidesOf | op | 操作所帶之爭議方(dispute_add 之 sides 與 dispute_update 之 sides_add,依序) |
| opIdOf | op | 操作所指之條目 id(id、into、ref 依序取第一個非空之文字值;無則空字串):覆核之日誌、剔除與修訂之記錄同讀 |
| emptyState | [meta] | 空狀態(新概念之首版起點) |
| normalizeState | raw | 讀入之狀態形狀補齊(缺鍵補預設)與嚴格驗形(鍵在場而錯型別即拒;連同渲染與流程所讀之每一個內層欄位,形狀見 stores/stateShape);格式版本須為 STATE_VERSION,其他版本一律拒讀(本套件不升級、不降級、不轉換他種格式) |
| findItem | s, id | 依 id 找項目(主張 C／爭議 D／參數 P／待解問題 Q) |
| dissolveSidesOf | s, d | 拆解(dispute_dissolve)時爭議各方之去處——拆解與檢定標準 ES14 之單一判定:引主張且無方層出處之方 → none(不動); |
| withdrawnOf | s | 已撤出處之筆記 id 集合(state.withdrawn 之鍵) |
| liveSourcesOf | item, s, [W] | 條目之存活出處(出處欄位不動,扣除已撤者——出處只增之不變式維持,撤除與還原皆可逆) |
| citedNotesOf | s | 核心之依據筆記——「核心已引」之唯一口徑:非終態之主張、參數、爭議、待解問題之出處聯集,扣已撤出處(依條目序去重) |
| excludedSourcesOf | s, id | 主張之受排除出處(⑳;ES9 判受支持而兩席皆未列為支持者) |
| supportingSourcesOf | item, s, [W] | 條目之支持出處:存活出處扣除受排除者(⑳;證據計算與渲染用——覆核之材料仍用 liveSourcesOf) |
| setExcluded | state, entries, [o] | 設定出處排除集(⑳;記帳欄位,不升版):每條以新結果取代;ids 空 → 移除該條;只收非終態主張與其出處欄內之筆記 |
| unsupportedOf | s | 失撐判定(衍生,不持久化——還原筆記即自動回復,同真值維護之 IN／OUT): |
| holdItems | state, entries, [o] | 隔離主張(⑲;記帳欄位,不升版):出處支持未能判定者移出有效集合,待使用者判讀或內容變更後重判 |
| releaseHeld | state, ids | 解除隔離(⑲;記帳欄位,不升版):使用者豁免／要求重判、或重判受支持 |
| reviveItems | state, ids, [o] | 還原可還原之撤回(⑱;程式寫入):只收 status retracted 且理由在 REVIVABLE_RETRACT 之主張 → active(deriveStatus 重算 contested)、 |
| essenceLostOf | s, [u] | 本質是否待重寫之衍生原因(不寫 essence.stale):本質所引主張失撐 → 回傳其 id;另有持久之 stale(取代／撤回所致)由呼叫端另讀 |
| essenceNeedOf | s | 本質之需求(檢定標準 ES6 v2;提煉段之本質專步與符合度掃描同一判定):有效主張 > 0 而無本質 → 'missing'; |
| withdrawSources | state, o | 撤出處／恢復(純函數,無 AI;刪除筆記之墓碑驅動):只有「非終態條目之出處」受影響時才升知識版本並寫沿革, |
| deriveStatus | s | 重算衍生狀態:主張被「未解決且未撤回之爭議」某方引用即 contested,否則 active(終態不動);essence 之出處＝所引主張出處之聯集 |
| checkInvariants | before, after, [opt], [opt.touched] | 核心狀態之不變式檢查(寫入前後比對):id 不重複、既有項不遺失、出處只增、沿革不被改寫、終態項不被改動、爭議之方與其出處／所引主張不減、 |
| opLengthProblem | op, [limits] | 單一操作之長度問題(與 applyDelta 同一判準、同一欄位表:overLength／essenceOver 為單一來源)——供工作流於套用前預判: |
| applyDelta | state, delta, [ctx], [ctx.batch], [ctx.mode], [ctx.onlyOps], [ctx.claimKinds], [ctx.limits], [ctx.withhold], [ctx.keyOf], [ctx.self], [ctx.at], [ctx.meta], [ctx.recheckIds], [ctx.program] | 套用差量:逐操作原子(不合規者拒收並記原因,其餘照套);新項 id 由程式配發(單調、永不重用);出處只增; |
| queuePendingReview | state, withheld, [opt], [opt.at], [opt.reason], [opt.prev] | 暫緩之操作存入待審(終審漏裁決之終態操作;終審失敗時之破壞性操作——終態操作、大幅改寫之 revise、改為 resolved 之 dispute_update, |
| coverageOf | o, o.batch, [o.applied], [o.skipped], [o.dropped], [o.queued], [o.removed], [o.recheckIds] | 本批筆記之涵蓋計算:被已套用操作引用(used)、模型列入 skipped(理由須在 SKIP_REASONS,可附說明——見 skipReasonOf;回傳之 reason 為正規化後者)、被終審剔除之操作所引用(dropped)皆算涵蓋; |
| commitBatch | state, cov, [opt], [opt.exhausted] | 本批落帳:已涵蓋與「未涵蓋達上限」者計入 consumed,略過／剔除／逾限之理由記入 skipped(不改版號) |
| renderRules | rules | 規則表 → 提示詞文字(機制:依優先序編號;起草、整合、審計、修訂、終審、整併共用同一份——同一類規則只定義一次、注入各步) |
| stateDigest | state, [opt], [opt.full], [opt.only], [opt.indexLen], [opt.allDoubts], [opt.marks] | 狀態之提示詞摘要(機制預設;domain 可自組):本質、主張(非終態)、爭議(未撤回)、參數、待解問題、相關概念;終態項只列 id 與一句。 |
| hasCoreArchive | dirs, coreId, tag | 該核心是否有某標記之狀態檔封存(封存目錄下 `<核心 id>.state.json.<標記>-…`,或只封存了上一版時之 `<核心 id>.state.prev.json.<標記>-…`—— |
| coreStateDirOf | dirs | 核心狀態檔之目錄:dirs.coreState(非空字串者);未給者＝dirs.core(狀態檔與核心 md 同處) |
| coreAuxDirs | dirs | 核心之附屬目錄(dirs.state/core 下,不在知識目錄內):上一版 .prev、隔離／封存檔、手改副本、待投影標記 |
| coreStoreOf | dirs, [o] | 核心狀態檔之存取器(單一工廠):狀態目錄取 coreStateDirOf、上一版與封存取 coreAuxDirs——提煉段、維運(重練、重審預覽)與存量處置同一組目錄, |
| nextRevOf | expectRev, state | 寫出之 rev(save 之序號規則一份;先記後寫之登錄據以預記「本次落盤後之 rev」):max(CAS 期待值, 狀態之 rev)＋1——自 .prev 還原者(磁碟已無檔,期待 null) |
| mdHashOf | text | md 文字之雜湊(換行統一、去尾空白後計;編輯器改換行格式不算手改) |
| createCoreStore | opt, opt.dir, [opt.prevDir], [opt.archiveDir], [opt.log] | 建立核心狀態檔之存取器 |
| programWriteProblems | before, after, [touched] | 程式寫入之不變式(ES1):核心狀態之每一次寫入,寫入前以 checkInvariants(寫入前之狀態, 欲寫狀態) 驗過—— |
| newCoreIdOf | t, cores, dirs | 新核心之 id:種子為「core\|名」(類別層「core\|category\|名」);撞到任何既有記錄或檔案(任何 scope／status)—— |
| highWater | state, rec | 狀態自較舊來源接續時(.prev 還原、git 回滾)取投影之高水位:rev 與各前綴之下一個 id—— |
| recordOf | s, o | 狀態 → cores 記錄(投影)。高水位一份:rev 與各前綴之 id 計數對既有記錄取 max——狀態自較舊來源接續(.prev 還原、git 回滾)而未經載入之補正者 |
| knownHashesOf | state, rendered | 手改偵測之已知雜湊集(一份;三寫入器同用):狀態所記之最近渲染 ＋ 本次渲染——狀態先寫、md 後寫,md 寫前中斷時磁碟仍是上一次渲染; |
| nextRenderHashes | state, hash | 狀態所記之最近渲染雜湊之滾動(最近兩次:上一次＋本次) |
| renderOf | s, domain, env, id | 渲染 md(domain 版型＋機制之 frontmatter;時刻取自狀態,同一狀態逐字相同)。各落盤路徑(提煉、維護、補做投影、管線外之寫入器)一律經此, |
| writeProjections | o | 以狀態重建投影(無 AI):dirty 標記 → 渲染雜湊回寫(本次渲染不在狀態所記者——版型改了、還原後首次重建——寫回狀態,CAS 以現 rev;否則下次一般落盤 |
| repairCore | env, domain, o | 修復一份可讀而不可寫之核心(recovered:狀態檔毀損或遺失而由上一版讀出):隔離壞檔(保留 .prev;遺失者無對象)→ 磁碟 md 現值之雜湊記入已知雜湊 |
| twinRedirectBodyOf | o | 分身轉址頁之本文(內建版型):同 (scope, 鍵) 之分身併入主核心後,其 md 改寫為指向主核心之短頁 |
| settleTwins | rec, env, domain | 主核心落盤後處理同 (scope, 鍵) 之分身:標 merged＋mergedInto → 原 md 封存並改寫轉址頁(已是轉址頁者不再包)→ 狀態檔封存; |
| persistMechanical | env, domain, o | 無 AI 之落盤(維護:首見基準、撤出處／恢復、投影更新):證據現值 → 渲染 → 新渲染雜湊寫回狀態 |
| coreWriterOf | deps | 核心之程式寫入器(管線外之確定性處置用,如核心之存量處置 ES3／ES5):與維護落盤同一路徑(persistMechanical——證據重算、 |
| evidenceSnapshot | s | 證據欄位之快照(投影更新之比對用:等級與 trace 皆算) |
| makeEvidence | [opt], [opt.levels], [opt.caps], [opt.basisCaps], [opt.selfLimit] | 建立證據判定器 |
| extractHoldDeadlineOf | nowIso | 待判之期限時刻(登錄時刻＋EXTRACT_HOLD_DEADLINE_DAYS 天;抓取套件之 holdDeadlineOf) |
| itemOidOf | coreId, id | 以核心 id 為前綴之 oid(筆記層、爭議、主張之待判與檢核紀錄:`<核心 id>:<條目或筆記 id>`;組與拆只此一處——parseItemOid 為其逆) |
| parseItemOid | oid | 拆 itemOidOf 之 oid:第一個「:」之前為核心 id、其後至下一個「:」為條目或筆記 id(無「:」者 id 為 undefined;非字串先轉字串,null／undefined 視為空字串) |
| coreHoldsToCloseOf | holds, coreId | 某核心之待判中須隨「打掉重練」或「回退」結案者(未結 open 與已豁免 waived;以核心 id 為 oid 前綴之筆記層、爭議、主張待判,與以核心 id 為 oid 之核心待判; |
| coreLedgerKeyOf | c | 核心之失敗帳鍵(鍵式只此一處:`<scope>\|<正規化概念>`;scope 缺省為 concept;選題、提煉段、專步排程、重練意圖之消化同讀) |
| createExtractLedger | file, [o] | 失敗帳(行程內單一共享物件;每次 save 原子寫整份) |
| extractStuckOf | data, [opt], [opt.min] | 失敗帳中連續失敗達門檻者(外部巡檢之列示;檔頭【帳之格式只此一處】):核心鍵之 tries 或任一 &lt;專步>Tries 達門檻者;專步鍵之 &lt;專步>Tries |
| extractLedgerCorruptTextOf | info, [hint] | 帳檔損壞之告警文(唯一一份;外部巡檢之必看字樣「提煉帳檔損壞」):已隔離者附隔離檔名;唯讀讀法者註明未隔離;隔離失敗者明寫原因與壞檔仍在原位 |
| readLedgerJson | file, [o] | 讀 JSON 帳(關聯套件之 loadLedgerJson:缺檔 null、壞檔或錯形狀隔離並回報;quarantine:false 為唯讀讀法)——告警字樣由本檔組,交 o.log.warn; |
| saveLedgerJson | file, data, [o] | 寫 JSON 帳(原子;data 為 null 即刪檔) |
| bodyHashOf | md | 正文雜湊(與章節設定無關):原文標題＋內容章(不含投影章、來源章——摘要套件之 noteMaterialText)之空白正規化後雜湊。 |
| createContentCache | file, domain | 內容鍵快取:{ v:內容鍵版本, f:格式, notes:{ 筆記 id: [mtimeMs, size, 內容鍵雜湊\|null, 正文雜湊\|null] } };mtime 與大小皆同即沿用,否則讀 md 重算 |
| noteNoTopOf | note, md, rule | 筆記是否自承無最高證據等級之要件(推定之判準;檔頭【推定之判定與其快取】):摘要套件之 noTopEvidenceOf,材料同摘要之讀法——caveats 取 md 之 |
| createNoTopCache | file, rule | 推定判定之逐篇快取:{ f:格式, r:規則之指紋, notes:{ 筆記 id: [mtimeMs, size, 判定(0\|1), 記錄之 caveats 指紋] } }——md 之 mtime 與大小皆同即沿用 |
| saveNoTopCache | env, log | 存推定判定之快取(派生檔:寫不進只 WARN——下次以 md 重判,不影響本輪之渲染) |
| requestRebaseline | dirs, at, ids, [opt] | 指示下一輪以現值重設內容基準(逐 id 名單;實際重設由提煉段之維護執行後刪除已處置之 id)——只對名單內之筆記生效。已有名單者合併(同 id 以本次之指示者與時刻為準) |
| cancelRebaseline | dirs, ids | 取消指示(存量處置套用後對未變之筆記、回退之筆記;指示者不限):自名單移除,名單空即刪檔 |
| rebaselineDone | dirs, ids | 已處置(提煉段之維護對名單內之筆記以現值重設基準畢):只刪已處置之 id——所屬核心維護失敗者由呼叫端不列入,保留至下輪 |
| rebaselineIdsOf | dirs, [opt] | 讀重設基準之名單(提煉段之維護、存量處置之連鎖斷言同讀);名單檔不存在回空,壞檔回空並經 opt.onError 回報(不靜默——壞檔若不處置即永不生效); |
| readRegenIntents | dirs, [o] | 讀重練意圖(壞檔隔離並告警;stamp 為隔離檔名之時戳) |
| writeRegenIntents | dirs, data | 寫重練意圖(原子;無意圖即刪檔) |
| isExtracted | note | 筆記是否已納入提煉(曾被任一核心消化;抓取套件之 noteConsumedOf——記錄之 extractedAt 非空) |
| noteTitleFnOf | [notesById] | 筆記標題之讀取函數(覆核與重審之提示詞以標題標示筆記;單一規則):以筆記 id 取記錄之標題,無標題或不在記錄者回 id |
| markExtracted | notes, notesById, ids, at | 標記筆記已納入提煉(寫筆記記錄之 extractedAt——欄名取抓取套件之 NOTE_FIELDS,與 isExtracted 之讀同一欄;提煉段與投影寫入器之落盤同讀): |
| consumedNeedsRebaseline | consumed, change | 重設內容基準之判準,以「已納入提煉」之事實判(只持有該事實、不持有筆記記錄之呼叫端用之——如存量處置之宿主持有摘要套件回報之 consumed): |
| needsRebaseline | note, change | 筆記之變更是否須重設提煉之內容基準:已納入提煉,且內容或標題有變(變更之旗標由摘要套件之還原閘與存量處置給出)—— |
| extractMaterialOf | note, [md] | 檢定標準 ES2／ES16 之出處材料:內容章＋原文標題＋發布時間(不含投影章——投影章由邊庫產生,不是該筆記之內容) |
| yearOf | v, [last] | 由字串取年份(19xx／20xx 之第一個;取不到回 null) |
| selectNotes | candidates, [opt], [opt.limit], [opt.sourceCap], [opt.publishedOf], [opt.sourceOf], [opt.conflicts], [opt.levels], [opt.newestShare], [opt.triesOf] | 選篇 |
| liveCoresOf | cores | 現存之核心記錄(非分身;含類別核心——索引、清單與外部巡檢之語意) |
| isPrimaryCore | c, cores | 是否為其 (scope, 正規化鍵) 之主核心(coreForKey 所選者;分身與非主者為 false;不限 scope) |
| isMainCore | c, cores | 是否為概念層之主核心(scope 'concept'〔缺省即 concept〕且為其鍵之主核心——掃描、重審預覽、同義核對與概念層專步之對象) |
| coreForKey | cores, scope, key | 核心身分綁定:在 (scope, 正規化鍵) 相同之核心中選唯一主核心——排除已併入他核心者(status 'merged'); |
| twinsOf | cores, primary | 同 (scope, 鍵) 之其他核心(分身:非主核心且未標 merged) |
| isReady | note, nowMs, [graceDays] | 筆記是否已可提煉:已關聯(關聯套件之 isRelated——「已關聯」之判定之單一來源),或建立逾寬限天數(關聯積壓時不永久卡住) |
| groupByConcept | notes | 依概念分群:每篇筆記之第一個有效標籤為主標籤、其餘為次標籤(同一篇折疊成同一鍵之多個標籤只入群一次; |
| pickConcepts | notes, cores, [opt], [opt.minNotes], [opt.minPending], [opt.maxWaitDays], [opt.notesPerTarget], [opt.catchup], [opt.graceDays], [opt.attempts], [opt.now] | 概念層選題:新核心之主標籤可提煉筆記 ≥ minNotes;既有核心之 pending ≥ 每批,或(pending ≥ minPending 且等待 ≥ maxWaitDays); |
| orphanNotes | notes, cores, [opt], [opt.minNotes], [opt.maxWaitDays], [opt.graceDays], [opt.now] | 孤兒筆記(類別後備之唯一候選):主概念(第一個有效標籤)無概念核心、該主概念之主標籤可提煉篇數未達新核心門檻、 |
| pickCategories | notes, cores, [opt], [opt.minNotes], [opt.minGain], [opt.notesPerTarget], [opt.maxWaitDays], [opt.graceDays], [opt.attempts], [opt.now], [opt.fallbackCategory] | 後備：類別層選題（預設停用，由呼叫端以孤兒筆記呼叫；見 orphanNotes）。類別層較粗，寧可少做也不要產出泛論；類別層之筆記一律視為主標籤。 |
| defaultRules | vocab, limits | 預設規則表(資料):{ id, text, priority }——數字小者優先;起草、整合、審計、修訂、終審、整併共用同一份 |
| extractDomainShapeProblems | domain | 提煉 domain 之形狀問題(注入整組 domain 之檢核;成員表 EXTRACT_DOMAIN_MEMBERS):恆必填之成員缺之、函數成員非函數(選填者給了亦然)、 |
| createExtractDomain | [opt], [opt.vocab], [opt.limits], [opt.prompts], [opt.locale] | 建立提煉之內建領域預設 |
| buildIntegratePrompt | ctx | 整合提示詞:三份候選差量 → 一份差量(每條附 via) |
| buildAuditPrompt | ctx | 審計提示詞:整合後之差量 → 問題清單(只指出、不改稿) |
| buildRevisePrompt | ctx | 修訂提示詞:差量＋審計意見 → 補丁 {edits, adds, removes} |
| buildAcceptAppendix | ctx | 終審附錄(審計與修訂摘要,≤2,000 字):附於 domain.buildReviewPrompt 之後;附錄意見須自行對照筆記核實,不屬實者 keep |
| foldScript | s | 字形折疊:NFKC 後簡轉繁(比對用,不改寫內容) |
| normText | s | 比對用正規化:字形折疊、小寫、去空白與標點符號 |
| bagOf | s | 雙字組袋(快取):單字元字串以該字為一袋 |
| containment | a, b | 有向包含率:a 之雙字組有多少比例出現在 b(a 為空回 0) |
| bestContainment | a, list | a 在清單中之最佳包含率 |
| mutualContainment | a, b | 雙向包含率(兩方向之較小者):判「實質相同」用,避免短句被長句包含即誤判重複 |
| sameNegation | a, b | 兩句之否定詞集合是否一致(字形折疊後比對) |
| sameSubstance | a, b, [thr] | 「實質相同」判定(重複轉 confirm 之自動條件):雙向包含率 ≥ thr、數字集合相同、否定詞集合一致——三者皆成立才算 |
| previewRecheck | deps | 列出各主核心之重審項(唯讀;不寫快取、不改狀態) |
| listCores | stores | 列出現有核心(排除已併入他核心之分身;依版本、筆記數降冪) |
| regenCore | stores, conceptArg, opt, opt.dirs, [opt.lockFile], [opt.staleMs], [opt.stamp], [opt.by], [opt.clock], [opt.dryRun] | 打掉指定概念的核心:意圖先記 → 封存狀態檔(連 .prev)與 md(改名至核心之封存目錄,不刪)→ 刪核心記錄 → 結案該核心之待判 → 標 done; |
| rollbackCore | stores, conceptArg, opt, opt.dirs, opt.domain, [opt.toVersion], [opt.lockFile], [opt.staleMs], [opt.stamp], [opt.by], [opt.clock], [opt.dryRun] | 令指定概念之核心回退至指定版本(至少回前一版;來源唯一為 .prev,見檔頭):被回退之版本封存(狀態檔複本)、回退後之狀態記一筆 changelog(mode 'rollback', |
| coreVersionsByProvenance | stores, opt, opt.dirs, [opt.stamp], [opt.stage], [opt.provider], [opt.seat], [opt.since], [opt.until] | 依產出鏈取核心版本(純讀):逐核心讀狀態檔之 changelog,取 produced 合於條件者 |
| reviveClaims | deps, opt, opt.core, opt.ids, opt.by, opt.ruling, [opt.lockFile], [opt.staleMs], [opt.stamp] | 還原可還原之撤回(使用者裁示):閘 → 裁示紀錄 → 落盤(程式寫入器)→ 結案相關待判;沿革 |
| replyObjectOf | text, keys, [accept] | 自文字中取出「含任一指定鍵」之 JSON 物件:由後往前取第一個 accept(obj) === true 者;未給 accept 或皆不過時取最後一個含鍵者 |
| checkDraft | j | 起草棒(與整合棒)之形狀檢查(嚴格布林;交 w-dispatch-ai 之 check,並為解析器之合格判定):須有 ops 陣列 |
| checkAudit | j | 審計棒之形狀檢查(嚴格布林;交 w-dispatch-ai 之 check,並為解析器之合格判定):須有 issues 陣列 |
| checkPatch | j | 修訂棒之形狀檢查(嚴格布林;交 w-dispatch-ai 之 check,並為解析器之合格判定):edits、adds、removes 至少一個為陣列,且給了者皆為陣列 |
| checkVerdicts | j | 終審棒之形狀檢查(嚴格布林;交 w-dispatch-ai 之 check,並為解析器之合格判定):須有 verdicts 陣列 |
| parseDraft | s | 起草棒之解析器(交 w-dispatch-ai 之 parse;回 null 即該家失敗、換遞補):取最後一個過 checkDraft 者 |
| parseAudit | s | 審計棒之解析器(交 w-dispatch-ai 之 parse;回 null 即該家失敗、換遞補):取最後一個過 checkAudit 者 |
| parsePatch | s | 修訂棒之解析器(交 w-dispatch-ai 之 parse;回 null 即該家失敗、換遞補):取最後一個過 checkPatch 者 |
| parseVerdicts | s | 終審棒之解析器(交 w-dispatch-ai 之 parse;回 null 即該家失敗、換遞補):取最後一個過 checkVerdicts 者 |
| normalizeDelta | j | 差量之形狀正規化(不改語意):誤放在 ops 裡之「略過」移到 skipped(模型會輸出 {"op":"skipped",…},不移則以「未知操作」被拒); |
| textFieldsOf | op | 操作之全部文字欄(數字紮根、正體、提及筆記、外洩之受檢對象):頂層、revise 之 fields、爭議方(sides／sides_add)、拆分各部(parts)、 |
| bracketRefs | op, state | 補上既有條目編號之〔〕(不修改輸入) |
| opClass | op, state | 操作類別:'constructive'｜'destructive' |
| rewriteTextFields | op, fn | 以 fn 改寫操作之全部文字欄(與 textFieldsOf 同一欄位集;不修改輸入) |
| guardOps | ops, ctx | 對一份差量逐條守門(不修改輸入;回傳處理後之操作與紀錄) |
| normalizeConflictDecl | list | 宣告之正規化:{ edge(R 編號), disposition(在清單內), reason(單列;入待判之理由) };不合者丟棄 |
| conflictDisposedOf | s, ends, [o] | 一條衝突邊於落地狀態之去向(結構判定) |
| es5RowsOf | s, ctx | 檢定標準 ES5 之逐邊判定(符合度掃描與存量處置同一份):已見之衝突(seenConflicts)中兩端皆為已消化存活筆記者,判其去向—— |
| es5ReopenOf | s, ctx | 檢定標準 ES5 之回頭檢查(維護段;無 AI):已見之衝突中,兩端皆為已消化存活筆記、無處置結構(conflictDisposedOf,不限版)且未交 RS4 核對者—— |
| leakProblem | text | 文字之流程外洩(ES1;新進之納入閘與存量掃描同一判定):第一個出現之 LEAK_PHRASES |
| scriptBadOf | script, text | 文字之字形問題數(ES3;新進守門、存量掃描與存量處置同一判式):去掉非本篇文字之片段(`[[連結]]` 與網址;抓取套件之 withoutForeignSpans)後, |
| weakEvidenceProblem | p, [ctx] | 弱證據參數須註明限制(ES13;新進之納入閘〔試套之結果〕與存量掃描同一判準):證據等級為最低級、未評估或不在清單者,conditions 須含限制語 |
| itemsInScopeOf | state | 正體之受檢範圍(ES3;存量掃描與存量處置同一份):主張、參數、待解問題之非終態且非已結案者;爭議除撤回外皆檢(已解決之爭議仍檢)——依集合序 |
| annotationProblems | c | 主張之標注問題(ES4):有效主張之銳評必填;principle／rule 之利與弊各須有內容(出處沒有時寫「出處未載」);temporal 須有期間; |
| principleDocsProblem | sourceIds, [docIdOf] | principle 跨篇之問題(ES12):存活出處之相異文件 ≥2(同一文件之多筆記只算一份) |
| noteMentionsOf | text, [codes] | 文字中提及筆記之處(ES17):筆記連結 [[…]] 與批內代號(codes 給定時只認本批代號——如型號「N95」不是代號) |
| groundingOf | text, materials | 數字紮根之判定(ES2、ES16):文字之數字事實須見於材料;材料有不可得者(null)而有未紮根之數字 → 未能判定 |
| itemTexts | key, x | 條目之全部文字(檢定用;代號〔C12〕等由數字共用件自行去除) |
| checkCore | state, [ctx] | 檢定一個核心(ES1～ES17;逐條目一筆結果,field＝條目 id) |
| relationTypeNowOf | relDomain | 關聯型別之現名化(單一規則;提煉段讀邊與 ES5 之判定材料同讀):型別解析(關聯 domain 之 resolveType)得到者為現名,解析不到者以原值; |
| es5CtxOf | edges, holds, relDomain | 檢定標準 ES5 之判定材料(checkCore 之 conflictEndsOf／rs4HeldOf;符合度掃描與存量處置同一份):衝突邊之兩端、已交衝突核對(RS4)者 |
| disputeHashOf | d, [keyOf] | 爭議之內容雜湊(問題、各方立場／條件／basis／所引主張／出處,與各方出處之內容鍵——判定所讀之素材,出處內容變即重判〔終審 §3 D5g〕;覆核紀錄之對象版本) |
| doubtCheckedOf | state, d, [keyOf] | 現存疑是否已覆核(狀態之 doubtChecks 記錄與現存疑同版、同次、同素材,且為本標準之現行版本——標準改版即重檢)。 |
| disputeDueOf | state, [o] | 到期之存疑爭議 |
| disputeHoldSetsOf | rows, [retryRequested] | 待判登錄(本標準)→ 逐核心之「不再自動排入」之材料:待判中(未結、非要求重試)之爭議 id、已豁免之爭議與其豁免時刻(專步與掃描同一讀法) |
| disputeHeldIdsOf | state, [o] | 不再自動排入之爭議 id:待判中者;使用者豁免(保留爭議與存疑)且其後無新的終審存疑者(存疑時刻不晚於豁免——以當下狀態判) |
| disputeProgressOf | state, [o] | 一核心之本標準進度(掃描之 ES14 列由狀態推得——覆核紀錄只在狀態之 doubtChecks,不另寫檢核紀錄〔終審 §3 D5g〕): |
| disputeItemsOf | state, ids | 受檢項(每則爭議一項):文字與所引出處筆記 |
| checkDisputeVerdictOf | raw, [nSides] | 單票驗證 |
| seatDisputeVotesOf | json, sidesOf | 一席之回覆({ checks:[{ index, verdict, reason, kinds?, annotations? }] })→ 逐項票(讀法見 panelVotes 之 votesByIndexOf);同編號矛盾者作廢為缺票 |
| checkDisputeChecks | j | 覆核席之形狀檢查(爭議覆核):須有 checks 陣列 |
| parseDisputeChecks | s | 覆核席之解析(爭議覆核;取最後一個過 checkDisputeChecks 者) |
| dissolveOpOf | item, vote, [kinds] | 以一票組拆解操作(dispute_dissolve;與起草者提出者同形,交同一納入閘)。拆解時轉為主張之方(toClaim),其種類須在清單內、標注須為物件—— |
| runDisputeCheck | o | 判定小組之執行(依出處字數分頁;每頁交 runPanelPage——第一、二席並行(第二席項序打亂)→ 未成立且可成立者叫第三席;見檔頭【判定小組】) |
| createOpStandards | ctx | 建立一個 pass 之操作檢定器 |
| opStandardsCtxOf | o | 檢定器之 ctx(createOpStandards 之九鍵;各 pass 同一組法):docIdOf 由筆記記錄取 docId(無者以筆記 id 當文件),證據規則與弱證據句取 domain |
| applyCtxOf | domain, [o] | applyDelta 之 ctx(各 pass 同一組法):主張種類與長度上限取 domain,其餘由呼叫端給;batch 收斂為 [{ code, id }] |
| gateOps | ops, o | 操作守門 → 納入閘(檔頭【閘之組合只此一份】):失敗之轉接一種——每條被拒之操作附理由陣列(「守門：…」或「&lt;標準>：&lt;細節>」) |
| orphanCandidatesOf | s, [has] | 本核心之候選筆記:已消化、未撤、記錄仍在者(依消化序) |
| orphanHashOf | claim, cands, [keyOf] | 主張之受檢雜湊(ES8):斷言＋證據性質＋候選筆記 id(排序)＋各候選之內容鍵(判定所讀之素材;候選內容變即重判——終審 §3 D5g) |
| orphanNeedsOf | s, o | 本核心須(重)檢之失撐主張 |
| checkOrphanVerdictOf | raw, labels | 單票驗證 |
| sameOrphan | a, b | 同一頁兩票相同:同為 none,或同為 supported 且所列筆記有交集 |
| seatOrphanVotesOf | json, indices, labels | 一席之回覆 → 逐項票(讀法見 panelVotes 之 votesByIndexOf);同編號矛盾者作廢為缺票 |
| checkOrphanChecks | j | 覆核席之形狀檢查(失撐找支持):須有 checks 陣列 |
| parseOrphanChecks | s | 覆核席之解析(失撐找支持;取最後一個過 checkOrphanChecks 者) |
| packOrphanPages | notes, sizeOf, [cap] | 候選筆記分頁:依序放入,頁內字數逾上限即開新頁;單篇超過上限者獨佔一頁(不截斷) |
| agreedLabelsOf | d | 成立之 supported:成對兩票所列筆記之交集(標號) |
| runOrphanCheck | o | 失撐主張之找支持(判定小組;逐頁交 runPanelPage,跨頁合成;見檔頭【判定小組】) |
| panelWhyLabelOf | [why] | 未成立原因之字樣(無對應者回原值;未給視為缺票) |
| voteTextOf | d, [o] | 判定小組各席之票之文字(檔頭⑦;日誌、待判之理由與覆核紀錄之細節同一格式):`<席>:<供應者>:<裁決>（<理由>）`,各席以「；」相接; |
| verdictFieldsOf | raw | 一票之欄位(檔頭①):裁決值去頭尾空白並轉小寫、理由之連續空白收成一格 |
| votesByIndexOf | json, o | 一席之回覆({ checks:[{ index, … }] })→ 逐項票(檔頭②):以編號對應、只收本席所見之項、同編號矛盾者作廢為缺票 |
| panelRetryOf | [d] | 判定小組之結果是否為「未收到可用之兩票」(檔頭③;缺票或同一供應者——重試之對象;無結果亦然) |
| panelCallOf | o, [track] | 判定小組執行器之呼叫(檔頭④):呼叫端之 o.call(段名, 席位, 提示詞)=>{ ok, json, providerId, stopped, unset?, oversize? } 轉成單頁執行器之 |
| runPanelPages | o | 逐頁之驅動(檔頭⑤):放不下之頁對半分、單項仍放不下即「材料過大」、中止即已判之頁照回 |
| supportClassOf | v | 票之類別(判定小組之「相同」、評分與逐案測試之比對同讀):受支持(supported)與否——納入與否是二元問題;contradicted／insufficient／overclaim |
| claimAssertion | c | 主張之受檢文字(文字＋條件＋期間——條件與期間是斷言之範圍,須一併受出處支持) |
| supportItemsOf | ops, ctx | 受檢之斷言 |
| checkSupportVerdictOf | raw, [labels] | 單票驗證 |
| seatSupportVotesOf | json, [indices], [labelsOf] | 一席之回覆({ checks:[{ index, verdict, by?, reason }] })→ 逐項票(讀法見 panelVotes 之 votesByIndexOf);同編號矛盾者作廢為缺票 |
| checkSupportChecks | j | 覆核席之形狀檢查(出處支持覆核;交 w-dispatch-ai 之 check):須有 checks 陣列 |
| parseSupportChecks | s | 覆核席之解析(出處支持覆核;交 w-dispatch-ai 之 parse;取最後一個過 checkSupportChecks 者) |
| supportCheckCallOf | call | 覆核席之呼叫(綁 parseSupportChecks／checkSupportChecks;新進之閘與存量覆核同一份):(棒, 席, 提示詞) → 呼叫包裝之結果 |
| packSupportPages | items, sizeOf, [cap] | 分頁:項依序放入,頁內出處材料(去重)之字數逾上限即開新頁;單項超過上限者獨佔一頁 |
| runSupportCheck | o | 出處支持之覆核(判定小組;每頁交 runPanelPage,見檔頭【判定小組】) |
| supportByEffects | items, decisions, ctx | 受支持之判定對操作與出處排除集之效果(⑳;不支持之出處衍生排除集):成立受支持而兩席皆未列為支持之出處—— |
| revisableOf | d | 判定小組之結果是否可修訂:成立不受支持,成立之各票(明確且不受支持者)原因含 overclaim、無 contradicted |
| notSupportedReasonsOf | d | 成立之不受支持各票之說明(修訂提示詞用:「出處只支持什麼」) |
| fieldsOf | it, [base] | 受檢項之現行文字欄(修訂之起點) |
| applySupportFixes | op, fixes | 修訂之結果套回操作(回新操作,不改輸入):add 改 text／conditions／period;revise 改 fields 之同名欄(條目原有之欄位由 fields 覆寫); |
| checkSupportRevise | j | 修訂席之形狀檢查(交 w-dispatch-ai 之 check):須有 fixes 陣列 |
| parseSupportRevise | s | 修訂席之解析(交 w-dispatch-ai 之 parse;取最後一個過 checkSupportRevise 者) |
| supportFixesOf | json, indices | 一席之修訂回覆 → 逐項修訂(text 非空者;drop 或缺者不列——呼叫端照原處置) |
| runSupportRevise | o | 依出處收斂措辭之修訂呼叫 |
| stockHashOf | claim, live, keyOf | 主張之受檢雜湊(ES9 存量) |
| stockNeedsOf | s, o | 本核心須(重)檢之主張 |
| pickStock | rows, perRun | 跨核心之選取:從未檢者先、其次重檢(隔離者之重判與一般重檢同級);同級依核心 id、主張序;截至 perRun |
| editDistance | a, b | 兩字串之編輯距離(Levenshtein;以字元計,中文一字一字元) |
| pairKeyOf | a, b | 一對概念之鍵(無序;字典序前者在前,以「 ⇄ 」相接——待判與檢核之 oid,列表可讀) |
| pairOfKey | key | 配對鍵 → 兩概念名(pairKeyOf 之逆;鍵不含分隔者回 ['', '']) |
| synonymHashOf | key, [a], [b] | 檢核雜湊(兩概念名＋判定所讀之素材:兩側之本質與主張文字——名稱或素材變即重判;終審 §3 D5g) |
| nameCandidatesOf | names | 名稱相近之候選對(程式;見檔頭) |
| proposedCandidatesOf | json, names | AI 提議之候選對(驗證:兩名皆在名單、不同名);格式 { pairs:[{ a, b, reason }] } |
| synonymCandidatesOf | o | 同義核對之候選對與其素材(專步與掃描同一函數;終審 §3 D5g):主核心(概念層與類別層)之名;候選＝名稱相近(程式)∪ 已存之提議 |
| synonymDueOf | sc, o | 候選對中之須檢者(專步與掃描同一判定):排除待判中(使用者;pipeline 者到期即排)、已有同素材之檢核紀錄者、使用者已豁免且素材未變者 |
| checkSynonymVerdictOf | raw | 單票驗證 |
| seatSynonymVotesOf | json, indices | 一席之回覆({ checks:[{ index, verdict, reason }] })→ 逐項票(讀法見 panelVotes 之 votesByIndexOf);同編號矛盾者作廢為缺票 |
| checkSynonymChecks | j | 覆核席之形狀檢查(同義核對):須有 checks 陣列 |
| parseSynonymChecks | s | 覆核席之解析(同義核對;取最後一個過 checkSynonymChecks 者) |
| checkSynonymProposals | j | 提議席之形狀檢查(同義提議):須有 pairs 陣列 |
| parseSynonymProposals | s | 提議席之解析(同義提議;取最後一個過 checkSynonymProposals 者) |
| runSynonymCheck | o | 判定小組之執行(一頁,交 runPanelPage:第一、二席並行(第二席項序打亂)→ 未成立而可成立者叫第三席;見檔頭【判定小組】) |
| auditExtractStandards | deps, [opt], [opt.only], [opt.material], [opt.materialOf], [opt.onNote], [opt.maxIds], [opt.disputeCheck], [opt.nowMs] | 提煉檢定標準之符合度掃描(唯讀) |
| extractScanOf | rep | 掃描結果 → 總覽之形狀(與他工作之掃描合併用;抓取套件之 standardsScanOf):標準列之對象改為 EXTRACT_SCAN_OBJECT;AI 列之計數欄 null 補 0、 |
| planCoreStockFix | deps, [opt], [opt.stds], [opt.ids], [opt.limit], [opt.material], [opt.at] | 預演:列出各核心之處置(不寫任何東西) |
| applyCoreStockFix | deps, plan, [opt], [opt.material], [opt.at], [opt.stamp], [opt.ledgerFile], [opt.onRow] | 套用預演之計畫:核心逐件以現值重算再寫(經核心寫入器)、即記帳;修不了者登錄使用者待判(同一核心同一標準一筆);已不再違反之未結登錄結案 |
| verifyCoreStockChain | deps, rows | 套用後之連鎖斷言(本套件可驗者):核心列——狀態檔可寫、版號＝處置後應有者(有 ES3 修正者為處置前＋1)、內容指紋＝帳列之 after.hash(未被他處覆寫; |
| readCoreStockLedger | file, [opt], [opt.since], [opt.at], [opt.allowBad] | 讀處置帳(JSONL;抓取套件之帳協定):本模組之列(核心列、核心物件之待判列與結案列),排除回退列與已被回退者;檔案不存在回空陣列 |
| rollbackCoreStockFix | deps, rows, [opt], [opt.at], [opt.ledgerFile], [opt.acceptCurrent] | 回退(逐列;檔頭【回退逐列】):給定之列中本模組之列依逆序撤銷——核心列:現值版次＝處置後之版次者寫回處置前之整份狀態(同一落盤路徑之 restore; |
| edgeSeenSyncOf | dirs | ES10 之邊庫快照之連鎖處理器(掛於關聯之存量處置之套用與回退;檔頭【連鎖】):字形修正後,快照中原與舊值同步者換為新值之簽章; |
| stateFingerprintOf | state | 核心狀態之內容指紋:去落盤簿記(rev、renderHashes)與衍生欄位(條目與各方之 evidence)後之正規化 JSON 之雜湊——存量處置之帳列 after.hash |
| coreFixOf | state, [ctx] | 核心之存量確定性處置 |
| conflictGoneOf | s, o | 衝突已不成立(關聯段重評之撤銷／降級;帳驅動,事件為關聯套件之衝突事件帳 readConflictEvents,經 core/relatePackage): |
| recheckItemsOf | s, o | 重審項(純判定):changed(被引用之存活出處內容已變)、conflict(衝突邊觸及被引用之存活出處而未見過)、conflictGone(見 conflictGoneOf;給 conflictEvents 才判)、 |
| pickRecheck | items, slots, [o] | 本批之重審筆記(至多 slots 篇,同一篇之多項併為一篇):changed 先、conflictGone 次之、relationChanged、conflictReason(關聯變更,ES10)再次、 |
| recheckDue | items, o | 僅重審 pass 是否到期:有立即到期之理由(URGENT_RECHECK_REASONS);或湊批之理由(conflict、partner)之篇數 ≥ 門檻; |
| edgeSigOf | e | 邊之簽章(型別＋理由雜湊;差分用) |
| edgeSnapshotOf | edges, at, [swaps] | 邊庫快照(寫檔之內容) |
| relationEventsOf | prev, edges, [audit], [o] | 影響事件(快照差分;撤銷以稽核為證) |
| impactOfCore | s, events, [o] | 一個核心之處置(純判定;不改狀態) |
| applyImpact | s, plan, [o] | 套用處置於狀態(純函數;回傳新狀態):夥伴候選之增刪、重審項之併入(同一筆記同一邊者以新代舊)、已刪筆記之夥伴移除 |
| impactLedgerRowsOf | events, perCore, at | 處置紀錄之列(寫 extract-impact.jsonl):candidate／drop-candidate／recheck 逐事件逐核心一列;none 依理由彙整一列(邊 id 清單); |
| registerHolds | env, ctx, o, opt | 待判登錄(先記後寫之「記」;落盤之前):逾限筆記(ES15;未涵蓋逾限、md 讀不到逾限)、出處支持覆核判不了之筆記(ES9 筆記層;首次 pipeline、 |
| closeHolds | env, ctx, o | 落盤之後之結案與檢核紀錄:重送已涵蓋(ES15)、ES9 筆記層重送後已涵蓋且未再判不了、爭議(ES14)與主張層(ES9 存量、ES8)之已判定者結案; |
| settleHolds | env, ctx, o, rev | 狀態無變(不落盤)之專步落帳:登錄即寫、結案即寫(無落盤可失敗,不須補償;ctx 之 rev 為現 rev) |
| compensateHolds | env, ctx, concept, undo | 落盤失敗之補償(先記後寫之「撤銷」):依登錄之逆序還原前像——有前像者寫回(同鍵重登會改 tries／owner／at 並清重試要求,不以結案代之)、 |
| sweepStaleHolds | env, log, stat | 清掃已不適用之未結待判(維護段;置於重送名單之前——否則落盤未完成之假待判會被重送):逐類判準—— |
| claimChecksOf | env, coreId, s | 本核心各主張之檢核紀錄(物件 claim;ES9 存量與 ES8 之須檢判定用) |
| esPageSizeOf | std, [pageSize] | 該標準之每頁案數(ES8 恆 1;安裝方之逐案執行器用之公開 API——評分之角色以抓取套件之 benchPintOf 驗角色參數) |
| esPageOf | std, cases, o | 一頁之組法(頁組法六條件見檔頭;不呼叫 AI) |
| esPagesOfCases | std, cases, o | 全部頁之組法:依題組之序每 esPageSizeOf 案一頁 |
| esVotesOf | page, data | 一席回覆之逐項票(正式之單票驗證;項編號限本頁) |
| esByMatchOf | vote, [expect], [idOf], [o] | 受支持之票所列之支持出處是否合應然(ES9／ES8 同一規則):票所列(標號換成 id)須非空且皆屬應然之 by;應然未列 by 者——required 為 true |
| esSupportClassOf | vote, [expect], [idOf] | ES9 之類別(supportClassOf;應然列了支持之出處者,受支持之票所列須非空且皆屬應然——否則 ES_BY_MISMATCH) |
| esOrphanClassOf | vote, [expect], [idOf] | ES8 之類別(supported／none／unsure;應然為 supported 者,票所列之支持筆記須非空且皆屬應然——否則 ES_BY_MISMATCH) |
| esSynonymClassOf | vote | ES11 之類別 |
| esExpectClassOf | std, expect | 應然之類別(與各標準之票之類別同一組) |
| esSuiteProblems | set | 題組層之出處一致性:同一出處 id 於題組內(各案之出處、爭議各方之出處)之標題與內文須相同——頁內以出處 id 去重標號(同正式),內容不同即頁內只見 |
| coreStateOf | [spec], [o] | 案 → 合成之核心狀態(見檔頭【案 → 合成之核心狀態】):精簡之描述補齊正式條目之全部欄位;未給 id 者依集合序配發(C1、D1、P1、Q1…)、編號計數接在 |
| disputeCaseOf | input, [o] | 題組之爭議 → 合成之核心狀態與正式之受檢項(dissolveUsableOf 與題組之檢核同讀):各方之出處為題組之出處;所引主張(claims)成為狀態中之主張, |
| dissolveUsableOf | vote, input, domain, [o] | 非對立之票之拆解欄位是否可用(與正式爭議覆核之拆解同一路徑,見檔頭【拆解可用】) |
| reviseReasonsOf | votes | 修訂案之覆核說明:案之結構化投票(兩席判語氣超出證據之票 [{ verdict, reason }])經正式之 notSupportedReasonsOf(同正式修訂提示詞之項之 reasons) |
| reviseVotesProblems | votes | 修訂案之投票之形狀與可修訂性(正式之 revisableOf:成立不受支持、原因含 overclaim、無 contradicted) |
| reviseCaseOf | input, domain, [o] | 修訂案(見檔頭【修訂案】):原操作、受檢項、修訂項之欄與閘 |
| esDisputeClassOf | vote, input, domain, [o] | ES14 之類別(對立與否;非對立之票之拆解欄位不可用者為 ES_NOT_NOFIELDS) |
| esCaseInputProblems | std, c | 題組之案之最小形狀(頁組法所讀之欄位;各標準之應然另驗) |
| extractPromptId | domain, seats | 提煉提示詞識別(檢定標準 ES15 之重送條件):起草提示詞模板(空輸入)＋規則表＋起草席位鏈——任一改變即視為「提示詞或席位已變」 |
| stageExtract | [opt], [opt.chain], [opt.tap], [opt.domain], [opt.shouldStop], [opt.minNotes], [opt.notesPerTarget], [opt.parallel], [opt.categoryFallback], [opt.benchRoleOf], [opt.deadline], [opt.minRemainingMs] | 提煉子階段:選題(概念層、類別層後備)→ 並行逐核心(待審裁決 → 整併(到期時)→ 3+3 提煉批次×追趕)→ 軟性截止。 |
| aiCallLogOf | tag, log, add | 逐棒日誌與呼叫計數(各棒之 onCall;3+3、待審、各專步與同義專步同一份):每次失敗之嘗試 WARN、成交 INFO、全鏈失敗 WARN |
| backoffDaysOf | n | 專步失敗之退避天數(第 n 次連續失敗後:1、2、4 天,之後恆 4 天;各專步與同義專步同一規則) |
| stepFailNote | n | 判定小組專步(爭議、存量、失撐、同義)之專步層失敗之日誌尾段:連續次數與退避(持續失敗須看得見;次數即失敗帳之 &lt;mode>Tries) |
| mwLoadState |  | 錨點:loadState(載入真理):狀態檔分流(正常／壞檔或遺失而上一版救得回者立即修復——隔離、高水位、落盤、投影／遺失而無上一版則跳過／ |
| mwSelectNotes | [opt], [opt.notesPerTarget] | 錨點:selectNotes(選篇):候選以狀態之 consumed 再濾一次;配發 N 代號;分節摘要。待審模式以待審操作所引之筆記為「批」;整併模式無筆記 |
| mwPass |  | 錨點:pass(3+3 提煉:三家獨立起草 → 整合 → 審計 → 修訂 → 終審 → 程式套用;workflow/runPass)。 |
| mwRenderState |  | 錨點:renderState(版型組裝:自狀態渲染 md,不落地;replace 此環＝換核心版型) |
| mwPersistState |  | 錨點:persistState(落盤:dirty → 狀態(CAS)→ 再驗 rev → md(手改偵測)→ cores 記錄 → extractedAt → 分身 → 清 dirty) |
| failStreaksOf | env, ledger, stat | 各專步之專步層連續失敗(失敗帳之 &lt;mode>Tries;僅重審、本質、判定小組三專步):現存核心(非 merged)之鍵中之最大值,同義專步取其全域鍵—— |
| createSteps | o | 本輪之步驟序列與專步排程(提煉段於選題後建立):serve(t)＝一個目標之步驟序列(待審 → 專步之目標 → 整併(到期時)→ 提煉批次×追趕; |
| consumeRegenIntents | env, log | 重練意圖之消化(每輪開工;ops/regenCore 先記之意圖):已完成者清該核心之失敗帳與影響留待後刪意圖(帳之寫者只有管線); |
| redoDirtyProjections | env, domain, log, stat | 前次中斷者之投影補做(dirty 標記;無 AI;置於待判之清掃之前——首次提煉中斷者於此才有記錄,否則其待判被當成核心不在):逐標記依狀態分流—— |
| maintainCores | env, domain, log, stat, k | 每輪開工之無 AI 維護(停用輪之後、時間守門之前;順序 dirty 補做 → 本步 → 選題):逐主核心一次載入、至多一次寫入—— |
| runSynonymStep | o | 同義核心核對專步 |
| triedOf | r | 每次嘗試之成交／失敗(遞補鏈逐家;失敗者留原文前 400 字供診斷——否則長時間失敗後落遞補者原因無紀錄) |
| extractAiCall | ai, o | 單棒之呼叫(見檔頭之步驟與歸類) |
| callerOf | ai, [common] | 單棒之呼叫函數(一份;3+3 之各棒、待審裁決、各判定小組專步與同義專步之 call 皆以之組):把每段共同之選項(截止感知、逐棒紀錄、 |
| extractFanout | ai, o | 起草三席(多開;同一份提示詞,三席並行,不進工作流之內建整合——候選交呼叫端之程式處理) |
| applyWithInvariants | state, ops, applyCtx, [o] | 套用＋尾端寫入＋不變式;違反者逐條剔除後重套 |
| remapRefs | op, map | 操作內之 '@ref' 改寫(含 sides／sides_add 之 claims 與文字中之〔@ref〕) |
| prefixCandidate | delta, seat, [state] | 候選加席位前綴:每條操作給穩定 id(a{席}_{n})、ref 改為 a{席}_{ref}、引用同步改寫;skipped 與衝突去向之宣告(conflicts,檢定標準 ES5)標席位。 |
| trialApply | state, ops, ctx | 試套:以 applyDelta 套於複本(不落盤),標出會被拒收之操作(_trial＝理由,_trialKind＝型別碼) |
| voteOps | cands | 跨候選計票:每條操作之支持席位(以實際成交 provider 去重) |
| programUnion | cands, votes | 程式聯集(整合失敗之降級):保留全部未被試套拒收之操作,相似者合為一條(取票多、文字長者為代表,出處取聯集;代表缺選填目標欄位〔claim、by〕 |
| refAliasOf | ops, defs | 整合員對同差量 ref 之改名表(候選 ref → 輸出 ref):候選定義操作(帶 ref)之承接者(輸出中同操作種類、_via 含其 _oid 之第一條)帶 ref 且名不同者入表—— |
| validateVia | ops, byOid | 驗證整合者之輸出:每條須以 via 指回候選操作;操作種類須同所引候選之一;改狀態類之目標須同所引候選(目標為同差量 ref〔'@名'〕且整合員已改名者, |
| droppedMajority | cands, votes, integrated | 「多數支持卻未被整合收入」之操作(交審計) |
| applyRefAliases | ops | ref 別名(新增轉確認後,原 ref 之引用改指既有條目 id) |
| refsOf | op | 操作所引之同差量 ref(去 @;含 sides 之 claims 與文字中之〔@ref〕) |
| normalizeBareRefs | ops, names | 漏寫 @ 之 ref 補回:引用欄位之值等於某個已知 ref 名(候選或本差量所定義)而非既有條目編號者,改為 '@名' |
| closeRefs | ops, cands | ref 依賴閉包:整合(或程式聯集、修訂)後之操作所引之 '@ref' 未在本差量定義時—— |
| stripProgramFields | op | 去掉程式欄位(送模型或 applyDelta 前;_i 由 applyVerdicts 自行管理) |
| runDisputePass | o, o.state, o.concept, o.ids, o.domain, o.seats, o.ai, [o.notesById], [o.contentOf], [o.noteKeyOf], [o.at], [o.keyOf], [o.shouldStop], [o.remainingMs], [o.onCall], [o.producedOf], [o.locale], [o.log] | 爭議覆核專步 |
| relationContextRows | edges, ctx | 關聯脈絡之列(純函數):只列至少一端在本批之邊;衝突型在前 → 邊時刻新到舊 → 端點 id(截斷於 max 時保留最新者,與輸入序無關)。 |
| runOrphanPass | o, o.state, o.concept, o.ids, o.domain, o.seats, o.ai, [o.notesById], [o.contentOf], [o.keyOf], [o.at], [o.shouldStop], [o.remainingMs], [o.onCall], [o.producedOf], [o.log] | 失撐主張之專責佇列專步 |
| pendingReviewPromptOf | o | 待審裁決之提示詞(終審席;runPending 與評分之待審裁決角色同讀):仍有效之待審操作之出處(含爭議各方之出處)由筆記 id 換成本批代號(與一般差量 |
| runPending | o, o.state, o.concept, [o.scope], [o.batch], o.domain, o.seats, o.ai, [o.notesById], [o.contentOf], [o.at], [o.keyOf], [o.shouldStop], [o.remainingMs], [o.onCall], [o.producedOf], [o.supportCheck], [o.locale], [o.log] | 待審裁決(終審席,單次呼叫) |
| inferOp | o | 補丁 adds 之操作缺 "op" 時,依欄位推定(只推定無歧義者;修訂員常把完整操作放進 adds 卻漏了 "op":"add") |
| issueOnOp | x, op | 意見是否指向某操作(ref＝操作之 _oid、目標 id 或新項之 ref;補丁守門、終審剔除之閘與評分之審計角色同一判準)。 |
| normalizeIssues | issues | 審計意見正規化:ref(操作 id 或條目 id)、severity、type、detail、fix |
| removalIssueOf | op, issues, [types] | 移除判準之意見面(單一來源):哪一筆審計意見足以使某建設性操作被移除——意見指向該操作(issueOnOp),且依其類型: |
| removalAllowed | op, state, issues, [reason] | 移除一條操作是否合法(補丁守門,依類別) |
| applyPatch | ops, patch, ctx | 套用修訂補丁 {edits, adds, removes}(依 ref＝操作之 _oid 定位;不以序號,序號會因移除而位移) |
| gateVerdicts | ops, verdicts, ctx | 終審裁決之閘門:剔除建設性操作須合補丁守門(否則改為 keep 並記錄);以 ref(_oid)或 i 定位,回傳以 i 為鍵之裁決供 applyVerdicts; |
| lengthIssues | ops, limits | 超限之操作 → 程式意見(交修訂縮寫):判準即 applyDelta 之拒收判準(stores/coreDelta 之 opLengthProblem 單一來源)。 |
| trimToLimit | text, limit | 新核心之本質定稿前仍超過硬上限時之最後防線:取至句界(。；！？)使其落在上限內;句界皆放不下則取至逗號,再不行硬截 |
| stateView | state, batchText, lenOf, budget, [opt] | 狀態視圖:放得下給全文(visible＝null);放不下時依與本批之相關度挑全文條目,其餘列索引 |
| rulesTextOf | domain, state | 規則表文字(起草、整合、審計、修訂、終審、待審裁決共用之單一來源):domain.rules＋條件規則 |
| touchedText | state, ops | 被操作觸及之既有條目(全文;供審計、修訂、終審與待審裁決) |
| runPass | o, o.state, o.concept, [o.scope], o.batch, [o.relations], [o.mode], [o.claimsCap], [o.onCall], [o.producedOf], o.domain, o.seats, o.ai, [o.notesById], [o.contentOf], [o.at], [o.keyOf], [o.shouldStop], [o.remainingMs], [o.promptBudget], [o.integrate], [o.candidates], [o.recheck], [o.supportCheck], [o.locale], [o.log] | 一次提煉 pass |
| supportClassOfOp | xs | 一操作之各受檢項之判定 → 類別 |
| runSupportGate | o | 出處支持之新進覆核(見檔頭) |
| supportHoldClosure | ops, seed, refsOf | 留待之閉包:留待之操作(seed)所定義之 ref 被他操作引用者,引用者一併留待(否則引用者以「所引新項不存在」被拒而遺失);遞迴至不再增加 |
| runSupportStockPass | o, o.state, o.concept, o.ids, o.domain, o.seats, [o.reviseSeat], o.ai, [o.notesById], [o.contentOf], [o.keyOf], [o.at], [o.shouldStop], [o.remainingMs], [o.onCall], [o.producedOf], [o.locale], [o.log] | 出處支持之存量覆核專步 |
| applyVerdicts | delta, verdicts, [opt] | 套用終審裁決(逐操作:keep／drop／doubt／fix;於配號前套用,故不產生跳號)——終審不得新增操作,fix 不得增加出處 |
| pendingReviewOps | state | 取出仍有效之待審操作(目標已為終態或不存在、或所依出處全數已撤者丟棄;新增類操作無目標,只以出處判),供下次交終審席以獨立差量裁決 |
| extractBenchRoleOf | id | 依 id 取角色 |
| runExtractBench | roleId, opt | 提煉之 AI 能力評分(單一角色;判準、分頁、失敗與停測、回傳形狀見核心之 runBench) |
| planExtractBench | roleId, [opt] | 評分之準備(不呼叫 AI):驗題組、建 domain、分頁、組各頁提示詞並算指紋(核心之 planBench) |
| parseExtractBenchArgs | argv | 解析 --role 並取出其餘參數(其餘參數交核心逐角色解析;--role 缺值、重複、不認得即拋;all 時給 --cases 或角色專屬參數即拋);--lang 由本套件取出 |
| runExtractBenchCli | argv, [inject], [inject.aiAdapter], [inject.log] | 命令列主流程:解析 --role(與 --lang)→ 各角色之準備期檢核(全部角色皆過才開始)→ 依序交核心之 runBenchCli(逐回進度檔、報表、--board 評比表; |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-knowledge-extract
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-knowledge-extract/blob/master/g.mjs)]
```alias
import fs from 'fs'
import * as WKnowledgeExtract from './src/WKnowledgeExtract.mjs'


let { createKnowledgeExtract } = WKnowledgeExtract


let test = async () => {
    let ms = []

    //workDir, 知識庫根目錄(唯一必填): db/log/state/knowledge/tmp 等皆由此展開, 筆記 md 位於 knowledge/notes, 核心知識 md 與狀態檔寫入 knowledge/core
    let workDir = './_test_knowledge_extract'
    fs.rmSync(workDir, { recursive: true, force: true })
    let notesDir = `${workDir}/knowledge/notes`
    fs.mkdirSync(notesDir, { recursive: true })

    //notes, 模擬摘要套件交出之筆記(記錄與 md), 實務上由 w-knowledge-summarize 寫入同一個 workDir, 關聯由 w-knowledge-relate 完成(relatedAt 非空代表已關聯)
    let landNote = (id, title, concepts, summary, points) => {
        let file = `${notesDir}/${id}.md`
        let md = [
            '---',
            `title: "${title}"`,
            `slug: "${id}"`,
            `concepts: [${concepts.map((c) => `"${c}"`).join(', ')}]`,
            'type: "note"',
            '---',
            '',
            `# ${title}`,
            '',
            '## 一句話重點',
            '',
            summary,
            '',
            '## 核心知識',
            '',
            ...points.map((p) => `- ${p}`),
            '',
        ].join('\n')
        fs.writeFileSync(file, md, 'utf8')
        return { id, title, category: '方法與技術', concepts, summary, claimType: '實證研究', evidenceLevel: '中', file, createdAt: '2026-09-01T00:00:00+08:00', relatedAt: '2026-09-02T00:00:00+08:00', extractedAt: '' }
    }
    let notes = [
        landNote('accretion-disk', '黑洞吸積盤之輻射機制', ['黑洞', '吸積盤'], '吸積盤氣體因摩擦加熱，並以 X 射線輻射出重力位能。', ['盤內緣溫度可達百萬度以上']),
        landNote('black-hole-spin', '以鐵譜線輪廓量測黑洞自旋', ['黑洞', '自旋'], '由 X 射線光譜中鐵譜線的輪廓，可推估吸積盤內緣位置與黑洞自旋。', ['譜線輪廓愈寬，內緣愈靠近黑洞']),
        landNote('jet-launching', '相對論噴流之發射', ['黑洞', '噴流'], '吸積盤磁場把部分物質沿自旋軸加速成相對論噴流。', ['噴流功率與自旋及磁場強度相關']),
    ]

    //aiAdapter, AI 調度層替身(cfg.aiAdapter 為正當擴充口): 依提示詞首句判斷 3+3 工作流之角色並作答, 離線可跑
    //  起草(三席)每篇筆記提一條「規則」主張並立本質, 整合收入第一份候選, 審計無意見, 終審逐條保留
    let calls = []
    let roleOf = (prompt) => {
        let roles = [[/^你是.*?的提煉器。/, 'draft'], [/^你是.*?的整合員。/, 'integrate'], [/^你是.*?的審計員。/, 'audit'], [/^你是.*?的修訂員。以下是「/, 'revise'], [/^你是.*?的終審員。/, 'accept']]
        return (roles.find(([re]) => re.test(prompt)) || [null, 'other'])[1]
    }
    let answerOf = {
        draft: (prompt) => {
            let batch = [...prompt.matchAll(/^### (N\d+) (\S*)/gm)].map((m) => ({ code: m[1], title: m[2] }))
            let ann = { critique: '僅單一案例', pros: ['出處未載'], cons: ['出處未載'] }
            return {
                ops: [
                    ...batch.map((n, k) => ({ op: 'add', ref: `r${k}`, kind: 'rule', text: `主張：${n.title}`, basis: '案例', sources: [n.code], ...ann })),
                    { op: 'essence', text: '黑洞周圍之吸積盤、自旋與噴流彼此相扣', claims: ['@r0'], reason: '首版' },
                ],
                skipped: [],
            }
        },
        integrate: (prompt) => {
            let sec = prompt.split(/^【候選 (\d+)】$/m)[2] || ''
            let ops = sec.split('\n').filter((l) => /^a\d+_\d+（/.test(l)).map((l) => {
                let op = JSON.parse(l.slice(l.indexOf('{')))
                delete op._oid
                return { ...op, via: [l.match(/^(a\d+_\d+)（/)[1]] }
            })
            return { ops, skipped: [] }
        },
        audit: () => ({ issues: [] }),
        revise: () => ({ edits: [], adds: [], removes: [] }),
        accept: (prompt) => ({ verdicts: [...prompt.matchAll(/^i=(\d+) \{.*\}$/gm)].map((m) => ({ i: Number(m[1]), action: 'keep' })) }),
    }
    let answer = (prompt, opt) => {
        let role = roleOf(prompt)
        calls.push(role)
        let json = (answerOf[role] || (() => null))(prompt)
        let ok = json !== null && (typeof opt?.check !== 'function' || opt.check(json))
        return ok ? { ok: true, json, providerId: `stub-${role}`, ms: 1, tried: [{ providerId: `stub-${role}`, outcome: 'ok' }] } : { ok: false, error: '替身形狀不合', tried: [] }
    }
    let wkf = {
        runFanout: async ({ task, agents }) => ({ ok: true, agents: agents.map((a) => answer(task, a)) }),
        callAi: async (prompt, opt) => answer(prompt, opt),
    }
    let aiAdapter = {
        getWkf: () => wkf,
        seatSpec: (seat) => (seat ? { use: seat.use, fallback: [], timeoutMs: 60000 } : null),
        recordCall: () => {},
    }

    //flow, 總組裝: 內建設定/詞彙/提示詞/檢定標準/LMDB/鎖/日誌/執行摘要走預設, 只置換 AI 調度層; extract 僅調降新核心門檻與批量以適應 3 篇筆記
    let silent = { info: () => {}, warn: () => {}, error: () => {} }
    let flow = createKnowledgeExtract({
        workDir,
        data: {
            vocab: { domain: '天文學' }, //主題範圍(選填), 提示詞之領域句據此限定, 未給即不限主題
        },
        extract: { minNotes: 2, notesPerConcept: 3, perRun: 1 },
        aiAdapter,
        scheduleLimitMin: 60, //排程執行上限(分鐘), 整輪時間預算與鎖陳舊期限由此推導
        afterRun: false, //無收尾鉤子
        logFactory: () => silent, //靜音日誌(預設每輪寫 log/<day>/<stamp>-run.log)
    })

    //stores, 寫入筆記記錄(實務上由摘要套件寫入, 此處直接插入作為輸入)
    let stores = flow.openStores()
    await stores.notes.insertNew(notes)
    await flow.closeStores(stores)

    //run, 一輪: 選題 → 3+3 工作流(起草→整合→審計→終審)→ 套用 → 寫狀態檔與核心 md
    let r = await flow.run()
    ms.push({ round: `ok[${r.ok}], ` + r.stages.map((s) => `${s.name}[${s.status}]`).join(', ') })
    ms.push({ summary: r.stages[0].result.summary })

    //stores, 讀回結果(狀態檔為真理, 核心 md 與 cores 記錄為其投影)
    stores = flow.openStores()
    let cs = await stores.cores.select()
    ms.push({ cores: cs.map((c) => `${c.concept}｜${c.noteCount} 篇`) })
    let ns = await stores.notes.select()
    ms.push({ extracted: ns.map((n) => `${n.id}｜${n.extractedAt ? '已提煉' : '未提煉'}`).sort() })
    await flow.closeStores(stores)
    let files = fs.readdirSync(`${workDir}/knowledge/core`).sort()
    ms.push({ coreFiles: files.map((f) => f.replace(cs[0].id, '<核心 id>')) })
    let md = fs.readFileSync(`${workDir}/knowledge/core/${cs[0].id}.md`, 'utf8')
    ms.push({ mdSection: md.split('\n').filter((l) => l.startsWith('## ')) })
    ms.push({ calls })

    //clear
    fs.rmSync(workDir, { recursive: true, force: true })

    console.log('ms', ms)
    return ms
}
await test()
    .catch((err) => {
        console.log(err)
    })
// => ms [
//   { round: 'ok[true], 提煉[ok]' },
//   { summary: '概念 1、更新 1 則核心、消化 3 篇（AI 6 次）' },
//   { cores: [ '黑洞｜3 篇' ] },
//   {
//     extracted: [
//       'accretion-disk｜已提煉',
//       'black-hole-spin｜已提煉',
//       'jet-launching｜已提煉'
//     ]
//   },
//   { coreFiles: [ '<核心 id>.md', '<核心 id>.state.json' ] },
//   { mdSection: [ '## 本質', '## 可操作規則', '## 提煉自' ] },
//   {
//     calls: [ 'draft', 'draft', 'draft', 'integrate', 'audit', 'accept' ]
//   }
// ]
```

---

## 用法

最小範例:以替身置換 AI 調度層(`cfg.aiAdapter`),不連網、不呼叫真 AI 即可跑完一輪。實際使用請照第 3 節〈快速開始〉(內建席位需 opencode CLI,見第 2 節);勿直接改本範例執行——它寫入示範資料,末行會刪除整個 `workDir`。較完整之離線示範見上方 Installation 之 Example。

```js
import fs from 'fs'
import * as WKnowledgeExtract from 'w-knowledge-extract/src/WKnowledgeExtract.mjs'

let workDir = './_demo_knowledge_extract' //知識庫根目錄(唯一必填)
let notesDir = `${workDir}/knowledge/notes`
fs.mkdirSync(notesDir, { recursive: true })

//輸入: 已關聯之筆記(記錄與 md); 此處直接寫入
let notes = [['accretion-disk', '黑洞吸積盤之輻射機制'], ['black-hole-spin', '以鐵譜線輪廓量測黑洞自旋']].map(([id, title]) => {
    let file = `${notesDir}/${id}.md`
    let summary = `${title}之重點`
    fs.writeFileSync(file, `---\ntitle: "${title}"\nslug: "${id}"\nconcepts: ["黑洞"]\ntype: "note"\n---\n\n# ${title}\n\n## 一句話重點\n\n${summary}\n\n## 核心知識\n\n- ${summary}\n`, 'utf8')
    return { id, title, category: '方法與技術', concepts: ['黑洞'], summary, claimType: '實證研究', evidenceLevel: '中', file, createdAt: '2026-09-01T00:00:00+08:00', relatedAt: '2026-09-02T00:00:00+08:00', extractedAt: '' }
})

//AI 調度層替身: 起草者每篇筆記提一條主張並立本質, 整合收第一份候選, 審計無意見, 終審全部保留
let reply = (prompt) => {
    if (/^你是.*?的提煉器。/.test(prompt)) {
        //提示詞內各篇筆記之行首為「### N1 標題」; 主張文字不可提及筆記代號
        let adds = [...prompt.matchAll(/^### (N\d+) (\S*)/gm)].map((m, k) => ({ op: 'add', ref: `r${k}`, kind: 'rule', text: `主張：${m[2]}`, basis: '案例', sources: [m[1]], critique: '僅單一案例', pros: ['出處未載'], cons: ['出處未載'] }))
        return { ops: [...adds, { op: 'essence', text: '吸積盤與黑洞自旋相扣', claims: ['@r0'], reason: '首版' }], skipped: [] }
    }
    if (/^你是.*?的整合員。/.test(prompt)) {
        let lines = (prompt.split(/^【候選 (\d+)】$/m)[2] || '').split('\n').filter((l) => /^a\d+_\d+（/.test(l))
        let ops = lines.map((l) => {
            let op = JSON.parse(l.slice(l.indexOf('{')))
            delete op._oid
            return { ...op, via: [l.match(/^(a\d+_\d+)（/)[1]] }
        })
        return { ops, skipped: [] }
    }
    if (/^你是.*?的審計員。/.test(prompt)) return { issues: [] }
    return { verdicts: [...prompt.matchAll(/^i=(\d+) \{.*\}$/gm)].map((m) => ({ i: Number(m[1]), action: 'keep' })) }
}
let answer = (prompt, opt) => {
    let json = reply(prompt)
    let ok = typeof opt?.check !== 'function' || !!opt.check(json)
    return ok ? { ok: true, json, providerId: 'stub', ms: 1, tried: [{ providerId: 'stub', outcome: 'ok' }] } : { ok: false, error: '替身形狀不合', tried: [] }
}
let wkf = {
    runFanout: async ({ task, agents }) => ({ ok: true, agents: agents.map((a) => answer(task, a)) }),
    callAi: async (prompt, opt) => answer(prompt, opt),
}
let aiAdapter = {
    getWkf: () => wkf,
    seatSpec: (seat) => (seat ? { use: seat.use, fallback: [], timeoutMs: 60000 } : null),
    recordCall: () => {},
}

let flow = WKnowledgeExtract.createKnowledgeExtract({
    workDir,
    aiAdapter,
    extract: { minNotes: 2, perRun: 1 }, //調低門檻以適應 2 篇筆記
    scheduleLimitMin: 60,
})
let stores = flow.openStores()
await stores.notes.insertNew(notes)
await flow.closeStores(stores)

let report = await flow.run() //一輪: 選題 → 起草、整合、審計、修訂、終審 → 寫狀態檔與核心 md

stores = flow.openStores()
let cores = await stores.cores.select()
await flow.closeStores(stores)
console.log(report.ok, cores.map((c) => `${c.concept}｜${c.noteCount} 篇`))

fs.rmSync(workDir, { recursive: true, force: true }) //清掉示範用之目錄
// => (日誌行之後) true [ '黑洞｜2 篇' ]
```

---

## 概述

通用知識提煉:自知識筆記(摘要套件交出)與筆記間之關聯(關聯套件交出),為每個概念提煉一份**核心知識**——主張(原理、可操作規則、陷阱與失效條件、時效與機制相依四種)、參數、爭議、待解問題與本質;新筆記加入、既有筆記或關聯變更時更新受影響之核心;以檢定標準剔除不合格之內容,對立之結論以爭議並陳而不硬調和。

- **領域中立**:預設不綁任何主題。知識庫稱呼、主題範圍、內容類型之證據封頂、證據性質之詞、推論類、提示詞之領域句,全由使用方給。
- **逐層可覆寫**:設定、詞彙、提示詞(17 鍵)、domain、子階段與動作鏈、AI 調度層、儲存皆有預設,使用方只給要改的部分。
- **自成一體**:本套件只 import 自己的檔案、`package.json` 所列套件,以及抓取、摘要、關聯三套件(各經單一匯入點 `src/core/capturePackage.mjs`、`src/core/summarizePackage.mjs`、`src/core/relatePackage.mjs`);原始碼在 `src/`,下文所列檔案路徑(`core/…`、`stages/…`、`createKnowledgeExtract.mjs`、`bench/…` 等)除另標 `src/` 者外皆相對 `src/`(測試輔助件在 `test/tools/`,隨 npm 包發布供下游取用)。

---

## 1. 一輪做什麼

`flow.run()` 跑一個子階段 `extract`(`cfg.stageOpts` 之鍵),其內依序:

| 步 | 做什麼 | 呼叫 AI |
|---|---|---|
| 停用判斷 | `extract.perRun` 為 0 即本輪不選題、不呼叫 AI(合法設定) | 否 |
| 中斷之補做 | 前次落盤中斷者(dirty 標記)以狀態重建投影;逐核心隔離,失敗者留待下輪 | 否 |
| 維護 | 首見基準、**刪除墓碑驅動之撤出處／恢復**(關聯套件之明示刪除)、投影更新(標題改了即重繪 md)、重審項之統計(已提煉之筆記內容變更、新判之衝突、衝突被撤銷)、已見衝突之回頭檢查(處置結構被拆解、取代、撤回拿掉而無去向者自已見移出,檢定標準 ES5)、關聯變更之影響(檢定標準 ES10;預設關)——在時間守門之前,不因時間不足而停擺 | 否 |
| 時間守門 | 剩餘時間預算不足 `extract.minRemainingMs` 即不再開工 | 否 |
| 選題 | 概念層:新核心之主標籤可提煉篇數 ≥ `minNotes`;既有核心之待提煉 ≥ 每批,或 ≥ `minPending` 且等待 ≥ `maxWaitDays`;閒置輪補久候尾數;類別後備預設停用 | 否 |
| 逐核心(並行 `perRun`) | 待審裁決 → [僅重審] → 整併(有效主張逾 `claimsCap`)→ 提煉批次 × 追趕(`catchupBatches`)→ 本質專步(ES6)→ 各判定小組之專步:爭議覆核(ES14)、出處支持存量覆核(ES9)、失撐主張找支持(ES8)(三者預設關) | 是 |
| 同義核心核對 | 兩個主核心之概念名是否同一概念(ES11;預設關) | 是 |

**3+3 工作流**(每一步皆同):三家獨立起草(各出一份差量)→ 整合(合併三份候選;程式計票、引用閉包)→ 審計(只列問題;程式判得出之超限一併列)→ 修訂(只出補丁;審後不得比審前差)→ 終審(逐操作裁決;不可逆操作須明列)→ 程式套用。差量之操作經守門、檢定標準之納入閘與不變式;不合者逐條剔除、其餘照收。

**狀態為真理、md 為投影**:每個核心一份狀態檔(主張庫;`<核心 id>.state.json`)為真理,核心 md 與 `cores` 記錄為其投影。寫入順序:dirty 標記 → 狀態(CAS、原子寫、上一版)→ 再驗磁碟版次 → md(手改偵測:被手改者先另存再覆寫)→ `cores` 記錄 → 筆記之 `extractedAt` → 分身 → 清 dirty;中斷者下輪以狀態重建投影。**已用過**＝逐核心累積之出處(狀態之 consumed),不是筆記之全域旗標。

### 與上下游之介面

| 方向 | 內容 |
|---|---|
| 摘要 → 本套件 | 筆記記錄(`notes`:`id`、`title`、`concepts`〔第一個為主標籤〕、`category`、`claimType`、`evidenceLevel`、`samplePeriod`、`caveats`、`sourceName`、`docId`、`createdAt`、`file`)與筆記 md(摘要套件之版型)。分節摘要讀 md 之「一句話重點」「核心知識」「關鍵參數」「方法與步驟」「適用條件與限制」「利弊與取捨」「時效與機制相依」「爭議與反方觀點」與關聯之「⚠ 衝突與反例」(`NOTE_SECTIONS`,各章限長);「品質與證據標注」之值由記錄之欄位入摘要之標注行;「可驗證要點」不入起草之輸入(§19)。檢定標準之數字紮根之材料(`extractMaterialOf`)＝摘要之內容章＋原文標題＋發布時間 |
| 關聯 → 本套件 | 邊(`relations`:衝突型之邊為爭議之材料;全型別之邊為【關聯脈絡】與 ES10);關聯之帳(刪除墓碑 `openDeletions`、衝突撤銷／降級事件 `readConflictEvents`、撤出稽核 `readEdgeAudit`);md 之「⚠ 衝突與反例」章與 frontmatter `conflicts`(入分節摘要;不算內容變更);筆記之可提煉以關聯套件之 `isRelated`(已關聯)判,未關聯者逾 `relateGraceDays` 亦可 |
| 抓取 → 本套件 | 文件(`docs`,選開):發布時間與來源;未開即取筆記之欄位 |
| 本套件 → 筆記 | 記錄之 `extractedAt`(摘要套件之資料契約欄;曾被任一核心消化之時刻,ISO) |
| 本套件 → 下游 | ①核心記錄(`cores`;§12)②核心 md(`<core>/<核心 id>.md`;frontmatter 與各章由 domain 之 `renderState` 產生;章名為常數 `CORE_SECTION_TITLES`——讀核心 md 者取之,不另寫字面)③狀態檔(`<coreState>/<核心 id>.state.json`)④帳(`dirs.state` 下;§12) |
| 本套件 → 關聯 | 判為非對立、或多次未處置之衝突,以關聯套件之 `queueConflictCheck` 交關聯段核對(RS4 待判;日誌「…條衝突交關聯段核對」) |
| 待判與檢核紀錄 | 與摘要、關聯套件同一集合(`holds`、`checks`);物件與鍵見 §12;處置(列表、重試、豁免)屬抓取套件 |
| 執行摘要 | run.json 中段名「提煉」之段,其 `sub.extract` 為提煉子階段之 report;鍵之全集見 `EXTRACT_REPORT_KEYS`(`logContract.mjs`) |
| 日誌 | 外部巡檢所需之字樣與正則:`EXTRACT_LOG_KNOWN`、`EXTRACT_LOG_MUST_SEE`、`EXTRACT_LOG_PARSE`(§16) |

---

## 2. 安裝與執行環境

```
npm i w-knowledge-extract
```

須 Node.js 24 以上。依賴套件(`dependencies`,隨本套件一併安裝):json5、w-knowledge-capture、w-knowledge-relate、w-knowledge-summarize、wsemi。

| 外部程式 | 用途 | 沒有時 |
|---|---|---|
| opencode CLI | 預設 AI 席位(免費模型,免金鑰) | 提煉之 pass 全鏈失敗:記失敗帳(回隊尾、不丟),下輪再試 |

金鑰(付費或 REST 供應商)放 `<workDir>/.env`(或 `cfg.envFile`),不寫在設定裡。與抓取、摘要、關聯套件共用同一個 LMDB(`<workDir>/db`,庫名 `knowledge`)時,集合名一致即可,不必遷移。

---

## 3. 快速開始

```js
import * as W from 'w-knowledge-extract/src/WKnowledgeExtract.mjs'

const flow = W.createKnowledgeExtract({
    workDir: 'd:/my-kb', //唯一必填(與摘要、關聯套件同一個 workDir:讀其 notes 與 relations)
    data: {
        vocab: { kbLabel: '天文學知識庫', domain: '天文學' }, //皆選填;未給 domain 即不限主題
    },
    //待判登錄(holds)與檢核紀錄(checks)為必開之集合(判不了者須有處登錄、已檢者須有處記錄),不必給鍵
    scheduleLimitMin: 60, //每輪時間上限(分),據以推導整輪預算與鎖之陳舊期限
})
const report = await flow.run()
console.log(report.ok, report.summaryFile) //核心 md 寫入 d:/my-kb/knowledge/core
```

`createKnowledgeExtract` 回傳 `{ run, openStores, closeStores, info }`:`run` 跑一輪;`openStores`／`closeStores` 給維運工具開關集合;`info()` 揭露生效之目錄、設定、時鐘、AI 調度層、domain(提煉與關聯;與管線同一份)、資料與詞彙、時間預算、鎖與集合名。

**設定錯誤一律在建構期拋錯**:`cfg` 與設定(`ai`、`extract`)之不認得鍵、型別或值域不合(含 3+3 席位之結構與逐席形狀)、詞彙表不合規格、注入之 domain 缺成員或形狀不合、提示詞與 domain 同給、啟用之檢定標準缺判定小組席位或 domain 成員、子階段之掛載對不上錨點、注入之 AI 調度層缺工作流入口、AI 席位引用不存在之條目 id、時區無效——都不會靜默改用預設。形狀錯誤之訊息先於席位檢核。

---

## 4. 覆寫點一覽

| 層 | cfg 鍵 | 預設 |
|---|---|---|
| 路徑 | `workDir`(必填)、`dirs`(逐鍵:`db`、`log`、`tmp`、`state`、`knowledge`、`core`、`coreState`) | `<workDir>/db` 等;核心 md `<workDir>/knowledge/core`(不隨 `knowledge` 之覆寫移動);狀態檔目錄 `coreState` 未給者＝(覆寫後之)`core`——只覆寫 `core` 者狀態與 md 不分家 |
| 管線名 | `name`(日誌之管道名與執行摘要 `run.json` 之 `name`;非空字串) | `'知識提煉'` |
| 時鐘 | `timeZone`(IANA 時區)、`clock`(整組置換;`iso8()` 須回帶時差之時刻字串,建構期取一次驗之) | `'Asia/Taipei'` |
| 語言 | `lang`(BCP 47 代碼;抓取套件之 `resolveLocale`):覆核類提示詞之理由語言句、核心標準 ES3 之適用(只有繁體中文有字形標準——其餘語言掃描逐條目列「不適用」、操作守門與存量處置不轉字形)、概念鍵之繁簡折疊(中文才折)。每輪依賴 `deps.locale` 與 `info().locale` 為解析後之語言設定;`createExtractDomain` 收 `opt.locale`;純函數(`checkCore`、`guardOps`、`coreFixOf`)收 `ctx.locale`,未給即正體 | `'zh-TW'` |
| 設定 | `ai`、`extract`(見 §5) | `core/extractSettings.mjs` |
| 資料 | `data.vocab`(見 §6) | 中立之預設詞彙 |
| 提示詞 | `prompts.<17 鍵>`(見 §7) | 內建通用提示詞與規則表 |
| domain | `domains.extract`(整組置換;見 §7) | 內建工廠 `createExtractDomain` |
| 子階段 | `stageOpts.extract`(動作鏈之 `tap`、子階段之 opt;契約欄位 `enabled:false` 停用、`when(ctx)` 條件執行——停用者 report 為 `{ detail:{ disabled:true } }`)或 `stages`(整組自訂,與 `stageOpts` 擇一)。`stageOpts.extract` 不收 `domain`(給了即拋):改給 `domains.extract`,管線與 `info()`、符合度掃描、維運函數才用同一份 | 內建之提煉子階段 |
| AI | `aiAdapter`(整組置換;須具工作流入口)、`aiOptions`(內建調度層之建構選項:`providerPick`、`exes`、`persistStore`、`usageCounter`;抓取套件之 `AI_OPTIONS_KEYS`)、`envFile`、`aiWorkspace` | 內建調度層(抓取套件之 `createAiAdapter`,開工作流入口) |
| 儲存 | `lmdb`:`WOrm`、`path`、`db`、`cls`(集合名);`holds`、`checks`(必開)、`docs`(選開) | w-orm-lmdb、`<workDir>/db`、`'knowledge'` |
| 時間與鎖 | `scheduleLimitMin`、`deadlineMs`、`lockStaleMs`、`lock` | 預算 50 分、鎖 `<dirs.tmp>/run.lock` |
| 其他 | `conceptFold`(概念鍵之繁簡折疊;與抓取、摘要、關聯套件同一單例——同一行程只有一組,後建構者之設定對先前之實例同樣生效,§19)、`netGuard`(本機網路判斷;未給或 `null` 不判斷,見 §8)、`logFactory`、`afterRun`(收尾鉤子) | 內建 |

可用鍵之全集在 `createKnowledgeExtract.mjs` 之 `CFG_KEYS`、`DATA_KEYS`、`PROMPT_KEYS`、`COLLECTION_KEYS`。

**相對路徑之基準各鍵不同**:`envFile` 以 `workDir` 為基準;`lock`(字串)與 `aiWorkspace` 以執行時之 cwd 為基準。`info()` 回報的是解析後之絕對路徑。

**集合**:`notes`(讀筆記、寫 `extractedAt`)、`cores`(核心記錄)、`relations`(讀邊)、`holds`(待判登錄;與摘要、關聯套件同一集合)、`checks`(檢核紀錄)必開——未能判定不得算合格:判不了者須有處登錄、已檢者須有處記錄(提煉段開工即驗,缺者拋錯,不靜默略過;與關聯套件同);`docs`(文件;抓取套件寫入、本套件唯讀)以 `cfg.docs` 給 `true` 或集合名才開,未開者發布時間與來源取筆記之欄位。

---

## 5. 設定(`ai`／`extract`)

**合併規則**:**組**(物件)逐鍵遞迴合併——給了的鍵取代預設、其餘沿用;**葉**(含 3+3 席位)整個取代、不逐層合併。完整鍵、型別與註解以 `core/extractSettings.mjs` 為準(`EXTRACT_DEFAULT`／`EXTRACT_SCHEMA`／`EXTRACT_AI_DEFAULT`／`EXTRACT_AI_SCHEMA`;合併與型別規則取自抓取套件,`ai` 段之 schema 即抓取套件之 `ai` 段)。

```js
createKnowledgeExtract({
    workDir,
    extract: {
        perRun: 2,                                                   //只改所給之鍵
        recheck: { perRun: 2 },                                      //巢狀組逐層合併:其餘 recheck 鍵沿用預設
        standards: { ai: { first: { use: 'oc:opencode/big-pickle' }, second: { use: 'oc:opencode/mimo-v2.6-flash-free' } }, disputeCheck: { perRun: 2 } },
    },
    ai: { healthStreak: 2 },
})
```

| 組 | 鍵 | 預設 | 意義 |
|---|---|---|---|
| `extract` | `perRun`／`notesPerConcept` | 4／12 | 每輪提煉幾個概念(0＝停用)／一批之篇數;容量＝`perRun`×`notesPerConcept`(48 篇/輪) |
| | `minNotes`／`minPending`／`maxWaitDays` | 6／4／30 | 新核心門檻(主標籤可提煉篇數)／既有核心未滿一批時之入選下限／未滿一批者須等待之天數 |
| | `catchupBatches`／`relateGraceDays` | 3／3 | 積壓核心同輪至多連續幾批／未關聯之筆記延後入選之寬限天數 |
| | `sourceCap`／`noteTries` | 2／2 | 同一來源每批上限(不足一批時放寬)／批內未被涵蓋之筆記至多送幾次(含首次;第 `noteTries` 次仍未涵蓋即出隊並登錄待判 ES15) |
| | `claimsCap`／`consolidateEvery` | 80／5 | 有效主張逾此值即排入整併／每幾版至多整併一次 |
| | `minRemainingMs` | 900000 | 開工與每一步之門檻:剩餘時間不足即不再開始下一步 |
| | `relationTypes` | `'conflict'` | 起草提示詞【關聯脈絡】所列之型別:`'conflict'`(只衝突型)｜`'linked'`｜`'all'` |
| | `categoryFallback` | `null` | 類別後備(給 `{ minNotes, minGain }` 才開) |
| | `ai` | 見 §8 | 3+3 席位 `{ drafters:[3 席], integrate, audit, revise, accept }`(葉;給了即整份取代) |
| `extract.recheck` | `slots`／`perRun`／`guard`／`waitDays` | 3／1／20／7 | 一般批內保留給重審筆記之格數／每輪至多幾個僅重審 pass／單輪內容變更篇數之守門(逾即不排重審並告警,確認後以 `requestRebaseline` 重設基準)／衝突重審之最長等待天數 |
| | `relationImpact` | false | 關聯變更之影響(ES10):開啟時以邊庫快照差分產生事件、逐核心處置並記影響帳 |
| `extract.standards` | `supportCheck.enabled`／`.maxTries` | false／3 | 出處支持覆核(ES9 新進):定稿於套用前判所引出處是否支持斷言／同一筆記之覆核判不了逾此次數(含待審裁決之再判) → 改由使用者判讀 |
| | `supportStock.perRun`／`.maxTries` | 0／3 | 出處支持之存量覆核(ES9 存量;0＝停用)／同一主張缺票或同一供應者逾此次數 → 隔離＋待判 |
| | `orphanCheck.perRun`／`.maxTries` | 0／3 | 失撐主張找支持(ES8;0＝停用;每輪至多幾條主張,失撐多之核心先;同時服務之核心數以 `extract.perRun` 封頂)／同上 |
| | `disputeCheck.perRun`／`.minVersions`／`.waitDays`／`.maxTries` | 0／1／7／3 | 爭議覆核(ES14;0＝停用;每輪至多幾則):終審存疑之未解決爭議,於核心再升版 `minVersions` 版或存疑逾 `waitDays` 天後判是否真對立／同一則缺票或同一供應者逾此次數 → 待判(使用者) |
| | `synonymCheck.perRun`／`.maxTries` | 0／3 | 同義核心核對(ES11;每輪至多幾對)／同上 |
| | `ai` | `{ first:null, second:null, third:null }` | 上列各項共用之判定小組(任一項開啟時 first、second 必填;兩票之實際成交供應者須不同才成立) |
| | `scanEachRun` | false | 每輪結束掃一次確定性標準(逐核心讀狀態與出處筆記,大庫耗時) |
| `ai` | 抓取套件之 `AI_SCHEMA` 各鍵 | 同抓取套件(鍵序同抓取套件之預設) | `timeoutMs`、`maxRetries`、`cooldownMs`、`cooldownGrowth`(冷卻加長倍率,≥ 1 之有限數,預設 1＝不加長)、`cooldownMaxMs`(冷卻視窗上限,預設 24 小時)、`providerTimeouts`、`extraProviders`、`pools`、`providerLimits` |
| | `healthStreak` | 3 | 供應商健康降序之門檻(連續幾次整組皆敗即降至鏈尾) |

`ai` 段不含 `parallel`:每輪之概念數由 `extract.perRun` 定,起草三席同時、其餘逐棒。

**容量自洽(啟動期警告)**:本套件不知道筆記之進料;他總組裝以 `extractWarningsOf(settings, { inflow:{ max, desc } })` 取「進料 > 容量」之警告(推導值 `extractCapacityOf`、式之說明 `EXTRACT_CAPACITY_DESC`)。已開啟之判定小組,其首兩席首選同家且無首選不同之第三席者,亦於啟動期警告(兩票恆為同一供應者,永遠判不成)。3+3 之席位語意提示(起草三席之首選是否三家不同、審計與終審是否與起草或整合同家)以 `extractSeatHintsOf(settings)` 取(只提示、不擋)。

**席位之形狀**:`{ use, fallback?, timeoutMs?, minAttemptMs?, budgetMs? }`——`use` 為條目 id、`fallback` 為條目 id 之陣列、數值鍵為正數(毫秒),其他鍵拋錯(3+3 之七席與判定小組各席逐席驗;規則取自抓取套件之 `seatProblem`)。預設詞彙中立(證據性質封頂、自承限制片語、推定詞與 `guide.extract` 皆不帶任何主題);面向使用者之字樣(待判之下一步、日誌之尾段)只指本套件與上游套件之 API。

---

## 6. 資料(`cfg.data.vocab`)

`cfg.data` 只收 `vocab`。詞彙表**整鍵替換**(給 `basisCaps` 就整組換),唯 `guide` 逐欄回退預設;不認得之鍵拋錯。與他段共用一份詞彙表者,以 `pickExtractVocab(vocab)` 取本套件所讀之鍵(`guide` 只取 `extract` 段)。**借用之鍵交擁有者驗**:主題範圍、稱呼、概念之改名與別名(抓取套件);分類清單、清單外分類之落點、內容類型、證據等級、最高證據等級之要件(摘要套件);關聯型別之定義(關聯套件)——規則與訊息只在擁有者。

| 鍵 | 預設 | 說明 |
|---|---|---|
| `domain`、`kbLabel` | `''` | 主題範圍、知識庫稱呼(各提示詞首句之稱呼;抓取套件之鍵) |
| `conceptRenames`、`conceptAliases` | `{}` | 概念鍵之改名與別名(選題之概念分群;與抓取套件同一折疊) |
| `claimTypes`、`evidenceLevels`、`evidenceRule` | 摘要套件之預設 | 內容類型、證據等級、最高證據等級之要件(摘要套件之鍵) |
| `evidenceCaps` | 理論模型封頂次高;實務經驗、教學示範、觀點評論、廠商內容封頂最低 | 核心主張證據等級之內容類型封頂 `{ 內容類型: 等級名｜位置整數 }`(0＝最高、1＝次高、-1＝最低);不給封頂表即「取出處最高」 |
| `basisCaps` | 只有「獨立驗證」可達最高;單一研究、理論、模擬、案例封頂次高;實務、教學、觀點、廠商、轉述封頂最低 | 核心主張之證據性質封頂 `{ basis 關鍵詞: 等級, '*': 皆不含時 }`(子字串比對、多詞取最嚴);鍵同時是規則表「證據性質擇自」之清單與核心 md 之語氣標記 |
| `inferenceBasis` | `['理論']` | 推論類之證據性質詞:出處支持覆核以此分判準(推論類須寫明所依前提) |
| `selfLimitPhrases` | 單一研究、同一研究、僅摘要、未經獨立驗證、未經驗證 | 核心主張之自承限制片語(含之即封頂次高) |
| `absolutePhrases` | 一定會、必然、總是、永遠…(15 詞) | 絕對語氣片語:新寫入之主張含之即計入指標(只計數、不擋) |
| `presumedBasis` | `null` | 推定之證據性質(須為 `basisCaps` 之鍵;`null`＝不推定) |
| `guide.extract` | 中立句 | 提示詞之領域句十欄(`EXTRACT_GUIDE_FIELDS`):`ruleTarget`(規則之落點)、`weakEvidence`(弱證據之說法)、`temporal`(時效之說明)、`narrowScope`／`broadScope`(出處支持覆核之範圍之例)、`reviseScope`(依出處收斂之範圍)、`opposedObjects`(爭議覆核之對象之例)、`sameExample`／`subtopicExample`／`siblingExample`(同義覆核之例) |
| 關聯型別之鍵 | 關聯套件之預設 | `relationTypes`、`conflictType`、`fallbackType`、`relationTypeRenames`、`relationTypeAliases`、`relationTypeRoles`(鍵集取關聯套件之 `RELATE_VOCAB_OWN_KEYS`)——獨立組裝時以之自建關聯 domain(衝突型與其舊名) |

**啟動期警告**:自訂 `claimTypes` 而未給 `evidenceCaps`(預設封頂表無一鍵對得上)者警告(`extractVocabWarningsOf`)。

---

## 7. 提示詞(三層覆寫)

輸出契約(欄位、格式、驗證)固定;覆寫的是「怎麼問」。覆寫者須依輸出契約要求模型輸出,否則其輸出會被驗證擋下。

1. **`vocab.guide.extract` 逐欄**:填回自己調校過之領域句即可逐字重現自己的提示詞,輸出契約仍隨套件演進。
2. **`cfg.prompts` 整個提示詞函數**(17 鍵;函數形式見 `EXTRACT_PROMPT_SIGS`):收原參數＋末參數 `ctx`(含 `defaultPrompt`——內建提示詞函數,可包裝而不必重寫):

   | 鍵 | domain 成員 | 回傳 |
   |---|---|---|
   | `propose`、`review`、`consolidate`、`essence`、`integrate`、`audit`、`revise`、`supportCheck`、`supportRevise`、`orphanCheck`、`disputeCheck`、`synonymPropose`、`synonymCheck` | `build<鍵>Prompt`(起草、終審、整併、本質、整合、審計、修訂、出處支持覆核、依出處收斂之修訂、失撐找支持、爭議覆核、同義提議、同義覆核) | 非空字串 |
   | `acceptAppendix` | `buildAcceptAppendix`(終審附錄:審計意見與修訂紀錄) | 字串(無附錄時合法回 `''`) |
   | `recheckText` | `buildRecheckText`(重審段) | 字串(無重審段時合法回 `''`) |
   | `withdrawnRule` | `withdrawnRule`(核心有出處已撤之條目時加入之條件規則) | 規則物件 `{ id, priority, text }` 或 `null` |
   | `rules` | `rules`(規則表;建構時套用一次,收內建規則表之複本) | 非空之規則陣列(id 不重複) |

   ```js
   createKnowledgeExtract({
       workDir,
       prompts: {
           propose: (input, ctx) => `${ctx.defaultPrompt(input)}\n（補充：…）`,
           rules: (defaultRules) => [...defaultRules, { id: 'myRule', priority: 9, text: '…' }],
       },
   })
   ```
3. **`cfg.domains.extract` 整組 domain**:成員表 `EXTRACT_DOMAIN_MEMBERS`(唯一一份)——資料成員(`kb`、`claimKinds`〔不可覆寫〕、`limits`、`rules`、`evidence`、`weakEvidence`、`evidenceRule`)與每輪無條件呼叫之函數必填;依功能而必填者(出處支持、失撐、爭議、同義覆核之提示詞)於該功能開啟時必填;選填者(本質、同義提議、依出處收斂之修訂、重審段、條件規則、分身轉址頁、內容鍵之版本)缺之即停用對應之步。建議以 `createExtractDomain({ vocab, prompts })` 之產物展開後覆寫;建構期驗其形狀(`extractDomainShapeProblems`)。同一 domain 不可同時給 `cfg.prompts`(給了即拋)。

**生效之 domain 只有一份**:`info().domains.extract` 即每輪 `deps.domains.extract`;維運 API、符合度掃描與評分取同一份。

---

## 8. AI 調度

- **預設席位全為免費模型**,兩家輪替(`oc:opencode/mimo-v2.6-flash-free`、`oc:opencode/big-pickle`):起草三席之首選依序為 mimo、big-pickle、mimo(只有兩家,故第三席與第一席同家;計票以實際成交之供應者計),整合、審計、修訂、終審之首選輪流,遞補為另一家;各席 `timeoutMs` 600000、`minAttemptMs` 90000。判定小組預設關閉。付費家請自行加在 `fallback` 尾端,或覆寫為自己評比選定之三家;各家於各棒之適任以評比為準(§15)。免費模型之目錄會隨供應方變動,實際可用之條目以 `opencode models` 之輸出為準。
- **工作流入口**:3+3 與各判定小組經調度層之 `getWkf()`(w-dispatch-ai 工作流之 `callAi`／`runFanout`)與 `seatSpec(seat, promptLen)`(依實際提示詞長度預篩遞補鏈、帶席位之逾時與預算)呼叫,每次呼叫後 `recordCall(r)` 計帳。內建調度層開 `workflow`;**注入之調度層須具 `getWkf`、`seatSpec`、`recordCall`**(建構期驗)。席位清單 `extractSeatsOf(settings)`、顯示名 `EXTRACT_SEAT_LABELS`;啟動期交調度層之 `validateSeats` 檢核(不可解析即拋)。
- **呼叫之單一包裝**(`extractAiCall`):截止感知(兩棒之間問 `shouldStop`;上游預算耗盡而剩餘不足一次嘗試、或棒回來時已到點,皆視同截止——本 pass 不套用、不計失敗,下輪再做;不走降級梯);各棒逐次給 `acceptTruncated:false`(差量、裁決與票皆為全有全無之物件);逐棒日誌(每次失敗之嘗試、成交、全鏈失敗)與 `aiCalls`／`aiAttempts` 計數。
- **單次嘗試之開工門檻**:席位未給 `minAttemptMs` 者,調度層以 min(20 秒, 單次逾時之一半) 為門檻——否則逾時設得短(預算不足 20 秒)之席位一次都不送出。
- **判定小組**(`extractPanelsOf(settings)`):first、second 並行(second 之項序打亂),未成立而可成立者叫 third;兩票明確、相同且**實際成交之供應者不同**才成立。全部受檢項皆缺票或同一供應者＝專步層之失敗(連續失敗次數記失敗帳、退避 1／2／4 天);部分缺票者逐項計次,逾 `maxTries` 轉使用者待判。
- **免費池額度**(`ai.pools`)、**健康降序**(`ai.healthStreak`,預設 3)、**能力預篩**(`ai.providerLimits`;內建調度層另計條目之固有上限):事件各以 WARN 一行寫入當輪日誌(「供應商額度：」「供應商健康：」「供應商能力：」;注入 `cfg.aiAdapter` 時不接)。失敗預覽不開(只作用於 `callJson`,本套件不經之)。
- **斷網不計(選用)**:`cfg.netGuard` 給本機網路判斷器(抓取套件之 `createNetGuard` 產物或同形之 `{ check, confirmDown, isDown, describe }`)時,整鏈皆敗之呼叫經其確認不通即標 `netDown`——該 pass 中止、不計失敗(日誌「因本機網路不通未完成」);本套件不內建探測,未給或 `null` 不判斷。
- CLI 型條目讀取哪些檔由 CLI 決定(會讀工作目錄上層之指示檔);要量不受其影響之能力,把 `aiWorkspace` 放在沒有這些檔之目錄樹。

---

## 9. 組裝與依賴(deps)

**每輪依賴**(總組裝每輪開啟後交入;只放可列舉之普通屬性):`{ stores, clock, dirs, data, vocab, locale, settings, ai, domains }`。套件子階段與自寫子階段同一條注入通道。

**子階段之依賴契約(只讀)**——他總組裝以自己之每輪依賴驅動 `createExtractObject` 者,依此給即可:

```
{ stores:{ notes, cores, relations, holds, checks, docs? }, clock, dirs:{ state, core, coreState? },
  settings:{ extract }, ai(getWkf、seatSpec、recordCall?), domains:{ extract, relate(conflictType、conflictTypeNames、resolveType) }, vocab? }
```

- 關聯 domain 必給(衝突之重審、衝突之去向 ES5 與關聯變更之影響 ES10 依之判定;缺即該輪寫入前拋)。`settings` 可另有他工作之段。
- `holds`／`checks` **必開**(判不了者須有處登錄、已檢者須有處記錄;缺之本輪任何寫入前即拋——`REQUIRED_STORES`);`docs` 選用(開啟者逐筆 `get`、無 `get` 之集合才整庫 `select`;未開即取筆記之欄位——選篇之發布年退樣本期末年、再退建立年,來源退筆記之 `sourceName`)。

**他總組裝共用提煉件**:`createExtractRuntime(cfg, settings, { vocab?, prompts?, domains?, relateDomain? })` → `{ data, vocab, locale, folds, domains:{ extract, relate }, warnings }`——資料與詞彙之解析、概念鍵之折疊、提煉 domain(內建工廠＋提示詞覆寫,或注入者之形狀檢核)、關聯 domain(他總組裝交其生效之一份,其成員之缺漏以關聯套件之 `relateDomainNeedsOf` 判;獨立組裝以關聯套件之工廠自建)、啟用之檢定標準所需之判定小組席位與 domain 成員之檢核、詞彙之警告,與本套件之總組裝同一份。`opt` 含其他鍵即拋(不認得之鍵);`opt.vocab` 須為安裝方原給之詞彙(詞彙之警告以之判)。容量警告不經本函數:以 `extractWarningsOf(settings, { inflow })` 取。本函數**不讀 `cfg.domains`、不檢 AI 調度層**:

```js
const rt = createExtractRuntime(cfg, settings, {
    vocab: pickExtractVocab(整份詞彙表),
    domains: <cfg.domains 中鍵在 EXTRACT_DOMAIN_KEYS 者> || {},
    relateDomain: <關聯之生效 domain>,
})
```

其餘提煉件之取法:集合鍵 `EXTRACT_STORE_KEYS`、資料鍵 `EXTRACT_DATA_KEYS`、目錄 `EXTRACT_DIRS` 與其展開 `resolveExtractDirs`、子階段之掛載鍵 `EXTRACT_TAP_STAGE_KEYS`、席位 `extractSeatsOf`、判定小組 `extractPanelsOf`、容量 `extractCapacityOf`、警告 `extractWarningsOf(settings, { inflow })`、保留時間 `extractReserveMs(settings)`、選題參數 `extractPickOf(settings)`、符合度掃描 `auditExtractStandards`(結果之形狀 `extractScanOf`、計數摘要取抓取套件之 `standardsCountsOf`,與本套件之總組裝同一份;AI 標準列之計法與材料讀取器取關聯套件之 `aiStandardRowOf`／`createMaterialReader`,材料之文字以本套件之 `extractMaterialOf` 注入)。

---

## 10. 擴充點

| 要做的事 | 作法 |
|---|---|
| 改某一環之行為 | `cfg.stageOpts.extract.tap`:動作鏈之錨點 before／after／replace(`loadState`、`selectNotes`、`pass`、`renderState`、`persistState`);錨點對不上者建構期即拋 |
| 換掉整條管線 | `cfg.stages` 給 `[{ name, run(ctx) }]`(與 `stageOpts` 擇一);可用匯出之子階段工廠 `stageExtract` 與各錨點之 `mw*` 自組,依賴一律走 `ctx.deps` |
| 他總組裝共用提煉件 | `createExtractRuntime`(§9);物件 `createExtractObject(opt)`(子階段之 opt 與總組裝之 `stageOpts` 同形,另可給 `domain`;平鋪之 opts 只給 extract 子階段) |
| 核心 md 之版型 | `domains.extract.renderState`(整組 domain;機制鍵由提煉段寫);分身轉址頁之本文 `domains.extract.renderTwinRedirect` |
| 換儲存 | `cfg.lmdb.WOrm` 給相容之 ORM 建構函數 |
| 收尾通知／巡檢 | `cfg.afterRun({ report, summaryFile, log, deps })`(管線之外、摘要之後;失敗只記 WARN) |

---

## 11. 執行輸出

| 檔案 | 內容 |
|---|---|
| `<log>/<日>/<時間戳>-run.start.json` | 開工標記(本輪上限之宣告);取鎖之前寫入 |
| `<log>/<日>/<時間戳>-run.log` | 本輪日誌 |
| `<log>/<日>/<時間戳>-run.json` | 結構化摘要(管線名預設「知識提煉」〔`cfg.name` 可覆寫〕、段「提煉」與子階段之 report、AI 實績;掃描開啟時另有 `standards`) |
| `<core>/<核心 id>.md` | 核心 md(投影;分身為轉址頁) |
| `<coreState>/<核心 id>.state.json` | 核心狀態檔(真理) |
| `<state>/core/{prev,archive,manual,dirty}/` | 狀態檔之上一版、封存、被手改之 md 於覆寫前之另存、落盤中之標記 |
| `<state>/` 之帳檔 | 見 §12 |

段之摘要為固定格式(對外契約;`extractSummaryOf`):`概念 N、更新 N 則核心、消化 N 篇`,其後依序附(>0 才附)重審、撤出處、恢復、爭議覆核、出處支持覆核、存量覆核、失撐找支持、關聯影響、同義核對、降級、截止、超長、絕對語氣等段,句尾 `（AI N 次）`;有子階段失敗或自訂子階段時改為通用摘要。外部巡檢之正則退路依「更新 N 則核心」解析。

---

## 12. 資料契約

**核心記錄**(`cores`;`recordOf`):`id`、`concept`、`scope`(`'concept'`｜`'category'`)、`file`、`noteCount`(存活出處之篇數)、`noteIds`(已用過之筆記)、`version`、`rev`、`essence`(前綴「〔待重寫〕」表本質所引已被取代或撤回)、`updatedAt`、`proposedAt`、`status`(`'active'`)、`nextIdHigh`、`pendingReview`(待審數)。分身(同概念鍵之次核心;主核心落盤後處理)另有 `status:'merged'`、`mergedInto`、`mergedAt`、`archivedFile`,其 md 改寫為轉址頁。「核心已引」之唯一口徑為 `citedNotesOf(state)`;主核心之判定 `isMainCore`。

**核心狀態**(`stores/coreState`):主張(`kind` 四種、`text`、`basis`、`conditions`、`critique`、`pros`、`cons`、`sources`、`evidence`、`status`)、參數、爭議(各方 `sides`、存疑)、待解問題、本質、沿革、已撤出處(`withdrawn`;出處欄不動,存活出處由之衍生,還原即移除)、已見之衝突(`seenConflicts`)、待審。差量之套用 `applyDelta`(`stores/coreDelta`)、不變式 `checkInvariants`(落盤前必過)。

**核心沿革 `changelog` 每筆之產出鏈 `produced`**(跨套件之產出鏈規格;`core/producedChain`):每個由 AI 產出之新版本帶 `{ v, stamp, stage, pkg, at, steps:[{ role, seat, provider, promptFp? }], failures:[{ role, seat, provider, type }] }`——`steps` 依呼叫完成之序、每個實際成交之呼叫一列(`provider`＝調度層回覆之成交條目,遞補後為遞補者;`role` 為十四個評比角色去 `wf-` 前綴:`draft`、`integrate`、`audit`、`revise`、`accept`、`pending`〔待審裁決之終審席〕、`consolidate`／`essence`〔整併、本質專步之起草席〕與 `support-check`、`support-revise`、`dispute-check`、`orphan-check`;`seat` 為席號,起草席與判定小組之席 1 起、單席之棒 0;`promptFp` 為該角色之評比題組以現行詞彙組出之提示詞指紋,與評比報表之「提示詞指紋」同值),`failures` 列成交之呼叫其遞補鏈中失敗而遞補之嘗試(整條鏈皆敗之呼叫不入);`stamp`＝該輪 `run.json` 之 `stamp`(輪次外為 `null`),`stage`＝`extract`｜`regen-core`(重練後新核心之第一版)｜`rollback`(`rollbackCore`)｜`standards-fix`(不呼叫 AI 之確定性寫入:存量處置 `stock-fix`、撤出處／恢復 `withdraw`／`restore`、還原撤回 `revive`);不呼叫 AI 者皆為規格 §2.1 之單一形:`{ v, stamp, stage, seat, provider, pkg, at }`,`seat`、`provider` 同時 `null`、無 `promptFp`、無 `steps`(`standardsFixProducedOf` 組出;`stamp` 於輪次內之寫入〔提煉維護之撤出處／恢復〕取該輪 `ctx.stamp`,維運入口〔`applyCoreStockFix`、`reviveClaims`〕由 `opt.stamp` 給、未給為 `null`;`rollbackCore` 恆 `null`;不合式即拋、拋在寫入之前)。凡在 `changelog` 寫一筆之寫入站點皆帶 `produced`(AI 之各 pass、`rollbackCore`、`reviveItems`、`withdrawSources`、`coreFixOf` 共 5 站);只移出已見或只落帳而不升版者不寫 `changelog`,故無 `produced`。既有之 `mode`、`accepted`、`degrade`(待審裁決為 `step`、`reviewed`、`provider`)照舊,與 `produced` 並存(重複者以 `produced` 為準);不寫入 md。舊記錄不回填。以 `coreVersionsByProvenance` 依條件取回(§13;`{ stage: 'standards-fix' }` 取回不呼叫 AI 之版本,`{ provider }` 選不到)。

**待判(`holds`)與檢核紀錄(`checks`)之物件**(`EXTRACT_HOLD_OBJECTS`):

| 物件 | 值 | 標準 | oid |
|---|---|---|---|
| 筆記 | `extract-note` | ES15(逾限筆記)、ES9(新進覆核判不了之筆記) | `<核心 id>:<筆記 id>` |
| 爭議 | `dispute` | ES14 | `<核心 id>:<爭議 id>` |
| 主張 | `claim` | ES9 存量、ES8(`checks` 同名) | `<核心 id>:<主張 id>` |
| 兩核心 | `core-pair` | ES11(`checks` 同名) | `pairKeyOf(a, b)`(以「 ⇄ 」相接之無序鍵;`pairOfKey` 為其逆) |
| 核心 | `core` | 存量處置修不了者 | 核心 id |

期限一律 `extractHoldDeadlineOf`(30 天,不開放設定)。下一步(`EXTRACT_HOLD_NEXT`)與提示(`EXTRACT_API_HINT`)指處置 API:重送／重判／豁免＝抓取套件之 `requestRetry`／`waiveHold`(待判登錄為四工作同一機制);重設基準＝本套件之 `requestRebaseline`;出處懸空＝關聯套件之 `deleteNote`／`restoreNote`;缺集合(手建 deps)＝「每輪依賴之 stores 給 holds／checks 集合」。

**帳檔**(`dirs.state` 下;`EXTRACT_STATE_FILES` 彙集):失敗帳 `extract-attempts.json`(`ATTEMPTS_FILE`;鍵 `<scope>|<概念鍵>` 與專步之 `step|synonym`〔前綴 `EXTRACT_LEDGER_STEP_PREFIX`〕;計數欄 `tries` 與各專步之 `<專步>Tries`——外部巡檢判「連續失敗」以 `extractStuckOf(帳之內容, { min })` 取核心鍵與專步鍵,門檻預設 `EXTRACT_STUCK_TRIES`＝3,不另讀欄位)、內容鍵快取 `extract-content.json`、推定判定快取 `extract-notop.json`、邊庫快照 `extract-edges-seen.json`、影響帳 `extract-impact.jsonl`、影響之留待 `extract-impact-retry.json`、待審丟棄帳 `extract-pending-dropped.jsonl`、重設基準之名單 `extract-rebaseline.json`、重練意圖 `extract-regen.json`、同義提議之紀錄 `extract-synonym.json`。狀態檔之存取器單一工廠 `coreStoreOf(dirs)`、狀態檔目錄 `coreStateDirOf(dirs)`、附屬目錄 `coreAuxDirs(dirs)`。

---

## 13. 維運 API

皆為具名匯出。**寫入者由呼叫端負責取執行鎖(與管線互斥)、備份與同意**。

**時刻字串須帶時差**:下列參數之時刻字串只收 `YYYY-MM-DDTHH:mm:ss[.sss]` 加 `Z` 或 `±hh:mm`;省略偏移、只給日期、寬鬆寫法(空白分隔、`+hhmm`、不存在之日期)即拋,且先於讀寫——同一輸入之結果與主機時區無關。

| 參數 | 未給時 | 不合時 |
|---|---|---|
| `planCoreStockFix`、`applyCoreStockFix`、`rollbackCoreStockFix` 之 `opt.at`(帳列、沿革、待判之登錄與結案時刻、期限起點) | `undefined`／`null`／空字串:取 `deps.clock.iso8()` 或現在;時鐘回 `undefined`、`null`、空字串者亦取現在,其餘(含 `0`、`false`)須為帶時差之時刻字串,不合即拋 | `Error`(`invalid opt.at`／`invalid deps.clock.iso8()`);套用時期限超出年份 9999 拋 `RangeError`;任何資料不改寫 |
| `readCoreStockLedger` 之 `since` | 不篩(`undefined`／`null`／空字串) | `Error`(`invalid opt.since`);帳列之 `at` 非帶時差者(手改之舊值)依字面比較 |
| `coreVersionsByProvenance` 之 `since`／`until`(另收毫秒數與 `Date`) | 不限(`undefined`／`null`) | `Error`;`since` 晚於 `until` 亦拋;已存之 `produced.at` 不帶時差(手改之舊值)者,有時刻條件時不符 |
| `extractHoldDeadlineOf` 之 `nowIso` | 必給 | `RangeError` |
| `cfg.clock` 之 `iso8()` 回傳值 | 依 `timeZone` 建立 | 建構期 `Error`(`invalid cfg.clock.iso8()`) |
| `rollbackCore` 之 `clock.iso8()`(寫入時刻,產出鏈格式 `±hh:mm`、不收 `Z` 與毫秒) | 未給 `clock` 者依預設時區建立 | `Error`(含回 `null`／`undefined`);先於取鎖,故執行鎖被持有時亦拋(不留封存複本、不回退;`dryRun` 不取、不驗) |
| `regenCore` 之 `clock.iso8()`、`reviveClaims` 之 `deps.clock.iso8()`(寫入時刻) | 未給 `clock` 者依預設時區建立 | `Error`(含回 `null`／`undefined`);先於取鎖,故執行鎖被持有時亦拋(不記意圖、不結案;`regenCore` 之 `dryRun` 不取、不驗) |

上列三個維運函數另驗時鐘之 `stamp8()`(封存檔名所用之時戳):不能作單一檔名或逾 64 字者,先於取鎖拋 `invalid opt.clock.stamp8(): …`(`reviveClaims` 為 `deps.clock.stamp8()`),給了 `opt.stamp` 者亦驗。`dryRun` 不驗;`regenCore` 之預演未給 `opt.stamp` 而時鐘取不到可用之時戳者,`plan.stamp` 為空字串。

自行直接組子階段(不經 `createKnowledgeExtract`)或給維運件自備時鐘者,`iso8()` 亦須帶時差(`genClockTZ` 之產物即是)。只寫入、不解讀之時刻(`requestRebaseline` 之 `at`〔須為非空字串〕、`applyCoreStockFix` 已給 `opt.at` 時核心寫入器另取之時鐘值)不檢格式。`opt.at` 為 `Z` 或毫秒寫法時,`changelog` 之 `produced.at` 取本機現在(產出鏈格式不收 `Z`、毫秒),帳列與待判仍記給定值。

| 函數 | 寫入 | 做什麼 |
|---|---|---|
| `previewRecheck({ stores, dirs, domain, relateDomain, settings? })` | 否 | 預覽重審項(內容變更、新衝突、衝突被撤銷;開啟關聯變更之影響者另列關聯變更與夥伴) |
| `requestRebaseline(dirs, at, ids, { by })`、`rebaselineIdsOf(dirs, { onError, stamp })` | 是／否 | 指示下一輪以現值重設內容基準(大量格式變動而非內容修訂時;內容變更守門所指;`ids` 為筆記 id 之字串陣列,無效即拋);讀名單(壞檔回 [] 並回報;給 `stamp` 者並隔離壞檔,不給只回報、不改檔) |
| `regenCore(stores, concept, { dirs, lockFile, staleMs, stamp, by, clock, dryRun })`、`listCores(stores)` | 是 | 打掉重練一個核心(刪核心記錄、封存狀態與 md、結案其未結待判並記重練意圖〔管線下一輪開工時清其失敗帳與影響留待〕——`stores.holds` 必給;下一輪以現有筆記從頭重練,筆記與其 `extractedAt` 不動;`lockFile` 給了即取鎖〔`staleMs` 為持鎖者未宣告陳舊期限時所用;釋放失敗者 `messages` 末項寫明「釋放執行鎖失敗」,`ok` 不變;執行中拋錯而釋放亦失敗者,改拋一個新錯誤:訊息為原錯誤之訊息加該說明,`cause` 為原錯誤,`code` 同原錯誤〕;`dryRun` 只回將封存之檔、將刪之記錄與將結案之待判,不寫;回傳之 `coreId` 為所重練之核心(同概念有兩個以上之核心時據以辨認,預演亦帶);中斷者重跑即續作原核心,封存沿用意圖所載之時戳(不能作檔名者改用新時戳並於 `messages` 寫明);同概念之前次重練已完成而管線尚未消化者不動任何核心,回 `{ ok: true, alreadyDone: true, coreId, archived: [], holdsResolved: [] }`,`dryRun` 亦同——要重練同名之另一個核心,待管線下一輪之後再執行;狀態檔、上一版或 md 之有無讀不到時拋出;`stamp` 須為單一檔名、至多 64 字;決定處理範圍、停止條件、批量與寫入目標之選項給了而無效即拋(先於任何讀寫;見「Breaking changes」))／列出核心 |
| `rollbackCore(stores, concept, { dirs, domain, toVersion, lockFile, staleMs, stamp, by, clock, dryRun })` | 是 | 令一個核心回退至較早之版本(**只能回到上一份狀態 `.prev` 之版本**,即緊接於升版之後之前一版;不是者回 `{ ok:false, refused }`——`no-core`、`state-unreadable`、`no-prev`、`to-version-invalid`、`to-version-not-lower`、`version-unavailable`、`prev-mismatch`、`rollback-unfinished`,不改任何東西)。被回退之版本先封存為狀態檔複本(`<state>/core/archive/<id>.state.json.rollback-<時戳>`);寫回 `.prev` 之內容並於 `changelog` 記一筆 `mode:'rollback'`(其 `produced.stage` 為 `rollback`、不呼叫 AI 故 `seat`／`provider` 同時 `null`、輪次外故 `stamp` 為 `null`);md 與核心記錄重渲染(須給 `domain`＝管線所用者,如 `flow.info().domains.extract`;回退後之 md 與該版當時之 md 逐位元組相同);該核心之未結待判結案(同 `regenCore`)。被回退之版本所消化之筆記回到未消化,下一輪依既有選篇規則重新處理。讀集合、組 md 失敗者於任何寫入前拋出;狀態寫入之後才中斷者(記錄或待判寫不進),以同一概念重跑即續作——重渲染、結案其餘待判,不再封存、不再寫沿革。同概念有兩個以上之核心時,未完成之回退先於主核心(有多個取回退時刻最新者);此時所給之 `toVersion` 不是前次所退回之版本者,以 `rollback-unfinished` 拒絕。判定或續作所需之資料(狀態、投影標記、待判、筆記、md)讀不到者以 `state-unreadable` 拒絕。**已完成之回退不留記號**:同一指令再送一次是一次新的回退,對象為當時之主核心;同概念有兩個以上之核心時,先以 `dryRun` 看 `coreId`。`toVersion` 收數字字串;`stamp` 同 `regenCore`。`stores.holds` 必給;`lockFile`(含釋放失敗之回報)／`dryRun` 同 `regenCore` |
| `coreVersionsByProvenance(stores, { dirs, stamp, stage, provider, seat, since, until })` | 否 | 依產出鏈取核心版本(純讀):回 `[{ concept, version, produced }]`;條件皆「且」,多步產出者之 `provider`／`seat` 比對各 `steps`(兩者並給時須同一步),`since`／`until` 比對 `produced.at`(含界;字串須帶時差,另收毫秒數與 `Date`);無 `produced` 之舊記錄不出現。條件給了而無效即拋(先於讀集合):第二參數非一般物件、不認得之鍵、`stamp`／`stage`／`provider` 非非空字串或 `null`、`seat` 非有限數字、非空字串或 `null`、時刻不合、`since` 晚於 `until`。任一核心之狀態檔讀不到、毀損而無上一版或非本格式版本者亦拋(載核心 id 與原因),不略過。選件之後之重處理或撤出走既有路徑(重審、`regenCore`、`rollbackCore`) |
| `reviveClaims(deps, { core, ids, by, ruling, stamp, lockFile, staleMs })` | 是 | 還原可還原之撤回(存量覆核之「覆核無出處支持」、失撐之「出處已撤他篇無支持」)——使用者複核後裁示主張成立時;結案相關待判、寫檢核紀錄(使用者裁示)、記沿革;`changelog` 該筆(`mode: 'revive'`)帶 `produced`(`stage: 'standards-fix'`、`seat`／`provider` 為 `null`),`stamp` 由 `opt.stamp` 給(輪次內之呼叫者給 `ctx.stamp`,未給＝`null`;不合式即拋、未寫入);`lockFile`(`staleMs`)給了即取鎖,釋放失敗者 `errors` 末項為 `{ id: '', why }`(「釋放執行鎖失敗」;`ok` 不變),執行中拋錯而釋放亦失敗者同 `regenCore`。讀待判失敗者於任何寫入前拋出;狀態寫入之後才中斷者,重跑即補投影並結案待判(`resumed` 列出已還原者);登錄時刻無法比較,或登錄與裁示紀錄任一方缺受檢雜湊之待判維持未結,於 `errors` 寫明件數。deps:`{ stores:{ notes, cores, holds, checks }, dirs, domain, clock?, log?, locale? }` |
| `planCoreStockFix(deps, { stds, ids, limit, material, at })` → `applyCoreStockFix(deps, plan, { material, at, stamp, ledgerFile, onRow })` → `verifyCoreStockChain(deps, rows)`;`rollbackCoreStockFix(deps, rows, { at, ledgerFile, acceptCurrent })`(回退＝撤銷:核心之版次仍＝處置後者才寫回,其後被改寫者報 `conflicts`、不覆寫;`acceptCurrent` 記取代列)、`readCoreStockLedger(file, { since, at, allowBad })` | apply／rollback 時 | 核心之存量處置(預演 → 套用 → 回驗;回退逐列;`stds`、`ids` 之空陣列為一項都不選):可確定性修正者修正並記處置帳(抓取套件之帳協定,四工作與宿主同一本帳;讀帳遇無法解析之列即拒,`allowBad` 才略過;失敗之件逐件隔離、記 `{ id, object, error }`;升版者之 `changelog` 該筆〔`mode: 'stock-fix'`〕帶 `produced`〔`stage: 'standards-fix'`、`seat`／`provider` 為 `null`〕,`stamp` 由 `opt.stamp` 給〔未給＝`null`;不合式即拋、未寫入未記帳〕),修不了者一核心一標準登錄使用者待判(登錄前以現值重驗;狀態檔讀不到者不登錄,列 `errors`);帳列先記後寫,未落地者附作廢列〔`voided: 'write-failed'`,或行程中斷者於下次處置同一核心時附 `voided: 'interrupted'`〕,寫入失敗而狀態又讀不到者不作廢、列 `errors`,重跑時判定;`onRow` 拋錯列 `errors`、不影響處置;回驗之 `problems` 含核心記錄查無、md 不存在或讀不到者;回退時內容已是處置前者,先補未完成之投影才記回退列;`coreFixOf(state, ctx)` 為單一核心之修正(`ctx.produced` 選給);`edgeSeenSyncOf(dirs)` 掛於關聯之邊存量處置(邊庫快照同步;每換一條邊即寫回,並於快照之 `swaps` 記下換過之值,關聯之處置中止後以同一計畫重跑即接續) |
| `auditExtractStandards(deps, opt)` | 否 | 符合度掃描(§14);`only: []` 為一項都不選;決定處理範圍、停止條件、批量與寫入目標之選項給了而無效即拋(先於任何讀寫;見「Breaking changes」) |

**待判之處置屬抓取套件**(待判登錄為四工作同一機制):列表、逾期、要求重試、豁免——`listHolds`、`overdueHolds`、`requestRetry(holds, id, { at })`、`waiveHold(holds, id, { by, ruling, at })`——自抓取套件取用,本套件不轉出。

**無逆操作之件(只有人工取回,沒有程式之逆)**:
- `regenCore` 之封存(`dirs.state/core/archive/<id>.state.json.regen-<時戳>`〔連 `.prev`〕與核心 md 之 `<id>.md.regen-<時戳>.md`)只供人工取回,沒有「取消重練」;意圖先記於 `extract-regen.json`,中斷即以同概念重跑續作(各步冪等),管線開工消化 `done` 之意圖、未完成者每輪 WARN。
- `settleTwins`(分身之併入:同鍵之分身併入主核心、分身 md 改為轉址頁、狀態封存、記錄 `mergedInto`):**併入後拆開＝自 v1 重練**(以 `vocab.conceptRenames` 拆折疊後對該概念 `regenCore`);分身之待判於下輪維護段清掃時結案(結案方式「已不適用：核心不在」)。
- `quarantine`(壞狀態檔之隔離:改名為 `dirs.state/core/archive/<id>.state.json.corrupt-<時戳>`、保留 `.prev`;以 `.prev` 救回者標 recovered 並立即落盤):取回法＝人工比對隔離檔與現值後以 `rollbackCoreStockFix` 之 `restore` 語意寫回(須持鎖),無 CLI;維護段單輪隔離逾 5 即熔斷(「提煉狀態檔熔斷」須見)。
- `cores` 記錄之 `archivedFile` 保留(人工取回封存之線索)。
- 核心狀態之 CAS 只保證「寫入者皆持共同鎖時」之序;不同行程不持鎖並寫者不在承諾內。

---

## 14. 檢定標準

`EXTRACT_STANDARDS`(`standards/registry.mjs`)一條一列:對象與入口、判定類別、能證明／不能證明、執行處、是否可存量掃描。逐件判定之標準(`CORE_STANDARDS`;`checkCore`)於新進之納入閘、落盤前之不變式與符合度掃描呼叫同一判定;ES8、ES9、ES11、ES14 之版本取自其判定模組(檢核紀錄據以判重檢)。

| id | 標準 | 類別 | 存量掃描 |
|---|---|---|---|
| ES1 | 不變式、外洩、長度硬上限 | 程式 | 是 |
| ES2 | 數字紮根於本條所引出處 | 程式 | 是 |
| ES3 | 正體 | 程式 | 是 |
| ES4 | 標注明示(銳評、利弊、期間、條件) | 程式 | 是 |
| ES5 | 已見之衝突有去向(兩端皆可引者) | 程式 | 是 |
| ES6 | 有效主張即須有本質,且本質非待重寫 | 程式 | 是 |
| ES7 | 語氣超出證據者依出處收斂措辭(併入 ES9 之修訂路徑) | AI | 否 |
| ES8 | 失撐條目待處置(出處筆記皆已刪除;找支持之專步為兩席,預設關) | 程式 | 是(另有 AI 列) |
| ES9 | 出處支持(新進定稿前、存量輪替;隔離待判者) | AI(兩席) | 是(AI 列) |
| ES10 | 關聯變更之影響逐事件有處置(預設停用) | 程式 | 否(處置寫影響帳) |
| ES11 | 同義概念不分立核心(兩席核對;預設關) | AI | 否(AI 列) |
| ES12 | principle 跨篇(相異文件 ≥2) | 程式 | 是 |
| ES13 | 弱證據參數須註明限制 | 程式 | 是 |
| ES14 | 爭議為真對立(兩席覆核;預設關) | AI | 否(AI 列) |
| ES15 | 逾限筆記有待判登錄 | 程式 | 是 |
| ES16 | 本質之數字紮根 | 程式 | 是 |
| ES17 | 主張文字不提及筆記 | 程式 | 否(納入閘為唯一執行處) |

- **符合度掃描(唯讀)**:`auditExtractStandards({ stores:{ notes, cores, relations?, holds?, checks? }, dirs, domain, relateDomain?, locale? }, { only, material, materialOf, onNote, maxIds, disputeCheck, nowMs })`:只掃主核心;狀態檔壞而無上一版者範圍內全部記未能判定;ES2／ES16 之材料三擇一(`materialOf` → `onNote` 全量 → 按需讀 md;`material:false` 者含數字記未能判定);ES5 須 `relations` 與 `relateDomain`;AI 列(ES8、ES9、ES11、ES14)列已檢、四態、版本過時與待判之未結／已豁免(ES8、ES9、ES11 取檢核紀錄,ES14 由核心狀態推得),另計受檢總量與到期數(`disputeCheck: { minVersions, waitDays }` 為 ES14 到期之門檻,`nowMs` 為到期判定之現在;ES14 恆有列,其餘來源集合未給者為 `null`,不報為零)。**管線每輪掃描**:`extract.standards.scanEachRun: true`——管線之後、執行摘要之前掃,計數入 `run.json` 之 `standards`(本輪已逾時間預算者略過,失敗只留 WARN)。
- **已見衝突之回頭檢查(ES5;維護段,無 AI)**:衝突入已見(`seenConflicts`)當下有去向,日後該結構可被拿掉(依衝突所立之爭議被拆解、被取代之主張或加條件之修正所依之主張被撤回)。管線每輪維護以符合度掃描、存量處置同一判定檢各主核心(概念層與類別層)之已見衝突:兩端皆為已消化存活筆記、無處置結構(不限版)、且未交衝突核對(關聯段之 RS4 待判,任一狀態)者,自已見移出(記帳欄位,不升版、不改提示詞與狀態檔格式),由重審項之新衝突重新呈現(概念層;類別核心無重審項,待下批觸及兩端時呈現),收尾走原有機制:起草處置、宣告非對立交衝突核對、逾 2 次未處置交衝突核對(有界)。待判集合未讀入時不處置。report 之 `detail.conflictReopened` 記移出之條數;日誌 INFO「提煉[概念]：N 條已見衝突之處置結構已消失（爭議拆解／取代／撤回），移出已見、下輪重新呈現（ES5）：甲 ⇄ 乙」(至多列 3 組)。升版後第一輪維護會移出現有之不合格邊,其後各核心於重審到期時各多一次僅重審 pass。
- **使用者豁免**:待判之 `waiveHold`(抓取套件);掃描把「不合格／未能判定而有豁免」計為已豁免並逐一列出——豁免是裁示,不是合格。豁免之鍵:條目層之待判(`claim`、`extract-note`)與核心層之待判(`core:<核心 id>:<標準>`——該核心該標準之全部判定)。
- **安裝方之逐案題組**:四個判定小組標準(ES9、ES8、ES14、ES11)之逐案題組與評分(§15)同形,頁組法 `esPagesOfCases`(`standards/esCases.mjs`;與正式之 `run*Check` 同一組法——項編號頁內重起、出處依頁內首次出現序以 id 去重)——安裝方以自己之題組以正式席位逐案測試時與評分同讀;指紋以抓取套件之 `benchPromptFpOf`(各頁「案 id＋提示詞」)算即與評分之 promptFp 相同。

---

## 15. 免費 AI 能力評分(十四角色;核心為抓取套件之 benchKit)

量的是本套件之 AI 呼叫點在**正式提示詞與正式判準**下之品質:單棒經 `extractAiCall`(工作流入口、正式之解析與驗證、`acceptTruncated:false`),起草三席之棒(起草、整併、本質)經 `extractFanout`(受測模型為第一席、其餘兩席為凍結腳本——只量受測席之候選);逐案之類別以正式之判定函數算出(票＝各判定模組之 `*VotesOf`;爭議之拆解欄位＝`dissolveUsableOf`;修訂＝補丁 → 守門 → 納入閘;提議＝`proposedCandidatesOf`;工作流類＝正式之 `normalizeIssues`、`gateVerdicts`＋`applyVerdicts`、`validateVia`＋`closeRefs`＋`droppedMajority`、`applyPatch`、`applyDelta`＋`coverageOf`／`checkInvariants`／`checkCore`)。失敗之逐次摘要附驗證失敗之不合格原因(抓取套件之 `callJsonShapeOf`,與 `callJson` 同字樣)。

| 角色(`--role`) | 對應 | 席位(設定) | 內建題組(`src/bench/cases/<id>-generic.json`) |
|---|---|---|---|
| `support-check` 出處支持覆核 | ES9 | `extract.standards.ai.{first,second,third}` | 16 案 |
| `support-revise` 依出處收斂之修訂 | ES9 之修訂路徑(題組 std／v 同 ES9,以角色欄分辨) | `extract.ai.revise` | 12 案 |
| `orphan-check` 失撐找支持 | ES8 | `extract.standards.ai.{first,second,third}` | 16 案 |
| `dispute-check` 爭議覆核 | ES14 | `extract.standards.ai.{first,second,third}` | 16 案 |
| `synonym-check` 同義覆核 | ES11 | `extract.standards.ai.{first,second,third}` | 16 案 |
| `synonym-propose` 同義提議 | ES11 | `extract.standards.ai.first` | 16 案 |
| `wf-audit` 審計 | 3+3 之審計 | `extract.ai.audit` | 16 案 |
| `wf-accept` 終審 | 3+3 之終審 | `extract.ai.accept` | 16 案 |
| `wf-pending` 待審裁決 | 待審裁決 | `extract.ai.accept` | 16 案 |
| `wf-integrate` 整合 | 3+3 之整合 | `extract.ai.integrate` | 16 案 |
| `wf-draft` 起草〔結構合規〕 | 3+3 之起草 | `extract.ai.drafters` | 16 案 |
| `wf-revise` 修訂〔結構合規〕 | 3+3 之修訂 | `extract.ai.revise` | 16 案 |
| `wf-consolidate` 整併〔結構合規〕 | 整併(起草席之整併模式) | `extract.ai.drafters` | 16 案 |
| `wf-essence` 本質〔結構合規〕 | 本質專步(起草席) | `extract.ai.drafters` | 16 案 |

```
node src/bench/cli.mjs [--role <角色 id|all>] [--lang <語言代碼>] [--models <id,…>|free] [--cases <題組 json>] [--vocab <詞彙 json> [--vocab-pick]] [--runs 2] [--out <目錄>] [--env <金鑰檔>] [--timeout <毫秒>] [--concurrency <n>] [--tz <IANA 時區>] [--board <評比表 csv>] [--batch <n>]
```

- **計分**:每案呼叫 `runs` 回,**各回之類別皆等於應然才算通過**(不以比率放行)。題組領域中立、合成材料、無網址與文獻,各案附 `why`。多角色之命令列規則為抓取套件之 `defineBenchRoles`(各套件同一份);角色 id 與題組檔名由角色定義導出(`EXTRACT_BENCH_ROLE_IDS`)。
- **工作流類**:案給合成之核心狀態(`esCases.coreStateOf` 之精簡描述)、材料與本批;**每案須於 `input.state.concept` 給概念名**(見下「自己的題組與詞彙」);`expect` 列模型須做到之謂詞,類別＝首個不成立之謂詞(皆成立為 `ok`)。第二批(起草、修訂、整併、本質)為**結構合規**——只驗格式、涵蓋與程式可判之性質,不驗是否抓到該抓之要點;評比表之角色欄標「〔結構合規〕」。
- **一席兩用取兩用之最低分**:`extract.ai.revise` 兼 `wf-revise` 與 `support-revise`、`extract.ai.accept` 兼 `wf-accept` 與 `wf-pending`——換席位時兩列皆須看,取低者。
- **`--batch`**:只限單一角色、且只 `support-check`／`support-revise`／`dispute-check`／`synonym-check` 收(每頁案數);`--role all` 給之即拋。**`--lang`**:本套件之參數(全部角色共用,`--role all` 亦可),語言設定同正式之 `cfg.lang`(輸出語言句與操作守門之字形政策);程式呼叫為 `opt.lang`。
- **停測**:受測模型遇限流即停止該模型(其餘模型照跑);限流以調度層 `cooled` 事件之 `reason` 為 `rate-limit` 或 `detect`、或錯誤訊息含限流字樣為準(判準在抓取套件之 `benchFailOf`,各套件同一份)。`streak`(連續失敗降序)、`budget`(鏈首被期限封頂)、`quota`(整組沒額度)之冷卻**不算限流**,該次記為執行錯誤、計入連續失敗,達停測門檻才停。
- **免費額度**:`--role all` 每模型之呼叫數＝各角色之頁數×`runs`——判定類六角色 40 頁(出處支持 2、修訂 2、失撐 16、爭議 2、同義覆核 2、同義提議 16)＝80 次;工作流類八角色一案一頁,各 16 案共 128 頁＝256 次;合計 336 次(`runs` 2)。
- **自己的題組與詞彙**:`--cases` 給與內建同形之題組、`--vocab` 給詞彙物件之 JSON(只收本套件之鍵;與他段共用一份詞彙表者加 `--vocab-pick`)。**工作流類八角色(`wf-*`)自帶題組時,每案須於 `input.state.concept` 給概念名**(已有 `input.state` 者在其內加 `concept` 鍵):這八角色之正式提示詞皆含規則 1「只收與本概念直接相關之知識;離題之筆記列入 skipped」(審計之「離題」意見亦然),「離題」以概念名為準;未給時預設為「題組」(`ES_CASE_CONCEPT`),與合成材料全無關係,模型會把全部材料判為離題、得分失真。概念名須**涵蓋**該案應收錄、應接受、應判為捏造／重複／出處錯誤等之材料與操作及 `state` 內既有條目,**不涵蓋**應判「離題」者(中性日常主題,建議 4～10 字);缺、為空(含全空白)或明給「題組」之案於準備期(未呼叫 AI 前)即被拒,訊息指明欄名 `input.state.concept`。判定類六角色之提示詞無離題規則,不要求。程式呼叫:`runExtractBench(role, opt)`、`planExtractBench(role, opt)`(只備題、不呼叫 AI)、`runExtractBenchCli(argv)`。
- **評比表 `模型評比.csv`**:套件根之 `模型評比.csv` 為 `--board` 累積之評比表(現只有出處修訂、出處支持覆核、失撐找支持三角色之列)。`--board` 為一角色一模型一列,以本次覆蓋同角色同模型之舊列(命令列不擋自己之題組——以自己之題組評分時不給 `--board`,或指向自己之評比表;「題組」欄＝題組之 std 與 v,自己之同形題組之列只能以提示詞指紋分辨,`--vocab`、`--lang` 亦改變指紋)。CLI 型模型會讀 AI 工作目錄上層之指示檔,**量通用能力時 `--out` 放在任何專案之外**。
- **真 AI 測試**:`WK_LIVE_AI=1 node <mocha> test/api-extract-bench-ai.test.mjs`(每角色全題組、每案兩回;預設受測＝`extract.ai.drafters` 之 use 與 fallback;`WK_EXTRACT_MODELS`／`WK_EXTRACT_ROLES`／`WK_ENV_FILE`)。

---

## 16. 日誌與報告契約

`logContract.mjs` 為外部巡檢判讀提煉段之唯一來源(隨本套件之訊息與 report 一起改):

- `EXTRACT_LOG_KNOWN`:已知常態之 WARN 字樣(逐棒紀錄「提煉事件」、降級、投影補正、各 pass 之全鏈失敗「<pass>失敗（」、時間預算截止、本質未補成、同義提議席失敗、同義專步失敗、管線秩序之常態、調度層事件)——巡檢不當未知警告。
- `EXTRACT_LOG_MUST_SEE`:一律須見之字樣(不變式違反、被他處改動、本概念跳過、終審自相矛盾、待審逾上限、分身合併、手改另存、狀態還原、出處懸空、內容變更守門、維護失敗、提煉異常、帳檔寫入失敗、本機網路不通、產出鏈組不出、無法讀取鎖檔、無法建立鎖檔、無法刪除殘留之鎖檔、釋放執行鎖失敗、仍有逾時而未落定之階段)——行內即使含已知字樣亦須列出。
- 刻意不列者(設定問題之提示:重設基準之名單檔不可讀、筆記找不到預設章節)即當未知警告呈現。
- `EXTRACT_LOG_PARSE`:執行摘要缺時之退路(段落完成行之概念數、更新之核心數、AI 次數;逐棒成交之棒與供應者;衝突交關聯段核對之條數)。
- `EXTRACT_REPORT_KEYS`:段名、子階段鍵、統計鍵、detail 之鍵全集(含條件鍵 `backlog`、`disabled`、`skippedForBudget`)。
- **拒收型別碼**(`REJECT_KINDS`,`core/rejectKinds`):拒收、擋下、剔除、存疑之每個判定分支有一個穩定之型別碼(kebab-case,只在組內唯一),日誌行與 `detail` 取自同一常數。`detail` 之 `opsRejectedBy`(＝`opsRejected`)、`integrateRejectedBy`(＝`integrateRejected`,整合輸出之驗證拒收之總數亦為本輪新增)、`guardBy`(＝`guardRejected`)、`reviseBlockedBy`(＝`patchBlocked`)、`acceptDroppedBy`(＝`opsDropped`)、`doubtedBy`(＝`opsDoubted`)記 `{ 型別碼: 計數 }`,各鍵之和等於該組之總數;無拒收之輪為 `{}`。`integrateRestored` 為整合員漏寫選填之目標(參數之 `claim`、取代之 `by`)而依所引候選補回之操作數:操作照收,不計入 `integrateRejected`,逐條記 INFO `提煉整合補回[概念]：<操作> 之 <欄>＝<值>（整合員未給，依所引候選）`;整合輸出中不成形(非物件)而丟棄者亦不計入 `integrateRejected`。對應之 INFO 行加同一碼(標記 `〔碼〕`,正則 `REJECT_TAG_RE`):`提煉整合拒收[概念]〔碼〕：…`、`提煉守門[概念]〔碼〕：…`、`提煉修訂擋下[概念]〔碼〕：…`(碼在概念名之後、冒號之前);`提煉拒收[概念]：〔碼〕理由×n`、`提煉終審剔除[概念]：〔碼〕理由×n`、`提煉終審存疑[概念]：…（〔碼〕理由：說明）`(碼在每項理由之前);其餘字樣不變。未登記或漏標者歸 `unclassified`(正常為 0)。巡檢據 `detail` 與 `REJECT_KINDS` 立判準,不必以正則解理由字串。

以原始碼之全部 WARN／ERROR 發出點之歸類與真實執行之日誌、report 驗證(`unit-extract-log-contract`)。

---

## 17. 測試

在套件根執行(`package.json` 之 scripts 為 `test` 與 `deploy`):

```
npm test                                                        # mocha --parallel "test/*.test.mjs" --timeout 180000
node <mocha 路徑>/bin/mocha.js --timeout 180000 test/<檔名>      # 單檔
```

| 層 | 檔案 | 內容 |
|---|---|---|
| 設定與詞彙 | `unit-settings`、`unit-vocab`、`unit-extract-locale` | 設定與詞彙之逐鍵檢核、免費席位、判定小組、容量與警告;語言設定(`cfg.lang`)之落點 |
| 狀態與選題 | `unit-core-state`、`unit-core-store`、`unit-selection`、`unit-extract-files` | 主張庫之差量與不變式、狀態檔之存取與還原、選題與選篇、帳檔 |
| 工作流與段 | `unit-extract-{workflow,aicall,stage,lineage,notop,ops,failpaths}` | 3+3、呼叫之單一包裝、提煉段之各步、知識與關聯之變更、推定、維運 API;失敗與中斷之路徑 |
| 中斷與接續 | `unit-extract-{resume,faults}` | 寫入次序、投影未完成之標記、重練意圖、還原之續作範圍;故障矩陣之快速版(提煉、維護、回退、還原、重練之每一次磁碟與集合操作各令其拋錯或行程中止,再接續並與未中斷者比對)。完整版 `node test/tools/faultMatrix.mjs --route both` 不入全套 |
| 選項與驗形 | `unit-extract-{options,shape}` | 各入口之選項與必要參數給了而無效、不認得之鍵、空陣列、檔名時戳;狀態檔每一欄位之型別 |
| 值之讀取 | `unit-extract-values` | 模型所給之編號收數字字串、時刻換成毫秒再比、內部參數無效時用預設、操作與欄位須為一般物件;狀態檔首之 BOM、同一時戳之副本不互相覆寫 |
| 外來文字 | `unit-extract-textsafe` | 外來文字之共用處置;提示詞與 md 之每一個文字葉逐一代入含換行、區塊語法之值;日誌、截字、插值、清單項目、frontmatter、集合寫入六類站點之全集(盤點工具 `test/tools/textSites.mjs`) |
| 大量核心 | `unit-extract-index` | 主核心、觸及之衝突邊與同義候選改由一輪一次之索引取得:與逐筆比對全部者之結果相同,計算次數與核心數成比例 |
| JSDoc 之範例 | `unit-extract-examples` | 可實跑之範例逐則執行並比對 `// =>`;標記 `need test in nodejs.` 者(須 AI 或集合)驗語法與所讀欄位,其檔與則數為固定清單(工具 `test/tools/jsdocExamples.mjs`) |
| 模組之直接案 | `unit-extract-direct` | 文字相似度、候選之投票與聯集、操作之分類與文字欄、回覆之形狀檢核、提示詞四件、內容雜湊、重審理由 |
| domain 與提示詞 | `unit-extract-{domain,prompts,golden,render,rules}` | domain 之成員與覆寫、17 鍵之提示詞、逐字契約(golden;中立基準之重產工具)、版型、規則表 |
| 檢定標準 | `unit-extract-{standards,opstandards,registry,audit,stockfix,support,orphan,dispute,synonym,irreversible}` | 各標準之純函數與入口、登記、符合度掃描、存量處置、各判定小組;不可逆操作之涵蓋表(撤銷與重新收件兩契約) |
| 物件與組裝 | `unit-extract-object`、`unit-extract-assembly`、`unit-extract-entry`、`unit-extract-package` | 物件之子階段序列與固定格式摘要;總組裝與執行期件之逐鍵檢核、domain 與提示詞、啟用功能之檢核、工作流入口、網路判斷、席位與調度層事件、每輪掃描;入口匯出;**套件邊界、依賴、發布面(不設 `exports`／`files`、不提供 `.npmignore`、`npm pack --dry-run` 之打包清單含 `sgud/` 與 `test/tools/`、`LICENSE`)、範例 `g.mjs` 離線可執行且 README 含其全文,與發布內容(含隨包發布之 `test/tools`)不帶宿主之痕跡、撞名、舊名、沿革與面向使用者之字樣(判準取抓取套件之 `test/tools/historyMarks`,四套件同一份)、預設領域中立、層序、區域同名件、測試檔之隔離與暫存根、測試檔不另定義共用件之名、橋接之發布後指定詞、本表與實際測試檔之對帳** |
| 契約與流程 | `unit-extract-log-contract`、`unit-flow-extract`、`unit-extract-contract`、`unit-extract-upstream-budget`、`unit-domain-terms` | 日誌字樣、正則與 report 鍵;真 LMDB 上四輪之完整流程;與摘要、關聯套件之資料契約;真上游之預算與斷網之歸類;領域中立之共用詞表 |
| 時刻參數 | `unit-extract-time-zone` | 接受時刻字串之入口(`applyCoreStockFix`、`readCoreStockLedger`、`coreVersionsByProvenance`、`extractHoldDeadlineOf`)於 UTC、台北、紐約之子行程(探針 `test/tools/timeZoneProbe.mjs`)結果相同、省略偏移即拒;其餘各案分置於 `unit-extract-stockfix`、`unit-extract-provenance`、`unit-extract-rollback`、`unit-extract-assembly` |
| 型別碼與產出鏈 | `unit-extract-reject-kinds`、`unit-extract-provenance`、`unit-extract-rollback` | 拒收／擋下／剔除／存疑之型別碼(單一來源、各判定分支逐碼觸發、日誌行與 `detail` 同源);核心版本之產出鏈(changelog 之 `produced`:各步席位與成交者、遞補與失敗、提示詞指紋、輪次 stamp)與依產出鏈取版本(`coreVersionsByProvenance`);不呼叫 AI 之確定性寫入(`standards-fix`:存量處置、撤出處／恢復、還原撤回)之產出鏈與 changelog 寫入站點全集(各站點案分置於 `unit-extract-stockfix`、`unit-extract-stage`、`unit-flow-extract`);核心之回退(`rollbackCore`) |
| 評分 | `unit-extract-bench`、`unit-bench-wf-concept`、`unit-bench-wf-audit-cases`、`api-extract-bench-ai` | 評分角色、題組與頁組法;工作流類八角色題組之概念名與準備期守門(`unit-bench-wf-concept`);審計謂詞與正式移除判準共用一份、審計與起草題組之材料守則(`unit-bench-wf-audit-cases`);真 AI(`WK_LIVE_AI=1` 且給 `WK_BENCH_OUT` 才跑) |

- **固定埠**(≥8000、不隨機):8881 為無人監聽之埠(內建調度層之「整鏈皆敗」)、8882 為本機假 REST;8883～8889 保留。
- **暫存**:各測試自建 `test/_tmp/<名>-<pid>`,測完刪除(`test/tools/extractTestKit.mjs` 之 `tmpRoot`／`removeRoots`:以套件根定位、刪除後回驗)。唯一例外為真 AI 之評分測試 `api-extract-bench-ai`:AI 子行程之工作目錄與報表一律落 `WK_BENCH_OUT`(專案外之絕對路徑;CLI 型模型會讀工作目錄上層之指示檔),不寫 `test/_tmp`;工作目錄測完即刪、報表保留供人閱讀。
- **提示詞基準檔**(`test/golden/`):中立基準(`extract/`)以 `node test/tools/regen-golden.mjs` 重產——預設預演(列出會新增／改動之檔,不寫),`GOLDEN_WRITE=1` 才寫入;刻意改提示詞(須先以正式席位 A/B 驗證)才重產。覆寫重現(`extract-override/`,16 檔)不可重產:其真理源是中立化之前之實作之輸出(該實作已不在本套件),以現行實作重產即拿被測物自己的輸出當真理;只能逐字比對,確認某檔本身有誤才手改並逐行說明依據。
- 測試中之 AI 一律為替身或本機假端點,不連外網、不燒額度。
- **跨套件之介面以本套件一側之契約測試驗**:三套件之件經測試專用之橋接(`test/tools/{captureForTest,summarizeForTest,relateForTest}.mjs`)取得(套件程式碼不 import);領域中立掃描之詞表取抓取套件之 `test/tools/domainTerms.mjs`(經 `test/tools/captureForTest.mjs`;四套件同一份)。

---

## 18. 收斂到特定主題與整合

套件預設不限主題;要專注某一領域,只給資料與設定,不改程式。以天文學知識庫為例:

```js
createKnowledgeExtract({
    workDir: 'd:/astro-kb',
    data: {
        vocab: {
            kbLabel: '天文學知識庫', domain: '天文學',
            basisCaps: { 多站重現: 0, 單次觀測: 1, 理論: 1, 模擬: 1, 轉述: -1, '*': 1 },
            inferenceBasis: ['理論'],
            guide: {
                extract: {
                    ruleTarget: '可直接用於觀測規劃與資料處理的規則',
                    weakEvidence: '僅單次觀測或未經他站重現',
                    narrowScope: '單一天區、特定波段或觀測季',
                },
            },
        },
    },
    extract: { minNotes: 4 },
})
```

**整合進多工作之知識庫專案**(專案之設定檔頂層有 `ai`、`extract` 等段,各工作各佔一段):

| 專案端 | 本套件 |
|---|---|
| 設定檔之 `extract` 段 | 原樣給 `cfg.extract`(鍵與型別見 §5) |
| 設定檔之 `ai` 段 | 只挑 `EXTRACT_AI_SCHEMA` 之鍵給 `cfg.ai`——他工作之鍵(如併發數 `parallel`)會被拒收 |
| 共用之詞彙表(含他段之鍵) | `cfg.data.vocab = pickExtractVocab(詞彙表)`;要逐字重現既有之提示詞,把既有之領域措辭填回 `guide.extract` |
| 共用之 AI 調度狀態 | 建一個開工作流入口之調度實例,以 `cfg.aiAdapter` 注入各工作 |
| 共用一庫 | `lmdb.db`／`lmdb.cls` 對齊既有之庫名與集合名;`holds`、`checks`、`docs` 依既有之集合開啟 |
| 本機網路判斷 | 抓取套件之判斷器以 `cfg.netGuard` 注入(同一判斷器給各工作) |
| 他總組裝共用提煉件 | `createExtractRuntime(cfg, settings, { vocab: pickExtractVocab(…), domains: … || {}, relateDomain })`(§9;容量警告另以 `extractWarningsOf(settings, { inflow })`) |

---

## 19. 已知限制

- **「可驗證要點」不入起草之輸入**:摘要套件之筆記版型有此內容章,分節摘要(起草者所見)不讀之(檢定標準之材料則含之)。改為讀之即改變全部提示詞與內容鍵之版本,須以正式提示詞與正式席位之 A/B 驗證有效後才改;契約測試(`unit-extract-contract`)釘住現況,摘要之版型新增內容章而本套件未讀即失敗。
- **主張之「空話」(形式齊全而無可操作內容)無確定性判準、無標準**:審計席判為空話者只能交修訂(建設性操作不得因空話移除),修不成則保留原稿;要立標準須比照出處支持覆核建 AI 判定小組與題組(每條主張兩席呼叫),屬安裝方之決定。
- **不做 AI 狀態落檔**:游標、冷卻、用量皆在行程內(排程每輪新行程;冷卻短於排程週期)。
- **內建提示詞、規則表與核心版型為繁體中文**:`lang` 只換覆核類提示詞之理由語言句與字形政策,不翻譯提示詞本體與章名(整份可經 `cfg.prompts` 覆寫;章名為契約 `CORE_SECTION_TITLES`);字形標準只有臺灣正體一種,其他語言之 ES3 列不適用。文字相似度之比對前折疊固定折向正體(非中文文字為不動點)。
- **選題與排序以字碼序(抓取套件之 `cmp`)而非語系規則**:跨機器、跨 ICU 版本之結果一致;id 與時刻字串之序與語系無涉,概念鍵之序只作同分之決勝。
- **各棒之驗證只驗外層之鍵為陣列**:逐操作之把關在下游之守門與納入閘;未觀察到漏網。
- **席位未設或提示詞放不下之棒亦計入 `aiCalls`／`aiAttempts`**:正式席位恆設、放不下罕見;改即改計數之語意。
- **注入之調度層須具 `recordCall`**:提煉之呼叫包裝以選用呼叫之(子階段自組之測試替身可缺),總組裝則要求具備——缺之用量計帳即靜默失效。
- **評分之 `--board` 只該收內建通用題組之結果**:命令列不擋(各套件同此契約);以自己之題組評分時不給 `--board`。
- **評分以嚴格之詞彙解析建 domain**:與他段共用一份詞彙表者須加 `--vocab-pick`(取子集);修訂角色之題組只收新增主張與爭議之一方兩種;爭議題組之「另立主張」只在不另立(`toClaim:false`)時可帶既有主張。
- **評分為單席視角**:判定類之評分只量第一席所見(題組序);正式之判定小組第二席項序打亂、未成立者叫第三席——位置效應與成對成立未量。
- **起草三席之棒只量受測席**:其餘兩席為凍結腳本(合法之空差量),整合、審計等後段不隨之執行——起草之評分不含整合之效果(整合另有 `wf-integrate`)。
- **工作流類第二批為結構合規**:起草、修訂、整併、本質之謂詞只驗程式可判之性質;內容是否抓到要點、精簡是否忠實不可由程式判定。
- **管線層之「逾時間預算」只在多工作之管線出現**:提煉為末段,前段耗盡整輪預算時管線不開工提煉段;獨立組裝之提煉段自身以 `minRemainingMs` 守門(INFO)。
- **刻意之差(設計,非缺陷)**:單份候選仍過 `_trial` 試套之濾;待審裁決經與終審同一份驗證(目標以現狀重分類);`ops` 之還原撤回與確定性修正不過守門(過不變式);整併／本質之終審失敗整份不套;專步之席位預算不走 `drafters` 鏈;ES8 一案一頁;評分單席不遞補、逐案兩回;派生快取重建;影響帳之重放可有重複列;`perRun` 之單位(爭議＝項、存量＝項、失撐＝項、同義＝對);待判期限 30 天;`renderTwinRedirect` 為選填(整組置換之 domain 可缺則用內建版型);`export *` 之公開面。
- **同一行程只能有一組概念鍵折疊設定(`conceptFold`)**:概念鍵之折疊為行程共用(抓取、摘要、關聯套件亦同一份)。同一行程內建立多個實例時,後建構者之設定對先前之實例同樣生效,同一概念在先前實例所算之鍵隨之改變,可能對不上已存之核心;`cfg.conceptFold` 未給者依 `lang` 決定,故語言不同之實例亦在此列。各實例須用不同設定者,分在不同行程執行。建構失敗者不改到既有設定;自訂折疊函數於套用當下自行拋錯者例外。
- **核心回退只能回到上一份狀態(`.prev`)之版本**:`.prev` 為每次寫入前之上一份,只落帳之寫入(略過、逾限標已用、已見衝突)不升版,故升版後若又有只落帳之寫入,`.prev` 即與現版同版而無從回退(`rollbackCore` 明確拒絕,`refused: 'version-unavailable'`);要回到任意版須每次升版前另存快照(未做)。回退不清失敗帳與影響留待。
- **產出鏈 `produced` 之 `steps` 只記實際成交之 AI 呼叫**:不呼叫 AI 之寫入(存量處置、撤出處／恢復、還原撤回)同樣帶 `produced`,而為單一形——`stage` 為 `standards-fix`,`seat`／`provider` 同時 `null`,沒有 `steps`、`failures`、`promptFp`;核心回退同形,`stage` 為 `rollback`。有 AI 呼叫者之 `stage` 為 `extract` 或 `regen-core`。整條遞補鏈皆敗之呼叫不入 `steps`／`failures`;`regen-core` 只標重練後新核心之第一版(其後之版本為 `extract`);經 dist(UMD)取用時內建評比題組不隨包,`promptFp` 省略(其餘照寫)。
- **拒收型別碼只涵蓋六組**:`提煉守門（終審後）`、`提煉終審擋下`、`提煉終審裁決無效`、`提煉未達檢定標準`、`提煉超限`／`提煉檢定標準`、`提煉不變式剔除` 等拒收類日誌行未帶型別碼、無 By 計數(其總數雖有部分既有,但不在六組之內);`dependency-rejected` 為連鎖拒收,其根因之碼在被依附之操作自己之拒收上,兩者各計一次。
- **已知而未改(改即行為變更,須 A/B 或另案)**:狀態摘要之待審段不可逆清單缺「拆分」(由 `TERMINAL_OPS` 產生即多一詞——提示詞變更);ES3 之存量掃描欄位集未含理由類欄(`statusNote`、沿革說明)而新進閘檢全部文字欄;`checkCore` 對隔離／失撐之參數整條跳過而 `coreFixOf` 照修、ES1 之受檢範圍含已結案而 ES3 不含;`@ref` 之文字欄集於換號(5／4 欄)與 `REF_FIELDS.texts`(9 欄)不同;`standards/holdSettle` 取整包本段環境且 `sweepStaleHolds → env.stateCache → maintainCores` 隱性耦合;專步排程以閉包序列而非表驅動;`domain/prompts` 之匯出函數直接呼叫時須自給 `ctx.kb`。

---

## Breaking changes

**整合輸出缺目標、不成形之處置;時鐘先驗再取鎖;`stageOpts.extract.domain` 不收;依產出鏈取版本遇不可用之狀態檔即拋**(晚於 1.0.120)

給有效值、讀得到檔案,且整合員之輸出成形、未漏寫目標者,除下列〈重審筆記之先後〉〈正體標準之網址界線〉與每輪 `detail` 多一個統計欄 `integrateRestored`(無補回者為 0)外,產出與回傳不變。以下各項改為拋錯:

| 對象 | 改前 | 改後 | 使用端該怎麼改 |
| --- | --- | --- | --- |
| `createKnowledgeExtract` 之 `cfg.stageOpts.extract.domain` | 只有提煉子階段改用它;`info()`、符合度掃描與取自 `info().domains.extract` 之維運函數仍用另一份,核心以此寫、以彼判 | 建構即拋 `cfg.stageOpts.extract.domain 不可給：…請改給 cfg.domains.extract`(值為 `undefined` 者視同未給) | 整份移到 `cfg.domains.extract`;自組子階段(`stages`、`stageExtract`、`createExtractObject`)之 `opt.domain` 不受影響 |
| `regenCore`、`rollbackCore`、`reviveClaims` 之自備時鐘(`iso8()`、`stamp8()` 之值不合)與 `reviveClaims` 之 `opt.stamp` 不合 | 取鎖之後才驗:管線執行中即回「持鎖中」,看不出參數有錯 | 取鎖之前即拋,不建立也不改動鎖檔;執行鎖被持有時亦拋。訊息不變 | 時鐘回傳帶時差之時刻與可作檔名之時戳(`genClockTZ` 之產物即是);以「持鎖中」為由重試者,先處理拋出之錯誤 |
| 同上三函數,時鐘之驗證範圍 | `reviveClaims` 不驗 `stamp8()`,核心 md 有手改而須另存時才用到,其時狀態已寫入;`rollbackCore` 於拒絕(`refused`)或續作時不驗,或收 `Z`、毫秒寫法之 `iso8()` | 只要不是預演即驗:`reviveClaims` 之 `stamp8()` 不能作檔名者拋 `invalid deps.clock.stamp8(): …`;`rollbackCore` 之 `iso8()` 於各路徑一律須為產出鏈之格式(`±hh:mm`、無毫秒) | 同上 |
| 新核心之 id 與既有狀態檔相撞之判定(`newCoreIdOf`):該狀態檔暫時讀不到(被占用、磁碟錯誤) | 視為未占用,可能配出與既有核心相同之 id | 拋 `提煉：核心 <id> 之狀態檔讀不到（…），無法判定該 id 是否已占用`;管線內為該概念計一次失敗、記 WARN,下一輪重試,其餘概念照做。狀態檔毀損或版本不合者維持改前 | 管線之使用者不必改;直接呼叫 `newCoreIdOf` 者排除後重試 |
| `coreVersionsByProvenance`:任一核心之狀態檔讀不到、毀損而無上一版,或非本格式版本 | 略過該核心,回傳與訊息皆不告知,名單可能少列 | 拋 `coreVersionsByProvenance：<件數> 個核心之狀態檔不可用，其版本是否合於條件無從得知：<id>（<原因>）…`(至多列 5 個)。沒有狀態檔者照舊不列;由上一版讀得者照列 | 暫時讀不到者重試;毀損者跑一輪管線,由維護段隔離後再取;非本格式版本者移開或還原該檔 |
| `extractSeatsOf`:席位給了而不合格 | 當成未設而不列 | 拋錯並指出設定路徑;`null` 與未給者照舊不列 | 交已解析之設定(`resolveExtractSettings` 之產物) |

以下不拋錯,而結果與改前不同:

- **`regenCore` 之預演不再受時鐘影響**:`dryRun` 不驗 `clock.stamp8()`(改前不能作檔名即拋,與本文件所載不符)。未給 `opt.stamp` 而時鐘取不到可作檔名之時戳者,`plan.stamp` 為空字串,`messages` 寫明於執行時取;以 `plan.stamp` 組字串者先看是否為空。給了 `opt.stamp` 者照驗。
- **整合員之輸出皆非物件者改用程式聯集**:整合員回了操作而全部不成形(陣列內是字串、數字等),又未說明略過任何筆記時,以各席候選之程式聯集續行,`degrade` 記「整合輸出皆不成形：改用程式聯集」,同整合全數拒收。改前視為整合員回空清單,本批筆記不被消化而重送。整合員明確回空清單者不變。
- **整合員漏寫選填之目標者補回**:參數(`param_add`)之 `claim` 與取代(`supersede`)之 `by` 為選填。整合輸出沒寫而所引之候選有寫者,候選所指只有一個時補回,計入 `detail.integrateRestored`(§16);兩個以上時無從判定,以 `target-mismatch` 拒收。改前照收,參數不掛主張、取代不記取代者。程式聯集之代表漏寫者同取同群候選之值。直接呼叫 `validateVia` 者:通過之操作可能多出 `_restored`(所補之欄名)。讀 `detail` 而釘住全部鍵名者加入 `integrateRestored`。
- **重審筆記之先後**(`pickRecheck`):同一理由內一律依時刻舊到新、再依筆記 id。改前只有衝突與新關聯之夥伴如此,其餘四種理由依輸入之次序,待重審筆記多於每批名額時,選中者隨資料庫回傳之次序而變。使用端不必改;以固定資料釘住選中名單之測試須重產。
- **正體標準之網址界線**(ES3,標準版次 v3;依賴下限升至 `w-knowledge-capture` ^1.0.111):緊接於網址英數字之後之中文(`https://x.com/a之後`)改為本文,照檢照轉;改前一律當成網址之一部分而不檢不轉。緊接於 `/`、`=`、`#`、`-`、`_`、`+` 之後者,或其後又接網址分隔字元與英數字者,仍屬網址。既有核心中此類簡體字於掃描時可能新列為違反,以 `planCoreStockFix` 處置。
- **同一概念有兩個以上未完成之重練意圖者**(`regenCore`):先續作記意圖之時刻最新者;改前取意圖檔內排在前面者。`rollbackCore` 之次序不變。
- **建構失敗者不改到既有實例之概念鍵**:`createKnowledgeExtract` 於全部檢核通過後才套用 `conceptFold`。改前折疊先行套用,其後之檢核才拋錯,同一行程內先前建立之實例隨之改用新設定。使用端不必改;同一行程只能有一組折疊設定之限制見 §19。

**給了而無效之參數即拋;時刻換成毫秒再比;投影未完成之標記讀不到不當成沒有**(晚於 1.0.119)

給有效值、沒有中斷、讀得到檔案者,產出與回傳不變。下表各項改為拋錯,皆先於任何讀寫(時鐘之值則先於任何寫入,預演不檢 `iso8()`),訊息不含所給之值。

| 函數與參數 | 改前(值無效時) | 改後之訊息 | 使用端該怎麼改 |
| --- | --- | --- | --- |
| `regenCore`、`rollbackCore` 之 `opt.stamp`,與自備時鐘之 `stamp8()`:不能作單一檔名者(含路徑分隔、冒號,或以點、空白結尾),或逾 64 字 | `regenCore` 記下重練意圖後於封存時改名失敗,該核心其後每次重練都停在同一步 | `invalid opt.stamp: must be a single file or folder name (…)`、`… must be at most 64 characters`;時鐘者名稱為 `opt.clock.stamp8()`,給了 `opt.stamp` 者亦驗(預演不驗) | 給 `20261228103000`、`RB1` 之類;或不給,取時鐘之值 |
| `regenCore`、`rollbackCore` 之 `opt.by`:非字串、空字串 | 記為 `api` | `invalid opt.by: must be a non-empty string` | 給執行者名稱,或不給 |
| `regenCore` 之 `opt.clock.iso8()`、`reviveClaims` 之 `deps.clock.iso8()`:不帶時差、`undefined` 等 | 原樣寫入意圖、沿革與待判之結案時刻 | `invalid opt.clock.iso8(): must be a time string with timezone: …`;`reviveClaims` 者名稱為 `deps.clock.iso8()` | 時鐘回傳帶時差之時刻(`genClockTZ` 之產物即是) |
| `planCoreStockFix`、`rollbackCoreStockFix` 之 `opt.at`:非帶時差之時刻字串 | 原樣寫入沿革、回退列與待判 | `invalid opt.at: must be a time string with timezone: …` | 同 `applyCoreStockFix` 之 `opt.at` |
| `applyCoreStockFix` 之 `plan`:非一般物件,`items`／`unfixable`／`resolvable` 非陣列或三者皆無 | 回處置 0 件、沒有錯誤,實際什麼都沒做 | `invalid plan: must be a readable object`、`invalid plan.items: must be an array` | 交 `planCoreStockFix` 之整個回傳 |
| `verifyCoreStockChain`、`rollbackCoreStockFix` 之 `rows`:非陣列 | 回「驗 0 列、沒有問題」、「回退 0 列、沒有錯誤」 | `invalid rows: must be an array` | 交帳列之陣列(`applyCoreStockFix` 回傳之 `rows`,或 `readCoreStockLedger` 之回傳) |
| `readCoreStockLedger` 之 `opt`:不認得之鍵、非一般物件 | 該鍵不生效,回全部之列 | `readCoreStockLedger 之 opt 含不認得之鍵：…`、`invalid opt: must be a readable object` | 只給 `since`、`at`、`allowBad` |
| `coreFixOf` 之 `ctx`:非一般物件;`ctx.stds` 非字串陣列 | 處置全部標準 | `invalid ctx: must be a readable object`、`invalid ctx.stds: must be an array` | 給標準 id 之陣列;要全部者不給 |
| `requestRebaseline`、`cancelRebaseline`、`rebaselineDone` 之 `ids`:非陣列,或元素非字串 | 非陣列當成空名單(取消、刪除皆 0 筆);非字串之元素轉成字串寫入 | `invalid ids: must be an array`、`invalid ids[0]: must be a non-empty string` | 給筆記 id 之字串陣列;一則亦包成陣列 |
| `requestRebaseline` 之 `at`:非字串、空字串;`opt` 含不認得之鍵;`opt.by` 無效 | `at` 轉成字串寫入(物件成為 `[object Object]`);`opt` 不生效 | `invalid at: must be a non-empty string`、`requestRebaseline 之 opt 含不認得之鍵：…`、`invalid opt.by: must be a non-empty string` | `at` 給時刻字串;`opt` 只給 `by` |
| `writeRegenIntents` 之 `data`:缺 `cores` 物件 | 刪去整份意圖檔,未完成之重練無從續作 | `invalid data.cores: must be an object` | 要清空者明給 `{ cores: {} }` |
| `saveLedgerJson` 之 `data`:不能以 JSON 表示者(`undefined`、函數、BigInt、循環參照) | `undefined`、函數寫出內容為 `undefined` 之檔,下次讀取即為壞檔;BigInt、循環參照拋 JavaScript 之 `TypeError` | `invalid data: must be a JSON-serializable value`(序列化所拋者放 `cause`) | 要刪檔者給 `null` |
| `createExtractRuntime` 之 `cfg`、`opt` 非一般物件;`opt.vocab` 非一般物件 | 當成未給:語言、詞彙、domain 之覆寫皆不生效 | `invalid cfg: must be a readable object`、`invalid opt.vocab: must be an object` | 給物件,或不給 |
| `createExtractDomain` 之 `opt`、`opt.limits`:非一般物件、不認得之鍵,或上限非正數 | 當成未給,或該鍵不生效;非數值之上限照用 | `createExtractDomain 之 opt.limits 含不認得之鍵：…`、`invalid opt.limits.text: must be a positive number` 等 | 鍵限 `vocab`、`limits`、`prompts`、`locale`;上限之鍵同 `DEFAULT_LIMITS` |
| `stageExtract`、`mwSelectNotes` 之 `opt`:非一般物件 | 當成未給 | `invalid opt: must be a readable object` | 給物件,或不給 |

以下不拋錯(檔案之有無一項除外),而處置與改前不同:

- **`regenCore` 重送同一指令**:該概念之重練已完成而管線尚未消化者,不動任何核心,回 `{ ok: true, alreadyDone: true, coreId, version: null, archived: [], holdsResolved: [] }`,`messages` 寫明待管線下一輪消化,`dryRun` 亦同(修前會改去重練同名之另一個核心)。使用端以 `ok` 判成敗者不必改;以 `archived` 是否有值、或以 `dryRun` 之 `plan` 判斷者,先看 `alreadyDone`。要重練同名之另一個核心,於管線下一輪之後再執行。
- **`rollbackCore` 之對象與拒絕情形**:同概念有未完成之回退者先完成它(修前重新選主核心,可能退掉同名之另一個核心)。此時所給之 `toVersion` 與前次所退回之版本不同者,回 `refused: 'rollback-unfinished'`;使用端先不給 `toVersion` 重跑一次完成前次之回退,再執行原指令。`state-unreadable` 之情形增加:判定或續作所需之同名核心狀態、投影標記、待判、筆記、md 任一讀不到者(修前部分直接拋錯);使用端排除後重跑。以 `refused` 之值分支者補上 `rollback-unfinished`。
- **`verifyCoreStockChain` 多報之問題**:核心記錄查無、md 不存在或沒有版號、記錄或 md 讀不到者列入 `problems`(修前略過,回「沒有問題」);`checked` 之意義不變。使用端以 `problems` 為空判定通過者,遇此類先執行一輪管線以補投影,再回驗。
- **`applyCoreStockFix` 之 `errors` 多三類**:`onRow` 拋錯(處置照常;修前該件中止而帳列留為有效)、寫入失敗而狀態檔又讀不到(「無法確認是否落地，重跑時判定」;修前記為作廢)、待判重驗時狀態檔讀不到(「留待重跑」;修前照登錄使用者待判)。使用端排除原因後以同一計畫重跑;`onRow` 之錯誤只須修正回呼,不必重跑。
- **行程中斷而未落地之帳列**:下次處置同一核心時附作廢列 `{ voided: 'interrupted' }`(修前留為有效,回退時報衝突)。自行解析處置帳者,有 `voided` 之列與 `'write-failed'` 同樣視為未發生。
- **`rollbackCoreStockFix`** 遇內容已是處置前而投影未完成者,先補 md 與核心記錄才記回退列(修前只記列,md 與記錄停在處置後);補不成者列 `errors`,重跑即接續。
- **檔案之有無讀不到時不當成沒有**:封存、留副本、手改偵測、重練與核心 id 配發遇狀態檔、上一版、md、封存目錄被占用或無權限而判不出有無者,改為拋出(修前當成沒有而略過,回報完成);排除後重跑。
- **同一時刻之重審項** 依筆記 id 排序(修前依輸入之次序);取前幾項時之取捨因而固定。
- **已卡在封存之重練自行解開**:意圖檔所載之時戳不能作檔名者,再呼叫一次 `regenCore`(`stamp` 不給或給合格者)即改用新時戳續作,`messages` 記「前次重練之意圖所載時戳不能作檔名，封存改用 …」。不必手動刪改意圖檔。
- **`coreFixOf` 之 `ctx.stds` 為空陣列**:一項都不處置(修前處置全部)。
- **`rollbackCore` 之 `toVersion`** 收數字字串(`'3'`);不合者仍以 `refused: 'to-version-invalid'` 回報,不拋。
- **模型所給之裁決編號為數字字串者生效**(`"i": "0"`;修前視為無效,該項成為未裁決)。同一操作有兩份內容相同而鍵序不同之裁決者,不再當成互相矛盾而作廢。
- **模型以陣列充當一個操作、裁決或欄位物件者**不收;操作清單內者計入剔除數(修前當成沒有內容之操作往下傳)。
- **兩個時刻之先後換成毫秒再比**(修前比字串,時差寫法不同者會排錯):同鍵核心之主從、選篇之新舊次序與最新保留、關聯脈絡與重審項之次序、重審項兩端皆被引用時之呈現端、待審專步之核心次序、爭議之豁免是否仍有效、關聯衝突事件之最後一筆、狀態摘要是否列出終審存疑。時差寫法相同之資料結果不變。不能換算之時刻視為最舊。
- **回退與還原之續作**:登錄時刻無法比較之待判維持未結,並於 `messages`(`rollbackCore`)或 `errors`(`reviveClaims`)寫明件數;`reviveClaims` 之出處支持待判(ES9),登錄或裁示紀錄任一方缺受檢雜湊者同此(修前結案)。使用端見此訊息者,核對後以抓取套件之 `resolveHold` 或 `waiveHold` 處置。
- **投影未完成之標記讀不到(被占用、無權限)時不當成沒有**:`rollbackCore` 續作時回 `refused: 'state-unreadable'`,不改任何東西;`reviveClaims` 續作時拋出,待判不結案;提煉段開工時拋出,該輪提煉不續行;待判清掃不結案,留待下輪並記一則 WARN「提煉維護失敗」。前三者排除後重跑即接續。
- **手改之 md 另存**:同一核心於同一時戳另存兩次以上者加 `-1`、`-2`(修前後一份覆寫前一份);內容與既有副本相同者不另存。
- **狀態檔開頭之 BOM** 略去後照常讀取(修前視為壞檔而以上一版還原)。
- **`edgeSeenSyncOf`** 每換一條邊即寫回快照,不必等 `flush()`;快照寫不進者於回呼拋出,由關聯之處置把該邊列為錯誤。`flush()` 保留,回傳自上次呼叫以來是否寫過。快照檔多一欄 `swaps`(本函數換過之值);沒有此欄之舊檔照常讀取,視為沒換過。快照現值已是新值而 `swaps` 沒有紀錄者,`onEdgeFixed` 回 `undefined`(修前回 `seen`,回退時會改掉不是本函數所換之值)。
- **直接呼叫之內部函數**:`packSupportPages`、`packOrphanPages` 未給上限者用 `SUPPORT_PAGE_CHARS`(修前不分頁);`recheckDue` 之 `minConflict`、`waitDays` 無效者用設定之預設(修前為 1 篇、0 天);`pickStock` 之 `perRun`、`relationContextRows` 之 `max` 收數字字串。

**外來文字壓成單行、參數表與清單項之跳脫、筆記切章同摘要套件(內容鍵換版)、投影補做逐核心隔離、回退與還原之續作**

- **依賴下限**:`w-knowledge-capture` 1.0.107、`w-knowledge-summarize` 1.0.98、`w-knowledge-relate` 1.0.96、`wsemi` 1.9.127(開發用 `w-data-pipeline` 1.0.92、`w-dispatch-ai` 1.0.175、`w-orm-lmdb` 1.0.123)。須 Node.js 24 以上(`wsemi` 之要求)。
- **核心 md、分身轉址頁與提示詞內之外來文字壓成單行**:概念名、本質、主張、條件、利弊、期間、銳評、分面、爭議之問題與立場、待解問題、沿革、筆記標題、關聯之類型與理由、證據性質與等級、發布時間、審計意見、覆核說明等放進標題、清單項、段落或 frontmatter(`title`、`related_concepts`)之值,其換行、Tab、全形空格、不換行空格與連續空白一律成為一個半形空格,頭尾空白去除,不截斷(修前原樣放入,值內之換行會使其後文字成為另一章或另一項)。值內沒有上述空白者輸出不變。分面只差空白者(如 `機制` 換行 `來源` 與 `機制 來源`)合為一節,主張各出現一次。
- **核心 md 之參數表**:值內之 `|` 改寫為 `\|`(修前為全形 `／`),標籤起首之 `<` 改寫為 `&lt;`。「值／區間」欄同上條壓成單行;「參數」「條件」「期間」三欄之頭尾空白(半形空格、Tab)由表格去除,含換行之空白段換成一個半形空格,中間之 Tab、全形空格與連續空白保留。自行解析此表者須還原 `\|` 與 `&lt;`。
- **核心 md 之本質與相關概念以 md 區塊語法起首者加反斜線**(這兩處之值位於段落或清單項之起首;其餘清單項之值前有編號或標籤):值以 `# `、`- `、`> `、`1. `、三個反引號、`---`、`|`、HTML 標籤等起首而會被讀成標題、巢狀清單、引文、程式碼區塊、分隔線者,起首處加一個 `\`(如 `\# 甲`、`1\. 甲`),閱讀器所見之文字不變;不構成區塊語法者(如 `-5°C`、`#標籤`、`1.5 倍`)不加。只改 md 之渲染,狀態檔、記錄與提示詞為原文。自行解析 md 者須還原。
- **受影響之核心 md 於升版後首次維護重寫一次**:不呼叫 AI、不升版(`version` 不變),不誤報手改;次輪不再改寫。
- **截字不切斷 emoji 等由兩個碼元組成之字元**:截斷後寫入資料庫或狀態檔者(核心記錄之本質、檢核紀錄之理由、存疑與撤回之說明等),切點落在字元中間時少取一個碼元(修前留下半個字元,資料庫拒收:該核心寫不進,其後每輪於投影補做時整段中止)。模型回覆、讀入之狀態檔、寫入 `holds`／`checks`／`cores` 之值本已帶半個字元者,一律補為替代字元(U+FFFD);既有狀態檔於升版後首輪補好。
- **筆記切章改與摘要套件同一讀法**:程式碼區塊內之 `#` 列不算標題,標題可縮排 1～3 格、`##` 後可接 Tab 或多個空白、可有結尾之 `##`。內容鍵之版本(`CONTENT_KEY_VERSION`)與推定內容之快取格式隨之換版,已記之基準以現值重設:
  - 下表「正文雜湊」為「變」之筆記,引用它之核心重審一次(呼叫 AI;本輪沒有一般批之核心,每輪至多 `extract.recheck.perRun`〔預設 1〕個,其餘於後續各輪);為「同」者不重審。單輪「變」之被引用筆記逾 `extract.recheck.guard`(預設 20)篇者全部不重審,每輪一列 WARN「提煉內容變更守門」,不會自行解除。解除方式二擇一:調高 `extract.recheck.guard`,次輪起重審;或以 `requestRebaseline` 指示以現值為基準,不重審。
  - 已開啟出處支持存量覆核(ES9)、失撐主張(ES8)或爭議覆核(ES14)者(三者預設關),引用「內容鍵」為「變」之筆記之主張與爭議(ES8 為候選筆記)重新覆核一次。
  - 不在下表之寫法三欄皆同:一般之筆記、含關聯與衝突章者、CRLF 換行、中間有空章而其後有空行、內容章內有一級標題、標題列尾端有半形空格、圍欄未關閉而其後無其他圍欄,以及有已知章名之筆記而關聯章之標題縮排、Tab 或結尾 `##`。

| 筆記之寫法(「縮排」為 1～3 格;「Tab」「多空白」為 `##` 後所接者) | 內容鍵 | 正文雜湊 | 模型所見文字 |
|---|---|---|---|
| 內容章無內文,且為末章或緊接下一個標題而無空行 | 變 | 同 | 少章名與標題列 |
| 內容章之程式碼區塊內有 `## 範例` 之類列 | 變 | 同 | 補回該列以後之文字 |
| 內容章之標題縮排、Tab、多空白、結尾 `##`、文字前或尾端有全形空格 | 變 | 同 | 成為獨立之章(修前縮排、Tab 者併入前章,其餘未送出) |
| 內容章內有以縮排、Tab 寫成之品質章或未知章名,或只有 `##` 之空標題 | 變 | 同 | 該標題以下不再送出 |
| 內容章之圍欄未關閉,而其後之內容章另有圍欄 | 變 | 同 | 其間之章併入前章(受前章之字數上限) |
| 內容章之圍欄未關閉,而其後之來源、關聯或衝突章另有圍欄 | 變 | 變 | 其間各章(含來源、關聯章)併入該內容章(受其字數上限) |
| 內容章之程式碼區塊內有 `## 來源`、`## 關聯`、`## ⚠ 衝突與反例` 之類列 | 變 | 變 | 補回該列以後之文字 |
| 來源章或關聯章之圍欄未關閉,而衝突章另有圍欄 | 同 | 同 | 衝突章由送出改為不送出 |
| 來源章之標題多空白、結尾 `##`、尾端 Tab、文字前或尾端有全形空格;其後有一級標題段;章內有空標題或以縮排、Tab 寫成之未知章名,或程式碼區塊內有 `## ` 列 | 同 | 變 | 同 |
| 來源章之標題縮排、Tab | 變 | 變 | 不再夾帶來源章 |
| 關聯章之標題多空白、尾端 Tab、文字前或尾端有全形空格;其後有一級標題段;章內有空標題或以縮排、Tab 寫成之未知章名,或程式碼區塊內有 `## ` 列(`## ⚠ 衝突與反例` 除外) | 同 | 變 | 同 |
| 關聯章之程式碼區塊內有 `## ⚠ 衝突與反例` 列 | 同 | 同 | 由送出區塊內之例改為送出真正之衝突章 |
| 衝突章之標題縮排、Tab、結尾 `##` | 同 | 同 | 由不送出改為送出 |
| 衝突章之標題多空白、文字前或尾端有全形空格 | 同 | 變 | 由不送出改為送出 |
| 衝突章之標題尾端 Tab | 同 | 變 | 同 |
| 衝突章為末章且無內文 | 同 | 同 | 少章名與標題列 |
| 衝突章之後有一級標題段;章內有空標題或以縮排、Tab 寫成之未知章名 | 同 | 變 | 不再夾帶該段 |
| 衝突章之程式碼區塊內有 `## 範例` 之類列(為 `## 關聯` 者正文雜湊同) | 同 | 變 | 補回該列以後之文字 |
| 無來源章,關聯章後有一級標題段 | 變 | 變 | 該段併入前一內容章送出 |
| 無來源章,緊接內容章之關聯章或衝突章標題縮排、Tab | 變 | 變 | 關聯章不再夾帶;衝突章成為獨立之章 |
| 無已知章名之自訂版型(送出全文者),關聯章之標題縮排、Tab、結尾 `##`(多空白者正文雜湊亦變) | 變 | 同 | 不再夾帶關聯章 |
| 同上版型,關聯章後有一級標題段,或章內有空標題 | 變 | 變 | 該段改為送出 |
| 同上版型,關聯章之程式碼區塊內有 `## ` 列 | 變 | 變 | 該列以後之文字不再送出 |
| 同上版型,有標準寫法之衝突章(標題尾端 Tab 者正文雜湊亦變) | 變 | 同 | 由只送出衝突章改為送出正文(不含關聯章)與衝突章 |
| 同上版型,衝突章之標題縮排、Tab | 同 | 同 | 仍送出正文;衝突章改以「【章名】」附於文末 |
| 同上版型,衝突章之標題結尾 `##`(多空白、文字前或尾端有全形空格者正文雜湊亦變) | 變 | 同 | 同上 |

- **決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效即拋**(`invalid opt.<鍵>: must be <種類>`,先於任何讀寫;修前退回預設,可能處理全部或真的執行)。未給(`undefined`、`null`)仍取預設;整數收數字字串。
  - `auditExtractStandards`:`only`、`material`、`materialOf`、`onNote`、`maxIds`、`disputeCheck`(內層 `minVersions`、`waitDays`)、`nowMs`;`planCoreStockFix`:`stds`、`ids`、`limit`、`material`;`applyCoreStockFix`:`material`、`ledgerFile`;`rollbackCoreStockFix`:`acceptCurrent`、`ledgerFile`;`regenCore`、`rollbackCore`:`lockFile`、`staleMs`、`stamp`、`dryRun`;`reviveClaims`:`ids`、`lockFile`、`staleMs`。
  - `stageExtract`:`minNotes`、`notesPerTarget`、`parallel`、`minRemainingMs`、`categoryFallback`、`shouldStop`、`deadline`;`mwSelectNotes`:`notesPerTarget`。建立時即驗,不待執行。
  - **空陣列＝一項都不選**(`only`、`stds`、`ids`;修前視為未給而處理全部);要全部者不給該鍵。
  - **不認得之鍵即拋**(前七個函數;修前靜默忽略,如 `dryrun: true` 會真的執行)。
- **核心狀態檔先寫正本、後寫上一版(`.prev`)**:正本寫入失敗者兩份皆不變(修前 `.prev` 已被現版取代而失去唯一之舊版);正本已寫而 `.prev` 寫不進者視為已完成,記一列 WARN「提煉維護失敗[…]」(`rollbackCore` 另列於 `messages`),`.prev` 維持更早之一份。`rollbackCore` 之狀態一次寫成:`rev` 只加一,其後之維護不再重寫(修前再寫一次,使 `.prev` 成為回退後之版本)。
- **打掉重練中斷後先續作**:同一核心或同鍵之概念有未完成之重練意圖者,`regenCore` 續作該意圖所載之核心(意圖檔多記 `file`;修前重新選題,可能打掉另一個同名之核心);其間管線不修復、不提煉該核心。預演(`dryRun`)不改名已毀損之意圖檔。
- **還原撤回之續作只結該次裁示時已在之待判**:其後才登錄者維持未結,`errors` 列出件數(修前一併結案)。`by`、`ruling` 內之換行壓成空白。
- **狀態檔於載入時逐欄驗形**:渲染與各流程所讀之欄位型別錯者(如文字欄為物件)以壞檔處置(隔離並以上一版還原),訊息指明欄位;修前照收而於渲染時拋錯,或印成 `[object Object]`。文字欄收字串與數字,缺鍵與 `null` 視為空。較舊版本寫入之待審操作,其 `reason` 為物件或陣列者(模型未照格式回覆)亦屬此類。
- **投影未完成之標記不因暫時讀不到狀態檔而刪除**,補做須先併妥分身;md 一律寫回核心記錄所載之 `file`(修前補做時改寫至預設檔名)。
- **筆記之 `caveats` 含空項、或樣本期與各項之頭尾有空白者**,節錄與內容鍵改取同一份整理後之值:這類筆記之內容鍵改變,引用它之核心重審一次;其他筆記不變。
- **中斷之補做逐核心隔離**:投影補做時一個核心寫不進(資料庫或檔案錯誤)只略過該核心,其餘照常補做,並續行維護與提煉;該核心之標記保留、下輪再補,該輪計入 `maintainFailed` 一次並記一列 WARN「提煉維護失敗[…]」(修前整段中止);該核心同輪之其餘維護一併略過。
- **回退與還原撤回中斷後可續作**:`rollbackCore`、`reviveClaims` 於寫入狀態之前先讀完全部材料(讀不到即拋出,什麼都沒改);狀態寫入之後才中斷者,以同一指令重跑即補完投影與待判之結案(修前 `rollbackCore` 之重跑回 `to-version-not-lower`,核心記錄、md 與待判停在中斷處)。
- **狀態檔之清單欄位連同其元素驗形**:主張、爭議、參數等清單內有非物件之元素(如 `null`),或出處、條件等文字清單內有非字串者,以壞檔處置(隔離並以上一版還原,無上一版者該核心略過;訊息指明欄位,如 `claims[0] 應為物件`)。修前照收,於渲染時拋錯而中止整輪。
- **日誌每則恰一列**:訊息內之換行與連續空白壓成一個半形空格(概念名、錯誤訊息含換行者修前使一則成為數列);訊息以外之引數與字樣不變。
- **模型回覆內以底線起首之鍵一律忽略**(為程式專用;修前隨操作帶入,可使 md 出現未經判定之存疑註記);存疑之理由不在列舉者不寫入狀態。
- **`regenCore`、`rollbackCore` 之 `messages` 與 `reviveClaims` 之 `errors` 可多一項「釋放執行鎖失敗」**:給了 `lockFile` 而鎖檔刪不掉者(修前不回報),`ok` 不變;執行中拋錯而釋放亦失敗者,改拋一個新錯誤(訊息為原錯誤之訊息加同一說明,`cause` 為原錯誤,`code` 同原錯誤;原錯誤物件不改寫)。`reviveClaims` 之該項 `id` 為空字串。
- **`EXTRACT_LOG_MUST_SEE` 增五項**(隨抓取套件之 `CORE_LOG_MUST_SEE`):無法讀取鎖檔、無法建立鎖檔、無法刪除殘留之鎖檔、釋放執行鎖失敗、仍有逾時而未落定之階段。
- **章節取法之已知限制**:未關閉之圍欄其後另有同類圍欄時,兩者配成一對,其間之標題列視為程式碼內文而不成章(見上表);筆記之圍欄須成對書寫。

**依產出鏈取版本之條件、模型回覆之項編號、參數表之換行**

- **`coreVersionsByProvenance` 之條件給了而無效即拋**(先於讀集合):不認得之鍵(修前誤拼之條件靜默忽略,放寬成全部有產出鏈之版本);第二參數非一般物件,如 `Object.create(共用條件)` 或類別實例(修前承自原型之條件誤拼時不檢);`stamp`／`stage`／`provider` 非非空字串或 `null`、`seat` 非有限數字、非空字串或 `null`(修前多回空陣列;陣列之 `seat` 經轉字串比對而可能相符);`since` 晚於 `until`(修前回空陣列)。`undefined` 仍為未給,`null` 仍為「該欄為 `null` 者」(`since`／`until` 為不限)。
- **修訂席回覆之項編號**(`supportFixesOf`):只收整數與整數字串;布林、陣列、十六進位字串等不採(修前經 `Number` 轉成該編號,與正確之修訂併成「同編號多份」而兩者皆不採)。評分之回覆欄與無裁決原因(`runExtractBench`)同正式之收受:出處修訂同上,各覆核票只收整數(修前以字串編號作答者,無裁決原因誤寫成「同編號之裁決互相矛盾」);類別、通過與否不變。
- **核心 md 之參數表**:儲存格內之換行改為空白,一筆參數恰為一列(修前表格於換行處中斷)。只影響此類核心下次渲染之 md。

**入口不再有 default 匯出;以原始碼路徑取用者改 `import * as`**

- `w-knowledge-extract/src/WKnowledgeExtract.mjs` 只有具名匯出。以原始碼路徑取用整組者改 `import * as W from '…'`;具名匯入之寫法不變。以套件名 `import W from 'w-knowledge-extract'`(UMD)取得整組之寫法不變,惟該物件不再含 `default` 鍵。

**配合上游 `w-knowledge-capture` 1.0.72(時刻參數須帶時差)、`w-knowledge-summarize` 1.0.65、`w-knowledge-relate` 1.0.64、`wsemi` 1.9.99**

- **接受時刻字串之參數須帶時差**(`YYYY-MM-DDTHH:mm:ss[.sss]` 加 `Z` 或 `±hh:mm`;第 13 節之表),省略偏移或只給日期者改為拋(修前依主機時區解讀、寬鬆收下或靜默忽略):`applyCoreStockFix` 之 `opt.at` 與 `deps.clock.iso8()`(於任何讀寫之前拋,不改寫任何資料);`readCoreStockLedger` 之 `since`(修前非字串視為未給而回全部列);`coreVersionsByProvenance` 之 `since`／`until`(修前 `Date.parse` 之任何寫法皆收;毫秒數與 `Date` 照收);`extractHoldDeadlineOf` 之 `nowIso`;`cfg.clock` 之 `iso8()`(建構期拋)。
- **`coreVersionsByProvenance`**:已存之 `produced.at` 不帶時差者(手改之舊值),給 `since`／`until` 時不符(修前依主機時區解讀)。
- **`rollbackCore`**:時鐘值非帶時差之時刻字串或不合產出鏈之寫入時刻格式者,改於任何寫入前拋(修前:不合格式者已封存複本後才拋,留下封存檔;`null`／`undefined` 者已回退狀態後於寫投影時拋)。
- **依賴下限**:`w-knowledge-capture` 1.0.72、`w-knowledge-summarize` 1.0.65、`w-knowledge-relate` 1.0.64、`wsemi` 1.9.99(開發用 `w-dispatch-ai` 1.0.138)。上游之其他改變(`wsemi` 之時刻函數不收數字字串等;摘要、關聯套件維運件之時刻參數)本套件之原始碼不取用其受影響之入口,行為不變;使用端直接呼叫該等維運件者見各該套件之 README。

**配合上游 `w-dispatch-ai` 1.0.86、`w-knowledge-capture` 1.0.18、`w-knowledge-summarize` 1.0.15、`w-knowledge-relate` 1.0.14(冷卻、健康、預算之修正)**

- **`ai` 設定段新增兩鍵**:`cooldownGrowth`(冷卻加長倍率,≥ 1 之有限數,預設 1)、`cooldownMaxMs`(冷卻視窗上限,正整數毫秒,預設 86400000)。預設值下有效冷卻視窗恆為 `cooldownMs`(不加長;`cooldownMs` 自行設得大於 24 小時者另受 `cooldownMaxMs` 封頂),行為不變;打錯型別(如 `cooldownGrowth: 0.5`)於解析設定時即拋。解析後之 `settings.ai` 與 `EXTRACT_AI_DEFAULT` 因而多此兩鍵(緊接 `cooldownMs`,鍵序同抓取套件之預設)。
- **評分(`--role`、`runExtractBench`)之停測判準收嚴**:只有冷卻原因為 `rate-limit`、`detect`(或錯誤訊息含限流字樣)才立即停測該模型;`streak`、`budget`、`quota` 之冷卻改記為執行錯誤、計入連續失敗,達停測門檻才停(詳見第 15 節〈停測〉)。評分結果之失敗類別欄因而可能由「額度用盡或限流」變為「執行錯誤」。
- **經 `cfg.aiOptions.persistStore` 注入持久層者**:健康降序(`ai.healthStreak`)之連續失敗數改由調度層的遞補層持久計數,跨行程累計(成交歸零、達門檻以 `streak` 冷卻);`ai.cooldownMs` 為 0 時不計連敗、健康降序無效果。本套件預設不注入持久層,連敗仍只在行程內累計。
- **其餘不變**:截止判斷(`errorType:'budget'` 與整輪剩餘)、斷網不計、席位形狀與預設席位、提示詞與指紋皆未改。

---

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-knowledge-extract/global.html).
