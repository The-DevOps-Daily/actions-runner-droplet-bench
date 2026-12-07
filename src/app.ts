import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { quote } from './pricing.js';
import { createOrderSchema, listQuerySchema } from './schemas.js';
import { OrderStore } from './store.js';
import { format } from './money.js';

export function buildApp(store = new OrderStore()): FastifyInstance {
  const app = Fastify({ logger: false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'validation', issues: err.issues });
    if (err instanceof RangeError) return reply.code(400).send({ error: err.message });
    return reply.code(500).send({ error: 'internal' });
  });

  app.get('/health', async () => ({ ok: true }));

  app.post('/orders', async (req, reply) => {
    const body = createOrderSchema.parse(req.body);
    const q = quote(body.items, body.currency, body.region, body.discounts);
    const key = req.headers['idempotency-key'];
    const { order, replay } = store.create(body, q, typeof key === 'string' ? key : undefined);
    return reply.code(replay ? 200 : 201).send({ ...order, display: { total: format(q.total) } });
  });

  app.get<{ Params: { id: string } }>('/orders/:id', async (req, reply) => {
    const order = store.get(req.params.id);
    if (!order) return reply.code(404).send({ error: 'not found' });
    return order;
  });

  app.post<{ Params: { id: string }; Body: { status?: string } }>('/orders/:id/status', async (req, reply) => {
    const to = req.body?.status;
    if (to !== 'paid' && to !== 'cancelled') return reply.code(400).send({ error: 'status must be paid or cancelled' });
    if (!store.get(req.params.id)) return reply.code(404).send({ error: 'not found' });
    try {
      return store.transition(req.params.id, to);
    } catch (e) {
      return reply.code(409).send({ error: (e as Error).message });
    }
  });

  app.get('/orders', async (req) => {
    const q = listQuerySchema.parse(req.query);
    return store.list(q.limit, q.cursor, q.customerId);
  });

  return app;
}
