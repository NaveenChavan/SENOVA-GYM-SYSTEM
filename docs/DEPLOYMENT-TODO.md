# SENOVA production launch checklist

## Cost and access decision

The owner deferred Zero Trust and requires a free-only setup. Use existing free services without accepting paid plans or trials. Production admin HTTP endpoints remain closed while Cloudflare Access is deferred. Keep customer cloud uploads disabled while the application cannot guarantee the owner's zero-charge requirement. Cloudflare R2 Standard includes 10 GB-month and monthly operation allowances, with usage-based charges above them. Cloudflare budget alerts notify without stopping R2 usage. Continue using verified offline backups in the meantime.

## Cloud backup pilot

- [x] Implement and locally test encrypted backup upload, restore, gym isolation, signed transfer links and retention.
- [x] Provision production D1 and the private R2 bucket. Apply D1 migrations and deploy the Worker with public routes and scheduled retention disabled.
- [x] Install the license signing secret on the Worker and verify the matching desktop public key.
- [x] Create an R2 account API token with Object Read & Write access scoped to `senova-gym-backups`. Save the two S3 keys as encrypted Worker secrets and configure the R2 account ID. The token expires after six months.
- [ ] Before the six-month R2 token expires, rotate it and verify a synthetic upload and restore using the replacement.
- [x] Create the Google **Desktop app** OAuth client and configure its public client ID in both the Worker and desktop. Store the Google OAuth client secret in the Worker and exchange the desktop PKCE code there.
- [x] Verify private production R2 storage with a small synthetic encrypted backup. The dashboard download matched the upload's SHA-256. The desktop backup client also uploaded and restored through a loopback Worker connected to the live bucket, with its index and test accounts in local D1. The second test account could not list or download the first account's backup.
- [ ] Complete Google consent and verify desktop sign-in and Worker license activation end to end.
- [ ] Verify a free-only way to run the live API and backup test within the owner’s cost constraint. Keep `/admin/*` closed. Any pilot-only entitlement must be provisioned by an authorized Cloudflare operator.
- [ ] Grant backup access to a synthetic pilot account through the hosted API. Test the production presigned transfers and restore in a separate profile. Compare member count, payment count and payment sum. Verify two-gym isolation, interrupted transfers and large backups through the hosted path.
- [ ] Enable scheduled retention after recovery passes. Check the backup health indicator, expired-upload cleanup, monitoring and D1 recovery.
- [ ] Run a fresh Windows install and backup restore. Test offline front-desk workflows, including attendance and payments, and confirm offline Owner PIN recovery on the intended PC. Enable automatic cloud backup only for an approved pilot gym after these checks pass.

## Wider production release

- [ ] Resolve admin protection for general release if the admin HTTP API will be used. Zero Trust is deferred.

- [ ] Complete the final privacy and consent text, Windows installer signing and clean-PC checks.
- [ ] Set up and test signed update feeds and the Cloudflare release site.
- [ ] Complete billing integration and pilot review before expanding access.

See [build progress](BUILD-PROGRESS.md) for the latest verification and [owner verification](OWNER-TODO.md) for device and release checks.
