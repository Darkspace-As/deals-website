# 云端休眠与快速恢复 / Hibernation

**2026-12-24 更新。** 开发已冻结，现有独立测试站保留供实机验收。生产继续休眠，以下为 12 月 3 日历史状态和旧版组合命令。新版本先按 [恢复审查单](RECOVERY.md) 保存两库备份、审查迁移、核对部署，再分别确认入口、Cron、预览及构建。不要直接按旧组合流程上线。

---

> 2026-12-03，V1.0 RC1。所有者已明确要求暂停开发及生产运行。本文优先于此前“线上继续运行”的阶段性封存记录。源代码、应用、数据库与运行时 Secret 保留，未设置 GitHub Archived 只读状态。

## 当前实际状态

Cloudflare API 已确认：workers.dev enabled=false、previews_enabled=false、schedules=[]。Workers Builds 原生产触发器保留，path_includes=["*"]、path_excludes=["*"]；分支仍为 main。未发现自定义域名，账户无 Zone 路由。原 Worker us-offer-radar-1128、ASSETS、DB、PRIVATE_DB、AI、ADMIN_TOKEN（secret_text）仍保留。休眠不会撤销账户付费订阅，也不释放 Worker 或 D1 名额；两个数据库休眠前文件大小合计804 KiB。Cron 原每天120次触发，停止配置最长可能约15分钟传播，已在途任务可能结束后才停止。未运行长期监测。

默认 wrangler.toml 设置 workers_dev=false、preview_urls=false、crons=[]；wrangler.active.toml 保留正常运行配置（与休眠配置仅三项不同）。手动部署默认不会开启入口或定时任务。普通 Git push 被排除，但 Cloudflare 文档说明空提交或极大批量变更可能绕过 watch-path 过滤；不要在休眠期手动触发构建、推送大量提交或启用新入口。保持原应用和连接比删除后重建更容易恢复。

## 数据备份（重要）

两个数据库均已成功执行 PRAGMA quick_check（ok）及 D1 完整 SQL 导出，包含表结构和数据。
- public: 24张非sqlite内部表，导出文件 e23141a6-dd24-449e-abbb-658710e96a72-0000022c-00000000-00005136-e23c2f3c919af94a03eff6b9c56f7d53.sql，bookmark 0000022c-00000000-00005136-e23c2f3c919af94a03eff6b9c56f7d53。
- private: 10张非sqlite内部表，导出文件 d971051f-469e-4783-9f36-66f9174982b9-00000077-00000000-00005136-e2c5179dfdc3022d4f1df05d887cc16b.sql，bookmark 00000077-00000000-00005136-e2c5179dfdc3022d4f1df05d887cc16b。
- 签名URL仅短时有效，不写入仓库。当前工具环境无法下载导出文件；所有者需保存聊天中提供的文件链接，或按下述方法重新生成。没有独立落盘的证据、SQL文件校验和或生产数据恢复演练，不将此标记为完成独立备份。
- 建议在自己设备和另一处加密私人存储分别保存。不得提交任何SQL数据、私人JSON、真实Token或签名链接。Cloudflare Time Travel 仅有有限保留期，并非永久备份。未启用R2或其他收费服务。

## 一键命令（电脑端）

需要 Node.js 22.13+、npm、原账户具有适当权限的 Cloudflare API Token（Workers Scripts Read/Edit、Workers Builds Read/Edit、D1 Read/导出等按API权限要求配置；恢复前核对官方文档）。API token 通过本机环境变量 CLOUDFLARE_API_TOKEN 注入，不能用 ADMIN_TOKEN 替代。脚本固定原项目账户/Worker/数据库及构建触发器，检测资源变动或自定义域名时拒绝继续；不自动删除、迁移、导入、轮换密钥或调用 AI。

```bash
npm ci
npm run status
npm run backup
# 显式恢复现有已部署版本（不重新部署、不覆盖数据库）
npm run restore -- --apply
# 再次休眠
npm run hibernate -- --apply
```

status只读；backup通过Wrangler分别导出两个库，保存到本机 ~/.overseas-radar-backups/时间戳/，生成SHA-256清单，文件不在仓库内。注意文件为明文SQL，立即移到加密存储，核验哈希及隔离恢复。备份操作有一次性读取用量，不自动定期运行。hibernate/restore 不加 --apply 不修改生产；--config-only 仅在本地切换配置。执行后将 wrangler.toml 的相应状态提交main，防止后续部署覆盖云端设置。restore 保持自动构建排除规则，需确认 active 配置已提交 main 后再清除排除规则。脚本不保证多步 API 原子性，如遇中途错误使用status与控制台核对，重复同一命令可恢复所需状态。不要在休眠期执行 restore 以测试脚本。

## iPhone/iPad 控制台恢复（无需电脑）

1. Cloudflare Dashboard → Workers & Pages → us-offer-radar-1128 → Settings，进入 Domains & Routes，开启 workers.dev 和 Preview/Version URLs。
2. Settings → Triggers / Cron，添加原表达式：7,17,27,37,47 * * * *（每小时UTC的07、17、27、37、47分执行五个逻辑任务）。
3. 打开原网址 https://us-offer-radar-1128.abyssinian-pulsar.workers.dev ，确认公开资源加载；登录系统中心检查两个库、任务和 AI。管理员密钥仍为原来的 Secret，如失效应在控制台重新配置。
4. 若继续代码开发：在 GitHub 将 wrangler.active.toml 的内容复制到 wrangler.toml 并提交 main。然后在 Cloudflare Settings → Builds → Build watch paths，删除排除路径 "*"，保留包含路径 "*"、生产分支 main、构建 npm test、部署 npx wrangler deploy。确认最新提交已同步，再按需要手动部署。只恢复网站不需要开启构建。
5. 重启后的通知及采集不保证补齐休眠期间错过的历史数据；检查最近检索窗口、日志、模型退役和用量，按 ROADMAP P0 完成真实验收。

如果要保持休眠，反向操作即可：先排除构建路径，再关闭访问入口、删除 Cron，恢复默认休眠配置。不要删除 Worker / D1 / Secret。手机端备份也可在 Cloudflare D1 控制台分别对两个库执行 Export，直接下载完整SQL；签名链接过期可重新导出。

## 恢复验收与安全

- 检查主分支、部署版本、绑定及数据库完整性；只在所有者主动恢复时打开访问入口。
- 公开首页可访问；错误/缺失管理员令牌必须拒绝；正确令牌的管理功能由所有者实测。
- 确认五个逻辑任务实际运行，不只看Cron注册；复查模型及外部服务。保持外部推送和自动AI日报原开关。
- SQL备份恢复只能先导入独立测试库，核对表/行数、引用完整性及实际查询；生产恢复需另行确认，不直接覆盖生产。
- 未来版本按 [ROADMAP](ROADMAP.md)，现有验收缺口仍保留，当前不是正式稳定版。

参考： [Workers build watch paths](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/) · [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/) · [D1 commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/)。

## 最终核验记录

- PR #14 已合并（`4ea786f2c4a5410586f296ae2a99a4d325511f6d`），默认配置、活动配置、休眠脚本及测试文件均从 main 重新读取并比对 Git blob SHA；原开发历史文件未修改。
- 使用 Node.js 22.16.0 运行仓库原样复制的 `tests/cloud-lifecycle.test.js`：3/3 通过；本地 `restore --config-only` / `hibernate --config-only` 往返后与原配置 SHA 完全一致。没有实际重新开启生产站点；未重新运行全部业务测试或真实本机 SQL 下载命令。
- PR合并后云端检查：workers.dev=false、预览=false、Cron=[]，最新构建仍为休眠前构建 ef20c3e2-d0b3-4738-bbf2-54f9ae69c920，无部署钩子。生产保留版本 c0605d5c-00d1-470d-9e61-fc231e618f97（100%）及原五个绑定；普通合并未触发构建。配置传播及长期运行用量未持续监测。

## 最终复核（2026-12-03）

- 休眠实施 PR #14 已合并，提交 4ea786f2c4a5410586f296ae2a99a4d325511f6d。合并后重新查询：公开和预览入口均关闭，Cron 为空，构建排除路径为 *，未触发新的生产构建。原部署与绑定保留，部署钩子数量为 0。
- 使用 Node.js 22.16.0 对仓库中的 scripts/cloud-lifecycle.mjs、tests/cloud-lifecycle.test.js 和两份 Wrangler 配置的 Git blob SHA 逐一核验，在独立本地目录运行生命周期专项测试：3/3 通过。另实测 --config-only restore/hibernate 来回切换，两份配置的哈希与仓库完全一致。没有为测试而调用生产恢复、备份导入或重新部署。
- 此次未重新运行全部业务 CI；最后一次业务构建仍为此前成功的生产构建。已确认休眠代码及文档进入 main。
- 独立备份仍需所有者完成下载和安全保存；工具环境无法直接访问签名文件（网络限制）。原两库保留，休眠不影响今后在 D1 控制台再次导出。不承诺不存在存储费用或账户级订阅费用。
