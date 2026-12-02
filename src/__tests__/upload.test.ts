import request from 'supertest';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import sharp from 'sharp';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import { startMongoMemoryServer } from './utils/mongoMemoryServer';

/**
 * Regresión de la auditoría del 5 sep 2026 (hallazgo alta #1): `POST
 * /api/uploads` conservaba la extensión del nombre de fichero y confiaba en
 * el Content-Type declarado por el cliente. Un `audit.html` subido como
 * `image/png` se guardaba tal cual y `/uploads` lo servía como `text/html`
 * con el `<script>` intacto: XSS almacenado en el propio dominio.
 */

let app: any;
let mongo: MongoMemoryServer | undefined;
const uploadHeaders = { 'x-user-id': new mongoose.Types.ObjectId().toHexString(), 'x-user-role': 'tenant' };

beforeAll(async () => {
  mongo = await startMongoMemoryServer();
  process.env.MONGO_URL = mongo.getUri();
  process.env.NODE_ENV = 'test';
  const mod = await import('../app');
  app = mod.app || mod.default;
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

describe('Subida de ficheros', () => {
  it('rechaza HTML disfrazado de imagen, aunque declare image/png y termine en .png', async () => {
    const res = await request(app)
      .post('/api/uploads')
      .set(uploadHeaders)
      .attach(
        'file',
        Buffer.from('<!doctype html><script>document.title="pwned"</script>'),
        { filename: 'audit.png', contentType: 'image/png' },
      );
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid_file_type');
  });

  it('acepta un PNG real y lo sirve con el Content-Type correcto, nunca text/html', async () => {
    const png = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#ffaa55' } }).png().toBuffer();
    const uploaded = await request(app)
      .post('/api/uploads')
      .set(uploadHeaders)
      .attach('file', png, { filename: 'foto.png', contentType: 'image/png' })
      .expect(200);

    const filename = path.join(process.cwd(), 'uploads', uploaded.body.filename);
    try {
      expect(uploaded.body.filename).toMatch(/\.webp$/);
      const served = await request(app).get(`/uploads/${uploaded.body.filename}`).expect(200);
      expect(served.headers['content-type']).toMatch(/^image\/webp/);
      // La app de iPhone carga las fotos desde capacitor://localhost.
      expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
      const metadata = await sharp(filename).metadata();
      expect(metadata.width).toBe(2048);
      expect(metadata.height).toBe(1024);
    } finally { await fs.promises.unlink(filename); }
  });

  it('rechaza una cabecera PNG sin contenido real', async () => {
    await request(app).post('/api/uploads').set(uploadHeaders)
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'falsa.png')
      .expect(400);
  });

  it('no guarda ningún archivo cuando un lote contiene una imagen inválida', async () => {
    // Se miran solo los ficheros que escribe ESTA petición: comparar el listado
    // de uploads/ entero fallaba cuando otra suite en paralelo
    // (upload.ratelimit.test.ts) creaba o borraba ficheros en la misma carpeta.
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toBuffer();
    const writeSpy = jest.spyOn(fs.promises, 'writeFile');
    try {
      await request(app).post('/api/uploads/images').set(uploadHeaders)
        .attach('files', png, 'valida.png')
        .attach('files', Buffer.from('<script>alert(1)</script>'), 'falsa.png').expect(400);
      const written = writeSpy.mock.calls.map(([file]) => String(file));
      for (const file of written) expect(fs.existsSync(file)).toBe(false);
    } finally { writeSpy.mockRestore(); }
  });

  it('permite documentos PDF pero los rechaza en la galería de imágenes', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%%EOF');
    await request(app).post('/api/uploads/images').set(uploadHeaders).attach('files', pdf, 'documento.pdf').expect(400);
    const res = await request(app).post('/api/uploads').set(uploadHeaders).attach('file', pdf, 'documento.pdf').expect(200);
    try { expect(res.body.filename).toMatch(/\.pdf$/); }
    finally { await fs.promises.unlink(path.join(process.cwd(), 'uploads', res.body.filename)); }
  });

  it('el nombre servido nunca es el original: una extensión .html en el nombre no sobrevive', async () => {
    const res = await request(app)
      .post('/api/uploads')
      .set(uploadHeaders)
      .attach(
        'file',
        Buffer.from('<!doctype html><script>alert(1)</script>'),
        { filename: 'no-soy-imagen.html', contentType: 'text/html' },
      );
    expect(res.status).toBe(400);
  });

  // AUD-5 (FAC-149): documentos de verificación fuera de lo público.
  it('un documento privado solo lo ven su titular y un admin, y no está en /uploads', async () => {
    const dueño = new mongoose.Types.ObjectId().toHexString();
    const H = (id: string, role: string) => ({ 'x-user-id': id, 'x-user-role': role, 'x-user-verified': 'true' });
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
    const subida = await request(app).post('/api/uploads/private').set(H(dueño, 'landlord'))
      .attach('file', pdf, { filename: 'nif.pdf', contentType: 'application/pdf' }).expect(200);
    expect(subida.body.url).toMatch(/^\/api\/uploads\/private\//);
    await request(app).get(subida.body.url).set(H(dueño, 'landlord')).expect(200).expect('Cache-Control', /no-store/);
    await request(app).get(subida.body.url).set(H(new mongoose.Types.ObjectId().toHexString(), 'landlord')).expect(404);
    await request(app).get(subida.body.url).set(H(new mongoose.Types.ObjectId().toHexString(), 'admin')).expect(200);
    await request(app).get(`/uploads/${subida.body.filename}`).expect(404);
  });
});
