.
├── .codebase-memory
│   ├── .gitattributes
│   ├── artifact.json
│   └── graph.db.zst
├── .env
├── .env.example
├── .env.integration.local
├── .env.local
├── .env.production
├── .env.test
├── AGENTS.md
├── CLAUDE.md
├── README.md
├── USER_GUIDE.md
├── bun.lock
├── bunfig.toml
├── components.json
├── data
│   ├── deposit
│   │   ├── channels
│   │   │   ├── ALIPAY-6014-USD.json
│   │   │   ├── ALIPAY-6014.json
│   │   │   ├── ALIPAY-8000.json
│   │   │   ├── ALIPAY-CNY.json
│   │   │   ├── ALIPAY-HKD.json
│   │   │   ├── ALIPAYCN-USD.json
│   │   │   ├── ALIPAYHK-USD.json
│   │   │   ├── JCB-JPY.json
│   │   │   ├── JCB-USD.json
│   │   │   ├── PAYPAY-JPY.json
│   │   │   ├── WECHAT-6013.json
│   │   │   ├── WECHAT-6016-USD.json
│   │   │   ├── WECHAT-6016.json
│   │   │   ├── WECHAT-6038.json
│   │   │   ├── affirm_usd.json
│   │   │   ├── bdt_worldpay.json
│   │   │   ├── boost_myr_usd.json
│   │   │   ├── cashapp_usd.json
│   │   │   ├── cmoney-intercard.json
│   │   │   ├── co_bank_transfer.json
│   │   │   ├── co_cash.json
│   │   │   ├── co_nequi.json
│   │   │   ├── co_nequi_usd.json
│   │   │   ├── co_nequi_usd2.json
│   │   │   ├── co_pse.json
│   │   │   ├── co_pse_usd.json
│   │   │   ├── dana_idr_usd.json
│   │   │   ├── duitnowqr_usd.json
│   │   │   ├── ez-intercard-hkd.json
│   │   │   ├── ez-intercard-jpy.json
│   │   │   ├── ez-intercard-usd.json
│   │   │   ├── ezpay-alipaycn-hkd.json
│   │   │   ├── ezpay-alipaycn-usd.json
│   │   │   ├── ezpay-alipayhk-hkd.json
│   │   │   ├── ezpay-alipayhk-usd.json
│   │   │   ├── ezpay-upop-cny.json
│   │   │   ├── ezpay-upop-hkd.json
│   │   │   ├── ezpay-upop-usd.json
│   │   │   ├── ezpay-wxh5-cny.json
│   │   │   ├── ezpay-wxh5-hkd.json
│   │   │   ├── ezpay-wxh5-usd.json
│   │   │   ├── ezpay-wxqr-cny.json
│   │   │   ├── ezpay-wxqr-hkd.json
│   │   │   ├── ezpay-wxqr-usd.json
│   │   │   ├── fpx_myr_usd.json
│   │   │   ├── gcash_usd.json
│   │   │   ├── googlepay_usd.json
│   │   │   ├── inr_upi.json
│   │   │   ├── international_credit_cards.json
│   │   │   ├── keypay-intercard-hkd.json
│   │   │   ├── keypay-intercard-usd.json
│   │   │   ├── kplus_th_usd.json
│   │   │   ├── linepay.json
│   │   │   ├── linepay_invoice.json
│   │   │   ├── loki-applepay-hk-usd.json
│   │   │   ├── loki-applepay-id-usd.json
│   │   │   ├── loki-applepay-jp-jpy.json
│   │   │   ├── loki-applepay-my-usd.json
│   │   │   ├── loki-applepay-ph-usd.json
│   │   │   ├── loki-applepay-sg-usd.json
│   │   │   ├── loki-applepay-th-usd.json
│   │   │   ├── loki-applepay-usd.json
│   │   │   ├── loki-applepay-vn-usd.json
│   │   │   ├── loki-googlepay-hk-usd.json
│   │   │   ├── loki-googlepay-id-usd.json
│   │   │   ├── loki-googlepay-jp-jpy.json
│   │   │   ├── loki-googlepay-my-usd.json
│   │   │   ├── loki-googlepay-ph-usd.json
│   │   │   ├── loki-googlepay-sg-usd.json
│   │   │   ├── loki-googlepay-th-usd.json
│   │   │   ├── loki-googlepay-vn-usd.json
│   │   │   ├── loki-intercard-hk-usd.json
│   │   │   ├── loki-intercard-id-usd.json
│   │   │   ├── loki-intercard-ph-usd.json
│   │   │   ├── loki-intercard-sg-sgd.json
│   │   │   ├── loki-intercard-sg-usd.json
│   │   │   ├── loki-intercard-th-usd.json
│   │   │   ├── loki-intercard-usd.json
│   │   │   ├── loki-intercard-vn-usd.json
│   │   │   ├── my_tng.json
│   │   │   ├── pix_brl.json
│   │   │   ├── rabbit_collect_usd.json
│   │   │   ├── rabbit_single_usd.json
│   │   │   ├── skrill_usd.json
│   │   │   ├── southafrica_cards.json
│   │   │   ├── spei_mx_usd.json
│   │   │   ├── th_rabbit_linepay.json
│   │   │   ├── th_tmn_usd.json
│   │   │   ├── tng_collect_usd.json
│   │   │   └── tng_single_usd.json
│   │   └── common.json
│   ├── payout
│   │   ├── channels
│   │   │   ├── bd_wallet.json
│   │   │   ├── co_bank.json
│   │   │   ├── co_wallet.json
│   │   │   └── imps.json
│   │   └── common.json
│   └── subscription
│       ├── channels
│       │   ├── default.json
│       │   ├── internationalCreditCard.json
│       │   ├── rabbitLinePay.json
│       │   └── touchAndGo.json
│       └── common.json
├── devlope_guides
│   ├── ai_code_review_guide.md
│   ├── ai_design_doc_writing.md
│   ├── ai_reference.md
│   ├── issue
│   │   ├── postgres-preset-missing-row-fallback.md
│   │   ├── preset-import-ambiguous-commit-outcome.md
│   │   └── server-typecheck-errors.md
│   ├── review
│   │   ├── 2026-11-17-loki-product-family-variants-parity.md
│   │   ├── pending-dev-review.md
│   │   ├── pending-master-review.md
│   │   └── pending-preset-database-migration-phase4-review.md
│   ├── todos
│   │   ├── 2026-10-22-preset-database-migration.md
│   │   ├── 2026-11-13-backend-data-flow-decoupling.md
│   │   ├── 2026-11-17-loki-product-family-variants-refactor.md
│   │   └── 2026-11-26-channel-search-identifiers.md
│   └── writing
│       └── query_merchant_turnover.sh
├── index.html
├── oracles-feedback.md
├── package.json
├── scripts
│   ├── database.ts
│   └── preset-import.ts
├── src
│   ├── core
│   │   ├── codeFormatValidation.ts
│   │   ├── createPresetBackedService.test.ts
│   │   ├── createPresetBackedService.ts
│   │   ├── database.integration.test.ts
│   │   ├── database.test.ts
│   │   ├── database.ts
│   │   ├── databaseMigrations.test.ts
│   │   ├── databaseMigrations.ts
│   │   ├── env.test.ts
│   │   ├── env.ts
│   │   ├── formValidation.ts
│   │   ├── integrationDatabase.test.ts
│   │   ├── integrationDatabase.ts
│   │   ├── output.ts
│   │   ├── postgresPresetStorage.ts
│   │   ├── presetAudit.test.ts
│   │   ├── presetAudit.ts
│   │   ├── presetImport.test.ts
│   │   ├── presetImport.ts
│   │   ├── presetStorage.test.ts
│   │   ├── presetStorage.ts
│   │   ├── presetValidation.ts
│   │   └── targetEnvironment.ts
│   ├── deposit
│   │   ├── failureHint.ts
│   │   ├── presets.ts
│   │   ├── service.test.ts
│   │   ├── service.ts
│   │   ├── storage.ts
│   │   ├── validation.test.ts
│   │   ├── validation.ts
│   │   ├── web.test.ts
│   │   └── web.ts
│   ├── domains
│   │   ├── deposit.ts
│   │   ├── payout.ts
│   │   └── subscription.ts
│   ├── payout
│   │   ├── presets.ts
│   │   ├── service.ts
│   │   ├── storage.ts
│   │   ├── validation.test.ts
│   │   ├── validation.ts
│   │   ├── web.test.ts
│   │   └── web.ts
│   ├── runner.ts
│   ├── server
│   │   ├── errors.test.ts
│   │   ├── errors.ts
│   │   ├── http.ts
│   │   ├── index.test.ts
│   │   ├── index.ts
│   │   └── routes
│   │       ├── _shared.ts
│   │       ├── deposit.test.ts
│   │       ├── deposit.ts
│   │       ├── payout.test.ts
│   │       ├── payout.ts
│   │       ├── subscription.test.ts
│   │       └── subscription.ts
│   ├── subscription
│   │   ├── presets.ts
│   │   ├── service.ts
│   │   ├── storage.ts
│   │   ├── validation.test.ts
│   │   ├── validation.ts
│   │   ├── web.test.ts
│   │   └── web.ts
│   ├── utils.test.ts
│   └── utils.ts
├── structure.md
├── supabase
│   └── migrations
│       └── 20261103000000_create_preset_store.sql
├── tests
│   ├── formValidation.test.ts
│   ├── happydom.ts
│   ├── integration-setup.ts
│   ├── oracles
│   │   ├── environment-defaults.oracle.test.ts
│   │   ├── formValidation.oracle.test.ts
│   │   └── setup.ts
│   ├── server-setup.ts
│   ├── setup.ts
│   └── web-setup.ts
├── tsconfig.json
├── tsconfig.oracles.json
├── tsconfig.server.json
├── tsconfig.server.tsbuildinfo
├── tsconfig.web.json
├── tsconfig.web.tsbuildinfo
├── vite.config.ts
├── vitest.config.ts
└── web
    ├── App.test.tsx
    ├── App.tsx
    ├── components
    │   ├── Aurora.tsx
    │   ├── LatticeLoader.css
    │   ├── LatticeLoader.tsx
    │   ├── VariableProximity.css
    │   └── VariableProximity.tsx
    ├── hooks
    │   ├── useDepositOperator.test.ts
    │   ├── useDepositOperator.ts
    │   ├── usePayoutOperator.ts
    │   ├── usePersistentApiKey.test.tsx
    │   ├── usePersistentApiKey.ts
    │   └── useSubscriptionOperator.ts
    ├── main.tsx
    ├── pages
    │   ├── ApiKeyEditorTrigger.tsx
    │   ├── DepositPage.test.tsx
    │   ├── DepositPage.tsx
    │   ├── JsonCopyButton.test.tsx
    │   ├── JsonCopyButton.tsx
    │   ├── PayoutPage.test.tsx
    │   ├── PayoutPage.tsx
    │   ├── ScrollToTopButton.tsx
    │   ├── ServiceUnavailablePage.tsx
    │   ├── SubscriptionPage.test.tsx
    │   ├── SubscriptionPage.tsx
    │   ├── helper
    │   │   ├── channelSearchMetadata.test.ts
    │   │   ├── channelSearchMetadata.ts
    │   │   ├── depositChannelLabels.ts
    │   │   ├── operatorApi.ts
    │   │   ├── operatorError.test.ts
    │   │   ├── operatorError.ts
    │   │   ├── operatorRequest.test.ts
    │   │   ├── operatorRequest.ts
    │   │   ├── operatorShared.test.ts
    │   │   ├── operatorShared.ts
    │   │   ├── operatorTransport.ts
    │   │   ├── payoutChannelLabels.ts
    │   │   └── subscriptionChannelLabels.ts
    │   ├── pageChrome.tsx
    │   ├── requestBuilder.test.tsx
    │   ├── requestBuilder.tsx
    │   ├── testUtils.tsx
    │   └── utils
    │       ├── modal.test.tsx
    │       └── modal.tsx
    └── styles.css

33 directories, 265 files
