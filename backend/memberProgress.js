const { addDays, isDateStr } = require("../shared/dates.js");
const { escapeHtml } = require("../shared/html.js");
const { MEASUREMENT_FIELDS } = require("../shared/progress.js");

function requireMember(db, memberId) {
  if (!Number.isSafeInteger(memberId) || memberId < 1) throw new Error("Choose a valid member.");
  const member = db.prepare("SELECT name FROM members WHERE id = ?").get(memberId);
  if (!member) throw new Error("Member not found.");
  return member;
}

function recordMeasurement(db, input, today) {
  const { memberId, takenOn, notes = "" } = input || {};
  if (!isDateStr(takenOn) || addDays(takenOn, 0) !== takenOn || takenOn > today) throw new Error("Enter a valid measurement date through today.");
  if (typeof notes !== "string" || notes.trim().length > 500) throw new Error("Keep notes to 500 characters.");
  const values = {};
  for (const [key, label] of MEASUREMENT_FIELDS) {
    const value = input[key];
    values[key] = null;
    if (value == null || value === "") continue;
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) throw new Error(`Enter a number for ${label}.`);
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0 || (key === "bodyFatPct" && number > 100)) {
      throw new Error(`Enter a valid value for ${label}.`);
    }
    values[key] = number;
  }
  if (Object.values(values).every((value) => value === null)) throw new Error("Enter at least one measurement.");
  return db.transaction(() => {
    requireMember(db, memberId);
    return db.prepare(`INSERT INTO measurements (memberId, takenOn, weightKg, bodyFatPct, chestCm, waistCm, hipsCm, notes)
      VALUES (@memberId, @takenOn, @weightKg, @bodyFatPct, @chestCm, @waistCm, @hipsCm, @notes)`)
      .run({ memberId, takenOn, notes: notes.trim(), ...values }).lastInsertRowid;
  }).immediate();
}

function readMemberProgress(db, memberId, month) {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choose a valid month.");
  const { name: memberName } = requireMember(db, memberId);
  const measurements = db.prepare(`SELECT id, takenOn, weightKg, bodyFatPct, chestCm, waistCm, hipsCm, notes FROM measurements
    WHERE memberId = ? AND takenOn BETWEEN ? AND ? ORDER BY takenOn, id`).all(memberId, `${month}-01`, `${month}-31`);
  return { memberName, month, measurements };
}

function progressCardHtml({ memberName, month, measurements }) {
  const headers = ["Date", ...MEASUREMENT_FIELDS.map(([, label]) => label), "Notes"];
  const rows = measurements.map((row) => {
    const cells = [row.takenOn, ...MEASUREMENT_FIELDS.map(([key]) => row[key] ?? "—"), row.notes || ""];
    return `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Monthly progress card</title>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>body{font:12pt system-ui;margin:2em}table{border-collapse:collapse;width:100%}th,td{padding:.4em;border:1px solid #ddd;overflow-wrap:anywhere}</style>
    <h1>Monthly progress card</h1><p>${escapeHtml(memberName)} · ${escapeHtml(month)}</p>
    <table><thead><tr>${headers.map((label) => `<th>${escapeHtml(label)}</th>`).join("")}</tr></thead>
    <tbody>${rows.join("")}</tbody></table></html>`;
}

module.exports = { recordMeasurement, readMemberProgress, progressCardHtml };
