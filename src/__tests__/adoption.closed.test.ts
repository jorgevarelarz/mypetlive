import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';
import { Verification } from '../models/verification.model';
import { Questionnaire } from '../models/questionnaire.model';
import { Animal } from '../models/animal.model';
import { Adoption } from '../models/adoption.model';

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

beforeEach(async () => {
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    await mongoose.connection.db.dropDatabase();
  }
});

const shelterId = new mongoose.Types.ObjectId().toHexString();
const adopterId = new mongoose.Types.ObjectId().toHexString();
const adopterHeaders = { 'x-user-id': adopterId, 'x-user-role': 'tenant', 'x-user-verified': 'true' };

async function setup(status: string) {
  await Verification.create({ userId: shelterId, status: 'verified', verificationLevel: 'animal_protection_entity' });
  const animal = await Animal.create({
    shelter: shelterId,
    ownerId: shelterId,
    name: 'Luna',
    species: 'cat',
    sex: 'female',
    age: '2 años',
    size: 'small',
    status: 'publicado',
    createdByRole: 'protectora',
  } as any);
  const adoption = await Adoption.create({
    animalId: String(animal._id),
    adopterId: String(adopterId),
    status,
    answers: [{ question: '¿Tienes jardín?', answer: 'No' }],
    history: [{ action: 'created' }, { action: 'status', payload: { to: status } }],
  });
  return { animalId: String(animal._id), adoption };
}

describe('Solicitar de nuevo sobre una solicitud cerrada', () => {
  it('crear sobre una solicitud rechazada da 409 adoption_closed y no la modifica', async () => {
    const { animalId, adoption } = await setup('rechazada');

    const res = await request(app)
      .post('/api/adoptions')
      .set(adopterHeaders)
      .send({ animalId, message: 'Otra vez' })
      .expect(409);
    expect(res.body).toEqual({ error: 'adoption_closed', id: String(adoption._id), status: 'rechazada' });

    const after = await Adoption.findById(adoption._id).lean();
    expect(after?.status).toBe('rechazada');
    expect(after?.answers).toEqual([{ question: '¿Tienes jardín?', answer: 'No' }]);
    expect(after?.history).toHaveLength(2);
    expect(await Adoption.countDocuments({ animalId, adopterId })).toBe(1);
  });

  it('crear sobre una solicitud cancelada da 409 adoption_closed', async () => {
    const { animalId, adoption } = await setup('cancelada');

    const res = await request(app)
      .post('/api/adoptions')
      .set(adopterHeaders)
      .send({ animalId })
      .expect(409);
    expect(res.body).toEqual({ error: 'adoption_closed', id: String(adoption._id), status: 'cancelada' });
    expect(await Adoption.countDocuments({ animalId, adopterId })).toBe(1);
  });

  it('crear sobre una solicitud abierta (recibida) sigue dando 200 con su id', async () => {
    const { animalId, adoption } = await setup('recibida');

    const res = await request(app)
      .post('/api/adoptions')
      .set(adopterHeaders)
      .send({ animalId })
      .expect(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.id).toBe(String(adoption._id));
    expect(res.body.status).toBe('recibida');
    expect(await Adoption.countDocuments()).toBe(1);
  });

  it('con cuestionario y respuestas completas, sobre una rechazada da 409 y no guarda las respuestas nuevas', async () => {
    const { animalId, adoption } = await setup('rechazada');
    await Questionnaire.create({ protectoraId: shelterId, questions: ['¿Tienes jardín?'] } as any);

    await request(app)
      .post('/api/adoptions')
      .set(adopterHeaders)
      .send({ animalId, answers: [{ question: '¿Tienes jardín?', answer: 'Sí, grande' }] })
      .expect(409);

    const after = await Adoption.findById(adoption._id).lean();
    expect(after?.answers).toEqual([{ question: '¿Tienes jardín?', answer: 'No' }]);
    expect(after?.history).toHaveLength(2);
  });

  it('con cuestionario y sin respuestas, sobre una rechazada da 409 adoption_closed (no answers_required)', async () => {
    const { animalId, adoption } = await setup('rechazada');
    await Questionnaire.create({ protectoraId: shelterId, questions: ['¿Tienes jardín?'] } as any);

    const res = await request(app)
      .post('/api/adoptions')
      .set(adopterHeaders)
      .send({ animalId })
      .expect(409);
    expect(res.body).toEqual({ error: 'adoption_closed', id: String(adoption._id), status: 'rechazada' });
  });
});
