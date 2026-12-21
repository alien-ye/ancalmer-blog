import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { merge, loadRunning, saveRunning } from "../scripts/running-store.mjs";
import {
  clock,
  interval,
  parseHistory,
  parsePlan,
  parseRun,
  parseEvent,
  summary,
  localDate,
  monthGrid,
  total,
} from "../src/lib/running.ts";
async function example(name) {
  const data = JSON.parse(
    await readFile("examples/running-" + name + ".json", "utf8"),
  );
  return parseEvent(data.event_type, data.client_payload);
}
const plan = await example("plan"),
  run = await example("result");
test("plan and run share date but preserve separate start times", () => {
  assert.equal(
    plan.sessions.find((p) => p.date === run.date).startTime,
    "18:30",
  );
  assert.equal(interval(run), "18:42:00 – 19:13:12");
  assert.equal(clock(run.durationSec), "31:12");
  assert.equal(clock(summary([run]).pace), "6:00");
  assert.equal(summary([run]).speed, 10);
  assert.equal(total(plan.sessions), 96);
});
test("time and calendar handle midnight, leap days and Monday weeks", () => {
  assert.equal(
    interval({ ...run, startTime: "23:58", durationSec: 150 }),
    "23:58:00 – 次日 00:00:30",
  );
  assert.equal(localDate(new Date("2026-12-31T16:01:00Z")), "2027-01-01");
  const days = monthGrid("2024-02");
  assert.equal(days[0], "2024-01-29");
  assert.ok(days.includes("2024-02-29"));
  assert.equal(days.at(-1), "2024-03-03");
  assert.equal(monthGrid("2026-03").length, 42);
});
test("distance and speed are accepted instead of seconds", () => {
  const { durationSec, ...rest } = run;
  assert.deepEqual(parseRun({ ...rest, speedKmh: 10 }), run);
  assert.throws(() => parseRun({ ...run, speedKmh: 9 }));
  assert.throws(() => parseRun(rest));
});
test("weighted metrics exclude missing heart readings only from heart rate", () => {
  const a = { ...run, distanceKm: 5, durationSec: 1800, avgHeartRateBpm: 140 };
  const b = { ...a, distanceKm: 2, durationSec: 900, avgHeartRateBpm: 170 };
  const c = { ...a, distanceKm: 3, durationSec: 900, avgHeartRateBpm: null };
  assert.deepEqual(summary([a, b, c]), {
    km: 10,
    seconds: 3600,
    speed: 10,
    heart: 150,
    pace: 360,
  });
  assert.equal(summary([c]).heart, null);
  assert.equal(summary([]).pace, null);
});
test("reject invalid or private fields and unrecognized types", () => {
  for (const change of [
    { date: "2026-02-29" },
    { startTime: "24:00" },
    { startTime: "6:1" },
    { startTime: "12:20:61" },
    { startTime: undefined },
    { avgHeartRateBpm: 0 },
    { route: "private" },
    { latitude: 1 },
    { runId: "../a" },
    { distanceKm: 0 },
    { durationSec: -1 },
    { revision: 0 },
  ])
    assert.throws(() => parseRun({ ...run, ...change }));
  for (const s of [
    { date: "2026-11-30" },
    { startTime: "06:60" },
    { type: "bad" },
    { distanceKm: -4 },
  ])
    assert.throws(() =>
      parsePlan({ ...plan, sessions: [{ ...plan.sessions[0], ...s }] }),
    );
  assert.throws(() =>
    parsePlan({ ...plan, sessions: [...plan.sessions, ...plan.sessions] }),
  );
  assert.throws(() => parseEvent("finance_snapshot", {}));
  assert.throws(() => parseHistory({ plans: [], runs: [run, run] }));
});
test("replacing monthly plan keeps multiple same-day runs and idempotent revisions", () => {
  const data = { plans: [], runs: [] };
  for (const item of [plan, run, { ...run, runId: "another" }])
    assert.equal(merge(data, item), "saved");
  assert.equal(merge(data, run), "unchanged");
  assert.throws(() => merge(data, { ...run, startTime: "07:45" }));
  assert.equal(merge(data, { ...plan, revision: 2, sessions: [] }), "saved");
  assert.equal(merge(data, plan), "stale");
  assert.equal(data.plans[0].sessions.length, 0);
  assert.equal(
    merge(data, { ...run, startTime: "07:45", revision: 2 }),
    "saved",
  );
  assert.equal(data.runs.length, 2);
  assert.equal(total(data.runs), 10.4);
});
test("archive creates dedicated branch, retries concurrent updates and reads back", async () => {
  let content,
    head,
    conflict = false,
    writes = 0;
  const api = async (path, opts = {}) => {
    if (path === "/git/ref/heads/data/running")
      return head ? { object: { sha: head } } : null;
    if (path.startsWith("/contents/running.json?ref="))
      return {
        content: Buffer.from(content).toString("base64"),
        encoding: "base64",
      };
    if (path === "/git/trees") return { sha: opts.body.tree[0].content };
    if (path === "/git/commits") return { sha: opts.body.tree };
    if (path === "/git/refs")
      assert.equal(opts.body.ref, "refs/heads/data/running");
    else {
      assert.equal(path, "/git/refs/heads/data/running");
      assert.equal(opts.body.force, false);
      if (!conflict) {
        conflict = true;
        throw Object.assign(new Error("conflict"), { status: 409 });
      }
    }
    content = opts.body.sha;
    head = "v" + ++writes;
  };
  assert.deepEqual(await loadRunning(api), { plans: [], runs: [] });
  await saveRunning(api, plan);
  await saveRunning(api, run);
  await saveRunning(api, run);
  assert.ok(conflict);
  assert.equal(writes, 2);
  assert.deepEqual(await loadRunning(api), { plans: [plan], runs: [run] });
});
