import { CARE_LINES, careMessage } from '../utils/careMessages';

// Recordatorios de comida, arena y paseos (29 nov 2026: Jorge pidió 100 frases nuevas
// sobre las 33 que había). Reglas: no se repiten, el nombre sale en los avisos de
// varias mascotas y en los de «¿se te olvidó?», estos llevan el tiempo, y sin
// adjetivos con género (la ficha no siempre dice si es macho o hembra).

const species = [CARE_LINES.FEED_DOG, CARE_LINES.FEED_CAT, CARE_LINES.FEED_OTHER, CARE_LINES.WALK_DOG, CARE_LINES.LITTER_CAT, CARE_LINES.LITTER_OTHER];
const group = Object.values(CARE_LINES.GROUP);
const late = Object.values(CARE_LINES.LATE);
const all = [...species, ...group, ...late].flat();

describe('Frases de los recordatorios de cuidado', () => {
  it('hay 133 y ninguna se repite', () => {
    expect(all).toHaveLength(133);
    expect(new Set(all.map(([t, b]) => `${t}|${b}`)).size).toBe(133);
  });

  it('las de varias mascotas y las de «¿se te olvidó?» llevan el nombre', () => {
    for (const [t, b] of [...group, ...late].flat()) expect(`${t} ${b}`).toContain('{n}');
  });

  it('las de «¿se te olvidó?» dicen cuánto tiempo lleva', () => {
    for (const [, b] of late.flat()) expect(b).toContain('{t}');
  });

  it('no usan adjetivos con género', () => {
    // «Están preocupados» (los otros perros) o «mi tamaño es pequeño» no hablan de la mascota: no se miran.
    const genero = /\b(hambrient|cansad|aburrid|content|tranquil|listo|lista|solito|solita)\w*/i;
    for (const [t, b] of all) expect(`${t} ${b}`).not.toMatch(genero);
  });

  it('rellena nombre y tiempo en cualquier variante', () => {
    for (let seed = 0; seed < 40; seed++) {
      const m = careMessage('feed', 'late', [{ name: 'Luna', species: 'perro' }], seed, 20);
      expect(`${m.title} ${m.body}`).toContain('Luna');
      expect(m.body).toContain('20 h');
      expect(`${m.title} ${m.body}`).not.toMatch(/\{[nt]\}/);
    }
  });
});
