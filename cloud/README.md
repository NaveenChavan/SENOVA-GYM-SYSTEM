# SENOVA Gym Cloud (local development)

`openapi.yaml` defines the desktop/Worker contract. From `cloud/`, install the locked dependencies with `npm ci`, then run `npm run check`. Generate contract types with `npm run types:api` after changing the spec.

Apply migrations using `npm run db:migrate:local`, then start the local Worker using `npm run dev`. Pass the same `--persist-to` directory to both commands when using temporary state. The script binds to loopback and passes `--local`. The D1 identifier is a local placeholder, and both R2 bindings explicitly use local simulation. The health check is `GET http://127.0.0.1:8787/v1/health`.

Use `api/.dev.vars.example` as a local environment reference. Keep actual variables and local storage untracked. Use disposable storage for test runs. [Wrangler local development](https://developers.cloudflare.com/workers/local-development/)

### License administration

Local requests use a synthetic `X-Admin-Token` configured in the local environment. For production, protect `/admin/*` with a Cloudflare Access application and set `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and comma-separated `ACCESS_ADMIN_EMAILS`. The Worker verifies the signed Access assertion. Use `GET /admin/accounts?email=…` to find the signed-in gym's account ID, then issue the license with a fresh UUID in `Idempotency-Key`. Set `cloudBackup` to `true` for an entitled pilot. Use `PATCH /admin/licenses/{id}` to extend or revoke a current license.

### Production Worker

`api/wrangler.production.jsonc` targets the production D1 database and the private backup bucket. This configuration leaves both public Worker URLs and the retention trigger disabled during provisioning. Keep the highest-sensitivity values in Worker secrets. The remaining backup setup needs the R2 account ID and bucket-scoped S3 credentials, the Google Desktop OAuth client ID, and the license signing key. Configure Cloudflare Access before enabling an admin route. Enable retention after a synthetic backup and restore pass on the deployed Worker.

The Google Desktop OAuth configuration uses the public client ID in both the Worker and desktop. Set `GOOGLE_CLIENT_SECRET` as a Worker secret so the Worker can exchange the PKCE authorization code with Google and verify the resulting ID token. The desktop receives the SENOVA session token.

### Direct UPI subscriptions

Use synthetic payee values in local development. The Worker requires `SUBSCRIPTION_UPI_VPA` and `SUBSCRIPTION_UPI_RECIPIENT` before creating new orders. Each order records its own payee and price. Use an authenticated desktop account session for the customer routes, and the existing protected admin routes for payment review.

The customer's 12-digit UPI reference leaves the order pending. Review the credit in the receiving bank and enter the exact amount in paise, UPI reference and order note from the bank's transaction details. A missing or different order note leaves the order pending. The Worker records the approval, audit event and licence change together. Approving the same order again returns its original result.

Before enabling paid checkout, verify that the receiving bank shows the full order note from the UPI transaction, and test authorized production review with a synthetic account. Keep customer checkout disabled while that verification is pending.

### PayU Hosted Checkout sandbox

Run the Worker with `--local` and a disposable D1 directory. Set `PAYU_TEST_KEY` and `PAYU_TEST_SALT` in the ignored local Worker configuration. Set `PAYU_TEST_RETURN_ORIGIN` to the Worker origin. A browser can return to the localhost Worker if PayU accepts the URL. A PayU server webhook needs a publicly reachable HTTPS callback, so use the authenticated Verify route when testing a Worker that only listens on loopback. Use sandbox account details and test payment instruments.

Create an order via `POST /v1/subscriptions/payu/orders` with a desktop account session and a UUID idempotency key. POST the returned fields to the returned PayU action as form data. A genuinely new payment attempt after a failed transaction uses a new idempotency key. Use `POST /v1/subscriptions/payu/orders/{id}/verify` if a callback is delayed or unavailable.

Only PayU's Test Mode endpoints are used. Grants are enabled only for the local Worker environment and its disposable licensing database. Live payment routes, customer checkout screens and production setup are separate release work.

For the desktop checkout preview, use a disposable application profile and the same loopback origin for `SENOVA_API_BASE_URL` and `PAYU_TEST_RETURN_ORIGIN`. Run the unpackaged app with `CLOUD_MODE=local` and `SENOVA_FEATURES_CLOUD=true`. Set `SENOVA_LOCAL_LICENSE_PUBLIC_KEY` to the PEM public key matching the sandbox Worker's Ed25519 signing key. The test public key has no effect in packaged or live mode. In the desktop Owner's **Settings → License**, open PayU Test Mode. Use **Check payment** after returning from the system browser.
