import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { add, allocate, format, money, multiply, roundHalfEven, subtract } from '../src/money.js';
import { params } from './helpers.js';

describe('money', () => {
  it('rejects non-integer amounts', () => {
    expect(() => money(1.5, 'USD')).toThrow(RangeError);
    expect(() => money(Number.MAX_SAFE_INTEGER + 2, 'USD')).toThrow(RangeError);
  });

  it('refuses to mix currencies', () => {
    expect(() => add(money(1, 'USD'), money(1, 'EUR'))).toThrow(TypeError);
    expect(() => subtract(money(1, 'GBP'), money(1, 'EUR'))).toThrow(TypeError);
  });

  it.each([
    [0.5, 0],
    [1.5, 2],
    [2.5, 2],
    [3.5, 4],
    [-0.5, 0],
    [-1.5, -2],
    [2.4999, 2],
    [2.5001, 3],
  ])('roundHalfEven(%s) = %s', (x, want) => {
    expect(roundHalfEven(x)).toBe(want);
  });

  it.each([
    [money(123456, 'USD'), '$1,234.56'],
    [money(5, 'EUR'), '€0.05'],
    [money(1000, 'JPY'), '¥1,000'],
    [money(-250, 'GBP'), '-£2.50'],
  ])('formats %o as %s', (m, want) => {
    expect(format(m)).toBe(want);
  });

  it('multiply by 1 is identity', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e9, max: 1e9 }), (n) => multiply(money(n, 'USD'), 1).amount === n),
      params,
    );
  });

  it('add is commutative and subtract undoes add', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e9, max: 1e9 }), fc.integer({ min: -1e9, max: 1e9 }), (a, b) => {
        const x = money(a, 'EUR');
        const y = money(b, 'EUR');
        return add(x, y).amount === add(y, x).amount && subtract(add(x, y), y).amount === a;
      }),
      params,
    );
  });

  it('allocate preserves the total and spreads by at most one unit per equal ratio', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1e8 }),
        fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 20 }),
        (amount, ratios) => {
          const parts = allocate(money(amount, 'USD'), ratios);
          const sum = parts.reduce((s, p) => s + p.amount, 0);
          if (sum !== amount) return false;
          return parts.every((p, i) => Math.abs(p.amount - (amount * ratios[i]) / ratios.reduce((s, r) => s + r, 0)) < 1 + 1e-6);
        },
      ),
      params,
    );
  });

  it('allocate gives nothing to a zero ratio', () => {
    const parts = allocate(money(101, 'USD'), [0, 1, 1]);
    expect(parts.map((p) => p.amount)).toEqual([0, 51, 50]);
  });

  it('allocate rejects bad ratios', () => {
    expect(() => allocate(money(1, 'USD'), [])).toThrow();
    expect(() => allocate(money(1, 'USD'), [0, 0])).toThrow();
    expect(() => allocate(money(1, 'USD'), [-1, 2])).toThrow();
  });
});
