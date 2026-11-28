import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

// Versiones reducidas de las fotos subidas: /uploads/w/<ancho>/<fichero>.
// Las fotos se guardan hasta 2048 px y la portada o el listado las pintan a
// 50-300 px; bajarlas enteras costaba 60-125 KB por foto. La primera petición
// genera la copia en uploads/.mini y las siguientes la sirven del disco.
// Solo anchos fijos (no se puede llenar el disco pidiendo tamaños al azar) y
// solo nombres planos de /uploads (nada de rutas ni de la carpeta privada).
export const MINI_WIDTHS = new Set([160, 640]);
const NOMBRE = /^[A-Za-z0-9_-]+\.(webp|jpg|jpeg|png|gif)$/i;

export function miniUploads(dir: string) {
  const cacheDir = path.join(dir, '.mini');
  const enCurso = new Map<string, Promise<void>>();
  const router = Router();

  router.get('/:w/:name', async (req, res) => {
    const w = Number(req.params.w);
    const name = req.params.name;
    if (!MINI_WIDTHS.has(w) || !NOMBRE.test(name)) return res.status(404).end();
    const origen = path.join(dir, name);
    const destino = path.join(cacheDir, `${w}-${name.replace(/\.[^.]+$/, '')}.webp`);
    try {
      if (!fs.existsSync(destino)) {
        let tarea = enCurso.get(destino);
        if (!tarea) {
          tarea = (async () => {
            await fs.promises.mkdir(cacheDir, { recursive: true });
            const tmp = `${destino}.${process.pid}.${Date.now()}.tmp`;
            await sharp(origen, { limitInputPixels: 40_000_000 })
              .rotate()
              .resize({ width: w, height: w * 2, fit: 'inside', withoutEnlargement: true })
              .webp({ quality: 78 })
              .toFile(tmp);
            await fs.promises.rename(tmp, destino);
          })().finally(() => enCurso.delete(destino));
          enCurso.set(destino, tarea);
        }
        await tarea;
      }
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.type('image/webp');
      return res.sendFile(destino);
    } catch {
      return res.status(404).end();
    }
  });

  return router;
}
