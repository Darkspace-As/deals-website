# 运维交接与恢复开发

**2026-12-24 · 开发冻结。** 功能基线为 PR #23 合并后的 `abb0b30`。保留原测试站供双端验收，生产保持休眠。下方历次交接中的恢复授权已结束。再次启动前先看[目前进展](PROJECT_STATUS.md)和[未来计划](ROADMAP.md)。

## 实机验收清单交接

原访问码进入 `/checklist` 后，两端分别使用测试管理员令牌开启同步。未开启时沿用标签页草稿。保留现有测试站与私库 lab_checklist，待两端同步成功并分别确认后统一导出。旧版页面需在原标签页刷新，设备识别可手动修正。首个新版写入后，避免直接回退到只识别布尔值的旧接口。测试站升级、回滚、写入限制和检查命令见[隔离测试说明](STAGING.md)。

日常复核已部署的测试站时，用 `node scripts/checklist-sync-check.mjs <测试Worker名称>` 验证同步读取和退出。该脚本的云端模式会拦截浏览器对清单的写入，自动保存、并发及断网重试请在全新本地隔离站复测，避免混入所有者的验收数据。

## 2026-12-24 · 隔离环境

当前测试站保留首次部署的资源和地址，独立入口已更新。见[测试手册](STAGING.md)。地址与两项访问凭据单独交付。现有站点的 LAB_UNTIL 为 `device-acceptance`。不设固定截止日期，等所有者确认两台设备均已验收，再手动关闭入口。保留双库和凭据，清理另行确认。切勿用生产生命周期脚本操作测试站。

## RC1 合并后交接

main 已合并 PR #16，代码基线为 e228a52。先核对[上线准备清单](RC1_CHECKLIST.md)，再按已获授权的阶段查阅 [RECOVERY.md](RECOVERY.md)。云端现状待授权核实。历史休眠记录和代码合并均不能代替上线审批。

## PR #16 复查交接

用 `npm run test:restore` 从旧版合成双库演练升级，禁止把真实数据放进测试目录。生产模板、绑定或迁移目录调整后需同步复核 scripts/cloud-lifecycle.mjs 的结构校验与测试。脚本会拒绝未审查的配置变化。

任务被接管时旧请求可能返回 superseded。先核对 system_runs 的执行号，再核对模块日志。通知 queued 仍未发出，当天可继续领取。cancelled 表示关闭渠道撤销了排队项。sending 的外部结果可能不确定，禁止手动清除去重键重发。两库之间和第三方服务之间没有跨系统事务。

## 2026-12-24 早期交接记录

当时已恢复开发。先读 [恢复审查单](RECOVERY.md) 和 [开发约定](../AGENTS.md)。按 README 的 Node 24 命令复现本地双库。旧 phase1 和下文历史命令均不能作为当前完整环境。合并和生产操作分开审批。

新迁移 DB 0009–0011 及 PRIVATE_DB 0003 必须先于新 Worker。日常查看 system_jobs、system_runs、各模块 runs、notification_cursors 与 delivery_attempts。处理中断后先查租约和渠道状态，未知的外发不能盲目重试。采集按关键词固定窗口续跑。复核暂停来源、时效缺口及第三方预算后再放行 Cron。入口、Cron、预览及 Workers Builds 可各自保持关闭。

## 2026-12-03 历史交接

---

> 2026-12-03 封存。当前开发及云端业务均暂停；原资源完整保留。最新操作以 [HIBERNATION.md](HIBERNATION.md) 为准。本文仅记录非秘密配置与操作指引。

## 入口及代码布局

- GitHub：<https://github.com/Darkspace-As/deals-website>；main为生产分支。
- 网站：<https://us-offer-radar-1128.abyssinian-pulsar.workers.dev>；[系统中心](https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/system.html)。
- Cloudflare：Worker us-offer-radar-1128；公开D1 overseas-radar-db、私人D1 overseas-radar-private，实际ID见 wrangler.toml。
- src/index.js：API入口、鉴权、公开资源及调度；radar.js、discovery.js、quality.js、personal.js、notifications.js、assistant.js、intelligence.js、system.js 分别对应业务模块。
- public/：八个页面、对应UI脚本、workspace.css/js、PWA manifest/sw.js及_headers。
- migrations/：公开库0001–0008；private-migrations/：私人库0001–0002。
- tests/：Node测试、SQLite模拟及部分本地浏览器脚本；scripts/pwa-icons.mjs构建图标。
- docs/：状态、路线、交接、日志及原始开发历史。先阅读 PROJECT_STATUS.md 和 ROADMAP.md；历史文档不作为当前配置事实。

## 配置与任务

| 项目 | 当前值或约束 |
| --- | --- |
| ADMIN_TOKEN | Cloudflare运行时Secret，已配置；不记录值、不放入Workers Builds构建变量或Git |
| DB / PRIVATE_DB | 独立D1绑定 |
| ASSETS | public静态资源，/api/* 先进入Worker |
| AI | Workers AI；当前Gemma 4 26B A4B，需复查模型目录及额度 |
| keep_vars | true，保留已有控制台变量；每次部署仍需核对Secret |
| BRAVE_SEARCH_API_KEY | 可选，未绑定 |
| TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID | 可选，未绑定 |
| RESEND_API_KEY / NOTIFY_EMAIL_FROM / NOTIFY_EMAIL_TO | 可选，未绑定 |
| Cron | 7,17,27,37,47 * * * *，按UTC分钟分派 |

每小时07分监控、17分通知、27分搜索、37分链接检查、47分正文提取及可选AI日报。UTC+8自然日的日报08:17后生成，周报周一08:17后生成。任务到期规则仍由各模块控制，不代表每小时都重新抓取所有来源。系统中心可手动触发到期任务；自动AI日报默认关闭。

## 封存期间

网站入口与Cron已关闭，原管理员密钥保留。不要为了封存删除Worker、D1、GitHub构建连接或密钥。不要打开外部推送、AI日报或收费服务。若需要恢复服务、彻底删除资源或归档GitHub仓库本身，应由所有者另行明确决定。没有新增后台维护承诺或定期检查自动化。

## 恢复开发步骤

1. 先阅读 [HIBERNATION.md](HIBERNATION.md)，明确恢复网站与Cron，再读取状态快照与路线图。核对当前main是否仍与预期一致，检查开放PR、最新构建结果和生产版本流量。检查Cloudflare账户授权及用量，确认五个逻辑任务日志无长时间停滞。
2. 查询两库迁移和完整性，查看真实数据数量、来源失败及内容覆盖。确认管理员Secret存在（不取值），外部开关、AI模型及套餐。旧快照仅供比较。
3. 本地使用支持node:sqlite的Node.js（推荐22.13+）：
   ```bash
   npm ci
   npm test
   npx wrangler d1 migrations apply DB --local
   npx wrangler d1 migrations apply PRIVATE_DB --local
   npm run dev
   ```
   不加--remote；使用本地虚构密钥与模拟AI。旧phase1本地配置只用于历史测试，不能替代完整两库环境。
4. 优先按ROADMAP P0逐项验收。新分支修改、测试通过再合并；生产迁移先审查、备份并记录顺序。对未知真实服务，不以模拟成功替代真实验收。
5. Workers Builds使用main、npm test及wrangler deploy。确认最新构建成功、正确commit、部署版本及流量；核对ADMIN_TOKEN、两个D1、AI及Cron，打开首页/系统中心并测试未授权拒绝。
6. 更新状态和日志。稳定版需单独验收、明确版本号与Release，不能凭package.json的1.0.0认定产品已稳定。

## 故障排查与恢复

- 登录失败：检查运行时而非构建时ADMIN_TOKEN、Secret类型、是否部署到生产，避免截图泄漏真实值；泄漏应轮换。
- 任务不更新：看system_jobs最近开始/完成/结果、对应业务日志及Cloudflare Cron注册。核对合并表达式与scheduledTime分发、D1/Workers额度；勿仅凭Cron已注册判定成功。
- 数据异常：先只读检查迁移与quick_check，确认是否存在备份。站内JSON是分页逻辑导出，不是事务一致快照。完整SQL从D1导出，签名链接短时有效，下载后加密存放；私人资料不进GitHub。
- AI失败：检查绑定、模型是否退役、当日UTC额度、真实REST与站内返回结构。历史Llama模型已退役，不恢复该旧配置；新模型也需核实。
- 搜索/通知失败：确认外部配置、规则、授权及供应商额度；不要无条件重试或泄漏Token。
- 回滚：先查看当前生产版本与最近成功构建，选择与现有D1 schema兼容的已知版本。封存前业务版本为bb72796b-9a5a-45ec-80a4-81f3115360fa（不是未来永久回滚目标）。Worker回滚不回滚数据库；D1恢复必须另行确认、先备份并在隔离库演练，避免覆盖正常用户数据。

## 最后提醒

RC1真实运行显著改善，但仍有授权端到端、iPhone实机、外部服务、完整安全审计及独立备份等验收缺口。恢复时不要从V0.1重新开发，也不要将所有路线图事项无条件宣称完成。
