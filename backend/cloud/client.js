const { randomUUID } = require("node:crypto");

function normalizeApiOrigin(mode, value) {
  let url;
  try { url = new URL(value); } catch { /* validated below */ }
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password
      || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("SENOVA_API_BASE_URL must be a valid HTTP(S) origin.");
  }
  if (mode === "local" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("SENOVA_API_BASE_URL in local mode must use loopback.");
  }
  if (mode === "live" && url.protocol !== "https:") {
    throw new Error("SENOVA_API_BASE_URL in live mode must use HTTPS.");
  }
  return url.origin;
}

class CloudError extends Error {
  constructor(message, { code = "CLOUD_ERROR", status } = {}) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function createHttpCloudClient({
  mode, baseUrl, fetchImpl = fetch, timeoutMs = 10_000, attempts = 3,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (!["local", "live"].includes(mode)) throw new Error("Choose local or live mode for HTTP.");
  const origin = normalizeApiOrigin(mode, baseUrl);

  async function request(path, { method = "GET", token, json, idempotencyKey } = {}) {
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (json !== undefined) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    const retriable = method === "GET" || Boolean(idempotencyKey);
    const limit = retriable ? Math.min(Math.max(attempts, 1), 3) : 1;
    for (let attempt = 0; attempt < limit; attempt += 1) {
      let response;
      try {
        response = await fetchImpl(new URL(path, origin), {
          method, headers, body: json === undefined ? undefined : JSON.stringify(json),
          signal: AbortSignal.timeout(timeoutMs), redirect: "error",
        });
      } catch {
        if (attempt + 1 === limit) throw new CloudError("Could not reach the cloud service. Check the connection and try again.", { code: "NETWORK_ERROR" });
      }
      if (response) {
        const canRetry = response.status === 429 || response.status >= 500;
        if (response.ok || !canRetry || attempt + 1 === limit) {
          if (response.status === 204) return {};
          let body;
          try { body = await response.json(); } catch { /* handled below */ }
          if (response.ok) {
            if (body && typeof body === "object") return body;
            throw new CloudError("The cloud service returned an unreadable response.", { code: "INVALID_RESPONSE" });
          }
          throw new CloudError(body?.error?.message || "The cloud service could not complete the request.", {
            code: body?.error?.code, status: response.status,
          });
        }
        await response.body?.cancel().catch(() => {});
      }
      await sleep(200 * 2 ** attempt);
    }
  }

  const post = (path, token, json) => request(path, { method: "POST", token, json, idempotencyKey: randomUUID() });
  return {
    google: (body) => post("/v1/auth/google", null, body),
    logout: (token) => post("/v1/auth/logout", token, {}),
    activate: (token, body) => post("/v1/license/activate", token, body),
    refresh: (token, body) => post("/v1/license/refresh", token, body),
    status: (token) => request("/v1/license/status", { token }),
    deactivate: (token, body) => post("/v1/license/deactivate", token, body),
  };
}

module.exports = { CloudError, createHttpCloudClient, normalizeApiOrigin };
