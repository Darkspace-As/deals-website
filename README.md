<div align="center">

<img src="docs/assets/cover.svg" alt="Overseas Radar 项目封面，桌面与移动端界面示意" width="100%">

# 海外雷达 · Overseas Radar

**发现海外资源，追踪重要变化，建立你的私人情报库。**

简体中文 · [English](docs/README.en.md)

[![Version](https://img.shields.io/badge/Version-1.0%20RC1-27272a?style=flat-square)](docs/CHANGELOG.md)
![Cloudflare](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square)
![Database](https://img.shields.io/badge/Database-D1-475569?style=flat-square)
![Platform](https://img.shields.io/badge/Platform-Web%20%2F%20PWA-475569?style=flat-square)
[![Tests](https://img.shields.io/badge/Node%2024-103%20tests-15803d?style=flat-square)](docs/PROJECT_STATUS.md)

[**休眠与恢复指南**](docs/HIBERNATION.md) · [功能导航](#功能导航) · [快速开始](#快速开始) · [开发日志](docs/CHANGELOG.md)

</div>

---

## 关于项目

海外雷达是一个部署于 Cloudflare 的个人海外资源情报工作区，面向金融、银行开户优惠、手机卡、eSIM、通信及税务政策等公开信息，提供资源收集、检索、追踪、人工核验和 AI 辅助分析能力。

与单纯的优惠列表不同，海外雷达将公开资源、自动化情报、私人收藏和系统运维组织在统一的工作区中，采用简洁的黑白灰界面，支持桌面、移动设备以及 PWA。

> **2026-12-24 · 开发已恢复，生产保持休眠。** V1.0 RC1 已通过 PR #16 合并至 main。[独立测试环境](docs/STAGING.md)支持设备识别、问题关联、双端确认、历史恢复、用量预警和三种格式的统一导出，生产尚未部署。详见[上线准备清单](docs/RC1_CHECKLIST.md)。封面为示意图。详见 [当前验证范围](docs/PROJECT_STATUS.md)、[分步上线与回滚](docs/RECOVERY.md)。

## 当前状态

[![Status](https://img.shields.io/badge/Status-Hibernated-71717a?style=flat-square)](docs/HIBERNATION.md)

本地双库、模拟采集与外发、任务租约、分页、移动端和 SQL 恢复演练已验证。历史云端状态见 [休眠记录](docs/HIBERNATION.md)。生产备份仍需重新核验、独立保存与隔离恢复。

## 核心功能

| 模块 | 功能 |
| --- | --- |
| 🔎 资源数据库 | 分类、标签、搜索、原始来源、内容编辑及归档 |
| 📡 自动情报 | RSS、固定官网变化监控、关键词订阅、联邦公报检索 |
| 🛡️ 信息质量 | 链接检查、人工核验、有效期、历史快照、候选情报审核 |
| 📚 私人资源库 | 收藏夹、笔记、追踪清单、产品对比、搜索历史及 Markdown 导出 |
| 🔔 消息中心 | 新情报、资源变化、到期提醒、异常告警、日报与周报 |
| ✨ AI 助手 | 基于已收录资料问答、翻译、摘要、分类、变化对比及疑似重复建议 |
| ⚙️ 系统运维 | 任务日志、手动检查、正文提取、可选 AI 日报和独立数据导出 |
| 📱 PWA | 深浅色切换、响应式工作区、主屏幕入口及安全离线提示 |

## 功能导航

<table>
<tr><th>页面</th><th>用途</th></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/">首页</a></td><td>公开资源与搜索</td></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/radar.html">情报采集</a></td><td>来源、审核队列和采集日志</td></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/discovery.html">信息发现</a></td><td>关键词订阅与政策搜索</td></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/quality.html">信息质量</a></td><td>核验、历史版本与情报入库</td></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/personal.html">我的资源库</a></td><td>私人收藏、笔记、对比与导出</td></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/notifications.html">消息中心</a></td><td>通知、规则、日报周报</td></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/assistant.html">AI 助手</a></td><td>资料问答与分析</td></tr>
<tr><td><a href="https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/system.html">系统中心</a></td><td>健康检查、联网搜索及备份</td></tr>
</table>

上述为恢复后的原地址；当前所有入口已关闭。恢复后首页无需授权，其他工作区需要管理员授权。

## 快速开始

### 恢复运行后在线使用

1. 打开 [海外雷达](https://us-offer-radar-1128.abyssinian-pulsar.workers.dev)。
2. 浏览公开资源，或通过导航进入对应工作区。
3. 管理员使用已配置的 `ADMIN_TOKEN` 登录；不要将密钥分享给他人。

### 安装到 iPhone

使用 Safari 打开网站，点击分享菜单，选择「添加到主屏幕」。PWA 不需要 App Store 安装，主要功能仍需联网；实机兼容性待进一步验收。

### 本地开发

使用 Node.js 24 和 npm，保留 lockfile。

```bash
npm ci
npm test
npm run local:init
npm run dev
```

在终端显示的 127.0.0.1 地址打开网站。开发环境使用两个本地 D1、合成资料及模拟服务，登录值为 `synthetic-only-administrator-token-0000`。跨页需重新登录。不要复用虚构密钥或提交本地数据。旧 phase1 只有单库。

```bash
npm run dry-run
npm run test:restore
npx playwright install chromium webkit
npm run test:browser
```

[运行说明](docs/RECOVERY.md) 包含截图路径、成本估算、采集参数及生产授权顺序。当前首页仍在浏览器内搜索，分页拉取公开资源，不上传搜索词。

## 技术架构

```mermaid
flowchart TD
    U[Web / PWA 工作区] --> W[Cloudflare Worker]
    W --> A[公开 API]
    W --> B[授权管理 API]
    A --> D[(公开 D1 数据库)]
    B --> D
    B --> P[(独立私人 D1 数据库)]
    C[Cloudflare Cron] --> J[采集 / 搜索 / 核验 / 通知 / 正文提取]
    J --> D
    J --> P
    B --> M[Workers AI]
    B -. 可选 .-> S[Brave Search]
    J -. 可选 .-> N[Telegram / Resend]
```

使用原生 HTML、CSS、JavaScript、Cloudflare Workers、D1、Workers AI 和 Wrangler。当前 AI 模型为 Gemma 4 26B A4B，默认每天最多 5 次调用；自动 AI 日报默认关闭。

## 部署与可选配置

| 运行时配置 | 用途 |
| --- | --- |
| `DISCOVERY_BATCH` / `DISCOVERY_PAGE_SIZE` / `DISCOVERY_TIMEOUT_MS` | 默认每轮 2 个词、每词 20 条、抓取总时限 15000 毫秒 |
| `ADMIN_TOKEN` | 必需的管理员 Secret |
| `DB` / `PRIVATE_DB` | 独立公开与私人 D1 绑定 |
| `AI` | Workers AI 绑定 |
| `BRAVE_SEARCH_API_KEY` | 可选全网搜索 |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | 可选 Telegram 通知 |
| `RESEND_API_KEY` / `NOTIFY_EMAIL_FROM` / `NOTIFY_EMAIL_TO` | 可选邮件通知 |

外部搜索与推送需要自行配置并核对套餐，不保证免费。长期独立自动备份尚未接入 R2。正式生产部署沿用 GitHub main 分支的 Workers Builds（休眠期已排除全部路径，默认配置也保持关闭）；克隆后自行部署必须修改 `wrangler.toml` 中的账户资源绑定，不应直接使用本仓库的生产配置。

## 文档与开发记录

| 文档 | 内容 |
| --- | --- |
| [云端休眠与恢复](docs/HIBERNATION.md) | 实际关闭状态、备份、恢复脚本与手机操作指南 |
| [项目状态与封存记录](docs/PROJECT_STATUS.md) | 已交付能力、真实运行快照与验收缺口 |
| [后续路线图](docs/ROADMAP.md) | 优先级、未来版本与验收标准 |
| [运维交接](docs/HANDOVER.md) | 恢复开发、部署、备份及故障排查 |
| [开发日志](docs/CHANGELOG.md) | 每个版本的变更、测试及 PR |
| [完整开发历史](docs/development-history.md) | 原 README 全文原样归档 |
| [English](docs/README.en.md) | 英文项目介绍 |

## 使用边界

本项目仅整理公开信息，不是政府、银行或通信服务商的官方网站。优惠、资格及政策可能变化，以原始官方资料为准。AI 生成的摘要和重复判断仅供辅助，不能替代人工核验。私人空间为单管理员授权模式，不是端到端加密；请勿存储证件号、银行卡号、密码或验证码。公开页面与私人数据库分离，外部消息仅发送固定提醒链接。

---

<div align="center">

**Overseas Radar** · 让海外信息更容易发现、理解与管理。

[休眠与恢复](docs/HIBERNATION.md) · [开发日志](docs/CHANGELOG.md)

</div>


### 定时任务
恢复后五个原有每小时任务按 UTC 07、17、27、37、47 分钟执行；合并为一个 Cron 表达式，按 scheduledTime 的 UTC 分钟分发，兼容部署期间的原有表达式。目前 Cron 已清空。
