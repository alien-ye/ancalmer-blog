import { parseHistory, recordFor, keyOf } from "../src/lib/running.ts";
const branch = "data/running";
const refPath = "/git/ref/heads/" + branch;
async function read(api) {
  const ref = await api(refPath, { allow404: true });
  if (!ref) return { data: { plans: [], runs: [] } };
  const head = ref.object.sha;
  const file = await api("/contents/running.json?ref=" + head);
  if (file.encoding !== "base64") throw new Error("Running archive unreadable");
  const data = parseHistory(
    JSON.parse(Buffer.from(file.content, "base64").toString()),
  );
  return { head, data };
}
export async function loadRunning(api) {
  return (await read(api)).data;
}
export function merge(data, record) {
  const old = recordFor(data, record);
  if (old) {
    if (old.revision > record.revision) return "stale";
    if (old.revision === record.revision) {
      if (JSON.stringify(old) === JSON.stringify(record)) return "unchanged";
      throw new Error(
        "Conflicting data. Increase revision to correct a record.",
      );
    }
  }
  const items = "month" in record ? data.plans : data.runs;
  if (old) items.splice(items.indexOf(old), 1);
  items.push(record);
  items.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  return "saved";
}
export async function saveRunning(api, record) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { head, data } = await read(api);
    const state = merge(data, record);
    if (state !== "saved") return state;
    const content = JSON.stringify(data) + "\n";
    if (Buffer.byteLength(content) > 1000000)
      throw new Error(
        "Running archive must be partitioned before adding records",
      );
    const tree = await api("/git/trees", {
      method: "POST",
      body: {
        tree: [{ path: "running.json", mode: "100644", type: "blob", content }],
      },
    });
    const commit = await api("/git/commits", {
      method: "POST",
      body: {
        message: "running: " + keyOf(record),
        tree: tree.sha,
        parents: head ? [head] : [],
      },
    });
    try {
      if (head)
        await api("/git/refs/heads/" + branch, {
          method: "PATCH",
          body: { sha: commit.sha, force: false },
        });
      else
        await api("/git/refs", {
          method: "POST",
          body: { ref: "refs/heads/" + branch, sha: commit.sha },
        });
      return state;
    } catch (err) {
      if (![409, 422].includes(err.status) || attempt === 3) throw err;
    }
  }
}
