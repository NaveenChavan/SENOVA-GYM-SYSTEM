const { test } = require("node:test");
const assert = require("node:assert/strict");

test("landmark metrics measure eye closure and signed head movement", () => {
  const { eyeAspectRatio, faceLandmarkMetrics } = require("../shared/liveness.js");
  const eye = [[0, 0], [1, -1], [3, -1], [4, 0], [3, 1], [1, 1]].map(([x, y]) => ({ x, y }));
  assert.equal(eyeAspectRatio(eye), 0.5);
  assert.equal(eyeAspectRatio(eye.map(({ x }) => ({ x, y: 0 }))), 0);
  const landmarks = {
    getLeftEye: () => eye,
    getRightEye: () => eye,
    getJawOutline: () => Array.from({ length: 17 }, (_, x) => ({ x, y: 1 })),
    getNose: () => [{}, {}, {}, { x: 12, y: 2 }],
  };
  assert.deepEqual(faceLandmarkMetrics(landmarks), { leftEar: 0.5, rightEar: 0.5, yaw: 0.25 });
});

test("blink proof requires two complete blinks from both eyes", () => {
  const { startChallenge, advanceChallenge } = require("../shared/liveness.js");
  const open = { leftEar: 0.3, rightEar: 0.3, yaw: 0 };
  const shut = { ...open, leftEar: 0.1, rightEar: 0.1 };
  let state = startChallenge("blink", open, 0);
  state = advanceChallenge(state, { ...open, leftEar: 0.1 }, 100);
  assert.equal(state.blinks, 0);
  for (const [metrics, now] of [[shut, 200], [shut, 300], [open, 400], [shut, 500]]) {
    state = advanceChallenge(state, metrics, now);
    assert.equal(state.status, "pending");
  }
  assert.equal(advanceChallenge(state, open, 600).status, "passed");
});

test("head-turn proof requires a held turn in the requested direction and return to center", () => {
  const { startChallenge, advanceChallenge } = require("../shared/liveness.js");
  const center = { leftEar: 0.3, rightEar: 0.3, yaw: 0.02 };
  let state = startChallenge("turn-left", center, 0);
  state = advanceChallenge(state, { ...center, yaw: -0.3 }, 100);
  state = advanceChallenge(state, { ...center, yaw: 0.3 }, 200);
  state = advanceChallenge(state, center, 250);
  assert.equal(state.status, "pending");
  state = advanceChallenge(state, { ...center, yaw: 0.27 }, 300);
  state = advanceChallenge(state, { ...center, yaw: 0.28 }, 450);
  assert.equal(state.status, "pending");
  assert.equal(advanceChallenge(state, center, 600).status, "passed");
});

test("a still face, dropped face, and expired challenge cannot pass", () => {
  const { startChallenge, advanceChallenge } = require("../shared/liveness.js");
  const open = { leftEar: 0.3, rightEar: 0.3, yaw: 0 };
  const state = startChallenge("blink", open, 0);
  assert.equal(advanceChallenge(state, open, 1000).status, "pending");
  assert.equal(advanceChallenge(state, open, 12000).status, "failed");
  assert.equal(advanceChallenge(state, null, 200).status, "failed");
});

test("a good challenge cannot authorize a different person or an interrupted scan", async () => {
  const { runLivenessCheck } = require("../shared/liveness.js");
  const open = { leftEar: 0.3, rightEar: 0.3, yaw: 0 };
  const shut = { ...open, leftEar: 0.1, rightEar: 0.1 };
  const frames = [open, shut, open, shut, open, open].map((metrics, index) => ({
    count: 1, metrics, descriptor: index === 5 ? "different" : "initial",
  }));
  let time = 0;
  const result = await runLivenessCheck({
    capture: async () => frames.shift(), match: (label) => ({ matched: true, label }),
    now: () => (time += 100), pause: async () => {}, active: () => true, random: () => 0,
  });
  assert.equal(result.reason, "no-match");

  let active = true;
  const stopped = await runLivenessCheck({
    capture: async () => { active = false; return { count: 1, metrics: open, descriptor: "initial" }; },
    match: () => assert.fail("matched an interrupted scan"), active: () => active,
  });
  assert.equal(stopped.reason, "cancelled");
});

test("a late final frame or an extra person cannot reuse an otherwise completed challenge", async () => {
  const { runLivenessCheck } = require("../shared/liveness.js");
  const open = { leftEar: 0.3, rightEar: 0.3, yaw: 0 };
  const shut = { ...open, leftEar: 0.1, rightEar: 0.1 };
  for (const finalReason of ["multiple", "challenge"]) {
    const measurements = [open, shut, open, shut, open, open];
    let time = 0;
    let matchCalls = 0;
    const result = await runLivenessCheck({
      async capture() {
        const metrics = measurements.shift();
        if (measurements.length === 0 && finalReason === "challenge") time = 12_500;
        return { count: measurements.length === 0 && finalReason === "multiple" ? 2 : 1, metrics, descriptor: "fixture" };
      },
      match(label) { matchCalls += 1; return { matched: true, label }; },
      now: () => (time += 100), pause: async () => {}, active: () => true, random: () => 0,
    });
    assert.deepEqual(result, { reason: finalReason });
    assert.equal(matchCalls, 1);
  }
});
