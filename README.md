# examine_api

Internal payment API and web operator for deposit, subscription, and payout flows.

第一次使用工作台，請先閱讀[付款測試操作筆記](USER_GUIDE.md)，從選產品、預覽與送出請求，逐步練習判讀回傳結果與產品使用情境。目前網頁開放 Deposit，Payout 與 Subscription 暫停使用。

## Install

1. 如果本地環境沒有 [Bun](https://bun.com/docs)，應先下載該 runtime

``` bash
brew install bun
```

2. 下載相關依賴項

```bash
bun install
```

## 開啟後端 port

Start the local API proxy:

> 如果預設的 `port` 已經使用，請到 `.env` 裡的 `API_SERVER_PORT` 新增。

```bash
bun run dev:api
```

## 開啟前端

```bash
bun run dev:web
```

## Build

```bash
bun run build:api
bun run build:web
```

## Deploy backend to Render

This repo includes `render.yaml` for backend deployment.

1. Push this repo to GitHub.
2. In Render, create a new Blueprint and select this repository.
3. Render will use:
   - `buildCommand`: install Bun + dependencies + build backend
   - `startCommand`: run `dist/server/index.js`
   - `healthCheckPath`: `/health`
4. Set runtime env vars in Render Dashboard (from your `.env`):
   - `API_BASE_URL`
   - `API_PROD_BASE_URL`
   - `MERCHANT_SIGN`
   - `NORMAL_MERCHANT_API_TOKEN`
   - `INDIA_BANGLADESH_MERCHANT_API_TOKEN`
   - `PROD_MERCHANT_API_TOKEN`
   - `PROD_MERCHANT_API_TOKEN_INDIA_BANGLADESH`
   - and other required payout/deposit/subscription vars if your flow depends on them.

## Deploy frontend to GitHub Pages

1. Ensure your default branch is `master`.
2. Push code with `.github/workflows/deploy-pages.yml`.
3. In GitHub repository settings:
   - Go to `Settings` → `Pages`.
   - Set Source to `GitHub Actions`.
4. Push to `master` (or manually run the workflow). The workflow builds with Vite and deploys `dist` to Pages.

Notes:
- `vite.config.ts` auto-detects GitHub Actions and sets the correct `base` path from `GITHUB_REPOSITORY`.
- The workflow copies `dist/index.html` to `dist/404.html` for SPA route fallback.
- GitHub Pages build injects `VITE_API_BASE_URL=https://examine-api.onrender.com`, so production frontend requests are sent to Render instead of relative `/api`.
- The web operator now sends `X-Target-Environment: local | product` to the backend proxy so the server can switch between local and product upstream credentials per request.
