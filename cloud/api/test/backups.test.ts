import { createHash, randomUUID } from "node:crypto";
import { expect, test, vi, afterEach } from "vitest";
import { createApp } from "../src/index";
import type { components } from "../src/contract";
import type { Bindings } from "../src/env";
import { databaseFixture } from "./dbFixture";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const now = Date.parse("2026-12-13T12:00:00Z");
const expiry = "2027-01-01T00:00:00.000Z";

afterEach(() => vi.unstubAllGlobals());

test("verified backups are private to the owning gym and reserve quota", async () => {
  vi.stubGlobal("FixedLengthStream", class extends TransformStream {
    constructor() { super(); }
  });
  const { DB, sqlite } = databaseFixture();
  const objects = new Map<string, { size: number; checksums: { sha256?: ArrayBuffer }; body: Blob }>();
  const BACKUPS = {
    async put(key: string, body: ReadableStream, options: { sha256: string }) {
      const blob = await new Response(body).blob();
      const checksum = createHash("sha256").update(Buffer.from(await blob.arrayBuffer())).digest();
      if (checksum.toString("hex") !== options.sha256) throw new Error("SHA-256 checksum mismatch");
      if (!objects.has(key)) objects.set(key, { size: blob.size, checksums: { sha256: Uint8Array.from(checksum).buffer }, body: blob });
    },
    async head(key: string) { return objects.get(key) ?? null; },
    async get(key: string) {
      const entry = objects.get(key);
      return entry ? { ...entry, body: entry.body.stream() } : null;
    },
    async delete(key: string) { objects.delete(key); },
  };
  for (const [account, token] of [["gym-a", "a".repeat(43)], ["gym-b", "b".repeat(43)]]) {
    sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'Sample', ?, 'active')").run(account, account, account + "@example.test", expiry);
    sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, NULL)").run(account, account, digest(token), expiry, expiry);
    sqlite.prepare("INSERT INTO licenses VALUES (?, ?, 'pilot', 'active', ?, ?, 2, ?)").run(account, account, new Date(now).toISOString(), expiry, '{"cloudBackup":true}');
  }
  const app = createApp({ now: () => now });
  const bindings = { DB, BACKUPS, APP_ENVIRONMENT: "local", UPLOAD_MODE: "proxy" } as unknown as Bindings;
  const call = (gym: string, url: string, method = "GET", body?: object | string, key = randomUUID(), env = bindings) => app.request(url, {
    method,
    headers: { Authorization: "Bearer " + gym.repeat(43), "Idempotency-Key": key,
      ...(body === undefined ? {} : { "Content-Type": typeof body === "string" ? "application/octet-stream" : "application/json" }),
      ...(typeof body === "string" ? { "Content-Length": String(Buffer.byteLength(body)) } : {}) },
    body: typeof body === "object" ? JSON.stringify(body) : body,
  }, env);
  const request = { size: 6, sha256: digest("sample"), appVersion: "1.0.0", schemaVersion: 14 };
  const key = randomUUID();
  const first = await call("a", "/v1/backups/upload-url", "POST", request, key);
  expect(first.status).toBe(200);
  const ticket = await first.json() as components["schemas"]["UploadTicket"];
  expect(await (await call("a", "/v1/backups/upload-url", "POST", request, key)).json()).toEqual(ticket);
  expect((await call("b", ticket.url, "PUT", "sample")).status).toBe(404);
  expect((await call("a", ticket.url, "PUT", "tamper")).status).toBe(422);
  expect((await call("a", ticket.url, "PUT", "sample")).status).toBe(204);
  expect((await call("b", "/v1/backups/complete", "POST", { objectKey: ticket.objectKey })).status).toBe(404);
  const completed = await call("a", "/v1/backups/complete", "POST", { objectKey: ticket.objectKey });
  expect(completed.status).toBe(200);
  const backup = await completed.json() as components["schemas"]["Backup"];
  expect(await (await call("b", "/v1/backups")).json()).toEqual({ backups: [] });
  expect((await call("b", "/v1/backups/download-url", "POST", { id: backup.id })).status).toBe(404);
  const download = await (await call("a", "/v1/backups/download-url", "POST", { id: backup.id })).json() as components["schemas"]["DownloadTicket"];
  expect((await call("b", download.url)).status).toBe(404);
  expect(await (await call("a", download.url)).text()).toBe("sample");
  expect((await call("a", ticket.url, "PUT", "sample")).status).toBe(409);
  for (let i = 0; i < 3; i++) {
    expect((await call("a", "/v1/backups/upload-url", "POST", { ...request, size: 500_000_000 })).status).toBe(200);
  }
  expect((await call("a", "/v1/backups/upload-url", "POST", { ...request, size: 500_000_000 })).status).toBe(409);
  expect((await call("b", "/v1/backups/" + backup.id, "DELETE")).status).toBe(204);
  expect(await (await call("a", download.url)).text()).toBe("sample");
  expect((await call("a", "/v1/backups/" + backup.id, "DELETE")).status).toBe(204);
  expect((await call("a", download.url)).status).toBe(404);
  const production = { ...bindings, APP_ENVIRONMENT: "production", UPLOAD_MODE: "presigned",
    R2_ACCOUNT_ID: "c".repeat(32), R2_BUCKET_NAME: "fixture-backups",
    R2_ACCESS_KEY_ID: "synthetic-key-id", R2_SECRET_ACCESS_KEY: "synthetic-signing-key" } as const;
  const prod = (gym: string, url: string, method = "GET", body?: object | string) =>
    call(gym, url, method, body, randomUUID(), production);
  const requestProd = { ...request, size: 3, sha256: digest("abc") };
  const productionResponse = await prod("b", "/v1/backups/upload-url", "POST", requestProd);
  expect(productionResponse.status).toBe(200);
  const signed = await productionResponse.json() as components["schemas"]["UploadTicket"];
  const signedUrl = new URL(signed.url);
  expect(signedUrl.origin).toBe("https://" + production.R2_ACCOUNT_ID + ".r2.cloudflarestorage.com");
  expect(signedUrl.pathname).toBe("/fixture-backups/" + signed.objectKey);
  expect(signedUrl.searchParams.get("X-Amz-Expires")).toBe("900");
  expect(signedUrl.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host;if-none-match;x-amz-meta-sha256");
  expect(signed.headers).toMatchObject({ "content-length": "3", "if-none-match": "*", "x-amz-meta-sha256": requestProd.sha256 });
  expect(signedUrl.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
  expect((await prod("b", "/v1/backups/dev-upload/" + encodeURIComponent(signed.objectKey), "PUT", "abc")).status).toBe(404);

  objects.set(signed.objectKey, { size: 3, checksums: {}, body: new Blob(["bad"]) });
  expect((await prod("b", "/v1/backups/complete", "POST", { objectKey: signed.objectKey })).status).toBe(422);
  expect(await (await prod("b", "/v1/backups")).json()).toEqual({ backups: [] });
  objects.set(signed.objectKey, { size: 3, checksums: {}, body: new Blob(["abc"]) });
  const verified = await prod("b", "/v1/backups/complete", "POST", { objectKey: signed.objectKey });
  expect(verified.status).toBe(200);
  const uploaded = await verified.json() as components["schemas"]["Backup"];
  expect((await prod("a", "/v1/backups/download-url", "POST", { id: uploaded.id })).status).toBe(404);
  expect((await prod("b", "/v1/backups/" + uploaded.id, "DELETE")).status).toBe(409);
  expect((await prod("b", "/v1/backups/dev-download/" + uploaded.id)).status).toBe(404);
  const signedGet = await (await prod("b", "/v1/backups/download-url", "POST", { id: uploaded.id })).json() as components["schemas"]["DownloadTicket"];
  const signedGetUrl = new URL(signedGet.url);
  expect(signedGetUrl.pathname).toBe(signedUrl.pathname);
  expect(signedGetUrl.searchParams.get("X-Amz-Expires")).toBe("300");
  expect(signedGetUrl.searchParams.get("X-Amz-Signature")).not.toBe(signedUrl.searchParams.get("X-Amz-Signature"));
  expect(signedGet).toMatchObject({ method: "GET", size: 3, sha256: requestProd.sha256 });

});

test("production reservations cap shared storage and monthly upload tickets across gyms", async () => {
  const { DB, sqlite } = databaseFixture();
  for (const letter of ["a", "b", "c"]) {
    const account = "gym-" + letter;
    const token = letter.repeat(43);
    sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'Sample', ?, 'active')").run(account, account, account + "@example.test", expiry);
    sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, NULL)").run(account, account, digest(token), expiry, expiry);
    sqlite.prepare("INSERT INTO licenses VALUES (?, ?, 'pilot', 'active', ?, ?, 2, ?)").run(account, account, new Date(now).toISOString(), expiry, '{"cloudBackup":true}');
  }
  const production = { DB, APP_ENVIRONMENT: "production", UPLOAD_MODE: "presigned",
    R2_ACCOUNT_ID: "c".repeat(32), R2_BUCKET_NAME: "fixture-backups",
    R2_ACCESS_KEY_ID: "synthetic-key-id", R2_SECRET_ACCESS_KEY: "synthetic-signing-key" } as Bindings;
  const app = createApp({ now: () => now });
  const reserve = (key = randomUUID()) => app.request("/v1/backups/upload-url", {
    method: "POST", headers: { Authorization: "Bearer " + "b".repeat(43), "Idempotency-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ size: 10, sha256: digest("0123456789"), appVersion: "1.0.0", schemaVersion: 14 }),
  }, production);
  const add = sqlite.prepare(`INSERT INTO backups
    (id, accountId, objectKey, sizeBytes, sha256, appVersion, schemaVersion, createdAt, deletedAt)
    VALUES (?, ?, ?, ?, ?, '1.0.0', 14, ?, ?)`);
  const when = new Date(now).toISOString();
  for (const [i, letter] of ["a", "a", "a", "a", "b", "b", "b", "c"].entries()) {
    const id = "reservation-" + i;
    add.run(id, "gym-" + letter, id, 500_000_000, digest(id), "2026-11-30T00:00:00.000Z", null);
  }
  expect((await reserve()).status).toBe(409);
  sqlite.prepare("UPDATE backups SET deletedAt = ?").run(when);
  for (let i = 0; i < 127; i++) add.run("old-" + i, "gym-a", "old-" + i, 1, digest("old"), when, when);
  const lastKey = randomUUID();
  expect((await reserve(lastKey)).status).toBe(200);
  expect((await reserve(lastKey)).status).toBe(200);
  expect((await reserve()).status).toBe(409);
  expect(sqlite.prepare("SELECT COUNT(*) AS count FROM backups WHERE createdAt LIKE '2026-12-%'").get()).toEqual({ count: 128 });
  sqlite.close();
});
