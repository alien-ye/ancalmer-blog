import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { generateKeyPair, SignJWT } from "jose";
import { handle } from "../worker/index.mjs";
import {
  loadBoard,
  reconcile,
  change,
  Conflict,
  Invalid,
  publish,
  snapshot,
  linear,
} from "../worker/linear.mjs";

const issue = {
  id: "private-id",
  identifier: "A-1",
  title: "写一篇笔记",
  state: { type: "started" },
  project: { name: "博客", url: "private" },
  cycle: { id: "cycle", number: 1 },
  createdAt: "2026-12-14T11:00:00Z",
  updatedAt: "2026-12-15T11:00:00Z",
  description: "private",
};
function fixture() {
  const cache = new Map(),
    calls = [],
    pending = [];
  const team = {
    id: "team",
    activeCycle: {
      id: "cycle",
      number: 1,
      startsAt: "2026-12-14T00:00:00Z",
      endsAt: "2026-12-21T00:00:00Z",
    },
    states: {
      nodes: ["backlog", "unstarted", "started", "completed", "canceled"].map(
        (type) => ({ id: type, type, position: 1 }),
      ),
    },
    issues: { nodes: [issue], pageInfo: { hasNextPage: false } },
  };
  const env = {
    ACCESS_ISSUER: "https://example.cloudflareaccess.com",
    ACCESS_AUD: "editor",
    OWNER_EMAIL: "owner@example.org",
    BOT_CLIENT_ID: "test-client",
    LINEAR_TEAM_ID: "team",
    PUBLIC_LABEL_ID: "published",
    SNAPSHOTS: { get: (k) => cache.get(k), put: (k, v) => cache.set(k, v) },
  };
  const call = async (_, op, vars) => {
    calls.push({ op, vars });
    return op === "board"
      ? { team, viewer: { id: "private-owner" } }
      : { result: { success: true, issue } };
  };
  const run = (req) =>
    handle(
      req,
      env,
      { waitUntil: (p) => pending.push(p) },
      { verifyKey: publicKey, call },
    );
  return { env, team, cache, calls, call, run, pending };
}
const { privateKey, publicKey } = await generateKeyPair("RS256");
const sign = (claims = {}, aud = "editor", exp = "5m") =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256" })
    .setIssuedAt()
    .setExpirationTime(exp)
    .setIssuer("https://example.cloudflareaccess.com")
    .setAudience(aud)
    .sign(privateKey);
const owner = await sign({ email: "owner@example.org" }),
  bot = await sign({ common_name: "test-client" });
const host = "https://edit.ancalmer.com";
const pub = "https://plan-data.ancalmer.com";
function req(path, jwt, body, origin = host) {
  const headers = new Headers({ Origin: origin });
  if (jwt) headers.set("Cf-Access-Jwt-Assertion", jwt);
  const text = body && JSON.stringify(body);
  if (text) {
    headers.set("Content-Type", "application/json");
    headers.set("Content-Length", String(Buffer.byteLength(text)));
  }
  return new Request(new URL(path, host), {
    method: text ? "POST" : "GET",
    headers,
    body: text,
  });
}
const update = { key: "A-1", updatedAt: issue.updatedAt, lane: "done" };

test("public plan route and navigation are published without embedded task credentials", async () => {
  const html = await readFile("dist/plan/index.html", "utf8");
  assert.match(html, /href="\/plan\/" aria-current="page"/);
  assert.match(html, /\/plan-ui\/board.js/);
  assert.match(
    await readFile("dist/sitemap.xml", "utf8"),
    /ancalmer.com\/plan\//,
  );
  assert.doesNotMatch(html, /LINEAR_|OWNER_EMAIL|data-edit/);
});
test("public endpoint only serves current snapshot and never writes", async () => {
  const f = fixture();
  assert.equal((await f.run(req(pub + "/board.json"))).status, 503);
  await publish(f.env, f.call);
  assert.equal(f.cache.size, 2);
  const response = await f.run(req(pub + "/board.json"));
  assert.equal(
    response.headers.get("Access-Control-Allow-Origin"),
    "https://ancalmer.com",
  );
  const data = await response.json();
  assert.equal(data.items[0].key, "A-1");
  assert.ok(!JSON.stringify(data).includes("private"));
  assert.equal(
    (await f.run(req(pub + "/board.json", owner, update))).status,
    405,
  );
  assert.equal((await f.run(req(pub + "/backup:2026-12-14"))).status, 404);
  assert.equal(
    (await f.run(req("https://unknown.example.org/api", owner, update))).status,
    404,
  );
  assert.equal(f.calls.length, 1);
});
test("login requires a valid signed token with the expected audience, expiry and owner", async () => {
  const f = fixture();
  for (const bad of [
    undefined,
    "unsigned",
    await sign({ email: "someone@example.org" }),
    await sign({ email: f.env.OWNER_EMAIL }, "other"),
    await sign({ email: f.env.OWNER_EMAIL }, "editor", "-5m"),
    bot,
  ]) {
    assert.equal((await f.run(req("/api", bad, update))).status, 403);
  }
  assert.equal(f.calls.length, 0);
  assert.equal((await f.run(req("/", owner))).status, 200);
  assert.equal((await f.run(req("/api", owner, update, pub))).status, 403);
  assert.equal((await f.run(req("/api", owner, update))).status, 200);
  await Promise.all(f.pending);
  assert.deepEqual(f.calls[1], {
    op: "update",
    vars: { id: issue.id, input: { stateId: "completed" } },
  });
  assert.ok(f.cache.get("current"));
});
test("bot is isolated from browser, cannot cancel or select arbitrary issues", async () => {
  const f = fixture();
  assert.equal((await f.run(req("/bot", owner))).status, 403);
  assert.equal(
    (await f.run(req("/bot", bot, { ...update, lane: "cancel" }))).status,
    400,
  );
  assert.equal(
    (await f.run(req("/bot", bot, { ...update, key: "OTHER-9" }))).status,
    409,
  );
  assert.equal(
    (await f.run(req("/bot", bot, { title: "学习", lane: "backlog" }))).status,
    200,
  );
  await Promise.all(f.pending);
  assert.deepEqual(
    f.calls.filter((c) => c.op !== "board"),
    [
      {
        op: "create",
        vars: {
          input: {
            teamId: "team",
            labelIds: ["published"],
            title: "学习",
            stateId: "backlog",
            cycleId: null,
          },
        },
      },
    ],
  );
  delete f.env.BOT_CLIENT_ID;
  assert.equal((await f.run(req("/bot", bot))).status, 403);
});
test("validate input and reject stale versions or missing cycle before mutation", async () => {
  const f = fixture();
  for (const body of [
    { ...update, teamId: "other" },
    { title: " ", lane: "todo" },
    { ...update, lane: "__proto__" },
    { title: "x".repeat(201), lane: "doing" },
    { lane: "done" },
  ]) {
    await assert.rejects(change(f.env, body, false, f.call), Invalid);
  }
  await assert.rejects(
    change(f.env, { ...update, updatedAt: "old" }, false, f.call),
    Conflict,
  );
  f.team.activeCycle = null;
  await assert.rejects(
    change(f.env, { ...update, moveToCurrent: true }, false, f.call),
    Invalid,
  );
  assert.ok(f.calls.every((c) => c.op === "board"));
});
test("handle paginated data, filter canceled entries and preserve last good KV on failed refresh", async () => {
  const f = fixture();
  const data = await loadBoard(f.env, async (_, op, vars) => {
    assert.equal(op, "board");
    assert.equal(vars.label, "published");
    return vars.after
      ? { team: f.team }
      : {
          team: {
            ...f.team,
            issues: {
              nodes: [{ ...issue, state: { type: "canceled" } }],
              pageInfo: { endCursor: "more", hasNextPage: true },
            },
          },
        };
  });
  assert.equal(data.issues.length, 2);
  assert.equal(snapshot(data).items.length, 1);
  f.cache.set("current", "preserved");
  f.team.issues.pageInfo = { hasNextPage: true };
  await assert.rejects(publish(f.env, f.call));
  assert.equal(f.cache.get("current"), "preserved");
});
test("Linear read and write keys remain separate and partial GraphQL errors fail closed", async (t) => {
  const f = fixture();
  const keys = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://api.linear.app/graphql");
    keys.push(opts.headers.Authorization);
    return Response.json({ data: {}, errors: [{ message: "private" }] });
  });
  for (const op of ["board", "create", "update"]) {
    await assert.rejects(
      linear(
        { ...f.env, LINEAR_READ_KEY: "read", LINEAR_WRITE_KEY: "write" },
        op,
        {},
      ),
      /Incomplete Linear/,
    );
  }
  assert.deepEqual(keys, ["read", "write", "write"]);
});

test("sync and editor errors expose only diagnostic categories", async (t) => {
  const { refresh } = await import("../worker/index.mjs");
  const f = fixture();
  f.env.LINEAR_READ_KEY = "private";
  const data = {
    errors: [{ message: "Variable private", locations: [{ line: 5 }] }],
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(data, { status: 400 }),
  );
  f.cache.set("current", "previous");
  await assert.rejects(refresh(f.env), /Plan sync failed: VARIABLE/);
  const info = JSON.parse(f.cache.get("last-failure"));
  assert.equal(info.code, "VARIABLE");
  assert.equal(info.line, 5);
  assert.equal(f.cache.get("current"), "previous");
  assert.ok(!JSON.stringify(info).includes("private"));
  assert.equal((await f.run(req(pub + "/last-failure"))).status, 404);
  const result = await handle(
    req("/api", owner),
    f.env,
    {},
    { verifyKey: publicKey },
  );
  assert.equal(result.status, 502);
  assert.deepEqual(await result.json(), {
    code: "VARIABLE",
    line: 5,
    status: 400,
  });
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("private", { status: 403 }),
  );
  await assert.rejects(refresh(f.env), /Plan sync failed: PERMISSION/);
});

test("Workers-compatible redirect mode never forwards the Linear key", async (t) => {
  const f = fixture();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push([url, opts.redirect]);
    return Response.redirect("https://example.org/other", 307);
  });
  await assert.rejects(
    linear({ ...f.env, LINEAR_READ_KEY: "read" }, "board", {}),
    (e) => e.code === "REDIRECT",
  );
  assert.deepEqual(calls, [["https://api.linear.app/graphql", "manual"]]);
});

test("first owner read seeds a missing public cache using only the filtered board", async () => {
  const f = fixture();
  assert.equal((await f.run(req("/bot", bot))).status, 200);
  assert.equal(f.cache.size, 0);
  const response = await f.run(req("/api", owner));
  await Promise.all(f.pending);
  assert.deepEqual(JSON.parse(f.cache.get("current")), await response.json());
  assert.ok(!f.cache.get("current").includes("private"));
  assert.equal(f.calls.length, 2);
  f.cache.set("current", "existing");
  await f.run(req("/api", owner));
  await Promise.all(f.pending);
  assert.equal(f.cache.get("current"), "existing");
});

test("schedule existing tasks in the active cycle using only the key owner's account", async () => {
  const f = fixture();
  const response = await f.run(
    req("/bot", bot, {
      ...update,
      lane: "todo",
      assignToMe: true,
      moveToCurrent: true,
      dueDate: "2026-12-17",
    }),
  );
  assert.equal(response.status, 200);
  await Promise.all(f.pending);
  assert.deepEqual(f.calls[1], {
    op: "update",
    vars: {
      id: issue.id,
      input: {
        dueDate: "2026-12-17",
        assigneeId: "private-owner",
        stateId: "unstarted",
        cycleId: "cycle",
      },
    },
  });
  f.team.issues.nodes = [
    { ...issue, dueDate: "2026-12-17", assignee: { id: "private-owner" } },
  ];
  const result = await (await f.run(req("/bot", bot))).json();
  assert.equal(result.items[0].assignment, "self");
  assert.equal(result.items[0].dueDate, "2026-12-17");
  await publish(f.env, f.call);
  const output = f.cache.get("current");
  assert.doesNotMatch(output, /private-owner|assignment|assignee/);
  assert.equal(JSON.parse(output).items[0].dueDate, "2026-12-17");
});

test("reject invalid dates and arbitrary assignees, protect tasks owned by others", async () => {
  const f = fixture();
  for (const changes of [
    { dueDate: "2026-02-29" },
    { dueDate: "tomorrow" },
    { dueDate: null },
    { dueDate: "2026-01-01T00:00:00Z" },
    { assignToMe: "yes" },
    { assigneeId: "other" },
  ]) {
    await assert.rejects(
      change(f.env, { ...update, ...changes }, true, f.call),
      Invalid,
    );
  }
  f.team.issues.nodes = [{ ...issue, assignee: { id: "someone-else" } }];
  await assert.rejects(
    change(f.env, { ...update, assignToMe: true }, true, f.call),
    Conflict,
  );
  assert.ok(f.calls.every((c) => c.op === "board"));
});

test("date-only updates leave status and cycle unchanged", async () => {
  const f = fixture();
  await change(
    f.env,
    {
      key: issue.identifier,
      updatedAt: issue.updatedAt,
      dueDate: "2028-02-29",
    },
    true,
    f.call,
  );
  assert.deepEqual(f.calls[1].vars.input, { dueDate: "2028-02-29" });
});

test("dated tasks leave backlog and use the matching cycle when available", async () => {
  for (const [dueDate, cycleId] of [
    ["2027-01-04", "jan"],
    ["2027-01-10", "jan"],
    ["2027-01-11", null],
  ]) {
    const f = fixture();
    f.team.issues.nodes = [
      { ...issue, dueDate, cycle: null, state: { type: "backlog" } },
    ];
    const call = (env, op, vars) =>
      op === "cycles"
        ? {
            team: {
              id: "team",
              cycles: {
                nodes: [
                  {
                    id: "jan",
                    startsAt: "2027-01-03T16:00:00Z",
                    endsAt: "2027-01-10T16:00:00Z",
                  },
                ],
              },
            },
          }
        : f.call(env, op, vars);
    await change(f.env, { ...update, lane: "scheduled" }, true, call);
    assert.deepEqual(f.calls.at(-1).vars.input, {
      stateId: "unstarted",
      cycleId,
    });
  }
});
test("scheduling cannot reset work in progress or bypass the recorded date", async () => {
  const f = fixture();
  for (const [state, dueDate] of [
    ["started", "2027-01-04"],
    ["completed", "2027-01-04"],
    ["backlog", null],
  ]) {
    f.team.issues.nodes = [{ ...issue, dueDate, state: { type: state } }];
    await assert.rejects(
      change(f.env, { ...update, lane: "scheduled" }, true, f.call),
      Invalid,
    );
  }
});

test("each calendar lesson has a matching printable chapter and three steps", async () => {
  const { reading, lessons } = JSON.parse(
    await readFile("src/lib/agent-lessons.json", "utf8"),
  );
  const board = await readFile("dist/plan/index.html", "utf8");
  const guide = await readFile("dist/plan/guide/index.html", "utf8");
  assert.equal(lessons.length, 55);
  assert.equal(new Set(lessons.map((l) => l.key)).size, 55);
  for (const [i, l] of lessons.entries()) {
    assert.equal(l.week, Math.floor(i / 5) + 1);
    assert.equal(l.day, (i % 5) + 1);
    assert.equal(l.steps.length, 3);
    for (const field of [
      l.title,
      l.concept,
      l.example,
      l.deliverable,
      l.question,
      ...l.steps,
    ])
      assert.ok(field.trim());
    for (const name of l.reading)
      assert.equal(new URL(reading[name]).protocol, "https:");
    assert.ok(board.includes('id="lesson-' + l.key + '"'));
    assert.ok(guide.includes('id="' + l.key + '"'));
  }
});
test("experiment matrix covers 9 conditions with five trials each", async () => {
  const [, ...rows] = (await readFile("dist/plan/experiment.csv", "utf8"))
    .trim()
    .split(/\r?\n/);
  assert.equal(rows.length, 45);
  assert.equal(new Set(rows).size, 45);
  for (const row of rows) assert.equal(row.split(",").length, 13);
});

test("status changes never reparent future, historical, or unscheduled work", async () => {
  for (const cycle of [null, { number: 8, isFuture: true }, { number: 0 }]) {
    for (const lane of ["todo", "doing", "done"]) {
      const f = fixture();
      f.team.issues.nodes = [{ ...issue, cycle }];
      f.team.activeCycle = null;
      await change(f.env, { ...update, lane }, true, f.call);
      assert.deepEqual(Object.keys(f.calls.at(-1).vars.input), ["stateId"]);
    }
  }
});
test("editor and public pages share all lesson cards, including downloads", async () => {
  const f = fixture();
  f.env.ASSETS = {
    fetch: async (req) => {
      assert.equal(new URL(req.url).pathname, "/lessons/");
      return new Response(
        await readFile("dist/plan-ui/lessons/index.html", "utf8"),
      );
    },
  };
  const html = await (await f.run(req("/", owner))).text();
  const live = await readFile("dist/plan/index.html", "utf8");
  const ids = (s) => [...s.matchAll(/id="lesson-(ANC-\d+)"/g)].map((x) => x[1]);
  assert.equal(ids(html).length, 55);
  assert.deepEqual(ids(html), ids(live));
  assert.ok(html.includes('href="https://ancalmer.com/plan/tokens.py"'));
  assert.equal((await f.run(req("/"))).status, 403);
});
test("public offline progress reads require no editor permissions", async () => {
  const f = fixture();
  await publish(f.env, f.call);
  const res = await f.run(
    req(pub + "/board.json", undefined, undefined, "null"),
  );
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "null");
  assert.doesNotMatch(await res.text(), /assignment|private-owner/);
});
const studyIssue = {
  ...issue,
  identifier: "ANC-58",
  assignee: { id: "private-owner" },
  title: "新标题",
  dueDate: "2027-01-04",
  state: { type: "unstarted" },
  cycle: null,
  project: null,
};
const week = {
  id: "next",
  startsAt: "2027-01-03T16:00:00Z",
  endsAt: "2027-01-10T16:00:00Z",
};
function courseFixture(nodes = [studyIssue]) {
  const f = fixture();
  f.team.issues.nodes = nodes;
  const call = async (env, op, vars) => {
    if (op === "cycles")
      return { team: { id: "team", cycles: { nodes: [week] } } };
    if (op === "projects")
      return {
        team: {
          id: "team",
          projects: { nodes: [], pageInfo: { hasNextPage: false } },
        },
      };
    if (op === "projectCreate") {
      f.calls.push({ op, vars });
      return {
        result: {
          success: true,

          project: { id: "course" },
        },
      };
    }
    return f.call(env, op, vars);
  };
  return { ...f, call };
}
test("hourly reconciliation covers renamed lessons without touching unrelated work", async () => {
  const f = courseFixture([
    studyIssue,
    issue,
    { ...studyIssue, assignee: null },
    { ...studyIssue, cycle: week },
    { ...studyIssue, state: { type: "completed" } },
    { ...studyIssue, dueDate: "2027-03-20" },
  ]);
  await reconcile(f.env, f.call);
  assert.deepEqual(
    f.calls.filter((c) => c.op === "update").map((c) => c.vars.input),
    [{ cycleId: "next" }],
  );
});
test("enrollment is restricted to authenticated bot, owner, and course identifiers", async () => {
  const body = { key: "ANC-58", updatedAt: issue.updatedAt, align: "project" };
  const f = courseFixture();
  for (const data of [
    { ...body, title: "other" },
    { ...body, align: "other" },
  ])
    await assert.rejects(change(f.env, data, true, f.call), Invalid);
  await assert.rejects(change(f.env, body, false, f.call), Invalid);
  await assert.rejects(
    change(f.env, { ...body, key: "A-1" }, true, fixture().call),
    Conflict,
  );
  await change(f.env, body, true, f.call);
  assert.deepEqual(f.calls.at(-1).vars.input, { projectId: "course" });
});
test("explicit scheduling uses only generated cycles", async () => {
  const body = { key: "ANC-58", updatedAt: issue.updatedAt, align: "cycle" };
  const f = courseFixture();
  await change(f.env, body, true, f.call);
  assert.equal(f.calls.at(-1).vars.input.cycleId, "next");
  const missing = courseFixture([{ ...studyIssue, dueDate: "2027-01-11" }]);
  await assert.rejects(change(missing.env, body, true, missing.call), Conflict);
  assert.equal(missing.calls.length, 1);
});
test("window migration requires opt-in, course ownership, bot and exact previous setting", async () => {
  const f = courseFixture([
    { ...studyIssue, project: { name: "Agent 工程实战 · 55 天" } },
  ]);
  const body = { key: "ANC-58", updatedAt: issue.updatedAt, align: "window" };
  let count = 2;
  const call = async (env, op, vars) => {
    if (op === "cycles")
      return { team: { id: "team", upcomingCycleCount: count } };
    if (op === "window") {
      assert.deepEqual(vars, { id: "team" });
      count = 12;
      return {
        result: {
          success: true,
          team: { id: "team", upcomingCycleCount: count },
        },
      };
    }
    return f.call(env, op, vars);
  };
  await assert.rejects(change(f.env, body, true, call), Invalid);
  f.env.COURSE_SETUP = "extend-12";
  await assert.rejects(change(f.env, body, false, call), Invalid);
  assert.equal(await change(f.env, body, true, call), "ANC-58");
  await assert.rejects(change(f.env, body, true, call), Conflict);
});

test("55 lessons move to Monday-Friday weeks, with deadline and cycle in one mutation", async () => {
  const { lessons } = JSON.parse(
    await readFile("src/lib/agent-lessons.json", "utf8"),
  );
  const cycles = Array.from({ length: 11 }, (_, i) => ({
    id: String(i + 3),
    startsAt: new Date(Date.UTC(2027, 0, 3 + 7 * i, 16)).toISOString(),
    endsAt: new Date(Date.UTC(2027, 0, 10 + 7 * i, 16)).toISOString(),
  }));
  const dates = new Set();
  for (const l of lessons) {
    const task = {
      ...studyIssue,
      identifier: l.key,
      dueDate: l.day === 1 ? "2027-01-01" : "2027-01-04",
      project: { id: "P", name: "Agent 工程实战 · 55 天" },
    };
    const f = courseFixture([task]);
    const call = (env, op, vars) =>
      op === "cycles"
        ? { team: { id: "team", cycles: { nodes: cycles } } }
        : f.call(env, op, vars);
    await change(
      f.env,
      { key: l.key, updatedAt: task.updatedAt, align: "calendar" },
      true,
      call,
    );
    const input = f.calls.at(-1).vars.input;
    const expected = new Date(
      Date.UTC(2027, 0, 4 + (l.week - 1) * 7 + l.day - 1),
    );
    assert.equal(expected.getUTCDay(), l.day);
    assert.deepEqual(input, {
      cycleId: String(l.week + 2),
      dueDate: expected.toISOString().slice(0, 10),
    });
    dates.add(input.dueDate);
  }
  assert.equal(dates.size, 55);
  assert.equal([...dates].at(-1), "2027-03-19");
});
test("project date migration is scoped and does not overwrite unrelated dates", async () => {
  const project = {
    id: "P",
    name: "Agent 工程实战 · 55 天",
    startDate: "2027-01-01",
    targetDate: "2027-03-18",
  };
  const f = courseFixture([{ ...studyIssue, project }]);
  const body = {
    key: studyIssue.identifier,
    updatedAt: studyIssue.updatedAt,
    align: "dates",
  };
  const call = async (env, op, vars) => {
    if (op !== "projectDates") return f.call(env, op, vars);
    assert.deepEqual(vars, {
      id: "P",
      input: { startDate: "2027-01-04", targetDate: "2027-03-19" },
    });
    return { result: { success: true, project: { id: "P", ...vars.input } } };
  };
  await assert.rejects(change(f.env, body, false, call), Invalid);
  await change(f.env, body, true, call);
  project.startDate = "2027-01-02";
  await assert.rejects(change(f.env, body, true, call), Conflict);
});

test("study pages share the dashboard and dated guide navigation", async () => {
  const f = fixture();
  const editor = await (await f.run(req("/", owner))).text();
  const publicPage = await readFile("dist/plan/index.html", "utf8");
  const guide = await readFile("dist/plan/guide/index.html", "utf8");
  for (const page of [editor, publicPage])
    assert.match(page, /id="plan" class="dashboard"/);
  for (const page of [publicPage, guide])
    assert.match(page, /href="\/plan-ui\/board.css"/);
  const { lessons } = JSON.parse(
    await readFile("src/lib/agent-lessons.json", "utf8"),
  );
  const { lessonDate } = await import("../src/lib/study-calendar.mjs");
  const articles = Array.from(
    guide.matchAll(/<article id="(ANC-\d+)"[^>]*>([\s\S]*?)<\/article>/g),
  );
  assert.equal(articles.length, lessons.length);
  for (const [i, l] of lessons.entries()) {
    const [_, key, html] = articles[i];
    assert.equal(key, l.key);
    assert.ok(html.includes(lessonDate(l.week, l.day)));
    assert.ok(
      guide.includes(
        'href="#' + key + '" aria-label="' + lessonDate(l.week, l.day),
      ),
    );
    if (i) assert.ok(html.includes('href="#' + lessons[i - 1].key + '"'));
    if (i + 1 < lessons.length)
      assert.ok(html.includes('href="#' + lessons[i + 1].key + '"'));
  }
});
