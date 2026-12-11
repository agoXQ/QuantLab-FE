export const maWindows = [5, 10, 20] as const;

export function maExpression(window: number) {
  return `CLOSE > MA(CLOSE, ${window})`;
}
