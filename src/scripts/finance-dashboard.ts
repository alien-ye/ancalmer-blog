import {
  visibleSnapshots,
  summarize,
  money,
  percent,
  type FinanceSnapshot,
} from "../lib/finance-core";

const root = document.getElementById("finance-dashboard");
if (root) {
  const payload = JSON.parse(
    root.querySelector("#finance-snapshots")!.textContent || "{}",
  );
  const snapshots = visibleSnapshots(payload.snapshots ?? []);
  const select = root.querySelector<HTMLSelectElement>("#finance-date")!;
  let active = snapshots.at(-1);
  let metric: "weeklyAnnualizedPct" | "dailyAnnualizedPct" =
    "weeklyAnnualizedPct";
  let days = 30;
  let historyMode: "income" | "weekly" = "income";
  let historyProductId = active?.products[0]?.id ?? "";
  const setText = (id: string, text: string) => {
    root.querySelector(`#${id}`)!.textContent = text;
  };
  const time = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Singapore",
    dateStyle: "medium",
    timeStyle: "short",
  });
  const dayNumber = (date: string) =>
    Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    className?: string,
  ) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function drawRates(snapshot: FinanceSnapshot) {
    const container = root!.querySelector("#finance-rate-chart")!;
    const products = snapshot.products
      .slice()
      .sort(
        (a, b) =>
          (b[metric] ?? -Infinity) - (a[metric] ?? -Infinity) ||
          a.id.localeCompare(b.id),
      );
    const known = products
      .map((product) => product[metric])
      .filter((value): value is number => value !== null);
    const min = Math.min(0, ...known),
      max = Math.max(0, ...known);
    const span = max - min || 1,
      zero = (-min / span) * 100;
    const nodes = products.map((product) => {
      const value = product[metric];
      const row = element(
        "div",
        undefined,
        `finance-rate${value === null ? " is-pending" : ""}`,
      );
      const name = element("span", product.name);
      name.append(element("small", product.bank));
      const track = element("span", undefined, "finance-rate-track");
      track.setAttribute("aria-hidden", "true");
      track.style.setProperty("--zero", `${zero}%`);
      if (value !== null) {
        const end = ((value - min) / span) * 100;
        const fill = element(
          "span",
          undefined,
          `finance-rate-fill${value < 0 ? " is-negative" : ""}${value === 0 ? " is-zero" : ""}`,
        );
        fill.style.left = `${Math.min(zero, end)}%`;
        fill.style.width = `${Math.abs(end - zero)}%`;
        track.append(fill);
      }
      row.append(name, track, element("strong", percent(value)));
      return row;
    });
    container.replaceChildren(...nodes);
    setText(
      "finance-rate-coverage",
      `${metric === "weeklyAnnualizedPct" ? "一周年化" : "今日年化"}已公布 ${known.length} / ${products.length} 只`,
    );
  }
  function drawHistory(snapshot: FinanceSnapshot) {
    const container = root!.querySelector("#finance-history-chart")!;
    const end = dayNumber(snapshot.valuationDate),
      start = end - days + 1;
    const records = snapshots
      .filter(
        (item) =>
          dayNumber(item.valuationDate) >= start &&
          dayNumber(item.valuationDate) <= end,
      )
      .map((item) => {
        const summary = summarize(item);
        return {
          snapshot: item,
          ...summary,
          value:
            historyMode === "income"
              ? summary.totalCents
              : (item.products.find(
                  (product) => product.id === historyProductId,
                )?.weeklyAnnualizedPct ?? null),
        };
      });
    const known = records.filter((record) => record.value !== null);
    if (!known.length) {
      container.replaceChildren(
        element(
          "p",
          historyMode === "income"
            ? "所选日期范围尚无已公布收益。"
            : "所选产品在此日期范围尚无已公布的一周年化数据。",
          "finance-empty",
        ),
      );
      return;
    }
    const width = Math.max(260, container.clientWidth),
      height = 210,
      left = 59,
      right = width - 20,
      top = 20,
      bottom = 170;
    const values = known.map((record) => record.value!);
    const lo = Math.min(0, ...values),
      hi = Math.max(0, ...values),
      spread = hi - lo || (historyMode === "income" ? 100 : 1);
    const min = lo - (lo < 0 ? spread * 0.15 : 0),
      max = hi + spread * 0.15;
    const first = dayNumber(records[0]!.snapshot.valuationDate),
      last = dayNumber(records.at(-1)!.snapshot.valuationDate);
    const x = (date: string) =>
      first === last
        ? (left + right) / 2
        : left + ((dayNumber(date) - first) / (last - first)) * (right - left);
    const y = (value: number) =>
      bottom - ((value - min) / (max - min)) * (bottom - top);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("role", "img");
    svg.setAttribute(
      "aria-label",
      `近${days}天${historyMode === "income" ? "已知收益" : "产品一周年化"}，${known.length}天有数据；缺失日期不补零`,
    );
    const add = (tag: string, attrs: Record<string, string>, text?: string) => {
      const node = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs))
        node.setAttribute(key, value);
      if (text !== undefined) node.textContent = text;
      svg.append(node);
      return node;
    };
    for (let index = 0; index < 4; index++) {
      const value = min + ((max - min) * index) / 3,
        pos = y(value);
      add("line", {
        x1: String(left),
        x2: String(right),
        y1: String(pos),
        y2: String(pos),
        class: "finance-gridline",
      });
      add(
        "text",
        { x: String(left - 9), y: String(pos + 4), "text-anchor": "end" },
        historyMode === "weekly"
          ? percent(value)
          : Math.abs(value) >= 100_000
            ? new Intl.NumberFormat("zh-CN", {
                notation: "compact",
                maximumFractionDigits: 1,
              }).format(value / 100)
            : money(Math.round(value)),
      );
    }
    let path = "",
      previous: number | null = null;
    for (const record of records) {
      if (record.value === null) {
        previous = null;
        continue;
      }
      const date = dayNumber(record.snapshot.valuationDate);
      path += `${previous !== null && date - previous === 1 ? "L" : "M"}${x(record.snapshot.valuationDate)},${y(record.value)} `;
      previous = date;
    }
    add("path", { d: path, class: "finance-trend-line" });
    for (const record of known) {
      const circle = add("circle", {
        cx: String(x(record.snapshot.valuationDate)),
        cy: String(y(record.value!)),
        r: "4",
        class: `finance-dot${historyMode === "income" && record.pending ? " is-partial" : ""}${record.value! < 0 ? " is-negative" : ""}`,
      });
      const title = document.createElementNS(ns, "title");
      title.textContent =
        historyMode === "income"
          ? `${record.snapshot.valuationDate}：${money(record.value, true)}元，金额已公布${record.known}/${record.snapshot.products.length}只`
          : `${record.snapshot.valuationDate}：${percent(record.value)}`;
      circle.append(title);
    }
    const labels =
      records.length === 1
        ? [records[0]!]
        : [
            records[0]!,
            ...(width > 500 && records.length > 3
              ? [records[Math.floor(records.length / 2)]!]
              : []),
            records.at(-1)!,
          ];
    for (const record of labels)
      add(
        "text",
        {
          x: String(x(record.snapshot.valuationDate)),
          y: "195",
          "text-anchor": "middle",
        },
        record.snapshot.valuationDate.slice(5),
      );
    container.replaceChildren(svg);
    if (records.length === 1)
      container.append(
        element(
          "p",
          "当前仅有一天记录；后续更新后逐日积累历史。",
          "finance-chart-note",
        ),
      );
    if (
      historyMode === "income" &&
      records.some((record) => record.pending > 0)
    )
      container.append(
        element(
          "p",
          "空心点：该日部分产品尚未公布金额。",
          "finance-chart-note",
        ),
      );
  }
  function render() {
    if (!active) return;
    const snapshot = active,
      summary = summarize(snapshot);
    const weekly = snapshot.products
      .map((product) => product.weeklyAnnualizedPct)
      .filter((value): value is number => value !== null);
    const income = root!.querySelector("#finance-income")!;
    income.replaceChildren(
      document.createTextNode(money(summary.totalCents, true)),
      element("span", " 元"),
    );
    income.classList.toggle(
      "finance-text-positive",
      summary.totalCents !== null && summary.totalCents > 0,
    );
    income.classList.toggle(
      "finance-text-negative",
      summary.totalCents !== null && summary.totalCents < 0,
    );
    setText(
      "finance-coverage",
      `金额已公布 ${summary.known} / ${snapshot.products.length} 只`,
    );
    root!
      .querySelector("#finance-pending")!
      .replaceChildren(
        document.createTextNode(String(summary.pending)),
        element("span", " 只"),
      );
    setText(
      "finance-weekly-max",
      weekly.length ? percent(Math.max(...weekly)) : "未公布",
    );
    setText("finance-product-count", `${snapshot.products.length} 只产品`);
    const status = root!.querySelector("#finance-status")!;
    const today = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Singapore",
    }).format(new Date());
    const isOld = dayNumber(today) - dayNumber(snapshot.valuationDate) > 2;
    const historical = snapshot !== snapshots.at(-1);
    status.textContent = snapshot.isExample
      ? "示例数据 · 等待 bot 首次正式上报"
      : historical
        ? `历史记录 · ${snapshot.valuationDate}`
        : isOld
          ? `最近口径 ${snapshot.valuationDate} · 数据已超过两天，请留意后续更新`
          : `最近口径：${snapshot.valuationDate}`;
    status.classList.toggle("is-example", snapshot.isExample);
    status.classList.toggle(
      "is-stale",
      !snapshot.isExample && !historical && isOld,
    );
    const warnings = root!.querySelector<HTMLElement>("#finance-warnings")!;
    const mismatches = summary.banks.filter(
      (bank) => bank.discrepancyCents !== null && bank.discrepancyCents !== 0,
    );
    warnings.replaceChildren(
      ...mismatches.map((bank) =>
        element(
          "p",
          `${bank.bank}金额待核对：逐项 ${money(bank.calculatedCents)} 元，原报小计 ${money(bank.reportedCents)} 元，相差 ${money(Math.abs(bank.discrepancyCents!))} 元。`,
        ),
      ),
    );
    warnings.hidden = mismatches.length === 0;
    const rows = snapshot.products
      .slice()
      .sort(
        (a, b) =>
          a.bank.localeCompare(b.bank, "zh-CN") || a.id.localeCompare(b.id),
      )
      .map((product) => {
        const row = element("tr"),
          name = element("td");
        name.append(
          element("small", product.bank),
          document.createTextNode(product.name),
        );
        row.append(
          name,
          ...[
            product.holdingDays === null ? "—" : `${product.holdingDays}天`,
            percent(product.dailyAnnualizedPct),
            percent(product.weeklyAnnualizedPct),
            money(product.dailyIncomeCents),
          ].map((value) => element("td", value)),
        );
        return row;
      });
    root!.querySelector("#finance-products")!.replaceChildren(...rows);
    root!
      .querySelector("#finance-bank-totals")!
      .replaceChildren(
        ...summary.banks.map((bank) =>
          element(
            "span",
            `${bank.bank}已知收益：${money(bank.calculatedCents, true)} 元 · ${bank.known}/${bank.products.length} 只`,
          ),
        ),
      );
    setText(
      "finance-reported-at",
      `数据报送：${time.format(new Date(snapshot.reportedAt))}（UTC+8）`,
    );
    setText("finance-source", snapshot.source);
    root!
      .querySelectorAll<HTMLButtonElement>("[data-metric]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.metric === metric),
        ),
      );
    root!
      .querySelectorAll<HTMLButtonElement>("[data-days]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(Number(button.dataset.days) === days),
        ),
      );
    setText(
      "finance-history-title",
      historyMode === "income" ? "每日已知收益" : "产品一周年化走势",
    );
    root!.querySelector<HTMLElement>("#finance-history-product-label")!.hidden =
      historyMode !== "weekly";
    root!.querySelector<HTMLSelectElement>("#finance-history-product")!.value =
      historyProductId;
    root!
      .querySelectorAll<HTMLButtonElement>("[data-history]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.history === historyMode),
        ),
      );
    drawRates(snapshot);
    drawHistory(snapshot);
  }
  select.addEventListener("change", () => {
    active = snapshots.find(
      (snapshot) => snapshot.valuationDate === select.value,
    );
    render();
  });
  root.querySelectorAll<HTMLButtonElement>("[data-metric]").forEach((button) =>
    button.addEventListener("click", () => {
      metric =
        button.dataset.metric === "dailyAnnualizedPct"
          ? "dailyAnnualizedPct"
          : "weeklyAnnualizedPct";
      render();
    }),
  );
  root.querySelectorAll<HTMLButtonElement>("[data-days]").forEach((button) =>
    button.addEventListener("click", () => {
      days = Number(button.dataset.days);
      render();
    }),
  );
  let lastWidth = 0;
  root.querySelectorAll<HTMLButtonElement>("[data-history]").forEach((button) =>
    button.addEventListener("click", () => {
      historyMode = button.dataset.history === "weekly" ? "weekly" : "income";
      render();
    }),
  );
  root
    .querySelector<HTMLSelectElement>("#finance-history-product")!
    .addEventListener("change", (event) => {
      historyProductId = (event.target as HTMLSelectElement).value;
      render();
    });
  new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? 0;
    if (Math.abs(width - lastWidth) > 1) {
      lastWidth = width;
      if (active) drawHistory(active);
    }
  }).observe(root.querySelector("#finance-history-chart")!);
  render();
}
