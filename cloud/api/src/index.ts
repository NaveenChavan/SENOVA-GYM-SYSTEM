import { Hono } from "hono";
import type { paths } from "./contract";

type Health = paths["/v1/health"]["get"]["responses"][200]["content"]["application/json"];

export function createApp() {
  const app = new Hono<{ Bindings: WorkerBindings }>();
  app.use("*", async (context, next) => {
    await next();
    context.header("X-Content-Type-Options", "nosniff");
    context.header("Cache-Control", "no-store");
  });
  app.get("/v1/health", (context) => context.json({ status: "ok" } satisfies Health));
  app.notFound((context) => context.json({ error: { code: "NOT_FOUND", message: "Route not found." } }, 404));
  app.onError((_error, context) => context.json({ error: { code: "INTERNAL_ERROR", message: "The service could not complete the request." } }, 500));
  return app;
}

export default createApp();
