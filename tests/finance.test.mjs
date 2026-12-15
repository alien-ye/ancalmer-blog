import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  validateSnapshot,
  summarize,
  visibleSnapshots,
  safeJson,
  money,
  percent,
} from "../src/lib/finance-core.ts";
import {
  persistSnapshot,
  loadHistory,
  snapshotText,
} from "../scripts/finance-store.mjs";
import {
  githubApi,
  GitHubError,
  publicSnapshotReader,
} from "../scripts/github-api.mjs";

const example = JSON.parse(
  await readFile(
    new URL("../examples/finance-snapshot.json", import.meta.url),
    "utf8",
  ),
);
const copy = () => structuredClone(example);
const now = new Date("2026-12-15T18:00:00Z");
test("optional fields normalize consistently for ordinary bot reports", () => {
  const data = copy();
  delete data.source;
  delete data.isExample;
  delete data.reportedBankTotalsCents;
  delete data.products[0].holdingDays;
  const normalized = validateSnapshot(data);
  assert.equal(normalized.source, "");
  assert.equal(normalized.isExample, false);
  assert.equal(
    normalized.products.find((product) => product.id === data.products[0].id)
      .holdingDays,
    null,
  );
  assert.equal(snapshotText(normalized), snapshotText(data));
});
function report(date = "2026-12-11", time = "2026-12-12T15:00:00Z") {
  return validateSnapshot({
    ...copy(),
    valuationDate: date,
    reportedAt: time,
    isExample: false,
  });
}

test("sample amounts use exact cents and flag the supplied subtotal mismatch", () => {
  const snapshot = validateSnapshot(example),
    summary = summarize(snapshot);
  assert.equal(summary.totalCents, 6654);
  assert.equal(summary.known, 5);
  assert.equal(summary.pending, 2);
  assert.equal(
    summary.banks.find((bank) => bank.bank === "招行").discrepancyCents,
    1,
  );
  assert.equal(
    summary.banks.find((bank) => bank.bank === "广发").calculatedCents,
    0,
  );
  assert.equal(money(6654, true), "+66.54");
  assert.equal(percent(4.08), "+4.08%");
});

test("unknown values remain null and a fully pending day is not zero", () => {
  const data = copy();
  data.products.forEach((product) => {
    product.dailyIncomeCents = null;
    product.dailyAnnualizedPct = null;
  });
  const summary = summarize(validateSnapshot(data));
  assert.equal(summary.totalCents, null);
  assert.equal(summary.known, 0);
  assert.ok(summary.banks.every((bank) => bank.calculatedCents === null));
  assert.equal(money(null), "未公布");
  assert.equal(money(0), "0.00");
});

const invalidCases = [
  [
    "reject fractional cents",
    (data) => {
      data.products[0].dailyIncomeCents = 0.01;
    },
  ],
  [
    "reject rate strings",
    (data) => {
      data.products[0].dailyAnnualizedPct = "7.15%";
    },
  ],
  [
    "reject nonfinite rates",
    (data) => {
      data.products[0].dailyAnnualizedPct = Infinity;
    },
  ],
  [
    "reject missing rate fields",
    (data) => {
      delete data.products[0].weeklyAnnualizedPct;
    },
  ],
  [
    "reject duplicate product IDs",
    (data) => {
      data.products[1].id = data.products[0].id;
    },
  ],
  [
    "reject invalid calendar days",
    (data) => {
      data.valuationDate = "2026-02-30";
    },
  ],
  [
    "reject dates without a year",
    (data) => {
      data.valuationDate = "12-11";
    },
  ],
  [
    "reject missing reporting timezone",
    (data) => {
      data.reportedAt = "2026-12-12T22:00:00";
    },
  ],
  [
    "reject future valuation dates",
    (data) => {
      data.valuationDate = "2026-12-14";
    },
  ],
  [
    "reject unexpected private fields",
    (data) => {
      data.accountNumber = "private-test-value";
    },
  ],
  [
    "reject path-like product IDs",
    (data) => {
      data.products[0].id = "../../test";
    },
  ],
  [
    "reject example flags encoded as strings",
    (data) => {
      data.isExample = "false";
    },
  ],
];
for (const [name, mutate] of invalidCases)
  test(name, () => {
    const data = copy();
    mutate(data);
    assert.throws(() => validateSnapshot(data, { now }));
  });

test("reject far-future reporting timestamps", () => {
  const data = copy();
  data.reportedAt = "2099-01-01T00:00:00Z";
  assert.throws(() => validateSnapshot(data, { now }), /future/);
});

test("formal data replaces examples in displayed history without fabricating dates", () => {
  const live = report("2026-12-10");
  assert.deepEqual(
    visibleSnapshots([validateSnapshot(example), live]).map(
      (item) => item.valuationDate,
    ),
    ["2026-12-10"],
  );
  assert.equal(visibleSnapshots([validateSnapshot(example)]).length, 1);
});

test("snapshot serialization is canonical and script-safe", () => {
  const reversed = copy();
  reversed.products.reverse();
  assert.equal(snapshotText(reversed), snapshotText(example));
  const unsafe = copy();
  unsafe.products[0].name = "</script><script>window.secret=1</script>";
  const serialized = safeJson({ snapshots: [validateSnapshot(unsafe)] });
  assert.ok(!serialized.includes("</script>"));
  assert.ok(serialized.includes("\\u003c"));
  assert.equal(
    JSON.parse(serialized).snapshots[0].products.find(
      (item) => item.id === unsafe.products[0].id,
    ).name,
    unsafe.products[0].name,
  );
});

test("bank labels cannot read inherited subtotal properties", () => {
  const data = copy();
  data.products[0].bank = "toString";
  delete data.reportedBankTotalsCents;
  assert.equal(
    summarize(validateSnapshot(data)).banks.find(
      (bank) => bank.bank === "toString",
    ).reportedCents,
    null,
  );
});

function fakeArchive(initial = [], { conflictOnce = false } = {}) {
  let head = initial.length ? "h0" : null,
    counter = 0,
    conflicted = false;
  const trees = new Map(),
    commits = new Map(),
    blobs = new Map(),
    calls = [];
  function putTree(files) {
    const sha = `t${++counter}`,
      entries = [];
    for (const [path, content] of files) {
      const blob = `b${++counter}`;
      blobs.set(blob, content);
      entries.push({ path, sha: blob, type: "blob" });
    }
    trees.set(sha, { files: new Map(files), entries });
    return sha;
  }
  const seed = new Map(
    initial.map((item) => [
      `snapshots/${item.valuationDate}.json`,
      snapshotText(item),
    ]),
  );
  if (head) commits.set(head, { tree: { sha: putTree(seed) }, parents: [] });
  const api = async (path, { method = "GET", body } = {}) => {
    calls.push({ path, method, body });
    if (path === "/git/ref/heads/data/finance")
      return head ? { object: { sha: head } } : null;
    if (method === "GET" && path.startsWith("/contents/")) {
      const [file, sha] = path.slice("/contents/".length).split("?ref=");
      const content = trees.get(commits.get(sha).tree.sha).files.get(file);
      return content === undefined
        ? null
        : {
            encoding: "base64",
            content: Buffer.from(content).toString("base64"),
          };
    }
    if (method === "GET" && path.startsWith("/git/commits/"))
      return commits.get(path.split("/").at(-1));
    if (method === "GET" && path.startsWith("/git/trees/"))
      return {
        truncated: false,
        tree: trees.get(path.split("/").at(-1).split("?")[0]).entries,
      };
    if (method === "GET" && path.startsWith("/git/blobs/"))
      return {
        encoding: "base64",
        content: Buffer.from(blobs.get(path.split("/").at(-1))).toString(
          "base64",
        ),
      };
    if (method === "POST" && path === "/git/trees") {
      const files = new Map(
        body.base_tree ? trees.get(body.base_tree).files : [],
      );
      body.tree.forEach((entry) => files.set(entry.path, entry.content));
      return { sha: putTree(files) };
    }
    if (method === "POST" && path === "/git/commits") {
      const sha = `h${++counter}`;
      commits.set(sha, { tree: { sha: body.tree }, parents: body.parents });
      return { sha };
    }
    if (method === "POST" && path === "/git/refs") {
      assert.equal(head, null);
      assert.equal(body.ref, "refs/heads/data/finance");
      head = body.sha;
      return {};
    }
    if (method === "PATCH" && path === "/git/refs/heads/data/finance") {
      assert.equal(body.force, false);
      if (conflictOnce && !conflicted) {
        conflicted = true;
        const files = new Map(trees.get(commits.get(head).tree.sha).files);
        const extra = report("2026-12-09");
        files.set(`snapshots/${extra.valuationDate}.json`, snapshotText(extra));
        const sha = `external${++counter}`;
        commits.set(sha, { tree: { sha: putTree(files) }, parents: [head] });
        head = sha;
        throw new GitHubError(422, "Reference update failed");
      }
      assert.ok(commits.get(body.sha).parents.includes(head));
      head = body.sha;
      return {};
    }
    throw new Error(`Unexpected fake API request ${method} ${path}`);
  };
  return { api, calls, commits, head: () => head };
}

test("first snapshot creates an orphan data branch without touching main", async () => {
  const store = fakeArchive(),
    snapshot = report();
  const result = await persistSnapshot(snapshot, store.api, { now });
  assert.equal(result.status, "saved");
  assert.deepEqual(store.commits.get(result.commit).parents, []);
  assert.deepEqual(
    (await loadHistory(store.api)).map((item) => item.valuationDate),
    [snapshot.valuationDate],
  );
  assert.ok(store.calls.every((call) => !call.path.includes("heads/main")));
});

test("identical retries do not write a commit", async () => {
  const snapshot = report(),
    store = fakeArchive([snapshot]);
  assert.equal(
    (await persistSnapshot(snapshot, store.api, { now })).status,
    "unchanged",
  );
  assert.ok(store.calls.every((call) => call.method === "GET"));
});

test("older reports cannot overwrite newer records", async () => {
  const store = fakeArchive([report("2026-12-11", "2026-12-12T16:00:00Z")]);
  assert.equal(
    (await persistSnapshot(report(), store.api, { now })).status,
    "ignored-stale",
  );
  assert.ok(store.calls.every((call) => call.method === "GET"));
});

test("examples cannot replace formal reports", async () => {
  const store = fakeArchive([report()]);
  const incoming = { ...copy(), reportedAt: "2026-12-14T00:00:00Z" };
  assert.equal(
    (await persistSnapshot(incoming, store.api, { now })).status,
    "ignored-stale",
  );
});

test("ambiguous corrections with the same timestamp are rejected", async () => {
  const snapshot = report(),
    store = fakeArchive([snapshot]);
  const update = structuredClone(snapshot);
  update.products[0].dailyIncomeCents = 100;
  await assert.rejects(
    persistSnapshot(update, store.api, { now }),
    /newer timestamp/,
  );
  assert.ok(store.calls.every((call) => call.method === "GET"));
});

test("same-day corrections preserve other dates", async () => {
  const store = fakeArchive([report("2026-12-10"), report()]);
  const update = report("2026-12-11", "2026-12-13T00:00:00Z");
  update.products[0].dailyIncomeCents = 500;
  assert.equal(
    (await persistSnapshot(update, store.api, { now })).status,
    "saved",
  );
  const loaded = await loadHistory(store.api);
  assert.deepEqual(
    loaded.map((item) => item.valuationDate),
    ["2026-12-10", "2026-12-11"],
  );
  assert.equal(loaded[1].products[0].dailyIncomeCents, 500);
});

test("a concurrent writer is retried without losing its data or force-updating", async () => {
  const store = fakeArchive([report()], { conflictOnce: true });
  const update = report("2026-12-11", "2026-12-13T00:00:00Z");
  assert.equal(
    (await persistSnapshot(update, store.api, { now })).status,
    "saved",
  );
  assert.deepEqual(
    (await loadHistory(store.api)).map((item) => item.valuationDate),
    ["2026-12-09", "2026-12-11"],
  );
  assert.equal(store.calls.filter((call) => call.method === "PATCH").length, 2);
});

test("invalid data is rejected before any GitHub access", async () => {
  const store = fakeArchive();
  await assert.rejects(persistSnapshot({ bad: true }, store.api, { now }));
  assert.equal(store.calls.length, 0);
});

test("missing archives start empty, but API failures do not erase history", async () => {
  assert.deepEqual(await loadHistory(fakeArchive().api), []);
  await assert.rejects(
    loadHistory(async () => {
      throw new GitHubError(503, "Unavailable");
    }),
    /503/,
  );
});

test("truncated archive trees are rejected", async () => {
  const store = fakeArchive([report()]);
  await assert.rejects(
    loadHistory(async (path, options) =>
      path.includes("?recursive=1")
        ? { truncated: true, tree: [] }
        : store.api(path, options),
    ),
    /truncated/,
  );
});

test("API transport uses authenticated JSON and supports HTTP 204", async () => {
  let request;
  const api = githubApi({
    repository: "owner/repo",
    token: "unit-test-token",
    fetcher: async (url, options) => {
      request = { url, options };
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(
    await api("/dispatches", {
      method: "POST",
      body: { event_type: "finance_snapshot" },
    }),
    null,
  );
  assert.equal(
    request.url,
    "https://api.github.com/repos/owner/repo/dispatches",
  );
  assert.equal(request.options.headers.Authorization, "Bearer unit-test-token");
  assert.equal(JSON.parse(request.options.body).event_type, "finance_snapshot");
  await assert.rejects(api("https://other.invalid"), /repository-relative/);
});

test("public archive downloads are commit-pinned and do not forward tokens", async () => {
  let request;
  const reader = publicSnapshotReader({
    repository: "owner/repo",
    fetcher: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify(example), { status: 200 });
    },
  });
  const commit = "a".repeat(40);
  const result = await reader(commit, "snapshots/2026-12-11.json");
  assert.equal(result.valuationDate, "2026-12-11");
  assert.ok(request.url.includes(`/${commit}/snapshots/2026-12-11.json`));
  assert.equal(request.options.headers.Authorization, undefined);
  await assert.rejects(
    reader("main", "snapshots/2026-12-11.json"),
    /immutable/,
  );
  await assert.rejects(reader(commit, "../credentials.json"), /immutable/);
});

test("history loading uses a fixed number of REST calls with a public reader", async () => {
  const first = report("2026-12-10"),
    second = report();
  const store = fakeArchive([first, second]);
  const rows = await loadHistory(store.api, {
    readSnapshot: async (commit, path) => {
      assert.equal(commit, store.head());
      return path.includes("2026-12-10") ? first : second;
    },
  });
  assert.equal(rows.length, 2);
  assert.equal(store.calls.length, 3);
  assert.ok(store.calls.every((call) => !call.path.includes("/git/blobs/")));
});
