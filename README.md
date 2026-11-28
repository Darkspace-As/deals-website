# 优惠雷达 / 海外雷达：第一阶段开发分支

**此分支是本地可运行的纵向切片，不是生产就绪版本。不要直接合并到 `main` 或部署。** 现有生产 Worker、网站地址和 Cloudflare Workers Builds 均未因本分支改变。生产主分支仍以 GitHub `main` 为准，Workers Builds 监听 `main`，分支预览关闭。

## 已实现与边界

使用 Cloudflare Workers + D1 本地模拟器：数据表中的公开记录、分类和来源，7 条原页面信息及原始来源链接迁移，列表、分类筛选、浏览器本地搜索、详情、来源链接、管理员新增/编辑信息及新增来源。全部写入接口需要服务端 Bearer 鉴权，默认没有管理员密钥时写入口关闭。新增内容是公开内容，不是私人空间。

仅做本地演示，不提供个人备注、收藏、搜索历史、附件、联网采集、监控、定时任务、AI、来源自动核验、历史版本、分类编辑、去重、删除、搜索服务、生产数据库或用户账户系统。后台来源仅支持新增与列出，暂不支持编辑/归档。尚未实现可信的分布式限流、细粒度权限、全面敏感信息拦截或生产备份/恢复，绝不可作为生产环境安全验收完成。验证日期只反映原网页记录的历史日期，不表示重新核实。

## 快速开始：只用本机

依赖 Node.js 和 npm，所有命令在仓库根目录执行。`wrangler.local.toml` 的数据库 ID 是无效占位符，仅供本地模拟，**禁止用这个配置文件执行真正部署或任何 `--remote` 操作**。

```sh
npm ci
npm test
npm run phase1:migrate:local
npm run phase1:dev:local
```

命令将 D1 模拟数据保存在被 Git 忽略的 `.wrangler/phase1-local`；访问 Wrangler 输出的本地地址。默认未设置 `ADMIN_TOKEN`，因此写入会被拒绝。若需要在本机测试写入，使用一个仅用于本地、公开的虚构测试值启动（不要将任何真实密钥填入命令或 Git）：

```sh
npx wrangler dev --local --ip 127.0.0.1 --port 8787 --persist-to .wrangler/phase1-local -c wrangler.local.toml --var ADMIN_TOKEN:test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789
```

在另一终端测试本地写入（会在本地数据库增加合成测试记录和来源，绝不可用于生产）：

```sh
TEST_ADMIN_TOKEN=test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789 node tests/local-integration.mjs
npm run phase1:dry-run
```

`phase1:dry-run` 只检查打包，不上传，也不是生产部署或云端资源测试。原有 `wrangler.toml` 仍是当前生产静态站点配置；生产 Workers Builds 设置未改，原本的 `npm run deploy` 是真实部署命令，未经所有者批准不要运行。勿因本地切片存在就将分支合并到 `main`，否则静态资源可能替换生产页面。

移动端回归测试可选运行 `TEST_ADMIN_TOKEN=test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789 python3 tests/mobile-smoke.py`，需要 Python Playwright 和本机 Chromium（默认 `/usr/bin/chromium`，可通过 `CHROMIUM_PATH` 指定）。该脚本会编辑本地测试数据库中的合成记录，**不要对真实数据运行**；测试地址只能是 `127.0.0.1`，可通过 `TEST_LOCAL_PORT` 为集成测试和移动端测试指定隔离服务器端口。移动端自动测试覆盖 320px、375px Chromium 模拟视口，并非真实手机或其他浏览器兼容性验收。

## 数据与 API

迁移按序为 `migrations/0001_schema.sql`（分类、来源、记录和索引）及 `migrations/0002_seed.sql`（原始 3 分类、7 来源、7 记录），迁移不会联网核验。来源 URL 禁止用户名、端口、IP 字面量、本地/内部域、查询串和片段；本阶段只保存链接，**不抓取链接**，不能把当前校验当成未来网络抓取的 SSRF 防线，若未来引入抓取需单独处理 DNS、重定向及网络隔离。

- `GET /api/categories`、`GET /api/records`、`GET /api/records/:id`、`GET /api/sources`：公开只读。
- `POST /api/records`、`PUT /api/records/:id`、`POST /api/sources`：需 `Authorization: Bearer` 管理员密钥；存在 Origin 时必须与服务端地址严格相同；无 Origin 的非浏览器客户端仍必须通过 Bearer 鉴权。密钥缺失、长度不足或字符不符合要求时禁止写入；代码无法检测实际熵，生产必须单独配置高熵密钥。记录字段为 `title`, `provider`, `category_id`, `summary`, `amount`, `details`, `source_url`, `tags`（字符串数组）, `verified_at`（日期）。来源字段为 `name`, `url`。未开放其他写入方法。
- 搜索在当前页面中进行，不提交或记录搜索词；没有历史或个人备注表。管理令牌仅存放在当前页面内存，刷新/关闭丢失。应用代码不主动记录令牌或请求体；上线前仍应检查平台日志配置。
- 用户不得输入实际 SSN、ITIN、护照、电话号码、卡号、银行账户、验证码、密码或任何个人资料。后端仅提供有限格式拦截（含部分护照、分隔的号码和编码链接），既可能漏报，也可能误拦公开内容；数据一经保存即公开，并无审核队列，也不会重新检查现有数据库。请在提交前人工审核每条内容，自动过滤绝不能保证隐私安全。

## 管理员密钥配置原则

当前只使用公开的虚构本地测试令牌。日后若获准上线，应由所有者使用可信的密码管理器生成不少于 32 个随机字节、符合 `[A-Za-z0-9_-]` 格式的独立密钥，并通过 Cloudflare 的安全 Secrets 交互方式注入正确的 Worker；不要把真实密钥放进代码、Git、静态文件、命令行参数、日志或聊天，也不要复用测试令牌。保存前核对目标 Worker 和单一 Workers Builds 流程；密钥泄漏应立即禁用写入并轮换，同时检查潜在公开内容和日志。密钥的实际生成、注入、轮换及访问/日志策略目前都未配置或验证，执行这些生产操作需要所有者另行批准。

## 备份、回滚和上线门槛

修改前应核实最新 `main` 并备份当前生产源码、Worker 配置和所有相关存储。当前阶段备份了基线 Git 历史和公开首页，未操作既有远端数据。若将来存在 D1/KV/R2 数据，先盘点并备份、验证恢复方案，绝不覆盖或删除未备份的数据。Cloudflare Free D1 官方限额以实际账户和 [官方定价](https://developers.cloudflare.com/d1/platform/pricing/) 为准。

上线前至少：确认账户实际套餐、使用量与费用；在授权范围内创建单独 D1 并验证迁移、备份恢复；补齐限流、防滥用、敏感数据审查及安全评估；由所有者通过安全 Secrets 方式配置单独的高熵管理员密钥，不写仓库/公开资源；完善测试和现有 Workers Builds 的单一部署门禁；完成移动端、故障及回滚演练；所有者明确确认后才考虑合并、修改 Worker 或部署。当前分支无生产 D1 UUID，禁止把本地占位 ID 当成真实绑定。
