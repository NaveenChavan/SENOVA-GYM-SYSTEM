# SENOVA production launch checklist

## Cost and access decision

The owner approved automatic private R2 backups after reviewing R2's usage-based pricing. Use the existing Cloudflare services without enabling a new paid plan or trial. Production admin HTTP endpoints remain closed while Cloudflare Access is deferred. The production Worker reserves at most 2 GB per gym and 4 GB across this service, including unfinished uploads, and issues at most 128 new upload tickets per UTC calendar month. Cloudflare meters storage and requests across the account. Budget alerts send notifications and usage keeps running. Keep verified local backups active.

## Cloud backup pilot

- [x] Implement and locally test encrypted backup upload, restore, gym isolation, signed transfer links and retention.
- [x] Provision production D1 and the private R2 bucket. Apply D1 migrations and deploy the Worker with public routes and scheduled retention disabled.
- [x] Install the license signing secret on the Worker and verify the matching desktop public key.
- [x] Create an R2 account API token with Object Read & Write access scoped to `senova-gym-backups`. Save the two S3 keys as encrypted Worker secrets and configure the R2 account ID. The token expires after six months.
- [ ] Before the six-month R2 token expires, rotate it and verify a synthetic upload and restore using the replacement.
- [x] Create the Google **Desktop app** OAuth client and configure its public client ID in both the Worker and desktop. Store the Google OAuth client secret in the Worker and exchange the desktop PKCE code there.
- [x] Verify private production R2 storage with a small synthetic encrypted backup. The dashboard download matched the upload's SHA-256. The desktop backup client also uploaded and restored through a loopback Worker connected to the live bucket, with its index and test accounts in local D1. The second test account could not list or download the first account's backup.
- [ ] Complete Google consent and verify desktop sign-in and Worker license activation end to end.
- [x] Publish the backup API at [the SENOVA Worker hostname](https://senova-gym-api.naveenchavan29.workers.dev/v1/health). Check that unauthenticated backup requests return 401 and `/admin/accounts` returns 403. An authorized Cloudflare operator provisions pilot entitlements.
- [x] Verify production presigned uploads and downloads with two short-lived synthetic pilot accounts. The desktop automatically uploaded a 12 KiB encrypted backup. Its restore verified one member, one payment totalling ₹125, and one attendance entry in a second profile. The other account could neither list nor download the archive.
- [ ] Verify interrupted transfers and large backups through the hosted API.
- [x] Configure production retention at 22:17 UTC daily after the recovery test passed.
- [ ] Verify the first scheduled production run, expired-upload cleanup, monitoring and D1 recovery.
- [ ] Run a fresh Windows install and backup restore. Test offline front-desk workflows, including attendance and payments, and confirm offline Owner PIN recovery on the intended PC. Enable automatic cloud backup only for an approved pilot gym after these checks pass.

## Desktop pilot setup

Use a pilot desktop build or launch with `CLOUD_MODE=live`, `SENOVA_FEATURES_CLOUD=true`, and `SENOVA_API_BASE_URL=https://senova-gym-api.naveenchavan29.workers.dev`. Sign in from the app's License screen using the gym owner's Google account. Have the Cloudflare operator provision a cloud backup entitlement for that verified account. In **Settings → Backup & Restore**, enable automatic local backup with a passphrase first, then select **Turn on automatic cloud backup**. The app attempts the first upload immediately and checks for a due backup about every three hours while open. After the first success, check the Cloud Backup health and test recovery using a separate profile.

## Wider production release

- [ ] Resolve admin protection for general release if the admin HTTP API will be used. Zero Trust is deferred.

- [ ] Complete the final privacy and consent text, Windows installer signing and clean-PC checks.
- [ ] Set up and test signed update feeds and the Cloudflare release site.
- [ ] Complete billing integration and pilot review before expanding access.

See [build progress](BUILD-PROGRESS.md) for the latest verification and [owner verification](OWNER-TODO.md) for device and release checks.
