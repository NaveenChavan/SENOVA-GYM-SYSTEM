import { createHash, generateKeyPairSync } from "node:crypto";
import { createRequire } from "node:module";
import { expect, test } from "vitest";
import { createApp } from "../src/index";
import type { Bindings } from "../src/env";
import { databaseFixture } from "./dbFixture";

const { verifyMachineLease } = createRequire(import.meta.url)("../../../backend/cloud/lease.js");
const day = 86_400_000;
const start = Date.parse("2026-12-13T12:00:00Z");
const iso = (value: number) => new Date(value).toISOString();
const hash = (letter: string) => letter.repeat(64);

test("trial is machine-bound, limited to two PCs, and cannot reset after deactivation", async () => {
  const { sqlite, DB } = databaseFixture();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  for (const name of ["a", "b"]) {
    sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'Synthetic', ?, 'active')")
      .run(name, name, name + "@example.test", iso(start));
    sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, NULL)")
      .run(name, name, createHash("sha256").update(name.repeat(43)).digest("hex"), iso(start), iso(start + 365 * day));
  }
  let time = start;
  const app = createApp({ now: () => time });
  const env = { DB, APP_ENVIRONMENT: "local", UPLOAD_MODE: "proxy",
    ED25519_PRIVATE_KEY: privateKey.export({ format: "pem", type: "pkcs8" }) } as Bindings;
  const call = (action: string, gym = "a", machine = "1") => app.request("/v1/license/" + action, {
    method: action === "status" ? "GET" : "POST",
    headers: { Authorization: "Bearer " + gym.repeat(43), "Content-Type": "application/json" },
    ...(action === "status" ? {} : { body: JSON.stringify({ machineHash: hash(machine), appVersion: "1.0" }) }),
  }, env);
  const activated = await call("activate");
  expect(activated.status).toBe(200);
  const { lease } = await activated.json() as { lease: string };
  expect(verifyMachineLease(lease, publicKey, hash("1")).payload).toMatchObject({
    accountId: "a", status: "trial", licenseExpiresAt: iso(start + 30 * day), leaseUntil: iso(start + 30 * day),
    features: { cloudBackup: false },
  });
  expect(verifyMachineLease(lease, publicKey, hash("2")).error).toBeTruthy();
  expect((await call("activate", "b")).status).toBe(409);
  expect((await call("activate", "a", "2")).status).toBe(200);
  expect((await call("activate", "a", "3")).status).toBe(409);
  expect((await call("deactivate")).status).toBe(204);
  expect((await call("refresh")).status).toBe(403);
  expect((await call("activate", "b")).status).toBe(409);
  expect((await call("activate", "a", "3")).status).toBe(200);
  expect(await (await call("status")).json()).toMatchObject({ license: { status: "trial" }, machineCount: 2 });
  time += 31 * day;
  const expired = await (await call("refresh", "a", "2")).json() as { lease: string };
  expect(verifyMachineLease(expired.lease, publicKey, hash("2")).payload.status).toBe("expired");
  expect((await call("activate")).status).toBe(403);

  sqlite.prepare("INSERT INTO licenses VALUES ('paid', 'a', 'pilot', 'active', ?, ?, 2, ?)").run(iso(time), iso(time + 90 * day), '{"cloudBackup":true}');
  const paid = await (await call("activate")).json() as { lease: string };
  expect(verifyMachineLease(paid.lease, publicKey, hash("1")).payload).toMatchObject({
    status: "active", leaseUntil: iso(time + 35 * day), features: { cloudBackup: true },
  });
  sqlite.prepare("UPDATE licenses SET status = 'revoked' WHERE id = 'paid'").run();
  const revoked = await (await call("refresh")).json() as { lease: string };
  expect(verifyMachineLease(revoked.lease, publicKey, hash("1")).payload).toMatchObject({
    status: "revoked", features: { cloudBackup: false },
  });
  const upload = await app.request("/v1/backups/upload-url", {
    method: "POST", headers: { Authorization: "Bearer " + "a".repeat(43), "Content-Type": "application/json",
      "Idempotency-Key": "00000000-0000-4000-8000-000000000001" },
    body: JSON.stringify({ size: 64, sha256: hash("a"), appVersion: "1.0", schemaVersion: 14 }),
  }, env);
  expect(upload.status).toBe(403);
  sqlite.close();
});
