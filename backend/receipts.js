const { escapeHtml } = require("../shared/html.js");

function readReceipt(db, no) {
  return db.prepare(`SELECT r.no, r.issuedOn, p.paidOn, p.memberName, p.plan, p.amount, p.mode
    FROM receipts r JOIN payments p ON p.id = r.paymentId
    WHERE r.no = ?`).get(no);
}

function receiptHtml(receipt, gymName) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Payment receipt</title>
    <style>body{font:16px system-ui;margin:3em}h1{margin:0}dt{margin-top:1em;font-weight:bold}
    dd{margin:0}.amount{font-size:1.4em}</style>
    <h1>Receipt #${escapeHtml(receipt.no)}</h1>
    <p>${escapeHtml(gymName)}</p>
    <dl>
      <dt>Issued</dt><dd>${escapeHtml(receipt.issuedOn)}</dd>
      <dt>Payment date</dt><dd>${escapeHtml(receipt.paidOn)}</dd>
      <dt>Member</dt><dd>${escapeHtml(receipt.memberName)}</dd>
      <dt>Plan</dt><dd>${escapeHtml(receipt.plan || "—")}</dd>
      <dt>Method</dt><dd>${escapeHtml(receipt.mode || "—")}</dd>
      <dt>Amount received</dt><dd class="amount">₹${Number(receipt.amount).toFixed(2)}</dd>
    </dl></html>`;
}

module.exports = { readReceipt, receiptHtml };
