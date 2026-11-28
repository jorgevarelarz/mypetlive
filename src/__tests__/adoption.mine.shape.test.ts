import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';
import { Animal } from '../models/animal.model';
import { Adoption } from '../models/adoption.model';

jest.mock('../utils/notification', () => ({ sendEmail: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../utils/push', () => ({ sendPushToUser: jest.fn().mockResolvedValue(undefined), pushConfigured: false }));

// La ficha del animal (frontend) enlaza a /adoptions/<item.id>: cada elemento
// de /api/adoptions/mine lleva `id` en string y no `_id`.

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

const newId = () => new mongoose.Types.ObjectId().toHexString();

describe('GET /api/adoptions/mine: forma de cada elemento', () => {
  it('devuelve id (string), status, createdAt, animal._id y answers, sin _id', async () => {
    const shelterId = newId();
    const adopterId = newId();
    const animal = await Animal.create({ shelter: shelterId, name: 'Luna', species: 'cat', age: '2 años', status: 'publicado', createdByRole: 'protectora' });
    const adoption = await Adoption.create({ animalId: String(animal._id), adopterId: String(adopterId), status: 'recibida' });

    const res = await request(app)
      .get('/api/adoptions/mine')
      .set({ 'x-user-id': adopterId, 'x-user-role': 'tenant', 'x-user-verified': 'true' })
      .expect(200);

    expect(res.body.items).toHaveLength(1);
    const item = res.body.items[0];
    expect(item.id).toBe(String(adoption._id));
    expect(typeof item.id).toBe('string');
    expect(item).not.toHaveProperty('_id');
    expect(item.status).toBe('recibida');
    expect(item.createdAt).toBeDefined();
    expect(String(item.animal._id)).toBe(String(animal._id));
    expect(Array.isArray(item.answers)).toBe(true);
  });
});
