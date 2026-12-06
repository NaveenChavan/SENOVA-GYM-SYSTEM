function up(db) {
  // OR REPLACE can bypass delete triggers when SQLite recursive triggers are off.
  for (const [table, prefix] of [["payments", "pay"], ["audit_log", "audit"]]) {
    db.exec(`CREATE TRIGGER ${prefix}_no_update BEFORE UPDATE ON ${table}
      BEGIN SELECT RAISE(ABORT, '${table} is append-only'); END;
      CREATE TRIGGER ${prefix}_no_delete BEFORE DELETE ON ${table}
      BEGIN SELECT RAISE(ABORT, '${table} is append-only'); END;
      CREATE TRIGGER ${prefix}_no_replace BEFORE INSERT ON ${table}
      WHEN EXISTS (SELECT 1 FROM ${table} WHERE id = NEW.id)
      BEGIN SELECT RAISE(ABORT, '${table} is append-only'); END;`);
  }
}

module.exports = { version: 4, name: "append_only_history", up };
