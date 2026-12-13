import { authFeedback, createEmailSignInLimit, PASSWORD_MIN, resetFeedback, signupPasswordValid } from "./auth-policy.mjs";

const config = {
  authDomain: "gym-system-7faa8.firebaseapp.com",
  projectId: "gym-system-7faa8",
  appId: "1:991185455885:web:98f24668386a8272b53e44",
};

const byId = (id) => document.getElementById(id);
const form = byId("auth-form");
const fields = byId("account-fields");
const title = byId("page-title");
const email = byId("email");
const password = byId("password");
const submit = byId("submit");
const resend = byId("resend");
const signout = byId("signout");
const google = byId("google");
const reveal = byId("reveal");
const feedback = byId("feedback");
const switchAction = byId("switch-action");
const signInCooldownMessage = "Too many sign-in attempts. Wait a minute or continue with Google.";

const screens = {
  signin: ["Sign in", "Access your SENOVA account.", "Sign in"],
  signup: ["Create your account", "Use Google or an email address to get started.", "Create account"],
  reset: ["Reset your password", "Enter the email you use for your SENOVA account.", "Send reset link"],
  verify: ["Verify your email", "Open the verification link in your email, then return here.", "I’ve verified my email"],
  signedin: ["You’re signed in", "Open the SENOVA desktop app to manage your gym.", ""],
};

let mode = "signin";
let sdk;
let auth;
let busy = false;
let retryUntil = 0;
let verificationSentAt = 0;
let retryTimer;
const emailSignInLimit = createEmailSignInLimit();

function say(message = "", tone = "info") {
  feedback.hidden = !message;
  feedback.dataset.tone = tone;
  feedback.textContent = message;
}

function showPassword(visible) {
  password.type = visible ? "text" : "password";
  reveal.textContent = visible ? "Hide" : "Show";
  reveal.setAttribute("aria-label", visible ? "Hide password" : "Show password");
}

function refreshActions() {
  const waiting = retryUntil > Date.now();
  fields.disabled = !auth || busy;
  google.disabled = waiting;
  submit.disabled = waiting || (mode === "signin" && emailSignInLimit.remaining() > 0);
  resend.disabled = waiting || Date.now() < verificationSentAt + 60_000;
  signout.disabled = busy;
  switchAction.disabled = busy;
  form.setAttribute("aria-busy", String(busy));
  submit.textContent = busy ? "Please wait…" : screens[mode][2];
}

function setScreen(next, focus = true) {
  mode = next;
  const [heading, description] = screens[mode];
  const contact = ["signin", "signup", "reset"].includes(mode);
  const usesPassword = mode === "signin" || mode === "signup";
  title.textContent = heading;
  document.title = `${heading} · SENOVA Gym`;
  byId("description").textContent = description;
  byId("google-options").hidden = !usesPassword;
  byId("credentials").hidden = !contact;
  email.required = contact;
  email.disabled = !contact;
  byId("password-field").hidden = !usesPassword;
  password.disabled = !usesPassword;
  password.required = usesPassword;
  password.autocomplete = mode === "signup" ? "new-password" : "current-password";
  password.placeholder = mode === "signup" ? "Create a password" : "Enter your password";
  password.value = "";
  password.removeAttribute("aria-invalid");
  showPassword(false);
  byId("password-help").hidden = mode !== "signup";
  if (mode === "signup") password.setAttribute("aria-describedby", "password-help");
  else password.removeAttribute("aria-describedby");
  byId("forgot").hidden = mode !== "signin";
  byId("session-actions").hidden = contact;
  byId("account-email").textContent = contact ? "" : (auth.currentUser?.email ?? "");
  submit.hidden = mode === "signedin";
  resend.hidden = mode !== "verify";
  signout.hidden = contact;
  byId("mode-switch").hidden = !contact;
  byId("switch-copy").textContent = mode === "signin" ? "New to SENOVA?" : mode === "signup" ? "Already have an account?" : "";
  switchAction.textContent = mode === "signin" ? "Create an account" : "Back to sign in";
  say(mode === "signin" && emailSignInLimit.remaining() > 0
    ? signInCooldownMessage
    : "");
  refreshActions();
  if (focus) title.focus();
}

function startCooldown(delay) {
  retryUntil = Date.now() + delay;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(refreshActions, delay);
}

function enterAccount(user) {
  setScreen(user.emailVerified ? "signedin" : "verify");
}

async function sendVerification(user) {
  await sdk.sendEmailVerification(user);
  verificationSentAt = Date.now();
  setTimeout(refreshActions, 60_000);
  say("Verification email sent. Check your inbox and spam folder.");
}

async function perform(action, callback) {
  if (!auth || busy || (retryUntil > Date.now() && action !== "signout")) return;
  if (action === "signin" && emailSignInLimit.remaining() > 0) return;
  busy = true;
  say();
  refreshActions();
  try {
    await callback();
  } catch (error) {
    const { message, retryAfter } = authFeedback(error, action);
    if (retryAfter) startCooldown(retryAfter);
    const signInDelay = action === "signin" ? emailSignInLimit.reject(error) : 0;
    if (signInDelay) {
      setTimeout(() => {
        if (feedback.textContent === signInCooldownMessage) say();
        refreshActions();
      }, signInDelay);
    }
    say(signInDelay ? signInCooldownMessage : message, "error");
  } finally {
    busy = false;
    refreshActions();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const address = email.value.trim();
  const secret = password.value;
  if (mode === "signup" && !signupPasswordValid(secret)) {
    password.setAttribute("aria-invalid", "true");
    say(`Use a password with at least ${PASSWORD_MIN} characters.`, "error");
    password.focus();
    return;
  }

  void perform(mode, async () => {
    if (mode === "reset") {
      let result;
      try {
        await sdk.sendPasswordResetEmail(auth, address);
        result = resetFeedback();
      } catch (error) {
        result = resetFeedback(error);
        if (result.retryAfter) startCooldown(result.retryAfter);
      }
      say(result.message, result.message === resetFeedback().message ? "info" : "error");
    } else if (mode === "signup") {
      const { user } = await sdk.createUserWithEmailAndPassword(auth, address, secret);
      enterAccount(user);
      try {
        await sendVerification(user);
      } catch (error) {
        const { message, retryAfter } = authFeedback(error, "resend");
        if (retryAfter) startCooldown(retryAfter);
        say(message, "error");
      }
    } else if (mode === "signin") {
      const { user } = await sdk.signInWithEmailAndPassword(auth, address, secret);
      emailSignInLimit.clear();
      enterAccount(user);
    } else if (mode === "verify") {
      const user = auth.currentUser;
      await sdk.reload(user);
      if (user.emailVerified) enterAccount(user);
      else say("Your email is still unverified. Open the link in your inbox and check again.");
    }
  });
});

google.addEventListener("click", () => {
  void perform("google", async () => {
    const { user } = await sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
    enterAccount(user);
  });
});
resend.addEventListener("click", () => {
  if (Date.now() < verificationSentAt + 60_000) return;
  void perform("resend", () => sendVerification(auth.currentUser));
});
signout.addEventListener("click", () => {
  void perform("signout", async () => {
    await sdk.signOut(auth);
    setScreen("signin");
  });
});
switchAction.addEventListener("click", () => setScreen(mode === "signin" ? "signup" : "signin"));
byId("forgot").addEventListener("click", () => setScreen("reset"));
reveal.addEventListener("click", () => showPassword(password.type === "password"));
password.addEventListener("input", () => password.removeAttribute("aria-invalid"));

async function initialize() {
  setScreen("signin", false);
  try {
    const [{ initializeApp }, firebaseAuth, response] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js"),
      fetch("./firebase-config.json"),
    ]);
    if (!response.ok) throw new Error("Firebase configuration unavailable.");
    const { apiKey } = await response.json();
    sdk = firebaseAuth;
    auth = sdk.initializeAuth(initializeApp({ ...config, apiKey }), {
      persistence: sdk.inMemoryPersistence,
      popupRedirectResolver: sdk.browserPopupRedirectResolver,
    });
    refreshActions();
  } catch {
    say("Sign-in could not load. Check your connection and reload this page.", "error");
  }
}

void initialize();
