# RC1 隔离测试

## 已完成的范围

2026-12-24 在所有者确认的 Workers Free 账户上新建一个测试 Worker 与两个测试 D1。GitHub 文档 PR #17 合并提交为 5fea53d。测试入口使用独立代码和受限凭据。生产默认配置、生产库、生产服务和 Workers Builds 未操作。

实站从旧结构植入合成笔记、旧外发登记、采集日志和资源标题，再按原迁移顺序升级。测试数据包括项目自带的公开种子与虚构内容，不导入任何生产导出。测试公开库额外含一张 lab_budget，不能把测试导出用于生产。已分别导出 SQL 并在两个独立内存库检查 quick_check、foreign_key_check、迁移清单、表隔离、模拟笔记和五项成功任务记录。验收期间没有其他用户写入，两个导出仍是独立时点。

## 复现和安全边界

1. 使用 Node 24，运行 `npm ci`、`npm run pwa:icons`、`npm test` 和 `npx playwright install chromium webkit`。普通本地开发继续使用 README 的沙箱命令。
2. 如需复现隔离入口，执行 `node scripts/lab.mjs local`，在输出的 `.wrangler/radar-lab-…` 目录内用项目锁定的 Wrangler 执行 `wrangler dev --local --ip 127.0.0.1 --port 8793 --local-protocol https -c wrangler.json`。本地自签证书例外仅用于回环地址。
3. 云端创建会分配新资源，只在获准新建且确认目标账户为 Workers Free 后运行。使用具备账户读取、Workers 脚本和 D1 权限的 Wrangler 会话。将已核实的项目账户 ID 设为 RADAR_LAB_FREE_ACCOUNT，执行 `node scripts/lab.mjs cloud`。该变量是人工确认记录，无法代替订阅核对。API 返回 standard 本身无法证明免费。遇到限制时停止，不升级套餐。
4. 每次创建使用随机名称。脚本检查绑定、目录、不同数据库 ID 与生产 ID 排除条件，显式指定测试配置。若创建或发布中断，先看该次 created.json 和云端测试目标，禁止盲目重跑创建。超时后核对已存在的版本、资源路径和绑定，再决定是否重试。仅对只读网络请求自动重试。
5. 从仓库根目录执行 `node scripts/lab-check.mjs <测试Worker名称>`。仅对已生成且归属已核实的测试目录运行。它会写入测试数据，校验入口、管理员、跨域拒绝、任务执行号、数据分页、手机及平板宽度、下载、退出、安装资源与断网恢复。适用于新建的测试数据基线。云端 TLS 验证始终开启。
6. 生成目录中的 lab.keys.json 只供本机本人使用。限制文件权限，勿提交、截图或转发。第一次登录使用 LAB_ACCESS，管理员使用 LAB_ADMIN。入口 Cookie 为 Secure、HttpOnly、SameSite=Strict，最长 8 小时。管理员令牌仅存在当前页。测试站未绑定真实 AI、消息密钥或搜索密钥。来源链接和浏览器搜索仍可能跳向站外。
7. 实机验收见 [RECOVERY.md](RECOVERY.md)。只输入虚构内容。模拟服务不可验证真实外发、第三方可用性或实际账单。

## 现有测试站的实机验收期

新建测试站仍默认使用 7 天期限。仅现有站点经所有者授权将 LAB_UNTIL 设置为 `device-acceptance`，在 iPhone 和 iPad 实机验收期间不按日历到期。8 小时入口会话到期后可使用同一访问码再次登录。缺失、错误或已过期的配置拒绝访问。

变更前核对原测试 Worker、域名、两个测试库 UUID、密钥绑定和空调度。只更新该 Worker 的入口代码及 LAB_UNTIL，不执行建库脚本、迁移、重置或重新生成凭据。保留现有计数，未启用持续 Cron 或自动续期任务。

应用无法自动识别实机验收进度。收到所有者明确的完成通知后，将原测试站 LAB_UNTIL 改为 `0` 并发布，验证原会话和新请求均被拒绝。关闭入口不删除资源，清理需另行确认。

## 调度与预算

- 测试环境无常驻触发器。验收程序以访问 Cookie 加独立管理员令牌提交限定的分钟数，交给原有 scheduled 入口，等待 waitUntil 全部完成并读取执行序号。07、17、27、37、47 五项成功。真实 Cloudflare Cron 触发和长期运行未测试。
- 已验证业务 API 和调度回放共用 1,200 次原子上限，达到后响应 429 且禁止缓存。仅在测试公开库临时设置到达上限，复原此前计数后下一次请求成功。首次验收后计数为 37，延期验证后为 38。自动日报关闭。
- 上限只针对通过入口后的业务调用。页面、静态资源、登录及被拒请求仍可消耗 Workers 请求，计数本身涉及 D1 读写，触顶后仍有条件查询。测试 API 次数无法直接换算到账单。关注账户共享的请求、CPU、D1 行读写和存储。[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)及 [D1 计费说明](https://developers.cloudflare.com/d1/platform/pricing/)。
- 入口失效不会删除资源。验收后按 created.json、wrangler.json 和部署记录逐项比对测试 Worker、两个 UUID、子域和空调度，取得删除授权后再移除测试资源和本地凭据。不要调用生产休眠或恢复脚本。
