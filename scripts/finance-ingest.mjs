import { readFile, appendFile } from "node:fs/promises";
import { githubApi } from "./github-api.mjs";
import { persistSnapshot } from "./finance-store.mjs";

if (
  process.env.GITHUB_EVENT_NAME !== "repository_dispatch" ||
  !process.env.GITHUB_TOKEN
)
  throw new Error(
    "Ingestion requires an authenticated repository_dispatch run",
  );
const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));
if (event.action !== "finance_snapshot")
  throw new Error("Unsupported dispatch event");
const result = await persistSnapshot(
  event.client_payload?.snapshot,
  githubApi(),
);
console.log(`Finance report ${result.date}: ${result.status}`);
if (process.env.GITHUB_STEP_SUMMARY)
  await appendFile(
    process.env.GITHUB_STEP_SUMMARY,
    `## Finance snapshot\n\nDate: ${result.date}\n\nResult: ${result.status}\n\nArchive commit: ${result.commit}\n`,
  );
