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
  const objects = new Map<string, { size: number; checksums: { sha256: ArrayBuffer }; body: Blob }>();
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
      return entry ? { body: entry.body.stream(), size: entry.size } : null;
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
  const call = (gym: string, url: string, method = "GET", body?: object | string, key = randomUUID()) => app.request(url, {
    method,
    headers: { Authorization: "Bearer " + gym.repeat(43), "Idempotency-Key": key,
      ...(body === undefined ? {} : { "Content-Type": typeof body === "string" ? "application/octet-stream" : "application/json" }),
      ...(typeof body === "string" ? { "Content-Length": String(Buffer.byteLength(body)) } : {}) },
    body: typeof body === "object" ? JSON.stringify(body) : body,
  }, bindings);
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
});
