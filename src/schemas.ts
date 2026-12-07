import { z } from 'zod';
import { TAX_BPS } from './pricing.js';

export const lineItemSchema = z.object({
  sku: z.string().regex(/^[A-Z0-9-]{3,32}$/, 'sku must be 3-32 chars of A-Z, 0-9 or -'),
  unitPrice: z.number().int().nonnegative().max(10_000_000),
  quantity: z.number().int().positive().max(1_000),
});

export const discountSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percent'), percent: z.number().min(0).max(100) }),
  z.object({ kind: z.literal('fixed'), amount: z.number().int().nonnegative() }),
  z.object({
    kind: z.literal('buy-x-get-y'),
    sku: z.string(),
    buy: z.number().int().positive(),
    free: z.number().int().positive(),
  }),
]);

export const createOrderSchema = z.object({
  customerId: z.string().uuid(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'JPY']),
  region: z.string().refine((r) => r in TAX_BPS, 'unknown tax region'),
  items: z.array(lineItemSchema).min(1).max(100),
  discounts: z.array(discountSchema).max(5).default([]),
});

export type CreateOrder = z.infer<typeof createOrderSchema>;

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
  customerId: z.string().uuid().optional(),
});
