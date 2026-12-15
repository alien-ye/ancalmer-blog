import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { githubApi, publicSnapshotReader } from "./github-api.mjs";
import { loadHistory } from "./finance-store.mjs";
import { validateSnapshot } from "../src/lib/finance-core.ts";

const demo = process.argv[2] === "--demo";
const snapshots = demo
  ? [
      validateSnapshot(
        JSON.parse(
          await readFile(
            new URL("../examples/finance-snapshot.json", import.meta.url),
            "utf8",
          ),
        ),
      ),
    ]
  : await loadHistory(githubApi(), { readSnapshot: publicSnapshotReader() });
const output = new URL("../public/finance-data.json", import.meta.url);
await mkdir(new URL("../public/", import.meta.url), { recursive: true });
const temporary = new URL("../public/finance-data.json.tmp", import.meta.url);
await writeFile(
  temporary,
  JSON.stringify({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    snapshots,
  }) + "\n",
);
await rename(temporary, output);
console.log(
  `Prepared ${snapshots.length} finance snapshots${demo ? " (demonstration only)" : ""}.`,
);
