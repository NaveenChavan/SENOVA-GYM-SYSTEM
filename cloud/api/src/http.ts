import type { ContentfulStatusCode } from "hono/utils/http-status";

export class ApiError extends Error {
  constructor(readonly status: ContentfulStatusCode, readonly code: string, message: string) {
    super(message);
  }
}

export async function jsonObject(request: Request) {
  if (request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError(415, "JSON_REQUIRED", "Send an application/json request.");
  }
  let body: unknown;
  try { body = await request.json(); } catch {
    throw new ApiError(400, "INVALID_JSON", "The request body is not valid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "INVALID_INPUT", "Send a JSON object.");
  return body as Record<string, unknown>;
}

export const MACHINE_HASH = /^[a-f0-9]{64}$/;
