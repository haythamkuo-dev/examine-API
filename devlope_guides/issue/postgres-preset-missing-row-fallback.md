# PostgreSQL preset missing-row fallback

## Status

Resolved。PostgreSQL adapter 現在會對缺少的 feature／channel row fail closed，不會在 request-time 載入 seed，也不會由 runtime save 建立缺少的 row。`bun run test:api`、`tsc --noEmit`、`bun run build:api` 已通過；使用者回報 `bun run test:db` 也已通過。Phase 5 cutover preflight 是後續 runtime 啟用 gate，不屬於本 issue 的 adapter 修正範圍。

## Issue 來源與歸屬

- 來源：`db73fa9af8a2d3b1e0fa935d475be0140888a47c` → `7ef02d382f13975ca3e9567fd00abb859d723ff3` 的 PostgreSQL preset adapter 實作。
- 歸屬：本分支新增的 storage flow。
- 主要位置：[readProjection](../../src/core/postgresPresetStorage.ts:215)、[writePresetSet](../../src/core/postgresPresetStorage.ts:298)、[createPostgresPresetStorage](../../src/core/postgresPresetStorage.ts:717)。
- 追蹤 Gate：Gate 4；涉及未來 cutover 時也屬 Gate 6 的資料一致性風險。

## 問題描述

修正前，`readProjection` 以空 projection 表示缺少 PostgreSQL feature row 或 channel row；`createPostgresPresetStorage` 再把 projection 與 seed business values 合併，可能 hydrate 出成功 snapshot。現在 adapter 對缺少的 feature／channel row 回傳 typed not-found error，hydration callback 只接收 persistent projection；缺少必要值時必須回傳 typed invalid error。

Runtime save 原先會在 null concurrency timestamp 時 INSERT。現在 repository save 要求 feature 與 channel 都有既存 timestamp，只有 importer 能建立初始 rows。Regression cases 見 [database.integration.test.ts](../../src/core/database.integration.test.ts:193)、[database.integration.test.ts](../../src/core/database.integration.test.ts:294) 與 [database.integration.test.ts](../../src/core/database.integration.test.ts:961)。

## 影響與發生條件

當 PostgreSQL 已啟用但尚未完成 import、只匯入部分 channel、資料庫被清空，或 feature／channel row 遺失時，defaults／preview／create 可能仍使用 code／JSON seed 成功回應。後續 save 也可能把 seed business values 寫回持久化 projection，掩蓋 migration、parity 或 readiness failure。

目前不影響 production runtime，原因如下：

- codebase graph 顯示 `createPostgresPresetStorage` 的唯一 caller 是 `src/core/database.integration.test.ts`。
- 正式 server composition root 目前只建立 JSON adapters，見 [server/index.ts](../../src/server/index.ts:52)。
- 設計文件將 PostgreSQL runtime cutover 列為後續 Phase 5，並非本分支目前的 production scope。

## 後續 Phase 5 cutover gate

目前正式 runtime 仍使用 JSON adapter，且尚無 production caller 使用 PostgreSQL adapter。這是本 issue 結案後仍需完成的 runtime cutover 工作；Phase 5 必須加入 readiness／preflight，並在啟用 PostgreSQL driver 前確認 migration、import、parity、connectivity 與 readiness gate 通過。這些 cutover 條件不影響本 issue 的 adapter 修正結案。

## 現有防護與後續風險

### 既有防護

- 正式 server handler 只注入 JSON storage。
- PostgreSQL adapter 目前只由 integration tests 使用。
- PostgreSQL runtime cutover 需經 migration、import、parity、connectivity 與 readiness gate。

### 殘餘風險

本修正保護目前的 PostgreSQL preset adapter。Phase 5 接入 production 時，仍須確認 composition root 使用此 fail-closed adapter，並以 readiness／preflight gate 阻止未完成匯入或存在缺列的資料庫啟用，避免新 runtime wiring 繞過本修正。

## 本 issue 修正結果與驗證狀態

- repository／adapter 對有效 projection、feature row 缺失、channel row 缺失與 partial projection 有明確處理。
- request-time load 對 missing／partial data 回傳 typed storage error，不以 seed business values fallback；runtime save 不會隱式初始化持久化資料。
- 已新增 missing／partial projection 與 save 不建立缺少 rows 的 regression cases；`bun run test:api`、`tsc --noEmit`、`bun run build:api` 通過。
- PostgreSQL integration cases 已由使用者回報 `bun run test:db` 通過。Phase 5 readiness／preflight 另屬 runtime cutover gate。

## Risk → Test → Test layer

| Risk | Test | Test layer |
| --- | --- | --- |
| PostgreSQL feature row 缺失被當成成功 preset | 清空 `preset_sets` 後 load，驗證 typed not-found／invalid error 且不回 seed values | PostgreSQL integration |
| 單一 channel row 缺失被 seed 補齊 | 只建立部分 channel rows，驗證 request-time load fail closed | PostgreSQL integration |
| save 將 seed business values 寫回空資料庫 | 在空／partial projection 上執行 save，驗證未發生隱式 bootstrap 或寫回 | PostgreSQL integration |
| cutover 在資料未 ready 時啟用 adapter | readiness/preflight gate 阻擋 driver 啟用 | migration／cutover gate |

## 相關設計

- [Backend data-flow decoupling design](../todos/2026-11-13-backend-data-flow-decoupling.md:175)
- [Preset database migration design](../todos/2026-10-22-preset-database-migration.md:296)
