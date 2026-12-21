import {
  clock,
  interval,
  localDate,
  monthGrid,
  parseHistory,
  summary,
  total,
  type Session,
  type Run,
} from "../lib/running";
import plan from "../../examples/running-plan.json";
import result from "../../examples/running-result.json";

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
  ],
});
const empty = !historyData.plans.length && !historyData.runs.length;
let demo = new URLSearchParams(location.search).get("demo") === "1";
let selected = demo ? result.client_payload.date : localDate();
let list = false;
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
  if (count === 1 && target) {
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
  const sessions = data.plans.find((p) => p.month === month)?.sessions ?? [];
  const runs = data.runs
    .filter((r) => r.date.startsWith(month))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const monthly = summary(runs),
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
    metric("实跑次数", String(runs.length), "次"),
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
  card.replaceChildren(head, dist, progress, line, values);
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
  const target = sessions.find((p) => p.date === selected);
  const dayRuns = runs.filter((r) => r.date === selected);
  if (target) {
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
    if (dayRuns.length > 1)
      detail.append(
        el("p", dayRuns.length + " 次实跑 · 共 " + km(total(dayRuns)) + " km"),
      );
    dayRuns.forEach((r, i) =>
      detail.append(actual(r, i, dayRuns.length, target)),
    );
  } else {
    const emptyDay = el("div", "", "rest-day");
    const template = byId("rest-art") as HTMLTemplateElement;
    emptyDay.append(
      template.content.cloneNode(true),
      el("strong", target ? "尚无实跑记录" : "当天暂无安排"),
    );
    const nextDate = sessions.find(
      (s) =>
        s.date > selected &&
        s.date >= today &&
        !runs.some((r) => r.date === s.date),
    );
    if (nextDate && !target) {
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
    const p = sessions.find((t) => t.date === date),
      rr = runs.filter((r) => r.date === date),
      done = total(rr);
    if (list && !p && !done) continue;
    const b = el("button", "", "run-day") as HTMLButtonElement;
    b.dataset.day = date;
    b.setAttribute("aria-pressed", String(date === selected));
    if (date === today) b.setAttribute("aria-current", "date");
    b.setAttribute(
      "aria-label",
      [
        date,
        p ? "计划 " + p.type + " " + km(p.distanceKm) + " 公里" : "",
        p?.startTime ?? "",
        done ? "实跑 " + km(done) + " 公里 " + rr.map(interval).join(" ") : "",
      ].join(" "),
    );
    b.append(
      el("span", list ? n + " 日 · 周" + weekday(date) : n, "run-number"),
    );
    if (p)
      b.append(
        el(
          "span",
          (list ? p.type + " " + (p.startTime ?? "") + " · " : "") +
            km(p.distanceKm) +
            (list ? " km" : ""),
          "run-goal",
        ),
      );
    if (done)
      b.append(
        el(
          "span",
          (list
            ? "实跑 " +
              (rr.length > 1 ? rr.length + " 次" : rr[0].startTime) +
              " · "
            : "") +
            km(done) +
            (list ? " km" : ""),
          "run-done",
        ),
      );
    if (!list) {
      const time = rr[0]?.startTime ?? p?.startTime;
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
    grid.append(el("p", "这个月还没有计划或实跑记录。", "run-blank"));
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
  const head = el("div", "", "run-between");
  head.append(el("h3", "每周跑量"), el("small", "按周一至周日统计 · 仅含本月"));
  const chart = el("div", "", "weekly-chart");
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    const dates = cells.slice(i, i + 7).filter((d) => d.startsWith(month));
    const goal = total(targets.filter((t) => dates.includes(t.date)));
    const done = total(runs.filter((r) => dates.includes(r.date)));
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
      row.append(el("span", (i ? "实跑 " : "计划 ") + km(distance) + " km"));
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
    ...data.runs.map((r) => r.date),
    ...data.plans.flatMap((p) => p.sessions.map((s) => s.date)),
  ]
    .filter((d) => d.startsWith(month))
    .sort();
  selected = localDate().startsWith(month)
    ? localDate()
    : (dates[0] ?? month + "-01");
  draw();
}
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
