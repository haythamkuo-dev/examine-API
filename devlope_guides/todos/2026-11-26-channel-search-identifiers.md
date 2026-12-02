# Channel 搜尋辨識符與後續篩選設計

- 日期：2026-11-26
- 最近更新：2026-12-02
- 設計等級：完整開發設計書（已核准）
- 狀態：第一階段設計與 operation-scoped mapping 已核准；第一階段實作驗收通過。
- 開發狀態：三個操作的 metadata registry、頁面 wiring、搜尋與單選 quick filters 已實作；Web 測試、型別檢查與 Web build 均通過。

## 1. 設計等級與判定理由

本設計會擴充共用的 channel picker，供 Deposit、Payout、Subscription 三個操作頁使用；搜尋結果的使用者可見行為會改變，且上游與產品的辨識資料需要明確來源。自訂資料放在前端設定、既有 channel JSON，或可編輯的資料庫設定，會造成不同的跨層影響，因此採完整開發設計書，先固定範圍與待決策事項。

第一階段使用由專案維護的前端 TypeScript metadata，不新增搜尋 API、metadata 資料庫或 preset 欄位。

## 2. 背景與現況證據

### 已確認的需求

| 來源 | 已確認內容 |
| --- | --- |
| 使用者討論 | 在 channel 選擇器增加 filter，先建立自訂辨識符，再規劃進階篩選 |
| 使用者討論 | 產品有對應的上游 |
| 使用者討論 | Futurepay 是上游；目前 Loki 遊戲產品掛在 Futurepay 下，但 Loki 是遊戲取向的產品線，不限定由 Futurepay 提供；Loki 產品名稱帶 Loki |
| 使用者討論 | 「一般」只指 Futurepay 下除了 Loki 之外的產品，不是其他上游的通用分類 |
| 使用者討論 | Loki 下提到 Google Pay，表示該產品是遊戲取向且可用 Google Pay 支付 |
| 使用者討論 | Intercard、Apple Pay、Google Pay 是產品名稱 |
| 使用者提供的參考圖 | Futurepay 下目前有 Loki（Apple Pay／Google Pay／Intercard）及一般產品（Intercard／TNG／Boost／FPX）；此圖說明相對關係，不代表其他上游不能提供遊戲產品，也不是完整逐 channel 映射 |
| 使用者要求 | 不可自行推測產品分類或上游對應；需要使用者定案的產品必須列出 |

### 程式現況

- 共用選擇器位於 [requestBuilder.tsx](../../web/pages/requestBuilder.tsx#L144)。
- 目前搜尋字串是 channel ID 與 channel label；正規化會轉小寫、將連字號和底線轉成空格，再做子字串比對。
- ChannelPickerDialog 已支援即時更新結果數、無結果狀態、方向鍵選取、Enter 確認、Escape 關閉。
- Deposit、Payout、Subscription 頁都使用 RequestBuilderCard，分別傳入自己的 channel 清單和 label 函式。
- Subscription manifest 的南非卡 channel ID 現為 `southafrica_cards`；對應 preset 檔仍為 `default.json`，以保留既有 preset 檔案位置。此 ID 變更已由使用者完成，本次搜尋設計沿用現況。
- 現有 channel preset 中有 productNo 或 product_no 等字串。例如 [ALIPAY-HKD.json](../../data/deposit/channels/ALIPAY-HKD.json#L2) 含有 FUTUREPAY_COLLECT。這些字串只證明其出現在設定值中，不能單靠字面拆分或推斷上游／產品關係。
- 既有 [Loki 產品家族設計書](2026-11-17-loki-product-family-variants-refactor.md) 已記錄 Deposit 的 Loki 國際信用卡、Google Pay 與 Apple Pay channel 家族，並明確將 international_credit_cards 列為另一個 channel。該設計書說明的是產品家族與 channel 範圍，沒有定義本次搜尋 metadata 所需的上游分類。

相關程式來源：[requestBuilder.tsx](../../web/pages/requestBuilder.tsx)、[DepositPage.tsx](../../web/pages/DepositPage.tsx)、[PayoutPage.tsx](../../web/pages/PayoutPage.tsx)、[SubscriptionPage.tsx](../../web/pages/SubscriptionPage.tsx)。

## 3. 目標與非目標

### 目標

1. 搜尋可使用已核准的上游名稱、產品名稱、既有 channel ID、channel label、Display Name 及其核准別名；Canonical Product ID 保持為穩定產品鍵。
2. 把上游、產品線／用途與支付產品保留為具型別的 relation-level 辨識資料，讓後續進階篩選沿用同一份資料。
3. 保留現有 channel 選擇、鍵盤操作、結果計數與空狀態行為。
4. 確保自訂辨識資料不進入 API request、上游 payload、簽名或 preset 業務欄位。

### 第一階段非目標

1. 不加入上游／產品下拉選單或多選 facet；這屬於後續進階篩選。第一階段可用單選 quick filters 縮小搜尋結果，兩者範圍不同。
2. 不新增辨識資料的頁面編輯器、API route、資料庫表或 migration。
3. 不從 channel ID、label 或 productNo 自動推導產品分類及上游關係。
4. 不修改 Deposit、Payout、Subscription 的 request payload、驗證、route 或上游行為。
5. 不納入尚未經使用者確認的產品、別名或映射。

第一階段的 metadata 由專案 TypeScript 設定資料維護；若日後要在介面內編輯，需另行調整設計範圍。

## 4. 設計結論（已核准）

### 4.1 Metadata 維護方式

前端專用的 channel search metadata 已放在既有前端 helper 範圍：

- 實作位置：`web/pages/helper/channelSearchMetadata.ts`。
- Deposit、Payout、Subscription 各自使用獨立 registry，以操作範圍及 channel ID 定位資料，避免相同 ID 跨操作誤用。
- 已核准的第一階段關係由 registry 測試的 `approvedMappingsByOperation` 明確列出，包含 Deposit `affirm_usd` 的 Futurepay／`affirm`／Affirm relation。
- 未提供 metadata 的 channel 仍可依既有 ID 和 label 搜尋；registry integrity test 驗證 relation 與核准 mapping set 一致，各 page tests 驗證 registry keys 覆蓋各自的 manifest channels。

metadata 的概念欄位：

| 欄位 | 用途 |
| --- | --- |
| 操作範圍 | Deposit、Payout 或 Subscription |
| Channel ID | 操作範圍內既有的 API／表單值，必須原樣保留；只用來定位 channel，不代表產品身分 |
| Relation | 一個 channel 可有一筆或多筆 relation；每筆 relation 各自包含上游、可選的產品線／用途，以及支付產品，不得把不同 relation 的欄位合併判斷 |
| 上游識別資料 | 每筆 relation 含上游穩定 ID 與搜尋／顯示名稱；同一 channel 有多個上游時，分別建立 relation |
| 產品線／用途識別資料 | 每筆 relation 可選，含 ID 與搜尋／顯示名稱，例如 `loki`／Loki；與上游分開維護，不能把 Loki 固定成 Futurepay 的子層 |
| Canonical Product ID (`paymentProductId`) | 每筆 relation 內代表支付產品的穩定識別值；同一產品跨操作範圍與 channel 變體共用一個 ID，不從 channel ID 推導；供產品識別與後續篩選使用 |
| Futurepay 分組 | 每筆 relation 分別推導：「一般」僅在 `upstreamId === 'futurepay' && productLineId !== 'loki'` 時成立；作為 relation-level 分組搜尋詞，不寫入 aliases，也不作為跨上游的通用分類 |
| 搜尋別名 | 第一階段一律留空（`[]`）；後續只加入使用者逐項確認的搜尋詞 |
| Display Name (`paymentProductDisplayName`) | 每筆 relation 內支付產品給使用者看的名稱及產品文字搜尋詞，與 Canonical Product ID 分開儲存；之後可以翻譯或調整文案，不改變產品身分 |

`channelId`、`paymentProductId` 與 `paymentProductDisplayName` 用途不同，不能互相代替。既有 channel ID 維持 API／表單契約；`paymentProductId` 識別跨操作範圍共用的產品；Display Name 只用於搜尋文字或畫面呈現。每筆 relation 用同一筆記錄綁定上游、產品線與支付產品 ID，避免拆成各自的 ID 陣列後遺失配對。

```ts
type ChannelSearchRelation = {
  readonly upstreamId: UpstreamId;
  readonly upstreamDisplayName: string;
  readonly productLineId?: ProductLineId;
  readonly productLineDisplayName?: string;
  readonly paymentProductId: PaymentProductId;
  readonly paymentProductDisplayName: string;
};

type ChannelSearchMetadata = {
  readonly relations: readonly ChannelSearchRelation[];
  readonly aliases: readonly string[];
};

const metadata: ChannelSearchMetadata = {
  relations: [
    {
      upstreamId: 'futurepay',
      upstreamDisplayName: 'Futurepay',
      paymentProductId: 'intercard',
      paymentProductDisplayName: 'Intercard',
    },
  ],
  aliases: [],
};
```

`ChannelSearchMetadata` 由操作範圍與既有 channel ID 的組合鍵定位，例如 `(Subscription, internationalCreditCard)`；兩者不放進 metadata body，也不改成產品 ID。`UpstreamId`、`ProductLineId` 與 `PaymentProductId` 代表各自經核准的識別值型別。若 relation 有 `productLineId`，也提供對應的 `productLineDisplayName`；顯示名稱是搜尋／呈現文字，不參與 ID 配對。多上游時以多筆 `ChannelSearchRelation` 保存實際組合，例如 `(upstream A, product X)` 與 `(upstream B, product Y)`；不得改存成 `upstreamIds: [A, B]` 和 `paymentProductIds: [X, Y]` 這類平行陣列，因為會錯誤暗示 A/Y、B/X 也成立。欄位與陣列皆標為 `readonly`，避免執行中的搜尋流程修改設定。第一階段所有 `aliases` 仍為空陣列 `[]`。

例如 Deposit 的 `international_credit_cards` 與 Subscription 的 `internationalCreditCard` 保留各自的 channel ID，但都使用 `intercard` 作為 Canonical Product ID，顯示名稱都是 `Intercard`。第一階段採用的 ID 與顯示名稱列於 5.3；registry 測試以 operation-scoped approved mapping set 保護其對應。Deposit `affirm_usd` 的 `affirm` relation 已列入該核准 mapping set，並於 5.4 B 記錄。

`channelId` 和該 channel 的現有 label 是 channel-level 搜尋詞；每筆 relation 的上游／產品線 ID 與顯示名稱、`paymentProductId`、`paymentProductDisplayName` 是 relation-level 搜尋詞。搜尋時將 channel-level 詞與每筆 relation 的詞分別組成搜尋文字；不把不同 relation 的詞合併。不把這些欄位複製成 alias，也不自行增加同義詞、翻譯、地區／幣別寫法或其他拼法。大小寫、連字號與底線沿用既有正規化規則，不需要另列 alias。後續若要加入 alias，必須由使用者逐項確認。

一個 channel 可對應多筆上游／產品 relation；metadata 需以操作範圍與 channel ID 定位，並把每筆 relation 的上游、產品線／用途、支付產品分開表達，避免將某個上游寫成 Loki 的結構性父層。Futurepay 下的「一般」只在單筆 relation 符合 `upstreamId === 'futurepay' && productLineId !== 'loki'` 時成立，不能由另一筆 relation 的上游或產品線補足判斷。不可只依 channel ID、label 或 productNo 字串拆分來建立未核准的映射。

Loki 代表遊戲取向產品線；例如既有產品名稱 Loki Intercard，可由產品線 `loki`／Loki 與支付產品 `intercard`／Intercard 分開描述。其他支付產品 ID 分別為 `google_pay`、`apple_pay`，顯示名稱為 Google Pay、Apple Pay。搜尋 `Loki Google Pay` 時，Loki 命中產品線，Google Pay 命中支付產品，不建立 `loki_google_pay` 這種組合式產品 ID。對未確認的別名或產品線，不由實作者自行補充。

### 4.2 元件責任與資料流

| 元件 | 責任 |
| --- | --- |
| 各操作頁 | 傳入該操作範圍的 metadata |
| RequestBuilderCard | 把 metadata 傳給 channel selector，不解讀產品業務分類 |
| ChannelPickerDialog | 將 channel ID／label 與每筆 relation 的上游／產品線／Canonical Product ID／Display Name 分開組成搜尋文字；第一階段 aliases 留空 |
| Search metadata helper | 保存 channel 對應及其獨立的 relation 清單；每筆 relation 含經核准的上游／產品線／產品 ID、Display Name；aliases 欄位第一階段留空 |

```mermaid
flowchart LR
  A["Deposit / Payout / Subscription page"] --> B["RequestBuilderCard"]
  C["Channel IDs and labels"] --> B
  D["Approved channel search metadata"] --> B
  B --> E["ChannelPickerDialog"]
  E --> F["Normalize query and searchable terms"]
  F --> G["Filtered channel options"]
  G --> H["Existing onChannelChange"]
```

metadata 僅用於前端 channel 搜尋和未來篩選。使用者選擇後仍回傳既有 channel ID；既有 request builder 與 API 流程不變。

### 4.3 搜尋行為

| 情境 | 行為 |
| --- | --- |
| 空搜尋字串 | 顯示該頁完整 channel 清單 |
| 單選 quick filters | 對目前操作有對應 relation 的 channel 顯示 Loki、Intercard、Apple Pay、Google Pay 快速篩選；可與文字搜尋併用，一次啟用一個 quick filter |
| 搜尋欄位層級 | Channel ID 與現有 label 屬於 channel-level；上游、產品線／用途、Canonical Product ID、Display Name 與推導出的「一般」屬於 relation-level |
| 單一詞 | 在 channel-level 的既有 ID／label 與各 relation-level 的上游／產品線辨識值／Canonical Product ID／Display Name／「一般」中做不分大小寫的部分比對；第一階段 aliases 全部留空 |
| 多個詞 | 採 AND 查詢、詞序不限；將 channel ID／label 與每筆 relation 分別組成搜尋文字，所有 query terms 必須在同一份組合文字中命中。只要有一筆 relation 滿足全部詞，channel 即命中；不得從不同 relation 拼接詞項 |
| 上游詞 | 命中該上游下所有已確認的 channel 關係；不能因此把其他上游的遊戲產品排除在 Loki／遊戲產品搜尋之外 |
| Loki＋支付產品 | 多詞同時命中遊戲取向產品線與支付產品，例如 `Loki Google Pay` |
| Futurepay 一般產品 | 對每筆 relation 個別推導：只有 `upstreamId === 'futurepay' && productLineId !== 'loki'` 才匹配「一般」；此為推導出的 relation-level 分組搜尋詞，不是 alias，也不作為所有非遊戲產品的全域同義詞 |
| 分隔符 | 延續大小寫、連字號與底線正規化；第一階段不以 aliases 登錄其他別名形式 |
| 無 metadata 的 channel | 保留以 ID、label 搜尋 |
| 查無結果 | 保留結果數與空狀態訊息 |
| 拼字錯誤 | 第一階段不做模糊比對 |

多詞採 AND、詞序不限，且必須在同一筆 relation 加上共用的 channel-level 詞中成立。例如某 channel 的 relation A 是 Futurepay + Loki + Google Pay，relation B 是 EZPAY + Intercard；假設該 channel 的 ID／label 沒有提供這兩個詞，查詢 `Futurepay Intercard` 不命中，因為兩個詞分別來自不同 relation。若 channel 沒有任何 relation metadata，仍只用既有 channel ID／label 搜尋。開發時若發現 channel 缺少辨識符或映射，須提出來讓使用者定義，不自行猜測。

## 5. 產品與上游關係清單

本節將「名稱角色」與「名稱實際套用到哪些 channel」分開記錄。5.4 中的 channel 對照已由使用者確認；未列出的 channel 或別名不會由實作者推測補入。

### 5.1 已確認的分類規則

| 辨識符／規則 | 已確認內容 |
| --- | --- |
| Futurepay | 上游名稱 |
| Loki | 面向遊戲的產品線／用途辨識符；與上游是獨立維度，目前既有 Loki 產品掛在 Futurepay 下 |
| 一般 | 在單筆 relation 上由 `upstreamId === 'futurepay' && productLineId !== 'loki'` 推導；不適用於其他上游，也不跨 relation 合併條件 |
| Google Pay、Apple Pay、Intercard | 支付產品名稱；例如 Loki + Google Pay 表示遊戲取向且支援 Google Pay 的產品 |
| `international_credit_cards`（Deposit）與 `internationalCreditCard`（Subscription） | 都映射至 Canonical Product ID `intercard`、Display Name `Intercard`；各自仍以操作範圍和原 channel ID 獨立定位 |
| 多詞搜尋 | 採 AND、詞序不限；所有詞必須在同一筆 relation 加上共用的 channel-level 詞中成立，不得跨 relation 拼接；未提供的辨識符由使用者定義，不自動補同義詞 |
| 第一階段 aliases | 所有 metadata 的 `aliases` 欄位都是空陣列 `[]`；不因產品名稱、channel ID 或分隔符形式另建 alias |
| `COLLECT`、`ONLINE` | 不納入辨識符 |

Deposit 與 Subscription 共用 `intercard` 作為產品身分，不會合併或改寫兩個既有 channel ID。registry 仍以「操作範圍 + channel ID」定位；`Intercard` 是目前的 Display Name，兩者用途分開。

### 5.2 使用者提供的相對關係參考

| 上游 | Futurepay 內分組／產品線 | 支付產品 |
| --- | --- | --- |
| Futurepay | Loki（遊戲產品線） | Apple Pay、Google Pay、Intercard |
| Futurepay | 一般（Futurepay 非 Loki 產品） | Intercard、TNG、Boost、FPX |
| 其他上游 | 不預設；未來也可能提供遊戲取向產品 | 依實際 channel 關係由使用者定義 |

此表用來表達關係方向，不代表其他上游不能提供遊戲產品，也不涵蓋所有現有 channel 的完整映射。

### 5.3 已確認辨識符角色與來源 token

下列 token 的角色由使用者確認；`LOKI` 在此代表遊戲產品線，不再記成 Futurepay 的上游子層。已確認的逐 channel 映射列於 5.4；設定字串不會用來推導 5.4 以外的關係。

| 原始字串 | 觀察位置 | 已確認角色／名稱 |
| --- | --- | --- |
| FUTUREPAY_COLLECT | Deposit、Payout productNo/product_no | 上游 Futurepay |
| LOKI | Deposit productNo | 遊戲產品線 Loki |
| EZPAY | Deposit productNo | 上游 EZPAY |
| CMONEY | Deposit productNo | 上游 CMONEY |
| HONGYUNPAY | Deposit productNo | 上游 HONGYUNPAY |
| WORLDPAY | Deposit、Payout productNo/product_no | 上游 WORLDPAY |
| EC | Deposit、Payout productNo/product_no | 上游 EC |
| SINGLEPAYMENT | Deposit productNo | 上游 Futurepay |
| LINEPAY_ONLINE | Deposit productNo | 上游 linepay |

#### Canonical UpstreamId Catalog

此表是上游 ID 與搜尋／顯示名稱的唯一對照。表列值均已由使用者確認；Display Name 保留已確認的名稱大小寫。

| UpstreamId | Display Name | 確認狀態 |
| --- | --- | --- |
| `futurepay` | Futurepay | 已確認；現有 relation 與分類規則已使用此 ID |
| `ezpay` | EZPAY | 已確認 |
| `cmoney` | CMONEY | 已確認 |
| `hongyunpay` | HONGYUNPAY | 已確認 |
| `worldpay` | WORLDPAY | 已確認 |
| `ec` | EC | 已確認 |
| `linepay` | `linepay` | 已確認；UpstreamId 與 Display Name 均保留小寫 |

#### Canonical ProductLineId Catalog

| ProductLineId | Display Name | 狀態 |
| --- | --- | --- |
| `loki` | Loki | 已確認；產品線與上游分開維護，不固定隸屬 Futurepay |

| Canonical Product ID | Display Name | 角色 |
| --- | --- | --- |
| `alipay` | Alipay | 支付產品 |
| `wechat` | WeChat | 支付產品 |
| `upop` | UPOP | 支付產品 |
| `wxh5` | WXH5 | 支付產品 |
| `wxqr` | WXQR | 支付產品 |
| `jcb` | JCB | 支付產品 |
| `paypay` | PayPay | 支付產品 |
| `intercard` | Intercard | 支付產品 |
| `line_pay` | LINE Pay | 支付產品 |
| `rabbit_line_pay` | Rabbit LINE Pay | 支付產品 |
| `bkash` | BKash | 支付產品 |
| `imps` | IMPS | 支付產品 |
| `upi` | UPI | 支付產品 |
| `nequi` | Nequi | 支付產品 |
| `pse` | PSE | 支付產品 |
| `spei` | SPEI | 支付產品 |
| `pix` | Pix | 支付產品 |
| `fpx` | FPX | 支付產品 |
| `tng` | TNG | 支付產品 |
| `boost` | Boost | 支付產品 |
| `dana` | DANA | 支付產品 |
| `duitnow_qr` | DuitNow QR | 支付產品 |
| `kplus` | KPlus | 支付產品 |
| `tmn` | TMN | 支付產品 |
| `skrill` | Skrill | 支付產品 |
| `cash` | Cash | 支付產品 |
| `bank_transfer` | Bank Transfer | 支付產品 |
| `mobile_money` | Mobile Money | 支付產品 |
| `south_africa_cards` | South Africa Cards | 支付產品 |
| `google_pay` | Google Pay | 支付產品 |
| `apple_pay` | Apple Pay | 支付產品 |

表中的 Canonical Product ID 是跨 Deposit／Payout／Subscription 共用的穩定鍵；Display Name 是可搜尋及呈現的文字。即使將來翻譯或改寫 Display Name，也不得因此改變 ID。`intercard`、`south_africa_cards`、`rabbit_line_pay`、`tng` 是使用者提供的指定對照；其他未指定的第一階段 ID（包含 `bank_transfer`、`mobile_money`）已納入核准的命名規則與 operation-scoped mapping set。registry test 以 `approvedMappingsByOperation` 保護這些對應。

### 5.4 逐 channel 對照與定案狀態

以下列出已核准的第一階段 channel 對產品／顯示名稱關係，並將 Canonical Product ID 與 Display Name 分開記錄。操作範圍如下：A、B 為 Deposit；C 為 Payout；D 每列明列操作範圍；E 為 Subscription。既有 channel ID 原樣保留並繼續作為 API／表單值。地區／幣別變體共用支付產品 ID，變體辨識仍可使用現有 channel ID。

#### A. Deposit：Loki 遊戲產品線（目前上游為 Futurepay）

| Channel ID | 產品線 ID／Display Name | Canonical Product ID／Display Name | 已確認上游 |
| --- | --- | --- | --- |
| `googlepay_usd`、`loki-googlepay-hk-usd`、`loki-googlepay-id-usd`、`loki-googlepay-jp-jpy`、`loki-googlepay-my-usd`、`loki-googlepay-ph-usd`、`loki-googlepay-sg-usd`、`loki-googlepay-th-usd`、`loki-googlepay-vn-usd` | `loki`／Loki | `google_pay`／Google Pay | Futurepay |
| `loki-applepay-hk-usd`、`loki-applepay-id-usd`、`loki-applepay-jp-jpy`、`loki-applepay-my-usd`、`loki-applepay-ph-usd`、`loki-applepay-sg-usd`、`loki-applepay-th-usd`、`loki-applepay-usd`、`loki-applepay-vn-usd` | `loki`／Loki | `apple_pay`／Apple Pay | Futurepay |
| `loki-intercard-hk-usd`、`loki-intercard-id-usd`、`loki-intercard-ph-usd`、`loki-intercard-sg-sgd`、`loki-intercard-sg-usd`、`loki-intercard-th-usd`、`loki-intercard-usd`、`loki-intercard-vn-usd` | `loki`／Loki | `intercard`／Intercard | Futurepay |

本組已確認目前上游皆為 Futurepay，並同時具有 Loki 產品線與 Google Pay／Apple Pay／Intercard 支付產品。搜尋 `Loki Google Pay` 時分別比對產品線與支付產品；不建立 `loki_google_pay` 這種組合式 Canonical Product ID。由於未來其他上游也可能提供遊戲產品，資料結構不把 Loki 的父層固定為 Futurepay。

#### B. Deposit：Futurepay 下的非 Loki（「一般」）產品

以下 Futurepay source token 的上游分類與各列產品名稱均已確認；它們屬於 Futurepay 下非 Loki 的「一般」產品。

| Channel ID | Canonical Product ID | Display Name | 備註 |
| --- | --- | --- | --- |
| `ALIPAY-HKD`、`ALIPAY-CNY`、`ALIPAYCN-USD`、`ALIPAYHK-USD` | `alipay` | Alipay |  |
| `JCB-JPY`、`JCB-USD` | `jcb` | JCB | 面向日本地區的信用卡產品 |
| `PAYPAY-JPY` | `paypay` | PayPay |  |
| `co_nequi_usd` | `nequi` | Nequi |  |
| `mx_spei_usd` | `spei` | SPEI |  |
| `my_tng_usd2`、`my_tng`、`my_tng_usd` | `tng` | TNG | 變體面向 MYR 與 USD 產品 |
| `international_credit_cards` | `intercard` | Intercard | 與 Subscription 共用產品 ID；既有 channel ID 不變 |
| `southafrica_cards` | `south_africa_cards` | South Africa Cards |  |
| `pix_brl` | `pix` | Pix |  |
| `my_fpx_usd` | `fpx` | FPX |  |
| `skrill_usd` | `skrill` | Skrill |  |
| `duitnowqr_usd` | `duitnow_qr` | DuitNow QR |  |
| `th_rabbit_linepay_usd2`、`th_rabbit_linepay`、`th_rabbit_linepay_usd` | `rabbit_line_pay` | Rabbit LINE Pay | 變體面向 THB 與 USD 產品 |
| `th_tmn_usd` | `tmn` | TMN |  |
| `co_cash` | `cash` | Cash | 原始 channel ID 仍可搜尋；地域說明未作為已驗證分類 |
| `th_kplus_usd` | `kplus` | KPlus |  |
| `my_boost_usd` | `boost` | Boost |  |
| `co_nequi`、`co_nequi_usd2` | `nequi` | Nequi | 變體面向 COP 與 USD 產品 |
| `co_pse_usd`、`co_pse` | `pse` | PSE | 變體面向 COP 與 USD 產品 |
| `id_dana_usd` | `dana` | DANA |  |
| `co_bank_transfer` | `bank_transfer` | Bank Transfer |  |
| `affirm_usd` | `affirm` | Affirm | Futurepay |

#### C. Payout 產品名稱

以下 Payout channel 的支付產品名稱與目前上游 Futurepay 已確認，metadata 登錄上游、支付產品 ID 與顯示名稱。`co-wallet` 是本次提供的搜尋寫法；既有 Channel ID 為 `co_wallet`，連字號與底線經既有正規化後相同，因此不建立 alias，也不改 channel ID。

| 操作範圍 | Channel ID | Canonical Product ID | Display Name | 已確認上游 |
| --- | --- | --- | --- | --- |
| Payout | `co_bank` | `bank_transfer` | Bank Transfer | Futurepay（目前上游） |
| Payout | `co_wallet` | `mobile_money` | Mobile Money | Futurepay（目前上游） |

#### D. 其他已辨識上游

| 操作範圍與 Channel ID | 已確認上游 | Canonical Product ID | Display Name | 備註 |
| --- | --- | --- | --- | --- |
| Deposit `cmoney-intercard` | CMONEY | `intercard` | Intercard |  |
| Deposit `ez-intercard-hkd`、`ez-intercard-usd`、`ez-intercard-jpy` | EZPAY | `intercard` | Intercard |  |
| Deposit `ezpay-alipaycn-hkd`、`ezpay-alipaycn-usd`、`ezpay-alipayhk-hkd`、`ezpay-alipayhk-usd` | EZPAY | `alipay` | Alipay |  |
| Deposit `ezpay-upop-cny`、`ezpay-upop-hkd`、`ezpay-upop-usd` | EZPAY | `upop` | UPOP |  |
| Deposit `ezpay-wxh5-cny`、`ezpay-wxh5-hkd`、`ezpay-wxh5-usd` | EZPAY | `wxh5` | WXH5 |  |
| Deposit `ezpay-wxqr-cny`、`ezpay-wxqr-hkd`、`ezpay-wxqr-usd` | EZPAY | `wxqr` | WXQR |  |
| Deposit `ALIPAY-6014-USD`、`ALIPAY-6014`、`ALIPAY-8000` | HONGYUNPAY | `alipay` | Alipay |  |
| Deposit `WECHAT-6013`、`WECHAT-6038`、`WECHAT-6016`、`WECHAT-6016-USD` | HONGYUNPAY | `wechat` | WeChat |  |
| Deposit `bdt_worldpay`; Payout `bd_wallet` | WORLDPAY | `bkash` | BKash | 同一上游與產品已確認 |
| Deposit `inr_upi` | EC | `upi` | UPI |  |
| Payout `imps` | EC | `imps` | IMPS |  |
| Deposit `linepay`、`linepay_invoice` | linepay | `line_pay` | LINE Pay | `linepay_invoice` 需發票，`linepay` 不需發票；上游 ID 與產品 ID 分屬不同欄位 |

#### E. Subscription channel 與共用 Canonical Product ID

| Channel ID | Canonical Product ID | Display Name | 已確認上游 | 備註 |
| --- | --- | --- | --- | --- |
| `southafrica_cards` | `south_africa_cards` | South Africa Cards | Futurepay | Subscription 實際 channel ID 已確認為 `southafrica_cards`；preset 檔名維持 `default.json` |
| `internationalCreditCard` | `intercard` | Intercard | Futurepay | 與 Deposit 共用產品 ID；既有 channel ID 保留 |
| `rabbitLinePay` | `rabbit_line_pay` | Rabbit LINE Pay | Futurepay | 既有 channel ID 不是產品 ID 或 alias |
| `touchAndGo` | `tng` | TNG | Futurepay | 既有 channel ID 不是產品 ID 或 alias |

使用者已確認目前上述 Subscription 服務皆由 Futurepay 提供。Deposit 與 Subscription 的 Intercard channel 共用 `intercard`；`southafrica_cards`、`rabbitLinePay` 與 `touchAndGo` 也分別映射到 `south_africa_cards`、`rabbit_line_pay`、`tng`。這些映射只作用於搜尋 metadata；各操作仍以自己的 Channel ID 定位，API 值不變。

#### F. 後續 facet 階段待決策的產品語意界線

以下不改動已確認的 channel 對應或 Canonical Product ID；它們是產品分類層級尚未定義的地方。第一階段只將各列作為獨立的 Canonical Product ID，不依名稱相似或泛稱推導父子分類。這些分類決策只影響後續 facet 的欄位與關係，不阻塞第一階段搜尋實作。

| 語意界線 | 目前明確採用的映射 | 尚未定義的部分 |
| --- | --- | --- |
| 泛稱支付方式與品牌產品的粒度不同 | `cash`／Cash、`bank_transfer`／Bank Transfer、Payout `mobile_money`／Mobile Money 依已確認 channel 各自作為獨立支付產品識別值；Intercard、PayPay 等也各有獨立 ID | `paymentProduct` 欄位目前同時容納泛稱支付方式與品牌／服務名稱。若後續篩選需要同層級分類，須另定義 payment method、產品家族或分類欄位，不應只靠產品名稱分組 |
| Mobile Money 可能是上位類別 | Payout `co_wallet` 對應 `mobile_money`／Mobile Money | 不將 Nequi、DANA、BKash 等自動併入 Mobile Money；是否要表達這種家族關係尚未確認 |
| LINE Pay 與 Rabbit LINE Pay 名稱相近 | `line_pay`／LINE Pay 與 `rabbit_line_pay`／Rabbit LINE Pay 使用不同 ID | 目前不表示兩者為父子類別、品牌變體或可互換支付方式；若需要此關係，須另外確認 |
| South Africa Cards 名稱像地區／卡片類別 | `south_africa_cards`／South Africa Cards 依指定映射作為獨立產品 ID | 不推導其他卡片產品屬於此產品，也不把它當成地區或信用卡分類 |
| international_credit_cards 是泛稱式 channel ID | Deposit `international_credit_cards` 與 Subscription `internationalCreditCard` 依確認映射共用 `intercard`／Intercard | 此映射不代表所有國際信用卡 channel 都是 Intercard；新增 channel 必須另行確認 |

第一階段 mapping 的操作範圍已在 A 至 E 標明；目前實作以三個獨立 registry 對應 Deposit、Payout、Subscription，registry test 對照核准 mapping set，page tests 檢查各自的 manifest coverage。Deposit `affirm_usd` 的 Futurepay／`affirm`／Affirm relation 已納入核准清單，並列於 B。

#### G. 其餘待盤點範圍

| 範圍 | 需要定案 |
| --- | --- |
| 開發時發現尚未列出的 Deposit／Payout／Subscription channel 或辨識符 | 立即提出具體 channel ID、操作範圍與缺少的關係，等待使用者定義後再寫入 metadata |
| 同一 channel 有多個上游 | 設計允許一個 channel 對應多個上游；目前提供的映射依上表記錄 |
| 未提供的搜尋別名 | 由使用者提供；不根據國家、幣別、縮寫或大小寫自行擴充 |

### 5.5 後續補充方式

5.4 A 至 E 列出已核准的第一階段 channel mapping 與操作範圍；registry test 對照實際 relation 與核准 mapping set。Deposit `affirm_usd` 已列於 5.4 B，並納入核准清單。F 節的產品分類決策留待後續 facet 階段，不阻塞第一階段搜尋。日後若發現額外 channel、辨識符或別名，先提出 `操作範圍 + channel ID → 缺少的上游 / Loki（如適用）/ Canonical Product ID / Display Name / 搜尋別名`，等使用者定義後再納入；未核准前保留現有 ID 與 label 搜尋。

## 6. 階段範圍

| 階段 | 範圍 |
| --- | --- |
| 第一階段 | Deposit、Payout、Subscription 三頁使用各自的 operation-scoped registry；搜尋已核准的上游／產品線／Canonical Product ID／Display Name，所有 aliases 留空（`[]`）；提供 Loki、Intercard、Apple Pay、Google Pay 的單選 quick filters（僅在該頁有對應 relation 時顯示）；保留既有 keyboard 與選擇行為。Deposit `affirm_usd` mapping 已列於 5.4 B 並納入核准清單 |
| 後續階段 | 以同一份 canonical 上游／產品線／支付產品資料提供進階篩選 UI；完整 facet 欄位、產品分類層級、多選及組合方式另行定案；這些決策不由第一階段 quick filters 取代 |

## 7. 方案比較

| 方案 | 優點 | 影響與限制 | 判斷 |
| --- | --- | --- | --- |
| 前端 TypeScript metadata registry | 只影響 web；易於 code review；可供搜尋與後續 facet 共用；不改 API/payload | 新 channel 需同步維護 metadata；無法由一般使用者在執行時編輯 | 第一階段採用 |
| 把搜尋欄位寫入各 channel JSON | metadata 與 channel 設定放在一起 | 需要確認既有 preset schema、validation、read/write 與 API projection 如何保留新欄位；可能跨後端與前端 | 不建議作為第一階段預設 |
| 管理介面編輯並持久化 | 可於執行時維護，適合多人管理 | 需定義管理權限、API contract、持久化 schema、驗證、migration 與測試，形成中型跨層架構變更 | 不屬於目前第一階段提案 |

## 8. 影響面與變更前後行為

| 區域 | 分類 | 設計影響 |
| --- | --- | --- |
| RequestBuilderCard / ChannelPickerDialog | 擴充既有 UI 行為 | 搜尋欄新增核准的上游、產品線與支付產品匹配；aliases 欄位第一階段留空；channel ID、label 與 keyboard 操作保留 |
| Deposit / Payout / Subscription pages | 擴充既有能力 | 三頁都傳入各自的 metadata map，已確認全部納入第一階段 |
| Channel labels 與支付產品名稱 | 沿用並分開 | 現有 channel label 函式保留；relation 的 `paymentProductId` 是穩定產品鍵，`paymentProductDisplayName` 是可翻譯或調整的產品文字，彼此不取代 |
| data JSON / preset | 無變更（第一階段採用前端 registry） | 不增加搜尋欄位，不改既有 preset shape |
| API route / response | 無變更 | 不新增 endpoint 或 response 欄位 |
| Domain / payload / signature | 無變更 | 搜尋 metadata 不進入 request payload |
| Runtime / environment | 無變更 | 不新增環境變數或依賴 |

### 使用者可觀察行為

| 行為 | 目前 | 第一階段設計 |
| --- | --- | --- |
| 搜尋 channel ID / label | 支援 | 保留 |
| 搜尋上游／產品名稱 | 不支援，除非文字已出現在 ID 或 label | 對核准的 metadata 支援 |
| 多詞 AND | 僅搜尋既有 channel ID／label | 以 channel-level 詞分別組合每筆 relation；所有詞須在同一組合文字命中，不跨 relation 拼接 |
| 搜尋別名 | 不支援 | 第一階段所有 aliases 留空，不增加別名命中；後續另經確認才填入 |
| 選取、鍵盤操作、結果計數 | 目前已支援 | 保留 |
| 單選 quick filters | 尚無 | 在有對應 metadata relation 的操作頁提供 Loki、Intercard、Apple Pay、Google Pay 篩選，並可與文字搜尋併用 |
| 進階篩選選單 | 尚無 | 第一階段不加入 |

## 9. 完成定義與驗證設計

以下驗證是第一階段實作的必要驗收條件。5.4 A 至 E 已標明操作範圍；registry test 會比較各 operation registry、manifest 與核准 mapping set。產品分類層級的決策屬後續 facet 階段，不是第一階段搜尋的驗收前置條件。

| 風險 | 測試或檢查 | 測試層級 |
| --- | --- | --- |
| Metadata registry 漏填、錯放 scope，或關聯 tuple 與核准清單不一致 | Registry integrity test：每個 `(operation, channelId)` key 必須存在於該操作的 manifest；核准的 mapping／relation tuples 必須完整且只登錄在核准 scope，不得遺漏、重複、跨 scope 或增加未核准項目 | Registry 單元測試 |
| Deposit page 沒有傳入 Deposit metadata，或誤用其他操作 scope | Deposit page boundary test：使用 Deposit 實際 registry 與對應 manifest 渲染；選用 ID／label 不含查詢詞、但只有該 metadata relation 含詞的 channel，確認命中且未套用其他 scope metadata | React page boundary |
| Payout page 沒有傳入 Payout metadata，或誤用其他操作 scope | Payout page boundary test：使用 Payout 實際 registry 與對應 manifest 渲染；選用 ID／label 不含查詢詞、但只有該 metadata relation 含詞的 channel，確認命中且未套用其他 scope metadata | React page boundary |
| Subscription page 沒有傳入 Subscription metadata，或誤用其他操作 scope | Subscription page boundary test：使用 Subscription 實際 registry 與對應 manifest 渲染；選用 ID／label 不含查詢詞、但只有該 metadata relation 含詞的 channel，確認命中且未套用其他 scope metadata | React page boundary |
| 上游／產品搜尋、多詞順序或多維度 AND 行為錯誤 | Component test：使用 fixture metadata，驗證同一多詞查詢正序與反序結果相同；AND 詞涵蓋 channel-level、upstream、productLine、payment product，且同 relation 約束成立 | React component |
| component 搜尋行為未涵蓋 metadata fallback | Component test：無 metadata 時仍可用原 channel ID／label 搜尋；只有 metadata 含有的搜尋詞不可命中無關 channel，並核對結果數 | React component |
| 篩選後選取錯誤 channel，或既有鍵盤／空狀態行為回歸 | 在 requestBuilder.test.tsx 的 channel picker boundary 驗證 metadata 搜尋結果、結果計數、選取仍回傳原 channel ID，並確認方向鍵／Enter 可選取目前結果 | React component |
| 第一階段意外加入未確認 alias，或漏登錄 Payout 上游，造成搜尋錯誤 | 檢查三組 metadata 的 aliases 都是空陣列，並驗證 Payout `co_bank`、`co_wallet` 都可搜尋 Futurepay，且分別可搜尋 Bank Transfer、Mobile Money | Metadata 設定及 React component |
| Metadata 被帶入表單或送往 API | 靜態檢查及 boundary assertion：metadata props 不進入 form state、operator hook、preview 或 API payload；選取 channel 時仍只傳既有 channel ID | 靜態檢查及 React component |
| 同一產品的不同 channel ID 被拆成多個產品，或 Display Name 被誤當穩定鍵 | 驗證 Deposit `international_credit_cards` 與 Subscription `internationalCreditCard` 都映射至 relation 的 `paymentProductId = intercard`、`paymentProductDisplayName = Intercard`；確認產品身分以 ID 保存、搜尋與呈現文字使用 Display Name。後續 facet 若實作，另以 ID 作為穩定篩選值 | metadata 設定及 React component |
| 多詞搜尋從不同 relation 拼出不存在的上游／產品組合 | 使用一個 ID／label 不含測試詞、且有兩筆 relation 的 channel fixture：Futurepay + Loki + Google Pay、EZPAY + Intercard；確認 `Futurepay Google Pay` 命中、`Futurepay Intercard` 不命中、`EZPAY Intercard` 命中 | React component |
| 「一般」跨 relation 誤繼承，或被當成跨上游分類 | 驗證每筆 relation 各自套用 `upstreamId === 'futurepay' && productLineId !== 'loki'`；Futurepay 且無產品線時匹配「一般」，Futurepay + Loki 與其他上游即使沒有 Loki 都不匹配 | metadata 設定及 React component |
| 改翻譯或文案造成產品篩選值改變 | 對照 metadata contract，確認 Display Name 可變且 relation 的 `paymentProductId` 固定 | 靜態檢查 |

適用驗證 gate（依 AGENTS.md）：

- bun run test:web：實作驗收須通過 Registry integrity、Deposit／Payout／Subscription 各一個 page boundary test，以及 component tests；不得只以 fixture component test 代替 registry coverage 或 page wiring。
- tsc --noEmit：實作驗收須通過，確認 relation tuple、metadata registry 與 React props 型別一致。
- bun run build:web：實作驗收須通過，確認 metadata registry 與各頁 wiring 能納入 production bundle。
- 不適用 bun run test:api、API build 與 bun run test:db：第一階段不修改後端/API/preset/資料庫；若後續方案跨入這些層，需重新選擇 gate。PostgreSQL integration gate 仍由使用者或 CI 執行。

### 實作與驗證現況（2026-12-02）

- [channelSearchMetadata.ts](../../web/pages/helper/channelSearchMetadata.ts) 定義 Deposit、Payout、Subscription 三個獨立 registry；三個操作頁分別傳入對應 registry。[DepositPage.tsx](../../web/pages/DepositPage.tsx)、[PayoutPage.tsx](../../web/pages/PayoutPage.tsx)、[SubscriptionPage.tsx](../../web/pages/SubscriptionPage.tsx)
- [channelSearchMetadata.test.ts](../../web/pages/helper/channelSearchMetadata.test.ts) 檢查 registry 對應的 channel 都在各自 manifest，並將實際 relation 與 `approvedMappingsByOperation` 比對；各 page test 檢查 metadata keys 覆蓋該操作 manifest。
- `bun run test:web`：113 pass、0 fail、624 expect calls。Deposit `affirm_usd → Futurepay / affirm / Affirm` relation 已列入核准 mapping set。
- `tsc --noEmit`：通過。
- `bun run build:web`：通過；Vite 輸出 `src/utils.ts` 的 `crypto` browser externalization warning。

第一階段實作驗收通過。Web build 輸出 `src/utils.ts` 的 `crypto` browser externalization warning，未影響 build 結果。

## 10. 風險、回復與限制

| 風險 | 控制方式 |
| --- | --- |
| 未確認的映射被加進搜尋資料，造成誤搜 | 只接納使用者核准的映射；未核准 channel 留在 ID／label 搜尋 |
| 相同 channel ID 在不同操作範圍套到錯誤 metadata | registry 依操作範圍分區，頁面只傳入對應 map |
| 未確認別名讓搜尋結果過寬 | 第一階段所有 aliases 留空；後續只加入使用者逐項確認的值，不做自動同義詞擴張或 fuzzy matching |
| AND 查詢跨 relation 組合出不存在的產品關係 | 將 channel ID／label 與每筆 relation 分別組成搜尋文字；只有單一 relation 滿足所有詞時才命中 channel |
| 「一般」從其他 relation 或上游錯誤推導 | 只在每筆 relation 內套用 `upstreamId === 'futurepay' && productLineId !== 'loki'` |
| API channel ID、Canonical Product ID 與 Display Name 被混為一值 | 以不同欄位保存；channel ID 原樣回傳，跨操作產品共用 relation 的 `paymentProductId`，畫面與文字搜尋使用 `paymentProductDisplayName` |
| 泛稱支付方式被當成品牌產品家族 | 不從 Mobile Money、Cash、Bank Transfer 等名稱推導產品家族；需要分類時另定義欄位與映射 |
| 搜尋修改影響 request payload | metadata 限定 web picker 使用，不傳入 API payload |

回復方式：移除 metadata prop 與 registry，恢復目前以 channel ID 和 label 搜尋的行為；不涉及資料 migration。

## 11. 核准與開發中處理

第一階段設計與 operation-scoped mapping 已核准；搜尋、單選 quick filters、三個 registry 與各頁 wiring 均已實作，Web 測試、型別檢查與 Web build 通過。Deposit `affirm_usd → Futurepay / affirm / Affirm` 已列入 5.4 B 與核准 mapping set。完整 facet 欄位、產品分類層級、多選及組合方式留待後續階段，不阻塞第一階段搜尋。若未來遇到其他未列 channel 或缺少辨識符，依 5.5 提出並等待定義。

若選擇介面內編輯、資料庫持久化，或需要修改 channel JSON／API contract，應先更新設計書並重新確認影響面與驗證範圍。

