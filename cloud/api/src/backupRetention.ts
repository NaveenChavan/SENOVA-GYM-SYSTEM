const UPLOAD_CLEANUP_DELAY_MS = 60 * 60_000;
const DELETE_BATCH_SIZE = 20;

type RetentionBindings = { DB: D1Database; BACKUPS: Pick<R2Bucket, "head" | "delete"> };
type StoredBackup = { id: string; objectKey: string };
type PruneCandidate = StoredBackup & { newestKey: string };

const checkpoints = `
  WITH clock AS (SELECT ? AS currentTime),
  eligible AS (
    SELECT id, accountId, objectKey, tier, createdAt,
      CAST(julianday(date(currentTime)) - julianday(date(createdAt)) AS INTEGER) AS daysOld,
      12 * (CAST(strftime('%Y', currentTime, '-35 days') AS INTEGER) - CAST(strftime('%Y', createdAt) AS INTEGER))
        + CAST(strftime('%m', currentTime, '-35 days') AS INTEGER) - CAST(strftime('%m', createdAt) AS INTEGER) AS monthsOld,
      first_value(objectKey) OVER (PARTITION BY accountId ORDER BY createdAt DESC, id DESC) AS newestKey
    FROM backups, clock WHERE tier IS NOT NULL AND deletedAt IS NULL AND createdAt <= currentTime
  ), buckets AS (
    SELECT *, CASE WHEN daysOld BETWEEN 0 AND 6 THEN 'daily'
                   WHEN daysOld BETWEEN 7 AND 34 THEN 'weekly'
                   WHEN daysOld >= 35 AND monthsOld BETWEEN 0 AND 5 THEN 'monthly' END AS keepTier,
              CASE WHEN daysOld BETWEEN 0 AND 6 THEN daysOld
                   WHEN daysOld BETWEEN 7 AND 34 THEN (daysOld - 7) / 7
                   WHEN daysOld >= 35 THEN monthsOld END AS bucket
    FROM eligible
  ), ranked AS (
    SELECT *, row_number() OVER (
      PARTITION BY accountId, keepTier, bucket ORDER BY createdAt DESC, id DESC
    ) AS preference FROM buckets
  )
`;

export async function runBackupRetention({ DB, BACKUPS }: RetentionBindings, now: number) {
  const deletedAt = new Date(now).toISOString();
  const cutoff = new Date(now - UPLOAD_CLEANUP_DELAY_MS).toISOString();
  const { results: abandoned } = await DB.prepare(`SELECT id, objectKey FROM backups
    WHERE tier IS NULL AND deletedAt IS NULL AND createdAt <= ? ORDER BY createdAt, id LIMIT ?`)
    .bind(cutoff, DELETE_BATCH_SIZE).all<StoredBackup>();
  let expired = 0;
  for (const row of abandoned) {
    await BACKUPS.delete(row.objectKey);
    const result = await DB.prepare(`UPDATE backups SET deletedAt = ?
      WHERE id = ? AND tier IS NULL AND deletedAt IS NULL`).bind(deletedAt, row.id).run();
    expired += result.meta.changes;
  }

  // Recalculate from UTC dates so skipped schedules produce the same checkpoints.
  await DB.prepare(`${checkpoints}
    UPDATE backups SET tier = (
      SELECT keepTier FROM ranked WHERE ranked.id = backups.id
    ) WHERE id IN (SELECT id FROM ranked WHERE keepTier IS NOT NULL AND preference = 1 AND keepTier <> tier)`)
    .bind(deletedAt).run();

  const { results: obsolete } = await DB.prepare(`${checkpoints}
    SELECT id, objectKey, newestKey FROM ranked
    WHERE objectKey <> newestKey AND (keepTier IS NULL OR preference > 1)
    ORDER BY createdAt, id LIMIT ?`).bind(deletedAt, DELETE_BATCH_SIZE).all<PruneCandidate>();
  const recoverable = new Map<string, boolean>();
  let pruned = 0;
  for (const row of obsolete) {
    if (!recoverable.has(row.newestKey)) {
      recoverable.set(row.newestKey, Boolean(await BACKUPS.head(row.newestKey)));
    }
    if (!recoverable.get(row.newestKey)) continue;
    await BACKUPS.delete(row.objectKey);
    const result = await DB.prepare("UPDATE backups SET deletedAt = ? WHERE id = ? AND deletedAt IS NULL")
      .bind(deletedAt, row.id).run();
    pruned += result.meta.changes;
  }
  return { expired, pruned };
}
