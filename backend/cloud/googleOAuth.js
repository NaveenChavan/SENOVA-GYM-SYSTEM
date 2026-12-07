const http = require("node:http");
const { once } = require("node:events");
const { createHash, randomBytes } = require("node:crypto");

const ALLOW_MS = 3 * 60_000;
const BROWSER_MESSAGE = "Return to SENOVA Gym to continue. You may close this tab.";

async function googleSignIn({ clientId, openExternal, fetchImpl = fetch, timeoutMs = ALLOW_MS, freshAuthentication = false }) {
  if (typeof clientId !== "string" || !clientId.trim()) throw new Error("Google sign-in needs a desktop client ID.");
  const [state, nonce, verifier] = Array.from({ length: 3 }, () => randomBytes(32).toString("base64url"));
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  let finish;
  let fail;
  const callback = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  const server = http.createServer({ headersTimeout: 5000, requestTimeout: 10_000 }, (request, response) => {
    if (!request.url?.startsWith("/") || request.url.startsWith("//")) {
      response.writeHead(404, { "Cache-Control": "no-store" }).end();
      return;
    }
    const url = new URL(request.url || "/", "http://127.0.0.1");
    if (request.method !== "GET" || url.pathname !== "/callback") {
      response.writeHead(404, { "Cache-Control": "no-store" }).end();
      return;
    }
    const code = url.searchParams.get("code");
    const matchesState = url.searchParams.getAll("state").length === 1 && url.searchParams.get("state") === state;
    const valid = matchesState && !url.searchParams.has("error") && url.searchParams.getAll("code").length === 1 && Boolean(code);
    response.writeHead(valid ? 200 : 400, {
      "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", Connection: "close",
    }).end(BROWSER_MESSAGE);
    server.close();
    if (valid) finish(code);
    else fail(new Error(matchesState ? "Google sign-in was declined or did not finish." : "Google sign-in could not be confirmed. Try again."));
  });

  let timer;
  let code;
  let redirectUri;
  try {
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
    const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorize.search = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile",
      state, nonce, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account",
    }).toString();
    if (freshAuthentication) {
      authorize.searchParams.set("claims", JSON.stringify({ id_token: { auth_time: { essential: true } } }));
    }
    timer = setTimeout(() => fail(new Error("Google sign-in timed out. Try again.")), timeoutMs);
    [code] = await Promise.all([callback, Promise.resolve().then(() => openExternal(authorize.href))]);
  } finally {
    clearTimeout(timer);
    server.close();
  }

  let response;
  try {
    response = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, redirect: "error",
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ client_id: clientId, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirectUri }),
    });
  } catch {
    throw new Error("Could not reach Google to finish sign-in.");
  }
  if (!response.ok) throw new Error("Google could not finish sign-in. Check the configured desktop client ID.");
  const body = await response.json().catch(() => null);
  if (typeof body?.id_token !== "string" || !body.id_token) throw new Error("Google did not return an identity token.");
  return { idToken: body.id_token, nonce };
}

module.exports = { googleSignIn };
