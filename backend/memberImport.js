const fs = require("node:fs/promises");
const path = require("node:path");
const ExcelJS = require("exceljs");
const { indianMobileDigits } = require("../shared/phone.js");
const { isDateStr, addDays } = require("../shared/dates.js");
const { registerMember } = require("./ledger.js");
const { validateMemberInput } = require("./validation.js");

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_ROWS = 20_000;
const MAX_COLUMNS = 100;
const REQUIRED_COLUMNS = ["name", "phone", "plan", "joinDate"];
const OPTIONAL_COLUMNS = ["expiryDate", "age", "sex", "amountPaid", "amountPending", "paymentMode"];

async function readSpreadsheet(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (![".xlsx", ".csv"].includes(extension)) throw new Error("Choose an XLSX or CSV file.");
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error("Choose a spreadsheet within 25 MB.");
  const workbook = new ExcelJS.Workbook();
  const sheet = extension === ".csv"
    ? await workbook.csv.readFile(filePath, { map: (value) => value })
    : (await workbook.xlsx.readFile(filePath)).worksheets[0];
  if (!sheet || sheet.rowCount < 2) throw new Error("The first sheet must contain headers and at least one member row.");
  if (sheet.rowCount > MAX_ROWS + 1 || sheet.columnCount > MAX_COLUMNS) throw new Error("Use at most 20,000 member rows and 100 columns per file.");
  const headers = Array.from({ length: sheet.columnCount }, (_, index) => sheet.getRow(1).getCell(index + 1).text.trim());
  const rows = [];
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const cells = headers.map((_header, index) => row.getCell(index + 1).value);
    if (cells.some((cell) => cell !== null && cell !== "")) rows.push({ number, cells });
  });
  if (!rows.length) throw new Error("No member rows were found after the header.");
  return { headers, rows };
}

function existingPhones(db) {
  return new Set(db.prepare("SELECT phone FROM members UNION ALL SELECT phone FROM trainers").pluck().all()
    .map(indianMobileDigits).filter(Boolean));
}

function importedDate(value) {
  // ExcelJS represents a date cell as a UTC calendar day.
  const date = value instanceof Date && Number.isFinite(value.getTime())
    ? value.toISOString().slice(0, 10)
    : String(value ?? "").trim();
  return isDateStr(date) && addDays(date, 0) === date ? date : null;
}

function previewImport(db, rows, columns, plans) {
  if (REQUIRED_COLUMNS.some((field) => !Number.isInteger(columns?.[field]) || columns[field] < 0)) {
    throw new Error("Map the member name, mobile number, plan and joining date.");
  }
  const fields = [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS];
  const used = fields.filter((field) => Number.isInteger(columns[field]) && columns[field] >= 0).map((field) => columns[field]);
  if (new Set(used).size !== used.length) throw new Error("Map each field to a different column.");
  const phones = existingPhones(db);
  const seen = new Set();
  const byPlanName = new Map(plans.map((plan) => [plan.name.toLowerCase(), plan]));
  const valid = [];
  const errors = [];

  for (const { number, cells } of rows) {
    const data = Object.fromEntries(fields.map((field) => [field, cells[columns[field]] ?? ""]));
    const problems = [];
    if (Object.values(data).some((value) => typeof value === "object" && !(value instanceof Date))) {
      errors.push({ row: number, message: "Use plain cell values in mapped columns." });
      continue;
    }
    const phone = indianMobileDigits(data.phone);
    if (!phone) problems.push("Invalid phone number");
    else if (phones.has(phone)) problems.push("Phone number already exists");
    else if (seen.has(phone)) problems.push("Duplicate phone number in this file");

    const plan = byPlanName.get(String(data.plan).trim().toLowerCase());
    if (!plan) problems.push("Unknown plan");
    const joinDate = importedDate(data.joinDate);
    if (!joinDate) problems.push("Invalid joining date");
    const expiryDate = data.expiryDate === "" ? (joinDate && plan ? addDays(joinDate, plan.days) : null) : importedDate(data.expiryDate);
    if (data.expiryDate !== "" && (!expiryDate || (joinDate && expiryDate < joinDate))) problems.push("Invalid expiry date");

    if (!problems.length) {
      const checked = validateMemberInput({ ...data, phone, plan: plan.name, joinDate, expiryDate }, { isNew: true });
      if (checked.error) problems.push(checked.error);
      else {
        seen.add(phone);
        valid.push(checked.value);
      }
    }
    if (problems.length) errors.push({ row: number, message: problems.join(". ") });
  }
  return { valid, errors };
}

function commitImport(db, rows, { snapshot, today }) {
  if (!rows.length) throw new Error("There are no eligible rows to import.");
  snapshot();
  return db.transaction(() => {
    const phones = existingPhones(db);
    for (const member of rows) {
      if (phones.has(member.phone)) throw new Error("A phone number now already exists. Run the preview again.");
      registerMember(db, { ...member, photo: null, descriptorJson: null, remindersEnabled: 0 }, today, undefined, { imported: true });
      phones.add(member.phone);
    }
    return rows.length;
  }).immediate();
}

module.exports = { readSpreadsheet, previewImport, commitImport };
