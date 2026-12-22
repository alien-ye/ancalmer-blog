import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { githubApi } from "./github-api.mjs";
import { loadRunning, saveRunning } from "./running-store.mjs";
import {
  parseEvent,
  recordFor,
  parseHistory,
  localDate,
} from "../src/lib/running.ts";
const [mode, file, ...flags] = process.argv.slice(2);
if (mode === "sync") {
  const data = await loadRunning(githubApi());
  await writeFile("public/running-data.json", JSON.stringify(data) + "\n");
  console.log(
    "Loaded",
    data.plans.length,
    "plans and",
    data.runs.length,
    "activities",
  );
} else if (mode === "ingest") {
  if (
    process.env.GITHUB_EVENT_NAME !== "repository_dispatch" ||
    !process.env.GITHUB_TOKEN
  )
    throw new Error("Requires repository_dispatch");
  const event = JSON.parse(
    await readFile(process.env.GITHUB_EVENT_PATH, "utf8"),
  );
  const record = parseEvent(event.action, event.client_payload);
  if ("date" in record && record.date > localDate())
    throw new Error("Cannot archive a future run");
  console.log("Running archive:", await saveRunning(githubApi(), record));
} else if (mode === "send") {
  if (
    !file ||
    file.startsWith("--") ||
    flags.some((x) => !["--apply", "--wait"].includes(x))
  )
    throw new Error("Usage: running:send input.json [--apply] [--wait]");
  const body = JSON.parse(await readFile(file, "utf8"));
  if (
    Object.keys(body).some((k) => !["event_type", "client_payload"].includes(k))
  )
    throw new Error("Unexpected dispatch field");
  const record = parseEvent(body.event_type, body.client_payload);
  if (!flags.includes("--apply")) {
    console.log("Valid preview only. No data sent.", record);
  } else {
    if ("date" in record && record.date > localDate())
      throw new Error("Cannot send a future run");
    const token = process.env.RUNNING_GITHUB_TOKEN;
    if (!token) throw new Error("Set RUNNING_GITHUB_TOKEN");
    await githubApi({ token, repository: "alien-ye/ancalmer-blog" })(
      "/dispatches",
      { method: "POST", body },
    );
    console.log("Accepted. Deployment is pending.");
    if (flags.includes("--wait")) {
      let verified = false;
      for (let i = 0; i < 40; i++) {
        await delay(15000);
        try {
          const r = await fetch(
            "https://ancalmer.com/running-data.json?check=" + Date.now(),
            { signal: AbortSignal.timeout(10000) },
          );
          if (
            r.ok &&
            JSON.stringify(recordFor(parseHistory(await r.json()), record)) ===
              JSON.stringify(record)
          ) {
            verified = true;
            break;
          }
        } catch {
          /* Publication can lag behind the archive. */
        }
      }
      if (!verified)
        throw new Error("Check Actions and revision before retrying");
      console.log("Verified on https://ancalmer.com/fitness/");
    }
  }
} else throw new Error("Unknown command");
