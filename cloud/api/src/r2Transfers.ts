import { AwsClient } from "aws4fetch";
import type { Bindings } from "./env";
import { ApiError } from "./http";

export function r2Signer(env: Bindings) {
  const { R2_ACCOUNT_ID: accountId, R2_BUCKET_NAME: bucket, R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!accountId || !/^[a-f0-9]{32}$/.test(accountId) || !bucket ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) || !accessKeyId || !secretAccessKey) {
    throw new ApiError(503, "BACKUP_UNAVAILABLE", "Cloud backup signing is unavailable.");
  }
  const signer = new AwsClient({ accessKeyId, secretAccessKey, region: "auto", service: "s3" });
  return async (method: "GET" | "PUT", key: string, headers: Record<string, string>, now: number, deadline: number) => {
    const timestamp = Math.floor(now / 1000) * 1000;
    const seconds = Math.floor((deadline - timestamp) / 1000);
    if (seconds < 1) throw new ApiError(410, "BACKUP_TICKET_EXPIRED", "Request a new backup transfer.");
    const path = key.split("/").map(encodeURIComponent).join("/");
    const target = new URL(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${path}`);
    target.searchParams.set("X-Amz-Expires", String(seconds));
    const datetime = new Date(timestamp).toISOString().replace(/[:-]|\.\d{3}/g, "");
    const request = await signer.sign(target.toString(), {
      method, headers, aws: { signQuery: true, allHeaders: true, datetime },
    });
    return request.url;
  };
}
