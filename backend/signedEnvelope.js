const { createPublicKey, sign, verify } = require("node:crypto");

function signEnvelope(payload, privateKey) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign(null, Buffer.from(body), privateKey).toString("base64url");
  return `${body}.${signature}`;
}

function verifyEnvelope(token, publicKey) {
  if (typeof token !== "string" || token.length > 16_384 || !publicKey) return null;
  const parts = /^([\w-]+)\.([\w-]+)$/.exec(token.trim());
  if (!parts) return null;
  try {
    const [, body, encodedSignature] = parts;
    const key = publicKey.type === "public" ? publicKey : createPublicKey(publicKey);
    if (key.asymmetricKeyType !== "ed25519") return null;
    const signature = Buffer.from(encodedSignature, "base64url");
    if (signature.length !== 64 || signature.toString("base64url") !== encodedSignature) return null;
    if (!verify(null, Buffer.from(body), key, signature)) return null;
    const value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

module.exports = { signEnvelope, verifyEnvelope };
