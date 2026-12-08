import { describe, expect, it } from "vitest";
import openapiTS, { astToString } from "openapi-typescript";
import { createApp } from "../src/index";

describe("Worker contract", () => {

  it("loads the checked-in API spec with account, license, backup and release routes", async () => {
    const spec = new URL("../../openapi.yaml", import.meta.url);
    const types = astToString(await openapiTS(spec));
    for (const route of ["/v1/health", "/v1/auth/google", "/v1/license/activate", "/v1/backups/dev-download/{id}", "/v1/telemetry/crash", "/updates/{channel}/latest.yml"]) {
      expect(types).toContain(JSON.stringify(route));
    }
    expect(types).toContain("authTime?: number");
  });

  it("serves a minimally descriptive health response without account data", async () => {
    const response = await createApp().request("/v1/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("omits request paths and error internals from error bodies", async () => {
    const app = createApp();
    app.get("/fixture-error", () => { throw new Error("fixture private context"); });
    for (const [path, status, code] of [["/private-name", 404, "NOT_FOUND"], ["/fixture-error", 500, "INTERNAL_ERROR"]] as const) {
      const response = await app.request(path);
      expect(response.status).toBe(status);
      const body = await response.text();
      expect(body).toContain(code);
      expect(body).not.toContain(path);
      expect(body).not.toContain("fixture private context");
    }
  });
});
