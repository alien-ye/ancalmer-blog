# Ancalmer 计划看板

公开页位于 `ancalmer.com/plan/`。GitHub Pages 只分发页面和脚本。访客读取 `plan-data.ancalmer.com/board.json` 的快照。点击编辑后前往 `edit.ancalmer.com`，由 Cloudflare Access 和 Worker 验证身份。主域名、www 和邮件 DNS 保持原样。

## 首次配置

1. 在 [Linear](https://linear.app/) 的目标团队打开 Settings → Cycles，建议以一周为一期，时区选 UTC+8。创建**团队任务标签** `ancalmer-public`。已有任务只有加上这个标签才会进入看板。任务编号、标题、关联项目名、状态、周期、截止日期、创建及更新时间会公开。请先检查这些字段。评论、描述、附件、成员信息不进入快照。
2. 打开 Linear → Settings → Account → Security & Access，创建两把只限该团队的个人 API Key。一把选 Read，一把选 Create and update issues。保存在自己的密码管理器中，不要发给聊天或写入项目。[Linear 权限说明](https://linear.app/docs/api-and-webhooks)
3. 在 [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) 启用邮箱验证码或已有身份提供商。进入 Access → Applications，添加 Self-hosted 应用，域名用 `edit.ancalmer.com`，覆盖整个主机。添加 Allow 策略，仅包含你的精确登录邮箱。不要使用 Everyone、Bypass 或整个邮箱域名。记录团队地址和应用 AUD。公开数据域名不加登录限制。[Access 应用说明](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
4. 如需 bot，创建单独的 Access Service Token，给同一应用增加 Service Auth 策略，仅匹配这个令牌。Client Secret 只存入 bot 的秘密配置。Worker 只需要 Client ID。没有 bot 可以跳过。[服务令牌](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
5. 在有 pnpm 和 uv 的个人终端运行以下命令。确认选中持有 ancalmer.com 的 Cloudflare 账户。部署会自动创建两个 Worker 自定义域和一个 KV 命名空间。若这些域名已有其他服务，请先核对冲突。

```sh
cd ~/repo/ancalmer-blog
pnpm install --frozen-lockfile
pnpm exec wrangler login
pnpm exec wrangler whoami
pnpm run plan:setup
```

向导在本机读取凭据，查询目标团队和公开标签，确认后通过 Wrangler 上传 Worker Secrets。临时 JSON 放在仅当前用户可访问的临时目录中，正常退出时自动清理。密钥不经过 GitHub、GPT 或静态站点。不要在不受信任的电脑上运行。部署 Worker 前运行 `pnpm run build` 生成 dist/plan-ui 的讲义和脚本，再用 `pnpm exec wrangler deploy`。仅发布博客不会更新 Worker。

## 验收与使用

- 等待首次定时同步，约 10 分钟。用无痕窗口检查公开 JSON 可以阅读，并确认编辑页要求登录。未配置前公开数据接口会返回 503 或尚未解析。
- 通过网页创建一条可公开的真实待办，拖动到进行中，再用手机下拉菜单改状态。检查 Linear 中的记录，并刷新公开页。保存成功后后台会尝试立即更新快照。KV 和浏览器缓存可能延迟。直接在 Linear 修改的内容每 10 分钟同步。快照超过 24 小时未更新会过期。
- 确认 Worker 和 Access 可用后再合并博客 PR。GitHub Pages 的现有工作流会发布 `/plan/`。首次上线前不应展示失效的编辑链接。
- 在编辑页添加的条目默认公开。日志和复盘是前缀为 `日志｜`、`复盘｜` 的已完成短记录，每条含前缀最多 200 字，计入 Linear 任务额度。项目与周期在 Linear 维护，站点按项目汇总，历史按当前可见任务对应的周期显示，已归档条目不在列表内。
- “撤下”会在 Linear 取消任务。只想停止公开时，请从 Linear 移除标签。已经公开的内容可能被缓存或复制。KV 每日保留一次公开字段快照，30 天后过期，无法恢复完整 Linear 数据。遇到同步错误会保留最后成功的快照直至过期，超过 1,000 条时应先调整分页限制。

## Bot 接口

对 `https://edit.ancalmer.com/bot` 使用 HTTPS。请求头带 `CF-Access-Client-Id` 与 `CF-Access-Client-Secret`，禁止自动跟随重定向。GET 获取可见任务和最新 updatedAt，POST 发送 application/json。使用正常带 Content-Length 的 JSON 客户端，最多 4 KiB。新增示例

```json
{ "title": "验证理财日报的补报流程", "lane": "backlog" }
```

更新时传回从 GET 读到的 key 和 updatedAt。todo、doing、done 只修改状态，保留周期。明确需要移入当前周期时另传 `moveToCurrent: true`，backlog 移出周期。bot 不允许取消、删除或管理配置。

```json
{ "key": "ANC-12", "updatedAt": "2026-12-15T14:00:00.000Z", "lane": "doing" }
```

给公开任务排期时可附加 `dueDate`（YYYY-MM-DD）和 `assignToMe: true`。后者只允许指派给 Linear 个人只读密钥对应的用户，已有其他负责人的任务会返回 409。省略日期或指派字段会保留原值。更新仍需带回 key、updatedAt。截止日期对外公开，负责人姓名、邮箱和内部 ID 不进入快照。仅认证后的 bot 收到相对状态 `assignment`（self、unassigned 或 other）。

成功返回 200 和任务 key。409 表示内容已变化或目标不在公开范围，重新读取后再判断。校验后到写入前仍存在并发窗口。超时先查询，避免重复建任务。

## 换 GPT 账号

Linear 是原始数据源。网页的访问身份由 Cloudflare 管理，定时更新由 Worker 触发。外部 bot 应独立保管服务令牌。上述流程无需登录 ChatGPT。新 GPT 账号要直接操作 Linear 时需重新连接相同的工作区。直接使用 Linear 连接时权限取决于该账号的授权，不受 Worker 的 bot 规则约束。不要将登录密钥或 GPT 聊天记录作为网站运行依赖。

## 学习日历

在 `src/lib/agent-lessons.json` 中登记编号且带截止日期的任务按学习周分组、按日期排序，默认展示在「完整计划」，不进入「待排期」。学习周可以跨越 Linear 自然周。保留「本轮计划」用于管理当前周期。

已有待排期或未开始任务可通过认证接口提交 `key`、`updatedAt` 和 `lane: "scheduled"`。服务端按已有截止日期在团队周期中匹配，使用 UTC+8 当日中午。若相应周期尚未创建，任务保持带截止日期的待办，周期留空。后续可用相同接口重新匹配。

每小时检查课程期内已指派给本人的未完成任务。对缺少周期的任务，按日期匹配已存在的团队周期，每次最多补排五条，保留标题和状态。周期匹配在云端执行，不需要本机常开。

首次整理时，认证 bot 可为课程内本人任务提交 key、updatedAt 和 `align`。值为 `project` 时复用或建立固定学习项目，值为 `cycle` 时按日期匹配已有周期，缺少时返回冲突并等待 Linear 自动生成。不会更换已有项目或周期。Linear 按团队设置自动生成周期。仅在团队所有者授权后，部署时临时设置 `COURSE_SETUP=extend-12`，认证 bot 才可对课程项目任务使用 `align: "window"` 将预生成周期从 2 调到 12。完成后关闭该配置。

离线包读取公开进度。离线新增的完成记录可导出 JSON，在编辑页登录后选择「导入离线完成记录」，核对编号并确认。仅合并新增完成项，不上传笔记，不自动重开任务。

课程从 2027 年 1 月 4 日开始，每周一至周五各一课，3 月 19 日结束。开课前当前周期没有任务时，「本轮计划」预览完整第 1 周。开课后使用实际 Linear 周期。认证 bot 使用 `align: "calendar"` 根据讲义编号一次更新截止日期与对应周期。仅在匹配到团队周期时写入。使用 `align: "dates"` 将原课程项目的起止日期同步到新课表。
