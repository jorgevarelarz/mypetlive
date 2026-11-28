import request from 'supertest';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';
import { Verification } from '../models/verification.model';
import { Animal } from '../models/animal.model';
import { User } from '../models/user.model';

jest.mock('../utils/notification', () => ({ sendEmail: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../utils/push', () => ({ sendPushToUser: jest.fn().mockResolvedValue(undefined), pushConfigured: false }));

// El detalle de una solicitud (GET /api/adoptions/:id) lo abren el candidato,
// la protectora y el admin. Solo quien gestiona hoy el animal (canManageAnimal)
// y el admin reciben la ficha completa; el resto, un subconjunto público.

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
  await User.create([
    { _id: shelterId, name: 'Protectora Lugo', email: 'protectora@test.com', passwordHash: 'x', role: 'landlord' },
    { _id: adopterA, name: 'Ana', email: 'ana@test.com', passwordHash: 'x', role: 'tenant' },
    { _id: adopterB, name: 'Bea', email: 'bea@test.com', passwordHash: 'x', role: 'tenant' },
  ]);
});

const newId = () => new mongoose.Types.ObjectId().toHexString();
const shelterId = newId();
const adopterA = newId();
const adopterB = newId();
const adminId = newId();
const strangerId = newId();
const member = newId();

const H = (uid: string, role: string) => ({ 'x-user-id': uid, 'x-user-role': role, 'x-user-verified': 'true' });
const shelterH = H(shelterId, 'landlord');
const aH = H(adopterA, 'tenant');
const bH = H(adopterB, 'tenant');
const adminH = H(adminId, 'admin');

const SECRET_NOTE = 'Pastilla para el tiroides escondida en el queso';
const SIGHTING_CONTACT = '600 111 222';

async function publishedAnimal() {
  await Verification.create({ userId: shelterId, status: 'verified', verificationLevel: 'animal_protection_entity' });
  const create = await request(app)
    .post('/api/animals')
    .set(shelterH)
    .send({ shelter: shelterId, name: 'Luna', species: 'gato', sex: 'female', age: '2 años', size: 'small', city: 'Lugo' })
    .expect(201);
  const animalId = String(create.body._id);
  await request(app).patch(`/api/animals/${animalId}/status`).set(shelterH).send({ status: 'publicado' }).expect(200);
  return animalId;
}

const apply = async (animalId: string, headers: any) =>
  String((await request(app).post('/api/adoptions').set(headers).send({ animalId }).expect(201)).body.id);

async function setStatus(adoptionId: string, status: string) {
  await request(app).patch(`/api/adoptions/${adoptionId}/status`).set(shelterH).send({ status }).expect(200);
}

/** A y B solicitan, se aprueba A y su familia rellena la ficha. */
async function adoptedScenario() {
  const animalId = await publishedAnimal();
  const idA = await apply(animalId, aH);
  const idB = await apply(animalId, bH);
  await setStatus(idA, 'en_revision');
  await setStatus(idA, 'preaprobada');
  await setStatus(idA, 'aprobada');

  await Animal.updateOne(
    { _id: animalId },
    {
      $set: {
        healthHistory: [{ type: 'medication', notes: SECRET_NOTE, dose: '1/2 comprimido', frequency: 'daily' }],
        'lost.sightings': [{ note: 'La vi en el parque', contact: SIGHTING_CONTACT }],
        members: [{ userId: member, invitedBy: adopterA }],
      },
    },
  );
  return { animalId, idA, idB };
}

describe('GET /api/adoptions/:id: datos del animal según quién pregunta', () => {
  it('un candidato rechazado no recibe los datos de la nueva familia', async () => {
    const { animalId, idB } = await adoptedScenario();
    const res = await request(app).get(`/api/adoptions/${idB}`).set(bH).expect(200);
    expect(res.body.status).toBe('rechazada');
    const animal = res.body.animal;
    expect(animal.ownerId).toBeUndefined();
    expect(animal.members).toBeUndefined();
    expect(animal.healthHistory).toBeUndefined();
    expect(animal.lost).toBeUndefined();
    expect(animal.vetHistory).toBeUndefined();
    const json = JSON.stringify(res.body.animal);
    expect(json).not.toContain(adopterA);
    expect(json).not.toContain(member);
    expect(json).not.toContain(SECRET_NOTE);
    expect(json).not.toContain(SIGHTING_CONTACT);

    // Lo que necesita la pantalla para seguir pintándose.
    expect(String(animal._id)).toBe(animalId);
    expect(animal.name).toBe('Luna');
    expect(animal.species).toBe('cat');
    expect(typeof animal.code).toBe('string');
    expect(animal.status).toBe('adoptado');
    expect(animal.isPersonalPet).toBe(true);
    expect(animal.shelter).toBe(shelterId);
  });

  it('la protectora anterior tampoco ve la ficha completa tras la adopción', async () => {
    const { idA } = await adoptedScenario();
    const res = await request(app).get(`/api/adoptions/${idA}`).set(shelterH).expect(200);
    expect(res.body.adopter).toBeDefined();
    expect(res.body.animal.healthHistory).toBeUndefined();
    expect(res.body.animal.members).toBeUndefined();
    expect(res.body.animal.ownerId).toBeUndefined();
    expect(JSON.stringify(res.body.animal)).not.toContain(SECRET_NOTE);
  });

  it('la protectora gestora y el admin reciben la ficha completa', async () => {
    const animalId = await publishedAnimal();
    const idA = await apply(animalId, aH);
    await Animal.updateOne({ _id: animalId }, { $set: { healthHistory: [{ type: 'vaccine', notes: SECRET_NOTE }] } });

    const asShelter = await request(app).get(`/api/adoptions/${idA}`).set(shelterH).expect(200);
    expect(asShelter.body.animal.healthHistory).toHaveLength(1);
    expect(asShelter.body.animal.healthHistory[0].notes).toBe(SECRET_NOTE);
    expect(asShelter.body.animal).toHaveProperty('ownerId');
    expect(asShelter.body.adopter).toBeDefined();

    const asAdmin = await request(app).get(`/api/adoptions/${idA}`).set(adminH).expect(200);
    expect(asAdmin.body.animal.healthHistory).toHaveLength(1);
    expect(asAdmin.body.animal).toHaveProperty('ownerId');
  });

  it('el admin recibe la ficha completa también tras la adopción', async () => {
    const { idB } = await adoptedScenario();
    const res = await request(app).get(`/api/adoptions/${idB}`).set(adminH).expect(200);
    expect(String(res.body.animal.ownerId)).toBe(adopterA);
    expect(res.body.animal.healthHistory[0].notes).toBe(SECRET_NOTE);
  });

  it('el adoptante aprobado recibe la ficha completa', async () => {
    const { idA } = await adoptedScenario();
    const res = await request(app).get(`/api/adoptions/${idA}`).set(aH).expect(200);
    expect(String(res.body.animal.ownerId)).toBe(adopterA);
    expect(res.body.animal.healthHistory[0].notes).toBe(SECRET_NOTE);
    expect(res.body.animal.members).toHaveLength(1);
  });

  it('quien no es adoptante, protectora ni admin sigue recibiendo 403', async () => {
    const { idB } = await adoptedScenario();
    await request(app).get(`/api/adoptions/${idB}`).set(H(strangerId, 'tenant')).expect(403);
  });
});
