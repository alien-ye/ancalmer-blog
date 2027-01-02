(() => {
  const root = document.getElementById("plan");
  const edit =
    root.hasAttribute("data-edit") &&
    location.origin === "https://edit.ancalmer.com";
  const url = edit ? "/api" : "https://plan-data.ancalmer.com/board.json";
  const lanes = {
    todo: "待办",
    doing: "进行中",
    done: "已完成",
    backlog: "待排期",
  };
  const tabs = ["本轮计划", "待排期", "项目", "日志", "复盘", "历史"];
  const prefixes = ["", "日志｜", "复盘｜"];
  const node = (tag, text = "", cls = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    element.className = cls;
    return element;
  };
  const button = (label, fn) => {
    const b = node("button", label);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  const time = (date, clock = false) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      ...(clock ? { hour: "2-digit", minute: "2-digit" } : {}),
    }).format(new Date(date));
  const kind = (t) =>
    lessonFor(t)
      ? -1
      : prefixes.findIndex((p, i) => i > 0 && t.title.startsWith(p));
  let board,
    tab = null,
    selectedWeek = "",
    selectedDay = "",
    dateFilter = "",
    busy = false,
    drag;
  const status = node("p", "", "notice");
  status.setAttribute("role", "status");
  const lane = (t) =>
    t.state === "completed" ? "done" : t.state === "started" ? "doing" : "todo";
  const groupName = (t) =>
    t.cycle == null ? "未分配周期" : "Sprint " + t.cycle;

  const errors = {
    PERMISSION: "Linear 拒绝读取，请检查只读密钥和团队权限。",
    LIMIT: "Linear 请求过于频繁，请稍后再试。",
    TEAM: "团队与配置不匹配，请核对 Linear 团队。",
    SETTINGS: "缺少 Linear 配置，请检查 Worker 密钥。",
    QUERY: "Linear 未接受任务查询。",
    VARIABLE: "Linear 查询参数与接口定义不符。",
    FIELD: "Linear 查询字段与接口定义不符。",
    COMPLEXITY: "Linear 查询过于复杂。",
    PAGINATION: "任务列表没有完整返回。",
  };
  async function load(saved = false) {
    let detail = "读取失败，请刷新页面后重试。";
    try {
      const res = await fetch(url, {
        redirect: "error",
        credentials: edit ? "same-origin" : "omit",
        cache: "no-store",
      });
      if (!res.ok) {
        if (edit && [401, 403].includes(res.status))
          detail = "登录已过期或邮箱未获授权，请刷新页面重新登录。";
        else if (edit) {
          const { code } = await res.json().catch(() => ({}));
          detail = Object.hasOwn(errors, code)
            ? errors[code]
            : "暂时无法读取 Linear，请稍后再试。";
        }
        throw new Error();
      }
      board = await res.json();
      if (!Array.isArray(board.items)) throw new Error();
      draw();
      status.textContent = saved ? "已写入 Linear，公开页面会稍后同步。" : "";
    } catch {
      root.replaceChildren(
        node("h1", "计划"),
        node(
          "p",
          saved
            ? "已提交，暂时无法重新读取。请勿重复提交。"
            : edit
              ? detail
              : "暂时读不到公开计划，请稍后再试。",
        ),
        button("重新读取", () => load()),
      );
    }
  }
  async function send(update) {
    if (busy) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    status.textContent = "保存中…";
    try {
      const res = await fetch("/api", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(update),
      });
      if (!res.ok) {
        status.textContent =
          res.status === 409
            ? "任务已变化，请刷新再编辑。"
            : res.status === 400
              ? "检查标题、Cycle 和任务状态设置。"
              : "提交失败，请刷新核对登录状态和任务。";
        return;
      }
      await load(true);
      return true;
    } catch {
      status.textContent = "未确认保存结果，请刷新核对后再操作。";
    } finally {
      busy = false;
      root.removeAttribute("aria-busy");
    }
  }
  function importCompletions() {
    const file = node("input");
    file.type = "file";
    file.accept = ".json";
    file.onchange = async () => {
      try {
        const source = file.files[0];
        if (!source || source.size > 32768) throw new Error();
        const payload = JSON.parse(await source.text());
        if (
          payload.format !== "agent-completions-v1" ||
          !Array.isArray(payload.done)
        )
          throw new Error();
        const keys = board.items
          .filter(
            (t) =>
              study(t) &&
              t.state !== "completed" &&
              payload.done.includes(t.key),
          )
          .map((t) => t.key);
        if (!keys.length) {
          status.textContent = "没有新增完成记录。";
          return;
        }
        if (
          !confirm("将以下任务标记为完成，保留原周期和日期：" + keys.join("、"))
        )
          return;
        for (const key of keys) {
          const item = board.items.find((t) => t.key === key);
          if (!item || !study(item)) break;
          if (
            item.state !== "completed" &&
            !(await modify(item, { lane: "done" }))
          )
            return;
        }
      } catch {
        status.textContent = "离线文件无效，请重新导出。";
      }
    };
    file.click();
  }
  const modify = (t, update) =>
    send({ key: t.key, updatedAt: t.updatedAt, ...update });
  function select(options, value, label) {
    const s = node("select");
    s.setAttribute("aria-label", label);
    for (const [v, name] of Object.entries(options))
      s.add(new Option(name, v, false, v === value));
    return s;
  }
  const today = () =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(
      new Date(),
    );
  function dayLabel(date) {
    return (
      (date === today() ? "今天 · " : "") + date.slice(5).replace("-", "/")
    );
  }
  function card(t, canMove, expandLesson = false) {
    const box = node("article");
    const k = kind(t);
    const lesson = lessonFor(t);
    const title = k > 0 ? t.title.slice(prefixes[k].length) : t.title;
    const heading =
      tab === 6 ? title.replace(/^Agent W\d+ D\d+ · .+?｜/u, "") : title;
    box.append(
      node(
        "small",
        [t.key, t.project, k > 0 ? time(t.createdAt) : null]
          .filter(Boolean)
          .join("  ·  "),
      ),
      node(
        "h3",
        lesson ? heading.split(/ · (?:阅读|反问|验收)：/u)[0] : heading,
      ),
    );
    if (t.dueDate) {
      const due = node(
        "time",
        (t.dueDate === today() ? "今天 · " : "") + t.dueDate + " 截止",
        "deadline",
      );
      due.dateTime = t.dueDate;
      box.append(due);
    }
    if (edit) {
      const tools = node("div", "", "tools");
      if (canMove) {
        const s = select(
          study(t)
            ? { todo: "待办", doing: "进行中", done: "已完成" }
            : board.cycle
              ? lanes
              : { backlog: lanes.backlog },
          !study(t) && (t.cycle == null || t.upcoming) ? "backlog" : lane(t),
          "调整 " + t.key,
        );
        s.onchange = () => {
          const next = s.value;
          s.value =
            !study(t) && (t.cycle == null || t.upcoming) ? "backlog" : lane(t);
          modify(t, {
            lane: next,
            ...(!lesson && (!t.cycle || t.upcoming) && next !== "backlog"
              ? { moveToCurrent: true }
              : {}),
          });
        };
        tools.append(s);
        box.draggable = true;
        box.ondragstart = (e) => {
          drag = t;
          e.dataTransfer.setData("text/plain", t.key);
        };
        box.ondragend = () => {
          drag = null;
        };
      }
      tools.append(
        button("改写", () => {
          const title = prompt("公开内容（最多 200 字，含前缀）", t.title);
          if (title?.trim() && title !== t.title) modify(t, { title });
        }),
        button("撤下", () => {
          if (confirm("在 Linear 中取消 " + t.key + " 并从公开计划撤下？"))
            modify(t, { lane: "cancel" });
        }),
      );
      box.append(tools);
    }
    if (lesson) {
      const content = lesson.content.cloneNode(true);
      content.querySelector("details").open =
        expandLesson || t.dueDate === today();
      box.append(content);
    }
    return box;
  }
  function compose() {
    const form = node("form"),
      input = node("input");
    const k = tab === 3 ? 1 : tab === 4 ? 2 : 0;
    input.placeholder = k ? "写一条公开" + tabs[tab] : "添加一项公开任务";
    input.setAttribute("aria-label", input.placeholder);
    input.required = true;
    input.maxLength = 200 - prefixes[k].length;
    const submit = node("button", "发布", "primary");
    submit.type = "submit";
    form.append(input, submit);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (input.value.trim()) {
        dateFilter = "";
        send({
          title: prefixes[k] + input.value.trim(),
          lane: k ? "done" : tab === 1 ? "backlog" : "todo",
        });
      }
    };
    return form;
  }
  function lessonFor(t) {
    return document.getElementById("lesson-" + t.key);
  }
  function study(t) {
    const template = lessonFor(t);
    return t.dueDate && template ? template.dataset : null;
  }
  function progressFor(label, items) {
    const row = node("div", "", "progress");
    const meter = node("progress");
    meter.max = items.length || 1;
    meter.value = items.filter((t) => lane(t) === "done").length;
    meter.setAttribute("aria-label", label + "完成进度");
    row.append(
      node(
        "span",
        label + " · 已完成 " + meter.value + " / " + items.length + " 项",
      ),
      meter,
    );
    return row;
  }
  function overview(tasks) {
    const pending = tasks.filter((t) => lane(t) !== "done");
    const next =
      pending.find((t) => t.dueDate === today()) ??
      pending.find((t) => lane(t) === "doing") ??
      pending[0];
    const panel = node("section", "", "overview");
    const focus = node("div", "", "focus");
    const link = node("a");
    link.href = "/plan/guide/";
    if (next) {
      const { week, day, topic } = study(next);
      const label =
        next.dueDate === today()
          ? "今日学习"
          : next.dueDate < today()
            ? "继续学习"
            : "下一课";
      focus.append(
        node(
          "small",
          label +
            "   /   第 " +
            week +
            " 周 · D" +
            day +
            "   /   " +
            next.dueDate,
        ),
        node(
          "h2",
          lessonFor(next)
            .content.querySelector("summary")
            .textContent.replace(/^学习讲义 · /, ""),
        ),
        node("p", topic),
      );
      link.href += "#" + next.key;
      link.textContent = "开始学习 →";
    } else {
      focus.append(node("small", "课程完成"), node("h2", "所有课程已完成"));
      link.textContent = "回顾讲义 →";
    }
    focus.append(link);
    const stats = progressFor("课程", tasks);
    stats.prepend(
      node(
        "strong",
        Math.round((100 * (tasks.length - pending.length)) / tasks.length) +
          "%",
      ),
    );
    panel.append(focus, stats);
    return panel;
  }
  let month = "";
  function monthPanel(tasks) {
    const byDate = new Map(tasks.map((t) => [t.dueDate, t]));
    const months = [...new Set(tasks.map((t) => t.dueDate.slice(0, 7)))];
    if (!months.includes(month))
      month = months.includes(today().slice(0, 7))
        ? today().slice(0, 7)
        : months[0];
    const index = months.indexOf(month);
    const panel = node("section", "", "month");
    const header = node("div", "", "month-head");
    const [year, m] = month.split("-").map(Number);
    const title = node("h2", year + " 年 " + m + " 月");
    title.setAttribute("aria-live", "polite");
    function refresh(selector) {
      draw();
      const el = root.querySelector(selector);
      el.focus({ preventScroll: true });
      const agenda = root.querySelector(".agenda");
      if (
        matchMedia("(max-width: 860px)").matches &&
        selectedWeek &&
        selectedWeek !== "*"
      ) {
        agenda.focus({ preventScroll: true });
        agenda.scrollIntoView({ block: "start" });
      } else if (agenda.getBoundingClientRect().top < 0)
        agenda.scrollIntoView({ block: "start" });
    }
    function arrow(delta) {
      const b = button(delta < 0 ? "‹" : "›", () => {
        month = months[index + delta];
        selectedWeek = selectedDay = "";
        refresh(
          months[index + 2 * delta]
            ? delta > 0
              ? ".month-head button:last-child"
              : ".month-head button:first-child"
            : ".month-head button:not(:disabled)",
        );
      });
      b.disabled = !months[index + delta];
      b.setAttribute("aria-label", delta < 0 ? "上个月" : "下个月");
      return b;
    }
    header.append(arrow(-1), title, arrow(1));
    const grid = node("div", "", "dates");
    grid.setAttribute("role", "group");
    grid.setAttribute(
      "aria-label",
      title.textContent + "，方向键移动，回车选择课程",
    );
    for (const label of ["周", "一", "二", "三", "四", "五", "六", "日"])
      grid.append(node("small", label));
    const offset = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7;
    const length = new Date(Date.UTC(year, m, 0)).getUTCDate();
    const iso = (d) => month + "-" + String(d).padStart(2, "0");
    const focusDate =
      selectedDay ||
      (byDate.has(today()) && today().startsWith(month)
        ? today()
        : tasks.find((t) => t.dueDate.startsWith(month)).dueDate);
    for (let start = 1 - offset; start <= length; start += 7) {
      const days = Array.from({ length: 7 }, (_, i) => start + i);
      const first = days.map((d) => byDate.get(iso(d))).find(Boolean);
      if (first) {
        const { week, topic } = study(first);
        const w = button("W" + String(week).padStart(2, "0"), () => {
          selectedWeek = week;
          selectedDay = "";
          refresh(".dates .week[aria-pressed=true]");
        });
        w.className = "week";
        w.setAttribute("aria-label", "第 " + week + " 周 · " + topic);
        w.setAttribute(
          "aria-pressed",
          String(week === selectedWeek && !selectedDay),
        );
        grid.append(w);
      } else grid.append(node("span"));
      for (const d of days) {
        const key = iso(d),
          t = byDate.get(key);
        if (!t) {
          grid.append(node("span", d > 0 && d <= length ? String(d) : ""));
          continue;
        }
        const b = button(String(d), () => {
          selectedDay = key;
          selectedWeek = study(t).week;
          refresh(".dates .date[aria-pressed=true]");
        });
        b.className = "date " + lane(t);
        b.dataset.date = key;
        b.tabIndex = key === focusDate ? 0 : -1;
        if (key === today()) b.setAttribute("aria-current", "date");
        b.setAttribute("aria-pressed", String(key === selectedDay));
        b.setAttribute(
          "aria-label",
          key + " · " + study(t).topic + " · " + lanes[lane(t)],
        );
        b.onkeydown = (e) => {
          const moves = {
            ArrowLeft: -1,
            ArrowRight: 1,
            ArrowUp: -7,
            ArrowDown: 7,
          };
          const step = moves[e.key];
          if (!step) return;
          e.preventDefault();
          for (let j = d + step; j >= 1 && j <= length; j += step) {
            const next = grid.querySelector('[data-date="' + iso(j) + '"]');
            if (next) {
              b.tabIndex = -1;
              next.tabIndex = 0;
              next.focus();
              break;
            }
          }
        };
        grid.append(b);
      }
    }
    const legend = node("div", "", "legend");
    for (const id of ["todo", "doing", "done"])
      legend.append(node("span", lanes[id], id));
    const actions = node("div", "", "month-actions");
    for (const [label, all] of [
      ["整月课程", false],
      ["全部课程", true],
    ]) {
      const b = button(label, () => {
        selectedDay = "";
        selectedWeek = all ? "*" : "";
        refresh(".month-actions [aria-pressed=true]");
      });
      b.setAttribute("aria-pressed", String(selectedWeek === (all ? "*" : "")));
      actions.append(b);
    }
    panel.append(header, grid, legend, actions);
    return panel;
  }
  function calendar(tasks) {
    const weeks = new Map();
    for (const t of tasks) {
      const week = study(t).week;
      if (!weeks.has(week)) weeks.set(week, []);
      weeks.get(week).push(t);
    }
    let agenda = root;
    if (!edit) {
      const layout = node("div", "", "planner");
      agenda = node("div", "", "agenda");
      agenda.tabIndex = -1;
      if (selectedWeek && selectedWeek !== "*") {
        const back = button("↑ 返回月历", () => {
          root
            .querySelector(".dates [aria-pressed=true]")
            .focus({ preventScroll: true });
          root.querySelector(".month").scrollIntoView({ block: "start" });
        });
        back.className = "back-month";
        agenda.append(back);
      }
      layout.append(monthPanel(tasks), agenda);
      root.append(layout);
    } else {
      const controls = node("div", "", "due-filter");
      const weekSelect = select({ "": "全部周" }, "", "选择学习周");
      for (const w of weeks.keys())
        weekSelect.add(new Option("第 " + Number(w) + " 周", w));
      weekSelect.value = selectedWeek;
      const daySelect = select(
        {
          "": "全部日期",
          ...Object.fromEntries(
            tasks
              .filter((t) => !selectedWeek || study(t).week === selectedWeek)
              .map((t) => [t.dueDate, t.dueDate]),
          ),
        },
        selectedDay,
        "选择学习日期",
      );
      weekSelect.onchange = () => {
        selectedWeek = weekSelect.value;
        selectedDay = "";
        draw();
      };
      daySelect.onchange = () => {
        selectedDay = daySelect.value;
        draw();
      };
      controls.append(
        weekSelect,
        daySelect,
        button("显示全部", () => {
          selectedWeek = selectedDay = "";
          draw();
        }),
      );
      root.append(controls, progressFor("全部 " + weeks.size + " 周", tasks));
    }
    for (const [week, days] of weeks) {
      if (selectedWeek && selectedWeek !== "*" && selectedWeek !== week)
        continue;
      const shown = days.filter((t) =>
        selectedDay
          ? t.dueDate === selectedDay
          : edit || selectedWeek || t.dueDate.startsWith(month),
      );
      if (!shown.length) continue;
      const section = node("section", "", "study-week");
      section.append(
        node("h2", "第 " + Number(week) + " 周 · " + study(days[0]).topic),
        node("small", days[0].dueDate + " 至 " + days.at(-1).dueDate),
      );
      section.append(progressFor("第 " + week + " 周", days));
      if (edit && selectedDay) section.append(progressFor(selectedDay, shown));
      for (const task of shown) {
        const { day } = study(task);
        const item = card(task, true, !!selectedDay);
        const stamp = item.querySelector("time");
        stamp.textContent =
          dayLabel(task.dueDate) +
          " 周" +
          "日一二三四五六"[new Date(task.dueDate).getUTCDay()];
        item.classList.add("study-day", lane(task));
        if (task.dueDate === today()) item.classList.add("today");
        item.querySelector("small").textContent =
          "D" + day + " · " + task.key + " · " + lanes[lane(task)];
        item.prepend(stamp);
        section.append(item);
      }
      agenda.append(section);
    }
  }
  function draw() {
    const c = board.cycle;
    const tasks = board.items.filter((t) => kind(t) < 0);
    const schedule = tasks
      .filter(study)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    if (
      selectedWeek !== "*" &&
      !schedule.some((t) => study(t).week === selectedWeek)
    )
      selectedWeek = "";
    if (
      !schedule.some(
        (t) =>
          t.dueDate === selectedDay &&
          (!selectedWeek || study(t).week === selectedWeek),
      )
    )
      selectedDay = "";
    if (tab === null || (tab === 6 && !schedule.length))
      tab = schedule.length ? 6 : 0;
    const sprint = c ? tasks.filter((t) => t.cycle === c.number) : [];
    const preview =
      tab === 0 &&
      !sprint.length &&
      schedule.length > 0 &&
      today() < schedule[0].dueDate;
    const current = preview
      ? schedule.filter((t) => study(t).week === study(schedule[0]).week)
      : sprint;
    const weekTasks = current
      .filter(study)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const week = tab === 0 && weekTasks.length ? study(weekTasks[0]) : null;
    const dates = [
      ...new Set(current.map((t) => t.dueDate).filter(Boolean)),
    ].sort();
    if (!dates.includes(dateFilter)) dateFilter = "";
    const active = dateFilter
      ? current.filter((t) => t.dueDate === dateFilter)
      : current.sort((a, b) =>
          (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99"),
        );

    const top = node("div", "", "top"),
      intro = node("div");
    intro.append(
      node(
        "small",
        tab === 6
          ? schedule[0].dueDate + " — " + schedule.at(-1).dueDate
          : week
            ? (preview ? "开课预览 · " : "") +
              weekTasks[0].dueDate +
              " — " +
              weekTasks.at(-1).dueDate +
              " · Sprint " +
              weekTasks[0].cycle
            : c
              ? "SPRINT  " +
                String(c.number).padStart(2, "0") +
                "    /    " +
                time(c.startsAt) +
                " – " +
                time(Date.parse(c.endsAt) - 1)
              : "ANCALMER   /   PLANS",
      ),
      node(
        "h1",
        week
          ? "第 " + week.week + " 周 · " + week.topic
          : tab === 6
            ? "Agent 学习计划"
            : !edit && tab !== 0
              ? tabs[tab]
              : edit
                ? "编辑计划"
                : "近期计划",
      ),
    );
    const right = node("div", "", "summary");
    if (edit) right.append(button("导入离线完成记录", importCompletions));
    if (!edit) {
      const guide = node("a", "完整讲义 ↗");
      guide.href = "/plan/guide/";
      right.append(guide);
      const link = node("a", "编辑 ↗");
      link.href = "https://edit.ancalmer.com/";
      right.append(link);
    }
    right.append(node("small", "同步于 " + time(board.syncedAt, true)));
    top.append(intro, right);
    const nav = node("nav");
    nav.setAttribute("aria-label", "计划分类");
    const views = tabs.map((label, i) => ({ label, i }));
    if (schedule.length) views.unshift({ label: "完整计划", i: 6 });
    views.forEach(({ label, i }) => {
      const b = button(label, () => {
        if (!busy) {
          tab = i;
          draw();
          root
            .querySelector('nav [aria-pressed="true"]')
            .focus({ preventScroll: true });
        }
      });
      b.setAttribute("aria-pressed", String(tab === i));
      nav.append(b);
    });
    root.replaceChildren(top, nav, status);
    if (!edit && tab === 6) root.append(overview(schedule));
    if (tab === 6) return calendar(schedule);
    if (!preview && edit && (tab === 1 || (c && [0, 3, 4].includes(tab))))
      root.append(compose());
    if (tab === 0) {
      if (!c && !preview) {
        root.append(
          node(
            "p",
            edit
              ? "暂无进行中的 Sprint。请在 Linear 团队设置中启用 Cycles，也可以先记入待排期。"
              : "暂无进行中的 Sprint，可以浏览待排期与历史记录。",
          ),
        );
        return;
      }
      if (dates.length) {
        const choices = node("div", "", "due-filter");
        choices.setAttribute("role", "group");
        choices.setAttribute("aria-label", "按截止日期筛选");
        for (const date of ["", ...dates]) {
          const b = button(date ? dayLabel(date) : "全部日期", () => {
            dateFilter = date;
            draw();
            root
              .querySelector('.due-filter [aria-pressed="true"]')
              .focus({ preventScroll: true });
          });
          b.setAttribute("aria-pressed", String(date === dateFilter));
          if (date) b.setAttribute("aria-label", date + " 截止");
          choices.append(b);
        }
        root.append(choices);
      }
      const row = progressFor(preview ? "第 1 周预览" : "本轮", current);
      if (dateFilter) root.append(progressFor(dateFilter, active));
      const grid = node("div", "", "lanes");
      for (const id of ["todo", "doing", "done"]) {
        const list = active.filter((t) => lane(t) === id),
          col = node("section", "", id);
        col.append(node("h2", lanes[id] + " · " + list.length));
        if (!edit && !list.length && active.length) continue;
        if (!list.length) col.append(node("p", "暂无任务", "empty"));
        for (const t of list)
          col.append(card(t, !preview, active.length === 1));
        if (edit && !preview) {
          col.ondragover = (e) => {
            if (drag) e.preventDefault();
          };
          col.ondrop = (e) => {
            e.preventDefault();
            if (drag && lane(drag) !== id) modify(drag, { lane: id });
            drag = null;
          };
        }
        grid.append(col);
      }
      root.append(
        row,
        !edit && !active.length ? node("p", "本轮暂无任务。", "empty") : grid,
      );
      return;
    }
    const items =
      tab === 1
        ? tasks.filter(
            (t) =>
              !study(t) &&
              (t.cycle == null || t.upcoming) &&
              lane(t) !== "done",
          )
        : tab === 2
          ? tasks
          : tab === 5
            ? tasks.filter((t) =>
                t.cycle != null
                  ? !t.upcoming && t.cycle !== c?.number
                  : lane(t) === "done",
              )
            : board.items.filter((t) => kind(t) === tab - 2);
    const grouped = new Map();
    for (const t of items) {
      const label =
        tab === 2
          ? t.project ||
            (lessonFor(t) ? "Agent 工程实战 · 55 天" : "未归入项目")
          : tab === 1
            ? t.upcoming
              ? groupName(t)
              : "待排期"
            : groupName(t);
      if (!grouped.has(label)) grouped.set(label, []);
      grouped.get(label).push(t);
    }
    if (!items.length)
      root.append(node("p", "暂无" + tabs[tab] + "记录。", "empty"));
    for (const [label, list] of grouped) {
      root.append(node("h2", label + " · " + list.length));
      for (const t of list) {
        const el = card(t, tab === 1);
        if (tab === 2 || tab === 5)
          el.append(node("small", groupName(t) + " · " + lanes[lane(t)]));
        root.append(el);
      }
    }
  }
  load();
})();
