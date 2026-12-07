import { describe, expect, it } from 'vitest';
import { createOrderSchema, listQuerySchema } from '../src/schemas.js';

const valid = {
  customerId: '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b',
  currency: 'USD',
  region: 'US-CA',
  items: [{ sku: 'SKU-1', unitPrice: 1000, quantity: 2 }],
};

describe('schemas', () => {
  it('accepts a valid order and defaults discounts', () => {
    expect(createOrderSchema.parse(valid).discounts).toEqual([]);
  });

  it.each([
    ['bad uuid', { ...valid, customerId: 'nope' }],
    ['bad currency', { ...valid, currency: 'BTC' }],
    ['bad region', { ...valid, region: 'MARS' }],
    ['no items', { ...valid, items: [] }],
    ['lowercase sku', { ...valid, items: [{ sku: 'sku-1', unitPrice: 1, quantity: 1 }] }],
    ['zero quantity', { ...valid, items: [{ sku: 'SKU-1', unitPrice: 1, quantity: 0 }] }],
    ['float price', { ...valid, items: [{ sku: 'SKU-1', unitPrice: 1.5, quantity: 1 }] }],
    ['percent > 100', { ...valid, discounts: [{ kind: 'percent', percent: 101 }] }],
    ['unknown discount', { ...valid, discounts: [{ kind: 'bogo' }] }],
    ['too many discounts', { ...valid, discounts: Array(6).fill({ kind: 'percent', percent: 1 }) }],
  ])('rejects %s', (_name, body) => {
    expect(createOrderSchema.safeParse(body).success).toBe(false);
  });

  it('coerces and bounds the list limit', () => {
    expect(listQuerySchema.parse({ limit: '5' }).limit).toBe(5);
    expect(listQuerySchema.parse({}).limit).toBe(20);
    expect(listQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(listQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });
});
