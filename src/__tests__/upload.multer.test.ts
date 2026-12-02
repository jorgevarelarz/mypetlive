import request from 'supertest';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import sharp from 'sharp';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';

/**
 * FAC-179: con multer 1.4.5-lts.2 (CVE-2025-48997) un multipart con un campo de
 * fichero de nombre vacío lanzaba una excepción sin capturar, y en producción
 * `uncaughtException` hace `process.exit(1)`: una sola petición tumbaba la API.
 * Con multer 2.x esa petición recibe un 4xx y el proceso sigue atendiendo.
 * El limitador de subidas públicas se comparte entre los tests: cada uno usa
 * un usuario nuevo.
 */

let app: any;
let mongo: MongoMemoryServer | undefined;
let png: Buffer;
const UPLOAD_DIR = path.join(process.cwd(), 'uploads');
const created: string[] = [];

const newId = () => new mongoose.Types.ObjectId().toHexString();
const H = (id: string) => ({ 'x-user-id': id, 'x-user-role': 'tenant' });
const listUploads = async () => (await fs.promises.readdir(UPLOAD_DIR)).sort();

const BOUNDARY = '----fac179boundary';

// Se construye a mano: form-data (lo que usa `.attach`) podría no generar un
// nombre de campo vacío.
function emptyFieldNameBody(file: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\n` +
      'Content-Disposition: form-data; name=""; filename="a.png"\r\n' +
      'Content-Type: image/png\r\n\r\n',
    ),
    file,
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
  ]);
}

function postMalformed(url: string, userId: string) {
  return request(app).post(url).set(H(userId))
    .set('Content-Type', `multipart/form-data; boundary=${BOUNDARY}`)
    .send(emptyFieldNameBody(png));
}

// Guarda las excepciones sin capturar que ocurran mientras corre `fn`.
async function withUncaughtCapture(fn: () => Promise<void>): Promise<unknown[]> {
  const uncaught: unknown[] = [];
  const onUncaught = (err: unknown) => { uncaught.push(err); };
  process.on('uncaughtException', onUncaught);
  try {
    await fn();
  } finally {
    process.removeListener('uncaughtException', onUncaught);
  }
  return uncaught;
}

beforeAll(async () => {
  mongo = await startMongoMemoryServer();
  process.env.MONGO_URL = mongo.getUri();
  process.env.NODE_ENV = 'test';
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

describe('Subidas con multer 2.x: un multipart malformado no tumba la API', () => {
  it('un campo de fichero con nombre vacío da 4xx y la API sigue respondiendo', async () => {
    const uncaught = await withUncaughtCapture(async () => {
      const bad = await postMalformed('/api/uploads', newId());
      if (bad.body?.filename) created.push(bad.body.filename);
      expect(bad.status).toBeGreaterThanOrEqual(400);
      expect(bad.status).toBeLessThan(500);

      const ok = await request(app).post('/api/uploads').set(H(newId()))
        .attach('file', png, { filename: 'foto.png', contentType: 'image/png' });
      if (ok.body?.filename) created.push(ok.body.filename);
      expect(ok.status).toBe(200);
      expect(typeof ok.body.url).toBe('string');
      expect(ok.body.filename).toMatch(/\.webp$/);
    });
    expect(uncaught).toEqual([]);
  }, 15000);

  it('el mismo multipart malformado en /api/uploads/images y /api/uploads/video da 4xx y no escribe ficheros', async () => {
    const before = await listUploads();
    const uncaught = await withUncaughtCapture(async () => {
      for (const url of ['/api/uploads/images', '/api/uploads/video']) {
        const res = await postMalformed(url, newId());
        if (res.body?.filename) created.push(res.body.filename);
        if (Array.isArray(res.body?.filenames)) created.push(...res.body.filenames);
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.status).toBeLessThan(500);
      }
    });
    expect(uncaught).toEqual([]);
    expect(await listUploads()).toEqual(before);
  }, 15000);

  it('un vídeo de más de 80 MB sigue dando 413 video_too_large', async () => {
    const video = Buffer.alloc(80 * 1024 * 1024 + 1);
    video.writeUInt32BE(24, 0);
    video.write('ftypisom', 4, 'ascii');
    const before = await listUploads();
    const res = await request(app).post('/api/uploads/video').set(H(newId()))
      .attach('file', video, { filename: 'video.mp4', contentType: 'video/mp4' });
    if (res.body?.filename) created.push(res.body.filename);
    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({ error: 'video_too_large', maxMb: 80 });
    expect(await listUploads()).toEqual(before);
  }, 30000);
});
