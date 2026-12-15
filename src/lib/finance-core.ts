export interface FinanceProduct {
  id: string;
  bank: string;
  name: string;
  holdingDays: number | null;
  dailyAnnualizedPct: number | null;
  weeklyAnnualizedPct: number | null;
  dailyIncomeCents: number | null;
}

export interface FinanceSnapshot {
  schemaVersion: 1;
  valuationDate: string;
  reportedAt: string;
  currency: "CNY";
  isExample: boolean;
  source: string;
  products: FinanceProduct[];
  reportedBankTotalsCents?: Record<string, number>;
}

export interface FinanceHistory {
  schemaVersion: 1;
  generatedAt: string;
  snapshots: FinanceSnapshot[];
}

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

function object(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function keys(value: Record<string, unknown>, allowed: string[], path: string) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key))
      throw new Error(`${path}: unsupported field ${key}`);
  }
}

function text(value: unknown, path: string, max: number): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f]/.test(value)
  ) {
    throw new Error(`${path} must be nonempty text, at most ${max} characters`);
  }
  return value.trim();
}

export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !dayPattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

function nullableNumber(
  value: unknown,
  path: string,
  money = false,
): number | null {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    (money && !Number.isSafeInteger(value))
  ) {
    throw new Error(
      `${path} must be ${money ? "integer cents" : "a finite number"} or null`,
    );
  }
  if (Math.abs(value) > (money ? 1_000_000_000_000 : 1_000_000))
    throw new Error(`${path} is out of range`);
  return Object.is(value, -0) ? 0 : value;
}

export function validateSnapshot(
  input: unknown,
  options: { now?: Date } = {},
): FinanceSnapshot {
  const value = object(input, "snapshot");
  keys(
    value,
    [
      "schemaVersion",
      "valuationDate",
      "reportedAt",
      "currency",
      "products",
      "reportedBankTotalsCents",
      "isExample",
      "source",
    ],
    "snapshot",
  );
  if (value.schemaVersion !== 1) throw new Error("schemaVersion must be 1");
  if (value.currency !== "CNY") throw new Error("currency must be CNY");
  if (!validDate(value.valuationDate))
    throw new Error("valuationDate must be a valid YYYY-MM-DD date");
  const reportedAt = text(value.reportedAt, "reportedAt", 40);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      reportedAt,
    ) ||
    !validDate(reportedAt.slice(0, 10)) ||
    !Number.isFinite(Date.parse(reportedAt))
  ) {
    throw new Error("reportedAt must be an ISO 8601 timestamp with a timezone");
  }
  const reportDay = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Singapore",
  }).format(new Date(reportedAt));
  if (value.valuationDate > reportDay)
    throw new Error("valuationDate cannot be after the reporting date");
  if (options.now && Date.parse(reportedAt) > options.now.getTime() + 300_000)
    throw new Error("reportedAt is more than five minutes in the future");
  if (value.isExample !== undefined && typeof value.isExample !== "boolean")
    throw new Error("isExample must be boolean");
  if (
    !Array.isArray(value.products) ||
    value.products.length < 1 ||
    value.products.length > 100
  )
    throw new Error("products must contain 1 to 100 products");
  const ids = new Set<string>();
  const products = value.products
    .map((raw, index) => {
      const path = `products[${index}]`;
      const product = object(raw, path);
      keys(
        product,
        [
          "id",
          "bank",
          "name",
          "holdingDays",
          "dailyAnnualizedPct",
          "weeklyAnnualizedPct",
          "dailyIncomeCents",
        ],
        path,
      );
      const id = text(product.id, `${path}.id`, 64);
      if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || ids.has(id))
        throw new Error(
          `${path}.id must be unique and use lowercase letters, numbers and hyphens`,
        );
      ids.add(id);
      const holdingDays = product.holdingDays ?? null;
      if (
        holdingDays !== null &&
        (!Number.isInteger(holdingDays) ||
          Number(holdingDays) < 1 ||
          Number(holdingDays) > 36_500)
      )
        throw new Error(
          `${path}.holdingDays must be a positive integer or null`,
        );
      return {
        id,
        bank: text(product.bank, `${path}.bank`, 40),
        name: text(product.name, `${path}.name`, 120),
        holdingDays: holdingDays as number | null,
        dailyAnnualizedPct: nullableNumber(
          product.dailyAnnualizedPct,
          `${path}.dailyAnnualizedPct`,
        ),
        weeklyAnnualizedPct: nullableNumber(
          product.weeklyAnnualizedPct,
          `${path}.weeklyAnnualizedPct`,
        ),
        dailyIncomeCents: nullableNumber(
          product.dailyIncomeCents,
          `${path}.dailyIncomeCents`,
          true,
        ),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id, "en"));
  let totals: Record<string, number> | undefined;
  if (value.reportedBankTotalsCents !== undefined) {
    const raw = object(
      value.reportedBankTotalsCents,
      "reportedBankTotalsCents",
    );
    const banks = new Set(products.map((product) => product.bank));
    totals = {};
    for (const bank of Object.keys(raw).sort()) {
      if (!banks.has(bank))
        throw new Error(
          "reportedBankTotalsCents contains a bank not present in products",
        );
      const cents = nullableNumber(raw[bank], "reportedBankTotalsCents", true);
      if (cents === null)
        throw new Error("reportedBankTotalsCents must contain integer cents");
      Object.defineProperty(totals, bank, { value: cents, enumerable: true });
    }
  }
  return {
    schemaVersion: 1,
    valuationDate: value.valuationDate,
    reportedAt: new Date(reportedAt).toISOString(),
    currency: "CNY",
    isExample: value.isExample === true,
    source:
      value.source === undefined || value.source === ""
        ? ""
        : text(value.source, "source", 200),
    products,
    ...(totals ? { reportedBankTotalsCents: totals } : {}),
  };
}

export function summarize(snapshot: FinanceSnapshot) {
  const known = snapshot.products.filter(
    (product) => product.dailyIncomeCents !== null,
  );
  const totalCents = known.length
    ? known.reduce((sum, product) => sum + product.dailyIncomeCents!, 0)
    : null;
  const banks = [
    ...new Set(snapshot.products.map((product) => product.bank)),
  ].map((bank) => {
    const products = snapshot.products.filter(
      (product) => product.bank === bank,
    );
    const amounts = products.filter(
      (product) => product.dailyIncomeCents !== null,
    );
    const calculatedCents = amounts.length
      ? amounts.reduce((sum, product) => sum + product.dailyIncomeCents!, 0)
      : null;
    const totals = snapshot.reportedBankTotalsCents;
    const reportedCents =
      totals && Object.hasOwn(totals, bank) ? totals[bank]! : null;
    return {
      bank,
      products,
      known: amounts.length,
      calculatedCents,
      reportedCents,
      discrepancyCents:
        calculatedCents !== null && reportedCents !== null
          ? calculatedCents - reportedCents
          : null,
    };
  });
  return {
    totalCents,
    known: known.length,
    pending: snapshot.products.length - known.length,
    banks,
  };
}

export function visibleSnapshots(snapshots: FinanceSnapshot[]) {
  const live = snapshots.filter((snapshot) => !snapshot.isExample);
  return (live.length ? live : snapshots)
    .slice()
    .sort((a, b) => a.valuationDate.localeCompare(b.valuationDate));
}

export function money(cents: number | null, signed = false): string {
  if (cents === null) return "未公布";
  return `${signed && cents > 0 ? "+" : ""}${(cents / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function percent(value: number | null): string {
  return value === null
    ? "未公布"
    : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
