import { toast } from 'react-hot-toast';
import type { AdoptionShelterStatus } from '../api/adoptions';

// Tope que impone `adoptionStatusSchema` en el servidor (`note: z.string().max(1000)`).
export const NOTE_MAX_LENGTH = 1000;

/**
 * Lo que la protectora tiene que confirmar o escribir antes de cambiar el estado
 * de una solicitud. Lo comparten el panel de solicitudes y la ficha, para que las
 * dos pantallas pidan lo mismo.
 *
 * Devuelve `null` si la protectora aborta (no hay que llamar a la API) y, si
 * sigue, la nota que hay que enviar (puede no haberla).
 */
export function askAdoptionDecision(
  status: AdoptionShelterStatus,
  animalName?: string,
): { note?: string } | null {
  let note: string | undefined;
  if (status === 'info_adicional') {
    // La nota se le envía al adoptante y es todo lo que va a leer: pedir información
    // sin decir cuál lo dejaba en un estado sin salida. Aquí sí es obligatoria.
    const answer = window.prompt('¿Qué información necesitas del adoptante?')?.trim();
    if (!answer) {
      toast.error('Indica qué información necesitas para que el adoptante sepa qué enviarte.');
      return null;
    }
    note = answer;
  } else if (status === 'rechazada') {
    // Cancelar (`null`) es «no quiero rechazar»; aceptar vacío es rechazar sin
    // motivo. Mismo patrón que `promptCancelReason` en las citas del veterinario.
    const answer = window.prompt('Motivo del rechazo (opcional):');
    if (answer === null) return null;
    note = answer.trim() || undefined;
  }
  // `adoptionStatusSchema` valida `note` con `.max(1000)`: pasarse devuelve un 400 de
  // validación y la transición entera se cae con un "No se pudo actualizar" opaco.
  // Mejor recortar y decirlo que perder el cambio de estado.
  if (note && note.length > NOTE_MAX_LENGTH) {
    note = note.slice(0, NOTE_MAX_LENGTH);
    toast(`La nota se ha recortado a ${NOTE_MAX_LENGTH} caracteres, que es el máximo que acepta el servidor.`);
  }
  // Aprobar traspasa el animal al adoptante: confirmación explícita. El backend
  // cierra además el resto de candidaturas del mismo animal, así que se avisa de
  // las dos cosas.
  if (
    status === 'aprobada' &&
    !window.confirm(
      `¿Aprobar la adopción de ${animalName || 'este animal'}? El animal pasará a ser del adoptante, se cerrarán el resto de solicitudes para él y no podrás deshacerlo.`,
    )
  ) {
    return null;
  }
  return note === undefined ? {} : { note };
}
