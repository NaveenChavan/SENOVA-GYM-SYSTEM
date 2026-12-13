# SENOVA account page

This Cloudflare Worker serves the browser sign-in page for the `gym-system-7faa8` Firebase Authentication project. It uses Google and email/password. Firebase sends verification and password-reset emails. Sessions are held in memory for the current tab. Successful sign-in displays the account email. The page grants no desktop or cloud entitlements.

Run from the repository root.

```sh
cloud/node_modules/.bin/wrangler dev --config cloud/account/wrangler.jsonc --local --ip 127.0.0.1 --port 4179
```

Open `http://127.0.0.1:4179/`. Set `FIREBASE_WEB_API_KEY` in the ignored `cloud/account/.dev.vars` using the existing Firebase Web app's public API key. The Worker exposes just that public value to the page at `/firebase-config.json`. The production Worker needs the same setting. Keep any service-account credentials and values for other Google APIs out of it.

## Live pilot

The page is live at [SENOVA account](https://senova-gym-account.naveenchavan29.workers.dev/). This exact hostname is authorized in Firebase. Firebase requires 15 characters for new passwords, with the existing-password upgrade option left off. Email enumeration protection is enabled. The Identity Toolkit quota for queries per minute per user is 120. Firebase's separate signup quota was observed at 100 per hour per IP. The per-user query quota covers API requests. The page disables duplicate submissions and respects provider throttle errors.

Live HTTPS, the generic failed sign-in message, email verification, email sign-in and Google sign-in were verified with the owner's test account. Firebase showed one account with both providers. A separate browser tab verified sign-out. The verification and password-reset emails both arrived. The password-reset link was left unused, so password replacement and sign-in with a replacement password remain unverified.

The static assets use Cloudflare security headers. The Google button uses the official Google G artwork, and the gym image is generated editorial artwork.
