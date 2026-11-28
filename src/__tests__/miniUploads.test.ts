import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import sharp from 'sharp';
import { miniUploads } from '../routes/miniUploads';

describe('/uploads/w (fotos reducidas)', () => {
  let dir: string;
  let app: express.Express;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-'));
    await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#c0512f' } }).webp().toFile(path.join(dir, 'foto-1.webp'));
    fs.mkdirSync(path.join(dir, 'private'));
    app = express();
    app.use('/uploads/w', miniUploads(dir));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('genera la copia al ancho pedido, la guarda y la vuelve a servir', async () => {
    const r = await request(app).get('/uploads/w/160/foto-1.webp').buffer(true).parse((res, cb) => {
      const c: Buffer[] = []; res.on('data', d => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('image/webp');
    const meta = await sharp(r.body as Buffer).metadata();
    expect(meta.width).toBe(160);
    expect(fs.existsSync(path.join(dir, '.mini', '160-foto-1.webp'))).toBe(true);
    expect((await request(app).get('/uploads/w/160/foto-1.webp')).status).toBe(200);
  });

  it('solo anchos fijos y nombres planos', async () => {
    expect((await request(app).get('/uploads/w/300/foto-1.webp')).status).toBe(404);
    expect((await request(app).get('/uploads/w/160/..%2Ffoto-1.webp')).status).toBe(404);
    expect((await request(app).get('/uploads/w/160/private')).status).toBe(404);
    expect((await request(app).get('/uploads/w/160/no-existe.webp')).status).toBe(404);
  });
});
