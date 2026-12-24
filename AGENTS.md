# 海外雷达开发约定

- 2026-12-24，所有者在 PR #23 后冻结开发。冻结期间保留原测试站供实机验收，生产继续休眠。待所有者明确恢复开发后，再按下列约定继续。先看 docs/PROJECT_STATUS.md 和 docs/RECOVERY.md。保留历史记录与原生 HTML/CSS/JS、Workers、双 D1、PWA 架构。main 合并和仓库公开由所有者决定。
- 从最新 main 创建独立分支，检查开放 PR、工作区与提交邮箱。分阶段提交，不覆盖其他人的工作。默认 wrangler.toml 保持休眠。生产备份、迁移、部署、恢复、入口、预览、Cron、自动构建、收费与外部服务单独确认。
- Node 24 配合 lockfile。npm ci 后运行 npm test、npm run dry-run。日常只用 npm run local:init 和 npm run dev。禁止使用生产数据库或真实密钥测试。wrangler.local.toml 仅供历史 phase1。新外部调用必须注入可替换的传输函数，更新 scripts/sandbox.mjs 的封闭模拟。
- 涉及数据结构时只追加迁移，更新 src/system.js 中的导出白名单及恢复演练，再运行 npm run test:restore。备份、笔记、签名链接、Cookie、日志与令牌不得进入版本库或 PR。示例只用合成数据。
- 管理员令牌仅存在当前页面内存中，鉴权后才读私人数据。API 保持 no-store，公开只读缓存需明确限定。使用绑定参数、白名单目的地和 textContent。AI 仅用允许的公开资料，额度原子预占，外发明确启用并去重。
- 新任务入口复用 runLogged。改动页面、导航、鉴权、PWA 或下载时执行 npx playwright install chromium webkit 及 npm run test:browser。浏览器模拟与真机验收分别记录。改动后更新状态、交接、路线图和 CHANGELOG，区分代码、本地验证、真实服务与部署。
