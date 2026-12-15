import { readFile } from "node:fs/promises";
import { validateSnapshot, type FinanceHistory } from "./finance-core";

export async function financeHistory(): Promise<FinanceHistory> {
  try {
    const data = JSON.parse(
      await readFile(`${process.cwd()}/public/finance-data.json`, "utf8"),
    );
    if (data.schemaVersion !== 1 || !Array.isArray(data.snapshots))
      throw new Error("Unsupported finance archive format");
    const snapshots = data.snapshots.map((snapshot: unknown) =>
      validateSnapshot(snapshot),
    );
    if (
      new Set(
        snapshots.map(
          (snapshot: { valuationDate: string }) => snapshot.valuationDate,
        ),
      ).size !== snapshots.length
    )
      throw new Error("Duplicate finance dates");
    return { schemaVersion: 1, generatedAt: data.generatedAt, snapshots };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { schemaVersion: 1, generatedAt: "", snapshots: [] };
    throw error;
  }
}
