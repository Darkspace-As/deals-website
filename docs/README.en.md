# Overseas Radar

Find banking offers, mobile plans, eSIMs and tax updates. Check the original sources, compare options and keep private notes in a single-admin workspace.

**Development is frozen. Production remains offline.** [Progress](PROJECT_STATUS.md) · [Roadmap](ROADMAP.md) · [简体中文](../README.md)

## Run locally

Install Git and Node.js 24. The sandbox uses two local databases and mock services. No Cloudflare account or live credentials are required.

```bash
git clone https://github.com/Darkspace-As/deals-website.git
cd deals-website
npm ci
npm run local:init
npm run dev
```

Open the address printed in the terminal, usually [http://127.0.0.1:8787](http://127.0.0.1:8787). Run `npm run dev` in the same directory next time. Press `Ctrl+C` to stop.

## Try the workspace

1. Search for `eSIM` on the public home page. Filter by category and check prices and conditions at the source.
2. Open **我的资源库** (My Library). Enter the local demo token `synthetic-only-administrator-token-0000` and select **登录私人空间**. Search for `eSIM` under **搜索与收藏** and select **收藏**. Clear the search, run it again and save a second catalog entry.
3. Compare two to four saved catalog entries, write a private note and select **导出 Markdown** to save a copy.

Sign in again when changing workspaces. Use fictional details and keep exports private. Invited testers can follow the [iPhone and iPad guide](STAGING.md) in Chinese.
