const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateGymLogo } = require("../backend/gymLogo.js");

test("branding settings accept a small canonical PNG or an explicit removal", () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Yv1W1sAAAAASUVORK5CYII=";
  assert.equal(validateGymLogo(png), png);
  assert.equal(validateGymLogo(""), "");
  for (const input of ["data:image/svg+xml;base64,PHN2Zy8+", "https://example.com/logo.png", png.replace("iVBO", "abcd"), png + "A".repeat(1_400_000)]) {
    assert.throws(() => validateGymLogo(input), /logo/i);
  }
});
