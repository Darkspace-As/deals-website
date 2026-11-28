# 海外雷达 / Overseas Radar — 第一阶段开发分支

**这是开发分支上的本地可运行第一阶段，不是生产就绪版本。** 当前生产 Worker `us-offer-radar-1128`、网站地址 `https://us-offer-radar-1128.abyssinian-pulsar.workers.dev` 和 Cloudflare Workers Builds 均未改动；现有 Workers Builds 仍以 GitHub `main` 为准。本分支没有合并或部署。

## 第一阶段已实现（本地验证范围）

- 将原网站的 7 条公开信息、7 个来源链接及 3 个分类纳入 D1 迁移；新迁移归一化标签关系，并增加来源/分类/标签排序及可恢复归档字段。
- 建立公开资源页：从数据库读取真实统计、记录和来源；支持按分类筛选、多词本地搜索、详情查看和原始来源链接。数据库不可用时显示错误，不使用静态内容伪造结果。
- 建立服务端鉴权的内容管理接口与页面：管理员可新增/编辑公开资源，维护分类、标签和来源，调整排序，并归档/恢复资源、分类、标签和来源。归档仅隐藏，不物理删除。
- 所有管理写入均需强度格式合格的 Bearer 密钥；浏览器请求如带 Origin 则要求同源。默认没有管理员密钥，因此默认关闭写入。令牌只在当前页面内存使用，不进入 URL、localStorage 或 sessionStorage。
- 请求体大小、字段、公开链接和敏感信息模式有有限校验；前端以文本节点渲染用户内容，避免把记录当 HTML 执行。阶段一只保存链接，不访问或抓取链接。

### 尚未实现 / 未验证

自动搜索、网站监控、RSS/公开 API 采集、关键词订阅、定时任务、去重、来源自动核验、历史版本、运行日志、搜索引擎/互联网搜索、收藏、个人笔记、通知、AI 功能、PWA、多用户登录与权限角色都未实现；不属于本阶段完成范围。当前管理内容是公开信息，不是私密个人空间。

本分支只有本地 D1 模拟数据库，没有生产 D1 绑定；没有远端数据迁移、远端备份恢复演练、生产管理员密钥、可靠的分布式限流或完整生产安全评估。没有核实 Cloudflare 账户权限、套餐、用量或账单，因此不能声称已完成云端部署条件检查。当前 Git 基线和原 7 条页面内容可用于开发回滚；这不等于已备份 Cloudflare Worker 或任何远端存储。

## 本地开发

依赖 Node.js 和 npm。以下操作只使用本机 Wrangler 模拟器；`wrangler.local.toml` 中的 D1 ID 是占位符，禁止用该配置执行真实部署或 `--remote` 操作。

```sh
npm ci
npm test
npm run phase1:migrate:local
npm run phase1:dev:local
```

访问 Wrangler 输出的 localhost 地址。模拟 D1 数据保存在被 Git 忽略的 `.wrangler/phase1-local`。默认没有 `ADMIN_TOKEN`，写入会被拒绝。如需本地测试管理写入，可在**隔离的本地模拟器**中设置虚构测试值（不要把真实密钥放入命令、源码或 Git）：

```sh
npx wrangler dev --local --ip 127.0.0.1 --port 8787 --persist-to .wrangler/phase1-local -c wrangler.local.toml --var ADMIN_TOKEN:test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789
```

在另一个终端运行真实本地 D1 API 集成测试。它只写入合成公开测试数据，不能对生产地址运行：

```sh
TEST_ADMIN_TOKEN=test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789 node tests/local-integration.mjs
```

移动端回归使用本机 Chromium 的 320px 和 375px 移动视口模拟：

```sh
TEST_ADMIN_TOKEN=test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789 python3 tests/mobile-smoke.py
```

这是浏览器视口模拟，不等同于实体 iPhone、Safari 或其他设备/浏览器的兼容性认证。测试会在本地 D1 中增加合成资源、分类、标签和来源，不要对真实数据运行。

## 数据与 API

迁移按序执行：`0001_schema.sql` 建立分类、来源和资源表；`0002_seed.sql` 导入原有 3 类、7 来源和 7 条公开记录；`0003_manage_catalog.sql` 增加可归档记录、可排序来源和归一化标签目录，并回填既有标签关联。迁移不会联网核验来源内容。种子记录中的核验日期沿用既有页面数据，不表示本轮开发重新核验；目前没有自动来源核验。

公开只读接口：

- `GET /api/categories`、`GET /api/tags`、`GET /api/sources`：只返回未归档目录。
- `GET /api/records`、`GET /api/records/:id`：只返回未归档资源及分类、标签和原始来源链接。
- 搜索仅对当前已加载的公开数据库记录在浏览器内筛选，不上传、不记录关键词，也不是互联网搜索。

鉴权管理接口：

- `GET /api/admin/records|categories|tags|sources`：读取包括已归档条目的管理列表。
- `POST /api/records`、`PUT /api/records/:id`：新增或编辑资源。
- `POST /api/admin/records/:id/archive`：JSON `{ "archived": true|false }`，归档或恢复资源。
- `POST /api/admin/categories`、`PUT /api/admin/categories/:id`：新增、改名、排序、归档或恢复分类。
- `POST /api/admin/tags`、`PUT /api/admin/tags/:id`：新增、改名、排序、归档或恢复标签。保存资源时也可创建新标签。
- `POST /api/sources`、`PUT /api/admin/sources/:id`：新增、编辑、排序、归档或恢复来源。

管理请求使用 `Authorization: Bearer <token>`；创建/更新均采用参数化 SQL，接口不提供物理删除。分类或标签目录归档不会删除关联资源或历史数据。来源 URL 校验拒绝凭据、端口、查询串、片段、IP 字面量与本机/内部域名；本阶段不请求这些 URL。未来如增加抓取，必须另做 DNS、重定向、网络隔离及 robots/条款合规防护，当前校验不是 SSRF 防护。

## 隐私与安全边界

不得输入或保存真实 SSN、ITIN 号码、护照号码、银行账号、完整银行卡号、验证码、密码、电话号码或个人备注。自动模式拦截只能有限识别，既可能漏报也可能误拦，不能替代人工检查；成功写入的内容会公开展示。不要将管理密钥配置到前端、Git、命令行日志或公开资源。

当前是单一共享 Bearer 密钥的基础管理方式，不是用户账户、角色管理或真正的私密后台；生产密钥目前未配置。没有可靠的跨实例限流/配额，尚未完成生产环境日志策略、备份恢复和安全评估。后续功能上线前必须重新评估这些风险。

## 构建、部署与费用

`npm run phase1:dry-run` 使用本地配置检查打包，不上传 Worker；它不是生产部署验证。`npm run deploy` 是真实 Cloudflare 部署命令，本分支禁止未经所有者明确批准运行。不得合并到 `main`，因为生产 Workers Builds 会从 `main` 构建，可能替换当前静态页面。

本次开发与验收只运行本地工具，没有创建云端资源或调用收费 API；因此本地工作未产生新的 Cloudflare 资源费用。Cloudflare 账户原有费用、计划与使用量未读取，无法核实或估算其账单。生产部署前还需要由所有者确认账户权限/成本，创建并备份目标 D1，验证迁移与恢复，安全注入管理员密钥，并保留现有 Workers Builds 作为唯一部署流程。
