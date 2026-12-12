import { expect, test } from "vitest";
import { runBackupRetention } from "../src/backupRetention";
import { databaseFixture } from "./dbFixture";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const now = Date.parse("2026-12-13T12:00:00.000Z");
const iso = (timestamp: number) => new Date(timestamp).toISOString();

function fixture() {
  const { sqlite, DB } = databaseFixture();
  const objects = new Set<string>();
  for (const account of ["gym-a", "gym-b"]) {
    sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'Fixture', ?, 'active')")
      .run(account, account, account + "@example.test", iso(now));
  }
  function seed(id: string, age: number, tier: string | null, account = "gym-a") {
    sqlite.prepare(`INSERT INTO backups (id, accountId, objectKey, sizeBytes, sha256, appVersion, schemaVersion, createdAt, tier)
      VALUES (?, ?, ?, 50, 'fixture', '1.0.0', 14, ?, ?)`).run(id, account, "backups/" + id, iso(now - age), tier);
    objects.add("backups/" + id);
  }
  const BACKUPS = {
    async delete(key: string) { objects.delete(key); },
    async head(key: string) { return objects.has(key) ? {} as R2Object : null; },
  };
  function row(id: string) {
    return sqlite.prepare("SELECT tier, deletedAt FROM backups WHERE id = ?").get(id);
  }
  return { DB, BACKUPS, seed, row, objects };
}

test("keeps daily, weekly and monthly backups plus the newest backup of a dormant gym", async () => {
  const { DB, BACKUPS, seed, row, objects } = fixture();
  for (let day = 0; day < 7; day++) seed("daily-" + day, day * DAY, "daily");
  for (let week = 0; week < 4; week++) seed("weekly-" + week, (7 + week * 7) * DAY, "daily");
  for (let month = 0; month < 6; month++) seed("monthly-" + month, (36 + month * 30) * DAY, "daily");
  seed("duplicates-today", HOUR, "daily");
  seed("duplicates-week", 8 * DAY, "daily");
  seed("b-oldest", 400 * DAY, "daily", "gym-b");
  seed("b-newest", 300 * DAY, "daily", "gym-b");

  expect(await runBackupRetention({ DB, BACKUPS }, now)).toEqual({ expired: 0, pruned: 3 });
  expect(objects.size).toBe(18);
  expect(row("daily-0")).toEqual({ tier: "daily", deletedAt: null });
  expect(row("weekly-3")).toEqual({ tier: "weekly", deletedAt: null });
  expect(row("monthly-5")).toEqual({ tier: "monthly", deletedAt: null });
  expect(row("b-newest")?.deletedAt).toBeNull();
  expect(row("b-oldest")?.deletedAt).toBe(iso(now));
  expect(await runBackupRetention({ DB, BACKUPS }, now)).toEqual({ expired: 0, pruned: 0 });
});

test("expired uploads release reserved quota only after R2 cleanup succeeds", async () => {
  const { DB, BACKUPS, seed, row, objects } = fixture();
  seed("in-window", 10 * 60_000, null);
  seed("in-grace", 40 * 60_000, null);
  seed("expired", 2 * HOUR, null);
  await expect(runBackupRetention({ DB, BACKUPS: {
    ...BACKUPS, async delete() { throw new Error("R2 unavailable"); },
  } }, now)).rejects.toThrow("R2 unavailable");
  expect(row("expired")?.deletedAt).toBeNull();
  expect(await runBackupRetention({ DB, BACKUPS }, now)).toEqual({ expired: 1, pruned: 0 });
  expect(objects.has("backups/expired")).toBe(false);
  expect(row("expired")?.deletedAt).toBe(iso(now));
  expect(row("in-window")?.deletedAt).toBeNull();
  expect(row("in-grace")?.deletedAt).toBeNull();
});


test("preserves another recovery point if the latest indexed object is missing", async () => {
  const { DB, BACKUPS, seed, row, objects } = fixture();
  seed("previous", HOUR, "daily");
  seed("latest", 0, "daily");
  objects.delete("backups/latest");
  expect(await runBackupRetention({ DB, BACKUPS }, now)).toEqual({ expired: 0, pruned: 0 });
  expect(row("previous")?.deletedAt).toBeNull();
  expect(objects.has("backups/previous")).toBe(true);
});
