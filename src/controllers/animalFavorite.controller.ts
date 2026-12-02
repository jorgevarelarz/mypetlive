import { ADOPTABLE_ROLES } from '../utils/adoptable';
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Animal } from '../models/animal.model';
import { AnimalFavorite } from '../models/animalFavorite.model';
import { getUserId } from '../utils/getUserId';
import { stripInternalFields } from './animal.controller';

export async function list(req: Request, res: Response) {
  const userId = getUserId(req);
  // `_id: -1` desempata dos favoritos con el mismo `createdAt`.
  const favorites = await AnimalFavorite.find({ userId }).sort({ createdAt: -1, _id: -1 }).lean();
  const animalIds = favorites.map(item => item.animalId);
  // Visibles: lo mismo que enseña la ficha pública (`getById`), que oculta los borradores.
  const animals = animalIds.length
    ? await Animal.find({
        _id: { $in: animalIds },
        createdByRole: { $in: ADOPTABLE_ROLES as unknown as string[] },
        isPersonalPet: { $ne: true },
        status: { $ne: 'borrador' },
      }).lean()
    : [];
  const byId = new Map(animals.map(animal => [String(animal._id), animal]));
  const noVisibles = animalIds.filter(id => !byId.has(String(id)));
  // Un borrador no deja rastro: ni en `ids`, ni en `items`, ni en `staleIds`.
  const drafts = noVisibles.length
    ? await Animal.find({ _id: { $in: noVisibles }, status: 'borrador' }).select('_id').lean()
    : [];
  const draftIds = new Set(drafts.map(animal => String(animal._id)));
  const ids: string[] = [];
  const items: any[] = [];
  const staleIds: string[] = [];
  for (const favorite of favorites) {
    const id = String(favorite.animalId);
    const animal = byId.get(id);
    if (animal) {
      ids.push(id);
      items.push(stripInternalFields(animal as Record<string, any>));
    } else if (!draftIds.has(id)) {
      // Borrado, traspasado a mascota personal o con un rol no adoptable.
      staleIds.push(id);
    }
  }
  res.json({ ids, items, staleIds });
}

export async function add(req: Request, res: Response) {
  const userId = getUserId(req);
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: 'invalid_animal_id' });
  const animal = await Animal.findOne({
    _id: id,
    createdByRole: { $in: ADOPTABLE_ROLES as unknown as string[] },
    isPersonalPet: { $ne: true },
    status: { $ne: 'borrador' },
  }).select('_id');
  if (!animal) return res.status(404).json({ error: 'not_found' });
  await AnimalFavorite.updateOne({ userId, animalId: id }, {}, { upsert: true });
  res.status(201).json({ ok: true, animalId: id });
}

export async function addMany(req: Request, res: Response) {
  const userId = new mongoose.Types.ObjectId(getUserId(req));
  const ids = Array.isArray(req.body?.ids)
    ? [...new Set(req.body.ids.map(String).filter(mongoose.isValidObjectId))]
    : [];
  if (!ids.length) return res.json({ ok: true, added: 0 });
  const animals = await Animal.find({
    _id: { $in: ids },
    createdByRole: { $in: ADOPTABLE_ROLES as unknown as string[] },
    isPersonalPet: { $ne: true },
    status: { $ne: 'borrador' },
  }).select('_id').lean();
  if (animals.length) {
    await AnimalFavorite.bulkWrite(
      animals.map(animal => ({
        updateOne: {
          filter: { userId, animalId: animal._id },
          update: { $setOnInsert: { userId, animalId: animal._id } },
          upsert: true,
        },
      })),
    );
  }
  res.json({ ok: true, added: animals.length });
}

export async function remove(req: Request, res: Response) {
  const userId = getUserId(req);
  await AnimalFavorite.deleteOne({ userId, animalId: req.params.id });
  res.json({ ok: true });
}
