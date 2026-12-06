const { test, mock, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { createOutboundQueue, MIN_GAP_MS, MAX_GAP_MS } = require("../shared/outboundQueue.js");

const flush = () => new Promise((resolve) => setImmediate(resolve)); // setImmediate is not mocked

afterEach(() => mock.timers.reset());

function setup({ count = 5, cap = 150, connected = true, random = () => 0, failIds = [] } = {}) {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const state = {
    queue: Array.from({ length: count }, (_, i) => ({ id: i + 1, body: `m${i + 1}` })),
    sent: [],
    failed: [],
    sentAt: [],
    connected,
    cap,
  };
  const store = {
    nextQueued: () => state.queue[0],
    sentToday: () => state.sent.length,
    markSent: (id) => { state.queue = state.queue.filter((q) => q.id !== id); state.sent.push(id); },
    markFailed: (id, message) => { state.queue = state.queue.filter((q) => q.id !== id); state.failed.push([id, message]); },
  };
  const queue = createOutboundQueue({
    store,
    send: async (item) => {
      state.sentAt.push(Date.now());
      if (failIds.includes(item.id)) throw new Error("boom");
    },
    isConnected: () => state.connected,
    getDailyCap: () => state.cap,
    random,
  });
  return { state, queue };
}

async function advance(ms, step = 1000) {
  for (let t = 0; t < ms; t += step) {
    mock.timers.tick(step);
    await flush();
  }
}

test("sends one message immediately, then never faster than the minimum gap", async () => {
  const { state, queue } = setup({ count: 4, random: () => 0 });
  queue.kick();
  await flush();
  assert.equal(state.sent.length, 1);

  await advance(MIN_GAP_MS - 1000);
  assert.equal(state.sent.length, 1, "still inside the gap");
  await advance(2000);
  assert.equal(state.sent.length, 2);

  await advance(5 * MIN_GAP_MS);
  assert.equal(state.sent.length, 4);
  for (let i = 1; i < state.sentAt.length; i++) {
    assert.ok(state.sentAt[i] - state.sentAt[i - 1] >= MIN_GAP_MS, `gap ${i} too short`);
  }
});

test("gap follows the random source between min and max", async () => {
  const { state, queue } = setup({ count: 3, random: () => 1 });
  queue.kick();
  await flush();
  await advance(MAX_GAP_MS - 1000);
  assert.equal(state.sent.length, 1);
  await advance(2000);
  assert.equal(state.sent.length, 2);
});

test("a message enqueued right after a send still waits out the gap", async () => {
  const { state, queue } = setup({ count: 1, random: () => 0 });
  queue.kick();
  await flush();
  assert.equal(state.sent.length, 1);
  await advance(3000);
  state.queue.push({ id: 99, body: "late" });
  queue.kick();
  await flush();
  assert.equal(state.sent.length, 1, "not sent 3s after the previous one");
  await advance(MIN_GAP_MS);
  assert.equal(state.sent.length, 2);
});

test("does nothing while disconnected and resumes on the next kick", async () => {
  const { state, queue } = setup({ count: 2, connected: false });
  queue.kick();
  await advance(60_000);
  assert.equal(state.sent.length, 0);
  state.connected = true;
  queue.kick();
  await flush();
  assert.equal(state.sent.length, 1);
});

test("stops sending if the connection drops during the gap", async () => {
  const { state, queue } = setup({ count: 3, random: () => 0 });
  queue.kick();
  await flush();
  state.connected = false;
  await advance(3 * MIN_GAP_MS);
  assert.equal(state.sent.length, 1);
});

test("daily cap: never sends beyond it, resumes when the count drops (new day)", async () => {
  const { state, queue } = setup({ count: 10, cap: 3, random: () => 0 });
  queue.kick();
  await advance(10 * MIN_GAP_MS);
  assert.equal(state.sent.length, 3);

  state.sent.length = 0; // simulate midnight: today's count resets
  await advance(6 * 60_000); // cap re-check timer fires
  assert.ok(state.sent.length >= 1);
});

test("a failed send is marked failed with the reason and the worker carries on", async () => {
  const { state, queue } = setup({ count: 3, failIds: [1], random: () => 0 });
  queue.kick();
  await flush();
  assert.deepEqual(state.failed, [[1, "boom"]]);
  await advance(3 * MIN_GAP_MS);
  assert.deepEqual(state.sent, [2, 3]);
});

test("kick while running does not start a second worker (one at a time)", async () => {
  const { state, queue } = setup({ count: 3, random: () => 0 });
  queue.kick();
  queue.kick();
  queue.kick();
  await flush();
  assert.equal(state.sent.length, 1);
});

test("pausing for restore cancels a pacing wait and blocks later kicks until resumed", async () => {
  const { state, queue } = setup({ count: 3 });
  queue.kick();
  await flush();
  await queue.pause();
  queue.kick();
  await advance(MAX_GAP_MS * 2);
  assert.equal(state.sent.length, 1);
  queue.resume();
  await flush();
  assert.equal(state.sent.length, 2);
});

test("pausing for restore waits for an in-flight send to finish its final database write", async () => {
  let finish;
  const pendingSend = new Promise((resolve) => { finish = resolve; });
  const changes = [];
  const queue = createOutboundQueue({
    store: { nextQueued: () => ({ id: 1 }), sentToday: () => 0, markSent: () => changes.push("recorded"), markFailed: assert.fail },
    send: () => pendingSend,
    isConnected: () => true,
    getDailyCap: () => 1,
  });
  queue.kick();
  await flush();
  const stop = queue.pause().then(() => changes.push("drained"));
  await flush();
  assert.deepEqual(changes, []);
  finish();
  await stop;
  assert.deepEqual(changes, ["recorded", "drained"]);
});
