import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export function databaseFixture() {
  const sqlite = new DatabaseSync(":memory:");
  const migrations = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(migrations).filter((entry) => entry.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  function prepare(sql: string) {
    const statement = sqlite.prepare(sql);
    let args: SQLInputValue[] = [];
    const bound = {
      bind(...values: SQLInputValue[]) { args = values; return bound; },
      runSync() {
        const result = statement.run(...args);
        return { success: true, meta: { changes: Number(result.changes) }, results: [] };
      },
      async run() { return bound.runSync(); },
      async first(column?: string) {
        const row = statement.get(...args);
        return (column ? row?.[column] : row) ?? null;
      },
      async all() { return { success: true, results: statement.all(...args) }; },
    };
    return bound;
  }
  const binding = {
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      // D1 batches are atomic. Do not yield between statements in this fixture.
      sqlite.exec("BEGIN");
      try {
        const result = statements.map((statement) => statement.runSync());
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { sqlite, DB: binding as unknown as D1Database };
}
