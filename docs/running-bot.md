# Ancalmer 健身 bot 接入

[健身日历](https://ancalmer.com/fitness/) · [虚构示例](https://ancalmer.com/fitness/?demo=1) · [公开归档](https://ancalmer.com/running-data.json)

健身数据独立于 Linear 和理财。计划、具体开始时间、类型、组数和次数、距离、用时与心率会在公开网站和 Git 历史中可见。仅发送下列字段。不要发送 GPS、路线、住址、设备信息或密钥。示例只用于理解结构，正式发送前请换成自己的数据。

## 兼容原有接口

继续使用 `running_plan`、`running_result`、`runId`、`RUNNING_GITHUB_TOKEN` 以及 `running-data.json`。读取历史时字段 `runs` 现在包含各类运动。跑步旧数据无需加 `type`。新任务请按运动类型选择字段。两个示例文件均是完整请求体。

- [fitness-plan.json](https://github.com/alien-ye/ancalmer-blog/blob/main/examples/fitness-plan.json) 包含跑步、上肢、自重、力量、瑜伽、骑行，展示同日多项计划。
- [fitness-result.json](https://github.com/alien-ye/ancalmer-blog/blob/main/examples/fitness-result.json) 包含一次上肢训练的实际时间、组次与心率。

### 非跑步计划与结果

以下是 `running_plan` 的 `client_payload.sessions` 中的一项。月计划是整月替换，更新时先读完整月份，保留其他项目，增加 `revision`。勿用示例覆盖真实计划。

```json
{
  "date": "2026-12-21",
  "type": "上肢训练",
  "startTime": "20:00",
  "durationSec": 1800,
  "sets": 4,
  "repsPerSet": 12
}
```

对应的结果请求如下。

```json
{
  "event_type": "running_result",
  "client_payload": {
    "runId": "strength-20261221-01",
    "revision": 1,
    "date": "2026-12-21",
    "type": "上肢训练",
    "startTime": "20:05:00",
    "durationSec": 1920,
    "sets": 4,
    "repsPerSet": 12,
    "avgHeartRateBpm": 112
  }
}
```

- `type` 可选 **力量训练、上肢训练、自重训练、上肢/自重训练、下肢训练、核心训练、全身训练、瑜伽、拉伸、普拉提、跳绳、羽毛球、篮球、网球、步行、徒步、游泳、骑行、其他训练**。旧值 `其他` 保留给跑步。旧计划中 `其他` 且恰为 `0.001` km 且无目标配速的项目按力量训练读取，保留日期与时间。
- 非跑步计划只需日期和类型。`startTime`、`durationSec`、`sets`、`repsPerSet` 均可选。结果需全局唯一 `runId`、版本、日期、类型、实际开始时间、实际时长（秒）。心率可省略或传 `null`。可填 1–1000 组和每组 1–10000 次，均为整数，填每组次数时要有组数。
- 无距离的运动请省略 `distanceKm`，也可填 `null` 或 `0`。步行、徒步、骑行、游泳可选填正数公里。非跑步项目不传 `speedKmh` 或 `targetPaceSecPerKm`，不计入跑量、跑步配速、跑步心率或跑量完成率。
- 同日多次训练使用不同 ID。更正时保留 ID 并增加 `revision`。非跑步按日期和类别匹配，一次结果只完成一个目标。上肢等专项也可匹配同日通用力量目标，优先匹配同名计划。

## 1. 每个月一次，提交全月计划

跑步示例使用 [running-plan.json](https://github.com/alien-ye/ancalmer-blog/blob/main/examples/running-plan.json)。文件是完整的 HTTP 请求体。精简示例如下。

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

- `month` 是 YYYY-MM，`date` 是月内的 YYYY-MM-DD。每天可以同时安排一个跑步目标和多个不同类型的非跑步目标。同一非跑步类型每天最多一项计划，每月最多 124 项。休息日可省略。
- `startTime` 是计划开始时间，可省略。所有时间使用新加坡时间 UTC+8，24 小时制 HH:mm 或 HH:mm:ss。
- `type` 选轻松跑、长距离、节奏跑、间歇跑、恢复跑、比赛或其他。`distanceKm` 为正数，最多三位小数。`targetPaceSecPerKm` 可选，每公里目标秒数，390 表示 6 分 30 秒。
- 第一次 `revision` 为 1。调整时加 1，重发该月**完整**计划。空数组表示清空本月计划。不会修改实跑记录或其他月份。

## 2. 每次运动结束，提交一条结果

跑步示例使用 [running-result.json](https://github.com/alien-ye/ancalmer-blog/blob/main/examples/running-result.json)。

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
pnpm run running:send examples/fitness-plan.json
pnpm run running:send examples/fitness-result.json
pnpm run running:send examples/running-plan.json
pnpm run running:send examples/running-result.json
```

替换为准备好的真实文件后，运行 `pnpm run running:send /path/to/input.json --apply --wait`。HTTP 204 表示 GitHub 接收事件。工作流 `Check and publish blog` 校验后写入 `data/running` 分支的 `running.json`，再构建并发布。`--wait` 每 15 秒查询一次，最多 40 次，核对公开 JSON 的 `plans` 或 `runs` 中对应的标准化记录。

相同编号、版本和内容可安全重发，旧版本忽略，同版本内容不一致拒绝。超时先查 [工作流](https://github.com/alien-ye/ancalmer-blog/actions/workflows/site.yml)，核对版本和线上数据再决定是否重试。不要直接修改 `public/running-data.json`。示例模式只在浏览器显示，不写入归档。
