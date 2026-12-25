// Input: one 30-window run, click-to-paint durations in milliseconds.
const budgets = { preview: 500, watchlist: 1000, all: 3000 };
export function meetsBudget(timings, mode = 'all') {
  return (
    timings.length === 30 &&
    timings.every((v) => Number.isFinite(v) && v >= 0) &&
    [...timings].sort((a, b) => a - b)[28] <= budgets[mode]
  );
}
