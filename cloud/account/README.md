# SENOVA account page

This Cloudflare Worker serves the browser sign-in page for the `gym-system-7faa8` Firebase Authentication project. It uses Google and email/password. Firebase sends verification and password-reset emails. Sessions are held in memory for the current tab. Successful sign-in displays the account email. The page grants no desktop or cloud entitlements.

Run from the repository root.

```sh
cloud/node_modules/.bin/wrangler dev --config cloud/account/wrangler.jsonc --local --ip 127.0.0.1 --port 4179
```

Open `http://127.0.0.1:4179/`. Set `FIREBASE_WEB_API_KEY` in the ignored `cloud/account/.dev.vars` using the existing Firebase Web app's public API key. The Worker exposes just that public value to the page at `/firebase-config.json`. The production Worker needs the same setting. Keep any service-account credentials and values for other Google APIs out of it.

Before publishing, allow only the intended HTTPS hostname in Firebase Authentication’s Authorized domains and confirm that both providers work there. In Firebase, enforce the 15-character minimum, enable email enumeration protection, and configure Identity Toolkit sign-in quotas. Test weak passwords, rapid attempts, neutral password-reset responses, valid email verification, Google account linking, and logout. The page disables requests in progress and honors Firebase's abuse-limit response. The client delay is a usability safeguard. Firebase settings and quotas enforce provider-side controls.

The static assets use Cloudflare security headers. The Google button uses the official Google G artwork, and the gym image is generated editorial artwork.
