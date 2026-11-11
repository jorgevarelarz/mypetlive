import { Animal } from '../models/animal.model';
import { ageFromBirthDate } from '../utils/age';
import logger from '../utils/logger';

// La edad que se guarda (`age`) solo se recalculaba al editar la mascota, así
// que en el listado, la ficha, Favoritos o el panel de la protectora se quedaba
// congelada aunque hubiera fecha de nacimiento. Esta pasada la pone al día con
// la fecha: sirve para todas las pantallas y para las versiones de la app que ya
// están publicadas, que leen `age` tal cual.
//
// Solo toca las que han cambiado y sin mover `updatedAt` (no es una edición).

export async function refreshAges(now: Date = new Date()): Promise<number> {
  const animals = await Animal.find({ birthDate: { $ne: null } })
    .select('_id age birthDate')
    .lean();
  const ops = [];
  for (const a of animals as any[]) {
    const age = ageFromBirthDate(a.birthDate, now);
    if (age && age !== a.age) {
      ops.push({ updateOne: { filter: { _id: a._id }, update: { $set: { age } }, timestamps: false } });
    }
  }
  if (ops.length) await Animal.bulkWrite(ops as any);
  return ops.length;
}

export function startAgeRefreshJob(intervalMs = 24 * 60 * 60 * 1000) {
  const run = () =>
    refreshAges()
      .then(n => { if (n) logger.info({ n }, '[edad] edades puestas al día'); })
      .catch(err => logger.error({ err }, '[edad] la pasada de edades falló'));
  setTimeout(run, 60_000);
  return setInterval(run, intervalMs);
}
