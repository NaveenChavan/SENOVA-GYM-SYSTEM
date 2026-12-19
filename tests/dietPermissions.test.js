const test = require("node:test");
const assert = require("node:assert/strict");
const { createWriteGuard } = require("../backend/guard");
const { GUARDED_CHANNELS } = require("../backend/writeChannels");
const { readReceipt, receiptHtml } = require("../backend/receipts");
const { makeTempDb } = require("./helpers");
const { runMigrations } = require("../backend/migrations");
const { registerMember } = require("../backend/ledger");

for (const readOnly of [false, true]) {
  test("Staff diet permissions in read-only=" + readOnly, () => {
    const guard = createWriteGuard({ getRole: () => "staff", isReadOnly: () => readOnly });
    for (const channel of ["diet-export-pdf", "export-member-data"]) {
      assert.ok(GUARDED_CHANNELS[channel], channel);
      assert.ok(guard(GUARDED_CHANNELS[channel]), channel);
    }
    assert.deepEqual(Object.keys(GUARDED_CHANNELS).filter(k => GUARDED_CHANNELS[k] === "receipt.export"), ["save-payment-receipt"]);
    assert.equal(guard("receipt.export"), null);
    assert.equal(GUARDED_CHANNELS["diet-export-pdf"], "diet.export");
    assert.equal(Boolean(guard("diet.withdraw")),readOnly);
    assert.equal(Boolean(guard("diet.finalize")),readOnly);
    const enabled=createWriteGuard({getRole:()=>"staff",isReadOnly:()=>readOnly,canStaffDietExport:()=>true});
    assert.equal(Boolean(enabled("diet.export")),readOnly);
    assert.ok(enabled("member.export"));
  });
}
test("payment receipt selects only accounting fields even when the member has diet data", t => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const {id,receipt} = registerMember(db, {name:"Fixture",phone:"9000000001",age:30,sex:"",plan:"Monthly",paymentMode:"Cash",amountPaid:100,amountPending:0,joinDate:"2026-12-17",expiryDate:"2027-01-17",descriptorJson:null}, "2026-12-17", undefined,{details:true});
  db.prepare("INSERT INTO diet_consent_receipts VALUES (?,1,'private-diet-marker','granted','now','owner')").run(id);
  const row = readReceipt(db,receipt);
  assert.deepEqual(Object.keys(row).sort(), ["amount","issuedOn","memberName","mode","no","paidOn","plan"].sort());
  assert.doesNotMatch(receiptHtml(row,"Gym"), /private-diet-marker/);
});
