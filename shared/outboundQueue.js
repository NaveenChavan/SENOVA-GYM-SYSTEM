/**
 * Single-worker outbound message queue with pacing. No Electron, no database:
 * everything it touches is injected, so it can be tested with fake timers.
 *
 * Guarantees:
 *  - one message at a time;
 *  - consecutive sends are at least minGapMs (and at most maxGapMs) apart,
 *    including sends that happen after the worker went idle;
 *  - nothing is sent while disconnected (the worker just stops; call kick()
 *    again when the connection is back);
 *  - nothing is sent once today's cap is reached (re-checked every capRecheckMs).
 *
 * store:  { nextQueued(), sentToday(), markSent(id), markFailed(id, message) }
 * send:   async (item) => void, returns false to defer, throws on failure
 */
export const MIN_GAP_MS = 20_000;
export const MAX_GAP_MS = 45_000;
const CAP_RECHECK_MS = 5 * 60_000;

export function createOutboundQueue({
  store,
  send,
  isConnected,
  getDailyCap,
  minGapMs = MIN_GAP_MS,
  maxGapMs = MAX_GAP_MS,
  random = Math.random,
  now = () => Date.now(),
  onChange = () => {},
}) {
  let worker = null;
  let paused = false;
  let wakePace = null;
  let kickedWhileRunning = false;
  let nextAllowedAt = 0;
  let capTimer = null;

  const pickGap = () => minGapMs + Math.floor(random() * (maxGapMs - minGapMs + 1));
  const sleep = (ms) => new Promise((resolve) => {
    function finish() {
      clearTimeout(timer);
      wakePace = null;
      resolve();
    }
    const timer = setTimeout(finish, ms);
    wakePace = finish;
  });

  function scheduleCapRecheck() {
    if (capTimer) return;
    capTimer = setTimeout(() => {
      capTimer = null;
      kick();
    }, CAP_RECHECK_MS);
    capTimer.unref?.();
  }

  async function sendOne(item) {
    try {
      if (await send(item) === false) return false;
      store.markSent(item.id);
    } catch (err) {
      store.markFailed(item.id, err?.message || String(err));
    }
    onChange();
    return true;
  }

  async function loop() {
    while (!paused && isConnected()) {
      if (store.sentToday() >= getDailyCap()) return scheduleCapRecheck();
      if (!store.nextQueued()) return;

      const wait = nextAllowedAt - now();
      if (wait > 0) {
        await sleep(wait);
        continue; // re-check connection, cap and queue after sleeping
      }

      const item = store.nextQueued();
      if (!item) return;
      if (!await sendOne(item)) return;
      nextAllowedAt = now() + pickGap();
    }
  }

  function kick() {
    if (paused) return;
    if (worker) {
      kickedWhileRunning = true; // new work or a reconnect arrived as the loop was ending
      return;
    }
    worker = Promise.resolve().then(loop)
      .catch((err) => console.error("[queue] worker error:", err?.message || err))
      .finally(() => {
        worker = null;
        if (kickedWhileRunning) {
          kickedWhileRunning = false;
          kick();
        }
      });
  }

  async function pause() {
    paused = true;
    kickedWhileRunning = false;
    clearTimeout(capTimer);
    capTimer = null;
    wakePace?.();
    await worker;
  }

  function resume() {
    paused = false;
    kick();
  }

  return { kick, pause, resume };
}
