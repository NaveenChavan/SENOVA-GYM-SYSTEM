export const PASSWORD_MIN = 15;
const RETRY_WINDOW_MS = 60_000;
const REJECTED_CREDENTIALS = new Set([
  "auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password",
  "auth/user-not-found", "auth/user-disabled",
]);

export function createEmailSignInLimit(now = Date.now) {
  let failures = [];
  let retryAt = 0;

  return {
    remaining() {
      return Math.max(0, retryAt - now());
    },
    reject(error) {
      if (!REJECTED_CREDENTIALS.has(error?.code)) return 0;
      const time = now();
      failures = failures.filter(failure => time - failure < RETRY_WINDOW_MS);
      failures.push(time);
      if (failures.length < 5) return 0;
      failures = [];
      retryAt = time + RETRY_WINDOW_MS;
      return RETRY_WINDOW_MS;
    },
    clear() {
      failures = [];
      retryAt = 0;
    },
  };
}

export function signupPasswordValid(password) {
  return password.length >= PASSWORD_MIN && password.length <= 128 && Boolean(password.trim());
}

export function authFeedback(error, action) {
  const code = error?.code;
  if (code === "auth/too-many-requests" || code === "auth/quota-exceeded") {
    return { message: "Too many attempts. Wait a minute before trying again.", retryAfter: 60_000 };
  }

  const known = {
    "auth/network-request-failed": "Check your internet connection and try again.",
    "auth/popup-blocked": "Allow pop-ups for this page and try Google again.",
    "auth/popup-closed-by-user": "The Google window was closed. Try again when you're ready.",
    "auth/unauthorized-domain": "Google sign-in is unavailable at this address.",
    "auth/weak-password": "Choose a longer password or passphrase.",
    "auth/password-does-not-meet-requirements": "Choose a password that meets the account policy.",
  };
  const fallback = {
    signin: "Could not sign in. Check your details and try again.",
    signup: "Could not create an account. Try signing in or resetting your password.",
    google: "Could not continue with Google. Try again or use email.",
    verify: "Could not check verification. Try again.",
    resend: "Could not send a verification email. Try again shortly.",
    reset: "Could not request a reset. Try again shortly.",
    signout: "Could not sign out. Close this tab to end the session.",
  };
  const message = Object.hasOwn(known, code) ? known[code] : fallback[action];
  return { message, retryAfter: 0 };
}

export function resetFeedback(error) {
  if (error && error.code !== "auth/user-not-found") return authFeedback(error, "reset");
  return { message: "If an account exists for that email, a password reset link will arrive shortly.", retryAfter: 0 };
}
