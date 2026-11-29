import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';
import { Animal } from '../models/animal.model';
import { AnimalFavorite } from '../models/animalFavorite.model';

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
const userId = new mongoose.Types.ObjectId().toHexString();
const shelterHeaders = { 'x-user-id': shelterId, 'x-user-role': 'landlord', 'x-user-verified': 'true' };
const userHeaders = { 'x-user-id': userId, 'x-user-role': 'tenant', 'x-user-verified': 'true' };

async function createPublishedAnimal(overrides: Record<string, any> = {}) {
  const created = await request(app)
    .post('/api/animals')
    .set(shelterHeaders)
    .send({
      shelter: shelterId,
      name: 'Nina',
      species: 'perro',
      sex: 'female',
      age: '1 año',
      ageGroup: 'young',
      city: 'Madrid',
      size: 'medium',
      goodWithChildren: true,
      goodWithDogs: true,
      goodWithCats: false,
      ...overrides,
    })
    .expect(201);
  await request(app)
    .patch(`/api/animals/${created.body._id}/status`)
    .set(shelterHeaders)
    .send({ status: 'publicado' })
    .expect(200);
  return created.body;
}

async function createAnimal(overrides: Record<string, any> = {}) {
  const doc = await Animal.create({
    shelter: shelterId,
    name: 'Draft',
    species: 'dog',
    age: '2 años',
    createdByRole: 'protectora',
    status: 'borrador',
    ...overrides,
  });
  return String(doc._id);
}

const listFavorites = () => request(app).get('/api/animals/favorites').set(userHeaders).expect(200);

describe('Favoritos: visibilidad', () => {
  it('no se puede añadir un borrador como favorito', async () => {
    const draftId = await createAnimal();
    const res = await request(app).post(`/api/animals/${draftId}/favorite`).set(userHeaders).expect(404);
    expect(res.body).toEqual({ error: 'not_found' });
    expect(await AnimalFavorite.countDocuments()).toBe(0);
  });

  it('import no añade borradores', async () => {
    const nina = await createPublishedAnimal();
    const draftId = await createAnimal();
    const res = await request(app)
      .post('/api/animals/favorites/import')
      .set(userHeaders)
      .send({ ids: [nina._id, draftId] })
      .expect(200);
    expect(res.body.added).toBe(1);
    const favs = await AnimalFavorite.find().lean();
    expect(favs.map(f => String(f.animalId))).toEqual([nina._id]);
  });

  it('un favorito que pasa a borrador desaparece del listado sin salir en staleIds', async () => {
    const nina = await createPublishedAnimal();
    await request(app).post(`/api/animals/${nina._id}/favorite`).set(userHeaders).expect(201);
    await Animal.updateOne({ _id: nina._id }, { $set: { status: 'borrador' } });

    const res = await listFavorites();
    expect(res.body.ids).toEqual([]);
    expect(res.body.items).toEqual([]);
    expect(res.body.staleIds).toEqual([]);
  });

  it('los animales borrados o traspasados salen en staleIds', async () => {
    const gone = await createPublishedAnimal({ name: 'Gone' });
    const pet = await createPublishedAnimal({ name: 'Pet' });
    await request(app).post(`/api/animals/${gone._id}/favorite`).set(userHeaders).expect(201);
    await request(app).post(`/api/animals/${pet._id}/favorite`).set(userHeaders).expect(201);
    await Animal.deleteOne({ _id: gone._id });
    await Animal.updateOne({ _id: pet._id }, { $set: { isPersonalPet: true } });

    const res = await listFavorites();
    expect(res.body.ids).toEqual([]);
    expect(res.body.items).toEqual([]);
    expect([...res.body.staleIds].sort()).toEqual([gone._id, pet._id].sort());
  });

  it('ids, items y staleIds siguen el orden de createdAt descendente', async () => {
    const a = (await createPublishedAnimal({ name: 'A' }))._id;
    const b = (await createPublishedAnimal({ name: 'B' }))._id;
    const c = (await createPublishedAnimal({ name: 'C' }))._id;
    const draft = await createAnimal();
    const stale1 = new mongoose.Types.ObjectId().toHexString();
    const stale2 = await createAnimal({ status: 'publicado', createdByRole: 'tenant' });

    // De más reciente a más antiguo: a, draft, stale1, c, stale2, b
    const order = [a, draft, stale1, c, stale2, b];
    const base = Date.UTC(2026, 0, 1);
    const uid = new mongoose.Types.ObjectId(userId);
    const docs = order.map((id, i) => ({
      userId: uid,
      animalId: new mongoose.Types.ObjectId(id),
      createdAt: new Date(base - i * 60_000),
      updatedAt: new Date(base - i * 60_000),
    }));
    // Se insertan desordenados respecto a createdAt (b, stale1, a, stale2, draft, c)
    // para que el orden natural de inserción no coincida con el esperado.
    const byId = new Map(order.map((id, i) => [id, docs[i]]));
    await AnimalFavorite.collection.insertMany(
      [b, stale1, a, stale2, draft, c].map((id) => byId.get(id)!),
    );

    const res = await listFavorites();
    expect(res.body.ids).toEqual([a, c, b]);
    expect(res.body.items.map((i: any) => String(i._id))).toEqual([a, c, b]);
    expect(res.body.staleIds).toEqual([stale1, stale2]);
  });

  it('una cesión de particular no expone microchip completo, ownerId ni lost.sightings', async () => {
    const id = await createAnimal({
      name: 'Cesion',
      createdByRole: 'particular',
      status: 'publicado',
      cession: { microchip: '941000012345678', declaredAt: new Date() },
      ownerId: new mongoose.Types.ObjectId(),
      members: [{ userId: new mongoose.Types.ObjectId() }],
      lost: { isLost: true, sightings: [{ note: 'visto', contact: '600000000' }] },
      healthHistory: [{ type: 'medication', notes: 'pastilla secreta' }],
    });
    await request(app).post(`/api/animals/${id}/favorite`).set(userHeaders).expect(201);

    const res = await listFavorites();
    expect(res.body.ids).toEqual([id]);
    const [item] = res.body.items;
    expect(item.cession.microchip).toBeUndefined();
    expect(item.cession.microchipLast4).toBe('5678');
    expect(item).not.toHaveProperty('ownerId');
    expect(item).not.toHaveProperty('members');
    expect(item).not.toHaveProperty('__v');
    expect(item.lost.sightings).toBeUndefined();
    expect(item.healthHistory).toHaveLength(1);
    expect(item.healthHistory[0].notes).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('941000012345678');
    expect(JSON.stringify(res.body)).not.toContain('pastilla secreta');
  });
});
