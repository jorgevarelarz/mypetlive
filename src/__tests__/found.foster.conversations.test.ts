import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { startMongoMemoryReplicaSet } from './utils/mongoMemoryServer';

jest.mock('../utils/notification', () => ({ sendEmail: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../utils/push', () => ({ sendPushToUser: jest.fn().mockResolvedValue(undefined), pushConfigured: false }));

// Cada solicitud de acogida tiene su propia conversación: si la protectora A
// rechaza y se pide a B, B no hereda el chat con A ni A sigue recibiendo los
// mensajes de la nueva solicitud.

let app: any;
let mongo: MongoMemoryReplSet | undefined;
let User: any;
let FoundAnimal: any;
let Verification: any;
let Conversation: any;
let Message: any;

beforeAll(async () => {
  mongo = await startMongoMemoryReplicaSet();
  process.env.MONGO_URL = mongo.getUri();
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_UNVERIFIED = 'true';
  const mod = await import('../app');
  app = mod.app || mod.default;
  User = (await import('../models/user.model')).User;
  FoundAnimal = (await import('../models/foundAnimal.model')).FoundAnimal;
  Verification = (await import('../models/verification.model')).Verification;
  Conversation = (await import('../models/conversation.model')).default;
  Message = (await import('../models/message.model')).default;
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

const id = () => new mongoose.Types.ObjectId().toHexString();
const finder = id(), shelterA = id(), shelterB = id();
const H = (uid: string, role = 'tenant') => ({ 'x-user-id': uid, 'x-user-role': role, 'x-user-verified': 'true' });
const SA = () => H(shelterA, 'landlord');
const SB = () => H(shelterB, 'landlord');
const found = (extra: any = {}) => ({
  species: 'cat', name: 'Ronroneo', approxAge: '3 meses', foundAt: new Date().toISOString(),
  foundPlace: 'Playa de Santa Cristina', city: 'Oleiros', images: ['/uploads/r.webp'], ...extra,
});

beforeEach(async () => {
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) await mongoose.connection.db.dropDatabase();
  await User.create([
    { _id: finder, name: 'Carmen Ruiz', email: 'carmen@test.com', passwordHash: 'x', role: 'tenant', rehome: { enabled: true } },
    { _id: shelterA, name: 'Marta', email: 'a@test.com', passwordHash: 'x', role: 'landlord', profile: { orgName: 'Protectora A' } },
    { _id: shelterB, name: 'Xoán', email: 'b@test.com', passwordHash: 'x', role: 'landlord', profile: { orgName: 'Protectora B' } },
  ]);
  await Verification.create([
    { userId: shelterA, status: 'verified', verificationLevel: 'animal_protection_entity' },
    { userId: shelterB, status: 'verified', verificationLevel: 'animal_protection_entity' },
  ]);
});

async function publish() {
  const res = await request(app).post('/api/found').set(H(finder)).send(found()).expect(201);
  return String(res.body._id);
}
async function stepsDoneAndWaited(fid: string) {
  await request(app).patch(`/api/found/${fid}/steps`).set(H(finder)).send({ chip: { result: 'none', vetName: 'Clínica Lúa' } }).expect(200);
  await request(app).patch(`/api/found/${fid}/steps`).set(H(finder)).send({ council: { who: 'Policía Local de Oleiros' } }).expect(200);
  await FoundAnimal.updateOne({ _id: fid }, { publishedAt: new Date(Date.now() - 8 * 86_400_000) });
}

/** A rechaza y se pide a B con un mensaje. Devuelve las dos conversaciones. */
async function rejectedByAThenB() {
  const fid = await publish();
  await stepsDoneAndWaited(fid);
  await request(app).post(`/api/found/${fid}/foster`).set(H(finder)).send({ shelterId: shelterA, message: 'Hola A' }).expect(200);
  const reqA = (await FoundAnimal.findById(fid).lean()).foster.requestId;
  await request(app).post(`/api/found/${fid}/foster/reject`).set(SA()).expect(200);
  await request(app).post(`/api/found/${fid}/foster`).set(H(finder)).send({ shelterId: shelterB, message: 'Hola B, está sano.' }).expect(200);
  const reqB = (await FoundAnimal.findById(fid).lean()).foster.requestId;
  const convA = await Conversation.findOne({ kind: 'foster', participants: shelterA }).lean();
  const convB = await Conversation.findOne({ kind: 'foster', participants: shelterB }).lean();
  return { fid, reqA, reqB, convA, convB };
}

const countMsgs = (convId: any) => Message.countDocuments({ conversationId: String(convId) });

describe('Conversaciones de acogida por solicitud', () => {
  it('al pedir a B tras el rechazo de A, cada protectora tiene su conversación', async () => {
    const { fid, reqA, reqB, convA, convB } = await rejectedByAThenB();
    expect(reqA).toBeTruthy();
    expect(reqB).toBeTruthy();
    expect(reqB).not.toBe(reqA);

    // Criterio 1: la de A con [finder, A] y refId = su requestId.
    expect(convA).toBeTruthy();
    expect(convA.participants).toEqual([finder, shelterA]);
    expect(convA.refId).toBe(reqA);

    // Criterio 2: otra conversación con [finder, B], con el aviso y el mensaje.
    expect(convB).toBeTruthy();
    expect(String(convB._id)).not.toBe(String(convA._id));
    expect(convB.participants).toEqual([finder, shelterB]);
    expect(convB.refId).toBe(reqB);
    expect(convB.meta).toMatchObject({ foundId: fid, finderId: finder, shelterId: shelterB, requestId: reqB });

    // Criterio 3: B ve una sola conversación de acogida y lee y escribe en ella.
    const inboxB = (await request(app).get('/api/chat/conversations').set(SB()).expect(200)).body;
    const fosterB = inboxB.filter((c: any) => c.kind === 'foster');
    expect(fosterB).toHaveLength(1);
    expect(fosterB[0]._id).toBe(String(convB._id));
    expect(fosterB[0].context).toMatchObject({ role: 'shelter', status: 'acogida_pedida' });
    const msgsB = (await request(app).get(`/api/chat/${convB._id}/messages`).set(SB()).expect(200)).body;
    expect(msgsB.map((m: any) => m.systemCode)).toContain('foster.requested');
    expect(msgsB.map((m: any) => m.body)).toContain('Hola B, está sano.');

    // Criterio 4: nada del historial con A, y sin acceso a la de A.
    expect(msgsB.map((m: any) => m.body)).not.toContain('Hola A');
    expect(msgsB.map((m: any) => m.systemCode)).not.toContain('foster.rejected');
    expect(msgsB.every((m: any) => m.conversationId === String(convB._id))).toBe(true);
    expect([403, 404]).toContain((await request(app).get(`/api/chat/${convA._id}/messages`).set(SB())).status);

    // Criterio 5: lo que pasa en la de B no llega a la de A.
    const before = await countMsgs(convA._id);
    await request(app).post(`/api/chat/${convB._id}/messages`).set(SB()).send({ body: 'Lo acogemos' }).expect(201);
    await request(app).post(`/api/chat/${convB._id}/messages`).set(H(finder)).send({ body: 'Gracias' }).expect(201);
    await request(app).post(`/api/found/${fid}/foster/accept`).set(SB()).expect(200);
    expect(await countMsgs(convA._id)).toBe(before);
    expect(await countMsgs(convB._id)).toBe(5); // requested, mensaje, dos mensajes, accepted
    expect([403, 404]).toContain((await request(app).get(`/api/chat/${convB._id}/messages`).set(SA())).status);
    expect([403, 404]).toContain(
      (await request(app).post(`/api/chat/${convB._id}/messages`).set(SA()).send({ body: 'Hola' })).status,
    );
  });

  it('la bandeja muestra las dos conversaciones a quien lo encontró y la de A como cerrada', async () => {
    const { fid, convA, convB } = await rejectedByAThenB();
    await request(app).post(`/api/found/${fid}/foster/accept`).set(SB()).expect(200);

    // Criterio 6: A ve la suya cerrada, sin el estado de la nueva solicitud.
    const inboxA = (await request(app).get('/api/chat/conversations').set(SA()).expect(200)).body;
    expect(inboxA).toHaveLength(1);
    expect(inboxA[0]._id).toBe(String(convA._id));
    expect(inboxA[0].context).toMatchObject({ type: 'foster', role: 'shelter', status: 'rechazada', fosterAccepted: false, fosterSigned: false });

    // B sí ve la suya aceptada.
    const inboxB = (await request(app).get('/api/chat/conversations').set(SB()).expect(200)).body;
    expect(inboxB[0].context).toMatchObject({ status: 'acogida_pedida', fosterAccepted: true });

    // Criterio 7: quien lo encontró ve las dos, cada una con su protectora.
    const inboxF = (await request(app).get('/api/chat/conversations').set(H(finder)).expect(200)).body;
    const byId = new Map(inboxF.map((c: any) => [c._id, c]));
    expect(inboxF.filter((c: any) => c.kind === 'foster')).toHaveLength(2);
    const a: any = byId.get(String(convA._id));
    const b: any = byId.get(String(convB._id));
    expect(a.other.id).toBe(shelterA);
    expect(b.other.id).toBe(shelterB);
    expect(a.context).toMatchObject({ foundId: fid, role: 'finder', status: 'rechazada', fosterAccepted: false });
    expect(b.context).toMatchObject({ foundId: fid, role: 'finder', status: 'acogida_pedida', fosterAccepted: true });
    expect(a.animal.name).toBe('Ronroneo');
    expect(b.animal.name).toBe('Ronroneo');
  });

  it('ensure con el id del animal lleva a la conversación de la solicitud vigente', async () => {
    const { fid, convB } = await rejectedByAThenB();
    const r = await request(app).post('/api/chat/conversations/ensure').set(SB()).send({ kind: 'foster', refId: fid }).expect(200);
    expect(r.body._id).toBe(String(convB._id));
    expect(r.body.context).toMatchObject({ role: 'shelter', status: 'acogida_pedida' });
    await request(app).post('/api/chat/conversations/ensure').set(SA()).send({ kind: 'foster', refId: fid }).expect(403);
    // Quien lo encontró también llega a la vigente.
    const f = await request(app).post('/api/chat/conversations/ensure').set(H(finder)).send({ kind: 'foster', refId: fid }).expect(200);
    expect(f.body._id).toBe(String(convB._id));
    expect(await Conversation.countDocuments({ kind: 'foster' })).toBe(2);
  });

  it('una acogida anterior sin requestId sigue usando el id del animal', async () => {
    const make = async () => {
      const f = await FoundAnimal.create({
        finderId: finder, name: 'Antiguo', species: 'dog', foundAt: new Date(), foundPlace: 'Santa Cruz',
        status: 'acogida_pedida', chip: { result: 'none', at: new Date() }, council: { who: 'Concello', at: new Date() },
        foster: { shelterId: shelterA, intent: 'find_home', requestedAt: new Date(), signatures: [] },
      });
      const fid = String(f._id);
      expect((await FoundAnimal.findById(fid).lean()).foster.requestId).toBeUndefined();
      const conv = await Conversation.create({
        kind: 'foster', refId: fid, participants: [finder, shelterA],
        meta: { foundId: fid, finderId: finder, shelterId: shelterA }, unread: {},
      });
      return { fid, conv };
    };

    const rej = await make();
    await request(app).post(`/api/found/${rej.fid}/foster/reject`).set(SA()).expect(200);
    const rejMsgs = await Message.find({ conversationId: String(rej.conv._id) }).lean();
    expect(rejMsgs.map((m: any) => m.systemCode)).toEqual(['foster.rejected']);

    const acc = await make();
    await request(app).post(`/api/found/${acc.fid}/foster/accept`).set(SA()).expect(200);
    const accMsgs = await Message.find({ conversationId: String(acc.conv._id) }).lean();
    expect(accMsgs.map((m: any) => m.systemCode)).toEqual(['foster.accepted']);

    // Sin conversaciones nuevas, y la antigua sigue siendo la vigente.
    expect(await Conversation.countDocuments({ kind: 'foster' })).toBe(2);
    const inboxA = (await request(app).get('/api/chat/conversations').set(SA()).expect(200)).body;
    const accSum = inboxA.find((c: any) => c._id === String(acc.conv._id));
    expect(accSum.context).toMatchObject({ status: 'acogida_pedida', fosterAccepted: true });
  });
});
