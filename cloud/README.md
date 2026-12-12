# SENOVA Gym Cloud (local development)

`openapi.yaml` defines the desktop/Worker contract. From `cloud/`, install the locked dependencies with `npm ci`, then run `npm run check`. Generate contract types with `npm run types:api` after changing the spec.

Apply migrations using `npm run db:migrate:local`, then start the local Worker using `npm run dev`. Pass the same `--persist-to` directory to both commands when using temporary state. The script binds to loopback and passes `--local`. The D1 identifier is a local placeholder, and both R2 bindings explicitly use local simulation. The health check is `GET http://127.0.0.1:8787/v1/health`.

Use `api/.dev.vars.example` as a local environment reference. Keep actual variables and local storage untracked. Use disposable storage for test runs. [Wrangler local development](https://developers.cloudflare.com/workers/local-development/)

### License administration

Local requests use a synthetic `X-Admin-Token` configured in the local environment. For production, protect `/admin/*` with a Cloudflare Access application and set `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and comma-separated `ACCESS_ADMIN_EMAILS`. The Worker verifies the signed Access assertion. Use `GET /admin/accounts?email=…` to find the signed-in gym's account ID, then issue the license with a fresh UUID in `Idempotency-Key`. Set `cloudBackup` to `true` for an entitled pilot. Use `PATCH /admin/licenses/{id}` to extend or revoke a current license.
