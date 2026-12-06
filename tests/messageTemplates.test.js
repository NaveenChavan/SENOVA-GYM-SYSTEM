const { test } = require("node:test");
const assert = require("node:assert/strict");

test("every supported template has English, Hindi, and Kannada versions", () => {
  const { MESSAGE_TEMPLATE_KEYS, MESSAGE_LANGUAGES, renderMessageTemplate } = require("../shared/messageTemplates.js");
  const fixture = { name: "Asha", gymName: "Fixture Gym", expiryDate: "2026-12-08", plan: "Monthly",
    amountPaid: 1000, amountPending: 200, issuedOn: "07/12/2026", date: "2026-12-07",
    checkIns: 10, net: 200.50, expiring: 3, dues: 500.75, backup: "never" };
  const scripts = { hi: /[\u0900-\u097f]/, kn: /[\u0c80-\u0cff]/ };
  for (const template of MESSAGE_TEMPLATE_KEYS) {
    for (const language of MESSAGE_LANGUAGES) {
      const body = renderMessageTemplate(template, language, fixture);
      assert.ok(body.length > 20, `${template}/${language}`);
      if (scripts[language]) assert.match(body, scripts[language], `${template}/${language}`);
      assert.doesNotMatch(body, /undefined|\{\w+\}/);
    }
  }
  assert.match(renderMessageTemplate("bill", "hi", fixture), /1000/);
  assert.match(renderMessageTemplate("bill", "kn", fixture), /Asha/);
  assert.match(renderMessageTemplate("owner_summary", "kn", fixture), /200\.50/);
  assert.doesNotMatch(renderMessageTemplate("owner_summary", "hi", fixture), /Asha/);
  assert.equal(renderMessageTemplate("welcome", "invalid", fixture), renderMessageTemplate("welcome", "en", fixture));
  assert.throws(() => renderMessageTemplate("unknown", "en", fixture), /unknown message template/i);
});
