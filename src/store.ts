import { randomUUID } from 'node:crypto';
import type { Quote } from './pricing.js';
import type { CreateOrder } from './schemas.js';

export interface Order {
  id: string;
  seq: number;
  customerId: string;
  createdAt: string;
  status: 'pending' | 'paid' | 'cancelled';
  request: CreateOrder;
  quote: Quote;
}

const TRANSITIONS: Record<Order['status'], Order['status'][]> = {
  pending: ['paid', 'cancelled'],
  paid: [],
  cancelled: [],
};

export class OrderStore {
  private orders = new Map<string, Order>();
  private byIdempotencyKey = new Map<string, string>();
  private seq = 0;

  create(request: CreateOrder, quote: Quote, idempotencyKey?: string, now = new Date()): { order: Order; replay: boolean } {
    if (idempotencyKey) {
      const existing = this.byIdempotencyKey.get(idempotencyKey);
      if (existing) return { order: this.orders.get(existing)!, replay: true };
    }
    const order: Order = {
      id: randomUUID(),
      seq: ++this.seq,
      customerId: request.customerId,
      createdAt: now.toISOString(),
      status: 'pending',
      request,
      quote,
    };
    this.orders.set(order.id, order);
    if (idempotencyKey) this.byIdempotencyKey.set(idempotencyKey, order.id);
    return { order, replay: false };
  }

  get(id: string): Order | undefined {
    return this.orders.get(id);
  }

  transition(id: string, to: Order['status']): Order {
    const order = this.orders.get(id);
    if (!order) throw new Error('not found');
    if (!TRANSITIONS[order.status].includes(to)) throw new Error(`cannot go from ${order.status} to ${to}`);
    order.status = to;
    return order;
  }

  // Keyset pagination on the sequence number: stable under concurrent inserts.
  list(limit: number, cursor?: string, customerId?: string): { items: Order[]; next?: string } {
    const after = cursor ? decodeCursor(cursor) : 0;
    const items: Order[] = [];
    for (const o of this.orders.values()) {
      if (o.seq <= after) continue;
      if (customerId && o.customerId !== customerId) continue;
      items.push(o);
      if (items.length === limit + 1) break;
    }
    const hasMore = items.length > limit;
    const page = hasMore ? items.slice(0, limit) : items;
    return { items: page, next: hasMore ? encodeCursor(page[page.length - 1].seq) : undefined };
  }
}

export function encodeCursor(seq: number): string {
  return Buffer.from(`seq:${seq}`).toString('base64url');
}

export function decodeCursor(cursor: string): number {
  const raw = Buffer.from(cursor, 'base64url').toString();
  const m = /^seq:(\d+)$/.exec(raw);
  if (!m) throw new RangeError('invalid cursor');
  return Number(m[1]);
}
