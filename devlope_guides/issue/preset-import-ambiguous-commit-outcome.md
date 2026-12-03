# Preset import ambiguous commit outcome

## Status

延後處理。優先級：中高。完成資料庫結果查證與安全重試流程前，不得只依 `rolled-back` 狀態重跑匯入。

## Issue 來源與歸屬

- 來源：preset import transaction outcome review。
- 歸屬：`scripts/preset-import.ts` 的匯入失敗狀態記錄，以及 `src/core/postgresPresetStorage.ts` 的交易邊界。
- 主要位置：[preset-import.ts](../../scripts/preset-import.ts:494)、[preset-import.ts](../../scripts/preset-import.ts:537)、[postgresPresetStorage.ts](../../src/core/postgresPresetStorage.ts:556)。

## 問題描述

匯入資料寫入交易後，程式會在 `beforeCommit` 中把 `target-after.json` 寫到磁碟，並將 manifest 記為 `pending-commit`。交易 callback 返回後，Bun 才執行並等待 `COMMIT`。

如果資料庫已提交交易，但連線在 `COMMIT` 回覆送達前中斷，`sql.begin` 會 reject。此時客戶端無法從 reject 判定資料庫是否已提交。Bun 文件明確指出這種結果未知，必須查證資料庫後再重跑：[Bun SQL transaction docs](https://bun.com/docs/runtime/sql)。

目前 catch 區塊只檢查 manifest 是否已標成 `committed`。若交易曾開始且 manifest 尚未是 `committed`，就會把狀態寫成 `rolled-back`。因此，COMMIT 回覆遺失時，manifest 和 `failure.json` 可能記為 `rolled-back`，即使資料庫實際已提交。

## 觸發條件

1. 匯入已進入交易，`beforeWrite` 將 `transactionStarted` 設為 `true`：[preset-import.ts](../../scripts/preset-import.ts:483)。
2. 交易內完成資料寫入、after snapshot 與 parity 計算；`beforeCommit` 將 target 快照寫到磁碟並將 manifest 設為 `pending-commit`：[preset-import.ts](../../scripts/preset-import.ts:494)、[postgresPresetStorage.ts](../../src/core/postgresPresetStorage.ts:572)。
3. 交易 callback 返回，Bun 送出 `COMMIT`；資料庫提交成功，但回覆在網路中遺失或連線中斷。
4. `await reconcilePostgresPresetImport(...)` reject，程式尚未執行成功路徑中的 `committed` 更新：[preset-import.ts](../../scripts/preset-import.ts:507)、[preset-import.ts](../../scripts/preset-import.ts:509)。
5. catch 區塊依 `transactionStarted` 將 manifest 標成 `rolled-back`：[preset-import.ts](../../scripts/preset-import.ts:537)。

## 影響

- 匯入紀錄可能錯誤地表示資料庫已回滾，操作人員因此無法只靠 manifest 判斷實際結果。
- 若依 `rolled-back` 直接重跑，可能在第一次匯入其實已提交後再次執行 reconciliation，造成結果判讀錯誤；實際寫入影響取決於當時的 source 與 reconciliation plan。
- `target-after.json` 是在交易仍開啟時讀取並寫出的交易內快照；它描述預期的交易後狀態，但單獨不能證明 COMMIT 已成功。

## 延後原因

這項修正不只是把 `rolled-back` 換成 `unknown`。可靠處理需要在交易結果不明時，使用新的連線讀取實際 target，並定義如何依 target 現況與預期資料決定「已提交」、「未提交」或「仍無法判定」，再允許重跑。只改 manifest 標籤會改善紀錄準確度，但不會提供安全的恢復依據。

因此先記錄風險與人工處理條件，將自動判定／重試留待完整 read-back reconciliation 流程一起修正。這是暫緩處理，不代表目前的 `rolled-back` 標籤可當作資料庫回滾證明。

## 接受的殘餘風險與延後期間處理

暫時接受匯入遇到 COMMIT 回覆遺失時，manifest 仍可能錯記為 `rolled-back`。延後期間，任何操作流程都不得只依此狀態自動或手動重跑，並需遵守以下條件：

- 不得只因 manifest 或 `failure.json` 顯示 `rolled-back` 就重跑。
- 以新的資料庫連線讀取實際 target，將資料與來源預期 projection、row checksum 及 parity 比對後，再決定是否重跑。
- `target-after.json` 只能作為交易內的預期快照；查證必須包含重新讀取的資料庫狀態。
- 若查證無法得出明確結果，停止重跑並保留紀錄，直到操作人員能判定結果。

殘餘風險是目前沒有程式化流程自動完成以上查證；人工查證可能延遲匯入恢復，也可能因忽略上述條件而重複執行匯入。

## 後續修正方向

1. 增加 `unknown` 交易結果狀態。只有在能確認回滾成功時才記為 `rolled-back`；若 COMMIT 結果無法確認，記為 `unknown`。
2. 在失敗處理中保留失敗階段與可查證資訊，避免以「交易曾開始」推斷「交易已回滾」。
3. 建立使用新連線重新讀取 target 的 recovery／preflight 流程，將實際 rows 與來源預期 checksum、row count 和 parity 比對；結果不明時阻止重跑。
4. 確認 `target-after.json` 的用途與命名清楚標示其為 commit 前的交易內快照，不把它當成提交證據。
5. 新增涵蓋 COMMIT 回覆遺失的 PostgreSQL integration test，驗證資料庫可能已提交時，manifest 不會宣稱確定回滾，且匯入在完成查證前不能重跑。此 gate 由使用者或 CI 以 `bun run test:db` 執行。

## Risk → Test → Test layer

| Risk | Test | Test layer |
| --- | --- | --- |
| COMMIT 已成功但回覆遺失，manifest 被誤記為已回滾 | 模擬 COMMIT 後連線中斷，確認結果標記為 `unknown`，並以新連線查證資料庫實際狀態 | PostgreSQL integration |
| 操作人員依不確定狀態直接重跑 | 驗證 unresolved／`unknown` 結果會阻止再次匯入，直到 recovery check 完成 | Import workflow／PostgreSQL integration |
| 交易內快照被誤當成提交證據 | 驗證 recovery 使用重新讀取的 target rows，而非只採用 `target-after.json` | Import workflow／PostgreSQL integration |
