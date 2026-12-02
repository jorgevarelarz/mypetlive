import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';

// Stripe simulado: cada test fija el evento que "llega" firmado.
jest.mock('../utils/stripe', () => {
  const stripeMock = {
    webhooks: { constructEvent: jest.fn() },
  };
  return {
    getStripeClient: jest.fn(() => stripeMock),
    isStripeConfigured: jest.fn(() => true),
    __resetStripeClientForTests: jest.fn(),
    __stripeMock: stripeMock,
  };
});

jest.mock('../utils/notification', () => ({
  sendEmail: jest.fn().mockResolvedValue(undefined),
}));
import { sendEmail } from '../utils/notification';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { __stripeMock } = require('../utils/stripe');

let app: any;
let mongo: MongoMemoryServer | undefined;
let Order: any;
let ProcessedEvent: any;

beforeAll(async () => {
  mongo = await startMongoMemoryServer();
  process.env.MONGO_URL = mongo.getUri();
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_UNVERIFIED = 'true';
  process.env.STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_test';
  const mod = await import('../app');
  app = mod.app || mod.default;
  Order = (await import('../models/order.model')).Order;
  ProcessedEvent = (await import('../models/processedEvent.model')).default;
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

let evtSeq = 0;
function sendEvent(type: string, object: any, fixedId?: string) {
  evtSeq += 1;
  const id = fixedId ?? `evt_mrefund_${evtSeq}`;
  const event = { id, type, data: { object } };
  __stripeMock.webhooks.constructEvent.mockImplementationOnce(() => event);
  const req = request(app)
    .post('/api/stripe/webhook')
    .set('Stripe-Signature', 't=1,v1=fake')
    .set('Content-Type', 'application/json')
    .send(Buffer.from(JSON.stringify({ any: 'payload' })));
  return Object.assign(req, { eventId: id });
}

const refund = (pi: string, refunded = true) => ({ id: `ch_${pi}`, object: 'charge', payment_intent: pi, refunded });
const dispute = (pi: string) => ({ id: `dp_${pi}`, object: 'dispute', payment_intent: pi });
const disputeClosed = (pi: string, status: string) => ({ id: `dp_${pi}`, object: 'dispute', payment_intent: pi, status });

const storeId = new mongoose.Types.ObjectId().toHexString();
const storeH = { 'x-user-id': storeId, 'x-user-role': 'store', 'x-user-verified': 'true' };

let piSeq = 0;
async function seedOrder(status = 'paid') {
  piSeq += 1;
  const paymentRef = `pi_mrefund_${piSeq}`;
  const order = await Order.create({
    reference: `MP-TEST-${piSeq}`,
    listedBy: 'partner',
    sellerId: storeId,
    buyer: { email: 'comprador@test.com', name: 'Comprador' },
    items: [{ productId: new mongoose.Types.ObjectId(), name: 'Pienso', priceEur: 20, qty: 1 }],
    shippingAddress: { line1: 'Calle Mayor 1', city: 'Madrid', postalCode: '28001', country: 'ES' },
    subtotalEur: 20,
    shippingEur: 0,
    totalEur: 20,
    status,
    paymentRef,
  });
  return { order, paymentRef };
}

beforeEach(async () => {
  (sendEmail as jest.Mock).mockClear();
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    await mongoose.connection.db.dropDatabase();
  }
  await Order.syncIndexes();
});

describe('Reembolsos y disputas de pedidos del marketplace', () => {
  it('un reembolso total de un pedido pagado lo deja en refunded', async () => {
    const { order, paymentRef } = await seedOrder();
    await sendEvent('charge.refunded', refund(paymentRef)).expect(200);
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('refunded');
  });

  it('una disputa de un pedido pagado lo deja en disputed', async () => {
    const { order, paymentRef } = await seedOrder();
    await sendEvent('charge.dispute.created', dispute(paymentRef)).expect(200);
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('disputed');
  });

  it('un reembolso repetido no tiene efecto doble', async () => {
    const { order, paymentRef } = await seedOrder();
    await sendEvent('charge.refunded', refund(paymentRef)).expect(200);
    const first = await Order.findById(order._id).lean();
    expect(first.status).toBe('refunded');
    await new Promise((r) => setTimeout(r, 10));
    await sendEvent('charge.refunded', refund(paymentRef)).expect(200);
    const second = await Order.findById(order._id).lean();
    expect(second.status).toBe('refunded');
    expect(new Date(second.updatedAt).getTime()).toBe(new Date(first.updatedAt).getTime());
  });

  it('markShipped rechaza un pedido reembolsado', async () => {
    const { order, paymentRef } = await seedOrder();
    await sendEvent('charge.refunded', refund(paymentRef)).expect(200);
    const res = await request(app)
      .post(`/api/marketplace/orders/${order._id}/ship`)
      .set(storeH)
      .send({ carrier: 'Correos', code: 'ES123' })
      .expect(409);
    expect(res.body.error).toBe('order_refunded');
    expect(res.body.status).toBe('refunded');
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('refunded');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('markShipped rechaza un pedido disputado', async () => {
    const { order, paymentRef } = await seedOrder();
    await sendEvent('charge.dispute.created', dispute(paymentRef)).expect(200);
    const res = await request(app)
      .post(`/api/marketplace/orders/${order._id}/ship`)
      .set(storeH)
      .send({ carrier: 'Correos', code: 'ES123' })
      .expect(409);
    expect(res.body.error).toBe('order_disputed');
    expect(res.body.status).toBe('disputed');
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('disputed');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('markShipped no envía si el webhook reembolsa el pedido justo después de leerlo', async () => {
    const { order, paymentRef } = await seedOrder();
    // La tienda lee el pedido en paid…
    const stale = Order.hydrate({ ...order.toObject(), status: 'paid' });
    // …pero en BD ya está reembolsado.
    await sendEvent('charge.refunded', refund(paymentRef)).expect(200);
    const spy = jest.spyOn(Order, 'findById').mockResolvedValueOnce(stale);
    let res;
    try {
      res = await request(app)
        .post(`/api/marketplace/orders/${order._id}/ship`)
        .set(storeH)
        .send({ carrier: 'Correos', code: 'ES123' })
        .expect(409);
    } finally {
      spy.mockRestore();
    }
    expect(res.body.error).toBe('not_payable_state');
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('refunded');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('una disputa no toca un pedido ya enviado', async () => {
    const { order, paymentRef } = await seedOrder('shipped');
    await sendEvent('charge.dispute.created', dispute(paymentRef)).expect(200);
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('shipped');
  });

  it('un reembolso después de una disputa lo deja en refunded', async () => {
    const { order, paymentRef } = await seedOrder();
    await sendEvent('charge.dispute.created', dispute(paymentRef)).expect(200);
    expect((await Order.findById(order._id).lean()).status).toBe('disputed');
    await sendEvent('charge.refunded', refund(paymentRef)).expect(200);
    expect((await Order.findById(order._id).lean()).status).toBe('refunded');
  });

  it('un reembolso parcial no cambia el pedido', async () => {
    const { order, paymentRef } = await seedOrder();
    await sendEvent('charge.refunded', refund(paymentRef, false)).expect(200);
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('paid');
  });

  it('un payment_intent ajeno no cambia nada', async () => {
    const { order } = await seedOrder();
    await sendEvent('charge.refunded', refund('pi_desconocido')).expect(200);
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('paid');
  });

  it('si falla el marcado del pedido, responde 500 y no guarda el evento', async () => {
    const { order, paymentRef } = await seedOrder();
    const spy = jest.spyOn(Order, 'findOneAndUpdate').mockRejectedValueOnce(new Error('mongo caído'));
    try {
      const req = sendEvent('charge.refunded', refund(paymentRef));
      const res = await req.expect(500);
      expect(res.body.error).toBe('webhook_processing_failed');
      expect(await ProcessedEvent.countDocuments({ eventId: req.eventId })).toBe(0);
    } finally {
      spy.mockRestore();
    }
    const fresh = await Order.findById(order._id).lean();
    expect(fresh.status).toBe('paid');
  });
});

describe('Cierre de disputas de pedidos del marketplace', () => {
  async function seedDisputed() {
    const seeded = await seedOrder();
    await sendEvent('charge.dispute.created', dispute(seeded.paymentRef)).expect(200);
    expect((await Order.findById(seeded.order._id).lean()).status).toBe('disputed');
    return seeded;
  }

  it('una disputa ganada devuelve el pedido a paid', async () => {
    const { order, paymentRef } = await seedDisputed();
    await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'won')).expect(200);
    expect((await Order.findById(order._id).lean()).status).toBe('paid');
  });

  it('tras ganar la disputa la tienda puede enviar el pedido', async () => {
    const { order, paymentRef } = await seedDisputed();
    await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'won')).expect(200);
    await request(app)
      .post(`/api/marketplace/orders/${order._id}/ship`)
      .set(storeH)
      .send({ carrier: 'Correos', code: 'ES123' })
      .expect(200);
    expect((await Order.findById(order._id).lean()).status).toBe('shipped');
  });

  it('una disputa perdida deja el pedido en refunded', async () => {
    const { order, paymentRef } = await seedDisputed();
    await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'lost')).expect(200);
    expect((await Order.findById(order._id).lean()).status).toBe('refunded');
  });

  it('el cierre de disputa repetido no tiene efecto doble', async () => {
    const cases: Array<[string, string]> = [['won', 'paid'], ['lost', 'refunded']];
    for (const [status, expected] of cases) {
      const { order, paymentRef } = await seedDisputed();
      await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, status)).expect(200);
      const first = await Order.findById(order._id).lean();
      expect(first.status).toBe(expected);
      await new Promise((r) => setTimeout(r, 10));
      await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, status)).expect(200);
      const second = await Order.findById(order._id).lean();
      expect(second.status).toBe(expected);
      expect(new Date(second.updatedAt).getTime()).toBe(new Date(first.updatedAt).getTime());
    }
  });

  it('el mismo evento de cierre repetido sale como duplicado', async () => {
    const { order, paymentRef } = await seedDisputed();
    const evtId = 'evt_mrefund_closed_dup';
    await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'won'), evtId).expect(200);
    const first = await Order.findById(order._id).lean();
    expect(first.status).toBe('paid');
    await new Promise((r) => setTimeout(r, 10));
    const res = await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'won'), evtId).expect(200);
    expect(res.body.duplicate).toBe(true);
    const second = await Order.findById(order._id).lean();
    expect(second.status).toBe('paid');
    expect(new Date(second.updatedAt).getTime()).toBe(new Date(first.updatedAt).getTime());
  });

  it('ganar la disputa no reabre un pedido reembolsado ni toca uno enviado', async () => {
    for (const status of ['refunded', 'shipped']) {
      const { order, paymentRef } = await seedOrder(status);
      await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'won')).expect(200);
      expect((await Order.findById(order._id).lean()).status).toBe(status);
    }
  });

  it('un cierre de disputa con otro estado no cambia el pedido', async () => {
    const { order, paymentRef } = await seedDisputed();
    await sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'warning_closed')).expect(200);
    expect((await Order.findById(order._id).lean()).status).toBe('disputed');
  });

  it('si falla el cierre de la disputa, responde 500 y no guarda el evento', async () => {
    const { order, paymentRef } = await seedDisputed();
    const spy = jest.spyOn(Order, 'findOneAndUpdate').mockRejectedValueOnce(new Error('mongo caído'));
    try {
      const req = sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'won'));
      const res = await req.expect(500);
      expect(res.body.error).toBe('webhook_processing_failed');
      expect(await ProcessedEvent.countDocuments({ eventId: req.eventId })).toBe(0);
    } finally {
      spy.mockRestore();
    }
    expect((await Order.findById(order._id).lean()).status).toBe('disputed');
  });

  it('el log de la vuelta a paid no lleva datos personales', async () => {
    const logger = (await import('../utils/logger')).default;
    const { order, paymentRef } = await seedDisputed();
    const spy = jest.spyOn(logger, 'info');
    try {
      const req = sendEvent('charge.dispute.closed', disputeClosed(paymentRef, 'won'));
      await req.expect(200);
      const call = spy.mock.calls.find((c: any[]) => c[1] === 'Pedido del marketplace revertido por Stripe');
      expect(call).toBeDefined();
      expect(call![0]).toEqual({ eventId: req.eventId, orderId: String(order._id), from: 'disputed', to: 'paid' });
      const all = JSON.stringify(spy.mock.calls);
      expect(all).not.toContain('comprador@test.com');
      expect(all).not.toContain('Comprador');
      expect(all).not.toContain('Calle Mayor');
    } finally {
      spy.mockRestore();
    }
  });
});
