# 优惠雷达（美国公开优惠索引）

一个可独立运行的中文静态单页网站，用于浏览美国公开发布的通信优惠、开户奖励和 ITIN 正规资源。页面不需要 Cue、专属运行时或后端服务；所有展示数据都包含在网页源文件中。

当前线上地址（仅作参考，本仓库操作不会修改它）：<https://us-offer-radar-1128.abyssinian-pulsar.workers.dev>

## 项目内容

```text
public/index.html   完整页面：HTML、内嵌 CSS、JavaScript 和静态优惠数据
wrangler.toml       Cloudflare Workers 静态资源配置
package.json        项目名称、预览/部署命令及 Wrangler 开发依赖
package-lock.json   精确锁定的 npm 依赖版本
.gitignore          排除依赖、环境变量和本地生成文件
README.md           项目说明、运行和维护指南
```

页面是纯静态 HTML，没有框架、构建步骤、API、数据库、登录或第三方脚本。搜索与类别筛选在浏览器本地运行；页面不向服务端提交搜索内容。静态资源目录目前仅包含 `index.html`，不要把 `.env`、密钥或开发配置放进 `public/`。

## 本地运行与检查

需要 Node.js 18 或更高版本以及 npm。克隆仓库后运行：

```bash
npm ci
npm run dev
```

Wrangler 会启动本地预览并打印地址。也可以直接用浏览器打开 `public/index.html`，不安装依赖即可查看页面。

部署前可在本地做配置与资源打包检查（不会发布线上版本）：

```bash
npm run dry-run
```

## 手动部署到 Cloudflare Workers

本仓库保留原网站对应的 Wrangler Worker 名称 `us-offer-radar-1128`。部署会影响 Cloudflare 账户中的资源；本地测试、GitHub 推送和仓库设置本身都不会部署网站。

仅在明确要发布且确认 Cloudflare 登录账户、现有 Worker 名称及静态资源配置后，才按以下步骤操作：

1. 确认 Cloudflare Dashboard 中目标账户已有 `us-offer-radar-1128` Worker，且这正是准备更新的网站。若目标不存在、账户不符或绑定/环境配置不清楚，先停止；不要盲目执行部署，以免新建资源或覆盖错误目标。
2. 安装 Node.js 18+，在仓库根目录执行 `npm ci`。
3. 使用 `npx wrangler login` 登录正确的 Cloudflare 账户；不要把 API Token、密码或其他凭据写入仓库。
4. 运行 `npm run dev` 预览；运行 `npm run dry-run` 检查部署包。
5. 只有确认部署目标及其现有设置无误并获得发布授权后，才运行 `npm run deploy`。发布后检查线上页面和 Cloudflare 部署记录。

本仓库不包含 GitHub Actions、Workers Builds 连接或其他自动部署配置。任何自动部署连接都应在单独确认目标与发布规则后设置。

## 版本与后续维护

GitHub 私有仓库的默认分支 `main` 是项目正式源码来源。开始修改前先拉取最新代码：

```bash
git switch main
git pull --ff-only
```

小型且范围明确的修复可提交到 `main`；重大改动请建立独立分支，完成检查后发起 Pull Request，等待项目所有者确认再合并。每次提交使用说明具体改动的 Commit message。需要撤销已合并改动时优先使用 `git revert <commit>` 保留历史；需要恢复某个部署版本时，在 Cloudflare 部署记录中核实并回滚到目标版本。

接手维护时先阅读本文件，检查 `package.json`、`wrangler.toml` 和 `public/index.html`，再运行 `npm ci` 与 `npm run dry-run`。目前没有独立测试套件；改动后至少验证本地预览、搜索/类别筛选及所有静态资源路径。

## 安全约定

- 不提交 API Token、密码、私钥、`.env`、`.dev.vars`、Cloudflare 本地状态或个人凭据。
- `node_modules/`、`.wrangler/` 和本地构建/日志文件已由 `.gitignore` 排除；依赖以 `package-lock.json` 为准并通过 `npm ci` 安装。
- 对将发布的 `public/` 逐项检查，只放入确实需要公开访问的网站资源；绝不放入配置、凭据或备份文件。
- 修改外部链接、优惠内容或资格描述时，先核对相应官方来源，并保留必要限制说明。
- 不要把浏览器搜索词、用户资料或私密信息添加到页面遥测或第三方脚本中。
