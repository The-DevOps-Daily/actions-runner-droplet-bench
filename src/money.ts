// Money is kept in integer minor units (cents) so totals never drift.
export type Currency = 'USD' | 'EUR' | 'GBP' | 'JPY';

const MINOR_DIGITS: Record<Currency, number> = { USD: 2, EUR: 2, GBP: 2, JPY: 0 };

export interface Money {
  amount: number; // integer minor units
  currency: Currency;
}

export function money(amount: number, currency: Currency): Money {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`amount must be a safe integer, got ${amount}`);
  return { amount, currency };
}

export function add(a: Money, b: Money): Money {
  assertSame(a, b);
  return money(a.amount + b.amount, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSame(a, b);
  return money(a.amount - b.amount, a.currency);
}

export function multiply(a: Money, factor: number): Money {
  return money(roundHalfEven(a.amount * factor), a.currency);
}

// Banker's rounding: ties go to the even neighbour, so repeated rounding has no bias.
export function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (Math.abs(diff - 0.5) < 1e-9) return floor % 2 === 0 ? floor : floor + 1;
  return Math.round(x);
}

// Split an amount into n parts that differ by at most one minor unit and sum to the original.
export function allocate(a: Money, ratios: number[]): Money[] {
  if (ratios.length === 0) throw new RangeError('ratios must not be empty');
  if (ratios.some((r) => r < 0 || !Number.isFinite(r))) throw new RangeError('ratios must be finite and >= 0');
  const total = ratios.reduce((s, r) => s + r, 0);
  if (total === 0) throw new RangeError('ratios must not all be zero');
  const parts = ratios.map((r) => Math.floor((a.amount * r) / total));
  let remainder = a.amount - parts.reduce((s, p) => s + p, 0);
  for (let i = 0; remainder > 0; i = (i + 1) % parts.length) {
    if (ratios[i] > 0) {
      parts[i] += 1;
      remainder -= 1;
    }
  }
  return parts.map((p) => money(p, a.currency));
}

export function format(a: Money, locale = 'en-US'): string {
  const digits = MINOR_DIGITS[a.currency];
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: a.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(a.amount / 10 ** digits);
}

function assertSame(a: Money, b: Money): void {
  if (a.currency !== b.currency) throw new TypeError(`currency mismatch: ${a.currency} vs ${b.currency}`);
}
