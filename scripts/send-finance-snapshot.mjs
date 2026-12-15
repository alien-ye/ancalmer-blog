import { readFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import { validateSnapshot } from "../src/lib/finance-core.ts";
import { githubApi } from "./github-api.mjs";
import { snapshotText } from "./finance-store.mjs";

const file = process.argv[2];
if (!file || file.startsWith("--"))
  throw new Error("Usage: pnpm run finance:send snapshot.json [--wait]");
const token = process.env.FINANCE_GITHUB_TOKEN;
if (!token)
  throw new Error("Set FINANCE_GITHUB_TOKEN in the bot's environment");
const snapshot = validateSnapshot(JSON.parse(await readFile(file, "utf8")), {
  now: new Date(),
});
const body = { event_type: "finance_snapshot", client_payload: { snapshot } };
if (Buffer.byteLength(JSON.stringify(body)) > 60 * 1024)
  throw new Error("Snapshot exceeds the 60 KiB payload limit");
await githubApi({ token })("/dispatches", { method: "POST", body });
console.log(
  `Accepted for processing: ${snapshot.valuationDate}. HTTP acceptance is not deployment confirmation.`,
);
if (process.argv.includes("--wait")) {
  for (let attempt = 0; attempt < 40; attempt++) {
    await setTimeout(15_000);
    try {
      const response = await fetch(
        `https://ancalmer.com/finance-data.json?verify=${Date.now()}`,
        {
          signal: AbortSignal.timeout(20_000),
          headers: { "Cache-Control": "no-cache" },
        },
      );
      if (!response.ok) continue;
      const data = await response.json();
      const published = data.snapshots?.find(
        (item) => item.valuationDate === snapshot.valuationDate,
      );
      if (published && snapshotText(published) === snapshotText(snapshot)) {
        console.log(
          "Verified: the exact submitted snapshot is live at https://ancalmer.com/finance/",
        );
        process.exit(0);
      }
    } catch {
      /* The next check will retry publication verification. */
    }
  }
  throw new Error(
    "Publication was not confirmed within ten minutes. Check the workflow before resending.",
  );
}
