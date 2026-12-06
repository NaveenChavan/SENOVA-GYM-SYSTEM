export const LIVENESS_PROMPTS = {
  blink: "Blink twice slowly.",
  "turn-left": "Turn your head to your left, then face forward again.",
  "turn-right": "Turn your head to your right, then face forward again.",
};
const CHALLENGES = Object.keys(LIVENESS_PROMPTS);
const TIMEOUT_MS = 12_000;

export function chooseLivenessChallenge(random = Math.random) {
  return CHALLENGES[Math.floor(random() * CHALLENGES.length)];
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function eyeAspectRatio(points) {
  if (points.length !== 6) return NaN;
  const width = distance(points[0], points[3]);
  return width > 0 ? (distance(points[1], points[5]) + distance(points[2], points[4])) / (2 * width) : NaN;
}

export function faceLandmarkMetrics(landmarks) {
  const jaw = landmarks.getJawOutline();
  const nose = landmarks.getNose()[3];
  const left = jaw[0]?.x;
  const right = jaw[16]?.x;
  const width = right - left;
  return {
    leftEar: eyeAspectRatio(landmarks.getLeftEye()),
    rightEar: eyeAspectRatio(landmarks.getRightEye()),
    yaw: width > 0 && nose ? (nose.x - (left + right) / 2) / width : NaN,
  };
}

function validMetrics(metrics) {
  return metrics && [metrics.leftEar, metrics.rightEar, metrics.yaw].every(Number.isFinite);
}

export function startChallenge(kind, baseline, now) {
  const ready = CHALLENGES.includes(kind) && validMetrics(baseline)
    && Math.abs(baseline.yaw) <= 0.15 && baseline.leftEar >= 0.16 && baseline.rightEar >= 0.16;
  return { kind, baseline, startedAt: now, status: ready ? "pending" : "failed", blinks: 0, closed: false, turnFrames: 0 };
}

export function advanceChallenge(state, metrics, now) {
  if (state.status !== "pending") return state;
  if (!validMetrics(metrics) || now - state.startedAt >= TIMEOUT_MS || now < state.startedAt) {
    return { ...state, status: "failed" };
  }
  const yaw = metrics.yaw - state.baseline.yaw;
  if (state.kind === "blink") {
    const left = metrics.leftEar / state.baseline.leftEar;
    const right = metrics.rightEar / state.baseline.rightEar;
    if (Math.abs(yaw) > 0.13) return { ...state, closed: false };
    if (left <= 0.68 && right <= 0.68) return { ...state, closed: true };
    if (!state.closed || left < 0.84 || right < 0.84) return state;
    const blinks = state.blinks + 1;
    return { ...state, closed: false, blinks, status: blinks >= 2 ? "passed" : "pending" };
  }

  // An unmirrored camera observes the person's left turn as positive yaw.
  const direction = state.kind === "turn-left" ? 1 : -1;
  if (direction * yaw >= 0.14) return { ...state, turnFrames: state.turnFrames + 1 };
  if (state.turnFrames >= 2) return Math.abs(yaw) <= 0.07 ? { ...state, status: "passed" } : state;
  return { ...state, turnFrames: 0 };
}

export async function runLivenessCheck({
  capture, match, active, onChallenge = () => {}, random = Math.random,
  now = () => performance.now(), pause = () => new Promise((resolve) => setTimeout(resolve, 70)),
}) {
  const first = await capture(true);
  if (!active()) return { reason: "cancelled" };
  if (first.count !== 1) return { reason: first.count > 1 ? "multiple" : "no-face" };
  const initialMatch = match(first.descriptor);
  if (!initialMatch?.matched) return { reason: "no-match" };

  let proof = startChallenge(chooseLivenessChallenge(random), first.metrics, now());
  if (proof.status === "failed") return { reason: "face-forward" };
  onChallenge(LIVENESS_PROMPTS[proof.kind]);

  while (proof.status === "pending") {
    await pause();
    if (!active()) return { reason: "cancelled" };
    if (now() - proof.startedAt >= TIMEOUT_MS) return { reason: "challenge" };
    const frame = await capture(false);
    if (!active()) return { reason: "cancelled" };
    if (frame.count !== 1) return { reason: frame.count > 1 ? "multiple" : "challenge" };
    proof = advanceChallenge(proof, frame.metrics, now());
  }
  if (proof.status !== "passed") return { reason: "challenge" };

  const last = await capture(true);
  if (!active()) return { reason: "cancelled" };
  if (last.count !== 1) return { reason: last.count > 1 ? "multiple" : "challenge" };
  if (now() - proof.startedAt >= TIMEOUT_MS) return { reason: "challenge" };
  const finalMatch = match(last.descriptor);
  return finalMatch?.matched && finalMatch.label === initialMatch.label ? { match: finalMatch } : { reason: "no-match" };
}
