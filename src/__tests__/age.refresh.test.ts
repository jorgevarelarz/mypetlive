import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';
import { Animal } from '../models/animal.model';
import { refreshAges } from '../jobs/ageRefresh';

/**
 * La edad guardada se pone al día sola con la fecha de nacimiento (11-11-2026):
 * antes solo cambiaba al editar la mascota.
 */
let mongo: MongoMemoryServer | undefined;

beforeAll(async () => {
  mongo = await startMongoMemoryServer();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it('sube la edad con el tiempo, sin tocar las que no tienen fecha ni updatedAt', async () => {
  const base = { shelter: new mongoose.Types.ObjectId(), species: 'dog', status: 'no_disponible', isPersonalPet: true, createdByRole: 'tenant' };
  const conFecha = await Animal.create({ ...base, name: 'Lúa', age: '3 meses', birthDate: new Date('2026-05-01T12:00:00Z') });
  const sinFecha = await Animal.create({ ...base, name: 'Toby', age: '5 años' });
  const antes = (await Animal.findById(conFecha._id).lean())!.updatedAt;

  const n = await refreshAges(new Date('2026-11-11T12:00:00Z'));
  expect(n).toBe(1);
  const a = await Animal.findById(conFecha._id).lean();
  expect(a!.age).toBe('6 meses');
  expect(a!.updatedAt).toEqual(antes);
  expect((await Animal.findById(sinFecha._id).lean())!.age).toBe('5 años');

  // Segunda pasada el mismo día: nada que cambiar.
  expect(await refreshAges(new Date('2026-11-11T13:00:00Z'))).toBe(0);
  // Al año: «1 año».
  await refreshAges(new Date('2027-05-02T12:00:00Z'));
  expect((await Animal.findById(conFecha._id).lean())!.age).toBe('1 año');
});
