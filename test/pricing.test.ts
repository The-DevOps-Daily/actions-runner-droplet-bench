import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { discountAmount, lineTotal, quote, TAX_BPS } from '../src/pricing.js';
import { currencyArb, itemArb, params, regionArb } from './helpers.js';

describe('pricing', () => {
  it('line total is price times quantity', () => {
    expect(lineTotal({ sku: 'ABC', unitPrice: 1999, quantity: 3 }, 'USD').amount).toBe(5997);
  });

  it.each([0, -1, 1.5])('rejects quantity %s', (quantity) => {
    expect(() => lineTotal({ sku: 'ABC', unitPrice: 100, quantity }, 'USD')).toThrow(RangeError);
  });

  it.each(Object.entries(TAX_BPS))('applies %s tax at %s bps', (region, bps) => {
    const q = quote([{ sku: 'ABC', unitPrice: 10_000, quantity: 1 }], 'USD', region);
    expect(q.tax.amount).toBe(bps);
    expect(q.total.amount).toBe(10_000 + bps);
  });

  it('rejects unknown regions', () => {
    expect(() => quote([{ sku: 'ABC', unitPrice: 1, quantity: 1 }], 'USD', 'XX')).toThrow(/unknown tax region/);
  });

  it.each([
    [{ kind: 'percent' as const, percent: 10 }, 1000],
    [{ kind: 'fixed' as const, amount: 2500 }, 2500],
    [{ kind: 'fixed' as const, amount: 99_999 }, 10_000],
    [{ kind: 'buy-x-get-y' as const, sku: 'ABC', buy: 2, free: 1 }, 3000],
    [{ kind: 'buy-x-get-y' as const, sku: 'NOPE', buy: 2, free: 1 }, 0],
  ])('discount %o is %s', (d, want) => {
    const items = [{ sku: 'ABC', unitPrice: 1000, quantity: 10 }];
    expect(discountAmount(items, d, 'USD').amount).toBe(want);
  });

  it('total = subtotal - discount + tax, and lines add up to the net', () => {
    fc.assert(
      fc.property(
        fc.array(itemArb, { minLength: 1, maxLength: 12 }),
        currencyArb,
        regionArb,
        fc.integer({ min: 0, max: 100 }),
        (items, currency, region, percent) => {
          const q = quote(items, currency, region, [{ kind: 'percent', percent }]);
          const net = q.subtotal.amount - q.discount.amount;
          const linesNet = q.lines.reduce((s, l) => s + l.net.amount, 0);
          return q.total.amount === net + q.tax.amount && linesNet === net && q.discount.amount <= q.subtotal.amount;
        },
      ),
      params,
    );
  });

  it('stacked discounts never exceed the subtotal', () => {
    fc.assert(
      fc.property(
        fc.array(itemArb, { minLength: 1, maxLength: 8 }),
        fc.array(fc.integer({ min: 0, max: 2_000_000 }), { minLength: 1, maxLength: 5 }),
        (items, amounts) => {
          const q = quote(
            items,
            'USD',
            'DE',
            amounts.map((amount) => ({ kind: 'fixed' as const, amount })),
          );
          return q.discount.amount <= q.subtotal.amount && q.total.amount >= 0;
        },
      ),
      params,
    );
  });

  it('tax is monotonic in the subtotal', () => {
    fc.assert(
      fc.property(itemArb, regionArb, fc.integer({ min: 1, max: 10 }), (item, region, extra) => {
        const a = quote([item], 'EUR', region);
        const b = quote([{ ...item, quantity: item.quantity + extra }], 'EUR', region);
        return b.tax.amount >= a.tax.amount;
      }),
      params,
    );
  });
});
