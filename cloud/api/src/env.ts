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
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_JWKS_URL?: string;
  ED25519_PRIVATE_KEY?: string;
  ADMIN_TOKEN?: string;
  PAYU_TEST_KEY?: string;
  PAYU_TEST_SALT?: string;
  PAYU_TEST_RETURN_ORIGIN?: string;
  SUBSCRIPTION_UPI_VPA?: string;
  SUBSCRIPTION_UPI_RECIPIENT?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_ADMIN_EMAILS?: string;
  R2_ACCOUNT_ID?: string;
  R2_BUCKET_NAME?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: { session: ActiveSession; adminActor: string };
};
