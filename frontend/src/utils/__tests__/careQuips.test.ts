import { CARE_QUIPS, CARE_EMOJI, pickCareQuip } from '../careQuips';

describe('Frases al marcar cuidados', () => {
  it('son 100, todas distintas: 40 de comida, 30 de arena y 30 de paseo', () => {
    const all = [...CARE_QUIPS.feed, ...CARE_QUIPS.litter, ...CARE_QUIPS.walk];
    expect(CARE_QUIPS.feed).toHaveLength(40);
    expect(CARE_QUIPS.litter).toHaveLength(30);
    expect(CARE_QUIPS.walk).toHaveLength(30);
    expect(new Set(all).size).toBe(100);
  });

  it('no usan pronombres de género (la mascota puede ser macho o hembra)', () => {
    const all = [...CARE_QUIPS.feed, ...CARE_QUIPS.litter, ...CARE_QUIPS.walk];
    for (const q of all) expect(q).not.toMatch(/\b(él|ella|lo quiere|la quiere)\b/i);
  });

  it('no repite seguidas las últimas 8 de un mismo tipo y lleva su emoji', () => {
    const vistas: string[] = [];
    for (let i = 0; i < 30; i++) {
      const q = pickCareQuip('walk', () => 0);
      expect(q.endsWith(CARE_EMOJI.walk)).toBe(true);
      expect(vistas.slice(-8)).not.toContain(q);
      vistas.push(q);
    }
  });
});
