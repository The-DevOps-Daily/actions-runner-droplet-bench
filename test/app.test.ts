import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

const app = buildApp();
afterAll(() => app.close());

const order = {
  customerId: '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b',
  currency: 'EUR',
  region: 'DE',
  items: [
    { sku: 'BOOK-1', unitPrice: 2500, quantity: 2 },
    { sku: 'MUG-7', unitPrice: 1200, quantity: 1 },
  ],
  discounts: [{ kind: 'percent', percent: 10 }],
};

describe('http api', () => {
  it('health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toEqual({ ok: true });
  });

  it('creates an order with a correct quote', async () => {
    const res = await app.inject({ method: 'POST', url: '/orders', payload: order });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.quote.subtotal.amount).toBe(6200);
    expect(body.quote.discount.amount).toBe(620);
    expect(body.quote.tax.amount).toBe(1060);
    expect(body.quote.total.amount).toBe(6640);
    expect(body.display.total).toBe('€66.40');
  });

  it('replays with an idempotency key', async () => {
    const headers = { 'idempotency-key': 'abc-123' };
    const a = await app.inject({ method: 'POST', url: '/orders', payload: order, headers });
    const b = await app.inject({ method: 'POST', url: '/orders', payload: order, headers });
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(200);
    expect(b.json().id).toBe(a.json().id);
  });

  it.each([
    [{ ...order, currency: 'BTC' }],
    [{ ...order, region: 'MARS' }],
    [{ ...order, items: [] }],
    [{}],
  ])('rejects invalid payload %#', async (payload) => {
    const res = await app.inject({ method: 'POST', url: '/orders', payload });
    expect(res.statusCode).toBe(400);
  });

  it('404s on a missing order', async () => {
    const res = await app.inject({ method: 'GET', url: '/orders/does-not-exist' });
    expect(res.statusCode).toBe(404);
  });

  it('moves an order to paid once', async () => {
    const created = (await app.inject({ method: 'POST', url: '/orders', payload: order })).json();
    const paid = await app.inject({ method: 'POST', url: `/orders/${created.id}/status`, payload: { status: 'paid' } });
    expect(paid.json().status).toBe('paid');
    const again = await app.inject({ method: 'POST', url: `/orders/${created.id}/status`, payload: { status: 'cancelled' } });
    expect(again.statusCode).toBe(409);
  });

  it('pages through orders', async () => {
    for (let i = 0; i < 25; i++) await app.inject({ method: 'POST', url: '/orders', payload: order });
    let url = '/orders?limit=7';
    let count = 0;
    for (;;) {
      const page = (await app.inject({ method: 'GET', url })).json();
      count += page.items.length;
      if (!page.next) break;
      url = `/orders?limit=7&cursor=${page.next}`;
    }
    expect(count).toBeGreaterThanOrEqual(25);
  });

  it('rejects a bad cursor', async () => {
    const res = await app.inject({ method: 'GET', url: '/orders?cursor=junk' });
    expect(res.statusCode).toBe(400);
  });
});
