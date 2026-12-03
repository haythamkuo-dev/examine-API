# Phase 4 Code Review

## Review 基準

- 模式：Gate Review；深度：Deep。
- Base：`origin/master` (`bf9ae20e250b56d4ec85c185a2c51658560a205c`)。
- Head：`50cd710355cf92db843fe1753a87e8846c96a58e`，另納入目前工作樹的 `scripts/preset-import.ts` 修正與 issue 追蹤文件。
- 範圍：只審 Phase 4。依開發者指示，不審 `d92d9b4` 的 Loki／channel-search 設計文件及 Affirm channel-search 測試。
- Phase 4 manifest：`/Users/haytahm/Desktop/examine_api-preset-import-artifacts/2026-12-02T09-08-09.544Z-73d5d16b-3665-4d0f-8594-f977c1543b76/manifest.json`；`codeRevision` 對應目前 HEAD，99 ready、0 deferred、0 invalid，target 99 rows，重跑 99 no-op，parity complete 且無 mismatch。JCB-USD、JCB-JPY 均為 `ready`；target 為本機 PostgreSQL；未發現 merchant reference keys。

## Gate 1：目標與完整性

- 目標：以現行 JSON loaders 的 persistent projection，可重複匯入單一 PostgreSQL target，產出可稽核的 snapshot、manifest、readiness 與 parity；依 target cutover state 區分 reconciliation 和 additive import，且不持久化 merchant references。
- 結果：`PASS`。CLI、projection、audit、transaction、manifest 與 parity 交付均存在；最新 manifest 證明目前 HEAD 的 99 rows 全數 no-op 且 parity 通過。JCB readiness 符合已確認狀態。

## Gate 2：原有邏輯變更

- 新增 `db:preset-import` CLI，以 Deposit、Payout、Subscription 現行 loader 建立 persistent projection，再執行 audit、row planning、transactional import 與 manifest 輸出。
- pre-cutover 不一致 rows 會更新；runtime target 只新增缺少 rows，既有不一致 rows 記為 conflict；相同 projection 為 no-op。
- `DEPOSIT_CHANNEL_MANIFEST` 的 JCB readiness 改為 `ready`；不改變現行 JSON runtime storage driver。
- 結果：`PASS`；開發者已確認變動範圍。

## Gate 3：原有 Runtime 潛在錯誤風險

- `PASS`：PostgreSQL storage 尚未接入既有 server runtime；匯入僅由獨立 CLI 呼叫。現有 API route、JSON storage 與 runtime 行為未因 Phase 4 importer 改變。

## Gate 4：新增錯誤風險

- `PASS`。
- target identity 未包含 Supabase shared-pooler username 中的 project ref — 不採納：目前受支援匯入操作使用本機 PostgreSQL；本次 manifest target 為 `127.0.0.1`。若匯入流程改用 Supabase shared pooler，需重新評估 target identity。
- COMMIT 回覆遺失時可能將結果記為 `rolled-back` — 延後處理：目前沒有自動重試，操作人員會先以新連線檢查 target 再決定是否重跑。殘餘風險是 manifest 可能不能單獨證明提交結果；追蹤文件為 [preset-import-ambiguous-commit-outcome.md](../issue/preset-import-ambiguous-commit-outcome.md)。
- source tree symlink 可能讓 snapshot 保留外部連結 — 不採納：目前受支援操作只使用 `data/`，靜態檢查未發現 `data/` symlink。若改用其他來源目錄或在 `data/` 加入 symlink，需重新評估。

## Gate 5：架構、封裝與依賴

- `PASS`：CLI 負責流程協調；純 checksum、projection planning 與 parity 位於 `src/core/presetImport.ts`；SQL snapshot／寫入位於 PostgreSQL adapter。未將 importer 業務邏輯放入 HTTP route，也未把 PostgreSQL adapter 接入 Phase 4 的 runtime。

## Gate 6：重要資料持久化靜態安全性

- `PASS`：row identity 與 shape 在交易前驗證；transaction 取得兩張 preset tables 的寫入鎖，保存 before/after snapshot，並以參數化 SQL 原子寫入。pre-cutover parity 不完整會 rollback；runtime 不更新或刪除不一致既有 rows。no-op 不寫入，DB trigger 管理 `updated_at`，寫入邊界再次移除 transient merchant reference keys。

## Gate 7：本機單元測試

- `bun run test:api`：193 pass、0 fail，22 files。
- `tsc --noEmit`：PASS。
- `git diff --check`：PASS。
- `bun run test:db`：未由 AI 執行；新增的 PostgreSQL integration tests 尚待使用者或 CI 執行此 gate。

## Review 結論

- Gate 1 至 Gate 7 均為 `PASS`；沒有未處理的 blocking finding。COMMIT 結果不明問題已接受延後處理並有追蹤文件。
- 結論適用於本次審查的工作樹狀態（HEAD 加上未提交的 `scripts/preset-import.ts` 修正）。HEAD commit 本身尚未包含該工作樹修正。
- `bun run test:db` 尚未驗證；依 `AGENTS.md` 由使用者或 CI 執行。
