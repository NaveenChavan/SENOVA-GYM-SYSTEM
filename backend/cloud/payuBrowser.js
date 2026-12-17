const { createServer } = require("node:http");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { escapeHtml } = require("../../shared/html.js");

const action = "https://test.payu.in/_payment";
const formFields = ["key", "txnid", "amount", "productinfo", "firstname", "email", "phone", "surl", "furl", "hash"];

async function openPayuTestCheckout(checkout, { openExternal, authorized, returnOrigin }) {
  const { fields } = checkout ?? {};
  const callback = returnOrigin + "/webhooks/payu";
  if (checkout?.action !== action || !fields || formFields.some(name =>
    typeof fields[name] !== "string" || !fields[name] || fields[name].length > 512) ||
    !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/webhooks\/payu$/.test(callback) ||
    fields.surl !== callback || fields.furl !== callback) {
    throw new Error("The sandbox returned an invalid checkout form.");
  }
  if (!authorized()) throw new Error("Unlock as Owner to open checkout.");

  const inputs = formFields.map(name => `<input type="hidden" name="${name}" value="${escapeHtml(fields[name])}">`).join("");
  const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>LiftRoster · PayU Test Mode</title><style>
body{max-width:32rem;margin:clamp(2rem,10vw,6rem) auto;padding:0 1.5rem;font:1rem/1.6 system-ui;color:#16181a}
h1{font-size:1.8rem;line-height:1.2}button{font:inherit;font-weight:600;padding:.6rem 1.2rem;background:#14604a;color:#fff;border:0;border-radius:.5rem;cursor:pointer}
button:focus-visible{outline:3px solid #14604a;outline-offset:4px}
</style></head><body><main><h1>Continue to PayU Test Mode</h1><p>Use PayU’s test payment details. Return to LiftRoster to check the result.</p>
<form method="post" action="${action}">${inputs}<button type="submit">Open PayU sandbox</button></form></main></body></html>`;
  const path = "/checkout/" + randomBytes(24).toString("hex");
  const headers = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action https://test.payu.in; frame-ancestors 'none'; base-uri 'none'",
    "Content-Type": "text/html; charset=utf-8",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    Connection: "close",
  };
  let origin;
  let timeout;
  let served = false;
  const server = createServer((request, response) => {
    if (served || request.method !== "GET" || request.url !== path ||
        request.headers.host !== new URL(origin).host ||
        (request.headers["sec-fetch-site"] && request.headers["sec-fetch-site"] !== "none")) {
      response.writeHead(404, headers).end();
      return;
    }
    if (!authorized()) {
      response.writeHead(403, headers).end("Unlock LiftRoster as Owner and reopen checkout.");
    } else {
      served = true;
      response.writeHead(200, headers).end(document);
    }
    close();
  });
  function close() {
    clearTimeout(timeout);
    server.close();
  }
  server.requestTimeout = 5_000;
  server.headersTimeout = 5_000;
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    origin = `http://127.0.0.1:${server.address().port}`;
    timeout = setTimeout(close, 120_000).unref();
    if (!authorized()) throw new Error("Unlock as Owner to open checkout.");
    await openExternal(origin + path);
  } catch (error) {
    close();
    throw error;
  }
}
module.exports = { openPayuTestCheckout };
