import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';

// web-push simulado: no sale ninguna petición real y se puede ver a quién se envía.
jest.mock('web-push', () => ({
  __esModule: true,
  default: { setVapidDetails: jest.fn(), sendNotification: jest.fn().mockResolvedValue({ statusCode: 201 }) },
}));

let app: any;
let mongo: MongoMemoryServer | undefined;
let PushSubscription: any;
let sendPushToUser: any;
let isAllowedPushEndpoint: (e: string) => boolean;
let webpush: any;

const userA = new mongoose.Types.ObjectId().toHexString();
const userB = new mongoose.Types.ObjectId().toHexString();
const H = (id: string) => ({ 'x-user-id': id, 'x-user-role': 'tenant', 'x-user-verified': 'true' });
const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
const FCM = 'https://fcm.googleapis.com/fcm/send/abc';

const subscribe = (id: string, subscription: any) =>
  request(app).post('/api/push/subscribe').set(H(id)).send({ subscription });

beforeAll(async () => {
  process.env.VAPID_PUBLIC_KEY = 'test-public';
  process.env.VAPID_PRIVATE_KEY = 'test-private';
  mongo = await startMongoMemoryServer();
  process.env.MONGO_URL = mongo.getUri();
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_UNVERIFIED = 'true';
  const mod = await import('../app');
  app = mod.app || mod.default;
  PushSubscription = (await import('../models/pushSubscription.model')).PushSubscription;
  const push = await import('../utils/push');
  sendPushToUser = push.sendPushToUser;
  isAllowedPushEndpoint = push.isAllowedPushEndpoint;
  webpush = (await import('web-push')).default;
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  await PushSubscription.deleteMany({});
  webpush.sendNotification.mockClear();
});

describe('isAllowedPushEndpoint', () => {
  it.each([
    ['https://127.0.0.1/x', false],
    ['https://[::1]/x', false],
    ['http://fcm.googleapis.com/fcm/send/abc', false],
    ['https://fcm.googleapis.com.evil.com/x', false],
    ['https://evil.com/fcm.googleapis.com', false],
    ['https://fcm.googleapis.com:8443/x', false],
    ['https://user@fcm.googleapis.com/x', false],
    ['https://user:pw@fcm.googleapis.com/x', false],
    ['https://push.apple.com/x', false],
    ['https://evilpush.apple.com/x', false],
    ['no es una url', false],
    ['', false],
    [FCM, true],
    ['https://fcm.googleapis.com:443/fcm/send/abc', true],
    ['https://FCM.googleapis.com/fcm/send/abc', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/x', true],
    ['https://web.push.apple.com/x', true],
    ['https://wns2-db5p.notify.windows.com/w/?token=x', true],
  ])('%s → %s', (endpoint, expected) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(expected);
  });
});

describe('POST /api/push/subscribe', () => {
  it('un endpoint https://127.0.0.1 da 400 invalid_subscription y no se guarda', async () => {
    const res = await subscribe(userA, { endpoint: 'https://127.0.0.1/x', keys: KEYS }).expect(400);
    expect(res.body).toEqual({ error: 'invalid_subscription' });
    expect(await PushSubscription.countDocuments({})).toBe(0);
  });

  it('un endpoint http:// da 400 y no se guarda', async () => {
    const res = await subscribe(userA, { endpoint: 'http://fcm.googleapis.com/fcm/send/abc', keys: KEYS }).expect(400);
    expect(res.body).toEqual({ error: 'invalid_subscription' });
    expect(await PushSubscription.countDocuments({})).toBe(0);
  });

  it('rechaza hosts que solo se parecen a un proveedor, puertos distintos de 443 y credenciales en la URL', async () => {
    for (const endpoint of [
      'https://fcm.googleapis.com.evil.com/x',
      'https://evil.com/fcm.googleapis.com',
      'https://fcm.googleapis.com:8443/x',
      'https://user@fcm.googleapis.com/x',
      'no es una url',
      { $ne: null },
    ]) {
      const res = await subscribe(userA, { endpoint, keys: KEYS });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'invalid_subscription' });
    }
    expect(await PushSubscription.countDocuments({})).toBe(0);
  });

  it('rechaza claves vacías, que no son string o demasiado largas', async () => {
    for (const keys of [
      { p256dh: '', auth: KEYS.auth },
      { p256dh: KEYS.p256dh, auth: '' },
      { p256dh: 123, auth: KEYS.auth },
      { p256dh: KEYS.p256dh, auth: { $ne: null } },
      { p256dh: 'a'.repeat(257), auth: KEYS.auth },
      { p256dh: KEYS.p256dh, auth: 'a'.repeat(257) },
      undefined,
    ]) {
      const res = await subscribe(userA, { endpoint: FCM, keys });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'invalid_subscription' });
    }
    const noSub = await request(app).post('/api/push/subscribe').set(H(userA)).send({}).expect(400);
    expect(noSub.body).toEqual({ error: 'invalid_subscription' });
    expect(await PushSubscription.countDocuments({})).toBe(0);
  });

  it('guarda una suscripción de FCM con el userId del usuario', async () => {
    await subscribe(userA, { endpoint: FCM, expirationTime: null, keys: KEYS }).expect(201);
    const docs = await PushSubscription.find({}).lean();
    expect(docs).toHaveLength(1);
    expect(docs[0].endpoint).toBe(FCM);
    expect(docs[0].userId).toBe(userA);
    expect(docs[0].keys).toEqual(KEYS);
  });

  it('acepta Mozilla, Apple y Windows', async () => {
    const endpoints = [
      'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://web.push.apple.com/x',
      'https://wns2-db5p.notify.windows.com/w/?token=x',
    ];
    for (const endpoint of endpoints) {
      await subscribe(userA, { endpoint, expirationTime: null, keys: KEYS }).expect(201);
    }
    const docs = await PushSubscription.find({ userId: userA }).lean();
    expect(docs.map((d: any) => d.endpoint).sort()).toEqual([...endpoints].sort());
  });
});

describe('DELETE /api/push/subscribe', () => {
  it('el usuario B no puede borrar la suscripción de A', async () => {
    await PushSubscription.create({ userId: userA, endpoint: FCM, keys: KEYS });
    const res = await request(app).delete('/api/push/subscribe').set(H(userB)).send({ endpoint: FCM }).expect(200);
    expect(res.body).toEqual({ ok: true });
    expect(await PushSubscription.countDocuments({ endpoint: FCM, userId: userA })).toBe(1);
  });

  it('el propio usuario borra su suscripción', async () => {
    await PushSubscription.create({ userId: userA, endpoint: FCM, keys: KEYS });
    await request(app).delete('/api/push/subscribe').set(H(userA)).send({ endpoint: FCM }).expect(200);
    expect(await PushSubscription.countDocuments({})).toBe(0);
  });

  it('DELETE con endpoint que no es string da 400 missing_endpoint', async () => {
    await PushSubscription.create({ userId: userA, endpoint: FCM, keys: KEYS });
    for (const body of [{}, { endpoint: { $ne: null } }, { endpoint: '' }, { endpoint: 123 }]) {
      const res = await request(app).delete('/api/push/subscribe').set(H(userA)).send(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'missing_endpoint' });
    }
    expect(await PushSubscription.countDocuments({})).toBe(1);
  });
});

describe('sendPushToUser', () => {
  it('sendPushToUser no envía a endpoints guardados fuera de la lista y los borra', async () => {
    const bad = await PushSubscription.create({ userId: userA, endpoint: 'https://127.0.0.1/x', keys: KEYS });
    await PushSubscription.create({ userId: userA, endpoint: FCM, keys: KEYS });
    await sendPushToUser(userA, { title: 'Hola' });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(webpush.sendNotification.mock.calls[0][0].endpoint).toBe(FCM);
    expect(await PushSubscription.findById(bad._id)).toBeNull();
    expect(await PushSubscription.countDocuments({ endpoint: FCM })).toBe(1);
  });
});
