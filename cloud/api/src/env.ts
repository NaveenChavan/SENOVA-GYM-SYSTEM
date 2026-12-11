import type { components } from "./contract";

export type AccountIdentity = components["schemas"]["Account"];

export interface ActiveSession {
  id: string;
  tokenHash: string;
  accountId: string;
  email: string;
  name: string;
}

export type Bindings = Omit<WorkerBindings, "APP_ENVIRONMENT" | "UPLOAD_MODE"> & {
  APP_ENVIRONMENT: "local" | "production";
  UPLOAD_MODE: "proxy" | "presigned";
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_JWKS_URL?: string;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: { session: ActiveSession };
};
