# 海外雷达恢复审查单 · 2026-12-24

开发已冻结，生产保持休眠。本审查单供将来恢复时参考。恢复开发不代表恢复生产，生产步骤需分阶段取得所有者确认。站点入口、预览链接、Cron 和 Workers Builds 各自独立。保留的旧版本和迁移编号需现场复核。

## 环境与复现

| 用途 | 入口及绑定 | 写入范围 |
| --- | --- | --- |
| 日常开发 | `npm run local:init` 后 `npm run dev`，127.0.0.1，wrangler.sandbox.toml | .wrangler/sandbox，两个虚构 ID |
| 自动验证 | `npm test`、`npm run test:restore`、`npm run test:browser` | 内存 SQLite、系统临时目录中的本地 D1、.wrangler/browser-随机值，互不复用 |
| 历史 phase1 | wrangler.local.toml 只有 DB | 只用于历史回归 |
| 休眠生产 | wrangler.toml，原 Worker、两库、AI，keep_vars 开启 | workers.dev 与预览关闭，Cron 为空。dry-run 仅构建 |
| 活动生产 | wrangler.active.toml | 入口、预览和一条组合 Cron 均启用。切换配置有独立审查步骤 |

Node 24 配合 npm，先运行 `npm ci`。浏览器需先 `npx playwright install chromium webkit`，Linux 新环境可用 `npx playwright install --with-deps chromium webkit`。Playwright 独占本地 8792，每轮使用全新双库。设置环境变量 RADAR_SCREENSHOTS 为已存在的仓库外目录即可保存实际截图。结束测试后可清理本轮生成的 .wrangler/browser-* 目录，保留日常开发库。

本地虚构登录值为 `synthetic-only-administrator-token-0000`，任何真实环境都禁止复用。入口 scripts/sandbox.mjs 仅接受回环主机，逐项构造绑定，覆盖 AI、Brave、邮件、Telegram、RSS、页面、HEAD 和政策文档访问，未接入真实服务。站外链接和系统中心的浏览器搜索仍是外部跳转，测试无需点击。不要将开发入口部署到公网。管理员 Bearer 仅存当前页内存，切页和返回需要重新登录。离线只缓存离线页、重连脚本、共享 CSS 和 SVG。每次改变离线资源时递增缓存版本并同步断言。

目前已建立[独立云端测试环境](STAGING.md)。模拟服务无法验证长期用量、跨机房行为或真实第三方接受率。后续如需重建，单独创建测试 Worker 与两套空 D1，先核对其 ID 与生产完全不同，关闭定时、预览和自动构建，使用访问控制、独立测试凭据及合成资料。不要用生产配置或生命周期脚本指向测试资源。

## 预算与调度

公开 GitHub 仓库不会增加 Cloudflare 额度。GitHub Actions 在 PR 上消耗 CI 分钟，执行安装、Node 测试及 dry-run。Workers Builds 是另一个构建与部署系统，单独看构建分钟与部署版本。Workers 关注请求、CPU、异常及外部子请求。D1 关注各库读取行、写入行、索引、存储量与查询耗时。AI 看模型、推理和账户用量，Brave、Resend 与 Telegram 的服务限制分别核对。任何新增付费、渠道或自动 AI 日报都需单独确认。

活动配置每小时五次调度，每天 120 次，每项 24 次。下列估算按正常 Cron 计算，手动执行会增加用量。检查系统中心的执行序号、起止时间及结果，同时看模块日志。十分钟租约，过期后下一次接管时记录 timeout，未接管前旧记录可能仍显示 running。新旧执行通过租约 ID 区分。来源和质量检查先占用 10 分钟，正常完成再设置常规间隔。外部抓取返回后复核持有者，增加按任务主键读取的次数。租约检查与两库写入之间没有分布式事务，已提交的业务写入与外部动作无法靠租约撤销。

| UTC 分钟 | 任务 | 每轮工作、观察与缺口 |
| --- | --- | --- |
| 07 | radar | 至多 3 个到期来源，常规间隔 6 小时，5 个启用来源正常约 20 次抓取/天。RSS 最多 20 项，页面仅指纹。失败退避 1 至 24 小时，休眠时的页面中间版本无法重建 |
| 17 | notifications | 两类新情报及变更回看 7 天，按时间与 ID 续扫，各流每轮最多 400 条，另查到期和健康；每批最多 100 条 JSON 绑定写入。站内按事件键唯一，跨来源同 URL 仍保留两份证据。积压看 backlog。北京时间 08 点后日报、周一周报，仅生成最近周期 |
| 27 | discovery | 默认每轮 2 个到期关键词，各 1 页 20 条，最多约 48 个查询、960 个原始结果/日。固定查询截止日期，30 天回看，下一页 60 秒后到期，正常结束后 12 小时重查。源站修订和休眠前的更老数据可能缺失 |
| 37 | quality | 每轮至多 1 条，24 小时间隔，固定 URL 白名单，HEAD 禁跟随跳转。只能反映检查当时可达性 |
| 47 | intelligence | 每轮至多 1 份政策资料，最多元数据和正文两次抓取。失败 1 天后可重试。无法获取时区分摘要、截断、缺失。AI 日报开关默认关闭 |

- `DISCOVERY_BATCH`、`DISCOVERY_PAGE_SIZE`、`DISCOVERY_TIMEOUT_MS` 的默认值依次为 2、20、15000，上限为 4、40、30000。参考 .env.example。本地可用 Wrangler --var，生产用非秘密运行时变量。轮次限时控制新请求和抓取，单次抓取最多 12 秒，D1 提交可能略超时。失败保留页码和批大小，退避 1 至 24 小时。文档号/URL 去重，关键词关联独立。连续失败、跳过、待审、已扫描/总量、下一页及下次时间见发现页。总量缺失显示未知。上游数据会变动，分页不构成快照。
- 每日 UTC 共享 AI 5 次、Brave 10 次，原子预占，失败也计数。AI 的资料池仍限 300 条正式资料及每类最近 100 个候选，回答标注依据，需人工复核。外发按北京时间每渠道每天一个提醒键，配置密钥且规则主动启用才发送。私人库将 queued 外发登记、事件和续扫游标放入同一个 batch，发送前按当日键和渠道开关领取。未领取的旧日登记不跨日补发。仅明确 429 同日一小时后可再试一次，其他拒绝人工处理。网络超时、5xx、异常响应及中断残留的 sending 不重发。accepted 只表示服务商接收。审计表 delivery_attempts 不存正文或凭据。queued、cancelled 占一个登记序号，不能作为已调用服务商的次数。批处理减少调用往返，预算仍需统计各语句读写的行和索引。
- 7 条种子资源首页四个 API 的本地未压缩 JSON 分别为 4235、1796、860、175 字节，共 7066 字节。无缓存时为 3 个目录查询加每 50 条资源 1 个查询，标签关联也产生行读取。仅无 Cookie、无授权、无查询串且单页的公开资源列表可缓存 30 秒。首页用 nextCursor 按 (sort_order,id) 命中 public_order 索引，旧客户端仍可传 page，两参数互斥。归档之前的条目不会跳过下一条，新插入或重新排序仍需刷新。首页取全量分页后在浏览器搜索，搜索词不上传，详情可单独刷新。管理员、私人响应及错误保持 no-store。管理列表每页 25，列表名加 Page、Filter，通知另有 kind、unread。质量候选常规分页用窗口计数，其他列表总数与页数据分别查询，发生并发变更时刷新确认。大数据集关注深分页、计数与候选 URL 去重排序的行读取。
- 建议上线后首小时检查五项，24 小时后对照用量及积压。连续两次失败、超过两小时未调度、积压连续一天上升或接近账户预算时先暂停异常来源、缩小批量或关闭 Cron，调查后再恢复。外部限流、登录尝试和公开流量需看真实账户指标，本轮没有配置跨实例登录限流。公开前核对已有边缘规则，对管理路径和异常公共请求设置符合套餐的保护。

## 受控来源维护

新增三个默认关闭的固定页面监控。白名单、正文标记、页面指纹与失败处理在 src/radar.js，初始行在 migrations/0011_sources.sql，合成解析样例在 tests/stability.test.js。每个适配器仅访问固定 HTTPS 地址，拒绝跳转、非 HTML、超过 1 MiB、正文过短和缺标记页面。首次建立基线，银行与通信同时生成待审核候选，后续变化保留审核环节。启用前分别复核许可和抓取条款、静态 HTML、语言版本及动态噪声；出现 missing_marker 时暂停，人工比对官方页面后更新标记和样例。未经实测不启用。

| 来源 | 标记与用途 |
| --- | --- |
| [Chase Total Checking](https://www.chase.com/personal/checking/total-checking) | Total Checking，账户费用页面 |
| [Visible](https://www.visible.com/m/unbox/new-member/esim) | eSIM，激活步骤 |
| [IRS Topic 857](https://www.irs.gov/taxtopics/tc857) | ITIN，税务说明 |

## 生产变更顺序

1. **只读核对和备份需授权。** 记录待发布 SHA、当前版本 ID 和流量、账户、Worker、D1 双 ID、迁移、入口、路由、Cron 和 Builds 条件。用最小权限本机环境变量 CLOUDFLARE_API_TOKEN 和核准的 CLOUDFLARE_ACCOUNT_ID，执行 `npm run status`，对照 scripts/cloud-lifecycle.mjs。若不一致、出现自定义域名、其他路由或已有任务在途则停止。确认构建排除 *、所有写入口关闭，核对 auto_ai、telegram、email 仍关闭。不要打印任何 Secret。
2. **保全数据。** 仅获准后 `npm run backup` 分别导出完整 SQL；在仓库外校验 SHA-256、文件大小、schema、两份迁移清单及 quick_check。备份在 ~/.overseas-radar-backups/，明文应转移至两处加密私有存储。按每库独立空白目标恢复，核对 sqlite_schema、各表行数、foreign_key_check、收藏引用、资源版本、登录与主要查询。核验通过并由所有者确认保存后再迁移。两次 SQL 导出之间无跨库原子性，保持停写。系统中心 JSON 逐表按 rowid 翻页，不含完整 schema、索引和触发器，也不保证页间一致；仅用于逻辑核对。
3. **生产迁移另行授权。** 核对历史预期 DB 0001–0008、PRIVATE_DB 0001–0002。执行前查看 `npx wrangler d1 migrations list DB --remote -c wrangler.toml` 及 PRIVATE_DB 对应结果。只接受 DB 0009 任务历史与索引、0010 采集进度、0011 暂停来源，以及 PRIVATE_DB 0003 续扫与外发审计。依次 `npx wrangler d1 migrations apply DB --remote -c wrangler.toml` 和 `npx wrangler d1 migrations apply PRIVATE_DB --remote -c wrangler.toml`。逐库核对迁移和完整性。保留原表与业务数据，新增列有默认值或可空。失败时停止，禁止手工重放已成功的 ALTER。新代码依赖两侧迁移。
4. **部署另行授权。** 在核准提交运行 npm ci、测试、恢复演练和 dry-run 后，以休眠配置 `npm run deploy`。核对 Dashboard 版本 ID、上传 SHA 对应关系、流量、ASSETS、DB、PRIVATE_DB、AI、ADMIN_TOKEN 类型、入口与计划仍关闭。确认可回退版本，勿凭构建成功判断已生效。
5. **仅开启入口。** 确认后 `node scripts/cloud-lifecycle.mjs entry --apply`，保留预览关闭、Cron 为空和 Builds 排除。核对首页、错误凭据拒绝、授权只读、缓存边界与移动体验。测试写入继续限定在隔离环境。
6. **单独恢复调度。** 通过入口验收并确认允许既有来源联网后，执行 `node scripts/cloud-lifecycle.mjs cron --apply`，检查 7,17,27,37,47 * * * *。观察完整五个时点和各模块日志，登记休眠缺口。不要借此启用新来源、Brave、真实消息、自动 AI 日报或收费服务。
7. **最后考虑自动构建。** 两个分步命令均不改 Git 文件。保持构建排除，先审查未来 main 的工作配置。活动模板同时启用预览；若未单独确认预览，不要直接切换模板，需先调整活动模板和对应配置校验。确认完整活动状态时可用 `npm run restore -- --config-only` 生成本地差异，另开 PR。由所有者合并并核对 main 后，才手工移除 Workers Builds 的排除 *，核对触发分支、包含规则、构建 npm test、部署 npx wrangler deploy 及首个版本。旧命令 `npm run restore -- --apply` 会合并开启入口、预览和 Cron，不适合本次分步上线。
8. **回滚。** 按事先授权的应急范围先冻结自动构建、停 Cron、关闭入口，必要时用 `npm run hibernate -- --apply` 后复查。确认无在途写入，选择与新 schema 兼容的已知 Worker 版本回滚并复核路由、版本和流量。Worker 回滚不会恢复 D1。出现数据损坏时保留故障现场和新备份，先隔离恢复至一致时间点，评估两库引用及时间点之后丢失的写入，生产导入、切库或 Time Travel 再单独授权。没有独立生产备份就保持休眠。

## 实机验收（未执行）

1. iPhone Safari 竖屏和横屏、iPad 全屏及分屏打开经批准的 HTTPS 测试站。检查刘海、安全区、侧栏开关、深浅色、长标题、键盘遮挡及输入后滚动。
2. 用虚构管理员做登录失败、登录、切页、后退、退出。建两条收藏并横滑比较，编辑长笔记，下载 Markdown 和两份 JSON，在“文件”中验证后清除合成资料。
3. Safari 添加到主屏幕，冷启动，断网导航应仅出现离线提示。恢复网络检查自动重试，升级版本后再启动并核对旧缓存清理。记录设备、系统版本、构建 SHA、步骤和缺陷，截图不得包含令牌或私人内容。

参考 [D1 限制](https://developers.cloudflare.com/d1/platform/limits/)、[D1 用量](https://developers.cloudflare.com/d1/platform/pricing/)、[SQL 导出与导入](https://developers.cloudflare.com/d1/best-practices/import-export-data/)、[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[构建路径](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/)、[版本回滚](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)及 [Federal Register API](https://www.federalregister.gov/developers/documentation/api/v1)。
