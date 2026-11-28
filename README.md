# 海外雷达 / Overseas Radar — 第一阶段开发分支

**第一阶段发布候选：云端 D1 已创建并迁移。** 保留生产 Worker `us-offer-radar-1128` 和原网站地址；Workers Builds 仍以 `main` 为生产部署分支。发布前必须通过测试，发布后核验公开 API。管理员密钥未配置时管理写入关闭。

## 第一阶段已实现（本地验证范围）

- 将原网站的 7 条公开信息、7 个来源链接及 3 个分类纳入 D1 迁移；新迁移归一化标签关系，并增加来源/分类/标签排序及可恢复归档字段。
- 建立公开资源页：从数据库读取真实统计、记录和来源；支持按分类筛选、多词本地搜索、详情查看和原始来源链接。数据库不可用时显示错误，不使用静态内容伪造结果。
- 建立服务端鉴权的内容管理接口与页面：管理员可新增/编辑公开资源，维护分类、标签和来源，调整排序，并归档/恢复资源、分类、标签和来源。归档仅隐藏，不物理删除。
- 所有管理写入均需强度格式合格的 Bearer 密钥；浏览器请求如带 Origin 则要求同源。默认没有管理员密钥，因此默认关闭写入。令牌只在当前页面内存使用，不进入 URL、localStorage 或 sessionStorage。
- 请求体大小、字段、公开链接和敏感信息模式有有限校验；前端以文本节点渲染用户内容，避免把记录当 HTML 执行。公开资源编辑接口只保存链接；V0.4 独立采集器仅请求代码内固定审核过的官方地址。

### 尚未实现 / 未验证

通用自动搜索、任意网站/RSS 添加、公开 API 采集、关键词订阅、跨来源去重、来源自动核验、正式资源历史版本、收藏、个人笔记、通知、AI 功能、PWA、多用户登录与权限角色仍未实现；V0.4 首批固定来源的 RSS、网页变化监控、定时任务、来源内去重与运行日志见文末。当前管理内容是公开信息，不是私密个人空间。

本地模拟配置仍保留。正式配置已绑定真实 D1 `overseas-radar-db`；三份迁移已在云端执行并确认 7 条资源、7 个来源、3 个分类和 21 个标签。尚未完成备份恢复演练、生产管理员密钥配置、可靠的分布式限流或完整生产安全评估。原生产 Worker 版本可用于回滚；数据库内容仍需独立备份。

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

当前是单一共享 Bearer 密钥的基础管理方式，不是用户账户、角色管理或真正的私密后台；生产密钥尚需所有者在 Cloudflare Worker Settings → Variables and Secrets 中新增名为 `ADMIN_TOKEN` 的 Secret，使用随机且至少 32 字符的字母数字、下划线或连字符值。不要提交到 Git 或发送到聊天。没有可靠的跨实例限流/配额，尚未完成生产环境日志策略、备份恢复和安全评估。后续功能上线前必须重新评估这些风险。

## 构建、部署与费用

`npm run phase1:dry-run` 使用本地配置检查打包，不上传 Worker；它不是生产部署验证。`npm run deploy` 是真实 Cloudflare 部署命令。正式部署采用原有 Workers Builds（`main`），先运行 `npm test`；禁止部署本地占位配置。首次迁移已在远端执行，后续新增迁移须在部署前单独审查和执行。生产发布后的状态以 Cloudflare 构建结果及实际 API 检查为准。未开通任何额外收费搜索或 AI 服务；实际账户套餐与用量以 Cloudflare 账单为准。

## V0.4 情报雷达（第一批来源）

新增 `/radar.html` 管理页及 `/api/admin/radar` 系列接口，使用既有 ADMIN_TOKEN。`0004_radar.sql` 必须先迁移。Cron 每小时 17 分检查到期来源，各来源通常间隔 6 小时，失败指数退避；仅允许代码中两个固定官方 HTTPS 地址，拒绝重定向、限制响应 1 MiB 和超时 12 秒。RSS 每次最多读取 20 条同源链接，URL 指纹去重；IRS 页面首次保存文本指纹作为基线，之后仅生成变化待审提示。网页动态内容可能产生误报，RSS 解析仅支持基本 RSS item 格式。管理员可暂停/恢复、触发到期检查、标记审核或忽略。审核不自动发布，正式记录仍由管理员手工录入。尚不支持任意 URL、Atom、全文比对、历史快照、通用自动搜索。无新增收费 API。生产密钥由所有者在 Cloudflare Variables and Secrets 设置，不写入 Git。部署前先应用 0004，验证测试及云端日志。

## V0.5 主动信息发现

`/discovery.html` 管理页提供关键词订阅、分类、暂停/启用、到期搜索、候选审核及日志。新增迁移 0005。联邦公报公开 API 无需密钥，每次定时运行最多查询一个到期关键词，间隔 12 小时、失败退避，查询最近 30 天最多 20 条结果；关键词最多 30 个（超过 12 个时轮询可能延迟）。仅允许固定 HTTPS API 地址、拒绝重定向并限制响应；禁止私人资料作为关键词。按文档号与 URL 去重，一条文档关联多个关键词及分类。默认三个公开主题。增加两个可选官方监控来源，默认暂停。此版本是政策文档主动检索，不是全网商业优惠搜索；不自动发布或验证法律效力。管理后台依然使用原 ADMIN_TOKEN Secret，不进入 GitHub。`keep_vars` 保留现有控制台变量；部署后检查加密绑定。\n
## V0.6 信息质量中心

新增 `/quality.html`、0006 数据库迁移和自动核验状态。历史版本由 SQLite 触发器记录基线、创建和字段变化；不追溯迁移前的修改。公开资源显示人工核验状态和有效期，编辑后需复核。每小时最多 HEAD 检查一条到期正式来源，每条间隔24小时，严格固定 URL 白名单，拒绝重定向；HTTP 成功仅代表可访问，不代表优惠有效。未列入白名单的来源需人工核验。支持补充人工来源证据、按相同链接合并候选、填写完整正式记录并确认发布；不做语义去重、不自动交叉核验、不自动发布。同一候选链接仅能转入一次；同链接其他优惠可由管理员手工录入。管理员密钥保留原配置。未接入全网商业搜索或付费 API。

## V0.7 私人资源库

`/personal.html` 使用已有 ADMIN_TOKEN 单管理员授权；私人数据存储在单独 D1 `overseas-radar-private`，绑定 PRIVATE_DB，迁移位于 `private-migrations/0001_personal.sql`。公共 API 不读取该绑定，采集与 AI 不读取私人资料。支持收藏正式资源或候选情报、收藏夹增改删（删除移动到默认夹）、备注与追踪状态、独立笔记增改删、主动勾选保存搜索历史（最近100条，可删除或清空）、选择2–4个收藏正式资源对比收藏时金额与条款、Markdown 下载。私人搜索只筛选最近最多300条正式资源和各100条情报，并非互联网搜索。令牌仅内存保留，退出清除页面数据，私人接口禁止缓存。单管理员模式不是多用户或端到端加密；拥有 Cloudflare 账户权限或管理员密钥者可访问，删除可能仍存在于备份保留期。勿保存证件号、银行卡号、密码、验证码等敏感凭据；导出的 Markdown 含私人资料，不得公开。私人数据库独立备份尚未自动化。未开通付费服务；D1 用量遵循当前账户套餐。

## V0.7.1 统一工作区外观

五个页面共用 workspace.css / workspace.js：中性色、桌面侧栏、手机折叠菜单、统一三态外观切换、首页搜索入口、子页功能跳转。仅在本地浏览器保存 `overseas-radar-theme` 外观偏好，管理员密钥、私人资料和搜索内容不通过该脚本持久化。保持原 API、数据表、Cloudflare 绑定和原有表单 ID。使用 ChatGPT 视觉风格作为参考，不是 ChatGPT 官方产品。

## V0.8 消息中心

`/notifications.html` 使用统一工作区样式及原 ADMIN_TOKEN，消息、通知规则、运行/发送记录存储在 PRIVATE_DB，迁移 `private-migrations/0002_notifications.sql`。独立 Cron 分别在每小时 07 分采集、17 分通知、27 分搜索、37 分链接检查；使用唯一事件键去重。新增/变更扫描最近七天（每轮最多 300 条候选、100 条版本），到期提醒仅依据管理员填写的有效期（1–30 天，每轮最多100条），来源异常按日去重。日报统计前一北京时间自然日，周一生成前一自然周周报（08:17 后首次成功执行）。日报为真实计数，不是 AI 摘要。消息显示最近200条。标题关键词/分类筛选仅影响新增与修改通知。外部推送默认关闭：Telegram 需 TELEGRAM_BOT_TOKEN、TELEGRAM_CHAT_ID；Resend 需 RESEND_API_KEY、NOTIFY_EMAIL_FROM、NOTIFY_EMAIL_TO（已验证发件域/可用发件地址及收件地址）。在运行时 Secret 中配置后由管理员主动启用；外部只发送固定提醒及站内链接，不含私人笔记、搜索、关键词或情报正文。每渠道每天至多一次，不自动重试未确认请求，服务商接收不等于最终送达。未创建外部账户、未绑定真实凭据、未开通收费服务。当前未实现浏览器 Web Push 或通知历史分页。
