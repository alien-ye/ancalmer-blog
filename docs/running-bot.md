# Ancalmer 跑步 bot 接入

[跑步日历](https://ancalmer.com/running/) · [虚构示例](https://ancalmer.com/running/?demo=1) · [公开归档](https://ancalmer.com/running-data.json)

跑步数据独立于 Linear 和理财。计划、具体起跑时间、距离、用时与心率会在公开网站和 Git 历史中可见。仅发送下列字段。不要发送 GPS、路线、住址、设备信息或密钥。示例只用于理解结构，正式发送前请换成自己的数据。

## 1. 每个月一次

使用 [running-plan.json](https://github.com/alien-ye/ancalmer-blog/blob/main/examples/running-plan.json)。文件是完整的 HTTP 请求体。精简示例如下。

```json
{
  "event_type": "running_plan",
  "client_payload": {
    "month": "2026-12",
    "revision": 1,
    "sessions": [
      {
        "date": "2026-12-21",
        "startTime": "18:30",
        "type": "轻松跑",
        "distanceKm": 5,
        "targetPaceSecPerKm": 390
      }
    ]
  }
}
```

- `month` 是 YYYY-MM，`date` 是月内的 YYYY-MM-DD。每天最多一个目标，不跑的日期可省略。
- `startTime` 是计划开始时间，可省略。所有时间使用新加坡时间 UTC+8，24 小时制 HH:mm 或 HH:mm:ss。
- `type` 选轻松跑、长距离、节奏跑、间歇跑、恢复跑、比赛或其他。`distanceKm` 为正数，最多三位小数。`targetPaceSecPerKm` 可选，每公里目标秒数，390 表示 6 分 30 秒。
- 第一次 `revision` 为 1。调整时加 1，重发该月**完整**计划。空数组表示清空本月计划。不会修改实跑记录或其他月份。

## 2. 每次跑完一次

使用 [running-result.json](https://github.com/alien-ye/ancalmer-blog/blob/main/examples/running-result.json)。

```json
{
  "event_type": "running_result",
  "client_payload": {
    "runId": "run-20261221-01",
    "revision": 1,
    "date": "2026-12-21",
    "startTime": "18:42:00",
    "distanceKm": 5.2,
    "durationSec": 1872,
    "avgHeartRateBpm": 146
  }
}
```

- `runId` 全局唯一，1 至 64 个小写英文字母、数字和短横线，以字母或数字开头。同日第二跑使用新 ID，例如 `run-20261221-02`。补录或更正同一跑请保留原 ID 并提高 `revision`。
- `date`、`startTime` 是实际起跑日期和时间，必填。按起跑日归档，允许跨午夜，不能报未来日期。用 `durationSec` 传从开始到结束的总秒数，包含暂停。示例显示 18:42:00 至 19:13:12，用时 31:12。
- 如果只有平均速度，可**用 `"speedKmh": 10` 替换 `"durationSec": 1872`**。两者只能选一个。程序用距离和平均速度估算总秒数，四舍五入到秒。设备有暂停或速度取整时，优先传总秒数。
- `avgHeartRateBpm` 为整数，缺失填 `null`。配速和速度自动计算。上述示例为 6:00 /km、10.00 km/h。月平均配速用总用时除总距离，平均心率按有心率数据的跑步时长加权。
- 当天多跑会汇总距离，点击日期查看每次起止时间和各项数据。月进度为当月全部实跑距离除以计划距离，包含临时加跑。

## 3. 发送与验证

向 `https://api.github.com/repos/alien-ye/ancalmer-blog/dispatches` 发送 POST。原样提交上述任一 JSON，不加额外包装。配置 `Authorization: Bearer <RUNNING_GITHUB_TOKEN>`、`Accept: application/vnd.github+json`、`Content-Type: application/json` 和 `X-GitHub-Api-Version: 2022-11-28`。令牌由可信 bot 的密钥管理器注入，权限为仅 `alien-ye/ancalmer-blog` 的 Contents 读写。不要用 Cloudflare 计划令牌。

也可在项目目录用脚本。以下只执行预览，不发请求。

```sh
pnpm run running:send examples/running-plan.json
pnpm run running:send examples/running-result.json
```

替换为准备好的真实文件后，运行 `pnpm run running:send /path/to/input.json --apply --wait`。HTTP 204 表示 GitHub 接收事件。工作流 `Check and publish blog` 校验后写入 `data/running` 分支的 `running.json`，再构建并发布。`--wait` 每 15 秒查询一次，最多 40 次，核对公开 JSON 的 `plans` 或 `runs` 中对应的标准化记录。

相同编号、版本和内容可安全重发，旧版本忽略，同版本内容不一致拒绝。超时先查 [工作流](https://github.com/alien-ye/ancalmer-blog/actions/workflows/site.yml)，核对版本和线上数据再决定是否重试。不要直接修改 `public/running-data.json`。示例模式只在浏览器显示，不写入归档。
