export const kinds = [
  "轻松跑",
  "长距离",
  "节奏跑",
  "间歇跑",
  "恢复跑",
  "比赛",
  "其他",
] as const;
export type Session = {
  date: string;
  startTime?: string;
  type: (typeof kinds)[number];
  distanceKm: number;
  targetPaceSecPerKm?: number;
};
export type Plan = { month: string; revision: number; sessions: Session[] };
export type Run = {
  date: string;
  startTime: string;
  runId: string;
  revision: number;
  distanceKm: number;
  durationSec: number;
  avgHeartRateBpm: number | null;
};
export type History = { plans: Plan[]; runs: Run[] };

function check(test: unknown, message: string): asserts test {
  if (!test) throw new Error(message);
}
function fields(
  x: unknown,
  names: string,
): asserts x is Record<string, unknown> {
  check(
    x &&
      typeof x === "object" &&
      !Array.isArray(x) &&
      Object.keys(x).every((k) => names.split(" ").includes(k)),
    "Invalid object or unexpected field",
  );
}
function number(x: unknown, max: number, integer = true): number {
  check(
    typeof x === "number" &&
      Number.isFinite(x) &&
      x > 0 &&
      x <= max &&
      (!integer || Number.isInteger(x)),
    "Invalid numeric value",
  );
  return x;
}
function date(x: unknown): string {
  check(
    typeof x === "string" &&
      /^[1-9]\d{3}-\d{2}-\d{2}$/.test(x) &&
      Number.isFinite(Date.parse(x)) &&
      new Date(x).toISOString().slice(0, 10) === x,
    "Invalid date",
  );
  return x;
}
function distance(x: unknown) {
  const km = number(x, 1000, false);
  check(
    km >= 0.001 && Math.abs(km * 1000 - Math.round(km * 1000)) < 1e-7,
    "Use kilometre values to metre precision",
  );
  return km;
}
export function parsePlan(x: unknown): Plan {
  fields(x, "month revision sessions");
  const month = x.month;
  check(
    typeof month === "string" &&
      /^\d{4}-\d\d$/.test(month) &&
      date(month + "-01"),
    "Invalid month",
  );
  check(
    Array.isArray(x.sessions) && x.sessions.length <= 31,
    "Expected up to 31 sessions",
  );
  const seen = new Set<string>();
  const sessions = x.sessions
    .map((item) => {
      fields(item, "date startTime type distanceKm targetPaceSecPerKm");
      const day = date(item.date);
      check(
        day.startsWith(month + "-") && !seen.has(day),
        "Expected one target per date within plan month",
      );
      seen.add(day);
      const type = kinds.find((k) => k === item.type);
      check(type, "Invalid session type");
      return {
        date: day,
        ...(item.startTime === undefined
          ? {}
          : { startTime: parseTime(item.startTime) }),
        type,
        distanceKm: distance(item.distanceKm),
        ...(item.targetPaceSecPerKm === undefined
          ? {}
          : { targetPaceSecPerKm: number(item.targetPaceSecPerKm, 7200) }),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    month,
    revision: number(x.revision, Number.MAX_SAFE_INTEGER),
    sessions,
  };
}
export function parseRun(x: unknown): Run {
  fields(
    x,
    "date startTime runId revision distanceKm durationSec avgHeartRateBpm speedKmh",
  );
  const runId = x.runId;
  check(
    typeof runId === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(runId),
    "Invalid runId",
  );
  const distanceKm = distance(x.distanceKm);
  check(
    (x.durationSec === undefined) !== (x.speedKmh === undefined),
    "Provide durationSec or speedKmh, not both",
  );
  const durationSec = number(
    x.durationSec ??
      Math.round((distanceKm * 3600) / number(x.speedKmh, 100, false)),
    604800,
  );
  return {
    runId,
    date: date(x.date),
    startTime: parseTime(x.startTime),
    revision: number(x.revision, Number.MAX_SAFE_INTEGER),
    distanceKm,
    durationSec,
    avgHeartRateBpm:
      x.avgHeartRateBpm === null ? null : number(x.avgHeartRateBpm, 300),
  };
}
export function parseHistory(x: unknown): History {
  fields(x, "plans runs");
  check(Array.isArray(x.plans) && Array.isArray(x.runs), "Invalid history");
  const plans = x.plans.map(parsePlan),
    runs = x.runs.map(parseRun);
  check(
    new Set(plans.map((p) => p.month)).size === plans.length &&
      new Set(runs.map((r) => r.runId)).size === runs.length,
    "Duplicate record",
  );
  return { plans, runs };
}
export function parseEvent(name: unknown, payload: unknown) {
  if (name === "running_plan") return parsePlan(payload);
  if (name === "running_result") return parseRun(payload);
  throw new Error("Invalid running event");
}
export function keyOf(record: Plan | Run) {
  return "month" in record ? "plan:" + record.month : "run:" + record.runId;
}
export function recordFor(data: History, record: Plan | Run) {
  return ("month" in record ? data.plans : data.runs).find(
    (item) => keyOf(item) === keyOf(record),
  );
}
export function total(items: { distanceKm: number }[]) {
  return (
    items.reduce((sum, r) => sum + Math.round(r.distanceKm * 1000), 0) / 1000
  );
}
export function summary(runs: Run[]) {
  const km = total(runs),
    seconds = runs.reduce((s, r) => s + r.durationSec, 0);
  const heart = runs.filter((r) => r.avgHeartRateBpm !== null);
  return {
    km,
    seconds,
    pace: km ? Math.round(seconds / km) : null,
    speed: seconds ? (km * 3600) / seconds : null,
    heart: heart.length
      ? Math.round(
          heart.reduce((s, r) => s + r.avgHeartRateBpm! * r.durationSec, 0) /
            heart.reduce((s, r) => s + r.durationSec, 0),
        )
      : null,
  };
}
export function clock(sec: number) {
  return [
    ...(sec >= 3600 ? [Math.floor(sec / 3600)] : []),
    Math.floor(sec / 60) % 60,
    sec % 60,
  ]
    .map((n, i) => (i ? String(n).padStart(2, "0") : String(n)))
    .join(":");
}
export function localDate(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Singapore",
  }).format(now);
}
export function monthGrid(month: string) {
  const start = new Date(month + "-01T00:00:00Z");
  const offset = (start.getUTCDay() + 6) % 7;
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return Array.from(
    { length: Math.ceil((offset + end.getUTCDate()) / 7) * 7 },
    (_, i) =>
      new Date(+start + (i - offset) * 86400000).toISOString().slice(0, 10),
  );
}
function parseTime(value: unknown) {
  check(
    typeof value === "string" &&
      /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value),
    "Use HH:mm or HH:mm:ss in Singapore time",
  );
  return value;
}
export function interval(run: Run) {
  const [h, m, s = 0] = run.startTime.split(":").map(Number);
  const end = h * 3600 + m * 60 + s + run.durationSec;
  const days = Math.floor(end / 86400);
  const pad = (n: number) => String(n).padStart(2, "0");
  const start =
    run.startTime.length === 5 ? run.startTime + ":00" : run.startTime;
  const finish = [
    Math.floor(end / 3600) % 24,
    Math.floor(end / 60) % 60,
    end % 60,
  ]
    .map(pad)
    .join(":");
  return (
    start +
    " – " +
    (days === 1 ? "次日 " : days > 1 ? "+" + days + " 天 " : "") +
    finish
  );
}
