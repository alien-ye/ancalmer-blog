# 理财看板与 bot 接入

看板：https://ancalmer.com/finance/

公开数据：https://ancalmer.com/finance-data.json

数据和每日收益金额会公开，原始快照也会保存在公开的 `data/finance` 分支。博客不显示邮箱、RSS 或 GitHub 主页链接。

## bot 每天要做什么

1. 收集当天完整的产品快照，输出本文约定的 JSON。
2. 带 bot 专用 token，向 GitHub 发送一次 HTTP POST。
3. GitHub Actions 校验后归档并部署，通常需要几十秒到数分钟。

无需每天提交博客文章、创建 PR 或手动点发布。bot 原有的文字晚报可以继续保留，增加一份 JSON 输出即可。

## 一次性配置 token

在 GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens 创建一个专用 token：

- Repository access：仅选择 `alien-ye/ancalmer-blog`。
- Repository permissions：`Contents: Read and write`。
- 设置适当的有效期，到期前更新 bot 的密钥。
- 在 bot 的环境或密钥管理器中保存为 `FINANCE_GITHUB_TOKEN`。

不要将 token 写入 JSON、聊天、网页、公开文件或请求日志。这项权限允许修改选中仓库内容，因此只授予这一仓库。

## HTTP 请求

```text
POST https://api.github.com/repos/alien-ye/ancalmer-blog/dispatches
Accept: application/vnd.github+json
Authorization: Bearer <FINANCE_GITHUB_TOKEN>
X-GitHub-Api-Version: 2022-11-28
Content-Type: application/json
```

请求体：

```json
{
  "event_type": "finance_snapshot",
  "client_payload": {
    "snapshot": {
      "schemaVersion": 1,
      "valuationDate": "2026-12-15",
      "reportedAt": "2026-12-15T22:00:00+08:00",
      "currency": "CNY",
      "products": [
        {
          "id": "bocom-73-30d",
          "bank": "招行",
          "name": "交银73号30天",
          "holdingDays": 30,
          "dailyAnnualizedPct": 7.15,
          "weeklyAnnualizedPct": 4.08,
          "dailyIncomeCents": 6652
        },
        {
          "id": "zhongyou-hongjin-9",
          "bank": "招行",
          "name": "中邮鸿锦9号",
          "holdingDays": 90,
          "dailyAnnualizedPct": null,
          "weeklyAnnualizedPct": 2.51,
          "dailyIncomeCents": null
        }
      ],
      "reportedBankTotalsCents": { "招行": 6652 }
    }
  }
}
```

以上日期、时间和产品数只是格式示例，必须替换成实际值。每次报送该日完整快照，不能只发新增的某一个产品。日期、报送时间应来自实际采集任务，不能照抄示例。

把完整请求体保存为 `dispatch.json` 后，通用发送方式是：

```sh
curl --fail-with-body --silent --show-error \
  --request POST \
  --header "Accept: application/vnd.github+json" \
  --header "Authorization: Bearer ${FINANCE_GITHUB_TOKEN}" \
  --header "X-GitHub-Api-Version: 2022-11-28" \
  --header "Content-Type: application/json" \
  --data-binary @dispatch.json \
  --write-out '\nHTTP %{http_code}\n' \
  https://api.github.com/repos/alien-ye/ancalmer-blog/dispatches
```

HTTP **204** 表示事件已接收，**不表示数据已校验或发布**。格式错误会使接收工作流失败，旧网站和之前的数据会保留。可以查看 Actions 中的 `Check and publish blog` 运行状态，或核对公开数据中的日期、报送时间和内容。

## 已提供的发送程序

### Node.js 24 / 本仓库

把 `snapshot.json` 保存为内层 snapshot 对象，不包含 event_type 和 client_payload。设置好 `FINANCE_GITHUB_TOKEN` 后运行：

```sh
pnpm run finance:send /path/to/snapshot.json --wait
```

发送程序会先校验格式，再提交请求。`--wait` 每 15 秒检查公开数据，只有线上出现**完全一致的快照**才报告成功，最多等待十分钟。超时后先检查 Actions，不要误认为请求没收到而无限重发。

### Python bot

可复制仓库中的 `examples/finance_sender.py`，调用 `send_snapshot(snapshot)`。它使用 Python 标准库，无第三方依赖。发送成功返回 204，发布确认仍按上文处理。

## 数据字段

| 字段                                     | 规则                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| schemaVersion                            | 固定为 1                                                                          |
| valuationDate                            | 完整的净值口径日期 YYYY-MM-DD，不能晚于报送日期                                   |
| reportedAt                               | 实际报送时间，ISO 8601，必须包含 Z 或 +08:00 等时区；不能比服务器时间快超过五分钟 |
| currency                                 | 固定为 CNY                                                                        |
| products                                 | 1–100 个产品，每次报完整快照                                                      |
| id                                       | 稳定、不重复的英文小写 ID，可含数字和短横线；名称变化时保留 ID                    |
| bank / name                              | 银行和产品名称                                                                    |
| holdingDays                              | 正整数或 null；可省略。只是产品持有期标签，不代表个人到期日                       |
| dailyAnnualizedPct / weeklyAnnualizedPct | 数字 7.15 表示 7.15%；未公布填 null。两个字段都必须提供                           |
| dailyIncomeCents                         | 整数分：6652 表示 66.52 元；未公布填 null，真实零收益填 0                         |
| reportedBankTotalsCents                  | 可选，银行原报小计，单位分；只包含本次产品里出现的银行                            |
| source                                   | 可选，最多 200 字符的来源说明，不要包含账号或凭证                                 |
| isExample                                | 可选，默认 false。演示时才设 true；正式报送不要复制示例中的 true                  |

请求体限制为 60 KiB；字段不接受额外的账号、密钥等私有信息。年化收益率不能相加作为账户收益或累计收益。

## 重试、修订和历史

- 同一天、相同快照重发：不新增归档提交。
- 同一天的更正：更新 reportedAt 为更晚的真实报送时间，再发完整快照。
- 相同 reportedAt 却不同内容：拒绝，避免无法判断哪个版本较新。
- 更旧的 reportedAt：忽略，保留新记录。
- 正式数据不会被示例覆盖；首次正式数据接入后，示例自动从看板展示中隐藏。
- 其他日期的记录会保留。补报旧日期不会把首页切回旧日期，可用日期选择器查看。
- 小计不一致：保留原报值并显示差额，页面合计采用逐项已公布金额。
- “未公布”保留为 null；全未公布的一天不显示成零收益；缺失日期不补零。
- 并发事件按生产部署组排队，最多 100 个待运行；归档分支更新使用非强制提交并在冲突时重试。超出队列容量的报送需要 bot 查看结果后重发。

## 运行与维护

```sh
pnpm run finance:sync  # 读取 data/finance 历史到本地生成文件
pnpm run finance:demo  # 本地使用标记为示例的七个产品数据
pnpm run dev
```

生成的 `public/finance-data.json` 不提交到源码分支。工作流会在构建前从数据分支重新生成。没有数据分支时展示等待状态；已有数据读取失败时停止发布，避免用空白覆盖线上。

归档存于 `data/finance` 的 `snapshots/YYYY-MM-DD.json`，每次修订有 Git 提交记录。不要把这个分支合并到 main。系统最多支持 10,000 天快照。

官方网站：[repository_dispatch API](https://docs.github.com/en/rest/repos/repos#create-a-repository-dispatch-event)、[事件触发](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#repository_dispatch)、[并发队列](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)。
