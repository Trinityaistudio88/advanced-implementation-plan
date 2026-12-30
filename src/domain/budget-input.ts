/** Parse input without turning malformed numeric strings into JSON null (unlimited). */
export function parseBudgetInput(text: string, money = false): number | null | undefined {
  const value = text.trim();
  if (!value) return null;
  if (!(money ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/).test(value)) return undefined;
  const amount = money ? Math.round(Number(value) * 100) : Number(value);
  return Number.isSafeInteger(amount) && amount >= 0 && amount <= 1_000_000_000
    ? amount
    : undefined;
}
export function liftsLimit(previous: number | null | undefined, next: number | null): boolean {
  return previous !== null && previous !== undefined && (next === null || next > previous);
}
