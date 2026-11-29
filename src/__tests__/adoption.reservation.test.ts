import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';
import { User } from '../models/user.model';
import { Verification } from '../models/verification.model';
import { Animal } from '../models/animal.model';
import { AnimalEvent } from '../models/animalEvent.model';

// Rechazar o cancelar una candidatura solo devuelve el animal al escaparate si
// ninguna otra sigue avanzada (cita_propuesta o preaprobada).

let app: any;
let mongo: MongoMemoryServer | undefined;

beforeAll(async () => {
  mongo = await startMongoMemoryServer();
  process.env.MONGO_URL = mongo.getUri();
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_UNVERIFIED = 'true';
  const mod = await import('../app');
  app = mod.app || mod.default;
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

const shelterId = new mongoose.Types.ObjectId().toHexString();
const adopterAId = new mongoose.Types.ObjectId().toHexString();
const adopterBId = new mongoose.Types.ObjectId().toHexString();

const protectoraH = { 'x-user-id': shelterId, 'x-user-role': 'landlord', 'x-user-verified': 'true' };
const adopterAH = { 'x-user-id': adopterAId, 'x-user-role': 'tenant', 'x-user-verified': 'true' };
const adopterBH = { 'x-user-id': adopterBId, 'x-user-role': 'tenant', 'x-user-verified': 'true' };

beforeEach(async () => {
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    await mongoose.connection.db.dropDatabase();
  }
  await User.create([
    { _id: shelterId, name: 'Protectora Sur', email: 'shelter@test.com', passwordHash: 'x', role: 'landlord' },
    { _id: adopterAId, name: 'Ana', email: 'ana@test.com', passwordHash: 'x', role: 'tenant' },
    { _id: adopterBId, name: 'Bruno', email: 'bruno@test.com', passwordHash: 'x', role: 'tenant' },
  ]);
  await Verification.create({ userId: shelterId, status: 'verified', verificationLevel: 'animal_protection_entity' });
});

async function publishedAnimal() {
  const create = await request(app)
    .post('/api/animals')
    .set(protectoraH)
    .send({ shelter: shelterId, name: 'Nala', species: 'perro', sex: 'female', age: '3 años', size: 'medium' })
    .expect(201);
  const animalId = create.body._id;
  await request(app).patch(`/api/animals/${animalId}/status`).set(protectoraH).send({ status: 'publicado' }).expect(200);
  return animalId;
}

const setStatus = (id: string, status: string, headers: Record<string, string> = protectoraH) =>
  request(app).patch(`/api/adoptions/${id}/status`).set(headers).send({ status });

const cancel = (id: string, headers: Record<string, string>) =>
  request(app).post(`/api/adoptions/${id}/cancel`).set(headers).send({});

const animalStatus = async (animalId: string) => (await Animal.findById(animalId).lean())?.status;

/** Animal con A y B solicitando; A queda preaprobada (animal reservado). */
async function withPreapprovedA() {
  const animalId = await publishedAnimal();
  const a = (await request(app).post('/api/adoptions').set(adopterAH).send({ animalId }).expect(201)).body.id;
  const b = (await request(app).post('/api/adoptions').set(adopterBH).send({ animalId }).expect(201)).body.id;
  await setStatus(a, 'en_revision').expect(200);
  await setStatus(a, 'preaprobada').expect(200);
  expect(await animalStatus(animalId)).toBe('reservado');
  return { animalId, a, b };
}

describe('Reserva del animal al rechazar o cancelar otra candidatura', () => {
  it('rechazar a B con A preaprobada deja el animal reservado', async () => {
    const { animalId, b } = await withPreapprovedA();
    await setStatus(b, 'rechazada').expect(200);
    expect(await animalStatus(animalId)).toBe('reservado');
  });

  it('cancelar B con A preaprobada deja el animal reservado', async () => {
    const { animalId, b } = await withPreapprovedA();
    await cancel(b, adopterBH).expect(200);
    expect(await animalStatus(animalId)).toBe('reservado');
  });

  it('rechazar a A cuando es la única avanzada libera el animal', async () => {
    const { animalId, a, b } = await withPreapprovedA();
    await setStatus(b, 'en_revision').expect(200);
    await setStatus(a, 'rechazada').expect(200);
    expect(await animalStatus(animalId)).toBe('publicado');
    expect(await AnimalEvent.countDocuments({ animalId, type: 'returned' })).toBe(1);
  });

  it('cancelar A cuando es la única avanzada libera el animal', async () => {
    const { animalId, a, b } = await withPreapprovedA();
    await setStatus(b, 'en_revision').expect(200);
    await cancel(a, adopterAH).expect(200);
    expect(await animalStatus(animalId)).toBe('publicado');
    expect(await AnimalEvent.countDocuments({ animalId, type: 'returned' })).toBe(1);
  });

  it('con dos avanzadas, rechazar una mantiene la reserva y rechazar la segunda la libera', async () => {
    const { animalId, a, b } = await withPreapprovedA();
    await setStatus(b, 'en_revision').expect(200);
    await setStatus(b, 'cita_propuesta').expect(200);

    await setStatus(a, 'rechazada').expect(200);
    expect(await animalStatus(animalId)).toBe('reservado');

    await setStatus(b, 'rechazada').expect(200);
    expect(await animalStatus(animalId)).toBe('publicado');
  });

  it('con el animal publicado, rechazar o cancelar no cambia su estado', async () => {
    const animalId = await publishedAnimal();
    const a = (await request(app).post('/api/adoptions').set(adopterAH).send({ animalId }).expect(201)).body.id;
    const b = (await request(app).post('/api/adoptions').set(adopterBH).send({ animalId }).expect(201)).body.id;
    await setStatus(a, 'rechazada').expect(200);
    await cancel(b, adopterBH).expect(200);
    expect(await animalStatus(animalId)).toBe('publicado');
    expect(await AnimalEvent.countDocuments({ animalId, type: 'returned' })).toBe(0);
  });
});
