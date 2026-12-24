# 海外雷达 · Overseas Radar

查找海外银行优惠、手机卡、eSIM 和税务政策，核对原始来源，把值得跟进的资料存入自己的资源库。

**开发已冻结，生产站休眠。** [目前进展](docs/PROJECT_STATUS.md) · [未来计划](docs/ROADMAP.md) · [English](docs/README.en.md)

## 在本机运行

安装 Git 和 Node.js 24，在终端执行以下命令。示例使用两个本地数据库和模拟服务，无需 Cloudflare 账号或真实密钥。

```bash
git clone https://github.com/Darkspace-As/deals-website.git
cd deals-website
npm ci
npm run local:init
npm run dev
```

打开终端显示的本机地址，通常是 [http://127.0.0.1:8787](http://127.0.0.1:8787)。下次启动只需在项目目录运行 `npm run dev`，按 `Ctrl+C` 停止。

## 如何使用

1. 在首页搜索 `eSIM`，按分类筛选，打开原始来源核对价格和条件。浏览公开资料无需登录。
2. 进入「我的资源库」，输入本机演示令牌 `synthetic-only-administrator-token-0000`，点击「登录私人空间」。
3. 在「搜索与收藏」中搜索 `eSIM`，点击「收藏」。清空关键词后再次搜索，收藏第二条正式资源。
4. 在「资源对比」中勾选 2–4 条收藏，在「私人笔记」中记录结论。点击「导出 Markdown」保存到本机。

令牌只在当前页面有效。请用虚构资料试用，妥善保管导出文件。

已获测试站访问权限的用户可参阅 [iPhone 与 iPad 验收指南](docs/STAGING.md)。
