import { validateSnapshot } from "../src/lib/finance-core.ts";

export const FINANCE_BRANCH = "data/finance";
const refPath = `/git/ref/heads/${FINANCE_BRANCH}`;
const updatePath = `/git/refs/heads/${FINANCE_BRANCH}`;

export function snapshotText(snapshot) {
  return JSON.stringify(validateSnapshot(snapshot), null, 2) + "\n";
}

function decode(content) {
  if (typeof content !== "string" || content.length > 120_000)
    throw new Error("Invalid archive content");
  return JSON.parse(Buffer.from(content, "base64").toString("utf8"));
}

export async function persistSnapshot(input, api, { now = new Date() } = {}) {
  const snapshot = validateSnapshot(input, { now });
  const path = `snapshots/${snapshot.valuationDate}.json`;
  const content = snapshotText(snapshot);
  for (let attempt = 0; attempt < 4; attempt++) {
    const ref = await api(refPath, { allow404: true });
    const head = ref?.object?.sha;
    const existingFile = head
      ? await api(`/contents/${path}?ref=${head}`, { allow404: true })
      : null;
    if (existingFile) {
      if (existingFile.encoding !== "base64")
        throw new Error("Unsupported archive encoding");
      const existing = validateSnapshot(decode(existingFile.content));
      if (existing.valuationDate !== snapshot.valuationDate)
        throw new Error("Archive date does not match its filename");
      if (snapshotText(existing) === content)
        return {
          status: "unchanged",
          commit: head,
          date: snapshot.valuationDate,
        };
      if (
        (!existing.isExample && snapshot.isExample) ||
        (existing.isExample === snapshot.isExample &&
          Date.parse(existing.reportedAt) > Date.parse(snapshot.reportedAt))
      ) {
        return {
          status: "ignored-stale",
          commit: head,
          date: snapshot.valuationDate,
        };
      }
      if (
        existing.isExample === snapshot.isExample &&
        existing.reportedAt === snapshot.reportedAt
      )
        throw new Error(
          "Different data at the same reportedAt; send a newer timestamp for a correction",
        );
    }
    const commit = head ? await api(`/git/commits/${head}`) : null;
    const tree = await api("/git/trees", {
      method: "POST",
      body: {
        ...(commit ? { base_tree: commit.tree.sha } : {}),
        tree: [{ path, mode: "100644", type: "blob", content }],
      },
    });
    const next = await api("/git/commits", {
      method: "POST",
      body: {
        message: `finance: update ${snapshot.valuationDate}`,
        tree: tree.sha,
        parents: head ? [head] : [],
      },
    });
    try {
      if (head)
        await api(updatePath, {
          method: "PATCH",
          body: { sha: next.sha, force: false },
        });
      else
        await api("/git/refs", {
          method: "POST",
          body: { ref: `refs/heads/${FINANCE_BRANCH}`, sha: next.sha },
        });
      return {
        status: "saved",
        commit: next.sha,
        date: snapshot.valuationDate,
      };
    } catch (error) {
      if (![409, 422].includes(error.status) || attempt === 3) throw error;
    }
  }
  throw new Error("Archive write conflicted repeatedly");
}

export async function loadHistory(api, { readSnapshot } = {}) {
  const ref = await api(refPath, { allow404: true });
  if (!ref) return [];
  const head = await api(`/git/commits/${ref.object.sha}`);
  const tree = await api(`/git/trees/${head.tree.sha}?recursive=1`);
  if (tree.truncated)
    throw new Error(
      "Archive tree is truncated; refusing an incomplete history",
    );
  const entries = tree.tree.filter(
    (entry) =>
      entry.type === "blob" &&
      /^snapshots\/\d{4}-\d{2}-\d{2}\.json$/.test(entry.path),
  );
  if (entries.length > 10_000)
    throw new Error("Archive exceeds the supported 10,000 snapshots");
  const snapshots = [];
  for (let start = 0; start < entries.length; start += 6) {
    snapshots.push(
      ...(await Promise.all(
        entries.slice(start, start + 6).map(async (entry) => {
          let raw;
          if (readSnapshot)
            raw = await readSnapshot(ref.object.sha, entry.path);
          else {
            const blob = await api(`/git/blobs/${entry.sha}`);
            if (blob.encoding !== "base64")
              throw new Error("Unsupported archive blob encoding");
            raw = decode(blob.content);
          }
          const snapshot = validateSnapshot(raw);
          if (`snapshots/${snapshot.valuationDate}.json` !== entry.path)
            throw new Error("Archive date does not match its filename");
          return snapshot;
        }),
      )),
    );
  }
  return snapshots.sort((a, b) =>
    a.valuationDate.localeCompare(b.valuationDate),
  );
}
