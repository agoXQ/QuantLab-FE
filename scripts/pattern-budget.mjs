// Input: one 30-window run, click-to-paint durations in milliseconds.
export function meetsBudget(timings) {
  return (
    timings.length === 30 &&
    timings.every((v) => Number.isFinite(v) && v >= 0) &&
    [...timings].sort((a, b) => a - b)[28] <= 5000
  );
}
