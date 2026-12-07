import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { decodeCursor, encodeCursor, OrderStore } from '../src/store.js';
import { quote } from '../src/pricing.js';
import type { CreateOrder } from '../src/schemas.js';
import { params } from './helpers.js';

function req(customerId = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b'): CreateOrder {
  return { customerId, currency: 'USD', region: 'US-OR', items: [{ sku: 'SKU-1', unitPrice: 100, quantity: 1 }], discounts: [] };
}

describe('store', () => {
  it('replays on the same idempotency key', () => {
    const s = new OrderStore();
    const r = req();
    const q = quote(r.items, r.currency, r.region);
    const a = s.create(r, q, 'k1');
    const b = s.create(r, q, 'k1');
    expect(b.replay).toBe(true);
    expect(b.order.id).toBe(a.order.id);
    expect(s.create(r, q, 'k2').order.id).not.toBe(a.order.id);
  });

  it('enforces status transitions', () => {
    const s = new OrderStore();
    const r = req();
    const { order } = s.create(r, quote(r.items, r.currency, r.region));
    expect(s.transition(order.id, 'paid').status).toBe('paid');
    expect(() => s.transition(order.id, 'cancelled')).toThrow(/cannot go/);
    expect(() => s.transition('missing', 'paid')).toThrow(/not found/);
  });

  it('cursor round-trips and rejects junk', () => {
    expect(decodeCursor(encodeCursor(42))).toBe(42);
    expect(() => decodeCursor('junk')).toThrow(RangeError);
  });

  it('paging visits every order exactly once, in order, for any page size', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 120 }), fc.integer({ min: 1, max: 25 }), (n, limit) => {
        const s = new OrderStore();
        const r = req();
        const q = quote(r.items, r.currency, r.region);
        for (let i = 0; i < n; i++) s.create(r, q);
        const seen: number[] = [];
        let cursor: string | undefined;
        do {
          const page = s.list(limit, cursor);
          seen.push(...page.items.map((o) => o.seq));
          cursor = page.next;
        } while (cursor);
        return seen.length === n && seen.every((v, i) => v === i + 1);
      }),
      { ...params, numRuns: params.numRuns / 4 },
    );
  });

  it('filters by customer', () => {
    const s = new OrderStore();
    const a = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';
    const b = '6fa459ea-ee8a-3ca4-894e-db77e160355e';
    for (let i = 0; i < 10; i++) {
      const r = req(i % 2 ? a : b);
      s.create(r, quote(r.items, r.currency, r.region));
    }
    expect(s.list(100, undefined, a).items).toHaveLength(5);
  });
});
