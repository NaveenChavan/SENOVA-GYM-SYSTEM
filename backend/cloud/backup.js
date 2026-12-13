const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { createBackupFile, inspectBackup, VERIFICATION_FAILED } = require("../backup.js");
const { writeCompressedBackup, unpackCompressedBackup } = require("./compressedBackup.js");

const MAX_BACKUP_BYTES = 500_000_000;

function validBytes(size) {
  return Number.isSafeInteger(size) && size > 0 && size <= MAX_BACKUP_BYTES;
}

function ensureAuthorized(authorized) {
  if (!authorized()) throw new Error("Backup authorization changed. Try again from Settings.");
}

function stage(workDir) {
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(workDir, "cloud-backup-"));
  return { file: path.join(dir, "archive.senovabackup"), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

async function hashFile(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

function createCloudBackupService({ client, workDir }) {
  async function upload({ db, databaseKey, passphrase, token, authorized }) {
    ensureAuthorized(authorized);
    const { file, cleanup } = stage(workDir);
    try {
      createBackupFile(db, file, passphrase, workDir, databaseKey);
      const original = inspectBackup(file, passphrase);
      const { formatVersion, appVersion, schemaVersion } = original;
      if (formatVersion !== 2) throw new Error("Cloud backup requires a verified v2 archive.");
      const compressedFile = path.join(path.dirname(file), "compressed.senovabackup");
      let uploadFile = file;
      if (writeCompressedBackup(file, compressedFile, passphrase)) {
        const verifiedFile = path.join(path.dirname(file), "verified.senovabackup");
        const verified = unpackCompressedBackup(compressedFile, verifiedFile, passphrase);
        if (!verified || !Object.keys(original).every((key) => original[key] === verified[key])) {
          throw Object.assign(new Error("Compressed backup verification did not match the original backup."), { code: VERIFICATION_FAILED });
        }
        uploadFile = compressedFile;
      }
      const { size } = fs.statSync(uploadFile);
      if (!validBytes(size)) throw new Error("This backup exceeds the cloud size limit.");
      const sha256 = await hashFile(uploadFile);
      ensureAuthorized(authorized);
      const target = await client.backupUploadUrl(token, { size, sha256, appVersion, schemaVersion });
      ensureAuthorized(authorized);
      if (typeof target.objectKey !== "string" || !target.objectKey) throw new Error("The cloud returned an invalid backup address.");
      await client.putBackup(token, target, uploadFile, size);
      ensureAuthorized(authorized);
      await client.backupComplete(token, { objectKey: target.objectKey });
    } finally {
      cleanup();
    }
  }

  async function list({ token, authorized }) {
    ensureAuthorized(authorized);
    const { backups } = await client.backupList(token);
    ensureAuthorized(authorized);
    if (!Array.isArray(backups)) throw new Error("The cloud returned an invalid backup list.");
    return backups.filter(({ id, sizeBytes, createdAt }) => typeof id === "string" && validBytes(sizeBytes) && Number.isFinite(Date.parse(createdAt)))
      .map(({ id, sizeBytes, createdAt }) => ({ id, sizeBytes, createdAt }));
  }

  async function download({ id, token, authorized, passphrase }) {
    if (typeof id !== "string" || !/^[\w-]{1,128}$/.test(id)) throw new Error("Select a cloud backup to restore.");
    ensureAuthorized(authorized);
    const target = await client.backupDownloadUrl(token, { id });
    ensureAuthorized(authorized);
    if (!validBytes(target.size) || typeof target.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(target.sha256)) {
      throw new Error("The cloud returned invalid backup verification details.");
    }
    const staged = stage(workDir);
    try {
      const response = await client.getBackup(token, target);
      if (!response.body) throw new Error("The cloud backup download was empty.");
      let bytes = 0;
      const hash = createHash("sha256");
      const check = new Transform({
        transform(chunk, _encoding, done) {
          bytes += chunk.length;
          if (bytes > target.size || !authorized()) {
            done(new Error("The cloud backup download was interrupted."));
            return;
          }
          hash.update(chunk);
          done(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(response.body), check, fs.createWriteStream(staged.file, { flags: "wx", mode: 0o600 }));
      if (bytes !== target.size || hash.digest("hex") !== target.sha256) {
        throw new Error("The downloaded backup did not match its verified size and checksum.");
      }
      ensureAuthorized(authorized);
      const restoredFile = path.join(path.dirname(staged.file), "restored.senovabackup");
      const verified = unpackCompressedBackup(staged.file, restoredFile, passphrase);
      if (verified) return { ...staged, file: restoredFile };
      return staged;
    } catch (error) {
      staged.cleanup();
      throw error;
    }
  }

  return { upload, list, download };
}

module.exports = { createCloudBackupService };
