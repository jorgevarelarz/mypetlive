import request from 'supertest';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import sharp from 'sharp';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';

/**
 * FAC-173: `POST /api/uploads` y `POST /api/uploads/images` comparten un
 * limitador por usuario y por hora (`PUBLIC_UPLOADS_HOURLY`). El contador vive
 * en memoria y se comparte entre los tests de este fichero: cada test usa un
 * usuario nuevo.
 */

let app: any;
let mongo: MongoMemoryServer | undefined;
let png: Buffer;
const UPLOAD_DIR = path.join(process.cwd(), 'uploads');
const created: string[] = [];

const newId = () => new mongoose.Types.ObjectId().toHexString();
const H = (id: string) => ({ 'x-user-id': id, 'x-user-role': 'tenant' });
const listUploads = async () => (await fs.promises.readdir(UPLOAD_DIR)).sort();

async function uploadOk(userId: string) {
  const res = await request(app).post('/api/uploads').set(H(userId))
    .attach('file', png, { filename: 'foto.png', contentType: 'image/png' });
  if (res.body?.filename) created.push(res.body.filename);
  return res;
}

beforeAll(async () => {
  mongo = await startMongoMemoryServer();
  process.env.MONGO_URL = mongo.getUri();
  process.env.NODE_ENV = 'test';
  process.env.PUBLIC_UPLOADS_HOURLY = '2';
  const mod = await import('../app');
  app = mod.app || mod.default;
  png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#33aa55' } }).png().toBuffer();
});

afterEach(async () => {
  await Promise.allSettled(created.splice(0).map(f => fs.promises.unlink(path.join(UPLOAD_DIR, f))));
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

describe('Límite de subidas públicas por usuario', () => {
  it('superar el límite de subidas públicas da 429 too_many_uploads y no escribe ficheros', async () => {
    const user = newId();
    expect((await uploadOk(user)).status).toBe(200);
    expect((await uploadOk(user)).status).toBe(200);
    const before = await listUploads();
    const res = await uploadOk(user);
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('too_many_uploads');
    expect(await listUploads()).toEqual(before);
  });

  it('el límite es compartido entre /api/uploads y /api/uploads/images', async () => {
    const user = newId();
    expect((await uploadOk(user)).status).toBe(200);
    expect((await uploadOk(user)).status).toBe(200);
    const before = await listUploads();
    const res = await request(app).post('/api/uploads/images').set(H(user))
      .attach('files', png, 'a.png')
      .attach('files', png, 'b.png');
    if (Array.isArray(res.body?.filenames)) created.push(...res.body.filenames);
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('too_many_uploads');
    expect(await listUploads()).toEqual(before);
  });

  it('el límite es por usuario: otro usuario sigue pudiendo subir', async () => {
    const a = newId();
    await uploadOk(a);
    await uploadOk(a);
    expect((await uploadOk(a)).status).toBe(429);
    expect((await uploadOk(newId())).status).toBe(200);
  });

  it('la respuesta 429 trae un mensaje en español', async () => {
    const user = newId();
    await uploadOk(user);
    await uploadOk(user);
    const res = await uploadOk(user);
    expect(res.status).toBe(429);
    expect(typeof res.body.message).toBe('string');
    expect(res.body.message.length).toBeGreaterThan(0);
    expect(res.body.message).not.toBe(res.body.error);
  });

  it('sin token válido sigue dando 401 y no gasta cupo', async () => {
    const res = await request(app).post('/api/uploads')
      .set('Authorization', 'Bearer no.es.un.jwt')
      .attach('file', png, { filename: 'foto.png', contentType: 'image/png' });
    expect(res.status).toBe(401);
    expect(res.headers['ratelimit-remaining']).toBeUndefined();
  });
});
