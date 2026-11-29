import { toast } from 'react-hot-toast';
import { askAdoptionDecision, NOTE_MAX_LENGTH } from '../adoptionDecision';

// Lo que la protectora tiene que confirmar o escribir antes de cambiar el estado
// de una solicitud. Lo usan el panel y la ficha, así que ambas pantallas piden
// lo mismo.

jest.mock('react-hot-toast', () => {
  const toast: any = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { toast };
});

let promptSpy: jest.SpyInstance;
let confirmSpy: jest.SpyInstance;

beforeEach(() => {
  promptSpy = jest.spyOn(window, 'prompt');
  confirmSpy = jest.spyOn(window, 'confirm');
  (toast as any).mockClear();
  (toast.error as jest.Mock).mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe('askAdoptionDecision', () => {
  describe('info_adicional', () => {
    it.each([[null], [''], ['   ']])('con %p no sigue y avisa', (answer) => {
      promptSpy.mockReturnValue(answer);
      expect(askAdoptionDecision('info_adicional')).toBeNull();
      expect(toast.error).toHaveBeenCalledWith('Indica qué información necesitas para que el adoptante sepa qué enviarte.');
    });

    it('con texto devuelve la nota recortada por los extremos', () => {
      promptSpy.mockReturnValue('  Fotos de la casa  ');
      expect(askAdoptionDecision('info_adicional')).toEqual({ note: 'Fotos de la casa' });
      expect(promptSpy).toHaveBeenCalledWith('¿Qué información necesitas del adoptante?');
    });
  });

  describe('rechazada', () => {
    it('Cancelar en el prompt no rechaza', () => {
      promptSpy.mockReturnValue(null);
      expect(askAdoptionDecision('rechazada')).toBeNull();
      expect(promptSpy).toHaveBeenCalledWith('Motivo del rechazo (opcional):');
    });

    it('el prompt vacío rechaza sin nota', () => {
      promptSpy.mockReturnValue('');
      const decision = askAdoptionDecision('rechazada');
      expect(decision).toEqual({});
      expect(decision?.note).toBeUndefined();
    });

    it('solo espacios rechaza sin nota', () => {
      promptSpy.mockReturnValue('   ');
      expect(askAdoptionDecision('rechazada')).toEqual({});
    });

    it('con motivo lo devuelve como nota', () => {
      promptSpy.mockReturnValue('No tiene jardín');
      expect(askAdoptionDecision('rechazada')).toEqual({ note: 'No tiene jardín' });
    });
  });

  describe('aprobada', () => {
    it('sin confirmar no sigue', () => {
      confirmSpy.mockReturnValue(false);
      expect(askAdoptionDecision('aprobada', 'Luna')).toBeNull();
    });

    it('al confirmar sigue sin nota y nombra al animal', () => {
      confirmSpy.mockReturnValue(true);
      expect(askAdoptionDecision('aprobada', 'Luna')).toEqual({});
      expect(confirmSpy.mock.calls[0][0]).toContain('¿Aprobar la adopción de Luna?');
    });

    it('sin nombre dice «este animal»', () => {
      confirmSpy.mockReturnValue(true);
      askAdoptionDecision('aprobada');
      expect(confirmSpy.mock.calls[0][0]).toContain('¿Aprobar la adopción de este animal?');
    });
  });

  it('una nota de más de 1000 caracteres se recorta y se avisa', () => {
    promptSpy.mockReturnValue('a'.repeat(1500));
    const decision = askAdoptionDecision('info_adicional');
    expect(NOTE_MAX_LENGTH).toBe(1000);
    expect(decision?.note?.length).toBe(1000);
    expect(toast).toHaveBeenCalledWith(
      'La nota se ha recortado a 1000 caracteres, que es el máximo que acepta el servidor.',
    );
  });

  it.each(['en_revision', 'cita_propuesta', 'preaprobada', 'cancelada'] as const)(
    '%s sigue sin preguntar nada',
    (status) => {
      expect(askAdoptionDecision(status)).toEqual({});
      expect(promptSpy).not.toHaveBeenCalled();
      expect(confirmSpy).not.toHaveBeenCalled();
    },
  );
});
