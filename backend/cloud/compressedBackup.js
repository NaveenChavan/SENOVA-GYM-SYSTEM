const fs = require("node:fs");
const { gzipSync, gunzipSync } = require("node:zlib");
const Database = require("better-sqlite3-multiple-ciphers");
const { VERIFICATION_FAILED, inspectBackup } = require("../backup.js");

// Bound memory use on desktop. Large snapshots retain the existing v2 format.
const MAX_DATABASE_BYTES = 32 * 1024 * 1024;
const PAYLOAD_TABLE = "senova_compressed_backup";
const FORMAT_VERSION = 1;

function quoteIdentifier(name) {
  return '"' + name.replaceAll('"', '""') + '"';
}

function writeCompressedBackup(sourceFile, archiveFile, passphrase) {
  if (fs.statSync(sourceFile).size > MAX_DATABASE_BYTES) return false;
  const source = new Database(sourceFile, { readonly: true, fileMustExist: true });
  let data;
  try {
    source.key(Buffer.from(passphrase));
    data = source.serialize();
  } finally {
    source.close();
  }
  let compressed;
  try {
    compressed = gzipSync(data);
  } finally {
    data.fill(0);
  }
  try {
    const archive = new Database(archiveFile);
    try {
      archive.key(Buffer.from(passphrase));
      archive.exec(`CREATE TABLE ${PAYLOAD_TABLE} (version INTEGER NOT NULL, payload BLOB NOT NULL)`);
      archive.prepare(`INSERT INTO ${PAYLOAD_TABLE} VALUES (?, ?)`).run(FORMAT_VERSION, compressed);
    } finally {
      archive.close();
    }
  } finally {
    compressed.fill(0);
  }
  return fs.statSync(archiveFile).size < fs.statSync(sourceFile).size;
}

function readCompressedPayload(file, key) {
  const archive = new Database(file, { readonly: true, fileMustExist: true });
  try {
    archive.key(key);
    const compressed = archive.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(PAYLOAD_TABLE);
    if (!compressed) return null;
    archive.pragma("temp_store = MEMORY");
    if (fs.statSync(file).size > MAX_DATABASE_BYTES || archive.pragma("integrity_check", { simple: true }) !== "ok") {
      throw Object.assign(new Error("The compressed backup failed its integrity or size check."), { code: VERIFICATION_FAILED });
    }
    const entry = archive.prepare(`SELECT version, length(payload) AS bytes FROM ${PAYLOAD_TABLE} LIMIT 2`).all();
    if (entry.length !== 1 || entry[0].version !== FORMAT_VERSION || entry[0].bytes > MAX_DATABASE_BYTES) {
      throw Object.assign(new Error("The compressed backup format is invalid or unsupported."), { code: VERIFICATION_FAILED });
    }
    return archive.prepare(`SELECT payload FROM ${PAYLOAD_TABLE}`).pluck().get();
  } catch (error) {
    if (error.code === VERIFICATION_FAILED) throw error;
    throw new Error("Wrong passphrase, or this is not a SENOVA Gym backup.");
  } finally {
    archive.close();
  }
}

function recreateEncryptedDatabase(source, destination, key) {
  const schema = source.prepare("SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY rowid").all();
  const tables = schema.filter(({ type }) => type === "table");
  const tableKinds = new Map(source.pragma("table_list").filter(({ schema }) => schema === "main").map((table) => [table.name, table]));
  const target = new Database(destination);
  try {
    target.key(key);
    target.pragma("trusted_schema = OFF");
    target.pragma("temp_store = MEMORY");
    target.transaction(() => {
      for (const { name, sql } of tables) {
        if (tableKinds.get(name)?.type !== "table") throw new Error("Unsupported table in compressed backup.");
        target.prepare(sql).run();
      }
    })();
    // Let SQLite copy values directly, including BLOBs, row IDs and sequence counters.
    source.prepare("ATTACH DATABASE ? AS recovered KEY ?").run(destination, key);
    try {
      source.pragma("foreign_keys = OFF");
      source.transaction(() => {
        for (const { name } of tables) {
          const table = quoteIdentifier(name);
          const columns = source.prepare("SELECT name FROM pragma_table_xinfo(?, 'main') WHERE hidden = 0").pluck().all(name);
          if (!tableKinds.get(name).wr && !columns.some((column) => column.toLowerCase() === "rowid")) columns.unshift("rowid");
          const fields = columns.map(quoteIdentifier).join(", ");
          source.exec(`INSERT INTO recovered.${table} (${fields}) SELECT ${fields} FROM main.${table}`);
        }
        if (source.prepare("SELECT 1 FROM main.sqlite_schema WHERE name = 'sqlite_sequence'").get()) {
          source.exec("DELETE FROM recovered.sqlite_sequence; INSERT INTO recovered.sqlite_sequence SELECT * FROM main.sqlite_sequence;");
        }
        source.pragma(`recovered.user_version = ${source.pragma("main.user_version", { simple: true })}`);
        source.pragma(`recovered.application_id = ${source.pragma("main.application_id", { simple: true })}`);
      })();
    } finally {
      source.exec("DETACH DATABASE recovered");
    }
    target.transaction(() => {
      for (const { type, sql } of schema) {
        if (type !== "table") target.prepare(sql).run();
      }
    })();
  } finally {
    target.close();
  }
}

// A null result is a legacy cloud archive. Only encrypted database files reach disk.
function unpackCompressedBackup(file, destination, passphrase) {
  const key = Buffer.from(passphrase);
  let payload;
  let data;
  let source;
  try {
    payload = readCompressedPayload(file, key);
    if (payload === null) return null;
    data = gunzipSync(payload, { maxOutputLength: MAX_DATABASE_BYTES });
    source = new Database(data);
    source.pragma("trusted_schema = OFF");
    source.pragma("temp_store = MEMORY");
    if (source.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("Invalid backup database.");
    recreateEncryptedDatabase(source, destination, key);
    const meta = inspectBackup(destination, passphrase);
    if (meta.formatVersion !== 2) throw new Error("Missing verified v2 backup metadata.");
    return meta;
  } catch (error) {
    if (!payload || error.code === VERIFICATION_FAILED) throw error;
    throw Object.assign(new Error("The compressed backup could not be read and verified."), { code: VERIFICATION_FAILED });
  } finally {
    source?.close();
    data?.fill(0);
    payload?.fill(0);
    key.fill(0);
  }
}

module.exports = { writeCompressedBackup, unpackCompressedBackup };
