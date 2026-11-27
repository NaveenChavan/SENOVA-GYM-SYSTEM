/**
 * Consistent snapshots of the encrypted gym.db.
 *
 * better-sqlite3's `db.backup()` cannot be used here: with a SQLCipher /
 * multiple-ciphers database it fails with "backup is not supported with
 * incompatible source and target databases" (verified). `VACUUM INTO` is a
 * single transaction, so it is WAL-safe like the backup API, and the copy
 * keeps the source's encryption key.
 */
const fs = require("fs");
const path = require("path");

function timestampForFilename(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Writes a snapshot of `db` to `destPath`. Refuses to overwrite. */
function snapshotDatabase(db, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath)) throw new Error(`Snapshot already exists: ${destPath}`);
  db.prepare("VACUUM INTO ?").run(destPath);
  return destPath;
}

/** Timestamped pre-migration snapshot inside `dir`. Returns the file path. */
function snapshotBeforeMigration(db, dir, label = "pre-migration") {
  const dest = path.join(dir, `gym-${label}-${timestampForFilename()}.db`);
  return snapshotDatabase(db, dest);
}

module.exports = { snapshotDatabase, snapshotBeforeMigration, timestampForFilename };
