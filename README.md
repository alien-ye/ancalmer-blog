# Ancalmer

Josh Ye 的个人博客，目标域名是 <https://ancalmer.com>。Astro 静态构建，文章保存在 Markdown 文件中。

## 跑步日历

[跑步日历](https://ancalmer.com/running/) 对照每月计划和实际起止时间、距离、用时、平均心率、配速及速度。按月发送计划，每次结束后发送一条实跑记录。详见 [JSON 请求与 bot 接入](docs/running-bot.md)。本地运行 `pnpm run running:sync` 读取公开数据，或用 `/running/?demo=1` 预览虚构示例。

## 理财看板

访问 <https://ancalmer.com/finance/>。bot 发送完整 JSON 快照后，GitHub Actions 自动校验、归档到 `data/finance` 分支并更新网站。支持历史日期、已知收益走势、今日 / 一周年化对比和小计差异提示。

完整 HTTP 请求、token 配置、Node.js / Python 发送示例与补报规则见 [bot 接入说明](docs/finance-bot.md)。本地可运行 `pnpm run finance:demo` 准备示例，再运行 `pnpm run dev` 查看。正式报送后自动隐藏示例。

## 计划看板

公开计划页位于 `/plan/`。编辑入口由 Cloudflare Access 保护，数据来自 Linear。上线前请先完成[计划看板接入和账号交接](docs/plan.md)。

## 本地使用

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

打开终端输出的本地地址。项目由 pnpm 管理 Node 24 运行时，不修改系统 Node。

```sh
pnpm run lint
pnpm run check
pnpm run build
pnpm run test
pnpm run preview
```

测试检查构建后的页面、内部链接、资源、草稿隔离、站点地图，以及 RSS 和 GitHub 个人主页入口已移除。`pnpm run test` 前需要先构建。

## 写文章

### 直接在 GitHub 网页写

1. 打开[文章目录](https://github.com/alien-ye/ancalmer-blog/tree/main/src/content/posts)。
2. 点击 **Add file → Create new file**，输入英文短横线文件名，例如 `reading-notes.md`。
3. 粘贴下面的模板，用 Markdown 写正文。使用 **Preview** 检查文字排版。
4. 发布时设置正确日期，并将 `draft` 改为 `false`。
5. 点击 **Commit changes**，选择创建新分支并打开 Pull Request。
6. 等 PR 的 build 检查通过后，合并到 `main`。部署工作流成功后，文章会出现在网站上。

修改已有文章时，在同一目录打开对应文件，点击铅笔图标编辑，再提交 PR。

### 文章模板

在 `src/content/posts/` 新建英文短横线命名的 `.md` 文件，例如 `reading-notes.md`：

```md
---
title: 一篇新的阅读笔记
description: 用一句话介绍文章。
date: 2026-12-15
tags: [阅读]
draft: true
---

在这里写 Markdown 正文。
```

准备好以后，将 `draft` 改为 `false`，提交 PR 并合并。草稿和未来日期的文章不会出现在网页或站点地图。未来文章需要在日期到达后重新构建；没有定时发布任务。

本仓库是公开的，`draft: true` 只隐藏网页展示，草稿源码仍然公开。私人草稿请保留在本地。

文件名决定文章地址：`reading-notes.md` 发布后是 `https://ancalmer.com/posts/reading-notes/`。发布后尽量保留文件名，避免旧链接失效。

### 在本地写和预览

源码目录是 `/home/alien/repo/ancalmer-blog`。用编辑器在 `src/content/posts/` 中写文章，然后运行：

```sh
cd /home/alien/repo/ancalmer-blog
pnpm run dev
```

浏览器打开终端输出的地址即可预览。草稿默认隐藏；要在本地查看完整文章，可以临时设为 `draft: false`，尚未准备发布时不提交该变更。

图片放在 `public/images/` 中，在正文使用 `![图片说明](/images/example.jpg)` 引用。

`welcome.md` 是准备的开站文案，可以直接修改或改为草稿。`my-first-note.md` 是不发布的草稿模板。

## 修改个人信息

- `src/site.ts`：站点名称、简介、作者，以及默认隐藏的邮箱配置。
- `src/pages/index.astro`：首页介绍。
- `src/pages/about.astro`：关于页。
- `src/styles/global.css`：配色、排版和响应式样式。

按用户偏好，`src/site.ts` 中的 `email` 保持为空，博客不显示邮箱联系方式。接收转发的私人邮箱不写入仓库。

## GitHub Pages 部署

1. 仓库 Settings → Pages → Source 选择 **GitHub Actions**。
2. 在 Pages 的 Custom domain 中填写 `ancalmer.com` 并保存。`public/CNAME` 不能代替这项设置。
3. 合并博客 PR 到 `main`。工作流会依次执行格式检查、Astro 检查、构建和输出测试，通过后部署。
4. 按下文设置 Cloudflare DNS；证书准备好后开启 Enforce HTTPS。

功能分支及 PR 运行验证并上传构建产物，只有 `main` 可以部署。GitHub 自动跳转域名后，默认 `github.io` 地址也会指向 `ancalmer.com`。

### Cloudflare DNS

先在 GitHub Pages 中绑定域名，再更新 DNS。检查现有根域名的 A / AAAA / CNAME 记录用途，不要修改无关子域名或现有服务。

| 类型  | 名称 | 内容               | 代理状态 |
| ----- | ---- | ------------------ | -------- |
| A     | @    | 185.199.108.153    | DNS only |
| A     | @    | 185.199.109.153    | DNS only |
| A     | @    | 185.199.110.153    | DNS only |
| A     | @    | 185.199.111.153    | DNS only |
| CNAME | www  | alien-ye.github.io | DNS only |

旧的同名网站记录需要按实际用途替换，不能仅追加互相冲突的记录。初次配置用 DNS only，避免代理影响 GitHub 的 DNS 与证书检查。本文不自动改 DNS。

官方参考：[GitHub 自定义域名](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)、[GitHub Actions 发布](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

## 域名邮箱

在 Cloudflare Email Service → Email Routing 中选择 `ancalmer.com`，添加并验证你自己的接收邮箱，按向导创建需要的 DNS 记录，再添加：

```text
自定义地址：joshye@ancalmer.com
操作：Send to an email
目标：你验证过的接收邮箱
```

用另一个邮箱发送测试邮件，确认能到达收件箱。这里提供的是收信转发，不会自动让回复使用域名邮箱作为发件人；日常以该地址发信需要额外的发信服务或完整邮箱服务。

不要复制猜测的 MX、DKIM 或 SPF 值，使用 Cloudflare 当前向导生成的记录。已有其他邮件服务时，先确认迁移方案。

官方参考：[Cloudflare Email Routing](https://developers.cloudflare.com/email-service/get-started/route-emails/)。
