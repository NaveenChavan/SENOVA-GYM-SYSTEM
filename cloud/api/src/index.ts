import { Hono } from "hono";
import type { paths } from "./contract";
import type { AppEnv, Bindings } from "./env";
import { runBackupRetention } from "./backupRetention";
import { attachBackups } from "./backups";
import { attachAdminLicenses } from "./adminLicenses";
import { attachLicenses } from "./licenses";
import { attachSubscriptions } from "./subscriptions";
import { attachPayu } from "./payu";
import { attachAuth } from "./auth";
import { GoogleTokenError } from "./google";
import { ApiError } from "./http";

type Health = paths["/v1/health"]["get"]["responses"][200]["content"]["application/json"];

export function createApp({ now = Date.now, fetchImpl }: { now?: () => number; fetchImpl?: typeof fetch } = {}) {
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    await next();
    context.header("X-Content-Type-Options", "nosniff");
    context.header("Cache-Control", "no-store");
  });
  attachAuth(app, { now, fetchImpl });
  attachLicenses(app, now);
  attachAdminLicenses(app, now, fetchImpl);
  attachBackups(app, now);
  attachSubscriptions(app, now, fetchImpl);
  attachPayu(app, now, fetchImpl);
  app.get("/v1/health", (context) => context.json({ status: "ok" } satisfies Health));
  app.notFound((context) => context.json({ error: { code: "NOT_FOUND", message: "Route not found." } }, 404));
  app.onError((error, context) => {
    if (error instanceof ApiError) return context.json({ error: { code: error.code, message: error.message } }, error.status);
    if (error instanceof GoogleTokenError) {
      return context.json({ error: { code: error.code, message: error.message } }, error.code === "IDENTITY_UNAVAILABLE" ? 503 : 401);
    }
    return context.json({ error: { code: "INTERNAL_ERROR", message: "The service could not complete the request." } }, 500);
  });
  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    await runBackupRetention(env, controller.scheduledTime);
  },
} satisfies ExportedHandler<Bindings>;
