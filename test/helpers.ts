import fc from 'fast-check';

// Property tests run this many cases each. Fixed so every CI run does the same work.
export const RUNS = 120_000;
export const SEED = 20261210;

export const params = { numRuns: RUNS, seed: SEED };

export const currencyArb = fc.constantFrom('USD' as const, 'EUR' as const, 'GBP' as const, 'JPY' as const);
export const regionArb = fc.constantFrom('US-CA', 'US-NY', 'US-OR', 'DE', 'FR', 'GB', 'JP');
export const skuArb = fc.stringMatching(/^[A-Z0-9-]{3,12}$/);
export const itemArb = fc.record({
  sku: skuArb,
  unitPrice: fc.integer({ min: 0, max: 500_000 }),
  quantity: fc.integer({ min: 1, max: 50 }),
});
