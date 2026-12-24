# 开发日志 / Changelog

## 2026-12-24 · 实机验收延期

- 原云端测试站已启用手动结束的验收模式，保留原地址、凭据、双库、访问保护及累计调用上限。新建测试站默认期限仍为 7 天。
- 验证原凭据、所有测试表行数、绑定和空调度。生产环境未变更。

## 2026-12-24 · [PR #18](https://github.com/Darkspace-As/deals-website/pull/18) 云端隔离测试

- 当前进入实机验收阶段，保留现有隔离测试站，生产继续休眠。

- PR #17 已合并。增加独立测试构建、双库升级校验、门禁及到期控制、受保护的调度回放、业务请求上限和两种浏览器验收。
- 已部署测试环境，验证模拟服务、双库 SQL 隔离恢复、访问权限和用量保护。生产入口、数据库、Cron 与构建配置均未变动。

## 2026-12-24 · PR #16 已合并

- main 合并提交 e228a52。复核 CI、合并内容和休眠配置，本地 88 项测试及 dry-run 通过。
- 增加[上线准备清单](RC1_CHECKLIST.md)。生产环境未操作。

## 2026-12-24 · PR #16 合并前复查

- 从已有数据的 DB 0008 和 PRIVATE_DB 0002 演练升级、导出和恢复，验证旧记录和触发器。收紧生产目标、绑定顺序和迁移目录校验。此次复查未新增迁移。
- 延迟响应写入前复核租约，缩短中断后的来源与质量占用时间。外发登记、事件和游标在私人库同批提交，发送前再次检查渠道开关。
- 首页按排序值及 ID 续读，修复前一页归档导致下一页漏项。联邦公报缺少总数时识别明确的末页。减少候选重复排序和 AI 列表正文读取。
- 多页列表增加底部翻页，修复部分表单随翻页重置、移动安全区及失焦误提交。PWA 静态缓存升级至 v12。
- PR 只读校验的 checkout 和 setup-node 更新至 Node 24 运行时，继续固定提交 SHA，关闭自动包缓存。

## 2026-12-24 · RC1 稳定性开发，未部署

- 从 314957a 恢复开发，保留休眠和旧迁移。新增 DB 0009–0011、PRIVATE_DB 0003，生产尚未应用。
- 统一手动与 Cron 租约，记录接管、失败和部分结果。按来源续扫通知，保留事件及外发去重，明确区分接收、拒绝和结果未知，限流重试留痕。
- 固定窗口续查联邦公报，支持每轮关键词和页大小上限。新增三项默认关闭的固定来源。审核、历史、通知、模块日志及系统日志分页，AI 标注依据。
- 共享移动端登录与退出、下载、PWA 缓存升级及断网重连。补齐双库沙箱、SQL 恢复演练和 Chromium/WebKit 用例。
- 入口与 Cron 可分步恢复，不自动触碰 Builds。详见 [验证记录](PROJECT_STATUS.md) 和 [上线审查单](RECOVERY.md)。

---

本文件按版本维护简明开发记录。完整原始开发说明原样归档于 [development-history.md](development-history.md)，历史描述反映当时状态，并非当前配置指引。

## 2026-12-03 — 云端休眠封存（最终交接）

- 所有者明确要求关闭网站与后台任务；Cloudflare API确认 workers.dev、预览入口均关闭，Cron已清空，Workers Builds排除全部路径（普通推送不构建，存在官方文档列出的例外）。
- 保留Worker、两库、AI绑定、管理员Secret和GitHub连接；未删除资源或开通付费服务。默认Wrangler配置休眠，独立保存正常运行配置。
- 两库quick_check通过，完整SQL导出成功；当前环境无法下载到独立存储，需所有者保存或使用备份命令重新导出。未完成真实恢复演练。
- 新增 [云端休眠与快速恢复](HIBERNATION.md)、npm status/backup/hibernate/restore 命令与模拟API回归测试；更新中英文README及交接文档。产品仍为V1.0 RC1。

## 2026-12-03 — 阶段性封存（休眠前历史）

- 开发暂停，保留生产网站、两个数据库和自动化任务，不设置 GitHub 仓库只读归档。
- 封存前最新成功业务构建提交 `5ccd2d85468229f914bedeb4de50da398337043b`，构建记录65项测试；五个执行时间合并为一个Cron表达式，按UTC分钟独立分发。
- 真实运行快照：7条正式资源、26条监控情报、41条主动搜索文档、41条正文/节选/摘要、92条通知；五项任务累计533次执行，最近结果均为ok。两库完整性检查通过。
- 站内AI尚无实际调用记录，自动AI日报及外部推送仍关闭；长期独立备份与授权端到端、安全、实机验收仍待完成。版本维持RC1。
- 新增 [项目状态](PROJECT_STATUS.md)、[后续路线图](ROADMAP.md)、[恢复开发与运维交接](HANDOVER.md)。原始开发历史完整保留。

## V1.0 RC1 — 正式版候选

- 更换已停用的 AI 模型为 Gemma 4；真实 REST 翻译测试成功。
- 新增系统中心、商业优惠监控来源、政策正文/摘要提取、可选 AI 日报、Brave Search 适配器及分页 JSON 备份。
- 新增第五项定时任务，统一八个页面导航；公开数据库迁移至 0008，私人数据库保留。
- Cloudflare 构建 64 项测试通过，正式流量 100%；首页与系统中心浏览器加载、公开 API、未授权拒绝及两个数据库完整性检查通过。
- 仍待验收：新增来源及正文的实际采集、消息和新定时任务持续运行、授权浏览器全流程、iPhone PWA、真实外部搜索/推送、长期独立备份及完整安全审计。
- 代码：[PR #10](https://github.com/Darkspace-As/deals-website/pull/10)。

## V0.9 — AI 与 PWA

- AI 资料问答、翻译、摘要、分类、对比和疑似重复建议；每 UTC 日最多 5 次。
- 新增 PWA manifest、应用图标、安全离线提示和 AI 工作区。
- 57 项测试通过；旧模型已在 RC1 替换。
- [PR #9](https://github.com/Darkspace-As/deals-website/pull/9)

## V0.8 / V0.8.1 — 消息与任务稳定性

- 站内消息、到期提醒、日报周报、采集异常及可选 Telegram / Resend。
- 四项独立 Cron、批量 RSS 和通知写入；52 项测试通过。
- [PR #7](https://github.com/Darkspace-As/deals-website/pull/7) · [PR #8](https://github.com/Darkspace-As/deals-website/pull/8)

## V0.7 / V0.7.1 — 私人资源库与统一界面

- 独立私人 D1、收藏夹、笔记、追踪、比较、搜索历史、Markdown 导出。
- 全站 ChatGPT 风格中性色、深浅色、响应式侧栏及移动菜单。
- 47 项测试通过。
- [PR #5](https://github.com/Darkspace-As/deals-website/pull/5) · [PR #6](https://github.com/Darkspace-As/deals-website/pull/6)

## V0.6 — 信息质量

- 有效期、链接检查、人工核验、历史快照、候选发布及来源证据。
- 41 项测试通过。[PR #4](https://github.com/Darkspace-As/deals-website/pull/4)

## V0.5 — 主动发现

- Federal Register 搜索、关键词订阅、文档去重与审核。
- 36 项测试通过。[PR #3](https://github.com/Darkspace-As/deals-website/pull/3)

## V0.4 — 自动监控

- RSS、固定来源网页指纹、失败退避、审核队列与运行日志。
- 32 项测试通过。[PR #2](https://github.com/Darkspace-As/deals-website/pull/2)

## V0.1–V0.3 — 项目基础

- 接管原 Worker，建立 D1 资源数据库、公开查询及管理员维护接口。
- 26 项测试通过。[PR #1](https://github.com/Darkspace-As/deals-website/pull/1)

## 文档改版

- 根目录 README 改为项目展示与使用入口，原始开发记录不删除、不改写。
- 新版本开发记录优先更新本文件；复杂技术说明放在 docs/ 内。
