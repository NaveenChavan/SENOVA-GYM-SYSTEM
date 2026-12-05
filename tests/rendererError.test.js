const { test } = require("node:test");
const assert = require("node:assert/strict");
const { windowErrorPayload, rejectionPayload } = require("../shared/rendererError.js");

test("window error payload keeps the message, location and stack", () => {
  const error = new Error("boom");
  error.stack = "Error: boom\n    at render (app.js:10:5)";
  const payload = windowErrorPayload({
    message: "boom",
    filename: "app.js",
    lineno: 10,
    colno: 5,
    error,
  });
  assert.equal(payload.message, "boom (app.js:10:5)");
  assert.match(payload.stack, /Error: boom/);
});

test("window error payload falls back to the error object when event.message is empty", () => {
  const payload = windowErrorPayload({ message: "", error: new Error("from error") });
  assert.equal(payload.message, "from error");
});

test("window error payload omits the location when the event has none", () => {
  const payload = windowErrorPayload({ message: "plain failure" });
  assert.equal(payload.message, "plain failure");
  assert.equal(payload.stack, "");
});

test("rejection payload handles Error, string, object and empty reasons", () => {
  const fromError = rejectionPayload(new Error("async failed"));
  assert.equal(fromError.message, "async failed");
  assert.match(fromError.stack, /Error: async failed/);

  assert.deepEqual(rejectionPayload("just text"), { message: "just text", stack: "" });
  assert.deepEqual(rejectionPayload({ message: "object failure" }), { message: "object failure", stack: "" });
  assert.equal(rejectionPayload(undefined).message, "Unknown renderer error");
  assert.equal(rejectionPayload(null).message, "Unknown renderer error");
});

test("rejection payload serialises a plain object without a message", () => {
  assert.equal(rejectionPayload({ code: 42 }).message, '{"code":42}');
});
