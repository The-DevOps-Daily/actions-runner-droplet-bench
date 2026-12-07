import { add, allocate, money, multiply, subtract, type Currency, type Money } from './money.js';

export interface LineItem {
  sku: string;
  unitPrice: number; // minor units
  quantity: number;
}

export type Discount =
  | { kind: 'percent'; percent: number }
  | { kind: 'fixed'; amount: number }
  | { kind: 'buy-x-get-y'; sku: string; buy: number; free: number };

// VAT / sales tax in basis points per region; illustrative rates.
export const TAX_BPS: Record<string, number> = {
  'US-CA': 725,
  'US-NY': 400,
  'US-OR': 0,
  DE: 1900,
  FR: 2000,
  GB: 2000,
  JP: 1000,
};

export interface Quote {
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  lines: { sku: string; net: Money }[];
}

export function lineTotal(item: LineItem, currency: Currency): Money {
  if (!Number.isInteger(item.quantity) || item.quantity <= 0) throw new RangeError('quantity must be a positive integer');
  if (!Number.isInteger(item.unitPrice) || item.unitPrice < 0) throw new RangeError('unitPrice must be a non-negative integer');
  return money(item.unitPrice * item.quantity, currency);
}

export function discountAmount(items: LineItem[], d: Discount, currency: Currency): Money {
  const subtotal = items.reduce((s, i) => add(s, lineTotal(i, currency)), money(0, currency));
  switch (d.kind) {
    case 'percent': {
      if (d.percent < 0 || d.percent > 100) throw new RangeError('percent must be 0..100');
      return multiply(subtotal, d.percent / 100);
    }
    case 'fixed':
      return money(Math.min(d.amount, subtotal.amount), currency);
    case 'buy-x-get-y': {
      const item = items.find((i) => i.sku === d.sku);
      if (!item) return money(0, currency);
      const group = d.buy + d.free;
      const freeUnits = Math.floor(item.quantity / group) * d.free;
      return money(freeUnits * item.unitPrice, currency);
    }
  }
}

export function quote(items: LineItem[], currency: Currency, region: string, discounts: Discount[] = []): Quote {
  const bps = TAX_BPS[region];
  if (bps === undefined) throw new RangeError(`unknown tax region ${region}`);
  const lineTotals = items.map((i) => lineTotal(i, currency));
  const subtotal = lineTotals.reduce((s, l) => add(s, l), money(0, currency));
  let discount = money(0, currency);
  for (const d of discounts) discount = add(discount, discountAmount(items, d, currency));
  if (discount.amount > subtotal.amount) discount = subtotal;
  const net = subtract(subtotal, discount);
  // Spread the discount over the lines in proportion to their value, so per-line tax adds up.
  const discountShares =
    subtotal.amount === 0 ? lineTotals.map(() => money(0, currency)) : allocate(discount, lineTotals.map((l) => l.amount));
  const lines = items.map((i, idx) => ({ sku: i.sku, net: subtract(lineTotals[idx], discountShares[idx]) }));
  const tax = multiply(net, bps / 10_000);
  return { subtotal, discount, tax, total: add(net, tax), lines };
}
