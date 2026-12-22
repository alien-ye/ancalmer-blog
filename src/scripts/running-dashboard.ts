import {
  clock,
  interval,
  isTraining,
  trainingSummary,
  localDate,
  monthGrid,
  parseHistory,
  summary,
  total,
  type Session,
  type Run,
} from "../lib/running";
import plan from "../../examples/fitness-plan.json";
import result from "../../examples/running-result.json";

import strength from "../../examples/fitness-result.json";
const byId = (id: string) => document.getElementById(id)!;
const historyData = parseHistory(
  JSON.parse(byId("running-history").textContent!),
);
const example = parseHistory({
  plans: [plan.client_payload],
  runs: [
    ...[
      [1, 5.1, 1920, 142],
      [3, 6, 2067, 155],
      [6, 10.2, 4010, 148],
      [8, 4, 1650, 134],
      [10, 6.4, 2098, 163],
      [13, 12, 4728, 146],
      [15, 4.8, 1832, 140],
      [18, 5.6, 1954, null],
      [20, 10, 3850, 149],
    ].map(([day, km, duration, heart]) => ({
      runId: "example-" + day,
      revision: 1,
      date: "2026-12-" + String(day).padStart(2, "0"),
      startTime: day! % 2 ? "06:45" : "18:10",
      distanceKm: km,
      durationSec: duration,
      avgHeartRateBpm: heart,
    })),
    result.client_payload,
    strength.client_payload,
  ],
});
const empty = !historyData.plans.length && !historyData.runs.length;
let demo = new URLSearchParams(location.search).get("demo") === "1";
let selected = demo ? result.client_payload.date : localDate();
let list = false;
let filter = "all";
function visible(item: Session | Run) {
  return filter === "all" || (filter === "training") === isTraining(item);
}
function trainingText(item: Session | Run) {
  if (!isTraining(item)) return "";
  return [
    item.distanceKm ? km(item.distanceKm) + " km" : "",
    item.durationSec ? duration(item.durationSec) : "",
    item.sets
      ? item.sets +
        " 组" +
        (item.repsPerSet ? " × " + item.repsPerSet + " 次" : "")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function duration(seconds: number) {
  return (
    (seconds >= 60 ? Math.floor(seconds / 60) + " 分" : "") +
    (seconds % 60 ? (seconds % 60) + " 秒" : "")
  );
}
function shortName(name: string) {
  return name === "上肢/自重训练" ? "自重" : name.replace(/训练$/, "");
}

const km = (n: number) => Number(n.toFixed(3)).toString();
const pace = (p: number | null) => (p ? clock(p) : "—");
const grid = byId("run-grid"),
  detail = byId("run-detail");
function el(tag: string, text = "", cls = "") {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
}
const weekday = (date: string) => "日一二三四五六"[new Date(date).getUTCDay()];
function metric(label: string, value: string, unit: string) {
  const box = el("div");
  box.append(el("small", label), el("strong", value), el("span", unit));
  return box;
}
function actual(r: Run, index: number, count: number, target?: Session) {
  const a = el("article", "", "run-log");
  if (isTraining(r)) {
    a.append(el("h4", "实际 · " + r.type), el("time", interval(r)));
    const metrics = el("div", "", "run-metrics");
    metrics.append(
      metric("用时", clock(r.durationSec), ""),
      metric("平均心率", r.avgHeartRateBpm?.toString() ?? "—", "bpm"),
    );
    if (r.distanceKm) metrics.append(metric("距离", km(r.distanceKm), "km"));
    if (r.sets) metrics.append(metric("完成组数", String(r.sets), "组"));
    if (r.repsPerSet)
      metrics.append(metric("每组次数", String(r.repsPerSet), "次"));
    if (target && isTraining(target) && target.durationSec) {
      const delta = r.durationSec - target.durationSec;
      metrics.append(
        metric(
          "与计划相差",
          (delta > 0 ? "+" : delta < 0 ? "−" : "") + clock(Math.abs(delta)),
          "",
        ),
      );
    }
    a.append(metrics);
    return a;
  }
  const stats = summary([r]);
  a.append(
    el("h4", count > 1 ? "实跑 " + (index + 1) : "实跑"),
    el("time", interval(r)),
  );
  const metrics = el("div", "", "run-metrics");
  metrics.append(
    metric("距离", km(stats.km), "km"),
    metric("用时", clock(stats.seconds), ""),
    metric("平均配速", pace(stats.pace), "/km"),
    metric("平均速度", stats.speed!.toFixed(2), "km/h"),
    metric("平均心率", stats.heart?.toString() ?? "—", "bpm"),
  );
  if (count === 1 && target && !isTraining(target)) {
    const diff = Number((stats.km - target.distanceKm).toFixed(3));
    metrics.append(metric("与计划相差", (diff > 0 ? "+" : "") + diff, "km"));
  }
  a.append(metrics);
  return a;
}
function draw() {
  const today = localDate();
  const data = demo ? example : historyData;
  const month = selected.slice(0, 7);
  const sessions = (
    data.plans.find((p) => p.month === month)?.sessions ?? []
  ).filter(visible);
  document
    .querySelectorAll<HTMLButtonElement>("[data-sport]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.sport === filter)),
    );
  const runs = data.runs
    .filter((r) => r.date.startsWith(month) && visible(r))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const running = runs.filter((r) => !isTraining(r));
  const training = trainingSummary(sessions, runs);
  const monthly = summary(running),
    goal = total(sessions);
  const pct = goal ? Math.round((monthly.km / goal) * 100) : 0;
  byId("month").textContent =
    month.slice(0, 4) + " 年 " + Number(month.slice(5)) + " 月";
  byId("calendar-tab").setAttribute("aria-pressed", String(!list));
  byId("list-tab").setAttribute("aria-pressed", String(list));
  const notice = byId("run-notice");
  notice.hidden = !demo && !empty;
  notice.querySelector("span")!.textContent = demo ? "示例数据" : "暂无记录";
  const toggle = notice.querySelector("button")!;
  toggle.textContent = demo ? "退出" : "查看示例 ↗";
  toggle.onclick = () => {
    demo = !demo;
    selected = demo ? result.client_payload.date : localDate();
    window.history.replaceState(null, "", demo ? "?demo=1" : location.pathname);
    draw();
  };
  const card = byId("run-totals");
  const progress = el("progress") as HTMLProgressElement;
  progress.max = goal || 1;
  progress.value = goal ? monthly.km : 0;
  progress.setAttribute("aria-label", "月跑量进度");
  const line = el("div", "", "run-between");
  line.append(
    el("span", goal ? "计划 " + km(goal) + " km" : "暂无月计划"),
    el("span", goal ? pct + "%" : ""),
  );
  const values = el("div", "", "run-metrics");
  values.append(
    metric("实跑次数", String(running.length), "次"),
    metric("平均配速", pace(monthly.pace), "/km"),
    metric("平均心率", monthly.heart?.toString() ?? "—", "bpm"),
  );
  const head = el("div", "", "run-between");
  head.append(
    el("span", "月跑量"),
    el("small", "MONTHLY  /  " + month.slice(5)),
  );
  const dist = el("div", "", "run-distance");
  dist.append(
    el(
      "strong",
      monthly.km.toLocaleString("en-US", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 3,
      }),
    ),
    el("span", "km"),
  );
  const showTraining =
    filter === "training" ||
    (!goal && !running.length && (training.planned || training.count));
  if (showTraining) {
    head.firstChild!.textContent = "训练时长";
    dist.firstChild!.textContent = String(Math.round(training.seconds / 60));
    dist.lastChild!.textContent = "分钟";
    progress.max = training.planned || 1;
    progress.value = training.completed;
    progress.setAttribute("aria-label", "按计划完成的训练次数");
    line.firstChild!.textContent = training.planned
      ? "按计划完成 " + training.completed + " / " + training.planned + " 次"
      : "暂无训练计划";
    line.lastChild!.textContent = training.planned
      ? Math.round((training.completed / training.planned) * 100) + "%"
      : "";
    values.replaceChildren(
      metric("训练次数", String(training.count), "次"),
      metric("训练天数", String(new Set(runs.map((r) => r.date)).size), "天"),
      metric(
        "单次平均",
        training.count
          ? String(Math.round(training.seconds / 60 / training.count))
          : "—",
        "分",
      ),
    );
  }
  card.replaceChildren(head, dist, progress, line, values);
  if (
    filter === "all" &&
    !showTraining &&
    (training.planned || training.count)
  ) {
    const row = el("div", "", "training-total");
    row.append(
      el("strong", "其他训练"),
      el("span", "计划 " + training.planned + " 次"),
      el(
        "span",
        "实际 " +
          training.count +
          " 次 · " +
          Math.round(training.seconds / 60) +
          " 分",
      ),
    );
    card.append(row);
  }
  detail.replaceChildren(
    el(
      "h3",
      Number(selected.slice(5, 7)) +
        " 月 " +
        Number(selected.slice(8)) +
        " 日 · 周" +
        weekday(selected),
    ),
  );
  const targets = sessions.filter((p) => p.date === selected);
  const dayRuns = runs.filter((r) => r.date === selected);
  for (const target of targets) {
    if (isTraining(target)) {
      const t = el("article", "", "run-target");
      t.append(el("h4", "计划 · " + target.type));
      const text = [target.startTime, trainingText(target)]
        .filter(Boolean)
        .join(" · ");
      if (text) t.append(el("p", text));
      detail.append(t);
      continue;
    }
    const t = el("article", "", "run-target");
    t.append(
      el("h4", "计划 · " + target.type),
      el(
        "p",
        [
          target.startTime,
          km(target.distanceKm) + " km",
          target.targetPaceSecPerKm
            ? clock(target.targetPaceSecPerKm) + " /km"
            : "",
        ]
          .filter(Boolean)
          .join("  ·  "),
      ),
    );
    detail.append(t);
  }
  if (dayRuns.length) {
    if (dayRuns.length > 1 && dayRuns.every((r) => !isTraining(r)))
      detail.append(
        el("p", dayRuns.length + " 次实跑 · 共 " + km(total(dayRuns)) + " km"),
      );
    dayRuns.forEach((r) => {
      const same = (item: Run | Session) =>
        isTraining(r) ? r.type === item.type : !isTraining(item);
      const group = dayRuns.filter(same);
      detail.append(
        actual(
          r,
          group.indexOf(r),
          group.length,
          group.length === 1 ? targets.find(same) : undefined,
        ),
      );
    });
  } else {
    const emptyDay = el("div", "", "rest-day");
    const template = byId(
      targets.some(isTraining) || filter === "training"
        ? "strength-art"
        : "rest-art",
    ) as HTMLTemplateElement;
    emptyDay.append(
      template.content.cloneNode(true),
      el("strong", targets.length ? "尚无运动记录" : "当天暂无安排"),
    );
    const nextDate = sessions.find(
      (s) =>
        s.date > selected &&
        s.date >= today &&
        !runs.some((r) => r.date === s.date),
    );
    if (nextDate && !targets.length) {
      const link = el(
        "button",
        "下次计划 · " +
          Number(nextDate.date.slice(8)) +
          " 日 " +
          nextDate.type +
          " →",
      );
      link.onclick = () => {
        selected = nextDate.date;
        draw();
      };
      emptyDay.append(link);
    } else if (empty && !demo) {
      const link = el("button", "浏览示例月历 →");
      link.onclick = () => toggle.click();
      emptyDay.append(link);
    }
    detail.append(emptyDay);
  }
  grid.replaceChildren();
  grid.className = list ? "run-list" : "run-calendar";
  if (!list)
    for (const day of "一二三四五六日")
      grid.append(el("div", "周" + day, "run-week"));
  const cells = monthGrid(month);
  renderWeeks(cells, month, sessions, runs);
  for (const date of cells) {
    const n = String(Number(date.slice(8)));
    if (!date.startsWith(month)) {
      if (!list) grid.append(el("div", n, "run-out"));
      continue;
    }
    const plans = sessions.filter((t) => t.date === date);
    const rr = runs.filter((r) => r.date === date);
    if (list && !plans.length && !rr.length) continue;
    const b = el("button", "", "run-day") as HTMLButtonElement;
    b.dataset.day = date;
    b.setAttribute("aria-pressed", String(date === selected));
    if (date === today) b.setAttribute("aria-current", "date");
    b.append(
      el("span", list ? n + " 日 · 周" + weekday(date) : n, "run-number"),
    );
    const aria = [date];
    for (const [index, entries] of [plans, rr].entries()) {
      if (!entries.length) continue;
      const group = el("span", "", index ? "actual-items" : "planned-items");
      const labels = entries.map((entry) => {
        const title = entry.type ?? "跑步";
        const label = [
          title,
          entry.startTime,
          isTraining(entry)
            ? trainingText(entry)
            : km(entry.distanceKm) + " km",
        ]
          .filter(Boolean)
          .join(" · ");
        aria.push((index ? "实际 " : "计划 ") + label);
        return list
          ? label
          : isTraining(entry)
            ? shortName(title)
            : km(entry.distanceKm);
      });
      if (
        !list &&
        index &&
        entries.length > 1 &&
        rr.every((r) => !isTraining(r))
      )
        labels.splice(0, labels.length, km(total(rr)));
      for (const label of labels) {
        const chip = el("span", label, index ? "run-done" : "run-goal");
        if (!list && label.length >= 5) chip.classList.add("compact-distance");
        group.append(chip);
      }
      b.append(group);
    }
    b.setAttribute("aria-label", aria.join(" "));
    if (!list) {
      const time = rr[0]?.startTime ?? plans[0]?.startTime;
      if (time)
        b.append(
          el(
            "time",
            rr.length > 1 ? rr.length + " 次" : time.slice(0, 5),
            rr.length ? "cell-actual" : "cell-expected",
          ),
        );
    }
    b.onclick = () => {
      selected = date;
      draw();
      grid
        .querySelector<HTMLButtonElement>('[aria-pressed="true"]')
        ?.focus({ preventScroll: true });
      if (matchMedia("(max-width: 800px)").matches)
        detail.scrollIntoView({ block: "nearest" });
    };
    grid.append(b);
  }
  if (!grid.childElementCount)
    grid.append(el("p", "本月暂无此类运动记录。", "run-blank"));
}
function renderWeeks(
  cells: string[],
  month: string,
  targets: Session[],
  runs: Run[],
) {
  const box = byId("run-weeks");
  box.hidden = !targets.length && !runs.length;
  box.replaceChildren();
  if (box.hidden) return;
  const showCount = filter === "training" || (!total(targets) && !total(runs));
  const head = el("div", "", "run-between");
  head.append(
    el("h3", showCount ? "每周训练次数" : "每周跑量"),
    el("small", "按周一至周日统计 · 仅含本月"),
  );
  const chart = el("div", "", "weekly-chart");
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    const dates = cells.slice(i, i + 7).filter((d) => d.startsWith(month));
    const t = targets.filter((item) => dates.includes(item.date));
    const r = runs.filter((item) => dates.includes(item.date));
    const goal = showCount ? t.length : total(t);
    const done = showCount ? r.length : total(r);
    weeks.push({ dates, goal, done });
  }
  const largest = Math.max(...weeks.map((w) => Math.max(w.goal, w.done)));
  for (const { dates, goal, done } of weeks) {
    const row = el("div", "", "weekly-row");
    const range =
      Number(dates[0].slice(8)) +
      (dates.length === 1 ? "" : " – " + Number(dates.at(-1)!.slice(8))) +
      " 日";
    row.append(el("span", range));
    const bars = el("div", "", "weekly-bars");
    for (const [i, distance] of [goal, done].entries()) {
      const bar = el("div");
      const fill = el("div");
      fill.style.width = (100 * distance) / largest + "%";
      bar.append(fill);
      bars.append(bar);
      row.append(
        el(
          "span",
          (i ? "实际 " : "计划 ") + km(distance) + (showCount ? " 次" : " km"),
        ),
      );
    }
    row.append(bars);
    chart.append(row);
  }
  box.append(head, chart);
}
function move(step: number) {
  const next = new Date(selected.slice(0, 7) + "-01T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + step);
  if (next.getUTCFullYear() < 1000 || next.getUTCFullYear() > 9999) return;
  const month = next.toISOString().slice(0, 7);
  const data = demo ? example : historyData;
  const dates = [
    ...data.runs.filter(visible).map((r) => r.date),
    ...data.plans.flatMap((p) => p.sessions.filter(visible).map((s) => s.date)),
  ]
    .filter((d) => d.startsWith(month))
    .sort();
  selected = localDate().startsWith(month)
    ? localDate()
    : (dates[0] ?? month + "-01");
  draw();
}
document
  .querySelectorAll<HTMLButtonElement>("[data-sport]")
  .forEach((button) => {
    button.onclick = () => {
      filter = button.dataset.sport!;
      const data = demo ? example : historyData;
      const dates = [...data.plans.flatMap((p) => p.sessions), ...data.runs]
        .filter(
          (item) => visible(item) && item.date.startsWith(selected.slice(0, 7)),
        )
        .map((item) => item.date)
        .sort();
      if (!dates.includes(selected))
        selected = dates.find((d) => d > selected) ?? dates.at(-1) ?? selected;
      draw();
    };
  });
byId("prev").onclick = () => move(-1);
byId("next").onclick = () => move(1);
byId("now").onclick = () => {
  selected = localDate();
  draw();
};
byId("calendar-tab").onclick = () => {
  list = false;
  draw();
};
byId("list-tab").onclick = () => {
  list = true;
  draw();
};
draw();
